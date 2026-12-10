-- spec: manager-insight "Табло" items 13–14 (AD-083). report_portfolio_health and
-- report_workload_today: hand counts on a fixture, broker scope, Beta isolated, anon refused.
BEGIN;
SELECT plan(14);

-- Ids: 123 + kind + n.
--   users     ...123000000001 owner A, ...02 broker 1 A, ...03 broker 2 A, ...04 deactivated A,
--             ...05 owner B
--   agencies  ...12310000000a / b
--   props     ...1234000000NN
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-123000000001', 'owner@hw1.example'),
  ('00000000-0000-0000-0000-123000000002', 'broker1@hw1.example'),
  ('00000000-0000-0000-0000-123000000003', 'broker2@hw1.example'),
  ('00000000-0000-0000-0000-123000000004', 'leaver@hw1.example'),
  ('00000000-0000-0000-0000-123000000005', 'owner@hw2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-12310000000a', 'Health 1', 'health-1'),
  ('00000000-0000-0000-0000-12310000000b', 'Health 2', 'health-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-12310000000a', '00000000-0000-0000-0000-123000000001', 'owner', 'active'),
  ('00000000-0000-0000-0000-12310000000a', '00000000-0000-0000-0000-123000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-12310000000a', '00000000-0000-0000-0000-123000000003', 'broker', 'active'),
  ('00000000-0000-0000-0000-12310000000a', '00000000-0000-0000-0000-123000000004', 'broker', 'deactivated'),
  ('00000000-0000-0000-0000-12310000000b', '00000000-0000-0000-0000-123000000005', 'owner', 'active');

SELECT seed_agency_defaults('00000000-0000-0000-0000-12310000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-12310000000b');

SET LOCAL session_replication_role = replica;

-- Properties, against the day 2026-11-30 (Sofia):
--   p1 B1 active, sale listing active 70 days        → 60+
--   p2 B1 active, sale listing active 59 days        → not yet
--   p3 B2 active, sale and rent listings active 61 d → 60+, once
--   p4 B1 active, listing withdrawn 100 days         → no
--   p5 B1 archived, listing active 100 days          → no (archived)
--   p6 no owner, active, no listing                  → Без отговорник
--   p7 the deactivated member's, active              → Без отговорник
--   p8 no owner, archived                            → no
INSERT INTO properties (id, agency_id, code, type, settlement_id, status, assigned_to)
SELECT p.id::uuid, '00000000-0000-0000-0000-12310000000a', p.code, 'garage',
       (SELECT id FROM settlements WHERE ekatte = '68134'), p.status, p.broker::uuid
FROM (VALUES
  ('00000000-0000-0000-0000-123400000001', 1, 'active',   '00000000-0000-0000-0000-123000000002'),
  ('00000000-0000-0000-0000-123400000002', 2, 'active',   '00000000-0000-0000-0000-123000000002'),
  ('00000000-0000-0000-0000-123400000003', 3, 'active',   '00000000-0000-0000-0000-123000000003'),
  ('00000000-0000-0000-0000-123400000004', 4, 'active',   '00000000-0000-0000-0000-123000000002'),
  ('00000000-0000-0000-0000-123400000005', 5, 'archived', '00000000-0000-0000-0000-123000000002'),
  ('00000000-0000-0000-0000-123400000006', 6, 'active',   NULL),
  ('00000000-0000-0000-0000-123400000007', 7, 'active',   '00000000-0000-0000-0000-123000000004'),
  ('00000000-0000-0000-0000-123400000008', 8, 'archived', NULL)
) AS p(id, code, status, broker);

INSERT INTO listings (agency_id, property_id, offer_type, price, status, listed_at)
SELECT '00000000-0000-0000-0000-12310000000a', l.prop::uuid, l.offer, 1000, l.status,
       (('2026-11-30'::date - l.days)::timestamp + interval '12 hours') AT TIME ZONE 'Europe/Sofia'
FROM (VALUES
  ('00000000-0000-0000-0000-123400000001', 'sale', 'active',     70),
  ('00000000-0000-0000-0000-123400000002', 'sale', 'active',     59),
  ('00000000-0000-0000-0000-123400000003', 'sale', 'active',     61),
  ('00000000-0000-0000-0000-123400000003', 'rent', 'active',     61),
  ('00000000-0000-0000-0000-123400000004', 'sale', 'withdrawn', 100),
  ('00000000-0000-0000-0000-123400000005', 'sale', 'active',    100)
) AS l(prop, offer, status, days);

-- Workload, around now: the agency's next midnight is m.
--   B1: overdue 1 day and 1 hour, due between now and m, due after m, completed overdue;
--       deals: active with no next action, lost with none, active with one
--   B2: overdue 2 hours; two active deals with no next action
--   D:  overdue and an idle deal (no row: deactivated)
CREATE TEMP TABLE m ON COMMIT DROP AS
SELECT (((now() AT TIME ZONE 'Europe/Sofia')::date + 1)::timestamp AT TIME ZONE 'Europe/Sofia') AS midnight;

INSERT INTO tasks (agency_id, title, task_type, status, assigned_to, due_at)
SELECT '00000000-0000-0000-0000-12310000000a', 'task', 'call', t.status, t.broker::uuid, t.due
FROM m, LATERAL (VALUES
  ('pending',   '00000000-0000-0000-0000-123000000002', now() - interval '1 day'),
  ('pending',   '00000000-0000-0000-0000-123000000002', now() - interval '1 hour'),
  ('pending',   '00000000-0000-0000-0000-123000000002', now() + (m.midnight - now()) / 2),
  ('pending',   '00000000-0000-0000-0000-123000000002', m.midnight + interval '1 hour'),
  ('completed', '00000000-0000-0000-0000-123000000002', now() - interval '3 days'),
  ('pending',   '00000000-0000-0000-0000-123000000003', now() - interval '2 hours'),
  ('pending',   '00000000-0000-0000-0000-123000000004', now() - interval '2 hours')
) AS t(status, broker, due);

INSERT INTO opportunities (agency_id, title, type, stage_id, assigned_to, status, next_action_at)
SELECT '00000000-0000-0000-0000-12310000000a', 'deal', 'buyer',
       (SELECT id FROM stages s WHERE s.agency_id = '00000000-0000-0000-0000-12310000000a' ORDER BY sort_order LIMIT 1),
       d.broker::uuid, d.status, d.next_action
FROM (VALUES
  ('00000000-0000-0000-0000-123000000002', 'active', NULL::timestamptz),
  ('00000000-0000-0000-0000-123000000002', 'lost',   NULL::timestamptz),
  ('00000000-0000-0000-0000-123000000002', 'active', now() + interval '1 day'),
  ('00000000-0000-0000-0000-123000000003', 'active', NULL::timestamptz),
  ('00000000-0000-0000-0000-123000000003', 'active', NULL::timestamptz),
  ('00000000-0000-0000-0000-123000000004', 'active', NULL::timestamptz)
) AS d(broker, status, next_action);

SET LOCAL session_replication_role = origin;

-- ── the owner of A ───────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-123000000001');

SELECT results_eq(
  $$ SELECT on_market_60, unowned_properties FROM report_portfolio_health('2026-11-30') $$,
  $$ VALUES (2, 2) $$,
  'health: 60+ days counts each property once; Без отговорник = no owner or a deactivated one, active only'
);
SELECT is(
  (SELECT on_market_60 FROM report_portfolio_health('2026-12-01')),
  3,
  'health: a day later the 59-day listing is 60 days old'
);
SELECT is(
  (SELECT unowned_contacts FROM report_portfolio_health('2026-11-30')),
  (SELECT no_responsible FROM contact_list_counts()),
  'health: contacts Без отговорник is the contacts list''s count (AD-080)'
);
SELECT is(
  (SELECT count(*)::int FROM report_workload_today()),
  3,
  'workload: one row per active member, none for the deactivated one'
);
SELECT results_eq(
  $$ SELECT due_today, overdue, no_next_action FROM report_workload_today()
      WHERE member_id = '00000000-0000-0000-0000-123000000002' $$,
  $$ VALUES (1, 2, 1) $$,
  'workload: broker 1 — due today before midnight, overdue before now, open deals with no next action'
);
SELECT results_eq(
  $$ SELECT due_today, overdue, no_next_action FROM report_workload_today()
      WHERE member_id = '00000000-0000-0000-0000-123000000003' $$,
  $$ VALUES (0, 1, 2) $$,
  'workload: broker 2 equals the hand count'
);
SELECT results_eq(
  $$ SELECT due_today, overdue, no_next_action FROM report_workload_today()
      WHERE member_id = '00000000-0000-0000-0000-123000000001' $$,
  $$ VALUES (0, 0, 0) $$,
  'workload: a member with nothing has zeros'
);

-- ── broker 1 ─────────────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-123000000002');

SELECT results_eq(
  $$ SELECT on_market_60, unowned_properties, unowned_contacts FROM report_portfolio_health('2026-11-30') $$,
  $$ VALUES (1, NULL::int, NULL::int) $$,
  'health for a broker: their own properties'' 60+ count, no Без отговорник'
);
SELECT results_eq(
  $$ SELECT member_id FROM report_workload_today() $$,
  $$ VALUES ('00000000-0000-0000-0000-123000000002'::uuid) $$,
  'workload for a broker: their own row only'
);

-- ── the owner of B ───────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-123000000005');

SELECT results_eq(
  $$ SELECT on_market_60, unowned_properties FROM report_portfolio_health('2026-11-30') $$,
  $$ VALUES (0, 0) $$,
  'Beta sees none of Alpha''s properties'
);
SELECT results_eq(
  $$ SELECT member_id, due_today, overdue, no_next_action FROM report_workload_today() $$,
  $$ VALUES ('00000000-0000-0000-0000-123000000005'::uuid, 0, 0, 0) $$,
  'Beta''s workload has its own member only'
);

-- ── anon ─────────────────────────────────────────────────────────────────────
SELECT tests.clear_auth();

SELECT throws_ok($$ SELECT * FROM report_portfolio_health() $$, '42501', NULL, 'anon cannot call report_portfolio_health');
SELECT throws_ok($$ SELECT * FROM report_workload_today() $$, '42501', NULL, 'anon cannot call report_workload_today');
SELECT ok(
  NOT has_function_privilege('anon', 'public.report_workload_today()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.report_portfolio_health(date)', 'EXECUTE'),
  'anon has no EXECUTE on either'
);

SELECT * FROM finish();
ROLLBACK;
