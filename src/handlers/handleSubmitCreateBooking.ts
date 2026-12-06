import { BookingSchemaType } from "@/schemas/booking.schema";
import { toast } from "react-toastify";
import {
  CLIENT_CONTACT_TAKEN,
  CLIENT_NAME_CONFLICT,
  type BookingSubmitResult,
  type ClientResolution,
} from "@/types/clientConflict";
import { WARNINGS_CODE } from "@/lib/businessRules/types";

type PaymentData = {
  cashPayment?: number;
  cardPayment?: number;
  voucherPayment?: number;
  voucherCode?: string;
};

/** Reports a payment-registration failure by stable error code (see
 *  src/lib/payments/paymentErrors.ts). The caller translates and shows it; this module
 *  cannot, since only a component can reach next-intl. */
export type PaymentErrorReporter = (code: string | undefined) => void;

const registerPaymentForBooking = async (
  bookingId: string,
  payment: PaymentData,
  onPaymentError?: PaymentErrorReporter,
  /** The warnings already accepted when the booking was created: the voucher rules run again here. */
  acceptedWarnings?: string[],
) => {
  try {
    const res = await fetch(`/api/bookings/${bookingId}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cashPayment: payment.cashPayment ?? 0,
        cardPayment: payment.cardPayment ?? 0,
        voucherPayment: payment.voucherPayment ?? 0,
        voucherCode: payment.voucherCode,
        acceptedWarnings,
      }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) {
      onPaymentError?.(result?.error);
    }
  } catch (err) {
    console.error("Error registering payment", err);
    onPaymentError?.(undefined);
  }
};

const hasPayment = (p: PaymentData) =>
  (p.cashPayment ?? 0) > 0 || (p.cardPayment ?? 0) > 0 || (p.voucherPayment ?? 0) > 0;

const handleSubmitCreateBooking = async (
  data: BookingSchemaType,
  clientResolutions?: Record<string, ClientResolution>,
  onPaymentError?: PaymentErrorReporter,
  /** Turns a known error answer from the route into the receptionist's language (null if unknown). */
  errorText?: (body: unknown) => string | null,
  /** Keys of the business-rule warnings the receptionist accepted. */
  acceptedWarnings?: string[],
): Promise<BookingSubmitResult> => {
  try {
    // Strip payment fields before sending to booking creation API
    const {
      cashPayment,
      cardPayment,
      voucherPayment,
      voucherCode,
      companions,
      ...bookingData
    } = data;

    const strippedCompanions = companions?.map(
      ({ cashPayment: cp, cardPayment: ca, voucherPayment: vp, voucherCode: vc, ...rest }) => rest
    );

    // The vouchers about to be applied, so the booking route checks them with the rest (one dialog).
    const voucherUses = [
      { bookingKey: "primary", code: voucherCode, amount: Number(voucherPayment ?? 0) },
      ...(companions ?? []).map((c, i) => ({
        bookingKey: `companion-${i}`,
        code: c.voucherCode,
        amount: Number(c.voucherPayment ?? 0),
      })),
    ].filter((u) => u.amount > 0 && u.code?.trim());

    const res = await fetch("/api/bookings/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...bookingData, companions: strippedCompanions, clientResolutions, acceptedWarnings, voucherUses }),
    });

    const result = await res.json();

    if (!res.ok) {
      // Name conflicts, contact collisions and business-rule warnings are handled by the caller (dialog).
      if (res.status === 409 && result?.error === WARNINGS_CODE) {
        return { status: "warnings", warnings: result.warnings ?? [] };
      }
      if (res.status === 409 && result?.error === CLIENT_NAME_CONFLICT) {
        return { status: "conflict", conflicts: result.conflicts ?? [] };
      }
      if (res.status === 409 && result?.error === CLIENT_CONTACT_TAKEN) {
        // Carry through which field clashed and whose it is, so the dialog can name both.
        return {
          status: "contact_taken",
          field: result?.conflict?.field ?? null,
          name: result?.conflict?.name ?? null,
        };
      }
      toast.error(errorText?.(result) || result?.error || `Error creating booking`);
      return { status: "error" };
    }

    toast.success("The booking has been created successfully.");

    // Register payments in parallel for those that have payment data
    const paymentTasks: Promise<void>[] = [];

    if (hasPayment({ cashPayment, cardPayment, voucherPayment })) {
      paymentTasks.push(
        registerPaymentForBooking(
          result.booking.id,
          { cashPayment, cardPayment, voucherPayment, voucherCode },
          onPaymentError,
          acceptedWarnings,
        )
      );
    }

    companions?.forEach((companion, i) => {
      if (hasPayment(companion) && result.companionBookings?.[i]) {
        paymentTasks.push(
          registerPaymentForBooking(result.companionBookings[i].id, {
            cashPayment: companion.cashPayment,
            cardPayment: companion.cardPayment,
            voucherPayment: companion.voucherPayment,
            voucherCode: companion.voucherCode,
          }, onPaymentError, acceptedWarnings)
        );
      }
    });

    await Promise.all(paymentTasks);

    // Explicit refresh needed here: payment writes don't touch the bookings table
    // so the SSE stream won't fire for them — calendar would show 0€ paid without this.
    window.dispatchEvent(new CustomEvent("refreshCalendarData"));
    return { status: "ok" };
  } catch (err) {
    console.error(`Network or server error creating booking`, err);
    toast.error("Network or server error creating booking");
    return { status: "error" };
  }
};

export default handleSubmitCreateBooking;
