BEGIN;
SELECT plan(55);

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

-- Section 2: a deal in each agency, and one in agency a to delete (cascade).
INSERT INTO stages (id, agency_id, name, sort_order) VALUES
  ('00000000-0000-0000-0000-110600000001', '00000000-0000-0000-0000-11010000000a', 'New', 1),
  ('00000000-0000-0000-0000-110600000002', '00000000-0000-0000-0000-11010000000b', 'New', 1);
INSERT INTO opportunities (id, agency_id, title, type, stage_id) VALUES
  ('00000000-0000-0000-0000-110700000001', '00000000-0000-0000-0000-11010000000a', 'WV deal', 'buyer', '00000000-0000-0000-0000-110600000001'),
  ('00000000-0000-0000-0000-110700000002', '00000000-0000-0000-0000-11010000000a', 'WV doomed deal', 'buyer', '00000000-0000-0000-0000-110600000001'),
  ('00000000-0000-0000-0000-110700000003', '00000000-0000-0000-0000-11010000000b', 'WV other agency deal', 'buyer', '00000000-0000-0000-0000-110600000002');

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

-- property-deals (FR-MGR-09, FR-MGR-10): the two rules take 1 to 60 days.
SELECT lives_ok(
  $$ INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'mandate_expiring', true, 60, 'attention', '00000000-0000-0000-0000-110000000001'),
       ('00000000-0000-0000-0000-11010000000a', 'deposit_no_contract', true, 1, 'critical', '00000000-0000-0000-0000-110000000001') $$,
  'mandate_expiring and deposit_no_contract are rule keys, their range ends accepted'
);
SELECT throws_ok(
  $$ UPDATE exception_rules SET threshold = 0 WHERE rule_key = 'mandate_expiring' $$,
  '23514', NULL,
  'a mandate_expiring threshold under 1 day is refused'
);
SELECT throws_ok(
  $$ UPDATE exception_rules SET threshold = 61 WHERE rule_key = 'mandate_expiring' $$,
  '23514', NULL,
  'a mandate_expiring threshold over 60 days is refused'
);
SELECT throws_ok(
  $$ UPDATE exception_rules SET threshold = 0 WHERE rule_key = 'deposit_no_contract' $$,
  '23514', NULL,
  'a deposit_no_contract threshold under 1 day is refused'
);
SELECT throws_ok(
  $$ UPDATE exception_rules SET threshold = 61 WHERE rule_key = 'deposit_no_contract' $$,
  '23514', NULL,
  'a deposit_no_contract threshold over 60 days is refused'
);
SELECT throws_ok(
  $$ INSERT INTO exception_snoozes (agency_id, rule_key, opportunity_id, snoozed_by, snoozed_until) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deposit_no_contract', '00000000-0000-0000-0000-110700000001',
        '00000000-0000-0000-0000-110000000001', now() + interval '1 day') $$,
  NULL, NULL,
  'deposit_no_contract is not snoozable (X2)'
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
  ARRAY[4],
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

-- ── Section 2: exception_snoozes and the snooze RPCs (FR-MGR-08, AC-9, AC-10) ──

SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000001');
SELECT lives_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'deal_stale', now() + interval '2 days', '  Waiting for the bank  ') $$,
  'a manager snoozes a stale deal'
);
SELECT results_eq(
  $$ SELECT snoozed_by, reason, ended_at IS NULL FROM exception_snoozes WHERE opportunity_id = '00000000-0000-0000-0000-110700000001' $$,
  $$ VALUES ('00000000-0000-0000-0000-110000000001'::uuid, 'Waiting for the bank', true) $$,
  'the snooze is open, in the manager''s name, with the trimmed reason'
);

-- A second snooze on the same deal ends the first (owner this time).
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000004');
SELECT lives_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'deal_no_next_action', now() + interval '31 days' - interval '1 minute', NULL) $$,
  'an owner snoozes the same deal again, up to 31 days ahead'
);
SELECT results_eq(
  $$ SELECT count(*) FILTER (WHERE ended_at IS NULL)::int, count(*) FILTER (WHERE ended_by = '00000000-0000-0000-0000-110000000004')::int
     FROM exception_snoozes WHERE opportunity_id = '00000000-0000-0000-0000-110700000001' $$,
  $$ VALUES (1, 1) $$,
  'the second snooze ended the first: one open, one ended by the owner'
);

-- Refusals (AC-10).
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'deal_stale', now() + interval '32 days', NULL) $$,
  'P0001', 'ExceptionsPage.snooze.errors.until',
  'a date more than 31 days ahead is refused'
);
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'deal_stale', now() - interval '1 hour', NULL) $$,
  'P0001', 'ExceptionsPage.snooze.errors.until',
  'a date in the past is refused'
);

-- The dialog's last date is the agency midnight of day +31; across the October clock change that
-- is up to 31 days and 1 hour away (review finding 1), and is accepted. Beyond that, refused.
SELECT lives_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'deal_stale', now() + interval '31 days 1 hour', NULL) $$,
  'a date 31 days and 1 hour ahead (day +31 across the October change) is accepted'
);
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'deal_stale', now() + interval '31 days 1 hour 1 minute', NULL) $$,
  'P0001', 'ExceptionsPage.snooze.errors.until',
  'a date past 31 days and 1 hour is refused'
);

-- A direct write gets the same window and one-open-per-deal rules (review finding 2).
SELECT throws_ok(
  $$ INSERT INTO exception_snoozes (agency_id, rule_key, opportunity_id, snoozed_by, snoozed_until) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deal_stale', '00000000-0000-0000-0000-110700000002',
        '00000000-0000-0000-0000-110000000004', now() + interval '32 days') $$,
  '23514', NULL,
  'a direct insert more than 31 days ahead is refused'
);
SELECT throws_ok(
  $$ INSERT INTO exception_snoozes (agency_id, rule_key, opportunity_id, snoozed_by, snoozed_until) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deal_stale', '00000000-0000-0000-0000-110700000002',
        '00000000-0000-0000-0000-110000000004', now() - interval '1 minute') $$,
  '23514', NULL,
  'a direct insert in the past is refused'
);
SELECT throws_ok(
  $$ INSERT INTO exception_snoozes (agency_id, rule_key, opportunity_id, snoozed_by, snoozed_until) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deal_stale', '00000000-0000-0000-0000-110700000001',
        '00000000-0000-0000-0000-110000000004', now() + interval '1 day') $$,
  '23505', NULL,
  'a direct insert on a deal with an open snooze is refused'
);
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'unassigned_inquiry', now() + interval '1 day', NULL) $$,
  'P0001', 'ExceptionsPage.snooze.errors.rule',
  'a non-deal rule is refused'
);
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'deal_stale', now() + interval '1 day', repeat('x', 201)) $$,
  'P0001', 'ExceptionsPage.snooze.errors.reason',
  'a reason over 200 characters is refused'
);
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000003', 'deal_stale', now() + interval '1 day', NULL) $$,
  'P0001', 'ExceptionsPage.snooze.errors.notFound',
  'another agency''s deal is refused'
);

-- A rule saved as critical can't be snoozed, through the RPC or directly.
INSERT INTO exception_rules (agency_id, rule_key, enabled, threshold, severity, updated_by) VALUES
  ('00000000-0000-0000-0000-11010000000a', 'deal_no_next_action', true, 0, 'critical', '00000000-0000-0000-0000-110000000004');
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000002', 'deal_no_next_action', now() + interval '1 day', NULL) $$,
  'P0001', 'ExceptionsPage.snooze.errors.critical',
  'a rule saved as critical is refused'
);
SELECT throws_ok(
  $$ INSERT INTO exception_snoozes (agency_id, rule_key, opportunity_id, snoozed_by, snoozed_until) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deal_no_next_action', '00000000-0000-0000-0000-110700000002',
        '00000000-0000-0000-0000-110000000004', now() + interval '1 day') $$,
  'P0001', 'ExceptionsPage.snooze.errors.critical',
  'a direct insert on a critical rule is refused too'
);

-- Direct writes: only ended_at / ended_by can change, and a snooze ends once.
SELECT throws_ok(
  $$ UPDATE exception_snoozes SET snoozed_until = now() + interval '20 days' WHERE opportunity_id = '00000000-0000-0000-0000-110700000001' $$,
  '42501', NULL,
  'snoozed_until cannot be updated'
);
SELECT throws_ok(
  $$ DELETE FROM exception_snoozes $$,
  '42501', NULL,
  'a manager cannot delete a snooze'
);

-- A broker: no RPC, no rows, no direct insert.
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000002');
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000002', 'deal_stale', now() + interval '1 day', NULL) $$,
  'P0001', 'errors.forbidden',
  'a broker cannot snooze'
);
SELECT is_empty($$ SELECT 1 FROM exception_snoozes $$, 'a broker reads no snoozes');
SELECT throws_ok(
  $$ INSERT INTO exception_snoozes (agency_id, rule_key, opportunity_id, snoozed_by, snoozed_until) VALUES
       ('00000000-0000-0000-0000-11010000000a', 'deal_stale', '00000000-0000-0000-0000-110700000002',
        '00000000-0000-0000-0000-110000000002', now() + interval '1 day') $$,
  '42501', NULL,
  'a broker cannot insert a snooze directly'
);

-- Another agency's manager sees nothing and ends nothing.
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000003');
SELECT is_empty($$ SELECT 1 FROM exception_snoozes $$, 'another agency''s manager reads none of the snoozes');
SELECT throws_ok(
  $$ SELECT end_exception_snooze((SELECT id FROM exception_snoozes LIMIT 1)) $$,
  'P0001', 'ExceptionsPage.snooze.errors.notFound',
  'another agency''s manager cannot end a snooze'
);

-- "Върни сега" ends the open snooze at once; it ends only once.
SELECT pg_temp.act_as('00000000-0000-0000-0000-110000000001');
SELECT lives_ok(
  $$ SELECT end_exception_snooze((SELECT id FROM exception_snoozes WHERE ended_at IS NULL AND opportunity_id = '00000000-0000-0000-0000-110700000001')) $$,
  'a manager ends the open snooze'
);
SELECT is_empty(
  $$ SELECT 1 FROM exception_snoozes WHERE ended_at IS NULL $$,
  'no snooze is open after "Върни сега"'
);
SELECT throws_ok(
  $$ UPDATE exception_snoozes SET ended_at = now() WHERE opportunity_id = '00000000-0000-0000-0000-110700000001' $$,
  'P0001', 'ExceptionsPage.snooze.errors.ended',
  'an ended snooze cannot be ended again'
);

-- Snoozes go with their deal.
SELECT lives_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000002', 'deal_stale', now() + interval '1 day', NULL) $$,
  'the doomed deal is snoozed'
);
RESET ROLE;
DELETE FROM opportunities WHERE id = '00000000-0000-0000-0000-110700000002';
SELECT is_empty(
  $$ SELECT 1 FROM exception_snoozes WHERE opportunity_id = '00000000-0000-0000-0000-110700000002' $$,
  'deleting the deal deletes its snoozes'
);

SET ROLE anon;
SELECT throws_ok($$ SELECT count(*) FROM exception_rules $$, '42501', NULL, 'anon cannot read exception_rules');
SELECT throws_ok($$ SELECT count(*) FROM exception_snoozes $$, '42501', NULL, 'anon cannot read exception_snoozes');
SELECT throws_ok(
  $$ SELECT snooze_exception('00000000-0000-0000-0000-110700000001', 'deal_stale', now() + interval '1 day', NULL) $$,
  '42501', NULL,
  'anon cannot call snooze_exception'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
