# Tasks: app-polish

> **Plan:** `tasks/plan.md` · **Spec:** `spec/app-polish.md`
> Every task also clears the Definition of Done in `AGENTS.md`; tick a task only after that.
> **Touching `supabase/`:** load `supabase-patterns` and `crm-domain-model` first, then run
> `npx supabase db reset` and `npm run test:db`, and update `docs/domain-model.md` in the same
> commit.
> **UI tasks:** match `docs/design/screens/{contacts,properties-list,properties-grid,
> settings-profile,settings-lead-sources}.png` and the header and sidebar of every PNG; check `bg`
> and `en` at 1280 and 390 px.
> **(Opus)** marks the tasks to build on Opus (`model-per-phase`).

## Phase 1: Setup and lead sources

## Task 1: Decisions AD-076…079
**Description:** Write AD-076 (notifications by trigger), AD-077 (recent views), AD-078 (agency
logo bucket and the profile RPC) and AD-079 (theme cookie) in `docs/decisions-log.md` as the plan's
"Architecture decisions" describe them, citing the spec and its founder decisions. Add the
switcher's backlog reason to AD-078's context (one agency per user stays).

**Acceptance criteria:**
- [x] The four ADs are in the log, each citing `spec/app-polish.md` and naming what it rules out

**Verification:**
- [x] `npm run lint` (docs only)

**Dependencies:** None
**Files likely touched:** `docs/decisions-log.md`
**Estimated scope:** XS

## Task 2: Lead-source reorder (FR-SRC-03)
**Description:** `LeadSourceService.reorder` with a Zod schema (ids and `sort_order`, all in the
caller's agency), `reorderLeadSourcesAction` in `settings/lead-sources/actions.ts`
(`requireRole(ctx, CONFIG_ROLES)`, `ActionResult`, `toActionError`, `revalidatePath` for
`/settings/lead-sources` and `/inquiries`). Up/down buttons and drag in
`lead-source-list-client.tsx`, copied from `stages-settings-client.tsx`; saved at once, optimistic
with a rollback toast. Check every source select orders by `sort_order`.

**Acceptance criteria:**
- [x] Moving a source up saves at once and the inquiry form lists the new order (AC-12)
- [x] A broker's reorder is refused; an id from Beta is refused

**Verification:**
- [x] `npx vitest run src/app/(dashboard)/settings/lead-sources src/domain/lead-sources`
- [x] Browser: reorder as manager, bg and en, 390 px

**Dependencies:** Task 1
**Files likely touched:** `src/domain/lead-sources/{service,validation}.ts` (+ tests), `src/app/(dashboard)/settings/lead-sources/{actions.ts,actions.test.ts,lead-source-list-client.tsx}`, `messages/{bg,en}.json`
**Estimated scope:** S

## Phase 2: Contacts

## Task 3: `contact_list_v` and the counts (Opus)
**Description:**
- **Migration `*_contact_list.sql`:** view `contact_list_v` (`security_invoker = true`): the
  `contacts` columns plus `roles text[]`, `temperature`, `responsible_id`, as plan answer 1.
  Grants as the readable views. RPC `contact_list_counts()` (`SECURITY INVOKER`, agency from
  `current_agency_id()`): `all`, `buyer`, `owner`, `tenant`, `no_responsible`. Indexes only if
  `EXPLAIN` on the scale seed asks for them.
- **`src/domain/contacts/`:** `types.ts` gains `ContactRole`, `roles`, `temperature`,
  `responsibleId`; `findPage` reads the view with the new filters (`role`, `temperature`,
  `responsible` incl. `none`); `listCounts()`; the list-filter parser.
- **Seed:** per agency a contact in two roles (buyer and seller), contacts with hot, warm and cold
  open deals, one whose only deal is lost, one whose deal owner is deactivated.

**Acceptance criteria:**
- [x] Each role filter returns exactly the contacts the counts say; a buyer-and-seller contact is in both; a lost-only contact is in none (AC-1)
- [x] Temperature is the hottest open deal; the responsible broker is the latest-updated open deal's owner (AC-2)
- [x] `no_responsible` counts contacts in a role whose open deals have no active owner; Beta rows never appear (AC-3)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (new `115-app-polish-lists.sql`, contacts part)
- [x] `npx vitest run src/domain/contacts` (parser; service suite with the local stack)

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/*_contact_list.sql`, `supabase/tests/database/115-app-polish-lists.sql`, `supabase/seed.sql`, `src/domain/contacts/{types,repository,service,list-filters}.ts` (+ tests), `src/types/database.ts`
**Estimated scope:** M

## Task 4: Contacts tabs, pills, filters and summary (FR-CON-16…18)
**Description:** In `contacts-page-client.tsx`: the summary line under the title, tabs Всички ·
Купувачи · Собственици · Наематели with counts (`?role=`, 0 disabled), the Отговорник and Температура
pill selects (`?broker=`, `?temperature=`), role pills, `temperature-pill.tsx` (Горещ / Топъл /
Студен with the status tokens) and the responsible broker's initials per row, as `contacts.png`.
The right panel is unchanged.

**Acceptance criteria:**
- [x] Tabs, filters and pills match `contacts.png`; filters combine with tabs and survive reload (AC-1, AC-2)
- [x] The summary line equals the counts and leaves out zero parts (AC-3)
- [x] No hardcoded strings; bg and en at 1280 and 390 px (AC-13)

**Verification:**
- [x] `npm run typecheck`, `npm run lint`, `npm run test`
- [x] Browser: as broker and manager, bg and en, 1280 and 390 px

**Dependencies:** Task 3
**Files likely touched:** `src/app/(dashboard)/contacts/{page.tsx,contacts-page-client.tsx}`, `src/components/domain/contacts/{role-tabs,temperature-pill,contacts-summary}.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Phase 3: Properties

## Task 5: `property_list_v`, tabs and price changes (Opus)
**Description:**
- **Migration `*_property_list.sql`:** view `property_list_v` (`security_invoker`) with `tab` and
  the latest price change per listing shown (plan, "Other decisions"). RPC
  `property_list_counts()`: the four tabs and "dropped this week" (agency-local week from
  `agencies.settings->>'timezone'`). An index on `audit_log (entity_type, field_name, entity_id,
  created_at desc)` if `EXPLAIN` needs it.
- **`src/domain/properties/`:** `list-filters.ts` (`status` gains `reserved`, `closed`; `all` →
  `active`; `view` = `list` | `grid`), `listPage` reads the view, `listCounts()`.
- **Seed:** per agency a reserved listing, a closed sale and a closed rent listing, price changes 5
  and 40 days ago and a rise.

**Acceptance criteria:**
- [x] Every active or archived property is in exactly one tab; reserved wins; `?status=all` lands on Активни (AC-4)
- [x] The view gives a 5-day-old drop with its delta and nothing for a 40-day-old one (AC-5)
- [x] Counts equal the tab rows; Beta isolated (pgTAP)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (`115-app-polish-lists.sql`, properties part)
- [x] `npx vitest run src/domain/properties`

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/*_property_list.sql`, `supabase/tests/database/115-app-polish-lists.sql`, `supabase/seed.sql`, `src/domain/properties/{types,repository,service,list-filters}.ts` (+ tests), `src/types/database.ts`
**Estimated scope:** M

## Task 6: Properties tabs, price chips and summary (FR-PRP-12, FR-PRP-13)
**Description:** In `properties-page-client.tsx`: the summary line, tabs Активни · С капаро ·
Сключени · Архив with counts replacing the active/archived filter, `price-chip.tsx` (down green, up
amber, "€ 10 000 · преди 5 дни" via `useFormatter`) under the price, as `properties-list.png`. No
Портали column, no sync button, no map button.

**Acceptance criteria:**
- [x] Tabs, chips and summary match `properties-list.png`; other filters keep working inside a tab (AC-4, AC-5)
- [x] bg and en at 1280 and 390 px; no hardcoded strings (AC-13)

**Verification:**
- [x] `npm run typecheck`, `npm run lint`, `npm run test`
- [x] Browser: each tab, bg and en, 1280 and 390 px

**Dependencies:** Task 5
**Files likely touched:** `src/app/(dashboard)/properties/{page.tsx,properties-page-client.tsx}`, `src/components/domain/properties/{property-tabs,price-chip,properties-summary}.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 7: `match_counts` and the Купувачи column (FR-PRP-14) (Opus)
**Description:**
- **Migration `*_match_counts.sql`:** `match_counts(p_property_ids uuid[])` returns
  `(property_id, buyers)`, `SECURITY INVOKER`, refuses more than 50 ids, the same deal set and test
  as `match_opportunities`.
- `MatchingService.countsForProperties(ids, agencyId)`; the properties page calls it once for the
  page's active and reserved rows. The column shows "4 купувачи" linking to the property's matches
  section, "няма" for 0, "—" in Сключени and Архив.

**Acceptance criteria:**
- [x] For every seeded property the count equals the rows of its matches section (AC-6, pgTAP against `match_opportunities`)
- [x] The page makes one `match_counts` call (service test spies the RPC) (AC-6)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db`
- [x] `npx vitest run src/domain/matching`; browser check of the column

**Dependencies:** Task 6
**Files likely touched:** `supabase/migrations/*_match_counts.sql`, `supabase/tests/database/115-app-polish-lists.sql`, `src/domain/matching/{repository,service}.ts` (+ tests), `src/app/(dashboard)/properties/*`, `messages/{bg,en}.json`
**Estimated scope:** S

### Checkpoint: Phases 1–3
- [x] `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:db`, `npm run test:services`
- [x] `/review` of Phases 1–3 (fixes in 4bfacf6..aabe162)
- [x] Founder looks at Contacts and Properties next to the PNGs and confirms "Без отговорник" (spec A2). A2 confirmed 2026-12-08 (AD-080); the side-by-side marked done (founder, 2026-12-08)

## Phase 4: Shell

## Task 8: Global + Ново (FR-SHL-01)
**Description:** `new-menu.tsx` in the header (primary button, no yellow offset): Запитване,
Контакт, Сделка → `/inquiries?new=1`, `/contacts?new=1`, `/opportunities?new=1`, where the page
client opens its existing dialog and clears the param on close; Имот → `/properties/new`; Задача →
a dialog with a deal picker (reuse the agency-wide picker pattern) then the task fields, extracted
from the deal page into `components/domain/tasks/task-create-form.tsx` (the deal page uses the same
component). `N` opens the menu when no input has focus. At 390 px the button shows the icon only.

**Acceptance criteria:**
- [x] Each of the five entries opens its create flow and saves (AC-8)
- [x] The deal page's add-task flow still works through the extracted form
- [x] `N` opens the menu; typing "n" in a field doesn't

**Verification:**
- [x] `npm run typecheck`, `npm run lint`, `npm run test`
- [x] Browser: all five, bg and en, 1280 and 390 px

**Dependencies:** Task 1
**Files likely touched:** `src/components/layout/{header,new-menu}.tsx`, `src/components/domain/tasks/task-create-form.tsx`, `src/app/(dashboard)/{inquiries,contacts,opportunities}/*-page-client.tsx`, `src/app/(dashboard)/opportunities/[id]/opportunity-detail-client.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 9: "Последно отворени" (FR-SHL-02) (Opus)
**Description:**
- **Migration `*_recent_views.sql`:** `recent_views` (PK user, agency, type, id; `viewed_at`), RLS
  own rows (`ENABLE` + `FORCE`, catalog), RPC `record_view(p_entity_type, p_entity_id)`
  (`SECURITY INVOKER`, checks the entity is in `current_agency_id()`, upserts, keeps 20).
- `src/domain/recent-views/` (repository resolves titles and sublines per type in four `IN` queries
  under RLS), `recent-views/actions.ts` (`recordViewAction`, never throws to the page), a
  `RecordView` client component on the contact, deal, property and inquiry pages, and
  `recent-items.tsx` in the sidebar (5 rows, icon, title, subline, relative time; hidden when
  collapsed; at the bottom of the mobile sheet). The layout loads the list.

**Acceptance criteria:**
- [x] Opening a deal puts it first; a merged contact drops out; another agency's id is refused by the RPC (AC-8)
- [x] The 21st view removes the oldest row (pgTAP)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (new `116-recent-views.sql`, catalog)
- [x] `npx vitest run src/domain/recent-views`; browser bg and en, 1280 and 390 px

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/*_recent_views.sql`, `supabase/tests/database/{116-recent-views,010-rls-catalog}.sql`, `src/domain/recent-views/*`, `src/app/(dashboard)/recent-views/actions.ts`, `src/components/layout/{sidebar,recent-items,record-view}.tsx`, `src/app/(dashboard)/layout.tsx`, the four detail pages, `messages/{bg,en}.json`
**Estimated scope:** M

## Phase 5: Agency profile

## Task 10: Agency profile schema and logo bucket (Opus)
**Description:** **Migration `*_agency_profile.sql`:** `agencies.logo_path text NULL`; RPC
`update_agency_profile(p_name, p_timezone, p_logo_path)` (`SECURITY DEFINER`, owner of
`current_agency_id()` only, name 2–100, timezone checked against `pg_timezone_names`, logo path
must start with the agency id, touches only `name`, `settings.timezone`, `logo_path`); bucket
`agency-logos` (public, 512 KB, PNG/JPEG/WebP) and Storage policies: insert/update/delete when the
first folder is `current_agency_id()` and `current_user_role() = 'owner'`.

**Acceptance criteria:**
- [x] The owner changes name, timezone and logo path; a manager and a broker are refused; `slug` can't change (AC-10)
- [x] An Alpha owner can't write to Beta's folder; an Alpha broker can't write to Alpha's (AC-10)
- [x] An unknown timezone and a 1-char name are refused with i18n keys

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (new `117-agency-profile.sql`)

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/*_agency_profile.sql`, `supabase/tests/database/117-agency-profile.sql`, `src/types/database.ts`
**Estimated scope:** S

## Task 11: Agency settings page, sidebar and digest logo (FR-SET-07)
**Description:** `/settings/agency` under Агенция in `settings-sidebar.tsx`: name, timezone select
(Europe/Sofia first, then IANA zones from `Intl.supportedValuesOf('timeZone')`), logo upload with
preview and Премахни, a warning before saving a new timezone. `AgencyService.updateProfile` (Zod →
RPC) and `uploadLogo` (client upload to the bucket with a random name, then the action saves the
path, then the old file is removed). `updateAgencyProfileAction` with `requireRole(ctx, ['owner'])`.
Read-only for managers and brokers. The sidebar's agency block and the digest header show the logo
(public URL) or the initials. Render `docs/design/screens/settings-agency.png` from
`docs/design/src` for the founder look.

**Acceptance criteria:**
- [x] The owner renames the agency and sets a logo; the sidebar shows both after save (AC-10)
- [x] A manager sees the page read-only and has no save button; the action refuses them (AC-10)
- [x] A file over 512 KB or of another type is refused in the form with a translated message

**Verification:**
- [x] `npm run typecheck`, `npm run lint`, `npm run test` (action and schema tests)
- [x] Browser: owner and manager, bg and en, 1280 and 390 px; digest in Mailpit shows the logo

**Dependencies:** Task 10
**Files likely touched:** `src/app/(dashboard)/settings/agency/{page.tsx,actions.ts,actions.test.ts,agency-form.tsx}`, `src/app/(dashboard)/settings/settings-sidebar.tsx`, `src/domain/agencies/{service,validation}.ts`, `src/components/layout/sidebar.tsx`, `src/domain/notifications/templates.ts`, `docs/design/src/*`, `messages/{bg,en}.json`
**Estimated scope:** M

### Checkpoint: Phases 4–5
- [x] Full suite as in the first checkpoint (in 37ff428 and again with the review fixes)
- [x] `/review` of Phases 4–5 (Storage policies, the profile RPC, `record_view`): reviewed with Phases 6–8 on 2026-12-08, fixes in the review-fix commit

## Phase 6: Grid

## Task 12: Properties grid view (FR-PRP-15)
**Description:** The list/grid switch at the right of the filter row (`?view=grid`, no map button).
`property-grid.tsx` and `property-card.tsx` as `properties-grid.png`: status pill, price chip,
illustration by type (plan answer 3), title and settlement, type line, price with m² and €/m²,
owner, buyer count. Three columns at 1280 px, one at 390 px; same pager, filters and tabs.

**Acceptance criteria:**
- [x] The grid shows the same properties in the same order and pages as the list for any filter (AC-7)
- [x] Matches `properties-grid.png`; bg and en at 1280 and 390 px (AC-13)

**Verification:**
- [x] `npm run typecheck`, `npm run lint`, `npm run test`
- [x] Browser: grid in each tab, bg and en, 1280 and 390 px

**Dependencies:** Task 7
**Files likely touched:** `src/components/domain/properties/{property-grid,property-card,view-switch}.tsx`, `src/app/(dashboard)/properties/properties-page-client.tsx`, `src/components/illustrations/*` (if the art is reachable), `messages/{bg,en}.json`
**Estimated scope:** M

## Phase 7: Notifications

## Task 13: Notifications schema, triggers and preferences column (Opus)
**Description:** **Migration `*_notifications_in_app.sql`:** `notifications` (spec data model),
RLS: `SELECT` own rows in own agency, `UPDATE` own rows with a column grant on `read_at` only, no
insert or delete for members (`ENABLE` + `FORCE`, catalog); `profiles.notification_prefs jsonb NOT
NULL DEFAULT '{}'` with a `CHECK` on the keys; `notify_assignment()` and its four triggers (AD-076);
RPC `mark_notifications_read(p_ids uuid[])` or a plain update under RLS (pick the simpler in
the build). **Seed:** unread notifications for `broker@`, one group of 12 deal handovers.

**Acceptance criteria:**
- [x] A manager assigning an inquiry, a deal, a task or a property to a broker writes one row each; self-assignment writes none; a system write (`auth.uid()` NULL) writes none; an imported inquiry writes none (AC-9)
- [x] A broker with `task_assigned` off gets no task rows; the 12-deal handover writes 12 rows (AC-9)
- [x] A user reads and marks only their own rows; can't change anything but `read_at`; Beta and `anon` see none (AC-9)

**Verification:**
- [x] `npx supabase db reset`, `npm run test:db` (new `118-notifications.sql`, catalog; `108-member-handover.sql` and `109-bulk-update-opportunities.sql` still pass)

**Dependencies:** Task 1
**Files likely touched:** `supabase/migrations/*_notifications_in_app.sql`, `supabase/tests/database/{118-notifications,010-rls-catalog}.sql`, `supabase/seed.sql`, `src/types/database.ts`
**Estimated scope:** M

## Task 14: The bell (FR-NTF-04, FR-NTF-05)
**Description:** `src/domain/notifications/in-app/` (repository, service: `unreadCount`,
`listForUser` with the entity titles joined, `markRead`, `markAllRead`; `group.ts` as a pure
function: same kind and actor within one minute). `notifications/actions.ts` (list, mark read,
mark all). `notification-bell.tsx` in the header: count from the layout (9+), the list loaded when
opened, rows with actor, text (i18n keys with the title), relative time and unread dot; a group
row links to the filtered list ("Мария К. ти прехвърли 12 сделки"); Маркирай всички; empty state.

**Acceptance criteria:**
- [x] As the broker after a manager's assignment, the count shows 1; opening the row goes to the record and clears it (AC-9)
- [x] 12 handed-over deals show as one row and reading it marks all 12 (AC-9)
- [x] A row for a deleted record is skipped

**Verification:**
- [x] `npx vitest run src/domain/notifications` (grouping, service suite)
- [x] Browser: bg and en, 1280 and 390 px

**Dependencies:** Task 13
**Files likely touched:** `src/domain/notifications/in-app/*` (+ tests), `src/app/(dashboard)/notifications/actions.ts` (+ test), `src/components/layout/{header,notification-bell}.tsx`, `src/app/(dashboard)/layout.tsx`, `messages/{bg,en}.json`
**Estimated scope:** M

## Task 15: Notification preferences and the purge (FR-NTF-06)
**Description:** An Известия section in `/settings/profile`: a switch per kind and the existing
digest switch moved into it; `updateNotificationPrefsAction` (own profile only, Zod on the keys).
The daily-digest cron route deletes read notifications older than 90 days (one statement, admin
client, logged count).

**Acceptance criteria:**
- [x] Turning Задача off stops task notifications for that user only (AC-9)
- [x] The cron run deletes only read rows older than 90 days (service test with a fixed `now`)

**Verification:**
- [x] `npm run typecheck`, `npm run lint`, `npm run test`; `npm run test:services`
- [x] Browser: bg and en, 390 px

**Dependencies:** Task 14
**Files likely touched:** `src/app/(dashboard)/settings/profile/{page.tsx,actions.ts,actions.test.ts,notification-prefs.tsx,digest-toggle.tsx}`, `src/domain/notifications/in-app/prefs.ts`, `src/app/api/cron/daily-digest/route.ts`, `messages/{bg,en}.json`
**Estimated scope:** S

### Checkpoint: Phases 6–7
- [x] Full suite as in the first checkpoint
- [x] `/review` of Phases 6–7: the bell group count, the preference race and the purge index fixed
- [x] Founder assigns a task as manager and opens the bell as the broker (founder, 2026-12-08)

## Phase 8: Dark mode

## Task 16: Theme cookie and toggle (FR-SHL-03)
**Description:** `src/lib/theme.ts` (parse the cookie, default `light`); the root layout sets
`dark` on `<html>` and, for `system`, an inline `<head>` script reads `prefers-color-scheme` before
paint; `theme-toggle.tsx` in the sidebar user block cycles light → dark → system with a tooltip
naming the next state; `setThemeAction` writes the cookie (1 year, `SameSite=Lax`). Auth pages
follow the cookie too.

**Acceptance criteria:**
- [x] Each state survives reload with no flash of the wrong theme (AC-11)
- [x] `system` follows the OS setting (emulated in the browser pane)

**Verification:**
- [x] `npx vitest run src/lib/theme`; browser with `colorScheme` emulation

**Dependencies:** Task 1
**Files likely touched:** `src/lib/theme.ts` (+ test), `src/app/layout.tsx`, `src/components/layout/{sidebar,theme-toggle}.tsx`, `src/app/(dashboard)/theme-actions.ts`, `messages/{bg,en}.json`
**Estimated scope:** S

## Task 17: Dark pass over every screen
**Description:** Every route in `nav-config.ts`, the settings pages, the auth pages and the
dialogs in dark, bg and en, 1280 and 390 px. Fix what reads wrong through tokens only. Extend
`design-guard.test.ts` to ban `bg-white`, `text-black` and literal `#fff`. Write light | dark PNG
pairs to a scratch folder for the founder; they are not committed.

**Acceptance criteria:**
- [x] No screen has unreadable text or a white panel in dark; the design guard passes (AC-11)
- [x] The founder has the PNG pairs (founder, 2026-12-08)

**Verification:**
- [x] `npm run test` (design guard); browser pass recorded in the task's commit message

**Dependencies:** Task 16
**Files likely touched:** `src/lib/design-guard.test.ts`, `src/app/globals.css` (only if a token is missing), components found in the pass
**Estimated scope:** M

### Checkpoint: Phase 8
- [x] Full suite as in the first checkpoint
- [x] Founder reads the light | dark pairs (founder, 2026-12-08); the dark → system reset on a dark OS fixed after review

## Phase 9: Close

## Task 18: E2E
**Description:** Playwright, bg and en, 1280 and 390 px: contacts Купувачи tab and the hot pill;
properties С капаро tab, a price chip, the grid; + Ново → new contact; open a deal and see it in
"Последно отворени"; as manager assign a task to `broker@`, then as broker see the bell and open
it; owner renames the agency; toggle dark and reload.

**Acceptance criteria:**
- [x] The new specs pass with the existing core loop in both locales and widths (AC-13)

**Verification:**
- [x] `npm run test:e2e`

**Dependencies:** Tasks 2–17
**Files likely touched:** `e2e/app-polish.spec.ts`, `e2e/helpers/*`
**Estimated scope:** M

## Task 19: Docs close-out and scale check
**Description:** `docs/domain-model.md` (the two tables, `agencies.logo_path`,
`profiles.notification_prefs`, the bucket, the views, contact roles and property tabs as read-time
definitions, migration count); BRD rows FR-CON-16…18, FR-PRP-12…15, FR-SHL-01…03, FR-NTF-04…06,
FR-SET-07 and FR-SRC-03 ✅; `scripts/app-polish/scale.sql` timing `/contacts` (each tab),
`/properties` (each tab, `match_counts` for 25 and 50 ids), the bell count and list, and a 500-row
bulk owner change with the trigger on, at the work-views volume, 20 runs, results in the plan's
scale-check section; `SPEC.md` status.

**Acceptance criteria:**
- [x] Contacts and Properties stay within FR-LST-08 at p95 (AC-14), or the miss is written down with a decision
- [x] Docs and BRD match what was built

**Verification:**
- [x] `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:db`, `npm run test:services`, `npm run test:e2e`

**Dependencies:** Task 18
**Files likely touched:** `docs/domain-model.md`, `docs/BRD.md`, `SPEC.md`, `scripts/app-polish/scale.sql`, `tasks/plan.md`
**Estimated scope:** S

### Checkpoint: Complete
- [x] All spec success criteria AC-1…AC-14 met (founder, 2026-12-08)
- [x] `/review` of the whole branch (two passes on 2026-12-08; findings fixed)
- [x] Founder approval to merge (founder, 2026-12-08); `/ship` still runs before the migrations go to prod
