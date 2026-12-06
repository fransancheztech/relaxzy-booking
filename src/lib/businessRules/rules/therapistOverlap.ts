import { formatBusinessTime } from "@/utils/businessTime";
import { isValidRange, overlaps } from "../calc/intervals";
import type { Rule } from "../types";

/**
 * A therapist can't give two massages at the same time. Compares each proposed booking that has a
 * therapist and isn't cancelled with the other bookings of the same save (a therapist chosen for two
 * people of one group) and with the therapist's saved bookings. Those come already filtered to live
 * ones: soft-deleted and cancelled bookings never count, nor does the booking being edited.
 * Unassigned bookings are never checked.
 */
export const therapistOverlap: Rule = {
  id: "therapistOverlap",
  code: "THERAPIST_OVERLAP",
  evaluate(ctx) {
    const live = ctx.proposed.filter((p) => p.therapistId && p.status !== "cancelled" && isValidRange(p));
    const findings: ReturnType<Rule["evaluate"]> = [];

    live.forEach((p, i) => {
      const therapist = ctx.therapistNames[p.therapistId!] ?? "—";

      const inSameSave = live.slice(i + 1).find((q) => q.therapistId === p.therapistId && overlaps(p, q));
      if (inSameSave) {
        findings.push({
          ruleId: this.id,
          bookingKey: inSameSave.key,
          params: { therapist, sameSave: true, start: null, end: null, client: null },
        });
        return;
      }

      const saved = ctx.existing
        .filter((e) => e.therapistId === p.therapistId && overlaps(p, e))
        .sort((a, b) => a.start.getTime() - b.start.getTime())[0];
      if (saved) {
        findings.push({
          ruleId: this.id,
          bookingKey: p.key,
          params: {
            therapist,
            sameSave: false,
            start: formatBusinessTime(saved.start),
            end: formatBusinessTime(saved.end),
            client: saved.clientName,
          },
        });
      }
    });

    return findings;
  },
};
