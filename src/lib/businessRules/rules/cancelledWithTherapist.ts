import type { Rule } from "../types";

/** A cancelled booking can't keep a therapist: the therapist has to be set to None before cancelling. */
export const cancelledWithTherapist: Rule = {
  id: "cancelledWithTherapist",
  code: "CANCELLED_WITH_THERAPIST",
  evaluate(ctx) {
    return ctx.proposed
      .filter((p) => p.status === "cancelled" && p.therapistId)
      .map((p) => ({ ruleId: this.id, bookingKey: p.key, params: {} }));
  },
};
