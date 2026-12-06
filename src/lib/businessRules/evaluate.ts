import { RULES_BY_ACTION } from "./registry";
import type { BlockedBody, Finding, RuleContext } from "./types";

/** Runs every rule registered for the action and returns what they found, at their level. */
export function evaluateRules(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  for (const { rule, level } of RULES_BY_ACTION[ctx.action]) {
    if (level === "off") continue;
    for (const f of rule.evaluate(ctx)) findings.push({ ...f, code: rule.code, level });
  }
  return findings;
}

/** Thrown inside a save transaction when a rule blocks it; the route turns it into a 409. */
export class BusinessRuleBlockedError extends Error {
  readonly httpStatus = 409;
  readonly body: BlockedBody;

  constructor(finding: Finding) {
    super(finding.code);
    this.body = { error: finding.code, ruleId: finding.ruleId, bookingKey: finding.bookingKey, params: finding.params };
  }
}

/** Throws for the first blocking finding; returns the warnings, for the steps that show them. */
export function assertNoBlocks(findings: Finding[]): Finding[] {
  const block = findings.find((f) => f.level === "block");
  if (block) throw new BusinessRuleBlockedError(block);
  return findings.filter((f) => f.level === "warn");
}
