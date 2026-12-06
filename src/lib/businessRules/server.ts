import type { Prisma } from "generated/prisma";
import { therapistDisplayName } from "@/utils/therapistName";
import { assertNoBlocks, evaluateRules } from "./evaluate";
import { isValidRange } from "./calc/intervals";
import type { BusinessAction, ExistingBooking, Finding, ProposedBooking } from "./types";

// Server side of the business rules: loads what the rules compare against and runs them inside the
// save transaction. Only route handlers import this file.

const clientName = (c: { client_name: string | null; client_surname: string | null } | null) =>
  c ? [c.client_name, c.client_surname].filter(Boolean).join(" ") || null : null;

/**
 * The live bookings (not soft-deleted, not cancelled) of the proposed bookings' therapists that fall
 * within the proposed times, leaving out the bookings being edited, plus the therapists' names.
 */
async function loadContext(tx: Prisma.TransactionClient, proposed: ProposedBooking[]) {
  const checked = proposed.filter((p) => p.therapistId && p.status !== "cancelled" && isValidRange(p));
  const therapistIds = [...new Set(proposed.map((p) => p.therapistId).filter((id): id is string => !!id))];

  const therapists = therapistIds.length
    ? await tx.therapists.findMany({ where: { id: { in: therapistIds } }, select: { id: true, nickname: true, name: true, surname: true } })
    : [];
  const therapistNames = Object.fromEntries(therapists.map((t) => [t.id, therapistDisplayName(t)]));

  if (!checked.length) return { existing: [] as ExistingBooking[], therapistNames };

  const from = new Date(Math.min(...checked.map((p) => p.start.getTime())));
  const to = new Date(Math.max(...checked.map((p) => p.end.getTime())));
  const editedIds = proposed.map((p) => p.id).filter((id): id is string => !!id);

  const rows = await tx.bookings.findMany({
    where: {
      deleted_at: null,
      status: { not: "cancelled" },
      therapist_id: { in: [...new Set(checked.map((p) => p.therapistId!))] },
      ...(editedIds.length ? { id: { notIn: editedIds } } : {}),
      start_time: { lt: to },
      end_time: { gt: from },
    },
    select: {
      id: true, therapist_id: true, start_time: true, end_time: true,
      clients: { select: { client_name: true, client_surname: true } },
    },
  });

  const existing: ExistingBooking[] = rows
    .filter((r) => r.therapist_id && r.start_time && r.end_time)
    .map((r) => ({
      id: r.id,
      therapistId: r.therapist_id!,
      start: r.start_time!,
      end: r.end_time!,
      clientName: clientName(r.clients),
    }));

  return { existing, therapistNames };
}

/**
 * Serializes saves that touch the same therapists, so two receptionists can't both pass the overlap
 * check for the same therapist at the same moment. The locks end with the transaction.
 */
async function lockTherapists(tx: Prisma.TransactionClient, proposed: ProposedBooking[]) {
  const ids = [...new Set(proposed.map((p) => p.therapistId).filter((id): id is string => !!id))].sort();
  for (const id of ids) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`therapist:${id}`}, 0))`;
  }
}

/**
 * Runs the rules of an action on the bookings about to be saved, inside the save transaction.
 * Throws BusinessRuleBlockedError when a rule blocks; returns the warnings otherwise.
 */
export async function checkBookingRules(
  tx: Prisma.TransactionClient,
  action: BusinessAction,
  proposed: ProposedBooking[],
): Promise<Finding[]> {
  await lockTherapists(tx, proposed);
  const { existing, therapistNames } = await loadContext(tx, proposed);
  return assertNoBlocks(evaluateRules({ action, proposed, existing, therapistNames }));
}
