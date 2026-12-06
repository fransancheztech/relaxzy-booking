-- services_details.price becomes optional, on the way to being removed.
--
-- WHY
--   Prices now live in services_prices (2026-12-06-service-price-history.sql), and that table is to
--   be the only place they live (user, 2026-12-06). services_details keeps saying which durations
--   each treatment offers.
--
--   The column can't simply be dropped: the app running in production reads and writes it until
--   the new code is deployed, and a new services_details row can't be created without a price while
--   the column is NOT NULL. So, in three moves:
--     1. this file: the price may be empty. The deployed app keeps working (it still writes it).
--     2. the new code stops reading and writing services_details.price, and is deployed.
--     3. a later file drops the column, with the history trigger and the bookings_with_details view
--        that still mention it.
--
-- Changes no data: every row keeps its price.
--
-- AFTER RUNNING: `npx prisma db pull` + `npx prisma generate` (services_details.price becomes Decimal?).


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: is_nullable = NO
SELECT is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'services_details' AND column_name = 'price';


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.services_details ALTER COLUMN price DROP NOT NULL;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: is_nullable = YES | rows_without_price = 0
SELECT (SELECT is_nullable
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'services_details' AND column_name = 'price')
         AS is_nullable,
       (SELECT count(*) FROM public.services_details WHERE price IS NULL) AS rows_without_price;


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only before any row has been saved without a price)
-- ─────────────────────────────────────────────────────────────────────────────
-- ALTER TABLE public.services_details ALTER COLUMN price SET NOT NULL;
