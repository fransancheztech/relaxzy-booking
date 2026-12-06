import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { acceptedKeys, checkVoucherUses } from "@/lib/businessRules/server";
import { BusinessRuleBlockedError, BusinessRuleWarningsError, withNotes } from "@/lib/businessRules/evaluate";
// Errors are returned as stable codes (see src/lib/payments/paymentErrors.ts); the
// client translates them. Never put a user-facing sentence in this route. A voucher that breaks
// the voucher guide answers 409 BUSINESS_RULE_WARNINGS (src/lib/businessRules), like booking saves.

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { error: "INVALID_BOOKING_ID" },
        { status: 400 }
      );
    }

    const {
      cashPayment = 0,
      cardPayment = 0,
      voucherPayment = 0,
      voucherCode,
      paymentDate,
      acceptedWarnings,
    } = await req.json();

    if (cashPayment <= 0 && cardPayment <= 0 && voucherPayment <= 0) {
      return NextResponse.json(
        { error: "NO_PAYMENT_ENTERED" },
        { status: 400 }
      );
    }

    // Optional custom payment date (from the standalone Add Payment dialog). Empty = now().
    let paymentCreatedAt = "";
    if (paymentDate != null && paymentDate !== "") {
      const d = new Date(paymentDate);
      if (Number.isNaN(d.getTime())) {
        return NextResponse.json({ error: "INVALID_PAYMENT_DATE" }, { status: 400 });
      }
      paymentCreatedAt = d.toISOString();
    }

    const performed_by = await getCurrentUserId();

    // ---------------------------------------------------
    // 1. Ensure booking exists
    // ---------------------------------------------------
    const booking = await prisma.bookings.findFirst({
      where: { id, deleted_at: null },
      select: {
        id: true, price: true, client_id: true, status: true,
        service_id: true, start_time: true, end_time: true, notes: true,
        services_names: { select: { name: true } },
      },
    });

    if (!booking) {
      return NextResponse.json(
        { error: "BOOKING_NOT_FOUND" },
        { status: 404 }
      );
    }

    if (booking.status === "cancelled") {
      return NextResponse.json(
        { error: "BOOKING_CANCELLED" },
        { status: 409 }
      );
    }

    // ---------------------------------------------------
    // 2. Resolve voucher if needed
    // ---------------------------------------------------
    let voucherId: string | null = null;

    if (voucherPayment > 0) {
      if (!voucherCode?.trim()) {
        return NextResponse.json(
          { error: "VOUCHER_CODE_REQUIRED" },
          { status: 400 }
        );
      }

      if (!booking.client_id) {
        return NextResponse.json(
          { error: "VOUCHER_ON_ANONYMOUS_BOOKING" },
          { status: 400 }
        );
      }

      const voucher = await prisma.vouchers.findFirst({
        where: { code: voucherCode.trim().toUpperCase(), deleted_at: null },
        select: { id: true, balance: true },
      });

      if (!voucher) {
        return NextResponse.json(
          { error: "VOUCHER_NOT_FOUND" },
          { status: 404 }
        );
      }

      if (Number(voucher.balance ?? 0) < voucherPayment) {
        return NextResponse.json(
          { error: "VOUCHER_INSUFFICIENT_BALANCE" },
          { status: 400 }
        );
      }

      voucherId = voucher.id;
    }

    // ---------------------------------------------------
    // 3. Compute already-paid amount (cash/card + voucher)
    // ---------------------------------------------------
    const [paymentsAgg, voucherUsesAgg] = await Promise.all([
      prisma.payments.aggregate({
        where: { booking_id: id },
        _sum: { amount: true },
      }),
      prisma.voucher_uses.aggregate({
        where: { booking_id: id, deleted_at: null },
        _sum: { amount: true },
      }),
    ]);

    const alreadyPaid =
      Number(paymentsAgg._sum.amount ?? 0) +
      Number(voucherUsesAgg._sum.amount ?? 0);
    const incomingTotal = cashPayment + cardPayment + voucherPayment;

    // Compare in integer cents to avoid JS float drift (0.1 + 0.2 = 0.30000000000000004).
    // Round half-away-from-zero, matching how the DB stores numeric(10, 2).
    const toCents = (n: number) => Math.round(n * 100);
    if (
      booking.price !== null &&
      toCents(alreadyPaid + incomingTotal) > toCents(Number(booking.price))
    ) {
      return NextResponse.json(
        { error: "EXCEEDS_PRICE" },
        { status: 400 }
      );
    }

    // ---------------------------------------------------
    // 4. Register all payments atomically
    // ---------------------------------------------------
    await prisma.$transaction(async (tx) => {
      // Attribute every audit-log row the triggers write in this transaction. Needed even though
      // the stored procs take performed_by explicitly: register_voucher_use also updates
      // vouchers.balance, and that UPDATE fires log_voucher_changes, which reads this GUC.
      // Without it a voucher-paid booking writes a vouchers_history row with performed_by NULL.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by ?? ""}, true)`;

      // Custom payment date (if any) for register_payment_event, via a transaction-local GUC.
      await tx.$queryRaw`SELECT set_config('app.payment_created_at', ${paymentCreatedAt}, true)`;

      // The voucher guide's rules, before anything is written: warnings not accepted yet stop here
      // (409); accepted ones add their note to the booking.
      if (voucherPayment > 0 && voucherId && booking.start_time && booking.end_time) {
        const ruleNotes = await checkVoucherUses(
          tx,
          {
            key: id,
            id,
            therapistId: null,
            start: booking.start_time,
            end: booking.end_time,
            status: booking.status,
            clientName: null,
            serviceId: booking.service_id,
            serviceName: booking.services_names?.name ?? null,
            price: booking.price !== null ? Number(booking.price) : null,
          },
          [{ bookingKey: id, code: voucherCode, amount: voucherPayment }],
          acceptedKeys(acceptedWarnings),
        );
        if (ruleNotes[id]?.length) {
          await tx.bookings.update({ where: { id }, data: { notes: withNotes(booking.notes, ruleNotes[id]) } });
        }
      }

      if (cashPayment > 0) {
        await tx.$queryRaw`
          SELECT register_payment_event(
            'CHARGE'::payment_types,
            ${cashPayment}::numeric,
            'cash'::payment_methods,
            ${performed_by}::uuid,
            NULL::text,
            ${id}::uuid,
            NULL::uuid
          )
        `;
      }

      if (cardPayment > 0) {
        await tx.$queryRaw`
          SELECT register_payment_event(
            'CHARGE'::payment_types,
            ${cardPayment}::numeric,
            'credit_card'::payment_methods,
            ${performed_by}::uuid,
            NULL::text,
            ${id}::uuid,
            NULL::uuid
          )
        `;
      }

      if (voucherPayment > 0 && voucherId) {
        await tx.$queryRaw`
          SELECT register_voucher_use(
            ${voucherId}::uuid,
            'CHARGE',
            ${voucherPayment}::numeric,
            ${booking.client_id}::uuid,
            ${performed_by}::uuid,
            NULL::text,
            ${id}::uuid
          )
        `;
      }
    });

    return NextResponse.json({ success: true }, { status: 201 });

  } catch (error) {
    if (error instanceof BusinessRuleWarningsError || error instanceof BusinessRuleBlockedError) {
      return NextResponse.json(error.body, { status: error.httpStatus });
    }
    console.error("POST /bookings/[id]/payment error:", error);

    return NextResponse.json(
      { error: "PAYMENT_FAILED" },
      { status: 500 }
    );
  }
}
