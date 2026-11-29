# Spec: data-history

> **Status:** Approved scope (founder, 2026-11-28). Widened from the scope approved on
> 2026-11-27 (history and readable views) by the regrouped map: it now also holds the former
> `team-cover` (handing over a leaving broker's work, bulk actions). Decisions: AD-067 (history and
> views) and AD-068 (handover), to write before the migrations. Requirements: new FR-AUD-05…08,
> FR-TEM-09…10, FR-OPP-17.
> **Evidence:** founder question (2026-11-27): "tables show only ids; does the data change in
> time?" Code check the same day: `audit_log` covers deals, properties, listings, links and
> requirements, but on contacts only archive and restore (`trg_audit_contact_status_changes`).
> Editing a contact's name, or removing a phone number, overwrites it with no record. Inquiries
> have no audit at all (`docs/domain-model.md` §6, known gap 2). Code check 2026-11-28:
> `MemberService.deactivateMember` only sets the membership to `deactivated`; the leaver's deals,
> inquiries, properties and pending tasks stay assigned to someone who can't sign in. The brief:
> "history disappears when a broker leaves" (gap analysis #14); bulk actions are gap #25.
> Founder decision 2026-11-27: notes and descriptions are recorded as "edited" only.
> Assumptions A1–A5 are unvalidated.

## Objective

The promise is that every opportunity has an owner, a next action and a complete history. Two
things break it today.

**History has holes.** A broker fixes a client's name, replaces an old phone number, or
reassigns an inquiry, and the old value is gone. Nobody can answer "what number did we use to
call?", "who changed this name?" or "who had this inquiry before?". Deals and properties keep this
history; contacts and inquiries, the records closest to the client, don't. The founder also reads
the data directly (Supabase Studio, SQL, exports) and sees only ids.

**Ownership has holes.** When a broker leaves, the owner deactivates them, and their open deals,
inquiries, properties and tasks stay with a person who can't sign in. Nothing on Today or
Exceptions shows it. After an import, or when a manager rebalances work, every deal is changed one
by one.

This module:

1. **Keeps the history of contacts:** every edit of a contact's name, company, type or notes, and
   every phone, email or messenger added, removed or made primary, is one entry on the contact's
   timeline, with the old and new value, who did it and when.
2. **Keeps the history of inquiries:** caller details, source, assigned broker and status changes,
   shown as a short history on the inquiry (closes known gap 2).
3. **Adds readable views:** read-only views that show each main table with names next to the ids,
   for Studio, SQL and exports, and as the base `manager-insight` will query.
4. **Hands over a leaving broker's work:** deactivating a member shows what they still own and
   gives it to another member in the same save. Work that still sits with a deactivated member
   shows on Exceptions.
5. **Bulk actions on the deal list:** select deals and change their owner, move their stage, or
   add the same task to each.

**Users:** every member reads the history (brokers on 390 px, managers on 1280 px). The owner
deactivates members and hands over their work; owners and managers use bulk actions and the new
Exceptions section. The views are for the founder and later `manager-insight`.

**Not in this module:** history for tasks, notes, stages, lead sources, areas, members or
profiles; undo or restore from history; a global audit screen or search; CSV export of the views;
erasing history (`gdpr`, which must also purge a contact's audit rows); changing how deals,
properties or requirements are audited; backfilling past edits; cover during an absence
(temporary reassignment that reverts, `lead-flow`); bulk actions on contacts, inquiries,
properties or tasks; bulk close or delete.

## Data model

### History (AD-067)

No new table. New rows in `audit_log`, written by triggers only (invariant A1 stays true).
`audit_log.entity_type` already allows `'contact'` and `'inquiry'`; the existing `action` values
cover every row below, so the `CHECK`s don't change.

- **Contact details:** `trg_audit_contact_details` (AFTER UPDATE on `contacts`). One row per save
  that changes `type`, `first_name`, `last_name`, `company_name` or `notes`: `entity_type =
  'contact'`, `action = 'field_change'`, `field_name = 'details'`, `metadata = { changes: [{
  field, from, to }] }`, the same shape as requirements (AD-059). `display_name` is derived, so it
  isn't listed. `notes` is recorded as `{ field: 'notes', changed: true }` without its text. A save
  that changes none of these writes nothing. Archive and restore stay with the existing status
  trigger.
- **Contact methods:** `trg_audit_contact_methods` (AFTER INSERT OR DELETE OR UPDATE OF
  `is_primary` on `contact_methods`). One row per event: `entity_type = 'contact'`, `entity_id` =
  the method's contact, `action = 'field_change'`, `field_name = 'contact_method'`, `metadata = {
  event: added | removed | primary, type, value, label }`. Setting a new primary clears the old one
  first (two updates); only the method that **becomes** primary writes a row.
- **Inquiries:** `trg_audit_inquiry_changes` (AFTER UPDATE on `inquiries`):
  - `caller_name`, `caller_phone`, `caller_email`, `source_id`, `subject`, `description` → one
    `field_change` row, `field_name = 'details'`, `metadata.changes` as above. The source is stored
    with its name (`{ field: 'source', from: <name>, to: <name> }`), so a renamed source keeps the
    old name. `description` is recorded as changed only, like contact notes.
  - `assigned_to` → `assignment_change` with the old and new ids, plus profile names in
    `metadata` (open question 2).
  - `status` → `status_change` with the old and new status; a dismissal adds `dismissed_reason`
    to `metadata`.
  - `contact_id`, `opportunity_id`, `joined_at`, `contacted_at` and `updated_at` write nothing (set
    by conversion, join, merge and the phone-loop triggers; the status row already says it).
- **What writes nothing** (the "noise" rules):
  - **Merge.** `merge_contacts` moves and deletes methods and already writes `merged` with a full
    snapshot. It sets a transaction-local flag (`set_config('app.audit_skip', 'merge', true)`)
    that the contact and method triggers read and skip on. This is the one change to an existing
    RPC (granted by approving this spec).
  - **A contact being deleted.** Import revert deletes contacts; their methods cascade. The method
    trigger skips a `DELETE` whose contact no longer exists.
  - **Methods saved with a new contact.** `ContactRepository.create` inserts the contact, then its
    methods, in two requests, and imports do the same. A method inserted within 60 seconds of its
    contact's `created_at` writes nothing (A2, open question 1).
- **Who and when:** `performed_by = auth.uid()` (NULL for a cron or service-role write),
  `performed_at = now()`. SECURITY DEFINER, `search_path` pinned, as the existing audit triggers
  (`supabase-patterns`).

### Readable views (AD-067)

All `WITH (security_invoker = true)`, so the RLS of the underlying tables applies; `GRANT SELECT`
to `authenticated` only, as `deal_last_touch`. Each shows the table's own columns and a name next
to every id it references:

| View | Adds |
|---|---|
| `deals_readable` | stage name, owner name, primary contact name, source name, next action title and time |
| `tasks_readable` | assignee and creator names, deal, contact name, property code, inquiry caller |
| `contacts_readable` | primary phone, primary email, open deal count, creator name |
| `inquiries_readable` | source name, broker name, contact name, deal |
| `properties_readable` | settlement (BG), area, owner broker name, open listing type, price and status, current party names |
| `audit_readable` | performer name, and the entity's label (deal, contact name, property code, inquiry caller) |

Names come from `profiles` (display name) and the referenced rows. The views add no rule and store
nothing. No screen queries them in this module.

### Handover and bulk actions (AD-068)

No new table or column.

- **"Open work" of a member** is: `active` deals they own (`opportunities.assigned_to`), `new` and
  `contacted` inquiries assigned to them, `active` properties assigned to them, and `pending`
  tasks assigned to them. Closed deals, converted or dismissed inquiries, archived properties and
  completed or cancelled tasks stay as they are: they are history.
- **RPC `deactivate_member(p_membership_id, p_hand_to_user_id)`**, one transaction: checks the
  caller may deactivate (owner, as today, FR-TEM-03), the existing rules (not yourself, not the
  last owner), that `p_hand_to_user_id` is an `active` member of the same agency (or NULL = keep
  the work where it is); then moves all open work to that member and sets the membership to
  `deactivated`. It sets `set_config('app.audit_reason', 'member_deactivated', true)`, so the
  assignment rows it causes carry `metadata.reason`. Returns the counts moved per kind.
  `MemberService.deactivateMember` calls it; `reactivateMember` is unchanged (work doesn't move
  back).
- **RPC `bulk_update_opportunities(p_ids, p_change)`**, one transaction, owner/manager only
  (`current_user_role()` in `CONFIG_ROLES`): `p_change` is one of `{ assigned_to }`, `{ stage_id }`
  or `{ task: { title, task_type, due_at } }`. At most 200 ids; every id must be an agency deal
  the caller can see, or nothing changes. A new owner must be an `active` member; a stage must
  belong to the agency. A task is inserted per deal, assigned to that deal's owner (after the
  change), so the existing tasks trigger sets each `next_action_at` (O3). Closed deals in the
  selection are skipped and counted, not refused. Returns `{ updated, skipped }`.
- Existing triggers do the history: each deal, inquiry and property gets its own
  `assignment_change` or `stage_change` row, as if changed by hand.

## Business rules

### History

1. **Every contact edit is on the timeline.** Changing first name, last name, company or type
   shows "Name: Иван → Иван Петров" style entries, one entry per save, in the reader's language.
   Notes show "Notes edited" without the text.
2. **Every method change is on the timeline:** "Phone +359 88 123 4567 added", "Email
   ivan@abv.bg removed", "Viber +359… set as primary". Phones are shown formatted, as elsewhere.
3. **Inquiry history.** The inquiry panel gets a short **History** list (newest first): caller
   details changed, source changed, reassigned from A to B, status changes with the dismissal
   reason. A converted inquiry keeps its history; the deal timeline is unchanged (it already shows
   the inquiry).
4. **Who did it.** Each entry names the member who made the change, or "System" when there is no
   user (an import job, a cron).
5. **Nothing for no change.** A save that writes the same values, a merge, a cascade delete and
   the methods saved with a new contact create no entries.
6. **Old names stay old.** An entry keeps the source name, broker name and values as they were;
   renaming a source or a broker later doesn't rewrite history (as stages today).
7. **Tenancy and access.** Entries are readable by members of the agency, as all `audit_log` rows
   (existing RLS). Nobody can insert, edit or delete them. The views return only what the reader's
   RLS allows; a Beta member sees no Alpha rows through any view.
8. **Imports.** An imported contact's existing `created` entry stays; its methods write no
   entries (rule 5). A later edit of an imported contact is recorded like any other.

### Handover

9. **Deactivating shows the open work.** The deactivate dialog lists the member's open work as
   counts ("12 deals · 3 inquiries · 4 properties · 27 tasks") and asks **"Give their work to"**
   with a picker of active members, defaulting to the person deactivating. A second choice, **"Keep
   it with them for now"**, deactivates without moving anything. With no open work, the dialog is
   the existing confirmation.
10. **One save, all or nothing.** Handing over and deactivating happen together; if either fails,
    nothing changes and the dialog shows the error.
11. **The handover is on every timeline.** Each moved deal, inquiry and property shows "Reassigned
    from A to B · broker deactivated". Tasks don't have a timeline entry of their own; they show
    under their deal as today.
12. **Left-behind work is an exception.** A new Exceptions section **"Owner deactivated"** lists
    open deals, inquiries and properties still assigned to a deactivated member, with a "Reassign"
    action per row (the existing owner picker). It also catches members deactivated before this
    module. Pending tasks of a deactivated member are counted in the section header and move with
    their deal when it is reassigned (A4).
13. **Pickers skip deactivated members.** Every owner and assignee picker offers active members
    only; a record already owned by a deactivated member shows their name with a "deactivated"
    label.
14. **No assignment emails for a handover.** Moving work in a handover or a bulk change sends no
    per-item "inquiry assigned" email; the new owner's next daily digest includes the work (A5).

### Bulk actions

15. **Select deals.** The deal list gets a checkbox per row and "select all on this page" (at most
    50, the page size; a filter narrows the list first). Owners and managers only; brokers see no
    checkboxes.
16. **Three actions** in a bar that appears with a selection: **Change owner** (active member
    picker), **Move to stage** (the agency's stages), **Add task** (title, type, due date and
    time, agency time). Each asks to confirm with the count ("Change the owner of 23 deals?").
17. **Result.** A `sonner` toast says what happened ("23 deals updated, 2 closed deals skipped");
    the selection clears and the list reloads. Each deal's timeline shows its own entry.
18. **Stage and status stay separate.** Moving closed deals is skipped (rule in AD-068); a terminal
    stage is refused: closing stays the close dialog's job (module review, 20261129000001).

## Screens

- **Contact timeline** (existing): two new entry kinds, contact details and contact method,
  rendered by `describeAudit` with old → new values, the same look as requirement entries.
- **Inquiry panel** (`inquiry-panel.tsx`): a collapsed **History** section below the details,
  "History (3)", opening a list of entries. Hidden when there are none.
- **Team settings** (`settings/team`): the deactivate dialog per rules 9–10, with the counts and
  the "Give their work to" picker; after saving, a toast with what moved.
- **Exceptions:** the **"Owner deactivated"** section per rule 12, in the existing layout.
- **Deal list** (`opportunity-list-table.tsx`): row checkboxes, a sticky action bar at the bottom
  at 390 px and above the table at 1280 px, the three action dialogs.
- **Deal timeline:** the handover reason on assignment entries ("· broker deactivated").

## Where it lives

- Migrations: `supabase/migrations/20261128000001_data_history.sql` (the three history triggers,
  the merge flag in `merge_contacts`, the six views and grants) and
  `20261128000002_member_handover.sql` (`deactivate_member`, `bulk_update_opportunities`, the
  `app.audit_reason` read in the existing assignment triggers). pgTAP
  `supabase/tests/database/107-data-history.sql` and `108-member-handover.sql`.
- `src/domain/timeline/audit-event.ts`: new kinds `contact_details`, `contact_method`,
  `inquiry_details`, `inquiry_assignment`, `inquiry_status`, and the handover reason on
  assignment kinds.
- `src/domain/inquiries/`: `getHistory(inquiryId, agencyId)`.
- `src/domain/members/`: `getOpenWork(membershipId, agencyId)` (the counts),
  `deactivateMember` calls the RPC.
- `src/domain/opportunities/`: `bulkUpdate(ctx, ids, change)` and its Zod schema.
- Exceptions: the new section in `src/domain/exceptions/` (or wherever the sections are built
  today) and `exceptions-page-client.tsx`.
- Server Actions: `settings/team/actions.ts` (`deactivateMember` takes the hand-to member),
  `opportunities/actions.ts` (`bulkUpdateOpportunities`), each with `requireRole`.
- UI: `src/components/domain/timeline/*`, `inquiries/inquiry-panel.tsx`,
  `opportunities/opportunity-list-table.tsx` and a new `opportunities/bulk-action-bar.tsx`, the
  team page's deactivate dialog.
- Keys under `timeline.*`, `inquiries.history.*`, `members.handover.*`,
  `opportunities.bulk.*` and `exceptions.ownerDeactivated.*` in both `messages/bg.json` and
  `messages/en.json`.
- Docs: AD-067 and AD-068 in `docs/decisions-log.md`; `docs/domain-model.md` §2.4 (audit row
  shapes, views), §3.4 (deactivation hands over work), §4 (the new Exceptions section), §5 (A1
  triggers, new invariants for handover and bulk), §6 (remove gap 2), migration count; BRD rows.
- Commands, code style and the mutation pattern: `AGENTS.md`.

## Success criteria

- **AC-1** Editing a seeded contact's last name and company in one save gives one timeline entry
  listing both changes with old and new values, my name and the time; saving again with no change
  adds nothing (FR-AUD-05).
- **AC-2** Adding a phone, making it primary and removing the old phone give three entries; the
  removed number is still readable on the timeline. Creating a new contact with two methods gives
  no method entries (FR-AUD-06).
- **AC-3** Merging two seeded duplicates writes only the existing `merged` entry, no method or
  details entries (pgTAP).
- **AC-4** Reverting a contact import deletes its contacts and writes no method entries (pgTAP).
- **AC-5** Reassigning an inquiry, editing its caller phone and dismissing it with a reason show
  three History entries on the inquiry panel with the old and new broker names, old and new phone,
  and the reason. Converting another inquiry shows one status entry (FR-AUD-07).
- **AC-6** Renaming a lead source after a source change leaves the old entry showing the old name.
- **AC-7** `SELECT * FROM deals_readable` as an Alpha broker returns Alpha deals with stage, owner,
  contact and source names; as a Beta broker it returns no Alpha row; `anon` can't select any view
  (pgTAP). Same for the other five views (FR-AUD-08).
- **AC-8** A member can't insert, update or delete `audit_log` rows (existing pgTAP still green);
  new rows have `performed_by` = the acting user.
- **AC-9** As the Alpha owner, deactivating the seeded broker with "Give their work to" the
  manager shows the counts, then moves every open deal, `new`/`contacted` inquiry, active property
  and pending task to the manager in one save; their closed deals and completed tasks are
  untouched; each moved deal's timeline says "Reassigned from … to … · broker deactivated"; the
  broker's membership is `deactivated` (FR-TEM-09).
- **AC-10** If the hand-to member is deactivated or in another agency, nothing changes (pgTAP).
  "Keep it with them" deactivates and moves nothing; the work then shows under "Owner deactivated"
  on Exceptions, and reassigning a deal from there moves its pending tasks too (FR-TEM-10).
- **AC-11** Owner and assignee pickers don't offer a deactivated member; a deal they own shows
  their name with "deactivated".
- **AC-12** As a manager, selecting 3 deals (one closed) and changing the owner updates 2, skips
  1, and says so in the toast; "Add task" on 2 deals creates one pending task on each, assigned to
  each deal's owner, and each deal's next action moves; a broker sees no checkboxes, and the RPC
  refuses a broker and a Beta deal id (pgTAP) (FR-OPP-17).
- **AC-13** BG and EN at 1280 and 390 px for the contact timeline, inquiry History, the
  deactivate dialog, the Exceptions section and the bulk bar; no hardcoded strings; no
  per-item assignment emails during a handover (Mailpit shows none).

**FR rows (BRD):** new FR-AUD-05 contact detail changes are logged with old and new values;
FR-AUD-06 contact methods added, removed and made primary are logged; FR-AUD-07 inquiry caller,
source, assignment and status changes are logged and shown on the inquiry; FR-AUD-08 read-only
views show each main table with names instead of ids, under the agency's access rules; FR-TEM-09
deactivating a member hands their open work to another member in the same save; FR-TEM-10 work
still owned by a deactivated member shows on Exceptions; FR-OPP-17 owners and managers change the
owner or stage of, or add a task to, selected deals at once.

## Testing strategy

- **pgTAP `107-data-history.sql`:** each history trigger writes the expected row shape; no row for
  a no-change update; `display_name` alone writes nothing; only the newly primary method writes a
  row; merge, cascade delete and the 60-second window write nothing; inquiry fields that must stay
  silent write nothing; old source and broker names are kept after a rename; every view filters
  by RLS (Alpha vs Beta), `anon` is refused, and each view returns the names it promises on seed
  data; `convert_inquiry`, `join_inquiry` and `merge_contacts` results are unchanged.
- **pgTAP `108-member-handover.sql`:** `deactivate_member` moves exactly the open work, leaves
  history rows alone, refuses a non-owner caller, self, the last owner, and a hand-to member who is
  inactive or in another agency, all with nothing changed; the reason lands in `metadata`;
  `bulk_update_opportunities` enforces the role, the 200 limit, same-agency ids, active owner,
  agency stage, skips closed deals, and inserts one task per deal so `next_action_at` follows.
- **Vitest (pure):** `describeAudit` for the new kinds and the handover reason, BG and EN, notes
  "edited", a removed method, the primary event, a dismissal with reason, "System" for a null
  performer; the bulk Zod schema (one change at a time, at most 200 ids, task fields); the open
  work counts formatter.
- **Service suite (local stack):** contact and method edits, inquiry edit, reassign and dismiss
  each leave the expected entry; `getHistory`, `getOpenWork` and `bulkUpdate` filter by agency;
  the actions return `ActionResult` and use `toActionError`.
- **E2E (Playwright):** edit a contact's name and remove a phone, see both on the timeline;
  reassign an inquiry, see it in History; as owner, deactivate the seeded broker handing work to
  the manager, see the manager's Today grow and the broker's deal timeline entry; as manager,
  bulk-change the owner of two deals. BG and EN, 1280 and 390 px.
- **Seed:** per agency, give the seeded broker at least one closed deal and one completed task
  (to prove history isn't moved), and a second broker to receive work.

## Boundaries

- Always: the `supabase-patterns` checklist for both migrations, triggers, RPCs and views; write
  AD-067 and AD-068 before the migrations; `security_invoker = true` on every view; filter by
  `agency_id` in code and in the RPCs; `requireRole` in the bulk action; update
  `docs/domain-model.md` and the BRD in the migration commits.
- Ask first: any further change to `merge_contacts`, `convert_inquiry` or `join_inquiry` beyond
  the merge flag; a new `audit_log` action or entity type; a screen that reads the views; storing
  notes or description text in history; history for any other table; letting managers deactivate
  members; bulk actions on other lists or bulk close or delete; changing the daily digest.
- Never: write `audit_log` from app code; set `next_action_at` from app code (tasks do it); make a
  view `security_definer` or grant it to `anon`; log `raw_payload`; backfill history; move closed
  deals, completed tasks or other history in a handover; let a member edit or delete history.

## Out of scope

History for tasks, notes, stages, lead sources, areas, members and profiles; undo or restore
from history; a global audit log screen or search; CSV export of the views; erasing a contact's
history (`gdpr`); changing the deal, property, listing or requirement audit; a "created" entry for
contacts made by hand; backfilling past edits; materialized views or a reporting schema
(`manager-insight`); cover during an absence and automatic routing (`lead-flow`); splitting a
leaver's work between several members in one save; moving work back on reactivation; bulk
actions on contacts, inquiries, properties or tasks; bulk close, archive or delete; a summary
email of a handover.

## Cut order if time runs short

1. `audit_readable` and `properties_readable` (the other four views stay).
2. Bulk **Add task** (owner and stage changes stay).
3. The inquiry History section on the panel (the triggers still record it).
4. Inquiry `subject` and `description` changes (caller, source, assignment and status stay).
5. Bulk **Move to stage**.

## Assumptions

- **A1** Brokers read a contact's timeline when they need an old number or name. Validate: pilot
  feedback; questions in §6 about lost numbers.
- **A2** Methods inserted within 60 seconds of the contact's creation belong to that creation.
  Validate: pgTAP covers the window; watch for a hand-added method missing from history.
- **A3** Recording that notes changed, without the text, is enough. Validate: no request in the
  pilot to see old notes.
- **A4** Handing all of a leaver's work to one person, and fixing the rest from Exceptions, is
  enough; nobody needs to split it in the dialog. Validate: count how often the "Owner
  deactivated" section is used right after a handover.
- **A5** The daily digest is enough notice for a handover; nobody needs an email per item.
  Validate: pilot feedback from the receiving broker.

## Open questions (for the plan)

1. **Creation window.** The 60-second window is simple but a guess. The alternative is a
   `create_contact` RPC that inserts the contact and its methods in one transaction and sets the
   skip flag; cleaner, but it changes the create path and the import. Decide after reading
   `ContactRepository.create` and the import service.
2. **Names in assignment entries.** The deal trigger stores emails in `metadata`; the inquiry
   trigger will store profile names. Check whether `describeAudit` should prefer names and fall
   back to emails for old rows, so both read the same.
3. **Where Exceptions sections are built.** Read how the existing sections are queried (service
   or RPC) and add "Owner deactivated" the same way; check it stays under the FR-LST-08 time
   budget at 2,000 deals.
4. **Who may deactivate.** FR-TEM-03 says the owner; confirm the current RLS and action match
   before the RPC copies the rule.
