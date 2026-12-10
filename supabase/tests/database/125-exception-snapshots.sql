-- spec: manager-insight "Exception snapshots" (AD-086), AC-10. exception_snapshots: owner/manager
-- read their agency's rows, a broker reads none, members never write; record_exception_snapshot is
-- service_role only, replaces the day's rows and purges rows older than 400 days.
BEGIN;
SELECT plan(14);

SELECT has_table('public', 'exception_snapshots', 'exception_snapshots exists');
SELECT has_index('public', 'exception_snapshots', 'uq_exception_snapshots_key', 'one row per agency, day, rule and member');
SELECT ok(NOT has_function_privilege('authenticated', 'public.record_exception_snapshot(uuid, date, jsonb)', 'EXECUTE'),
  'members cannot call record_exception_snapshot');
SELECT ok(has_function_privilege('service_role', 'public.record_exception_snapshot(uuid, date, jsonb)', 'EXECUTE'),
  'the service role can call record_exception_snapshot');

-- Users ...125000000001 owner A, ...02 broker A, ...03 owner B.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-125000000001', 'owner@snap1.example'),
  ('00000000-0000-0000-0000-125000000002', 'broker@snap1.example'),
  ('00000000-0000-0000-0000-125000000003', 'owner@snap2.example');
INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-12510000000a', 'Snap 1', 'snap-1'),
  ('00000000-0000-0000-0000-12510000000b', 'Snap 2', 'snap-2');
INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-12510000000a', '00000000-0000-0000-0000-125000000001', 'owner', 'active'),
  ('00000000-0000-0000-0000-12510000000a', '00000000-0000-0000-0000-125000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-12510000000b', '00000000-0000-0000-0000-125000000003', 'owner', 'active');

SET LOCAL role service_role;
SELECT is(
  record_exception_snapshot('00000000-0000-0000-0000-12510000000a', '2026-12-01',
    '[{"rule":"unassigned_inquiry","broker_id":null,"open_count":3,"critical_count":3},
      {"rule":"deal_stale","broker_id":"00000000-0000-0000-0000-125000000002","open_count":2,"critical_count":0},
      {"rule":"deal_stale","broker_id":null,"open_count":0,"critical_count":0}]'::jsonb),
  3, 'the first run writes its rows');
-- A rerun the same day replaces them: one row per key, the latest counts.
SELECT is(
  record_exception_snapshot('00000000-0000-0000-0000-12510000000a', '2026-12-01',
    '[{"rule":"unassigned_inquiry","broker_id":null,"open_count":4,"critical_count":4},
      {"rule":"deal_stale","broker_id":"00000000-0000-0000-0000-125000000002","open_count":1,"critical_count":0},
      {"rule":"deal_stale","broker_id":null,"open_count":0,"critical_count":0}]'::jsonb),
  3, 'a rerun the same day writes the same keys');
SELECT record_exception_snapshot('00000000-0000-0000-0000-12510000000b', '2026-12-01',
  '[{"rule":"unassigned_inquiry","broker_id":null,"open_count":9,"critical_count":9}]'::jsonb);
-- An old row of A: the next run deletes it.
INSERT INTO exception_snapshots (agency_id, day, rule, broker_id, open_count, critical_count)
VALUES ('00000000-0000-0000-0000-12510000000a', '2025-10-01', 'deal_stale', NULL, 1, 0);
SELECT record_exception_snapshot('00000000-0000-0000-0000-12510000000a', '2026-12-02', '[]'::jsonb);
RESET role;

SELECT results_eq(
  $$ SELECT rule, open_count FROM exception_snapshots
      WHERE agency_id = '00000000-0000-0000-0000-12510000000a' AND day = '2026-12-01' AND broker_id IS NULL ORDER BY rule $$,
  $$ VALUES ('deal_stale', 0), ('unassigned_inquiry', 4) $$,
  'a rerun leaves one row per key, with the latest counts (AC-10)'
);
SELECT is((SELECT count(*)::int FROM exception_snapshots WHERE agency_id = '00000000-0000-0000-0000-12510000000a' AND day < '2025-11-01'),
  0, 'rows older than 400 days are deleted');
SELECT throws_ok(
  $$ INSERT INTO exception_snapshots (agency_id, day, rule, broker_id, open_count, critical_count)
     VALUES ('00000000-0000-0000-0000-12510000000a', '2026-12-01', 'deal_stale', NULL, 5, 0) $$,
  '23505', NULL, 'the no-owner row is unique too'
);

-- Members.
SELECT tests.authenticate_as('00000000-0000-0000-0000-125000000001');
SELECT is((SELECT count(*)::int FROM exception_snapshots), 3, 'an owner reads their agency''s rows only');
SELECT throws_ok(
  $$ INSERT INTO exception_snapshots (agency_id, day, rule, broker_id, open_count, critical_count)
     VALUES ('00000000-0000-0000-0000-12510000000a', '2026-12-03', 'deal_stale', NULL, 1, 0) $$,
  '42501', NULL, 'an owner cannot write'
);
SELECT throws_ok($$ DELETE FROM exception_snapshots $$, '42501', NULL, 'an owner cannot delete');
SELECT throws_ok($$ UPDATE exception_snapshots SET open_count = 0 $$, '42501', NULL, 'an owner cannot update');
SELECT tests.clear_auth();

SELECT tests.authenticate_as('00000000-0000-0000-0000-125000000002');
SELECT is((SELECT count(*)::int FROM exception_snapshots), 0, 'a broker reads none (AC-10)');
SELECT tests.clear_auth();

SELECT * FROM finish();
ROLLBACK;
