// Every value the business rules use, in one place. They come from the guidelines in the app
// (BOOKINGS RULES, GUÍA DE BONOS Y TARJETAS REGALO). When a guideline changes, change it here.
// See plans/2026-12-06-booking-rule-guardrails.md. Times are business time (Europe/Madrid),
// in minutes after midnight; durations in minutes.

/** Working hours: from 11:00, last massage starting at 19:30, everyone finished by 20:00. */
export const WORKING_HOURS = {
  open: 11 * 60,
  latestStart: 19 * 60 + 30,
  close: 20 * 60,
} as const;

/**
 * Maximum massage time in a row, by the therapist's total hours booked that day (BOOKINGS RULES,
 * updated 06/12/2026). Read top to bottom: the first row whose `minDayMinutes` the day reaches wins.
 *   7 h or more → 3 h; more than 4 h and less than 7 h → 3 h 30; 4 h or less → 4 h.
 */
export const IN_A_ROW_LIMITS = [
  { minDayMinutes: 7 * 60, maxInARow: 3 * 60 },
  { minDayMinutes: 4 * 60 + 1, maxInARow: 3 * 60 + 30 },
  { minDayMinutes: 0, maxInARow: 4 * 60 },
] as const;

/** Bookings closer than this count as "in a row". */
export const IN_A_ROW_GAP = 15;

/** Exceptions to the in-a-row limit, only when no other therapist or time is possible. */
export const IN_A_ROW_EXCEPTIONS = {
  /** Up to 30 min over the limit, once a day, if the gap just before or after the block is 30 min or more. */
  extendedBlock: { extraMinutes: 30, perDay: 1, gapNeeded: 30 },
  /** The 15-min gap can be 10 min, at most twice a day. */
  shorterGap: { gap: 10, perDay: 2 },
} as const;

/** Daily maximum: 7 h, or 7 h 30 on at most 2 of any 7 days. */
export const DAILY_LIMIT = {
  normal: 7 * 60,
  extended: 7 * 60 + 30,
  extendedDaysAllowed: 2,
  windowDays: 7,
} as const;

/** At least 30 min to eat, within 12:30–15:00, preferably 13:00–14:30. */
export const MEAL_BREAK = {
  minutes: 30,
  window: { from: 12 * 60 + 30, to: 15 * 60 },
  preferred: { from: 13 * 60, to: 14 * 60 + 30 },
} as const;

/** Massage beds in the shop: more simultaneous massages than this can't happen. */
export const BEDS = 5;

/** Voucher rules (GUÍA DE BONOS Y TARJETAS REGALO). */
export const VOUCHER_RULES = {
  /** The 7-day, use-whole and non-combinable rules apply to vouchers sold from this day. */
  newSystemSince: "2026-11-01",
  /** A voucher can be used from this many days after its sale. */
  usableAfterDays: 7,
  /** Treatments no voucher can be sold for or used on. */
  excludedServices: ["Deep Tissue"],
} as const;
