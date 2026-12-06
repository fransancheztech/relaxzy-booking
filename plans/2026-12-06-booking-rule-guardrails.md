# Booking rule guardrails

Plan written 2026-12-06, from the guidelines in the app (mainly BOOKINGS RULES, updated 2026-12-06,
and GUÍA DE BONOS Y TARJETAS REGALO) and the decisions below. Status: plan only, not started.

## Principle

The system blocks only what cannot happen in reality. Every other rule **warns**: it says which rule
is broken and which exception the guideline allows, and the receptionist decides. Blocking rules
that have built-in exceptions would push reception to work around them (unassigned bookings, times
typed wrong, the real therapist only in the notes), which makes the data worse.

When the receptionist goes ahead despite a warning, a short line is added to the notes of the
booking (or voucher). **The warning says so before she decides**, showing the exact line that will be
added, so nothing is written behind her back. That is what the guideline already asks ("every
exception is recorded in the booking notes"), and over time it shows how often each exception is used.

## Decisions (user, 2026-12-06)

| Rule | Decision |
|---|---|
| Same therapist on two bookings at the same time | **Block** |
| Gift voucher used on, or sold for, Deep Tissue | Warn |
| New voucher without the minimum data | Warn |
| All the scheduling and voucher-use rules below | Warn |
| Therapist on her weekly day off, sick leave, vacation, or outside her work periods | **Nothing**: therapists often work extra days, so the system never warns or validates about it |
| Treatment and duration on vouchers | **Add both fields** (section 4) |
| Where the rules live | **One central module** (section 5), so they can be changed in one place |
| Vouchers sold under an older price list | **Their old prices are respected**: no voucher check uses today's prices (section 4b) |
| The voucher guide's wording | **Stays as it is** |

## 1. Block: same therapist, overlapping bookings

- **Rule:** two live bookings (not deleted, not cancelled) with the same therapist whose times overlap:
  `a.start < b.end && b.start < a.end`. Back to back (one ends exactly when the next starts) is fine.
- **Where:** checked on the server, inside the save transaction, so nothing can bypass it:
  `api/bookings/new` (including companions and group members), `api/bookings/[id]` (PUT), and any route
  that changes a booking's time, length or therapist. The form also checks before saving, so the
  message appears without a round trip.
- **Message:** a stable error code (`THERAPIST_OVERLAP`) translated in the form, naming the other
  booking: "Fern already has a booking from 16:00 to 17:00 (Ana). Change the time or the therapist."
  No note is written: the booking is not saved.
- **Data today:** no overlapping completed bookings exist (checked 2026-11-30). The old-data SQL must
  not create any either (see `plans/2026-11-26-agenda-scan-review.md`, couples done in turn).
- **Unassigned bookings** (no therapist) are never checked.

## 2. Warnings when saving a booking

Shown in one confirm dialog before saving. Each warning has three parts:

1. **What is broken**, with the numbers: "Fern would work 3 h 30 in a row (14:00–17:30); her limit today is 3 h."
2. **What the guideline allows**, when an exception exists: "Extended block: allowed once a day,
   up to 30 min over the limit, because the gap after it is 45 min. Not used yet today."
3. **The note that will be added if she continues**: "If you continue, this note will be added to the
   booking: ⚠ Bloque extendido (3 h 30 seguidas, 14:00–17:30)."

Buttons: "Go back" and "Save and add the note(s)". When several warnings apply, all are listed and all
their notes are added together. The same calculations also feed small hints in the form: next to each
therapist in the dropdown, her hours that day and ⚠ when this booking would break a limit.

Checked for the therapist of the booking (and of each companion), on that business day, counting the
booking being saved, with live non-cancelled bookings only.

| # | Rule (BOOKINGS RULES) | Warn when | Note added if she continues |
|---|---|---|---|
| 2.1 | Maximum in a row | A block of bookings with gaps under 15 min goes over the limit for her total hours that day: 7 h or more → 3 h; more than 4 and less than 7 h → 3 h 30; 4 h or less → 4 h. The dialog says which exceptions are still available that day: **extended block** (up to 30 min over, once a day, only if the gap just before or just after the block is 30 min or more) and **shorter gap** (10 min instead of 15, at most twice a day). | `⚠ Bloque extendido (3 h 30 seguidas, 14:00–17:30)` or `⚠ Hueco de 10 min (15:00)`, or `⚠ Sobre el límite seguido (4 h, 13:00–17:00)` when no exception covers it |
| 2.2 | Daily maximum | More than 7 h booked that day, or 7 h 30 when she already had 7 h 30 on 2 of the last 7 days. | `⚠ 7 h 30 en el día` / `⚠ Más de 7 h 30 en el día (8 h)` |
| 2.3 | Working hours | A booking starts before 11:00 or after 19:30, or ends after 20:00. | `⚠ Fuera de horario (19:45)` |
| 2.4 | Meal break (top priority in the guideline) | No free gap of 30 min within 12:30–15:00. A softer warning when the only free gap is outside the preferred 13:00–14:30. | `⚠ Sin hueco para comer` / `⚠ Comida fuera de 13:00–14:30` |
| 2.5 | Client-requested therapist | Editing a booking with `therapist_requested` and changing its therapist: "this client asked for Yelly". | `⚠ Cambio de la terapeuta pedida (Yelly → Fern)` |
| 2.6 | Beds | More than 5 massages at the same time (all therapists and unassigned bookings). A warning, not a block, because times are sometimes typed a few minutes off. | `⚠ 6 masajes a la vez (16:00)` |

The notes are written in Spanish, like the rest of the notes, whatever the language of the app.

The "7 days in a row with every therapist over 6 h" rule stays a report in Stats (it is about the
team over a week, not about one booking).

## 3. Warnings about vouchers

Only for vouchers sold from 01/11/2026: the guide says the 7-day, use-whole and non-combinable rules
do not apply to older ones.

When a voucher is used on a booking (the note goes to the booking):

| # | Rule (voucher guide) | Warn when | Note added if she continues |
|---|---|---|---|
| 3.1 | No vouchers on Deep Tissue | The booking is Deep Tissue. | `⚠ Bono V-… usado en Tejido Profundo` |
| 3.2 | Use whole | The amount applied is less than the voucher's balance, or the booking's price **as reception typed it** is lower than the balance. Never compared with a price taken from the Services tables (see 3.8). With section 4, a softer extra hint when the booking is shorter than the duration the voucher was bought for. | `⚠ Bono V-… no usado entero` |
| 3.3 | Not combinable | A second voucher is applied to the same booking (e.g. later, from the payment dialog). | `⚠ Segundo bono en la reserva (V-…)` |
| 3.4 | First usable day / expiry | Already warned today (`src/lib/vouchers/useWarnings.ts`). Moves into the module and gains a note. | `⚠ Bono V-… usado antes de su fecha` / `⚠ Bono V-… caducado` |
| 3.8 | Old prices are respected | The voucher was sold before a price change (e.g. before 01/09/2026), and the booking's price differs from what that treatment and duration cost **on the voucher's sale date** (minus the discount in its note). "Este bono se vendió el 15/08/2026, con la tarifa anterior: Thai Oil 60 min costaba 55 €. Precio de la reserva: 55 €, no 60 €." Needs the price history (section 4b); without a known price for that date, this check is skipped. | `⚠ Precio distinto al de la tarifa de compra del bono (55 €)` |

When a voucher is created (the note goes to the voucher):

| # | Rule | Warn when | Note added if she continues |
|---|---|---|---|
| 3.5 | Minimum data | No full name and surname, or neither a phone nor an email. (The balance is already required.) | none: the data is simply missing, and the voucher list can show it |
| 3.6 | Mandatory note | The note does not contain "canjeable desde". Better: prefill it from the sale date + 7 days, so the warning rarely appears. | none |
| 3.7 | No vouchers for Deep Tissue | The voucher's treatment (section 4) is Deep Tissue. | `⚠ Bono de Tejido Profundo` |

## 4. Treatment and duration on vouchers (schema change)

The voucher guide lists "tratamiento y duración" as recommended data, but vouchers have no field for
them. Adding them makes rule 3.7 possible and lets 3.2 compare durations.

- **Columns:** `vouchers.service_id uuid null` → `services_names(id)` (same name and target as
  `bookings.service_id`) and `vouchers.duration_minutes integer null` (> 0). Both optional: a voucher
  can still be a plain amount, and old vouchers stay empty.
- **History:** `vouchers_history` gets the same two columns, and the trigger function
  `log_voucher_changes()` must copy them (it lists every column by name today).
- **Form (new and edit):** an optional "Treatment" select (the active services) and a "Duration" select
  with that treatment's durations from `services_details` (today: Back & Shoulders and Feet & Legs 30/60;
  Deep Tissue 60/90; Relaxzy, Thai Oil and Traditional Thai 60/90/120). Choosing both could suggest the
  balance from the price list (with the promotion or cash discount still typed by hand, as the guides say).
- **Shown in:** the vouchers table (a "Treatment" column), the voucher info tooltip and the voucher
  picker of the booking form.
- **Filled later for old vouchers:** the physical cards transcribed for the old-data review carry their
  treatment and duration (`tarjetas.json`), so the voucher SQL of that review can fill them. The online
  voucher import (backlog) can fill them from the order e-mail ("Vale Regalo Masaje Tradicional
  Tailandés · 60 min").
- **Avoiding the "any 60-minute massage" confusion** (raised by the user, 2026-12-06: it's why these
  fields were never added). A voucher is worth its **balance**; the treatment and duration only record
  what it was bought for. A client who paid for one of the cheapest 60-min massages must not think it
  covers any 60-min massage. So:
  - **Treatment and duration go together, or not at all.** Duration alone can't be saved: "60 min"
    without a treatment is exactly the ambiguous case. If the client doesn't know the massage, both
    stay empty and the voucher is a plain amount.
  - **The balance is always shown first; the treatment is labelled as history, not entitlement:**
    "60 € · comprado para Thai Oil 60 min". Never "Thai Oil 60 min" on its own, never "60 min".
  - **The form explains it** under the fields: "Solo informativo. El bono vale su saldo: sirve para
    cualquier masaje de ese precio o más; si es más caro, se paga la diferencia."
  - **What the voucher can be used for is computed from the balance and the price list of the
    voucher's sale date, never from the duration field and never from today's prices** (old prices
    are respected, section 4b): the tooltip and the voucher picker say "Cubre: masajes de 60 € o más
    (tarifa del 15/08/2026)" and, when choosing a voucher for a booking, "Traditional Thai 60 min
    costaba 60 € en esa fecha: el cliente paga 5 € de diferencia" (with the note's discount taken
    into account, as the guide's examples do). When no price list is known for the sale date, only
    the balance is shown.
  - **Rule 3.2 compares prices, not durations.** The duration only adds a softer extra hint
    ("comprado para 90 min, se usa en 60 min").
  - **The guide stays as it is** (user, 2026-12-06). A line for its "Qué decir al cliente" table was
    written for the user to add if they want:
    > | Quiere una tarjeta regalo de una duración, pero no sabe qué masaje. | «Cada masaje tiene su propio precio, aunque dure lo mismo. La tarjeta regalo vale el importe que pague: sirve para cualquier masaje de ese precio o superior, y si elige uno más caro, solo paga la diferencia. Por ejemplo, con una tarjeta de 60 € puede disfrutar de un Thai Oil de 60 minutos, y si prefiere un Traditional Thai de 60 minutos, que cuesta 65 €, pagará 5 € más.» |
- **Process:** write `prisma/manual-migrations/YYYY-MM-DD-voucher-treatment-duration.sql` (columns,
  history columns, trigger), then stop: the user runs it, then `db pull` + `prisma generate`, and only
  then the code that uses the new fields.

## 4b. Price history (schema change)

Vouchers sold under an older price list keep their old prices (user, 2026-12-06). So no voucher check
may take a price from the current Services tables: `services_details` only holds today's price.

- **What it needs:** the price of each treatment and duration on any past date. A new table
  `services_prices (service_name_id, service_duration_id, price, valid_from)` (named like the other
  `services_*` tables, user 2026-12-06), one row per price change, today's price included: a price
  lasts until the next row's `valid_from`, so periods can't overlap or leave gaps, and the period's end
  shown on the Services page is computed. Before the first row the price is unknown. Until the app
  reads its prices from here, `services_details.price` stays too and the latest row must equal it.
- **Kept up to date by itself, with an editable date** (user, 2026-12-06): when a price is changed on the
  Services page, the form asks from which day the new price applies (default: today; an earlier day
  is allowed, for a change entered late). The old price is saved as a closed period ending the day
  before that date, in the same save.
- **Dates can be corrected later:** the Services page shows each treatment and duration's price history
  (price, from, to), and an admin can edit the dates (and prices) of past periods, e.g. if a change was
  recorded with the wrong day. Periods of the same treatment and duration may not overlap or leave gaps:
  moving one period's end moves the next one's start.
- **Only today or earlier** (user, 2026-12-06): the date of a price change can't be in the future. A
  change announced in advance is entered on the day it starts. (Scheduled future changes would need the
  change stored and applied automatically on that day, since today's price lives in `services_details`;
  not planned for now.)
- **Filled once for the past:**
  - Before/after 01/09/2026: from the CRONOLOGÍA DE PRECIOS Y PROMOCIONES guideline (e.g. Thai Oil 60:
    55 € → 60 €; Traditional Thai 60: 60 € → 65 €).
  - Before May 2026: not in any guideline. The transcribed agendas (Sep 2024 – May 2026) show the
    prices actually charged, so I can propose each period's list from them (e.g. oil 60 at 50 € in
    2024, 55 € later) for the user to confirm before the SQL is written.
- **Used by:** rule 3.8, the "what this voucher covers" hints, and (optional) prefilling the booking
  price when a voucher is applied: the old price of that treatment, minus the note's discount. The
  booking price stays editable, as the guides say it is set by hand.
- **Process:** its own migration, then stop for `db pull` + `prisma generate`, like section 4.

## 5. A central business-rules module

Every rule lives in one place, `src/lib/businessRules/`, so it can be changed, switched between
warning and block, or turned off without touching the forms or the routes.

```
src/lib/businessRules/
  config.ts        every number and table, in one place (see below)
  types.ts         Rule, Finding, the contexts each action passes
  calc/            shared day calculations: blocks in a row (15/10-min gaps), daily totals,
                   free gaps, overlaps, simultaneous massages
  rules/           one file per rule, each a pure function over a context
  registry.ts      which rules run for which action, at which level
  evaluate.ts      runs the rules for an action and returns the findings
```

- **`config.ts` holds every value a guideline can change:** opening 11:00, last start 19:30, closing
  20:00; the in-a-row table (7 h → 3 h, 4–7 h → 3 h 30, ≤ 4 h → 4 h); the 15-min gap and the 10-min
  exception (twice a day); the extended block (+30 min, once a day, 30-min gap); 7 h and 7 h 30 on
  2 days in 7; the meal window 12:30–15:00 and preferred 13:00–14:30, 30 min; 5 beds; the voucher
  rules' start date 01/11/2026 and the 7 days; the treatments with no vouchers (Deep Tissue); the note
  texts.
- **Each rule** is a small pure function with the same shape: it receives a context (the proposed
  booking or voucher plus the data it needs) and returns findings. A finding carries the rule id, its
  level (`block` or `warn`), the values for the message, the exception that applies if any, and the
  note to add if the receptionist continues.
- **`registry.ts`** says, per action (create booking, edit booking, apply voucher, create voucher), which
  rules run and at which level. Turning a warning into a block, or switching a rule off, is a one-line
  change there.
- **Rules have a start date** (`since`), so a rule added or changed today doesn't judge older data:
  Stats over past months keeps using the rules that applied then (the in-a-row table changed on
  06/12/2026; the voucher rules started on 01/11/2026).
- **One evaluation, used everywhere:**
  - the save routes run it on the server and refuse the save only for `block` findings;
  - a read-only route (`POST /api/business-rules/check`) returns the findings for a proposed booking or
    voucher, so the form shows the dialog and the dropdown hints before saving;
  - when the receptionist confirms, the form sends the ids of the warnings she accepted, and the
    server adds their notes in the same transaction (it recomputes them, so a note always matches
    what was really checked);
  - Stats (`src/lib/stats/therapistStats.ts`, which today has its own copy of 7 h, 3 h in a row and
    19:30) reads the same config and calculations.
- **Messages:** each rule id has its title and text in es/en/th (`BusinessRules.<ruleId>`); the notes are
  in Spanish, from `config.ts`.
- **Checkable:** being pure functions, the rules can get a small script with example days (like the
  guideline's examples) to run after any change, since the project has no automated tests.
- **Not now:** editing the rules from an admin page. The config file is enough for now; the structure
  allows moving it to the database later if that becomes useful.

## 6. Not handled by the system

- Balance, rotation, previous-day-off priority, rebalancing after cancellations: judgment, and the
  guideline says they are not strict. A "suggested therapist" ranking could come later, after the
  warnings have been in use for a while; it would use the same module.
- Prices and promotions: manual by design in the guides (see the promotions item in the backlog).
- Day off, sick leave, vacation, work periods: never checked (decision above).
- The other guidelines (authority, staff coordination, phone, social media, Bizum, complaints,
  customer service, massage characteristics, vacations) do not involve the booking system.

## Steps

1. **Module skeleton + the overlap block:** `config.ts`, the calculations, the registry, the overlap
   rule on the server and in the form. Small, and nothing prevents overlaps today.
   *Built 2026-12-06:* `src/lib/businessRules/` (config, types, calc, rules, registry, evaluate,
   server), checked inside the save transaction of `api/bookings/new` (primary and companions) and
   `api/bookings/[id]` (PUT), with a per-therapist advisory lock. Soft-deleted and cancelled bookings
   never count, nor does the booking being edited (user, 2026-12-06). The existing "cancelled booking
   with a therapist" block moved into the module as a rule. The forms show the server's answer through
   `src/hooks/useBusinessRuleText.ts`; checking before saving arrives with step 2's check route.
2. **Booking warnings 2.1–2.6:** the check route, the confirm dialog (showing the note each warning
   will add), the notes written on save, the dropdown hints. Move Stats onto the module.
   *Built 2026-12-06:* rules `inARow`, `dailyLimit`, `workingHours`, `mealBreak`, `requestedTherapist`,
   `beds` (warn), with the in-a-row table dated (3 h flat before 06/12/2026, the hours-based table
   from then). The save routes answer 409 `BUSINESS_RULE_WARNINGS` with every warning; the forms show
   `BusinessRuleWarningsDialog` (each warning with the note it will add) and save again with the
   accepted keys; the server recomputes and adds the notes. Warnings only for what the save makes new
   or worse (an edit that changes nothing warns about nothing). The meal break counts free time inside
   12:30–15:00 only, since therapists are at the shop all day. Dropdown hints come from
   `POST /api/business-rules/therapist-hints` (hours that day, "busy", ⚠). Stats reads the limits from
   `config.ts`; its "over 3 h in a row" column became "over the in-a-row limit", per day's limit.
3. **Voucher fields (section 4) and price history (section 4b):** the migrations, then stop for
   `db pull` + `prisma generate`; then the form, the table, the tooltip and the picker. The past price
   periods are proposed from the agendas and confirmed by the user before their SQL is written.
   *Migrations written 2026-12-06, waiting to be run:*
   `prisma/manual-migrations/2026-12-06-voucher-treatment-duration.sql` (the two voucher columns, CHECK
   that they go together, history columns and trigger) and
   `prisma/manual-migrations/2026-12-06-service-price-history.sql` (`services_prices` + history, filled
   from the CRONOLOGÍA guideline: the previous prices from 01/05/2026, today's from 01/09/2026).
   *Both run 2026-12-06.* `services_prices` is the only place prices live (user, 2026-12-06):
   `src/lib/services/prices.ts` (price on any day, history, `setPriceFrom`, `correctPriceChange`) and
   `src/lib/services/catalog.ts`; the services routes read prices from there (`GET /api/services?date=`
   gives a past day's list). Services page: "prices apply from" date (today or earlier), "since" under
   each price, and the price history with corrections (`PATCH /api/services/[id]/prices/[priceId]`).
   Vouchers: treatment + duration in the new and edit forms (`VoucherTreatmentFields`, with that sale
   day's list price as a hint), the table ("Comprado para" column), the tooltip and the picker
   ("60 € · comprado para Thai Oil 60 min"). The "Cubre…" line and the difference to pay move to
   step 4, with the price checks of rule 3.8.
   *Retiring `services_details.price`:* `2026-12-06-services-details-price-optional.sql` (NOT NULL
   dropped) → the code stops writing it (two lines marked TEMPORARY, and `syncDetailPrice`) → once
   deployed, a last file drops the column, the history trigger's copy of it and the unused
   `bookings_with_details` view's column. *Done up to the last file:* the code no longer touches the
   column; `2026-12-06-drop-services-details-price.sql` is written, to run after the deploy.
   *Admins only (user, 2026-12-06):* correcting the price history (the pencil in "Historial de
   precios", refused by its route with `PRICE_HISTORY_ADMIN_ONLY`). Everything else on the Services
   page stays for receptionists too: new services, durations and price changes (each change adds a
   row to the history).
4. **Voucher warnings 3.1–3.8.**
   *Built 2026-12-06:* rules in `src/lib/businessRules/rules/voucherUse.ts` (3.1 Deep Tissue, 3.2 use
   whole: cheaper / partial / shorter, 3.3 one voucher per booking, 3.4 early / expired, 3.8 old
   prices, with the note's discount) and `voucherSale.ts` (3.5 minimum data, 3.6 "canjeable desde",
   3.7 Deep Tissue). Use whole, one per booking and the 7-day wait only for vouchers sold from
   01/11/2026, as the guide says; Deep Tissue and expiry for all. New bookings send the vouchers they
   will apply to `api/bookings/new`, so their warnings come in the same dialog and their notes are
   written with the booking; the payment route checks again (and is the only check when paying
   later), adding the notes to the booking. A new voucher's warnings go through `api/vouchers/new`
   (notes to the voucher). This replaced the client-side checks (`useWarnings.ts`,
   `VoucherUseConfirmDialog`, the "no contact" confirm). 3.5 keeps the old "phone or email" contact
   check rather than the guide's "a phone", as the plan says. The voucher form prefills "canjeable
   desde dd/mm/yyyy" from the sale date until the note is edited.
   *Then (2026-12-06):* the voucher tooltip says "Cubre: masajes de 65 € o más[, de 60 min o más]
   (tarifa del 02/12/2026)" (balance + the note's discount; only vouchers sold from 01/11/2026, and
   only when that day's prices are known), and the voucher picker, once a voucher is picked, says what
   the booking's treatment cost on the voucher's sale day and what is left to pay, exactly covered,
   too cheap (new vouchers) or left on the voucher (old ones). Shared terms in
   `src/lib/vouchers/terms.ts`. Deep Tissue is no longer offered as a voucher's treatment (user,
   2026-12-06); rule 3.7 stays as a safety net for anything not coming from the form.
5. ~~Later, optional: the suggested-therapist ranking.~~ *Not wanted (user, 2026-12-06): not to be built.*
