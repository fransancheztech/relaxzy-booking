/** Two time ranges overlap. Back to back (one ends exactly when the other starts) is not an overlap. */
export function overlaps(a: { start: Date; end: Date }, b: { start: Date; end: Date }): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

/** A range with a real length (an invalid or empty range can't clash with anything). */
export function isValidRange(r: { start: Date; end: Date }): boolean {
  const s = r.start.getTime();
  const e = r.end.getTime();
  return Number.isFinite(s) && Number.isFinite(e) && e > s;
}
