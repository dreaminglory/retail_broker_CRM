# Spec: work-views

> **Status:** Approved scope (founder, 2026-11-29), with the three founder questions decided as
> recommended (see "Founder decisions"). Joins the former `today-plus` and
> `exceptions-plus` (map regrouped 2026-11-28). Decisions: AD-069 (work views are computed on
> read), AD-070 (exception rule settings) and AD-071 (exception snoozes), to write before the
> migration. Requirements: new FR-TOD-06…08, FR-INQ-18…20, FR-MGR-04…08.
> **Evidence:** the four Bright reference screens `docs/design/screens/today.png`,
> `inquiries.png`, `exceptions.png` and `settings-rules.png` (E1). `ui-bright` restyled the screens
> but left these parts out (`spec/ui-bright.md`, "Left out"); `/settings/rules` is a Скоро
> placeholder with sample rules. The brief's pilot metric "uncontacted after one business day"
> (E2) for the inquiry tiles. §4 backlog scores (2026-11-27): matching in the inquiry panel
> **4.0**, inquiry KPI tiles **3.0**, Today planning aids **2.7**, Exceptions snooze **2.0**,
> Exceptions tiles, chips, "Само моите" and by-broker panel **1.7**, rule settings **1.7**.
> Assumptions A1–A6 are unvalidated; A1 and A2 carry the backlog's
> `[ASSUMPTION — validate in pilot]` notes.

## Objective

The three screens a broker and a manager open every morning show the right work, but they don't
help choose among it.

**Today is a long list.** A broker with 7 tasks, 2 of them late, sees four stacked sections and
must find the one thing to do first. Tomorrow's viewings are hidden until they become "coming up".
Nothing filters calls from viewings.

**The inquiry desk has no numbers.** The promise "every inquiry is taken fast" is measured since
`phone-loop` (`inquiries.contacted_at`) but shown nowhere. When a known buyer calls again, the
broker can't see which properties fit them without opening their deal.

**Exceptions is a fixed list.** The rules are hard-coded (any unassigned inquiry, 7 days for
stale), a manager can't tell their own items from the team's, can't see who has the most, and has
no way to say "I know, it's waiting for the client until Friday" except to leave it red.

This module:

1. **Matching properties in the inquiry panel**: when the caller is a known contact with an open
   buyer or tenant deal that has a requirement, the panel shows the top matches for it.
2. **Inquiry KPI tiles**: new today, time to first reply, waiting over 1 hour, conversion.
3. **Today planning aids**: a summary line, a 7-day week strip, a "Най-важно сега" card and
   task-type tabs with counts.
4. **Exceptions**: KPI tiles, filter chips, "Само моите", a by-broker panel, and snoozing an item
   until a date.
5. **Rule settings**: `/settings/rules` becomes real for the rules that exist: on/off, a
   threshold and a severity per rule.

**Users:** brokers on Today and Inquiries, mostly at 390 px; owners and managers on Exceptions and
Settings at 1280 px. Exceptions and rule settings stay owner/manager only (FR-MGR-01, AD-045).

**Not in this module:** the Today route map, "Маршрут" buttons and day timeline (backlog: no
coordinates); inquiry parsing ("Разпознато от съобщението") and routing rules ("Правила за
разпределение") (`lead-flow`); the inquiry tabs "Поети от мен" / "Всички отворени" (the existing
status filter and Smart Lists stay); the Exceptions weekly chart, "resolved this week" and "average
time to resolve" (`manager-insight`); rules that don't exist yet (deposit without contract,
portal price drift, contact without consent, property without photos, possible duplicate,
property without owner, deal too long in a stage, "+ Ново правило"); exceptions for brokers;
notifications for exceptions; changing the daily digest.

## Data model

### What is read, not stored (AD-069)

Every number and list in this module is computed when the page loads, from tables that exist.
No counter columns, no materialised views, no cron. Agency-local days come from
`src/lib/time/agency-day.ts`.

| Figure | Source in the existing schema |
|---|---|
| **New today** | `inquiries` with `received_at ≥` agency midnight and `import_job_id IS NULL`. Subline: of these, still `status = 'new'` ("3 not contacted yet") |
| **Time to first reply** | median of `contacted_at − received_at` over inquiries received in the last 30 agency days with `contacted_at IS NOT NULL` and `import_job_id IS NULL`. Subline: the target, from the "Unassigned inquiry" rule threshold (default 15 min). `contacted_at` is NULL for inquiries past `new` before `phone-loop` and for dismissals from `new` (I8): they are left out, never counted as zero |
| **Waiting > 1 h** | `status = 'new'`, `received_at < now − 1 h`, `import_job_id IS NULL`. Subline: the caller who has waited longest and their source. The tile turns red when the count is above 0 |
| **Conversion** | inquiries received in the last 30 agency days (`import_job_id IS NULL`): `converted` ÷ all. Joins count as converted (they end `converted`, AD-061). Subline: "last 30 days" |
| **Matches in the inquiry panel** | the caller's contact: `inquiries.contact_id` if set, else the one active contact whose phone or email equals the inquiry's normalised `caller_phone` / `caller_email` (the exact-match part of `duplicate-detection.ts`; two or more contacts → none). Their `active`/`nurture` buyer or tenant deals with a requirement, newest first, at most 2. Matches from `match_properties(deal, include_linked = false, limit = 3)` (AD-060) |
| **Week strip** | `tasks` `pending`, assigned as on Today (mine, or the agency with `?scope=agency`), `due_at` in the 7 agency days shown, counted per agency-local date |
| **Task-type tabs** | the same tasks as Today's Overdue + Due today (or the selected day), counted by `task_type` |
| **Най-важно сега** | Today's own data, rule 7 |
| **Exceptions tiles, chips, by broker** | the items `ExceptionsRepository` already builds, filtered by the rule settings and snoozes below |

Inquiry tiles are agency-wide for every member, as the inquiry list is (any member may assign,
AD-049). They read the inquiries the caller's RLS allows.

### Rule settings (AD-070)

New table **`exception_rules`**: one row per agency and rule, written only when an owner or
manager saves the settings screen. A missing row means the rule's default, defined once in
`src/domain/exceptions/rules.ts`. No seed, no change to `create_agency_with_owner`.

```
exception_rules
  agency_id   uuid  FK agencies, part of PK
  rule_key    text  part of PK, CHECK in ('unassigned_inquiry','deal_no_next_action',
                    'deal_stale','overdue_tasks','owner_deactivated')
  enabled     bool  NOT NULL
  threshold   int   NOT NULL, CHECK 0…(per-rule max, in the app and a CHECK per key)
  severity    text  NOT NULL, CHECK in ('critical','attention','info')
  updated_by  uuid  FK auth.users
  updated_at  timestamptz NOT NULL default now()
```

The rules that exist today, with their settings:

| Rule (`rule_key`) | Today's section | Threshold (unit, default, range) | Default severity | Can be off |
|---|---|---|---|---|
| Unassigned inquiry (`unassigned_inquiry`) | Unassigned inquiries | minutes since `received_at`, **15**, 0–1,440 | critical | yes |
| Deal without next step (`deal_no_next_action`) | At risk | none: shows at once (O4) | attention | yes |
| Stale deal (`deal_stale`) | Stale | days since `updated_at`, **7**, 1–90 | attention | yes |
| Overdue tasks (`overdue_tasks`) | Overdue tasks by broker | days overdue, **0** (= at once), 0–30 | attention | yes |
| Owner deactivated (`owner_deactivated`) | Owner deactivated | none | critical | **no** (AD-068's safety net) |

- "Deal without next step" and "Stale deal" split the same deals as today: active, no
  `next_action_at`, `updated_at` within / beyond the stale threshold. With "Stale deal" off, all
  such deals are under "Deal without next step"; with both off, none show.
- A threshold of 0 shows "Веднага" as in the PNG. Units are fixed per rule; the PNG's unit
  dropdowns are labels.
- Workload stays as it is: an information section, not a rule.
- RLS: `SELECT` for members of the agency; `INSERT`/`UPDATE` for owner and manager
  (`current_user_role()`, as `stages`, T6); no `DELETE`. Saving upserts the five rows in one
  request (no RPC).
- Not in `audit_log` (no new entity type): the screen shows the last `updated_by` and `updated_at`
  ("Последна промяна: Димитър А. · днес 09:14").

### Snoozes (AD-071)

New table **`exception_snoozes`**, append-only except for ending one early:

```
exception_snoozes
  id            uuid PK
  agency_id     uuid NOT NULL, composite FK (agency_id, opportunity_id) → opportunities
  rule_key      text NOT NULL, CHECK in ('deal_no_next_action','deal_stale')
  opportunity_id uuid NOT NULL, ON DELETE CASCADE
  snoozed_by    uuid NOT NULL FK auth.users
  snoozed_until timestamptz NOT NULL, CHECK snoozed_until > created_at
                and snoozed_until ≤ created_at + 31 days
  reason        text NULL, ≤ 200 chars
  created_at    timestamptz NOT NULL default now()
  ended_at      timestamptz NULL   -- "Върни сега", or replaced by a new snooze
  ended_by      uuid NULL
```

- An item is **snoozed** when it has a row with `ended_at IS NULL` and `snoozed_until > now()`.
  A new snooze on the same deal first ends the open one (one RPC `snooze_exception` so the two
  writes are one transaction).
- Only deal items are snoozable (they are the only rows a manager can't fix in one click and
  that may rightly wait for a client). Unassigned inquiries, overdue tasks (a per-broker count) and
  owner-deactivated rows are not, and **no item whose rule is `critical`** can be snoozed: setting
  a rule to critical shows its snoozed items again.
- `snoozed_until` is the agency midnight starting the chosen date: "until Friday" returns the item
  on Friday morning.
- RLS: `SELECT` for owner and manager; `INSERT` and the `ended_at` / `ended_by` update through the
  RPC only (`SECURITY INVOKER`, role check `CONFIG_ROLES`); no `DELETE` by members. Rows go with the
  deal (`CASCADE`), like its tasks.
- A snooze touches **only Exceptions**. Today's "Без следваща стъпка", the deal list, Smart Lists
  and the daily digest ignore it.

## Business rules

### Inquiry panel and tiles

1. **Matches show for a known caller.** When the inquiry's caller resolves to one contact (Data
   model) with an open buyer or tenant deal that has a requirement, the panel shows **"Подходящи
   имоти · N"**: up to 3 matches per deal, each with code, settlement and area, type, m², price,
   how the price sits against the budget ("3% над бюджета"), and the score pill. With two deals, each
   is a group headed by the deal title. A row opens the property; "Всички" opens the deal's
   matches. No add-as-candidate here (it stays on the deal, FR-MAT-05).
2. **Nothing to guess from.** A caller who is not a known contact, matches two contacts, or has no
   open deal with a requirement shows no section (no empty state): the inquiry has no criteria of
   its own until `lead-flow` parses them.
3. **Closed inquiries.** A converted inquiry shows the matches of the deal it went to
   (`opportunity_id`), the same way; a dismissed one shows none.
4. **Tiles read the agency.** The four tiles sit above the list on every status filter and don't
   follow the list's filters. They refresh with the page; no live updates.
5. **Imports don't count.** Inquiries from an import (`import_job_id`) are left out of all four
   tiles: their `received_at` is historical.
6. **Empty and small numbers.** No reply measured in 30 days shows "—" and "no replies measured
   yet"; conversion with no inquiries shows "—". Times under an hour show minutes, under a day
   hours and minutes, else days (`useFormatter`).

### Today

7. **"Най-важно сега" is one item, chosen by a fixed order:** (a) the oldest `new` inquiry
   assigned to me that has waited longer than the "Unassigned inquiry" threshold; else (b) my most
   overdue task; else (c) my next task due today; else no card. Within each, the earliest
   `due_at` / `received_at` wins; a tie on the same time goes to the hot deal, then the id
   (founder decision 4). The card shows the title, the context line
   (contact · deal or property · time) and the task's own row action (Call opens the phone-loop
   links and prompt; others open the task). Completing or rescheduling it on the card is the same
   action as on its row; the next item takes its place on reload. In agency scope the card is
   hidden (it is a personal aid).
8. **Summary line** under the greeting: "7 задачи · 2 закъснели · 2 огледа · 3 сделки без
   следваща стъпка": pending tasks overdue or due today, the overdue ones, viewings among them,
   and at-risk deals. Zero parts are left out.
9. **Week strip.** Seven days from today (agency time), each with weekday, date and up to three
   dots for its pending tasks (a number above three). Today is selected. Selecting another day
   replaces the **Днес** card with that day's tasks ("Четвъртък, 26 ноември"); Закъсняло and Без
   следваща стъпка stay. The arrows move by 7 days, never before the current week. The day is in
   the URL (`?day=2026-11-26`); an invalid or past day falls back to today.
10. **Task-type tabs**: **Всички · Обаждания · Огледи · Последващи**, each with the count of the
    tasks on screen (Закъсняло plus the selected day). Calls are `call`, viewings `viewing`,
    follow-ups `follow_up`; `meeting`, `email` and `other` are under Всички only. A tab filters
    the task cards, not Без следваща стъпка or the inquiries. A tab with 0 is shown, disabled.
    In the URL (`?type=call`).
11. **Nothing else moves.** The section windows (FR-TOD-05), the Mine/Agency switch (AD-044), the
    inline post-call prompt and the right column stay as built.

### Exceptions

12. **Rules decide what shows.** Each section reads its rule: off hides the section; the
    threshold filters its items; severity sets the pill (Критично / Внимание / Инфо), the card's
    tone and the order (critical first, then attention, then info, then today's order). Each card's
    rule line states the setting in words ("Правило: непоето над 15 мин") with **"Промени
    правилото"** linking to `/settings/rules#<rule_key>`.
13. **KPI tiles:** **Критични** (items in critical sections), **Отворени** (all items, "по N
    правила"), **Отложени** (snoozed deal items, "до най-късно 5 дек"), **Най-старо** (age of the
    oldest open item, "Тодор М. · 12 дни"). An item is a row: a deal, an inquiry, a property, a
    task, or one broker's overdue count. Workload is not counted.
14. **Filter chips:** **Всички · Сделки · Запитвания · Задачи · Имоти**, each with its count; a
    chip with 0 is hidden, except Всички. Owner deactivated rows count under their own kind.
    In the URL (`?kind=deal`).
15. **"Само моите"** keeps the items whose responsible member is me: deals and properties I own,
    inquiries assigned to me (so none of the unassigned), my overdue count. Tiles, chips and the
    by-broker panel follow it. In the URL (`?mine=1`).
16. **By-broker panel**: one row per member with open items, most first, with a bar and the
    count; members with none are left out; a last row **"Без отговорник"** counts items with no
    responsible member. Selecting a row filters the page to that member (`?broker=<id>`), again
    to clear. Deactivated members show with their "deactivated" label (data-history rule 13).
17. **Snooze a deal item.** The clock button on a deal row opens **"Отложи до"**: Утре, След 3
    дни, Следващия понеделник, or a date up to 31 days ahead, and an optional reason. Saving
    moves the row to a collapsed **"Отложени (N)"** list at the foot of its section, showing who
    snoozed it, until when and why, with **"Върни сега"**.
18. **A snooze doesn't hide neglect** (A2). The item stays on the broker's Today and in the
    deal's state; it is counted in the Отложени tile; it returns by itself on its date; a
    critical rule can't be snoozed; and a deal that gets a task and loses it again during the
    snooze stays snoozed until the date (A3).
19. **Rule settings screen** (`/settings/rules`, owner/manager, as today): one row per rule in
    the table above, in that order, with the switch, the name and description, the threshold with
    its unit ("след 15 мин", "Веднага" at 0), and the severity select. "Owner deactivated" has its
    switch on and disabled with "Винаги включено". **Запази промените** saves all rows at once;
    **Откажи** resets the form. The foot shows the last change. Brokers are sent to `/settings`
    (as now).
20. **Saving takes effect at once** for everyone: the next load of Exceptions and of the inquiry
    tiles (the target) reads the new settings. Snoozes are kept when a rule is switched off and
    apply again if it is switched back on before their date.

## Screens

- **Inquiries** (`/inquiries`, `inquiries.png`): the four KPI tiles above the list and panel, two
  by two at 390 px; "Подходящи имоти" in `inquiry-panel.tsx` below the message and above History.
  The subtitle "Всяко ново запитване трябва да е поето до 15 минути" uses the rule's threshold.
- **Today** (`/today`, `today.png`): summary line under the greeting; type tabs at the top right
  (a scrollable row at 390 px); the week strip and the "Най-важно сега" card above Закъсняло, in
  the main column. At 390 px the strip scrolls sideways with today first.
- **Exceptions** (`/exceptions`, `exceptions.png`): four tiles; chips and "Само моите" above the
  sections; the by-broker panel and a short "Как работи" note (what thresholds, severity and
  snooze do) in the right column, which drops below the sections at 390 px; the clock button on
  deal rows; the Отложени list per section. "Правила" at the top right opens `/settings/rules`.
- **Settings → Правила и изключения** (`settings-rules.png`): the placeholder
  (`rules-preview.tsx`) replaced by the real form; the Скоро badge leaves its nav entry. One row
  per rule; at 390 px the threshold and severity wrap under the name.

## Where it lives

- Migration `supabase/migrations/20261129000001_work_views.sql`: `exception_rules` and
  `exception_snoozes` with RLS, grants and `CHECK`s; RPC `snooze_exception(p_opportunity_id,
  p_rule_key, p_until, p_reason)` and `end_exception_snooze(p_id)`. pgTAP
  `supabase/tests/database/110-work-views.sql`.
- `src/domain/exceptions/`: `rules.ts` (defaults, units, ranges, `resolveRules(rows)`),
  `validation.ts` (Zod for the settings form and the snooze), `service.ts` (applies rules and
  snoozes to `ExceptionsRepository` data, builds tiles, chips, mine, by-broker), repository reads
  for rules and snoozes. `getDashboardData` takes the stale threshold from the rules instead of 7.
- `src/domain/inquiries/`: `getDeskKpis(agencyId, timezone, now)` and
  `findCallerMatches(inquiry, agencyId)` (contact resolution + `MatchingService.forOpportunity`).
- `src/domain/tasks/`: `listWeek(agencyId, from, assignedTo)` counts; `pickMostImportant(...)`
  as a pure function.
- Server Actions: `settings/rules/actions.ts` (`saveExceptionRules`, `requireRole(ctx,
  CONFIG_ROLES)`), `exceptions/actions.ts` (`snoozeException`, `endSnooze`, same role).
- UI: `today-page-client.tsx` and new `components/domain/today/{week-strip,most-important-card,
  task-type-tabs}.tsx`; `inquiries-page-client.tsx` with `components/domain/inquiries/{desk-kpis,
  caller-matches}.tsx`; `exceptions-page-client.tsx` with `components/domain/exceptions/{kpi-tiles,
  filter-chips,by-broker-panel,snooze-dialog}.tsx`; `settings/rules/rules-form.tsx` replacing
  `rules-preview.tsx`.
- Keys under `TodayPage.*`, `InquiriesPage.kpis.*`, `InquiryCard.matches.*`,
  `ExceptionsPage.*` and `SettingsRules.*` in both `messages/bg.json` and `messages/en.json`; the
  placeholder's sample keys (`SettingsRules.items.r1…r6`) removed.
- Docs: AD-069, AD-070, AD-071 in `docs/decisions-log.md`; `docs/domain-model.md` §2 (the two
  tables), §4 (Today's aids, Exceptions driven by rules, snoozes, the inquiry figures), §5 new
  invariants (X1 rule settings, X2 snoozes), migration count; BRD rows; `SPEC.md` status.

## Success criteria

- **AC-1** An Alpha inquiry whose caller phone equals a seeded buyer contact's phone, whose open
  buyer deal has a requirement, shows "Подходящи имоти" with the same top properties, in the same
  order, as that deal's matches section; an unknown caller shows no section; a caller phone shared
  by two contacts shows none; Beta properties never appear (FR-INQ-20).
- **AC-2** With seeded inquiries received today, 2 hours ago and 40 days ago, one imported, and
  `contacted_at` set on some, the tiles show the counts and the median as computed by hand in the
  test; an inquiry past `new` with `contacted_at` NULL is not in the median; the target follows
  the rule threshold after it is changed to 30 (FR-INQ-18, FR-INQ-19).
- **AC-3** As the seeded broker with tasks today, tomorrow and in 5 days, the week strip shows dots
  on those days; selecting day +5 shows that task under its date and keeps Закъсняло; `?day=` in
  the past falls back to today (FR-TOD-06).
- **AC-4** The type tabs count and filter the cards: with 2 calls and 1 viewing on screen,
  Обаждания shows 2 and filters to them; Без следваща стъпка doesn't change (FR-TOD-07).
- **AC-5** "Най-важно сега" picks, in turn as each is removed: a `new` inquiry waiting over the
  threshold, the most overdue task, the next task today, then no card; ties follow rule 7
  (Vitest on `pickMostImportant`) (FR-TOD-08).
- **AC-6** As the Alpha manager, setting "Stale deal" to 3 days moves deals untouched for 4 days
  from At risk to Stale; switching "Deal without next step" off hides that section; setting
  "Unassigned inquiry" to 60 min hides an inquiry received 20 minutes ago; "Owner deactivated"
  can't be switched off (UI and `CHECK`) (FR-MGR-07).
- **AC-7** A broker can't read the settings page (redirect) and can't write `exception_rules`; a
  Beta manager can't read or write Alpha's rows (pgTAP) (FR-MGR-07).
- **AC-8** Tiles, chips, "Само моите" and the by-broker panel agree: with seed data, Всички equals
  the sum of the chips; "Само моите" as a manager who owns one stale deal shows 1; selecting a
  broker in the panel shows exactly their count (FR-MGR-04, FR-MGR-05, FR-MGR-06).
- **AC-9** Snoozing a stale deal until the day after tomorrow moves it to "Отложени" with my name,
  the date and the reason, adds 1 to the Отложени tile and removes 1 from Отворени; the deal still
  shows on its owner's Today under Без следваща стъпка; "Върни сега" brings it back; with the
  clock set past the date (pgTAP / service test with a fixed `now`) it is back by itself
  (FR-MGR-08).
- **AC-10** The snooze RPC refuses a broker, a Beta deal, a date more than 31 days ahead or in the
  past, a non-deal rule, and a rule currently set to critical; a second snooze on the same deal
  ends the first (pgTAP) (FR-MGR-08).
- **AC-11** BG and EN at 1280 and 390 px for the inquiry tiles and matches, the Today strip,
  card and tabs, the Exceptions tiles, chips, panel and snooze dialog, and the rules screen; they
  match the four PNGs; no hardcoded strings.
- **AC-12** Today, Inquiries and Exceptions load within the existing budget (FR-LST-08) on the
  2,000-deal scale seed; the inquiry panel's matches add at most one `match_properties` call per
  deal shown.

**FR rows (BRD):** FR-TOD-06 a 7-day strip shows each day's pending tasks and opens a day;
FR-TOD-07 task-type tabs with counts filter Today's tasks; FR-TOD-08 a "Най-важно сега" card
picks one item by a fixed order; FR-INQ-18 the inquiry desk shows new today, waiting over 1 hour
and conversion over 30 days; FR-INQ-19 the desk shows the median time to first reply against the
agency's target; FR-INQ-20 the inquiry panel shows matching properties for a known caller's open
buyer or tenant deal; FR-MGR-04 Exceptions shows critical, open, snoozed and oldest-item tiles;
FR-MGR-05 Exceptions filters by kind and by "Само моите"; FR-MGR-06 a by-broker panel counts and
filters open items per member; FR-MGR-07 owners and managers switch rules on or off and set their
threshold and severity; FR-MGR-08 a deal item can be snoozed until a date, stays visible to
managers and returns by itself.

## Testing strategy

- **pgTAP `110-work-views.sql`:** RLS on both tables (member reads rules, owner/manager writes,
  broker refused, Beta isolated, `anon` refused); the `CHECK`s (rule keys, ranges, severity,
  owner-deactivated always enabled, snooze window, reason length); `snooze_exception` role,
  agency, rule and critical checks, the 31-day limit, ending the open snooze; cascade on deal
  delete.
- **Vitest (pure):** `resolveRules` (missing rows → defaults, ranges), the exceptions view model
  (rules filter and order, tiles, chips, mine, by-broker, snoozed split with a fixed `now`),
  `pickMostImportant`, week-strip day bucketing across a DST change in Europe/Sofia, the
  inquiry KPI maths (median with odd and even counts, empty sets), the Zod schemas for the
  settings form and the snooze, the duration formatter.
- **Service suite (local stack):** `getDeskKpis` and `findCallerMatches` filter by agency and
  leave out imports; `listWeek` respects mine/agency; the exceptions service with saved rules and
  snoozes; the actions return `ActionResult`, use `toActionError` and `requireRole`.
- **E2E (Playwright):** as broker, pick tomorrow on the strip and the Обаждания tab; open an inquiry
  from a known buyer and see a match; as manager, set the stale threshold, snooze a deal, see it
  under Отложени and on the broker's Today, "Върни сега"; BG and EN, 1280 and 390 px.
- **Seed:** per agency, a buyer contact with a requirement whose phone is also on a `new`
  inquiry; inquiries with `contacted_at` spread over 30 days and one imported; tasks spread over
  the next 7 days of each type; one deal untouched for 10 days.

## Boundaries

- Always: the `supabase-patterns` checklist for the migration and both RPCs; write AD-069…071
  before the migration; filter by `agency_id` in code; `requireRole(ctx, CONFIG_ROLES)` in the
  settings and snooze actions; agency-local days from `agency-day.ts`; update
  `docs/domain-model.md` and the BRD in the migration commit.
- Ask first: a rule that doesn't exist yet; letting brokers see Exceptions; snoozing anything other
  than deal items; a snooze longer than 31 days; storing any KPI; adding the inquiry's own
  criteria (a requirement before conversion); changing the daily digest or Today's section windows.
- Never: write `audit_log` or `next_action_at` from app code; let a snooze change Today, the deal
  list, Smart Lists or the digest; count imported inquiries in the tiles; treat a NULL
  `contacted_at` as an instant reply; show another agency's matches.

## Out of scope

Route map, "Маршрут" buttons and the day timeline; inquiry parsing, routing rules and the
inquiry "Поети от мен" tabs; the Exceptions weekly chart, resolved-this-week and time-to-resolve
(`manager-insight`); new exception rules and "+ Ново правило"; per-rule recipients ("Отговорник и
мениджър") and exception notifications (`app-polish` notifications); Exceptions for brokers;
snoozing inquiries, tasks or owner-deactivated rows; history of rule changes beyond the last
change; past days on the week strip (completed work); adding a match as a candidate from the
inquiry panel; live refresh.

## Cut order if time runs short

Highest score is built first; cut from the bottom.

1. **Matching in the inquiry panel** (4.0): build first.
2. **Inquiry KPI tiles** (3.0).
3. **Today aids** (2.7): the type tabs and summary line, then the week strip, then the
   "Най-важно сега" card.
4. **Exceptions snooze** (2.0).
5. **Exceptions tiles, chips, "Само моите", by-broker panel** (1.7): cut the by-broker panel
   first, then the tiles.
6. **Rule settings** (1.7): if cut, the rules keep their defaults in `rules.ts` (15 min, 7 days)
   and the placeholder stays; `exception_rules` isn't created and snooze checks the default
   severities. Note: the
   15-minute default changes today's "any unassigned inquiry at once" even without the screen.

## Assumptions

- **A1** [ASSUMPTION — validate in pilot: brokers act on the "Най-важно сега" card instead of
  scrolling past it.] Validate: count completions and calls started from the card vs. its item's
  row, by broker, over two weeks.
- **A2** [ASSUMPTION — validate in pilot: a snooze with an end date, still visible to managers,
  doesn't hide neglect.] Validate: share of snoozed deals that still have no next action when the
  snooze ends; manager feedback in §6.
- **A3** Keeping a snooze until its date, even if the deal had a task in between, is simpler and
  rarely wrong. Validate: watch for "it came back late" in §6.
- **A4** A median over 30 days is the right "time to first reply" (an average is skewed by one
  weekend inquiry). Validate: founder reads it next to the per-broker figures in
  `manager-insight`.
- **A5** Matching from the caller's existing deal is useful enough before `lead-flow` parses
  criteria from the message. Validate: how often the section shows on `new` inquiries in the
  pilot.
- **A6** Fixed units per rule and five rules are enough for the pilot. Validate: requests for
  other rules in §6.

## Founder decisions (2026-11-29)

1. **Matching for new callers:** as written. Matches show only for a known contact's open deal
   (rule 2); no criteria on the inquiry before conversion. Parsed criteria come with `lead-flow`.
   (Rejected: quick criteria on the inquiry, about +3 days, would change Q1 and AD-059.)
2. **"Unassigned inquiry" defaults to 15 minutes.** Until now any unassigned `new` inquiry showed
   on Exceptions at once; an agency can set 0 to keep that.
3. **Median, not average,** for time to first reply, labelled "Медиана до първи отговор" (A4).
4. **"Най-важно сега": the most overdue task first** (Phase 2 review). Rule 7's tie order read
   two ways; the time decides, and a hot deal only breaks a tie on the same time, so a deal
   being hot never lifts a barely-late task above one late for days.

## Open questions (for the plan)

1. **Where the rules apply.** `ExceptionsRepository` builds every section in TypeScript; apply the
   thresholds in the queries where they narrow rows (inquiries by `received_at`, tasks by `due_at`)
   and the rest in the new service. Check the FR-LST-08 budget at 2,000 deals.
2. **Contact resolution cost.** Reuse the exact phone/email lookup of `duplicate-detection.ts`
   (no trigram) so the panel adds one indexed query.
3. **Week strip query.** One `tasks` query for 7 days or per-day counts in SQL: decide on the scale
   seed (a broker has at most a few hundred pending tasks).
