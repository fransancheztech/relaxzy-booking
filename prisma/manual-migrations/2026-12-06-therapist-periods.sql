-- Therapist work periods: when each therapist was under contract, and which other days she worked.
--
-- WHY (product-backlog.txt, "Periodos de trabajo de terapeutas")
--   The contract's legal days and the days actually worked are different things, and both matter
--   (user, 2026-11-28). E.g. Yelly's contract started on 14/11/2024, but she worked 12 and 13/11/2024
--   as trial days; Wiw's contract started on 01/02/2025, but she worked 31/01; Ranoy helped on single
--   days. Today this only lives in notes and in the old-data review.
--
-- WHAT THIS DOES
--   * therapist_periods: one row per period. kind says what it was:
--       contract       under contract (the legal days)
--       trial          trial days before a contract
--       off_contract   days worked outside a contract
--       occasional     occasional help (a single day is a period starting and ending that day)
--     ends_on empty = still open. Periods may overlap (e.g. an off-contract day next to a contract):
--     the app shows them in order and doesn't judge them.
--   * It is information only. It does NOT replace the therapist's "active" switch, and a booking with
--     a therapist outside her periods, on her day off, on sick leave or on vacation is never blocked or
--     warned about (user, 2026-12-06): therapists often work extra days.
--   * Admins only: the app's routes refuse everyone else (user, 2026-12-06).
--   * therapist_periods_history with a trigger, like the other *_history tables (the row as it is
--     after the change; changed_at, and changed_by from app.user_id).
--   * The same protection as review_items: RLS on with no policies, and no access for anon or
--     authenticated. Only the app (through Prisma) reads or writes them.
--   * Changes no existing data. The confirmed dates are entered afterwards (from the app, or a
--     separate data file once the old-data review has confirmed them).
--
-- Run each STEP on its own and compare with the expected result.
--
-- AFTER RUNNING: `npx prisma db pull` + `npx prisma generate` (a new enum and two new tables).


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: periods_table = NULL | history_table = NULL | kind_type = NULL
SELECT to_regclass('public.therapist_periods')         AS periods_table,
       to_regclass('public.therapist_periods_history') AS history_table,
       to_regtype('public.therapist_period_kind')      AS kind_type;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TYPE public.therapist_period_kind AS ENUM ('contract', 'trial', 'off_contract', 'occasional');

CREATE TABLE public.therapist_periods (
  id           uuid                         PRIMARY KEY DEFAULT gen_random_uuid(),
  therapist_id uuid                         NOT NULL,
  kind         public.therapist_period_kind NOT NULL,
  starts_on    date                         NOT NULL,
  ends_on      date,
  notes        text,
  created_at   timestamptz                  NOT NULL DEFAULT now(),
  updated_at   timestamptz                  NOT NULL DEFAULT now(),
  deleted_at   timestamptz,
  CONSTRAINT therapist_periods_therapist_fkey
    FOREIGN KEY (therapist_id) REFERENCES public.therapists(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT therapist_periods_dates_check CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE INDEX therapist_periods_therapist_idx
  ON public.therapist_periods (therapist_id, starts_on)
  WHERE deleted_at IS NULL;

CREATE TABLE public.therapist_periods_history (
  id                  uuid                         PRIMARY KEY DEFAULT gen_random_uuid(),
  therapist_period_id uuid,
  therapist_id        uuid,
  kind                public.therapist_period_kind,
  starts_on           date,
  ends_on             date,
  notes               text,
  created_at          timestamptz,
  updated_at          timestamptz,
  deleted_at          timestamptz,
  change_type         public.change_type,
  changed_at          timestamptz                  DEFAULT now(),
  changed_by          uuid
);

-- The history trigger, written like the others in 2026-11-14-fix-history-tables.sql.
CREATE FUNCTION public.log_therapist_period_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  r public.therapist_periods%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  INSERT INTO public.therapist_periods_history (
    therapist_period_id, therapist_id, kind, starts_on, ends_on, notes,
    created_at, updated_at, deleted_at, change_type, changed_at, changed_by
  )
  VALUES (
    r.id, r.therapist_id, r.kind, r.starts_on, r.ends_on, r.notes,
    r.created_at, r.updated_at, r.deleted_at, TG_OP::public.change_type, now(),
    coalesce(nullif(current_setting('app.user_id', true), '')::uuid, auth.uid())
  );
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_therapist_period_changes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trigger_log_therapist_period_changes
  AFTER INSERT OR DELETE OR UPDATE ON public.therapist_periods
  FOR EACH ROW EXECUTE FUNCTION public.log_therapist_period_changes();

ALTER TABLE public.therapist_periods         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.therapist_periods_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.therapist_periods, public.therapist_periods_history FROM anon, authenticated;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: periods = 0 | kinds = {contract,trial,off_contract,occasional} | rls_on = true
--         | anon_can_read = false | authenticated_can_read = false | has_trigger = true
SELECT
  (SELECT count(*) FROM public.therapist_periods) AS periods,
  enum_range(NULL::public.therapist_period_kind)  AS kinds,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.therapist_periods'::regclass) AS rls_on,
  has_table_privilege('anon',          'public.therapist_periods', 'SELECT') AS anon_can_read,
  has_table_privilege('authenticated', 'public.therapist_periods', 'SELECT') AS authenticated_can_read,
  EXISTS (SELECT 1 FROM pg_trigger
           WHERE tgrelid = 'public.therapist_periods'::regclass
             AND tgname = 'trigger_log_therapist_period_changes') AS has_trigger;


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only if something breaks; removes both tables and everything in them)
-- ─────────────────────────────────────────────────────────────────────────────
-- BEGIN;
-- DROP TABLE public.therapist_periods;          -- its trigger goes with it
-- DROP TABLE public.therapist_periods_history;
-- DROP FUNCTION public.log_therapist_period_changes();
-- DROP TYPE public.therapist_period_kind;
-- COMMIT;
