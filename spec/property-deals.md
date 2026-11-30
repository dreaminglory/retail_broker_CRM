# Spec: property-deals

> **Status:** Approved scope (founder, 2026-11-30), with the four founder questions decided as
> recommended (see "Founder decisions"). Built before `app-polish` (founder, 2026-11-30): it completes the core loop and `manager-insight`, `lead-flow` and `syndication`
> depend on it. Joins the former `mandates`, `viewings` and `offers` (map regrouped 2026-11-28).
> Decisions to write before the first migration: AD-073 (viewings are records with one task),
> AD-074 (offers and the deposit step), AD-075 (mandates on listings). Requirements: new
> FR-VIE-01…05, FR-OFF-01…06, FR-MAN-01…04, FR-MGR-09…10.
> **Evidence:** the brief's committed modules "mandates (listings with exclusivity and expiry)",
> "viewings with feedback", "offers and negotiation records" and its data-model direction
> ("Task, Viewing and Offer keep their own tables"; viewings and offers "involve several
> participants and keep their own outcomes and history") (E2); gap analysis *#18*, *#19*, *#20*;
> Bright screens `deal.png` (deal path Запитване → Огледи → Оферта → Капаро → Сделка, viewing
> feedback in the history), `property-detail.png` ("ексклузивен до 20 фев", "Оферта € 228 000"
> chips), `dialog-schedule-viewing.png` (E1). §4 scores: `mandates` **1.8**, `viewings` **1.3**,
> `offers` **1.0**. Assumptions A1–A6 are unvalidated.

## Objective

The core loop's property side stops at "the link says `viewed`". After that the CRM knows nothing:

**A viewing is a task with a property.** There is no record of who came, what the buyer said or
how interested they were, so a broker can't answer "how did the viewing go?" a week later, and a
manager can't count viewings per property. The task's outcome text is all that's left.

**Offers live in notes.** "Offered €228,000, owner wants €232,000" is typed into a note or not
written at all. Nobody can see which offers wait for an answer, the counter-offer chain, or when
the deposit (капаро) was paid and whether the preliminary contract followed.

**Mandates aren't recorded.** An exclusive contract that expires on 20 February is in a paper
folder; the listing loses exclusivity silently and nobody calls the owner to renew.

This module:

1. **Viewings**: a viewing record (deal, property, time, attendees, status) scheduled with one
   task, completed with buyer feedback and an interest level, followed by a follow-up task;
   existing viewing tasks are migrated into records.
2. **Offers**: offers and counter-offers on a buyer or tenant deal's property link, accepted,
   rejected or withdrawn, with the deposit and preliminary-contract step on an accepted sale offer.
3. **Mandates**: the agency's contract on a listing (exclusive or not, start, expiry), with an
   expiry reminder to the responsible broker.
4. **Two exception rules**: exclusive mandate expiring, deposit without a preliminary contract;
   two built-in Smart Lists: viewings without feedback, offers waiting for an answer.

**Users:** brokers (schedule and complete viewings on the phone at 390 px, record offers, record
mandates); owners and managers (the new exception rules, the lists).

**Not in this module:** commission (amount or percent, on the mandate or the deal: non-goal,
§1); documents and scans of contracts (needs Storage, `syndication`); the manual broker status
Свободен / Зает and "Екипът днес" (`lead-flow`); reports on viewings and offers (`manager-insight`);
the deal board; calendar sync; a public property page or sending viewings to the client.

## Data model

```
opportunity_properties (candidate link) ──< offers ──< offers (counter, parent_id)
           │                                   └── listing_id ──> listings
           └──< viewings ──< viewing_attendees >── contacts | members
                   └── task_id ──> tasks (one pending/finished viewing task)
listings ──< mandates
tasks.mandate_id ──> mandates   (the expiry reminder)
```

All new tables carry `agency_id` with composite `(agency_id, x_id)` foreign keys (AD-057), RLS
`ENABLE` + `FORCE`, an entry in `010-rls-catalog.sql`, and audit triggers (`audit_log.entity_type`
gains `viewing`, `offer`, `mandate`).

### Viewings (AD-073)

- **`viewings`**: `opportunity_id` and `property_id` (the deal's candidate link must exist, or is
  created as `candidate` when the viewing is scheduled; buyer and tenant deals only, L10),
  `scheduled_at`, `duration_minutes` (default 45, 15–240), `assigned_to` (an active member, the
  broker who shows it), `status` `scheduled | done | cancelled | no_show`, `feedback` (text,
  0–2,000), `interest` `high | medium | low | none` (required when `done`), `completed_at`,
  `cancel_reason`, `task_id` (unique, the viewing's task).
- **`viewing_attendees`**: `viewing_id`, `contact_id` or `user_id` (exactly one), `role`
  `client | owner | co_broker | other`. Defaults on scheduling: the deal's primary contact as
  `client`. One row per contact or user per viewing.
- **One task per viewing.** Scheduling creates the viewing and a `viewing` task (same deal,
  property, assignee, `due_at = scheduled_at`) in one RPC, so Today, `next_action_at` (O3) and the
  digest keep working unchanged. Rescheduling or reassigning either side moves the other
  (trigger). Completing the task requires the viewing's feedback form; cancelling the task
  cancels the viewing.
- **L13 moves to the viewing:** a viewing becoming `done` sets the link `candidate → viewed`
  (never backwards). `no_show` and `cancelled` don't move it. The task trigger
  `mark_property_viewed` is retired for tasks that have a viewing.
- **Migration of existing data:** every `viewing` task with an opportunity and a property gets a
  viewing record: `pending → scheduled`, `completed → done` with the task outcome as `feedback`
  and `interest` NULL (allowed only for migrated rows, `migrated = true`), `cancelled →
  cancelled`. A `viewing` task without a property stays a plain task. From now on the UI creates
  viewing tasks only through a viewing (L16 tightened in the UI, not by `CHECK`).

### Offers and deposit (AD-074)

- **`offers`**: on a candidate link (`opportunity_id`, `property_id`), `listing_id` (the
  property's open listing whose `offer_type` fits the deal: buyer → sale, tenant → rent; must be
  open when the offer is made), `side` `client | owner` (who makes it: the deal's client offers,
  the owner counters), `amount` (> 0, EUR; for rent the monthly rent), `valid_until` (optional
  date), `conditions` (text 0–1,000), `status` `pending | accepted | rejected | withdrawn |
  countered`, `parent_id` (the offer this one counters), `decided_at`.
- **One open offer per link** (partial unique on `pending`). A counter-offer is a new row with
  `parent_id`; making it sets the parent `countered` in the same RPC. Sides alternate.
- **Accepting** an offer (either side's) sets the link `selected` (refused when the deal already
  has another `selected` link, L7) and keeps `accepted` final. Rejecting or withdrawing ends the
  chain; a new offer on the same link starts a new chain. An expired `valid_until` is shown as
  "Изтекла", computed on read, not a status.
- **The first offer on a link** moves it `candidate | viewed → offered` (never backwards).
- **Deposit step (sale only):** on an accepted sale offer, `deposit_amount` (> 0),
  `deposit_paid_on` (date), `preliminary_contract_on` (date, the предварителен договор), each set
  once and correctable by owner/manager. Recording the deposit sets the listing `reserved` (if
  `active`). Closing the deal as won stays a separate action (known gap #1 unchanged).

### Mandates (AD-075)

- **`mandates`**: on a listing (`listing_id`, so sale and rent have their own), `kind`
  `exclusive | non_exclusive`, `starts_on`, `expires_on` (optional; required for `exclusive`,
  after `starts_on`), `signed_with` (a contact that is an open party of the property),
  `notes` (0–500), `ended_on` (set when ended early or replaced).
- **One open mandate per listing** (partial unique where `ended_on` is null). Renewal ends the
  current one and adds a new row, so the history stays. Closing or withdrawing the listing ends
  its open mandate (trigger).
- **Expiry reminder:** saving a mandate with `expires_on` creates one `follow_up` task
  "Подновяване на договор #1042" for the property's responsible broker, due 14 days before expiry
  at 10:00 agency time (or tomorrow if that is past), with `tasks.mandate_id`; changing the date
  moves the pending reminder, ending the mandate cancels it. On the property's open subject deal
  when there is one, so it counts for that deal's next action.
- The property header shows the open mandate ("ексклузивен до 20 фев"), as in `property-detail.png`.

### Exception rules and lists

- `exception_rules.rule_key` gains `mandate_expiring` (exclusive mandates expiring within N days,
  default 14, 1–60, attention) and `deposit_no_contract` (deposit paid N days ago with no
  preliminary contract date, default 7, 1–60, critical). Both added to `RULE_DEFINITIONS` and the
  rules screen; not snoozable (deal items only, X2).
- Built-in Smart Lists (code, AD-062): **Огледи без обратна връзка** (viewings `scheduled` whose
  time plus duration has passed) and **Оферти чакащи отговор** (`pending` offers, oldest first).

## Business rules

1. Any member schedules, completes and cancels viewings, and records offers and mandates on the
   agency's properties (like links, T2). Hard delete of a viewing, offer or mandate is owner/manager
   only; a `done` viewing and a decided offer are never deleted by members.
2. A viewing needs an active property with an open listing fitting the deal type; an archived
   property gets none (L12 extended).
3. Completing a viewing: status `done` or `no_show`; `done` requires `interest`, feedback is
   optional. The dialog then proposes a follow-up task ("Обратна връзка след оглед", next agency
   day 10:00) through the existing `completeWithNext` (soft, AD-014).
4. A viewing in the past still `scheduled` is "без обратна връзка" (the Smart List); nothing
   changes it automatically.
5. Offers are only on candidate links of buyer and tenant deals; the seller or landlord deal and
   the property page show them read-only through the property.
6. Offer status moves only `pending → accepted | rejected | withdrawn | countered`; decided offers
   are read-only (trigger), except the deposit fields of an accepted sale offer.
7. Every viewing, offer and mandate change is one timeline entry on the deal and the property
   (audit triggers, A1), with the amount and the feedback quote in the entry.
8. A mandate's `signed_with` is an open party of the property; ending that party doesn't end the
   mandate.
9. "На оглед": a member is shown "На оглед до 11:30" on their sidebar chip while one of their
   viewings is `scheduled` and now is within its time and duration (computed on read). Manual
   statuses come with `lead-flow`.

## Screens

- **Schedule viewing dialog** (`dialog-schedule-viewing.png`), from the property page, the deal's
  Имоти tab and a match row: deal, property, date and time, duration, broker, attendees.
- **Complete viewing dialog**: done / no-show, interest chips, feedback, then the follow-up task.
  Also reached from the viewing task on Today and from the post-call flow's task list.
- **Deal page**: the Имоти tab shows per link its viewings (date, interest, feedback) and the offer
  chain with actions (counter, accept, reject, withdraw, record deposit); "Оглеждани имоти" side
  panel chips show `Оферта € 228 000` / `Оглед 20 ное` as in `deal.png`.
- **Property page**: the header's mandate chip; a Договор section (add, renew, end); the
  Купувачи tab's chips show the latest offer or viewing per buyer; offers and viewings in the
  history.
- **Today**: viewing tasks open the complete-viewing dialog; the "На оглед" chip.
- **Settings → Rules**: the two new rules. **Lists**: the two built-in lists.

## Success criteria

- **AC-1** A broker schedules a viewing of #1042 for the seeded buyer deal tomorrow 11:00 with the
  buyer and the owner attending; one viewing and one `viewing` task exist, the deal's next action
  is tomorrow 11:00, and the task shows on the broker's Today (FR-VIE-01).
- **AC-2** Moving the task to 14:00 moves the viewing; cancelling the viewing cancels the task;
  a viewing on a seller deal or an archived property is refused with a translated message
  (FR-VIE-01).
- **AC-3** Completing it as `done`, interest high, "Харесва му, иска паркомясто" sets the link
  `viewed`, shows the quote on the deal and property timelines and offers a follow-up task for the
  next day 10:00; `no_show` leaves the link `candidate` (FR-VIE-02, FR-VIE-03).
- **AC-4** After the migration every seeded viewing task with a property has exactly one viewing
  with the mapped status; a viewing task without a property is unchanged; L13 still holds
  (pgTAP) (FR-VIE-04).
- **AC-5** The buyer offers €228,000 on #1042 (listing €235,000): the link becomes `offered`; the
  owner counters €232,000: the first is `countered`, the second `pending`; a second pending offer on
  the link is refused; accepting sets the link `selected`, and accepting on a deal that already has
  another `selected` link is refused (FR-OFF-01…03).
- **AC-6** Recording a €5,000 deposit on the accepted offer sets the listing `reserved`; with the
  clock 8 days later and no preliminary contract, the deal shows under "Капаро без договор" on
  Exceptions as critical; setting the contract date clears it (FR-OFF-04, FR-MGR-10).
- **AC-7** An exclusive mandate on #1042's sale listing from 1 Sep to 20 Feb shows "ексклузивен до
  20 фев" on the property; a reminder task for the responsible broker is due 6 Feb 10:00; moving
  the expiry to 31 Mar moves the task; closing the listing ends the mandate and cancels the
  reminder (FR-MAN-01…03).
- **AC-8** With the exclusive mandate expiring in 10 days, Exceptions shows it under "Изтичащ
  ексклузивен договор"; switching the rule off hides it; a non-exclusive mandate never shows
  (FR-MGR-09).
- **AC-9** "Огледи без обратна връзка" lists a viewing whose time has passed and not the one
  tomorrow; "Оферти чакащи отговор" lists pending offers oldest first (FR-VIE-05, FR-OFF-06).
- **AC-10** A Beta broker reads and writes none of Alpha's viewings, attendees, offers or
  mandates; a broker can't delete them, a manager can; decided offers are read-only; `anon` sees
  nothing (pgTAP).
- **AC-11** The "На оглед до 11:30" chip shows during the viewing only (Vitest with a fixed `now`).
- **AC-12** BG and EN at 1280 and 390 px for every new dialog and section; they match the PNGs; no
  hardcoded strings.

**FR rows (BRD):** FR-VIE-01 a viewing of a deal's property is scheduled with attendees and one
task; FR-VIE-02 a viewing is completed with interest and feedback, or marked no-show; FR-VIE-03 a
done viewing marks the link viewed and proposes a follow-up task; FR-VIE-04 viewing tasks from
before the module are viewing records; FR-VIE-05 viewings without feedback are listed; FR-OFF-01
offers and counter-offers on a buyer or tenant deal's property, one open at a time; FR-OFF-02 the
first offer marks the link offered; FR-OFF-03 an accepted offer selects the property; FR-OFF-04 a
sale offer records the deposit and the preliminary contract, and the deposit reserves the
listing; FR-OFF-05 offers show on the deal, the seller's deal and the property; FR-OFF-06 offers
waiting for an answer are listed; FR-MAN-01 a listing has an exclusive or non-exclusive mandate
with start and expiry; FR-MAN-02 renewing keeps the mandate history; FR-MAN-03 the responsible
broker gets an expiry reminder task; FR-MAN-04 the property shows its open mandate; FR-MGR-09
Exceptions shows exclusive mandates expiring soon; FR-MGR-10 Exceptions shows deposits without a
preliminary contract.

## Testing strategy

- **pgTAP** (new `111-viewings.sql`, `112-offers.sql`, `113-mandates.sql`): RLS on every table
  (member read/write in agency, owner/manager delete, Beta isolated, `anon` refused) and the
  catalog; `CHECK`s and partial uniques (one open offer per link, one open mandate per listing,
  exclusive needs expiry, attendee has exactly one of contact or user); the schedule and offer RPCs
  (agency, deal type, archived property, open listing, counter alternates sides, accept vs an
  existing `selected`); the viewing↔task sync triggers; L13 on viewings; deposit → `reserved`;
  listing close → mandate ended → reminder cancelled; the data migration of viewing tasks; the
  audit triggers.
- **Vitest (pure):** Zod schemas (viewing, completion, offer, deposit, mandate), the reminder due
  date in Europe/Sofia across the DST change, offer chain view model (latest offer, expired
  label), "На оглед" window, the two new rules in `resolveRules` and the exceptions view, timeline
  mapping of the new entry kinds.
- **Service suite (local stack):** `ViewingService`, `OfferService`, `MandateService` filter by
  agency, the actions return `ActionResult` with `toActionError`; the built-in lists' counts.
- **E2E (Playwright):** extend the core loop: schedule a viewing from the property page, complete
  it with feedback, make an offer, counter, accept, record the deposit; add an exclusive mandate
  and see the chip. BG and EN, 1280 and 390 px.
- **Seed:** per agency, viewings in each status (one in the past still `scheduled`), an offer chain
  with a counter, one accepted sale offer with a deposit and no contract, an exclusive mandate
  expiring in 10 days and a non-exclusive one.

## Boundaries

- Always: write AD-073…075 before the first migration; the `supabase-patterns` checklist for
  every table, trigger and RPC; status lists as `CHECK` + Zod + TS + both message files; filter by
  `agency_id` in code; agency-local dates from `agency-day.ts`; update `docs/domain-model.md`
  (§2.7 or a new "Property deals" area, §3 lifecycles for viewing, offer and mandate, §5
  invariants, §7 glossary: оглед, оферта, насрещна оферта, капаро, предварителен договор,
  ексклузивен договор) and the BRD in the migration commits.
- Ask first: any commission field; letting an offer exist without a link; auto-closing a deal as
  won from the deposit or contract; changing stages automatically; more than one property per
  viewing; changing the daily digest; reminder lead time other than 14 days.
- Never: write `audit_log` or `next_action_at` from app code; a viewing without its task; edit a
  decided offer's amount; store an "expired" offer status; delete migrated viewing tasks.

## Out of scope

Commission; contract documents and photos; e-signatures; the manual broker status and "Екипът
днес" (`lead-flow`); viewing and offer reports (`manager-insight`); a deal board; calendar
invitations to clients; several properties in one viewing (a "tour"); offers between agencies;
the transaction after the preliminary contract (notary deed, final payment).

## Cut order if time runs short

Built in this order; cut from the bottom.

1. **Viewings** with feedback, the migration and the follow-up task (core loop).
2. **Offers** and counter-offers.
3. **Deposit step** and the `deposit_no_contract` rule.
4. **Mandates** with the reminder task, then the `mandate_expiring` rule.
5. **The two built-in Smart Lists.**
6. **"На оглед" chip.**

## Assumptions

- **A1** One property per viewing is still enough (properties A2). Validate: brokers scheduling
  several viewings at the same time for one deal.
- **A2** Four interest levels are enough to judge a viewing. Validate: feedback text read in the
  pilot; whether managers ask for a score.
- **A3** A deposit step only on sales fits Bulgarian rentals (a rent deposit is paid at signing).
  Validate: ask the pilot agency.
- **A4** A reminder task 14 days before expiry is early enough to renew. Validate: renewals in the
  pilot.
- **A5** Accepting an offer should select the property but not move the stage or close the deal.
  Validate: deals left `active` after a deposit.
- **A6** Brokers will record offers they would otherwise only phone through. Validate: offers per
  done viewing in the pilot.

## Founder decisions (2026-11-30)

1. **A viewing is its own record with one task** (AD-073). Managers and sellers need viewings
   counted per property and broker, with attendees and interest (the `manager-insight` seller
   activity and per-broker reports), which a task's free-text outcome can't give. The task keeps
   Today, the next action and the digest unchanged. (Rejected: viewing fields on `tasks`.)
2. **A mandate sits on the listing** (AD-075). Agencies sign one contract per listing; the rare
   owner who sells and rents at once gets two mandate rows. Closing or withdrawing a listing ends
   its contract. (Rejected: one mandate on the property covering sale and rent.)
3. **Deposit and preliminary-contract dates are fields on the accepted offer** (AD-074). The
   deposit is one payment. (Rejected: a deposit table; partial or refunded deposits are out of
   scope.)
4. **The `mandate_expiring` rule covers exclusive mandates only.** A non-exclusive owner lists with
   several agencies, so its expiry isn't a manager concern; it still gets the broker's reminder
   task (FR-MAN-03).

## Open questions (for the plan)

1. **Viewing↔task sync.** One trigger each way, guarded against recursion, or the RPCs only and
   a `CHECK` that a viewing's task matches it: decide in the plan with the `supabase-patterns`
   checklist.
2. **Retiring `mark_property_viewed` for tasks.** Keep it for viewing tasks without a viewing
   (the legacy ones without a property never had a link to move) or drop it after the data
   migration.
