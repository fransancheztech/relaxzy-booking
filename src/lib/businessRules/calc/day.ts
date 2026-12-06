import { DateTime } from "luxon";
import { BUSINESS_TIMEZONE } from "@/constants";

// Calculations over one business day, in minutes after midnight (Europe/Madrid).

export type Span = { start: number; end: number };

const local = (d: Date) => DateTime.fromJSDate(d).setZone(BUSINESS_TIMEZONE);

/** The business day of an instant, YYYY-MM-DD. */
export const businessDay = (d: Date) => local(d).toISODate()!;

/** The day `n` days before a YYYY-MM-DD day. */
export const dayBefore = (day: string, n: number) =>
  DateTime.fromISO(day, { zone: BUSINESS_TIMEZONE }).minus({ days: n }).toISODate()!;

/** The instant a YYYY-MM-DD business day starts. */
export const dayStart = (day: string) => DateTime.fromISO(day, { zone: BUSINESS_TIMEZONE }).startOf("day").toJSDate();

/** The instant the business day after a YYYY-MM-DD day starts. */
export const dayEnd = (day: string) => DateTime.fromISO(day, { zone: BUSINESS_TIMEZONE }).plus({ days: 1 }).startOf("day").toJSDate();

/** A booking as minutes after midnight of its own business day. */
export function toSpan(start: Date, end: Date): Span {
  const s = local(start);
  const startMin = s.hour * 60 + s.minute + s.second / 60;
  return { start: startMin, end: startMin + (end.getTime() - start.getTime()) / 60_000 };
}

/** HH:mm. */
export const clock = (min: number) => {
  const m = Math.round(min);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

const sorted = (spans: Span[]) => [...spans].sort((a, b) => a.start - b.start || a.end - b.end);

/** Minutes booked, with overlapping time counted once. */
export function totalMinutes(spans: Span[]): number {
  let total = 0;
  let cur: Span | null = null;
  for (const s of sorted(spans)) {
    if (cur && s.start <= cur.end) cur.end = Math.max(cur.end, s.end);
    else {
      if (cur) total += cur.end - cur.start;
      cur = { ...s };
    }
  }
  return cur ? total + cur.end - cur.start : total;
}

/** Runs of bookings with gaps shorter than `gap` minutes between them. */
export function blocks(spans: Span[], gap: number): Span[] {
  const out: Span[] = [];
  let cur: Span | null = null;
  for (const s of sorted(spans)) {
    if (cur && s.start - cur.end < gap) cur.end = Math.max(cur.end, s.end);
    else {
      if (cur) out.push(cur);
      cur = { ...s };
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** The free stretches inside a window, between the bookings. */
export function freeWithin(spans: Span[], window: Span): Span[] {
  const free: Span[] = [];
  let at = window.start;
  for (const s of sorted(spans)) {
    if (s.end <= at) continue;
    if (s.start >= window.end) break;
    if (s.start > at) free.push({ start: at, end: Math.min(s.start, window.end) });
    at = Math.max(at, s.end);
  }
  if (at < window.end) free.push({ start: at, end: window.end });
  return free;
}

/** The most bookings running at the same time within a stretch, and when that first happens. */
export function maxConcurrent(spans: Span[], within: Span): { count: number; at: number } {
  const points = [within.start, ...spans.map((s) => s.start)].filter((p) => p >= within.start && p < within.end);
  let best = { count: 0, at: within.start };
  for (const p of points.sort((a, b) => a - b)) {
    const count = spans.filter((s) => s.start <= p && p < s.end).length;
    if (count > best.count) best = { count, at: p };
  }
  return best;
}
