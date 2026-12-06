import { useTranslations } from "next-intl";
import { formatIsoDay } from "@/utils/businessTime";

/**
 * The message for a price change the server refused (PriceChangeError in src/lib/services/prices.ts),
 * or null when the body isn't one of those.
 */
export function usePriceErrorText() {
  const t = useTranslations("Services");
  return (body: unknown): string | null => {
    const b = body as { error?: unknown; params?: Record<string, string | null> } | null;
    const code = typeof b?.error === "string" ? b.error : null;
    if (!code || !t.has(`priceError.${code}`)) return null;
    const p = b?.params ?? {};
    return t(`priceError.${code}`, {
      current: formatIsoDay(p.current),
      after: p.after ? formatIsoDay(p.after) : "none",
      before: p.before ? formatIsoDay(p.before) : "none",
    });
  };
}
