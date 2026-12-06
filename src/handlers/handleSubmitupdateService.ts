import { BaseServiceSchemaType } from "@/schemas/service.schema";
import { toast } from "react-toastify";

/**
 * Saves a service. `prices_valid_from` (YYYY-MM-DD) is the day the changed or added prices apply
 * from; `errorText` turns a refused save into a message. Returns null when the save failed.
 */
const handleSubmitUpdateService = async (
  data: BaseServiceSchemaType & { id: string; prices_valid_from?: string },
  errorText?: (body: unknown) => string | null,
) => {
  try {
    const res = await fetch(`/api/services/${data.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    const result = await res.json();

    if (!res.ok) {
      toast.error(errorText?.(result) || result?.error || "Error updating service");
      return null;
    }

    toast.success("Service updated successfully");
    return result;
  } catch (err) {
    toast.error("Unexpected error while updating service");
    console.error(err);
    return null;
  }
};

export default handleSubmitUpdateService;
