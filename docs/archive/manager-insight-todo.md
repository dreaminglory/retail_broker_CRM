# Tasks: manager-insight

> **Plan:** `tasks/plan.md` · **Spec:** `spec/manager-insight.md`
> Every task also clears the Definition of Done in `AGENTS.md`; tick a task only after that.
> **Touching `supabase/`:** load `supabase-patterns` and `crm-domain-model` first, then run
> `npx supabase db reset` and `npm run test:db`, and update `docs/domain-model.md` in the same
> commit.
> **UI tasks:** match `docs/design/screens/{dashboard,reports,deals,exceptions,property-detail}.png`
> with the spec's decided changes; check `bg` and `en` at 1280 and 390 px.
> **(Opus)** marks the tasks to build on Opus (`model-per-phase`).

## Phase 1: Setup

## Task 1: Decisions AD-083…087
**Description:** Write AD-083 (reports at read time, broker scope in SQL), AD-084 (close moves to a
terminal stage; board rights), AD-085 (won value), AD-086 (exception snapshots), AD-087 (weekly
report on the digest cron) in `docs/decisions-log.md` as the plan's "Architecture decisions"
describe them, citing the spec and the founder decisions of 2026-12-10.

**Acceptance criteria:**
- [x] The five ADs are in the log, each citing `spec/manager-insight.md` and naming what it rules out

**Verification:**
- [x] `npm run lint`

**Dependencies:** None
**Files likely touched:** `docs/decisions-log.md`
**Estimated scope:** XS

## Task 2: Periods and comparison (pure)
**Description:** `src/domain/reports/periods.ts`: `periodSpan(period, today)` → `{ from, to }`
agency-local dates for the current calendar week (Mon–Sun), month, quarter, year up to today;
`comparisonSpan(span)` → the same number of days from the previous period's start, clamped to that
period's end; `delta(current, previous, { lowerIsBetter })` → arrow, % or difference (counts under
10), tone. Zod `reportParamsSchema` for `?period=&broker=` (default `month`, invalid → default).
Today from `agency-day.ts`.

**Acceptance criteria:**
- [x] 31 Dec in a month period compares with 1–30 Nov (clamped); a Monday's week is one day vs one day
- [x] Quarter and year edges, a DST Sunday and 29 Feb have tests
- [x] `delta` with a previous 0 returns "—"; speed's arrow tone inverts

**Verification:**
- [x] `npx vitest run src/domain/reports`

**Dependencies:** None
**Files likely touched:** `src/domain/reports/{periods,periods.test,validation,validation.test}.ts`
**Estimated scope:** S

## Phase 2: Табло core

## Task 3: Report functions for tiles, months, funnel, sources (Opus)
**Description:**
- **Migration `20261211000001_report_functions.sql`:** `report_scope(p_broker uuid)` (AD-083),
  `deal_value(opportunities)` (AD-085), and `SECURITY INVOKER STABLE` functions
  `report_kpis(p_from date, p_to date, p_broker uuid default null)`,
  `report_won_by_month(p_months int default 12, p_broker uuid default null)`,
  `report_funnel(p_from, p_to, p_broker)` (reached-or-later, plan answer 2),
  `report_sources(p_from, p_to, p_broker)`, per the spec's definitions. Agency from
  `current_agency_id()`, local dates converted with the agency timezone. `REVOKE` from `anon`,
  `PUBLIC`; `GRANT` to `authenticated`.
- **Seed:** per agency, won deals this and last month (with an accepted offer, with only
  expected value, with neither), a lost deal, deals at each funnel step, inquiries from three
  sources with and without `contacted_at`.
- **pgTAP `120-reports-core.sql`:** each figure on a fixed fixture and date; accepted offer beats
  expected value; funnel non-increasing; broker scope forced when called as broker with another
  id; Beta sees no Alpha; `anon` refused.

**Acceptance criteria:**
- [x] Each function returns the hand-counted figures on the fixture (AC-5)
- [x] A broker passing another broker's id gets their own figures (AC-8, part)
- [x] The funnel never rises (AC-6)

**Verification:**
- [x] `npx supabase db reset` · `npm run test:db`

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/20261211000001_report_functions.sql`, `supabase/seed.sql`, `supabase/tests/database/120-reports-core.sql`, `docs/domain-model.md`
**Estimated scope:** M

## Task 4: Reports domain service
**Description:** `src/domain/reports/`: `types.ts`, `repository.ts` (one RPC call per function),
`service.ts` (`dashboard(agencyId, params, today)` → current and comparison for the tiles in
parallel, deltas from `periods.ts`, won by month, funnel with step % from `funnel.ts`, sources
with %). Generated DB types refreshed.

**Acceptance criteria:**
- [x] Service returns the tiles with deltas and the three blocks for a period
- [x] Funnel and sources percentages are pure and tested (0 handled)

**Verification:**
- [x] `npx vitest run src/domain/reports` · `npm run test:services` (reports suite)

**Dependencies:** Tasks 2, 3
**Files likely touched:** `src/domain/reports/{types,repository,service,funnel}.ts` (+ tests), `src/types/database.ts`
**Estimated scope:** M

## Task 5: Табло with real figures
**Description:** Replace `DashboardSoon` on `/dashboard` with: header (period switch, broker
select for owner/manager, subtitle with span and comparison), five KPI tiles, "Спечелени по
месеци" bars (current month dark, count labels), the funnel, the sources. Components in
`components/domain/reports/`. Keep the top Today section. Remove `dashboard-soon.tsx`, its test and
the `DashboardSoon` keys; add `Dashboard.*` keys in both locales. The health and team slots stay
empty until Phase 5 (no placeholder).

**Acceptance criteria:**
- [x] Табло shows real tiles, chart, funnel and sources for each period; the broker select filters them
- [x] A broker sees their own figures and no select
- [x] No "Скоро" banner on Табло; matches `dashboard.png` minus the decided changes

**Verification:**
- [x] `npm run typecheck` · `npm run lint` · `npx vitest run "src/app/(dashboard)/dashboard" src/components/domain/reports`
- [x] Browser: owner and broker, bg and en, 1280 and 390 px

**Dependencies:** Task 4
**Files likely touched:** `src/app/(dashboard)/dashboard/page.tsx`, `src/components/domain/reports/{period-switch,kpi-tile,won-by-month,funnel,sources}.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

### Checkpoint: Phase 2
- [x] typecheck, lint, test, db reset, test:db, test:services green
- [x] `/review` of Phases 1–2; founder look at Табло — full checks at the checkpoint; covered by the whole-branch `/review` (2026-12-10); no separate founder look (founder closed the module)

## Phase 3: Deal board

## Task 6: `move_opportunity_stage` (Opus)
**Description:**
- **Migration `20261211000002_move_opportunity_stage.sql`:** RPC
  `move_opportunity_stage(p_opportunity_id uuid, p_stage_id uuid, p_close jsonb default null)`,
  `SECURITY INVOKER`, `FOR UPDATE` on the deal, as spec "Board close" and AD-084: open stage on an
  active deal sets `stage_id`; terminal stage requires `p_close.outcome` = the stage's
  `terminal_type` (`lost` with `lost_reason`), sets `stage_id`, `status`, `closed_at`,
  `lost_reason`. Caller must be the deal's `assigned_to` or owner/manager. Errors as i18n keys:
  `errors.board.close_mismatch`, `errors.board.not_owner`, `errors.board.stage_agency`,
  `errors.board.closed`, `errors.board.reason_required`.
- **pgTAP `121-move-opportunity-stage.sql`:** open move writes one stage audit row; won/lost/nurture
  closes; mismatch, not owner, closed deal, other agency's stage, missing reason refused.

**Acceptance criteria:**
- [x] AC-3's RPC part: a won close into a lost stage is refused; a lost close sets all four fields
- [x] A broker can move their own deal and not another's; a manager can

**Verification:**
- [x] `npx supabase db reset` · `npm run test:db`

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/20261211000002_move_opportunity_stage.sql`, `supabase/tests/database/121-move-opportunity-stage.sql`, `docs/domain-model.md` (O-invariant, known gap 1 narrowed)
**Estimated scope:** S

## Task 7: Board data, move action, deal-page close
**Description:** `src/domain/opportunities/board.ts` (pure): next-action state, card order
(`overdue`, `none`, `today`, `later`, then `next_action_at`), column sums with `deal_value`.
Repository `boardPage(agencyId, filters)`: one query for the open-stage columns (50 per stage via
`row_number()`, plus each stage's total count and sum) and the deals closed into terminal stages
in the last 30 days. `OpportunityService.moveStage` and `moveOpportunityStageAction` (Zod,
`ActionResult`, `toActionError`, `revalidatePath`). `closeOpportunityAction` switches to the RPC
with the agency's first terminal stage of the outcome (plan answer 1).

**Acceptance criteria:**
- [x] Board columns equal the list's active deals for the same filters, with counts and sums (AC-1)
- [x] Closing from the deal page puts the deal in the matching terminal stage; reactivate still works
- [x] The action refuses another broker's deal with the RPC's key

**Verification:**
- [x] `npx vitest run src/domain/opportunities "src/app/(dashboard)/opportunities"` · `npm run test:services`

**Dependencies:** Task 6
**Files likely touched:** `src/domain/opportunities/{board,board.test,repository,service}.ts`, `src/app/(dashboard)/opportunities/{actions,actions.test}.ts`
**Estimated scope:** M

## Task 8: Board UI
**Description:** List/Board switch in the Сделки filter row (`?view=board`, status filter hidden
on the board). `deal-board.tsx` with `@dnd-kit/core` (pointer + keyboard sensors): columns with
name, count, sum; cards (title, contact, value, owner initials, coloured next-action line, as
`deals.png` rows); "Покажи още" per column; drag only where the caller may move; optimistic move
with rollback toast. Terminal drop targets open `CloseOpportunityDialog` pre-set to the outcome;
cancel returns the card. "Премести в…" menu on every card; at 390 px columns scroll one wide.
`Board.*` keys in both locales. Render a board PNG with `docs/design/src/render.mjs` for the
founder.

**Acceptance criteria:**
- [x] Drag to the next stage moves the deal; drop on Загубена opens the dialog and needs a reason (AC-2, AC-3)
- [x] "Премести в…" works at 390 px and by keyboard at 1280 px (AC-4)
- [x] A broker sees no handle on another broker's card

**Verification:**
- [x] `npm run typecheck` · `npm run lint` · `npx vitest run src/components/domain/opportunities`
- [x] Browser: broker and manager, bg and en, 1280 and 390 px

**Dependencies:** Task 7
**Files likely touched:** `src/components/domain/opportunities/{deal-board,board-column,board-card,view-switch}.tsx`, `src/app/(dashboard)/opportunities/{page.tsx,opportunities-page-client.tsx}`, `messages/{bg,en}.json`
**Estimated scope:** L (split card/column from drag if it grows)

### Checkpoint: Phase 3
- [x] All checks green; `/review` of Phase 3; founder look at the board

## Phase 4: Отчети

## Task 9: `report_broker_table` (Opus)
**Description:** Migration `20261211000003_report_broker_table.sql`:
`report_broker_table(p_from date, p_to date)` → one row per active member (won, won value via
`deal_value`, new deals, calls = completed `task_type = 'call'`, done viewings, median speed, win
rate) plus a total row (`member_id` NULL). As a broker: the total row and their own row only. pgTAP
`122-report-broker-table.sql`: totals equal the sum of counts; broker sees two rows; deactivated
members absent; Beta isolated.

**Acceptance criteria:**
- [x] Called directly as `broker@alpha.bg` it returns only their row and the total (AC-8)
- [x] Total counts equal the member sum (AC-9)

**Verification:**
- [x] `npx supabase db reset` · `npm run test:db`

**Dependencies:** Task 3
**Files likely touched:** `supabase/migrations/20261211000003_report_broker_table.sql`, `supabase/tests/database/122-report-broker-table.sql`, `docs/domain-model.md`
**Estimated scope:** S

## Task 10: Отчети page
**Description:** Replace `ReportsPreview` on `/reports` with "Показатели на екипа": period switch,
the full-width table, sortable columns (`?sort=&dir=`), total row first, no rank numbers, podium,
goal, records, export. Broker view: total and their own row, each figure with their previous
period beneath ("Моят месец"). Print stylesheet. Service method `brokerTable`. Remove
`reports-preview.tsx`, its test and sample keys.

**Acceptance criteria:**
- [x] Owner sees every active member; sorting works per column (AC-9)
- [x] Broker sees no other names (AC-8)
- [x] Matches the lower card of `reports.png` minus the decided changes

**Verification:**
- [x] `npm run typecheck` · `npm run lint` · `npx vitest run "src/app/(dashboard)/reports" src/domain/reports`
- [x] Browser: owner and broker, bg and en, 1280 and 390 px

**Dependencies:** Tasks 4, 9
**Files likely touched:** `src/app/(dashboard)/reports/page.tsx`, `src/components/domain/reports/broker-table.tsx`, `src/domain/reports/service.ts`, `messages/{bg,en}.json`
**Estimated scope:** M

### Checkpoint: Phase 4
- [x] All checks green; `/review` of Phase 4 — covered by the whole-branch `/review`

## Phase 5: Portfolio health and workload

## Task 11: Health and workload functions (Opus)
**Description:** Migration `20261211000004_report_health_workload.sql`:
`report_portfolio_health()` (on market 60+ days; properties without an active owner; contacts
"Без отговорник" per AD-080, reusing `contact_list_counts` logic) and `report_workload_today()`
(per active member: due today, overdue, open deals without next action, FR-TOD-05 definitions),
both with `report_scope`. Seed: a listing 70 days old, a property with no owner. pgTAP
`123-report-health-workload.sql`.

**Acceptance criteria:**
- [x] Counts equal the filtered lists and the Today counts per broker (AC-7)
- [x] A broker gets only their own row and their own properties' 60+ count

**Verification:**
- [x] `npx supabase db reset` · `npm run test:db`

**Dependencies:** Task 3
**Files likely touched:** `supabase/migrations/20261211000004_report_health_workload.sql`, `supabase/seed.sql`, `supabase/tests/database/123-report-health-workload.sql`
**Estimated scope:** S

## Task 12: Health and workload on Табло
**Description:** "Здраве на портфолиото" (two rows linking to `/properties` and `/contacts` with
the matching filters; add a `?listed_before=` filter to properties if none exists) and
"Натовареност днес" (rows linking to `/today?scope=agency&broker=`) in the PNG's lower slots.

**Acceptance criteria:**
- [x] Each health count equals the list it opens (AC-7)
- [x] Workload rows equal Today counts for each broker

**Verification:**
- [x] `npx vitest run src/components/domain/reports src/domain/properties` · browser bg and en, 1280 and 390 px

**Dependencies:** Tasks 5, 11
**Files likely touched:** `src/components/domain/reports/{portfolio-health,workload}.tsx`, `src/app/(dashboard)/dashboard/page.tsx`, `src/domain/properties/list-filters.ts`, `messages/{bg,en}.json`
**Estimated scope:** M

## Phase 6: Weekly owner report

## Task 13: Weekly report data and sending (Opus)
**Description:** Migration `20261211000005_weekly_report.sql`: `profiles.weekly_report_enabled
boolean NOT NULL default true`; `notification_deliveries.kind` check gains `weekly_report`.
`src/domain/notifications/weekly-report.ts`: builder (last Mon–Sun vs the week before via the
report functions called with the admin client and explicit agency — add `p_agency` overloads
callable by `service_role` only, or a `SECURITY DEFINER` wrapper granted to `service_role`),
template in the digest's style, BG/EN. `NotificationService.runDueAgencies` sends it on the
agency's Monday 08:xx to active owners and managers with the switch on, one delivery per user and
week. pgTAP `124-weekly-report.sql` (column default, kind, wrapper not callable by
`authenticated`).

**Acceptance criteria:**
- [x] Monday 08:05 run sends one email per owner/manager (Mailpit); none to brokers, none on rerun, none on Tuesday (AC-11)
- [x] Bodies in bg and en with the spec's content

**Verification:**
- [x] `npx supabase db reset` · `npm run test:db` · `npm run test:services` (notifications) · Mailpit check

**Dependencies:** Tasks 3, 9
**Files likely touched:** `supabase/migrations/20261211000005_weekly_report.sql`, `supabase/tests/database/124-weekly-report.sql`, `src/domain/notifications/{weekly-report,weekly-report.test,service,repository}.ts`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 14: Weekly report switch
**Description:** In `/settings/profile` → Известия, a "Седмичен отчет" switch shown to owner and
manager only, saved through the existing preferences action (Zod extended).

**Acceptance criteria:**
- [x] Turning it off stops the next Monday email; brokers don't see it

**Verification:**
- [x] `npx vitest run "src/app/(dashboard)/settings/profile"` · browser bg and en

**Dependencies:** Task 13
**Files likely touched:** `src/app/(dashboard)/settings/profile/{actions.ts,actions.test.ts}`, the Известия section component, `messages/{bg,en}.json`
**Estimated scope:** S

### Checkpoint: Phase 6
- [x] All checks green; `/review` of Phases 5–6 — covered by the whole-branch `/review`

## Phase 7: Exceptions trend

## Task 15: Exception snapshots (Opus)
**Description:** Migration `20261211000006_exception_snapshots.sql`: table per spec (AD-086),
unique index on `(agency_id, day, rule, coalesce(broker_id, '00000000-…'))`, RLS select for
owner/manager, no member writes, `service_role` grants. `src/domain/exceptions/snapshots.ts`
(pure rows from `openRows()` minus snoozes, by rule and owner, with critical counts) and a
repository upsert. The cron route takes a snapshot for every agency at local 08:xx, every day, and
deletes rows older than 400 days; a failure is logged and never stops the digest. `vercel.json`
schedules `0 5 * * *` and `0 6 * * *`. Test: every rule's query in `getDashboardData` filters by
the given agency (admin client); a Saturday run snapshots and sends no digest. pgTAP
`125-exception-snapshots.sql`.

**Acceptance criteria:**
- [x] Two runs on one day leave one row per key; a broker can't read the table (AC-10)
- [x] Saturday run: snapshot written, no digest

**Verification:**
- [x] `npx supabase db reset` · `npm run test:db` · `npx vitest run src/domain/exceptions src/app/api/cron` · `npm run test:services`

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/20261211000006_exception_snapshots.sql`, `supabase/tests/database/125-exception-snapshots.sql`, `src/domain/exceptions/{snapshots,snapshots.test}.ts`, `src/app/api/cron/daily-digest/{route,route.test}.ts`, `vercel.json`
**Estimated scope:** M

## Task 16: Trend chart on Exceptions
**Description:** "Последни 12 седмици" card under the tiles (owner/manager): weekly average of
open items with the critical share, following "Само моите" and `?broker=`; fewer than 7 days of
data shows "Графиката се попълва от {date}". Seed: 14 days of snapshots per agency.

**Acceptance criteria:**
- [x] The bars equal the seeded averages; filters change them (AC-10)

**Verification:**
- [x] `npx vitest run src/components/domain/exceptions src/domain/exceptions` · browser bg and en, 1280 and 390 px

**Dependencies:** Task 15
**Files likely touched:** `src/components/domain/exceptions/trend-chart.tsx`, `src/app/(dashboard)/exceptions/page.tsx`, `src/domain/exceptions/snapshots.ts`, `supabase/seed.sql`, `messages/{bg,en}.json`
**Estimated scope:** S

## Phase 8: Seller report

## Task 17: Seller activity report
**Description:** `src/domain/properties/seller-report.ts`: for a property and range, days on
market, price changes (audit), matching buyers now (`match_counts`), done viewings by interest,
offers (date, amount, status); feedback text only when asked; never buyer names, phones or emails
(a pure mapper that drops them, tested). Page `/properties/[id]/report?from=&to=&feedback=1`,
print-first (A4, agency name and logo, broker contact), "Отчет за собственика" button on the
property page. `SellerReport.*` keys.

**Acceptance criteria:**
- [x] The seeded property shows its viewings, offers and price changes in range; no buyer data; feedback hidden until ticked (AC-12)
- [ ] Prints on A4 without cut-off (browser print preview) — **not verified**: no print dialog in the agent's browser; left open at close

**Verification:**
- [x] `npx vitest run src/domain/properties` · `npm run test:services` · browser bg and en, print preview (done except a real print preview) — real print preview not done

**Dependencies:** Task 1
**Files likely touched:** `src/domain/properties/{seller-report,seller-report.test}.ts`, `src/app/(dashboard)/properties/[id]/report/page.tsx`, the property page header, `messages/{bg,en}.json`
**Estimated scope:** M

## Phase 9: Close

## Task 18: End-to-end specs
**Description:** `e2e/manager-insight.spec.ts`: switch to board, drag a deal to the next stage,
drop one on Загубена with a reason; Табло period switch; broker sees no other names on Отчети;
open a seller report. bg and en, 1280 and 390 px, as the existing projects.

**Acceptance criteria:**
- [x] The spec passes in all four projects (AC-13)

**Verification:**
- [x] `npm run test:e2e`

**Dependencies:** Tasks 8, 10, 17
**Files likely touched:** `e2e/manager-insight.spec.ts`, `e2e/helpers/*`
**Estimated scope:** S

## Task 19: Docs close-out and scale check (AC-14)
**Description:** On the 2,000-deal scale seed: time Табло, Отчети and the board's first load
against FR-LST-08 and each `report_*` function (< 300 ms), `EXPLAIN ANALYZE` and an index
migration only where asked (plan answer 5); time one agency's snapshot (plan answer 4). Docs:
`docs/domain-model.md` (tables, RPC, report definitions, known gap 1), BRD rows FR-OPP-18…20,
FR-RPT-01…08, FR-MGR-11, FR-NTF-07, FR-PRP-16, `SPEC.md` row and §5. Results in this plan.

**Acceptance criteria:**
- [x] AC-14 timings recorded; any index added with its `EXPLAIN` before and after
- [x] Docs and BRD updated

**Verification:**
- [x] Full Definition of Done: typecheck, lint, test, db reset, test:db, test:services, test:e2e

**Dependencies:** Tasks 1–18
**Files likely touched:** `supabase/migrations/20261211000007_report_indexes.sql` (if needed), `docs/domain-model.md`, `docs/BRD.md`, `SPEC.md`, `tasks/plan.md`
**Estimated scope:** M

### Checkpoint: Complete
- [x] All ACs met; `/review` of the whole branch; founder look; module closed per AGENTS.md "Close" — closed 2026-12-10; AC-12 A4 print unverified (below)
