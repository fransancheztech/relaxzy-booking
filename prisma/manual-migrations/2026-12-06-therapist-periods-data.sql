-- Fill in the therapists' work periods known so far (table from 2026-12-06-therapist-periods.sql).
--
-- Run AFTER 2026-12-06-therapist-period-kinds.sql: periods are only "contract" or "off_contract"
-- (user, 2026-12-06). A trial or occasional help is an off-contract period with a note.
--
-- WHERE THE DATES COME FROM (the user, 2026-11-15 to 2026-12-06; see the old-data review)
--   Chalida   since the opening (05/09/2024), the boss. No end.
--   Yelly     trial 12–13/11/2024 (off contract); contract 14/11/2024–31/01/2025; worked 02/02/2025
--             off contract; contract 21/11/2025–26/03/2026 and 13/05/2026–30/09/2026.
--   Wiw       worked 31/01/2025 off contract; contract 01/02–31/08/2025.
--   Pim       11/02–15/05/2025, all off contract. Her last day on the paper agendas is 07/05/2025 (note).
--   Prada     12/05–15/06/2025 and 16/09/2025–31/05/2026.
--   Fern      10/06/2025–31/05/2026, all off contract.
--   Noi       08/03–31/03/2026; days off 11, 16, 17, 23, 24, 30 and 31/03 (note).
--   Ranoy     occasional help on 11/01/2025, 14/02/2026 and 01/04/2026 (off contract).
--   Oi        (Punyanut) worked 03/06/2026 off contract; contract 05/06–15/10/2026.
--   Fey 23/06/2026, Sumalai 08/10/2026, Pia 13/11/2026: standard contract, no end.
--
-- KINDS: what the user didn't specify (Prada, Noi, Yelly's later periods) is entered as "contract".
-- Chalida, the boss, goes in as "contract" with a note. Any of them can be changed afterwards from
-- the therapist form (admins).
--
-- Therapists by id (checked 2026-12-06), so a renamed nickname can't send a period to the wrong one.
-- The install checks itself: if any row doesn't resolve, nothing is written.
--
-- No db pull needed: this only adds data.


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: periods = 0 | therapists_found = 12 | kinds = {contract,off_contract}
SELECT
  (SELECT count(*) FROM public.therapist_periods) AS periods,
  (SELECT count(*) FROM public.therapists WHERE id IN (
     '30f34a4d-c890-4fbf-8848-1fd8806d6592', '559fd5a1-efe1-46bb-bbf4-f9ab338044a9',
     '6e467817-d246-4bf9-a9e1-7a3f9c3b8f70', 'b69474b2-c05e-404c-b6a0-f0482a4d0a30',
     'e5b20f9e-b07d-4bf4-a026-de99a8161f65', '1f5e6401-8797-476f-bd2e-3e2256731a3a',
     'f28bafe7-d157-4496-87ac-84699a35882b', 'd9be3856-a62b-493d-bf13-d4112019d849',
     '1525a84f-ef32-4899-b12a-6ecca1a9eb25', '87bf9fad-07b6-48e8-a8f0-4ee0441f652e',
     'd4d7b59c-542d-4f78-a2b5-c559aae1e565', '262cc3ba-3211-4e41-999e-3206cfdb709f'
  )) AS therapists_found,
  enum_range(NULL::public.therapist_period_kind) AS kinds;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

INSERT INTO public.therapist_periods (therapist_id, kind, starts_on, ends_on, notes)
SELECT t.id, v.kind::public.therapist_period_kind, v.starts_on, v.ends_on, v.notes
FROM (VALUES
  -- Chalida
  ('30f34a4d-c890-4fbf-8848-1fd8806d6592'::uuid, 'contract',     DATE '2024-09-05', NULL::date,         'Jefa, desde la apertura'),
  -- Yelly
  ('559fd5a1-efe1-46bb-bbf4-f9ab338044a9'::uuid, 'off_contract', DATE '2024-11-12', DATE '2024-11-13', 'A prueba, antes del contrato'),
  ('559fd5a1-efe1-46bb-bbf4-f9ab338044a9'::uuid, 'contract',     DATE '2024-11-14', DATE '2025-01-31', NULL),
  ('559fd5a1-efe1-46bb-bbf4-f9ab338044a9'::uuid, 'off_contract', DATE '2025-02-02', DATE '2025-02-02', 'Trabajó después del fin del contrato'),
  ('559fd5a1-efe1-46bb-bbf4-f9ab338044a9'::uuid, 'contract',     DATE '2025-11-21', DATE '2026-03-26', NULL),
  ('559fd5a1-efe1-46bb-bbf4-f9ab338044a9'::uuid, 'contract',     DATE '2026-05-13', DATE '2026-09-30', NULL),
  -- Wiw
  ('6e467817-d246-4bf9-a9e1-7a3f9c3b8f70'::uuid, 'off_contract', DATE '2025-01-31', DATE '2025-01-31', 'Trabajó el día antes de empezar el contrato'),
  ('6e467817-d246-4bf9-a9e1-7a3f9c3b8f70'::uuid, 'contract',     DATE '2025-02-01', DATE '2025-08-31', NULL),
  -- Pim
  ('b69474b2-c05e-404c-b6a0-f0482a4d0a30'::uuid, 'off_contract', DATE '2025-02-11', DATE '2025-05-15', 'Último día en las agendas en papel: 07/05/2025'),
  -- Prada
  ('e5b20f9e-b07d-4bf4-a026-de99a8161f65'::uuid, 'contract',     DATE '2025-05-12', DATE '2025-06-15', NULL),
  ('e5b20f9e-b07d-4bf4-a026-de99a8161f65'::uuid, 'contract',     DATE '2025-09-16', DATE '2026-05-31', NULL),
  -- Fern
  ('1f5e6401-8797-476f-bd2e-3e2256731a3a'::uuid, 'off_contract', DATE '2025-06-10', DATE '2026-05-31', NULL),
  -- Noi
  ('f28bafe7-d157-4496-87ac-84699a35882b'::uuid, 'contract',     DATE '2026-03-08', DATE '2026-03-31', 'Libró 11, 16, 17, 23, 24, 30 y 31/03'),
  -- Ranoy
  ('d9be3856-a62b-493d-bf13-d4112019d849'::uuid, 'off_contract', DATE '2025-01-11', DATE '2025-01-11', 'Ayuda puntual'),
  ('d9be3856-a62b-493d-bf13-d4112019d849'::uuid, 'off_contract', DATE '2026-02-14', DATE '2026-02-14', 'Ayuda puntual'),
  ('d9be3856-a62b-493d-bf13-d4112019d849'::uuid, 'off_contract', DATE '2026-04-01', DATE '2026-04-01', 'Ayuda puntual'),
  -- Oi (Punyanut)
  ('1525a84f-ef32-4899-b12a-6ecca1a9eb25'::uuid, 'off_contract', DATE '2026-06-03', DATE '2026-06-03', 'Trabajó antes de empezar el contrato'),
  ('1525a84f-ef32-4899-b12a-6ecca1a9eb25'::uuid, 'contract',     DATE '2026-06-05', DATE '2026-10-15', NULL),
  -- Fey, Sumalai, Pia (active, standard contract)
  ('87bf9fad-07b6-48e8-a8f0-4ee0441f652e'::uuid, 'contract',     DATE '2026-06-23', NULL::date,         NULL),
  ('d4d7b59c-542d-4f78-a2b5-c559aae1e565'::uuid, 'contract',     DATE '2026-10-08', NULL::date,         NULL),
  ('262cc3ba-3211-4e41-999e-3206cfdb709f'::uuid, 'contract',     DATE '2026-11-13', NULL::date,         NULL)
) AS v(therapist_id, kind, starts_on, ends_on, notes)
JOIN public.therapists t ON t.id = v.therapist_id;

-- Self-check: every row found its therapist. Otherwise the whole STEP is rolled back.
DO $$
DECLARE
  inserted integer;
BEGIN
  SELECT count(*) INTO inserted FROM public.therapist_periods;
  IF inserted <> 21 THEN
    RAISE EXCEPTION 'Expected 21 periods, got % (a therapist id did not match)', inserted;
  END IF;
END $$;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect 21 rows, oldest first; history_rows = 21.
SELECT coalesce(t.nickname, t.name) AS therapist, p.kind, p.starts_on, p.ends_on,
       coalesce(p.ends_on, (now() AT TIME ZONE 'Europe/Madrid')::date) - p.starts_on + 1 AS days,
       p.notes,
       (SELECT count(*) FROM public.therapist_periods_history) AS history_rows
FROM public.therapist_periods p
JOIN public.therapists t ON t.id = p.therapist_id
WHERE p.deleted_at IS NULL
ORDER BY p.starts_on, therapist;


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only if something is wrong): removes the rows this file added. They were written in one
-- transaction, so they share the same created_at, and they were the first periods in the table.
-- ─────────────────────────────────────────────────────────────────────────────
-- DELETE FROM public.therapist_periods
-- WHERE created_at = (SELECT min(created_at) FROM public.therapist_periods);
