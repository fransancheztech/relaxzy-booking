-- Drop services_details.price: prices live only in services_prices now (user, 2026-12-06).
--
-- ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
-- │ RUN ONLY AFTER the app version that no longer reads or writes services_details.price is      │
-- │ deployed to production (the commit after 7e67e6e, where src/lib/services/prices.ts has no    │
-- │ syncDetailPrice). An older deployed version still reads this column: dropping it first would  │
-- │ break the service lists of the booking forms until the deploy.                                │
-- └──────────────────────────────────────────────────────────────────────────────────────────────┘
--
-- The last of the three moves described in 2026-12-06-services-details-price-optional.sql.
-- services_details keeps saying which durations each treatment offers; what each one costs, on any
-- day, is in services_prices (2026-12-06-service-price-history.sql).
--
-- WHAT THIS DOES (checked live on 2026-12-06: only these two objects use the column)
--   1. log_services_details_changes() stops copying the price. services_details_history keeps its
--      price column, so the old history rows keep their prices; new rows leave it empty. Same header
--      as before (plpgsql, SECURITY INVOKER), same trigger.
--   2. The view bookings_with_details is recreated without its service_catalog_price column. Nothing
--      in the app uses this view; it is kept as it was otherwise: same columns, security_invoker on,
--      the same grants (postgres, service_role, prisma; nothing for anon or authenticated).
--   3. Drops services_details.price.
--
-- Run each STEP on its own and compare with the expected result.
--
-- AFTER RUNNING: `npx prisma db pull` + `npx prisma generate` (services_details loses price, the
-- view loses service_catalog_price). No code uses either, so nothing else changes.


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: price_column = YES (exists, already optional) | views_using_it = bookings_with_details
--         | function_copies_it = true
SELECT
  (SELECT is_nullable FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'services_details' AND column_name = 'price') AS price_column,
  (SELECT string_agg(DISTINCT v.relname, ', ')
     FROM pg_depend d
     JOIN pg_rewrite r ON r.oid = d.objid
     JOIN pg_class v ON v.oid = r.ev_class
     JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
    WHERE d.refobjid = 'public.services_details'::regclass AND a.attname = 'price') AS views_using_it,
  strpos(pg_get_functiondef('public.log_services_details_changes()'::regprocedure), 'r.price') > 0
    AS function_copies_it;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

-- 1. The history trigger, without the price.
CREATE OR REPLACE FUNCTION public.log_services_details_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  r public.services_details%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  INSERT INTO public.services_details_history (
    service_details_id, service_name_id, service_duration_id, notes,
    created_at, deleted_at, change_type, changed_at, changed_by
  )
  VALUES (
    r.id, r.service_name_id, r.service_duration_id, r.notes,
    r.created_at, r.deleted_at, TG_OP::public.change_type, now(),
    coalesce(nullif(current_setting('app.user_id', true), '')::uuid, auth.uid())
  );
  RETURN NULL;
END;
$$;

-- 2. The view, without service_catalog_price (a column can't be removed by CREATE OR REPLACE VIEW).
DROP VIEW public.bookings_with_details;

CREATE VIEW public.bookings_with_details WITH (security_invoker = on) AS
SELECT b.id AS booking_id,
    b.start_time AS booking_start_time,
    b.end_time AS booking_end_time,
    b.notes AS booking_notes,
    b.status AS booking_status,
    b.price AS booking_price,
    b.created_at AS booking_created_at,
    b.updated_at AS booking_updated_at,
    c.id AS client_id,
    c.client_name,
    c.client_surname,
    c.client_email,
    c.client_phone,
    c.client_notes,
    c.created_at AS client_created_at,
    sn.id AS service_id,
    sn.name AS service_name,
    sn.created_at AS service_created_at,
    sn.short_name AS service_short_name,
    sn.notes AS service_notes,
    sn.deleted_at AS service_deleted_at,
    sd.id AS service_duration_id,
    sd.duration AS service_duration,
    sd.notes AS service_duration_notes,
    sd.created_at AS service_duration_created_at,
    sd.deleted_at AS service_duration_deleted_at,
    sdet.id AS service_details_id,
    sdet.notes AS service_details_notes,
    sdet.created_at AS service_details_created_at,
    sdet.deleted_at AS service_details_deleted_at,
    p.payment_id,
    p.amount AS payment_amount,
    p.method AS payment_method,
    p.refunded_amount AS payment_refunded,
    p.refunded_at AS payment_refunded_at,
    p.paid_at AS payment_paid_at,
    p.created_at AS payment_created_at,
    p.notes AS payment_notes
   FROM bookings b
     LEFT JOIN clients c ON b.client_id = c.id
     LEFT JOIN services_names sn ON b.service_id = sn.id
     LEFT JOIN services_details sdet ON sdet.service_name_id = sn.id
     LEFT JOIN services_durations sd ON sd.id = sdet.service_duration_id
     LEFT JOIN payments_summary p ON p.booking_id = b.id;

REVOKE ALL ON public.bookings_with_details FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bookings_with_details TO service_role, prisma;

-- 3. The column.
ALTER TABLE public.services_details DROP COLUMN price;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: price_column = NULL | function_copies_it = false | view_options = {security_invoker=on}
--         | view_grants = {postgres=arwdDxt/postgres,service_role=arwdDxt/postgres,prisma=arwdDxt/postgres}
--         (the order of the grants may differ)
SELECT
  (SELECT is_nullable FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'services_details' AND column_name = 'price') AS price_column,
  strpos(pg_get_functiondef('public.log_services_details_changes()'::regprocedure), 'r.price') > 0
    AS function_copies_it,
  (SELECT reloptions FROM pg_class WHERE oid = 'public.bookings_with_details'::regclass) AS view_options,
  (SELECT relacl FROM pg_class WHERE oid = 'public.bookings_with_details'::regclass) AS view_grants;

-- Then, on the Services page, save a service: its newest services_details_history rows must appear
-- as usual (price empty).


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only if something breaks): the column comes back filled with today's price from
-- services_prices; then the function and the view as they were.
-- ─────────────────────────────────────────────────────────────────────────────
-- BEGIN;
-- ALTER TABLE public.services_details ADD COLUMN price numeric(10,2);
-- UPDATE public.services_details sd
--    SET price = (SELECT sp.price FROM public.services_prices sp
--                  WHERE sp.service_name_id = sd.service_name_id
--                    AND sp.service_duration_id = sd.service_duration_id
--                    AND sp.deleted_at IS NULL
--                    AND sp.valid_from <= (now() AT TIME ZONE 'Europe/Madrid')::date
--                  ORDER BY sp.valid_from DESC LIMIT 1);
-- CREATE OR REPLACE FUNCTION public.log_services_details_changes()
-- RETURNS trigger
-- LANGUAGE plpgsql
-- AS $$
-- DECLARE
--   r public.services_details%ROWTYPE;
-- BEGIN
--   IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
--   INSERT INTO public.services_details_history (
--     service_details_id, service_name_id, service_duration_id, price, notes,
--     created_at, deleted_at, change_type, changed_at, changed_by
--   )
--   VALUES (
--     r.id, r.service_name_id, r.service_duration_id, r.price, r.notes,
--     r.created_at, r.deleted_at, TG_OP::public.change_type, now(),
--     coalesce(nullif(current_setting('app.user_id', true), '')::uuid, auth.uid())
--   );
--   RETURN NULL;
-- END;
-- $$;
-- (then recreate bookings_with_details as in STEP 1, adding `sdet.price AS service_catalog_price,`
--  after `sdet.id AS service_details_id,`, with the same REVOKE and GRANT)
-- COMMIT;
