import { useCallback } from "react";
import { useTranslations } from "next-intl";
import type { BlockedBody } from "@/lib/businessRules/types";

/**
 * Turns a business-rule answer from the API (see src/lib/businessRules) into a message in the user's
 * language. Returns null for any other error, so the caller can fall back to its own message.
 */
export function useBusinessRuleText() {
  const t = useTranslations("BusinessRules");
  const tCommon = useTranslations("Common");

  return useCallback((body: unknown): string | null => {
    const b = body as Partial<BlockedBody> | null;
    if (!b || typeof b.error !== "string" || !b.ruleId) return null;
    const p = b.params ?? {};
    const text = (v: unknown) => (v == null ? "" : String(v));

    switch (b.ruleId) {
      case "therapistOverlap":
        return p.sameSave
          ? t("therapistOverlapSameSave", { therapist: text(p.therapist) })
          : t("therapistOverlap", {
              therapist: text(p.therapist),
              start: text(p.start),
              end: text(p.end),
              client: p.client ? text(p.client) : "none",
            });
      case "cancelledWithTherapist":
        // Names the field and the option exactly as the form shows them.
        return t("cancelledWithTherapist", { therapist: tCommon("therapist"), none: tCommon("none") });
      default:
        return null;
    }
  }, [t, tCommon]);
}
