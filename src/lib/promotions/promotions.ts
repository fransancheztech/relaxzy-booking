import { promotion_applies_to, type Prisma } from "generated/prisma";
import { dbToIsoDay, isIsoDay, isoDayToDb } from "@/utils/dbDate";

// The promotions chronology (table promotions, prisma/manual-migrations/2026-12-07-promotions.sql;
// plans/2026-12-06-promotions.md): past, present and future promotions and their dates. Information
// only: bookings and vouchers don't reference it, and no price is worked out from it. Admins and
// receptionists read it; only admins maintain it (user, 2026-12-07).

type Db = Prisma.TransactionClient;

export type PromotionAppliesTo = promotion_applies_to;
export const APPLIES_TO = Object.values(promotion_applies_to) as PromotionAppliesTo[];

/** Who may see the promotions: admins and receptionists, not therapists. */
export const canUsePromotions = (role: string | null) => role === "admin" || role === "receptionist";

/** Who may add, change or delete them: admins only (user, 2026-12-07). */
export const canEditPromotions = (role: string | null) => role === "admin";

export type Promotion = {
  id: string;
  name: string;
  applies_to: PromotionAppliesTo;
  starts_on: string;
  /** null while it has no end. */
  ends_on: string | null;
  detail: string | null;
  guideline_id: string | null;
};

/** A day the price list changed (from the price history), for the timeline. */
export type PriceChangeDay = {
  day: string;
  changes: { service: string; minutes: number; from: number; to: number }[];
};

export type GuidelineOption = { id: string; titles: Record<string, string> };

export type PromotionInput = Omit<Promotion, "id">;

/** Why a promotion can't be saved. `code` is translated by the page. */
export class PromotionError extends Error {
  constructor(
    public code:
      | "PROMOTION_NAME"
      | "PROMOTION_APPLIES_TO"
      | "PROMOTION_START"
      | "PROMOTION_END"
      | "PROMOTION_END_BEFORE_START"
      | "PROMOTION_GUIDELINE"
      | "PROMOTION_NOT_FOUND",
  ) {
    super(code);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Reads and checks a promotion from a request body. */
export async function readPromotionInput(db: Db, body: Record<string, unknown>): Promise<PromotionInput> {
  const name = text(body.name, 120);
  if (!name) throw new PromotionError("PROMOTION_NAME");
  const appliesTo = body.applies_to as PromotionAppliesTo;
  if (!APPLIES_TO.includes(appliesTo)) throw new PromotionError("PROMOTION_APPLIES_TO");
  if (!isIsoDay(body.starts_on)) throw new PromotionError("PROMOTION_START");
  const ends = body.ends_on === undefined || body.ends_on === null || body.ends_on === "" ? null : body.ends_on;
  if (ends !== null && !isIsoDay(ends)) throw new PromotionError("PROMOTION_END");
  if (ends !== null && ends < body.starts_on) throw new PromotionError("PROMOTION_END_BEFORE_START");

  const guidelineId = typeof body.guideline_id === "string" && body.guideline_id ? body.guideline_id : null;
  if (guidelineId) {
    const found = UUID.test(guidelineId) && (await db.guidelines.count({ where: { id: guidelineId, deleted_at: null } })) > 0;
    if (!found) throw new PromotionError("PROMOTION_GUIDELINE");
  }

  return {
    name,
    applies_to: appliesTo,
    starts_on: body.starts_on,
    ends_on: ends,
    detail: text(body.detail, 2000),
    guideline_id: guidelineId,
  };
}

export const promotionData = (p: PromotionInput) => ({
  name: p.name,
  applies_to: p.applies_to,
  starts_on: isoDayToDb(p.starts_on),
  ends_on: p.ends_on ? isoDayToDb(p.ends_on) : null,
  detail: p.detail,
  guideline_id: p.guideline_id,
});

/** Every promotion, oldest first. */
export async function listPromotions(db: Db): Promise<Promotion[]> {
  const rows = await db.promotions.findMany({
    where: { deleted_at: null },
    orderBy: [{ starts_on: "asc" }, { created_at: "asc" }],
    select: { id: true, name: true, applies_to: true, starts_on: true, ends_on: true, detail: true, guideline_id: true },
  });
  return rows.map((r) => ({
    ...r,
    starts_on: dbToIsoDay(r.starts_on),
    ends_on: r.ends_on ? dbToIsoDay(r.ends_on) : null,
  }));
}

/**
 * The days the price list changed, read from the price history (services_prices): every row that
 * replaces an earlier price of the same treatment and duration. The first known price of each one
 * isn't a change (it's where the history starts).
 */
export async function priceChangeDays(db: Db): Promise<PriceChangeDay[]> {
  const rows = await db.services_prices.findMany({
    where: { deleted_at: null },
    orderBy: [{ service_name_id: "asc" }, { service_duration_id: "asc" }, { valid_from: "asc" }],
    select: {
      service_name_id: true,
      service_duration_id: true,
      price: true,
      valid_from: true,
      services_names: { select: { name: true } },
      services_durations: { select: { duration: true } },
    },
  });
  const byDay = new Map<string, PriceChangeDay["changes"]>();
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const r = rows[i];
    if (prev.service_name_id !== r.service_name_id || prev.service_duration_id !== r.service_duration_id) continue;
    const day = dbToIsoDay(r.valid_from);
    const list = byDay.get(day) ?? [];
    list.push({
      service: r.services_names.name,
      minutes: Number(r.services_durations.duration),
      from: Number(prev.price),
      to: Number(r.price),
    });
    byDay.set(day, list);
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, changes]) => ({ day, changes }));
}

/** The guidelines a promotion can link to, with their title in each language. */
export async function guidelineOptions(db: Db): Promise<GuidelineOption[]> {
  const rows = await db.guidelines.findMany({
    where: { deleted_at: null, guideline_translations: { some: {} } },
    select: { id: true, guideline_translations: { select: { language: true, title: true } } },
  });
  return rows.map((g) => ({
    id: g.id,
    titles: Object.fromEntries(
      g.guideline_translations.filter((t) => t.title).map((t) => [t.language, t.title as string]),
    ),
  }));
}
