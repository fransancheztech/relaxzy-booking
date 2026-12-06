import { formatBusinessTime } from "@/utils/businessTime";
import { overlaps } from "../calc/intervals";
import type { Rule } from "../types";
import { counts } from "./shared";

/**
 * A therapist can't give two massages at the same time. Compares each proposed booking that has a
 * therapist and isn't cancelled with the other bookings of the same save (a therapist chosen for two
 * people of one group) and with the therapist's saved bookings. Those come already filtered to live
 * ones: soft-deleted and cancelled bookings never count, nor does the booking being edited.
 * Unassigned bookings are never checked. Back to back is fine.
 */
export const therapistOverlap: Rule = {
  id: "therapistOverlap",
  code: "THERAPIST_OVERLAP",
  evaluate(ctx) {
    const live = ctx.proposed.filter((p) => p.therapistId && counts(p));
    const findings: ReturnType<Rule["evaluate"]> = [];

    live.forEach((p, i) => {
      const therapist = ctx.therapistNames[p.therapistId!] ?? "—";

      const inSameSave = live.slice(i + 1).find((q) => q.therapistId === p.therapistId && overlaps(p, q));
      if (inSameSave) {
        findings.push({
          ruleId: this.id,
          key: `${this.id}:${inSameSave.key}`,
          bookingKey: inSameSave.key,
          variant: "sameSave",
          params: { therapist, start: null, end: null, client: null },
          note: null,
        });
        return;
      }

      const saved = ctx.saved
        .filter((s) => s.therapistId === p.therapistId && overlaps(p, s))
        .sort((a, b) => a.start.getTime() - b.start.getTime())[0];
      if (saved) {
        findings.push({
          ruleId: this.id,
          key: `${this.id}:${p.key}`,
          bookingKey: p.key,
          variant: "saved",
          params: {
            therapist,
            start: formatBusinessTime(saved.start),
            end: formatBusinessTime(saved.end),
            client: saved.clientName,
          },
          note: null,
        });
      }
    });

    return findings;
  },
};
