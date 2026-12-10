# Decisions

Decisions that still shape the code. Before changing something an AD covers, read it; to change
the decision, add a new AD that supersedes it (don't edit an Accepted one). Code, migrations and
specs cite these IDs. History before 2026-10-29: `docs/archive/` and git.

**New AD:** next free number, then `Status`, `Decision`, `Why`, and `Revisit if` when there is a
trigger. Two to six lines. Status is Proposed, Accepted or Superseded by AD-NNN.

---

## Product

### AD-039: Full agency system, not a follow-up layer
**Accepted** (founder, 2026-10-28). BrokerCRM replaces the agency's listing tool rather than
sitting next to it, with follow-up discipline as the edge. Committed modules, pilot gate and
non-goals: `SPEC.md` §1–3. Evidence sets the order of committed modules, not whether they are
built. Bulgaria first; residential sales agencies with 2–30 brokers; pricing hypothesis €20 per
broker per month, all modules included.
**Why:** Bulgarian agencies buy property-first (`docs/research/crm-competitive-gap-analysis.md`).

### AD-047: Module-based agent-skills workflow
**Accepted** (founder, 2026-10-29). `/feature-ideas` → `/spec` → `/plan` → `/build` →
`/review` → `/ship`, one module at a time, no sprints. `SPEC.md` is the single product file,
`spec/<module-id>.md` per module, `tasks/` for the active module only. The AGENTS.md Definition
of Done overrides the plugin's.

### AD-048: Local-only development
**Accepted** (founder, 2026-10-29). Development runs only on the founder's machine with Docker
Desktop; `npm run stack:up` doesn't start dockerd. CI still runs typecheck, lint, Vitest, pgTAP.
**Revisit if:** we develop in cloud sessions again.

### AD-054: €15 per broker per month
**Accepted** (founder, 2026-11-03). Pricing hypothesis is €15 per broker per month, all modules
included, billed per broker in the agency. Replaces the €20 in AD-039; the rest of AD-039 stands.
**Why:** below OptiEstate (€22 with website and portals), inside the local €0–32 range.
**Revisit if:** pilot agencies push back on per-broker pricing (flat per-agency fee, N-12).

### AD-055: alo.bg first for portal syndication
**Accepted** (founder, 2026-11-03). `syndication` publishes to alo.bg first, on its open import
spec. imot.bg, homes.bg and OLX follow once prod is live (`go-live` done).
**Why:** alo.bg is the only portal with a public import format; the others need agreements.

## Stack and platform

### AD-002: Next.js + Supabase + Tailwind + shadcn/ui
**Accepted.** Next.js (App Router, now 16) on Vercel, Supabase for Postgres, auth and RLS.
**Why:** native RLS, SQL-first, simple ops, low cost.

### AD-030: `src/proxy.ts` refreshes the session only
**Accepted.** Next 16 replaced middleware with the proxy; it refreshes the Supabase session.
Authorization lives in Server Component layouts and RLS.

### AD-040: Production changes go through migrations only
**Accepted** (founder, 2026-10-28). Prod (`emflwmivjachbnaqumnn`) history was baselined with
`migration repair` and now equals the repo. Never change prod schema outside a migration.
**Revisit if:** a parity check finds unexplained drift.

### AD-043: Local QA stack and E2E smoke
**Accepted.** `npm run stack:up` runs local Supabase and writes `.env.local`; `npm run test:e2e`
runs the Playwright core loop in bg and en at 1280 and 390 px. Service integration tests run
against the same stack as the seeded users. (Its cloud-session part is superseded by AD-048.)
`npm run test:services` switches them on and prints coverage, not gated; plain `npm run test` skips
them. They refuse a non-local URL, and each suite deletes its own rows with the service role.

## Tenancy, security and roles

### AD-001: Records are visible to the whole agency
**Accepted.** Every member sees every record in their agency; one RLS policy per table.
Assignment and Today scope are UI defaults, not visibility (see AD-044).
**Revisit if:** pilot agencies need "own records only".

### AD-004: RLS through SECURITY DEFINER helpers
**Accepted.** Policies call `current_agency_id()` / `current_user_role()` and never query
`agency_memberships` inline (that recursed). Template: `supabase-patterns` skill.

### AD-027: Atomic tenant provisioning
**Accepted.** Sign-up calls one SECURITY DEFINER RPC, `create_agency_with_owner(name, locale)`,
which creates the agency, owner membership and localized default seeds in one transaction.

### AD-028: Explicit function grants
**Accepted.** Revoke EXECUTE from `PUBLIC, anon, authenticated` on every function, then grant
only the RPCs the app calls. Internal helpers are not callable over REST.

### AD-023 / AD-029: `profiles` without `agency_id`, visible to colleagues
**Accepted** (AD-029 revises AD-023). `public.profiles` is created by a trigger on
`auth.users`, has no `agency_id` and no INSERT policy, and is visible to the user and to
colleagues via `shares_agency_with()`.

### AD-024: Invitations through `admin.inviteUserByEmail()`
**Accepted.** A Server Action uses the service-role client (`src/lib/supabase/admin.ts`) to invite
and creates an `invited` membership; the auth callback activates it. The invite creates the auth
user immediately, so the membership is written after the call.

### AD-045: Configuration and merge are owner/manager only
**Accepted** (founder, 2026-10-28). Stages, lead sources and contact merge need owner or manager:
`requireRole(ctx, CONFIG_ROLES)` in actions, hidden in the UI, and RLS on `stages`,
`lead_sources` and `merge_history` writes.
**Open:** a merge is a series of ordinary edits, so RLS blocks only its history row. An atomic,
role-checked merge RPC is in the `SPEC.md` ideas backlog. Answered by AD-050.

### AD-050: Conversion and merge are atomic RPCs
**Accepted** (2026-10-30). `convert_inquiry` and `merge_contacts` do all their writes in one
transaction, as SECURITY INVOKER so RLS and audit triggers still apply. `merge_contacts` checks the
role itself, and both refuse another agency's rows. Validation that needs TypeScript (phone
normalising, assignee check) stays in the service. Failures surface through `rpcFailure()`.
**Why:** checking each write's error would report a failure but leave a half-done merge or a
stranded contact and opportunity, and a retry would then duplicate them.
**Revisit if:** either flow needs work outside the database in the same step.

## Domain

### AD-008: Contacts are persons or organizations
**Accepted.** `contacts.type`; persons use first and last name, organizations `company_name`.
`display_name` is generated.

### AD-009: Four opportunity types
**Accepted.** buyer, seller, landlord, tenant; one shared pipeline.

### AD-006 / AD-007: Stages and lead sources are per-agency tables
**Accepted.** Seeded on provisioning, editable in Settings (owner/manager, AD-045).

### AD-012: Phones stored as E.164, emails lowercase
**Accepted.** Normalized in validation via `normalizePhone()` / `normalizeContactMethodValue()`;
the database doesn't enforce the format. Viber and WhatsApp use the same normalization.

### AD-041: International phone parsing with libphonenumber-js
**Accepted.** `libphonenumber-js` (min
metadata), BG default region, behind the same `normalizePhone()` signature. Landlines and foreign
numbers become valid; unparseable numbers are still rejected. BG numbers must pass `isValid()` or
have 9 national digits, which AD-012 accepted and stored data holds; foreign ones only
`isPossible()`, because min metadata lags new ranges abroad and rejecting a real caller costs more
than storing a typo.
**Revisit if:** bundle size hurts mobile.

### AD-049: A new inquiry assignee must be an active agency member
**Accepted.** Any member may assign (AD-001), and `assigned_to` only references `auth.users`, so
`InquiryService` checks a new assignee against the agency's active members on create, update and
convert. Leaving a deactivated assignee in place is allowed, so an edit doesn't force a reassign.
**Revisit if:** a database check covers every assignable table.

### AD-018: Contacts may share a phone or email
**Accepted.** No unique constraint on `contact_methods`; the duplicate warning ("create anyway")
is the defence. Spouses and colleagues share numbers.

### AD-015 / AD-017: Duplicates and merge
**Accepted.** Similar names found with `pg_trgm` on `display_name`. Merge picks a winner, moves
all related records to it, archives the loser and stores its pre-merge state in `merge_history`.

### AD-013: Task type is a CHECK-constrained text column
**Accepted.** A small fixed set; no lookup table.

### AD-014: Completing a task needs an outcome; the next step is prompted, not forced
**Accepted.** `completeWithNext` requires `outcome`; next task and stage change are optional.
An opportunity left with no pending task shows as at-risk.

### AD-046: Pending tasks are editable; completed and cancelled are final
**Accepted.** Any member can edit, reschedule or cancel a pending task; anything else throws
`errors.task_not_pending`. The cancel reason goes in `tasks.outcome`. Reschedule presets are
computed in agency time. `next_action_at` changes only through the trigger.
**Revisit if:** reports need cancel reasons apart from outcomes.

### AD-044: Today defaults to "mine"
**Accepted** (founder, 2026-10-28). Owners and managers get a Mine / Agency toggle
(`?scope=agency`); a broker always gets their own. Exceptions stays agency-wide.
**Revisit if:** managers ask for a per-broker filter.

### AD-016: Exceptions is a role-gated route
**Accepted.** `/exceptions` is owner/manager only, checked in the Server Component.

### AD-019 / AD-021: Notes table; the timeline is assembled on read
**Accepted.** One `notes` table with `contact_id` and/or `opportunity_id` (at least one). The
timeline merges notes, tasks, inquiries and audit events at read time; no activity table.

### AD-020: `audit_log` is written by triggers only
**Accepted.** AFTER UPDATE triggers on `opportunities` and `contacts`; the app only reads it and
RLS denies inserts from members.

### AD-026: Global search with Postgres full-text search
**Accepted.** Weighted `tsvector` columns kept by triggers (contacts include their contact
methods via a cascading trigger), `'simple'` config for Bulgarian, plus `pg_trgm`.

### AD-037: EUR is the currency
**Accepted.** EUR by default in `agencies.settings` and `opportunities.currency`, formatted with
`useFormatter`. Historical BGN values stay as stored.

### AD-056: Property, listing, parties and opportunity link are separate tables
**Accepted** (founder, 2026-11-03, `spec/properties.md`). `properties` is the physical asset; `listings`
holds sale or rent, price and status (one open listing per offer type); `property_parties`
links contacts with a role and an end date; `opportunity_properties` links opportunities as
`subject` (seller, landlord) or `candidate` (buyer, tenant, with a status). Location is a global
EKATTE `settlements` table plus agency-managed `areas`. No owner or price column on `properties`.
**Why:** mandates, syndication and matching attach to listings and exact areas without a split
migration; several parties and both deal sides stay possible (business brief data rules).

### AD-057: How the property model is enforced
**Accepted** (founder, 2026-11-03, Checkpoint 1 of `tasks/plan.md`). Rules sit in the database: `CHECK`s
for rule 3 and prices, partial unique indexes (one open listing per offer type, one `selected` and
one `subject` per opportunity, one open party per contact), and triggers for the code, audit and
rules 5, 7 and 8. Every reference between agency rows is a composite `(agency_id, x_id)` foreign
key, so a guessed id from another agency is refused (hence `UNIQUE (agency_id, id)` on contacts and
opportunities). A linked property or a used area can't be deleted (`RESTRICT`): archive or
deactivate. `code` comes from `agencies.property_code_seq` (first code 1001). A link status change is
one `opportunity` audit row with `field_name = 'property_link'`, read by both timelines. Settlements
come from the NSI EKATTE export through `scripts/ekatte/build-settlements.ts` with our own
Transliteration Act 2009 names; a contact merge moves property parties (C4).
**Why:** the data model is the module's main risk (`SPEC.md` §7); the strongest layer keeps
`matching`, `mandates` and imports honest without re-checking in each service.

### AD-058: Links and listings are fixed to their property; party history outlives contact deletes
**Accepted** (founder asked for the review fixes, 2026-11-04, Checkpoint 3 of `tasks/plan.md`). Members may update only a
link's `status` and `rejected_reason` and a listing's `price` and `status`: column `UPDATE`
privileges, not a trigger, so moving a link or listing to another property (past the archived
check, unaudited) is refused before any rule runs. A contact who is or was a property party
can't be deleted (`NO ACTION`, so an agency delete still cascades), and `import_revert` counts a
party as work (AD-036). The link audit trigger skips a removal while its agency is being deleted.
**Why:** the review found that an agency with links couldn't be deleted, that a plain `UPDATE`
could re-point links and listings, and that a contact delete erased the ownership history the
spec keeps.

### AD-059: Requirements have one write path and one audit row per save
**Accepted** (founder, 2026-11-05, Checkpoint 1 of `tasks/plan.md`).
Only two `SECURITY DEFINER` RPCs write `requirements` and `requirement_locations`:
`save_requirement` (row and locations in one transaction) and `remove_requirement`, each checking
the agency, the deal type (buyer/tenant) and status (`active`/`nurture`). Members get `SELECT`
only, as for `notification_deliveries` (E2), departing from AD-050's `SECURITY INVOKER` RPCs. The
row keeps `location_keys`, a sorted snapshot of its locations, so `CHECK`s count a location (rules
2, 4) and the audit trigger diffs a save from the row alone. Audit follows the property link
(AD-057): one `opportunity` row, `field_name = 'requirement'`, `metadata = { event, changes }` with
location names in both languages; no new `entity_type`. Triggers refuse a requirement on a seller
or landlord deal and that type change on a deal that has one; composite FKs as in AD-057.
**Why:** `matching` reads these rows as the truth, and a single writer is what makes "one save,
one timeline entry" true; direct writes could change locations unaudited.
**Revisit if:** `matching` needs locations in another shape, or imports need a second writer.

### AD-060: Matching is computed on read, by one SQL function
**Accepted** (founder, 2026-11-06, plan approval of `tasks/plan.md`). Refines `spec/matching.md`.
- **Read-time, no match table.** A match is computed when it is read from `requirements`,
  `properties`, `listings` and `opportunity_properties`; nothing is cached or kept in sync.
- **Rules in `match_evaluate` only.** `match_evaluate(requirements, properties, listings) RETURNS
  jsonb` is `LANGUAGE sql IMMUTABLE PARALLEL SAFE` and reads only its arguments. It returns
  `{ score, listed, criteria }`. The tolerances (10% on price and m², ±1 room) are constants in
  its body. No copy of a rule exists in TypeScript: `criteria.ts` only maps the jsonb to chips.
- **Two list functions.** `match_properties` (deal → properties) and `match_opportunities`
  (property → deals) are `LANGUAGE sql STABLE SECURITY INVOKER`, so RLS applies (AD-050), and
  also filter by `current_agency_id()`. One call returns the page, `total_count` and
  `unlinked_count`. Names are resolved in the service, so SQL carries no locale.
- **Location from `requirements.location_keys`** (AD-059): a property matches when its
  `settlement_id` or `settlement_id:area_id` is a key; `unknown` when the settlement is listed
  only with areas and the property has none.
- **Order:** reserved listings after all active ones, then score, then recency, then id (stable
  paging).
- **`opportunity_properties.source`** (`manual | match | viewing`, default `manual`) is set on
  insert only; the column `UPDATE` grant stays `(status, rejected_reason)` (AD-058). A member could
  send `match` on insert: accepted, because it only feeds a measurement (assumption A1) and no
  rule depends on it. The viewing trigger writes `viewing`.
- **Built as:** the property side is one section for all open listings (titled buyers, tenants or
  both by their offer types), not one per offer type, so the list function needed no type
  filter. A page past the end of a list returns the first page instead of an empty one.
  "Not suitable" inserts a `rejected` link (`rejectFromMatch`); no new table or column.
**Why:** the rules are the module's risk; one pure function means one place to review, test and
tune, and the same call serves both directions and `smart-lists`. Read-time matching can't go
stale when a price or a requirement changes.
**Revisit if:** the speed target (300 ms p95 at 2,000 + 2,000 rows) is missed and an index is not
enough, or `smart-lists` needs counts across all deals.

## Import

### AD-034: Chunked import pipeline
**Accepted.** The client parses the CSV and stages 500-row chunks into `import_rows` (Server
Action bodies max 1 MB), the server validates, and the client loops batch-commit RPCs until
`remaining = 0`.

### AD-035: Inquiry idempotency key
**Accepted.** Unique `(agency_id, source_id, external_ref)` on `inquiries`; re-imports and future
portal feeds skip exact duplicates.

### AD-036: Import revert within 7 days, untouched records only
**Accepted.** The revert deletes only imported records nobody has worked on: a contact with no
edit, note, task, opportunity, participant, inquiry or merge since the import, an inquiry with
no edit or conversion. The note an import row brought in isn't work unless edited. Rows that
created a record become `reverted` or `revert_skipped`. The edit guard on contacts goes beyond
`spec/trustworthy-loop.md` rule 10 because the confirmation dialog promises it.

## i18n

### AD-031: next-intl without locale routing
**Accepted.** `NEXT_LOCALE` cookie, set from `profiles.locale`; Bulgarian is the default. Every key
in both `messages/bg.json` and `messages/en.json`.

### AD-032 / AD-033: Errors travel as i18n keys
**Accepted.** Zod messages and `DomainError.code` are i18n keys; `toActionError()`
(`src/lib/actions.ts`) translates them on the server. RPCs return keys too, since they can't see
the request locale. Repository failures throw `errors.loadFailed`, `saveFailed` or `deleteFailed`
with the database message as the log-only detail; any other error becomes `errors.unexpected`
and is logged, so raw English never reaches the UI. Supabase Auth messages go through
`authErrorKey()`. `src/lib/i18n-keys.test.ts` fails on a key missing from the message files.

### AD-038: "Сделка" for opportunity
**Accepted.** Bulgarian UI uses "Сделка", not "Възможност". Glossary: `crm-domain-model` skill.

## Notifications

### AD-025 / AD-042: Email reminders via a Vercel Cron route and Resend
**Accepted** (founder, 2026-10-28; AD-042 replaces AD-025's pg_cron + Edge Function mechanism).
Email only. A Vercel Cron Route Handler reuses the TypeScript services (pg_cron + `pg_net`
calling the route is the fallback). The service-role client is allowed in that route, and every
query still filters by `agency_id`. Local development uses Mailpit and manual triggers. Scope:
`spec/reminders.md`.
**Revisit if:** push notifications arrive with the PWA.

### AD-051: How reminder emails are claimed, keyed and sent
**Accepted** (founder, 2026-10-30, with the reminders plan). Refines AD-042; scope stays in
`spec/reminders.md`.
- **Claim, then send.** A send first inserts a `pending` row in `notification_deliveries`
  (`ON CONFLICT DO NOTHING`); only the run that inserted it sends, then sets `sent` or `failed`.
  `sent` and `pending` block a repeat, `failed` and `skipped` can be claimed again. A crash
  mid-send leaves `pending`: that user misses one email rather than getting two.
- **Key per email.** `(user_id, kind, period_key)` is unique. `daily_digest` → `YYYY-MM-DD`
  (agency-local date); `inquiry_assigned` → `<inquiry_id>:YYYY-MM-DD`; an import summary →
  `import:<job_id>`. A single date key would stop a broker's second inquiry email of the day.
- **`skipped` means an empty digest**, so "why didn't X get an email?" has an answer. A user who
  turned the digest off, or a deactivated member, gets no row at all.
- **Only the service role writes** the table (the digest route, and `after()` work in the
  inquiry and import actions). Members read their own rows, owners and managers the agency's.
- **The route stays off until `go-live`.** With no `CRON_SECRET` it refuses every call;
  `?now=` is ignored when `NODE_ENV=production`.
- **Mail transport:** `MAIL_TRANSPORT=smtp` (Mailpit) or `resend` (plain `fetch`, paced).
**Why:** a double email costs trust and a missed one costs one digest; an inquiry email must
not be suppressed by the day's earlier one.
**Revisit if:** the pilot needs retries beyond the next day's run, or volume outgrows one request.

### AD-052: Agency counts are part of the digest
**Accepted** (founder, 2026-10-31, while building `reminders`). Refines
`spec/reminders.md` rules 2, 3 and 5.
- **Turning the digest off also stops the counts.** An owner or manager has one digest switch,
  and no separate email carries the counts.
- **Same rows as the sections.** The builder derives the counts from the agency's rows the digest
  has already loaded, so they add no query. Definitions match Exceptions (`docs/domain-model.md` §4).
- **The subject counts own work, or the agency's when there is none.** They aren't added together,
  because an own overdue task is also in the agency's overdue count.
**Why:** one switch is simpler to explain, and a count that can't disagree with the digest's own
sections is easier to trust.
**Revisit if:** owners want the counts without their own digest, or the other way round.

### AD-053: Who gets an assignment email, and what it counts
**Accepted** (founder, 2026-10-31, while building `reminders`). Refines
`spec/reminders.md` rule 4 and AD-051.
- **Active members of the agency only.** The service role bypasses RLS, so the send checks
  membership itself. Anyone else gets no email and no row, as with the digest.
- **An import summary counts `new` inquiries**, the same number the import preview shows. An
  import of closed history sends nothing.
- **A conversion uses the inquiry's date key.** If an inquiry goes A → B → A in one day, A hears
  once, and a conversion back to A that day sends nothing.
- **Nothing retries a failed assignment email.** It stays `failed`; a `new` inquiry still reaches
  the next digest.
**Why:** a summary of work to do shouldn't count work that's closed, and one key per inquiry per
day keeps a busy reassignment from spamming anyone.
**Revisit if:** pilot brokers miss a same-day hand-back, or ask to hear about imported history.

### AD-061: An inquiry can join an open deal; an invitation can be resent
**Accepted** (founder, 2026-11-06, plan approval of `tasks/plan.md`). Refines
`spec/conversion-join.md`.
- **`join_inquiry` is its own RPC**, beside `convert_inquiry` (not changed): `plpgsql`,
  `SECURITY INVOKER` (RLS applies, AD-050), `SET search_path = public`, `authenticated` only.
  Lock order is the inquiry, then the deal, so two joins can't deadlock. Refusals are i18n keys
  (`errors.not_found`, `errors.inquiries.invalid_transition`, `join_closed_opportunity`,
  `join_contact_not_on_opportunity`). A `nurture` deal is reactivated as
  `OpportunityRepository.reactivate` does; a deal with no owner takes the inquiry's assignee; an
  optional `call` task is created for the owner, else the caller. The RPC validates the call back
  itself (JSON null = none; blank title or bad date = `errors.inquiries.join_invalid_task`).
- **Origin vs joined is derived**: `inquiries.opportunity_id` is origin or joined,
  `opportunities.inquiry_id` is origin only. The "joined on" date is `inquiries.joined_at`, set by `join_inquiry`
  (review fix, migration `20261107000003`): `updated_at` moves on a contact merge (C4), so it
  can't date the join.
- **The call-back title comes from the form** (RPCs don't see the locale); `due_at` defaults to
  now + 1 h in agency time.
- **The notification reuses `notifyIfAssignedToColleague`** with the inquiry's previous assignee
  and the deal's owner (AD-053).
- **Resend claims first, then sends.** `claim_invitation_resend(p_membership_id)` is
  `SECURITY DEFINER` because memberships are owner-only for `UPDATE` while managers resend
  broker invitations. It checks agency and role (owner: any; manager: brokers only), then does one
  conditional `UPDATE` of `agency_memberships.invitation_sent_at` (at most once per 5 minutes).
  Only after a claim does the service send, so two clicks can't both send.
- **`invitation_sent_at` has no default**: backfilled from `invited_at` for `invited` rows,
  set by `createInvitation`, `NULL` on signup memberships.
- **Spike (2026-11-06, local stack):** calling `auth.admin.inviteUserByEmail` again for the same
  unconfirmed user returns the same user id, sends a second email (Mailpit) with a new `invite`
  token, and does not refuse. So resend uses `inviteUserByEmail` with the same `data` and
  `redirectTo` as `inviteMember`; no `generateLink` or own email path.
**Why:** a repeat caller should land on the deal that already exists, and a lost invitation
shouldn't need a second account or a database edit.
**Revisit if:** pilots need to join a deal the contact isn't on, or a failed resend email blocking
a retry for 5 minutes is felt.

### AD-062: Smart lists are filters evaluated on read in SQL; built-in lists are code
**Accepted** (founder, 2026-11-07; scope in `spec/smart-lists.md`).
- **`smart_lists` holds custom lists only** (`entity` `opportunity | inquiry`, `filter` jsonb,
  `shared`, `created_by`; unique name per member ignoring case; max 50 per member, enforced by a
  trigger raising `smartLists.errors.limit`). The nine built-in lists are presets in
  `src/domain/smart-lists/built-in.ts`, nothing per agency. Not audited: a list is a view
  preference.
- **RLS:** a personal list is seen and changed by its creator only, a manager included. Only
  owners and managers can insert or update to `shared = true`. A shared list is seen by the
  agency and renamed, edited or deleted by owners and managers. `agency_id`, `created_by` and
  `entity` never change (trigger). **Only the creator can unshare:** unsharing hands the list back
  to them alone, so the UPDATE policy's `WITH CHECK` requires `shared OR created_by = auth.uid()`;
  another manager deletes the list instead. (It once relied on Postgres applying the SELECT policy
  to the new row, which happens only when the UPDATE reads the table: an UPDATE with no WHERE got
  through. Fixed at the Checkpoint 1 review.) At most 5 of a member's lists may use
  `has_new_matches` (trigger, `smartLists.errors.matchListLimit`): each is a matching pass in the
  overview.
- **Three invoker SQL functions** (`LANGUAGE sql STABLE SECURITY INVOKER`, an explicit
  `current_agency_id()` filter, `authenticated` only): `smart_list_opportunities`,
  `smart_list_inquiries` (filter, limit, offset, `p_after` key; return the page, `sort_key` and
  `total_count`) and `smart_list_counts` (`[{key, entity, filter}]` in, counts out, each capped at
  1000). Nothing computes a list in TypeScript. Unknown filter keys are ignored by SQL; Zod
  refuses them before saving. A known key with a value of the wrong shape (a bad uuid, an unknown
  `next_action`, a `no_touch_days` that isn't a whole number ≥ 1) matches nothing, so a stale
  filter never widens.
- **The filter carries `sort`** (`created_desc` default, `last_touch_asc`, `next_action_asc`;
  inquiries `received_asc | received_desc`); every order ends with `id`.
- **`me` is `auth.uid()` in SQL**, so a shared "mine" list is per viewer. Mine / Agency on the
  built-in lists is `assigned_to: 'me'` set or dropped by the service (AD-044).
- **Day windows are computed in SQL** from the agency timezone setting (`agencies.settings`) and pinned to `getTodayWindows` by
  a test (`overdue` before now, `today` until the next agency midnight, `upcoming` the next four
  days). **`overdue` and `due-today` are deals by the deal's owner, placed by `next_action_at`**
  (the earliest pending task), not Today's tasks by the task's assignee; the Today-consistency
  test compares after mapping Today's tasks to the viewer's deals (spec rule 2, Checkpoint 1
  review).
- **Last touch is a function, not a column:** latest completed task `completed_at` or note
  `created_at` on the deal, else `created_at`; never `updated_at`.
- **`new-matches` reuses `match_evaluate`:** one view (`deal_match_rows`) holds the join for both
  `match_properties` and the list. **Decided at Checkpoint 1 (founder, 2026-11-07): the list is
  ordered by oldest last touch, and each row of the page shows its new-match count.** Ordering by
  the exact count means counting every deal: 57 s at 2,000 deals (1.7–4.6 s even capped). A cache or
  materialized view still needs the founder's OK (AD-060 revisit clause). **Accepted speed
  exception:** on Agency scope at 2,000 deals the `new-matches` page and queue step take ~1.2–1.3 s
  and the overview p95 ~1.1–1.4 s (spec rule 10); on Mine about 30× less. `deal_match_rows` lives
  in the `private` schema, which the API doesn't expose, so a client can't request every
  deal × listing pair directly; the invoker functions read it as the caller.
- **The queue lives in the URL** (`/opportunities/[id]?list=<id>&pos=<n>&of=<total>&key=<k1>`);
  Next and Skip ask for the first row after the current deal's `sort_key`, so a deal that left the
  list doesn't break the order. **The key is the one the deal had when the queue opened it**, not
  its key now (Task 9): working a deal moves its key (a completed task is a new touch, a new task
  a new next action), and asking "after the key now" would skip every deal in between. Each step
  is a GET to `/lists/[id]/step` that re-runs the list at the click and redirects to the deal or
  to the list's "List done" state, so the deal page only resolves the list's name. `pos` counts
  the deals stepped through and `of` is the list's size at the last step, shown as "No. 2 · 1
  deal in the list" (a deal that was worked has left the count). Previous takes the row at
  `pos - 1` of the list as it is now (cut 2). The opportunity list reads through
  `smart_list_opportunities` too, so a list and its saved copy always agree.
**Why:** the count is the work left, so a list must be evaluated when it is read; one SQL
definition per list keeps the overview, the list page and the queue consistent, and matching
keeps one rule set.
**Revisit if:** pilot agencies working on Agency scope find the `new-matches` list or the overview
slow (the accepted exception above), or agencies ask to configure thresholds or list definitions.

### AD-063: A saved list's filter comes from its entity list's URL
**Accepted** (smart-lists Tasks 11–13 and their review, 2026-11-08).
- **Save as list and Update list send the list page's URL params, not a filter.** The server maps
  them in `src/domain/smart-lists/url-filter.ts` through the same `toListFilter` the deal list
  reads with (`src/domain/opportunities/list-filter.ts`), so a saved list counts exactly what the
  page showed. Update list maps them by the **list's own** `entity`; the client never says which.
- **A saved list stores only what its page can show.** Deal lists: the page's filters, newest
  first. Inquiry lists: status and search, newest first; assigned-to and source are not on the
  inquiry page, so they are not saved (a list "from imot.bg" is a search).
- **Edit filters opens the entity list with the filter as URL params.** What the page can't show
  (`me`, `unassigned`, several values of a key, another sort, a stale shape) is left out, and the
  page **warns** before Update list replaces it (`shownExactly`). Lists saved from the UI always
  round-trip exactly; seeded or SQL-made lists may not.
- **Sharing:** owners and managers share their own personal list; only the creator unshares
  (AD-062's RLS). The actions require the role before any read.
**Why:** one mapping between the page and the saved filter means the list and its saved copy
can't drift, and nothing the user can't see is changed without a warning.
**Revisit if:** the inquiry page gains filters (add them to the mapping), or users ask to edit
`me` / several values from the list page (add them to the page's URL filters, which removes the
warning case).

### AD-064: Property import validates in TypeScript and writes per row in one RPC
**Accepted** (property-import plan, 2026-11-08).
- **Validation in TypeScript, writes in one RPC.** As for contacts (AD-034): the service
  validates each page of rows and stores a `normalized` payload with every id resolved
  (`settlement_id`, `area_id` or `new_area: { settlement_id, name }`, `assigned_to`, the
  listings, `owner_contact_id` or `new_owner`). `import_commit_properties(p_job_id, p_limit)`
  writes each row in its own `BEGIN … EXCEPTION` block, so a failed row is `error` and leaves
  nothing behind (AD-050).
- **One address rule, in SQL.** `property_address_key(text)` is `IMMUTABLE`; `properties.address_key`
  is a stored generated column from it, indexed `(agency_id, settlement_id, address_key)`.
  Validation asks `import_property_address_matches(p_items)` for each row's key and existing
  match, finds in-file duplicates from those keys, and the commit re-checks with the same column.
  No copy of the rule exists in TypeScript.
- **Owners and areas are shared at commit.** The RPC re-matches the owner by phone and email
  against `contact_methods` before creating a contact, and inserts a new area with `ON CONFLICT`
  on `(agency_id, settlement_id, lower(name))` before selecting it, so rows of one file share
  them without in-file bookkeeping. The preview groups them so its counts match.
- **An unmatched owner with no name is skipped, not refused** (spec Q3). The property still
  imports, with no owner party, and `normalized.warnings` carries
  `import.warnings.ownerSkippedNoName` for the preview. A row-level warning is a valid row's
  note, never an error: `errors` stays empty and the row commits.
- **Unticked new areas** live in `import_jobs.options.create_areas` as the kept
  `settlement_id:name` keys; the commit creates only those and imports the other rows without an
  area. No re-validation.
- **Settlement lookup** loads candidates by `lower(name_bg|name_en)` (after stripping
  `гр.`/`с.`/`град`/`село`) and by EKATTE code; a pure function resolves unique, ambiguous,
  narrowed by municipality or province, or not found. Never by order.
- **Header detection takes the entity**, with one synonym dictionary per entity, so property
  columns ("type", "description", "id") can't change contact or inquiry mapping.
- **Audit carries the job.** The property and listing `created` audit rows get `import_job_id` in
  `metadata` when the record has one. The property row also stores the job's `file_name` (from a
  job of the same agency only), because brokers can't read `import_jobs`; the timeline shows
  "Imported from <file>" from the audit row alone (Task 11, 20261109000006).
- **Revert "untouched"**: the property's `updated_at` ≤ the job's `completed_at`, and no note,
  task or opportunity link, no listing outside the job or changed after it, no party ended,
  added later or from outside the job, and none of the row's listings or its owner party deleted
  by hand. `properties.updated_at` moves only when an editable column changes (a trigger `WHEN`
  that ignores `search_vector` and `address_key`), so renaming an area isn't work on its
  properties (Checkpoint 1 review). Properties go first (listings and parties cascade), then
  the existing contact rule, then the job's areas no property or `requirement_locations` row uses.
- **Limits** unchanged: 5 MB, 5,000 rows, 500-row chunks.
- **Scale (final, local stack, 2,000 rows):** validate 3.3 s plus preview 0.2 s (rule 11: < 30 s),
  commit 8.0 s in 10 × 200-row batches (< 2 min), stage 0.4 s, revert 2.7 s. The E2E commits and
  reverts the 20-row file in about 8 s per project.
- **Numbers and dates.** A dot or comma before exactly three digits is a thousands separator
  (`185.000` and `185,000` are both 185 000). `options.date_format` is one of `dd.MM.yyyy`,
  `dd/MM/yyyy`, `MM/dd/yyyy`, `yyyy-MM-dd` and replaces the day-first guesses; ISO dates are
  always accepted. A job default assignee must be an active member, or validation refuses the
  job (`import.errors.unknownDefaultAssignee`).
**Why:** one validation path shared with the property form and contacts, one address rule the
preview and the commit can't disagree on, and a per-row all-or-nothing write that a revert can
undo precisely.
**Revisit if:** the scale run misses rule 11 (batch the RPC differently), or the address key
proves too loose or too strict on a real export (tune the one function).

### AD-065: A logged call is a completed task; first contact is stamped by trigger
**Accepted** (phone-loop plan, 2026-11-19).
- **No call table.** A logged call is a completed `call` (or `email`) task with `tasks.channel`
  (`phone | viber | whatsapp`, or `email`; a `CHECK` ties the channel to the task type). An
  inquiry's calls hang on `tasks.inquiry_id`, a composite FK `(agency_id, inquiry_id) →
  inquiries (agency_id, id)` with `ON DELETE SET NULL (inquiry_id)`: the same tenant guard as
  `tasks.property_id` (AD-057), stronger than the BEFORE trigger the plan named.
- **`inquiries.contacted_at` is trigger-owned and set once.** It is stamped `now()` only when an
  inquiry leaves `new` for `contacted` or `converted`: by the first completed call/email task
  while `new` (the inquiry moves to `contacted`), "Mark contacted" or a conversion. Never the
  task's `completed_at`: members can write it, and a backdated call gave "contacted −3 days"
  (Phase 1 review). Once set it never moves; a written value is always ignored; an insert starts
  `NULL`. A `contacted`, `converted` or `dismissed` inquiry without one stays `NULL` ("unknown"):
  no backfill, and no late stamp that would date an earlier, unlogged contact wrongly.
- **Conversion and join re-point an inquiry's tasks** by an AFTER trigger on `inquiries`;
  dismissing cancels its pending ones. `convert_inquiry` and `join_inquiry` are not edited.
- **No RPC for logging.** The insert path is one multi-row insert (atomic); the complete path
  reuses `completeWithNext`, non-atomic as today.
- **Mobile detection by `libphonenumber-js/mobile`** (founder, 2026-11-19), imported only in
  `src/lib/contact-links.ts`. Measured with rolldown, minified: `min` alone 120.4 KB / 29.2 KB
  gzip, `min` + `mobile` 218.9 KB / 53.3 KB, so +98.5 KB / +24.1 KB gzip on a client bundle that
  renders links. `normalizePhone()` stays on `min`: under `/mobile`, `isValid()` rejects BG
  landlines `min` accepts (Sofia `02 860 0440`; 7,353 of 200,000 generated inputs differ), which
  would break AD-041. Fewer bytes come from keeping `/mobile` out of the client (T4).
- **The pending call intent lives in `sessionStorage`** with ids and a display name, never a
  number (spec rule 12).
- **Where a call goes and what it shows** (build, 2026-11-19): a Today call task with no contact
  of its own calls the deal's primary contact, else the inquiry's caller. A contact with several
  active deals gets a picker in the prompt with "No deal" preselected, so a call is never filed
  on the wrong deal by default. The rule 7 warning counts the deal's pending tasks of anyone,
  minus the one the call completes. The timeline shows the channel on a call's completion only.
**Why:** tasks already carry outcome, owner, timeline and next action; triggers keep
`contacted_at` true whichever path (prompt, "Mark contacted", conversion) gets there first.
**Revisit if:** calls need fields a task can't hold (duration, recording), or the `/mobile`
bundle cost shows in page weight (compute `isMobile` on the server, or import `/mobile` lazily).

### AD-066: Bright tokens live once in `globals.css`, under the shadcn variables
**Accepted** (ui-bright plan, 2026-11-25).
- **Raw tokens are `--bright-*`**, copied from `docs/design/tokens.json` (light in `:root`, dark in
  `.dark`, never switched on). They are the only colour literals in `src/`.
- **The shadcn variables point at them**, so the primitives inherit Bright: `background`←bg,
  `card`←surface, `popover`←surface-raised, `primary`←primary, `accent`←accent,
  `border`←border, `input`←border-strong, `ring`←focus, `destructive`←danger,
  `sidebar*`←sidebar/accent/primary. Where shadcn has a token Bright lacks: `secondary` and
  `muted` ← the sidebar tint with `ink` text, `muted-foreground` ← Bright `muted`,
  `chart-1..5` ← primary, sea, success, warning, muted.
- **Bright names are utilities too** (`bg-surface`, `text-ink`, `border-border-strong`,
  `bg-info-soft`, `bg-highlight`, ...). Bright's `muted` text colour is spelled
  `text-muted-foreground`, because `muted` is already shadcn's tint.
- **Follow-up states have their own names**: `overdue` (danger), `due` and `at-risk` (warning,
  text in `*-ink`), `done` (success), each with a `*-soft` tint. A page says *why* something is
  red, and a grep guard forbids Tailwind palette classes everywhere.
- **Radius 4/6/8** (`sm`/`md`/`lg`; larger steps collapse onto 8). **Shadows:** cards none,
  floating layers `shadow-float`, and `shadow-action` (the 3px yellow offset) only through
  `<Button emphasis="action">`, at most once per view.
- **Type:** Sofia Sans (and Semi Condensed for dense tables) via `next/font`, latin + cyrillic;
  `font-mono` maps to Sofia Sans too. `tabular-nums` is set once on `body` rather than on each
  number, so no formatter call site can miss it. The `tokens.json` type scale is `text-display`
  … `text-cell-dense`.
**Why:** one place to change the theme, no rewrite of the shadcn primitives, and status colour
that can be checked by name.
**Revisit if:** dark mode is switched on (the `.dark` values are untested), or the design system
renames a token (refresh `tokens.json` and this block together).

### AD-067: Contact and inquiry history are audit triggers; readable views are `security_invoker`
**Accepted** (data-history plan, 2026-11-28; `spec/data-history.md`).
- **No new table.** Contact details, contact methods and inquiries get AFTER triggers that write
  `audit_log` rows (SECURITY DEFINER, `search_path` pinned, like the existing audit triggers), so
  AD-020 and invariant A1 hold. `entity_type` and `action` `CHECK`s don't change.
- **Row shapes.** Contact and inquiry detail edits are one `field_change` / `details` row per save
  with `metadata.changes = [{ field, from, to }]`, as requirements (AD-059). Contact notes and
  inquiry descriptions are `{ field, changed: true }` without text (founder, 2026-11-27). A method
  is `field_change` / `contact_method` with `{ event: added | removed | primary, type, value,
  label }`; only the method that *becomes* primary writes (one inserted as primary writes `added`
  then `primary`). An inquiry source is stored by name, so
  a renamed source keeps the old one.
- **Noise rules.** A save that changes nothing tracked writes nothing (`display_name` is derived
  and not tracked). `merge_contacts` sets `set_config('app.audit_skip', 'merge', true)` and the
  contact and method triggers skip on it (the one edit to an existing RPC). A method `DELETE`
  whose contact is gone (cascade, import revert) writes nothing. A method inserted within
  **60 seconds** of its contact's `created_at` belongs to the creation and writes nothing: the
  create path inserts the contact then its methods in two requests, and the import inserts both in
  one transaction (`now()` equals `created_at`). API callers can't change `contacts.created_at`
  (a BEFORE UPDATE trigger keeps the old value), so the window can't be moved to hide a method.
  A `create_contact` RPC would change both paths for
  no visible gain (plan answer 1).
- **Assignment entries carry names.** Deal, property and inquiry assignment rows store
  `old_name`/`new_name` (profile display name) next to `old_email`/`new_email`; `describeAudit`
  prefers the name and falls back to the email for old rows (plan answer 2). A transaction-local
  `app.audit_reason` lands in `metadata.reason`.
- **Readable views** (`deals_readable`, `tasks_readable`, `contacts_readable`,
  `inquiries_readable`, `properties_readable`, `audit_readable`) are `WITH (security_invoker =
  true)` and granted `SELECT` to `authenticated` only, so the tables' RLS decides what a reader
  sees. They store nothing and add no rule; no screen reads them yet.
**Why:** the history closest to the client was being overwritten; triggers catch every write
path (UI, import, RPC) without trusting app code, and views give names without a second copy.
**Revisit if:** a hand-added method goes missing from history (A2: replace the window with a
`create_contact` RPC), someone needs old note text (A3), or `manager-insight` needs the views
materialized.

### AD-068: Deactivating hands over open work in one RPC; bulk deal changes are one RPC
**Accepted** (data-history plan, 2026-11-28; `spec/data-history.md`).
- **Open work** of a member is their `active` deals, `new`/`contacted` inquiries, `active`
  properties and `pending` tasks. Everything else is history and never moves.
- **`deactivate_member(p_membership_id, p_hand_to_user_id)`**, SECURITY INVOKER, one
  transaction: caller is the agency's owner (as RLS `owners_can_update_memberships` and
  FR-TEM-03; plan answer 4), not self, not the last owner; the member is `active`; the hand-to user
  is another `active` member of the same agency or NULL (keep the work). It moves the open work,
  sets the membership `deactivated`, sets `app.audit_reason = 'member_deactivated'` (cleared
  before it returns) so each assignment row says why, and returns the counts per kind. The team
  Server Action gains `requireRole(ctx, ['owner'])`. *Amended in build (Task 9):* INVOKER, not
  DEFINER, because an owner's RLS already allows every write it makes, so RLS stays a second check.
  The last-owner rule can't trigger through it (the caller is another active owner) and is kept
  as a guard.
- **`bulk_update_opportunities(p_ids, p_change)`**, owner/manager only, one change at a time
  (`assigned_to`, `stage_id` or a task), at most 200 ids, all agency deals or nothing changes;
  closed deals are skipped and counted. A bulk task is assigned to each deal's owner, so the tasks
  trigger sets `next_action_at` (O3). *Amended in the Phase 5 review:* it returns `{ updated,
  unchanged, skipped }`, where `updated` counts the deals written and `unchanged` the active deals
  that already had that owner or stage (no history entry for them); a deal with no owner gives
  its task to the caller, so it lands on someone's Today. The deal list offers open stages only:
  closing stays the close dialog's job.
- **Tasks follow a reassigned deal only when the old owner is deactivated** (spec rule 12, A4).
  Otherwise tasks keep their assignee. *Amended in build (Task 11):* a trigger,
  `trg_tasks_follow_deactivated_owner` on `opportunities.assigned_to`, not `OpportunityService`,
  so every path (deal page, Exceptions, bulk change) moves the tasks in the same transaction.
  Unassigning moves nothing; during `deactivate_member` the leaver is still active while deals
  move, so nothing moves twice. *Amended in the Phase 4 review:* the same trigger also runs on
  `inquiries` and `properties` (`inquiry_id`, `property_id`), so their tasks follow the same way.
- **"Owner deactivated" on Exceptions** is built like the other sections: direct queries in
  `ExceptionsRepository`, skipped when the agency has no deactivated member (plan answer 3).
  *Amended in the Phase 4 review:* a pending task that no listed row takes along (on nothing, on
  a contact, on a closed record, or on a record someone else owns) is a row of its own, with a
  Reassign (`TaskService.reassign`, active members only). The section is left out once nothing is
  left, so it can always be cleared and doesn't stay up for good after a "Keep it with them".
- **No per-item emails.** Assignment emails are sent by Server Actions via `notify-after.ts`,
  never by triggers; the handover and bulk actions don't call it. The daily digest is the notice
  (A5).
**Why:** a leaver's work otherwise stays with someone who can't sign in, and rebalancing after an
import meant one edit per deal; one transaction keeps the move all or nothing.
**Revisit if:** owners need to split a leaver's work between members (A4), managers need to
deactivate members, or receivers ask for a handover email (A5).

---

### AD-069: Work views are computed on read; inquiry figures leave out imports and unmeasured replies
**Accepted** (work-views plan, 2026-11-29; `spec/work-views.md`, founder decisions 1 and 3).
- **Nothing is stored.** The inquiry tiles, the Today week strip, type tabs and "Най-важно сега",
  and the Exceptions tiles, chips and by-broker counts are computed when the page loads from
  tables that exist. No counter columns, materialised views or cron. Agency-local days come from
  `src/lib/time/agency-day.ts`.
- **The four inquiry figures** (FR-INQ-18, FR-INQ-19), agency-wide for every member, never
  following the list's filters, all with `import_job_id IS NULL` (an import's `received_at` is
  historical): *new today* (`received_at ≥` agency midnight, subline: still `new`); *median time
  to first reply* over the last 30 agency days, only rows with `contacted_at IS NOT NULL` (a NULL
  is unmeasured, never an instant reply), against the "Unassigned inquiry" threshold as the
  target; *waiting > 1 h* (`new`, `received_at < now − 1 h`, subline: the longest waiter and their
  source); *conversion* over 30 days (`converted` ÷ all; joins count, AD-061). The maths is a pure
  `deskKpis(rows, now, timezone)`; one query loads the 30-day rows.
- **Median, not average** (founder decision 3, A4): one weekend inquiry would skew an average.
- **Caller matches come from one known contact only** (founder decision 1, FR-INQ-20): the
  inquiry's `contact_id`, the converted deal for a `converted` inquiry, else the one active
  contact whose phone/email equals the normalised caller phone/email (`findCallerContact`, one
  indexed query on `contact_methods`, no trigram: plan answer 2). Zero or two-plus contacts, or a
  dismissed inquiry, show nothing. Up to two `active`/`nurture` buyer/tenant deals with a
  requirement, newest first, three matches each from `MatchingService.forOpportunity` (AD-060).
  No criteria on the inquiry before `lead-flow`.
**Why:** the figures are cheap at pilot scale (a few hundred inquiries a month) and can't drift
from the rows; a known caller's deal is the only criteria the inquiry has until it is parsed.
**Revisit if:** a figure misses the FR-LST-08 budget on the volume seed, or `lead-flow` adds
parsed criteria to the inquiry.

### AD-070: Exception rules are per-agency rows over defaults in code
**Accepted** (work-views plan, 2026-11-29; `spec/work-views.md`, founder decision 2).
- **`exception_rules`** (PK `agency_id, rule_key`): `enabled`, `threshold`, `severity`,
  `updated_by`, `updated_at`, written only when an owner or manager saves `/settings/rules`
  (upsert of all five rows, no RPC). RLS: members read, owner/manager insert/update, no delete.
- **Defaults live once in `src/domain/exceptions/rules.ts`**, with each rule's unit and range;
  `resolveRules(rows)` fills a missing row with its default, so an agency with no rows behaves as
  before. No seed rows and no change to `create_agency_with_owner`.
- The five rules: `unassigned_inquiry` (minutes, **15**, 0–1,440, critical), `deal_no_next_action`
  (no threshold, attention), `deal_stale` (days, 7, 1–90, attention), `overdue_tasks` (days, 0,
  0–30, attention), `owner_deactivated` (no threshold, critical, **always on**: a `CHECK`, as it
  is AD-068's safety net). Workload stays an information section, not a rule.
- **"Unassigned inquiry" defaults to 15 minutes** (founder decision 2): until now any unassigned
  `new` inquiry showed at once; an agency sets 0 to keep that. The inquiry desk's target reads the
  same rule, through `resolveRules([])` until the table exists (Task 7).
- Thresholds that bound time narrow rows in the query; a disabled rule skips its query; severity,
  order and the rest are applied in a pure view model (plan answer 1).
**Why:** one place for defaults keeps an agency that never opens settings on the documented
behaviour, and per-key `CHECK`s keep a bad save out of the data.
**Revisit if:** agencies ask for rules beyond the five (A6), per-rule recipients, or a history of
rule changes.

### AD-071: Snoozes are append-only rows on deal items, read only by Exceptions
**Accepted** (work-views plan, 2026-11-29; `spec/work-views.md`).
- **`exception_snoozes`**: `rule_key` (`deal_no_next_action` or `deal_stale` only), composite FK
  to the deal with `CASCADE`, `snoozed_by`, `snoozed_until` (> `created_at`, ≤ 31 days and 1 hour: day +31's midnight is that far
  across the October clock change; the app keeps the date to day +31),
  optional reason (≤ 200), `ended_at` / `ended_by` for "Върни сега" or a replacing snooze. An item
  is snoozed while a row has `ended_at IS NULL` and `snoozed_until > now()`.
- **Writes go through two RPCs**, `snooze_exception` (ends any open snooze on that deal, then
  inserts, in one transaction) and `end_exception_snooze`, `SECURITY INVOKER`, owner/manager only;
  RLS lets owner/manager read, no delete.
- **Enforced in the table, not only the RPCs** (founder, Task 8): an invoker RPC writes with the
  caller's own privileges, so "no direct writes" can't hold literally. Owners and managers may
  INSERT a row in their own name and UPDATE only `ended_at` / `ended_by` (RLS and column grants);
  triggers refuse a critical rule and end a snooze once, by the caller, at now; a partial unique
  index allows one open snooze per deal. A direct API write gets exactly the RPC's checks.
- **Never on a critical rule**: the RPC refuses when the rule's saved severity is `critical`; with
  no saved row both deal rules default to `attention` (pinned by a Vitest test against
  `rules.ts`). Setting a rule to critical shows its snoozed items again.
- `snoozed_until` is the agency midnight that starts the chosen date.
- **Exceptions only.** Today, the deal list, Smart Lists and the daily digest never read snoozes;
  the Отложени tile and list always show them (A2). A deal that gets and loses a task during the
  snooze stays snoozed until the date (A3).
**Why:** a manager needs "waiting for the client until Friday" without the item going away for
good; an end date and a visible list keep the snooze from hiding neglect.
**Revisit if:** snoozed deals often still have no next action when the snooze ends (A2), or
managers ask to snooze inquiries or tasks.

### AD-072: One app date picker instead of native date inputs
**Accepted** (calendar UI fix, 2026-11-30).
- Every due-date field uses `DateTimePicker` (`src/components/ui/date-time-picker.tsx`): a field
  button that opens a Monday-first month calendar, quick picks (Днес, Утре, Следващ понеделник,
  След седмица) and half-hour slots 07:00–21:00 plus a typed exact time. `mode="date"` drops the time.
- It keeps the native inputs' value: an agency wall-clock string `YYYY-MM-DDTHH:mm` (or
  `YYYY-MM-DD`), read by the server with `parseAgencyLocal`. Validation and actions are unchanged.
  With `name` it posts that value; with `required` it keeps a real input so the browser's check runs.
- Picking a day without a time sets 10:00. The trigger shows the date with month name and
  hides the current year.
**Why:** native `datetime-local` looks and works differently in each browser and locale (AM/PM
masks, tiny calendar), and brokers mostly book "tomorrow at 10", which now takes two clicks.
**Revisit if:** brokers need slots outside 07:00–21:00 often, or a range picker is needed.

### AD-073: A viewing is a record with exactly one task
**Accepted** (founder decision 1, `spec/property-deals.md`, 2026-11-30; plan answers 1 and 2).
- `viewings` (deal, property, time, duration 15–240, broker, status `scheduled | done |
  cancelled | no_show`, interest `high | medium | low | none`, feedback ≤ 2,000) with
  `viewing_attendees` (a contact or a member, never both). `task_id` is unique and points to its
  `viewing` task; deleting the task deletes the viewing (owner/manager only, T2).
- **Writes go through `SECURITY INVOKER` RPCs** that update both rows in one transaction:
  `schedule_viewing` (viewing, attendees, task, and the candidate link when missing),
  `complete_viewing` (viewing first, then the task, with an i18n outcome key) and `cancel_viewing`.
- **One sync trigger, task → viewing** (`sync_viewing_from_task`): a changed `due_at` or
  `assigned_to` moves the viewing, a cancelled task cancels it, and a plain completion of a task
  whose viewing is still `scheduled` is refused (`errors.viewing.complete_through_viewing`). Guarded
  with `IS DISTINCT FROM`; no trigger the other way.
- **L13 moves to the viewing:** `done` sets the link `candidate → viewed`, never backwards;
  `no_show` and `cancelled` don't. `mark_property_viewed` stays for tasks without a viewing and
  returns early when the task has one.
- **Migrated rows** (`migrated = true`, from viewing tasks before the module) may have `interest`
  NULL when `done`; new ones may not.
- **Defaults the founder can change:** duration 45 minutes; the optional follow-up task
  "Обратна връзка след оглед" at the next agency day 10:00, created after completion through
  `TaskService.create` (soft, AD-014).
- Adds invariants V1–V6 (`docs/domain-model.md` §5).
**Why:** viewings must be counted per property and broker, with attendees and interest
(`manager-insight`), which a task's free-text outcome can't give; the task keeps Today,
`next_action_at` (O3) and the digest unchanged.
**Revisit if:** brokers need several properties in one viewing (spec A1).

### AD-074: Offers on the candidate link, with the deposit on the accepted sale offer
**Accepted** (founder decision 3, `spec/property-deals.md`, 2026-11-30).
- `offers` sit on a buyer or tenant deal's candidate link, with the open listing whose
  `offer_type` fits the deal (buyer → sale, tenant → rent), `side` `client | owner`, `amount`
  (EUR, `numeric(12,2)`, > 0, AD-037), optional `valid_until`, conditions ≤ 1,000.
- **One `pending` offer per link** (partial unique). A counter-offer is a new row with
  `parent_id`, on the opposite side; making it sets the parent `countered` in the same RPC.
  Status moves only from `pending`; decided offers are read-only (trigger).
- **The first offer** moves the link `candidate | viewed → offered`; **an accepted offer** sets it
  `selected` under a lock on the deal, refused when another link is already `selected` (L7).
  Accepting never moves the stage or closes the deal (spec A5).
- **Deposit:** `deposit_amount`, `deposit_paid_on`, `preliminary_contract_on` only on an accepted
  offer on a `sale` listing; each set once by a member, correctable by owner/manager. Recording
  the deposit sets an `active` listing `reserved`. No deposit table (one payment).
- Expiry ("Изтекла") is computed on read from `valid_until`, never stored as a status.
- Adds invariants F1–F6 (`docs/domain-model.md` §5).
**Why:** offers and the deposit live in notes today; nobody sees what waits for an answer or
whether the preliminary contract followed the deposit.
**Revisit if:** agencies need partial or refunded deposits, or offers between agencies.

### AD-075: Mandates on listings, with an expiry reminder task
**Accepted** (founder decisions 2 and 4, `spec/property-deals.md`, 2026-11-30).
- `mandates` sit on a listing (sale and rent each have their own): `kind` `exclusive |
  non_exclusive`, `starts_on`, `expires_on` (required for exclusive, after `starts_on`),
  `signed_with` (an open party of the property), notes ≤ 500, `ended_on`.
- **One open mandate per listing** (partial unique where `ended_on IS NULL`). Renewal ends the
  current row and inserts a new one, so the history stays. A listing becoming `closed` or
  `withdrawn` ends its open mandate (trigger).
- **The reminder** is one pending `follow_up` task with `tasks.mandate_id`, for the property's
  responsible broker, on the property's open subject deal when there is one. Default (founder
  can change): due **14 days before `expires_on` at 10:00** agency time, or tomorrow 10:00 when
  that has passed. Moving the expiry moves it; ending the mandate cancels it
  (`mandates.outcome.reminderCancelled`).
- The `mandate_expiring` exception rule covers exclusive mandates only; non-exclusive ones still
  get the reminder task.
- Adds invariants D1–D5 (`docs/domain-model.md` §5).
**Why:** an exclusive contract that lapses silently loses the listing; one contract per listing
matches how agencies sign.
**Revisit if:** brokers ask for a lead time other than 14 days (spec A4), or for commission on
the mandate (non-goal).

### AD-076: In-app notifications are written by triggers
**Accepted** (`spec/app-polish.md`, approved 2026-12-07; plan `docs/archive/app-polish-plan.md`).
- New table `notifications` (recipient, kind, entity, actor, `read_at`), written only by one
  `SECURITY DEFINER` function `notify_assignment()` attached `AFTER INSERT OR UPDATE OF
  assigned_to` to `inquiries`, `opportunities`, `tasks` and `properties`.
- A row is written when `NEW.assigned_to` is set, differs from `OLD.assigned_to` (or the row is
  new), differs from `auth.uid()`, the actor is not NULL (no cron or service-role writes), the
  recipient is an active member of the row's agency, `import_job_id` is NULL where the column
  exists, and the recipient's `profiles.notification_prefs` doesn't turn the kind off (a missing
  key means on). Bulk changes and the handover write one row per record; the bell groups them.
- The text is built at read time from i18n keys and the entity's current title (RPCs don't see
  the locale); a row whose entity is gone is skipped on read and marked read. "Gone" means the
  caller's RLS can't see it, so a record that is only hidden is marked read for good too: fine
  while every member sees the whole agency, to revisit if visibility is ever narrowed.
- A grouped line is counted and marked read by its span (actor, kind, time range) in SQL, not by
  the ids the bell read, so a handover larger than the 100 rows read is counted and cleared in
  full. Preferences change one key per statement (`set_notification_pref`).
- Members read and set `read_at` on their own rows only; no insert or delete. Read rows older than
  90 days are deleted by the daily-digest cron (AD-042).
- **Rules out:** email, push and Realtime for these events (the inquiry-assigned email of
  `reminders` stays as it is), writing notifications from app code, and stored message text.
**Why:** a broker learns about work given to them only by stumbling on it; a trigger catches every
write path (forms, bulk, handover, RPCs) without each action remembering to notify.
**Revisit if:** brokers need live updates (spec A4) or more kinds than the four (spec A3).

### AD-077: Recently opened items are rows per user
**Accepted** (`spec/app-polish.md`, approved 2026-12-07).
- `recent_views` keyed by user, agency, entity type and id, with `viewed_at`. RPC `record_view`
  checks the entity is in `current_agency_id()`, upserts and keeps the newest 20 per user and
  agency. RLS: own rows only.
- Titles and sublines are resolved at read time under RLS, so a merged, deleted or foreign record
  never shows; an archived one shows greyed.
- Written from a client effect on the contact, deal, property and inquiry pages through a Server
  Action, fire and forget, never during a Server Component render.
- **Rules out:** `localStorage` history (lost between devices, can show records the user can no
  longer read) and reading `audit_log` for views (it records changes, not reads).
**Why:** brokers jump between the same few records all day; a server-side list follows them
across devices and respects RLS.
**Revisit if:** the sidebar list needs more than 5 items or search over history.

### AD-078: Agency profile through an owner-only RPC, logo in a public Storage bucket
**Accepted** (`spec/app-polish.md`, approved 2026-12-07; plan correction to the spec's `UPDATE`
policy).
- Name, timezone (`settings->>'timezone'`) and the new `agencies.logo_path` change only through
  `update_agency_profile` (`SECURITY DEFINER`, owner of `current_agency_id()` only, fixed
  columns). There is no `UPDATE` policy on `agencies` for members: a policy can't limit columns,
  and `slug`, `property_code_seq` and the other settings keys must not change. The older
  `owners_can_update_agency` policy (any column) is dropped in `20261208000007_agency_profile.sql`;
  no app code used it.
- Logos live in the bucket `agency-logos`: public read, path `<agency_id>/<random>.<ext>`,
  ≤ 512 KB, PNG/JPEG/WebP, insert/update/delete only when the first folder is
  `current_agency_id()` and the caller is its owner. A logo isn't personal data, so a public URL
  is acceptable; the random name keeps it unguessable. The first Storage bucket in the app; the
  `syndication` photos will set their own rules (private, signed URLs).
- One agency per user stays (founder decision 1): the agency switcher went to the backlog because
  `getAuthContext`, `getCurrentMembership` and `current_agency_id()` assume one active membership,
  and a "current agency" behind every policy is a security-heavy module of its own.
- **Rules out:** an `UPDATE` policy on `agencies`, private logos with signed URLs, and editing the
  profile as a manager.
**Why:** the owner needs to fix the agency's name, timezone and brand without a support request,
and nothing else on the row may move.
**Revisit if:** an agency needs several brands, or pilot agencies ask for managers to edit it.

### AD-079: Theme in a cookie
**Accepted** (`spec/app-polish.md`, approved 2026-12-07).
- Cookie `theme` = `light` | `dark` | `system`, default `light`, one year, `SameSite=Lax`. The
  root layout reads it and renders it as `data-theme` on `<html>`; a small inline script in
  `<head>` turns that into the `dark` class before paint (for `system`, from
  `prefers-color-scheme`) and follows OS changes. Per browser, like `NEXT_LOCALE`.
- `dark` is never in React's `className` on `<html>`: a server re-render (the theme action
  revalidates the layout) would rewrite the class and drop the `dark` the browser set for
  `system` (found in review 2026-12-08). The toggle sets the class itself on click.
- The dark tokens already in `globals.css` are used as they are; screens use tokens only.
- **Rules out:** a per-user stored theme (a column and a read on every request) and a client-only
  theme provider (flash of the wrong theme on load).
**Why:** brokers work evenings from home; the dark tokens exist and only the switch is missing.
**Revisit if:** usage shows few dark or system cookies after two weeks (spec A5).

### AD-080: Who counts as a buyer, owner or tenant in the contacts list
**Accepted** (app-polish Phases 1–3 review, 2026-12-08; spec A2 confirmed by the founder
2026-12-08). Cited from `20261208000001_contact_list.sql`.
- A deal's primary contact takes the deal's type as its role (buyer → Купувачи, seller or
  landlord → Собственици, tenant → Наематели): most deals have no participant row for it.
- A participant counts only in the roles `buyer`, `seller`, `landlord`, `tenant`. A
  representative, broker or other participant takes no role, temperature or responsible broker
  from the deal.
- "Без отговорник" is a contact in a role with no open deal owned by an active member. That
  includes a contact whose only link is an open owner party of an active property (no deal).
- **Rules out:** counting every participant, and leaving owner-only contacts out of "Без
  отговорник".
**Why:** the tabs answer "who are our buyers and owners", and a lawyer on a deal is neither; an
owner nobody works with is exactly the contact a manager wants to see.
**Revisit if:** pilot managers find owner-only contacts noisy in "Без отговорник".

### AD-081: The Купувачи column counts new matches and streams in
**Accepted** (app-polish Phases 1–3 review, 2026-12-08; confirmed by the founder 2026-12-08).
Cited from `20261208000003_match_counts.sql` and `src/app/(dashboard)/properties/page.tsx`.
- The count is what the property's matches section shows by default: open buyer/tenant deals
  that fit and are not linked to the property yet. A deal already proposed (linked) no longer
  counts.
- `match_counts` counts `private.deal_match_rows` (its must-have pre-filter, then
  `match_evaluate`). At 2,000 deals a page of 50 takes ~1 s (4.6 s with `match_evaluate` on
  every pair); a boolean-only copy of the rules saved ~15% and was not worth a second copy
  (`scripts/app-polish/match-counts-scale.sql`).
- The page does not wait for it: the promise goes to the client and each cell resolves under
  `Suspense`; a failure shows "—".
- **Rules out:** a stored counter (AD-069), a second copy of the matching rules, and counting
  linked deals.
**Why:** the column is a nudge to the matches section; the list must not wait a second for it.
**Revisit if:** the column takes over ~1 s at pilot volumes, or brokers expect linked deals in
the count.

### AD-082: The agency timezone is checked where it is stored
**Accepted** (app-polish Phases 1–3 review, 2026-12-08). Cited from
`20261208000005_agency_timezone_check.sql`.
- `agencies.settings->>'timezone'` is absent (Europe/Sofia) or a zone Postgres knows:
  `CHECK (is_valid_timezone(...))`, mirrored by Zod in `agencySettingsSchema`. The migration
  drops an invalid value first, which is what every reader already fell back to.
- **Rules out:** validating in each of the eight SQL functions that use `AT TIME ZONE`.
**Why:** one bad value would make every agency-local day fail for that agency; the agency
settings page (Task 11) will write it.
**Revisit if:** zones need to be limited to a list (the settings page shows IANA zones).

### AD-083: Reports are computed at read time, broker scope enforced in SQL
**Accepted** (manager-insight plan, 2026-12-10; `spec/manager-insight.md`, founder decisions of
2026-12-10 nos. 2, 8). Cited from the `report_*` migration.
- One `SECURITY INVOKER STABLE` function per report block, agency from `current_agency_id()`,
  dates agency-local (`p_from`, `p_to` as `date`, converted with the agency's timezone inside the
  function).
- `report_scope(p_broker uuid)` returns `auth.uid()` when `current_user_role() = 'broker'`,
  otherwise `p_broker` (NULL = all). Every function applies it, so a broker passing another id gets
  their own figures. The `private.*_for` bodies (AD-087) apply it too, so a direct call to one
  doesn't widen a broker's scope (`20261211000008`, test 127); the service role has no user and
  keeps the whole agency.
- No stored figures except exception snapshots (AD-086), as AD-069.
- Inquiry figures (new inquiries, speed to first contact, sources) place an inquiry by
  `received_at` and leave out imported ones, as the inquiry desk does (AD-069). This replaces
  the spec's `created_at` (Task 3, 2026-12-10), because an import's or a backdated entry's
  `created_at` is not when the inquiry came in.
- **Rules out:** materialised views, nightly aggregates, and broker scope enforced in the UI only.
**Why:** a stored figure can disagree with the records; scope in the UI alone leaks on a direct
call.
**Revisit if:** a report function exceeds 300 ms at 2,000 deals (spec AC-14) after indexing.

### AD-084: Closing a deal moves it to a terminal stage
**Accepted** (manager-insight plan, 2026-12-10; `spec/manager-insight.md`, founder decisions of
2026-12-10 nos. 1, 12 and the plan's answer 1). Cited from `move_opportunity_stage`.
- RPC `move_opportunity_stage` sets stage, status, `closed_at` and `lost_reason` in one statement
  under a row lock, and refuses a terminal stage type that does not match the outcome. The board
  and the deal page's close both use it; the deal page closes into the agency's first stage
  (lowest `sort_order`) of the chosen terminal type.
- The board lets the deal's owner or an owner/manager move it; the deal page's stage select stays
  open to any member (founder, 2026-12-10).
- The same rule covers the deal page's **Close**, which now goes through the RPC: a broker
  closes only their own deals, and the button is hidden on other brokers' deals (founder,
  2026-12-10, at Task 6). Before this any member could close any deal.
- The check sits in the RPC (and the action); RLS is unchanged, so it is a product rule, not a
  security boundary.
- **Rules out:** a trigger syncing status from stage, and restricting the deal page's stage select
  now.
**Why:** a deal in a Won stage with an open status is counted by no report.
**Revisit if:** pilot brokers move each other's deals from the stage select by mistake.

### AD-085: A won deal's value
**Accepted** (manager-insight plan, 2026-12-10; `spec/manager-insight.md`, founder decision of
2026-12-10 no. 3). Cited from `deal_value`.
- Value = the latest accepted offer's `amount`, else `expected_value`, else none. SQL function
  `deal_value(opportunities)` is used by every report and the board's column sums; a deal with no
  value adds to the count only.
- **Rules out:** requirement budgets, listing prices, and a new "final price" column.
**Why:** the accepted offer is the nearest recorded figure to the sale price and needs no extra
entry.
**Revisit if:** pilot managers say won values are wrong for many deals.

### AD-086: Daily exception snapshots
**Accepted** (manager-insight plan, 2026-12-10; `spec/manager-insight.md`, founder decision of
2026-12-10 no. 11). Cited from the `exception_snapshots` migration.
- Table `exception_snapshots` written by the cron route with the service role (AD-042) at the
  agency's local 08:xx, every day (the cron now runs daily; the digest keeps its weekday check),
  recording the items open at that moment, dated that agency day (founder, plan answer 3). A
  rerun the same day replaces the day's rows (`record_exception_snapshot`, one transaction), and
  rows older than 400 days are deleted by the same call; owner/manager read only; no member
  writes. A failed snapshot is logged and never stops the digest.
- No backfill: the chart starts empty on the day the module ships.
- **Rules out:** reconstructing the trend from `audit_log`, and snapshotting in pg_cron.
**Why:** exceptions are computed from current state and are not in the audit; the cron already
loops agencies at local time.
**Revisit if:** the run is slow at scale, then compute the rules in SQL.

### AD-087: The weekly owner report rides the digest cron
**Accepted** (manager-insight plan, 2026-12-10; `spec/manager-insight.md`, founder decision of
2026-12-10 no. 4b). Cited from the cron route.
- Sent by the existing cron route on the agency's Monday at 08:xx local, to active owners and
  managers with `profiles.weekly_report_enabled`, in the recipient's locale.
- One `notification_deliveries` row per user and week (kind `weekly_report`, `period_key` = the
  week's Monday), so a rerun sends once.
- Figures: the report functions' bodies take the agency explicitly (`private.*_for`), and
  `weekly_report_data(p_agency, …)`, granted to `service_role` only, reads them for the cron.
  Exceptions come from `loadExceptionCounts` in `src/domain/exceptions/state.ts`, the page's own
  code (`getDashboardData` + `buildExceptionsView`) under the agency's rules and snoozes, so the
  counts match the page and snoozes stay inside that domain (AD-071). A failed report never stops
  a digest.
- **No retry after Monday** (review, 2026-12-10, founder's call): a report that fails is left
  `failed` and is not sent later, because the next 08:xx run is Tuesday and only Monday sends.
  The daily digest has the same limit for its day. The failure is in the route's log and its
  `weekly.failed` / `weekly.agenciesFailed` counts.
- **Rules out:** a second cron, a separate run table, and sending to brokers.
**Why:** the digest route already has the hour check, the locale and the idempotency key.
**Revisit if:** owners ask for another day or a broker version, or report that one went missing
(then retry `failed` rows until Wednesday).

---

## Retired

Kept so old references resolve: AD-003 (English first: replaced by AD-031), AD-005 and AD-011
(sprint sequencing), AD-010 (free-text phones: reversed by AD-012), AD-022 ("Team Member"
placeholder: replaced by AD-023).
