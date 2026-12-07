import { beds } from "./rules/beds";
import { cancelledWithTherapist } from "./rules/cancelledWithTherapist";
import { dailyLimit } from "./rules/dailyLimit";
import { inARow } from "./rules/inARow";
import { mealBreak } from "./rules/mealBreak";
import { requestedTherapist } from "./rules/requestedTherapist";
import { therapistOverlap } from "./rules/therapistOverlap";
import { workingHours } from "./rules/workingHours";
import {
  voucherDates,
  voucherDeepTissue,
  voucherNotCombinable,
  voucherOldPrice,
  voucherOnDiscountedBooking,
  voucherUseWhole,
} from "./rules/voucherUse";
import { voucherMinimumData, voucherSaleDeepTissue, voucherSaleNote } from "./rules/voucherSale";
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

/** The checks on a voucher applied to a booking: when it is created with a voucher payment, or paid later. */
const voucherUseRules: { rule: Rule; level: RuleLevel }[] = [
  { rule: voucherDeepTissue, level: "warn" },
  { rule: voucherUseWhole, level: "warn" },
  { rule: voucherNotCombinable, level: "warn" },
  { rule: voucherDates, level: "warn" },
  { rule: voucherOldPrice, level: "warn" },
  { rule: voucherOnDiscountedBooking, level: "warn" },
];

/**
 * Which rules run for each action, and at which level. Turning a warning into a block, or switching a
 * rule off ("off"), is a change here only. Decisions behind each level:
 * plans/2026-12-06-booking-rule-guardrails.md. Day off, sick leave, vacation and work periods are
 * never checked (user, 2026-12-06).
 */
export const RULES_BY_ACTION: Record<BusinessAction, { rule: Rule; level: RuleLevel }[]> = {
  createBooking: [...scheduleRules, ...voucherUseRules],
  editBooking: [
    ...scheduleRules,
    { rule: cancelledWithTherapist, level: "block" },
    { rule: requestedTherapist, level: "warn" },
  ],
  payBooking: [...voucherUseRules],
  createVoucher: [
    { rule: voucherMinimumData, level: "warn" },
    { rule: voucherSaleNote, level: "warn" },
    { rule: voucherSaleDeepTissue, level: "warn" },
  ],
};
