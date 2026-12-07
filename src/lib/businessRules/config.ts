// Every value the business rules use, in one place. They come from the guidelines in the app
// (BOOKINGS RULES, GUÍA DE BONOS Y TARJETAS REGALO). When a guideline changes, change it here.
// See plans/2026-12-06-booking-rule-guardrails.md. Times are business time (Europe/Madrid),
// in minutes after midnight; durations in minutes; days as YYYY-MM-DD.

/** Working hours: from 11:00, last massage starting at 19:30, everyone finished by 20:00. */
export const WORKING_HOURS = {
  open: 11 * 60,
  latestStart: 19 * 60 + 30,
  close: 20 * 60,
} as const;

type InARowRow = { minDayMinutes: number; maxInARow: number };

/**
 * Maximum massage time in a row, by the therapist's total hours booked that day, with the day each
 * version of the rule started. Read each table top to bottom: the first row whose `minDayMinutes`
 * the day reaches wins. Older days keep the rule of their time (Stats over past months).
 */
export const IN_A_ROW_RULES: { since: string; limits: InARowRow[]; exceptions: boolean }[] = [
  // Until 05/12/2026: at most 3 h in a row, whatever the day's total.
  { since: "2000-01-01", limits: [{ minDayMinutes: 0, maxInARow: 3 * 60 }], exceptions: false },
  // BOOKINGS RULES updated 06/12/2026: 7 h or more → 3 h; more than 4 h and less than 7 h → 3 h 30;
  // 4 h or less → 4 h, with the two exceptions below.
  {
    since: "2026-12-06",
    limits: [
      { minDayMinutes: 7 * 60, maxInARow: 3 * 60 },
      { minDayMinutes: 4 * 60 + 1, maxInARow: 3 * 60 + 30 },
      { minDayMinutes: 0, maxInARow: 4 * 60 },
    ],
    exceptions: true,
  },
];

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
  window: { start: 12 * 60 + 30, end: 15 * 60 },
  preferred: { start: 13 * 60, end: 14 * 60 + 30 },
} as const;

/** Every therapist over 6 h for 7 days in a row: tell Chalida or Fran (a sign of missing staff). Shown in Stats. */
export const TEAM_OVERLOAD = { minutes: 6 * 60, days: 7 } as const;

/** Massage beds in the shop: more simultaneous massages than this can't really happen. */
export const BEDS = 5;

/** Voucher rules (GUÍA DE BONOS Y TARJETAS REGALO). */
export const VOUCHER_RULES = {
  /** The 7-day, use-whole and non-combinable rules apply to vouchers sold from this day. */
  newSystemSince: "2026-11-01",
  /** A voucher can be used from this many days after its sale. */
  usableAfterDays: 7,
  /** Treatments no voucher can be sold for or used on. */
  excludedServices: ["Deep Tissue"],
  /** A voucher's note says from when it can be used, e.g. "Promo -7,50 € · canjeable desde 15/11/2026". */
  saleNoteMarker: "canjeable desde",
} as const;

/** "55 €", "7,50 €": money in a note or a message, the Spanish way. */
export const euros = (n: number) =>
  `${Number.isInteger(n) ? n : n.toFixed(2).replace(".", ",")} €`;

/** "3 h 30", "3 h", "45 min". */
export const hoursText = (minutes: number) => {
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (!h) return `${rest} min`;
  return rest ? `${h} h ${String(rest).padStart(2, "0")}` : `${h} h`;
};

/**
 * Lines added to a booking's notes when the receptionist goes ahead despite a warning, in Spanish
 * like the rest of the notes. The first two also mark that the day's exception has been used, so
 * the rules find them again (NOTE_MARKERS).
 */
export const NOTES = {
  extendedBlock: (len: number, from: string, to: string) => `⚠ Bloque extendido (${hoursText(len)} seguidas, ${from}–${to})`,
  shorterGap: (at: string[]) => `⚠ Hueco de 10 min (${at.join(", ")})`,
  overInARow: (len: number, from: string, to: string) => `⚠ Sobre el límite seguido (${hoursText(len)}, ${from}–${to})`,
  dailyExtended: () => `⚠ 7 h 30 en el día`,
  dailyOver: (total: number) => `⚠ Más de lo permitido en el día (${hoursText(total)})`,
  outsideHours: (from: string, to: string) => `⚠ Fuera de horario (${from}–${to})`,
  noMealBreak: () => `⚠ Sin hueco para comer`,
  mealOutsidePreferred: () => `⚠ Comida fuera de 13:00–14:30`,
  requestedTherapistChanged: (from: string, to: string) => `⚠ Cambio de la terapeuta pedida (${from} → ${to})`,
  beds: (count: number, at: string) => `⚠ ${count} masajes a la vez (${at})`,
  // A voucher applied to the booking.
  voucherDeepTissue: (code: string) => `⚠ Bono ${code} usado en Tejido Profundo`,
  voucherNotWhole: (code: string) => `⚠ Bono ${code} no usado entero`,
  voucherSecond: (code: string) => `⚠ Segundo bono en la reserva (${code})`,
  voucherEarly: (code: string) => `⚠ Bono ${code} usado antes de su fecha`,
  voucherExpired: (code: string) => `⚠ Bono ${code} caducado`,
  voucherOldPrice: (expected: number) => `⚠ Precio distinto al de la tarifa de compra del bono (${euros(expected)})`,
  voucherOnDiscountedBooking: (code: string, price: number, expected: number) =>
    `⚠ Bono ${code} en reserva con descuento (${euros(price)} en vez de ${euros(expected)})`,
  // On the voucher itself, when it is sold.
  voucherSaleDeepTissue: () => `⚠ Bono de Tejido Profundo`,
};

/** How a used exception is recognised in the notes of a therapist's other bookings that day. */
export const NOTE_MARKERS = {
  extendedBlock: "⚠ Bloque extendido",
  shorterGap: "⚠ Hueco de 10 min",
} as const;

/** The in-a-row rule that applies on a day. */
export function inARowRuleOn(day: string) {
  return [...IN_A_ROW_RULES].reverse().find((r) => day >= r.since) ?? IN_A_ROW_RULES[0];
}

/** Maximum minutes in a row on a day, for a therapist with that many minutes booked. */
export function inARowLimit(day: string, dayMinutes: number): number {
  const rule = inARowRuleOn(day);
  return (rule.limits.find((row) => dayMinutes >= row.minDayMinutes) ?? rule.limits[rule.limits.length - 1]).maxInARow;
}
