# Spec: manager-insight

> **Status:** Approved scope (founder, 2026-12-10), with the founder answers of 2026-12-10 in
> "Founder decisions"; the open questions are settled in the plan. Joins the former `kanban` + `reports` (map regrouped 2026-11-28).
> Decisions to write before the migration: AD-083 (reports computed at read time, broker scope
> enforced in SQL), AD-084 (a board drop on a terminal stage closes the deal), AD-085 (won-deal
> value), AD-086 (daily exception snapshots), AD-087 (weekly owner report on the digest cron).
> Requirements: new FR-OPP-18…20, FR-RPT-01…08, FR-MGR-11, FR-NTF-07, FR-PRP-16.
> **Evidence:** the Bright reference screens `dashboard.png`, `reports.png`, `deals.png` (E1),
> today shown as "Скоро" placeholders with sample data (`dashboard-soon.tsx`, `reports-preview.tsx`).
> The brief's owner persona: "can't see lead ownership, follow-up quality, pipeline health or
> workload … can't compare sources", and "Expanded manager reporting (speed to lead, conversion,
> source, productivity)" (E2). Gap analysis *#10*, *#12*, *#21*, *#23*. §4 backlog scores
> (2026-11-27): Kanban **1.0**, `reports` **0.9**. Assumptions A1–A6 are unvalidated.

## Objective

The agency now records the whole chain — inquiry, deal, viewing, offer, deposit, won or lost — but
nobody can see it added up. Табло and Отчети show sample numbers behind a "Скоро" banner, the
deal list is a list only, and an owner learns how last week went by asking around.

**The pipeline has no picture.** A manager can't see at a glance how many deals sit in each stage,
which of them have no next step, or move a deal along without opening it.

**The numbers don't exist.** How many deals did we win this month and for how much? Which source
brings inquiries that turn into deals? How fast do we call back? Who is overloaded? Which
listings have sat 60+ days? None of this is on a screen.

**Owners hear nothing unless they log in**, and sellers get no account of what the agency did for
their property.

This module:

1. **Deal board:** a list/board switch on Сделки; columns by stage, cards coloured by next-action
   state, drag to change stage; a drop on Спечелена / Загубена closes the deal.
2. **Табло:** the Скоро section replaced with real figures — five KPI tiles with a period switch and
   comparison, won deals by month, the deal funnel, inquiry sources, portfolio health and
   today's workload by broker.
3. **Отчети:** the per-broker table for a period; managers see everyone, a broker sees the agency
   total and their own row.
4. **Exceptions trend:** a 12-week chart on Exceptions from a daily snapshot.
5. **Weekly owner report:** an email on Monday 08:00 to the owner and managers.
6. **Seller activity report:** a printable page per property for a date range.

**Users:** owners and managers on everything; brokers on the board (their own deals movable) and on
their own figures in Табло and Отчети; at 1280 and 390 px.

**Not in this module:** commission figures, the podium, "Твоето място", "Цел на агенцията" and
"Рекорди на месеца" (founder decisions 3, 9; commission is a non-goal, broker targets are backlog);
"Екипът днес" with broker status (`lead-flow`); "Остарели обяви" and "Без снимки" (`syndication`);
report export (decision 6); emailing a seller (decision 4); business-hours clocks (decision 7);
custom report builders, saved report views, charts beyond the ones listed.

## Definitions (read at query time)

All figures are computed when the page loads from tables that exist, as AD-069. Days and periods
are agency-local (`agency-day.ts`). A figure belongs to a broker by the record's **current** owner
(`assigned_to`), so a handover moves history with the work (A2).

| Figure | Definition |
|---|---|
| **Period** | Седмица / Месец / Тримесечие / Година = the current calendar week (Mon–Sun), month, quarter or year, from its first day to today. **Comparison:** the same number of days from the start of the previous period ("до 23 ное" vs "до 23 окт"). Default Месец (decision 8) |
| **Won deal** | `opportunities.status = 'won'` with `closed_at` in the period |
| **Won value** (AD-085) | the deal's accepted offer `amount` (latest `offers.status = 'accepted'` on the deal) when there is one, else `expected_value`, else none. A deal with neither counts as a deal and adds no euros; the tile says "N без стойност" |
| **New inquiries** | inquiries with `created_at` in the period, any status, dismissed included |
| **Viewings** | `viewings.status = 'done'` with `completed_at` in the period |
| **Calls** | completed tasks of type `call` with `completed_at` in the period (phone-loop logs every call as one) |
| **Speed to first contact** | for inquiries created in the period: median of `contacted_at − created_at`, wall clock (decision 7). Inquiries not yet contacted are not in the median; they show as "N без контакт" |
| **New deals** | opportunities with `created_at` in the period |
| **Win rate** | won ÷ (won + lost) among deals closed in the period; "—" when none closed |
| **Funnel** (decision 10) | a cohort: deals created in the period, then how many of them have **so far** reached: a done viewing → an offer (any status) → a paid deposit (`deposit_paid_on` set) → won. Steps never grow; each step shows its count and % of the previous one. A note says recent periods are still open |
| **Sources** | new inquiries in the period by `source_id` (no source → "Без източник"), count and %, sorted by count; plus how many of each became a deal (`opportunity_id` set) |
| **On market 60+ days** | active properties with an `active` listing whose `listed_at` is 60+ agency days ago |
| **Без отговорник** | active properties with no active owner (`assigned_to` null or a deactivated member), plus contacts counted "Без отговорник" in AD-080. One row each, linking to the filtered list |
| **Workload today** | per active member: pending tasks due today and overdue (the Today definitions, FR-TOD-05), and open deals with no next action |
| **Next-action state** (board) | `overdue` (pending task due before now), `today` (due before agency midnight), `later`, `none` (no pending task) |

## Data model

### What is read, not stored

Every report figure above. One SQL function per block, `SECURITY INVOKER`, `STABLE`, taking
`(p_from date, p_to date, p_broker uuid default null)` and returning rows; RLS still applies.
**Broker scope (AD-083):** when the caller's role is `broker`, each function forces `p_broker =
auth.uid()` for per-broker figures and returns agency totals as totals only — enforced in SQL, not
just hidden in the UI.

| Function | Returns |
|---|---|
| `report_kpis(from, to, broker)` | won count, won value, deals without value, new inquiries, done viewings, median speed, uncontacted count |
| `report_won_by_month(months int, broker)` | 12 rows: month, won count, won value |
| `report_funnel(from, to, broker)` | 5 rows: step, count |
| `report_sources(from, to, broker)` | source id and name, inquiries, became a deal |
| `report_portfolio_health()` | the two health rows with counts |
| `report_broker_table(from, to)` | per active member: won, won value, new deals, calls, viewings, median speed, win rate; plus one agency total row. A broker gets the total row and their own |
| `report_workload_today()` | per active member: due today, overdue, deals without next action |

Comparison figures call the same functions with the previous span.

### Board close (AD-084)

New RPC **`move_opportunity_stage(p_opportunity_id, p_stage_id, p_close jsonb default null)`**,
`SECURITY INVOKER`, row lock on the deal:

- Open stage: sets `stage_id` (the existing stage-change audit row). Refused for a closed deal.
- Terminal stage: requires `p_close` matching the stage's `terminal_type` (`won`; `lost` with a
  `lost_reason`; `nurture`) and sets `stage_id`, `status`, `closed_at` (and `lost_reason`) in one
  statement — the same fields `close()` sets today. Mismatch → `errors.board.close_mismatch`.
- Rights: the deal's owner or owner/manager (`errors.board.not_owner`), checked in the RPC and in
  the action. Cross-agency stage → `errors.board.stage_agency`.

The deal page's close uses the same RPC with the agency's first stage of the outcome (founder,
2026-12-10, plan answer 1); its stage select is unchanged and stays open to any member.

### Exception snapshots (AD-086)

New table **`exception_snapshots`**, written only by the daily cron (service role), read by
owner/manager:

```
exception_snapshots
  agency_id    uuid NOT NULL FK agencies
  day          date NOT NULL               -- agency-local
  rule         text NOT NULL               -- the rule key from settings/rules
  broker_id    uuid NULL FK auth.users     -- NULL = no owner
  open_count   int  NOT NULL CHECK (open_count >= 0)
  critical_count int NOT NULL CHECK (critical_count >= 0)
  PRIMARY KEY (agency_id, day, rule, broker_id) -- broker_id via a unique index with COALESCE
```

- Written once per agency per day by the existing cron route (AD-042) at the agency's first run
  after 00:00 local; a rerun the same day upserts. Snoozed items are not counted (as the tiles).
- RLS: `SELECT` for owner/manager of the agency; no member `INSERT`/`UPDATE`/`DELETE`. Rows older
  than 400 days are deleted by the same run.
- No backfill: the chart starts empty on the day the module ships (decision 11).

### Weekly report (AD-087)

- `profiles.weekly_report_enabled boolean NOT NULL default true`; the switch shows only to owners
  and managers, next to the daily digest.
- One `notification_deliveries` row per recipient and week (new kind `weekly_report`,
  `period_key` = the week's Monday), so a cron rerun sends once (plan correction: no new table).
- Sent by the existing cron route on the agency's Monday at 08:xx (the digest's hour check), to
  every active owner and manager with the switch on, in the recipient's locale.

## Business rules

### Deal board

1. **Switch:** List / Board at the right of the Сделки filter row, in the URL (`?view=board`). The
   board keeps every filter except status: it shows `active` deals only (decision 5).
2. **Columns:** the agency's open stages in `sort_order`, each headed by name, count and the sum of
   won-value-style value (accepted offer else expected) of its cards, "€ 2,1 млн". After them,
   three drop targets for the terminal stages (Спечелена, Загубена, Отложена по terminal type),
   narrow, listing deals closed into them in the last 30 days, greyed and not draggable.
3. **Cards:** title, primary contact, value, owner initials, and the next-action line coloured by
   state — `overdue` red with "просрочено 2 дни", `today` amber with the time, `later` neutral,
   `none` red outline with "Няма следващо действие" (as `deals.png`). Order: `overdue`, `none`,
   `today`, `later`, then `next_action_at`. 50 cards per column, then **Покажи още**.
4. **Drag:** a broker drags their own deals; owner/manager any (decision 12). A card the caller
   can't move shows no drag handle. Dropping on an open stage moves it at once (optimistic, rolled
   back with a toast on error).
5. **Drop on a terminal target** opens the existing close dialog pre-set to that outcome (lost
   reason required). Confirm → `move_opportunity_stage` with the close; Cancel → the card returns
   (decision 1).
6. **Keyboard and phone:** every card has a "Премести в…" menu listing the stages, the only way to
   move at 390 px (columns scroll horizontally, one column wide). dnd-kit keyboard sensor on
   desktop.
7. **Freshness:** the board reloads after each move (`revalidatePath`); no live updates.

### Табло

8. **Header:** period switch (Седмица · Месец · Тримесечие · Година) and, for owner/manager, a
   broker select (Всички брокери + active members); both in the URL (`?period=&broker=`). The
   subtitle names the span and the comparison ("Ноември 2026 · към 23 ное · спрямо октомври").
   A broker sees their own figures and no select.
9. **Tiles:** Спечелени сделки · Стойност на спечелените ("N без стойност") · Нови запитвания ·
   Огледи · Скорост на първи контакт (median, "N без контакт"). Each with the change against the
   comparison: arrow and % (or the difference for counts under 10); "—" when the comparison is 0.
   Lower is better for speed, so its arrow colours invert.
10. **Спечелени по месеци:** 12 bars of won value, the current month dark, each labelled with its
    count; deals without value add to the count only. CSS/SVG bars, no chart library (as
    `dashboard-soon.tsx`).
11. **Фуния на сделките:** the cohort funnel, step % and "От нова сделка до спечелена: 6,1 %".
12. **Източници на запитвания:** the source bars with count, % and "→ N сделки".
13. **Здраве на портфолиото:** "Над 60 дни на пазара" and "Без отговорник" (properties · contacts),
    each linking to the filtered list. Agency-wide for owner/manager; a broker sees their own
    properties' 60+ count only.
14. **Натовареност днес** (owner/manager): one row per active member — due today, overdue, deals
    without next action — linking to Today `?scope=agency` filtered to them. A broker sees their
    own row. This takes the "Екипът днес" slot until `lead-flow` adds status.
15. The existing top section (own Today counts) stays above.

### Отчети

16. **Table:** one row per active member plus an agency total row; columns Спечелени · Стойност ·
    Нови сделки · Обаждания · Огледи · Отговор (median) · Успеваемост. Sortable by any column
    (`?sort=`), default Спечелени; a sort is not a ranking — no rank numbers, podium or medals.
    Period switch as Табло. Deactivated members drop out; their past work follows its current
    owner (A2).
17. **Broker view** (decision 2): the total row and their own row only, with their previous period
    under each figure ("Моят месец"). No other names anywhere in Табло or Отчети for a broker.
18. No export (decision 6); a print stylesheet keeps the table readable on paper.

### Exceptions trend

19. On Exceptions (owner/manager), under the tiles: **Последни 12 седмици** — one bar per week of
    the average open items, critical shaded, from `exception_snapshots`. Follows "Само моите" and
    the broker filter. Fewer than 7 snapshot days: "Графиката се попълва от {date}".

### Weekly owner report

20. Monday 08:00 agency time to active owners and managers with the switch on (decision 4b):
    last week (Mon–Sun) vs the week before — won deals and value, new inquiries, median speed,
    done viewings; open exceptions now with the three rules with most items; a per-broker table
    (won, viewings, overdue now); a link to Табло. Bulgarian or English by the recipient's
    locale. Empty week → sent anyway with zeros (A5). Mailpit locally; Resend is switched on in
    `go-live`.

### Seller activity report

21. `/properties/[id]/report?from=&to=` (default: the listing's `listed_at` or 30 days, to
    today), a **Отчет за собственика** button on the property page, any member who can open the
    property. A printable page with the agency name and logo, the property, the broker's name,
    phone and email, and for the range: days on market, price changes (from the audit), the
    number of buyers matching now, viewings done with interest counts (high/medium/low/none),
    offers received (date, amount, status). Browser print → PDF; the broker sends it (decision 4).
22. **No buyer data:** no buyer names, phones or emails. Viewing feedback text is left out unless
    the broker ticks **Покажи отзивите** (default off), and even then without names.

## Screens

- **Сделки** (`/opportunities`): the switch in the filter row; board columns as `deals.png`'s stage
  strip grown into columns (no PNG of the board: render one with `docs/design/src/render.mjs` for
  the founder look).
- **Табло** (`/dashboard`, `dashboard.png`): header and tiles as the PNG with the tile set of rule 9;
  "Комисиони по месеци" → "Спечелени по месеци"; funnel, sources and health as the PNG minus the
  two syndication rows; "Натовареност днес" in the team slot. The Скоро banner and
  `dashboard-soon.tsx` go.
- **Отчети** (`/reports`, `reports.png`): title "Показатели на екипа", the period switch, the table
  (the PNG's lower card) full width; no podium, goal, records or "твоето място" cards, no export
  button. `reports-preview.tsx` goes.
- **Exceptions**: the trend card under the tiles (`exceptions.png` has the space).
- **Property** → seller report page: print-first, from the tokens and `property-detail.png`.
- **Profile** → Известия: the weekly report switch for owner/manager.
- **Email:** the weekly report in the digest's template.

## Where it lives

- Migration `supabase/migrations/20261211000001_manager_insight.sql` (split as the plan needs):
  the `report_*` functions, `move_opportunity_stage`, `exception_snapshots`, the `weekly_report` delivery kind,
  `profiles.weekly_report_enabled`, indexes the scale check asks for. pgTAP
  `supabase/tests/database/120-manager-insight.sql`.
- `src/domain/reports/`: `periods.ts` (span and comparison, pure), `types.ts`, `repository.ts`
  (RPC calls), `service.ts` (combines current and comparison, deltas), `funnel.ts` (pure).
- `src/domain/opportunities/`: `board.ts` (columns, card order, next-action state, pure),
  `moveStage` in the service.
- `src/domain/exceptions/snapshots.ts` (build rows from `view.ts`, pure + repository).
- `src/domain/notifications/` weekly report: template and builder beside the digest.
- `src/domain/properties/seller-report.ts`.
- Server Actions: `opportunities/actions.ts` (`moveOpportunityStageAction`),
  `settings/profile/actions.ts` (the switch). Reads are Server Components.
- Cron: `src/app/api/cron/daily-digest/route.ts` gains the snapshot and the Monday report
  (Open question 3).
- UI: `components/domain/opportunities/{deal-board,board-column,board-card,view-switch}.tsx`;
  `components/domain/reports/{period-switch,kpi-tile,won-by-month,funnel,sources,portfolio-health,workload,broker-table}.tsx`;
  `components/domain/exceptions/trend-chart.tsx`;
  `app/(dashboard)/properties/[id]/report/page.tsx`.
- Keys under `Board.*`, `Dashboard.*`, `Reports.*`, `ExceptionsTrend.*`, `WeeklyReport.*`,
  `SellerReport.*` in both `messages/bg.json` and `messages/en.json`; the `DashboardSoon` and
  sample `Reports` keys are removed.
- Docs: AD-083…087; `docs/domain-model.md` (the two tables, the RPC, report definitions as
  derived figures, known gap 1 narrowed); BRD rows; `SPEC.md` status and §5.

## Success criteria

- **AC-1** The board shows the same active deals as the list for any filter; each open stage's
  count and sum equal its cards; a deal with an overdue task is red, one with none shows "Няма
  следващо действие" (FR-OPP-18).
- **AC-2** A broker drags their own deal to the next stage and the stage and its audit row change;
  they can't drag another broker's deal (no handle; RPC refuses); a manager can (FR-OPP-19).
- **AC-3** Dropping on Загубена opens the close dialog; confirming without a reason is refused;
  with one, the deal is `lost` in the lost stage with `closed_at`; Cancel leaves stage and status
  as they were. `move_opportunity_stage` refuses a won close into a lost stage (FR-OPP-20).
- **AC-4** "Премести в…" moves a card at 390 px and by keyboard at 1280 px.
- **AC-5** On a fixed seed and date, each Табло tile equals a hand count (pgTAP fixture); the
  comparison uses the same number of days; a won deal with an accepted €200 000 offer and an
  expected €180 000 adds €200 000; one with neither adds to "без стойност" (FR-RPT-01, FR-RPT-02).
- **AC-6** The funnel never rises from one step to the next: a deal counts at a step when it has
  reached that step or a later one, so a deal won with no recorded viewing counts at every step;
  a deal created before the period is in no step (FR-RPT-03, Open question 2).
- **AC-7** Sources sum to new inquiries; health counts link to lists showing the same number;
  workload equals the Today counts per broker (FR-RPT-04, FR-RPT-05).
- **AC-8** As `broker@alpha.bg`, Табло and Отчети show only their figures and the agency total;
  calling `report_broker_table` directly returns only their row and the total; Beta sees none of
  Alpha (pgTAP) (FR-RPT-06).
- **AC-9** Отчети's total row equals the sum of member rows for counts; sorting by each column
  works; no rank or podium is shown (FR-RPT-07).
- **AC-10** After the cron runs on two days, the Exceptions trend shows those days' average; a
  broker can't read `exception_snapshots`; a rerun the same day leaves one row per key (FR-MGR-11).
- **AC-11** Running the cron at Monday 08:05 agency time sends one weekly email per owner/manager
  with the switch on (Mailpit), none to brokers, none on a second run, none on Tuesday; BG and EN
  bodies (FR-NTF-07).
- **AC-12** The seller report for a seeded property lists its viewings, offers and price changes in
  the range, shows no buyer name, phone or email, hides feedback text until ticked, and prints on
  A4 without cut-off (FR-PRP-16).
- **AC-13** BG and EN at 1280 and 390 px for every changed screen, matching `dashboard.png`,
  `reports.png` and `deals.png` with the decided changes; no hardcoded strings; no "Скоро" banner
  left on Табло or Отчети.
- **AC-14** On the 2,000-deal scale seed: the board's first load, Табло and Отчети each within
  FR-LST-08; each report function under 300 ms locally.

**FR rows (BRD):** FR-OPP-18 deal board by stage with next-action colours; FR-OPP-19 drag to change
stage, owner or owner/manager; FR-OPP-20 a drop on a terminal stage closes the deal; FR-RPT-01
Табло KPI tiles with period and comparison; FR-RPT-02 won deals by month with value; FR-RPT-03
cohort deal funnel; FR-RPT-04 inquiry sources; FR-RPT-05 portfolio health and workload today;
FR-RPT-06 brokers see only their own figures; FR-RPT-07 per-broker table; FR-RPT-08 no
commission figures anywhere; FR-MGR-11 exceptions 12-week trend; FR-NTF-07 weekly owner report;
FR-PRP-16 seller activity report.

## Testing strategy

- **pgTAP `120-manager-insight.sql`:** each `report_*` function on a fixture (counts, won value
  rule, speed median, funnel monotonic, broker scope forced, Beta isolated, `anon` refused);
  `move_opportunity_stage` (open move, terminal close, mismatch, not owner, closed deal, cross
  agency); `exception_snapshots` RLS (owner/manager read, broker none,
  no member writes); `weekly_report_enabled` default.
- **Vitest (pure):** period spans and comparison (week starts Monday, quarter edges, 31st vs a
  30-day month, DST), deltas and their colours, card order and next-action state, board column
  sums, funnel percentages, snapshot rows from the exceptions view, weekly report builder, seller
  report filtering (no buyer fields), Zod for `move` and search params.
- **Service suite (local stack):** reports service per role; `moveStage` through the action
  (`ActionResult`, `toActionError`, rights); cron route writes one snapshot per day and sends the
  report once.
- **E2E (Playwright):** switch to board, drag a deal to the next stage, drop one on Загубена with a
  reason; Табло period switch shows the tiles; broker sees no other names on Отчети; open a seller
  report; BG and EN, 1280 and 390 px.
- **Seed:** per agency, won deals this and last month with and without accepted offers, a lost deal,
  deals at each funnel step, inquiries from several sources with and without `contacted_at`, a
  listing 70 days old, a property with no owner, 14 days of `exception_snapshots`.

## Boundaries

- Always: the `supabase-patterns` checklist for functions, the RPC and the tables; write
  AD-083…087 before the migration; enforce broker scope in SQL; agency-local days from
  `agency-day.ts`; filter by `agency_id` in code; both message files; never set `next_action_at`
  or write `audit_log` from app code.
- Ask first: a chart library or any new dependency; storing any report figure other than
  exception snapshots; showing one broker's figures to another broker; emailing anyone outside the
  agency; changing the deal page's close or stage select (known gap 1 beyond the board); report
  export; new exception rules.
- Never: commission figures, rankings, podiums or medals; buyer personal data in the seller report;
  members writing `exception_snapshots`; weekly email to brokers.

## Out of scope

Commission and targets; leaderboards; "Твоето място", records, agency goal; report export;
"Екипът днес" broker status; "Остарели обяви", "Без снимки"; emailing sellers; business-hours
clocks; live updates; nurture and closed deals on the board beyond the 30-day drop targets;
backfilled exception history; custom reports.

## Cut order if time runs short

Highest value first; cut from the bottom.

1. **Табло tiles, won by month, funnel, sources** (the placeholders the owner sees first).
2. **Deal board** with drag and the terminal close.
3. **Отчети** broker table with the broker scope.
4. **Portfolio health and workload today.**
5. **Weekly owner report.**
6. **Exceptions trend** (cut: the snapshot table is not created).
7. **Seller activity report.**

## Assumptions

- **A1** Five KPI tiles without money-per-broker answer the owner's "how are we doing". Validate:
  founder look at the rendered Табло; §6 requests for other figures.
- **A2** Crediting work to the record's current owner is fair enough (a handover moves the history
  with it). Validate: pilot manager reading Отчети after a broker leaves.
- **A3** A broker seeing only their own figures avoids the surveillance worry while still giving
  them value. Validate: broker interviews in the pilot.
- **A4** Won value = accepted offer else expected value is close enough to the price; we don't
  record the notary deed price. Validate: count of "без стойност" on pilot data.
- **A5** A weekly email with zeros is still wanted (it shows the system is alive). Validate: opt-out
  rate after a month.
- **A6** 60 days on market is the right threshold for all agencies (fixed, not a setting).
  Validate: §6 requests.

## Founder decisions (2026-12-10)

1. **Board drop on Won/Lost opens the close dialog**; stage and status change together. (Rejected:
   refusing terminal drops; moving the stage only.)
2. **Managers see every broker; a broker sees the agency total and their own figures**, no ranking.
   (Rejected: owner/manager only; a leaderboard for all.)
3. **Won deals and their value replace commission**; podium and goal card dropped. (Rejected: won
   count only; a podium by won deals.)
4. **Seller report is a printable page** the broker sends; no email to clients. 4b: the **weekly
   report goes to owner and managers, Monday 08:00**, with an opt-out. (Rejected: emailing the
   seller; cutting it; owner only.)
5. **Board is a switch on Сделки, active deals only**, 50 cards per column; closed deals appear
   only in the 30-day drop targets.
6. **No export** on Отчети. (Rejected: CSV; server PDF.)
7. **Speed to first contact is wall clock, median.** (Rejected: business hours.)
8. **Calendar periods to date, compared with the same span of the previous period.** (Rejected:
   the full previous period; rolling windows.)
9. **No records card and no "Твоето място".** (Rejected: records for managers or for all.)
10. **The funnel is a cohort** of deals created in the period. (Rejected: activity counts.)
11. **Exceptions trend from a daily snapshot**, starting empty. (Rejected: reconstructing from the
    audit; cutting the chart.)
12. **Brokers drag their own deals; owner/manager any.** (Rejected: anyone any; managers only.)
13. **One module with a cut order**, not split.

## Open questions (answered in `docs/archive/manager-insight-plan.md`, 2026-12-10)

1. **Close on the deal page.** The board closes with stage and status together; the deal page's
   close still sets status only. Fixing it there too is small (call the same RPC with the agency's
   first stage of that terminal type) but changes a built flow: founder to say yes in the plan, or
   it stays a known gap.
2. **Funnel step counting.** "Reached a step" = has that event **or a later one** (a deal won
   without a recorded viewing still counts as viewed), so steps never rise. Confirm in the plan
   against the seed; the alternative (strict events) can show a later step above an earlier one.
3. **Cron shape.** The digest route already loops agencies at local 08:xx; snapshots want the first
   run after local midnight. Either the cron runs hourly (check the host's cron limits, AD-042) or
   the snapshot is taken at 08:xx for the day before. Default: 08:xx for the previous day.
4. **Exceptions snapshot computation.** The rules are computed in TypeScript (`view.ts`); the
   cron would run them per agency with the admin client. Measure on the scale seed; move to SQL
   only if it is slow.
5. **Report function cost.** Indexes likely needed: `opportunities (agency_id, closed_at)`,
   `(agency_id, created_at)`, `viewings (agency_id, completed_at)`, `tasks (agency_id, type,
   completed_at)`. Decide after `EXPLAIN` on the scale seed.
6. **Board rights vs today.** Check what the deal page's stage select allows a broker on another
   broker's deal today; if it allows more than rule 4, the board follows rule 4 and the
   difference goes into AD-084.
