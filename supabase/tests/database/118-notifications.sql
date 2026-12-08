BEGIN;
SELECT plan(32);

-- app-polish FR-NTF-04..06, AD-076: notifications, notify_assignment() and the preferences.
-- Ids: 118 + kind + n. Agency a: broker 1, manager 2, broker 4 (task_assigned off),
-- broker 5 (deactivated). Agency b: manager 3.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-118000000001', 'broker@nt1.example'),
  ('00000000-0000-0000-0000-118000000002', 'manager@nt1.example'),
  ('00000000-0000-0000-0000-118000000003', 'manager@nt2.example'),
  ('00000000-0000-0000-0000-118000000004', 'quiet@nt1.example'),
  ('00000000-0000-0000-0000-118000000005', 'gone@nt1.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-11810000000a', 'Notify 1', 'notify-1'),
  ('00000000-0000-0000-0000-11810000000b', 'Notify 2', 'notify-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000001', 'broker', 'active'),
  ('00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000002', 'manager', 'active'),
  ('00000000-0000-0000-0000-11810000000b', '00000000-0000-0000-0000-118000000003', 'manager', 'active'),
  ('00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000004', 'broker', 'active'),
  ('00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000005', 'broker', 'deactivated');

UPDATE profiles SET notification_prefs = '{"task_assigned": false}'
WHERE id = '00000000-0000-0000-0000-118000000004';

INSERT INTO stages (id, agency_id, name, sort_order) VALUES
  ('00000000-0000-0000-0000-118600000001', '00000000-0000-0000-0000-11810000000a', 'New', 1);

-- Fixtures written with no signed-in user: a system write notifies nobody.
INSERT INTO opportunities (id, agency_id, title, type, stage_id, assigned_to)
SELECT ('00000000-0000-0000-0000-1187000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-11810000000a', 'Deal ' || n, 'buyer',
       '00000000-0000-0000-0000-118600000001', '00000000-0000-0000-0000-118000000002'
FROM generate_series(1, 12) AS n;
INSERT INTO inquiries (id, agency_id, assigned_to, status, caller_name) VALUES
  ('00000000-0000-0000-0000-118500000001', '00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000001', 'new', 'System caller');
INSERT INTO import_jobs (id, agency_id, entity_type, file_name, file_sha256, file_size_bytes) VALUES
  ('00000000-0000-0000-0000-118900000001', '00000000-0000-0000-0000-11810000000a', 'inquiry', 'x.csv', repeat('a', 64), 10);

SELECT is((SELECT count(*)::int FROM notifications WHERE agency_id = '00000000-0000-0000-0000-11810000000a'), 0,
  'a system write (no auth.uid()) writes no notification');

-- Catalog: RLS on and forced; members may only set read_at.
SELECT ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'public.notifications'::regclass),
  'notifications has RLS enabled and forced');
SELECT ok(NOT has_table_privilege('authenticated', 'public.notifications', 'INSERT'),
  'members cannot insert notifications');
SELECT ok(NOT has_table_privilege('authenticated', 'public.notifications', 'DELETE'),
  'members cannot delete notifications');
SELECT ok(NOT has_column_privilege('authenticated', 'public.notifications', 'user_id', 'UPDATE')
          AND has_column_privilege('authenticated', 'public.notifications', 'read_at', 'UPDATE'),
  'members can update read_at and nothing else');
SELECT ok(NOT has_table_privilege('anon', 'public.notifications', 'SELECT'), 'anon cannot read notifications');
SELECT ok(NOT has_function_privilege('authenticated', 'public.notify_assignment()', 'EXECUTE'),
  'notify_assignment is not callable by members');

-- Preferences: only the four kinds, booleans.
SELECT throws_ok($$ UPDATE profiles SET notification_prefs = '{"mentions": true}' WHERE id = '00000000-0000-0000-0000-118000000001' $$,
  '23514', NULL, 'an unknown preference key is refused');
SELECT throws_ok($$ UPDATE profiles SET notification_prefs = '{"task_assigned": "no"}' WHERE id = '00000000-0000-0000-0000-118000000001' $$,
  '23514', NULL, 'a non-boolean preference is refused');

-- The manager assigns one of each kind to the broker: one row each.
SELECT tests.authenticate_as('00000000-0000-0000-0000-118000000002');
UPDATE inquiries SET assigned_to = '00000000-0000-0000-0000-118000000001' WHERE id = '00000000-0000-0000-0000-118500000001';
SELECT is((SELECT count(*)::int FROM notifications), 0,
  'an update that leaves the assignee unchanged writes nothing (and the manager sees no broker rows)');
INSERT INTO inquiries (id, agency_id, assigned_to, status, caller_name) VALUES
  ('00000000-0000-0000-0000-118500000002', '00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000001', 'new', 'Caller');
UPDATE opportunities SET assigned_to = '00000000-0000-0000-0000-118000000001' WHERE id = '00000000-0000-0000-0000-118700000001';
INSERT INTO tasks (id, agency_id, opportunity_id, title, due_at, task_type, assigned_to) VALUES
  ('00000000-0000-0000-0000-118800000001', '00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118700000001',
   'Call back', now() + interval '1 day', 'call', '00000000-0000-0000-0000-118000000001');
INSERT INTO properties (id, agency_id, type, settlement_id, assigned_to) VALUES
  ('00000000-0000-0000-0000-118400000001', '00000000-0000-0000-0000-11810000000a', 'garage',
   (SELECT id FROM settlements ORDER BY id LIMIT 1), '00000000-0000-0000-0000-118000000001');

-- Self-assignment, an import, an opted-out kind and a deactivated member: nothing.
INSERT INTO tasks (id, agency_id, title, due_at, task_type, assigned_to) VALUES
  ('00000000-0000-0000-0000-118800000002', '00000000-0000-0000-0000-11810000000a', 'Mine', now() + interval '1 day', 'other', '00000000-0000-0000-0000-118000000002'),
  ('00000000-0000-0000-0000-118800000003', '00000000-0000-0000-0000-11810000000a', 'Quiet', now() + interval '1 day', 'other', '00000000-0000-0000-0000-118000000004');
INSERT INTO inquiries (id, agency_id, assigned_to, status, caller_name, import_job_id) VALUES
  ('00000000-0000-0000-0000-118500000003', '00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000001', 'new', 'Imported', '00000000-0000-0000-0000-118900000001');
INSERT INTO inquiries (id, agency_id, assigned_to, status, caller_name) VALUES
  ('00000000-0000-0000-0000-118500000004', '00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000004', 'new', 'For quiet');
UPDATE opportunities SET assigned_to = '00000000-0000-0000-0000-118000000005' WHERE id = '00000000-0000-0000-0000-118700000002';

SELECT tests.clear_auth();
RESET role;
SELECT set_eq(
  $$ SELECT kind, entity_id, actor_id FROM notifications WHERE user_id = '00000000-0000-0000-0000-118000000001' $$,
  $$ VALUES ('inquiry_assigned', '00000000-0000-0000-0000-118500000002'::uuid, '00000000-0000-0000-0000-118000000002'::uuid),
            ('deal_assigned', '00000000-0000-0000-0000-118700000001'::uuid, '00000000-0000-0000-0000-118000000002'::uuid),
            ('task_assigned', '00000000-0000-0000-0000-118800000001'::uuid, '00000000-0000-0000-0000-118000000002'::uuid),
            ('property_assigned', '00000000-0000-0000-0000-118400000001'::uuid, '00000000-0000-0000-0000-118000000002'::uuid) $$,
  'a manager assigning an inquiry, a deal, a task and a property to the broker writes one row each'
);
SELECT is((SELECT count(*)::int FROM notifications WHERE user_id = '00000000-0000-0000-0000-118000000002'), 0,
  'assigning to yourself writes nothing');
SELECT is((SELECT count(*)::int FROM notifications WHERE entity_id = '00000000-0000-0000-0000-118500000003'), 0,
  'an imported inquiry writes nothing');
SELECT is(
  (SELECT array_agg(kind) FROM notifications WHERE user_id = '00000000-0000-0000-0000-118000000004'),
  ARRAY['inquiry_assigned'],
  'a broker with task_assigned off gets the inquiry but not the task');
SELECT is((SELECT count(*)::int FROM notifications WHERE user_id = '00000000-0000-0000-0000-118000000005'), 0,
  'a deactivated member is not notified');

-- The 12-deal handover writes 12 rows for the receiving broker.
SELECT tests.authenticate_as('00000000-0000-0000-0000-118000000002');
UPDATE opportunities SET assigned_to = '00000000-0000-0000-0000-118000000004'
WHERE agency_id = '00000000-0000-0000-0000-11810000000a';
SELECT tests.clear_auth();
RESET role;
SELECT is((SELECT count(*)::int FROM notifications WHERE user_id = '00000000-0000-0000-0000-118000000004' AND kind = 'deal_assigned'), 12,
  'handing over 12 deals writes 12 rows');

-- The broker reads and marks only their own rows.
SELECT tests.authenticate_as('00000000-0000-0000-0000-118000000001');
SELECT is((SELECT count(*)::int FROM notifications), 4, 'the broker sees their four rows only');
SELECT lives_ok($$ UPDATE notifications SET read_at = now() WHERE kind = 'task_assigned' $$, 'the broker marks a row read');
SELECT is((SELECT count(*)::int FROM notifications WHERE read_at IS NULL), 3, 'one row is read, three are not');
SELECT throws_ok($$ UPDATE notifications SET user_id = '00000000-0000-0000-0000-118000000004' $$,
  '42501', NULL, 'the broker cannot change anything but read_at');
SELECT throws_ok(
  $$ INSERT INTO notifications (agency_id, user_id, kind, entity_type, entity_id)
     VALUES ('00000000-0000-0000-0000-11810000000a', '00000000-0000-0000-0000-118000000004', 'task_assigned', 'task', gen_random_uuid()) $$,
  '42501', NULL, 'the broker cannot write a notification');
UPDATE notifications SET read_at = now()
WHERE user_id = '00000000-0000-0000-0000-118000000004';
SELECT tests.clear_auth();
RESET role;
SELECT is((SELECT count(*)::int FROM notifications WHERE user_id = '00000000-0000-0000-0000-118000000004' AND read_at IS NOT NULL), 0,
  'marking another user''s rows read changes nothing');

-- Beta and anon see none.
SELECT tests.authenticate_as('00000000-0000-0000-0000-118000000003');
SELECT is((SELECT count(*)::int FROM notifications), 0, 'Beta sees no Alpha notifications');
SELECT tests.clear_auth();
SET LOCAL role anon;
SELECT throws_ok($$ SELECT count(*) FROM notifications $$, '42501', NULL, 'anon cannot read notifications');
RESET role;

-- set_notification_pref: one key, own row only, in one statement (review fix, FR-NTF-06).
SELECT tests.authenticate_as('00000000-0000-0000-0000-118000000004');
SELECT lives_ok($$ SELECT set_notification_pref('deal_assigned', false) $$, 'a member turns one kind off');
SELECT is((SELECT notification_prefs FROM profiles WHERE id = '00000000-0000-0000-0000-118000000004'),
  '{"task_assigned": false, "deal_assigned": false}'::jsonb, 'the other kinds are kept');
SELECT lives_ok($$ SELECT set_notification_pref('task_assigned', true) $$, 'and another back on');
SELECT is((SELECT notification_prefs FROM profiles WHERE id = '00000000-0000-0000-0000-118000000004'),
  '{"task_assigned": true, "deal_assigned": false}'::jsonb, 'only that key changed');
SELECT throws_ok($$ SELECT set_notification_pref('mentions', true) $$, '22023', 'validation.failed', 'an unknown kind is refused');
RESET role;
SELECT is((SELECT notification_prefs FROM profiles WHERE id = '00000000-0000-0000-0000-118000000001'),
  '{}'::jsonb, 'another member''s prefs are untouched');
SELECT has_index('public', 'notifications', 'idx_notifications_read_created', 'the purge has an index on created_at for read rows');
SELECT tests.clear_auth();
SET LOCAL role anon;
SELECT throws_ok($$ SELECT set_notification_pref('deal_assigned', false) $$, '42501', NULL, 'anon cannot call set_notification_pref');
RESET role;

SELECT * FROM finish();
ROLLBACK;
