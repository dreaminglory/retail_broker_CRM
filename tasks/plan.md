# Implementation Plan: data-history

> **Spec:** `spec/data-history.md` (approved 2026-11-28) · **Checklist:** `tasks/todo.md`
> **Status:** Approved (founder, 2026-11-28), including `broker2@alpha.bg` as the deactivated
> member. Branch: `feat/data-history` (cut from
> `main` once `feat/ui-bright` is merged).

## Overview

Five vertical slices, each one mergeable and checkable alone: contact history, inquiry history,
readable views, member handover, bulk actions on the deal list. Each slice adds its own migration,
pgTAP file section, domain code and UI, so a slice can stop without leaving a half-built layer.
History comes first because it stops data loss and the handover slice reuses its assignment
changes. Views are independent and can run in parallel with phases 2, 4 or 5.

## Answers to the spec's open questions

1. **Creation window: keep the 60-second window (A2).** `ContactRepository.create`
   (`src/domain/contacts/repository.ts:129`) inserts the contact, then its methods, in two
   requests milliseconds apart. The contact import (`import_commit_contacts`,
   `20261006000002`) inserts methods inside the same transaction, so `now()` equals the
   contact's `created_at` and the window covers it trivially. A `create_contact` RPC would change
   the create path and the import for no visible gain. Cost: a phone hand-added within a minute of
   creating the contact has no entry. pgTAP pins the window at 59 s (silent) and 61 s (written).
2. **Names in assignment entries: store both, prefer names.** The deal (`audit_opportunity_changes`)
   and property (`audit_property_changes`, latest in `20261109000006`) triggers store only
   `old_email`/`new_email`. Task 6 redefines both to also store `old_name`/`new_name` (profile
   display name) and the inquiry trigger stores the same four keys. `describeAudit` shows the name
   and falls back to the email for old rows, so old and new entries read the same way.
3. **Exceptions sections** are built in `ExceptionsRepository` (`src/domain/exceptions/repository.ts`)
   with direct table queries, not an RPC. "Owner deactivated" follows that pattern: fetch the
   agency's deactivated `user_id`s, then three `in('assigned_to', …)` queries (deals, inquiries,
   properties) plus a task count. Checked against the volume seed for the FR-LST-08 budget
   (the overview under 1 s at 2,000 deals); with no deactivated members the section skips the
   queries.
4. **Who may deactivate: the owner.** RLS `owners_can_update_memberships` (`20260828000004`)
   allows only `current_user_role() = 'owner'`; `MemberService.deactivateMember` adds "not self"
   and "not the last owner". The Server Action has **no** `requireRole` today. The RPC copies the
   owner check, and Task 9 adds `requireRole(ctx, ['owner'])` to the action.

## Architecture decisions

- **AD-067** (history and views) and **AD-068** (handover and bulk) are written in Task 1, before
  any migration, as the spec requires.
- **One migration per slice, not two for the module.** The spec names two files; splitting them
  per slice keeps each slice shippable and avoids editing an applied migration. Files:
  `20261128000001_contact_history.sql`, `…02_contact_method_history.sql`,
  `…03_inquiry_history.sql`, `…04_assignment_names.sql`, `…05_readable_views.sql`,
  `…06_readable_views_more.sql`, `…07_member_handover.sql`, `…08_bulk_update_opportunities.sql`. pgTAP stays in the two
  files the spec names (`107-data-history.sql`, `108-member-handover.sql`), grown per task.
- **Redefined functions copy their latest body.** `merge_contacts` from `20261103000002`,
  `audit_property_changes` from `20261109000006`, `audit_opportunity_changes` from
  `20261005000002` (hardened). Each redefinition keeps grants and `search_path` as they were.
- **Skip and reason flags are transaction-local** (`set_config(…, true)`): `app.audit_skip =
  'merge'` read by the contact and method triggers, `app.audit_reason = 'member_deactivated'`
  read by the deal, inquiry and property assignment branches.
- **No assignment emails in a handover or bulk change comes for free:** per-item emails are sent
  by Server Actions through `notify-after.ts`, never by triggers, and the new actions don't call
  it. Task 16 checks Mailpit to prove it.
- **Pending tasks follow a reassigned deal only when the old owner is deactivated** (rule 12, A4).
  Done in `OpportunityService` on reassign, in app code (tasks are not audit rows; the tasks
  trigger still sets `next_action_at`).
- **E2E deactivates a second seeded broker** (`broker2@alpha.bg`), not `broker@alpha.bg`, so the
  other suites that sign in as the broker keep working. The pgTAP and manual checks use the same
  user. This is a small reading of AC-9 ("the seeded broker"); flagged for the founder.

## Dependency graph

```
Task 1 AD-067/068 + seed (broker2, closed deal, completed task)
 ├── Task 2 contact details trigger + merge flag ── Task 3 contact method trigger
 ├── Task 4 inquiry trigger ── Task 5 inquiry History panel
 ├── Task 6 names + reason in assignment triggers (deal, property, inquiry)
 │     └── Task 9 deactivate_member RPC + service + action
 │           ├── Task 10 deactivate dialog
 │           └── Task 11 "Owner deactivated" on Exceptions ── Task 12 pickers label
 ├── Task 7 views: deals, tasks, contacts, inquiries ── Task 8 views: properties, audit
 └── Task 13 bulk RPC + schema + service + action
       └── Task 14 selection + bar + Change owner ── Task 15 Move to stage + Add task
Tasks 2–15 ── Task 16 E2E + Mailpit ── Task 17 docs close-out + final sweep
```

## Task list

### Phase 1: Contact history
- [x] Task 1: Decisions AD-067, AD-068 and the seed additions
- [x] Task 2: Contact detail changes on the timeline (FR-AUD-05)
- [x] Task 3: Contact method changes on the timeline (FR-AUD-06)

### Checkpoint: contact history
- [x] AC-1…AC-4, AC-8; DoD 1–4; `/review`

### Phase 2: Inquiry history
- [x] Task 4: Inquiry changes recorded (FR-AUD-07)
- [x] Task 5: History section on the inquiry panel
- [x] Task 6: Assignment entries carry names and a reason

### Checkpoint: inquiry history
- [x] AC-5, AC-6; old deal assignment entries still read; DoD; `/review`

### Phase 3: Readable views (independent; may run alongside phases 2, 4, 5)
- [x] Task 7: Four readable views (FR-AUD-08)
- [x] Task 8: `properties_readable` and `audit_readable`

### Checkpoint: views
- [x] AC-7 for all six views; DoD 1–2, 4

### Phase 4: Member handover
- [x] Task 9: `deactivate_member` RPC, open work counts and the action (FR-TEM-09)
- [x] Task 10: The deactivate dialog with "Give their work to"
- [x] Task 11: "Owner deactivated" on Exceptions (FR-TEM-10)
- [x] Task 12: Pickers skip deactivated members, owners labelled

### Checkpoint: handover
- [ ] AC-9…AC-11; DoD; `/review`

### Phase 5: Bulk actions on deals
- [x] Task 13: `bulk_update_opportunities` RPC, schema, service and action (FR-OPP-17)
- [x] Task 14: Row selection, the bulk bar and Change owner
- [ ] Task 15: Move to stage and Add task

### Checkpoint: bulk
- [ ] AC-12; DoD; `/review`

### Phase 6: Close
- [ ] Task 16: E2E for the module and the no-email check
- [ ] Task 17: Docs close-out and the final BG/EN sweep

### Checkpoint: complete
- [ ] AC-1…AC-13; full DoD; `/review`, then Close per `AGENTS.md` workflow step 6

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Redefining `merge_contacts` or an audit trigger from a stale body drops a later fix | High | Copy from the latest migration named above; the existing merge, convert and property pgTAP suites must stay green |
| Two-update primary switch writes two rows, or the cleared one writes | Med | Trigger writes only when `NEW.is_primary AND NOT OLD.is_primary`; pgTAP asserts exactly one row |
| Handover RPC under RLS can't update another broker's tasks | Med | Follow `supabase-patterns`: SECURITY DEFINER with explicit owner and agency checks, `search_path` pinned, grant to `authenticated` only; pgTAP as owner, manager and broker |
| "Owner deactivated" query slows the Exceptions overview | Med | Skip when no member is deactivated; measure with the volume seed (FR-LST-08) |
| Views leak across agencies | High | `security_invoker = true` on every view, pgTAP Alpha vs Beta and `anon` per view |
| Seed change breaks existing pgTAP or E2E counts | Med | New rows on a new user (`broker2`); run the full `test:db` and `test:e2e` in Task 1 |
| Phase scope runs long | Med | Spec cut order: `audit_readable`/`properties_readable` (Task 8), bulk Add task, inquiry panel History (Task 5), inquiry subject/description, bulk Move to stage |

## Open questions for the founder

- E2E and manual checks deactivate `broker2@alpha.bg` (new seed user) rather than
  `broker@alpha.bg`, to keep other suites stable. OK?
- Model per phase: Opus for Tasks 2–4, 6, 9 and 13 (triggers and RPCs that redefine existing
  functions or move data), Sonnet for the rest.
