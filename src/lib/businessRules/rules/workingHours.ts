import { NOTES, WORKING_HOURS } from "../config";
import { clock, toSpan } from "../calc/day";
import type { Rule } from "../types";
import { counts } from "./shared";

/**
 * Working hours (BOOKINGS RULES): from 11:00, last massage starting at 19:30, finished by 20:00.
 * Checked on every booking saved, with or without a therapist. An edit that leaves the times as they
 * were doesn't warn again.
 */
export const workingHours: Rule = {
  id: "workingHours",
  code: "WORKING_HOURS",
  evaluate(ctx) {
    const findings: ReturnType<Rule["evaluate"]> = [];
    for (const p of ctx.proposed) {
      if (!counts(p)) continue;
      const unchanged = ctx.originals.some(
        (o) => o.key === p.key && o.start.getTime() === p.start.getTime() && o.end.getTime() === p.end.getTime(),
      );
      if (unchanged) continue;
      const s = toSpan(p.start, p.end);
      const variant = s.start < WORKING_HOURS.open ? "early"
        : s.start > WORKING_HOURS.latestStart ? "lateStart"
          : s.end > WORKING_HOURS.close ? "lateEnd"
            : null;
      if (!variant) continue;
      const from = clock(s.start);
      const to = clock(s.end);
      findings.push({
        ruleId: this.id,
        key: `${this.id}:${p.key}:${from}-${to}`,
        bookingKey: p.key,
        variant,
        params: { start: from, end: to },
        note: NOTES.outsideHours(from, to),
      });
    }
    return findings;
  },
};
