BEGIN;
SELECT plan(19);

-- app-polish FR-SET-07, AD-078: update_agency_profile and the agency-logos bucket.
-- Ids: 117 + kind + n. Agency a: owner 1, manager 2, broker 3. Agency b: owner 4.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-117000000001', 'owner@ap1.example'),
  ('00000000-0000-0000-0000-117000000002', 'manager@ap1.example'),
  ('00000000-0000-0000-0000-117000000003', 'broker@ap1.example'),
  ('00000000-0000-0000-0000-117000000004', 'owner@ap2.example');

INSERT INTO agencies (id, name, slug, settings) VALUES
  ('00000000-0000-0000-0000-11710000000a', 'Profile 1', 'profile-1', '{"timezone": "Europe/Sofia", "default_currency": "EUR"}'),
  ('00000000-0000-0000-0000-11710000000b', 'Profile 2', 'profile-2', '{}');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11710000000a', '00000000-0000-0000-0000-117000000001', 'owner', 'active'),
  ('00000000-0000-0000-0000-11710000000a', '00000000-0000-0000-0000-117000000002', 'manager', 'active'),
  ('00000000-0000-0000-0000-11710000000a', '00000000-0000-0000-0000-117000000003', 'broker', 'active'),
  ('00000000-0000-0000-0000-11710000000b', '00000000-0000-0000-0000-117000000004', 'owner', 'active');

-- Bucket.
SELECT is((SELECT public FROM storage.buckets WHERE id = 'agency-logos'), true, 'agency-logos is public');
SELECT is((SELECT file_size_limit FROM storage.buckets WHERE id = 'agency-logos'), 524288::bigint, 'agency-logos takes at most 512 KB');
SELECT ok(NOT has_function_privilege('anon', 'public.update_agency_profile(text, text, text)', 'EXECUTE'),
  'anon cannot call update_agency_profile');

-- The owner changes name, timezone and logo.
SELECT tests.authenticate_as('00000000-0000-0000-0000-117000000001');
SELECT lives_ok(
  $$ SELECT update_agency_profile('  Нов профил  ', 'Europe/London', '00000000-0000-0000-0000-11710000000a/logo-1.png') $$,
  'the owner saves the profile');
RESET role;
SELECT is((SELECT name FROM agencies WHERE id = '00000000-0000-0000-0000-11710000000a'), 'Нов профил', 'the name is saved trimmed');
SELECT is((SELECT settings->>'timezone' FROM agencies WHERE id = '00000000-0000-0000-0000-11710000000a'), 'Europe/London', 'the timezone is saved');
SELECT is((SELECT settings->>'default_currency' FROM agencies WHERE id = '00000000-0000-0000-0000-11710000000a'), 'EUR', 'other settings keys are kept');
SELECT is((SELECT logo_path FROM agencies WHERE id = '00000000-0000-0000-0000-11710000000a'), '00000000-0000-0000-0000-11710000000a/logo-1.png', 'the logo path is saved');
SELECT is((SELECT slug FROM agencies WHERE id = '00000000-0000-0000-0000-11710000000a'), 'profile-1', 'the slug never changes');
SELECT is((SELECT name FROM agencies WHERE id = '00000000-0000-0000-0000-11710000000b'), 'Profile 2', 'another agency is untouched');

-- Refusals.
SELECT tests.authenticate_as('00000000-0000-0000-0000-117000000001');
SELECT throws_ok($$ SELECT update_agency_profile('A', 'Europe/Sofia', NULL) $$, '22023', 'errors.agency.name_length', 'a 1-character name is refused');
SELECT throws_ok($$ SELECT update_agency_profile('Alpha', 'Mars/Olympus', NULL) $$, '22023', 'errors.agency.timezone_invalid', 'an unknown timezone is refused');
SELECT throws_ok($$ SELECT update_agency_profile('Alpha', 'Europe/Sofia', '00000000-0000-0000-0000-11710000000b/logo.png') $$,
  '22023', 'errors.agency.logo_invalid', 'a logo in another agency''s folder is refused');

SELECT tests.authenticate_as('00000000-0000-0000-0000-117000000002');
SELECT throws_ok($$ SELECT update_agency_profile('Manager edit', 'Europe/Sofia', NULL) $$, '42501', 'errors.forbidden', 'a manager is refused');
SELECT tests.authenticate_as('00000000-0000-0000-0000-117000000003');
SELECT throws_ok($$ SELECT update_agency_profile('Broker edit', 'Europe/Sofia', NULL) $$, '42501', 'errors.forbidden', 'a broker is refused');

-- Storage: the owner writes in their own folder only; a broker writes nowhere.
SELECT tests.authenticate_as('00000000-0000-0000-0000-117000000001');
SELECT lives_ok(
  $$ INSERT INTO storage.objects (bucket_id, name) VALUES ('agency-logos', '00000000-0000-0000-0000-11710000000a/logo-2.png') $$,
  'the Alpha owner uploads into Alpha''s folder');
SELECT throws_ok(
  $$ INSERT INTO storage.objects (bucket_id, name) VALUES ('agency-logos', '00000000-0000-0000-0000-11710000000b/evil.png') $$,
  '42501', NULL, 'the Alpha owner cannot write into Beta''s folder');
SELECT tests.authenticate_as('00000000-0000-0000-0000-117000000003');
SELECT throws_ok(
  $$ INSERT INTO storage.objects (bucket_id, name) VALUES ('agency-logos', '00000000-0000-0000-0000-11710000000a/broker.png') $$,
  '42501', NULL, 'an Alpha broker cannot write into Alpha''s folder');
SELECT is_empty(
  $$ SELECT name FROM storage.objects WHERE bucket_id = 'agency-logos' $$,
  'a broker sees no logo objects, so cannot remove one through the API');

SELECT * FROM finish();
ROLLBACK;
