import type { Prisma } from "generated/prisma";
import { dbToIsoDay, isIsoDay, isoDayToDb } from "@/utils/dbDate";

// Therapist pay terms (therapist_pay_terms, prisma/manual-migrations/2026-12-07-therapist-pay-terms.sql):
// how each therapist is paid and from when. A row is the whole arrangement from valid_from until the
// therapist's next row, like the price history. Admins only. Information for now: statistics and
// past pay need the days off over time and the public holidays first (product-backlog.txt).

export type PayTerm = {
  id: string;
  valid_from: string;
  /** Last day of this arrangement (the day before the next one); null for the current one. */
  valid_to: string | null;
  monthly_net_salary: number;
  standard_hourly_commission: number;
  extra_hourly_commission: number;
  notes: string | null;
};

export type PayTermInput = Omit<PayTerm, "id" | "valid_to">;

/** Why an arrangement can't be saved. `code` is translated by the therapist form. */
export class PayTermError extends Error {
  constructor(public code: "PAY_TERM_DATE" | "PAY_TERM_DATE_TAKEN" | "PAY_TERM_AMOUNT" | "PAY_TERM_NOT_FOUND") {
    super(code);
  }
}

const dayBefore = (day: string) => dbToIsoDay(new Date(isoDayToDb(day).getTime() - 86_400_000));

const amount = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 99_999_999) throw new PayTermError("PAY_TERM_AMOUNT");
  return Math.round(n * 100) / 100;
};

/** Reads and checks an arrangement from a request body. */
export function readPayTermInput(body: Record<string, unknown>): PayTermInput {
  if (!isIsoDay(body.valid_from)) throw new PayTermError("PAY_TERM_DATE");
  return {
    valid_from: body.valid_from,
    monthly_net_salary: amount(body.monthly_net_salary ?? 0),
    standard_hourly_commission: amount(body.standard_hourly_commission ?? 0),
    extra_hourly_commission: amount(body.extra_hourly_commission ?? 0),
    notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 1000) : null,
  };
}

export const payTermData = (p: PayTermInput) => ({
  valid_from: isoDayToDb(p.valid_from),
  monthly_net_salary: p.monthly_net_salary,
  standard_hourly_commission: p.standard_hourly_commission,
  extra_hourly_commission: p.extra_hourly_commission,
  notes: p.notes,
});

/** Refuses a second arrangement on the same day for the same therapist (besides `exceptId`). */
export async function checkDayFree(db: Prisma.TransactionClient, therapistId: string, day: string, exceptId?: string) {
  const taken = await db.therapist_pay_terms.count({
    where: { therapist_id: therapistId, valid_from: isoDayToDb(day), deleted_at: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
  });
  if (taken > 0) throw new PayTermError("PAY_TERM_DATE_TAKEN");
}

/** A therapist's arrangements, oldest first, each with the day it ends. */
export async function listPayTerms(db: Prisma.TransactionClient, therapistId: string): Promise<PayTerm[]> {
  const rows = await db.therapist_pay_terms.findMany({
    where: { therapist_id: therapistId, deleted_at: null },
    orderBy: { valid_from: "asc" },
    select: {
      id: true, valid_from: true, monthly_net_salary: true, standard_hourly_commission: true,
      extra_hourly_commission: true, notes: true,
    },
  });
  return rows.map((r, i) => ({
    id: r.id,
    valid_from: dbToIsoDay(r.valid_from),
    valid_to: rows[i + 1] ? dayBefore(dbToIsoDay(rows[i + 1].valid_from)) : null,
    monthly_net_salary: Number(r.monthly_net_salary),
    standard_hourly_commission: Number(r.standard_hourly_commission),
    extra_hourly_commission: Number(r.extra_hourly_commission),
    notes: r.notes,
  }));
}
