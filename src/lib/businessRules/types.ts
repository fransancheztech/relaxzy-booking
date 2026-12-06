// Shapes shared by every business rule. No server imports here: the forms import this file too.

/** block: the save is refused. warn: the receptionist is told and decides. off: the rule doesn't run. */
export type RuleLevel = "block" | "warn" | "off";

/** What is being done when the rules are checked. */
export type BusinessAction = "createBooking" | "editBooking";

export type RuleId = "therapistOverlap" | "cancelledWithTherapist";

/** One booking as it would be after the save. */
export type ProposedBooking = {
  /** "primary", "companion-0"…, or the booking's id when editing. */
  key: string;
  /** The booking's id when it already exists (editing), so it isn't compared with itself. */
  id: string | null;
  therapistId: string | null;
  start: Date;
  end: Date;
  status: string;
  clientName: string | null;
};

/** A live booking already saved (not deleted, not cancelled) that the rules compare against. */
export type ExistingBooking = {
  id: string;
  therapistId: string;
  start: Date;
  end: Date;
  clientName: string | null;
};

export type RuleContext = {
  action: BusinessAction;
  proposed: ProposedBooking[];
  existing: ExistingBooking[];
  /** Display name of each therapist involved, by id. */
  therapistNames: Record<string, string>;
};

/** Values for the message, already formatted (times as HH:mm in business time). */
export type FindingParams = Record<string, string | number | boolean | null>;

export type Finding = {
  ruleId: RuleId;
  /** The rule's stable code (see Rule.code). */
  code: string;
  level: Exclude<RuleLevel, "off">;
  /** The proposed booking the finding is about. */
  bookingKey: string;
  params: FindingParams;
};

export type Rule = {
  id: RuleId;
  /** Stable code the API returns and the forms translate. */
  code: string;
  evaluate(ctx: RuleContext): Omit<Finding, "level" | "code">[];
};

/** What the API returns when a rule blocks a save. */
export type BlockedBody = {
  error: string;
  ruleId: RuleId;
  bookingKey: string;
  params: FindingParams;
};
