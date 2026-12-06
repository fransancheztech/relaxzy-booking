import { RULES_BY_ACTION } from "./registry";
import { WARNINGS_CODE, type BlockedBody, type Finding, type RuleContext, type WarningsBody } from "./types";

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
    this.body = {
      error: finding.code,
      ruleId: finding.ruleId,
      bookingKey: finding.bookingKey,
      variant: finding.variant,
      params: finding.params,
    };
  }
}

/**
 * Thrown inside a save transaction when it has warnings the receptionist hasn't accepted yet. The
 * route answers 409 with every warning, the form shows them (with the note each one will add) and
 * sends the save again with the keys she accepted.
 */
export class BusinessRuleWarningsError extends Error {
  readonly httpStatus = 409;
  readonly body: WarningsBody;

  constructor(warnings: Finding[]) {
    super(WARNINGS_CODE);
    this.body = { error: WARNINGS_CODE, warnings };
  }
}

/**
 * Throws for the first blocking finding, then for warnings not accepted. Returns the accepted
 * warnings' notes, by booking key, for the route to add to the notes it saves.
 */
export function settleFindings(findings: Finding[], accepted: string[]): Record<string, string[]> {
  const block = findings.find((f) => f.level === "block");
  if (block) throw new BusinessRuleBlockedError(block);

  const warnings = findings.filter((f) => f.level === "warn");
  if (warnings.some((w) => !accepted.includes(w.key))) throw new BusinessRuleWarningsError(warnings);

  const notes: Record<string, string[]> = {};
  for (const w of warnings) {
    if (!w.note) continue;
    (notes[w.bookingKey] ??= []).push(w.note);
  }
  return notes;
}

/** Adds lines to a booking's notes, skipping any already there. */
export function withNotes(current: string | null | undefined, lines: string[] | undefined): string | null {
  const base = current?.trim() ? current.trim() : "";
  const fresh = (lines ?? []).filter((l) => !base.includes(l));
  if (!fresh.length) return base || null;
  return [base, ...fresh].filter(Boolean).join("\n");
}
