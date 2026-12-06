import { isValidRange } from "../calc/intervals";
import { businessDay, toSpan, type Span } from "../calc/day";
import type { ProposedBooking, RuleContext } from "../types";

/** A proposed booking that counts for the rules: it has real times and isn't cancelled. */
export const counts = (p: ProposedBooking) => p.status !== "cancelled" && isValidRange(p);

/** One therapist's business day, before and after the save. */
export type TherapistDay = {
  therapistId: string;
  therapist: string;
  day: string;
  /** Her bookings that day as they were (saved ones plus the edited ones as they were). */
  before: Span[];
  /** Her bookings that day as they would be after the save. */
  after: Span[];
  /** Notes of her other bookings that day (to find exceptions already used). */
  otherNotes: string[];
  /** The proposed bookings of hers that day; findings are reported on the first. */
  proposedKeys: string[];
};

/**
 * Every therapist and business day touched by this save. Saved bookings exclude the ones being
 * edited (the loader leaves them out), so `before` adds them back as they were.
 */
export function therapistDays(ctx: RuleContext): TherapistDay[] {
  const out = new Map<string, TherapistDay>();
  for (const p of ctx.proposed) {
    if (!p.therapistId || !counts(p)) continue;
    const day = businessDay(p.start);
    const id = `${p.therapistId}|${day}`;
    let td = out.get(id);
    if (!td) {
      const saved = ctx.saved.filter((s) => s.therapistId === p.therapistId && businessDay(s.start) === day);
      td = {
        therapistId: p.therapistId,
        therapist: ctx.therapistNames[p.therapistId] ?? "—",
        day,
        before: [
          ...saved.map((s) => toSpan(s.start, s.end)),
          ...ctx.originals
            .filter((o) => o.therapistId === p.therapistId && counts(o) && businessDay(o.start) === day)
            .map((o) => toSpan(o.start, o.end)),
        ],
        after: [
          ...saved.map((s) => toSpan(s.start, s.end)),
          ...ctx.proposed
            .filter((q) => q.therapistId === p.therapistId && counts(q) && businessDay(q.start) === day)
            .map((q) => toSpan(q.start, q.end)),
        ],
        otherNotes: saved.map((s) => s.notes ?? ""),
        proposedKeys: [],
      };
      out.set(id, td);
    }
    td.proposedKeys.push(p.key);
  }
  return [...out.values()];
}

/** How many of the notes contain a marker. */
export const countMarked = (notes: string[], marker: string) =>
  notes.reduce((n, text) => n + text.split(marker).length - 1, 0);
