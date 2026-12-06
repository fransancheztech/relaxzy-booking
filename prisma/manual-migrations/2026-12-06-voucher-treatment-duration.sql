-- Vouchers: record which treatment and duration a voucher was bought for.
--
-- WHY
--   The voucher guide lists "tratamiento y duración" as recommended data, but vouchers have no field
--   for them. With them the app can warn when a voucher is sold for Deep Tissue, and add a softer hint
--   when a voucher bought for 90 min is used on 60 min (plans/2026-12-06-booking-rule-guardrails.md,
--   section 4).
--
-- WHAT THIS DOES
--   * vouchers.service_id (→ services_names, the same as bookings.service_id) and
--     vouchers.duration_minutes. Both optional: a voucher can still be a plain amount, and every
--     existing voucher stays empty (the old-data review can fill them from the transcribed cards).
--   * The two go together or not at all (CHECK). "60 min" without a treatment is exactly the
--     ambiguous case the plan avoids: a voucher is worth its balance, and these two fields only
--     record what it was bought for.
--   * vouchers_history gets the same two columns, and log_voucher_changes() copies them. The function
--     below is the one installed by 2026-11-14-fix-history-tables.sql (checked live on 2026-12-06)
--     with only the two columns added: same header (plpgsql, SECURITY INVOKER), same trigger.
--   * Changes no existing data.
--
-- Run each STEP on its own and compare with the expected result.
--
-- AFTER RUNNING (together with 2026-12-06-service-price-history.sql):
--   `npx prisma db pull` + `npx prisma generate` (new fields on vouchers and vouchers_history).


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: voucher_columns = 0 | history_columns = 0 | function_copies_them = false.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'vouchers'
      AND column_name IN ('service_id', 'duration_minutes')) AS voucher_columns,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'vouchers_history'
      AND column_name IN ('service_id', 'duration_minutes')) AS history_columns,
  strpos(pg_get_functiondef('public.log_voucher_changes()'::regprocedure), 'duration_minutes') > 0
    AS function_copies_them;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

ALTER TABLE public.vouchers
  ADD COLUMN service_id       uuid,
  ADD COLUMN duration_minutes integer;

ALTER TABLE public.vouchers
  ADD CONSTRAINT vouchers_service_name_fkey
    FOREIGN KEY (service_id) REFERENCES public.services_names(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT vouchers_duration_minutes_check
    CHECK (duration_minutes > 0),
  ADD CONSTRAINT vouchers_treatment_and_duration_together
    CHECK ((service_id IS NULL) = (duration_minutes IS NULL));

ALTER TABLE public.vouchers_history
  ADD COLUMN service_id       uuid,
  ADD COLUMN duration_minutes integer;

CREATE OR REPLACE FUNCTION public.log_voucher_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  r public.vouchers%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  INSERT INTO public.vouchers_history (
    id, voucher_id, buyer_id, recipient_id, code, balance, notes, source, external_reference,
    service_id, duration_minutes,
    created_at, updated_at, expiration_date, deleted_at, change_type, changed_at, changed_by
  )
  VALUES (
    gen_random_uuid(), r.id, r.buyer_id, r.recipient_id, r.code, r.balance, r.notes, r.source,
    r.external_reference,
    r.service_id, r.duration_minutes,
    r.created_at, r.updated_at, r.expiration_date, r.deleted_at,
    TG_OP::change_type, now(),
    coalesce(nullif(current_setting('app.user_id', true), '')::uuid, auth.uid())
  );
  RETURN NULL;
END;
$$;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: voucher_columns = 2 | history_columns = 2 | constraints = 3 | function_copies_them = true
--         | vouchers_with_treatment = 0
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'vouchers'
      AND column_name IN ('service_id', 'duration_minutes')) AS voucher_columns,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'vouchers_history'
      AND column_name IN ('service_id', 'duration_minutes')) AS history_columns,
  (SELECT count(*) FROM pg_constraint
    WHERE conrelid = 'public.vouchers'::regclass
      AND conname IN ('vouchers_service_name_fkey', 'vouchers_duration_minutes_check',
                      'vouchers_treatment_and_duration_together')) AS constraints,
  strpos(pg_get_functiondef('public.log_voucher_changes()'::regprocedure), 'duration_minutes') > 0
    AS function_copies_them,
  (SELECT count(*) FROM public.vouchers WHERE service_id IS NOT NULL) AS vouchers_with_treatment;

-- Then, in the app, edit any voucher's notes and save: the newest vouchers_history row of that
-- voucher must appear as usual (service_id and duration_minutes empty).


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only if something breaks). The function goes back first, then the columns.
-- Dropping the columns drops their constraints too, and any treatment/duration saved meanwhile.
-- ─────────────────────────────────────────────────────────────────────────────
-- BEGIN;
-- CREATE OR REPLACE FUNCTION public.log_voucher_changes()
-- RETURNS trigger
-- LANGUAGE plpgsql
-- AS $$
-- DECLARE
--   r public.vouchers%ROWTYPE;
-- BEGIN
--   IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
--   INSERT INTO public.vouchers_history (
--     id, voucher_id, buyer_id, recipient_id, code, balance, notes, source, external_reference,
--     created_at, updated_at, expiration_date, deleted_at, change_type, changed_at, changed_by
--   )
--   VALUES (
--     gen_random_uuid(), r.id, r.buyer_id, r.recipient_id, r.code, r.balance, r.notes, r.source,
--     r.external_reference, r.created_at, r.updated_at, r.expiration_date, r.deleted_at,
--     TG_OP::change_type, now(),
--     coalesce(nullif(current_setting('app.user_id', true), '')::uuid, auth.uid())
--   );
--   RETURN NULL;
-- END;
-- $$;
-- ALTER TABLE public.vouchers_history DROP COLUMN service_id, DROP COLUMN duration_minutes;
-- ALTER TABLE public.vouchers         DROP COLUMN service_id, DROP COLUMN duration_minutes;
-- COMMIT;
