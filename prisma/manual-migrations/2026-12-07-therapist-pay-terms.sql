-- Therapist pay terms: how each therapist is paid, and from when.
--
-- WHY (product-backlog.txt, "Condiciones de pago de las terapeutas"; user, 2026-12-07)
--   A place to keep each therapist's pay arrangement over time: a monthly net salary, a standard
--   commission per hour worked and a commission per extra hour (on a day off or a public holiday).
--   Information for admins only. Statistics and past pay per period come later: they also need each
--   therapist's days off over time and the public holidays.
--
-- WHAT THIS DOES
--   * therapist_pay_terms: one row per change of a therapist's pay. A row is the whole arrangement from
--     valid_from on, until the therapist's next row (like the price history), so periods can't overlap
--     or leave gaps. The three amounts are numeric(10,2), never empty: 0 when one doesn't apply.
--     A future valid_from is allowed (a raise agreed in advance).
--   * therapist_pay_terms_history with a trigger, like the other *_history tables.
--   * The same protection as the other new tables: RLS on with no policies, and no access for anon or
--     authenticated. The app's routes let only admins read or change it.
--   * Fills in the arrangements the user gave (2026-12-07), each from the therapist's first day worked
--     (therapist_periods):
--       salary 1.500 · 5 €/h · extra 25 €/h: Wiw (from her contract, 01/02/2025), Prada (12/05/2025),
--         Fern (off contract, 10/06/2025), Noi (08/03/2026), Oi (03/06/2026, already on these terms the
--         day before her contract), Fey (23/06/2026), Sumalai (08/10/2026), Pia (13/11/2026)
--       salary 0 · 25 €/h · extra 25 €/h: Yelly (12/11/2024, her trial days included; also her
--         off-contract 02/02/2025), Ranoy (off contract, 11/01/2025), Wiw's off-contract 31/01/2025,
--         Pim (off contract, 11/02/2025)
--       salary 0 · 0 · 0: Chalida (05/09/2024), with a note: self-employed (the owner), she isn't paid a
--         salary or commission by the business. A row rather than none, so that "known not to be paid"
--         isn't confused with "pay not entered yet".
--
-- Run each STEP on its own and compare with the expected result.
--
-- AFTER RUNNING: `npx prisma db pull` + `npx prisma generate` (two new tables).


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: terms_table = NULL | history_table = NULL | therapists_found = 12
SELECT to_regclass('public.therapist_pay_terms')         AS terms_table,
       to_regclass('public.therapist_pay_terms_history') AS history_table,
       (SELECT count(*) FROM public.therapists WHERE id IN (
          '30f34a4d-c890-4fbf-8848-1fd8806d6592',
          '559fd5a1-efe1-46bb-bbf4-f9ab338044a9', 'd9be3856-a62b-493d-bf13-d4112019d849',
          '6e467817-d246-4bf9-a9e1-7a3f9c3b8f70', 'b69474b2-c05e-404c-b6a0-f0482a4d0a30',
          'e5b20f9e-b07d-4bf4-a026-de99a8161f65', '1f5e6401-8797-476f-bd2e-3e2256731a3a',
          'f28bafe7-d157-4496-87ac-84699a35882b', '1525a84f-ef32-4899-b12a-6ecca1a9eb25',
          '87bf9fad-07b6-48e8-a8f0-4ee0441f652e', 'd4d7b59c-542d-4f78-a2b5-c559aae1e565',
          '262cc3ba-3211-4e41-999e-3206cfdb709f')) AS therapists_found;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TABLE public.therapist_pay_terms (
  id                         uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  therapist_id               uuid          NOT NULL,
  valid_from                 date          NOT NULL,
  monthly_net_salary         numeric(10,2) NOT NULL DEFAULT 0,
  standard_hourly_commission numeric(10,2) NOT NULL DEFAULT 0,
  extra_hourly_commission    numeric(10,2) NOT NULL DEFAULT 0,
  notes                      text,
  created_at                 timestamptz   NOT NULL DEFAULT now(),
  updated_at                 timestamptz   NOT NULL DEFAULT now(),
  deleted_at                 timestamptz,
  CONSTRAINT therapist_pay_terms_therapist_fkey
    FOREIGN KEY (therapist_id) REFERENCES public.therapists(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT therapist_pay_terms_amounts_check CHECK (
    monthly_net_salary >= 0 AND standard_hourly_commission >= 0 AND extra_hourly_commission >= 0)
);

-- One arrangement per therapist and day. Also serves "the row in force on day D".
CREATE UNIQUE INDEX therapist_pay_terms_active_unique
  ON public.therapist_pay_terms (therapist_id, valid_from)
  WHERE deleted_at IS NULL;

CREATE TABLE public.therapist_pay_terms_history (
  id                         uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  therapist_pay_term_id      uuid,
  therapist_id               uuid,
  valid_from                 date,
  monthly_net_salary         numeric(10,2),
  standard_hourly_commission numeric(10,2),
  extra_hourly_commission    numeric(10,2),
  notes                      text,
  created_at                 timestamptz,
  updated_at                 timestamptz,
  deleted_at                 timestamptz,
  change_type                public.change_type,
  changed_at                 timestamptz   DEFAULT now(),
  changed_by                 uuid
);

-- The history trigger, written like the others in 2026-11-14-fix-history-tables.sql.
CREATE FUNCTION public.log_therapist_pay_term_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  r public.therapist_pay_terms%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  INSERT INTO public.therapist_pay_terms_history (
    therapist_pay_term_id, therapist_id, valid_from, monthly_net_salary, standard_hourly_commission,
    extra_hourly_commission, notes, created_at, updated_at, deleted_at, change_type, changed_at, changed_by
  )
  VALUES (
    r.id, r.therapist_id, r.valid_from, r.monthly_net_salary, r.standard_hourly_commission,
    r.extra_hourly_commission, r.notes, r.created_at, r.updated_at, r.deleted_at,
    TG_OP::public.change_type, now(),
    coalesce(nullif(current_setting('app.user_id', true), '')::uuid, auth.uid())
  );
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_therapist_pay_term_changes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trigger_log_therapist_pay_term_changes
  AFTER INSERT OR DELETE OR UPDATE ON public.therapist_pay_terms
  FOR EACH ROW EXECUTE FUNCTION public.log_therapist_pay_term_changes();

ALTER TABLE public.therapist_pay_terms         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.therapist_pay_terms_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.therapist_pay_terms, public.therapist_pay_terms_history FROM anon, authenticated;

-- The arrangements given by the user (by id, so a renamed nickname can't misplace one).
INSERT INTO public.therapist_pay_terms
  (therapist_id, valid_from, monthly_net_salary, standard_hourly_commission, extra_hourly_commission, notes)
SELECT t.id, v.valid_from, v.salary, v.standard, v.extra, v.notes
FROM (VALUES
  ('30f34a4d-c890-4fbf-8848-1fd8806d6592'::uuid, DATE '2024-09-05',    0.00,  0.00,  0.00,
     'Autónoma (la dueña): el negocio no le paga sueldo ni comisiones.'),                         -- Chalida
  ('559fd5a1-efe1-46bb-bbf4-f9ab338044a9'::uuid, DATE '2024-11-12',    0.00, 25.00, 25.00, NULL),  -- Yelly
  ('d9be3856-a62b-493d-bf13-d4112019d849'::uuid, DATE '2025-01-11',    0.00, 25.00, 25.00, NULL),  -- Ranoy
  ('6e467817-d246-4bf9-a9e1-7a3f9c3b8f70'::uuid, DATE '2025-01-31',    0.00, 25.00, 25.00,
     'Día fuera de contrato: todas las horas a 25 €.'),                                           -- Wiw
  ('6e467817-d246-4bf9-a9e1-7a3f9c3b8f70'::uuid, DATE '2025-02-01', 1500.00,  5.00, 25.00, NULL),  -- Wiw
  ('b69474b2-c05e-404c-b6a0-f0482a4d0a30'::uuid, DATE '2025-02-11',    0.00, 25.00, 25.00, NULL),  -- Pim
  ('e5b20f9e-b07d-4bf4-a026-de99a8161f65'::uuid, DATE '2025-05-12', 1500.00,  5.00, 25.00, NULL),  -- Prada
  ('1f5e6401-8797-476f-bd2e-3e2256731a3a'::uuid, DATE '2025-06-10', 1500.00,  5.00, 25.00, NULL),  -- Fern
  ('f28bafe7-d157-4496-87ac-84699a35882b'::uuid, DATE '2026-03-08', 1500.00,  5.00, 25.00, NULL),  -- Noi
  ('1525a84f-ef32-4899-b12a-6ecca1a9eb25'::uuid, DATE '2026-06-03', 1500.00,  5.00, 25.00, NULL),  -- Oi
  ('87bf9fad-07b6-48e8-a8f0-4ee0441f652e'::uuid, DATE '2026-06-23', 1500.00,  5.00, 25.00, NULL),  -- Fey
  ('d4d7b59c-542d-4f78-a2b5-c559aae1e565'::uuid, DATE '2026-10-08', 1500.00,  5.00, 25.00, NULL),  -- Sumalai
  ('262cc3ba-3211-4e41-999e-3206cfdb709f'::uuid, DATE '2026-11-13', 1500.00,  5.00, 25.00, NULL)   -- Pia
) AS v(therapist_id, valid_from, salary, standard, extra, notes)
JOIN public.therapists t ON t.id = v.therapist_id;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.therapist_pay_terms) <> 13 THEN
    RAISE EXCEPTION 'Expected 13 pay terms, got %', (SELECT count(*) FROM public.therapist_pay_terms);
  END IF;
END $$;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect 13 rows, oldest first | history_rows = 13 | rls_on = true | anon_can_read = false
SELECT coalesce(t.nickname, t.name) AS therapist, p.valid_from, p.monthly_net_salary,
       p.standard_hourly_commission, p.extra_hourly_commission,
       (SELECT count(*) FROM public.therapist_pay_terms_history) AS history_rows,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.therapist_pay_terms'::regclass) AS rls_on,
       has_table_privilege('anon', 'public.therapist_pay_terms', 'SELECT') AS anon_can_read
FROM public.therapist_pay_terms p
JOIN public.therapists t ON t.id = p.therapist_id
ORDER BY p.valid_from;


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only if something breaks; removes both tables and everything in them)
-- ─────────────────────────────────────────────────────────────────────────────
-- BEGIN;
-- DROP TABLE public.therapist_pay_terms;          -- its trigger goes with it
-- DROP TABLE public.therapist_pay_terms_history;
-- DROP FUNCTION public.log_therapist_pay_term_changes();
-- COMMIT;
