import {
  IN_A_ROW_EXCEPTIONS,
  IN_A_ROW_GAP,
  NOTE_MARKERS,
  NOTES,
  hoursText,
  inARowLimit,
  inARowRuleOn,
} from "../config";
import { blocks, clock, totalMinutes, type Span } from "../calc/day";
import type { Rule } from "../types";
import { countMarked, therapistDays } from "./shared";

const len = (s: Span) => s.end - s.start;

/**
 * Maximum massage time in a row (BOOKINGS RULES): bookings with gaps under 15 min form a block, and no
 * block may go over the limit for the therapist's total hours that day. Warns only for blocks the save
 * makes new or longer. When the rule allows it, says which exception still covers the block that day:
 * first the extended block, then the 10-minute gap (the order of the guideline's flowchart). The
 * exceptions used so far are counted from the notes of her other bookings that day.
 */
export const inARow: Rule = {
  id: "inARow",
  code: "IN_A_ROW",
  evaluate(ctx) {
    const findings: ReturnType<Rule["evaluate"]> = [];
    for (const td of therapistDays(ctx)) {
      const rule = inARowRuleOn(td.day);
      const dayMinutes = totalMinutes(td.after);
      const limit = inARowLimit(td.day, dayMinutes);
      const beforeLimit = inARowLimit(td.day, totalMinutes(td.before));
      const beforeOver = blocks(td.before, IN_A_ROW_GAP).filter((b) => len(b) > beforeLimit);

      const afterBlocks = blocks(td.after, IN_A_ROW_GAP);
      afterBlocks.forEach((b, i) => {
        if (len(b) <= limit) return;
        // Already there before this save, unchanged: not this save's doing.
        if (beforeOver.some((v) => v.start === b.start && v.end === b.end) && beforeLimit === limit) return;

        const from = clock(b.start);
        const to = clock(b.end);
        let variant = "over";
        let note = NOTES.overInARow(len(b), from, to);
        let gapsLeft = 0;

        if (rule.exceptions) {
          const ext = IN_A_ROW_EXCEPTIONS.extendedBlock;
          const gapBefore = i > 0 ? b.start - afterBlocks[i - 1].end : Infinity;
          const gapAfter = i < afterBlocks.length - 1 ? afterBlocks[i + 1].start - b.end : Infinity;
          const extendedLeft = ext.perDay - countMarked(td.otherNotes, NOTE_MARKERS.extendedBlock);
          const extendedFits = len(b) - limit <= ext.extraMinutes && (gapBefore >= ext.gapNeeded || gapAfter >= ext.gapNeeded);

          const sg = IN_A_ROW_EXCEPTIONS.shorterGap;
          gapsLeft = sg.perDay - countMarked(td.otherNotes, NOTE_MARKERS.shorterGap);
          // The block's own bookings, and the gaps of 10 to 14 min that would break it up.
          const inside = td.after.filter((s) => s.start >= b.start && s.end <= b.end);
          const pieces = blocks(inside, sg.gap);
          const neededGaps = pieces.slice(1).map((p) => p.start);
          const gapFits = pieces.length > 1 && pieces.every((p) => len(p) <= limit) && neededGaps.length <= gapsLeft;

          if (extendedLeft > 0 && extendedFits) {
            variant = "extended";
            note = NOTES.extendedBlock(len(b), from, to);
          } else if (gapFits) {
            variant = "shorterGap";
            note = NOTES.shorterGap(neededGaps.map(clock));
          }
        }

        findings.push({
          ruleId: this.id,
          key: `${this.id}:${td.therapistId}:${td.day}:${from}-${to}:${limit}`,
          bookingKey: td.proposedKeys[0],
          variant,
          params: {
            therapist: td.therapist,
            hours: hoursText(len(b)),
            from,
            to,
            limit: hoursText(limit),
            dayHours: hoursText(dayMinutes),
            gapsLeft,
          },
          note,
        });
      });
    }
    return findings;
  },
};
