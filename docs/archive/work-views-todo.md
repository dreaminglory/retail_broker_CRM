# Tasks: work-views

> **Plan:** `tasks/plan.md` · **Spec:** `spec/work-views.md`
> Every task also clears the Definition of Done in `AGENTS.md`. Tick a task only after that.
> Touching `supabase/`: load `supabase-patterns` and `crm-domain-model` first; `npx supabase db
> reset` then `npm run test:db`; `docs/domain-model.md` in the same commit.
> UI tasks: match `docs/design/screens/{today,inquiries,exceptions,settings-rules}.png`; check `bg`
> and `en` at 1280 and 390 px.

## Phase 1: Inquiry desk

## Task 1: Decisions AD-069…071 and the seed additions
**Description:** Write AD-069 (work views computed on read; the four KPI definitions with imports
left out and NULL `contacted_at` excluded; caller matches from one known contact only, founder
decision 1; median, decision 3), AD-070 (`exception_rules`, defaults in `rules.ts`, missing row =
default, `owner_deactivated` always on, 15-minute default, decision 2) and AD-071
(`exception_snoozes`, append-only with `ended_at`, deal rules only, never critical, ≤ 31 days,
Exceptions only) in `docs/decisions-log.md`. Seed per agency: a buyer contact with a requirement
whose phone is also the caller phone of a `new` inquiry; inquiries over the last 30 days with
`contacted_at` set at varied delays, one imported (`import_job_id`); pending tasks for the broker
on each of the next 7 days covering `call`, `viewing`, `follow_up` and `meeting`; one active deal
with no next action and `updated_at` 10 days ago.

**Acceptance criteria:**
- [x] AD-069, AD-070 and AD-071 are in the log, citing the spec and the plan's three answers
- [x] `npx supabase db reset` loads the new seed; the existing pgTAP, service and E2E suites still pass
- [x] The broker's Today shows tasks on several of the next 7 days (Upcoming section, before Task 5)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db`, `npm run test:services`, `npm run test:e2e`

**Dependencies:** None
**Files likely touched:** `docs/decisions-log.md`, `supabase/seed.sql`
**Estimated scope:** S

## Task 2: Matching properties in the inquiry panel (FR-INQ-20)
**Description:** `findCallerContact` (plan answer 2) and `InquiryService.findCallerMatches(inquiry,
agencyId, locale)`: the inquiry's `contact_id` if set (or the converted deal for a `converted`
inquiry), else the one active contact by exact phone/email; their `active`/`nurture` buyer or
tenant deals with a requirement, newest first, max 2; top 3 matches each via
`MatchingService.forOpportunity`. `inquiries/page.tsx` loads them for the selected inquiry only.
New `components/domain/inquiries/caller-matches.tsx` in `inquiry-panel.tsx` below the message,
above History: "Подходящи имоти · N", grouped by deal when two, rows with code, settlement and
area, type, m², price, the price-vs-budget note and the score pill, linking to the property;
"Всички" to the deal's matches. Hidden when there is nothing (rule 2); none for a dismissed one.

**Acceptance criteria:**
- [x] The seeded inquiry from the known buyer shows the same top properties, in the same order, as the deal's "Подходящи имоти" (AC-1)
- [x] Unknown caller, a phone on two contacts, a contact with no open requirement deal, and a dismissed inquiry show no section
- [x] No Beta property appears for an Alpha inquiry (service suite)

**Verification:**
- [x] `npx vitest run src/domain/inquiries` (pure: contact resolution outcomes, price-vs-budget note)
- [x] `npm run test:services` (`findCallerMatches` agency filter, 0/1/2 contacts)
- [x] Browser: `/inquiries?id=<seeded>` in `bg` and `en`, 1280 and 390 px, against `inquiries.png`

**Dependencies:** Task 1
**Files likely touched:** `src/domain/inquiries/caller-contact.ts` (+ test), `src/domain/inquiries/service.ts`, `src/app/(dashboard)/inquiries/page.tsx`, `inquiries-page-client.tsx`, `src/components/domain/inquiries/{caller-matches,inquiry-panel}.tsx`, `messages/*.json`
**Estimated scope:** M

## Task 3: Inquiry KPI tiles (FR-INQ-18, FR-INQ-19)
**Description:** `src/domain/exceptions/rules.ts` with the five rules' defaults, units and ranges
and `resolveRules(rows)` (no table yet: called with `[]`). `InquiryService.getDeskKpis(agencyId,
timezone, now)`: new today (+ still `new`), median reply over 30 agency days (non-null
`contacted_at`, no imports), waiting > 1 h (+ longest waiter and source), conversion over 30 days;
the maths in a pure `deskKpis(rows, now, timezone)`. New `components/domain/inquiries/desk-kpis.tsx`
above the list and panel, 2×2 at 390 px; "Waiting" tile red above 0; the target and the page
subtitle from the `unassigned_inquiry` threshold. Duration format per rule 6 via `useFormatter`.

**Acceptance criteria:**
- [x] With the seed, the four numbers equal a hand computation in the test, imports left out, NULL `contacted_at` not in the median (AC-2)
- [x] Empty data shows "—" with the "no replies measured yet" line; tiles don't follow the list's status filter
- [x] Median for odd and even counts; minutes / hours-and-minutes / days formatting

**Verification:**
- [x] `npx vitest run src/domain/inquiries src/domain/exceptions/rules.test.ts`
- [x] `npm run test:services` (`getDeskKpis` agency filter)
- [x] Browser: `/inquiries` in `bg` and `en`, 1280 and 390 px, against `inquiries.png`

**Dependencies:** Task 1
**Files likely touched:** `src/domain/exceptions/rules.ts` (+ test), `src/domain/inquiries/{desk-kpis,service}.ts` (+ test), `src/app/(dashboard)/inquiries/{page,inquiries-page-client}.tsx`, `src/components/domain/inquiries/desk-kpis.tsx`, `messages/*.json`
**Estimated scope:** M

## Checkpoint: inquiry desk
- [ ] AC-1, AC-2 (target at its 15-minute default)
- [ ] typecheck, lint, test, test:services green
- [ ] `/review`; founder look before Phase 2

## Phase 2: Today

## Task 4: Task-type tabs and the summary line (FR-TOD-07)
**Description:** `components/domain/today/task-type-tabs.tsx`: Всички · Обаждания · Огледи ·
Последващи with counts over the tasks on screen (Закъсняло + Днес); `?type=` filters the task
cards only; 0-count tabs disabled; scrollable row at 390 px. Summary line parts changed to rule 8
(tasks · late · viewings · deals without next step, zeros left out). Counting and filtering in a
pure `countByType` / `filterByType`.

**Acceptance criteria:**
- [x] With 2 calls and 1 viewing on screen, Обаждания shows 2 and filters to them; Без следваща стъпка and the inquiries don't change (AC-4)
- [x] `meeting`, `email`, `other` appear under Всички only; an unknown `?type` falls back to Всички
- [x] Summary line reads as in `today.png`, BG and EN plurals

**Verification:**
- [x] `npx vitest run src/app/(dashboard)/today src/components/domain/today`
- [x] Browser: `/today` and `/today?type=call` in `bg` and `en`, 1280 and 390 px; Agency scope too

**Dependencies:** Task 1
**Files likely touched:** `src/components/domain/today/task-type-tabs.tsx` (+ test), `src/app/(dashboard)/today/{page,today-page-client}.tsx`, `messages/*.json`
**Estimated scope:** S

## Task 5: Week strip (FR-TOD-06)
**Description:** `TaskService.listWeek(agencyId, from, assignedTo)` (plan answer 3) and a pure
`bucketByAgencyDay(dueAts, timezone, from)` in `agency-day.ts`. `today-data.ts` reads `?day=`
(valid, today or later, else today) and, for a future day, loads that day's pending tasks with
`findPendingDue`. `components/domain/today/week-strip.tsx`: 7 days, weekday + date, up to three
dots then a number, today marked, arrows by 7 days (never before this week), links to `?day=`;
the selected future day replaces the Днес card with "<Weekday>, <date>"; Закъсняло and Без
следваща стъпка stay. Scrolls sideways at 390 px with today first. Type tabs (Task 4) count the
selected day.

**Acceptance criteria:**
- [x] Seeded tasks today, tomorrow and in 5 days show as dots; day +5 shows its task and keeps Закъсняло (AC-3)
- [x] A past or malformed `?day=` falls back to today; Mine/Agency scope applies to the dots
- [x] Bucketing is right across both DST changes in Europe/Sofia

**Verification:**
- [x] `npx vitest run src/lib/time src/components/domain/today`
- [x] `npm run test:services` (`listWeek` mine vs agency, agency filter)
- [x] Browser: `/today`, then a day ahead, in `bg` and `en`, 1280 and 390 px, against `today.png`

**Dependencies:** Task 4
**Files likely touched:** `src/lib/time/agency-day.ts` (+ test), `src/domain/tasks/{service,repository}.ts`, `src/app/(dashboard)/today/{today-data,page,today-page-client}.tsx`, `src/components/domain/today/week-strip.tsx`, `messages/*.json`
**Estimated scope:** M

## Task 6: "Най-важно сега" card (FR-TOD-08)
**Description:** Pure `pickMostImportant({ newInquiries, overdue, dueToday, dealTemperature,
thresholdMinutes, now })` in `src/domain/tasks/most-important.ts` per rule 7 (inquiry waiting
over the `unassigned_inquiry` threshold → most overdue task → next task today → null; ties: hot
deal, earliest time, id). Deal temperatures for the candidate tasks in one query. 
`components/domain/today/most-important-card.tsx` above Закъсняло: label, title, context line, the
task's own row action (call → phone-loop links and the inline prompt; inquiry → open it; others →
open the task). Hidden in Agency scope and when null; hidden on a future selected day.

**Acceptance criteria:**
- [x] Removing each in turn picks: waiting inquiry, most overdue task, next task today, no card (AC-5)
- [x] Ties follow rule 7; an inquiry under the threshold is not picked
- [x] Calling from the card opens the same post-call prompt and logs the same call as the row (browser: the prompt opens under the task's row; saving logs the call, completes the task and the card clears)

**Verification:**
- [x] `npx vitest run src/domain/tasks/most-important.test.ts`
- [x] Browser: `/today` as broker in `bg` and `en`, 1280 and 390 px, against `today.png`; complete the card's item and see the next one

**Dependencies:** Tasks 3 (threshold), 5
**Files likely touched:** `src/domain/tasks/most-important.ts` (+ test), `src/app/(dashboard)/today/{today-data,today-page-client}.tsx`, `src/components/domain/today/most-important-card.tsx`, `messages/*.json`
**Estimated scope:** M

## Checkpoint: Today
- [ ] AC-3…AC-5; FR-TOD-05 windows, the scope switch and the inline post-call prompt unchanged
- [x] typecheck, lint, test, test:services green
- [ ] `/review`

## Phase 3: Rule engine

## Task 7: `exception_rules` and rules driving Exceptions (FR-MGR-07, data side)
**Description:** Migration `20261129000004_exception_rules.sql`: the table per the spec (PK
`(agency_id, rule_key)`, `CHECK`s on keys, per-key threshold ranges, severity, `enabled` true for
`owner_deactivated`), RLS `FORCE`, `SELECT` for members, `INSERT`/`UPDATE` for owner/manager, no
`DELETE`, grants to `authenticated` only. `ExceptionRulesRepository.findAll(agencyId)`;
`getDashboardData` takes resolved rules (plan answer 1). New pure `buildExceptionsView` in
`src/domain/exceptions/view.ts`: drops disabled sections, orders by severity, sets each card's
pill, tone and rule line ("Правило: непоето над 15 мин") with "Промени правилото" →
`/settings/rules#<key>`. The inquiry tiles (Task 3) now read saved rules. pgTAP
`110-work-views.sql` section 1.

**Acceptance criteria:**
- [x] With no rows, Exceptions matches the old sections except unassigned inquiries under 15 min (service test on the seed)
- [x] A saved row (via SQL in tests) for `deal_stale` = 3 moves a 4-day-old deal from At risk to Stale; `deal_no_next_action` off hides that section; `unassigned_inquiry` = 60 hides a 20-minute-old inquiry (AC-6, data side)
- [x] RLS: member reads, owner/manager write, broker and Beta refused, `anon` refused; `owner_deactivated` can't be disabled (pgTAP, AC-7)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (110 section 1)
- [x] `npx vitest run src/domain/exceptions`; `npm run test:services`
- [x] Browser: `/exceptions` in `bg` and `en` shows severity pills and rule lines, against `exceptions.png`

**Dependencies:** Task 3
**Files likely touched:** new migration, `supabase/tests/database/110-work-views.sql`, `src/domain/exceptions/{rules,repository,view,rules-repository}.ts` (+ tests), `src/app/(dashboard)/exceptions/{actions,exceptions-page-client}.tsx`, `messages/*.json`, `docs/domain-model.md`
**Estimated scope:** M

## Checkpoint: rule engine
- [x] Exceptions unchanged for an agency with no saved rules, except the 15-minute inquiry rule
- [x] typecheck, lint, test, test:db, test:services green (two full service runs each had one 5 s timeout in an import/matching suite, a different test each time; each passes alone)

## Phase 4: Snooze

## Task 8: Snooze RPC, service and actions (FR-MGR-08)
**Description:** Migration `20261129000005_exception_snoozes.sql`: the table per the spec
(composite FK to `opportunities` with `CASCADE`, `CHECK`s on rule key, window and reason), RLS
`SELECT` owner/manager, no direct writes; RPCs `snooze_exception(p_opportunity_id, p_rule_key,
p_until, p_reason)` (role, agency, deal rule, not critical: the saved severity or the
`attention` default, ends any open snooze, inserts) and `end_exception_snooze(p_id)`, `SECURITY
INVOKER` per `supabase-patterns`. `ExceptionSnoozeService` (active snoozes for an agency at `now`),
Zod `snoozeSchema` (date ≤ 31 days, reason ≤ 200), `snoozeUntil(date, timezone)` = agency
midnight of the chosen date. Actions `snoozeExceptionAction`, `endSnoozeAction` with
`requireRole(ctx, CONFIG_ROLES)`. `buildExceptionsView` splits snoozed deal items out.

**Acceptance criteria:**
- [x] RPC refuses a broker, a Beta deal, a date past 31 days or in the past, a non-deal rule, a rule saved as critical; a second snooze ends the first; delete cascades (pgTAP, AC-10)
- [x] With a fixed `now` past `snoozed_until`, the item is back; `end_exception_snooze` brings it back at once (Vitest + service)
- [x] Today's at-risk list, the deal list and the digest don't read snoozes (test asserts the same rows with and without a snooze)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (110 section 2)
- [x] `npx vitest run src/domain/exceptions` (TS default severity of both deal rules is `attention`); `npm run test:services`

**Dependencies:** Task 7
**Files likely touched:** new migration, `110-work-views.sql`, `src/domain/exceptions/{snooze-service,validation,view}.ts` (+ tests), `src/app/(dashboard)/exceptions/actions.ts` (+ test), `docs/domain-model.md`
**Estimated scope:** M

## Task 9: Snooze dialog and the "Отложени" list
**Description:** `components/domain/exceptions/snooze-dialog.tsx`: the clock button on deal rows
(hidden on critical cards and non-deal rows), "Отложи до" with Утре · След 3 дни · Следващия
понеделник · a date (max 31 days), optional reason, toast on save. Each deal section gets a
collapsed "Отложени (N)" list at its foot: deal, who, until when, reason, "Върни сега".

**Acceptance criteria:**
- [x] Snoozing a stale deal moves it to Отложени with my name, date and reason; it is still on the owner's Today (AC-9, UI)
- [x] "Върни сега" returns it; errors show as a toast
- [x] No clock on critical cards, inquiry, task or owner-deactivated rows

**Verification:**
- [x] `npx vitest run src/components/domain/exceptions`
- [x] Browser: snooze and return as manager in `bg` and `en`, 1280 and 390 px; then the broker's Today

**Dependencies:** Task 8
**Files likely touched:** `src/components/domain/exceptions/snooze-dialog.tsx` (+ test), `src/app/(dashboard)/exceptions/exceptions-page-client.tsx`, `messages/*.json`
**Estimated scope:** S

## Checkpoint: snooze
- [x] AC-9, AC-10; a snoozed deal is still on its owner's Today
- [x] typecheck, lint, test, test:db, test:services green (the last full service run all green; earlier runs had one load timeout each in a matching suite, passing alone)
- [x] `/review` (Phases 3–4: ready; fixed the October DST window, added direct-write pgTAP cases, a message for clashing snoozes)

## Phase 5: Exceptions view and settings

## Task 10: KPI tiles, filter chips and "Само моите" (FR-MGR-04, FR-MGR-05)
**Description:** `buildExceptionsView` adds the tiles (Критични, Отворени "по N правила",
Отложени "до най-късно …", Най-старо with its item), the chip counts by kind (deal, inquiry,
task, property; owner-deactivated rows by their kind; Workload not counted) and the filters
`kind`, `mine` (rule 15). `components/domain/exceptions/{kpi-tiles,filter-chips}.tsx`; the
"Само моите" checkbox as a link; `?kind=` and `?mine=1` read in `page.tsx`. Tiles follow
"Само моите".

**Acceptance criteria:**
- [x] Всички equals the sum of the chips; zero chips hidden except Всички (AC-8)
- [x] "Само моите" as a manager who owns one stale deal shows 1 and no unassigned inquiries
- [x] Tile numbers match a hand count on the seed, snoozed items in Отложени only

**Verification:**
- [x] `npx vitest run src/domain/exceptions/view.test.ts src/components/domain/exceptions`
- [x] Browser: `/exceptions`, `?kind=deal`, `?mine=1` in `bg` and `en`, 1280 and 390 px, against `exceptions.png`

**Dependencies:** Tasks 7, 8
**Files likely touched:** `src/domain/exceptions/view.ts` (+ test), `src/app/(dashboard)/exceptions/{page,exceptions-page-client}.tsx`, `src/components/domain/exceptions/{kpi-tiles,filter-chips}.tsx`, `messages/*.json`
**Estimated scope:** M

## Task 11: By-broker panel and "Как работи" (FR-MGR-06)
**Description:** `buildExceptionsView` adds per-member counts (most first, none left out, "Без
отговорник" last, deactivated members labelled) and the `broker` filter.
`components/domain/exceptions/by-broker-panel.tsx` in the right column (below the sections at 390
px), rows link to `?broker=<id>`, again to clear; a short "Как работи" note (thresholds, severity,
snooze) under it.

**Acceptance criteria:**
- [x] Selecting a broker shows exactly their count of items (AC-8)
- [x] "Без отговорник" counts unassigned inquiries and deals with no owner; the panel follows "Само моите"
- [x] An unknown `?broker` shows all

**Verification:**
- [x] `npx vitest run src/domain/exceptions/view.test.ts`
- [x] Browser: `/exceptions?broker=<id>` in `bg` and `en`, 1280 and 390 px

**Dependencies:** Task 10
**Files likely touched:** `src/domain/exceptions/view.ts` (+ test), `src/components/domain/exceptions/by-broker-panel.tsx`, `exceptions-page-client.tsx`, `messages/*.json`
**Estimated scope:** S

## Task 12: Rule settings screen (FR-MGR-07)
**Description:** Replace `rules-preview.tsx` with `settings/rules/rules-form.tsx` (rule 19): one
row per rule with `id=<rule_key>`, switch, name and description, threshold input with unit or
"Веднага" at 0, severity select; "Owner deactivated" switch on and disabled, "Винаги включено";
Запази промените / Откажи; foot "Последна промяна: <name> · <time>". Zod
`exceptionRulesSchema` (per-key ranges); `saveExceptionRulesAction` upserts the five rows with
`requireRole(ctx, CONFIG_ROLES)`, revalidates `/exceptions`, `/inquiries` and `/settings/rules`.
Remove the Скоро flag from the nav entry and the sample `SettingsRules.items.*` keys; update
`settings-placeholders.test.tsx` and `e2e/reports-placeholder.spec.ts` (portals stays).

**Acceptance criteria:**
- [x] As manager, saving "Stale deal" = 3 and "Deal without next step" off changes Exceptions as in AC-6; the inquiry target follows `unassigned_inquiry` (AC-2 second half)
- [x] A broker is redirected to `/settings`; the action refuses a broker and out-of-range values (AC-7)
- [x] The nav shows no Скоро on Правила; the last change shows name and time

**Verification:**
- [x] `npx vitest run src/domain/exceptions src/app/(dashboard)/settings`
- [x] `npm run test:services` (action role and validation)
- [x] Browser: `/settings/rules` in `bg` and `en`, 1280 and 390 px, against `settings-rules.png`

**Dependencies:** Task 7
**Files likely touched:** `src/app/(dashboard)/settings/rules/{page,rules-form,actions}.tsx|ts` (+ test), `rules-preview.tsx` (deleted), `settings-sidebar.tsx`, `settings-placeholders.test.tsx`, `e2e/reports-placeholder.spec.ts`, `src/domain/exceptions/validation.ts`, `messages/*.json`
**Estimated scope:** M

## Checkpoint: Exceptions
- [x] AC-6…AC-8
- [x] typecheck, lint, test, test:services green; test:db green except 094's "due later today" seed task, which had passed its time by 23:58 (seed loaded earlier that day; no `supabase/` change in Phase 5)
- [x] `/review` (Phases 5–6: two Required and two Optional fixes in `f93549b`; nits left: unused `data` in the action result, missing `errors.validation` key, `kind` re-check in the action)

## Phase 6: Close

## Task 13: E2E for the module
**Description:** `e2e/work-views.spec.ts`: as broker, pick tomorrow on the strip and the
Обаждания tab, see the Най-важно сега card; open the seeded known-buyer inquiry and see a match
and the tiles; as manager, set the stale threshold on `/settings/rules`, snooze a deal on
Exceptions, see it under Отложени and on the broker's Today, "Върни сега". BG and EN, 1280 and 390 px.

**Acceptance criteria:**
- [x] The spec passes in all four projects; the existing E2E suites stay green (164 passed)
- [x] The test restores any rule it changed (no cross-test leaks)

**Verification:**
- [x] `npm run test:e2e`

**Dependencies:** Tasks 2–12
**Files likely touched:** `e2e/work-views.spec.ts`, `e2e/fixtures.ts`
**Estimated scope:** S

## Task 14: Docs close-out, scale check and the final BG/EN sweep
**Description:** `docs/domain-model.md` §2 (both tables), §4 (Today aids, rules-driven Exceptions,
snoozes, inquiry figures), §5 (X1 rule settings, X2 snoozes), migration count; BRD rows
FR-TOD-06…08, FR-INQ-18…20, FR-MGR-04…08 (and FR-MGR-02's "7+ days" now configurable);
measure Today, Inquiries (with a selected known caller) and Exceptions on
`scripts/seed-volume.ts` against FR-LST-08 (AC-12) and note the numbers in the plan; final
sweep for hardcoded strings and both locales at both widths.

**Acceptance criteria:**
- [x] Domain model and BRD match what was built
- [x] AC-12 measured and written down (plan, "Scale check"); no miss
- [x] AC-11: no hardcoded strings (`npm run lint`, keys match in bg and en), all four screens checked in `bg` and `en` (browser and E2E)

**Verification:**
- [x] typecheck, lint, test, test:db, test:services, test:e2e all green in this session (test:db after a fresh `npx supabase db reset`)

**Dependencies:** Task 13
**Files likely touched:** `docs/domain-model.md`, `docs/BRD.md`, `tasks/plan.md`
**Estimated scope:** S

## Checkpoint: complete
- [x] AC-1…AC-12; full DoD
- [x] Close per `AGENTS.md` workflow step 6 (2026-11-30, at the founder's request; `/review` of Phases 1–2 and the founder look before Phase 2 not ticked)
