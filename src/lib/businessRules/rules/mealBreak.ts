import { MEAL_BREAK, NOTES } from "../config";
import { freeWithin, type Span } from "../calc/day";
import type { Rule } from "../types";
import { therapistDays } from "./shared";

/**
 * A free stretch of at least the meal break's length inside the window. Therapists are at the shop
 * for the whole working day, booked or not, so free time outside the window doesn't count.
 */
const hasBreak = (day: Span[], window: { start: number; end: number }) =>
  freeWithin(day, window).some((f) => f.end - f.start >= MEAL_BREAK.minutes);

/**
 * Meal break (BOOKINGS RULES, the top-priority rule): at least 30 min free between 12:30 and 15:00,
 * preferably between 13:00 and 14:30. Warns only when the save takes the break away.
 */
export const mealBreak: Rule = {
  id: "mealBreak",
  code: "MEAL_BREAK",
  evaluate(ctx) {
    const findings: ReturnType<Rule["evaluate"]> = [];
    for (const td of therapistDays(ctx)) {
      let variant: string | null = null;
      if (!hasBreak(td.after, MEAL_BREAK.window) && hasBreak(td.before, MEAL_BREAK.window)) variant = "none";
      else if (!hasBreak(td.after, MEAL_BREAK.preferred) && hasBreak(td.before, MEAL_BREAK.preferred)) variant = "outsidePreferred";
      if (!variant) continue;
      findings.push({
        ruleId: this.id,
        key: `${this.id}:${td.therapistId}:${td.day}:${variant}`,
        bookingKey: td.proposedKeys[0],
        variant,
        params: { therapist: td.therapist },
        note: variant === "none" ? NOTES.noMealBreak() : NOTES.mealOutsidePreferred(),
      });
    }
    return findings;
  },
};
