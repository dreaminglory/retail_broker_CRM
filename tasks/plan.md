# Implementation Plan: app-polish

> **Spec:** `spec/app-polish.md` (approved 2026-12-07) · **Checklist:** `tasks/todo.md`
> **Status:** Approved (founder, 2026-12-07). Branch: `feat/app-polish`, cut from `main` at
> `8993ca7` (PR #21 merged), spec committed in `d8ccb7f`.

## Overview

Nineteen tasks in nine phases. Each phase is one of the spec's cut-order items, in that order, and
each task is a vertical slice: its migration (if any), domain code, Server Action, UI, keys in both
locales and tests. The build can stop after any phase and leave a working app; everything after the
stop is the spec's cut list.

| Phase | Tasks | Spec item (cut order) | Opus tasks |
|---|---|---|---|
| 1 Setup, lead sources | 1–2 | ADs; lead-source reorder (1) | — |
| 2 Contacts | 3–4 | role tabs, temperature, broker, summary (2) | 3 |
| 3 Properties | 5–7 | tabs, price chips, summary, buyer counts (3) | 5, 7 |
| 4 Shell | 8–9 | + Ново, "Последно отворени" (4) | 9 |
| 5 Agency profile | 10–11 | name, timezone, logo (5) | 10 |
| 6 Grid | 12 | properties grid view (6) | — |
| 7 Notifications | 13–15 | triggers, bell, preferences (7) | 13 |
| 8 Dark mode | 16–17 | theme cookie and toggle, dark pass (8) | — |
| 9 Close | 18–19 | E2E, docs, scale check | — |

**Opus tasks** (`model-per-phase`): migrations, RLS, views and SQL functions, Storage policies,
triggers. The others are routine and fit Sonnet with the steps as written.

## Answers to the spec's open questions (for the plan)

1. **Contacts list query.** PostgREST can't filter "is a buyer on an open deal" well, so Task 3 adds
   a `security_invoker` view `contact_list_v` (the `data-history` readable-views pattern): every
   `contacts` column plus `roles text[]` (from `opportunity_participants` on `active`/`nurture`
   deals and `property_parties` `owner`/`co_owner` on active properties, `seller`/`landlord`/owner
   parties folded into `owner`), `temperature` (the hottest open deal) and `responsible_id`
   (`assigned_to` of the latest-updated open deal). `ContactRepository.findPage` reads the view and
   filters with `roles @> '{buyer}'`, `temperature`, `responsible_id`. Counts come from one RPC
   `contact_list_counts()` (`count(*) FILTER (...)` per tab plus the "Без отговорник" count) in one
   pass. Task 3 checks `EXPLAIN` on the scale seed and adds
   `opportunity_participants (contact_id, opportunity_id)` and `property_parties (contact_id)`
   indexes if the plan shows sequential scans.
2. **`match_counts` cost.** A `SECURITY INVOKER` SQL function over `match_evaluate` for at most one
   page (≤ 50 ids, refused above). Task 19 times it at the scale seed; if p95 is over 150 ms the
   grid shows counts and the list keeps them, and nothing is cached (a stored count is "Ask first").
3. **Grid illustrations.** Task 12 tries the canvas `Illustrations` artboard source for the
   apartment, house, land and commercial art. If it can't be reached, it uses the property-type icon
   (the one the list already shows) on a tinted panel by type, and notes it in the backlog's spot
   illustrations row.
4. **Dark-mode QA.** Its own task (17): every route in `nav-config.ts` plus the dialogs, both
   locales, one PNG pair per screen (light | dark) for the founder.

## Corrections to the spec found while planning

- Deals and properties have no `owner_id`: their owner is `assigned_to`. The spec now says so (rule
  for the responsible broker, the notification triggers).
- `src/domain/notifications/` already holds the email templates and digest. The in-app code goes in
  `src/domain/notifications/in-app/`.
- Tasks are only created on the deal page today (no standalone task form). "+ Ново → Задача" needs a
  deal picker first (Task 8).
- The spec's "owner `UPDATE` policy on `agencies`" becomes an owner-checked RPC (AD-078): a policy
  can't stop an owner from changing `slug` or `property_code_seq`.
- Imports write `inquiries` and `properties` with `import_job_id`; no import writes deals or tasks.
  The notification triggers skip rows with `import_job_id` set.

## Architecture decisions

Written in Task 1, before any migration:

- **AD-076 In-app notifications are written by triggers.** One `SECURITY DEFINER` function
  `notify_assignment()` attached `AFTER INSERT OR UPDATE OF assigned_to` to `inquiries`,
  `opportunities`, `tasks` and `properties`. It writes a row when `NEW.assigned_to` is set, differs
  from `OLD.assigned_to` (or is an insert), differs from `auth.uid()`, the actor is not NULL (no
  system writes), the recipient is an active member of the row's agency, `import_job_id` is NULL
  where the column exists, and the recipient's `notification_prefs` doesn't turn the kind off.
  Text is built at read time from i18n keys. No email, no push, no Realtime. Read rows older than
  90 days are deleted by the daily-digest cron.
- **AD-077 Recently opened items are rows per user.** `recent_views` keyed by user, agency, type
  and id; `record_view` upserts and keeps 20; titles are resolved at read time under RLS, so a
  merged, deleted or foreign record never shows. Written from a client effect on detail pages
  through a Server Action (fire and forget), never during a Server Component render.
- **AD-078 Agency logo in a public Storage bucket.** `agency-logos`, public read, owner write by
  the first path segment, ≤ 512 KB, PNG/JPEG/WebP, random file names. The first Storage bucket in
  the app; `syndication` photos will set their own rules (private, signed URLs). The agency's
  name, timezone and logo are owner-only; `UPDATE` on `agencies` through a column-limited RPC
  `update_agency_profile` (a policy can't limit columns, and `slug`, `property_code_seq` and other
  settings keys must not change).
- **AD-079 Theme in a cookie.** `theme` = `light` | `dark` | `system`, default `light`. The root
  layout reads it and sets `class="dark"` on `<html>`; for `system` a tiny inline script in
  `<head>` resolves `prefers-color-scheme` before paint. Per browser, like `NEXT_LOCALE`.

Other decisions (no AD needed):

- **List figures are read-time** (AD-069): views and count RPCs, no counters.
- **Property tabs** come from a `security_invoker` view `property_list_v` (Task 5): `properties`
  plus `tab` (`reserved` | `closed` | `archived` | `active`, in the spec's precedence; "closed" =
  any listing `closed` with `updated_at` in the last 90 days or the property archived with a closed
  listing), and the latest price change (`price_delta`, `price_changed_at`) of the listing shown,
  from `audit_log` in the last 30 days. `?status=` keeps working with the new values; `all` falls
  back to `active`.
- **+ Ново** navigates to the list page with `?new=<kind>` and the page client opens its existing
  dialog (one code path per form). Property goes to `/properties/new`. Task: a small dialog with a
  deal picker, then the deal page's task fields, extracted into `task-create-form.tsx`.
- **Migrations** one per slice, dated the day written (`202612DD00000N_*.sql`). pgTAP: one file per
  area, `115-app-polish-lists.sql`, `116-recent-views.sql`, `117-agency-profile.sql`,
  `118-notifications.sql`; new tables also in `010-rls-catalog.sql`.
- **No new client data fetching** beyond the bell: the bell list loads through a Server Action when
  opened; the count comes from the layout.

## Dependency graph

```
Task 1 ADs
 ├── Task 2 lead-source reorder
 ├── Task 3 contact_list_v + counts ── Task 4 contacts UI
 ├── Task 5 property_list_v + counts ── Task 6 properties tabs, chips, summary
 │                                  └── Task 7 match_counts + Купувачи column ── Task 12 grid
 ├── Task 8 + Ново (needs nothing new in the DB)
 ├── Task 9 recent_views + sidebar
 ├── Task 10 agency profile schema + bucket ── Task 11 agency settings page, sidebar and digest logo
 ├── Task 13 notifications schema + triggers ── Task 14 bell ── Task 15 preferences + purge
 └── Task 16 theme cookie + toggle ── Task 17 dark pass
Tasks 2–17 ── Task 18 E2E ── Task 19 docs close-out, scale check
```

The phases are independent apart from Task 1, so any could move; the order is the cut order.
Parallel worktrees are possible for Phases 4, 5 and 7 but they all add migrations and touch
`seed.sql` and both message files: sequential is the default.

## Checkpoints

- **After Phase 3 (Task 7):** `/review` of Phases 1–3; the founder looks at Contacts and
  Properties next to `contacts.png` and `properties-list.png`, bg and en, 1280 and 390 px.
- **After Phase 5 (Task 11):** `/review` of Phases 4–5 (Storage policies and the profile RPC are
  the security-sensitive parts).
- **After Phase 7 (Task 15):** `/review` of Phases 6–7; the founder assigns a task to a broker and
  sees the bell as the broker.
- **After Phase 8 (Task 17):** the founder reads the light | dark pairs.
- **After Task 19:** `/review` of the whole branch before merging; `/ship` before the migrations
  go to prod.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The contacts view makes `/contacts` slow at volume (two lateral aggregates per row) | High | Paging stays in SQL; `EXPLAIN` in Task 3 with the indexes above; Task 19 times it at 2,000 deals against FR-LST-08 |
| Notification triggers fire inside bulk updates and the handover RPC and slow them | Med | One `INSERT` per row, no joins beyond the membership and prefs lookups (both indexed); pgTAP runs the 12-deal handover and counts rows; Task 19 times a 500-row bulk owner change |
| A trigger notifies on system writes (mandate reminder tasks, viewing tasks created for someone else) | Med | Accepted when a person did it (they are assigning work); skipped when `auth.uid()` is NULL (cron, service role); pgTAP covers both |
| `agencies` gains an `UPDATE` path that changes more than the profile | High | No `UPDATE` policy for members; only the `SECURITY DEFINER` RPC `update_agency_profile` with an owner check and fixed columns; pgTAP tries `slug` and another agency |
| The Storage policy lets a member write another agency's folder | High | Policy on `(storage.foldername(name))[1] = current_agency_id()::text` and the owner role; pgTAP as Alpha owner writing to Beta's folder, as Alpha broker writing to Alpha's |
| Dark mode leaves screens unreadable (hard-coded `bg-white`, images) | Med | The design guard already bans palette classes; Task 17 adds a guard for `bg-white`/`text-black` and goes screen by screen |
| `recordView` fires on every detail open and adds latency | Low | Called after paint from a client effect, not awaited; the RPC is one upsert and one bounded delete |
| `?status=all` and saved links to `/properties` break | Low | The parser falls back to Активни (AC-4); a Vitest case |

## Open questions

None blocking. The founder confirms at the Phase 3 checkpoint that "Без отговорник" counts what they
expect (spec A2).

## Scale check (Task 19, 2026-12-08)

`scripts/app-polish/scale.sql` on the local stack, as a manager with RLS on, 20 runs each, rolled
back. Volume: 2,000 properties with a listing, 2,000 buyer/tenant deals with requirements, 5,000
inquiries, 3,000 contacts (600 property owners), 500 unread notifications.

| Query | median ms | p95 ms | max ms |
|---|---|---|---|
| contacts page + count: all | 21.8 | 26.4 | 30.5 |
| contacts page + count: buyer | 20.1 | 22.8 | 23.2 |
| contacts page + count: tenant | 19.2 | 20.8 | 21.2 |
| contacts page + count: owner | 19.0 | 20.3 | 21.6 |
| contacts tab counts | 10.8 | 13.0 | 17.5 |
| properties page + count: active | 8.5 | 10.0 | 10.1 |
| properties page + count: reserved | 7.3 | 8.6 | 8.8 |
| properties page + count: closed | 5.0 | 5.3 | 5.5 |
| properties page + count: archived | 5.0 | 5.5 | 7.7 |
| properties tab counts | 4.8 | 5.3 | 7.2 |
| `match_counts`, 25 ids | 508.5 | 567.0 | 567.3 |
| `match_counts`, 50 ids | 1070.6 | 1312.9 | 1321.0 |
| bell count (500 unread) | 0.7 | 0.8 | 1.0 |
| bell list (100 rows) | 0.7 | 0.9 | 0.9 |
| 500-deal owner change, `notify_assignment` on | 192.5 | 206.8 | 209.4 |

- **FR-LST-08 (AC-14): met.** The database part of `/contacts` and `/properties` is under 30 ms
  at p95 on every tab, far inside 300 ms.
- **`match_counts` is over the 150 ms line** (p95 567 ms for a 25-row page). As planned, nothing
  is cached: `/properties` does not await it, the rows render and the Купувачи column streams in
  (and shows "—" if it fails), so the page stays within FR-LST-08 and only the column arrives
  late at this volume. A real pilot agency has a few hundred deals, not 2,000. If the founder
  wants the column instant at this size, the next step is a per-property stored count kept by
  the matching triggers, which the spec puts under "Ask first".
- The trigger adds about 0.4 ms per reassigned row (500 rows, 500 notifications, ~200 ms).
