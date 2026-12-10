# Implementation Plan: manager-insight

> **Spec:** `spec/manager-insight.md` (approved 2026-12-10) · **Checklist:** `tasks/todo.md`
> **Status:** Approved (founder, 2026-12-10). Branch to build on: `feat/manager-insight`,
> cut from `docs/manager-insight-spec` at `155be10` (spec commit, on top of the unmerged
> `chore/app-polish-archive` commit `7875ec7`; both go to `main` with the module's PR, or merge the
> archive branch first).

## Overview

Nineteen tasks in nine phases. Phases 2–8 are the spec's cut-order items, in that order; each task
is a vertical slice (migration if any, domain code, action, UI, keys in both locales, tests). The
build can stop after any phase and leave a working app: what is not built yet stays a "Скоро"
placeholder or simply isn't there.

| Phase | Tasks | Spec item (cut order) | Opus tasks |
|---|---|---|---|
| 1 Setup | 1–2 | ADs; periods | — |
| 2 Табло core | 3–5 | tiles, won by month, funnel, sources (1) | 3 |
| 3 Deal board | 6–8 | board, drag, terminal close (2) | 6 |
| 4 Отчети | 9–10 | broker table, broker scope (3) | 9 |
| 5 Health and workload | 11–12 | portfolio health, workload today (4) | 11 |
| 6 Weekly report | 13–14 | weekly owner email (5) | 13 |
| 7 Exceptions trend | 15–16 | snapshots and chart (6) | 15 |
| 8 Seller report | 17 | printable page (7) | — |
| 9 Close | 18–19 | E2E, docs, scale check | — |

**Opus tasks** (`model-per-phase`): SQL functions, the RPC, tables and RLS. The rest fit Sonnet
with the steps as written.

## Answers to the spec's open questions

1. **Close on the deal page** (founder, 2026-12-10: yes, both places). `closeOpportunityAction`
   calls `move_opportunity_stage` with the agency's first stage (lowest `sort_order`) of the chosen
   terminal type. Deals already sitting in a mismatched stage are left as they are. Known gap 1 in
   `docs/domain-model.md` narrows to: the stage select and Today's `completeWithNext` can still
   move a deal into a terminal stage without closing it.
2. **Funnel steps** count "reached this step or a later one": a deal is at Оглед if it has a done
   viewing, an offer, a paid deposit or is won; at Оферта if it has an offer, a deposit or is won;
   and so on. Steps can't rise. `funnel.ts` (pure) and `report_funnel` both follow this; pgTAP
   checks a won deal with no viewing counts at every step.
3. **Cron shape** (founder, 2026-12-10: every day). `vercel.json` keeps its two entries with
   `* * *` instead of `1-5`. The route runs, per agency at local 08:xx: the snapshot (every day),
   the digest (its own weekday check, unchanged), the weekly report (Mondays). The snapshot records
   the open items **at that moment**, dated that agency day.
4. **Snapshot computation.** The cron builds the snapshot in TypeScript from the existing
   `ExceptionRepository.getDashboardData(agencyId, …)` with the admin client (every query there
   already filters by `agency_id`; Task 15 adds a test that proves it for each rule) and
   `openRows()` minus active snoozes. Timed on the scale seed in Task 19; moved to SQL only if one
   agency takes over 2 s.
5. **Indexes.** Task 19 runs `EXPLAIN ANALYZE` for each `report_*` function on the scale seed and
   adds only what a sequential scan over 2,000+ rows asks for (likely
   `opportunities (agency_id, closed_at)`, `(agency_id, created_at)`,
   `viewings (agency_id, completed_at)`, `tasks (agency_id, task_type, completed_at)`), in its own
   migration.
6. **Board rights vs today** (founder, 2026-12-10: board only). Today any member can change any
   deal's stage (RLS is agency-wide; `changeOpportunityStageAction` has no owner check). The board
   and `move_opportunity_stage` allow the owner or owner/manager; the deal page's stage select is
   unchanged. AD-084 records the difference.

## Corrections to the spec found while planning

- **No `weekly_report_runs` table.** `notification_deliveries` already de-duplicates emails by
  `(kind, period_key)`. Task 13 adds `weekly_report` to its `kind` check with `period_key` = the
  week's Monday (`YYYY-MM-DD`).
- **The cron runs Mon–Fri** (`vercel.json`, `0 5` and `0 6` UTC); the spec's snapshot "after
  midnight" becomes "at 08:xx local, every day" (answer 3).
- **Task type column** is `tasks.task_type` (`call`, …), not `type`. Calls = completed tasks with
  `task_type = 'call'`.
- **Deposit** is `offers.deposit_paid_on` (a date).
- **pgTAP files** are one per task (`120-…` to `125-…`), not one `120-manager-insight.sql`.
- **Deal close** changes on the deal page too (answer 1); the spec's rule "deal page unchanged" is
  replaced.

## Architecture decisions

Written in Task 1, before any migration:

- **AD-083 Reports are computed at read time, broker scope enforced in SQL.** One `SECURITY
  INVOKER STABLE` function per block, agency from `current_agency_id()`, dates agency-local
  (`p_from`, `p_to` as `date`, converted with the agency's timezone inside the function). A helper
  `report_scope(p_broker uuid)` returns `auth.uid()` when `current_user_role() = 'broker'`,
  otherwise `p_broker` (NULL = all). No stored figures except exception snapshots (AD-086). Rules
  out: materialised views, nightly aggregates, broker scope in the UI only.
- **AD-084 Closing a deal moves it to a terminal stage.** RPC `move_opportunity_stage` sets stage,
  status, `closed_at`, `lost_reason` in one statement under a row lock, refusing a terminal type
  that doesn't match the outcome. Used by the board and the deal page's close. The board lets the
  deal's owner or owner/manager move it; the deal page's stage select stays open to any member
  (founder, 2026-12-10). Rules out: a trigger syncing status from stage; restricting the deal
  page now.
- **AD-085 A won deal's value** is its latest accepted offer's `amount`, else `expected_value`,
  else none. SQL function `deal_value(opportunities)` used by every report and the board's column
  sums. Rules out: requirement budgets, listing prices, a new "final price" column.
- **AD-086 Daily exception snapshots.** `exception_snapshots` written by the cron with the service
  role at local 08:xx every day, upserted, 400 days kept, owner/manager read only. No backfill.
  Rules out: reconstructing from `audit_log`; snapshotting in pg_cron.
- **AD-087 Weekly owner report on the digest cron.** Monday 08:xx local, owner and manager with
  `profiles.weekly_report_enabled`, one delivery row per user and week in
  `notification_deliveries`. Rules out: a second cron, a separate run table, sending to brokers.

## Phase notes

- **Табло for a broker** shows the same blocks with `report_scope` applied: their own tiles,
  their own won-by-month, funnel and sources of their own deals and inquiries, and their row in
  workload. No broker select.
- **Табло and Отчети** are Server Components reading `ReportService`; the period and broker are
  search params parsed with Zod (`?period=week|month|quarter|year&broker=<uuid>`). No Server
  Action needed for reads.
- **Charts** stay CSS/SVG bars as in `dashboard-soon.tsx` (no chart library: "Ask first").
- **Board drag** uses `@dnd-kit/core` (already a dependency, used by stages settings) with the
  keyboard sensor; the "Премести в…" menu is the 390 px path.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Report functions slow at 2,000 deals | Med | Each function one pass with `FILTER`; Task 19 `EXPLAIN` and indexes; AC-14 limit 300 ms |
| Timezone edges (week start, month end, DST) | Med | `periods.ts` pure with the edge cases; SQL takes local dates and converts once |
| Broker scope leaks another broker's figures | High | `report_scope` in every function; pgTAP calls each function as broker with another broker's id |
| Board with 50 cards × 9 columns feels slow | Low | One query for all columns (window `row_number()` per stage), cards are plain markup |
| Changing the deal page's close breaks existing flows | Med | Same outcomes and dialog; integration test for won, lost, nurture and reactivate; E2E existing close spec kept |
| Cron every day touches the digest | Low | The digest's weekday check is unit-tested already; Task 15 adds a Saturday run test: snapshot yes, digest no |

## Verification checkpoints

After Phases 2, 3, 4, 6 and 9: `npm run typecheck`, `npm run lint`, `npm run test`,
`npx supabase db reset`, `npm run test:db`, `npm run test:services`, browser check bg/en at 1280
and 390 px, then `/review` and a founder look at the screens.

## Results: scale check (Task 19, AC-14), 2026-12-10

`scripts/manager-insight/scale.sql` on the local stack: a scratch agency with a manager and four
brokers, 600 properties, 2,000 deals over two years (30% won, 15% lost), 3,000 viewings, 5,000
inquiries, 4,500 tasks. Database time as the manager (RLS on), median of 10 runs, in ms:

| Query | Before | After `ctx AS MATERIALIZED` |
|---|---|---|
| `report_kpis` month / year | 5.4 / 32.4 | 5.5 / 32.8 |
| `report_won_by_month(12)` | 55.5 | 54.9 |
| `report_funnel` year | **478.3** | 37.9 |
| `report_sources` year | 186.5 | 3.1 |
| `report_portfolio_health` | 164.7 | 4.4 |
| `report_workload_today` | 3.4 | 3.3 |
| `report_broker_table` month / year | 13.6 / 65.9 | 12.5 / 65.5 |
| Табло, all 7 calls in sequence (month) | 578.7 | 76.2 |
| Отчети, both periods in sequence | 23.0 | 20.9 |
| Board first load, 14 list calls in sequence (1,100 active deals) | 165.3 | 162.9 |
| `record_exception_snapshot`, 35 rows | 0.6 | 0.7 |

- **Cause of the slow ones** (`EXPLAIN ANALYZE`): the `ctx` CTE was inlined, so `report_scope()`
  and `mandate_agency_timezone()` ran in the scan's filter for every row (428 of 447 ms of the
  funnel). Migration `20261211000007_report_ctx_materialized.sql` materializes it in all seven
  bodies; `126-report-ctx-materialized.sql` guards it. The cohort query itself is 13 ms, its
  `EXISTS` lookups use `idx_offers_opportunity` and `idx_viewings_opportunity`.
- **No index added** (plan answer 5): no plan showed a sequential scan over the agency's rows.
- **Snapshot** (plan answer 4): the Exceptions queries take 3.0 ms median at work-views scale
  (`scripts/work-views/scale.sql`) plus 0.7 ms to write, far under the 2 s limit; it stays in TypeScript.
- **Board load:** every active deal of each open stage is read, 100 a call (the list function's
  cap), not the 50 a column shows. 163 ms of database time in sequence at 1,100 active deals; the
  app runs the stages in parallel. Kept; revisit if an agency passes a few thousand active deals.
- Against FR-LST-08 (list under 300 ms p95, overview under 1 s), database time p95: board 168 ms
  (a list), Табло 77 ms and Отчети 22 ms (overviews). PostgREST and Next.js time on top was not
  measured here.
