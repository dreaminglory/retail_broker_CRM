# Implementation Plan: work-views

> **Spec:** `spec/work-views.md` (approved 2026-11-29) · **Checklist:** `tasks/todo.md`
> **Status:** Approved (founder, 2026-11-29). Branch: `feat/work-views`, cut from `main` (which holds
> `data-history` since PR 18 merged); the spec commits on `claude/goofy-margulis-19ec9f` come
> along.

## Overview

Fourteen tasks in six phases, one vertical slice each: a slice adds its own migration (if any),
domain code, Server Action, UI, keys in both locales and tests, so the build can stop after any
task without a half-built layer. The order follows the spec's cut order (highest score first),
with one change forced by a dependency: on Exceptions the **rule engine** (table, defaults,
applying thresholds and severity) comes before snooze and the tiles, because "no snooze on a
critical rule" and the Критични tile read severity. The **rule settings screen**, the part the
cut order puts last, stays last.

| Phase | Tasks | Spec items | Score |
|---|---|---|---|
| 1 Inquiry desk | 1–3 | caller matches, KPI tiles | 4.0, 3.0 |
| 2 Today | 4–6 | tabs and summary, week strip, Най-важно сега | 2.7 |
| 3 Rule engine | 7 | rules drive Exceptions (defaults only) | (needed by 4–5) |
| 4 Snooze | 8–9 | snooze until a date | 2.0 |
| 5 Exceptions view and settings | 10–12 | tiles, chips, mine, by-broker; settings screen | 1.7, 1.7 |
| 6 Close | 13–14 | E2E, docs, scale check | — |

## Answers to the spec's open questions (for the plan)

1. **Where the rules apply.** `ExceptionsRepository.getDashboardData` builds each section with
   direct queries. It takes the resolved rules as an argument and narrows rows **in the query**
   where a threshold is a time bound: unassigned inquiries `received_at < now − threshold`,
   overdue tasks `due_at < now − days`, the stale split from the `deal_stale` days instead of the
   hard-coded 7 (`getStaleThreshold(timezone, days)` already takes it). A disabled rule skips its
   query. Severity, order, snoozes, tiles, chips, "mine" and by-broker are applied after, in a
   **pure** `buildExceptionsView(data, rules, snoozes, viewer, now)` in
   `src/domain/exceptions/view.ts`, so they are tested without a database. Checked against the
   volume seed in Task 14 (overview under 1 s, FR-LST-08).
2. **Contact resolution cost.** Not `findPotentialDuplicates` (it also runs the trigram name
   search). A small `findCallerContact(db, agencyId, { phone, email })` in
   `src/domain/inquiries/caller-contact.ts`: normalises with `normalizeContactMethodValue`, one
   query on `contact_methods (agency_id, type, value)` (index `idx_contact_methods_type_value`)
   joined to active contacts, returns the one contact or null when 0 or 2+ match. Then one query
   for the contact's open buyer/tenant deals that have a requirement (`requirements` inner join),
   newest first, limit 2, then `MatchingService.forOpportunity(…, { pageSize: 3 })` per deal.
   At most 4 queries plus 2 match calls, only when an inquiry is selected.
3. **Week strip query.** One `tasks` query selecting `due_at` only, `pending`, assigned as on
   Today, `due_at` in `[day 0 00:00, day 7 00:00)` agency time; bucketed by agency-local date in
   TS (`bucketByAgencyDay`, pure, DST-tested). A broker has at most a few hundred pending tasks in
   the window, so no SQL aggregation. A selected future day loads its full tasks through the
   existing `findPendingDue` with that day's window.

## Architecture decisions

- **AD-069** (computed on read; the KPI definitions; caller matches from a known contact only),
  **AD-070** (`exception_rules`, defaults in `rules.ts`, a missing row = default) and **AD-071**
  (`exception_snoozes`, append-only, deal items only, never on a critical rule, Exceptions only)
  are written in Task 1, before any migration.
- **One migration per slice**, as in `data-history`: `20261129000004_exception_rules.sql`
  (Task 7) and `20261129000005_exception_snoozes.sql` (Task 8). The spec named one file; two keep
  each slice shippable. pgTAP stays in the one file the spec names, `110-work-views.sql`, grown
  per task.
- **Defaults live in `src/domain/exceptions/rules.ts`** and nowhere else in TS. The snooze RPC
  needs a default severity when no row exists: both snoozable rules default to `attention`, so the
  RPC treats a missing row as not critical. A Vitest test pins that both deal rules default to
  `attention`, so changing the TS default without the RPC fails a test.
- **The inquiry-desk target reads the rules from Task 3 on**, through `resolveRules([])` until
  Task 7 adds the table; Task 7 swaps in the saved rows. No behaviour change in between.
- **URL state** for every new filter (`?day`, `?type`, `?kind`, `?mine`, `?broker`) through the
  existing `hrefWithParam` helper, so views are shareable and the back button works.
- **No new client data fetching.** Pages stay Server Components that load once; filters are links.
  Snooze and settings writes are Server Actions with `revalidatePath`.
- **The Today summary line already exists** (overdue, due today, new inquiries, at risk); Task 4
  changes its parts to the spec's (tasks · late · viewings · deals without next step).

## Dependency graph

```
Task 1 ADs + seed
 ├── Task 2 caller matches (inquiry panel)
 ├── Task 3 inquiry KPI tiles (rules.ts defaults)
 │     └── Task 7 rule engine: exception_rules + apply on Exceptions
 │           ├── Task 8 snooze RPC + service + action ── Task 9 snooze dialog + Отложени
 │           ├── Task 10 tiles + chips + Само моите (reads snoozes from 8)
 │           │     └── Task 11 by-broker panel + Как работи
 │           └── Task 12 rules settings screen (replaces the placeholder)
 ├── Task 4 type tabs + summary line ── Task 5 week strip ── Task 6 Най-важно сега card
 └── Tasks 2–12 ── Task 13 E2E ── Task 14 docs close-out, scale check, final sweep
```

Phase 2 (Tasks 4–6) is independent of Phases 3–5 and could run in parallel in another worktree;
it touches only Today files.

## Task list

### Phase 1: Inquiry desk
- [x] Task 1: Decisions AD-069…071 and the seed additions
- [x] Task 2: Matching properties in the inquiry panel (FR-INQ-20)
- [x] Task 3: Inquiry KPI tiles (FR-INQ-18, FR-INQ-19)

### Checkpoint: inquiry desk
- [ ] AC-1, AC-2 (target at its default); DoD 1, 3; `/review`

### Phase 2: Today
- [x] Task 4: Task-type tabs and the summary line (FR-TOD-07)
- [x] Task 5: Week strip (FR-TOD-06)
- [x] Task 6: "Най-важно сега" card (FR-TOD-08)

### Checkpoint: Today
- [ ] AC-3…AC-5; Today's sections, scope switch and inline post-call prompt unchanged; DoD; `/review`

### Phase 3: Rule engine
- [x] Task 7: `exception_rules` and rules driving Exceptions (FR-MGR-07, data side)

### Checkpoint: rule engine
- [ ] Exceptions with no saved rows shows what it showed before, except unassigned inquiries
      under 15 min (spec decision 2); DoD 1, 2, 4

### Phase 4: Snooze
- [x] Task 8: Snooze RPC, service and actions (FR-MGR-08)
- [x] Task 9: Snooze dialog and the "Отложени" list

### Checkpoint: snooze
- [ ] AC-9, AC-10; the snoozed deal is still on its owner's Today; DoD; `/review`

### Phase 5: Exceptions view and settings
- [ ] Task 10: KPI tiles, filter chips and "Само моите" (FR-MGR-04, FR-MGR-05)
- [ ] Task 11: By-broker panel and "Как работи" (FR-MGR-06)
- [ ] Task 12: Rule settings screen (FR-MGR-07)

### Checkpoint: Exceptions
- [ ] AC-6…AC-8; the Скоро badge is gone from Правила; DoD; `/review`

### Phase 6: Close
- [ ] Task 13: E2E for the module
- [ ] Task 14: Docs close-out, scale check and the final BG/EN sweep

### Checkpoint: complete
- [ ] AC-1…AC-12; full DoD; `/review`, then Close per `AGENTS.md` workflow step 6

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Week strip and "today" drift from agency time around DST or midnight | Med | Reuse `agency-day.ts` (`TZDate`); `bucketByAgencyDay` tested across the late-October and late-March changes in Europe/Sofia |
| The rule engine changes what Exceptions shows for existing agencies | Med | Defaults equal today's behaviour except the approved 15-minute inquiry threshold; a service test compares the old and new sections on the seed |
| Snooze RPC and TS disagree on default severity | Low | Both deal rules default to `attention`; a Vitest test pins it; pgTAP covers the no-row case |
| Snooze hides neglect (A2) | Med | Snooze is read only by the Exceptions view model; tests assert Today, the deal list and the digest ignore it; the Отложени tile and list always show |
| Caller matches add latency to every inquiry selection | Low | Only when an inquiry is selected and resolves to one contact; at most 2 match calls (p95 ~150 ms each, AD-060) |
| Exceptions overview passes the 1 s budget | Med | Thresholds narrow in SQL; disabled rules skip queries; measured in Task 14 (below) |
| Removing the rules placeholder breaks the ui-bright tests | Low | Task 12 updates `settings-placeholders.test.tsx` and `e2e/reports-placeholder.spec.ts` (portals stays a placeholder) |

## Scale check (Task 14, AC-12)

`scripts/work-views/scale.sql` (2026-11-30, local stack): the FR-LST-08 volume of
`scripts/smart-lists/scale.sql` (2,000 properties with listings, 2,000 buyer/tenant deals with
requirements, 5,000 inquiries, tasks) plus a phone contact per deal, in a scratch agency, rolled
back. It times the queries each screen makes, as the scratch manager with RLS on, 20 runs.
`seed-volume.ts` was not used: it has no inquiries, properties or requirements.

| Screen | median | p95 | max | rows |
|---|---|---|---|---|
| Exceptions: rules, snoozes and every section's query | 3.6 ms | 5.7 ms | 6.2 ms | 1,403 |
| Inquiries: the desk figures' rows | 2.1 ms | 2.6 ms | 2.9 ms | 2,952 |
| Inquiries: a known caller's lookup, deals and top 3 matches | 38.3 ms | 126.2 ms | 178.3 ms | 3 |
| Today (Mine): week strip, Overdue and Due today, At risk, rules | 2.2 ms | 3.3 ms | 3.3 ms | 1,150 |

Well inside the 300 ms / 1 s budgets. These are database times only: PostgREST and rendering
come on top. The largest transfer is the desk figures' ~3,000 rows, read in pages of 1,000 (three
round trips), and Exceptions' ~1,400 rows before the view counts them; neither was timed over
HTTP at this volume. No miss to raise.

## Open questions

None blocking. Two things for the founder to see at the checkpoints:

- The rule engine moves ahead of snooze and tiles (dependency), but the settings screen stays last
  and can still be cut alone.
- Two migrations instead of the spec's one, as in `data-history`.
