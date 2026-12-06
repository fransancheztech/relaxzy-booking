import { BEDS, NOTES } from "../config";
import { overlaps } from "../calc/intervals";
import { businessDay, clock, maxConcurrent, toSpan } from "../calc/day";
import type { Rule } from "../types";
import { counts } from "./shared";

/**
 * Beds: no more massages at the same time than the shop has beds (all therapists and unassigned
 * bookings). A warning, not a block, because times are sometimes typed a few minutes off. Warns only
 * when the save raises the count over the limit.
 */
export const beds: Rule = {
  id: "beds",
  code: "BEDS",
  evaluate(ctx) {
    const findings: ReturnType<Rule["evaluate"]> = [];
    for (const p of ctx.proposed) {
      if (!counts(p)) continue;
      const day = businessDay(p.start);
      const window = toSpan(p.start, p.end);
      const near = ctx.saved.filter((s) => overlaps(p, s) && businessDay(s.start) === day).map((s) => toSpan(s.start, s.end));
      const after = [...near, ...ctx.proposed.filter((q) => counts(q) && overlaps(p, q)).map((q) => toSpan(q.start, q.end))];
      const before = [...near, ...ctx.originals.filter((o) => counts(o) && overlaps(p, o)).map((o) => toSpan(o.start, o.end))];
      const a = maxConcurrent(after, window);
      const b = maxConcurrent(before, window);
      if (a.count <= BEDS || a.count <= b.count) continue;
      const at = clock(a.at);
      findings.push({
        ruleId: this.id,
        key: `${this.id}:${p.key}:${a.count}:${at}`,
        bookingKey: p.key,
        variant: null,
        params: { count: a.count, at, beds: BEDS },
        note: NOTES.beds(a.count, at),
      });
    }
    // One warning per moment is enough when several people of one booking share it.
    return findings.filter((f, i) => findings.findIndex((g) => g.params.at === f.params.at && g.params.count === f.params.count) === i);
  },
};
