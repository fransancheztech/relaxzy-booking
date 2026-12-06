import { BookingUpdateSchemaType } from "@/schemas/booking.schema";
import { toast } from "react-toastify";
import {
  CLIENT_CONTACT_TAKEN,
  CLIENT_NAME_CONFLICT,
  type BookingSubmitResult,
  type ClientResolution,
} from "@/types/clientConflict";
import { WARNINGS_CODE } from "@/lib/businessRules/types";

const handleSubmitUpdateBooking = async (
  data: BookingUpdateSchemaType & { id: string },
  clientResolution?: ClientResolution,
  /** Turns a known error answer from the route into the receptionist's language (null if unknown). */
  errorText?: (body: unknown) => string | null,
  /** Keys of the business-rule warnings the receptionist accepted. */
  acceptedWarnings?: string[],
): Promise<BookingSubmitResult> => {
  try {
    const start = new Date(data.start_time!);
    const end = data.duration
      ? new Date(start.getTime() + data.duration * 60 * 1000)
      : undefined;

    const res = await fetch(`/api/bookings/${data.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...data,
        end_time: end,
        updated_at: new Date(),
        clientResolution,
        acceptedWarnings,
      }),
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
      toast.error(errorText?.(result) || result?.error || "Error editing booking");
      return { status: "error" };
    }

    toast.success("The booking has been updated successfully.");
    return { status: "ok" };
  } catch (err) {
    toast.error("Unexpected error while updating booking");
    return { status: "error" };
  }
};

export default handleSubmitUpdateBooking;
