-- Price history: what each treatment and duration cost on any past day.
--
-- WHY
--   Vouchers sold under an older price list keep their old prices (user, 2026-12-06). services_details
--   only holds today's price, so nothing can tell what a Thai Oil 60 cost when a voucher was sold in
--   August 2026. The voucher checks (rule 3.8) and the "what this voucher covers" hints need it
--   (plans/2026-12-06-booking-rule-guardrails.md, section 4b).
--
-- HOW IT IS STORED
--   One row per price change: "from valid_from on, this treatment and duration costs price".
--   * A price lasts until the next row's valid_from. So periods can never overlap or leave gaps, and
--     correcting the date of a change moves the end of the previous period with it.
--   * The price on a day D is the row with the latest valid_from <= D. Before the first row the price
--     is unknown, and the checks that need it are skipped.
--   * The latest row is today's price. Until the app reads its prices from here, services_details.price
--     stays too and the latest row must equal it. The Services page saves a new price with the day it
--     applies from (today or earlier; the app enforces that, so it can change later).
--   * Keyed by treatment (services_names) and duration (services_durations), like services_details,
--     so a treatment's history survives one of its durations being removed and added back.
--   * valid_from is a business day (Europe/Madrid).
--
-- WHAT THIS DOES
--   1. services_prices, and services_prices_history with a trigger like the other *_history tables
--      (copies the row as it is after the change; changed_at, and changed_by from app.user_id).
--   2. The same protection as review_items: RLS on with no policies, and no access for anon or
--      authenticated. Only the app (through Prisma) reads or writes them.
--   3. Fills in the prices the CRONOLOGÍA DE PRECIOS Y PROMOCIONES guideline gives:
--        - from 01/09/2026: today's 16 prices (they match the guideline's "new" column);
--        - from 01/05/2026: the 10 earlier prices of its "previous" column.
--      01/05/2026 is only where the guideline's chart starts. The previous price list surely applied
--      before that, but since when, and what applied before it, isn't written anywhere. Days before
--      01/05/2026 stay unknown until the prices seen in the transcribed agendas (Sep 2024 – May 2026)
--      are confirmed; that will be its own data file.
--      Deep Tissue and the 120-min massages were not offered before 01/09/2026 ("—" in the guideline),
--      so they only get today's price.
--   The install checks itself: if the 26 rows don't all resolve, or any price on sale today differs
--   from services_details, it stops and nothing is created.
--
-- Run each STEP on its own and compare with the expected result.
--
-- AFTER RUNNING (together with 2026-12-06-voucher-treatment-duration.sql):
--   `npx prisma db pull` + `npx prisma generate` (two new tables, so two new Prisma models).


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: prices_table = NULL | history_table = NULL | live_prices = 16
SELECT to_regclass('public.services_prices')         AS prices_table,
       to_regclass('public.services_prices_history') AS history_table,
       (SELECT count(*) FROM public.services_details sd
          JOIN public.services_names n ON n.id = sd.service_name_id
         WHERE sd.deleted_at IS NULL AND n.deleted_at IS NULL) AS live_prices;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

-- 1. The tables.
CREATE TABLE public.services_prices (
  id                  uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  service_name_id     uuid          NOT NULL,
  service_duration_id uuid          NOT NULL,
  price               numeric(10,2) NOT NULL,
  valid_from          date          NOT NULL,
  notes               text,
  created_at          timestamptz   NOT NULL DEFAULT now(),
  updated_at          timestamptz   NOT NULL DEFAULT now(),
  deleted_at          timestamptz,
  CONSTRAINT services_prices_service_name_fkey
    FOREIGN KEY (service_name_id) REFERENCES public.services_names(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT services_prices_service_duration_fkey
    FOREIGN KEY (service_duration_id) REFERENCES public.services_durations(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT services_prices_price_check CHECK (price >= 0)
);

-- One live price per treatment, duration and day. Also serves "the latest row on or before day D".
CREATE UNIQUE INDEX services_prices_active_unique
  ON public.services_prices (service_name_id, service_duration_id, valid_from)
  WHERE deleted_at IS NULL;

CREATE TABLE public.services_prices_history (
  id                  uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  service_price_id    uuid,
  service_name_id     uuid,
  service_duration_id uuid,
  price               numeric(10,2),
  valid_from          date,
  notes               text,
  created_at          timestamptz,
  updated_at          timestamptz,
  deleted_at          timestamptz,
  change_type         public.change_type,
  changed_at          timestamptz   DEFAULT now(),
  changed_by          uuid
);

-- 2. The history trigger, written like the others in 2026-11-14-fix-history-tables.sql.
CREATE FUNCTION public.log_services_prices_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  r public.services_prices%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  INSERT INTO public.services_prices_history (
    service_price_id, service_name_id, service_duration_id, price, valid_from, notes,
    created_at, updated_at, deleted_at, change_type, changed_at, changed_by
  )
  VALUES (
    r.id, r.service_name_id, r.service_duration_id, r.price, r.valid_from, r.notes,
    r.created_at, r.updated_at, r.deleted_at, TG_OP::public.change_type, now(),
    coalesce(nullif(current_setting('app.user_id', true), '')::uuid, auth.uid())
  );
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_services_prices_changes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trigger_log_services_prices_changes
  AFTER INSERT OR DELETE OR UPDATE ON public.services_prices
  FOR EACH ROW EXECUTE FUNCTION public.log_services_prices_changes();

-- 3. Closed to the public API.
ALTER TABLE public.services_prices         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services_prices_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.services_prices, public.services_prices_history FROM anon, authenticated;

-- 4. The prices of the CRONOLOGÍA DE PRECIOS Y PROMOCIONES guideline, by name.
INSERT INTO public.services_prices (service_name_id, service_duration_id, price, valid_from, notes)
SELECT n.id, d.id, v.price, v.valid_from, 'Guía CRONOLOGÍA DE PRECIOS Y PROMOCIONES'
FROM (VALUES
  -- The previous price list (known from 01/05/2026, see the header).
  ('Traditional Thai',  60,  60.00, DATE '2026-05-01'),
  ('Traditional Thai',  90,  85.00, DATE '2026-05-01'),
  ('Thai Oil',          60,  55.00, DATE '2026-05-01'),
  ('Thai Oil',          90,  80.00, DATE '2026-05-01'),
  ('Relaxzy',           60,  55.00, DATE '2026-05-01'),
  ('Relaxzy',           90,  80.00, DATE '2026-05-01'),
  ('Back & Shoulders',  30,  30.00, DATE '2026-05-01'),
  ('Back & Shoulders',  60,  55.00, DATE '2026-05-01'),
  ('Feet & Legs',       30,  30.00, DATE '2026-05-01'),
  ('Feet & Legs',       60,  55.00, DATE '2026-05-01'),
  -- The price rise of 01/09/2026 (today's prices).
  ('Traditional Thai',  60,  65.00, DATE '2026-09-01'),
  ('Traditional Thai',  90,  90.00, DATE '2026-09-01'),
  ('Traditional Thai', 120, 120.00, DATE '2026-09-01'),
  ('Thai Oil',          60,  60.00, DATE '2026-09-01'),
  ('Thai Oil',          90,  85.00, DATE '2026-09-01'),
  ('Thai Oil',         120, 115.00, DATE '2026-09-01'),
  ('Relaxzy',           60,  60.00, DATE '2026-09-01'),
  ('Relaxzy',           90,  85.00, DATE '2026-09-01'),
  ('Relaxzy',          120, 115.00, DATE '2026-09-01'),
  ('Back & Shoulders',  30,  35.00, DATE '2026-09-01'),
  ('Back & Shoulders',  60,  60.00, DATE '2026-09-01'),
  ('Feet & Legs',       30,  35.00, DATE '2026-09-01'),
  ('Feet & Legs',       60,  60.00, DATE '2026-09-01'),
  ('Deep Tissue',       60,  70.00, DATE '2026-09-01'),
  ('Deep Tissue',       90, 100.00, DATE '2026-09-01'),
  ('Deep Tissue',      120, 140.00, DATE '2026-09-01')
) AS v(name, minutes, price, valid_from)
JOIN public.services_names     n ON n.name = v.name AND n.deleted_at IS NULL
JOIN public.services_durations d ON d.duration = v.minutes;

-- 5. Self-check: every row resolved, and today's price of every treatment and duration on sale
--    equals services_details. Otherwise the whole STEP is rolled back.
DO $$
DECLARE
  inserted   integer;
  mismatches integer;
BEGIN
  SELECT count(*) INTO inserted FROM public.services_prices;
  IF inserted <> 26 THEN
    RAISE EXCEPTION 'Expected 26 price rows, got % (a treatment or duration name did not match)', inserted;
  END IF;

  SELECT count(*) INTO mismatches
  FROM public.services_details sd
  JOIN public.services_names n ON n.id = sd.service_name_id AND n.deleted_at IS NULL
  LEFT JOIN LATERAL (
    SELECT sp.price
    FROM public.services_prices sp
    WHERE sp.service_name_id = sd.service_name_id
      AND sp.service_duration_id = sd.service_duration_id
      AND sp.deleted_at IS NULL
      AND sp.valid_from <= (now() AT TIME ZONE 'Europe/Madrid')::date
    ORDER BY sp.valid_from DESC
    LIMIT 1
  ) today ON true
  WHERE sd.deleted_at IS NULL
    AND today.price IS DISTINCT FROM sd.price;
  IF mismatches <> 0 THEN
    RAISE EXCEPTION '% price(s) on sale today differ from services_details', mismatches;
  END IF;
END $$;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- 2a. Expect: prices = 26 | history_rows = 26 | rls_on = true | anon_can_read = false
--             | authenticated_can_read = false
SELECT
  (SELECT count(*) FROM public.services_prices)         AS prices,
  (SELECT count(*) FROM public.services_prices_history) AS history_rows,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.services_prices'::regclass) AS rls_on,
  has_table_privilege('anon',          'public.services_prices', 'SELECT') AS anon_can_read,
  has_table_privilege('authenticated', 'public.services_prices', 'SELECT') AS authenticated_can_read;

-- 2b. The periods, as the Services page will show them. Expect 26 rows: the 10 previous prices
--     from 01/05/2026 to 31/08/2026, and today's 16 from 01/09/2026 with no end.
SELECT n.name, d.duration AS minutes, sp.price, sp.valid_from,
       lead(sp.valid_from) OVER w - 1 AS valid_to
FROM public.services_prices sp
JOIN public.services_names     n ON n.id = sp.service_name_id
JOIN public.services_durations d ON d.id = sp.service_duration_id
WHERE sp.deleted_at IS NULL
WINDOW w AS (PARTITION BY sp.service_name_id, sp.service_duration_id ORDER BY sp.valid_from)
ORDER BY n.name, d.duration, sp.valid_from;


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only if something breaks; removes both tables and everything in them)
-- ─────────────────────────────────────────────────────────────────────────────
-- BEGIN;
-- DROP TABLE public.services_prices;          -- its trigger goes with it
-- DROP TABLE public.services_prices_history;
-- DROP FUNCTION public.log_services_prices_changes();
-- COMMIT;
