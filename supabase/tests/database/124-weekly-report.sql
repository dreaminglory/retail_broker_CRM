-- spec: manager-insight "Weekly report" (AD-087). profiles.weekly_report_enabled, the
-- weekly_report delivery kind, and weekly_report_data: service_role only, one agency's figures.
BEGIN;
SELECT plan(14);

SELECT has_column('public', 'profiles', 'weekly_report_enabled', 'profiles has weekly_report_enabled');
SELECT col_not_null('public', 'profiles', 'weekly_report_enabled', 'weekly_report_enabled is NOT NULL');
SELECT col_default_is('public', 'profiles', 'weekly_report_enabled', 'true', 'weekly_report_enabled defaults to on');

SELECT ok(NOT has_function_privilege('authenticated', 'public.weekly_report_data(uuid, date, date, date, date)', 'EXECUTE'),
  'members cannot call weekly_report_data');
SELECT ok(NOT has_function_privilege('anon', 'public.weekly_report_data(uuid, date, date, date, date)', 'EXECUTE'),
  'anon cannot call weekly_report_data');
SELECT ok(has_function_privilege('service_role', 'public.weekly_report_data(uuid, date, date, date, date)', 'EXECUTE'),
  'the service role can call weekly_report_data');

-- Ids: 124 + kind + n. Users ...124000000001 owner A, ...02 broker A, ...03 owner B.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-124000000001', 'owner@wr1.example'),
  ('00000000-0000-0000-0000-124000000002', 'broker@wr1.example'),
  ('00000000-0000-0000-0000-124000000003', 'owner@wr2.example');
INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-12410000000a', 'Weekly 1', 'weekly-1'),
  ('00000000-0000-0000-0000-12410000000b', 'Weekly 2', 'weekly-2');
INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-12410000000a', '00000000-0000-0000-0000-124000000001', 'owner', 'active'),
  ('00000000-0000-0000-0000-12410000000a', '00000000-0000-0000-0000-124000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-12410000000b', '00000000-0000-0000-0000-124000000003', 'owner', 'active');
SELECT seed_agency_defaults('00000000-0000-0000-0000-12410000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-12410000000b');

SELECT lives_ok(
  $$ INSERT INTO notification_deliveries (agency_id, user_id, kind, period_key, status)
     VALUES ('00000000-0000-0000-0000-12410000000a', '00000000-0000-0000-0000-124000000001', 'weekly_report', '2026-11-23', 'pending') $$,
  'a weekly_report delivery is accepted'
);
SELECT throws_ok(
  $$ INSERT INTO notification_deliveries (agency_id, user_id, kind, period_key, status)
     VALUES ('00000000-0000-0000-0000-12410000000a', '00000000-0000-0000-0000-124000000001', 'weekly_report', '2026-11-23', 'pending') $$,
  '23505', NULL,
  'one weekly_report per user and week'
);

SET LOCAL session_replication_role = replica;
-- The week 2026-11-23..29 and the week before. A: the broker wins 120k this week, 80k the week
-- before, and has an overdue task now. B: a won deal this week that A must not see.
INSERT INTO opportunities (agency_id, title, type, stage_id, assigned_to, status, expected_value, closed_at)
SELECT d.agency::uuid, 'deal', 'buyer',
       (SELECT id FROM stages s WHERE s.agency_id = d.agency::uuid ORDER BY sort_order LIMIT 1),
       d.broker::uuid, 'won', d.expected, d.closed::timestamptz
FROM (VALUES
  ('00000000-0000-0000-0000-12410000000a', '00000000-0000-0000-0000-124000000002', 120000, '2026-11-25 12:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-12410000000a', '00000000-0000-0000-0000-124000000002',  80000, '2026-11-18 12:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-12410000000b', '00000000-0000-0000-0000-124000000003', 999000, '2026-11-25 12:00 Europe/Sofia')
) AS d(agency, broker, expected, closed);
INSERT INTO tasks (agency_id, title, task_type, status, assigned_to, due_at) VALUES
  ('00000000-0000-0000-0000-12410000000a', 'call', 'call', 'pending', '00000000-0000-0000-0000-124000000002', now() - interval '1 day');
SET LOCAL session_replication_role = origin;

SET LOCAL role service_role;

CREATE TEMP TABLE wr ON COMMIT DROP AS
SELECT weekly_report_data('00000000-0000-0000-0000-12410000000a', '2026-11-23', '2026-11-29', '2026-11-16', '2026-11-22') AS d;

SELECT is((SELECT (d->'current'->>'won_count')::int FROM wr), 1, 'this week: one won deal in A');
SELECT is((SELECT (d->'current'->>'won_value')::numeric FROM wr), 120000::numeric, 'this week: A''s value only, not B''s');
SELECT is((SELECT (d->'previous'->>'won_value')::numeric FROM wr), 80000::numeric, 'the week before');
SELECT is((SELECT jsonb_array_length(d->'members') FROM wr), 2, 'one row per active member of A');
SELECT results_eq(
  $$ SELECT (m->>'won_count')::int, (m->>'overdue')::int
       FROM wr, jsonb_array_elements(d->'members') m
      WHERE m->>'member_id' = '00000000-0000-0000-0000-124000000002' $$,
  $$ VALUES (1, 1) $$,
  'the broker''s row: won this week and overdue now'
);
SELECT is(
  (SELECT (weekly_report_data('00000000-0000-0000-0000-12410000000b', '2026-11-23', '2026-11-29', '2026-11-16', '2026-11-22')
           ->'current'->>'won_value')::numeric),
  999000::numeric,
  'B''s figures are B''s own'
);

RESET role;

SELECT * FROM finish();
ROLLBACK;
