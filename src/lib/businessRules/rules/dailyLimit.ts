import { DAILY_LIMIT, NOTES, hoursText } from "../config";
import { dayBefore, totalMinutes } from "../calc/day";
import type { Rule } from "../types";
import { therapistDays } from "./shared";

/**
 * Daily maximum (BOOKINGS RULES): 7 h, or 7 h 30 on at most 2 of any 7 days. Warns when the save
 * takes the therapist over 7 h that day or adds to a day already over it. Says whether the 7 h 30
 * allowance still covers it, counting her days over 7 h in the 6 days before.
 */
export const dailyLimit: Rule = {
  id: "dailyLimit",
  code: "DAILY_LIMIT",
  evaluate(ctx) {
    const findings: ReturnType<Rule["evaluate"]> = [];
    for (const td of therapistDays(ctx)) {
      const after = totalMinutes(td.after);
      const before = totalMinutes(td.before);
      if (after <= DAILY_LIMIT.normal || after <= before) continue;

      const recent = ctx.recentDayMinutes[td.therapistId] ?? {};
      let used = 0;
      for (let n = 1; n < DAILY_LIMIT.windowDays; n++) {
        if ((recent[dayBefore(td.day, n)] ?? 0) > DAILY_LIMIT.normal) used++;
      }
      const allowed = after <= DAILY_LIMIT.extended && used < DAILY_LIMIT.extendedDaysAllowed;

      findings.push({
        ruleId: this.id,
        key: `${this.id}:${td.therapistId}:${td.day}:${Math.round(after)}`,
        bookingKey: td.proposedKeys[0],
        variant: allowed ? "extended" : "over",
        params: { therapist: td.therapist, hours: hoursText(after), used },
        note: allowed ? NOTES.dailyExtended() : NOTES.dailyOver(after),
      });
    }
    return findings;
  },
};
