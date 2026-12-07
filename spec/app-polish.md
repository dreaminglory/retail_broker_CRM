# Spec: app-polish

> **Status:** Approved scope (founder, 2026-12-07), with the three founder questions decided as
> recommended (see "Founder decisions"). Joins the former `list-polish` and `shell-plus` (map regrouped 2026-11-28).
> Decisions to write before the migration: AD-076 (in-app notifications written by triggers),
> AD-077 (recently opened items stored per user), AD-078 (agency logo in a public Storage bucket),
> AD-079 (theme in a cookie). Requirements: new FR-CON-16…18, FR-PRP-12…15, FR-SHL-01…04,
> FR-NTF-04…06, FR-SET-07, FR-PRF-05; FR-SRC-03 ⚠️ → ✅.
> **Evidence:** the Bright reference screens `docs/design/screens/contacts.png`,
> `properties-list.png`, `properties-grid.png` and the shell on every PNG (E1); `ui-bright` left
> these parts out (`spec/ui-bright.md`, "Left out"). FR-SRC-03 ⚠️ in the BRD (E2). The agency's name
> and timezone can only be set in the database today (code check, E1). §4 backlog scores
> (2026-11-27): lead-source reorder **3.0**, contacts tabs, temperature, summary **2.0**, properties
> tabs, price chips, buyer counts **2.0**, + Ново and "Последно отворени" **2.0**, agency profile
> **1.5**, properties grid **1.5**, notifications **1.3**, dark mode **1.0**, agency switcher
> **1.0**. Assumptions A1–A5 are unvalidated.

## Objective

The core loop and the property chain are built; the screens around them still look half-finished
next to the Bright PNGs, and a few everyday chores need a developer.

**The lists don't summarise.** Contacts is one long list: a manager can't see how many buyers or
owners the agency holds, or which contacts are hot. Properties shows active or archived, not which
are under deposit or sold, not which dropped their price, and not how many buyers fit each one,
although `matching` computes it.

**Getting around is slow.** Creating anything starts from its own page. Going back to the deal you
had open two minutes ago means searching for it again. When a manager hands a broker an inquiry or
a deal, the broker learns it from the email or not at all.

**Settings stop short.** The agency's name and timezone live in the database only, lead sources
can't be reordered (FR-SRC-03), and the app has dark tokens that nobody can switch on.

This module:

1. **Contacts:** role tabs with counts, a temperature pill from the contact's deals, a summary
   line, and the broker responsible for each contact.
2. **Properties:** Активни / С капаро / Сключени / Архив tabs with counts, a summary line,
   price-change chips from the audit, buyer counts from matching, and a grid view.
3. **Shell:** a global **+ Ново** menu, **"Последно отворени"** in the sidebar, and the theme
   toggle.
4. **In-app notifications:** a bell with an unread count and a list, written by the database when
   someone gives you work, with per-kind preferences in your profile.
5. **Agency profile** (`/settings/agency`): name, timezone and logo, owner only.
6. **Lead-source reorder** (FR-SRC-03), the same control as stages.
7. **Dark mode:** light, dark or system, per browser.

**Users:** brokers on the lists, the shell and the bell, at 1280 and 390 px; the owner on the agency
profile; owners and managers on lead sources (CONFIG_ROLES, as now).

**Not in this module:** the agency switcher (founder decision 1: moved to the backlog);
"Синхронизирай портали", portal badges, "остарели обяви", "Без снимки" and the map view
(`syndication`, backlog); broker status Свободен / На оглед / Зает at the foot of the sidebar
(`lead-flow`); "Изпрати всички" (backlog); the contact panel's "Последни действия" and consent
badge (`gdpr`); spot illustrations in empty states (backlog); push notifications (`pwa`); email for
the new notification kinds; Realtime.

## Data model

### What is read, not stored

Tabs, counts, temperature, chips and buyer counts are computed when the page loads (as AD-069),
from tables that exist. No counter columns or materialised views.

| Figure | Source |
|---|---|
| **Contact roles** | a contact is in a role tab when it is a participant with that role on any **open** (`active`/`nurture`) deal: **Купувачи** `buyer`, **Собственици** `seller` or `landlord`, plus any `property_parties` role `owner`/`co_owner` on an active property, **Наематели** `tenant`. A contact can be in several tabs. **Всички** is every active contact. Archived contacts are in no tab (the existing archived filter stays) |
| **Temperature** | the hottest `temperature` of the contact's open deals (hot > warm > cold); no open deal → no pill and "Студен" is never guessed |
| **Responsible broker** | the `assigned_to` (the deal's owner) of the contact's open deal with the latest `updated_at`; none → "—" |
| **Contacts summary** | "212 активни купувачи · 96 собственици · 14 без отговорник": the Купувачи and Собственици counts, and active contacts in a role tab whose open deals are all owned by a deactivated member or none (A2). Zero parts are left out |
| **Property tabs** | **Активни**: active property with no listing `reserved` and no listing `closed` in the last 90 days, including properties without listings. **С капаро**: active property with a `reserved` listing. **Сключени**: a listing `closed` (sale or rent), property active or archived. **Архив**: `properties.status = 'archived'` and not in Сключени. Each property is in exactly one tab, in the order С капаро → Сключени → Архив → Активни (founder decision 2) |
| **Price-change chip** | the latest `audit_log` row `entity_type = 'listing'`, `field_name = 'price'`, for the listing shown, within the last 30 days: arrow, the difference in EUR and "преди 5 дни". Older or none → no chip |
| **Buyer counts** | open buyer/tenant deals with a requirement whose `match_evaluate` result for the property is a match (the same test `match_opportunities` uses). Computed for the page of rows shown only, by one new set-returning function `match_counts(p_property_ids uuid[])` |
| **Properties summary** | "94 активни · 6 с капаро · 4 с намалена цена тази седмица": the tab counts and the properties whose latest price change in the last 7 agency days went down |

### Notifications (AD-076)

New table **`notifications`**, written only by `SECURITY DEFINER` triggers, read and marked read by
its user:

```
notifications
  id           uuid PK
  agency_id    uuid NOT NULL FK agencies
  user_id      uuid NOT NULL FK auth.users   -- the recipient
  kind         text NOT NULL CHECK in ('inquiry_assigned','deal_assigned','task_assigned',
                                       'property_assigned')
  entity_type  text NOT NULL CHECK in ('inquiry','opportunity','task','property')
  entity_id    uuid NOT NULL
  actor_id     uuid NULL FK auth.users       -- who did it; NULL for the system
  created_at   timestamptz NOT NULL default now()
  read_at      timestamptz NULL
  index (user_id, read_at, created_at desc)
```

- A row is written when a member **other than the recipient** sets the recipient as the assignee or
  owner: `inquiries.assigned_to`, `opportunities.assigned_to`, `tasks.assigned_to` (insert or
  change), `properties.assigned_to`. Assigning to yourself writes nothing. Bulk actions and the
  `data-history` handover write one row per record (the bell groups them, rule 14).
- The trigger reads the recipient's preference (below) and skips a kind they turned off. Imports
  write none (`import_job_id` set or the import RPC's session flag).
- The text is built at read time from i18n keys and the entity's current title (RPCs don't see the
  locale). A row whose entity was deleted or merged away is skipped on read (the list joins
  the entity).
- RLS: `SELECT` and `UPDATE (read_at)` where `user_id = auth.uid()` and the agency is theirs; no
  `INSERT`/`DELETE` by members. Rows older than 90 days and read are deleted by the daily digest
  cron (one `DELETE`; the cron exists, AD-042).

**Preferences:** `profiles.notification_prefs jsonb NOT NULL default '{}'`: a missing key means
on. Keys are the four kinds. The existing `digest_enabled` stays where it is and shows in the same
section.

### Recently opened (AD-077)

New table **`recent_views`**: `(user_id, agency_id, entity_type, entity_id)` primary key,
`viewed_at timestamptz`, `entity_type` in `contact`, `opportunity`, `property`, `inquiry`. An
upsert RPC `record_view(p_entity_type, p_entity_id)` checks the entity is in the caller's agency,
sets `viewed_at = now()` and keeps the newest 20 rows per user and agency. RLS: own rows only. The
sidebar shows the newest 5 that the caller can still read, with the title and subline resolved at
read time (a merged or deleted record drops out; an archived one shows, greyed).

### Agency profile (AD-078)

- `agencies.name` (exists), `settings->>'timezone'` (exists), new `agencies.logo_path text NULL`.
- Logo: Storage bucket **`agency-logos`**, public read, path `<agency_id>/<random>.png|jpg|webp`,
  ≤ 512 KB, write and delete for the agency's owner only (Storage policy on the first path
  segment and `current_user_role() = 'owner'`). A new upload replaces the old file. A logo is not
  personal data, so a public URL is acceptable; the random name keeps it unguessable.
- New `UPDATE` policy on `agencies` for the owner (name, timezone, logo only, through the action;
  `slug`, `property_code_seq` and other settings keys are not editable).
- Changing the timezone moves "today" for everyone at once (Today, digest, KPIs, `agency-day.ts`);
  the form says so before saving.

### Theme (AD-079)

A `theme` cookie (`light` | `dark` | `system`, default `light`), read in the root layout so the
`dark` class is on `<html>` before paint (no flash). Per browser, not per user, like `NEXT_LOCALE`.
The dark tokens already in `globals.css` (from `tokens.json`) are used as they are.

## Business rules

### Contacts

1. **Role tabs:** Всички · Купувачи · Собственици · Наематели, each with its count (founder decision
   3: no Партньори tab). A tab filters the list and keeps the other filters; in the URL
   (`?role=buyer`). A tab with 0 is shown, disabled.
2. **Row:** the role pills the contact holds (one per role), the existing deal line, the
   temperature pill (Горещ red, Топъл amber, Студен slate, as the PNG), the last-contact time, and the
   responsible broker's initials. Temperature is not editable here; it stays on the deal.
3. **New filters:** Отговорник (members, plus "Без отговорник") and Температура, as pill selects next
   to the existing ones; in the URL. "Последен контакт" sorting stays as built.
4. **Summary line** under the title, from the table above; it follows no filter.

### Properties

5. **Tabs:** Активни · С капаро · Сключени · Архив with counts; Активни is the default. The tabs
   replace the existing active/archived status filter (`?status=active|reserved|closed|archived`;
   old `?status=all` falls back to Активни). The other filters keep working inside a tab.
6. **Price chip** under the price when the rule in the table holds: green down arrow for a drop, amber
   up arrow for a rise, "€ 10 000 · преди 5 дни". On rows and on grid cards.
7. **Buyer counts:** "4 купувачи" links to the property's matches section; 0 shows "няма". Only
   active properties in Активни and С капаро get a count; other tabs show "—".
8. **Grid view:** a list/grid switch, kept in the URL only (`?view=grid`). A card: status pill, price chip, an illustration by property type, title and
   settlement, type line, price with m² and €/m², owner, buyer count. Three columns at 1280 px, one
   at 390 px. The same pager and filters.
9. **Summary line** under the title, from the table above.

### Shell

10. **+ Ново** in the header on every page: Запитване, Контакт, Сделка, Имот, Задача. Each opens
    the existing dialog or page; the menu entry is hidden where the role can't create (none today;
    the rule is there for later). Keyboard: `N` opens the menu when no field has focus.
11. **"Последно отворени"** in the sidebar above the user block: the 5 newest recent views with an
    icon by type, title, a subline (deal: type and requirement summary; property: type and m²;
    contact: role and area; inquiry: source) and relative time. Opening a contact, deal, property
    or inquiry page records a view. Hidden when the sidebar is collapsed and on 390 px (the mobile
    sheet shows it at the bottom).
12. **Theme toggle:** the sun/moon button in the user block cycles light → dark → system, with a
    tooltip naming the next state. Dark covers every screen that exists; a screen that looks
    wrong in dark is a bug of this module (AC-11).

### Notifications

13. **Bell** in the header with the unread count (9+ above nine). Opening it lists the newest 20:
    actor, what and the record ("Мария К. ти възложи запитване от Иван Петров"), relative time, a dot
    when unread. A row opens the record and marks it read; **Маркирай всички като прочетени**
    clears the count. Empty: "Нямаш нови известия".
14. **Grouping:** rows of the same kind from the same actor within one minute show as one ("Мария К.
    ти прехвърли 12 сделки") linking to the filtered list. Reading the group marks all its rows.
15. **Refresh:** the count is read on each page load and when the bell opens. No live updates
    (A4).
16. **Preferences** in `/settings/profile` → **Известия**: a switch per kind (Запитване, Сделка,
    Задача, Имот възложени на мен) and the existing daily-digest switch. The inquiry-assigned email
    (`reminders`) is unchanged and not tied to the in-app switch.

### Settings

17. **Agency profile** (`/settings/agency`, under Агенция): name (2–100 chars), timezone (a select
    of IANA zones, Europe/Sofia first), logo upload with a preview and **Премахни**. Owner edits;
    managers and brokers see it read-only. The logo replaces the initials in the sidebar's agency
    block and in the daily digest header; no logo keeps the initials.
18. **Lead-source reorder** (FR-SRC-03): up/down buttons and drag on `/settings/lead-sources`, saved
    at once as on stages, owner/manager only. Order is used everywhere a source is chosen.

## Screens

- **Contacts** (`/contacts`, `contacts.png`): summary line, tabs above the filter row, new pill
  selects, row pills and the broker avatar; the right panel stays as built.
- **Properties** (`/properties`, `properties-list.png`, `properties-grid.png`): summary line, tabs,
  the list/grid switch at the right of the filter row (no map button), price chips, the Купувачи
  column; no Портали column.
- **Header** (every page): + Ново (primary, no yellow offset: the page's own action keeps it) and
  the bell, right-aligned after the breadcrumb.
- **Sidebar**: "Последно отворени" above the user block; the theme button in the user block; the
  agency logo in the agency block. No "Смени агенция" line (decision 1), no broker status.
- **Settings → Агенция → Профил на агенцията**: new page from the tokens and `settings-profile.png`
  (no PNG of its own; render one with `docs/design/src/render.mjs` for the founder look).
- **Settings → Моят профил**: the Известия section.

## Where it lives

- Migration `supabase/migrations/20261208000001_app_polish.sql`: `notifications`, the four
  triggers and their functions, `profiles.notification_prefs`, `recent_views` and `record_view`,
  `agencies.logo_path` and the owner `UPDATE` policy, the `agency-logos` bucket and its policies,
  `match_counts`. pgTAP `supabase/tests/database/130-app-polish.sql`.
- `src/domain/contacts/`: `listPage` gains role, temperature and broker (one query with lateral
  joins, no N+1); `roleCounts`, `summary`.
- `src/domain/properties/`: `list-filters.ts` (tabs, view), `tabCounts`, `summary`,
  `priceChanges(listingIds)`; `src/domain/matching/`: `countsForProperties(ids)`.
- `src/domain/notifications/in-app/` (the folder already holds the email templates): repository and service (`listForUser`, `unreadCount`, `markRead`,
  `markAllRead`, grouping as a pure function), `prefs.ts` (kinds, Zod).
- `src/domain/recent-views/`, `src/domain/agencies/` (`updateProfile`, logo upload),
  `src/domain/lead-sources/` (`reorder`).
- Server Actions: `notifications/actions.ts`, `recent-views/actions.ts`,
  `settings/agency/actions.ts` (`requireRole(ctx, ['owner'])`), `settings/lead-sources/actions.ts`
  (`reorderLeadSourcesAction`, CONFIG_ROLES), `settings/profile/actions.ts` (preferences).
- UI: `components/layout/{new-menu,notification-bell,recent-items,theme-toggle}.tsx`;
  `components/domain/contacts/{role-tabs,temperature-pill}.tsx`;
  `components/domain/properties/{property-tabs,price-chip,property-grid,property-card}.tsx`.
- Keys under `Shell.*`, `Notifications.*`, `ContactsPage.*`, `PropertiesPage.*`,
  `SettingsAgency.*`, `SettingsProfile.notifications.*` in both `messages/bg.json` and
  `messages/en.json`.
- Docs: AD-076…079 in `docs/decisions-log.md`; `docs/domain-model.md` (the two tables, the agency
  columns, notifications as a derived entity, contact roles and property tabs as read-time
  definitions); BRD rows; `SPEC.md` status.

## Success criteria

- **AC-1** With seed data, each contact tab's count equals the rows it lists; a contact who is a buyer
  on one open deal and a seller on another shows in both tabs with both pills; a contact whose only
  deal is lost is in no role tab (FR-CON-16).
- **AC-2** A contact with a hot and a cold open deal shows Горещ; with no open deal, no pill; the
  broker is the owner of the latest-updated open deal (FR-CON-17).
- **AC-3** The contacts summary line agrees with the tab counts and the "Без отговорник" filter
  (FR-CON-18).
- **AC-4** Every active or archived property is in exactly one property tab; a property with a
  reserved listing is in С капаро only; `?status=all` lands on Активни (FR-PRP-12).
- **AC-5** A price drop of €10 000 five days ago shows "↓ € 10 000 · преди 5 дни"; one 40 days ago
  shows no chip; a rise shows an up arrow (FR-PRP-13).
- **AC-6** A property's buyer count equals the number of deals in its matches section; the page
  calls `match_counts` once (FR-PRP-14).
- **AC-7** The grid shows the same properties, in the same order and pages, as the list for any
  filter (FR-PRP-15).
- **AC-8** + Ново opens each of the five create flows; "Последно отворени" lists a deal opened last
  first, drops a merged contact, and never shows another agency's record (FR-SHL-01, FR-SHL-02).
- **AC-9** A manager assigning an inquiry, a deal, a task or a property to a broker gives the broker
  one unread notification; assigning to yourself gives none; a broker who turned "Задача" off gets
  no task notifications; a handover of 12 deals shows as one grouped row; Beta users see none of
  Alpha's rows (pgTAP + E2E) (FR-NTF-04…06).
- **AC-10** The owner changes the agency name, timezone and logo; the sidebar shows the new name and
  logo; a manager can't save (UI and RLS); a broker can't upload to `agency-logos` (Storage
  policy test) (FR-SET-07).
- **AC-11** The theme toggle switches light, dark and system with no flash on reload; every route in
  the nav renders in dark with the design-guard test passing and no unreadable text (contrast
  check on the token pairs) (FR-SHL-03).
- **AC-12** Moving a lead source up saves at once and the new order shows in the inquiry form; a
  broker can't reorder (FR-SRC-03).
- **AC-13** BG and EN at 1280 and 390 px for every changed screen, matching `contacts.png`,
  `properties-list.png`, `properties-grid.png` and the PNGs' header and sidebar; no hardcoded
  strings.
- **AC-14** Contacts and Properties stay within FR-LST-08 on the 2,000-deal scale seed with tabs,
  temperature, chips and counts on.

**FR rows (BRD):** FR-CON-16 role tabs with counts; FR-CON-17 temperature and responsible broker
from the contact's open deals; FR-CON-18 contacts summary line; FR-PRP-12 property tabs by
listing state; FR-PRP-13 price-change chip from the audit; FR-PRP-14 buyer counts from matching;
FR-PRP-15 grid view; FR-SHL-01 global + Ново; FR-SHL-02 recently opened items; FR-SHL-03 light,
dark and system theme; FR-NTF-04 in-app notification when someone assigns you work; FR-NTF-05 bell
with unread count, list and mark read; FR-NTF-06 per-kind notification preferences; FR-SET-07
agency profile: name, timezone, logo; FR-SRC-03 lead-source reorder (✅).

## Testing strategy

- **pgTAP `130-app-polish.sql`:** each notification trigger (other assignee writes one row, self
  writes none, preference off writes none, import writes none); `notifications` RLS (own rows,
  `read_at` only, no insert, Beta isolated, `anon` refused); `record_view` agency check and the
  20-row cap; the `agencies` owner-only update and its column limits; `agency-logos` policies;
  `match_counts` equals `match_opportunities` counts for the seed.
- **Vitest (pure):** contact role and temperature derivation, property tab assignment (each case in
  the table), price-chip window and wording, notification grouping, the filter parsers (old
  `?status=all`), the preferences and agency-profile Zod schemas, theme cookie parsing.
- **Service suite (local stack):** contacts and properties list queries filter by agency and match
  the counts; notifications service; agency profile update; lead-source reorder; the actions
  return `ActionResult`, use `toActionError` and the role checks.
- **E2E (Playwright):** contacts tabs and the hot pill; properties С капаро tab, chip and grid; + Ново
  → new contact; open a deal and see it under "Последно отворени"; as manager assign a task to the
  broker, then as broker see the bell count and open it; owner renames the agency; toggle dark and
  reload; BG and EN, 1280 and 390 px.
- **Seed:** per agency a reserved and a closed listing, price changes 5 and 40 days ago, contacts
  with hot, warm and cold deals and one in two roles, no agency logo, unread notifications for
  `broker`.

## Boundaries

- Always: the `supabase-patterns` checklist for the migration, triggers, RPCs and Storage
  policies; write AD-076…079 before the migration; filter by `agency_id` in code; the owner check in
  the agency action; agency-local days from `agency-day.ts`; both message files.
- Ask first: an agency switcher or anything that lets a user hold two active memberships; email or
  push for the new notification kinds; Realtime; storing any count; a Партньори role; new Storage
  buckets beyond `agency-logos`; a theme stored per user.
- Never: write `notifications` or `audit_log` from app code; notify a user about their own action;
  show portal data that doesn't exist; let a manager or broker change the agency's name, timezone
  or logo; put personal data in the logo bucket.

## Out of scope

Agency switcher; portal sync, badges and "остарели обяви"; map view; "Без снимки"; broker status;
"Изпрати всички"; contact consent and "Последни действия"; spot illustrations in empty states;
notifications for exceptions, mentions, comments or system events (mandate expiry stays a task);
email or push for notifications; live updates; theme per user.

## Cut order if time runs short

Highest score first; cut from the bottom.

1. **Lead-source reorder** (3.0): build first.
2. **Contacts tabs, temperature, summary** (2.0).
3. **Properties tabs, price chips, buyer counts** (2.0): buyer counts last.
4. **+ Ново and "Последно отворени"** (2.0).
5. **Agency profile** (1.5): the logo is cut first (no Storage then).
6. **Properties grid** (1.5).
7. **Notifications** (1.3): preferences are cut first (every kind on).
8. **Dark mode** (1.0): the whole item; the dark tokens stay unused.

## Assumptions

- **A1** Role tabs from open deals and property parties match how brokers think of "a buyer" and
  "an owner". Validate: ask the pilot broker to find their buyers; watch §6 for "she's a buyer but
  not in the tab".
- **A2** "Без отговорник" = no open deal with an active owner is the useful definition. Validate:
  founder reads the count against the seed.
- **A3** Four notification kinds (work given to you by someone else) are enough for the pilot.
  Validate: requests for other kinds in §6.
- **A4** A count read on page load is fresh enough; brokers move between pages often. Validate:
  "I didn't see it" reports in §6.
- **A5** Dark mode is worth its QA cost. Validate: share of browsers with the cookie set to dark or
  system after two weeks (needs usage telemetry, backlog).

## Founder decisions (2026-12-07)

1. **Agency switcher moved to the backlog.** The app holds one agency per user on purpose:
   creating a second agency is refused (`agencies.alreadyMember`) and `getAuthContext`,
   `getCurrentMembership` and `current_agency_id()` assume one active membership. A switcher means a
   "current agency" behind every RLS policy, a security-heavy change worth its own module, for a
   case no pilot agency has. (Rejected: keeping it here, about +3 days and a new AD.)
2. **Properties tab "Сключени" instead of the PNG's "Продадени".** Closed rent listings belong
   there too, so the label covers both; EN "Closed". (Rejected: "Продадени" with rentals under
   Архив.)
3. **No Партньори tab.** Contacts have no partner role today; the PNG's tab would be empty. Adding
   one means a new participant role or a contact tag (backlog "Tags and custom fields").

## Open questions (for the plan)

1. **Contacts list query.** Role, temperature and broker from lateral joins over
   `opportunity_participants` and `property_parties`; check FR-LST-08 at 2,000 deals and add an
   index on `opportunity_participants (contact_id, role)` if needed.
2. **`match_counts` cost.** One call per page of 25 properties; measure on the scale seed before
   deciding whether to cache nothing (the default) or drop counts from the grid.
3. **Grid illustrations.** Take the property-type art from the canvas `Illustrations` artboard
   source as SVG; if it can't be reached at build time, use the type icon on a tinted panel and keep
   the art for the spot-illustrations backlog item.
4. **Dark-mode QA.** One pass over every nav route with screenshots for the founder; plan it as its
   own phase at the end.
