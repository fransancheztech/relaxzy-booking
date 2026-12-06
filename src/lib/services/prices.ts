import type { Prisma } from "generated/prisma";
import { businessTodayIso } from "@/utils/businessTime";

// What each treatment and duration costs, over time: the services_prices table
// (prisma/manual-migrations/2026-12-06-service-price-history.sql). One row per price change: a price
// applies from its valid_from (a business day, YYYY-MM-DD) until the next row's. Before the first
// row the price is unknown. Today's price is just the price on today's date: this is the only place
// prices live (user, 2026-12-06). Vouchers sold under an older price list keep their old prices, so
// any check about a voucher asks for the price on its sale date, never for today's.

type Db = Prisma.TransactionClient;

export type PriceOnDay = { price: number; validFrom: string };

export type PricePeriod = {
  id: string;
  serviceDurationId: string;
  minutes: number;
  price: number;
  validFrom: string;
  /** Last day of this price (the day before the next change); null for the current price. */
  validTo: string | null;
  notes: string | null;
};

/** Why a price change can't be saved. `code` is translated by the Services forms. */
export class PriceChangeError extends Error {
  constructor(
    public code: "PRICE_DATE_INVALID" | "PRICE_DATE_FUTURE" | "PRICE_DATE_BEFORE_CURRENT" | "PRICE_DATE_OUT_OF_ORDER" | "PRICE_INVALID" | "PRICE_NOT_FOUND",
    public params: Record<string, string | number | null> = {},
  ) {
    super(code);
  }
}

export const priceKey = (serviceNameId: string, serviceDurationId: string) =>
  `${serviceNameId}|${serviceDurationId}`;

// valid_from is a DATE column: Prisma hands it over as midnight UTC of that day.
const toDbDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);
const dayBefore = (day: string) => fromDbDate(new Date(toDbDate(day).getTime() - 86_400_000));

/** A real calendar day written as YYYY-MM-DD. */
export const isIsoDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toDbDate(v).getTime()) && fromDbDate(toDbDate(v)) === v;

/** The price of every treatment and duration on a business day, by priceKey. Missing = unknown that day. */
export async function pricesOn(db: Db, day: string, serviceNameIds?: string[]): Promise<Map<string, PriceOnDay>> {
  const rows = await db.services_prices.findMany({
    where: {
      deleted_at: null,
      valid_from: { lte: toDbDate(day) },
      ...(serviceNameIds ? { service_name_id: { in: serviceNameIds } } : {}),
    },
    orderBy: { valid_from: "desc" },
    select: { service_name_id: true, service_duration_id: true, price: true, valid_from: true },
  });
  const prices = new Map<string, PriceOnDay>();
  for (const r of rows) {
    const key = priceKey(r.service_name_id, r.service_duration_id);
    if (!prices.has(key)) prices.set(key, { price: Number(r.price), validFrom: fromDbDate(r.valid_from) });
  }
  return prices;
}

/** Every price a treatment has had, by duration and then date. */
export async function priceHistory(db: Db, serviceNameId: string): Promise<PricePeriod[]> {
  const rows = await db.services_prices.findMany({
    where: { service_name_id: serviceNameId, deleted_at: null },
    orderBy: [{ services_durations: { duration: "asc" } }, { valid_from: "asc" }],
    select: {
      id: true, service_duration_id: true, price: true, valid_from: true, notes: true,
      services_durations: { select: { duration: true } },
    },
  });
  return rows.map((r, i) => {
    const next = rows[i + 1];
    const sameDuration = next && next.service_duration_id === r.service_duration_id;
    return {
      id: r.id,
      serviceDurationId: r.service_duration_id,
      minutes: Number(r.services_durations.duration),
      price: Number(r.price),
      validFrom: fromDbDate(r.valid_from),
      validTo: sameDuration ? dayBefore(fromDbDate(next.valid_from)) : null,
      notes: r.notes,
    };
  });
}

function checkDay(day: string) {
  if (!isIsoDay(day)) throw new PriceChangeError("PRICE_DATE_INVALID");
  // Only today or earlier (user, 2026-12-06). A future date would need the change applied on its day.
  if (day > businessTodayIso()) throw new PriceChangeError("PRICE_DATE_FUTURE");
}

function checkPrice(price: number) {
  if (!Number.isFinite(price) || price <= 0) throw new PriceChangeError("PRICE_INVALID");
}

/**
 * Records that a treatment and duration costs `price` from `validFrom` on. Nothing is written when
 * that is already its current price. On the day of its latest change, that change's price is
 * corrected. Before its latest change it's refused: that is correcting the past, done in the history.
 */
export async function setPriceFrom(
  tx: Db,
  { serviceNameId, serviceDurationId, price, validFrom }: { serviceNameId: string; serviceDurationId: string; price: number; validFrom: string },
): Promise<void> {
  checkPrice(price);
  const latest = await tx.services_prices.findFirst({
    where: { service_name_id: serviceNameId, service_duration_id: serviceDurationId, deleted_at: null },
    orderBy: { valid_from: "desc" },
    select: { id: true, price: true, valid_from: true },
  });
  if (latest && Number(latest.price) === price) return;
  checkDay(validFrom);

  if (latest) {
    const latestDay = fromDbDate(latest.valid_from);
    if (validFrom < latestDay) throw new PriceChangeError("PRICE_DATE_BEFORE_CURRENT", { current: latestDay });
    if (validFrom === latestDay) {
      await tx.services_prices.update({ where: { id: latest.id }, data: { price, updated_at: new Date() } });
      await syncDetailPrice(tx, serviceNameId, serviceDurationId);
      return;
    }
  }
  await tx.services_prices.create({
    data: { service_name_id: serviceNameId, service_duration_id: serviceDurationId, price, valid_from: toDbDate(validFrom) },
  });
  await syncDetailPrice(tx, serviceNameId, serviceDurationId);
}

/**
 * Corrects a past price change: its price, or the day it applied from. The day must stay between
 * the changes before and after it, so the order of the prices never changes.
 */
export async function correctPriceChange(
  tx: Db,
  serviceNameId: string,
  id: string,
  { price, validFrom }: { price?: number; validFrom?: string },
): Promise<void> {
  const row = await tx.services_prices.findFirst({
    where: { id, service_name_id: serviceNameId, deleted_at: null },
    select: { id: true, service_duration_id: true },
  });
  if (!row) throw new PriceChangeError("PRICE_NOT_FOUND");
  if (price !== undefined) checkPrice(price);

  if (validFrom !== undefined) {
    checkDay(validFrom);
    const siblings = await tx.services_prices.findMany({
      where: { service_name_id: serviceNameId, service_duration_id: row.service_duration_id, deleted_at: null },
      orderBy: { valid_from: "asc" },
      select: { id: true, valid_from: true },
    });
    const i = siblings.findIndex((s) => s.id === id);
    const prev = i > 0 ? fromDbDate(siblings[i - 1].valid_from) : null;
    const next = i < siblings.length - 1 ? fromDbDate(siblings[i + 1].valid_from) : null;
    if ((prev && validFrom <= prev) || (next && validFrom >= next)) {
      throw new PriceChangeError("PRICE_DATE_OUT_OF_ORDER", { after: prev, before: next });
    }
  }

  await tx.services_prices.update({
    where: { id },
    data: {
      ...(price !== undefined ? { price } : {}),
      ...(validFrom !== undefined ? { valid_from: toDbDate(validFrom) } : {}),
      updated_at: new Date(),
    },
  });
  await syncDetailPrice(tx, serviceNameId, row.service_duration_id);
}

/**
 * TEMPORARY, until services_details.price is dropped (see
 * prisma/manual-migrations/2026-12-06-services-details-price-optional.sql): keeps the old column equal
 * to today's price, for the app version still deployed that reads it. Nothing in this code reads it.
 */
async function syncDetailPrice(tx: Db, serviceNameId: string, serviceDurationId: string) {
  const today = (await pricesOn(tx, businessTodayIso(), [serviceNameId])).get(priceKey(serviceNameId, serviceDurationId));
  if (!today) return;
  await tx.services_details.updateMany({
    where: { service_name_id: serviceNameId, service_duration_id: serviceDurationId },
    data: { price: today.price },
  });
}
