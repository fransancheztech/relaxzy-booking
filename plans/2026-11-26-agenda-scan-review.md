# Agenda scan review: verify the 634 transcribed sheets on /review

Plan written 2026-11-26. Builds on `plans/2026-11-17-old-data-review-page.md` (generic `review_items`,
`ReviewCheck`, imported kinds). No schema change: everything fits the existing table.

## What there is to review

- 634 sheets transcribed (Sep 2024 – May 2026), 4 blank, in
  `Documents/Relaxzy/Transcripciones Agenda/extraccion/resultados/*.json` (client data, outside the repo).
- Against the system: 400 days match exactly (people, card, cash); 234 differ.
- Against the sheet itself: 148 sheets have a failed card/cash/hours check or a flagged reading.
- 50 owner questions in `extraccion/preguntas.md`. Several answers change how rows are read
  (gift rows, Rosalía's packs, Fern's tick, the 5 € cash discount, "com"/"Extra").

## Order

1. **Questions tab first.** The 50 questions as review items (kind `agenda_question`), one card
   each with the evidence already gathered and a suggested answer where there is one. The answer
   is stored as the decision. Answers that change readings are applied to the JSON files by a
   script (outside the repo) before the day tab is imported, so the day proposals already use them.
2. **Agenda days tab** (kind `agenda_day`, imported like the voucher tabs): one item per sheet.
3. **SQL** from the decisions, written as files in `prisma/manual-migrations/`, applied by the user.

## Agenda days tab

Import: a file built from `resultados/*.json` (`agenda_dias.json`), uploaded on the page.

`find` matches each sheet row to the system's bookings of that day:
- by time (±15 min) and people count, then name similarity, then price;
- couples/groups: one sheet row ↔ N system bookings at the same time;
- the system's fake "regalo" late bookings ↔ sheet rows recorded as voucher sales.

Each row ends up as one of:
- **match**: same booking; differences only in therapist (the sheet's letter fills the empty
  `therapist_id`), tip, or payment method/amount;
- **missing in system**: a paid massage on paper with no booking;
- **only in system**: a booking with no row on paper (often a cancellation kept as unpaid);
- **voucher**: sale / redemption to link with the voucher tabs.

Auto-decide (decided_by empty, can be reopened): days where the sheet's own checks pass, the
system matches, and nothing is flagged; their proposal is only the therapist assignment.

The card shows:
- the scan of the sheet (served by an admin-only route that reads the image from a local folder
  set in `AGENDA_SCANS_DIR`; works while the app runs on this computer, the images never enter
  the repo or the database);
- the sheet rows next to the system bookings, matched, with differences highlighted;
- the sheet's flags and failed checks;
- per row: accept the proposal, correct the reading (time, price, method, letter), or ignore.

Decision stored per day: the row-by-row outcome. Nothing is written to bookings from the page.

## SQL (after the review)

Generated from the decided items, in this order, each its own file:
1. therapist assignment for matched bookings (only within the days each therapist actually worked,
   which include trial and out-of-contract days, not only contract days);
   - **One therapist, a couple in turn** (a "30x2" row with one letter, e.g. Albaro 05/10/2025):
     the system usually has two bookings with the same start time. Giving both to her would make
     her work two massages at once (the DB has no such overlap today, 30/11/2026). Move the
     second booking to start when the first ends, and list every such case for the user first;
2. missing bookings (with client, service, price, payment);
3. payment fixes (method, amount, tip);
4. voucher links (sale and redemption, with the voucher tabs' decisions).

## Decisions (user, 2026-11-26)

- Show the scan in the card: yes (`AGENDA_SCANS_DIR`, local only).
- Auto-accept the clean days: yes.
- Questions answered in the page.

## Built (2026-11-26)

- Kinds `agenda_question` (`checks/agendaQuestion.ts`) and `agenda_day` (`checks/agendaDay.ts`),
  cards `AgendaQuestionReview.tsx` and `AgendaDayReview.tsx`, scan route `api/review/agenda-scan`.
- Files to upload are built outside the repo by `extraccion/tools/exportar_revision.mjs`
  (`revision/preguntas.json`, `revision/agenda_dias.json`; suggestions in `revision/sugerencias.json`).
- Dry run against the data: 634 days, 287 clean (auto-accepted), 4,388 of 4,867 rows matched,
  125 rows missing in the system, 118 bookings only in the system, 4,004 therapist assignments.
- Next: once the questions are answered, correct the transcriptions from the answers, export again,
  then import `agenda_dias.json`. After the days are reviewed, write the SQL (section above).
