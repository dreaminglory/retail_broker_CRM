# Spec: BrokerCRM

> Last updated 2026-12-10. The product spec: what we build, in which order, and where it stands.
> Module specs: `spec/<module-id>.md`. Active plan: `tasks/plan.md` + `tasks/todo.md`.

## 1. Objective

A Bulgarian-first CRM for residential sales agencies (2–30 brokers): a full agency system
with follow-up discipline as its edge (AD-039). Personas and pilot scope:
`docs/research/business-description.md`.

- **Core loop:** inquiry arrives → contact matched or created → opportunity → broker assigned
  → next action scheduled → shown on Today → outcome recorded → next action or stage change →
  manager sees exceptions. Property side: property and mandate → portals → buyer requirement →
  matches → viewing → offer → won or lost.
- **North star:** share of active opportunities with a next action inside the follow-up window.
- **Success:** a paid pilot that meets the brief's *Pilot Success Criteria*.
- **Non-goals:** native apps, WhatsApp/Viber inbox, commission accounting, AI lead scoring,
  marketing automation, document generation and e-signatures, transaction management, AML,
  MLS-like marketplace, multi-country.

## 2. Pilot gate

The paid pilot starts when every row is Done. Recruiting can start once `properties` is in progress.

| Gate item | Module | Status |
|---|---|---|
| Core-loop defects fixed | `trustworthy-loop` | Done |
| Reminders and daily digest | `reminders` | Done |
| Light property record linked to opportunities | `properties` | Done |
| Buyer/tenant requirements | `requirements` | Done |
| Inquiry can create **or join** an opportunity | `conversion-join` | Done |
| Requirement ↔ property matching | `matching` | Done |
| Smart Lists | `smart-lists` | Done |
| Bright restyle | `ui-bright` | Done |
| Onboarding dry run with a real agency export | `go-live` | Deferred |

On 2026-11-27 the founder deferred `go-live` to build out the feature set first (§3). The pilot
waits for it.

## 3. Capability map

Build order, top to bottom. **In progress** = has `tasks/plan.md`. **Planned** = accepted,
waiting its turn. **Deferred** = on hold by founder decision. Day counts are classic developer-day
guesses made before a spec; the built modules took 1–3 calendar days each (46–94 checklist items).

On 2026-11-28 the founder deferred `gdpr` together with `go-live` and grouped the 17 planned
modules into 10, each about the size of
`properties` or `ui-bright`. Each row names the earlier modules it joins, and §4 points at the
grouped ids.

From 2026-11-27 the founder wants the feature set built out before `go-live`. `data-history` goes
first because it stops data loss (the `/feature-ideas` rule); the rest follow the §4 scores,
adjusted for dependencies. Once a pilot runs, §6 evidence re-ranks whatever is not yet built.

On 2026-11-30 the founder moved `property-deals` ahead of `app-polish`: it completes the core
loop, and `manager-insight`, `lead-flow` and `syndication` wait on it, while only `pwa` waits on
`app-polish`.

| Module | Scope | Depends on | Status |
|---|---|---|---|
| `trustworthy-loop` | International phones (AD-041), inquiry edit and reassign, pagers and contact picker at volume, import revert and i18n fixes, service tests in CI | — | Done |
| `reminders` | Daily digest and inquiry-assigned email via Resend, tested with Mailpit (AD-042) | `trustworthy-loop` | Done |
| `properties` | Light property record and parties, linked to opportunities (candidate / viewed / offered / rejected / selected). Starts with a data-model AD. Seed and E2E grow with it | `trustworthy-loop` | Done |
| `requirements` | Buyer requirement on an opportunity: budget, areas, types, rooms, m² | `trustworthy-loop` | Done |
| `phone-loop` | `tel:`/`viber://`/`wa.me`/`mailto:` links, post-call prompt (answered? → outcome + next action), `inquiries.contacted_at` | `trustworthy-loop` | Done |
| `conversion-join` | Join an existing opportunity when converting an inquiry; resend invitation | `trustworthy-loop` | Done |
| `matching` | Two-way requirement ↔ property matches with a score and an "already offered" state | `properties`, `requirements` | Done |
| `smart-lists` | Saved filters with counts, worked through one by one | `matching` | Done |
| `property-import` | Property CSV import on the existing pipeline (AD-034) | `properties` | Done |
| `ui-bright` | Restyle to Bright (`docs/design/`), visuals only. (1) Tokens and Sofia Sans in `globals.css`, the `ui/` primitives, the sidebar and shell. (2) The 12 PNG screens, laid out to match. (3) Pages without a PNG, built from the tokens and their nearest PNG. (4) Reports, follow-up rules, portals and the dashboard KPIs as "Скоро" placeholders: sample data, disabled controls, a banner. Light only (dark tokens defined, not switched on); phones adapt the desktop layout. No schema, rule or text changes; spot art later | `property-import` | Done |
| `data-history` | Who owns a record and who changed it. (1) Contact and contact-method edits, and inquiry caller, source, assignment and status changes, written to `audit_log` by trigger and shown on the timelines. (2) Read-only views with names instead of ids (`security_invoker`), the base for `manager-insight`. (3) Team cover: deactivating a broker asks who takes their open deals, inquiries and tasks; bulk actions on the deal and task lists (owner, stage, add task); owner/manager only. Was `data-history` + `team-cover` | `trustworthy-loop` | Done |
| `work-views` | Today: 7-day week strip, "Най-важно сега" card, task-type tabs with counts. Inquiries: KPI tiles (new today, time to first reply from `contacted_at`, waiting > 1 h, conversion), matching properties in the inquiry panel. Exceptions: KPI tiles, filter chips, "Само моите", by-broker panel, snooze with an end date, a rules settings screen (`settings-rules.png`) with thresholds and severity for the rules that exist. No route map. Was `today-plus` + `exceptions-plus` | `phone-loop`, `matching` | Done |
| `property-deals` | The property-side chain. Mandates on a listing (type, exclusivity, start and expiry, expiry reminder). Viewings (property, deal, attendees, time, status, buyer feedback and interest, a follow-up task when done, existing viewing tasks migrated, the "На оглед" broker state). Offers and counter-offers on a deal–property link with the deposit (капаро) step. New exception rules: exclusive expiring, deposit without contract. Was `mandates` + `viewings` + `offers`. Spec: `spec/property-deals.md` (approved 2026-11-30) | `properties`, `work-views` | Done |
| `app-polish` | Contacts: role tabs with counts, temperature from the contact's deals, summary line. Properties: grid view, reserved / closed / archived tabs, price-change chips from the audit, buyer counts from matching. Shell: global + Ново, "Последно отворени", agency profile screen (name, timezone, logo), lead-source reorder (FR-SRC-03), in-app notifications with a bell and preferences, dark mode toggle. Was `list-polish` + `shell-plus`. Spec: `spec/app-polish.md` (approved 2026-12-07; agency switcher moved to the backlog) | `ui-bright` | Done |
| `manager-insight` | Deal board by stage, drag to change stage, cards coloured by next-action state. Reports replacing the Скоро placeholders: Табло KPIs (no commission figures), inquiry sources, funnel, speed to first contact, per-broker activity, portfolio health (60+ days on market, no owner), the Exceptions weekly chart, a weekly owner email, a seller activity report. Was `kanban` + `reports`. Spec: `spec/manager-insight.md` (approved 2026-12-10; no commission figures or rankings, brokers see only their own figures) | `data-history`, `property-deals` | Done |
| `pwa` | Installable app, mobile search, then push | `app-polish` | Planned (~6 d) |
| `lead-flow` | Portal inquiry emails (homes.bg, imot.bg, alo.bg) and a website form → inquiries, parsed fields shown on the inquiry, parser fixtures per portal; then routing: round robin, on-duty broker, escalation, shared pool, broker status (Свободен / На оглед / Зает) and "Екипът днес" on Табло. Was `lead-intake` + `routing` | `property-deals` | Planned (~19 d) |
| `action-plans` | Reusable task sequences, paused when the client replies or the stage changes; message templates | `work-views` | Planned (~10 d) |
| `syndication` | Property photos (Supabase Storage) first, then publishing to alo.bg (AD-055), portal badges and sync, "portal price drift" and "no photos" rules | `property-deals` | Planned (~15 d) |
| `gdpr` | Legal basis, export, erasure (including the contact's `data-history` entries), retention purge; "contact without consent" exception rule. Deferred with `go-live` (founder, 2026-11-28): built right before it, since real client data arrives with the pilot | `data-history`, `work-views` | Deferred (~7 d) |
| `go-live` | Domain, Resend domain, hosting, crons, prod env; E2E and coverage gate in CI; founder review of `bg.json`; dry run. Also: batch the daily digest (one email per 600 ms times out past ~500 brokers; use Resend batch sends or one agency per call), Bulgarian and English auth email templates (FR-LOC-04), the missing service tests (FR-TST-03) | `gdpr` | Deferred |

**Founder decisions before `properties`:** decided 2026-11-03. Pricing is €15 per broker per
month (AD-054). Syndication starts with alo.bg; imot.bg and the other portals follow once prod is
live (AD-055).

## 4. Ideas backlog

Every idea scored by `/feature-ideas` on 2026-11-27, once each, highest priority first. Sources:
the Bright PNGs (what `ui-bright` left out, `spec/ui-bright.md`), the brief, BRD ⚠️ rows, the gap
analysis (`docs/research/crm-competitive-gap-analysis.md` §5, *#n*) and code checks. Score = loop +
pilot + broker + evidence (each 0–3; E0 = 0 … E3 = 3) ÷ days. **Goes to** names the map row that
holds it; "backlog" means not on the map yet: promote it by adding it to a row or a new one.

Left out as non-goals (§1): commission figures on Табло and "Комисиони и цели", AML, a
WhatsApp/Viber inbox, document generation. The `ui-bright` placeholder assumption lives in
`spec/ui-bright.md` (A1).

| Idea | Evidence | Score | Goes to |
|---|---|---|---|
| Matching properties in the inquiry panel | E1: `inquiries.png` | 2+1+2+1 = 6 ÷ 1.5 = 4.0 | `work-views` |
| Auth emails in the user's language (FR-LOC-04 ⚠️) | E2: BRD | 0+1+1+2 = 4 ÷ 1 = 4.0 | `go-live` (Supabase email templates) |
| Inquiry desk KPI tiles: new today, time to first reply, waiting > 1 h, conversion | E2: brief metric "uncontacted after one business day" | 2+1+1+2 = 6 ÷ 2 = 3.0 | `work-views` |
| Lead-source reorder (FR-SRC-03 ⚠️) | E2: BRD | 0+0+1+2 = 3 ÷ 1 = 3.0 | `app-polish` |
| Batch the daily digest | E1: code check, 600 ms per email in one cron run | 0+2+0+1 = 3 ÷ 1 = 3.0 | `go-live` |
| Broker leaves: reassign their deals, inquiries and tasks | E2: brief, "history disappears when a broker leaves"; *#14* | 3+2+1+2 = 8 ÷ 3 = 2.7 | `data-history` |
| Today planning aids: week strip, "Най-важно сега", task-type tabs | E1: `today.png` | 3+1+3+1 = 8 ÷ 3 = 2.7 | `work-views`. [ASSUMPTION — validate in pilot: brokers act on the "Най-важно сега" card instead of scrolling past it] |
| Contact-change history (name, phone, email edits) | E1: code check, only contact archiving is audited | 1+2+1+1 = 5 ÷ 2 = 2.5 | `data-history`, first on the map: data loss |
| Contacts: role tabs with counts, temperature, summary line | E1: `contacts.png` | 1+0+2+1 = 4 ÷ 2 = 2.0 | `app-polish` |
| Properties: reserved / closed / archived tabs, price-change chips, buyer counts | E1: `properties-list.png` | 1+0+2+1 = 4 ÷ 2 = 2.0 | `app-polish` |
| Global + Ново, "Последно отворени" | E1: every Bright PNG | 1+0+2+1 = 4 ÷ 2 = 2.0 | `app-polish` |
| Exceptions snooze | E1: `exceptions.png` | 2+0+1+1 = 4 ÷ 2 = 2.0 | `work-views`. [ASSUMPTION — validate in pilot: a snooze with an end date, still visible to managers, doesn't hide neglect] |
| `mandates` | E2: brief committed module; *#18* | 2+1+2+2 = 7 ÷ 4 = 1.8 | `property-deals` |
| Exceptions: KPI tiles, filter chips, "Само моите", by-broker panel | E1: `exceptions.png` | 2+1+1+1 = 5 ÷ 3 = 1.7 | `work-views` |
| Exception rules settings: thresholds and severity | E1: `settings-rules.png` | 2+1+1+1 = 5 ÷ 3 = 1.7 | `work-views` |
| Bulk actions: owner, stage, add task | E0: *#25* | 2+1+2+0 = 5 ÷ 3 = 1.7 | `data-history` |
| Agency profile screen: name, timezone, logo | E1: code check, set only in the database; *#15* | 0+2+0+1 = 3 ÷ 2 = 1.5 | `app-polish` |
| Properties grid view | E1: `properties-grid.png` | 0+0+2+1 = 3 ÷ 2 = 1.5 | `app-polish` |
| Missing service tests (FR-TST-03 ⚠️) | E2: BRD | 0+1+0+2 = 3 ÷ 2 = 1.5 | The module that next touches each service; the rest in `go-live` |
| `viewings` | E2: brief committed module; *#19* | 3+1+3+2 = 9 ÷ 7 = 1.3 | `property-deals` |
| `pwa` | E2: brief committed module; *#9* | 2+1+3+2 = 8 ÷ 6 = 1.3 | `pwa` |
| In-app notifications, bell and preferences | E1: every Bright PNG, settings "Известия" | 2+0+2+1 = 5 ÷ 4 = 1.3 | `app-polish` |
| Contacts "Изпрати всички" (send all matches) | E1: `contacts.png` | 2+0+2+1 = 5 ÷ 4 = 1.3 | backlog: needs a decision on the channel; links in a Viber or email message need a public property page |
| `routing`, with broker status and "Екипът днес" | E2: brief committed module; *#5*, *#17*; `dashboard.png` | 3+1+2+2 = 8 ÷ 7 = 1.1 | `lead-flow` |
| `offers`, with the deposit step | E2: brief committed module; *#20* | 2+1+2+2 = 7 ÷ 7 = 1.0 | `property-deals` |
| Kanban board | E0: *#10* | 2+1+2+0 = 5 ÷ 5 = 1.0 | `manager-insight` |
| Dark mode toggle | E1: Bright PNGs; dark tokens already defined | 0+0+1+1 = 2 ÷ 2 = 1.0 | `app-polish` |
| Agency switcher | E1: Bright PNGs; memberships already allow a user in several agencies | 0+0+1+1 = 2 ÷ 2 = 1.0 | backlog (founder, 2026-12-07): the app holds one agency per user (`getAuthContext`, `current_agency_id()`); a switcher needs a "current agency" behind every RLS policy, its own module |
| Readable views (names instead of ids) | E1: founder request | 0+0+0+1 = 1 ÷ 1 = 1.0 | `data-history` |
| Usage telemetry for the pilot | E0: *#33* | 0+2+0+0 = 2 ÷ 2 = 1.0 | backlog |
| `reports`: Табло KPIs, sources, funnel, speed to lead, per broker, portfolio health, weekly chart, owner email, seller report | E2: brief committed module; *#12*, *#21*, *#23* | 2+2+1+2 = 7 ÷ 8 = 0.9 | `manager-insight` |
| `lead-intake`, with parsed inquiry fields | E2: brief committed module; *#3*, *#4* | 3+2+3+2 = 10 ÷ 12 = 0.8 | `lead-flow` |
| `action-plans`, with message templates | E2: brief committed module; *#16*; settings "Шаблони за съобщения" | 3+0+2+2 = 7 ÷ 10 = 0.7 | `action-plans` |
| Calendar sync (Google, Outlook) | E2: brief candidate; *#26* | 1+0+2+2 = 5 ÷ 7 = 0.7 | backlog |
| Spot illustrations for empty states and property cards | E1: Bright design system | 0+0+1+1 = 2 ÷ 3 = 0.7 | backlog: needs the art exported as SVG |
| Stage entry rules (required fields on entering a stage) | E0: *#11*; the lost reason is already stored | 1+0+1+0 = 2 ÷ 3 = 0.7 | backlog |
| Broker targets (without commission) | E1: settings "Комисиони и цели" | 0+0+1+1 = 2 ÷ 3 = 0.7 | backlog |
| `gdpr` | E2: brief committed module; *#8* | 0+2+0+2 = 4 ÷ 7 = 0.6 | `gdpr`, deferred with `go-live` and built right before it |
| API and webhooks | E2: brief candidate | 1+0+0+2 = 3 ÷ 5 = 0.6 | backlog |
| Billing in the app (Абонамент и фактури) | E1: settings PNG | 0+2+0+1 = 3 ÷ 5 = 0.6 | backlog: manual invoicing is enough for a pilot |
| `syndication`, with property photos | E2: brief committed module; AD-055 | 2+1+3+2 = 8 ÷ 15 = 0.5 | `syndication` |
| Map view and the Today route map | E1: `properties-list.png`, `today.png` | 1+0+2+1 = 4 ÷ 8 = 0.5 | backlog: needs geocoding and a map provider; properties have no coordinates |
| Tags and custom fields | E0: *#31* | 1+0+2+0 = 3 ÷ 7 = 0.4 | backlog |
| VoIP telephony with call recording | E0: *#28* | 1+0+2+0 = 3 ÷ 7 = 0.4 | backlog |
| Two-way email sync | E2: brief candidate; *#27* | 1+0+2+2 = 5 ÷ 15 = 0.3 | backlog |
| Map-drawn search zones on requirements | E0: *#29* | 1+0+1+0 = 2 ÷ 7 = 0.3 | backlog |
| Assisted migration from named Bulgarian tools | E0: *#22* | 0+2+0+0 = 2 ÷ 7 = 0.3 | backlog; the CSV imports cover Excel today |
| Multi-touch source attribution | E2: brief candidate | 0+0+0+2 = 2 ÷ 7 = 0.3 | backlog |

## 5. Current state

**Built:** tenancy, roles, invitations, team; contacts with duplicate warning and merge;
manual inquiries and conversion; opportunities with custom stages, participants, close and
reopen; tasks with the next-action trigger, Today (Mine/Agency) and Exceptions; notes,
timeline and audit triggers; ⌘K search (desktop); CSV import with revert; BG/EN, agency
timezone, EUR; local QA stack and E2E smoke; international and landline phones; inquiry edit
and reassign; pagers and agency-wide contact pickers; atomic conversion and merge (AD-050); CI
runs typecheck, lint, Vitest, pgTAP and the service integration suites; daily digest with
agency counts and an opt-out, and assignment emails (Mailpit locally; Resend and the crons are
switched on in `go-live`); properties with EKATTE settlements and agency areas, sale and rent
listings, parties, candidate and subject links on opportunities, viewing tasks that mark a
property viewed, a property timeline with notes, and ⌘K property search (AD-056, AD-057);
buyer and tenant requirements on opportunities (budget, settlements and areas, types, size, floor,
construction, financing, wishes, must-haves), audited one entry per save, read-only on closed
deals, with a summary line on the opportunity, the list and the contact (AD-059); Call, Viber,
WhatsApp and Email links on every phone and email shown (inquiry card, contact page, a deal's
contacts, Today's call tasks), a "Did you reach them?" prompt on return that logs the call and
its next action or retry in one save, "Log call" by hand, and the inquiry's first contact time
(AD-065); viewings with attendees, feedback, interest and a follow-up task, driven by their task;
offers and counter-offers with the deposit and preliminary contract step; mandates on listings
with an expiry reminder; the "Expiring exclusive mandate" and "Deposit without contract" rules,
two built-in lists, and the "На оглед" chip (AD-073…075).

**Known gaps:** five services have no tests yet
(FR-TST-03). BRD rows marked ⚠️ say where each is handled.

**Production:** Supabase `emflwmivjachbnaqumnn` (eu-west-2); migration history equals the repo
(AD-040), changes go through migrations only. `main` now holds migrations through
`20261103000006` (`20261105000003` once `requirements` merges): confirm and apply them with `/ship` before deploying this code, which calls the
AD-050 RPCs. Leaked-password protection is still off
(founder). No app hosting yet.

**Go-live prerequisites (founder):** a domain verified in Resend, hosting that allows two daily
crons (or the pg_cron fallback, AD-042), production env vars.

**Open decisions:** none. `property-import` is Done (2026-11-09, `spec/property-import.md`, plan in
`docs/archive/property-import-plan.md`); its migrations run through `20261109000007`. `phone-loop` is
Done (2026-11-19, `spec/phone-loop.md`, plan in `docs/archive/phone-loop-plan.md`); its migrations
run through `20261119000002`. `ui-bright` is Done (2026-11-27, `spec/ui-bright.md`, plan in
`docs/archive/ui-bright-plan.md`); no migrations. `go-live` is deferred (founder, 2026-11-27).
`data-history` is Done (2026-11-28, `spec/data-history.md`, plan in
`docs/archive/data-history-plan.md`); its migrations run through `20261128000012`.
`work-views` is Done (2026-11-30, `spec/work-views.md`, plan in `docs/archive/work-views-plan.md`);
its migrations are `20261129000004` to `20261129000006`. The `/review` of Phases 1–2 and the
founder look before Phase 2 are not ticked in its checklist; Phases 3–4 and 5–6 were reviewed.
`property-deals` is Done (2026-12-01, `spec/property-deals.md`, plan in
`docs/archive/property-deals-plan.md`, scale check there); its migrations are `20261130000001`
to `20261201000003`. Each phase was reviewed and the founder checked the UI; the `/review` of the
whole branch was not run (founder's call). It is merged to `main` (PR #21). `app-polish` is Done (`spec/app-polish.md`, plan in
`docs/archive/app-polish-plan.md`), merged to `main` (PR #22, 2026-12-08); its migrations run
through `20261208000009` and are not in prod yet (`/ship` deferred). `manager-insight` is Done (`spec/manager-insight.md`, plan and scale check in
`docs/archive/manager-insight-plan.md`), on `feat/manager-insight` with a PR to `main`; its migrations
are `20261211000001` to `20261211000008` and are not in prod yet. The `/review` of the whole branch
was run and its fixes committed; the founder closed it on 2026-12-10 without a separate look at
Табло, and the seller report's A4 print preview was not checked (no print dialog in the agent's
browser).

## 6. Pilot evidence

The strongest input for `/feature-ideas` (E3). One line per observation: what happened, not the fix.

| Date | Agency | Role | Observation | Loop step | How often | Severity |
|---|---|---|---|---|---|---|

## 7. Risks

- The property data model is the biggest design risk: a mistake costs every later module.
- Portal access (imot.bg pricing, OLX lead API) is unknown.
- Prod drifts again if anything bypasses migrations (AD-040).
- No pilot evidence yet: re-rank the Later modules once §6 has entries.
