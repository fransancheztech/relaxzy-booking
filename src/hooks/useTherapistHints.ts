import { useEffect, useState } from "react";
import type { TherapistHint } from "@/lib/businessRules/types";

/**
 * Each therapist's hours that day and what the business rules would say if this booking were hers,
 * for the therapist dropdown. Refreshed (debounced) when the time or the length changes; empty
 * while either is missing or if the request fails, so the dropdown simply shows no hints.
 */
export function useTherapistHints(
  start: Date | string | null | undefined,
  durationMinutes: number | string | null | undefined,
  bookingId?: string | null,
): Record<string, TherapistHint> {
  const [hints, setHints] = useState<Record<string, TherapistHint>>({});
  const startIso = start ? new Date(start).toISOString() : null;
  const duration = Number(durationMinutes);

  useEffect(() => {
    if (!startIso || !Number.isFinite(duration) || duration <= 0) {
      setHints({});
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/business-rules/therapist-hints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start: startIso, durationMinutes: duration, bookingId: bookingId ?? undefined }),
        signal: controller.signal,
      })
        .then((r) => (r.ok ? r.json() : { hints: {} }))
        .then((d) => setHints(d.hints ?? {}))
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [startIso, duration, bookingId]);

  return hints;
}
