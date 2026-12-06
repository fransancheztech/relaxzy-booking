import { DateTime } from "luxon";

// Days stored in DATE columns (services_prices.valid_from, therapist_periods.starts_on…) travel as
// YYYY-MM-DD strings in the app. Prisma hands a DATE over as midnight UTC of that day, and expects the
// same back. These convert at that edge, with no time zone involved.

/** A real calendar day written as YYYY-MM-DD. */
export const isIsoDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && DateTime.fromISO(v, { zone: "utc" }).isValid;

/** YYYY-MM-DD → the Date Prisma expects for a DATE column. */
export const isoDayToDb = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** A DATE column's value → YYYY-MM-DD. */
export const dbToIsoDay = (d: Date) => d.toISOString().slice(0, 10);
