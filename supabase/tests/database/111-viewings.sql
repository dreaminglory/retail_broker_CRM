-- spec: property-deals (AD-073). Viewings: schema, RLS, schedule_viewing, the task sync and audit.
BEGIN;
SELECT plan(87);

-- Setup as the superuser. Ids: 111 + kind + n.
--   users     ...111000000001 broker A, ...02 broker A2, ...03 manager A, ...04 broker B
--   agencies  ...11110000000a / b
--   contacts  ...111200000001 buyer A, ...02 owner A, ...03 buyer B
--   deals     ...111300000001 buyer A, ...02 seller A, ...03 tenant A, ...04 buyer B
--   props     ...111400000001 sale active, ...02 archived, ...03 rent only, ...04 sale reserved,
--             ...05 closed sale only, ...06 B sale active
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-111000000001', 'broker@vw1.example'),
  ('00000000-0000-0000-0000-111000000002', 'broker2@vw1.example'),
  ('00000000-0000-0000-0000-111000000003', 'manager@vw1.example'),
  ('00000000-0000-0000-0000-111000000004', 'broker@vw2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-11110000000a', 'Viewings 1', 'viewings-1'),
  ('00000000-0000-0000-0000-11110000000b', 'Viewings 2', 'viewings-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111000000001', 'broker', 'active'),
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111000000003', 'manager', 'active'),
  ('00000000-0000-0000-0000-11110000000b', '00000000-0000-0000-0000-111000000004', 'broker', 'active');

SELECT seed_agency_defaults('00000000-0000-0000-0000-11110000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-11110000000b');

INSERT INTO contacts (id, agency_id, first_name, display_name, type) VALUES
  ('00000000-0000-0000-0000-111200000001', '00000000-0000-0000-0000-11110000000a', 'Buyer', 'Buyer', 'person'),
  ('00000000-0000-0000-0000-111200000002', '00000000-0000-0000-0000-11110000000a', 'Owner', 'Owner', 'person'),
  ('00000000-0000-0000-0000-111200000003', '00000000-0000-0000-0000-11110000000b', 'Buyer B', 'Buyer B', 'person');

INSERT INTO opportunities (id, agency_id, title, type, primary_contact_id, assigned_to, status, stage_id)
SELECT o.id::uuid, o.agency_id::uuid, o.title, o.type, o.contact::uuid, o.owner::uuid, 'active',
       (SELECT id FROM stages s WHERE s.agency_id = o.agency_id::uuid ORDER BY sort_order LIMIT 1)
FROM (VALUES
  ('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-11110000000a', 'Buyer A', 'buyer', '00000000-0000-0000-0000-111200000001', '00000000-0000-0000-0000-111000000001'),
  ('00000000-0000-0000-0000-111300000002', '00000000-0000-0000-0000-11110000000a', 'Seller A', 'seller', '00000000-0000-0000-0000-111200000002', '00000000-0000-0000-0000-111000000001'),
  ('00000000-0000-0000-0000-111300000003', '00000000-0000-0000-0000-11110000000a', 'Tenant A', 'tenant', '00000000-0000-0000-0000-111200000001', '00000000-0000-0000-0000-111000000001'),
  ('00000000-0000-0000-0000-111300000004', '00000000-0000-0000-0000-11110000000b', 'Buyer B', 'buyer', '00000000-0000-0000-0000-111200000003', '00000000-0000-0000-0000-111000000004'),
  ('00000000-0000-0000-0000-111300000005', '00000000-0000-0000-0000-11110000000a', 'Lost A', 'buyer', '00000000-0000-0000-0000-111200000001', '00000000-0000-0000-0000-111000000001')
) AS o(id, agency_id, title, type, contact, owner);

INSERT INTO properties (id, agency_id, code, type, settlement_id, status) VALUES
  ('00000000-0000-0000-0000-111400000001', '00000000-0000-0000-0000-11110000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'),
  ('00000000-0000-0000-0000-111400000002', '00000000-0000-0000-0000-11110000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'),
  ('00000000-0000-0000-0000-111400000003', '00000000-0000-0000-0000-11110000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'),
  ('00000000-0000-0000-0000-111400000004', '00000000-0000-0000-0000-11110000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'),
  ('00000000-0000-0000-0000-111400000005', '00000000-0000-0000-0000-11110000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'),
  ('00000000-0000-0000-0000-111400000006', '00000000-0000-0000-0000-11110000000b', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'),
  ('00000000-0000-0000-0000-111400000007', '00000000-0000-0000-0000-11110000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'),
  ('00000000-0000-0000-0000-111400000008', '00000000-0000-0000-0000-11110000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active');

INSERT INTO listings (agency_id, property_id, offer_type, price, status) VALUES
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111400000001', 'sale', 235000, 'active'),
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111400000002', 'sale', 100000, 'active'),
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111400000003', 'rent', 700, 'active'),
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111400000004', 'sale', 150000, 'reserved'),
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111400000005', 'sale', 90000, 'closed'),
  ('00000000-0000-0000-0000-11110000000b', '00000000-0000-0000-0000-111400000006', 'sale', 200000, 'active'),
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111400000007', 'sale', 120000, 'active'),
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111400000008', 'sale', 110000, 'active');

-- Review fixes: deal 5 is closed; property 8 is a rejected candidate of deal 1.
UPDATE opportunities SET status = 'lost' WHERE id = '00000000-0000-0000-0000-111300000005';
INSERT INTO opportunity_properties (agency_id, opportunity_id, property_id, relation, status, rejected_reason) VALUES
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000008',
   'candidate', 'rejected', 'Too far');

UPDATE properties SET status = 'archived' WHERE id = '00000000-0000-0000-0000-111400000002';

INSERT INTO property_parties (agency_id, property_id, contact_id, role) VALUES
  ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111400000001', '00000000-0000-0000-0000-111200000002', 'owner');

CREATE FUNCTION pg_temp.act_as(p_user TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',
    format('{"sub": "00000000-0000-0000-0000-%s", "role": "authenticated"}', p_user), true);
  SET ROLE authenticated;
END;
$$;

-- ── Schema ───────────────────────────────────────────────────────────────────

SELECT has_table('viewings', 'viewings exists');
SELECT has_table('viewing_attendees', 'viewing_attendees exists');
SELECT col_is_unique('viewings', 'task_id', 'one viewing per task');

-- ── AC-1: schedule ───────────────────────────────────────────────────────────

SELECT pg_temp.act_as('111000000001');

SELECT set_config('test.v1', schedule_viewing(
  '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
  date_trunc('hour', now()) + interval '1 day 11 hours', 45, NULL,
  '[{"contact_id": "00000000-0000-0000-0000-111200000001", "role": "client"},
    {"contact_id": "00000000-0000-0000-0000-111200000002", "role": "owner"}]'::jsonb,
  'Оглед #1')::text, true);

SELECT is(
  (SELECT count(*)::int FROM viewings WHERE opportunity_id = '00000000-0000-0000-0000-111300000001'),
  1, 'scheduling creates one viewing'
);
SELECT results_eq(
  $$ SELECT t.task_type, t.status, t.property_id, t.assigned_to, t.due_at = v.scheduled_at, t.title
     FROM viewings v JOIN tasks t ON t.id = v.task_id WHERE v.id = current_setting('test.v1')::uuid $$,
  $$ VALUES ('viewing'::text, 'pending'::text, '00000000-0000-0000-0000-111400000001'::uuid,
             '00000000-0000-0000-0000-111000000001'::uuid, true, 'Оглед #1'::text) $$,
  'its task is a pending viewing task on the property, for the caller, at the viewing time'
);
SELECT is(
  (SELECT count(*)::int FROM tasks WHERE opportunity_id = '00000000-0000-0000-0000-111300000001'),
  1, 'and exactly one task'
);
SELECT results_eq(
  $$ SELECT relation, status, source FROM opportunity_properties
     WHERE opportunity_id = '00000000-0000-0000-0000-111300000001' AND property_id = '00000000-0000-0000-0000-111400000001' $$,
  $$ VALUES ('candidate'::text, 'candidate'::text, 'viewing'::text) $$,
  'a missing candidate link is created from the viewing'
);
SELECT is(
  (SELECT next_action_at FROM opportunities WHERE id = '00000000-0000-0000-0000-111300000001'),
  (SELECT scheduled_at FROM viewings WHERE id = current_setting('test.v1')::uuid),
  'the deal''s next action is the viewing time'
);
SELECT results_eq(
  $$ SELECT contact_id, role FROM viewing_attendees WHERE viewing_id = current_setting('test.v1')::uuid ORDER BY role $$,
  $$ VALUES ('00000000-0000-0000-0000-111200000001'::uuid, 'client'::text),
            ('00000000-0000-0000-0000-111200000002'::uuid, 'owner'::text) $$,
  'the attendees are the buyer and the owner'
);
SELECT results_eq(
  $$ SELECT action, metadata->>'opportunity_id', metadata->>'property_id' FROM audit_log
     WHERE entity_type = 'viewing' AND entity_id = current_setting('test.v1')::uuid $$,
  $$ VALUES ('created'::text, '00000000-0000-0000-0000-111300000001'::text, '00000000-0000-0000-0000-111400000001'::text) $$,
  'scheduling is audited once, with the deal and the property'
);

-- No attendees: the primary contact as client; a reserved listing counts as open; a tenant
-- deal needs a rent listing; another member can be the broker.
SELECT set_config('test.v2', schedule_viewing(
  '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000004',
  now() + interval '2 days', 30, '00000000-0000-0000-0000-111000000002', NULL, 'Оглед #2')::text, true);
SELECT results_eq(
  $$ SELECT contact_id, role FROM viewing_attendees WHERE viewing_id = current_setting('test.v2')::uuid $$,
  $$ VALUES ('00000000-0000-0000-0000-111200000001'::uuid, 'client'::text) $$,
  'with no attendees the deal''s primary contact is the client'
);
SELECT is(
  (SELECT assigned_to FROM viewings WHERE id = current_setting('test.v2')::uuid),
  '00000000-0000-0000-0000-111000000002'::uuid, 'another member can show it'
);
SELECT lives_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000003', '00000000-0000-0000-0000-111400000003',
       now() + interval '3 days', 45, NULL, '[]'::jsonb, 'Rent viewing') $$,
  'a tenant deal views a rent listing'
);
SELECT lives_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
       now() + interval '4 days', 45, NULL,
       '[{"user_id": "00000000-0000-0000-0000-111000000002", "role": "co_broker"}]'::jsonb, 'Second viewing') $$,
  'a second viewing of a linked property keeps the link; a member attends as co-broker'
);

-- ── AC-2: refusals ───────────────────────────────────────────────────────────

SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000002', '00000000-0000-0000-0000-111400000001',
       now() + interval '1 day', 45, NULL, NULL, 'x') $$,
  'P0001', 'errors.viewing.deal_type', 'a seller deal is refused'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000002',
       now() + interval '1 day', 45, NULL, NULL, 'x') $$,
  'P0001', 'properties.errors.archived', 'an archived property is refused'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000003',
       now() + interval '1 day', 45, NULL, NULL, 'x') $$,
  'P0001', 'errors.viewing.no_open_listing', 'a buyer deal on a rent-only property is refused'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000005',
       now() + interval '1 day', 45, NULL, NULL, 'x') $$,
  'P0001', 'errors.viewing.no_open_listing', 'a property whose listing is closed is refused'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
       now() + interval '1 day', 45, '00000000-0000-0000-0000-111000000004', NULL, 'x') $$,
  'P0001', 'errors.assignee_not_member', 'a broker from another agency is refused'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
       now() + interval '1 day', 45, NULL, '[{"contact_id": "00000000-0000-0000-0000-111200000001", "user_id": "00000000-0000-0000-0000-111000000001", "role": "client"}]'::jsonb, 'x') $$,
  'P0001', 'errors.viewing.attendee', 'an attendee with both a contact and a user is refused'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
       now() + interval '1 day', 45, NULL, NULL, '  ') $$,
  'P0001', 'errors.viewing.title', 'an empty title is refused'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000004', '00000000-0000-0000-0000-111400000006',
       now() + interval '1 day', 45, NULL, NULL, 'x') $$,
  'P0001', 'errors.not_found', 'another agency''s deal is not found'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
       now() + interval '1 day', 300, NULL, NULL, 'x') $$,
  '23514', NULL, 'a duration over 240 minutes is refused'
);

-- ── AC-2: the task drives the viewing ────────────────────────────────────────

UPDATE tasks SET due_at = date_trunc('hour', now()) + interval '1 day 14 hours'
WHERE id = (SELECT task_id FROM viewings WHERE id = current_setting('test.v1')::uuid);
SELECT is(
  (SELECT scheduled_at FROM viewings WHERE id = current_setting('test.v1')::uuid),
  date_trunc('hour', now()) + interval '1 day 14 hours', 'moving the task moves the viewing'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = current_setting('test.v1')::uuid AND field_name = 'scheduled_at'),
  1, 'the move is audited once'
);
SELECT is(
  (SELECT next_action_at FROM opportunities WHERE id = '00000000-0000-0000-0000-111300000001'),
  date_trunc('hour', now()) + interval '1 day 14 hours', 'and the deal''s next action follows'
);

UPDATE tasks SET assigned_to = '00000000-0000-0000-0000-111000000003'
WHERE id = (SELECT task_id FROM viewings WHERE id = current_setting('test.v1')::uuid);
SELECT is(
  (SELECT assigned_to FROM viewings WHERE id = current_setting('test.v1')::uuid),
  '00000000-0000-0000-0000-111000000003'::uuid, 'reassigning the task reassigns the viewing'
);
SELECT is(
  (SELECT metadata->>'new_email' FROM audit_log WHERE entity_id = current_setting('test.v1')::uuid AND action = 'assignment_change'),
  'manager@vw1.example', 'the reassignment is audited with the names'
);

SELECT throws_ok(
  $$ UPDATE tasks SET status = 'completed', outcome = 'Went fine', completed_at = now()
     WHERE id = (SELECT task_id FROM viewings WHERE id = current_setting('test.v1')::uuid) $$,
  'P0001', 'errors.viewing.complete_through_viewing', 'a plain completion of the viewing task is refused'
);
SELECT throws_ok(
  $$ UPDATE tasks SET property_id = '00000000-0000-0000-0000-111400000004'
     WHERE id = (SELECT task_id FROM viewings WHERE id = current_setting('test.v1')::uuid) $$,
  'P0001', 'errors.viewing.task_locked', 'the task''s property can''t change'
);
SELECT throws_ok(
  $$ UPDATE tasks SET task_type = 'call'
     WHERE id = (SELECT task_id FROM viewings WHERE id = current_setting('test.v1')::uuid) $$,
  'P0001', 'errors.viewing.task_locked', 'the task''s type can''t change'
);
SELECT throws_ok(
  $$ UPDATE viewings SET scheduled_at = now() + interval '9 days' WHERE id = current_setting('test.v1')::uuid $$,
  'P0001', 'errors.viewing.move_through_task', 'the viewing time can''t move apart from its task'
);
SELECT throws_ok(
  $$ UPDATE viewings SET migrated = true WHERE id = current_setting('test.v1')::uuid $$,
  '42501', NULL, 'members can''t write migrated'
);
SELECT throws_ok(
  $$ INSERT INTO viewings (agency_id, opportunity_id, property_id, task_id, scheduled_at)
     SELECT agency_id, opportunity_id, property_id, id, due_at FROM tasks
     WHERE id = (SELECT task_id FROM viewings WHERE id = current_setting('test.v1')::uuid) $$,
  '23505', NULL, 'a task gets one viewing only'
);

UPDATE tasks SET status = 'cancelled', outcome = 'Client ill'
WHERE id = (SELECT task_id FROM viewings WHERE id = current_setting('test.v2')::uuid);
SELECT results_eq(
  $$ SELECT status, cancel_reason FROM viewings WHERE id = current_setting('test.v2')::uuid $$,
  $$ VALUES ('cancelled'::text, 'Client ill'::text) $$,
  'cancelling the task cancels the viewing with the outcome as the reason'
);
SELECT results_eq(
  $$ SELECT old_value, new_value, metadata->>'cancel_reason' FROM audit_log
     WHERE entity_id = current_setting('test.v2')::uuid AND action = 'status_change' $$,
  $$ VALUES ('scheduled'::text, 'cancelled'::text, 'Client ill'::text) $$,
  'the cancellation is audited once with the reason'
);
SELECT throws_ok(
  $$ UPDATE tasks SET status = 'pending'
     WHERE id = (SELECT task_id FROM viewings WHERE id = current_setting('test.v2')::uuid) $$,
  'P0001', 'errors.viewing.task_locked', 'a cancelled viewing task can''t be reopened'
);
SELECT throws_ok(
  $$ UPDATE viewings SET feedback = 'late' WHERE id = current_setting('test.v2')::uuid $$,
  'P0001', 'errors.viewing.closed', 'a cancelled viewing is read-only'
);

-- A viewing task without a viewing stays a plain task.
INSERT INTO tasks (id, agency_id, opportunity_id, property_id, title, task_type, due_at, assigned_to)
VALUES ('00000000-0000-0000-0000-111500000001', '00000000-0000-0000-0000-11110000000a',
        '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000004',
        'Legacy viewing', 'viewing', now() + interval '1 day', '00000000-0000-0000-0000-111000000001');
SELECT lives_ok(
  $$ UPDATE tasks SET status = 'completed', outcome = 'ok', completed_at = now()
     WHERE id = '00000000-0000-0000-0000-111500000001' $$,
  'a viewing task without a viewing completes as before'
);

-- ── AC-10: RLS ───────────────────────────────────────────────────────────────

DELETE FROM viewings WHERE id = current_setting('test.v1')::uuid;
SELECT is(
  (SELECT count(*)::int FROM viewings WHERE id = current_setting('test.v1')::uuid),
  1, 'a broker can''t delete a viewing'
);
DELETE FROM viewing_attendees WHERE viewing_id = current_setting('test.v1')::uuid;
SELECT is(
  (SELECT count(*)::int FROM viewing_attendees WHERE viewing_id = current_setting('test.v1')::uuid),
  2, 'a broker can''t delete attendees'
);

SELECT pg_temp.act_as('111000000004');
SELECT is((SELECT count(*)::int FROM viewings), 0, 'Beta reads no Alpha viewings');
SELECT is((SELECT count(*)::int FROM viewing_attendees), 0, 'Beta reads no Alpha attendees');
UPDATE viewings SET feedback = 'x' WHERE id = current_setting('test.v1')::uuid;
SELECT pg_temp.act_as('111000000001');
SELECT is(
  (SELECT feedback FROM viewings WHERE id = current_setting('test.v1')::uuid),
  NULL, 'Beta can''t write an Alpha viewing'
);

SELECT pg_temp.act_as('111000000004');
SELECT throws_ok(
  $$ INSERT INTO viewing_attendees (agency_id, viewing_id, contact_id, role)
     VALUES ('00000000-0000-0000-0000-11110000000a', current_setting('test.v1')::uuid,
             '00000000-0000-0000-0000-111200000001', 'other') $$,
  '42501', NULL, 'Beta can''t add an attendee to an Alpha viewing'
);

RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
SET ROLE anon;
SELECT throws_ok($$ SELECT count(*) FROM viewings $$, '42501', NULL, 'anon reads no viewings');

-- C4: a merge moves attendees; a viewing both contacts attend keeps the winner's row.
SELECT pg_temp.act_as('111000000003');
SELECT merge_contacts('00000000-0000-0000-0000-11110000000a',
  '00000000-0000-0000-0000-111200000001', '00000000-0000-0000-0000-111200000002');
SELECT results_eq(
  $$ SELECT contact_id, role FROM viewing_attendees WHERE viewing_id = current_setting('test.v1')::uuid $$,
  $$ VALUES ('00000000-0000-0000-0000-111200000001'::uuid, 'client'::text) $$,
  'merging contacts moves viewing attendees without duplicates'
);

DELETE FROM viewings WHERE id = current_setting('test.v1')::uuid;
SELECT is(
  (SELECT count(*)::int FROM viewings WHERE id = current_setting('test.v1')::uuid),
  0, 'a manager can delete a viewing'
);
SELECT is(
  (SELECT count(*)::int FROM viewing_attendees WHERE viewing_id = current_setting('test.v1')::uuid),
  0, 'its attendees go with it'
);

-- ── Task 4: complete_viewing, cancel_viewing, L13 on viewings (AC-3) ─────────

SELECT pg_temp.act_as('111000000001');

SELECT set_config('test.done', schedule_viewing(
  '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
  now() + interval '5 days', 45, NULL, NULL, 'Done viewing')::text, true);
SELECT set_config('test.noshow', schedule_viewing(
  '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000007',
  now() + interval '5 days', 45, NULL, NULL, 'No-show viewing')::text, true);

SELECT throws_ok(
  $$ SELECT complete_viewing(current_setting('test.done')::uuid, 'done', NULL, 'x') $$,
  'P0001', 'errors.viewing.interest_required', 'a done viewing needs an interest'
);
SELECT throws_ok(
  $$ SELECT complete_viewing(current_setting('test.done')::uuid, 'cancelled', NULL, NULL) $$,
  'P0001', 'errors.viewing.status', 'complete_viewing only takes done or no_show'
);

SELECT lives_ok(
  $$ SELECT complete_viewing(current_setting('test.done')::uuid, 'done', 'high', '  Харесва му, иска паркомясто  ') $$,
  'a scheduled viewing completes as done'
);
SELECT results_eq(
  $$ SELECT status, interest, feedback, completed_at IS NOT NULL FROM viewings WHERE id = current_setting('test.done')::uuid $$,
  $$ VALUES ('done'::text, 'high'::text, 'Харесва му, иска паркомясто'::text, true) $$,
  'the viewing is done with the interest and the trimmed feedback'
);
SELECT results_eq(
  $$ SELECT t.status, t.outcome FROM tasks t JOIN viewings v ON v.task_id = t.id WHERE v.id = current_setting('test.done')::uuid $$,
  $$ VALUES ('completed'::text, 'viewings.outcome.done'::text) $$,
  'its task is completed with the outcome key'
);
SELECT is(
  (SELECT status FROM opportunity_properties WHERE opportunity_id = '00000000-0000-0000-0000-111300000001' AND property_id = '00000000-0000-0000-0000-111400000001'),
  'viewed', 'a done viewing marks the link viewed (L13)'
);
SELECT results_eq(
  $$ SELECT metadata->>'interest', metadata->>'feedback' FROM audit_log
     WHERE entity_id = current_setting('test.done')::uuid AND action = 'status_change' $$,
  $$ VALUES ('high'::text, 'Харесва му, иска паркомясто'::text) $$,
  'the completion is one audit row with the interest and the quote'
);
SELECT throws_ok(
  $$ SELECT complete_viewing(current_setting('test.done')::uuid, 'no_show', NULL, NULL) $$,
  'P0001', 'errors.viewing.closed', 'a finished viewing can''t be completed again'
);

SELECT lives_ok(
  $$ SELECT complete_viewing(current_setting('test.noshow')::uuid, 'no_show', 'high', 'ignored interest') $$,
  'a viewing completes as no-show'
);
SELECT results_eq(
  $$ SELECT v.status, v.interest, t.status, t.outcome FROM viewings v JOIN tasks t ON t.id = v.task_id
     WHERE v.id = current_setting('test.noshow')::uuid $$,
  $$ VALUES ('no_show'::text, NULL::text, 'completed'::text, 'viewings.outcome.noShow'::text) $$,
  'a no-show has no interest and completes its task'
);
SELECT is(
  (SELECT status FROM opportunity_properties WHERE opportunity_id = '00000000-0000-0000-0000-111300000001' AND property_id = '00000000-0000-0000-0000-111400000007'),
  'candidate', 'a no-show leaves the link a candidate (mark_property_viewed skips a task with a viewing)'
);

-- L13: an offered link stays offered after a done viewing.
UPDATE opportunity_properties SET status = 'offered'
WHERE opportunity_id = '00000000-0000-0000-0000-111300000003' AND property_id = '00000000-0000-0000-0000-111400000003';
SELECT set_config('test.offered', schedule_viewing(
  '00000000-0000-0000-0000-111300000003', '00000000-0000-0000-0000-111400000003',
  now() + interval '6 days', 45, NULL, NULL, 'Second look')::text, true);
SELECT complete_viewing(current_setting('test.offered')::uuid, 'done', 'medium', NULL);
SELECT is(
  (SELECT status FROM opportunity_properties WHERE opportunity_id = '00000000-0000-0000-0000-111300000003' AND property_id = '00000000-0000-0000-0000-111400000003'),
  'offered', 'a done viewing never moves an offered link back'
);

-- cancel_viewing cancels both, with the reason on the viewing and a key on the task.
SELECT set_config('test.cancel', schedule_viewing(
  '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000007',
  now() + interval '7 days', 45, NULL, NULL, 'To cancel')::text, true);
SELECT lives_ok(
  $$ SELECT cancel_viewing(current_setting('test.cancel')::uuid, '  Собственикът е в чужбина ') $$,
  'a scheduled viewing is cancelled'
);
SELECT results_eq(
  $$ SELECT v.status, v.cancel_reason, t.status, t.outcome FROM viewings v JOIN tasks t ON t.id = v.task_id
     WHERE v.id = current_setting('test.cancel')::uuid $$,
  $$ VALUES ('cancelled'::text, 'Собственикът е в чужбина'::text, 'cancelled'::text, 'viewings.outcome.cancelled'::text) $$,
  'the viewing and its task are cancelled'
);
SELECT throws_ok(
  $$ SELECT cancel_viewing(current_setting('test.cancel')::uuid, NULL) $$,
  'P0001', 'errors.viewing.closed', 'a cancelled viewing can''t be cancelled again'
);

SELECT pg_temp.act_as('111000000004');
SELECT throws_ok(
  $$ SELECT complete_viewing(current_setting('test.offered')::uuid, 'done', 'low', NULL) $$,
  'P0001', 'errors.not_found', 'another agency can''t complete an Alpha viewing'
);

-- ── Task 5: backfill of viewing tasks from before the module (AC-4) ──────────
-- Legacy viewing tasks in every state, inserted as the superuser (as they were before the
-- module), then the migration's backfill run again here.

RESET ROLE;
INSERT INTO tasks (id, agency_id, opportunity_id, property_id, title, task_type, status, due_at, outcome, completed_at, assigned_to, created_at) VALUES
  ('00000000-0000-0000-0000-111600000001', '00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000004',
   'Legacy pending', 'viewing', 'pending', now() + interval '8 days', NULL, NULL, '00000000-0000-0000-0000-111000000001', now() - interval '20 days'),
  ('00000000-0000-0000-0000-111600000002', '00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000004',
   'Legacy done', 'viewing', 'completed', now() - interval '9 days', 'Liked it, wants parking', now() - interval '9 days', '00000000-0000-0000-0000-111000000001', now() - interval '20 days'),
  ('00000000-0000-0000-0000-111600000003', '00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000004',
   'Legacy cancelled', 'viewing', 'cancelled', now() - interval '5 days', 'Client ill', NULL, '00000000-0000-0000-0000-111000000001', now() - interval '20 days'),
  ('00000000-0000-0000-0000-111600000004', '00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000004',
   'Legacy done, key outcome', 'viewing', 'completed', now() - interval '4 days', 'phoneLoop.cancelledByDismiss', now() - interval '4 days', '00000000-0000-0000-0000-111000000001', now() - interval '20 days'),
  ('00000000-0000-0000-0000-111600000005', '00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111300000001', NULL,
   'Legacy without property', 'viewing', 'pending', now() + interval '3 days', NULL, NULL, '00000000-0000-0000-0000-111000000001', now() - interval '20 days'),
  ('00000000-0000-0000-0000-111600000006', '00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000004',
   'Legacy pending, no date', 'viewing', 'pending', NULL, NULL, NULL, '00000000-0000-0000-0000-111000000001', now() - interval '20 days');

SELECT cmp_ok(backfill_viewings_from_tasks(), '>=', 4, 'the backfill runs over every legacy viewing task in the database');
SELECT is(
  (SELECT count(*)::int FROM viewings WHERE task_id::text LIKE '00000000-0000-0000-0000-1116%'),
  4, 'one viewing per dated legacy viewing task with a property'
);
SELECT results_eq(
  $$ SELECT t.title, v.status, v.interest, v.feedback, v.cancel_reason, v.migrated, v.scheduled_at = t.due_at, v.duration_minutes
     FROM viewings v JOIN tasks t ON t.id = v.task_id
     WHERE t.id::text LIKE '00000000-0000-0000-0000-1116%' ORDER BY t.id $$,
  $$ VALUES ('Legacy pending'::text, 'scheduled'::text, NULL::text, NULL::text, NULL::text, true, true, 45::smallint),
            ('Legacy done', 'done', NULL, 'Liked it, wants parking', NULL, true, true, 45::smallint),
            ('Legacy cancelled', 'cancelled', NULL, NULL, 'Client ill', true, true, 45::smallint),
            ('Legacy done, key outcome', 'done', NULL, NULL, NULL, true, true, 45::smallint) $$,
  'statuses map pending → scheduled, completed → done, cancelled → cancelled; an i18n-key outcome is no feedback'
);
SELECT is(
  (SELECT completed_at FROM viewings WHERE task_id = '00000000-0000-0000-0000-111600000002'),
  (SELECT completed_at FROM tasks WHERE id = '00000000-0000-0000-0000-111600000002'),
  'a done viewing keeps the task''s completion time'
);
SELECT is(
  (SELECT count(*)::int FROM viewings WHERE task_id IN ('00000000-0000-0000-0000-111600000005', '00000000-0000-0000-0000-111600000006')),
  0, 'a viewing task without a property, or pending without a date, stays a plain task'
);
SELECT results_eq(
  $$ SELECT a.contact_id, a.role FROM viewing_attendees a JOIN viewings v ON v.id = a.viewing_id
     WHERE v.task_id = '00000000-0000-0000-0000-111600000001' $$,
  $$ VALUES ('00000000-0000-0000-0000-111200000001'::uuid, 'client'::text) $$,
  'the deal''s primary contact attends as client'
);
SELECT results_eq(
  $$ SELECT action, metadata->>'migrated' FROM audit_log l JOIN viewings v ON v.id = l.entity_id
     WHERE l.entity_type = 'viewing' AND v.task_id = '00000000-0000-0000-0000-111600000002' $$,
  $$ VALUES ('created'::text, 'true'::text) $$,
  'the backfill is audited once per viewing as created with migrated = true'
);
SELECT is(backfill_viewings_from_tasks(), 0, 'running the backfill again adds nothing');

-- The migrated pending viewing behaves like any other.
SELECT pg_temp.act_as('111000000001');
UPDATE tasks SET due_at = now() + interval '9 days' WHERE id = '00000000-0000-0000-0000-111600000001';
SELECT is(
  (SELECT scheduled_at FROM viewings WHERE task_id = '00000000-0000-0000-0000-111600000001'),
  (SELECT due_at FROM tasks WHERE id = '00000000-0000-0000-0000-111600000001'),
  'moving a migrated viewing''s task moves the viewing'
);
SELECT throws_ok(
  $$ UPDATE tasks SET status = 'completed', outcome = 'x', completed_at = now() WHERE id = '00000000-0000-0000-0000-111600000001' $$,
  'P0001', 'errors.viewing.complete_through_viewing', 'a migrated scheduled viewing completes through complete_viewing only'
);
SELECT throws_ok(
  $$ INSERT INTO viewings (agency_id, opportunity_id, property_id, task_id, scheduled_at, migrated)
     VALUES ('00000000-0000-0000-0000-11110000000a', '00000000-0000-0000-0000-111300000001',
             '00000000-0000-0000-0000-111400000004', '00000000-0000-0000-0000-111600000006', now(), true) $$,
  '42501', NULL, 'a member can''t insert a migrated viewing'
);
SELECT throws_ok(
  $$ SELECT backfill_viewings_from_tasks() $$,
  '42501', NULL, 'members can''t run the backfill'
);

-- ── Review fixes (Phase 1 checkpoint) ────────────────────────────────────────

-- A viewing's outcome is written only by complete_viewing, cancel_viewing and the task sync.
SELECT throws_ok(
  $$ UPDATE viewings SET status = 'done', interest = 'high' WHERE task_id = '00000000-0000-0000-0000-111600000001' $$,
  'P0001', 'errors.viewing.complete_through_viewing', 'a direct update can''t complete a viewing'
);
SELECT throws_ok(
  $$ UPDATE viewings SET status = 'cancelled' WHERE task_id = '00000000-0000-0000-0000-111600000001' $$,
  'P0001', 'errors.viewing.complete_through_viewing', 'a direct update can''t cancel a viewing'
);
SELECT throws_ok(
  $$ UPDATE viewings SET feedback = 'direct' WHERE task_id = '00000000-0000-0000-0000-111600000001' $$,
  'P0001', 'errors.viewing.complete_through_viewing', 'a direct update can''t write feedback'
);
SELECT lives_ok(
  $$ SELECT cancel_viewing((SELECT id FROM viewings WHERE task_id = '00000000-0000-0000-0000-111600000001'), 'Moved away') $$,
  'cancel_viewing still cancels it'
);

-- [] means nobody attends; NULL means the default client; anything else is refused.
SELECT set_config('test.v9', schedule_viewing(
  '00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
  now() + interval '6 days', 45, NULL, '[]'::jsonb, 'Nobody')::text, true);
SELECT is(
  (SELECT count(*)::int FROM viewing_attendees WHERE viewing_id = current_setting('test.v9')::uuid),
  0, 'an empty attendee list adds nobody'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000001',
       now() + interval '6 days', 45, NULL, '{"contact_id": "x"}'::jsonb, 'Bad') $$,
  'P0001', 'errors.viewing.attendee', 'attendees that aren''t a list are refused'
);

-- A rejected link and a closed deal get no viewing.
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000001', '00000000-0000-0000-0000-111400000008',
       now() + interval '6 days', 45, NULL, NULL, 'Rejected') $$,
  'P0001', 'errors.viewing.link_rejected', 'a rejected property gets no viewing'
);
SELECT throws_ok(
  $$ SELECT schedule_viewing('00000000-0000-0000-0000-111300000005', '00000000-0000-0000-0000-111400000001',
       now() + interval '6 days', 45, NULL, NULL, 'Closed') $$,
  'P0001', 'errors.viewing.deal_closed', 'a closed deal gets no viewing'
);

-- A member attendee is an active member of the agency, on a direct insert too.
SELECT throws_ok(
  $$ INSERT INTO viewing_attendees (agency_id, viewing_id, user_id, role)
     VALUES ('00000000-0000-0000-0000-11110000000a', current_setting('test.v9')::uuid,
             '00000000-0000-0000-0000-111000000004', 'co_broker') $$,
  'P0001', 'errors.assignee_not_member', 'another agency''s user can''t attend'
);
SELECT lives_ok(
  $$ INSERT INTO viewing_attendees (agency_id, viewing_id, user_id, role)
     VALUES ('00000000-0000-0000-0000-11110000000a', current_setting('test.v9')::uuid,
             '00000000-0000-0000-0000-111000000002', 'co_broker') $$,
  'a member of the agency can'
);

SELECT * FROM finish();

ROLLBACK;
