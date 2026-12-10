-- manager-insight review (FR-RPT-06, AD-083): the private report bodies apply the broker scope
-- themselves, so a broker who calls one directly, with no broker, still gets only their own
-- figures. The cron (service role, no user) keeps the whole agency.
BEGIN;
SELECT plan(7);

-- Ids: 127 + kind + n. Users ...127000000001 manager, ...02 broker, ...03 other broker.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-127000000001', 'manager@ps.example'),
  ('00000000-0000-0000-0000-127000000002', 'broker@ps.example'),
  ('00000000-0000-0000-0000-127000000003', 'other@ps.example');
INSERT INTO agencies (id, name, slug) VALUES ('00000000-0000-0000-0000-12710000000a', 'Private scope', 'private-scope');
INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-12710000000a', '00000000-0000-0000-0000-127000000001', 'manager', 'active'),
  ('00000000-0000-0000-0000-12710000000a', '00000000-0000-0000-0000-127000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-12710000000a', '00000000-0000-0000-0000-127000000003', 'broker', 'active');
SELECT seed_agency_defaults('00000000-0000-0000-0000-12710000000a');

SET LOCAL session_replication_role = replica;
-- One won deal each this week, and one overdue task each.
INSERT INTO opportunities (agency_id, title, type, stage_id, assigned_to, status, expected_value, closed_at)
SELECT '00000000-0000-0000-0000-12710000000a', 'deal', 'buyer',
       (SELECT id FROM stages s WHERE s.agency_id = '00000000-0000-0000-0000-12710000000a' ORDER BY sort_order LIMIT 1),
       b::uuid, 'won', 100000, '2026-11-25 12:00 Europe/Sofia'
FROM unnest(ARRAY['00000000-0000-0000-0000-127000000002', '00000000-0000-0000-0000-127000000003']) b;
INSERT INTO tasks (agency_id, title, task_type, status, assigned_to, due_at)
SELECT '00000000-0000-0000-0000-12710000000a', 'call', 'call', 'pending', b::uuid, now() - interval '1 day'
FROM unnest(ARRAY['00000000-0000-0000-0000-127000000002', '00000000-0000-0000-0000-127000000003']) b;
SET LOCAL session_replication_role = origin;

-- As the broker, calling the private bodies with no broker.
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-127000000002","role":"authenticated"}', true);
SET LOCAL role authenticated;

SELECT is(
  (SELECT won_count FROM private.report_kpis_for('00000000-0000-0000-0000-12710000000a', '2026-11-23', '2026-11-29', NULL)),
  1, 'kpis_for: a broker gets their own won deals only');
SELECT results_eq(
  $$ SELECT member_id FROM private.report_broker_table_for('00000000-0000-0000-0000-12710000000a', '2026-11-23', '2026-11-29')
      WHERE NOT is_total $$,
  $$ VALUES ('00000000-0000-0000-0000-127000000002'::uuid) $$,
  'broker_table_for: a broker gets the total row and their own row only');
SELECT results_eq(
  $$ SELECT member_id FROM private.report_workload_for('00000000-0000-0000-0000-12710000000a', NULL) $$,
  $$ VALUES ('00000000-0000-0000-0000-127000000002'::uuid) $$,
  'workload_for: a broker gets their own row only');

-- As the manager: the whole agency.
RESET role;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-127000000001","role":"authenticated"}', true);
SET LOCAL role authenticated;
SELECT is(
  (SELECT won_count FROM private.report_kpis_for('00000000-0000-0000-0000-12710000000a', '2026-11-23', '2026-11-29', NULL)),
  2, 'kpis_for: a manager gets the whole agency');

-- As the cron: no user, the whole agency.
RESET role;
SELECT set_config('request.jwt.claims', '', true);
SET LOCAL role service_role;
SELECT is(
  (SELECT won_count FROM private.report_kpis_for('00000000-0000-0000-0000-12710000000a', '2026-11-23', '2026-11-29', NULL)),
  2, 'kpis_for: the service role gets the whole agency');
SELECT is(
  (SELECT count(*)::int FROM private.report_broker_table_for('00000000-0000-0000-0000-12710000000a', '2026-11-23', '2026-11-29')
    WHERE NOT is_total),
  3, 'broker_table_for: the service role gets every member');
SELECT is(
  (SELECT count(*)::int FROM private.report_workload_for('00000000-0000-0000-0000-12710000000a', NULL)),
  3, 'workload_for: the service role gets every member');

SELECT * FROM finish();
ROLLBACK;
