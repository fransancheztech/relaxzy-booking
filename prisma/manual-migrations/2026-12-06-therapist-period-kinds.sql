-- Therapist work periods: only two kinds, "contract" and "off_contract".
--
-- WHY (user, 2026-12-06)
--   "trial" and "occasional" are both, in the end, days under contract or days off contract, and
--   choosing them hides which of the two they were: the one thing that matters to the business. A
--   trial or occasional help is kept in the period's note when needed.
--
-- WHAT THIS DOES
--   Postgres can't drop values from an enum, so the type is rebuilt: the old one is renamed, the new
--   one created with the two values, both columns (therapist_periods.kind and
--   therapist_periods_history.kind) moved onto it, and the old one dropped. The trigger function
--   needs no change (it copies the row's own kind).
--   Changes no data: no period exists yet (checked 2026-12-06), and STEP 0 confirms none uses the two
--   kinds being removed.
--
-- Run each STEP on its own and compare with the expected result. Run it BEFORE
-- 2026-12-06-therapist-periods-data.sql.
--
-- AFTER RUNNING: `npx prisma db pull` + `npx prisma generate` (the enum loses two values).


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: kinds = {contract,trial,off_contract,occasional} | periods_using_them = 0 | history_using_them = 0
SELECT enum_range(NULL::public.therapist_period_kind) AS kinds,
       (SELECT count(*) FROM public.therapist_periods
         WHERE kind::text IN ('trial', 'occasional')) AS periods_using_them,
       (SELECT count(*) FROM public.therapist_periods_history
         WHERE kind::text IN ('trial', 'occasional')) AS history_using_them;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

ALTER TYPE public.therapist_period_kind RENAME TO therapist_period_kind_old;

CREATE TYPE public.therapist_period_kind AS ENUM ('contract', 'off_contract');

ALTER TABLE public.therapist_periods
  ALTER COLUMN kind TYPE public.therapist_period_kind USING kind::text::public.therapist_period_kind;

ALTER TABLE public.therapist_periods_history
  ALTER COLUMN kind TYPE public.therapist_period_kind USING kind::text::public.therapist_period_kind;

DROP TYPE public.therapist_period_kind_old;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: kinds = {contract,off_contract} | old_type = NULL | column_type = therapist_period_kind (twice)
SELECT enum_range(NULL::public.therapist_period_kind) AS kinds,
       to_regtype('public.therapist_period_kind_old') AS old_type,
       (SELECT udt_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'therapist_periods' AND column_name = 'kind') AS column_type,
       (SELECT udt_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'therapist_periods_history' AND column_name = 'kind') AS history_column_type;


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only while no period uses a value the old type lacks; both kinds exist in it)
-- ─────────────────────────────────────────────────────────────────────────────
-- BEGIN;
-- ALTER TYPE public.therapist_period_kind RENAME TO therapist_period_kind_new;
-- CREATE TYPE public.therapist_period_kind AS ENUM ('contract', 'trial', 'off_contract', 'occasional');
-- ALTER TABLE public.therapist_periods
--   ALTER COLUMN kind TYPE public.therapist_period_kind USING kind::text::public.therapist_period_kind;
-- ALTER TABLE public.therapist_periods_history
--   ALTER COLUMN kind TYPE public.therapist_period_kind USING kind::text::public.therapist_period_kind;
-- DROP TYPE public.therapist_period_kind_new;
-- COMMIT;
