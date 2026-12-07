// Shapes shared by every business rule. No server imports here: the forms import this file too.

/** block: the save is refused. warn: the receptionist is told and decides. off: the rule doesn't run. */
export type RuleLevel = "block" | "warn" | "off";

/** What is being done when the rules are checked. */
export type BusinessAction = "createBooking" | "editBooking" | "payBooking" | "createVoucher";

export type RuleId =
  | "therapistOverlap"
  | "cancelledWithTherapist"
  | "inARow"
  | "dailyLimit"
  | "workingHours"
  | "mealBreak"
  | "requestedTherapist"
  | "beds"
  // A voucher applied to a booking (GUÍA DE BONOS Y TARJETAS REGALO, section 7).
  | "voucherDeepTissue"
  | "voucherUseWhole"
  | "voucherNotCombinable"
  | "voucherDates"
  | "voucherOldPrice"
  | "voucherOnDiscountedBooking"
  // A voucher being sold (sections 1, 3 and 4).
  | "voucherMinimumData"
  | "voucherSaleNote"
  | "voucherSaleDeepTissue";

/** One booking as it would be after the save (or, in `originals`, as it was before). */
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
  therapistRequested?: boolean;
  /** The treatment, its name and the price typed in: what the voucher rules compare. */
  serviceId?: string | null;
  serviceName?: string | null;
  price?: number | null;
};

/** A voucher about to be applied to a booking, with everything the voucher rules compare. */
export type VoucherUse = {
  /** The proposed booking it pays for. */
  bookingKey: string;
  amount: number;
  voucher: {
    id: string;
    code: string;
    /** Balance before this use. */
    balance: number;
    soldAt: Date;
    expiration: Date;
    /** What it was bought for (optional on a voucher). */
    serviceName: string | null;
    durationMinutes: number | null;
    notes: string | null;
  };
  booking: { serviceName: string | null; start: Date; end: Date; price: number | null };
  /** The other vouchers paying for the same booking (already applied, or in the same save). */
  otherVouchers: { code: string; soldAt: Date }[];
  /** List price of the booking's treatment and length on the voucher's sale day, and on the booking's day (null: unknown). */
  tariffOnSaleDay: number | null;
  tariffOnBookingDay: number | null;
};

/** A voucher about to be sold. */
export type VoucherSale = {
  soldAt: Date;
  serviceName: string | null;
  notes: string | null;
  /** Someone (buyer or recipient) has both a name and a surname. */
  hasFullName: boolean;
  /** Someone (buyer or recipient) has a phone or an email: one contact is enough to reach the voucher. */
  hasContact: boolean;
};

/** A live booking already saved (not deleted, not cancelled, not part of this save). */
export type SavedBooking = {
  id: string;
  therapistId: string | null;
  start: Date;
  end: Date;
  clientName: string | null;
  notes: string | null;
};

export type RuleContext = {
  action: BusinessAction;
  proposed: ProposedBooking[];
  /** How the edited bookings were before this save (empty when creating). */
  originals: ProposedBooking[];
  /**
   * Live bookings not part of this save: the whole business day of every therapist involved, plus
   * every booking (any therapist or none) at the same time as a proposed one.
   */
  saved: SavedBooking[];
  /** Minutes booked by each involved therapist on the days before each involved day (daily limit). */
  recentDayMinutes: Record<string, Record<string, number>>;
  /** Display name of each therapist involved, by id. */
  therapistNames: Record<string, string>;
  /** Vouchers applied by this save (creating a booking, or paying one). */
  voucherUses?: VoucherUse[];
  /** The voucher being sold (createVoucher). */
  voucherSale?: VoucherSale | null;
};

/** Values for the message, already formatted (times as HH:mm in business time). */
export type FindingParams = Record<string, string | number | boolean | null>;

export type Finding = {
  ruleId: RuleId;
  /** The rule's stable code (see Rule.code). */
  code: string;
  level: Exclude<RuleLevel, "off">;
  /**
   * Stable identity of this finding for this exact situation (rule, therapist, day, times). The form
   * sends back the keys the receptionist accepted; a key that changed means the situation changed.
   */
  key: string;
  /** The proposed booking the finding is about. */
  bookingKey: string;
  /** Which case of the rule, for the message (e.g. "extended", "shorterGap", "over"). */
  variant: string | null;
  params: FindingParams;
  /** Line added to the booking's notes if the receptionist goes ahead (warnings only). */
  note: string | null;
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
  variant: string | null;
  params: FindingParams;
};

/** What the API returns when a save has warnings the receptionist hasn't accepted yet. */
export const WARNINGS_CODE = "BUSINESS_RULE_WARNINGS";
export type WarningsBody = { error: typeof WARNINGS_CODE; warnings: Finding[] };

/** For the therapist dropdown: a therapist's hours that day and what choosing her would raise. */
export type TherapistHint = {
  /** Minutes she already has booked that day (not counting the booking being edited). */
  dayMinutes: number;
  /** She has another booking at that time: choosing her would be refused. */
  busy: boolean;
  /** Warnings choosing her would raise. */
  warnings: RuleId[];
};
