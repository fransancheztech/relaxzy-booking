import { z } from "zod";
import { DateTime } from "luxon";
import type { Prisma } from "generated/prisma";
import { BUSINESS_TIMEZONE } from "@/constants";
import type {
  AgendaDayDecision,
  AgendaDayDetails,
  AgendaDayProposal,
  AgendaDiff,
  AgendaReason,
  AgendaRowMatch,
  AgendaRowOutcome,
  AgendaSheetRow,
  AgendaSystemBooking,
  AgendaSystemOutcome,
} from "@/lib/review/types";
import { asDate, nameSimilarity } from "./voucherShared";
import type { Candidate, ReviewCheck } from "./types";

export const DAY_KIND = "agenda_day";

const ROW_OUTCOMES: AgendaRowOutcome[] = ["ok", "add", "wrong", "ignore"];
const SYSTEM_OUTCOMES: AgendaSystemOutcome[] = ["keep", "delete"];

const DaySchema = z.object({
  key: z.string().regex(/^\d{4}-\d{2}-\d{2}(_[a-z])?$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scan: z.string(),
  model: z.string(),
  rows: z.array(z.object({
    i: z.number().int(),
    time: z.string().nullable(),
    people: z.number().int(),
    payment: z.string(),
    status: z.string(),
  }).passthrough()),
  summary: z.object({}).passthrough(),
  checks: z.object({}).passthrough().nullable(),
  flags: z.array(z.string()),
});

const EPS = 0.01;
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v == null ? 0 : Number(v));

const toMinutes = (hhmm: string | null) => {
  const m = hhmm ? /^(\d{1,2}):(\d{2})/.exec(hhmm) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// ── System bookings ──────────────────────────────────────────────────────────

/** Every live booking between two business days, grouped by its Madrid date (YYYY-MM-DD). */
export async function loadSystemBookings(db: Prisma.TransactionClient, from: string, to: string) {
  const start = DateTime.fromISO(from, { zone: BUSINESS_TIMEZONE }).startOf("day").toJSDate();
  const end = DateTime.fromISO(to, { zone: BUSINESS_TIMEZONE }).plus({ days: 1 }).startOf("day").toJSDate();
  const rows = await db.bookings.findMany({
    where: { deleted_at: null, start_time: { gte: start, lt: end }, status: { not: "cancelled" } },
    orderBy: [{ start_time: "asc" }, { id: "asc" }],
    select: {
      id: true, start_time: true, price: true, status: true, notes: true, booking_group_id: true, therapist_id: true,
      clients: { select: { client_name: true, client_surname: true, client_phone: true } },
      services_names: { select: { name: true } },
      therapists: { select: { nickname: true, name: true } },
      payments: {
        where: { deleted_at: null },
        select: { payment_events: { where: { deleted_at: null }, select: { type: true, amount: true, method: true } } },
      },
      tips: {
        where: { deleted_at: null },
        select: { amount: true, payment_method: true, therapists: { select: { nickname: true, name: true } } },
      },
    },
  });

  const byDay = new Map<string, AgendaSystemBooking[]>();
  for (const b of rows) {
    if (!b.start_time) continue;
    const local = DateTime.fromJSDate(b.start_time).setZone(BUSINESS_TIMEZONE);
    let card = 0;
    let cash = 0;
    for (const p of b.payments) {
      for (const e of p.payment_events) {
        const signed = (e.type === "REFUND" ? -1 : 1) * num(e.amount);
        if (e.method === "credit_card") card += signed;
        else if (e.method === "cash") cash += signed;
      }
    }
    const client = [b.clients?.client_name, b.clients?.client_surname].filter(Boolean).join(" ") || "—";
    const booking: AgendaSystemBooking = {
      id: b.id,
      time: local.toFormat("HH:mm"),
      minutes: local.hour * 60 + local.minute,
      client,
      phone: b.clients?.client_phone ?? null,
      service: b.services_names?.name ?? null,
      price: b.price == null ? null : num(b.price),
      status: b.status,
      therapist: b.therapists ? (b.therapists.nickname ?? b.therapists.name) : null,
      therapist_id: b.therapist_id,
      group_id: b.booking_group_id,
      notes: b.notes ? b.notes.slice(0, 300) : null,
      card: round2(card),
      cash: round2(cash),
      tips: b.tips.map((t) => ({
        amount: num(t.amount),
        method: t.payment_method,
        therapist: t.therapists ? (t.therapists.nickname ?? t.therapists.name) : null,
      })),
    };
    const day = local.toFormat("yyyy-MM-dd");
    const list = byDay.get(day) ?? [];
    list.push(booking);
    byDay.set(day, list);
  }
  return byDay;
}

/** Therapist ids by the names the transcription uses (their nicknames). */
export async function loadTherapistIds(db: Prisma.TransactionClient) {
  const rows = await db.therapists.findMany({ where: { deleted_at: null }, select: { id: true, nickname: true } });
  return new Map(rows.filter((r) => r.nickname).map((r) => [r.nickname!.toLowerCase(), r.id]));
}

// ── Matching one sheet with its day's bookings ───────────────────────────────

/** What the row says was paid: price by method, and the tip. */
function rowMoney(r: AgendaSheetRow) {
  const price = r.price ?? 0;
  let card = 0;
  let cash = 0;
  if (r.payment === "card" || r.payment === "online") card = price;
  else if (r.payment === "cash") cash = price;
  else if (r.payment === "mixed" && r.split) { card = r.split.card; cash = r.split.cash; }
  const tip = r.tip?.amount ?? 0;
  return { price: r.payment === "none" ? 0 : price, card, cash, tip, tipMethod: r.tip?.method ?? null };
}

const bookingTotal = (b: AgendaSystemBooking) => b.card + b.cash + b.tips.reduce((s, t) => s + t.amount, 0);
const looksLikeSale = (b: AgendaSystemBooking) => /regal|stripe|bono|voucher|vale/i.test(b.notes ?? "");

/** Lower is better; null when the booking can't be this row. */
function pairScore(r: AgendaSheetRow, b: AgendaSystemBooking): number | null {
  const rt = toMinutes(r.time);
  const sim = r.name && b.client !== "—" ? nameSimilarity(r.name, b.client) : null;
  let score: number;
  if (r.voucher === "sold") {
    // The system often entered voucher sales as late bookings with "regalo" in the notes.
    if (!looksLikeSale(b) && (sim ?? 0) < 0.8) return null;
    score = rt != null && b.minutes != null ? Math.min(Math.abs(rt - b.minutes), 300) / 10 : 10;
  } else if (rt == null || b.minutes == null) {
    if ((sim ?? 0) < 0.8) return null;
    score = 15;
  } else {
    const dt = Math.abs(rt - b.minutes);
    if (dt > 30) return null;
    score = dt;
  }
  score += sim == null ? 6 : sim >= 0.8 ? 0 : 20;
  const m = rowMoney(r);
  const total = bookingTotal(b);
  const perPerson = r.people > 1 ? m.price / r.people : m.price;
  if (!(near(total, m.price) || near(total, perPerson) || near(total, m.price + m.tip) || near(total, perPerson + m.tip))) score += 8;
  return score <= 45 ? score : null;
}

function diffsOf(r: AgendaSheetRow, bookings: AgendaSystemBooking[]): AgendaDiff[] {
  const diffs = new Set<AgendaDiff>();
  const m = rowMoney(r);
  const sysCard = bookings.reduce((s, b) => s + b.card, 0);
  const sysCash = bookings.reduce((s, b) => s + b.cash, 0);
  const sysTips = bookings.reduce((s, b) => s + b.tips.reduce((x, t) => x + t.amount, 0), 0);
  const sysTotal = sysCard + sysCash + sysTips;
  if (r.payment !== "unknown") {
    if (!near(sysTotal, m.price) && !near(sysTotal, m.price + m.tip)) diffs.add("money");
    else if (m.tip > 0 && near(sysTotal, m.price) && sysTips === 0) diffs.add("tip");
    const sheetCardOnly = (r.payment === "card" || r.payment === "online") && m.price > 0;
    const sheetCashOnly = r.payment === "cash" && m.price > 0;
    if ((sheetCardOnly && sysCash > EPS && sysCard < EPS) || (sheetCashOnly && sysCard > EPS && sysCash < EPS)) diffs.add("method");
  }
  if (bookings.length > r.people) diffs.add("people");
  return [...diffs];
}

/** Therapists the sheet names for these bookings, for the ones that have none yet. */
function assignments(r: AgendaSheetRow, bookings: AgendaSystemBooking[], ids: Map<string, string>) {
  const named = r.therapists
    .map((name) => (name ? { name, id: ids.get(name.toLowerCase()) } : null))
    .filter((x): x is { name: string; id: string } => Boolean(x?.id));
  const assign: AgendaRowMatch["assign"] = [];
  let conflict = false;
  if (!named.length) return { assign, conflict };
  bookings.forEach((b, k) => {
    // One therapist for the whole row (a single client, or a couple done in turn), else one each.
    const who = named.length === 1 ? named[0] : named[k];
    if (!who) return;
    if (b.therapist_id && b.therapist_id !== who.id) conflict = true;
    else if (!b.therapist_id) assign.push({ booking_id: b.id, therapist_id: who.id, name: who.name });
  });
  return { assign, conflict };
}

export function matchDay(day: AgendaDayDetails, system: AgendaSystemBooking[], ids: Map<string, string>): AgendaDayProposal {
  const live = day.rows.filter((r) => r.status === "normal");
  const used = new Set<string>();
  const chosen = new Map<number, AgendaSystemBooking[]>();

  // Best pairs first, each row and booking used once.
  const pairs: { r: AgendaSheetRow; b: AgendaSystemBooking; score: number }[] = [];
  for (const r of live) {
    for (const b of system) {
      const score = pairScore(r, b);
      if (score != null) pairs.push({ r, b, score });
    }
  }
  pairs.sort((x, y) => x.score - y.score || x.r.i - y.r.i);
  for (const { r, b } of pairs) {
    if (chosen.has(r.i) || used.has(b.id)) continue;
    chosen.set(r.i, [b]);
    used.add(b.id);
  }

  // Couples and groups: the other bookings of the party, at the same time, until the people or
  // the money is covered (a couple can be one booking for both, or one booking each).
  for (const r of live) {
    const list = chosen.get(r.i);
    if (!list || r.people <= 1) continue;
    const first = list[0];
    const m = rowMoney(r);
    const covered = () => list.reduce((s, b) => s + bookingTotal(b), 0) >= m.price - EPS && m.price > 0;
    const mates = system.filter((b) =>
      !used.has(b.id)
      && b.minutes != null && first.minutes != null && Math.abs(b.minutes - first.minutes) <= 5
      && (first.group_id ? b.group_id === first.group_id : true));
    for (const b of mates) {
      if (list.length >= r.people || covered()) break;
      list.push(b);
      used.add(b.id);
    }
  }

  let conflicts = false;
  const rows: AgendaRowMatch[] = day.rows.map((r) => {
    if (r.status !== "normal") return { i: r.i, kind: "skipped", booking_ids: [], diffs: [], assign: [] };
    const list = chosen.get(r.i);
    if (!list) return { i: r.i, kind: r.voucher === "sold" ? "sale" : "missing", booking_ids: [], diffs: [], assign: [] };
    const diffs = diffsOf(r, list);
    const { assign, conflict } = assignments(r, list, ids);
    if (conflict) { diffs.push("therapist"); conflicts = true; }
    return { i: r.i, kind: "matched", booking_ids: list.map((b) => b.id), diffs, assign };
  });

  const systemOnly = system.filter((b) => !used.has(b.id)).map((b) => b.id);

  const totals = { sheet_card: 0, sheet_cash: 0, system_card: 0, system_cash: 0 };
  for (const r of live) {
    const m = rowMoney(r);
    totals.sheet_card += m.card + (m.tipMethod === "card" ? m.tip : 0);
    totals.sheet_cash += m.cash;
  }
  for (const b of system) {
    totals.system_card += b.card + b.tips.filter((t) => t.method === "credit_card").reduce((s, t) => s + t.amount, 0);
    totals.system_cash += b.cash;
  }
  for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] = round2(totals[k]);

  const reasons = new Set<AgendaReason>();
  if (day.checks?.card?.ok === false) reasons.add("card_check");
  if (day.checks?.cash?.ok === false) reasons.add("cash_check");
  if (day.checks?.hours.some((h) => !h.ok)) reasons.add("hours_check");
  if (rows.some((r) => r.kind === "missing")) reasons.add("missing");
  if (systemOnly.length) reasons.add("system_only");
  if (conflicts || rows.some((r) => r.diffs.length)) reasons.add("differences");
  if (live.some((r) => r.payment === "unknown")) reasons.add("unknown_payment");

  return { system, rows, system_only: systemOnly, reasons: [...reasons], totals };
}

/** What each row and booking defaults to on the page, and what a clean day is decided as. */
export function defaultDecision(p: AgendaDayProposal): Omit<AgendaDayDecision, "action"> {
  const rowDefault: Record<AgendaRowMatch["kind"], AgendaRowOutcome> = { matched: "ok", missing: "add", sale: "ignore", skipped: "ignore" };
  return {
    rows: p.rows.map((r) => ({ i: r.i, outcome: rowDefault[r.kind] })),
    system: p.system_only.map((id) => ({ booking_id: id, outcome: "keep" as const })),
  };
}

// ── The check ────────────────────────────────────────────────────────────────

/**
 * The transcribed paper agendas (agenda_dias.json, uploaded on the page), one item per sheet,
 * against that day's bookings. A day whose own totals and hours add up and whose rows all match
 * the system with no difference is accepted by itself (its therapists still go into the SQL).
 * Decisions are only recorded; the SQL is written from them later.
 */
export const agendaDay: ReviewCheck = {
  source: "agenda_dias.json",

  importItems(raw) {
    const parsed = z.array(DaySchema).safeParse(raw);
    if (!parsed.success) return { error: "This doesn't look like agenda_dias.json." };
    const candidates: Candidate[] = parsed.data.map((d) => ({
      item_key: d.key,
      business_date: asDate(d.date),
      details: d as unknown as Prisma.InputJsonObject,
      proposal: null,
    }));
    return { candidates };
  },

  async find(db) {
    const items = await db.review_items.findMany({ where: { kind: DAY_KIND }, select: { item_key: true, business_date: true, details: true } });
    if (!items.length) return [];
    const dates = items.map((i) => (i.details as unknown as AgendaDayDetails).date).sort();
    const [byDay, ids] = await Promise.all([
      loadSystemBookings(db, dates[0], dates[dates.length - 1]),
      loadTherapistIds(db),
    ]);
    return items.map((item): Candidate => {
      const day = item.details as unknown as AgendaDayDetails;
      // A second page of a date (key "..._b") has no bookings of its own: everything is on the first.
      const system = /_[a-z]$/.test(day.key) ? [] : byDay.get(day.date) ?? [];
      const proposal = matchDay(day, system, ids);
      return {
        item_key: item.item_key,
        business_date: item.business_date,
        details: day as unknown as Prisma.InputJsonObject,
        proposal: proposal as unknown as Prisma.InputJsonObject,
      };
    });
  },

  autoDecide(candidate) {
    const p = candidate.proposal as unknown as AgendaDayProposal | null;
    if (!p || p.reasons.length) return null;
    const decision: AgendaDayDecision = { action: "apply", ...defaultDecision(p), auto: true };
    return decision as unknown as Prisma.InputJsonObject;
  },

  async apply(_tx, item, input) {
    const p = item.proposal as unknown as AgendaDayProposal | null;
    if (!p) return { error: "STALE_ITEM", status: 409 };
    const values = input.values as { rows?: unknown; system?: unknown } | undefined;
    const rows = Array.isArray(values?.rows) ? values.rows : null;
    const system = Array.isArray(values?.system) ? values.system : [];
    if (!rows) return { error: "INVALID_INPUT", status: 400 };

    const rowIds = new Set(p.rows.map((r) => r.i));
    const bookingIds = new Set(p.system_only);
    const okRows = rows.every((r) => rowIds.has((r as { i?: number }).i ?? -1) && ROW_OUTCOMES.includes((r as { outcome?: AgendaRowOutcome }).outcome!));
    const okSystem = system.every((s) => bookingIds.has((s as { booking_id?: string }).booking_id ?? "") && SYSTEM_OUTCOMES.includes((s as { outcome?: AgendaSystemOutcome }).outcome!));
    if (!okRows || !okSystem || rows.length !== p.rows.length) return { error: "INVALID_INPUT", status: 400 };

    const decision: AgendaDayDecision = {
      action: "apply",
      rows: rows.map((r) => ({ i: (r as { i: number }).i, outcome: (r as { outcome: AgendaRowOutcome }).outcome })),
      system: system.map((s) => ({ booking_id: (s as { booking_id: string }).booking_id, outcome: (s as { outcome: AgendaSystemOutcome }).outcome })),
    };
    return { decision: decision as unknown as Prisma.InputJsonObject };
  },

  async revert() {
    return null; // nothing in the data was changed
  },

  needsFollowUp() {
    // Every day leaves something for the SQL (at least its therapists), so it stays pending
    // until that SQL has been run.
    return true;
  },
};
