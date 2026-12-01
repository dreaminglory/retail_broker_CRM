# Implementation Plan: property-deals

> **Spec:** `spec/property-deals.md` (approved 2026-11-30) · **Checklist:** `tasks/todo.md`
> **Status:** Approved (founder, 2026-11-30). Branch: `feat/property-deals`, cut from
> `main` at `4541f01` (the approved spec).

## Overview

Seventeen tasks in five phases. Each phase is one of the spec's cut-order items, and each task
is a vertical slice: its migration (if any), domain code, Server Action, UI, keys in both
locales and tests. The build can stop after any task without leaving a half-built layer. The
order follows the spec's cut order. Viewings come first because they carry the riskiest change
(a second write path into `tasks`, next to the `next_action_at` trigger and L13), so a wrong turn
shows up early.

| Phase | Tasks | Spec item | Opus tasks |
|---|---|---|---|
| 1 Viewings | 1–6 | viewing records, completion, migration of viewing tasks | 2, 4, 5 |
| 2 Offers | 7–10 | offers, counter-offers, deposit step | 7, 10 |
| 3 Mandates | 11–12 | mandates and the expiry reminder | 11 |
| 4 Rules, lists, chip | 13–15 | two exception rules, two built-in lists, "На оглед" | 13, 14 |
| 5 Close | 16–17 | E2E, docs, scale check | — |

**Opus tasks** (`model-per-phase`): migrations, RLS, SQL functions with business rules, atomic
RPCs. The others are routine and fit Sonnet if every step is spelled out as it is here.

## Answers to the spec's open questions (for the plan)

1. **Viewing↔task sync.** The viewing is the master record, and `viewings.task_id` points to its
   task (unique, composite FK). Deleting the task also deletes the viewing (`ON DELETE CASCADE`);
   only owners and managers can hard-delete a task (T2), and so the history goes only when theirs
   would. Writes go through RPCs, which update both rows in one transaction:
   - `schedule_viewing` inserts the viewing, its attendees and its `viewing` task, and creates
     the candidate link if it is missing.
   - `complete_viewing` sets the viewing's status first, then completes the task.
   - `cancel_viewing` cancels both.

   The existing task screens (reschedule, reassign, cancel on Today and the deal) keep working
   through one `AFTER UPDATE` trigger on `tasks`, `sync_viewing_from_task`:
   - A changed `due_at` or `assigned_to` is copied to the viewing.
   - `cancelled` cancels the viewing.
   - A plain `completed` on a task whose viewing is still `scheduled` is refused with
     `errors.viewing.complete_through_viewing`.

   Every write is guarded with `IS DISTINCT FROM` so it doesn't recurse. There is no trigger the
   other way: the viewing RPCs write the task themselves.
2. **Retiring `mark_property_viewed` for tasks.** We keep it, with a guard: it returns early when
   the task has a viewing, and the new `trg_viewing_marks_viewed` on `viewings` does L13
   instead. After Task 5's data migration every viewing task that has a property has a viewing,
   and the UI creates no others. Even so, L16 isn't a `CHECK`, so a direct writer could still
   add one, and the guarded trigger keeps L13 true for that writer. Dropping it saves nothing.

## Architecture decisions

- **AD-073** (viewings are records with one task; the sync above; `no_show` doesn't mark
  viewed; migrated rows allow `interest` NULL), **AD-074** (offers on the candidate link, one
  `pending` per link, a counter-offer is a row with `parent_id`, the first offer moves the link to
  `offered` and an accepted one to `selected`, deposit fields on an accepted sale offer, the
  deposit reserves the listing, expiry is computed on read) and **AD-075** (mandates on listings,
  one open per listing, renewal is a new row, the closing listing ends its mandate, the reminder
  task with `tasks.mandate_id`, the rule for exclusive mandates only) are written in Task 1,
  before any migration.
- **One migration per slice**, dated the day it is written (`2026120X00000N_*.sql`). pgTAP gets
  one file per area: `111-viewings.sql`, `112-offers.sql`, `113-mandates.sql`. Task 13 adds the
  rule cases to `110-work-views.sql`, and Task 14 adds the list cases to the smart-list file.
- **Atomic writes are `SECURITY INVOKER` RPCs** (AD-050, AD-068 pattern), so RLS still applies:
  `schedule_viewing`, `complete_viewing`, `cancel_viewing`, `make_offer` (a first offer or a
  counter), `decide_offer` (accept, reject, withdraw), `record_deposit`, `save_mandate` (new or
  renewal) and `end_mandate`. Each one checks the agency and returns i18n keys (AGENTS.md: RPCs
  don't see the locale).
- **Task outcomes written by RPCs are i18n keys**, following `phoneLoop.cancelledByDismiss`:
  `viewings.outcome.done`, `viewings.outcome.noShow`, `viewings.outcome.cancelled`,
  `mandates.outcome.reminderCancelled`. `translateOutcome` already maps keys; the viewing's own
  feedback shows on the timeline from the viewing audit row, not from the task.
- **Completion and the follow-up task.** `complete_viewing` covers the viewing, its task and
  the link in one transaction. The follow-up task is created afterwards by the existing
  `TaskService.create` from the same action, and it stays soft and optional (AD-014), as
  `completeWithNext` does today. If creating it fails, the action still returns success with a
  warning toast, and the viewing stays done.
- **Audit.** `audit_log.entity_type` gains `viewing`, `offer` and `mandate`. There is one
  `SECURITY DEFINER` audit trigger per table, and each row's `metadata` carries
  `opportunity_id` and `property_id`, so both timelines pick it up through the existing
  `metadata.property_id` path (the same as `property_link`). The task's own completion is not
  shown a second time: the timeline hides a `viewing` task's completion row when the task has a
  viewing.
- **The built-in lists are deal lists.** Smart lists hold opportunities or inquiries (S2), so
  "Огледи без обратна връзка" is the deals with a viewing whose time is past and which is still
  `scheduled`, and "Оферти чакащи отговор" is the deals with a `pending` offer. They add two
  filter keys, `viewing_feedback_due` and `offer_pending`, to `OpportunityListFilter` and to
  `smart_list_opportunities_at`. No new entity.
- **Offer amounts stay in EUR** (AD-037), with the same `numeric(12,2)` and `> 0` checks as
  `listings.price`.
- **No new client data fetching.** Pages stay Server Components. The dialogs post Server Actions
  and call `revalidatePath` for the deal, the property and `/today`.

## Dependency graph

```
Task 1 ADs + branch
 └── Task 2 viewings schema + schedule_viewing + sync trigger + seed
       ├── Task 3 schedule dialog (property page, deal Имоти tab, match row)
       ├── Task 4 complete_viewing + dialog + follow-up
       │     └── Task 5 data migration of viewing tasks + guarded mark_property_viewed
       └── Task 6 viewings on deal and property + timeline
             └── Task 7 offers schema + make_offer / decide_offer + seed
                   ├── Task 8 offer chain on the buyer deal
                   ├── Task 9 offers on property, seller deal, chips, timeline
                   └── Task 10 deposit step + record_deposit
Task 2 ── Task 11 mandates schema + reminder trigger + seed ── Task 12 Договор section + chip
Tasks 4, 10, 11 ── Task 13 two exception rules
Tasks 4, 7 ── Task 14 two built-in lists
Task 2 ── Task 15 "На оглед" chip
Tasks 3–15 ── Task 16 E2E ── Task 17 docs close-out, scale check
```

Phase 3 (Tasks 11–12) depends only on Task 2's audit entity-type change, so it could run in a
second worktree in parallel with Phase 2. Both add migrations, though, so their timestamps must
not collide: Phase 3 uses the `…000010+` sequence numbers. Sequential is the default.

## Checkpoints

- **After Phase 1 (Task 6):** `/review`, then the founder schedules and completes a viewing on
  a phone at 390 px and reads it back on the property page.
- **After Phase 2 (Task 10):** `/review`, then the founder walks through an offer chain with a
  deposit.
- **After Phase 4 (Task 15):** `/review` covering Phases 3 and 4.
- **After Task 17:** `/review` of the whole branch before merging. Then `/ship` before the
  migrations go to prod.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The sync trigger and `sync_opportunity_next_action` fire on the same task update and loop or double-write | High | `IS DISTINCT FROM` guards; pgTAP reschedules a viewing task and checks one audit row per change and the right `next_action_at` |
| A plain task completion bypasses the viewing (old dialog, post-call flow, bulk tools) | High | The trigger refuses it (answer 1); Task 4 routes every UI entry for a viewing task to the viewing dialog; pgTAP covers the refusal |
| Data migration mislabels legacy tasks | Med | One `INSERT … SELECT` with a pgTAP check per status, run against the seed with tasks in each state; `migrated = true` marks them |
| `accepted → selected` conflicts with an existing `selected` link (L7) | Med | `decide_offer` checks under a row lock on the deal and refuses with `errors.offer.other_selected`; AC-5 in pgTAP |
| Reminder due dates around the DST change | Low | Computed in SQL with `AT TIME ZONE agencies.timezone`; one pgTAP case and one Vitest case in Europe/Sofia |
| The deal page grows past the FR-LST-08 budget with viewings and offers per link | Med | One query each for viewings and offers per deal (`IN` the link ids); Task 17 checks it on the scale seed |
| Two new rules widen `getDashboardData` | Low | Each rule is one indexed query, skipped when off; checked in Task 17 |

## Scale check (Task 17, FR-LST-08)

`scripts/property-deals/scale.sql` (2026-12-01, local stack) uses the work-views volume (2,000
properties with listings, 2,000 buyer/tenant deals with requirements, 5,000 inquiries, tasks) in a
scratch agency. Through the module's RPCs it adds 2,040 viewings, 1,040 offers (142 with a
deposit) and 1,000 mandates, plus one busy property that 41 deals view and make offers on. It is
rolled back. It times the queries each screen makes, as the scratch manager with RLS on, 20 runs.

| Screen | median | p95 | max | rows |
|---|---|---|---|---|
| Deal page: viewings (with attendees) and offers | 0.3 ms | 0.5 ms | 1.0 ms | 2 |
| Property page (busy): viewings, offers with deals, mandates | 0.5 ms | 1.4 ms | 2.1 ms | 83 |
| Exceptions: the two new sections | 1.5 ms | 1.6 ms | 1.8 ms | 178 |
| Exceptions: every section | 5.8 ms | 6.8 ms | 6.9 ms | 2,010 |
| `/lists` page: Огледи без обратна връзка | 76.9 ms | 78.4 ms | 80.2 ms | 20 |
| `/lists` page: Оферти чакащи отговор | 86.7 ms | 92.2 ms | 94.6 ms | 20 |
| `/lists` overview: counts of the 2 new lists | 162.9 ms | 170.2 ms | 177.5 ms | 2 |
| `/lists` overview: counts of 10 lists, `new-matches` left out | 274.3 ms | 285.4 ms | 295.3 ms | 10 |
| `/lists` overview: counts of all 11 lists | 1,140 ms | 1,157 ms | 1,161 ms | 11 |
| Layout: the "На оглед" chip (every dashboard page) | 0.1 ms | 0.3 ms | 0.3 ms | 23 |

The deal page, property page, Exceptions and both new list pages are well inside 300 ms. The full
overview is over 1 s only because of `new-matches`: every scratch deal belongs to the one manager,
so Mine equals Agency, which is AD-062's accepted exception (~1.1–1.4 s). Without it, the counts
take 285 ms at p95. The two new lists add about 165 ms to the overview, each one aggregate over
the agency's viewings or offers. These are database times only: PostgREST and rendering come on
top. No new miss to raise.

## Open questions

None blocking. Write the two founder-visible defaults into AD-073 and AD-075 so they can be
changed later: the follow-up task at the next agency day 10:00, and the reminder 14 days before
expiry at 10:00.
