# BrokerCRM Domain Model

The single reference for entities, relationships, lifecycles, invariants and vocabulary.
Built from `supabase/migrations/` and `src/domain/` as of the 120th migration
(`20261211000008_report_private_scope.sql`). It describes what is **built**;
planned modules add their area when their migrations land (`SPEC.md` §3).

**Keep it current:** any migration that adds or changes a table, a status value, a
constraint or a trigger updates this file in the same change. Any new business rule adds a
row to [Invariants](#5-invariants). Code wins over this doc: if they disagree, fix the doc
or log the gap in [Known gaps](#6-known-gaps).

Contents:
1. [Context map](#1-context-map)
2. [Entity diagrams by area](#2-entity-diagrams-by-area)
3. [Lifecycles](#3-lifecycles)
4. [Screens' derived views](#4-derived-views-today-and-exceptions)
5. [Invariants](#5-invariants)
6. [Known gaps](#6-known-gaps)
7. [Glossary EN / BG](#7-glossary-en--bg)
8. [How to extend](#8-how-to-extend-this-model)

---

## 1. Context map

Each area owns its tables. New features should land in one area, or add a new one, rather
than growing one big diagram.

```mermaid
flowchart LR
  subgraph T[Tenancy & access]
    agencies --- agency_memberships --- profiles
  end
  subgraph I[Lead intake]
    lead_sources --- inquiries
    contacts --- contact_methods
  end
  subgraph P[Pipeline & work]
    stages --- opportunities --- opportunity_participants
    opportunities --- tasks
  end
  subgraph H[History & audit]
    notes
    audit_log
    merge_history
  end
  subgraph M[Data import]
    import_jobs --- import_rows
  end
  subgraph R[Property]
    settlements --- areas
    properties --- listings
    properties --- property_parties
    properties --- opportunity_properties
  end
  subgraph N[Notifications]
    notification_deliveries
  end
  subgraph Q[Requirement]
    requirements --- requirement_locations
  end
  subgraph S[Smart lists]
    smart_lists
  end
  subgraph X[Exception rules]
    exception_rules
    exception_snoozes
    exception_snapshots
  end
  opportunities -->|snoozed on Exceptions| exception_snoozes

  T -->|agency_id on every row| I & P & H & M & N & R & Q & S & X
  opportunities -->|buyer or tenant search| requirements
  requirement_locations -->|settlement, area| areas
  contacts -->|party of| property_parties
  opportunities -->|subject or candidate| opportunity_properties
  tasks & notes -->|property_id| properties
  inquiries -->|converts to| opportunities
  inquiries -->|matched to| contacts
  contacts -->|primary contact| opportunities
  import_jobs -->|creates| contacts & inquiries
  tasks -->|trigger: next_action_at| opportunities
  opportunities & contacts & properties & listings & requirements -->|triggers| audit_log
```

Every table except `agencies`, `profiles` and the global reference table `settlements` carries
`agency_id` and is isolated by RLS
(`current_agency_id()`). `profiles` is user-level, visible to self and colleagues
(`shares_agency_with()`).

---

## 2. Entity diagrams by area

Only keys and columns that carry business meaning are shown. `id`, `created_at`,
`updated_at` exist on every table (except: `opportunity_participants`, `merge_history`,
`import_rows`, `requirement_locations` have no `updated_at`; `audit_log` uses `performed_at`).
On `properties`, `updated_at` moves only when an editable column changes: refreshing the
derived `search_vector` (an area rename) or `address_key`, or an update that changes nothing,
leaves it alone (AD-064).

### 2.1 Tenancy & access

```mermaid
erDiagram
  AUTH_USERS ||--|| profiles : "1:1 (trigger on signup)"
  AUTH_USERS ||--o{ agency_memberships : "has"
  agencies ||--o{ agency_memberships : "has"

  agencies {
    uuid id PK
    text name
    text slug UK
    jsonb settings "timezone, default_currency"
    text logo_path "NULL | <agency id>/<file> in agency-logos"
  }
  agency_memberships {
    uuid user_id FK
    uuid agency_id FK
    text role "owner | manager | broker"
    text status "invited | active | deactivated"
    uuid invited_by FK
    text invitation_email
    timestamptz invitation_sent_at "last send of an invitation; NULL on signup memberships"
    timestamptz joined_at
  }
  profiles {
    uuid id PK "= auth.users.id"
    text email
    text display_name
    text locale "bg | en"
    boolean digest_enabled "default true; daily digest on/off"
    boolean weekly_report_enabled "default true; Monday owner report on/off (AD-087)"
    jsonb notification_prefs "default {}; kind -> false turns a bell kind off"
  }
```

- **Agency profile (AD-078):** name (2–100), `settings.timezone` (an IANA zone) and `logo_path`
  change only through `update_agency_profile` (`SECURITY DEFINER`, owner of
  `current_agency_id()`); no member has an `UPDATE` policy on `agencies`, so `slug`,
  `property_code_seq` and other settings keys never change from the app. The logo lives in the
  public Storage bucket `agency-logos` (≤ 512 KB, PNG/JPEG/WebP): read by public URL, written
  and removed only by the owner, inside the folder named after their agency.

### 2.2 Lead intake

```mermaid
erDiagram
  agencies ||--o{ lead_sources : "configures"
  lead_sources |o--o{ inquiries : "source_id"
  contacts |o--o{ inquiries : "contact_id (set when matched)"
  contacts ||--o{ contact_methods : "has"
  AUTH_USERS |o--o{ inquiries : "assigned_to"

  lead_sources {
    text name
    text channel "portal | referral | website | phone | social | email | walk_in | other"
    bool is_active
    int sort_order
  }
  inquiries {
    uuid source_id FK
    uuid contact_id FK
    uuid opportunity_id FK "origin or joined deal, set on conversion"
    timestamptz joined_at "when it joined an existing deal (AD-061); NULL otherwise"
    timestamptz contacted_at "first outreach, trigger-owned, set once (AD-065); NULL = unknown"
    uuid assigned_to FK
    text status "new | contacted | converted | dismissed"
    text dismissed_reason
    text caller_name
    text caller_phone
    text caller_email
    jsonb raw_payload "original data, never modified"
    text external_ref "UK with (agency_id, source_id)"
    uuid import_job_id FK
    timestamptz received_at
  }
  contacts {
    text type "person | organization"
    text first_name
    text last_name
    text company_name
    text display_name "pg_trgm indexed"
    text status "active | archived"
    text external_ref "UK per agency"
    uuid import_job_id FK
  }
  contact_methods {
    uuid contact_id FK
    text type "phone | email | viber | whatsapp | other"
    text value "phone E.164, email lowercase"
  }
```

### 2.3 Pipeline & work

```mermaid
erDiagram
  agencies ||--o{ stages : "configures"
  stages ||--o{ opportunities : "stage_id (ON DELETE RESTRICT)"
  inquiries |o--o| opportunities : "inquiry_id (origin)"
  contacts |o--o{ opportunities : "primary_contact_id"
  lead_sources |o--o{ opportunities : "source_id"
  opportunities ||--o{ opportunity_participants : "has"
  contacts |o--o{ opportunity_participants : "contact_id"
  AUTH_USERS |o--o{ opportunity_participants : "user_id"
  opportunities |o--o{ tasks : "opportunity_id (CASCADE)"
  contacts |o--o{ tasks : "contact_id"
  inquiries |o--o{ tasks : "inquiry_id (composite FK, SET NULL)"
  AUTH_USERS |o--o{ opportunities : "assigned_to (owner broker)"
  AUTH_USERS |o--o{ tasks : "assigned_to"

  stages {
    text name "default names translated in UI"
    int sort_order
    bool is_terminal
    text terminal_type "won | lost | nurture, iff is_terminal"
  }
  opportunities {
    text title
    text type "buyer | seller | landlord | tenant"
    uuid stage_id FK
    text status "active | won | lost | nurture | archived"
    text temperature "hot | warm | cold"
    numeric expected_value
    text currency "default EUR (AD-037)"
    timestamptz next_action_at "trigger-maintained"
    timestamptz closed_at
    text lost_reason
  }
  opportunity_participants {
    uuid opportunity_id FK
    uuid contact_id FK "UK per opportunity"
    uuid user_id FK "UK per opportunity"
    text role "buyer | seller | landlord | tenant | co_owner | representative | broker | other"
  }
  tasks {
    text title
    text task_type "call | follow_up | viewing | meeting | email | other"
    timestamptz due_at
    text status "pending | completed | cancelled"
    text outcome "required to complete"
    timestamptz completed_at
    uuid inquiry_id FK "a call made on an inquiry (AD-065)"
    uuid mandate_id FK "a mandate's expiry reminder, one pending per mandate (AD-075)"
    text channel "phone | viber | whatsapp (call) | email (email); NULL otherwise"
  }
```

### 2.4 History & audit

```mermaid
erDiagram
  contacts |o--o{ notes : "contact_id"
  opportunities |o--o{ notes : "opportunity_id"
  contacts ||--o{ merge_history : "winner_contact_id"
  contacts ||--o{ merge_history : "loser_contact_id"

  notes {
    uuid contact_id FK "at least one parent"
    uuid property_id FK "at least one parent"
    uuid opportunity_id FK "at least one parent"
    text content "non-blank"
    uuid created_by FK
  }
  audit_log {
    text entity_type "opportunity | contact | inquiry | property | listing"
    uuid entity_id "polymorphic, no FK"
    text action "field_change | status_change | stage_change | assignment_change | created | merged | archived"
    text field_name
    text old_value
    text new_value
    jsonb metadata
    uuid performed_by FK
    timestamptz performed_at
  }
  merge_history {
    uuid winner_contact_id FK
    uuid loser_contact_id FK
    uuid merged_by FK
    jsonb loser_snapshot "full loser state for audit"
  }
```

The **timeline** (`src/domain/timeline`) is not a table. It reads `notes`, `tasks`,
`audit_log` and `inquiries` in parallel and merges them in memory into the
`TimelineEntry` union. A deal's timeline shows the inquiry it started from and the ones that joined
it (`opportunity_id` = the deal); a joined inquiry is marked `joined` and dated by its `joined_at`
(AD-061). The contact timeline is unchanged.
The property timeline reads the property's own `property` rows, its `listing` rows (by
`metadata.property_id`), the `opportunity` rows with `field_name = 'property_link'` for it, and
tasks with its `property_id`; a link change is one row that both timelines show (AD-057).
Listing and link rows are the only audit rows with `metadata.property_id`; `idx_audit_property`
(partial, on `agency_id, metadata->>'property_id', performed_at`) finds them.
A requirement save is one `opportunity` row with `action = 'field_change'` and
`field_name = 'requirement'` (AD-059), written by `trg_audit_requirement_changes`:
`metadata = { event: created | changed | removed, changes: [{ field, from, to }] }`. `changes`
holds only what changed (a created entry: what was set, `from` its empty value; a removed
entry: what was there, `to` its empty value). The `locations` change lists
`{ settlement_id, settlement_bg, settlement_en, area_id, area }`, so an entry keeps the names
it had. A save that changes nothing, and the cascade of a deleted opportunity, write no row.
The opportunity and contact timelines read these rows with the other opportunity rows.
`describeAudit` (`audit-event.ts`) turns a row into the event both timelines render; a
requirement row becomes the `requirement` kind, its changes shown old → new with the location
names it was saved with, in the reader's language.
A contact details save is one `contact` row with `action = 'field_change'` and
`field_name = 'details'` (AD-067), written by `trg_audit_contact_details` (AFTER UPDATE OF `type`,
`first_name`, `last_name`, `company_name`, `notes`): `metadata = { changes: [{ field, from, to }] }`,
with notes as `{ field: 'notes', changed: true }` and never their text. `display_name` is derived
and not tracked; a save that changes none of the five writes nothing. `describeAudit` reads it as
the `contactDetails` kind. `merge_contacts` sets `app.audit_skip = 'merge'` (transaction-local)
and the contact history triggers write nothing while it is set; it clears the flag before it
returns. A contact method added, removed or made primary is one `contact` row (on the method's
contact) with `field_name = 'contact_method'`, written by `trg_audit_contact_methods` (AFTER
INSERT OR DELETE OR UPDATE OF `is_primary`): `metadata = { event: added | removed | primary, type,
value, label }`, so a removed number stays readable. Silent: during a merge; a `DELETE` whose
contact is gone (cascade, import revert); an `INSERT` within 60 seconds of the contact's
`created_at` (methods saved with a new contact, or by an import in the same transaction, A2); a
method losing primary (only the one that becomes primary writes; one inserted as primary writes
`added` then `primary`). `contacts.created_at` can't be changed through the API
(`trg_keep_contact_created_at` keeps the old value for `authenticated` and `anon`), so the window
can't be moved to hide a method. `describeAudit` reads it as the
`contactMethod` kind; phones are shown grouped (`formatPhoneForDisplay`). An audit row with no
`performed_by` (an import job, a cron) is shown as "System".
An inquiry edit is history too (AD-067, FR-AUD-07), written by `trg_audit_inquiry_changes`
(AFTER UPDATE OF the caller fields, `source_id`, `subject`, `description`, `assigned_to`,
`status`) with `entity_type = 'inquiry'`. One save writes at most three rows: a `field_change` /
`details` row (`metadata.changes` as for contacts; the source stored by **name**, so renaming it
later keeps the old name; `description` as `{ field, changed: true }`, never its text); an
`assignment_change` row (see below); a `status_change` row (`metadata.dismissed_reason` on a
dismissal). `contact_id`, `opportunity_id`, `joined_at`, `contacted_at` and `updated_at` write
nothing: conversion, join, merge and the phone loop set them, and the status row already says it.
`describeAudit` reads them as `inquiryDetails`, `assignment` and `inquiryStatus`; the inquiry
panel shows them as its History (`InquiryService.getHistory`).
Every `assignment_change` row (deal, property, inquiry) gets its `metadata` from
`audit_assignment_metadata(old, new)` (AD-068): `old_email`, `new_email`, `old_name`, `new_name`
(display names at the time, so a later rename doesn't rewrite history) and `reason` when the
transaction set `app.audit_reason` (`member_deactivated` for a handover). `describeAudit` shows the
names, falls back to the emails on rows written before, and the timeline adds "· broker
deactivated" for that reason.

**Readable views** (AD-067, FR-AUD-08), for Studio, SQL and exports; no screen reads them yet.
Each is `WITH (security_invoker = true)`, `SELECT` granted to `authenticated` only, so the reader's
RLS decides the rows (another agency sees none, `anon` is refused). Each shows its table's columns
(without `search_vector`) and a name next to every id; member names are `profiles.display_name`,
else the email; joins also match `agency_id`.

| View | Adds |
|---|---|
| `deals_readable` | `stage_name`, `owner_name`, `contact_name`, `source_name`, `next_action_title` (the pending task with the earliest due, as `next_action_at`), `creator_name` |
| `tasks_readable` | `assignee_name`, `creator_name`, `deal_title`, `contact_name`, `property_code`, `inquiry_caller` |
| `contacts_readable` | `primary_phone`, `primary_email` (primary, else oldest of the type), `open_deal_count` (active or nurture, as primary contact or participant), `creator_name` |
| `inquiries_readable` | `source_name`, `broker_name`, `contact_name`, `deal_title`, `creator_name` |
| `properties_readable` | `settlement_name` (BG), `area_name`, `owner_name`, `open_listing_type` / `_price` / `_status` (the newest active or reserved listing) and `open_listing_count` (2 when a sale and a rent are open), `party_names` (current parties, owners first), `creator_name` |
| `audit_readable` | `performer_name` (NULL = System), `entity_label`: deal title, contact name, `#code` for a property or a listing's property, inquiry caller; NULL when the record is gone |

### 2.5 Data import

```mermaid
erDiagram
  import_jobs ||--o{ import_rows : "has (CASCADE)"
  import_jobs |o--o{ contacts : "import_job_id"
  import_jobs |o--o{ inquiries : "import_job_id"
  import_jobs |o--o{ properties : "import_job_id"
  import_jobs |o--o{ listings : "import_job_id"
  import_jobs |o--o{ property_parties : "import_job_id"
  import_jobs |o--o{ areas : "import_job_id"

  import_jobs {
    text entity_type "contact | inquiry | property"
    text status "draft | staged | validated | committing | completed | failed | reverted"
    text file_sha256
    int file_size_bytes "1 B .. 5 MB"
    text encoding "utf-8 | windows-1251"
    jsonb column_mapping
    jsonb options
    int total_rows
    timestamptz completed_at "starts the 7-day revert window"
    timestamptz reverted_at
  }
  import_rows {
    int row_number "UK per job"
    jsonb raw "PII"
    jsonb normalized
    text status "pending | valid | invalid | duplicate | created | updated | skipped | error | reverted | revert_skipped"
    jsonb errors "i18n codes"
    text match_reason "phone | email | external_ref | in_file | name_similar | db_recheck | address"
    uuid matched_entity_id
    uuid entity_id
  }
```

A property import (AD-064) stamps `import_job_id` on every record a row creates: the
property, its listings, its owner party, the owner contact when it is new, and new areas
(all `ON DELETE SET NULL`, partially indexed). `properties.address_key` is a stored column
generated by `property_address_key(address)`: lowercase, punctuation and the words
`ул`/`улица`/`бул`/`булевард`/`ж.к.` removed, two numbers the address keeps apart joined by `/` (`Яворов 1, 23` → `яворов1/23`, `Яворов 12, 3` → `яворов12/3`), then all other whitespace; NULL for a blank address.
It is the only copy of the address-duplicate rule (index `(agency_id, settlement_id,
address_key)`): validation asks `import_property_address_matches(items)` (`SECURITY INVOKER`,
filtered by `current_agency_id()`) for each row's key and the existing property with it.
Validation classifies a property row, in file order: owner phone must parse (else `invalid`);
an `external_ref` an existing property or earlier row has → `skipped` / `external_ref`; the
same settlement and key as an existing property → `duplicate` / `address`, as an earlier row
→ `duplicate` / `in_file`. The owner is matched by phone, then email, in the agency; a
name-only owner is always a new contact. An unmatched owner with no name is never created (no
invented names): the property imports without an owner party and `normalized.warnings` holds
`import.warnings.ownerSkippedNoName` for the preview.

`import_commit_properties(job, limit)` writes each row in its own savepoint (AD-050): it
re-checks `external_ref` (always skips) and the address (skips unless the strategy is
`create`) as `db_recheck`; creates a kept new area (`options.create_areas`, absent = all) with
`ON CONFLICT` so rows share it; re-matches a new owner by phone, then email, before creating
the contact, so rows share it; then inserts the property (code in file order), its listings
(`closed_at` = now for closed or withdrawn) and an `owner` party, all with `import_job_id`.
Under `create`, `duplicate` rows are committed too; under `skip` they stay `duplicate`. The `created` audit rows of a property and a listing carry `import_job_id`
in `metadata` when the record came from an import; the property's also carries the job's
`file_name` (only from a job of the same agency), so its timeline says "Imported from <file>" to
brokers, who can't read `import_jobs` (Task 11, as for imported contacts).

### 2.6 Notifications

```mermaid
erDiagram
  agencies ||--o{ notification_deliveries : "has"
  AUTH_USERS ||--o{ notification_deliveries : "recipient"

  notification_deliveries {
    uuid agency_id FK
    uuid user_id FK "recipient"
    text kind "daily_digest | inquiry_assigned | weekly_report"
    text period_key "UK with user_id and kind (AD-051)"
    uuid entity_id "inquiry, when the email is about one"
    text status "pending | sent | failed | skipped"
    text provider_id
    text error "provider message only"
  }
```

Written only by the service role (the digest route and `after()` work); a member reads their
own rows, an owner or manager the agency's. `pending` is a claim in flight; `sent` and
`pending` block a repeat, `failed` and `skipped` (an empty digest) can be claimed again.

**In-app notifications** (the bell; `spec/app-polish.md`, AD-076, migration
`20261208000008_notifications_in_app.sql`):

```mermaid
erDiagram
  agencies ||--o{ notifications : has
  AUTH_USERS ||--o{ notifications : "recipient"
  notifications {
    uuid id PK
    uuid agency_id FK
    uuid user_id FK "recipient"
    text kind "inquiry_assigned | deal_assigned | task_assigned | property_assigned"
    text entity_type "inquiry | opportunity | task | property (matches kind)"
    uuid entity_id "no FK: one of four tables"
    uuid actor_id FK "who assigned; never NULL from the trigger"
    timestamptz created_at
    timestamptz read_at "NULL = unread"
  }
```

- **Written only by `notify_assignment()`** (`SECURITY DEFINER`, `AFTER INSERT OR UPDATE OF
  assigned_to` on `inquiries`, `opportunities`, `tasks`, `properties`): one row when the
  assignee is set or changed by a signed-in member other than the assignee, the row has no
  `import_job_id`, the assignee is an active member of the row's agency, and their
  `profiles.notification_prefs` doesn't set the kind to `false`. Bulk changes and the handover
  fire per row, so they write one row per record; the bell groups them.
- **No stored text:** the bell builds it from i18n keys and the entity's current title; a row
  whose entity is gone (or hidden by RLS) is skipped on read and marked read, so the count never
  points at nothing.
- **Grouped lines are counted and read by span:** one actor, one kind, a time range. The bell
  reads the newest 100 rows; a line cut off by that limit is counted in SQL over its whole
  grouping minute, and reading it marks every row in the span, also those past the 100.
- Members read their own rows in their active agency and may set `read_at` only (column grant);
  no insert or delete. Read rows older than 90 days (by `created_at`, partial index
  `idx_notifications_read_created`) are purged by the daily-digest cron.
- **Preferences change one key at a time** through `set_notification_pref(kind, enabled)`
  (`SECURITY INVOKER`, the caller's own profile), so two quick toggles can't overwrite each other.

### 2.7 Property

`spec/properties.md`, AD-056, AD-057. A property is the physical asset; what is offered
(sale or rent, price) is a listing; who owns or represents it are parties; how it relates to
a deal is an opportunity link. There is no owner or price column on `properties`.

```mermaid
erDiagram
  settlements ||--o{ areas : "has"
  settlements ||--o{ properties : "located in"
  areas |o--o{ properties : "in area"
  properties ||--o{ listings : "offered as"
  properties ||--o{ property_parties : "has"
  contacts ||--o{ property_parties : "is"
  properties ||--o{ opportunity_properties : "linked"
  opportunities ||--o{ opportunity_properties : "links"
  properties |o--o{ tasks : "viewing of"
  properties |o--o{ notes : "about"

  settlements {
    text ekatte UK "NSI EKATTE code, 5 digits"
    text kind "city | village"
    text name_bg
    text name_en "Transliteration Act 2009"
    text municipality_bg_en
    text province_bg_en
  }
  areas {
    uuid agency_id FK
    uuid settlement_id FK
    text name "UK lower(name) per agency and settlement"
    bool is_active
    int sort_order
    uuid import_job_id FK "set by a property import"
  }
  properties {
    uuid agency_id FK
    int code "UK per agency, shown as #1042"
    text type "apartment | studio | maisonette | house | house_floor | plot | garage"
    int rooms "required for apartment, 1-9"
    numeric area_m2
    numeric plot_m2 "required for plot"
    int floor "<= floors_total"
    int floors_total
    text construction "brick | panel | epk | timber | other"
    int year_built
    uuid settlement_id FK "required"
    uuid area_id FK "same settlement"
    text address
    text address_key "generated: property_address_key(address)"
    uuid assigned_to FK "responsible broker"
    text status "active | archived"
    text external_ref "UK per agency"
    uuid import_job_id FK "set by a property import"
    tsvector search_vector "trigger-kept"
  }
  listings {
    uuid property_id FK
    text offer_type "sale | rent"
    numeric price "> 0"
    text currency "EUR"
    text status "active | reserved | closed | withdrawn"
    timestamptz listed_at
    timestamptz closed_at
    uuid import_job_id FK "set by a property import"
  }
  property_parties {
    uuid property_id FK
    uuid contact_id FK
    text role "owner | co_owner | representative | occupant"
    timestamptz ended_at "NULL = open"
    uuid import_job_id FK "set by a property import"
  }
  opportunity_properties {
    uuid opportunity_id FK
    uuid property_id FK "RESTRICT"
    text relation "subject | candidate"
    text status "candidate | viewed | offered | rejected | selected; NULL for subject"
    text rejected_reason "only when rejected"
  }
```

`settlements` is global (no `agency_id`), generated from the NSI EKATTE export by
`scripts/ekatte/build-settlements.ts` into one data migration: towns and villages only,
no monasteries. The picker searches by prefix on `lower(name_bg)` / `lower(name_en)`.

⌘K finds properties through `properties.search_vector` (AD-026): the code, then the address
and area name, then the settlement in both languages. `trg_property_search_vector` keeps it on
insert and on a change of code, address, settlement or area; renaming an area rewrites the
vectors of its properties (`trg_areas_search_vector_cascade`), which also moves their
`updated_at`. The 'simple' parser drops a leading `#`, so `#1042`
finds 1042; `toPrefixQuery` escapes quotes and backslashes so any input parses.

Every reference between agency rows in this area is a composite `(agency_id, x_id)` foreign
key (AD-057), including `tasks.property_id` (`ON DELETE SET NULL (property_id)`) and
`notes.property_id` (`CASCADE`). A property's open listings are those `active` or `reserved`.
A linked property and a used area can't be deleted (`RESTRICT`); they are archived or
deactivated. Ending a party keeps the row as ownership history, and a contact with parties,
ended or open, can't be deleted (`NO ACTION`, so an agency delete still cascades).

### 2.8 Requirement

`spec/requirements.md`, AD-059. What a buyer or tenant is looking for, on the opportunity
itself. The offer type is not stored: a buyer's budget is a price, a tenant's a monthly rent.

```mermaid
erDiagram
  opportunities ||--o| requirements : "buyer or tenant"
  requirements ||--o{ requirement_locations : "where"
  settlements ||--o{ requirement_locations : "settlement"
  areas |o--o{ requirement_locations : "optional area"

  requirements {
    uuid agency_id FK
    uuid opportunity_id FK "UK, CASCADE"
    numeric budget_min_max "EUR, > 0"
    text_arr property_types "subset of properties.type; empty = any"
    int rooms_min_max "1-9"
    numeric area_m2_min_max "> 0"
    int floor_min_max "-5..200, партер = 1"
    bool not_top_floor
    text_arr construction "subset of properties.construction; empty = any"
    text financing "cash | mortgage | mixed | unknown; never matched"
    text wishes "<= 2000 chars; never matched"
    bool x_must "budget, location, type, rooms, area_m2, floor, construction"
    text_arr location_keys "sorted snapshot of the locations"
  }
  requirement_locations {
    uuid requirement_id FK "CASCADE"
    uuid settlement_id FK "RESTRICT"
    uuid area_id FK "NULL = whole settlement; same settlement, RESTRICT"
  }
```

Members read both tables and write neither: `INSERT`, `UPDATE` and `DELETE` are revoked, so the
only writers are the AD-059 RPCs. `save_requirement(opportunity, fields, locations)` replaces the
whole requirement (a missing field is empty) and its locations in one transaction;
`remove_requirement(opportunity)` deletes it, its locations cascading. Both are `SECURITY
DEFINER`, lock the opportunity, and refuse with `requirements.errors.*` keys: `notFound` (not in
the caller's agency, or nothing to remove), `wrongOpportunityType`, `readOnly` (won, lost,
archived), `invalid` (a `CHECK`), `invalidLocation` (a foreign key), `locationCovered` (a whole
settlement with one of its areas) and `inactiveArea` (a deactivated area not already saved).
It stores `property_types` and `construction` in the list's order, so re-ordering them is no
change. `location_keys`
holds `settlement_id` or `settlement_id:area_id` for each location row, sorted, written with
them; it is what the `CHECK`s and the audit see of the locations. A min and max pair is shown
as one line above (`budget_min`, `budget_max`, and so on); `x_must` stands for the seven
must-have flags. `matching` treats a must-have as a filter and the rest as score.

### 2.9 Matching

`spec/matching.md`, AD-060. No table: a match is computed when it is read from `requirements`
(with `location_keys`), `properties`, `listings` and `opportunity_properties`.

- **`match_evaluate(requirement, property, listing) → jsonb { score, listed, criteria }`**:
  `IMMUTABLE`, reads only its arguments, the only place the rules live. `criteria` has one
  `{ criterion, result, must }` per criterion the requirement sets, in reading order (type,
  rooms, area_m2, location, budget, floor, construction); `result` is `match | close | miss |
  unknown | n/a`. `listed` = no must-have is close or miss, at least one applicable criterion,
  score above 0. Financing and wishes are never matched.
- **`match_properties(opportunity, include_linked, limit, offset)`** and
  **`match_opportunities(property, include_linked, limit, offset)`**: `SECURITY INVOKER` plus an
  explicit `current_agency_id()` filter. Open (`active`/`reserved`) listings of an active
  property against requirements of `active`/`nurture` buyer (sale) and tenant (rent) deals.
  Ordered reserved last, then score, then newest listing (deal side) or most recently updated
  deal (property side), then id. Each row carries `link_status`, `total_count` (rows in this
  view) and `unlinked_count` (new matches); a page past the end returns no rows. `limit` is
  capped at 100. Measured at 2,000 properties + 2,000 requirements (`scripts/matching/scale.sql`):
  p95 about 150 ms each.
- **`opportunity_properties.source`** (`manual | match | viewing`, default `manual`), set on
  insert only; a completed viewing that creates a link writes `viewing`. The app sets `manual`
  or `match` (`addCandidateSchema` refuses `viewing`).
- **App side** (`src/domain/matching/`): `MatchingService` pages the two functions (a page past
  the end returns page 1) and adds names; `toChips` maps `criteria` to chips without computing a
  result. Writes reuse `OpportunityPropertyService`: **Add as candidate / Add to this deal**
  creates a `candidate` link with `source = match`; **Not suitable** (`rejectFromMatch`) creates a
  `rejected` link with the optional reason and `source = match`, so the property leaves the new
  matches. Links with `source = match` show "From matches" on both pages. Screens: the deal's
  "Подходящи имоти" section, and the property's "Подходящи купувачи / наематели" section (one
  section; a property listed for sale and rent shows both kinds of deal with their type).

### 2.10 Smart lists

`spec/smart-lists.md`, AD-062, AD-063. **Built** (module `smart-lists`, Done 2026-11-08): the
table, the three list functions, last touch, the overview (`/lists`), the list page
(`/lists/[id]`), Work through, saved lists and sharing.

```mermaid
erDiagram
  agencies ||--o{ smart_lists : has
  smart_lists {
    uuid created_by "creator, never changes"
    text name "1-60, unique per member ignoring case"
    text entity "opportunity | inquiry, never changes"
    jsonb filter "one shape per entity (Zod); includes sort"
    boolean shared "owner/manager only"
  }
```

- **`smart_lists` holds custom lists only.** The eleven built-in lists are code
  (`src/domain/smart-lists/built-in.ts`), not rows. Not audited.
- **Access:** a personal list is seen and changed by its creator only (a manager can't); only an
  owner or manager can insert or update to `shared = true`; a shared list is seen by the agency
  and renamed, edited or deleted by owners and managers; **only the creator can unshare** (the
  UPDATE policy's `WITH CHECK`: `shared OR created_by = auth.uid()`). `agency_id`, `created_by` and
  `entity` never change. At most 50 lists per member (`smartLists.errors.limit`), of which at most
  5 opportunity lists with `has_new_matches` (`smartLists.errors.matchListLimit`). A member's lists
  go with their auth user (`ON DELETE CASCADE`), shared ones included; deactivating a membership
  keeps them.
- **Last touch** (view `deal_last_touch`, `security_invoker`; `opportunity_last_touch(opportunities)`
  reads it; not stored): the latest completed task's `completed_at` or note's `created_at` on the
  deal, else its `created_at`. Never `updated_at` (edits and merges move it); a cancelled task
  isn't a touch. A view because the list needs it for hundreds of deals: the function, which
  can't be inlined, cost 63 ms for 150 deals against 6.7 ms for the same query inline.
- **`smart_list_opportunities(filter, limit, offset, after)`**: `SECURITY INVOKER` plus an
  explicit `current_agency_id()` filter; the only place a deal list is evaluated. Filter keys
  `status[]` (default `active`), `type[]`, `stage_id[]`, `temperature[]`, `source_id[]`,
  `assigned_to` (`me` = `auth.uid()` | `unassigned` | user id), `next_action` (`none | overdue |
  today | upcoming`; `overdue`/`today` place a deal by `next_action_at`, its earliest pending
  task, so a deal is in one of the two at most), `no_touch_days` (last touch at least N×24 h ago;
  a whole number ≥ 1, any other value matches nothing), `has_new_matches`,
  `viewing_feedback_due` (a `scheduled` viewing whose `scheduled_at` + duration is before now),
  `offer_pending` (a `pending` offer), `search` (title, `%` and `_` literal), `sort`
  (`created_desc` | `last_touch_asc` | `next_action_asc` | `viewing_due_asc` (oldest such viewing)
  | `offer_pending_asc` (oldest pending offer); the last two only with their key, which Zod
  enforces and the SQL otherwise ignores for `created_desc`; ties by `id`). The two property-deal
  keys are one aggregate each over the agency's viewings or offers, joined to the deals
  (`property-deals` Task 14, `114-smart-list-property-deals.sql`); the deal list takes them as
  `?viewings=feedback` and `?offers=pending`. Day windows come from `agencies.settings->>'timezone'` (default `Europe/Sofia`) and
  match `getTodayWindows`: overdue before now, today from now to the next agency midnight,
  upcoming from that midnight to midnight + 4 calendar days. A page returns `last_touch`,
  `total_count` (the whole list, before paging and before `p_after`) and `sort_key`
  (`[position, id]`, both exact below 2^53); passing a row's key as `p_after` returns the rows
  strictly after it, even once that deal has left the list. `limit` is capped at 100. The clock is
  a parameter of `smart_list_opportunities_at` (tests fix it); the public function passes `now()`.
- **New matches** (view `private.deal_match_rows`, `security_invoker`; in `private` so the API
  doesn't expose it, `authenticated` has USAGE and SELECT for the invoker functions): the one join of "which open
  listings of the right offer type fit this deal", extracted from `match_properties`, which now
  reads it, so `match_properties.unlinked_count` and the list's `new_matches` are the same rule.
  A match is new when the property has no link to the deal in any status (`op.is_new`). A view,
  not a function, because only a view is inlined, so "has a new match" as a per-deal
  `LATERAL … LIMIT 1` stops at the first match (a SQL function with the required `search_path`
  always computes every row). Before `match_evaluate` runs, a pre-filter drops pairs that fail a
  must-have type, budget or location; these are necessary conditions on the same columns, and
  `092-smart-list-new-matches.sql` compares the result with a count made from `match_evaluate`
  alone. `smart_list_opportunities` takes `has_new_matches` (true: at least one new match) and
  returns `new_matches` (the exact count) for the rows of the page, otherwise NULL; there is no sort by
  count (founder, Checkpoint 1: counting every deal took 57 s at 2,000 deals). Measured at 2,000
  deals (`scripts/smart-lists/scale.sql`, one broker owns all): `has_new_matches` over every deal
  0.9 s; a page of 20 of the new-matches list 1.3 s (the total over every deal plus 20 counts); on
  "Mine" for a broker with about 70 deals roughly 30 times less.
- **`smart_list_inquiries(filter, limit, offset, after)`**: the same shape for inquiries
  (`SECURITY INVOKER`, explicit agency filter, `total_count`, `sort_key`, `limit` capped at
  100). Filter keys `status[]` (absent = every status, as the inquiry list shows today),
  `assigned_to` (`me | unassigned | user id`), `source_id[]`, `search` (caller name, phone,
  email or subject; `%` and `_` literal), `sort` (`received_desc` default, ties by `id`
  descending | `received_asc`).
- **App side** (`src/domain/smart-lists/`): `built-in.ts` is the only definition of the eleven
  built-in lists (filters, scope, i18n key; "Огледи без обратна връзка" and "Оферти чакащи
  отговор" come from `property-deals`); `SmartListService` decides which lists a viewer sees
  and on which scope (brokers always Mine; the two unassigned lists are owner/manager only) and
  asks for every count of the overview in one `smart_list_counts` call per 100 lists. The
  opportunity list page reads through `smart_list_opportunities` too, so a list and its saved
  copy can't disagree.
- **Saved lists come from the entity list's URL** (AD-063): "Save as list" and "Update list" send
  the page's URL params and the server maps them (`url-filter.ts`, through the deal list's own
  `toListFilter`) by the list's own `entity`. Deal lists store the page's filters, inquiry lists
  status and search, both newest first. A filter the page can't show (`me`, `unassigned`, several
  values, another sort, a stale shape) makes "Edit filters" warn before Update replaces it.
  A stored filter that no longer parses shows "edit this list" instead of rows (rule 5).
- **Work through** keeps the queue in the URL (`/opportunities/[id]?list=…&pos=…&key=…`); each
  step is a GET to `/lists/[id]/step` that re-runs the list and redirects to the next deal or to
  "List done" (AD-062).
- **`smart_list_counts(lists)`**: `[{ key, entity, filter }]` in, `(key, count)` out in one call.
  Each count is the list function's `total_count` capped at 1000 ("999+" in the UI), so a count
  can never differ from its list. The filter's `sort` is dropped first: a count never needs it. Bad input raises i18n keys (`smartLists.errors.invalidLists`,
  `invalidEntity`, `tooManyLists` for more than 100 lists), never SQL text.

### 2.11 Exception rules and snoozes

`spec/work-views.md`, AD-070, AD-071. **Built** (module `work-views`): the rules driving
Exceptions, their settings screen (`/settings/rules`, which upserts all seven rows at once with
`saveExceptionRulesAction`, `exceptionRulesSchema` checking each range) and snoozing a deal item.

```mermaid
erDiagram
  agencies ||--o{ exception_rules : has
  exception_rules {
    uuid agency_id PK "with rule_key"
    text rule_key PK "unassigned_inquiry | deal_no_next_action | deal_stale | overdue_tasks | owner_deactivated | mandate_expiring | deposit_no_contract"
    boolean enabled "owner_deactivated always true"
    int threshold "minutes or days per rule, 0 when none"
    text severity "critical | attention | info"
    uuid updated_by "the saver, auth.uid()"
    timestamptz updated_at
  }
  opportunities ||--o{ exception_snoozes : "snoozed (CASCADE)"
  exception_snoozes {
    text rule_key "deal_no_next_action | deal_stale"
    uuid snoozed_by "auth.uid()"
    timestamptz snoozed_until "after created_at, within 31 days 1 hour"
    text reason "0-200"
    timestamptz ended_at "Върни сега or replaced; set once"
    uuid ended_by
  }
  agencies ||--o{ exception_snapshots : "daily (CASCADE)"
  exception_snapshots {
    date day "agency-local; unique with agency, rule, broker"
    text rule "a rule key"
    uuid broker_id "responsible member; NULL = no owner; user deleted, CASCADE"
    int open_count ">= 0"
    int critical_count "0..open_count"
  }
```

- **A missing row is the rule's default**, defined once in `src/domain/exceptions/rules.ts`
  (`RULE_DEFINITIONS`, `resolveRules`): Unassigned inquiry 15 min critical (0–1,440); Deal
  without next step, no threshold, attention; Stale deal 7 days attention (1–90); Overdue tasks
  0 days attention (0–30); Owner deactivated, no threshold, critical, always on; Expiring
  exclusive mandate 14 days attention (1–60) and Deposit without contract 7 days critical (1–60),
  both from `property-deals` (FR-MGR-09, FR-MGR-10), neither snoozable. No seed, nothing
  in `create_agency_with_owner`. Rows are written when an owner or manager saves the settings.
- **Access:** members read their agency's rows (the inquiry desk target and Today's card read
  the inquiry threshold); owners and managers insert and update, in their own name
  (`updated_by = auth.uid()`); no DELETE (a rule is switched off with `enabled = false`). Not
  audited: the screen shows the last `updated_by` / `updated_at`.
- **Snoozes** (`exception_snoozes`, AD-071): a deal item snoozed until the agency midnight that
  starts the chosen date (tomorrow to day +31; the database allows 31 days and 1 hour, which day +31
  can reach across the October clock change). In force while `ended_at` is null and
  `snoozed_until > now`; one open per deal (partial unique index), so it applies to whichever deal
  section holds the deal, and `snooze_exception` ends the open one before inserting. Never on a
  rule saved as `critical` (insert trigger; a missing rule row is `attention`), and the view
  ignores a snooze while its section is critical. Owners and managers read and write
  (`SECURITY INVOKER` RPCs over RLS, column grants and triggers that hold for direct writes too);
  no DELETE, rows go with the deal. **Read by Exceptions only**: Today, the deal list, Smart Lists
  and the digest never read it (`snooze-boundary.test.ts`). The weekly report and the snapshot
  get Exceptions' counts through `src/domain/exceptions/state.ts`, inside this domain.
- **Snapshots** (`exception_snapshots`, AD-086, `manager-insight`): the cron route, at each
  agency's 08:xx every day, records the open items per enabled rule and responsible member, dated
  that agency day (`snapshotRows`: the sections' counts, an overdue-tasks row counting its
  tasks, snoozed deals left out unless the rule is critical; `critical_count` = `open_count` on a
  critical rule). Every enabled rule gets a no-owner row, zero when empty, so a quiet day is still
  a day. `record_exception_snapshot` (service role only) replaces the day's rows and deletes
  rows older than 400 days in one transaction. Owners and managers read their agency's rows;
  brokers none; no member writes (no INSERT/UPDATE/DELETE grant). No backfill.

### 2.12 Property deals

`spec/property-deals.md`, AD-073…075, migrations `20261130000001` to `20261201000003`: viewings,
offers with the deposit step, and mandates. Their two exception rules are in §2.11 and §4, their
two built-in lists in §2.10.

```mermaid
erDiagram
  opportunities ||--o{ viewings : "buyer or tenant deal (CASCADE)"
  properties ||--o{ viewings : "RESTRICT"
  tasks ||--|| viewings : "its one viewing task (CASCADE)"
  viewings ||--o{ viewing_attendees : "CASCADE"
  contacts ||--o{ viewing_attendees : "client, owner, other"
  opportunities ||--o{ offers : "buyer or tenant deal (CASCADE)"
  properties ||--o{ offers : "RESTRICT"
  listings ||--o{ offers : "the open listing fitting the deal (RESTRICT)"
  offers ||--o| offers : "countered by (parent_id, CASCADE)"
  listings ||--o{ mandates : "CASCADE; one open per listing"
  contacts |o--o{ mandates : "signed_with (SET NULL)"
  mandates |o--o{ tasks : "the expiry reminder (mandate_id, SET NULL)"
  viewings {
    uuid task_id UK "a pending viewing task on the same deal and property at insert"
    timestamptz scheduled_at "always the task's due_at"
    smallint duration_minutes "15-240, default 45"
    uuid assigned_to "always the task's assignee"
    text status "scheduled | done | cancelled | no_show"
    text interest "high | medium | low | none; set exactly when done (migrated: may be NULL)"
    text feedback "0-2,000"
    text cancel_reason "0-500"
    boolean migrated "backfilled from a viewing task (Task 5)"
  }
  viewing_attendees {
    uuid contact_id "or user_id, exactly one"
    uuid user_id "an active member"
    text role "client | owner | co_broker | other"
  }
  offers {
    uuid listing_id "the listing whose offer_type fits the deal, open when made"
    uuid parent_id UK "the pending offer it counters, on the same link"
    text side "client | owner; a first offer is the client's, then they alternate"
    numeric amount "numeric(12,2) EUR > 0; for rent the monthly rent"
    date valid_until "optional; past it reads Изтекла, computed on read"
    text conditions "0-1,000"
    text status "pending | accepted | rejected | withdrawn | countered"
    timestamptz decided_at "set exactly when the status left pending"
    numeric deposit_amount "EUR > 0; accepted sale offers only; set with deposit_paid_on"
    date deposit_paid_on "the day the deposit was paid"
    date preliminary_contract_on "the предварителен договор; only after a deposit"
  }
  mandates {
    uuid listing_id "the listing it covers; sale and rent have their own"
    uuid property_id "always the listing's property (set by the guard)"
    text kind "exclusive | non_exclusive"
    date starts_on
    date expires_on "required for exclusive; after starts_on"
    uuid signed_with "an open party of the property when signed"
    text notes "0-500"
    date ended_on "NULL = open; set when ended, renewed or the listing closed"
  }
```

- **Writes:** `schedule_viewing` (`SECURITY INVOKER`) checks the deal type and that the deal is
  open (`active` or `nurture`), the property, that the deal hasn't rejected it, an open listing
  fitting the deal (buyer → sale, tenant → rent; `active` or `reserved`) and the broker, then
  inserts the missing candidate link (`source = 'viewing'`), the task, the viewing and its
  attendees: NULL adds the deal's primary contact as `client`, `[]` adds nobody. A viewing's
  outcome (status, interest, feedback, cancel reason, completion time) is written only by
  `complete_viewing`, `cancel_viewing` and the task sync, which set the transaction-local flag
  `app.viewing_outcome`; `TaskService.cancel` cancels a scheduled viewing's task through
  `cancel_viewing`.
- **The task drives the time and the broker** (`sync_viewing_from_task`, after a task update):
  a new `due_at` or `assigned_to` is copied to the viewing, a cancelled task cancels it with the
  task's outcome as the reason. Only a viewing RPC completes it (V3).
- **Viewing tasks from before the module** (FR-VIE-04) were backfilled once by
  `backfill_viewings_from_tasks()` (`migrated = true`): pending → scheduled, completed → done
  (the outcome as feedback unless it is an i18n key, interest NULL), cancelled → cancelled, the
  deal's primary contact as client. A viewing task without a property, or pending without a due
  date, stays a plain task: task lists embed the task's viewing (`Task.viewing`), and only a task
  with one completes through the viewing dialog. The backfill's `created` audit rows are hidden on
  the timelines (`hiddenOnTimeline`).
- **Offers** (AD-074) are written only by `make_offer` and `decide_offer` (`SECURITY INVOKER`),
  which set the transaction-local flag `app.offer_write`; `guard_offer_write` refuses any other
  insert or update (`errors.offer.through_rpc`). `make_offer` checks an open buyer or tenant deal,
  a candidate link it hasn't rejected and the property's open listing fitting the deal, locks the
  link, then inserts the offer (a counter first sets its pending parent `countered`) and moves the
  link `candidate | viewed → offered`. `decide_offer` accepts, rejects or withdraws a pending offer;
  accepting locks the deal, refuses while another link is `selected` and selects this one, without
  moving the deal's stage or status (spec A5). Each change is one `offer` audit row whose metadata
  carries the deal, the property, the side and the amount. The deal's Имоти tab shows each link's
  chain newest first (a counter before the offer it answers) with the difference from the asking
  price; it offers "Нова оферта" only while the link has no pending or accepted offer (UI only: the
  database allows a new chain after an acceptance).
- **Offers elsewhere (FR-OFF-05), read-only:** the property's Оферти section and its seller or
  landlord deal (through the `subject` link) group the property's offers by buyer deal; the
  Купувачи tab and the deal's side panel show the latest pending or accepted offer as "Оферта
  € 228 000", before a viewing chip. Each offer event is one timeline entry on the buyer deal (by
  `metadata.opportunity_id`), the property (by `metadata.property_id`) and the seller deal (by its
  subject's `metadata.property_id`): the parent's `countered` row is hidden, since the counter's
  `created` row tells it (`hiddenOnTimeline`).
- **The deposit (капаро, FR-OFF-04)** is three fields on an accepted sale offer, written by
  `record_deposit` (`SECURITY INVOKER`, the `app.offer_write` flag): the amount with its paid date,
  and the preliminary contract date, then or later (a NULL keeps the saved one). Recording it sets
  an `active` listing `reserved` (the listing audit records it). Each save is one `offer` audit row
  (`field_name = 'deposit'`, the three values in metadata, `first` on the first save), shown as
  "Капаро" on the deal, property and seller deal timelines. A buyer deal's path adds a Капаро
  milestone after the agency's open stages and before the closing stage: done once one of its
  offers has a paid deposit (`withDepositStep`; not a stage, so the stage doesn't move).
- **Mandates** (AD-075) are written only by `save_mandate` (new, edit, or a renewal that ends the
  open one today and inserts a new row) and `end_mandate` (`SECURITY INVOKER`), which set the
  transaction-local flag `app.mandate_write`; `guard_mandate_write` refuses any other insert or
  update (`errors.mandate.through_rpc`), fixes the listing and property, keeps an ended mandate
  read-only and checks `signed_with` is an open party of the property. A listing that becomes
  `closed` or `withdrawn` ends its open mandate (`trg_end_mandate_on_listing_close`, flag
  `system`; archiving a property withdraws its listings, so it ends them too). `merge_contacts`
  moves `signed_with` to the winner (flag `merge`, not audited).
- **The expiry reminder** (`sync_mandate_reminder`, after a mandate insert or a new `expires_on`
  or `ended_on`): one pending `follow_up` task with `tasks.mandate_id`, due
  `mandate_reminder_due(expires_on)` = 14 days before at 10:00 agency time, or tomorrow 10:00 when
  that has passed (wall-clock in the agency's zone, so DST never shifts it). It is for the
  property's `assigned_to` (the caller when that isn't an active member), on the property's open
  (`active` / `nurture`) subject deal when there is one, with `signed_with` as its contact; its
  title is the caller's `p_reminder_title` ("Подновяване на договор #1042"). A new expiry moves the
  pending reminder (or creates one if it was done); ending the mandate, clearing the expiry or
  deleting the mandate (`trg_cancel_mandate_reminder_on_delete`, also when the property's delete
  cascades) cancels it with the outcome `mandates.outcome.reminderCancelled`. A new active
  responsible broker on the property takes the pending reminders the previous one held (any, when
  there was none); one handed to someone else stays theirs
  (`trg_mandate_reminders_follow_property`).
- **Mandate audit:** `audit_mandate_changes` writes `mandate` rows: `created` (the kind; a
  renewal's row names the mandate it replaces in `metadata.renews`, from the flag
  `app.mandate_renews` that `save_mandate` sets), one `field_change` per edit (rule 7: one
  timeline entry) with every changed term (kind, starts_on, expires_on, signed_with, notes) as
  `metadata.changes` `{field: {old, new}}` and `field_name` `expires_on` when the expiry moved
  (old and new value the expiry), else `terms`, and one `status_change` `open → ended`
  whose `metadata.reason` is `ended`, `renewed` or `listing_closed`; `metadata` carries the
  property, its code, the listing's offer type and the terms, so the property timeline reads it
  through `metadata.property_id`, and so does the timeline of a deal whose subject the property is
  (`describeAudit` → `mandate`). A renewed mandate's end is hidden
  there (`hiddenOnTimeline`), so a renewal shows once, as "Подновен договор".
- **Mandates on the property page (FR-MAN-01…04):** the header shows each open listing's open
  mandate ("ексклузивен до 20 февруари"; the listing type is added when sale and rent both have
  one, `openMandates`). The overview's Договор section lists per open listing its current
  mandate with Промени, Поднови and Прекрати (or Добави договор) and its past mandates
  (`mandatesByListing`); `MandateDialog` offers the property's open parties as "Подписан с". One
  `MandateRepository.listForProperty` query per page load. The reminder's title is built in the
  caller's language from the property code (`Mandates.reminderTitle`).
- **Audit:** `audit_viewing_changes` writes `viewing` rows (created, `scheduled_at`, assignment
  with names, status with interest, feedback and reason); `metadata` holds the deal and the
  property, so the property timeline reads them through `metadata.property_id` and the deal
  timeline through `metadata.opportunity_id` (`idx_audit_deal_events`). Both show each row once
  (`describeAudit` → `viewing`), and leave out a task its non-migrated viewing stands for
  (`taskHiddenOnTimeline`).
- **Reads:** one viewings query per page (`ViewingRepository.listForDeal` / `listForProperty`,
  attendee names included). The deal's Имоти tab lists each link's viewings; the side panel and
  the property's Купувачи rows show the latest viewing that wasn't cancelled ("Оглед 20 ноември",
  `chipViewing`); the property overview counts the done ones.

### 2.13 Shell: recently opened items

`spec/app-polish.md`, AD-077, migration `20261208000006_recent_views.sql`.

```mermaid
erDiagram
  agencies ||--o{ recent_views : has
  recent_views {
    uuid user_id PK "FK auth.users"
    uuid agency_id PK "FK agencies"
    text entity_type PK "contact | opportunity | property | inquiry"
    uuid entity_id PK "no FK: one of four tables"
    timestamptz viewed_at
  }
```

- **One row per user, agency and record**, the newest 20 kept. Written only by `record_view`
  (`SECURITY DEFINER`: checks the record is in `current_agency_id()`, upserts `viewed_at`,
  trims to 20). Members read and delete their own rows in their active agency; nobody reads
  anyone else's, a manager included.
- **No FK to the record:** titles and sublines are resolved at read time under RLS
  (`RecentViewRepository.resolve`, one `IN` query per type), so a deleted record, another
  agency's id or a contact that lost a merge (a `merge_history` loser) never shows; an older
  view fills its place. The sidebar shows 5.
- **Written** from the contact, deal and property pages and the selected inquiry, after paint
  (`RecordView` → `recordViewAction`), which returns the fresh list to the sidebar.

---

## 3. Lifecycles

Statuses are enforced as `CHECK` value lists. **Transitions** are enforced only where
the "Enforced by" note says so; everything else is convention in services.

### 3.1 Inquiry

```mermaid
stateDiagram-v2
  [*] --> new
  new --> contacted : broker records outreach
  new --> converted : opportunity created or joined
  contacted --> converted : opportunity created or joined
  new --> dismissed : dismissed_reason
  contacted --> dismissed : dismissed_reason
  converted --> [*]
  dismissed --> [*]
```

Enforced by: `InquiryService` checks `INQUIRY_STATUS_TRANSITIONS`
(`src/domain/inquiries/validation.ts`); `converted` and `dismissed` are final. The database
checks the value list; the RPC `convert_inquiry` also refuses to convert a final inquiry, under a
row lock, so two simultaneous conversions can't both succeed.

A join (AD-061) also ends in `converted`: `inquiries.opportunity_id` is the joined deal and
`opportunities.inquiry_id` stays the origin only, so an inquiry is "joined" when the two differ. `inquiries.joined_at` records when (not
`updated_at`, which a contact merge moves).

`inquiries.contacted_at` (AD-065) is stamped `now()` once, when the inquiry leaves `new` for
`contacted` or `converted`: a completed `call` or `email` task with its `inquiry_id` moves
`new → contacted`, and so do "Mark contacted" and a conversion without a logged call. The task's
`completed_at` is never used (members can write it). A
dismissal from `new` leaves it `NULL`, and so does every inquiry already past `new` when the
column was added (no backfill).

An inquiry's tasks follow it (AD-065): when it gets a deal (conversion or join) or a contact,
its tasks get them where theirs are empty, completed calls included; when it is dismissed, its
pending tasks are cancelled with outcome `phoneLoop.cancelledByDismiss`.

### 3.2 Opportunity: status and stage

An opportunity has two independent axes: `stage_id` (position in the agency's pipeline)
and `status` (lifecycle).

```mermaid
stateDiagram-v2
  [*] --> active
  active --> won : close(won)
  active --> lost : close(lost) + lost_reason
  active --> nurture : close(nurture)
  won --> active : reactivate
  lost --> active : reactivate
  nurture --> active : reactivate
  active --> archived
```

- `close()` sets `status` and `closed_at` (and `lost_reason` for lost);
  `reactivate()` sets `active` and clears both.
- Default stages (seeded per agency, BG or EN by signup locale): New → Attempting Contact
  → Qualified → Active → Viewing → Offer → Negotiation → Won | Lost | Nurture (terminal).
- An agency must keep at least one `won` and one `lost` terminal stage
  (`StageService`). A stage used by opportunities can't be deleted (service plus FK `RESTRICT`).
- See [Known gaps](#6-known-gaps): stage and status are not synchronised.

### 3.3 Task

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> completed : outcome required (Zod)
  pending --> cancelled
  completed --> [*]
  cancelled --> [*]
```

`completeWithNext` optionally creates the next task (inherits opportunity and assignee)
and optionally moves the opportunity's stage. Both are optional (AD-014 soft
enforcement); the UI prompts for them. Every insert, delete, or change to `status` or
`due_at` recomputes `opportunities.next_action_at` = earliest pending `due_at` (trigger).

Only a `pending` task can be edited, rescheduled, cancelled or completed; `completed` and
`cancelled` are final (`TaskService`, `DomainError('errors.task_not_pending')`, plus a
`status = 'pending'` filter on the write, which raises the same error when someone else
changed the task first; AD-046). Cancelling keeps the optional reason in
`outcome`. Reschedule presets (+1 h, tomorrow 09:00, +2 days, next Monday 09:00) and every
`datetime-local` due date are read in the agency's timezone (presets in
`src/domain/tasks/reschedule.ts`, `parseAgencyLocal` in `src/lib/time/agency-day.ts`).

### 3.4 Membership and invitation

```mermaid
stateDiagram-v2
  [*] --> invited : owner invites (admin API creates auth user)
  [*] --> active : create_agency_with_owner (signup, role owner)
  invited --> active : accept_pending_invitations()
  active --> deactivated : deactivate_member() (owner; hands over open work or keeps it, T8)
  deactivated --> active : reactivate (work doesn't move back)
```

`invitation_sent_at` is set on invite and on each resend. `claim_invitation_resend` (SECURITY
DEFINER) lets an owner resend any pending invitation and a manager a broker's, at most once per 5
minutes, and the service sends the email only after the claim (AD-061).

A user can have at most one `active` membership (partial unique index).
`user_id` and `agency_id` of a membership can never change (trigger).

### 3.5 Import job

```mermaid
stateDiagram-v2
  [*] --> draft : file chosen (client parses)
  draft --> staged : rows staged in 500-row chunks
  staged --> validated : rows classified
  validated --> committing : first commit batch
  committing --> committing : batch {processed, remaining}
  committing --> completed : remaining = 0
  draft --> failed
  staged --> failed
  committing --> failed
  completed --> reverted : owner/manager, within 7 days
```

Revert deletes only created records nobody has worked on since (AD-036). A contact is kept if
it was edited or gained a note, task, opportunity, participant, inquiry or merge; the note its
own import row brought in doesn't count unless it was edited. An inquiry is kept if it was
edited or converted. A property (property jobs, AD-064) is kept if it was edited or archived,
or has a note, a task, an opportunity link, a listing not from the job or changed since, or a
party not from the job, ended or changed, or lost a listing or the owner party its row created
(deleted by hand) (M4). Properties go first (their listings and parties
cascade), then the contact rule, which then finds their owners free; last, the job's areas no
property or requirement uses. A property job's result also counts `properties` and `areas`.
Rows that created a record become `reverted` or `revert_skipped`; rows that created nothing
keep their status.

A duplicate found only at commit (`match_reason = 'db_recheck'`) is `skipped`, or created
under the `create` strategy. The "update existing" strategy isn't built and isn't offered;
a job that still has it stored skips.

### 3.6 Property and listing

```mermaid
stateDiagram-v2
  state "Property" as P {
    [*] --> active
    active --> archived : archive (withdraws open listings)
    archived --> active : unarchive
  }
  state "Listing" as L {
    [*] --> l_active
    l_active --> reserved
    reserved --> l_active
    l_active --> closed
    reserved --> closed
    l_active --> withdrawn
    reserved --> withdrawn
  }
```

`closed` and `withdrawn` are final and read-only (rule 4, trigger `guard_listing_update`, which
also sets `closed_at`); reopening means a new listing, so the price history stays in the audit
log. Unarchiving a property doesn't reopen its withdrawn listings. An archived property gets no
new listing, link or viewing task (rule 8).

### 3.7 Opportunity–property link

A `subject` link has no status. A `candidate` link's status (`candidate | viewed | offered |
rejected | selected`) can move to any other value, because brokers correct mistakes (rule 6).
The one automatic move is rule 7 (L13): a viewing becoming `done` (or, for a `viewing` task
without a viewing record, completing it) sets `candidate → viewed`, or creates the link as
`viewed` on a buyer or tenant deal when it was missing and the property is active. A no-show or
a cancelled viewing doesn't move it. It never touches `offered`, `rejected`,
`selected` or `subject`. Every change, including adding and removing a link, is one
`opportunity` audit row with `field_name = 'property_link'` and `metadata.property_id`, except
when the whole agency is deleted (its audit log goes with it). A link can't move to another
property or deal (L17).

### 3.8 Viewing

```mermaid
stateDiagram-v2
  [*] --> scheduled : schedule_viewing (with its task)
  scheduled --> scheduled : the task is moved or reassigned
  scheduled --> done : complete_viewing (interest required)
  scheduled --> no_show : complete_viewing
  scheduled --> cancelled : cancel_viewing, or its task cancelled
  done --> [*]
  no_show --> [*]
  cancelled --> [*]
```

Only `scheduled` moves; the other three are final and read-only (V3). Completing writes the
viewing first, then completes its task with the outcome key `viewings.outcome.done` or
`viewings.outcome.noShow`; `cancel_viewing` cancels the task with `viewings.outcome.cancelled`.
A plain completion of the task is refused while the viewing is scheduled. A viewing in the past
that is still `scheduled` is "без обратна връзка"; nothing changes it on its own. The optional
follow-up ("Обратна връзка след оглед", the next agency day 10:00) is an ordinary task created
after the completion (AD-014): if it fails, the viewing stays done.

While a `scheduled` viewing assigned to a member runs (`scheduled_at <= now < scheduled_at +
duration`), the sidebar user chip shows "На оглед до HH:MM" in agency time instead of the role
(`ViewingRepository.currentFor`, one query on `idx_viewings_agency_scheduled`, then the pure
`onViewingUntil`; overlapping viewings run to the later end). It is derived only: there is no
manual status, and the chip goes back to the role at the end minute without a reload.

### 3.9 Offer

```mermaid
stateDiagram-v2
  [*] --> pending : make_offer (a first offer or a counter)
  pending --> countered : a counter-offer answers it
  pending --> accepted : decide_offer (the link becomes selected)
  pending --> rejected : decide_offer
  pending --> withdrawn : decide_offer
  countered --> [*]
  accepted --> [*]
  rejected --> [*]
  withdrawn --> [*]
```

Only `pending` moves; the rest are final and read-only (F3). A chain is a first offer and its
counters; rejecting or withdrawing ends it, and the next offer on the link starts a new chain.
"Изтекла" is `valid_until` before the agency's today, shown on read and never a status.

### 3.10 Mandate

```mermaid
stateDiagram-v2
  [*] --> open : save_mandate (new or renewal)
  open --> open : save_mandate (edit the terms; a new expiry moves the reminder)
  open --> ended : end_mandate (reason ended)
  open --> ended : a renewal replaces it (reason renewed)
  open --> ended : the listing closes or is withdrawn (reason listing_closed)
  ended --> [*]
```

Open means `ended_on` is NULL; an ended mandate is read-only (D2) and stays as the listing's
contract history. Ending cancels the pending reminder.

---

## 4. Derived views: Today and Exceptions

Not stored. Today is assembled in `src/app/(dashboard)/today/today-data.ts` from
`src/domain/tasks` and `src/domain/inquiries`; Exceptions in `src/domain/exceptions`. Both use
agency-local day boundaries (`src/lib/time/agency-day.ts`).

**Today** (`/today`): "my" work for everyone by default. Owners and managers can switch to
the whole agency with `?scope=agency`, which drops the "mine" filter (AD-044). Brokers always
see their own.

| Section | Definition |
|---|---|
| New inquiries | inquiries `status = 'new'` assigned to me |
| Overdue | my tasks `pending` with `due_at < now` |
| Due today | my tasks `pending` with `now ≤ due_at <` agency midnight |
| Upcoming | my tasks `pending` from tomorrow 00:00 to the end of day +3 (agency tz) |
| At risk | my opportunities `active` with `next_action_at` null |

The ranges are half-open and contiguous (`getTodayWindows`), so a task is in one section only.

Planning aids (module `work-views`, AD-069), computed on read, nothing stored:

- **Week strip** (`?day=`): seven agency days from today with dots for my pending tasks
  (`TaskService.listWeek`, `bucketByAgencyDay`); a future day replaces Due today with that
  day's tasks, Overdue and At risk stay. A past or malformed day falls back to today.
- **Task-type tabs** (`?type=call|viewing|follow_up`): count and filter the task cards on screen
  (Overdue and Due today, or the selected day); `meeting`, `email` and `other` only under All.
- **"Най-важно сега"** (`pickMostImportant`): one item, in this order: a `new` inquiry waiting
  over the `unassigned_inquiry` threshold, the most overdue task, the next task today; within
  each the earliest wins, then a hot deal, then the id. Mine scope and today only.

**Inquiry desk** (`/inquiries`, `deskKpis`): over the agency, not the list's filter, imports
(`import_job_id`) left out: new today (and still `new`), the median minutes to first reply over
30 agency days (non-null `contacted_at` only), waiting `new` over 1 hour with the longest waiter,
and conversion over 30 days. The target is the `unassigned_inquiry` threshold. The selected
inquiry's panel shows matching properties when its caller resolves (`callerSource`,
`findCallerContact`): a converted inquiry's deal, else the linked contact, else the one active
contact with the exact phone or email (none when two match); then up to two of their open buyer
or tenant deals with a requirement, three matches each (`MatchingService.forOpportunity`).
Dismissed inquiries show none.

**Contacts list** (`/contacts`, module `app-polish`): reads the view `contact_list_v`
(`security_invoker`), the contact's columns plus figures computed on read, nothing stored. A
contact's **open deals** are `active`/`nurture` deals where it is the primary contact or a
participant in a role (`buyer`, `seller`, `landlord`, `tenant`); a representative or other
participant takes no role, temperature or broker from a deal (AD-080).

| Figure | Definition |
|---|---|
| `roles` | `buyer`: primary of a buyer deal or a `buyer` participant on an open deal. `owner`: primary of a seller or landlord deal, a `seller`/`landlord` participant on an open deal, or an open (`ended_at` null) `owner`/`co_owner` party of an `active` property. `tenant`: as buyer, for tenant deals. The primary contact counts with the deal's type as its role |
| `temperature` | the hottest open deal (hot > warm > cold); NULL without one |
| `responsible_id` | `assigned_to` of the open deal with the latest `updated_at` |
| `has_active_owner` | some open deal's `assigned_to` is an `active` member of the agency |

Tabs filter on `roles` (`?role=`), Всички is every contact of the status filter. "Без
отговорник" (`?broker=none`) is a contact in a role with no open deal owned by an active member
(a deactivated owner, no owner, or only an owner party; spec A2). `contact_list_counts()`
(INVOKER) returns the tab counts and that one over the agency's `active` contacts in one pass.

**Properties list** (`/properties`, module `app-polish`): reads the view `property_list_v`
(`security_invoker`), the property's columns plus figures computed on read.

| Figure | Definition |
|---|---|
| `tab` | the first that holds, in this order: `reserved` (active property with a `reserved` listing), `closed` (active property with a listing closed in the last 90 days by `COALESCE(closed_at, updated_at)`, or archived property with any closed listing), `archived`, `active`. Each property is in exactly one tab |
| `price_changes` | for each open (`active`/`reserved`) listing, its latest `price` change in `audit_log` in the last 30 days: JSON `{listing_id, delta, changed_at}` (delta new − old, negative is a drop), newest first; NULL without one. Every open listing on the row gets its own chip |
| `last_drop_at` | the newest of those changes that went down; NULL without one |

`?status=active|reserved|closed|archived` picks the tab; an unknown value, the old `all`
included, lands on Активни. `property_list_counts()` (INVOKER) returns the four tab counts and
`dropped_this_week`: rows in Активни or С капаро with `last_drop_at` since the start of the
agency-local day 6 days ago (`agencies.settings->>'timezone'`, Europe/Sofia by default).
The Купувачи column (Активни and С капаро only, "—" elsewhere) comes from
`match_counts(p_property_ids)` (INVOKER, at most 50 ids, one call per page): per property, the
new rows of `private.deal_match_rows`, which is what its matches section shows by default
(`match_opportunities` without linked deals; `115-app-polish-lists.sql` compares them). A
property without a match is left out and reads as 0. The page streams the column (AD-081).

**Lead-source order** (`/settings/lead-sources`, FR-SRC-03): `reorder_lead_sources(p_ids)`
(INVOKER, owner/manager) sets each active source's `sort_order` to its position in one
statement; an unknown or other agency's id, or an id twice, refuses the whole order.

**Exceptions** (`/exceptions`, owner/manager only). Each section is a rule (§2.11, AD-070): a
rule that is off skips its query and hides its card; thresholds narrow the rows in the query
(`exceptionWindows`); severity sets the card's pill and tone and the order (critical, attention,
info, then the order below) in the pure `buildExceptionsView`, which also moves snoozed deal rows
(§2.11) out of the count into the section's "Отложени" list. Each card states its rule
("Правило: непоето над 15 мин") and links to `/settings/rules#<rule_key>`.

The view also counts **open rows**: a deal, an inquiry, a property, a task left by a deactivated
member, or one broker's overdue count; snoozed deals and Workload are not counted. From them come
the tiles (critical, open across N rules, snoozed until the latest date, the oldest dated row),
the chips per kind (owner-deactivated rows under their own kind) and the by-broker panel (most
first, "Без отговорник" last for unassigned inquiries and ownerless deals). Filters, all in the
URL: `?mine=1` keeps my rows (no unassigned inquiries) and narrows everything, the panel too;
`?broker=<id>|none` narrows the sections, tiles and chips (an id not in the panel shows all);
`?kind=` narrows the sections only.

**Trend** ("Последни 12 седмици", `buildTrend`, AD-086): per Mon–Sun agency week (the 12 ending with the current one), the average of the day totals of `open_count` (critical part: `critical_count`) over that week's snapshot days, so a day with nothing open counts as 0 and a week with no snapshot day has no bar; it follows `?mine=1` and `?broker=` by member rows only, always dividing by every snapshot day. Fewer than 7 distinct snapshot days shows "Графиката се попълва от {first day + 7}" instead of bars.

| Section (rule) | Definition |
|---|---|
| Unassigned inquiries (`unassigned_inquiry`) | `status = 'new'`, `assigned_to` null and `received_at` older than the threshold (default 15 min; 0 = every one) |
| Owner deactivated | `active` deals, `new`/`contacted` inquiries and `active` properties whose `assigned_to` has a `deactivated` membership in the agency, plus their `pending` tasks that no listed row takes along (on nothing, a contact, a closed record, or a record someone else owns), each with a Reassign (active members only); the header counts all their `pending` tasks. Null (one query) when nobody is deactivated or nothing is left (AD-068, FR-TEM-10) |
| Overdue tasks by broker (`overdue_tasks`) | count of `pending` tasks with `due_at` more than the threshold in days before now (default 0: past due), most overdue first |
| At risk (`deal_no_next_action`) | `active` opportunities with `next_action_at` null, updated since the stale bound (all of them when Stale is off) |
| Stale (`deal_stale`) | same, but not updated since agency midnight N days back (default 7) |
| Deposit without contract (`deposit_no_contract`) | accepted offers with `deposit_paid_on` on or before the agency's today minus N (default 7) and `preliminary_contract_on` null, on `active` deals; on the deal's owner, kind deal, aged from the paid date; critical by default, never snoozable (FR-MGR-10, `idx_offers_agency_deposit_no_contract`) |
| Expiring exclusive mandate (`mandate_expiring`) | open (`ended_on` null) `exclusive` mandates with `expires_on` on or before the agency's today plus N (default 14), soonest first; one that has already passed while still open stays listed; non-exclusive never. On the property's `assigned_to`, kind property, no age; never snoozable (FR-MGR-09, `idx_mandates_agency_exclusive_open`) |
| Workload | active opportunities and pending tasks per broker; information, not a rule, always last |

The Owner deactivated row above is the `owner_deactivated` rule, which can't be switched off.
Since the 15-minute default, Exceptions shows fewer unassigned inquiries than the digest and the
built-in "Unassigned inquiries" list, which count every one (an agency can set 0).

**Daily digest** (`src/domain/notifications`): the recipient's own Overdue, Due today and New
inquiries, as on Today. Owners and managers also get two agency counts, as on Exceptions:
unassigned inquiries, and overdue tasks with an assignee. The digest reads past PostgREST's
1,000-row cap and `getDashboardData` doesn't, so above that size the digest's count is the right
one (AD-052).

**Assignment email** (`notifyInquiryAssigned`): when a change really moves an inquiry to someone
other than the person acting, the new assignee gets an email after the response, whatever their
digest setting. It holds the caller's name and a link, and goes only to an active member of the
agency. A failure is logged and recorded as `failed`, and never fails the action. Nothing retries
it, but a `new` inquiry still appears in the next digest. On conversion the opportunity's owner
gets it, linking to the opportunity, when they differ from the inquiry's assignee and the person
acting. An inquiry import sends each assignee other than the importer one summary with their
count of `new` inquiries, the same count as the import preview, once the last batch is in.

**Reports** (manager-insight, AD-083, AD-085): computed when the page loads by `SECURITY INVOKER
STABLE` SQL functions, one per block, taking agency-local dates (`p_from`, `p_to`, both
included) that each converts once with the agency's timezone. Every function filters by
`current_agency_id()` and applies `report_scope(p_broker)`: a broker always gets their own
figures, whatever id they pass; for owners and managers `NULL` means the whole agency. A figure
belongs to the record's current `assigned_to`.

| Function | Definition |
|---|---|
| `deal_value(opportunities)` | the deal's latest `accepted` offer `amount`, else `expected_value`, else `NULL` (AD-085) |
| `report_kpis` | won deals (`status = 'won'`, `closed_at` in the span), their value and how many have none; new inquiries (`received_at` in the span); done viewings (`completed_at` in the span); the median of `contacted_at − received_at` in seconds over contacted ones; uncontacted ones that aren't `dismissed` |
| `report_won_by_month` | 12 months (1–36) ending with the month of `p_today` (the agency's today by default): won count, value, count without value |
| `report_funnel` | deals created in the span, then how many have reached each step **or a later one**: done viewing → any offer → paid deposit → won. Counts never rise |
| `report_sources` | the span's new inquiries by `source_id` (`NULL` = no source), most first, and how many have an `opportunity_id`; the rows sum to `report_kpis.new_inquiries` |
| `report_portfolio_health` | one row: active properties with an `active` listing listed 60+ agency days ago (once each); active properties with no active member as owner; and `contact_list_counts().no_responsible` (AD-080). A broker gets their own properties' 60+ count and `NULL` for both "Без отговорник" |
| _list links_ | Табло's health counts open lists that show the same set (AC-7): `/properties?market=60` (listings `active` and listed before the start of agency day today−59; widens the Активни tab to every `properties.status = 'active'`), `/properties?broker=none` (no owner, or one who is not an active member), `/contacts?broker=none`; a broker's 60+ link adds `&broker=<id>`. Workload rows open `/today?scope=agency&broker=<id>` (owner/manager only; a malformed id is everyone) |
| `report_workload_today` | per active member, as Today counts them: pending tasks overdue (`due_at < now`) and due today (before the agency's next midnight), and `active` deals with no `next_action_at` (O4). A broker gets their own row |
| `report_broker_table` | one row per **active** member (won, value, without value, lost, new deals, completed `call` tasks, done viewings, median speed, win rate = won ÷ (won + lost), `NULL` when none closed) plus a total row (`is_total`, `member_id` NULL) over the same records: its counts equal the member sum (AC-9), its median and win rate are over the records. Work on a deactivated member or on no one is in no row (Табло's agency figures include it). A broker gets the total and their own row only |

`report_kpis`, `report_broker_table` and `report_workload_today` are thin wrappers over
`private.report_kpis_for`, `private.report_broker_table_for` and `private.report_workload_for`,
which take the agency explicitly; the wrappers pass `current_agency_id()` and `report_scope()`.
`weekly_report_data(p_agency, …)` reads the same bodies for the weekly owner report (AD-087):
two weeks' `report_kpis` figures and each active member's won, viewings and overdue tasks now. It
is granted to `service_role` only, as the cron has no user, and stays inside the agency it is given.
Each body reads its context (agency, scope, the timezone's day bounds) in `WITH ctx AS MATERIALIZED`,
so `report_scope()` and `mandate_agency_timezone()` run once a call, not once a row (AC-14;
`126-report-ctx-materialized.sql`). The `private.*_for` bodies apply the broker scope themselves
(`report_scope()`, and the broker table keeps a broker's own row and the total), so a direct call
never widens it; the service role has no user and keeps the whole agency
(`127-report-private-scope.sql`).

Inquiry figures place an inquiry by `received_at`, not `created_at`, and leave out imported ones
(`import_job_id IS NULL`), as the inquiry desk does (AD-069). The spec's "created_at" was changed
for this: an import or a backdated entry has an insert time that isn't when the inquiry came in.

**Seller report** (`/properties/[id]/report?from=&to=&feedback=1`, manager-insight, FR-PRP-16): a
print-first page per property for its owner, built by `SellerReportService`
(`src/domain/properties/seller-report.ts`) with the caller's client (RLS) and an explicit
`agency_id` filter. Agency-local dates; the range defaults to the earliest open listing's start (or
30 days ago) to today, `from` never passes `to`. Every figure is a read of existing data, nothing
is stored or audited:

| Block | Definition |
|---|---|
| Days on market | whole agency-local days from the earliest open (`active`/`reserved`) listing's `listed_at` to today; none without an open listing |
| Price changes | `audit_log` rows `entity_type = 'listing'`, `field_name = 'price'`, `metadata.property_id` = the property, `performed_at` in the range, with both prices |
| Buyers matching now | `match_counts` for the property (0 when it returns none), as the property list shows it; not range-bound |
| Viewings | `done` viewings with `scheduled_at` in the range, counted by interest (high, medium, low; a migrated viewing with no interest counts as none). Feedback text is listed only with `feedback=1` |
| Offers | offers with `created_at` in the range: date, amount, status |
| Broker | the property's `assigned_to`: name and email. Members have no phone stored, so none is shown |

---

## 5. Invariants

The "Enforced by" column tells you which layer to change and test.

| # | Rule | Enforced by |
|---|---|---|
| T1 | Every tenant row has `agency_id`; users see only their agency | RLS `ENABLE` and `FORCE` + `010-rls-catalog.sql` |
| T2 | Hard delete of contacts, inquiries, opportunities, tasks, stages, lead sources, areas, properties, listings and property parties only by owner/manager; contact methods, participants, opportunity–property links and notes by any member | RLS `current_user_role()` on the DELETE policies |
| T3 | One active membership per user | partial unique index `uq_one_active_membership_per_user` |
| T4 | Membership `user_id`/`agency_id` immutable | trigger `trg_membership_identity` |
| T5 | Agency + owner membership + default seeds created atomically | RPC `create_agency_with_owner` |
| T6 | Creating or editing stages, lead sources and areas, and merging contacts, is owner/manager only (AD-045) | RLS `current_user_role()` on `stages`, `lead_sources`, `areas`, `merge_history` + `requireRole()` in the actions + role check in RPC `merge_contacts` |
| T7 | A pending invitation is resent only by whoever may send it (owner any, manager brokers), at most once per 5 minutes; the claim and the cooldown are one conditional `UPDATE` (AD-061) | RPC `claim_invitation_resend` + `083-invitation-resend.sql` |
| T8 | Deactivating is owner only, never yourself, never the last active owner, only an `active` member; their open work (active deals, `new`/`contacted` inquiries, active properties, pending tasks) moves to another active member of the agency, or stays (NULL), in the same transaction, under the leaver's and the receiver's member locks (advisory, so a concurrent handover or bulk change waits); each moved deal, inquiry and property's assignment row has `reason = member_deactivated` (AD-068) | RPC `deactivate_member` (SECURITY INVOKER, so RLS also applies) + `requireRole(ctx, ['owner'])` in the action + `108-member-handover.sql` |
| T9 | `agencies.settings->>'timezone'` is absent or a zone Postgres knows, so every agency-local day can be computed (AD-082) | `CHECK agencies_settings_timezone_valid` (`is_valid_timezone`) + Zod `agencySettingsSchema` + `119-agency-timezone.sql` |
| C1 | Person needs a name; organization needs `company_name` | `CHECK` on `contacts` |
| C2 | Phones E.164 (any country, BG default region, AD-041), emails lowercase | `normalizePhone()` / Zod on contact methods and inquiry callers; `callerContactMethods()` at conversion |
| C3 | Duplicate check (phone, email, trigram name) before creating a contact, including at inquiry conversion | `duplicate-detection.ts` (service) |
| C4 | Merge moves everything to the winner, archives the loser and snapshots it, all or nothing (AD-050) | RPC `merge_contacts` (property parties since `properties`: an overlapping open party of the loser is ended; viewing attendees since `property-deals`: a viewing both attend keeps the winner's row; mandates' `signed_with`, ended ones included) + `070-atomic-convert-and-merge.sql`, `072-properties.sql`, `111-viewings.sql` |
| C5 | `external_ref` unique per agency | unique index `uq_contacts_agency_external_ref` |
| I1 | `raw_payload` is never modified | convention (not in update schema) |
| I2 | Inquiry idempotent on `(agency_id, source_id, external_ref)` | unique index `uq_inquiries_source_external_ref` |
| I3 | Inquiry status follows `new → contacted → converted / dismissed`; a converted or dismissed inquiry can't be edited or reassigned | `InquiryService` + `INQUIRY_STATUS_TRANSITIONS` |
| I4 | An inquiry's new assignee is an active member of its agency; any member may assign (AD-001, AD-049) | `assertAssignable()` in `InquiryService` create, update and convert (a CSV import resolves assignees separately) |
| I5 | Editing an inquiry never changes `raw_payload` or `received_at` | not in `editInquirySchema` or `updateInquirySchema` |
| I6 | Conversion creates the contact, its methods and the opportunity and closes the inquiry, all or nothing (AD-050) | RPC `convert_inquiry` + `070-atomic-convert-and-merge.sql` |
| I7 | A join closes the inquiry into an open (`active`/`nurture`) deal that has the contact, reactivates a `nurture` deal and may create one `call` task, all or nothing (AD-061) | RPC `join_inquiry` + `082-conversion-join.sql` |
| I8 | `contacted_at` is set once, to `now()`, only when an inquiry leaves `new` for `contacted` or `converted` (first completed call/email task, "Mark contacted" or conversion), never moved, never taken from `completed_at` or any written value; a call on a `contacted`, `converted` or `dismissed` inquiry changes neither status nor time (AD-065) | triggers `trg_inquiry_contacted_at` (`guard_inquiry_contacted_at`) and `trg_task_marks_inquiry_contacted` + `106-phone-loop.sql` |
| I9 | An inquiry's tasks follow it: a conversion or join fills their empty `opportunity_id` and `contact_id` (completed calls too, so the deal timeline shows them; a task already on a deal keeps it), and a dismissal cancels its pending tasks; `convert_inquiry` and `join_inquiry` are unchanged (AD-065) | trigger `trg_inquiry_tasks_follow` + `106-phone-loop.sql` |
| O1 | Opportunity always has a stage | `NOT NULL` + FK `RESTRICT` |
| O2 | Lost requires `lost_reason` | Zod `closeOpportunitySchema` |
| O3 | `next_action_at` = earliest pending task due date, recomputed when a task is added, deleted, or changes status, due date or deal (both deals) | trigger `sync_opportunity_next_action` + `106-phone-loop.sql` |
| O4 | `active` with no `next_action_at` ⇒ at risk | derived view (section 4) |
| O5 | A deal, inquiry or property reassigned from an owner deactivated in its agency takes that owner's pending tasks on it (`opportunity_id`, `inquiry_id`, `property_id`) to the new owner; an active owner's tasks stay; unassigning moves nothing (AD-068) | trigger `trg_tasks_follow_deactivated_owner` on all three tables + `108-member-handover.sql` sections 4–5 |
| O6 | A bulk change on the deal list is owner/manager only, 1–200 deals all of the caller's agency or nothing changes, exactly one of a new active owner, an open (non-terminal) stage of the agency or one pending task per deal to its owner (the caller when the deal has no active owner: none, or deactivated); closed deals (`status <> active`) are skipped and counted, deals already so are counted as unchanged; a terminal stage is refused (`errors.bulk.stage_terminal`); the new owner is checked under their member lock, so a concurrent `deactivate_member` can't leave deals on a leaver; each deal gets its own history row; no email (AD-068, FR-OPP-17) | RPC `bulk_update_opportunities` (SECURITY INVOKER) + `requireRole(ctx, CONFIG_ROLES)` and Zod `bulkUpdateSchema` in the action + agency check in `OpportunityService.bulkUpdate` + `109-bulk-update-opportunities.sql` |
| O7 | `move_opportunity_stage` moves an `active` deal: to an open stage it changes the stage only; to a terminal stage it needs a close whose outcome is that stage's `terminal_type` (`lost` with a reason, trimmed) and sets stage, `status`, `closed_at` and `lost_reason` in one statement under a row lock. Only the deal's owner or an owner/manager may move or close it (founder, 2026-12-10: the board and the deal page's close; the stage select stays open to any member). A product rule, not a security boundary: RLS lets any member update the agency's deals (AD-084) | RPC `move_opportunity_stage` (SECURITY INVOKER; `errors.board.*`, `errors.not_found`) + `121-move-opportunity-stage.sql` |
| S1 | `terminal_type` set iff `is_terminal` | `CHECK terminal_type_consistency` |
| S2 | At least one won and one lost stage per agency | `StageService` |
| K1 | Completing a task requires an outcome | Zod `completeWithNext` in `taskSchemas()` |
| K2 | Next task or stage change on completion | UI prompt only (AD-014, soft) |
| K3 | Only a pending task can be edited, rescheduled, cancelled or completed (AD-046) | `TaskService` + `status = 'pending'` filter on the write |
| K4 | A task's inquiry is in the task's agency; a `channel` is `phone`/`viber`/`whatsapp` on a `call` task or `email` on an `email` task, else `NULL` (AD-065) | composite FK `fk_tasks_inquiry`, `CHECK tasks_channel_check` + `106-phone-loop.sql` |
| P1 | Participant has a contact or a user, each at most once per opportunity | `CHECK` + unique constraints |
| N1 | A note has a contact, opportunity or property parent in its own agency, and non-blank content | `CHECK` on `notes`, composite FK; `createNoteSchema` (trimmed) and `NotesService.createNote` (property in the agency) give the friendly errors |
| R1 | A new profile's name falls back from `display_name` to `full_name`, first + last name, then the email prefix | trigger `handle_new_user` |
| A1 | `audit_log` is append-only, written by triggers | no insert/update/delete policy for members; SECURITY DEFINER triggers on opportunities, contacts (imported contacts via `audit_imported_contact_created`, detail edits via `audit_contact_details`), contact methods (`audit_contact_methods`), inquiries (`audit_inquiry_changes`), properties, listings, opportunity–property links and requirements |
| E1 | One delivery per `(user_id, kind, period_key)`: a send is claimed by inserting a `pending` row first (AD-051) | unique constraint `uq_notification_deliveries_key` + `071-notification-deliveries.sql` |
| E2 | Clients never write `notification_deliveries`; members read their own rows, owners and managers the agency's | RLS (no write policy, writes revoked) + `071-notification-deliveries.sql` |
| E3 | A bell notification is written only when someone else assigns you work: never for self-assignment, a system write (`auth.uid()` NULL), an import, an inactive member or a kind you turned off; one row per record (AD-076) | trigger function `notify_assignment()` on the four tables + `118-notifications.sql` |
| E4 | A member reads only their own notifications in their active agency and changes only `read_at`; no member inserts or deletes them | RLS on `notifications`, `GRANT UPDATE (read_at)` only + `118-notifications.sql` |
| E5 | `notification_prefs` holds only the four kinds, as booleans; a missing key means on | `CHECK profiles_notification_prefs_shape` + `118-notifications.sql` |
| L1 | Settlements are read by every signed-in user and written only by migrations | RLS `FORCE` with a `SELECT` policy only, writes revoked from `authenticated`, all access from `anon` + `072-properties.sql` |
| L2 | A property row points only at its own agency's rows (area, listing, party, link, task, note) | composite `(agency_id, x_id)` foreign keys (AD-057) + `072-properties.sql` |
| L3 | An apartment has 1–9 rooms; a plot has `plot_m2` and no rooms or floor; `floor ≤ floors_total` (rule 3) | `CHECK`s on `properties` |
| L4 | An area belongs to the property's settlement; area names are unique per agency and settlement, ignoring case | composite FK `fk_properties_area`, unique index `uq_areas_agency_settlement_name` |
| L5 | At most one open (`active`/`reserved`) listing per property and offer type; price > 0 in EUR | unique index `uq_listings_open_per_offer_type`, `CHECK`s on `listings` |
| L6 | One open party row per property and contact | unique index `uq_property_parties_open` |
| L7 | A link has a status iff it is a `candidate`, a reason only when `rejected`; one `selected` and one `subject` per opportunity | `CHECK`s + unique indexes on `opportunity_properties` |
| L8 | A linked property can't be deleted, nor an area a property uses | FK `ON DELETE RESTRICT` |
| L9 | A property `code` is the agency's next number from 1001, never reused within the agency and never changed | trigger `assign_property_code` (row lock on `agencies.property_code_seq`) + `073-property-triggers.sql` |
| L10 | `subject` links only on seller/landlord deals, `candidate` only on buyer/tenant; an opportunity's type can't change to one its links don't allow (rule 5) | triggers `check_property_link_relation`, `check_opportunity_type_vs_properties` |
| L11 | A `closed` or `withdrawn` listing is read-only (rule 4) | trigger `guard_listing_update` |
| L12 | Archiving withdraws open listings; an archived property gets no new listing, link or viewing task (rule 8) | triggers `withdraw_listings_on_archive`, `refuse_archived_property` |
| L13 | A done viewing moves its link `candidate → viewed` or creates it as `viewed`, never backwards; a no-show or cancellation doesn't (rule 7, AD-073). A completed `viewing` task without a viewing record does the same | trigger `trg_viewing_marks_viewed` on `viewings`; trigger `mark_property_viewed` on `tasks`, which skips a task that has a viewing + `111-viewings.sql`, `073-property-triggers.sql` |
| L14 | A property with links, open listings or tasks is archived, not deleted (rule 1) | `PropertyService.delete` counts all three first (not atomic: links are also `RESTRICT`, L8, but a task added meanwhile only gets `property_id` set to NULL) + `manage.integration.test.ts` |
| L15 | A property's responsible broker is an active member; the creator by default (rule 2) | `assertAssignable()` in `PropertyService` create and update, like I4 |
| L16 | A task's property is set only on a `viewing` with an opportunity; another task type drops it (rule 7) | `taskSchemas().create` (Zod, also the next task of a completion) + `validation.test.ts`; not a `CHECK`, so other writers aren't held to it |
| L17 | A link and a listing stay on their property: members update only a link's `status` and `rejected_reason`, and a listing's `price` and `status` (AD-058) | column `UPDATE` privileges on `opportunity_properties` and `listings` + `074-property-review-fixes.sql` |
| L18 | A contact who is a property party, now or in the past, keeps its party rows: it can't be deleted, and an import revert keeps it as worked on | FK `fk_property_parties_contact` (`NO ACTION`), RPC `import_revert` + `074-property-review-fixes.sql` |
| Q1 | A requirement exists only on a buyer or tenant opportunity, at most one each; a deal with one can't change to seller or landlord (buyer ↔ tenant keeps it) (rule 1) | trigger `check_requirement_opportunity_type`, unique `uq_requirements_opportunity`, trigger `check_opportunity_type_vs_requirement` + `077-requirements.sql` |
| Q2 | A requirement has a budget bound, a location, a type, a rooms bound or an m² bound; financing and wishes alone don't count (rule 2) | `CHECK requirements_has_criterion` (counts `location_keys`) |
| Q3 | Every min ≤ max; rooms 1–9; budget and m² > 0; floor −5…200; types and construction are subsets of the property lists; wishes ≤ 2,000 chars (rule 3) | `CHECK`s on `requirements` |
| Q4 | A must-have flag is on only when its criterion is set (`not_top_floor` counts for floor) (rule 4) | `CHECK requirements_must_has_criterion` |
| Q5 | A location's area belongs to its settlement and agency; a location is listed once per requirement; a whole settlement isn't listed with one of its areas; a newly added area is active (one deactivated since it was saved stays, rule 6); a used area can't be deleted | composite FK `fk_requirement_locations_area` (`RESTRICT`), `UNIQUE NULLS NOT DISTINCT`, checks in `save_requirement` + `079-requirement-review-fixes.sql` |
| Q6 | Requirements and their locations point only at their own agency's rows; members read their own agency's and write neither directly (rule 10, AD-059) | composite FKs, RLS `SELECT` only, writes revoked + `077-requirements.sql` |
| Q7 | A requirement is written only through `save_requirement` / `remove_requirement`, which check the agency, the deal type and an `active` or `nurture` status; `location_keys` always equals the location rows (rules 1, 7, AD-059) | the two `SECURITY DEFINER` RPCs + `078-requirement-writes.sql` |
| Q8 | One save is one timeline entry with the old and new value of each changed criterion; a save that changes nothing (re-ordered types or construction included) writes none (rule 8, FR-REQ-04) | trigger `audit_requirement_changes`, the no-change `WHERE` and list order in `save_requirement` + `078`, `079` |
| L19 | A link's `source` is `manual`, `match` or `viewing`, set on insert and never updated; the app may send `manual` or `match` (a member could send `match`: it only feeds a measurement) (AD-060) | `CHECK opportunity_properties_source_check`, column `UPDATE` privileges (AD-058), trigger `mark_property_viewed` + `080-matching.sql` |
| S1 | A personal smart list is seen and changed by its creator only, a manager included; only owners and managers can insert or update to `shared = true`; a shared list is changed or deleted by owners and managers only; only the creator can unshare (AD-062) | RLS policies on `smart_lists` (`WITH CHECK` on update: `shared OR created_by = auth.uid()`) + `090-smart-lists.sql`, `095-smart-list-review-fixes.sql`; `requireRole()` in the share actions and `canEditList` / `shareState` in `SmartListService` |
| S2 | A smart list's `agency_id`, `created_by` and `entity` never change; `entity` is `opportunity` or `inquiry`; the name is 1–60 characters and unique per member ignoring case | trigger `smart_lists_immutable`, `CHECK`s, unique index `uq_smart_lists_member_name` + `090-smart-lists.sql` |
| S3 | A member holds at most 50 smart lists, at most 5 of them opportunity lists with `has_new_matches` | triggers `smart_lists_limit` (`smartLists.errors.limit`) and `smart_lists_match_limit` (`smartLists.errors.matchListLimit`) + `090-smart-lists.sql`, `095-smart-list-review-fixes.sql` |
| X1 | Exception rules: one row per agency and rule key, read by members, written by owners and managers in their own name, never deleted; thresholds within each rule's range, `owner_deactivated` always enabled; a missing row is the default from `rules.ts`, and an out-of-range or unknown value read back falls back to it (AD-070) | PK, `CHECK`s and RLS on `exception_rules` + `110-work-views.sql` §1; `resolveRules` + `rules.test.ts`, `rules.integration.test.ts` |
| X2 | A snooze is on a deal item only (`deal_no_next_action` / `deal_stale`), never on a rule saved as critical, runs from after now to day +31 (at most 31 days and 1 hour, for the October clock change), holds a reason of at most 200 characters, is one open per deal, ends once (by the caller, at now), and is written and read by owners and managers of the deal's agency only; it touches Exceptions only (AD-071) | composite FK, `CHECK`s, `uq_exception_snoozes_open`, triggers `exception_snoozes_insert` / `exception_snoozes_end`, RLS and column grants on `exception_snoozes` + `110-work-views.sql` §2; `snoozeSchema` / `snoozeDateError`; `snooze-boundary.test.ts` |
| X3 | One snapshot row per agency, day, rule and member (no owner included); only the service role writes, through `record_exception_snapshot`, which replaces the day; owners and managers read their agency's rows, brokers none; rows older than 400 days are deleted by the next run (AD-086) | `uq_exception_snapshots_key` (`COALESCE(broker_id, …)`), RLS `manager_select` and grants on `exception_snapshots` + `125-exception-snapshots.sql`; `snapshotRows` + `snapshots.test.ts` |
| V1 | A viewing has exactly one task, a pending `viewing` task on the same deal and property when it is created; deleting the task deletes the viewing; the task's deal, property, type and due date can't change or be cleared, and a finished viewing task can't reopen (AD-073) | `uq_viewings_task`, composite FK `fk_viewings_task` (`CASCADE`), triggers `trg_guard_viewing_write` (insert) and `trg_sync_viewing_from_task` (`errors.viewing.task_locked`) + `111-viewings.sql` |
| V2 | A viewing's time and broker are always its task's: moving or reassigning the task moves the viewing, a direct change that differs is refused, and a cancelled task cancels its scheduled viewing | triggers `trg_sync_viewing_from_task`, `trg_guard_viewing_write` (`errors.viewing.move_through_task`) + `111-viewings.sql` |
| V3 | A scheduled viewing's task is never completed plainly (`errors.viewing.complete_through_viewing`): `complete_viewing` sets the viewing, then the task, and every completion entry in the UI opens the viewing dialog for a viewing task with a deal and a property. A direct write can't change a viewing's outcome either: only the viewing RPCs and the task sync do. A done, no-show or cancelled viewing is read-only; `done` needs an interest | triggers `trg_sync_viewing_from_task`, `trg_guard_viewing_write` (`errors.viewing.closed`; an outcome change without `app.viewing_outcome` → `errors.viewing.complete_through_viewing`), RPCs `complete_viewing` / `cancel_viewing` + `111-viewings.sql`; `TaskCompleteDialog` → `isViewingTask` (on the embedded `Task.viewing`) + `viewing-task.test.ts` |
| V7 | Every viewing task with a deal, a property and (if pending) a due date that existed before the module has exactly one viewing, `migrated = true`; the backfill adds nothing when run again; only the backfill inserts a migrated row, which skips the insert guard | function `backfill_viewings_from_tasks` (no grants), `trg_guard_viewing_write`, column grants + `111-viewings.sql` |
| V4 | Viewings are on open (`active` or `nurture`) buyer or tenant deals only, of an active property the deal hasn't rejected, with an `active` or `reserved` listing whose type fits the deal (buyer → sale, tenant → rent), shown by an active member; scheduling adds the missing candidate link (`errors.viewing.deal_closed`, `errors.viewing.link_rejected`) | RPC `schedule_viewing` + `111-viewings.sql`; not a constraint, so a direct insert is held only by V1 and L12 |
| V5 | `interest` is set exactly when `done` (a migrated `done` may lack it); duration 15–240; feedback ≤ 2,000; an attendee is a contact or a member, never both, once per viewing; a member attendee is an active member of the agency; members can't write `migrated` or a status on insert | `CHECK`s, partial unique indexes, column grants on `viewings` and `viewing_attendees`, trigger `trg_guard_viewing_attendee_member` (`errors.assignee_not_member`) + `111-viewings.sql`; `viewingSchemas` + `validation.test.ts` |
| V6 | Any member reads and writes the agency's viewings and attendees; only owners and managers delete them | RLS on `viewings`, `viewing_attendees` + `111-viewings.sql` |
| F1 | At most one `pending` offer per link; an offer is countered at most once (`errors.offer.pending_exists`, `errors.offer.parent`) | partial unique index `uq_offers_one_pending`, unique `uq_offers_parent`, RPC `make_offer` + `112-offers.sql` |
| F2 | Offers are on open (`active` or `nurture`) buyer or tenant deals only, on a candidate link the deal hasn't rejected, on the property's `active` or `reserved` listing whose type fits the deal; a first offer is the client's, and a counter answers a pending offer on the same link from the other side, setting it `countered` | RPC `make_offer` (`errors.offer.*`), trigger `trg_guard_offer_write` (only the RPCs write) + `112-offers.sql` |
| F3 | An offer moves only from `pending`; a decided offer is read-only and `decided_at` is set exactly when it leaves `pending`; only the status changes after insert | trigger `trg_guard_offer_write` (`errors.offer.decided`, `errors.offer.through_rpc`), `CHECK offers_decided_at`, column grants + `112-offers.sql` |
| F4 | Making an offer moves its link `candidate \| viewed → offered`, never backwards; accepting one sets the link `selected`, refused while another link of the deal is `selected` (L7, `errors.offer.other_selected`); neither moves the deal's stage or status | RPCs `make_offer`, `decide_offer` (row lock on the deal) + `112-offers.sql` |
| F6 | Only an accepted offer on a `sale` listing holds a deposit; the amount (> 0) and its paid date are set together; a contract date needs a deposit; a member sets each deposit field once, an owner or manager corrects it; nothing else on a decided offer changes (`errors.offer.deposit_*`) | `CHECK`s `offers_deposit_paid_together`, `offers_contract_after_deposit`, `offers_deposit_when_accepted`, trigger `trg_guard_offer_write`, RPC `record_deposit`, column grants + `112-offers.sql`; `recordDepositSchema` + `validation.test.ts` |
| D1 | At most one open mandate per listing (`errors.mandate.open_exists`); a renewal ends the open one today and adds a new row, so the history stays | partial unique index `uq_mandates_one_open`, RPC `save_mandate` + `113-mandates.sql` |
| D2 | Mandates are written only through `save_mandate` and `end_mandate`, on an `active` or `reserved` listing; an ended mandate is read-only; a listing that becomes `closed` or `withdrawn` ends its open mandate; the listing and property never change | triggers `trg_guard_mandate_write` (`errors.mandate.through_rpc`, `errors.mandate.ended`), `trg_end_mandate_on_listing_close`, column grants, RPC checks (`errors.mandate.listing_closed`) + `113-mandates.sql` |
| D3 | A mandate with an expiry has exactly one pending reminder task (`follow_up`, `tasks.mandate_id`), due 14 days before at 10:00 agency time or tomorrow 10:00 when that has passed; a new expiry moves it; ending the mandate, clearing the expiry or deleting the mandate cancels it; it follows a new responsible broker on the property | triggers `trg_sync_mandate_reminder`, `trg_cancel_mandate_reminder_on_delete`, `trg_mandate_reminders_follow_property`, function `mandate_reminder_due`, partial unique index `uq_tasks_mandate_pending` + `113-mandates.sql` |
| D4 | `signed_with` is an open party of the property when set; ending that party later doesn't end the mandate; a merge moves it to the winner | trigger `trg_guard_mandate_write` (`errors.mandate.signed_with`), RPC `merge_contacts` + `113-mandates.sql` |
| D5 | An exclusive mandate has an expiry; the expiry is after the start; notes ≤ 500; any member reads and writes the agency's mandates, only owners and managers delete them | `CHECK`s `mandates_exclusive_expiry`, `mandates_expiry_after_start`, RLS on `mandates` + `113-mandates.sql`; `saveMandateSchema` + `validation.test.ts` |
| F5 | Any member reads the agency's offers and writes them through the RPCs; only owners and managers delete them, and a deleted offer takes its counters | RLS on `offers`, FK `fk_offers_parent` (`CASCADE`) + `112-offers.sql` |
| T10 | Only the owner changes the agency's name, timezone and logo, and nothing else on the row; the logo path is in their own agency's folder; only the owner writes that folder (AD-078) | `update_agency_profile` (role, name, `pg_timezone_names`, path checks), no `UPDATE` policy on `agencies`, `CHECK agencies_logo_path_format`, Storage policies `agency_logos_owner_*` + `117-agency-profile.sql`, `040-role-policies.sql` |
| R1 | A member's recent views are theirs alone, in their active agency; they point only at a record of that agency; at most 20 are kept (AD-077) | RLS on `recent_views` (own rows, no `INSERT`/`UPDATE` grant) + `record_view` (agency check, trim) + `116-recent-views.sql` |
| RP1 | A broker's report figures are only their own, whichever broker id they pass; no member sees another agency's figures; `anon` can't call a report function (AD-083) | `report_scope()` in every `report_*` function, `current_agency_id()` filters + RLS, grants + `120-reports-core.sql` |
| RP2 | A won deal's value is its latest accepted offer, else its expected value, else none (AD-085) | `deal_value()` + `120-reports-core.sql` |
| RP3 | Отчети's total row covers active members' records only, so its counts equal the sum of the member rows; a broker calling `report_broker_table` gets the total and their own row (AD-083) | `report_broker_table` + `122-report-broker-table.sql` |
| RP4 | The weekly report goes only to active owners and managers with `weekly_report_enabled`, once per user and reported week (`notification_deliveries` kind `weekly_report`, `period_key` = that week's Monday), on the agency's Monday 08:xx (AD-087) | `NotificationRepository.getWeeklyReportRecipients` + unique `(user_id, kind, period_key)` + `service.integration.test.ts` |
| RP5 | The seller report never shows a buyer's name, phone or email (nor attendees, deal titles or ids): the queries select columns only, and the pure mapper `mapReportRows` copies just dates, amounts, statuses, interest and, when ticked, feedback text, so a field a query adds later cannot reach the page. Feedback text is the broker's own words and is shown without who said it | `mapReportRows` + `seller-report.test.ts` (feeds rows full of names, phones and emails and asserts none survive) and `seller-report.integration.test.ts` (no seeded contact name or method on the seeded property's report) |
| M1 | Import file ≤ 5 MB, UTF-8 or Windows-1251 | `CHECK` on `import_jobs` |
| M2 | Import revert: owner/manager, `completed` job, within 7 days, and never deletes a record someone has worked on (a property party counts as work, L18; for a property job, a party only on properties this revert deletes doesn't) | RPC `import_revert` + `063-import-revert.sql`, `074-property-review-fixes.sql`, `102-property-import-revert.sql` |
| M3 | An import row's assignee resolves by email, or by a name only one active member has. Anything else makes the row invalid rather than guessing | `resolveAssignee` + `value-resolvers.test.ts` |
| M4 | A property import revert never deletes a worked-on property (edited, archived, or with a note, task, opportunity link, a listing not from the job or changed since, a party not from the job, ended or changed, or a listing or owner party of its row deleted by hand), its owner, a contact that existed before the import, or an area a property or requirement uses. Renaming an area is not work on its properties | RPC `import_revert`, trigger `set_properties_updated_at` + `102-property-import-revert.sql`, `103-property-import-review-fixes.sql` |
| M5 | A property is an address duplicate only of a property in the same agency and settlement with the same `address_key`; a blank address is never a duplicate. The key has one definition, in SQL, used by validation and by the commit's re-check | generated column `properties.address_key` from `property_address_key()`, RPCs `import_property_address_matches` and `import_commit_properties` + `100-property-import.sql`, `101-property-import-commit.sql` |
| M6 | An import creates a new area only when the user kept it (`options.create_areas`), once per agency, settlement and name ignoring case, shared by every row that names it; an unkept area's rows import without one | `ON CONFLICT` on `uq_areas_agency_settlement_name` in `import_commit_properties` + `101-property-import-commit.sql`, `property-import.integration.test.ts` |
| M7 | An import's owner is matched by phone, then email, in the caller's agency only, and re-matched at commit, so rows of one file share a new owner; a name-only owner is always new, an unmatched owner with no name is never created, and an owner phone that doesn't parse makes the row invalid | `ImportService.validateProperties` (`normalizePhone()`, `lookupExistingMethods`) and `import_commit_properties` + `property-import.integration.test.ts`, `101-property-import-commit.sql` |

---

## 6. Known gaps

Where the built model breaks its own rules. Each is a candidate for a fix or an AD; the
module that fixes it is named where there is one. Remove a row when the fix lands.

1. **Stage and status are independent.** Closing an opportunity does not move it to a
   terminal stage, and moving it to a terminal stage (including via `completeWithNext`)
   does not change `status`. An opportunity can sit in stage "Won" with status `active`.
   A bulk move (`bulk_update_opportunities`) refuses terminal stages, so it can't add to this (O6).
   `move_opportunity_stage` (O7) sets stage and status together; the board uses it, and the deal
   page's close uses it too (built in manager-insight Task 7: a close lands in the first terminal
   stage of its outcome). The stage select and
   `completeWithNext` still move a deal into a terminal stage without closing it.
2. *Fixed in `data-history`:* inquiries are audited (`trg_audit_inquiry_changes`, AD-067). The
   number is kept so the later gaps, cited from code, keep theirs.
3. **Opportunity status transitions are unchecked.** `close()` and `reactivate()` don't check
   the current status (inquiries and tasks are checked: I3, K3).
4. **Old inquiry callers the backfill can't read.** New and edited callers are normalized (C2).
   `backfill_inquiry_callers()` converted stored BG mobiles and emails; landlines and other
   formats stored before `trustworthy-loop` stay as typed until edited, though conversion
   still parses them.
5. **BG vocabulary is inconsistent** (see the glossary): the same term has several translations.
6. **"Create property" from a deal is three writes.** `createSubjectProperty` checks the deal
   (seller or landlord, no subject yet) and then creates the property, the owner party and the
   subject link one after another. If a later write fails, the property stays without its owner
   or link, and the broker links it by hand. An RPC would make it one transaction.

---

## 7. Glossary EN / BG

The BG column is the **canonical** term. Use it for new strings. Variants found in
`messages/bg.json` are listed so they can be aligned.

| English | Bulgarian (canonical) | Meaning | Variants in use |
|---|---|---|---|
| Agency | Агенция | Tenant: one brokerage | |
| Owner / Manager / Broker | Собственик / Мениджър / Брокер | Membership roles | |
| Inquiry | Запитване | Inbound lead event | |
| Lead source | Източник | Where inquiries come from | Източници на запитвания, Източници на лийдове |
| Contact | Контакт | Durable person or organization | |
| Contact method | Метод за връзка | Phone, email, Viber... | |
| Opportunity | Сделка | Commercial pursuit (AD-038) | |
| Stage | Етап | Pipeline position | |
| Pipeline | Фуния | Ordered stages | пайплайн (Фуния itself not used yet) |
| Won / Lost | Спечелена / Загубена | Terminal outcomes | Изгубена |
| Nurture | Задържана | On hold for later | Отглеждане, За подхранване |
| Task | Задача | Scheduled follow-up | |
| Outcome | Резултат | What happened on a task | |
| Next action | Следващо действие | Earliest pending task | |
| At risk | В риск | Active, no next action | |
| Overdue | Просрочена | Pending, past due | |
| Stale | Изоставена | At risk and not updated 7+ days | |
| Note | Бележка | Free-text history entry | |
| Merge | Сливане | Combine duplicate contacts | |
| Import | Импортиране | CSV import | Внасяне |
| Revert import | Отмяна на импорта | Undo an import | Възстанови (wrong: means "restore") |
| Exceptions | Изключения | Manager problem dashboard | |
| Temperature | Интерес | Hot, warm or cold | |
| Settlement | Населено място | Town or village from the EKATTE register | |
| Property | Имот | The physical asset | |
| Listing | Обява | A sale or rent offering of a property, with a price | |
| Area | Квартал | Agency-defined district of a settlement | |
| Party | Страна | Contact with a role on a property (owner, co-owner, representative, occupant) | |
| Owner (of a property) | Собственик | A party role on a property, not the membership role of the same name; the import preview says "owners" in this sense | |
| Candidate | Кандидат | Property proposed on a buyer or tenant deal | |
| Subject property | Обект на сделката | The property a seller or landlord deal is about | |
| Requirement | Изисквания | What a buyer or tenant is looking for, on the opportunity (plural, as brokers say it) | |
| Must-have | Задължително | A requirement criterion `matching` treats as a filter | |
| Match (on a deal) | Подходящ имот | A property that fits a buyer's or tenant's requirement | |
| Match (on a property) | Подходящ купувач / наемател | A buyer or tenant deal the property fits | |
| Match score | Съвпадение | Share of the applicable criteria met, shown as "Съвпадение 85%" | |
| Join (an inquiry to a deal) | Присъединяване | Closing an inquiry into the contact's existing open deal instead of creating a new one | |
| Close | Близо | A criterion missed by a small tolerance; half credit | |
| Smart list | Списък (nav: Списъци) | A named filter of deals or inquiries with a live count; built-in or saved (AD-062) | |
| Work through (a list) | Обработи | Open the list's deals one after another with a queue bar | |
| Call (log entry) | Обаждане | A completed `call` or `email` task with a channel (AD-065) | |
| Post-call prompt | Свързахте ли се? | The question after a Call, Viber or WhatsApp tap: answered, no answer, not now | |
| Contacted (time) | Свързан (след …) | `inquiries.contacted_at`, shown as the time from receipt to first contact | |
| No answer | Не вдига | A call attempt nobody picked up; offers a retry | |
| Log call | Запиши разговор | Log a call by hand: inbound, or made outside the app | |
| Viewing | Оглед | A scheduled visit of a deal's client to a property, with attendees, feedback and interest (AD-073) | |
| Offer / Counter-offer | Оферта / Насрещна оферта | A price proposed on a buyer or tenant deal's property; the other side's answer is a counter-offer (AD-074) | |
| Deposit | Капаро | The buyer's payment that reserves a property after an accepted sale offer (AD-074) | |
| Preliminary contract | Предварителен договор | The contract signed after the deposit, before the notary deed (AD-074) | |
| Exclusive / Non-exclusive mandate | Ексклузивен / Неексклузивен договор | The agency's contract with the owner on a listing (AD-075) | |

---

## 8. How to extend this model

For a new feature:

1. Decide which area it belongs to, or add a new area to the context map.
2. Add or change the table in that area's ER diagram (keys and business columns only).
3. If it has a status: add a lifecycle diagram and note what enforces the transitions.
4. Add every new rule to Invariants with its enforcement layer, preferring DB or Zod over
   convention, and add a test for it.
5. Add new vocabulary to the glossary with one canonical BG term.
6. Record trade-offs in `docs/decisions-log.md` and link the AD number here.
