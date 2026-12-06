import { therapist_period_kind, type Prisma } from "generated/prisma";
import { dbToIsoDay, isIsoDay, isoDayToDb } from "@/utils/dbDate";

// Therapist work periods (therapist_periods, see
// prisma/manual-migrations/2026-12-06-therapist-periods.sql): when each therapist was under contract
// and which other days she worked off contract (a trial or occasional help goes in the note).
// Information for admins only: it never blocks or warns anything in bookings (user, 2026-12-06), and
// it doesn't replace "active".

export type TherapistPeriodKind = therapist_period_kind;
export const PERIOD_KINDS = Object.values(therapist_period_kind) as TherapistPeriodKind[];

/** A period as the app sends it: days as YYYY-MM-DD, ends_on null while open. */
export type TherapistPeriod = {
  id: string;
  kind: TherapistPeriodKind;
  starts_on: string;
  ends_on: string | null;
  notes: string | null;
};

export type PeriodInput = { kind: TherapistPeriodKind; starts_on: string; ends_on: string | null; notes: string | null };

/** Why a period can't be saved. `code` is translated by the therapist form. */
export class PeriodError extends Error {
  constructor(
    public code: "PERIOD_INVALID_KIND" | "PERIOD_INVALID_START" | "PERIOD_INVALID_END" | "PERIOD_END_BEFORE_START" | "PERIOD_NOT_FOUND",
  ) {
    super(code);
  }
}

/** Reads and checks a period from a request body. */
export function readPeriodInput(body: Record<string, unknown>): PeriodInput {
  const kind = body.kind as TherapistPeriodKind;
  if (!PERIOD_KINDS.includes(kind)) throw new PeriodError("PERIOD_INVALID_KIND");
  if (!isIsoDay(body.starts_on)) throw new PeriodError("PERIOD_INVALID_START");
  const ends = body.ends_on === undefined || body.ends_on === null || body.ends_on === "" ? null : body.ends_on;
  if (ends !== null && !isIsoDay(ends)) throw new PeriodError("PERIOD_INVALID_END");
  if (ends !== null && ends < body.starts_on) throw new PeriodError("PERIOD_END_BEFORE_START");
  const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 1000) : null;
  return { kind, starts_on: body.starts_on, ends_on: ends, notes };
}

export const periodData = (p: PeriodInput) => ({
  kind: p.kind,
  starts_on: isoDayToDb(p.starts_on),
  ends_on: p.ends_on ? isoDayToDb(p.ends_on) : null,
  notes: p.notes,
});

/** A therapist's periods, oldest first. */
export async function listPeriods(db: Prisma.TransactionClient, therapistId: string): Promise<TherapistPeriod[]> {
  const rows = await db.therapist_periods.findMany({
    where: { therapist_id: therapistId, deleted_at: null },
    orderBy: [{ starts_on: "asc" }, { created_at: "asc" }],
    select: { id: true, kind: true, starts_on: true, ends_on: true, notes: true },
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    starts_on: dbToIsoDay(r.starts_on),
    ends_on: r.ends_on ? dbToIsoDay(r.ends_on) : null,
    notes: r.notes,
  }));
}
