import { cancelledWithTherapist } from "./rules/cancelledWithTherapist";
import { therapistOverlap } from "./rules/therapistOverlap";
import type { BusinessAction, Rule, RuleLevel } from "./types";

/**
 * Which rules run for each action, and at which level. Turning a warning into a block, or switching a
 * rule off, is a change here only. Decisions behind each level: plans/2026-12-06-booking-rule-guardrails.md.
 */
export const RULES_BY_ACTION: Record<BusinessAction, { rule: Rule; level: RuleLevel }[]> = {
  createBooking: [
    { rule: therapistOverlap, level: "block" },
  ],
  editBooking: [
    { rule: therapistOverlap, level: "block" },
    { rule: cancelledWithTherapist, level: "block" },
  ],
};
