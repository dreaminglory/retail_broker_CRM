BEGIN;
SELECT plan(31);

-- data-history (AD-068): deactivate_member hands a leaver's open work to another member in one
-- transaction. Setup as the superuser. Ids: 108 + kind + n.
--   users: 1 owner, 2 manager, 3 broker (leaver), 4 broker (keeps work), 5 deactivated broker,
--          6 second owner, 9 member of the other agency.
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-108000000001', 'owner@ho1.example',   '{"display_name": "Olga Owner"}'),
  ('00000000-0000-0000-0000-108000000002', 'manager@ho1.example', '{"display_name": "Mila Manager"}'),
  ('00000000-0000-0000-0000-108000000003', 'leaver@ho1.example',  '{"display_name": "Lazar Leaver"}'),
  ('00000000-0000-0000-0000-108000000004', 'keeper@ho1.example',  '{"display_name": "Kalina Keeper"}'),
  ('00000000-0000-0000-0000-108000000005', 'gone@ho1.example',    '{"display_name": "Gone Broker"}'),
  ('00000000-0000-0000-0000-108000000006', 'owner2@ho1.example',  '{"display_name": "Second Owner"}'),
  ('00000000-0000-0000-0000-108000000009', 'other@ho2.example',   '{"display_name": "Other Agency"}');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-10810000000a', 'Handover 1', 'handover-1'),
  ('00000000-0000-0000-0000-10810000000b', 'Handover 2', 'handover-2');

INSERT INTO agency_memberships (id, agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-108200000001', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000001', 'owner',   'active'),
  ('00000000-0000-0000-0000-108200000002', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000002', 'manager', 'active'),
  ('00000000-0000-0000-0000-108200000003', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000003', 'broker',  'active'),
  ('00000000-0000-0000-0000-108200000004', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000004', 'broker',  'active'),
  ('00000000-0000-0000-0000-108200000005', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000005', 'broker',  'deactivated'),
  ('00000000-0000-0000-0000-108200000006', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000006', 'owner',   'active'),
  ('00000000-0000-0000-0000-108200000009', '00000000-0000-0000-0000-10810000000b', '00000000-0000-0000-0000-108000000009', 'owner',   'active');

INSERT INTO stages (id, agency_id, name, sort_order) VALUES
  ('00000000-0000-0000-0000-108300000001', '00000000-0000-0000-0000-10810000000a', 'New', 1);

-- The leaver's work: open and closed of each kind. The keeper owns one open deal of their own.
INSERT INTO opportunities (id, agency_id, title, type, stage_id, assigned_to, status) VALUES
  ('00000000-0000-0000-0000-108400000001', '00000000-0000-0000-0000-10810000000a', 'Open 1', 'buyer', '00000000-0000-0000-0000-108300000001', '00000000-0000-0000-0000-108000000003', 'active'),
  ('00000000-0000-0000-0000-108400000002', '00000000-0000-0000-0000-10810000000a', 'Open 2', 'seller', '00000000-0000-0000-0000-108300000001', '00000000-0000-0000-0000-108000000003', 'active'),
  ('00000000-0000-0000-0000-108400000003', '00000000-0000-0000-0000-10810000000a', 'Won', 'buyer', '00000000-0000-0000-0000-108300000001', '00000000-0000-0000-0000-108000000003', 'won'),
  ('00000000-0000-0000-0000-108400000004', '00000000-0000-0000-0000-10810000000a', 'Nurture', 'buyer', '00000000-0000-0000-0000-108300000001', '00000000-0000-0000-0000-108000000003', 'nurture'),
  ('00000000-0000-0000-0000-108400000005', '00000000-0000-0000-0000-10810000000a', 'Keeper deal', 'buyer', '00000000-0000-0000-0000-108300000001', '00000000-0000-0000-0000-108000000004', 'active');

INSERT INTO inquiries (id, agency_id, assigned_to, status, caller_name) VALUES
  ('00000000-0000-0000-0000-108500000001', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000003', 'new', 'New one'),
  ('00000000-0000-0000-0000-108500000002', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000003', 'contacted', 'Contacted one'),
  ('00000000-0000-0000-0000-108500000003', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000003', 'dismissed', 'Dismissed one');

INSERT INTO properties (id, agency_id, code, type, settlement_id, assigned_to, status) VALUES
  ('00000000-0000-0000-0000-108600000001', '00000000-0000-0000-0000-10810000000a', 1, 'garage', (SELECT id FROM settlements ORDER BY id LIMIT 1), '00000000-0000-0000-0000-108000000003', 'active'),
  ('00000000-0000-0000-0000-108600000002', '00000000-0000-0000-0000-10810000000a', 2, 'garage', (SELECT id FROM settlements ORDER BY id LIMIT 1), '00000000-0000-0000-0000-108000000003', 'archived');

INSERT INTO tasks (id, agency_id, opportunity_id, title, due_at, task_type, assigned_to, status) VALUES
  ('00000000-0000-0000-0000-108700000001', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108400000001', 'Pending on deal', now() + interval '1 day', 'call', '00000000-0000-0000-0000-108000000003', 'pending'),
  ('00000000-0000-0000-0000-108700000002', '00000000-0000-0000-0000-10810000000a', NULL, 'Pending alone', now() + interval '2 days', 'other', '00000000-0000-0000-0000-108000000003', 'pending'),
  ('00000000-0000-0000-0000-108700000003', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108400000001', 'Done', now() - interval '1 day', 'call', '00000000-0000-0000-0000-108000000003', 'completed'),
  -- Section 4: the keeper's deal has her pending task, a colleague's pending task and her done task.
  ('00000000-0000-0000-0000-108700000004', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108400000005', 'Keeper call', now() + interval '1 day', 'call', '00000000-0000-0000-0000-108000000004', 'pending'),
  ('00000000-0000-0000-0000-108700000005', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108400000005', 'Colleague visit', now() + interval '2 days', 'viewing', '00000000-0000-0000-0000-108000000001', 'pending'),
  ('00000000-0000-0000-0000-108700000006', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108400000005', 'Keeper done', now() - interval '1 day', 'call', '00000000-0000-0000-0000-108000000004', 'completed');

-- Leaver's work as one fingerprint, to check "nothing changed" after a refused call.
CREATE TEMP VIEW leaver_work AS
  SELECT (SELECT count(*) FROM opportunities WHERE assigned_to = '00000000-0000-0000-0000-108000000003')
       + (SELECT count(*) FROM inquiries WHERE assigned_to = '00000000-0000-0000-0000-108000000003')
       + (SELECT count(*) FROM properties WHERE assigned_to = '00000000-0000-0000-0000-108000000003')
       + (SELECT count(*) FROM tasks WHERE assigned_to = '00000000-0000-0000-0000-108000000003') AS n;
GRANT SELECT ON leaver_work TO authenticated;

CREATE FUNCTION pg_temp.as_user(p_user TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

SET ROLE authenticated;

-- ── Section 1: who may, and with whom (AC-10) ───────────────────────────────

SELECT pg_temp.as_user('00000000-0000-0000-0000-108000000002');
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000003', '00000000-0000-0000-0000-108000000002') $$,
  'P0001', 'errors.forbidden', 'a manager cannot deactivate a member'
);
SELECT pg_temp.as_user('00000000-0000-0000-0000-108000000004');
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000003', '00000000-0000-0000-0000-108000000004') $$,
  'P0001', 'errors.forbidden', 'a broker cannot deactivate a member'
);

SELECT pg_temp.as_user('00000000-0000-0000-0000-108000000001');
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000001', '00000000-0000-0000-0000-108000000002') $$,
  'P0001', 'errors.members.deactivate_self', 'an owner cannot deactivate themselves'
);
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000003', '00000000-0000-0000-0000-108000000005') $$,
  'P0001', 'errors.members.hand_to_invalid', 'work cannot go to a deactivated member'
);
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000003', '00000000-0000-0000-0000-108000000009') $$,
  'P0001', 'errors.members.hand_to_invalid', 'work cannot go to a member of another agency'
);
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000003', '00000000-0000-0000-0000-108000000003') $$,
  'P0001', 'errors.members.hand_to_invalid', 'work cannot go to the leaver'
);
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000009', NULL) $$,
  'P0001', 'errors.not_found', 'a membership of another agency is not found'
);
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000005', NULL) $$,
  'P0001', 'errors.members.not_active', 'an already deactivated member cannot be deactivated again'
);
SELECT is((SELECT n FROM leaver_work), 12::bigint, 'refused calls change nothing (4 deals, 3 inquiries, 2 properties, 3 tasks)');
SELECT is(
  (SELECT status FROM agency_memberships WHERE id = '00000000-0000-0000-0000-108200000003'),
  'active', 'the leaver is still active after refused calls'
);

-- ── Section 2: the handover (AC-9) ──────────────────────────────────────────

SELECT is(
  deactivate_member('00000000-0000-0000-0000-108200000003', '00000000-0000-0000-0000-108000000002'),
  '{"deals": 2, "inquiries": 2, "properties": 1, "tasks": 2}'::jsonb,
  'returns the counts moved per kind (active deals, new and contacted inquiries, AD-068)'
);
SELECT is(
  (SELECT status FROM agency_memberships WHERE id = '00000000-0000-0000-0000-108200000003'),
  'deactivated', 'the leaver is deactivated'
);
SELECT results_eq(
  $$ SELECT title FROM opportunities WHERE assigned_to = '00000000-0000-0000-0000-108000000002' ORDER BY title $$,
  $$ VALUES ('Open 1'::text), ('Open 2') $$,
  'active deals moved to the manager'
);
SELECT results_eq(
  $$ SELECT
       (SELECT string_agg(title, ', ' ORDER BY title) FROM opportunities WHERE assigned_to = '00000000-0000-0000-0000-108000000003'),
       (SELECT caller_name FROM inquiries WHERE assigned_to = '00000000-0000-0000-0000-108000000003'),
       (SELECT status FROM properties WHERE assigned_to = '00000000-0000-0000-0000-108000000003'),
       (SELECT title FROM tasks WHERE assigned_to = '00000000-0000-0000-0000-108000000003') $$,
  $$ VALUES ('Nurture, Won'::text, 'Dismissed one'::text, 'archived'::text, 'Done'::text) $$,
  'won and nurture deals, closed inquiries, archived properties and completed tasks stay'
);
SELECT is(
  (SELECT count(*)::int FROM tasks WHERE assigned_to = '00000000-0000-0000-0000-108000000002' AND status = 'pending'),
  2, 'pending tasks moved, with or without a deal'
);
SELECT is(
  (SELECT assigned_to FROM opportunities WHERE id = '00000000-0000-0000-0000-108400000005'),
  '00000000-0000-0000-0000-108000000004'::uuid, 'another member''s work is untouched'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log
   WHERE action = 'assignment_change' AND metadata->>'reason' = 'member_deactivated'
     AND metadata->>'old_name' = 'Lazar Leaver' AND metadata->>'new_name' = 'Mila Manager'),
  5, 'each moved deal, inquiry and property has an assignment row saying why'
);
SELECT is(
  (SELECT performed_by FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-108400000001' AND action = 'assignment_change'),
  '00000000-0000-0000-0000-108000000001'::uuid, 'the owner is the performer'
);

-- The reason is cleared when the RPC returns: a later change in the same transaction has none.
UPDATE opportunities SET assigned_to = '00000000-0000-0000-0000-108000000004' WHERE id = '00000000-0000-0000-0000-108400000002';
SELECT is(
  (SELECT metadata ? 'reason' FROM audit_log
   WHERE entity_id = '00000000-0000-0000-0000-108400000002' AND action = 'assignment_change'
     AND new_value = '00000000-0000-0000-0000-108000000004'),
  false, 'the reason does not leak past the handover'
);

-- ── Section 3: keep it with them; owners and tenancy ────────────────────────

SELECT is(
  deactivate_member('00000000-0000-0000-0000-108200000004', NULL),
  '{"deals": 0, "inquiries": 0, "properties": 0, "tasks": 0}'::jsonb,
  'no hand-to: deactivates and moves nothing'
);
SELECT is(
  (SELECT assigned_to FROM opportunities WHERE id = '00000000-0000-0000-0000-108400000005'),
  '00000000-0000-0000-0000-108000000004'::uuid, 'the work stays with them'
);

-- Another owner can be deactivated: the caller is an active owner, so one always remains.
SELECT is(
  (deactivate_member('00000000-0000-0000-0000-108200000006', NULL))->>'deals',
  '0', 'an owner can deactivate another owner'
);

SELECT pg_temp.as_user('00000000-0000-0000-0000-108000000009');
SELECT throws_ok(
  $$ SELECT deactivate_member('00000000-0000-0000-0000-108200000002', NULL) $$,
  'P0001', 'errors.not_found', 'another agency''s owner cannot deactivate our member'
);

-- ── Section 4: tasks follow a deal reassigned from a deactivated owner (AD-068, A4) ──

SELECT pg_temp.as_user('00000000-0000-0000-0000-108000000001');
-- The keeper was deactivated in section 3 and kept her deal; reassigning it moves her pending task.
UPDATE opportunities SET assigned_to = '00000000-0000-0000-0000-108000000002'
WHERE id = '00000000-0000-0000-0000-108400000005';
SELECT results_eq(
  $$ SELECT title, assigned_to FROM tasks WHERE opportunity_id = '00000000-0000-0000-0000-108400000005' ORDER BY title $$,
  $$ VALUES ('Colleague visit'::text, '00000000-0000-0000-0000-108000000001'::uuid),
            ('Keeper call', '00000000-0000-0000-0000-108000000002'::uuid),
            ('Keeper done', '00000000-0000-0000-0000-108000000004'::uuid) $$,
  'her pending task moves to the new owner; a colleague''s task and her completed task stay'
);
SELECT is(
  (SELECT next_action_at FROM opportunities WHERE id = '00000000-0000-0000-0000-108400000005'),
  (SELECT min(due_at) FROM tasks WHERE opportunity_id = '00000000-0000-0000-0000-108400000005' AND status = 'pending'),
  'next_action_at still follows the pending tasks'
);

-- An active owner's deal reassigned: their tasks stay theirs (the existing behaviour).
UPDATE opportunities SET assigned_to = '00000000-0000-0000-0000-108000000001'
WHERE id = '00000000-0000-0000-0000-108400000001';
SELECT is(
  (SELECT assigned_to FROM tasks WHERE id = '00000000-0000-0000-0000-108700000001'),
  '00000000-0000-0000-0000-108000000002'::uuid,
  'tasks stay with an active previous owner'
);

-- Unassigning a deactivated owner's deal leaves their tasks where they are.
RESET ROLE;
UPDATE opportunities SET assigned_to = '00000000-0000-0000-0000-108000000003'
WHERE id = '00000000-0000-0000-0000-108400000003';
INSERT INTO tasks (id, agency_id, opportunity_id, title, due_at, task_type, assigned_to, status) VALUES
  ('00000000-0000-0000-0000-108700000007', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108400000003', 'Leaver follow-up', now() + interval '1 day', 'other', '00000000-0000-0000-0000-108000000003', 'pending');
SET ROLE authenticated;
UPDATE opportunities SET assigned_to = NULL WHERE id = '00000000-0000-0000-0000-108400000003';
SELECT is(
  (SELECT assigned_to FROM tasks WHERE id = '00000000-0000-0000-0000-108700000007'),
  '00000000-0000-0000-0000-108000000003'::uuid,
  'unassigning moves no task'
);

-- ── Section 5: tasks follow an inquiry or property reassigned from a deactivated owner ──
-- User 5 was deactivated before this module; their inquiry and property kept their tasks.
RESET ROLE;
INSERT INTO inquiries (id, agency_id, assigned_to, status, caller_name) VALUES
  ('00000000-0000-0000-0000-108500000004', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108000000005', 'new', 'Gone caller');
INSERT INTO properties (id, agency_id, code, type, settlement_id, assigned_to, status) VALUES
  ('00000000-0000-0000-0000-108600000003', '00000000-0000-0000-0000-10810000000a', 3, 'garage', (SELECT id FROM settlements ORDER BY id LIMIT 1), '00000000-0000-0000-0000-108000000005', 'active');
INSERT INTO tasks (id, agency_id, inquiry_id, property_id, title, due_at, task_type, assigned_to, status) VALUES
  ('00000000-0000-0000-0000-108700000008', '00000000-0000-0000-0000-10810000000a', '00000000-0000-0000-0000-108500000004', NULL, 'Gone call back', now() + interval '1 day', 'call', '00000000-0000-0000-0000-108000000005', 'pending'),
  ('00000000-0000-0000-0000-108700000009', '00000000-0000-0000-0000-10810000000a', NULL, '00000000-0000-0000-0000-108600000003', 'Gone photos', now() + interval '1 day', 'other', '00000000-0000-0000-0000-108000000005', 'pending'),
  ('00000000-0000-0000-0000-10870000000a', '00000000-0000-0000-0000-10810000000a', NULL, '00000000-0000-0000-0000-108600000003', 'Gone done', now() - interval '1 day', 'other', '00000000-0000-0000-0000-108000000005', 'completed');
SET ROLE authenticated;
SELECT pg_temp.as_user('00000000-0000-0000-0000-108000000001');

UPDATE inquiries SET assigned_to = '00000000-0000-0000-0000-108000000002'
WHERE id = '00000000-0000-0000-0000-108500000004';
SELECT is(
  (SELECT assigned_to FROM tasks WHERE id = '00000000-0000-0000-0000-108700000008'),
  '00000000-0000-0000-0000-108000000002'::uuid,
  'an inquiry reassigned from a deactivated owner takes their pending task'
);

UPDATE properties SET assigned_to = '00000000-0000-0000-0000-108000000002'
WHERE id = '00000000-0000-0000-0000-108600000003';
SELECT results_eq(
  $$ SELECT title, assigned_to FROM tasks WHERE property_id = '00000000-0000-0000-0000-108600000003' ORDER BY title $$,
  $$ VALUES ('Gone done'::text, '00000000-0000-0000-0000-108000000005'::uuid),
            ('Gone photos', '00000000-0000-0000-0000-108000000002'::uuid) $$,
  'a property reassigned from a deactivated owner takes their pending task; the completed one stays'
);

-- An active owner's property reassigned: the task stays with them.
UPDATE properties SET assigned_to = '00000000-0000-0000-0000-108000000001'
WHERE id = '00000000-0000-0000-0000-108600000003';
SELECT is(
  (SELECT assigned_to FROM tasks WHERE id = '00000000-0000-0000-0000-108700000009'),
  '00000000-0000-0000-0000-108000000002'::uuid,
  'tasks stay with an active previous property owner'
);

RESET ROLE;
SELECT ok(
  NOT has_function_privilege('anon', 'public.deactivate_member(uuid, uuid)', 'EXECUTE'),
  'anon cannot execute deactivate_member'
);

SELECT * FROM finish();
ROLLBACK;
