import { BaseServiceSchemaType } from "@/schemas/service.schema";
import { toast } from "react-toastify";

/**
 * Creates a service. `prices_valid_from` (YYYY-MM-DD) is the day its prices apply from; `errorText`
 * turns a refused save into a message. Returns null when the save failed.
 */
export default async function handleSubmitCreateService(
  data: BaseServiceSchemaType & { prices_valid_from?: string },
  errorText?: (body: unknown) => string | null,
) {
  try {
    const res = await fetch("/api/services", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
    const result = await res.json();
    if (!res.ok) {
      toast.error(errorText?.(result) || result?.error || "Error creating the service");
      return null;
    }
    toast.success("Service created successfully.");
    return result;
  } catch (error) {
    toast.error(`Unexpected error while creating service: ${error}`);
    return null;
  }
}
