# Promotions with validity periods

Plan written 2026-12-06 and rescoped the same day by the user. From the backlog item "Promociones con
periodos de validez", the guidelines CRONOLOGÍA DE PRECIOS Y PROMOCIONES, COUPLES MASSAGE PROMOTION,
PROMOCIÓN TARJETAS REGALO NAVIDAD REYES and GUÍA DE BONOS Y TARJETAS REGALO. Status: the Promociones page is built (2026-12-07): `src/app/promotions/`, `src/lib/promotions/promotions.ts`, `/api/promotions`; table and the five known promotions in `prisma/manual-migrations/2026-12-07-promotions.sql`. The warning of section 4 is built too (2026-12-07): rule `voucherOnDiscountedBooking` in `src/lib/businessRules/rules/voucherUse.ts`.

## Goal (user, 2026-12-06)

A **live chronology of promotions**: one place to see past and current promotions and the days each was
active, like the CRONOLOGÍA DE PRECIOS Y PROMOCIONES guideline, but kept up to date in the app.
Admins maintain it; receptionists consult it read-only (user, 2026-12-07; first planned as editable
by both).

## What it does NOT do (user, 2026-12-06)

- **Bookings and vouchers don't change**: no promotion field, no promotion picker, no discount amount.
  Discounts stay in the notes, which are flexible; recording them twice would be repeated work.
- **Prices**: the price the forms suggest stays the one in Services, with no promotion applied. Any
  promotion is calculated by hand from it, as the guidelines say.
- **The bookings and vouchers tables** stay as they are.
- **The "Cubre…" line** and the voucher coverage line stay as they are.

## 1. Data (schema change)

**`promotions`**: name, applies to (bookings / vouchers / both), first day, last day (empty = still
active), detail (free text, e.g. "-10 € por pareja en 60 min, -15 € en 90 min"), optional link to its
guideline in the app, notes; created/updated/deleted and a history table like the others, since
receptionists edit it too.

**Price changes are not typed again**: the page reads them from the price history (`services_prices`),
so a price change entered on the Services page appears in the chronology by itself.

## 2. The page "Promociones"

For admins and receptionists (therapists don't see it), in the menu. Only admins add, edit and
delete; receptionists see the same page read-only (user, 2026-12-07).

- **Timeline**, like the chart in the CRONOLOGÍA guideline: a bar per promotion over the months, the
  current ones reaching today, and a mark on each day the price list changed.
- **List** below: name, applies to, from, to (or "Vigente"), a status (Vigente / Terminada / Próxima),
  detail and guideline link. Add, edit and delete from there.

## 3. Filled with the known promotions (data, after the user confirms)

| Promotion | Applies to | Period | Detail |
|---|---|---|---|
| Masaje Tradicional Tailandés con descuento (the first promotion) | bookings | 28/08/2025 – 21/12/2025 (user, 2026-12-07: the ad ended 15/12, its prices show in the agendas until 21/12) | -5 € in 60 min (60 → 55 €), -10 € in 90 min (85 → 75 €) |
| Promoción parejas (invierno 2025–26) | bookings | 22/12/2025 – 15/02/2026 (read from the scanned agendas, confirmed by the user 2026-12-07) | -10 € per couple in 60 min, -15 € in 90 min |
| Promoción parejas (verano–otoño) | bookings | 03/07/2026 – 31/10/2026 | -10 € per couple in 60 min, -15 € in 90 min. On 01/09/2026 only the Meta ads changed |
| Tarjetas regalo Navidad y Reyes 2026–27 | vouchers | 01/11/2026 – 27/12/2026 | 60: -5 € · 90: -7,50 € · 120: -10 €; 30 min no discount |
| Descuento por pago en efectivo | bookings and physical vouchers | 05/09/2024 (the opening) – no end | -5 € on 60 min or more; not with any other discount |

Discarded: a Christmas 2025–26 gift-card promotion (user: 2026 is the first year vouchers were
discounted).

## 4. Warning: a voucher on a booking that already has a discount (business-rules module)

The voucher guide: "la reserva en la que se usa el bono no puede tener ninguna otra promoción ni
descuento" (and the couples guideline: the promotion doesn't apply to redeeming gift cards). With no
promotion field, the sign is the price: the booking costs less than it should.

- **Standard price**: the Services price of the booking's treatment and length on the voucher's sale
  day (vouchers keep their old prices), or on the booking's day when the sale day's is unknown.
- **Minus the discount in the voucher's own note** (promotion or cash), which is allowed: that is how
  the guide prices a booking paid with a discounted voucher. This covers the user's "vouchers without
  'promo' in the notes", and also catches a promo voucher whose booking got a second discount on top.
- **Warn when the booking's price is lower than that.** Note if she goes ahead:
  `⚠ Bono V-… en reserva con descuento (55 € en vez de 60 €)`.
- Skipped when the old-prices warning (3.8) already applies to that booking, so one problem never
  gives two warnings; and when the price, treatment or length is unknown.
- Drawbacks, acceptable for a warning: a courtesy discount or a typed price that's off also triggers
  it; a voucher note writing its discount in an unusual way isn't recognised (the usual "Promo -5 €",
  "5 € descontados por pago en efectivo" are).
- No schema change: it can be built independently of the page.
- *Built 2026-12-07, refined after replaying it on the 84 voucher uses since 01/05/2026:* it stays
  quiet when the voucher's sale-day price is unknown (vouchers older than the price history were
  warned at today's prices) and when the voucher's note mentions a promotion or discount with no
  readable amount ("Promoción parejas", "efectivo, se puede descontar 5€"). It then warns on 2 of the
  84: 28/07/2026 (50 € instead of 55 €) and 31/10/2026 (55 € instead of 60 €).

## Decisions

1. **Summer–autumn couples promotion**: from 03/07/2026 (user, 2026-12-07). On 01/09/2026 only the Meta
   ads were redesigned; discounts and conditions stayed the same. CRONOLOGÍA (13/07) and the couples
   guideline (01/09) are being corrected by the user.
2. **Cash discount**: since the opening, 05/09/2024 (user, 2026-12-07).
3. **Winter couples promotion**: 22/12/2025 – 15/02/2026, same discounts as the summer one (user, 2026-12-07).
4. **The Promociones page is built now** (user, 2026-12-07): a place to consult and maintain past,
   present and future promotions and their dates. Never part of it: promotion pickers or columns in
   bookings and vouchers, or prices with a promotion worked out (see "What it does NOT do"). The
   warning of section 4 is a separate, later step.

## Steps

1. Migration (`promotions` + history), then stop for `db pull`.
2. API routes (admins and receptionists) and the Promociones page with timeline and list.
3. The known promotions as data, once Decisions 1–3 are answered (or entered from the page).
4. The "voucher on a discounted booking" warning (independent of 1–3).
