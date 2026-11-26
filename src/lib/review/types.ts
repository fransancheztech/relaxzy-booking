// Shapes shared by the review API and the /review page. No server imports here: the page imports
// this file too.

export const REVIEW_KINDS = [
  "client_missing_accent",
  "client_surname_in_name",
  "client_inactive",
  "voucher_card",
  "voucher_online_order",
  "agenda_question",
  "agenda_day",
] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export const isReviewKind = (v: unknown): v is ReviewKind =>
  typeof v === "string" && (REVIEW_KINDS as readonly string[]).includes(v);

/**
 * Kinds whose source data lives outside the system and is uploaded on the page, with the file to
 * upload (vouchers: Documents/Relaxzy/Transcripciones Vouchers; agenda: Documents/Relaxzy/
 * Transcripciones Agenda/extraccion/revision). Their client data never enters the repo.
 */
export const IMPORT_FILES: Partial<Record<ReviewKind, string>> = {
  voucher_card: "tarjetas.json",
  voucher_online_order: "pedidos_online.json",
  agenda_question: "preguntas.json",
  agenda_day: "agenda_dias.json",
};

export type ReviewStatus = "open" | "decided" | "deferred";

/** apply = make the proposed change; keep = the data is right as it is; later = decide another day. */
export type ReviewAction = "apply" | "keep" | "later";

/** The client as it was when the check found the problem. */
export type ClientSnapshot = {
  client_name: string | null;
  client_surname: string | null;
  client_phone: string | null;
  client_email: string | null;
};

/** One word that normally carries an accent: where the suggestion comes from and how often it's seen. */
export type AccentWord = {
  from: string;
  to: string;
  /** "spanish": the usual Spanish spelling. "clients": other clients spell it that way. */
  source: "spanish" | "clients";
  /** Active clients whose name or surname has the accented spelling. */
  seen: number;
};

export type MissingAccentDetails = ClientSnapshot & { words: AccentWord[] };
export type SurnameInNameDetails = ClientSnapshot;
export type InactiveDetails = ClientSnapshot & {
  client_notes: string | null;
  created_at: string;
  deleted_bookings: number;
  last_deleted_booking: string | null;
  /** Bookings once linked to this client that now belong to another one (merges, corrections). */
  moved_bookings: number;
  deleted_vouchers: number;
};

/** The proposal of both name checks, and what "apply" sends for them. */
export type NameProposal = { client_name: string; client_surname: string | null };

// ── Vouchers ─────────────────────────────────────────────────────────────────

/** A voucher in the system, as shown next to a card or an online order. */
export type SystemVoucherSummary = {
  id: string;
  code: string;
  source: "physical" | "online";
  external_reference: string | null;
  /** Madrid date of created_at, YYYY-MM-DD. */
  sold: string;
  deleted: boolean;
  buyer: string;
  recipient: string;
  /** Charges minus refunds of the payments linked to the voucher. */
  paid: number;
  balance: number | null;
  /** Each use, with the day of its booking (or of the use when it has no booking). */
  uses: { date: string | null; amount: number }[];
  notes: string | null;
};

/** One physical gift card as transcribed (tarjetas.json), plus what the import derives from it. */
export type VoucherCardDetails = {
  card: string;
  code: string | null;
  de: string | null;
  para: string | null;
  tratamiento_raw: string | null;
  service: string | null;
  duracion_raw: string | null;
  duration_min: number | null;
  fecha_raw: string | null;
  fecha: string | null;
  expiracion_raw: string | null;
  expiracion: string | null;
  /** The blue diagonal line (or an X) that marks a redeemed card. */
  redeemed_line: boolean;
  stamp: boolean;
  notes: string | null;
  confidence: string;
  /** People the card is for: 2 for "60x2", "parejas" or "Ana y Manolo". */
  people: number;
  /** Given by the shop itself (De: Relaxzy Thai Massage or Chalida), so probably not sold. */
  shop_gift: boolean;
};

export type VoucherCandidate = SystemVoucherSummary & { score: number; why: string[] };

/** An online order that a physical card may be the printed copy of. */
export type OnlineOrderRef = {
  invoice: number;
  date: string;
  buyer: string;
  vouchers: number;
  total: number;
  names: string[];
  /** Same day and the buyer's first name: likely enough to preselect. */
  strong: boolean;
};

/** How the card's redeemed mark compares with the uses recorded in the system. */
export type CardUsage = "recorded" | "unrecorded" | "unused" | "unknown";

export type VoucherCardProposal = {
  /** The suggested vouchers come from a code written on the card. */
  by_code: boolean;
  suggested: string[];
  candidates: VoucherCandidate[];
  online_orders: OnlineOrderRef[];
  usage: CardUsage;
};

export type VoucherCardDecision = {
  action: "apply";
  /** system: it is these vouchers. online_order: the printed copy of an online order. missing: not in the system. */
  link: "system" | "online_order" | "missing";
  voucher_ids: string[];
  invoice: number | null;
  used: CardUsage;
  shop_gift: boolean;
};

/** One online order (pedidos_online.json): the shop export joined with its e-mails. */
export type OnlineOrderDetails = {
  invoice: number;
  order_id: number;
  date: string;
  buyer: string;
  email: string | null;
  total: number;
  payment_type: string;
  paid: boolean;
  status: string;
  items: { name: string; qty: number; line_total: number }[];
  forms: { date: string; para: string; de: string; message: string }[];
  vouchers: number;
};

export type OnlineOrderStatus = "ok" | "missing" | "only_deleted" | "count_differs" | "amount_differs";

export type OnlineOrderProposal = {
  status: OnlineOrderStatus;
  /** Vouchers whose external reference is this order's number, deleted ones included. */
  system: SystemVoucherSummary[];
  live_count: number;
  paid_total: number;
};

/** ok: the system is right. missing: vouchers to add. fix: something to correct (see the note). test: not a real sale. */
export type OnlineOrderOutcome = "ok" | "missing" | "fix" | "test";
export type OnlineOrderDecision = { action: "apply"; outcome: OnlineOrderOutcome; auto?: boolean };

// ── Agenda scans ─────────────────────────────────────────────────────────────

/** One open question about the paper agendas (preguntas.json), for the owner to answer. */
export type AgendaQuestionDetails = {
  n: number;
  section: string | null;
  title: string;
  /** The question as written, Markdown, with every update the transcription added. */
  text: string;
  suggestion: string | null;
};

export type AgendaQuestionDecision = { action: "apply"; answer: string; used_suggestion: boolean };

/** One row of a transcribed sheet (agenda_dias.json). Money in euros. */
export type AgendaSheetRow = {
  i: number;
  position: string;
  time: string | null;
  name: string | null;
  phone: string | null;
  service: string | null;
  service_raw: string | null;
  extras: string[];
  people: number;
  duration: number | null;
  /** Minutes each therapist worked, in the order of `letters`, when they differ. */
  durations: number[] | null;
  price: number | null;
  payment: "cash" | "card" | "mixed" | "online" | "none" | "unknown";
  split: { cash: number; card: number } | null;
  tip: { amount: number; method: string; letter: string | null } | null;
  letters: string[];
  /** Who each letter is (Fern, Yelly...), or null when it fits nobody. */
  therapists: (string | null)[];
  voucher: "redeemed" | "sold" | null;
  voucher_raw: string | null;
  status: "normal" | "crossed_out" | "erased";
  confidence: string;
  flags: string[];
};

type CheckTotal = { sum: number; total: number | null; ok: boolean | null };

/** One transcribed sheet, with the checks recomputed from its rows. */
export type AgendaDayDetails = {
  key: string;
  date: string;
  /** The scan's path inside the scans folder, e.g. "2025_04/IMG_0007.jpg". */
  scan: string;
  model: string;
  rows: AgendaSheetRow[];
  summary: {
    card_total: number | null;
    cash_total: number | null;
    cash_raw: string | null;
    cash_paid_out: unknown[];
    staff: { letter: string | null; person: string | null; hours: number | null; euros: number | null; extra: number | null; raw: string | null }[];
    voucher_sales: { amount?: number | null; payment?: string; raw?: string }[];
    tips: unknown[];
    other_raw: string | null;
    lost_requests: unknown[];
  };
  checks: {
    card: CheckTotal | null;
    cash: CheckTotal | null;
    hours: { person: string; rows: number; summary: number; ok: boolean }[];
    any_letters: boolean;
    unlettered: number;
  } | null;
  flags: string[];
};

/** A booking of that day in the system, as shown next to the sheet. */
export type AgendaSystemBooking = {
  id: string;
  /** Madrid HH:mm. */
  time: string | null;
  minutes: number | null;
  client: string;
  phone: string | null;
  service: string | null;
  price: number | null;
  status: string;
  therapist: string | null;
  therapist_id: string | null;
  group_id: string | null;
  notes: string | null;
  /** Charges minus refunds, by method. */
  card: number;
  cash: number;
  tips: { amount: number; method: string; therapist: string | null }[];
};

/** What a difference between a sheet row and its bookings is about. */
export type AgendaDiff = "money" | "method" | "tip" | "people" | "therapist";

export type AgendaRowMatch = {
  i: number;
  /**
   * matched: the row has its bookings. missing: a massage on paper with no booking. sale: a voucher
   * sale on paper with no booking (it belongs to the voucher tabs). skipped: crossed out or erased.
   */
  kind: "matched" | "missing" | "sale" | "skipped";
  booking_ids: string[];
  diffs: AgendaDiff[];
  /** Therapists the sheet gives to bookings that have none yet. */
  assign: { booking_id: string; therapist_id: string; name: string }[];
};

/** Why a day needs a look. Days with none are accepted by themselves. */
export type AgendaReason = "card_check" | "cash_check" | "hours_check" | "missing" | "system_only" | "differences" | "unknown_payment";

export type AgendaDayProposal = {
  system: AgendaSystemBooking[];
  rows: AgendaRowMatch[];
  /** Bookings with no row on paper. */
  system_only: string[];
  reasons: AgendaReason[];
  totals: { sheet_card: number; sheet_cash: number; system_card: number; system_cash: number };
};

/** ok: the match is right (assign the therapist, fix what differs). add: create the booking. wrong: the reading is wrong, keep the system. ignore: nothing to do. */
export type AgendaRowOutcome = "ok" | "add" | "wrong" | "ignore";
/** keep: the booking is right. delete: it never happened (cancelled, duplicate). */
export type AgendaSystemOutcome = "keep" | "delete";

export type AgendaDayDecision = {
  action: "apply";
  rows: { i: number; outcome: AgendaRowOutcome }[];
  system: { booking_id: string; outcome: AgendaSystemOutcome }[];
  auto?: boolean;
};

export type ReviewItem = {
  id: string;
  kind: ReviewKind;
  client_id: string | null;
  booking_id: string | null;
  voucher_id: string | null;
  business_date: string | null;
  details: unknown;
  proposal: unknown;
  status: ReviewStatus;
  decision: Record<string, unknown> | null;
  note: string | null;
  decided_at: string | null;
  /** Null for an automatic decision. */
  decided_by: string | null;
  applied_at: string | null;
  /** Changes when a search refreshes the details, so the page can reset its edits. */
  updated_at: string;
};

export type ReviewCounts = Record<ReviewKind, { open: number; deferred: number; decided: number }>;

export type ReviewListResponse = {
  counts: ReviewCounts;
  /** Open and deferred items of the requested kind. */
  items: ReviewItem[];
  /** The latest decisions of the requested kind, newest first. */
  recent: ReviewItem[];
};

/** Error codes the review routes return, so the page can explain them. */
export type ReviewError =
  | "STALE_ITEM"
  | "ALREADY_DECIDED"
  | "INVALID_NAME"
  | "CLIENT_NOT_FOUND"
  | "CLIENT_HAS_HISTORY"
  | "CHANGED_SINCE"
  | "CONTACT_TAKEN"
  | "VOUCHER_NOT_FOUND"
  | "NOTE_REQUIRED"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "FAILED";
