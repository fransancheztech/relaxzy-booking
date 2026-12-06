import type { Prisma } from "generated/prisma";
import { therapistDisplayName } from "@/utils/therapistName";
import { evaluateRules, settleFindings } from "./evaluate";
import { DAILY_LIMIT } from "./config";
import { businessDay, dayBefore, dayEnd, dayStart, toSpan, totalMinutes } from "./calc/day";
import { counts } from "./rules/shared";
import type { BusinessAction, Finding, ProposedBooking, RuleContext, SavedBooking, TherapistHint } from "./types";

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
  opts: { originals?: ProposedBooking[]; accepted?: string[] } = {},
): Promise<Record<string, string[]>> {
  await lockTherapists(tx, proposed);
  const findings = await findBookingRules(tx, action, proposed, opts.originals ?? []);
  return settleFindings(findings, opts.accepted ?? []);
}

/** The findings alone, without deciding anything (for checks that don't save). */
export async function findBookingRules(
  tx: Prisma.TransactionClient,
  action: BusinessAction,
  proposed: ProposedBooking[],
  originals: ProposedBooking[] = [],
): Promise<Finding[]> {
  return evaluateRules(await loadContext(tx, action, proposed, originals));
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
