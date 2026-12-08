-- app-polish review fix: agencies.settings->>'timezone' is a zone Postgres knows, or absent.
-- Eight functions turn it into the agency-local day with AT TIME ZONE; a bad value would make
-- every one of them fail for that agency.
BEGIN;
SELECT plan(5);

INSERT INTO agencies (id, name, slug) VALUES ('00000000-0000-0000-0000-119000000001', 'TZ agency', 'tz-agency');

SELECT lives_ok(
  $$ UPDATE agencies SET settings = settings || '{"timezone": "Europe/Sofia"}' WHERE id = '00000000-0000-0000-0000-119000000001' $$,
  'an IANA zone is accepted'
);
SELECT lives_ok(
  $$ UPDATE agencies SET settings = settings - 'timezone' WHERE id = '00000000-0000-0000-0000-119000000001' $$,
  'no timezone is accepted (Europe/Sofia is the default)'
);
SELECT throws_ok(
  $$ UPDATE agencies SET settings = settings || '{"timezone": "Mars/Olympus"}' WHERE id = '00000000-0000-0000-0000-119000000001' $$,
  '23514', NULL,
  'an unknown zone is refused'
);
SELECT throws_ok(
  $$ UPDATE agencies SET settings = settings || '{"timezone": ""}' WHERE id = '00000000-0000-0000-0000-119000000001' $$,
  '23514', NULL,
  'an empty zone is refused'
);
SELECT is_empty(
  $$ SELECT id FROM agencies WHERE NOT public.is_valid_timezone(settings->>'timezone') $$,
  'no agency has a timezone Postgres does not know'
);

SELECT * FROM finish();
ROLLBACK;
