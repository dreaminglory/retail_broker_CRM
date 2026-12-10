-- spec: manager-insight "Отчети" (AD-083). report_broker_table: one row per active member plus a
-- total equal to their sum; deactivated members and unassigned work absent; a broker gets the total
-- and their own row; Beta isolated; anon refused.
BEGIN;
SELECT plan(13);

-- Ids: 122 + kind + n.
--   users     ...122000000001 owner A, ...02 broker 1 A, ...03 broker 2 A, ...04 deactivated A,
--             ...05 owner B
--   agencies  ...12210000000a / b
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-122000000001', 'owner@bt1.example'),
  ('00000000-0000-0000-0000-122000000002', 'broker1@bt1.example'),
  ('00000000-0000-0000-0000-122000000003', 'broker2@bt1.example'),
  ('00000000-0000-0000-0000-122000000004', 'leaver@bt1.example'),
  ('00000000-0000-0000-0000-122000000005', 'owner@bt2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-12210000000a', 'Table 1', 'table-1'),
  ('00000000-0000-0000-0000-12210000000b', 'Table 2', 'table-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-12210000000a', '00000000-0000-0000-0000-122000000001', 'owner', 'active'),
  ('00000000-0000-0000-0000-12210000000a', '00000000-0000-0000-0000-122000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-12210000000a', '00000000-0000-0000-0000-122000000003', 'broker', 'active'),
  ('00000000-0000-0000-0000-12210000000a', '00000000-0000-0000-0000-122000000004', 'broker', 'deactivated'),
  ('00000000-0000-0000-0000-12210000000b', '00000000-0000-0000-0000-122000000005', 'owner', 'active');

SELECT seed_agency_defaults('00000000-0000-0000-0000-12210000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-12210000000b');

-- Closed and completed records are written directly (as 120).
SET LOCAL session_replication_role = replica;

-- B1 = broker 1, B2 = broker 2, D = deactivated. November 2026, Europe/Sofia.
--   B1: won 11-05 (100k, created Oct), won 11-10 (no value, created Oct), lost 11-12 (created 11-01),
--       open created 11-03, won 10-20 (October)
--   B2: won 11-20 (50k, created 11-02)
--   D:  won 11-15 (999)            no owner: won 11-16 (777)
INSERT INTO opportunities (agency_id, title, type, stage_id, assigned_to, status, expected_value, created_at, closed_at)
SELECT '00000000-0000-0000-0000-12210000000a', d.title, 'buyer',
       (SELECT id FROM stages s WHERE s.agency_id = '00000000-0000-0000-0000-12210000000a' ORDER BY sort_order LIMIT 1),
       d.broker::uuid, d.status, d.expected, d.created::timestamptz, d.closed::timestamptz
FROM (VALUES
  ('b1 won',     '00000000-0000-0000-0000-122000000002', 'won',    100000, '2026-10-01 10:00 Europe/Sofia', '2026-11-05 10:00 Europe/Sofia'),
  ('b1 won nv',  '00000000-0000-0000-0000-122000000002', 'won',      NULL, '2026-10-02 10:00 Europe/Sofia', '2026-11-10 10:00 Europe/Sofia'),
  ('b1 lost',    '00000000-0000-0000-0000-122000000002', 'lost',     NULL, '2026-11-01 10:00 Europe/Sofia', '2026-11-12 10:00 Europe/Sofia'),
  ('b1 open',    '00000000-0000-0000-0000-122000000002', 'active',   NULL, '2026-11-03 10:00 Europe/Sofia', NULL),
  ('b1 october', '00000000-0000-0000-0000-122000000002', 'won',     30000, '2026-09-01 10:00 Europe/Sofia', '2026-10-20 10:00 Europe/Sofia'),
  ('b2 won',     '00000000-0000-0000-0000-122000000003', 'won',     50000, '2026-11-02 10:00 Europe/Sofia', '2026-11-20 10:00 Europe/Sofia'),
  ('d won',      '00000000-0000-0000-0000-122000000004', 'won',       999, '2026-11-04 10:00 Europe/Sofia', '2026-11-15 10:00 Europe/Sofia'),
  ('no owner',   NULL,                                   'won',       777, '2026-11-04 10:00 Europe/Sofia', '2026-11-16 10:00 Europe/Sofia')
) AS d(title, broker, status, expected, created, closed);

-- Calls: B1 two in November, one in October and one pending; B2 one; D one. A done viewing by B2.
INSERT INTO tasks (id, agency_id, title, task_type, status, assigned_to, completed_at)
SELECT t.id::uuid, '00000000-0000-0000-0000-12210000000a', 'task', t.kind, t.status, t.broker::uuid, t.done::timestamptz
FROM (VALUES
  ('00000000-0000-0000-0000-122800000001', 'call',    'completed', '00000000-0000-0000-0000-122000000002', '2026-11-03 10:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-122800000002', 'call',    'completed', '00000000-0000-0000-0000-122000000002', '2026-11-04 10:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-122800000003', 'call',    'completed', '00000000-0000-0000-0000-122000000002', '2026-10-04 10:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-122800000004', 'call',    'pending',   '00000000-0000-0000-0000-122000000002', NULL),
  ('00000000-0000-0000-0000-122800000005', 'call',    'completed', '00000000-0000-0000-0000-122000000003', '2026-11-05 10:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-122800000006', 'call',    'completed', '00000000-0000-0000-0000-122000000004', '2026-11-05 10:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-122800000007', 'viewing', 'completed', '00000000-0000-0000-0000-122000000003', '2026-11-06 10:00 Europe/Sofia')
) AS t(id, kind, status, broker, done);

INSERT INTO viewings (agency_id, opportunity_id, property_id, task_id, scheduled_at, assigned_to, status, interest, completed_at)
VALUES ('00000000-0000-0000-0000-12210000000a',
        (SELECT id FROM opportunities WHERE title = 'b2 won' AND agency_id = '00000000-0000-0000-0000-12210000000a'),
        gen_random_uuid(), '00000000-0000-0000-0000-122800000007', '2026-11-06 09:00 Europe/Sofia',
        '00000000-0000-0000-0000-122000000003', 'done', 'high', '2026-11-06 10:00 Europe/Sofia');

-- Speed: B1 10 and 30 min (median 20 min), B2 60 min; D 1 min and an imported B1 one count nowhere.
INSERT INTO inquiries (agency_id, assigned_to, status, received_at, contacted_at, import_job_id)
SELECT '00000000-0000-0000-0000-12210000000a', i.broker::uuid, 'contacted', i.received::timestamptz,
       i.received::timestamptz + i.delay, i.job::uuid
FROM (VALUES
  ('00000000-0000-0000-0000-122000000002', '2026-11-02 09:00 Europe/Sofia', interval '10 minutes', NULL),
  ('00000000-0000-0000-0000-122000000002', '2026-11-03 09:00 Europe/Sofia', interval '30 minutes', NULL),
  ('00000000-0000-0000-0000-122000000003', '2026-11-04 09:00 Europe/Sofia', interval '60 minutes', NULL),
  ('00000000-0000-0000-0000-122000000004', '2026-11-05 09:00 Europe/Sofia', interval '1 minute',   NULL),
  ('00000000-0000-0000-0000-122000000002', '2026-11-06 09:00 Europe/Sofia', interval '1 second',   '00000000-0000-0000-0000-122900000001')
) AS i(broker, received, delay, job);

SET LOCAL session_replication_role = origin;

-- ── the owner of A ───────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-122000000001');

SELECT is(
  (SELECT count(*)::int FROM report_broker_table('2026-11-01', '2026-11-30')),
  4,
  'one row per active member (owner, two brokers) plus the total'
);
SELECT is_empty(
  $$ SELECT 1 FROM report_broker_table('2026-11-01', '2026-11-30')
      WHERE member_id = '00000000-0000-0000-0000-122000000004' $$,
  'a deactivated member has no row'
);
SELECT results_eq(
  $$ SELECT won_count, won_value, won_without_value, lost_count, new_deals, calls, viewings_done, median_speed_seconds, win_rate
       FROM report_broker_table('2026-11-01', '2026-11-30') WHERE member_id = '00000000-0000-0000-0000-122000000002' $$,
  $$ VALUES (2, 100000::numeric, 1, 1, 2, 2, 0, 1200::numeric, 0.6667::numeric) $$,
  'broker 1 equals the hand count'
);
SELECT results_eq(
  $$ SELECT won_count, won_value, won_without_value, lost_count, new_deals, calls, viewings_done, median_speed_seconds, win_rate
       FROM report_broker_table('2026-11-01', '2026-11-30') WHERE member_id = '00000000-0000-0000-0000-122000000003' $$,
  $$ VALUES (1, 50000::numeric, 0, 0, 1, 1, 1, 3600::numeric, 1.0000::numeric) $$,
  'broker 2 equals the hand count'
);
SELECT results_eq(
  $$ SELECT won_count, won_value, lost_count, new_deals, calls, viewings_done, median_speed_seconds, win_rate
       FROM report_broker_table('2026-11-01', '2026-11-30') WHERE member_id = '00000000-0000-0000-0000-122000000001' $$,
  $$ VALUES (0, 0::numeric, 0, 0, 0, 0, NULL::numeric, NULL::numeric) $$,
  'a member with no work has zeros, and no speed or win rate'
);
SELECT results_eq(
  $$ SELECT member_id, display_name, won_count, won_value, won_without_value, lost_count, new_deals, calls, viewings_done,
            median_speed_seconds, win_rate
       FROM report_broker_table('2026-11-01', '2026-11-30') WHERE is_total $$,
  $$ VALUES (NULL::uuid, NULL::text, 3, 150000::numeric, 1, 1, 3, 3, 1, 1800::numeric, 0.7500::numeric) $$,
  'the total row: no deactivated or unassigned work; its median and win rate are over the records'
);
SELECT is_empty(
  $$ SELECT 1
       FROM (SELECT * FROM report_broker_table('2026-11-01', '2026-11-30')) r
      GROUP BY ()
     HAVING sum(won_count) FILTER (WHERE is_total)         <> sum(won_count) FILTER (WHERE NOT is_total)
         OR sum(won_value) FILTER (WHERE is_total)         <> sum(won_value) FILTER (WHERE NOT is_total)
         OR sum(won_without_value) FILTER (WHERE is_total) <> sum(won_without_value) FILTER (WHERE NOT is_total)
         OR sum(lost_count) FILTER (WHERE is_total)        <> sum(lost_count) FILTER (WHERE NOT is_total)
         OR sum(new_deals) FILTER (WHERE is_total)         <> sum(new_deals) FILTER (WHERE NOT is_total)
         OR sum(calls) FILTER (WHERE is_total)             <> sum(calls) FILTER (WHERE NOT is_total)
         OR sum(viewings_done) FILTER (WHERE is_total)     <> sum(viewings_done) FILTER (WHERE NOT is_total) $$,
  'the total row''s counts equal the sum of the member rows (AC-9)'
);
SELECT is(
  (SELECT count(*)::int FROM report_broker_table('2026-12-01', '2026-12-31') WHERE won_count > 0 OR calls > 0),
  0,
  'a period with no work has rows of zeros'
);

-- ── broker 1 ─────────────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-122000000002');

SELECT results_eq(
  $$ SELECT member_id, is_total FROM report_broker_table('2026-11-01', '2026-11-30') ORDER BY is_total DESC $$,
  $$ VALUES (NULL::uuid, true), ('00000000-0000-0000-0000-122000000002'::uuid, false) $$,
  'a broker gets the total row and their own row only (AC-8)'
);
SELECT results_eq(
  $$ SELECT won_count, won_value, new_deals, calls, median_speed_seconds FROM report_broker_table('2026-11-01', '2026-11-30') WHERE is_total $$,
  $$ VALUES (3, 150000::numeric, 3, 3, 1800::numeric) $$,
  'the broker''s total row is the agency total'
);

-- ── the owner of B ───────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-122000000005');

SELECT results_eq(
  $$ SELECT member_id, won_count, calls FROM report_broker_table('2026-11-01', '2026-11-30') ORDER BY is_total DESC $$,
  $$ VALUES (NULL::uuid, 0, 0), ('00000000-0000-0000-0000-122000000005'::uuid, 0, 0) $$,
  'Beta sees its own member and none of Alpha''s figures'
);

-- ── anon ─────────────────────────────────────────────────────────────────────
SELECT tests.clear_auth();

SELECT throws_ok(
  $$ SELECT * FROM report_broker_table('2026-11-01', '2026-11-30') $$,
  '42501', NULL,
  'anon cannot call report_broker_table'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.report_broker_table(date, date)', 'EXECUTE'),
  'anon has no EXECUTE on report_broker_table'
);

SELECT * FROM finish();
ROLLBACK;
