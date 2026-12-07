-- Promotions: a live chronology of past, present and future promotions and their dates.
--
-- WHY (plans/2026-12-06-promotions.md; user, 2026-12-07)
--   A place to consult and maintain every promotion and the days it was active, like the CRONOLOGÍA DE
--   PRECIOS Y PROMOCIONES guideline but kept up to date in the app, by admins and receptionists.
--   Information only: bookings and vouchers don't change (discounts stay in their notes), and no price
--   is ever worked out from a promotion.
--
-- WHAT THIS DOES
--   * promotions: name, what it applies to (bookings / vouchers / both), first day, last day (empty =
--     no end yet), detail (free text: the discounts, the conditions), and an optional link to its
--     guideline in the app. A future first day is fine (a promotion announced in advance).
--   * promotions_history with a trigger, like the other *_history tables (the row as it is after the
--     change; changed_at, and changed_by from app.user_id), since receptionists edit it too.
--   * The same protection as the other new tables: RLS on with no policies, and no access for anon or
--     authenticated. Only the app (through Prisma) reads or writes them.
--   * Fills in the promotions whose dates are known (user, 2026-12-07):
--       Descuento por pago en efectivo            05/09/2024 – no end      (both)
--       Masaje Tradicional Tailandés con descuento 28/08/2025 – 21/12/2025 (bookings; the first promotion)
--       Promoción parejas (invierno 2025–26)      22/12/2025 – 15/02/2026  (bookings)
--       Promoción parejas (verano–otoño 2026)     03/07/2026 – 31/10/2026  (bookings)
--       Tarjetas regalo Navidad y Reyes 2026–27   01/11/2026 – 27/12/2026  (vouchers)
--     The winter dates were read from the scanned agendas (first couple discounted by card on
--     22/12/2025, last discounted couples on 15/02/2026, full price again on 16/02/2026) and confirmed
--     by the user on 2026-12-07. The Traditional Thai one is the user's (2026-12-07): its ad ended on
--     15/12/2025, and the agendas show its prices (55 € / 75 €) until 21/12/2025, the end date chosen.
--   The install checks itself: if the five rows aren't all written, nothing is created.
--
-- Run each STEP on its own and compare with the expected result.
--
-- AFTER RUNNING: `npx prisma db pull` + `npx prisma generate` (a new enum and two new tables).


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 0 — Precondition (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect: promotions_table = NULL | history_table = NULL | applies_to_type = NULL | guidelines_found = 2
SELECT to_regclass('public.promotions')            AS promotions_table,
       to_regclass('public.promotions_history')    AS history_table,
       to_regtype('public.promotion_applies_to')   AS applies_to_type,
       (SELECT count(*) FROM public.guidelines
         WHERE id IN ('aea237cd-8618-4557-82df-0e7421a10517', 'ad44d3d1-4063-41c5-83d7-030e51a575cb')
           AND deleted_at IS NULL) AS guidelines_found;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 1 — Install
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TYPE public.promotion_applies_to AS ENUM ('bookings', 'vouchers', 'both');

CREATE TABLE public.promotions (
  id           uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text                        NOT NULL,
  applies_to   public.promotion_applies_to NOT NULL,
  starts_on    date                        NOT NULL,
  ends_on      date,
  detail       text,
  guideline_id uuid,
  created_at   timestamptz                 NOT NULL DEFAULT now(),
  updated_at   timestamptz                 NOT NULL DEFAULT now(),
  deleted_at   timestamptz,
  CONSTRAINT promotions_guideline_fkey
    FOREIGN KEY (guideline_id) REFERENCES public.guidelines(id) ON DELETE SET NULL ON UPDATE NO ACTION,
  CONSTRAINT promotions_dates_check CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT promotions_name_check  CHECK (btrim(name) <> '')
);

CREATE INDEX promotions_starts_on_idx ON public.promotions (starts_on) WHERE deleted_at IS NULL;

CREATE TABLE public.promotions_history (
  id           uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
  promotion_id uuid,
  name         text,
  applies_to   public.promotion_applies_to,
  starts_on    date,
  ends_on      date,
  detail       text,
  guideline_id uuid,
  created_at   timestamptz,
  updated_at   timestamptz,
  deleted_at   timestamptz,
  change_type  public.change_type,
  changed_at   timestamptz                 DEFAULT now(),
  changed_by   uuid
);

-- The history trigger, written like the others in 2026-11-14-fix-history-tables.sql.
CREATE FUNCTION public.log_promotion_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  r public.promotions%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  INSERT INTO public.promotions_history (
    promotion_id, name, applies_to, starts_on, ends_on, detail, guideline_id,
    created_at, updated_at, deleted_at, change_type, changed_at, changed_by
  )
  VALUES (
    r.id, r.name, r.applies_to, r.starts_on, r.ends_on, r.detail, r.guideline_id,
    r.created_at, r.updated_at, r.deleted_at, TG_OP::public.change_type, now(),
    coalesce(nullif(current_setting('app.user_id', true), '')::uuid, auth.uid())
  );
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_promotion_changes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trigger_log_promotion_changes
  AFTER INSERT OR DELETE OR UPDATE ON public.promotions
  FOR EACH ROW EXECUTE FUNCTION public.log_promotion_changes();

ALTER TABLE public.promotions         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotions_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promotions, public.promotions_history FROM anon, authenticated;

-- The promotions whose dates are known.
INSERT INTO public.promotions (name, applies_to, starts_on, ends_on, detail, guideline_id) VALUES
  ('Masaje Tradicional Tailandés con descuento', 'bookings', DATE '2025-08-28', DATE '2025-12-21',
   'Masaje Tradicional Tailandés: -5 € en 60 min (60 € → 55 €) y -10 € en 90 min (85 € → 75 €). Nuestra primera promoción, con anuncio en Meta («Relájate con el auténtico Masaje Tradicional Tailandés»), que terminó el 15/12/2025; las agendas muestran sus precios hasta el 21/12/2025.',
   NULL),
  ('Promoción parejas (invierno 2025–26)', 'bookings', DATE '2025-12-22', DATE '2026-02-15',
   'Descuento sobre el precio total de cada pareja: -10 € en 60 min (2 × 55 € = 110 € → 100 €) y -15 € en 90 min (2 × 80 € = 160 € → 145 €). Fechas leídas de las agendas en papel y confirmadas el 07/12/2026.',
   NULL),
  ('Promoción parejas (verano–otoño 2026)', 'bookings', DATE '2026-07-03', DATE '2026-10-31',
   'Descuento sobre el precio total de cada pareja: -10 € en 60 min y -15 € en 90 min. 30 min y Tejido Profundo sin descuento. El 01/09/2026 solo cambió el aspecto de los anuncios, por el 2.º aniversario; los descuentos y las condiciones no cambiaron.',
   'aea237cd-8618-4557-82df-0e7421a10517'),
  ('Tarjetas regalo Navidad y Reyes 2026–27', 'vouchers', DATE '2026-11-01', DATE '2026-12-27',
   'Tarjetas regalo con descuento: -5 € en 60 min, -7,50 € en 90 min y -10 € en 120 min; 30 min sin descuento. Se pueden usar a partir de 7 días después de la compra.',
   'ad44d3d1-4063-41c5-83d7-030e51a575cb'),
  ('Descuento por pago en efectivo', 'both', DATE '2024-09-05', NULL,
   '-5 € en masajes de 60 min o más pagados en efectivo, en reservas y bonos físicos. No se suma a ningún otro descuento.',
   NULL);

DO $$
BEGIN
  IF (SELECT count(*) FROM public.promotions) <> 5 THEN
    RAISE EXCEPTION 'Expected 5 promotions, got %', (SELECT count(*) FROM public.promotions);
  END IF;
END $$;

COMMIT;


-- ─────────────────────────────────────────────────────────────────────────────
-- STEP 2 — Confirm (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Expect 5 rows (oldest first) | history_rows = 5 | rls_on = true | anon_can_read = false
SELECT p.name, p.applies_to, p.starts_on, p.ends_on, g.title AS guideline,
       (SELECT count(*) FROM public.promotions_history) AS history_rows,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.promotions'::regclass) AS rls_on,
       has_table_privilege('anon', 'public.promotions', 'SELECT') AS anon_can_read
FROM public.promotions p
LEFT JOIN public.guidelines g ON g.id = p.guideline_id
ORDER BY p.starts_on;


-- ─────────────────────────────────────────────────────────────────────────────
-- UNDO (only if something breaks; removes both tables and everything in them)
-- ─────────────────────────────────────────────────────────────────────────────
-- BEGIN;
-- DROP TABLE public.promotions;          -- its trigger goes with it
-- DROP TABLE public.promotions_history;
-- DROP FUNCTION public.log_promotion_changes();
-- DROP TYPE public.promotion_applies_to;
-- COMMIT;
