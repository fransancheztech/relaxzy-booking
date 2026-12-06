import type { Prisma } from "generated/prisma";
import { priceKey, pricesOn } from "./prices";

// The treatments with the durations each one offers (services_details) and their price on a given
// business day (services_prices). Shared by the services routes; the shape is what the forms expect.

export const catalogSelect = {
  id: true,
  name: true,
  short_name: true,
  notes: true,
  created_at: true,
  services_details: {
    where: { deleted_at: null, services_durations: { deleted_at: null } },
    orderBy: { services_durations: { duration: "asc" } },
    select: {
      id: true,
      notes: true,
      services_durations: { select: { id: true, duration: true, notes: true } },
    },
  },
} as const satisfies Prisma.services_namesSelect;

type CatalogService = Prisma.services_namesGetPayload<{ select: typeof catalogSelect }>;

export type CatalogDuration = {
  service_details_id: string;
  duration_id: string;
  duration_minutes: number;
  duration_notes: string | null;
  /** The price on the requested day; null when no price is known for that day. */
  price: number | null;
  /** The day that price applies from. */
  price_since: string | null;
  notes: string | null;
};

/** Adds each duration's price on `day` to services loaded with catalogSelect. */
export async function withPrices(db: Prisma.TransactionClient, services: CatalogService[], day: string) {
  const prices = await pricesOn(db, day, services.map((s) => s.id));
  return services.map((service) => ({
    id: service.id,
    name: service.name,
    short_name: service.short_name,
    notes: service.notes,
    created_at: service.created_at,
    durations: service.services_details.map((detail): CatalogDuration => {
      const p = prices.get(priceKey(service.id, detail.services_durations.id));
      return {
        service_details_id: detail.id,
        duration_id: detail.services_durations.id,
        duration_minutes: Number(detail.services_durations.duration),
        duration_notes: detail.services_durations.notes,
        price: p?.price ?? null,
        price_since: p?.validFrom ?? null,
        notes: detail.notes,
      };
    }),
  }));
}
