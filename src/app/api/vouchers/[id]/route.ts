import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { CLIENT_CONTACT_TAKEN } from "@/types/clientConflict";
import {
  ContactTakenError,
  assertContactFree,
  contactTakenBody,
  isUniqueViolation,
} from "@/lib/clients/contactCollision";
import { VoucherContactSchema } from "@/schemas/clientContact.schema";
import { formatZodError } from "@/utils/zodApiError";
import { resolvePhoneUpdate } from "@/utils/phone";
import { canonicalEmail } from "@/utils/email";
import { normalizeClientName, normalizeClientSurname } from "@/utils/names";
import { readVoucherTreatment } from "@/lib/vouchers/treatment";

const norm = (v?: string | null) => (v && v.trim() !== "" ? v.trim() : null);

// Vouchers with any remaining balance must be refunded to 0 before deletion.
// Tolerance covers any residual float-precision drift in the stored Decimal.
const BALANCE_ZERO_EPSILON = 0.005;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();

    // This route writes buyer/recipient phone and email straight onto client rows, yet it used
    // to validate neither — the dialog did, a direct call did not. Same schema as voucher create.
    const contactCheck = VoucherContactSchema.safeParse(body);
    if (!contactCheck.success) {
      return NextResponse.json({ error: formatZodError(contactCheck.error) }, { status: 400 });
    }

    const voucher = await prisma.vouchers.findFirst({ where: { id, deleted_at: null } });
    if (!voucher) {
      return NextResponse.json({ error: "Voucher not found" }, { status: 404 });
    }

    // What the voucher was bought for, when the body sends it: both or neither.
    const treatment =
      "service_id" in body || "duration_minutes" in body ? await readVoucherTreatment(prisma, body) : null;
    if (treatment && "error" in treatment) {
      return NextResponse.json({ error: treatment.error }, { status: 400 });
    }

    const performed_by = await getCurrentUserId();

    await prisma.$transaction(async (tx) => {
      // Attribute the vouchers_history rows written by the triggers in this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by ?? ""}, true)`;

      // Voucher own fields
      const voucherData: Record<string, unknown> = {};
      if (body.created_at !== undefined) {
        const d = new Date(body.created_at);
        if (!Number.isNaN(d.getTime())) voucherData.created_at = d;
      }
      if (body.expiration_date !== undefined) {
        const d = new Date(body.expiration_date);
        if (!Number.isNaN(d.getTime())) voucherData.expiration_date = d;
      }
      if ("notes" in body) voucherData.notes = norm(body.notes);
      if ("source" in body && (body.source === "physical" || body.source === "online")) {
        voucherData.source = body.source;
      }
      if ("external_reference" in body) {
        const ref = norm(body.external_reference);
        const effectiveSource = (voucherData.source as "physical" | "online" | undefined) ?? voucher.source;
        voucherData.external_reference =
          ref && effectiveSource === "online" && !ref.startsWith("#") ? `#${ref}` : ref;
      }

      if (treatment) {
        voucherData.service_id = treatment.service_id;
        voucherData.duration_minutes = treatment.duration_minutes;
      }

      if (Object.keys(voucherData).length > 0) {
        await tx.vouchers.update({ where: { id }, data: voucherData });
      }

      // The dialog sends both parties on every save, even when only the voucher's notes changed.
      // So the phone is only checked and rewritten when it is a different number from the one
      // stored — otherwise editing a voucher whose buyer shares a number with an unmerged
      // duplicate client would fail with "phone already taken".
      const currentPhone = async (clientId: string) =>
        (await tx.clients.findUnique({ where: { id: clientId }, select: { client_phone: true } }))
          ?.client_phone ?? null;

      // Buyer client
      if (body.buyer_name !== undefined) {
        const email = canonicalEmail(body.buyer_email);
        const phoneWrite = resolvePhoneUpdate(body.buyer_phone, await currentPhone(voucher.buyer_id));
        await assertContactFree(tx, {
          email,
          phone: phoneWrite.changed ? norm(body.buyer_phone) : null,
          excludeClientId: voucher.buyer_id,
          party: "buyer",
        });
        await tx.clients.update({
          where: { id: voucher.buyer_id },
          data: {
            client_name: normalizeClientName(body.buyer_name),
            client_surname: normalizeClientSurname(body.buyer_surname),
            client_phone: phoneWrite.value,
            client_email: email,
          },
        });
      }

      // Recipient client (only when they are a different person from the buyer)
      const recipientId = voucher.recipient_id;
      if (body.recipient_name !== undefined && recipientId && recipientId !== voucher.buyer_id) {
        const email = canonicalEmail(body.recipient_email);
        const phoneWrite = resolvePhoneUpdate(body.recipient_phone, await currentPhone(recipientId));
        await assertContactFree(tx, {
          email,
          phone: phoneWrite.changed ? norm(body.recipient_phone) : null,
          excludeClientId: recipientId,
          party: "recipient",
        });
        await tx.clients.update({
          where: { id: recipientId },
          data: {
            client_name: normalizeClientName(body.recipient_name),
            client_surname: normalizeClientSurname(body.recipient_surname),
            client_phone: phoneWrite.value,
            client_email: email,
          },
        });
      }
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof ContactTakenError) {
      return NextResponse.json(contactTakenBody(err), { status: 409 });
    }
    if (isUniqueViolation(err)) {
      return NextResponse.json({ error: CLIENT_CONTACT_TAKEN }, { status: 409 });
    }
    console.error("Error updating voucher", err);
    return NextResponse.json({ error: "Error updating voucher" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    const voucher = await prisma.vouchers.findFirst({
      where: { id, deleted_at: null },
      select: { id: true, balance: true },
    });
    if (!voucher) {
      return NextResponse.json({ error: "Voucher not found" }, { status: 404 });
    }

    const balance = Number(voucher.balance ?? 0);
    if (Math.abs(balance) >= BALANCE_ZERO_EPSILON) {
      return NextResponse.json(
        { error: "Voucher has a remaining balance. Refund it to 0 before deleting." },
        { status: 409 },
      );
    }

    const performed_by = await getCurrentUserId();

    // Wrapped in a transaction because set_config(..., true) is transaction-local: a bare
    // update would leave the history trigger with no user to attribute the deletion to.
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by ?? ""}, true)`;
      await tx.vouchers.update({
        where: { id },
        data: { deleted_at: new Date() },
      });
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Error deleting voucher", err);
    return NextResponse.json({ error: "Error deleting voucher" }, { status: 500 });
  }
}
