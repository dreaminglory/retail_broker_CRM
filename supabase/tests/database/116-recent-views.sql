BEGIN;
SELECT plan(14);

-- app-polish FR-SHL-02, AD-077: recent_views and record_view. Ids: 116 + kind + n.
-- Agency a: broker 1, manager 2. Agency b: manager 3.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-116000000001', 'broker@rv1.example'),
  ('00000000-0000-0000-0000-116000000002', 'manager@rv1.example'),
  ('00000000-0000-0000-0000-116000000003', 'manager@rv2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-11610000000a', 'Recent 1', 'recent-1'),
  ('00000000-0000-0000-0000-11610000000b', 'Recent 2', 'recent-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11610000000a', '00000000-0000-0000-0000-116000000001', 'broker', 'active'),
  ('00000000-0000-0000-0000-11610000000a', '00000000-0000-0000-0000-116000000002', 'manager', 'active'),
  ('00000000-0000-0000-0000-11610000000b', '00000000-0000-0000-0000-116000000003', 'manager', 'active');

INSERT INTO stages (id, agency_id, name, sort_order) VALUES
  ('00000000-0000-0000-0000-116600000001', '00000000-0000-0000-0000-11610000000a', 'New', 1);

-- 21 contacts in agency a (…01–…21), one in agency b (…99).
INSERT INTO contacts (id, agency_id, first_name, display_name, type)
SELECT ('00000000-0000-0000-0000-1162000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-11610000000a', 'C' || n, 'C' || n, 'person'
FROM generate_series(1, 21) AS n;
INSERT INTO contacts (id, agency_id, first_name, display_name, type) VALUES
  ('00000000-0000-0000-0000-116200000099', '00000000-0000-0000-0000-11610000000b', 'Beta', 'Beta', 'person');

INSERT INTO opportunities (id, agency_id, title, type, stage_id) VALUES
  ('00000000-0000-0000-0000-116700000001', '00000000-0000-0000-0000-11610000000a', 'Deal', 'buyer', '00000000-0000-0000-0000-116600000001');

-- Catalog: RLS on and forced, no write grants for members.
SELECT ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'public.recent_views'::regclass),
  'recent_views has RLS enabled and forced');
SELECT ok(NOT has_table_privilege('authenticated', 'public.recent_views', 'INSERT'),
  'members cannot insert recent_views directly');
SELECT ok(NOT has_function_privilege('anon', 'public.record_view(text, uuid)', 'EXECUTE'),
  'anon cannot call record_view');

-- The broker opens a contact, then the deal: the deal is first.
SELECT tests.authenticate_as('00000000-0000-0000-0000-116000000001');
SELECT lives_ok($$ SELECT record_view('contact', '00000000-0000-0000-0000-116200000001') $$, 'a contact view is recorded');
SELECT lives_ok($$ SELECT record_view('opportunity', '00000000-0000-0000-0000-116700000001') $$, 'a deal view is recorded');
RESET role;
UPDATE recent_views SET viewed_at = now() - interval '1 minute'
WHERE entity_id = '00000000-0000-0000-0000-116200000001';
SELECT tests.authenticate_as('00000000-0000-0000-0000-116000000001');
SELECT is((SELECT entity_type FROM recent_views ORDER BY viewed_at DESC LIMIT 1), 'opportunity',
  'the deal opened last is first');

-- Opening it again updates the time, never a second row.
SELECT record_view('opportunity', '00000000-0000-0000-0000-116700000001');
SELECT is((SELECT count(*)::int FROM recent_views), 2, 'a second view of the same record keeps one row');

-- Another agency's record and an unknown type are refused.
SELECT throws_ok($$ SELECT record_view('contact', '00000000-0000-0000-0000-116200000099') $$,
  'P0002', 'errors.not_found', 'another agency''s contact is refused');
SELECT throws_ok($$ SELECT record_view('note', '00000000-0000-0000-0000-116200000001') $$,
  '22023', 'errors.not_found', 'an unknown type is refused');

-- Direct writes are refused.
SELECT throws_ok(
  $$ INSERT INTO recent_views (user_id, agency_id, entity_type, entity_id)
     VALUES ('00000000-0000-0000-0000-116000000002', '00000000-0000-0000-0000-11610000000a', 'contact', '00000000-0000-0000-0000-116200000002') $$,
  '42501', NULL, 'a member cannot write a view for someone else');

-- The manager sees none of the broker's rows.
SELECT tests.authenticate_as('00000000-0000-0000-0000-116000000002');
SELECT is((SELECT count(*)::int FROM recent_views), 0, 'a manager does not see a broker''s recent views');

-- Agency b sees nothing of agency a.
SELECT tests.authenticate_as('00000000-0000-0000-0000-116000000003');
SELECT is((SELECT count(*)::int FROM recent_views), 0, 'Beta sees no Alpha recent views');

-- 21 views keep the newest 20: the oldest one goes.
SELECT tests.authenticate_as('00000000-0000-0000-0000-116000000001');
DELETE FROM recent_views;
RESET role;
INSERT INTO recent_views (user_id, agency_id, entity_type, entity_id, viewed_at)
SELECT '00000000-0000-0000-0000-116000000001', '00000000-0000-0000-0000-11610000000a', 'contact',
       ('00000000-0000-0000-0000-1162000000' || lpad(n::text, 2, '0'))::uuid, now() - (interval '1 minute' * (30 - n))
FROM generate_series(1, 20) AS n;
SELECT tests.authenticate_as('00000000-0000-0000-0000-116000000001');
SELECT record_view('contact', '00000000-0000-0000-0000-116200000021');
SELECT is((SELECT count(*)::int FROM recent_views), 20, 'the 21st view keeps 20 rows');
SELECT ok(NOT EXISTS (SELECT 1 FROM recent_views WHERE entity_id = '00000000-0000-0000-0000-116200000001'),
  'the oldest view is the one removed');

SELECT * FROM finish();
ROLLBACK;
