import { NOTES } from "../config";
import type { Rule } from "../types";

/** The client asked for a therapist (BOOKINGS RULES: a client request is honoured): warn when an edit changes her. */
export const requestedTherapist: Rule = {
  id: "requestedTherapist",
  code: "REQUESTED_THERAPIST",
  evaluate(ctx) {
    const findings: ReturnType<Rule["evaluate"]> = [];
    for (const p of ctx.proposed) {
      const o = ctx.originals.find((x) => x.key === p.key);
      if (!o?.therapistRequested || !o.therapistId || p.therapistId === o.therapistId) continue;
      const from = ctx.therapistNames[o.therapistId] ?? "—";
      const to = p.therapistId ? ctx.therapistNames[p.therapistId] ?? "—" : "—";
      findings.push({
        ruleId: this.id,
        key: `${this.id}:${p.key}:${p.therapistId ?? "none"}`,
        bookingKey: p.key,
        variant: p.therapistId ? "changed" : "removed",
        params: { from, to },
        note: NOTES.requestedTherapistChanged(from, to),
      });
    }
    return findings;
  },
};
