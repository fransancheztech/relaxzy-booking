import type { Prisma } from "generated/prisma";

// What a voucher was bought for (vouchers.service_id + duration_minutes): optional, and the two go
// together or not at all, as the database also enforces. Only a record: a voucher is worth its
// balance (plans/2026-12-06-booking-rule-guardrails.md, section 4).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type VoucherTreatmentValue = { service_id: string | null; duration_minutes: number | null };

/** Reads service_id + duration_minutes from a request body. Returns an error message when invalid. */
export async function readVoucherTreatment(
  db: Prisma.TransactionClient,
  body: { service_id?: unknown; duration_minutes?: unknown },
): Promise<VoucherTreatmentValue | { error: string }> {
  const serviceId = typeof body.service_id === "string" && body.service_id.trim() ? body.service_id.trim() : null;
  const raw = body.duration_minutes;
  const minutes = raw === undefined || raw === null || raw === "" ? null : Number(raw);

  if (minutes !== null && (!Number.isInteger(minutes) || minutes <= 0)) return { error: "Invalid duration" };
  if ((serviceId === null) !== (minutes === null)) {
    return { error: "Treatment and duration go together: choose both, or neither" };
  }
  if (serviceId) {
    const exists = UUID.test(serviceId) && (await db.services_names.count({ where: { id: serviceId } })) > 0;
    if (!exists) return { error: "Unknown treatment" };
  }
  return { service_id: serviceId, duration_minutes: minutes };
}
