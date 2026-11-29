BEGIN;
SELECT plan(19);

-- work-views (AD-070, AD-071): exception rule settings and snoozes. Setup as the superuser.
-- Ids: 110 + kind + n. Agency a: manager 1, broker 2, owner 4. Agency b: manager 3.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-110000000001', 'manager@wv1.example'),
  ('00000000-0000-0000-0000-110000000002', 'broker@wv1.example'),
  ('00000000-0000-0000-0000-110000000003', 'manager@wv2.example'),
  ('00000000-0000-0000-0000-110000000004', 'owner@wv1.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-11010000000a', 'Work views 1', 'work-views-1'),
  ('00000000-0000-0000-0000-11010000000b', 'Work views 2', 'work-views-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11010000000a', '00000000-0000-0000-0000-110000000001', 'manager', 'active'),
  ('00000000-0000-0000-0000-11010000000a', '00000000-0000-0000-0000-110000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-11010000000a', '00000000-0000-0000-0000-110000000004', 'owner', 'active'),
  ('00000000-0000-0000-0000-11010000000b', '00000000-0000-0000-0000-110000000003', 'manager', 'active');

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- ── Section 1: exception_rules (FR-MGR-07, AC-6 data side, AC-7) ─────────────

SET ROLE authenticated;

-- Manager writes the agency's rows in their own name.
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000001');
SELECT lives_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deal_stale', true, 3, 'attention', '00000000-0000-0000-0000-110000000001'),
       ('00000000-0000-0000-0000-11010000000a', 'unassigned_inquiry', true, 60, 'critical', '00000000-0000-0000-0000-110000000001') $$,
  'a manager saves rule rows for their agency'
);
SELECT lives_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deal_stale', false, 5, 'info', '00000000-0000-0000-0000-110000000001')
     ON CONFLICT (agency_id, rule_key) DO UPDATE SET enabled = EXCLUDED.enabled, threshold = EXCLUDED.threshold,
       severity = EXCLUDED.severity, updated_by = EXCLUDED.updated_by $$,
  'saving again upserts the row'
);
SELECT results_eq(
  $$ SELECT enabled, threshold, severity FROM exception_rules WHERE rule_key = 'deal_stale' $$,
  $$ VALUES (false, 5, 'info') $$,
  'the upsert changed the row'
);
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'overdue_tasks', true, 1, 'attention', '00000000-0000-0000-0000-110000000004') $$,
  '42501', NULL,
  'a row in someone else''s name is refused'
);

-- The CHECKs.
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'owner_deactivated', false, 0, 'critical', '00000000-0000-0000-0000-110000000001') $$,
  '23514', NULL,
  'owner_deactivated cannot be switched off'
);
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'unassigned_inquiry', true, 1441, 'critical', '00000000-0000-0000-0000-110000000001')
     ON CONFLICT (agency_id, rule_key) DO UPDATE SET threshold = EXCLUDED.threshold $$,
  '23514', NULL,
  'an unassigned_inquiry threshold over 1,440 minutes is refused'
);
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'overdue_tasks', true, 31, 'attention', '00000000-0000-0000-0000-110000000001') $$,
  '23514', NULL,
  'an overdue_tasks threshold over 30 days is refused'
);
SELECT throws_ok(
  $$ UPDATE exception_rules SET threshold = 0 WHERE rule_key = 'deal_stale' $$,
  '23514', NULL,
  'a deal_stale threshold under 1 day is refused'
);
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deal_no_next_action', true, 2, 'attention', '00000000-0000-0000-0000-110000000001') $$,
  '23514', NULL,
  'a rule with no threshold stores 0'
);
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deposit_without_contract', true, 0, 'attention', '00000000-0000-0000-0000-110000000001') $$,
  '23514', NULL,
  'an unknown rule key is refused'
);
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'overdue_tasks', true, 0, 'urgent', '00000000-0000-0000-0000-110000000001') $$,
  '23514', NULL,
  'an unknown severity is refused'
);

-- No DELETE for members: switching a rule off is a row.
SELECT throws_ok(
  $$ DELETE FROM exception_rules WHERE rule_key = 'deal_stale' $$,
  '42501', NULL,
  'a manager cannot delete a rule row'
);

-- A broker reads the rules but cannot write them.
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000002');
SELECT results_eq(
  $$ SELECT count(*)::int FROM exception_rules $$,
  ARRAY[2],
  'a broker reads their agency''s rules'
);
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'overdue_tasks', true, 1, 'attention', '00000000-0000-0000-0000-110000000002') $$,
  '42501', NULL,
  'a broker cannot insert a rule row'
);
UPDATE exception_rules SET enabled = true, updated_by = '00000000-0000-0000-0000-110000000002' WHERE rule_key = 'deal_stale';
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000004');
SELECT results_eq(
  $$ SELECT enabled, updated_by FROM exception_rules WHERE rule_key = 'deal_stale' $$,
  $$ VALUES (false, '00000000-0000-0000-0000-110000000001'::uuid) $$,
  'a broker''s update changes nothing'
);

-- Agency b sees and writes nothing of agency a.
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000003');
SELECT is_empty(
  $$ SELECT 1 FROM exception_rules WHERE agency_id = '00000000-0000-0000-0000-11010000000a' $$,
  'another agency''s manager reads none of the rows'
);
SELECT throws_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'overdue_tasks', true, 1, 'attention', '00000000-0000-0000-0000-110000000003') $$,
  '42501', NULL,
  'another agency''s manager cannot insert a row for it'
);
UPDATE exception_rules SET threshold = 30, updated_by = '00000000-0000-0000-0000-110000000003' WHERE rule_key = 'deal_stale';
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000001');
SELECT results_eq(
  $$ SELECT threshold FROM exception_rules WHERE rule_key = 'deal_stale' $$,
  ARRAY[5],
  'another agency''s manager updates nothing'
);

RESET ROLE;
SET ROLE anon;
SELECT throws_ok($$ SELECT count(*) FROM exception_rules $$, '42501', NULL, 'anon cannot read exception_rules');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
