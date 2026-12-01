# Tasks: property-deals

> **Plan:** `tasks/plan.md` · **Spec:** `spec/property-deals.md`
> Every task also clears the Definition of Done in `AGENTS.md`; tick a task only after that.
> **Touching `supabase/`:** load `supabase-patterns` and `crm-domain-model` first, then run
> `npx supabase db reset` and `npm run test:db`, and update `docs/domain-model.md` in the same
> commit.
> **UI tasks:** match `docs/design/screens/{deal,property-detail,dialog-schedule-viewing,
> settings-rules,lists}.png`, and check `bg` and `en` at 1280 and 390 px.
> **(Opus)** marks the tasks to build on Opus (`model-per-phase`).

## Phase 1: Viewings

## Task 1: Decisions AD-073…075 and the branch
**Description:** Cut `feat/property-deals` from `main`. Write AD-073, AD-074 and AD-075 in
`docs/decisions-log.md` as the plan's "Architecture decisions" describe them, citing the spec's
founder decisions 1–4 and the plan's two answers. They include the two defaults: the follow-up
task at the next agency day 10:00, and the reminder 14 days before expiry at 10:00. Add the five
new terms to the `docs/domain-model.md` §7 glossary: оглед, оферта / насрещна оферта, капаро,
предварителен договор, ексклузивен / неексклузивен договор.

**Acceptance criteria:**
- [x] The three ADs are in the log, each citing the spec and naming the invariants it adds
- [x] The glossary has the five terms in BG and EN

**Verification:**
- [x] `npm run lint` (docs only; nothing else changes)

**Dependencies:** None
**Files likely touched:** `docs/decisions-log.md`, `docs/domain-model.md`
**Estimated scope:** XS

## Task 2: Viewings schema, `schedule_viewing` and the task sync (Opus)
**Description:**
- **Migration `*_viewings.sql`:**
  - `viewings`:
    - Columns: `agency_id`, `opportunity_id`, `property_id`, `task_id` (unique), `scheduled_at`,
      `duration_minutes`, `assigned_to`, `status`, `interest`, `feedback`, `cancel_reason`,
      `completed_at`, `migrated`, `created_by`, the timestamps.
    - Composite FKs to the deal, the property and the task (task `ON DELETE CASCADE`).
    - `CHECK`s: status and interest lists, `duration` 15–240, `feedback` ≤ 2,000, `interest`
      required when `done` unless `migrated`.
  - `viewing_attendees`: `contact_id` XOR `user_id`, with `role`.
  - `audit_log.entity_type` gains `viewing`, `offer` and `mandate`.
  - RLS `ENABLE` + `FORCE`: members of the agency read and write; owner and manager `DELETE`.
    Add both tables to `010-rls-catalog.sql`.
  - RPC `schedule_viewing(p_opportunity_id, p_property_id, p_scheduled_at, p_duration,
    p_assigned_to, p_attendees jsonb, p_title)`, `SECURITY INVOKER`:
    - Refuses a seller or landlord deal, an archived property, a property with no open listing
      fitting the deal type, and a non-member assignee (all i18n keys).
    - Inserts the candidate link if it is missing (`source = 'viewing'`).
    - Inserts the task (`viewing`, `due_at`, assignee, deal, property), the viewing, and the
      attendees. With no attendees given, the deal's primary contact is added as `client`.
  - Trigger `sync_viewing_from_task` (plan answer 1).
  - Audit trigger `audit_viewing_changes`: scheduled, rescheduled, reassigned, status change
    with feedback and interest; `metadata` holds the deal and the property.
- **`src/domain/viewings/`:** `types.ts`, `validation.ts` (Zod for scheduling) and
  `repository.ts` (reads by deal and by property, filtered by `agencyId`).
- **Seed:** per agency, viewings `scheduled` tomorrow, `done` with feedback, `no_show`,
  `cancelled`, and one in the past still `scheduled`, all created through the RPC.

**Acceptance criteria:**
- [x] Scheduling creates exactly one viewing, one task and (when missing) one candidate link; the deal's `next_action_at` equals the viewing time (AC-1)
- [x] Rescheduling or reassigning the task moves the viewing; cancelling the task cancels the viewing; a plain completion of a scheduled viewing's task is refused (AC-2)
- [x] A seller deal, an archived property and a property without a fitting open listing are refused with translated keys (AC-2)
- [x] A Beta member can't read or write Alpha viewings or attendees; a broker can't delete; `anon` sees nothing (AC-10, part)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (new `111-viewings.sql`, catalog)
- [x] `npx vitest run src/domain/viewings`

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/*_viewings.sql`, `supabase/tests/database/{111-viewings,010-rls-catalog}.sql`, `supabase/seed.sql`, `src/domain/viewings/{types,validation,repository}.ts` (+ `validation.test.ts`), `src/types/database.ts`
**Estimated scope:** L (one migration's worth; keep the UI out)

## Task 3: Schedule a viewing (FR-VIE-01)
**Description:**
- `ViewingService.schedule` (Zod → RPC) and `scheduleViewingAction` in
  `src/app/(dashboard)/opportunities/[id]/viewings/actions.ts` (`getAuthContext`,
  `ActionResult`, `toActionError`, `revalidatePath` for the deal, the property and `/today`).
- Rework `ScheduleViewingButton` to match `dialog-schedule-viewing.png`. Fields: the deal, title
  (default "Оглед #1042"), date and time (`DateTimePicker`), duration (45 by default), broker
  (`BrokerSelect`), and attendees (the deal's contacts preselected as clients, the property's open
  owner party as an option).
- The same dialog opens from the deal's Имоти tab, per candidate link, and from a matching row
  ("Насрочи оглед").
- In the task form and the completion dialog's next task, picking the type `viewing` with a
  property switches to this dialog. A `viewing` task without a property stays a plain task.

**Acceptance criteria:**
- [x] From the property page and from the deal, a broker schedules a viewing and sees it on their Today (AC-1)
- [x] The dialog matches the PNG in `bg` and `en` at 1280 and 390 px; no hardcoded strings (AC-12)
- [x] No UI path creates a `viewing` task with a property outside the RPC (grep for `task_type: "viewing"` writers)

**Verification:**
- [x] `npx vitest run src/domain/viewings src/components/domain/viewings`
- [x] `npm run test:services` (the service filters by agency; the action returns `ActionResult`)
- [x] Browser: schedule from `/properties/[id]` and the deal page, in both locales

**Dependencies:** Task 2
**Files likely touched:** `src/domain/viewings/service.ts` (+ `service.integration.test.ts`), `src/app/(dashboard)/opportunities/[id]/viewings/actions.ts`, `src/components/domain/viewings/schedule-viewing-dialog.tsx` (replaces `properties/schedule-viewing-button.tsx`), `src/components/domain/opportunities/property-links.tsx`, `src/components/domain/tasks/task-complete-dialog.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 4: Complete a viewing (FR-VIE-02, FR-VIE-03) (Opus)
**Description:**
- **RPC `complete_viewing(p_viewing_id, p_status, p_interest, p_feedback)`:**
  - `done` or `no_show`; a `done` needs `interest`.
  - Sets the viewing first, then completes the task with outcome `viewings.outcome.done` or
    `viewings.outcome.noShow`.
  - Refuses a viewing that isn't `scheduled`.
- **RPC `cancel_viewing(p_viewing_id, p_reason)`.**
- **Trigger `trg_viewing_marks_viewed` on `viewings`:** `done` sets the link
  `candidate → viewed` and never moves it backwards (L13 moves here).
- **`ViewingService.complete`, then `TaskService.create` for the optional follow-up.**
  "Обратна връзка след оглед", the next agency day 10:00, on the same deal and broker. Soft
  (plan, "Completion and the follow-up task").
- **`CompleteViewingDialog`:** done / no-show, interest chips (Силен / Среден / Слаб / Няма),
  feedback, and a prefilled follow-up the broker can untick or edit.
- **Route the viewing task here:** the completion button on a viewing task (`task-card.tsx`,
  Today, the deal's task list, the post-call flow's task list) opens `CompleteViewingDialog`
  when the task has a viewing.
- **`translateOutcome`:** add the new keys.

**Acceptance criteria:**
- [x] `done` with interest high and feedback sets the link `viewed`, completes the task and proposes the follow-up for the next day 10:00; `no_show` leaves the link `candidate` (AC-3)
- [x] An `offered` or `selected` link stays as it is after a `done` viewing (L13)
- [x] Every UI entry for completing a viewing task opens the viewing dialog; none can complete it plainly

**Verification:**
- [x] `npm run test:db` (`111-viewings.sql`: completion, refusal, L13 on viewings)
- [x] `npx vitest run src/domain/viewings src/components/domain/viewings src/components/domain/tasks` (follow-up date in Europe/Sofia across the DST change, `translateOutcome`)
- [x] Browser: complete from Today at 390 px in `bg`, and from the deal at 1280 in `en`

**Dependencies:** Task 2 (Task 3 for the UI entry points)
**Files likely touched:** `supabase/migrations/*_viewing_completion.sql`, `supabase/tests/database/111-viewings.sql`, `src/domain/viewings/service.ts`, `src/components/domain/viewings/complete-viewing-dialog.tsx`, `src/components/domain/tasks/{task-card,task-outcome}.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 5: Migrate the existing viewing tasks (FR-VIE-04) (Opus)
**Description:**
- **Migration `*_viewing_backfill.sql`:**
  - One `INSERT … SELECT` from `tasks` where `task_type = 'viewing'` and both `opportunity_id`
    and `property_id` are set, and no viewing exists for the task yet.
  - Status mapping: `pending → scheduled`, `completed → done` (`feedback` = the outcome, unless
    the outcome is an i18n key; `interest` NULL; `completed_at` from the task), and
    `cancelled → cancelled`.
  - The new rows get `migrated = true`, `assigned_to` and `scheduled_at` from the task, and
    duration 45.
  - Attendee: the deal's primary contact as `client`.
  - The insert is audited as `created` with `metadata.migrated = true`; the timeline hides
    those rows.
- **Guard `mark_property_viewed`:** it returns early when the task has a viewing (plan
  answer 2).

**Acceptance criteria:**
- [x] Every seeded viewing task with a property has exactly one viewing with the mapped status; those without a property are unchanged (AC-4)
- [x] Running the migration's insert a second time adds nothing
- [x] The timeline of a migrated deal shows no duplicate or "created" entry for the backfill

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (seed tasks in each state before the backfill; L13 still holds)
- [x] `npm run test:services` (`viewing.integration.test.ts` still passes, updated where it asserted the task path)

**Dependencies:** Task 4
**Files likely touched:** `supabase/migrations/*_viewing_backfill.sql`, `supabase/tests/database/111-viewings.sql`, `src/domain/tasks/viewing.integration.test.ts`, `src/domain/timeline/service.ts`
**Estimated scope:** S

## Task 6: Viewings on the deal and the property, in the history
**Description:**
- **Repository reads:** `ViewingRepository.listForDeal(dealId)` and `listForProperty(propertyId)`,
  one query each, with attendee names.
- **Deal page, Имоти tab:** each link shows its viewings (date, broker, status, interest chip,
  feedback quote) and "Насрочи оглед". The "Оглеждани имоти" panel chip shows "Оглед 20 ное"
  when the latest event is a viewing (`deal.png`).
- **Property page:** the "Купувачи" tab rows show the latest viewing chip; a "Огледи N"
  count goes in the overview.
- **Timeline:** `audit-event.ts` maps `viewing` rows (scheduled, rescheduled, done with the
  feedback quote, no-show, cancelled) on both timelines, and hides the `viewing` task's
  completion row when the task has a viewing.

**Acceptance criteria:**
- [x] A done viewing's quote shows once on the deal history and once on the property history (AC-3)
- [x] The Имоти tab and the property's Купувачи tab show the chips as in the PNGs, both locales, 1280 and 390 px
- [x] No N+1: one viewings query per page (service suite counts calls or checks the query shape)

**Verification:**
- [x] `npx vitest run src/domain/timeline src/components/domain/viewings`
- [x] `npm run test:services` (`timeline/property.integration.test.ts` extended)
- [x] Browser: deal and property pages against `deal.png`, `property-detail.png`

**Dependencies:** Task 4
**Files likely touched:** `src/domain/viewings/repository.ts`, `src/domain/timeline/{audit-event,service}.ts` (+ tests), `src/app/(dashboard)/opportunities/[id]/page.tsx`, `src/components/domain/opportunities/property-links.tsx`, `src/components/domain/properties/property-opportunities.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Checkpoint: Viewings
- [x] `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:db`, `npm run test:services`, `npm run test:e2e` pass
- [x] `/review` of Tasks 1–6 (founder confirmed 2026-12-01; fixes in `980736d`)
- [x] Founder: schedule and complete a viewing on a phone at 390 px, read it back on the property (founder checked the UI, 2026-12-01)

## Phase 2: Offers

## Task 7: Offers schema, `make_offer` and `decide_offer` (Opus)
**Description:**
- **Migration `*_offers.sql`, table `offers`:**
  - Columns as in spec §Offers; `listing_id` is a composite FK to an open listing at insert.
  - `CHECK`s: `amount > 0`, `side`, `status`, `conditions` ≤ 1,000, and the deposit fields only
    on `accepted` (added in Task 10; leave room for them).
  - Partial unique index: one `pending` offer per `(opportunity_id, property_id)`.
  - Read-only trigger: a decided offer's columns don't change; status moves only from
    `pending`.
  - RLS as for viewings, plus a catalog entry.
- **RPC `make_offer(p_opportunity_id, p_property_id, p_amount, p_valid_until, p_conditions,
  p_parent_id)`:**
  - The link must be a `candidate` on a buyer or tenant deal, the listing must fit the deal type
    and be open.
  - A counter needs a `pending` parent on the same link and the opposite side; it sets the parent
    to `countered`.
  - The first offer moves the link `candidate | viewed → offered`.
- **RPC `decide_offer(p_offer_id, p_decision)`:** `accepted`, `rejected` or `withdrawn`.
  `accepted` sets the link to `selected` under a lock on the deal, and refuses with
  `errors.offer.other_selected` when another link is already `selected`.
- **Audit trigger `audit_offer_changes`.**
- **`src/domain/offers/`:** types, Zod, repository.
- **Seed:** an offer chain with a counter on Alpha's buyer deal and #1042.

**Acceptance criteria:**
- [x] Offer → counter → accept behaves as AC-5: `countered` parent, second pending refused, link `offered` then `selected`
- [x] Accepting with another `selected` link on the deal is refused; a seller deal or a closed listing can't get an offer
- [x] A decided offer can't be edited (direct `UPDATE` refused); Beta isolation, broker can't delete, `anon` nothing (AC-10, part)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (new `112-offers.sql`, catalog)
- [x] `npx vitest run src/domain/offers`

**Dependencies:** Task 6
**Files likely touched:** `supabase/migrations/*_offers.sql`, `supabase/tests/database/{112-offers,010-rls-catalog}.sql`, `supabase/seed.sql`, `src/domain/offers/{types,validation,repository}.ts` (+ test), `src/types/database.ts`
**Estimated scope:** M

## Task 8: Make, counter and decide offers on the buyer deal (FR-OFF-01…03)
**Description:**
- **`OfferService` and actions** in `opportunities/[id]/offers/actions.ts`: `makeOffer`,
  `counterOffer` and `decideOffer`. Each revalidates the deal, the property and the subject
  seller deal.
- **The deal's Имоти tab,** per candidate link:
  - The offer chain, newest first: side, amount, the difference from the asking price, valid
    until (with "Изтекла" when past, computed on read), conditions, status.
  - Actions on the pending offer: Насрещна оферта, Приеми, Откажи, Оттегли.
  - "Нова оферта" when no offer is pending.
- **`OfferDialog`:** amount (the listing price as a hint), valid until (`DatePicker`),
  conditions.

**Acceptance criteria:**
- [x] A broker runs AC-5 end to end in the UI; error keys show as translated toasts
- [x] The "Изтекла" label follows `valid_until` with a fixed `now` (Vitest)
- [x] Both locales, 1280 and 390 px

**Verification:**
- [x] `npx vitest run src/domain/offers src/components/domain/offers` (chain view model: latest, expired, difference)
- [x] `npm run test:services` (`OfferService` agency filter)
- [x] Browser: the deal page against `deal.png`

**Dependencies:** Task 7
**Files likely touched:** `src/domain/offers/{service,chain}.ts` (+ tests), `src/app/(dashboard)/opportunities/[id]/offers/actions.ts`, `src/components/domain/offers/{offer-chain,offer-dialog}.tsx`, `src/components/domain/opportunities/property-links.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 9: Offers on the property, the seller deal and the history (FR-OFF-05)
**Description:**
- **Property page:** the Купувачи tab chip "Оферта € 228 000" for the latest pending or
  accepted offer, and an Оферти section, read-only, grouped by deal.
- **Seller or landlord deal:** the same read-only section, through the subject link.
- **Deal side panel:** the "Оферта" chip.
- **Timeline:** `audit-event.ts` maps `offer` rows (made, countered, accepted, rejected,
  withdrawn, with the amount) on the buyer deal, the property and the subject seller deal. The
  seller deal's timeline reads offer rows by `metadata.property_id` of its subject.

**Acceptance criteria:**
- [x] The offer chain shows read-only on the property and the seller deal, with the same amounts and statuses as the buyer deal
- [x] Each offer event shows once per timeline (buyer deal, property, seller deal)
- [x] Chips match `property-detail.png` and `deal.png`, both locales

**Verification:**
- [x] `npx vitest run src/domain/timeline`
- [x] `npm run test:services` (`timeline/property.integration.test.ts`, a seller-deal case)
- [x] Browser: property and seller deal pages

**Dependencies:** Task 8
**Files likely touched:** `src/domain/timeline/{audit-event,service}.ts`, `src/components/domain/offers/offers-readonly.tsx`, `src/components/domain/properties/property-opportunities.tsx`, `src/app/(dashboard)/properties/[id]/page.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 10: The deposit step (FR-OFF-04) (Opus)
**Description:**
- **Migration `*_offer_deposit.sql`:**
  - Columns `deposit_amount`, `deposit_paid_on` and `preliminary_contract_on` on `offers`.
  - `CHECK`: the deposit fields are set only on an `accepted` offer on a `sale` listing.
  - The read-only trigger allows these three columns on an accepted offer: members set each one
    once, and owners and managers may correct it.
- **RPC `record_deposit(p_offer_id, p_amount, p_paid_on, p_contract_on)`:** it sets the listing
  `reserved` when it is `active` (the existing listing audit records it).
- **UI:** "Капаро" on an accepted sale offer, with a `DepositDialog` holding the amount, the paid
  date and the contract date (which can be added later). The deal's path shows the Капаро step as
  done when paid, as in `deal.png`.

**Acceptance criteria:**
- [x] Recording a €5,000 deposit sets the listing `reserved`; a rent offer or a pending offer can't take one (AC-6, part)
- [x] A broker can't change a deposit field once set; a manager can
- [x] Both locales, 1280 and 390 px

**Verification:**
- [x] `npm run test:db` (`112-offers.sql`: deposit checks, reserve, the column guard per role)
- [x] `npx vitest run src/domain/offers`
- [x] Browser: the deposit on the deal page

**Dependencies:** Task 8
**Files likely touched:** `supabase/migrations/*_offer_deposit.sql`, `supabase/tests/database/112-offers.sql`, `src/domain/offers/{service,validation}.ts`, `src/components/domain/offers/deposit-dialog.tsx`, `src/components/domain/opportunities/stage-path.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Checkpoint: Offers
- [x] Full test suites pass (as in the Viewings checkpoint)
- [x] `/review` of Tasks 7–10 (founder confirmed 2026-12-01; fixes in `d69c940`…`f3f5535`, `42e41f9`)
- [x] Founder: an offer chain with a counter, acceptance and a deposit (founder checked the UI, 2026-12-01)

## Phase 3: Mandates

## Task 11: Mandates schema and the reminder task (Opus)
**Description:**
- **Migration `*_mandates.sql`, table `mandates`:**
  - Columns as in spec §Mandates; composite FKs to the listing and the `signed_with` contact.
  - `CHECK`s: `exclusive` needs `expires_on`; `expires_on > starts_on`; `notes` ≤ 500.
  - Partial unique index: one open mandate per listing (`ended_on IS NULL`).
  - `signed_with` must be an open party of the property (trigger).
- **Triggers:**
  - A listing that becomes `closed` or `withdrawn` ends its open mandate.
  - `tasks.mandate_id` (composite FK, `ON DELETE SET NULL`).
  - `mandate_reminder` keeps the reminder task in step with the mandate. On insert, or when
    `expires_on` changes, it creates or moves one pending `follow_up` task: "Подновяване на
    договор #code", for the property's `assigned_to`, due `expires_on − 14 days` at 10:00
    agency time (tomorrow 10:00 if that has passed), on the property's open subject deal if
    there is one. When the mandate ends, it cancels the pending reminder with
    `mandates.outcome.reminderCancelled`.
- **RPCs:** `save_mandate` (new, or a renewal that ends the current mandate and inserts a new
  one) and `end_mandate`.
- **Audit trigger `audit_mandate_changes`.**
- **`src/domain/mandates/`:** types, Zod, repository.
- **Seed:** an exclusive mandate expiring in 10 days, and a non-exclusive one.

**Acceptance criteria:**
- [x] AC-7 in pgTAP: the reminder is due 6 Feb 10:00 for 1 Sep–20 Feb; moving the expiry moves it; closing the listing ends the mandate and cancels the reminder
- [x] A second open mandate on a listing is refused; a renewal keeps the old row with `ended_on`
- [x] Beta isolation, broker can't delete, `anon` nothing (AC-10, part)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (new `113-mandates.sql`, including a DST-crossing due date)
- [x] `npx vitest run src/domain/mandates`

**Dependencies:** Task 2 (audit entity types)
**Files likely touched:** `supabase/migrations/*_mandates.sql`, `supabase/tests/database/{113-mandates,010-rls-catalog}.sql`, `supabase/seed.sql`, `src/domain/mandates/{types,validation,repository}.ts` (+ test), `src/types/database.ts`
**Estimated scope:** M

## Task 12: The Договор section and the header chip (FR-MAN-01…04)
**Description:**
- **`MandateService` and actions** in `properties/[id]/mandates/actions.ts`: `saveMandate`
  (add, edit dates, renew) and `endMandate`.
- **Property page:**
  - The header chip "ексклузивен до 20 фев" or "неексклузивен" next to the listing pill
    (`property-detail.png`).
  - A Договор section per open listing: the current mandate, "Поднови", "Прекрати", and the
    history of past mandates.
  - A `MandateDialog` with the kind, start, expiry (required for exclusive; `DatePicker`), signed
    with (the property's open parties) and notes.
- **Timeline:** map `mandate` rows on the property timeline. The reminder task's card shows the
  property through `mandate_id`.

**Acceptance criteria:**
- [x] AC-7 in the UI: add, see the chip, change the expiry, see the reminder move on Today
- [x] Both locales, 1280 and 390 px; matches `property-detail.png`

**Verification:**
- [x] `npx vitest run src/domain/mandates src/components/domain/mandates`
- [x] `npm run test:services` (`MandateService` agency filter)
- [x] Browser: property page and Today

**Dependencies:** Task 11
**Files likely touched:** `src/domain/mandates/service.ts`, `src/app/(dashboard)/properties/[id]/mandates/actions.ts`, `src/components/domain/mandates/{mandate-section,mandate-dialog}.tsx`, `src/app/(dashboard)/properties/[id]/page.tsx`, `src/domain/timeline/audit-event.ts`, `messages/{bg,en}.json`
**Estimated scope:** M

## Phase 4: Rules, lists, chip

## Task 13: Two exception rules (FR-MGR-09, FR-MGR-10) (Opus)
**Description:**
- **Migration:** add `mandate_expiring` and `deposit_no_contract` to
  `exception_rules_rule_key_check` and to the threshold-range `CASE`.
- **`RULE_DEFINITIONS`:**
  - `mandate_expiring`: 14 days, 1–60, attention.
  - `deposit_no_contract`: 7 days, 1–60, critical.
- **`ExceptionsRepository.getDashboardData`,** one indexed query per rule, skipped when off:
  - Open exclusive mandates with `expires_on` within N agency days.
  - Accepted offers with `deposit_paid_on` at least N days ago and `preliminary_contract_on`
    NULL, on active deals.
- **`buildExceptionsView`:** two new sections, chips and by-broker attribution: the property's
  `assigned_to` for mandates and the deal's owner for deposits. Neither is snoozable (X2).
- **`/settings/rules`:** two new rows.

**Acceptance criteria:**
- [x] AC-8: an exclusive mandate expiring in 10 days shows under "Изтичащ ексклузивен договор"; off hides it; a non-exclusive one never shows
- [x] AC-6 (rest): deposit 8 days ago, no contract → "Капаро без договор", critical; setting the contract date clears it
- [x] The settings screen saves both rules; ranges enforced by `CHECK` and Zod

**Verification:**
- [x] `npm run test:db` (`110-work-views.sql` new keys and ranges)
- [x] `npx vitest run src/domain/exceptions` (`resolveRules`, view sections with a fixed `now`)
- [x] `npm run test:services` (`view.integration.test.ts`)
- [x] Browser: `/exceptions` and `/settings/rules`, both locales

**Dependencies:** Tasks 10, 11
**Files likely touched:** `supabase/migrations/*_property_deal_rules.sql`, `supabase/tests/database/110-work-views.sql`, `src/domain/exceptions/{rules,repository,view,validation}.ts` (+ tests), `src/app/(dashboard)/settings/rules/rules-form.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 14: Two built-in Smart Lists (FR-VIE-05, FR-OFF-06) (Opus)
**Description:**
- **Migration:** `smart_list_opportunities_at` accepts two filter keys:
  - `viewing_feedback_due`: the deal has a viewing still `scheduled` whose
    `scheduled_at + duration` is before `p_now`.
  - `offer_pending`: the deal has a `pending` offer.
  - `CREATE OR REPLACE` with the same signature and grants; the count function follows.
- **`OpportunityListFilter`, `url-filter.ts` and Zod:** the two keys.
- **`BUILT_IN_LISTS`:**
  - `viewings-no-feedback`: mine, sorted by the oldest viewing.
  - `offers-pending`: mine, sorted by the oldest pending offer. This needs a sort key
    `offer_pending_asc`, or else `last_touch_asc`; pick the one the SQL can order without a
    lateral join per row.

**Acceptance criteria:**
- [x] AC-9: the past `scheduled` viewing's deal is listed, tomorrow's isn't; pending offers oldest first
- [x] Counts on `/lists` match the rows; Mine / Agency toggle works as for the other lists
- [x] A saved custom list can't use the new keys in ways the SQL doesn't accept (Zod)

**Verification:**
- [x] `npm run test:db` (the smart-list pgTAP file: the two keys at a fixed `now`)
- [x] `npx vitest run src/domain/smart-lists`
- [x] Browser: `/lists` against `lists.png`

**Dependencies:** Tasks 4, 7
**Files likely touched:** `supabase/migrations/*_smart_list_property_deals.sql`, `supabase/tests/database/<smart-list file>.sql`, `src/domain/smart-lists/{built-in,types,url-filter,validation}.ts` (+ tests), `messages/{bg,en}.json`
**Estimated scope:** M

## Task 15: The "На оглед" chip
**Description:**
- **`ViewingRepository.currentFor(userId, now)`:** one query for a `scheduled` viewing where
  `scheduled_at <= now < scheduled_at + duration`.
- **Pure `onViewingUntil(viewings, now)`.**
- **Dashboard layout:** loads it for the current user, and the sidebar user chip shows
  "На оглед до 11:30" (agency time) instead of the role line while it is true.
- There is no manual status: the Свободен / На оглед / Зает switch in the PNG stays out until
  `lead-flow`.

**Acceptance criteria:**
- [x] AC-11: shown only inside the window (Vitest with a fixed `now`, both edges)
- [x] Both locales, collapsed and expanded sidebar

**Verification:**
- [x] `npx vitest run src/domain/viewings`
- [x] Browser: seed a viewing now, see the chip

**Dependencies:** Task 2
**Files likely touched:** `src/domain/viewings/{repository,current}.ts` (+ test), `src/app/(dashboard)/layout.tsx`, `src/components/layout/sidebar-user.tsx`, `messages/{bg,en}.json`
**Estimated scope:** S

## Checkpoint: Rules, lists, chip
- [x] Full test suites pass
- [x] `/review` of Tasks 11–15 (founder confirmed 2026-12-01; fixes in `b593626`, `a66da6e`, `acbf53a`)

## Phase 5: Close

## Task 16: E2E for the property-side chain
**Description:** Extend the Playwright core loop as a broker:
1. Schedule a viewing from the property page.
2. Complete it with feedback and the follow-up.
3. Make an offer, counter it as the owner, accept it, and record the deposit.
4. Add an exclusive mandate and see the chip.
5. As the manager, see the deposit rule on Exceptions.

Run it in `bg` and `en`, at 1280 and 390 px.

**Acceptance criteria:**
- [x] The new spec passes in all four projects; existing E2E still pass

**Verification:**
- [x] `npm run test:e2e`

**Dependencies:** Tasks 3–15
**Files likely touched:** `e2e/property-deals.spec.ts`, `e2e/fixtures/*`
**Estimated scope:** S

## Task 17: Docs close-out and the scale check
**Description:**
- **`docs/domain-model.md`:** a new §2.12 "Property deals" ER diagram; §3 lifecycles for
  viewing, offer and mandate; §3.7 L13 now on viewings; §4 the two rules and lists; §5 new
  invariants (V*, F*, D* for viewings, offers and mandates, as built); the migration count.
- **BRD:** the FR-VIE, FR-OFF, FR-MAN and FR-MGR-09…10 rows.
- **`SPEC.md`:** the status line.
- **Scale check:** on the 2,000-deal scale seed, the deal page, property page, Exceptions and
  `/lists` stay within FR-LST-08. Record the numbers in the plan.
- **Final sweep:** no hardcoded strings, no new `eslint-suppressions.json` entries.

**Acceptance criteria:**
- [x] Domain model, BRD and SPEC.md match what was built
- [x] Scale numbers recorded and within budget

**Verification:**
- [x] `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:db`, `npm run test:services`, `npm run test:e2e`

**Dependencies:** Task 16
**Files likely touched:** `docs/domain-model.md`, `docs/BRD.md`, `SPEC.md`, `tasks/plan.md`
**Estimated scope:** S

## Checkpoint: Complete
- [x] All spec acceptance criteria AC-1…AC-12 met (tests per AC in the `docs/BRD.md` rows; E2E `property-deals.spec.ts`)
- [ ] `/review` of the whole branch; then the module close steps in `AGENTS.md` (Workflow 6) — not run: the founder closed the module without it (2026-12-01); the phase reviews are ticked above
