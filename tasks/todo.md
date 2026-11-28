# Tasks: data-history

> **Plan:** `tasks/plan.md` · **Spec:** `spec/data-history.md`
> Every task also clears the Definition of Done in `AGENTS.md`. Tick a task only after that.
> Touching `supabase/`: load `supabase-patterns` and `crm-domain-model` first; `npx supabase db
> reset` then `npm run test:db`; `docs/domain-model.md` in the same commit.

## Phase 1: Contact history

## Task 1: Decisions AD-067, AD-068 and the seed additions
**Description:** Write AD-067 (history triggers, noise rules, skip flag, 60-second window, names
in assignment entries, `security_invoker` views) and AD-068 (open work, `deactivate_member`,
`bulk_update_opportunities`, tasks follow a reassigned deal of a deactivated owner) in
`docs/decisions-log.md`. Seed per agency: a second broker (`broker2@alpha.bg`,
`broker2@beta.bg`) owning open deals, a `new` inquiry, an active property and pending tasks, plus
one closed deal and one completed task.

**Acceptance criteria:**
- [x] AD-067 and AD-068 are in the log, citing the spec and the plan's four answers
- [x] `broker2@alpha.bg` / `password123` signs in and sees their seeded work
- [x] Existing pgTAP and E2E still pass on the new seed

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db`, `npm run test:e2e`
- [x] `AGENTS.md` seeded logins line mentions `broker2`

**Dependencies:** None
**Files likely touched:** `docs/decisions-log.md`, `supabase/seed.sql`, `AGENTS.md`
**Estimated scope:** S

## Task 2: Contact detail changes on the timeline (FR-AUD-05)
**Description:** Migration `20261128000001_contact_history.sql`: `trg_audit_contact_details`
writes one `field_change` / `details` row per save that changes `type`, `first_name`,
`last_name`, `company_name` or `notes` (notes as `{ changed: true }`). Redefine `merge_contacts`
(latest body, `20261103000002`) to set `app.audit_skip = 'merge'`; the trigger skips on it.
`describeAudit` gets `contact_details`; the contact timeline renders it like requirement entries.

**Acceptance criteria:**
- [x] Editing last name and company in one save gives one entry with both old → new values, my name, the time; saving unchanged adds nothing (AC-1)
- [x] Merging two seeded duplicates writes only the existing `merged` entry (AC-3, details part)
- [x] `display_name` alone writes nothing; notes show "Notes edited" without text

**Verification:**
- [x] `npm run test:db` (`107-data-history.sql` section 1; merge suite still green)
- [x] `npx vitest run src/domain/timeline/audit-event.test.ts` (BG and EN, "System" performer)
- [x] Browser: edit a seeded contact in `bg` and `en`, see the entry at 1280 and 390 px

**Dependencies:** Task 1
**Files likely touched:** new migration, `supabase/tests/database/107-data-history.sql`, `src/domain/timeline/audit-event.ts` (+ test), `src/components/domain/timeline/*`, `messages/*.json`, `docs/domain-model.md`
**Estimated scope:** M

## Task 3: Contact method changes on the timeline (FR-AUD-06)
**Description:** Migration `…02_contact_method_history.sql`: `trg_audit_contact_methods` (AFTER
INSERT OR DELETE OR UPDATE OF `is_primary`) writes `field_change` / `contact_method` with `{
event, type, value, label }`. Silent for: the merge flag, a DELETE whose contact is gone, an
INSERT within 60 s of the contact's `created_at`, the method losing primary. `describeAudit` gets
`contact_method`; phones shown formatted.

**Acceptance criteria:**
- [x] Add a phone, make it primary, remove the old one → three entries; the removed number stays readable (AC-2)
- [x] A new contact with two methods, an import, an import revert and a merge write no method entries (AC-2, AC-3, AC-4)
- [x] Window pinned: insert at +59 s silent, at +61 s written

**Verification:**
- [x] `npm run test:db` (107 section 2; import and revert suites green)
- [x] `npx vitest run src/domain/timeline` and the contact service suite (`npm run test:services`)
- [x] Browser: add/remove/primary a phone in `bg` and `en`

**Dependencies:** Task 2
**Files likely touched:** new migration, `107-data-history.sql`, `audit-event.ts` (+ test), timeline components, `messages/*.json`, `docs/domain-model.md`
**Estimated scope:** M

## Checkpoint: contact history
- [x] AC-1…AC-4, AC-8 pass; `audit_log` write-protection pgTAP still green
- [x] typecheck, lint, test, test:db, test:services green
- [x] `/review`; founder look before Phase 2

## Phase 2: Inquiry history

## Task 4: Inquiry changes recorded (FR-AUD-07)
**Description:** Migration `…03_inquiry_history.sql`: `trg_audit_inquiry_changes` writes the
`details` row (caller fields, source by name, subject; description as changed only), an
`assignment_change` (ids, emails and names in `metadata`, `reason` from `app.audit_reason`) and a
`status_change` (with `dismissed_reason`). Silent for `contact_id`, `opportunity_id`,
`joined_at`, `contacted_at`, `updated_at`. `describeAudit` gets `inquiry_details`,
`inquiry_assignment`, `inquiry_status`.

**Acceptance criteria:**
- [x] Reassign, edit caller phone, dismiss with a reason → three rows with old/new names, phone, reason
- [x] Converting and joining an inquiry write one status row and nothing else; their results are unchanged
- [x] Renaming the source later leaves the old name in the entry (AC-6)

**Verification:**
- [x] `npm run test:db` (107 section 3; convert, join and phone-loop suites green)
- [x] `npx vitest run src/domain/timeline/audit-event.test.ts`
- [x] Inquiry service suite covers edit, reassign and dismiss leaving entries

**Dependencies:** Task 1
**Files likely touched:** new migration, `107-data-history.sql`, `audit-event.ts` (+ test), `src/domain/inquiries/service.integration.test.ts`, `docs/domain-model.md` (§6 gap 2 removed)
**Estimated scope:** M

## Task 5: History section on the inquiry panel
**Description:** `InquiryService.getHistory(inquiryId, agencyId)` reads the inquiry's audit rows
(newest first, agency-filtered). `inquiry-panel.tsx` shows a collapsed "History (n)" below the
details, hidden when empty, rendering entries through `describeAudit`.

**Acceptance criteria:**
- [x] AC-5 reproduced on the panel: three entries, newest first, member names or "System"
- [x] No section when the inquiry has no history; a converted inquiry keeps its history

**Verification:**
- [x] `npm run test:services` (`getHistory` filters by agency)
- [x] Browser: `bg` and `en`, 1280 and 390 px, matches `docs/design/` inquiry screen

**Dependencies:** Task 4
**Files likely touched:** `src/domain/inquiries/service.ts`, `repository.ts`, `inquiry-panel.tsx`, `messages/*.json`
**Estimated scope:** S

## Task 6: Assignment entries carry names and a reason
**Description:** Redefine `audit_opportunity_changes` and `audit_property_changes` (latest bodies)
to add `old_name`/`new_name` and `reason` (from `app.audit_reason`) to `assignment_change`
metadata. `describeAudit` prefers names, falls back to emails, and appends "· broker deactivated"
when `reason = 'member_deactivated'`. Applied to deal, property and inquiry kinds.

**Acceptance criteria:**
- [x] A new deal reassignment shows names; a seeded old row (emails only) still reads
- [x] With `app.audit_reason` set in a transaction, the row's `metadata.reason` is set; without it, absent

**Verification:**
- [x] `npm run test:db` (107 section 4; opportunity and property audit suites green)
- [x] `npx vitest run src/domain/timeline/audit-event.test.ts` (name, fallback, reason; BG and EN)

**Dependencies:** Task 4
**Files likely touched:** new migration `…04_assignment_names.sql`, `107-data-history.sql`, `audit-event.ts` (+ test), `docs/domain-model.md`
**Estimated scope:** S

## Checkpoint: inquiry history
- [x] AC-5, AC-6 pass; existing deal and property timelines unchanged apart from names
- [x] typecheck, lint, test, test:db, test:services green
- [x] `/review`

## Phase 3: Readable views

## Task 7: Four readable views (FR-AUD-08)
**Description:** Migration `…05_readable_views.sql`: `deals_readable`, `tasks_readable`,
`contacts_readable`, `inquiries_readable`, each `WITH (security_invoker = true)`, `GRANT SELECT`
to `authenticated` only, with the names the spec lists.

**Acceptance criteria:**
- [x] As an Alpha broker, `deals_readable` returns Alpha deals with stage, owner, contact, source names; as Beta, no Alpha row; `anon` refused (AC-7)
- [x] Same three checks for the other three views

**Verification:**
- [x] `npm run test:db` (107 section 5)
- [x] Supabase Studio: open each view on the seed and read the names

**Dependencies:** Task 1
**Files likely touched:** new migration, `107-data-history.sql`, `docs/domain-model.md` §2.4
**Estimated scope:** S

## Task 8: `properties_readable` and `audit_readable`
**Description:** Migration `…06_readable_views_more.sql`: the two remaining views (settlement BG
name, area, owner, open listing, parties; audit performer and entity label). First in the cut
order.

**Acceptance criteria:**
- [x] AC-7's three checks for both views
- [x] `audit_readable` labels deal, contact, property and inquiry rows

**Verification:**
- [x] `npm run test:db` (107 section 6)

**Dependencies:** Task 7 (Task 6 for name keys in `audit_readable`)
**Files likely touched:** new migration, `107-data-history.sql`, `docs/domain-model.md`
**Estimated scope:** S

## Checkpoint: views
- [x] AC-7 for six views; test:db green; domain-model lists the views

## Phase 4: Member handover

## Task 9: `deactivate_member` RPC, open work counts and the action (FR-TEM-09)
**Description:** Migration `…07_member_handover.sql`: `deactivate_member(p_membership_id,
p_hand_to_user_id)` per the spec (owner only, not self, not last owner, hand-to active and same
agency or NULL), moves open deals, `new`/`contacted` inquiries, active properties and pending
tasks, sets `app.audit_reason`, returns counts. `MemberService.getOpenWork` and
`deactivateMember` call it; the action takes `handToUserId` and adds `requireRole(ctx, ['owner'])`.

**Acceptance criteria:**
- [x] Handing `broker2` to the manager moves exactly the open work; closed deals and completed tasks untouched; each moved row's audit has `reason` (AC-9)
- [x] Non-owner, self, last owner, an inactive or other-agency hand-to: error and nothing changed (AC-10)
- [x] NULL hand-to deactivates and moves nothing

**Verification:**
- [x] `npm run test:db` (`108-member-handover.sql` section 1)
- [x] `npx vitest run src/domain/members` (open work formatter, service calls RPC) and `npm run test:services`
- [x] Action returns `ActionResult` via `toActionError`

**Dependencies:** Task 6
**Files likely touched:** new migration, `108-member-handover.sql`, `src/domain/members/service.ts`, `repository.ts`, `validation.ts`, tests, `settings/team/actions.ts`, `docs/domain-model.md` §3.4 §5
**Estimated scope:** M

## Task 10: The deactivate dialog with "Give their work to"
**Description:** The team page's deactivate dialog loads the open work counts, offers "Give their
work to" (active members, default the current user) or "Keep it with them for now", saves once,
and toasts what moved. No open work → the existing confirmation.

**Acceptance criteria:**
- [x] Rules 9–10: counts shown, one save, error shown in the dialog on failure
- [x] Toast lists the moved counts; the deal timeline shows "Reassigned from … to … · broker deactivated"

**Verification:**
- [x] Browser as `owner@alpha.bg`: `bg` and `en`, 1280 and 390 px, matches `docs/design/` settings screens
- [x] `npm run lint` (no literal strings)

**Dependencies:** Task 9
**Files likely touched:** `src/components/domain/members/member-actions.tsx` (or a new `deactivate-member-dialog.tsx`), `broker-select.tsx`, `messages/*.json`
**Estimated scope:** M

## Task 11: "Owner deactivated" on Exceptions (FR-TEM-10)
**Description:** `ExceptionsRepository` adds the section (deactivated user ids, then open deals,
inquiries and properties assigned to them, plus a pending-task count; skipped when none). The
page shows it with a per-row Reassign. `OpportunityService` reassign moves the deal's pending
tasks too when the old owner is deactivated.

**Acceptance criteria:**
- [x] After "Keep it with them", the work shows in the section with the task count in the header (AC-10)
- [x] Reassigning a deal from the section moves its pending tasks; `next_action_at` follows via trigger
- [x] Overview stays under the FR-LST-08 budget on the volume seed

**Verification:**
- [x] `npm run test:services` (section query agency-filtered; task move on reassign)
- [x] Browser: `bg` and `en`, 1280 and 390 px, matches `exceptions.png`
- [x] Timing with the volume seed loaded

**Dependencies:** Task 9
**Files likely touched:** `src/domain/exceptions/repository.ts`, `src/domain/opportunities/service.ts`, `exceptions/page.tsx`, `exceptions-page-client.tsx`, `messages/*.json`, `docs/domain-model.md` §4
**Estimated scope:** M

## Task 12: Pickers skip deactivated members, owners labelled
**Description:** Audit every owner and assignee picker (deals, inquiries, properties, tasks,
Exceptions): options come from active members only (`getAgencyMemberProfiles` already filters);
a record owned by a deactivated member shows their name with a "deactivated" label instead of a
blank.

**Acceptance criteria:**
- [x] No picker offers `broker2` after deactivation (AC-11)
- [x] A deal they still own shows "Name · deactivated" on the list and the deal page

**Verification:**
- [x] Browser `bg` and `en` on each picker; `npx vitest run` for any changed helper

**Dependencies:** Task 9
**Files likely touched:** `broker-select.tsx`, `opportunity-list-table.tsx`, the deal and inquiry owner displays, `messages/*.json`
**Estimated scope:** S

## Checkpoint: handover
- [x] AC-9…AC-11 pass; no per-item emails in Mailpit after a handover
- [x] typecheck, lint, test, test:db, test:services green
- [x] `/review` (fixes: integration suites skip cleanly; tasks follow inquiries and properties; left-behind tasks are rows)

## Phase 5: Bulk actions on deals

## Task 13: `bulk_update_opportunities` RPC, schema, service and action (FR-OPP-17)
**Description:** Migration `…08_bulk_update_opportunities.sql`: the RPC per the spec (owner or
manager, ≤ 200 ids, all agency deals or nothing, active owner, agency stage, closed skipped and
counted, one task per deal to its owner). Zod schema (exactly one change), `OpportunityService.bulkUpdate`,
action `bulkUpdateOpportunities` with `requireRole(ctx, CONFIG_ROLES)`.

**Acceptance criteria:**
- [x] 3 deals (one closed), change owner → `{ updated: 2, skipped: 1 }` (AC-12)
- [x] Add task on 2 deals → one pending task each, assigned to each owner, `next_action_at` moves
- [x] A broker, a Beta id, 201 ids, an inactive owner, a foreign stage: refused, nothing changed

**Verification:**
- [x] `npm run test:db` (`109-bulk-update-opportunities.sql`, its own file so the handover fixtures stay apart)
- [x] `npx vitest run src/domain/opportunities/validation.test.ts`; `npm run test:services`

**Dependencies:** Task 1
**Files likely touched:** new migration `…11_bulk_update_opportunities.sql`, `109-bulk-update-opportunities.sql`, `src/domain/opportunities/validation.ts`, `service.ts`, `repository.ts`, tests, `opportunities/actions.ts`, `docs/domain-model.md` §5
**Estimated scope:** M

## Task 14: Row selection, the bulk bar and Change owner
**Description:** `opportunity-list-table.tsx` gets row checkboxes and "select all on this page"
for owners and managers; a new `bulk-action-bar.tsx` (sticky bottom at 390 px, above the table
at 1280 px) with Change owner: picker, confirm with count, toast with updated/skipped, clear and
reload.

**Acceptance criteria:**
- [x] Manager changes the owner of 2 deals; toast says so; each timeline has its own entry (rule 17)
- [x] A broker sees no checkboxes

**Verification:**
- [x] Browser as `manager@alpha.bg` and `broker@alpha.bg`, `bg` and `en`, 1280 and 390 px

**Dependencies:** Task 13
**Files likely touched:** `opportunity-list-table.tsx`, new `bulk-action-bar.tsx`, `opportunities-page-client.tsx`, `messages/*.json`
**Estimated scope:** M

## Task 15: Move to stage and Add task
**Description:** The two remaining actions in the bar: stage picker with confirm; task dialog
(title, type, due date and time in agency time via `agency-day.ts`).

**Acceptance criteria:**
- [x] Moving 3 deals (one closed) updates 2 and reports 1 skipped; an active deal moved to a terminal stage stays active (rule 18: pgTAP; the picker offers open stages only, closing stays the close dialog's job)
- [x] Add task due tomorrow 10:00 agency time shows on each deal and on the owners' Today

**Verification:**
- [x] Browser `bg` and `en`, 1280 and 390 px

**Dependencies:** Task 14
**Files likely touched:** `bulk-action-bar.tsx`, new dialog component(s), `messages/*.json`
**Estimated scope:** S

## Checkpoint: bulk
- [x] AC-12 passes; typecheck, lint, test, test:db, test:services green; `/review` (inline: no blocking findings)

## Phase 6: Close

## Task 16: E2E for the module and the no-email check
**Description:** New `e2e/data-history.spec.ts`: edit a contact's name and remove a phone, see
both; reassign an inquiry, see History; as owner deactivate `broker2` handing to the manager, see
the manager's Today grow and the deal entry; as manager bulk-change two owners. Assert Mailpit
received no assignment email during the handover and the bulk change.

**Acceptance criteria:**
- [ ] Spec passes in `bg` and `en` at 1280 and 390 px; the existing core loop still passes (AC-13)

**Verification:**
- [ ] `npm run test:e2e`

**Dependencies:** Tasks 3, 5, 10, 14
**Files likely touched:** `e2e/data-history.spec.ts`, `e2e/fixtures.ts`
**Estimated scope:** M

## Task 17: Docs close-out and the final BG/EN sweep
**Description:** BRD rows FR-AUD-05…08, FR-TEM-09…10, FR-OPP-17 with built status;
`docs/domain-model.md` migration count and §6; `SPEC.md` §5 current state. Walk every changed
screen in `bg` and `en` at 1280 and 390 px against `docs/design/`.

**Acceptance criteria:**
- [ ] Every spec AC ticked with evidence; no hardcoded strings (`npm run lint`)
- [ ] Docs match what was built

**Verification:**
- [ ] Full DoD: typecheck, lint, test, test:db, test:services, test:e2e

**Dependencies:** Tasks 1–16
**Files likely touched:** `docs/BRD.md`, `docs/domain-model.md`, `SPEC.md`
**Estimated scope:** S

## Checkpoint: complete
- [ ] AC-1…AC-13 met; `/review`; then Close (mark Done in `SPEC.md`, archive `tasks/*`)
