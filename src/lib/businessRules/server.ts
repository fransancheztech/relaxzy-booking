import type { Prisma } from "generated/prisma";
import { therapistDisplayName } from "@/utils/therapistName";
import { evaluateRules, settleFindings } from "./evaluate";
import { DAILY_LIMIT } from "./config";
import { businessDay, dayBefore, dayEnd, dayStart, toSpan, totalMinutes } from "./calc/day";
import { counts } from "./rules/shared";
import { VOUCHER_NOTE_KEY } from "./rules/voucherSale";
import { priceKey, pricesOn } from "@/lib/services/prices";
import type {
  BusinessAction,
  ProposedBooking,
  RuleContext,
  SavedBooking,
  TherapistHint,
  VoucherSale,
  VoucherUse,
} from "./types";

/** A voucher a save is about to apply: to which proposed booking, its code and the amount. */
export type RequestedVoucherUse = { bookingKey: string; code: string; amount: number };

// Server side of the business rules: loads what the rules compare against and runs them inside the
// save transaction. Only route handlers import this file.

const nameOf = (c: { client_name: string | null; client_surname: string | null } | null) =>
  c ? [c.client_name, c.client_surname].filter(Boolean).join(" ") || null : null;

const ids = (list: (string | null)[]) => [...new Set(list.filter((x): x is string => !!x))];

const bookingSelect = {
  id: true, therapist_id: true, start_time: true, end_time: true, notes: true,
  clients: { select: { client_name: true, client_surname: true } },
} as const;

/**
 * What the rules compare the save against: the involved therapists' whole business days, every
 * booking at the same time as a proposed one (for the beds), their recent days (for the daily limit)
 * and their names. Only live bookings: not soft-deleted, not cancelled, not one of those being edited.
 */
async function loadContext(
  tx: Prisma.TransactionClient,
  action: BusinessAction,
  proposed: ProposedBooking[],
  originals: ProposedBooking[],
): Promise<RuleContext> {
  const therapistIds = ids([...proposed, ...originals].map((p) => p.therapistId));
  const therapists = therapistIds.length
    ? await tx.therapists.findMany({ where: { id: { in: therapistIds } }, select: { id: true, nickname: true, name: true, surname: true } })
    : [];
  const therapistNames = Object.fromEntries(therapists.map((t) => [t.id, therapistDisplayName(t)]));

  const live = proposed.filter(counts);
  if (!live.length) return { action, proposed, originals, saved: [], recentDayMinutes: {}, therapistNames };

  const editedIds = ids(proposed.map((p) => p.id));
  const notEdited = editedIds.length ? { id: { notIn: editedIds } } : {};
  const liveWhere = { deleted_at: null, status: { not: "cancelled" as const }, ...notEdited };

  const assigned = live.filter((p) => p.therapistId);
  const workingIds = ids(assigned.map((p) => p.therapistId));
  const days = [...new Set(assigned.map((p) => businessDay(p.start)))].sort();

  const toSaved = (r: {
    id: string; therapist_id: string | null; start_time: Date | null; end_time: Date | null; notes: string | null;
    clients: { client_name: string | null; client_surname: string | null } | null;
  }): SavedBooking | null =>
    r.start_time && r.end_time
      ? { id: r.id, therapistId: r.therapist_id, start: r.start_time, end: r.end_time, clientName: nameOf(r.clients), notes: r.notes }
      : null;

  // The involved therapists' whole days.
  const dayRows = workingIds.length
    ? await tx.bookings.findMany({
        where: {
          ...liveWhere,
          therapist_id: { in: workingIds },
          start_time: { gte: dayStart(days[0]), lt: dayEnd(days[days.length - 1]) },
        },
        select: bookingSelect,
      })
    : [];

  // Everything at the same time as the save, with or without a therapist (beds).
  const from = new Date(Math.min(...live.map((p) => p.start.getTime())));
  const to = new Date(Math.max(...live.map((p) => p.end.getTime())));
  const nearRows = await tx.bookings.findMany({
    where: { ...liveWhere, start_time: { lt: to }, end_time: { gt: from } },
    select: bookingSelect,
  });

  const byId = new Map<string, SavedBooking>();
  for (const r of [...dayRows, ...nearRows]) {
    const s = toSaved(r);
    if (s) byId.set(s.id, s);
  }

  // Minutes booked by each therapist on the days before (daily limit's 7-day allowance).
  const recentDayMinutes: Record<string, Record<string, number>> = {};
  if (workingIds.length) {
    const first = dayBefore(days[0], DAILY_LIMIT.windowDays - 1);
    const recent = await tx.bookings.findMany({
      where: {
        ...liveWhere,
        therapist_id: { in: workingIds },
        start_time: { gte: dayStart(first), lt: dayStart(days[days.length - 1]) },
      },
      select: { therapist_id: true, start_time: true, end_time: true },
    });
    const spans = new Map<string, ReturnType<typeof toSpan>[]>();
    for (const r of recent) {
      if (!r.therapist_id || !r.start_time || !r.end_time) continue;
      const key = `${r.therapist_id}|${businessDay(r.start_time)}`;
      spans.set(key, [...(spans.get(key) ?? []), toSpan(r.start_time, r.end_time)]);
    }
    for (const [key, list] of spans) {
      const [therapistId, day] = key.split("|");
      (recentDayMinutes[therapistId] ??= {})[day] = totalMinutes(list);
    }
  }

  return { action, proposed, originals, saved: [...byId.values()], recentDayMinutes, therapistNames };
}

/**
 * The vouchers about to be applied, with what the voucher rules compare: the voucher itself, the
 * booking it pays for (from `proposed`), the other vouchers paying for that booking, and the list
 * price of the booking's treatment and length on the voucher's sale day and on the booking's day.
 * Unknown codes are left out: the payment route answers VOUCHER_NOT_FOUND for them.
 */
async function loadVoucherUses(
  tx: Prisma.TransactionClient,
  requested: RequestedVoucherUse[],
  proposed: ProposedBooking[],
): Promise<VoucherUse[]> {
  const wanted = requested
    // Values from a request body: coerce them before comparing.
    .map((r) => ({ bookingKey: String(r.bookingKey), code: String(r.code ?? "").trim().toUpperCase(), amount: Number(r.amount) }))
    .filter((r) => r.code && Number.isFinite(r.amount) && r.amount > 0 && proposed.some((p) => p.key === r.bookingKey));
  if (!wanted.length) return [];

  const voucherSelect = {
    id: true, code: true, balance: true, created_at: true, expiration_date: true, duration_minutes: true, notes: true,
    services_names: { select: { name: true } },
  } as const;
  const vouchers = await tx.vouchers.findMany({
    where: { code: { in: [...new Set(wanted.map((r) => r.code))] }, deleted_at: null },
    select: voucherSelect,
  });
  const byCode = new Map(vouchers.map((v) => [v.code.toUpperCase(), v]));
  // A voucher without a sale date counts as sold long ago: an old voucher, its old prices unknown.
  const soldAtOf = (v: { created_at: Date | null }) => v.created_at ?? new Date(0);

  // Vouchers already paying for the saved bookings involved (paying a booking later).
  const bookingIds = ids(proposed.map((p) => p.id));
  const appliedUses = bookingIds.length
    ? await tx.voucher_uses.findMany({
        where: { booking_id: { in: bookingIds }, deleted_at: null },
        select: { booking_id: true, voucher_id: true },
      })
    : [];
  const appliedVouchers = appliedUses.length
    ? await tx.vouchers.findMany({
        where: { id: { in: [...new Set(appliedUses.map((u) => u.voucher_id))] } },
        select: { id: true, code: true, created_at: true },
      })
    : [];
  const appliedById = new Map(appliedVouchers.map((v) => [v.id, v]));

  // The list prices: each booking's treatment and length, on each day needed.
  const minutesOf = (p: ProposedBooking) => Math.round((p.end.getTime() - p.start.getTime()) / 60_000);
  const durations = await tx.services_durations.findMany({
    where: { duration: { in: [...new Set(proposed.map(minutesOf))] } },
    select: { id: true, duration: true },
  });
  const durationId = new Map(durations.map((d) => [Number(d.duration), d.id]));
  const serviceIds = ids(proposed.map((p) => p.serviceId ?? null));
  const pricesByDay = new Map<string, Awaited<ReturnType<typeof pricesOn>>>();
  const tariff = async (p: ProposedBooking, day: string): Promise<number | null> => {
    const dId = durationId.get(minutesOf(p));
    if (!p.serviceId || !dId) return null;
    if (!pricesByDay.has(day)) pricesByDay.set(day, serviceIds.length ? await pricesOn(tx, day, serviceIds) : new Map());
    return pricesByDay.get(day)!.get(priceKey(p.serviceId, dId))?.price ?? null;
  };

  const uses: VoucherUse[] = [];
  for (const r of wanted) {
    const v = byCode.get(r.code);
    const booking = proposed.find((p) => p.key === r.bookingKey)!;
    if (!v) continue;
    const soldAt = soldAtOf(v);
    const others = [
      ...appliedUses
        .filter((u) => booking.id && u.booking_id === booking.id && u.voucher_id !== v.id)
        .map((u) => appliedById.get(u.voucher_id))
        .filter((o): o is NonNullable<typeof o> => !!o)
        .map((o) => ({ code: o.code, soldAt: soldAtOf(o) })),
      ...wanted
        .filter((o) => o.bookingKey === r.bookingKey && o.code !== r.code)
        .map((o) => byCode.get(o.code))
        .filter((o): o is NonNullable<typeof o> => !!o)
        .map((o) => ({ code: o.code, soldAt: soldAtOf(o) })),
    ];
    uses.push({
      bookingKey: r.bookingKey,
      amount: r.amount,
      voucher: {
        id: v.id,
        code: v.code,
        balance: Number(v.balance ?? 0),
        soldAt,
        expiration: v.expiration_date,
        serviceName: v.services_names?.name ?? null,
        durationMinutes: v.duration_minutes,
        notes: v.notes,
      },
      booking: { serviceName: booking.serviceName ?? null, start: booking.start, end: booking.end, price: booking.price ?? null },
      otherVouchers: [...new Map(others.map((o) => [o.code, o])).values()],
      tariffOnSaleDay: v.created_at ? await tariff(booking, businessDay(soldAt)) : null,
      tariffOnBookingDay: await tariff(booking, businessDay(booking.start)),
    });
  }
  return uses;
}

/**
 * Serializes saves that touch the same therapists, so two receptionists can't both pass the overlap
 * check for the same therapist at the same moment. The locks end with the transaction.
 */
async function lockTherapists(tx: Prisma.TransactionClient, proposed: ProposedBooking[]) {
  for (const id of ids(proposed.map((p) => p.therapistId)).sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`therapist:${id}`}, 0))`;
  }
}

/**
 * Runs the rules of an action on the bookings about to be saved, inside the save transaction.
 * Throws BusinessRuleBlockedError when a rule blocks, BusinessRuleWarningsError when there are
 * warnings the receptionist hasn't accepted. Otherwise returns the notes of the accepted warnings,
 * by booking key, to add to what is saved.
 */
export async function checkBookingRules(
  tx: Prisma.TransactionClient,
  action: BusinessAction,
  proposed: ProposedBooking[],
  opts: { originals?: ProposedBooking[]; accepted?: string[]; voucherUses?: RequestedVoucherUse[] } = {},
): Promise<Record<string, string[]>> {
  await lockTherapists(tx, proposed);
  const ctx = await loadContext(tx, action, proposed, opts.originals ?? []);
  ctx.voucherUses = await loadVoucherUses(tx, opts.voucherUses ?? [], proposed);
  return settleFindings(evaluateRules(ctx), opts.accepted ?? []);
}

/**
 * The voucher rules for paying a saved booking with vouchers (action payBooking). Same answers as
 * checkBookingRules: throws for warnings not accepted, else returns the notes for the booking, under
 * the booking's key.
 */
export async function checkVoucherUses(
  tx: Prisma.TransactionClient,
  booking: ProposedBooking,
  uses: RequestedVoucherUse[],
  accepted: string[],
): Promise<Record<string, string[]>> {
  const ctx: RuleContext = {
    action: "payBooking",
    proposed: [booking],
    originals: [],
    saved: [],
    recentDayMinutes: {},
    therapistNames: {},
    voucherUses: await loadVoucherUses(tx, uses, [booking]),
  };
  return settleFindings(evaluateRules(ctx), accepted);
}

/**
 * The rules for a voucher being sold (action createVoucher). Throws for warnings not accepted, else
 * returns the lines to add to the voucher's own notes.
 */
export function checkVoucherSale(sale: VoucherSale, accepted: string[]): string[] {
  const ctx: RuleContext = {
    action: "createVoucher",
    proposed: [],
    originals: [],
    saved: [],
    recentDayMinutes: {},
    therapistNames: {},
    voucherSale: sale,
  };
  return settleFindings(evaluateRules(ctx), accepted)[VOUCHER_NOTE_KEY] ?? [];
}

/**
 * For the therapist dropdown of the booking forms: for each candidate therapist, her hours that day
 * and what the rules would say if this booking were hers. One load of the data for all candidates,
 * then the rules run once per candidate, each on her own.
 */
export async function therapistHints(
  tx: Prisma.TransactionClient,
  action: BusinessAction,
  therapistIds: string[],
  base: Omit<ProposedBooking, "therapistId">,
  original: ProposedBooking | null,
): Promise<Record<string, TherapistHint>> {
  const candidates: ProposedBooking[] = therapistIds.map((id) => ({ ...base, therapistId: id }));
  const originals = original ? [original] : [];
  const shared = await loadContext(tx, action, candidates, originals);
  const day = businessDay(base.start);

  const hints: Record<string, TherapistHint> = {};
  for (const c of candidates) {
    const findings = evaluateRules({ ...shared, proposed: [c] });
    hints[c.therapistId!] = {
      dayMinutes: totalMinutes(
        shared.saved
          .filter((s) => s.therapistId === c.therapistId && businessDay(s.start) === day)
          .map((s) => toSpan(s.start, s.end)),
      ),
      busy: findings.some((f) => f.ruleId === "therapistOverlap"),
      warnings: [...new Set(findings.filter((f) => f.level === "warn").map((f) => f.ruleId))],
    };
  }
  return hints;
}

/** The accepted warning keys sent by a form, cleaned. */
export function acceptedKeys(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((k): k is string => typeof k === "string").slice(0, 50) : [];
}
