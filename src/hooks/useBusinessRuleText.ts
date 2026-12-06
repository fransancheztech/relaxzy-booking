import { useCallback } from "react";
import { useTranslations } from "next-intl";
import type { BlockedBody, Finding } from "@/lib/businessRules/types";

const text = (v: unknown) => (v == null ? "" : String(v));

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

    switch (b.ruleId) {
      case "therapistOverlap":
        return b.variant === "sameSave"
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

/** The message of one business-rule warning, in the user's language (rule and case from the finding). */
export function useBusinessRuleWarningText() {
  const t = useTranslations("BusinessRules");

  return useCallback((w: Finding): string => {
    const values = Object.fromEntries(Object.entries(w.params).map(([k, v]) => [k, text(v)]));
    const key = w.variant ? `warning.${w.ruleId}.${w.variant}` : `warning.${w.ruleId}.default`;
    return t.has(key) ? t(key, values) : w.note ?? w.code;
  }, [t]);
}
