# Business Requirements Document — BrokerCRM

> **Last updated:** 2026-12-10 (`manager-insight` rows added, built on its branch; planned rows come from `spec/`)
> **Purpose:** what the product must do, with stable IDs that plans, code and migrations
> reference. Product context is in `research/business-description.md`. Entities, states and rules
> are in `domain-model.md`. Reasons behind decisions are in `decisions-log.md`.

## 1. Summary and objectives

BrokerCRM is a Bulgarian-first CRM for residential real estate agencies. It ensures every
active opportunity has an owner, a next action and a complete history.

- Reduce lost and forgotten opportunities.
- Give brokers one daily work screen (Today).
- Give managers exception-based visibility without chasing status.
- Keep customer history with the agency when brokers leave.

## 2. Conventions

- **IDs are permanent.** Never renumber or reuse one. New requirements continue the numbering
  in their area (FR-XXX-NN); new areas get a new three-letter code.
- **Status:** every requirement below is done unless marked ⚠️ (partial) or ❌ (not done).
  A planned requirement is added with ❌ and its module id when that module's spec
  (`spec/<module-id>.md`) is approved, and becomes ✅ when the module is done.
- **User stories** (US-B/M/O/Tnnn) live in the module spec. The Sprint 0–6 stories are in
  git history and `archive/`.
- **Retired IDs** (schema-only rows, now described in `domain-model.md`): FR-AUT-06, FR-AUT-08,
  FR-SRC-01, FR-CON-01, FR-CON-02, FR-CON-12 (constraint dropped, AD-018), FR-INQ-01,
  FR-OPP-01, FR-OPP-13 (same as FR-TSK-07), FR-SET-01, FR-SET-05 (same as FR-LOC-01),
  FR-TSK-01, FR-STG-01, FR-STG-02 (same as FR-OPP-03), FR-ACT-01, FR-AUD-01.

## 3. Functional requirements

### FR-AUT: Authentication and tenancy (Sprint 0)

| ID | Requirement |
|----|------------|
| FR-AUT-01 | Email/password signup creates the agency and its owner membership atomically |
| FR-AUT-02 | Email/password login |
| FR-AUT-03 | ✅ Session management via Supabase Auth; `src/proxy.ts` refreshes the session on every request (AD-030, Sprint 6) |
| FR-AUT-04 | Auth callback route for email confirmation |
| FR-AUT-05 | Dashboard routes redirect unauthenticated users to login |
| FR-AUT-07 | No user can read or write another agency's data |

### FR-SRC: Lead sources (Sprint 1)

| ID | Requirement |
|----|------------|
| FR-SRC-02 | Default lead sources are seeded on agency creation, in the signup language |
| FR-SRC-03 | ✅ Settings page to add, rename, deactivate and reorder lead sources (reorder: module `app-polish`) |
| FR-SRC-04 | Inquiry and opportunity forms offer only active sources |
| FR-SRC-05 | Each source has a channel: portal, referral, website, phone, social, email, walk-in, other |

### FR-CON: Contacts (Sprint 1)

| ID | Requirement |
|----|------------|
| FR-CON-03 | Contact list with search and status filter |
| FR-CON-04 | Contact detail shows profile, contact methods and linked opportunities |
| FR-CON-05 | Create a contact (person or organization) with contact methods inline |
| FR-CON-06 | Edit a contact's name, type, notes and status |
| FR-CON-07 | Add and remove contact methods |
| FR-CON-08 | Person and organization have type-specific fields |
| FR-CON-09 | Display name is generated from first + last name, or company name |
| FR-CON-10 | ✅ Contact list is paginated, 50 per page with `?page=` and a pager (module `trustworthy-loop`) |
| FR-CON-11 | Contacts are archived (soft), not deleted |
| FR-CON-13 | Warn about likely duplicates (phone, email, similar name) before creating a contact (Sprint 2) |
| FR-CON-14 | Merge duplicates: the loser is archived and snapshotted in merge history (Sprint 2) |
| FR-CON-15 | ✅ International and landline phone numbers are accepted and stored as E.164 (AD-041, module `trustworthy-loop`) |
| FR-CON-16 | ✅ Contacts list tabs by role (Всички, Купувачи, Собственици, Наематели) with counts (AD-080, module `app-polish`) |
| FR-CON-17 | ✅ Each contact shows the temperature and responsible broker of its open deals; filters by both, including "Без отговорник" (AD-080, module `app-polish`) |
| FR-CON-18 | ✅ A contacts summary line: buyers, owners and contacts without a responsible broker (module `app-polish`) |

### FR-INQ: Inquiries (Sprint 1)

| ID | Requirement |
|----|------------|
| FR-INQ-02 | Inquiry inbox with status filter |
| FR-INQ-03 | Manual inquiry creation: caller info, source, subject, description |
| FR-INQ-04 | Status lifecycle: new → contacted → converted, or dismissed |
| FR-INQ-05 | ✅ Assign an inquiry to a broker, at creation, at conversion and later from the inbox and Exceptions (module `trustworthy-loop`) |
| FR-INQ-06 | Link an inquiry to an existing contact |
| FR-INQ-07 | Create a contact from inquiry data (prefilled) |
| FR-INQ-08 | Convert an inquiry into an opportunity linked to the inquiry and contact |
| FR-INQ-09 | Dismiss an inquiry with an optional reason |
| FR-INQ-10 | Original source data is preserved unchanged in `raw_payload` |
| FR-INQ-11 | ✅ Inquiry rows show caller, source, status, assigned broker's name and age (module `trustworthy-loop`) |
| FR-INQ-12 | External reference for portal IDs and other tracking numbers |
| FR-INQ-13 | ✅ Edit an inquiry and reassign it from the inbox and Exceptions; the card shows the assignee's name (module `trustworthy-loop`) |
| FR-INQ-15 | ✅ Join an existing open deal of the contact when converting an inquiry, instead of creating a second one (module `conversion-join`) |
| FR-INQ-16 | ✅ A joined inquiry appears on the deal timeline, marked as joined (module `conversion-join`) |
| FR-INQ-17 | ✅ Joining can schedule a call back for the deal's owner, who gets the usual assignment email (module `conversion-join`) |
| FR-INQ-14 | ✅ Inquiry caller phone and email are normalised, and the conversion duplicate check uses them (module `trustworthy-loop`) |
| FR-INQ-18 | ✅ The inquiry desk shows new today (still new), waiting over 1 hour (with the longest waiter) and conversion over 30 days; imports left out (module `work-views`, AD-069) |
| FR-INQ-19 | ✅ The desk shows the median time to first reply over 30 days against the agency's "Unassigned inquiry" target (module `work-views`) |
| FR-INQ-20 | ✅ The inquiry panel shows up to three matching properties per open buyer or tenant deal (max two) of a caller who is one known contact; none for an unknown or ambiguous caller (module `work-views`) |

### FR-OPP: Opportunities and pipeline (Sprint 1)

| ID | Requirement |
|----|------------|
| FR-OPP-02 | Several contacts and users can take part in one opportunity |
| FR-OPP-03 | Default pipeline stages are seeded for new agencies |
| FR-OPP-04 | Opportunity list with stage, type and temperature |
| FR-OPP-05 | Create an opportunity with type, stage, source, broker and primary contact |
| FR-OPP-06 | Detail page with stage, participants, linked inquiry and notes |
| FR-OPP-07 | Change an opportunity's stage |
| FR-OPP-08 | Add and remove participants with roles |
| FR-OPP-09 | Status: active, won, lost, nurture, archived |
| FR-OPP-10 | Temperature: hot, warm, cold |
| FR-OPP-11 | ✅ Filter by status, stage, type, broker and temperature (module `trustworthy-loop`) |
| FR-OPP-12 | Close as won, lost (reason required) or nurture, and reactivate |
| FR-OPP-14 | Keeps a reference to the inquiry it came from |
| FR-OPP-16 | ✅ The opportunity list is paginated, and contact pickers search the whole agency (module `trustworthy-loop`) |
| FR-OPP-15 | Optional expected value and currency |
| FR-OPP-17 | ✅ Owners and managers select deals on the list (up to 200, at most a page) and change their owner, move their stage or add a task to each; closed deals are skipped and counted; no email (module `data-history`, AD-068) |
| FR-OPP-18 | ❌ A deal board by stage (`?view=board`): a column per open stage with count and sum, cards coloured by next-action state, closed deals of the last 30 days in the terminal columns (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-OPP-19 | ❌ Dragging a card (or "Премести в…" on a phone) changes its stage; only the deal's owner or an owner/manager may (AD-084) (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-OPP-20 | ❌ A drop on a terminal stage closes the deal: won, or lost with a reason; the deal page's close uses the same rule (AD-084) (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |

### FR-STG: Pipeline stages (Sprints 1–2)

| ID | Requirement |
|----|------------|
| FR-STG-03 | Stage settings: add, rename, reorder, delete (guarded, see `domain-model.md` S2) |

### FR-TSK: Tasks and next actions (Sprints 1–2)

| ID | Requirement |
|----|------------|
| FR-TSK-02 | Create a task with title, type, due date and optional description |
| FR-TSK-03 | Opportunity detail shows pending, completed and overdue tasks |
| FR-TSK-04 | ✅ Complete a task with an outcome, and optionally schedule the next task or change stage, in one flow, on Today and the opportunity page (Sprint 6) |
| FR-TSK-05 | Status: pending, completed, cancelled |
| FR-TSK-06 | Overdue = pending and due date in the past |
| FR-TSK-07 | `opportunities.next_action_at` always equals the earliest pending task's due date |
| FR-TSK-08 | ✅ Edit, reschedule (presets: +1 h, tomorrow 09:00, +2 days, next Monday 09:00, agency time) and cancel (optional reason) a pending task, from Today and the opportunity page. Completed and cancelled tasks are final (Sprint 6) |
| FR-TSK-09 | ✅ Due dates entered in the app are read in the agency's timezone, not the server's (Sprint 6) |

### FR-TOD: Today screen (Sprint 2)

| ID | Requirement |
|----|------------|
| FR-TOD-01 | Broker sees new inquiries, overdue tasks, tasks due today and upcoming tasks |
| FR-TOD-02 | Broker sees at-risk opportunities (no next action) |
| FR-TOD-03 | Complete tasks and schedule the next action directly from Today |
| FR-TOD-04 | ✅ Owners and managers see their own work by default and switch to the agency's with a Mine / Agency toggle (`?scope=agency`, AD-044, Sprint 6) |
| FR-TOD-05 | ✅ Each task appears in exactly one Today section: overdue (before now), due today (now to agency midnight), coming up (Sprint 6) |
| FR-TOD-06 | ✅ A 7-day strip shows each day's pending tasks as dots and opens a day (`?day=`), keeping Overdue (module `work-views`) |
| FR-TOD-07 | ✅ Task-type tabs (all, calls, viewings, follow-ups) with counts filter Today's task cards (`?type=`); the summary line counts tasks, late, viewings and deals without a next step (module `work-views`) |
| FR-TOD-08 | ✅ A "Най-важно сега" card picks one item by a fixed order: an inquiry waiting over the target, the most overdue task, the next task today (module `work-views`) |

### FR-MGR: Manager exceptions (Sprint 2)

| ID | Requirement |
|----|------------|
| FR-MGR-01 | Exceptions dashboard, owner and manager only |
| FR-MGR-02 | Unassigned inquiries, at-risk and stale opportunities (7+ days by default; the thresholds are the agency's rules since `work-views`, FR-MGR-07) |
| FR-MGR-03 | Overdue tasks by broker, and workload per broker |
| FR-MGR-04 | ✅ Exceptions shows four tiles: critical, open (across N rules), snoozed (until the latest date) and the oldest open item (module `work-views`) |
| FR-MGR-05 | ✅ Exceptions filters by kind (deals, inquiries, tasks, properties) and by "Само моите" (`?kind=`, `?mine=1`); tiles and chips follow "Само моите" (module `work-views`) |
| FR-MGR-06 | ✅ A by-broker panel counts open items per member, "Без отговорник" last, and filters the page to one (`?broker=`) (module `work-views`) |
| FR-MGR-07 | ✅ Owners and managers switch each rule on or off and set its threshold and severity on `/settings/rules`; "Owner deactivated" is always on (module `work-views`, AD-070) |
| FR-MGR-08 | ✅ A deal item can be snoozed until a date up to 31 days ahead with a reason; it stays on the broker's Today, shows under "Отложени" and returns by itself or with "Върни сега" (module `work-views`, AD-071) |
| FR-MGR-09 | ✅ Exceptions shows open exclusive mandates expiring within N days (default 14, 1–60, attention), on the property's broker; not snoozable (module `property-deals`). `property-deal-rules.test.ts`, `property-deal-rules.integration.test.ts`, `view.test.ts` |
| FR-MGR-10 | ✅ Exceptions shows deposits paid N or more days ago with no preliminary contract (default 7, 1–60, critical), on the deal's owner; not snoozable (module `property-deals`). `property-deal-rules.test.ts`, `property-deal-rules.integration.test.ts`, E2E `property-deals.spec.ts` |
| FR-MGR-11 | ❌ Exceptions shows "Последни 12 седмици": the weekly average of open items, critical shaded, from daily snapshots; follows "Само моите" and the broker filter (AD-086) (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |

### FR-ACT: Notes and timeline (Sprint 3)

| ID | Requirement |
|----|------------|
| FR-ACT-02 | Add, edit, delete and pin notes on a contact or opportunity |
| FR-ACT-03 | One chronological timeline of notes, tasks, audit events and inquiries |
| FR-ACT-04 | Timeline on both contact and opportunity pages |
| FR-ACT-05 | Timeline loads more on demand |

### FR-AUD: Audit trail (Sprint 3)

| ID | Requirement |
|----|------------|
| FR-AUD-02 | Opportunity owner, stage and status changes are logged automatically |
| FR-AUD-03 | Contact archive and restore are logged automatically |
| FR-AUD-04 | Audit entries show readable names, not IDs |
| FR-AUD-05 | ✅ Contact detail edits (type, names, company; notes as "edited") are logged, one entry per save, and shown on the contact timeline (module `data-history`, AD-067) |
| FR-AUD-06 | ✅ Contact methods added, removed or made primary are logged; methods saved with a new contact, an import or a merge are not (module `data-history`, AD-067) |
| FR-AUD-07 | ✅ Inquiry caller, source, assignment and status changes are logged and shown under History on the inquiry panel; old names stay as they were (module `data-history`, AD-067) |
| FR-AUD-08 | ✅ Read-only views with names instead of ids for deals, tasks, contacts, inquiries, properties and the audit log, limited by the reader's RLS (module `data-history`, AD-067) |

### FR-PRF: User profiles (Sprint 4)

| ID | Requirement |
|----|------------|
| FR-PRF-01 | Every user automatically gets a profile |
| FR-PRF-02 | Users edit their own display name and language |
| FR-PRF-03 | ✅ Real names appear on timeline, notes, tasks and audit entries. A new signup's name falls back from display name to full name, then first and last name, then the email prefix (module `trustworthy-loop`) |
| FR-PRF-04 | A profile is visible only to its user and their colleagues (AD-029) |

### FR-TEM: Team and invitations (Sprint 4)

| ID | Requirement |
|----|------------|
| FR-TEM-01 | Team page: name, email, role, status, joined date |
| FR-TEM-02 | Owner changes member roles |
| FR-TEM-03 | Owner deactivates and reactivates members; history is kept |
| FR-TEM-04 | Owner can't deactivate themselves; an agency always keeps an owner |
| FR-TEM-05 | Invite members by email (magic link) |
| FR-TEM-06 | Accepting an invitation activates the membership |
| FR-TEM-07 | ✅ Pending invitations can be resent (once per 5 minutes) or cancelled (module `conversion-join`, AD-061) |
| FR-TEM-08 | No duplicate invitations or re-inviting existing members |
| FR-TEM-09 | ✅ Deactivating a member shows their open work and hands it to another active member in the same save, or keeps it with them; moved records say "broker deactivated" on their timelines; no email (module `data-history`, AD-068) |
| FR-TEM-10 | ✅ Open work still assigned to a deactivated member shows on Exceptions under "Owner deactivated" with a Reassign per row; pickers offer active members only (module `data-history`, AD-068) |

### FR-SRH: Global search (Sprint 4)

| ID | Requirement |
|----|------------|
| FR-SRH-01 | Command palette (⌘K / Ctrl+K) from any screen |
| FR-SRH-02 | Search contacts by name, phone or email |
| FR-SRH-03 | Search opportunities by title |
| FR-SRH-04 | Search inquiries by caller name or subject |
| FR-SRH-05 | Results only from the user's agency |
| FR-SRH-06 | A result opens the record |

### FR-SEC: Security hardening (Sprint 5)

| ID | Requirement |
|----|------------|
| FR-SEC-01 | A user has at most one active membership |
| FR-SEC-02 | Signup and invitation acceptance are atomic |
| FR-SEC-03 | Roles are validated before an invitation is sent |
| FR-SEC-04 | Only owners grant owner or manager roles; managers invite brokers |
| FR-SEC-05 | Every database function has a fixed `search_path` and explicit grants |
| FR-SEC-06 | Exploit regression tests block known attacks |
| FR-SEC-07 | ✅ The prod schema equals the repo migrations, with history; prod changes go only through migrations (AD-040, Sprint 6) |

### FR-TST: Test harness (Sprint 5)

| ID | Requirement |
|----|------------|
| FR-TST-01 | `supabase db reset` builds the full schema and seed data from scratch |
| FR-TST-02 | pgTAP tests prove tenant isolation on every table |
| FR-TST-03 | ⚠️ Vitest tests for business logic. Phone, timezone, validation and every service changed in `trustworthy-loop` are covered (tasks, inquiries, contacts, merge, opportunities, imports, search, timeline); the `agencies`, `lead-sources`, `members`, `notes` and `stages` services have no tests yet |
| FR-TST-04 | CI runs typecheck, lint, Vitest, pgTAP and the service integration suites on every pull request and push to `main` |
| FR-TST-05 | ✅ One command brings up the app with local Supabase and seeded logins on a local machine (AD-043, AD-048, Sprint 6) |
| FR-TST-06 | ✅ An E2E smoke test covers the core loop in `bg` and `en` at 1280 and 390 px (AD-043, Sprint 6) |

### FR-IMP: CSV import (Sprint 5)

| ID | Requirement |
|----|------------|
| FR-IMP-01 | Contacts: upload, map columns, validate, preview, commit idempotently |
| FR-IMP-02 | Inquiries: same, keeping original source, reference and date |
| FR-IMP-03 | Duplicates detected against the database and within the file |
| FR-IMP-04 | Import history: who, when, result |
| FR-IMP-05 | Revert within 7 days, removing only untouched records |
| FR-IMP-06 | Owner and manager only |

### FR-SET / FR-LOC: Settings and localization (Sprint 5)

| ID | Requirement |
|----|------------|
| FR-SET-02 | Agency timezone (default Europe/Sofia) defines "today" |
| FR-SET-03 | Agency default currency (EUR) |
| FR-SET-04 | Each user chooses `bg` or `en`; the choice follows them across devices |
| FR-SET-06 | ✅ Stages, lead sources and contact merge are restricted to owners and managers (AD-045, Sprint 6) |
| FR-SET-07 | ✅ The owner edits the agency profile: name, timezone and logo, shown in the sidebar and the daily email (AD-078, module `app-polish`) |
| FR-LOC-01 | ✅ Bulgarian is the default language everywhere, including errors and empty states (module `trustworthy-loop`) |
| FR-LOC-02 | Money is formatted with the agency currency and the user's locale |
| FR-LOC-03 | Date boundaries ("today", "overdue") use the agency timezone |
| FR-LOC-04 | ⚠️ Auth emails are sent in the user's language. The templates are Bulgarian only |

### FR-NTF: Notifications (module `reminders`)

| ID | Requirement |
|----|------------|
| FR-NTF-01 | A daily digest email on working days at about 08:00 agency time (AD-042) |
| FR-NTF-02 | An immediate email when an inquiry is assigned to you by someone else |
| FR-NTF-03 | Each user can turn off the digest |
| FR-NTF-04 | ✅ An in-app notification when someone else assigns you an inquiry, deal, task or property; none for your own action, imports or system writes (AD-076, module `app-polish`) |
| FR-NTF-05 | ✅ A bell with the unread count (9+), the newest lines (grouped by actor and kind within a minute), mark read and mark all read (module `app-polish`) |
| FR-NTF-06 | ✅ Each user turns each notification kind on or off; read notifications older than 90 days are purged (module `app-polish`) |
| FR-NTF-07 | ❌ A weekly report email on Monday at about 08:00 to owners and managers: last week against the week before, open exceptions with the top 3 rules, a row per member; each can turn it off (AD-087) (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |

### FR-RPT: Reports (module `manager-insight`)

| ID | Requirement |
|----|-------------|
| FR-RPT-01 | ❌ Табло KPI tiles (won deals and value, new inquiries, viewings, speed to first contact) for a week, month, quarter or year, against the period before (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-RPT-02 | ❌ Won deals by month for 12 months, with their value (AD-085) (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-RPT-03 | ❌ A cohort deal funnel: deals created in the period and how many reached a viewing, an offer, a deposit and won; steps never rise (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-RPT-04 | ❌ Inquiry sources: the period's inquiries by source and how many became a deal (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-RPT-05 | ❌ Portfolio health (60+ days on the market, no responsible broker) and workload today per member, each linking to its list (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-RPT-06 | ❌ A broker sees only their own figures, enforced in the database (AD-083) (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-RPT-07 | ❌ Отчети: a per-broker table with a total row, sortable, against the period before, no ranks (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |
| FR-RPT-08 | ❌ No commission figures anywhere (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |

### FR-SHL: App shell (module `app-polish`)

| ID | Requirement |
|----|------------|
| FR-SHL-01 | ✅ A global + Ново menu (inquiry, contact, deal, property, task), also on the N key |
| FR-SHL-02 | ✅ "Последно отворени" in the sidebar: the user's five most recently opened records they can still read (AD-077) |
| FR-SHL-03 | ✅ Light, dark or system theme per browser, with no flash on load (AD-079) |

### FR-PRP: Properties (module `properties`)

| ID | Requirement |
|----|------------|
| FR-PRP-01 | A property record: type, rooms, built-up and plot m², floor, construction, year, settlement (NSI EKATTE) and area, address, responsible broker, and a per-agency code such as #1042 (AD-056) |
| FR-PRP-02 | Sale and rent listings with a EUR price, at most one open per offer type; `/properties` lists them with filters (type, settlement, area, offer type, listing status, price, rooms, broker, archived) and a pager |
| FR-PRP-03 | Listing price and status changes are audited with both values; a closed or withdrawn listing is read-only |
| FR-PRP-04 | Buyer and tenant opportunities list candidate properties with a status (candidate, viewed, offered, rejected with an optional reason, selected); every change shows once on the opportunity and property timelines (AD-057) |
| FR-PRP-05 | Completing a viewing task with a property marks that link viewed, or creates it as viewed; it never moves a link back |
| FR-PRP-06 | Owners and managers keep the agency's areas per settlement; brokers pick them |
| FR-PRP-07 | Parties (owner, co-owner, representative, occupant) from existing or new contacts; ending a party keeps it as history |
| FR-PRP-08 | A seller or landlord opportunity has one subject property, picked or created from the deal |
| FR-PRP-09 | The property page shows its history (changes, listings, link changes, viewings, notes) and takes notes |
| FR-PRP-10 | ⌘K finds properties by code, address, area and settlement |
| FR-PRP-11 | A property with links, open listings or tasks is archived, not deleted; archiving withdraws its open listings; hard delete is owner/manager only |
| FR-PRP-12 | ✅ Properties tabs by listing state: Активни, С капаро, Сключени, Архив; each property in exactly one (module `app-polish`) |
| FR-PRP-13 | ✅ A price-change chip from the audit: the latest change of the shown listing in the last 30 days (module `app-polish`) |
| FR-PRP-14 | ✅ A buyer count per property from matching: open deals that fit and aren't linked yet, streamed in (AD-081, module `app-polish`) |
| FR-PRP-15 | ✅ A grid view of the same list (`?view=grid`): cards with art by type, status, price, €/m², owner and buyer count (module `app-polish`) |
| FR-PRP-16 | ❌ A printable seller activity report per property and range: days on market, price changes, matching buyers, done viewings by interest, offers; feedback only when ticked; never a buyer's name, phone or email (module `manager-insight`, built on `feat/manager-insight`; ✅ when the module closes) |

### FR-REQ: Requirements (module `requirements`)

| ID | Requirement |
|----|------------|
| FR-REQ-01 | ✅ A buyer or tenant opportunity records the client's search: budget in EUR (price or monthly rent), settlements and areas, property types, rooms, m², floor, construction, financing and free-text wishes (AD-059) |
| FR-REQ-02 | ✅ Each matchable criterion has a must-have flag; budget, location and type default to must-have when filled |
| FR-REQ-03 | ✅ Only buyer and tenant opportunities have a requirement, at most one each; a deal with one can't change to seller or landlord |
| FR-REQ-04 | ✅ Creating, changing and removing a requirement is audited; one save is one timeline entry with old and new values |
| FR-REQ-05 | ✅ A one-line summary of the requirement shows on the opportunity, the opportunities list and the contact |
| FR-REQ-06 | ✅ A requirement is read-only while its opportunity is won, lost or archived |
| FR-REQ-07 | ✅ One agency can't see or reference another agency's requirements or their locations |

### FR-MAT: Matching (module `matching`)

| ID | Requirement |
|----|------------|
| FR-MAT-01 | ✅ A buyer deal matches properties with an open sale listing and a tenant deal those with an open rent listing; active and reserved listings, deals that are active or nurture (AD-060) |
| FR-MAT-02 | ✅ Each criterion of the requirement gets a result (match, close, miss, unknown, n/a) and the match a score, computed when read |
| FR-MAT-03 | ✅ A must-have that is close or missed excludes the property; an unrecorded one keeps it, marked "?"; near misses on other criteria score half |
| FR-MAT-04 | ✅ Two-way: matches on the deal, and the buyer or tenant deals a property fits on the property |
| FR-MAT-05 | ✅ One click adds a match as a candidate from either side; the link is marked as from matches |
| FR-MAT-06 | ✅ Properties already linked to a deal are hidden by default and can be shown with their status; "not suitable" records a rejected link from a match |
| FR-MAT-07 | ✅ One agency can't see or match another agency's properties or deals |
| FR-MAT-08 | ✅ A match list returns in under 300 ms (p95) at 2,000 properties and 2,000 requirements |

### FR-LST: Smart lists (module `smart-lists`)

| ID | Requirement |
|----|------------|
| FR-LST-01 | ✅ Nine built-in lists of deals and inquiries (no next action, overdue, due today, hot with no touch, sellers to update, new matches, unassigned deals, new inquiries, unassigned inquiries), each computed when read with a live count (AD-062) |
| FR-LST-02 | ✅ Mine / Agency scope as on Today for owners and managers, brokers always mine; counts agree with Today and Exceptions |
| FR-LST-03 | ✅ Save the current opportunity or inquiry filters as a named list; the opportunity list gains source, next action, no touch for N days and has new matches |
| FR-LST-04 | ✅ Saved lists are personal; owners and managers can share one with the agency; a broker can't share, edit or delete a shared list; at most 50 per member |
| FR-LST-05 | ✅ Work through an opportunity list one deal at a time with a queue bar (position, Next, Skip, Previous, Exit) |
| FR-LST-06 | ✅ Inquiry lists keep their row actions (convert, dismiss, mark contacted, reassign) and the count updates |
| FR-LST-07 | ✅ One agency can't see another agency's lists, rows or counts |
| FR-LST-08 | ⚠️ A list page and a queue step return in under 300 ms (p95), and the overview with every count in under 1 s, at 2,000 deals, 2,000 requirements, 2,000 properties and 5,000 inquiries. Met except the accepted exception: the `new-matches` page, its queue step and the overview on Agency scope at 2,000 deals take ~1.1–1.4 s (AD-062); on Mine about 30× less |
| FR-LST-09 | ✅ Overview, list page and queue bar work in Bulgarian and English at 1280 and 390 px |

### FR-PIM: Property import (module `property-import`)

| ID | Requirement |
|----|------------|
| FR-PIM-01 | ✅ Properties: upload a CSV, map columns from Bulgarian and English headers, validate, preview, commit on the AD-034 pipeline. AC-1: `property-import-fixtures.integration.test.ts` (both encodings, 20 committed), E2E `settings-import.spec.ts` (four projects) |
| FR-PIM-02 | ✅ A row becomes a property with the same rules as the property form (type, rooms, m², floor, construction, location). AC-1: `property-resolvers.test.ts`, `property-row-mapper.test.ts` (through the property Zod schema), the fixtures test, edge rows 14–16 |
| FR-PIM-03 | ✅ Settlement resolved by name (Bulgarian or English, without `гр.`/`с.`) or EKATTE code; ambiguity narrowed by municipality or province, never guessed. AC-3: `property-validation.test.ts`, `property-import.integration.test.ts` (validation), edge rows 1–3 and 17 |
| FR-PIM-04 | ✅ `sale_price` and `rent_price` create sale and rent listings in EUR; BGN amounts converted at 1.95583 and counted in the preview. AC-2: `property-resolvers.test.ts`, `property-import.integration.test.ts` (commit: sale and rent listings, €613.55), E2E preview line |
| FR-PIM-05 | ✅ Unknown areas are created per settlement, shared by the file's rows, listed in the preview and can be unticked. AC-4: `property-import.integration.test.ts` (validation, commit, unticked area), fixtures test (unticked "Витоша" from the preview), `area-similarity.test.ts`, E2E |
| FR-PIM-06 | ✅ The owner is matched by phone or email or created as a new contact, linked as an `owner` party; an unparseable phone makes the row invalid. AC-5: `property-import.integration.test.ts` (owners, shared new owner at commit), `101-property-import-commit.sql`, edge rows 8, 9, 13, 19 |
| FR-PIM-07 | ✅ Duplicates by `external_ref` (always skipped) and by settlement plus normalised address (skip or create), re-checked at commit; a re-run creates nothing. AC-6: `100-property-import.sql` (address key and function), `101-property-import-commit.sql` (`db_recheck`, `create`), `property-import.integration.test.ts` (re-run, address and in-file duplicates) |
| FR-PIM-08 | ✅ Imported properties are normal properties: in `/properties`, ⌘K and matching right after the commit. AC-7: fixtures test (seeded buyer's `match_properties`), E2E (list and ⌘K) |
| FR-PIM-09 | ✅ Revert within 7 days deletes only untouched properties, their listings and parties, unworked imported owners and unused new areas. AC-8: `102-property-import-revert.sql` (one kept case per kind of work), `103-property-import-review-fixes.sql`, `property-import.integration.test.ts` (revert), E2E counts |
| FR-PIM-10 | ✅ Owner and manager only; jobs, settlements' areas, members and contacts come only from the caller's agency. AC-9: `100`/`101`/`102` pgTAP (broker, `anon`, other agency refused), `actions.test.ts` (broker refused), `property-import.integration.test.ts` (Beta's areas, members, contacts never matched). AC-10: E2E in bg and en at 1280 and 390 px; scale run in AD-064 |

### FR-COM: Calls and messages (module `phone-loop`)

| ID | Requirement |
|----|------------|
| FR-COM-01 | ✅ Every phone shown on the inquiry card, the contact page, a deal's primary contact and contact participants, and Today's call tasks is a Call link (`tel:` E.164); a mobile number or a saved Viber/WhatsApp method also gets Viber (`viber://chat?number=`) and WhatsApp (`wa.me`); an email is a `mailto:` link. Real `<a href>`, ≥ 44 px at 390 px, named for screen readers. AC-1: `contact-links.test.ts(x)`, `task-card.test.tsx`, E2E `core-loop.spec.ts` (four projects) |
| FR-COM-02 | ✅ Coming back to the app after a Call, Viber or WhatsApp tap (hidden ≥ 5 s, within 2 h) asks "Did you reach <name>?" and one save logs the call (a completed `call`/`email` task with its channel) and the next action; on a desktop a "Log the call" toast opens it. "Not now" writes nothing. A pending call of mine is completed instead of logging a second one; on a deal the stage can change; a deal left with no next action is warned about. AC-2, AC-5, AC-8: `use-call-intent.test.ts`, `post-call-*.test.ts(x)`, `calls/service.integration.test.ts`, E2E |
| FR-COM-03 | ✅ "No answer" prefills the outcome and offers a retry (in 1 h, today 18:00 before 17:00 agency time, tomorrow 09:00, none); the retry is a pending call on Today. AC-2: `post-call-state.test.ts`, `calls/service.integration.test.ts`, E2E |
| FR-COM-04 | ✅ An inquiry records its first contact time once (`contacted_at`, by trigger: first logged call, "Mark contacted" or conversion); the card shows "Contacted after …", the last call and a pending retry; an inquiry's calls follow it to the deal on conversion or join and appear on the deal timeline with their channel. AC-3, AC-4, AC-6, AC-9: `106-phone-loop.sql`, `call-summary.test.ts`, `inquiry-call-line.test.tsx`, `timeline-entry.test.tsx`, E2E |
| FR-COM-05 | ✅ "Log call" by hand (inquiry card menu, opportunity and contact page headers) with a channel picker, for inbound calls and calls made outside the app; on a contact page the call goes on its one active deal, or a picker when it has several. AC-7 (another agency's inquiry refused): `106-phone-loop.sql`, `calls/service.integration.test.ts`; `call-targets.test.ts`, `post-call-sheet.test.tsx` |

### FR-VIE: Viewings (module `property-deals`)

| ID | Requirement |
|----|------------|
| FR-VIE-01 | ✅ A viewing of a buyer or tenant deal's property is scheduled from the deal or the property with attendees (the client by default, the owner, other contacts, members) and exactly one viewing task, which drives its time and broker; scheduling adds the missing candidate link (AD-073). AC-1: `111-viewings.sql`, `viewings/service.integration.test.ts`, `attendees.test.ts`, E2E `properties.spec.ts`, `property-deals.spec.ts` |
| FR-VIE-02 | ✅ A viewing is completed with interest (required) and feedback, marked no-show, or cancelled; a scheduled viewing's task never completes plainly, and a closed viewing is read-only. AC-2: `111-viewings.sql`, `viewings/validation.test.ts`, `tasks/viewing.integration.test.ts`, `viewing-task.test.ts`, E2E |
| FR-VIE-03 | ✅ A done viewing marks the link `viewed` (L13) and proposes a follow-up task, by default the next agency day at 10:00. AC-3: `viewings/follow-up.test.ts`, `opportunity-properties/viewed.test.ts`, `viewings/service.integration.test.ts`, E2E |
| FR-VIE-04 | ✅ Viewing tasks from before the module are viewing records (`migrated`), created once; a task without a property or a due date stays a plain task. AC-4: `111-viewings.sql` (`backfill_viewings_from_tasks`) |
| FR-VIE-05 | ✅ The built-in Smart List "Огледи без обратна връзка" lists scheduled viewings whose time has passed. AC-9: `114-smart-list-property-deals.sql`, `smart-lists/built-in.test.ts`, `url-filter.test.ts` |

### FR-OFF: Offers and deposit (module `property-deals`)

| ID | Requirement |
|----|------------|
| FR-OFF-01 | ✅ Offers and counter-offers on a buyer or tenant deal's property: the client's first, then alternating; one pending offer per link; a decided offer is read-only (AD-074). AC-5: `112-offers.sql`, `offers/service.integration.test.ts`, `offers/chain.test.ts`, E2E `property-deals.spec.ts` |
| FR-OFF-02 | ✅ The first offer moves the link `candidate \| viewed → offered`, never backwards. `112-offers.sql`, `offers/service.integration.test.ts` |
| FR-OFF-03 | ✅ Accepting an offer selects the property for the deal, and is refused while another property is selected; the deal's stage and status don't move. `112-offers.sql`, `offers/service.integration.test.ts`, E2E |
| FR-OFF-04 | ✅ An accepted sale offer records the deposit (amount and paid date) and later the preliminary contract date; a broker sets each once, an owner or manager corrects it; the deposit reserves the listing. AC-6: `112-offers.sql`, `offers/validation.test.ts`, `offers/service.integration.test.ts`, E2E |
| FR-OFF-05 | ✅ Offers show on the buyer deal, the seller's deal, the property and both timelines. `offers/repository.test.ts`, `timeline-entry.test.tsx`, `timeline/property.integration.test.ts` |
| FR-OFF-06 | ✅ The built-in Smart List "Оферти чакащи отговор" lists pending offers, oldest first. AC-9: `114-smart-list-property-deals.sql`, `smart-lists/built-in.test.ts` |

### FR-MAN: Mandates (module `property-deals`)

| ID | Requirement |
|----|------------|
| FR-MAN-01 | ✅ A listing has at most one open exclusive or non-exclusive mandate, with a start, an expiry (required when exclusive) and who signed it (AD-075). AC-7: `113-mandates.sql`, `mandates/validation.test.ts`, `mandates/service.integration.test.ts`, E2E `property-deals.spec.ts` |
| FR-MAN-02 | ✅ Renewing ends the open mandate today and adds a new one, so the history stays; closing or withdrawing the listing ends it. `113-mandates.sql`, `mandates/summary.test.ts` |
| FR-MAN-03 | ✅ The property's responsible broker gets one reminder task 14 days before expiry at 10:00 agency time; a new expiry moves it and ending the mandate cancels it. AC-8: `113-mandates.sql`, `mandates/service.integration.test.ts` |
| FR-MAN-04 | ✅ The property header shows its open mandate ("ексклузивен до 20 февруари"); the Договор section lists current and past mandates. `mandate-chip.test.tsx`, E2E |

## 4. Non-functional requirements

| ID | Requirement | Priority |
|----|------------|----------|
| NFR-02 | No cross-agency data leakage, proven by automated tests | Must |
| NFR-06 | Responsive layout: desktop-first, usable on a phone | Should |
| NFR-07 | Pages load in under 3 seconds on a standard connection | Should |

Engineering rules (former NFR-01, 03, 04, 05, 08: RLS on every table, strict TypeScript, Zod
on all input, Server Actions for mutations, `updated_at` triggers) are enforced through
`AGENTS.md` and the test suites.

## 5. Deferred items

What gets built next, and in which order, is the capability map in `SPEC.md`. Items that are
not modules there:

| Item | Target | Notes |
|------|--------|-------|
| Retention purge job | Module `gdpr` | Purge reverted import rows and soft-deleted data |
| Opportunity import | Backlog | No evidence; property import matters more for onboarding |
| `pg_trgm` to the `extensions` schema | Module `gdpr` (hardening) | Supabase advisor finding; touches the duplicate-detection functions |
| Offline draft and retry | Post-pilot | Mobile form resilience |

Known gaps in the built product are listed in `domain-model.md` §6.
