-- The price history from the opening (05/09/2024), read from the scanned paper agendas.
--
-- WHY (product-backlog.txt, "Completar el histórico de precios anterior al 01/05/2026")
--   services_prices started on 01/05/2026, where the CRONOLOGÍA DE PRECIOS Y PROMOCIONES guideline
--   starts. Before that the prices were unknown, so the old-price checks on vouchers were skipped. The
--   agendas (Sep 2024 – May 2026) show the prices actually charged; the user confirmed them on
--   2026-12-07. Card payments were used to read them, since the 5 € cash discount blurs the cash ones.
--
-- WHAT THE AGENDAS SHOW (confirmed by the user, 2026-12-07)
--   * From the opening (05/09/2024): Traditional Thai 60 € / 85 €, Thai Oil and Relaxzy 50 € / 80 €,
--     Back & Shoulders and Feet & Legs 30 € / 50 € (30 / 60 min).
--   * First price change, Monday 20/01/2025: the four 60-min massages other than Traditional Thai,
--     50 € → 55 € (2025_01/IMG_0020.jpg is the first day with several at 55 €; always 55 € from 30/01).
--   * Deep Tissue was offered before 01/09/2026: 60 min 65 €, 90 min 90 €, from its first booking in
--     the agendas, 28/05/2025 (2025_05/IMG_0028.jpg; that day's 90 min was charged 95 €, the only time).
--   * Feet & Legs 60 went up to 60 € between 18/08 and 05/09/2025: the last clear 55 € is on 17/08/2025
--     (2025_08/IMG_0017.jpg, with a Thai Oil 60 for 110 € by card); 29/08/2025 (IMG_0029) was paid 55 €
--     in cash, which fits both prices (60 € less the cash discount); on 05/09/2025 (2025_09/IMG_0005.jpg)
--     a Traditional Thai 60 + Feet & Legs 60 paid 115 €, with Traditional Thai at its promotion price of
--     55 €, so 60 € (and 60 € on every later day). 01/09/2025 is used (an admin can correct it in the
--     price history on the Services page).
--   * The 120-min massages were offered before 01/09/2026 (user, 2026-12-07): Thai Oil 120 at 110 € from
--     its first booking, 29/03/2025 (2025_03/IMG_0029.jpg); Traditional Thai 120 at 120 € from its first,
--     27/07/2025 (2025_07/IMG_0027.jpg); Relaxzy 120 at 100 € on its first, 13/01/2025
--     (2025_01/IMG_0013.jpg, before the first price change), then 110 € (17/07/2025, IMG_0017).
--
-- WHAT THIS DOES
--   1. Removes (soft delete) the ten rows dated 01/05/2026. They only marked where the guideline
--      started, not a price change, and Feet & Legs 60 there said 55 € where the agendas show 60 €.
--   2. Removes (soft delete) two rows of 01/09/2026 that repeat the price already in force, so aren't
--      changes: Feet & Legs 60 (60 € since September 2025) and Traditional Thai 120 (120 € since 2025).
--   3. Adds 21 rows: the opening's ten prices, the four of 20/01/2025, Deep Tissue's two, Feet & Legs
--      60's of September 2025, and the 120-min ones (Thai Oil, Traditional Thai, and Relaxzy's two).
--   Today's prices don't change. The history trigger records every change.
--   The install checks itself (row count, today's prices, and some prices on known days); if anything
--   is off, nothing is changed.
--
-- Run each STEP on its own and compare with the expected result. No db pull needed: data only.


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: live_rows = 26 | rows_on_2026_05_01 = 10 | rows_before_2026_05_01 = 0
SELECT
  (SELECT count(*) FROM public.services_prices WHERE deleted_at IS NULL) AS live_rows,
  (SELECT count(*) FROM public.services_prices WHERE deleted_at IS NULL AND valid_from = DATE '2026-05-01') AS rows_on_2026_05_01,
  (SELECT count(*) FROM public.services_prices WHERE deleted_at IS NULL AND valid_from < DATE '2026-05-01') AS rows_before_2026_05_01;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

-- 1. The 01/05/2026 rows: only where the guideline started.
UPDATE public.services_prices
   SET deleted_at = now(), updated_at = now()
 WHERE deleted_at IS NULL AND valid_from = DATE '2026-05-01';

-- 2. Rows of 01/09/2026 that repeat the price already in force: Feet & Legs 60 (60 € since September
--    2025) and Traditional Thai 120 (120 € since 2025).
UPDATE public.services_prices sp
   SET deleted_at = now(), updated_at = now()
  FROM public.services_names n, public.services_durations d
 WHERE sp.service_name_id = n.id AND sp.service_duration_id = d.id
   AND n.deleted_at IS NULL AND sp.valid_from = DATE '2026-09-01' AND sp.deleted_at IS NULL
   AND ((n.name = 'Feet & Legs' AND d.duration = 60) OR (n.name = 'Traditional Thai' AND d.duration = 120));

-- 3. The prices the agendas show.
INSERT INTO public.services_prices (service_name_id, service_duration_id, price, valid_from, notes)
SELECT n.id, d.id, v.price, v.valid_from, v.notes
FROM (VALUES
  -- From the opening.
  ('Traditional Thai',  60, 60.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Traditional Thai',  90, 85.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Thai Oil',          60, 50.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Thai Oil',          90, 80.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Relaxzy',           60, 50.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Relaxzy',           90, 80.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Back & Shoulders',  30, 30.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Back & Shoulders',  60, 50.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Feet & Legs',       30, 30.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  ('Feet & Legs',       60, 50.00, DATE '2024-09-05', 'Precio desde la apertura (agendas en papel)'),
  -- The first price change.
  ('Thai Oil',          60, 55.00, DATE '2025-01-20', 'Primera subida de precios (agendas en papel)'),
  ('Relaxzy',           60, 55.00, DATE '2025-01-20', 'Primera subida de precios (agendas en papel)'),
  ('Back & Shoulders',  60, 55.00, DATE '2025-01-20', 'Primera subida de precios (agendas en papel)'),
  ('Feet & Legs',       60, 55.00, DATE '2025-01-20', 'Primera subida de precios (agendas en papel)'),
  -- Deep Tissue, from its first booking in the agendas.
  ('Deep Tissue',       60, 65.00, DATE '2025-05-28', 'Desde la primera reserva de Tejido Profundo en las agendas'),
  ('Deep Tissue',       90, 90.00, DATE '2025-05-28', 'Desde la primera reserva de Tejido Profundo en las agendas'),
  -- Feet & Legs 60, between 18/08 and 05/09/2025 (exact day unknown).
  ('Feet & Legs',       60, 60.00, DATE '2025-09-01', 'Subida entre el 18/08 y el 05/09/2025; el día exacto no se sabe (55 € con tarjeta el 17/08, 60 € el 05/09)'),
  -- The 120-min massages, from their first booking in the agendas.
  ('Relaxzy',          120, 100.00, DATE '2025-01-13', 'Desde la primera reserva de 120 min en las agendas (antes de la primera subida)'),
  ('Relaxzy',          120, 110.00, DATE '2025-01-20', 'Primera subida de precios (agendas en papel)'),
  ('Thai Oil',         120, 110.00, DATE '2025-03-29', 'Desde la primera reserva de 120 min en las agendas'),
  ('Traditional Thai', 120, 120.00, DATE '2025-07-27', 'Desde la primera reserva de 120 min en las agendas')
) AS v(name, minutes, price, valid_from, notes)
JOIN public.services_names     n ON n.name = v.name AND n.deleted_at IS NULL
JOIN public.services_durations d ON d.duration = v.minutes;

-- 4. Self-check. Otherwise the whole STEP is rolled back.
DO $$
DECLARE
  live       integer;
  mismatches integer;
  wrong      text;
BEGIN
  SELECT count(*) INTO live FROM public.services_prices WHERE deleted_at IS NULL;
  IF live <> 35 THEN
    RAISE EXCEPTION 'Expected 35 live price rows, got % (a name or duration did not match)', live;
  END IF;

  -- Today's price of every treatment and duration on sale is still the one in force.
  SELECT count(*) INTO mismatches
  FROM public.services_details sd
  JOIN public.services_names n ON n.id = sd.service_name_id AND n.deleted_at IS NULL
  WHERE sd.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.services_prices sp
      WHERE sp.service_name_id = sd.service_name_id AND sp.service_duration_id = sd.service_duration_id
        AND sp.deleted_at IS NULL AND sp.valid_from <= (now() AT TIME ZONE 'Europe/Madrid')::date);
  IF mismatches <> 0 THEN
    RAISE EXCEPTION '% treatment(s) on sale have no price today', mismatches;
  END IF;

  -- Some prices on known days.
  SELECT string_agg(format('%s %s on %s: %s (expected %s)', c.name, c.minutes, c.day, got.price, c.expected), '; ')
    INTO wrong
  FROM (VALUES
    ('Thai Oil',         60, DATE '2025-01-19', 50.00),
    ('Thai Oil',         60, DATE '2025-01-20', 55.00),
    ('Traditional Thai', 60, DATE '2025-01-20', 60.00),
    ('Feet & Legs',      60, DATE '2025-08-31', 55.00),
    ('Feet & Legs',      60, DATE '2025-09-01', 60.00),
    ('Feet & Legs',      60, DATE '2026-12-07', 60.00),
    ('Deep Tissue',      90, DATE '2026-08-31', 90.00),
    ('Deep Tissue',      90, DATE '2026-09-01', 100.00),
    ('Thai Oil',         60, DATE '2026-08-31', 55.00),
    ('Thai Oil',         60, DATE '2026-09-01', 60.00),
    ('Relaxzy',          120, DATE '2025-01-13', 100.00),
    ('Relaxzy',          120, DATE '2025-01-20', 110.00),
    ('Thai Oil',         120, DATE '2025-03-29', 110.00),
    ('Thai Oil',         120, DATE '2026-09-01', 115.00),
    ('Traditional Thai', 120, DATE '2026-12-07', 120.00)
  ) AS c(name, minutes, day, expected)
  LEFT JOIN LATERAL (
    SELECT sp.price FROM public.services_prices sp
    JOIN public.services_names n ON n.id = sp.service_name_id
    JOIN public.services_durations d ON d.id = sp.service_duration_id
    WHERE n.name = c.name AND n.deleted_at IS NULL AND d.duration = c.minutes
      AND sp.deleted_at IS NULL AND sp.valid_from <= c.day
    ORDER BY sp.valid_from DESC LIMIT 1
  ) got ON true
  WHERE got.price IS DISTINCT FROM c.expected;
  IF wrong IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected prices: %', wrong;
  END IF;
END $$;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- The periods, as the Services page shows them. Expect 35 rows, e.g. Thai Oil 60: 50 € from
-- 05/09/2024 to 19/01/2025, 55 € to 31/08/2026, 60 € from 01/09/2026.
SELECT n.name, d.duration AS minutes, sp.price, sp.valid_from,
       lead(sp.valid_from) OVER w - 1 AS valid_to
FROM public.services_prices sp
JOIN public.services_names     n ON n.id = sp.service_name_id
JOIN public.services_durations d ON d.id = sp.service_duration_id
WHERE sp.deleted_at IS NULL
WINDOW w AS (PARTITION BY sp.service_name_id, sp.service_duration_id ORDER BY sp.valid_from)
ORDER BY n.name, d.duration, sp.valid_from;


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only if something is wrong): removes the 21 added rows and brings back the 12 removed ones.
-- Run it before any later price change is entered.
-- ─────────────────────────────────────────────────────────────────────────────
-- BEGIN;
-- UPDATE public.services_prices SET deleted_at = now(), updated_at = now()
--  WHERE deleted_at IS NULL AND valid_from < DATE '2026-05-01';
-- UPDATE public.services_prices SET deleted_at = NULL, updated_at = now()
--  WHERE deleted_at IS NOT NULL
--    AND deleted_at = (SELECT max(deleted_at) FROM public.services_prices WHERE valid_from >= DATE '2026-05-01');
-- COMMIT;
