import { beds } from "./rules/beds";
import { cancelledWithTherapist } from "./rules/cancelledWithTherapist";
import { dailyLimit } from "./rules/dailyLimit";
import { inARow } from "./rules/inARow";
import { mealBreak } from "./rules/mealBreak";
import { requestedTherapist } from "./rules/requestedTherapist";
import { therapistOverlap } from "./rules/therapistOverlap";
import { workingHours } from "./rules/workingHours";
import type { BusinessAction, Rule, RuleLevel } from "./types";

/** The checks on a booking's schedule, the same for a new booking and an edit. */
const scheduleRules: { rule: Rule; level: RuleLevel }[] = [
  { rule: therapistOverlap, level: "block" },
  { rule: inARow, level: "warn" },
  { rule: dailyLimit, level: "warn" },
  { rule: workingHours, level: "warn" },
  { rule: mealBreak, level: "warn" },
  { rule: beds, level: "warn" },
];

/**
 * Which rules run for each action, and at which level. Turning a warning into a block, or switching a
 * rule off ("off"), is a change here only. Decisions behind each level:
 * plans/2026-12-06-booking-rule-guardrails.md. Day off, sick leave, vacation and work periods are
 * never checked (user, 2026-12-06).
 */
export const RULES_BY_ACTION: Record<BusinessAction, { rule: Rule; level: RuleLevel }[]> = {
  createBooking: [...scheduleRules],
  editBooking: [
    ...scheduleRules,
    { rule: cancelledWithTherapist, level: "block" },
    { rule: requestedTherapist, level: "warn" },
  ],
};
