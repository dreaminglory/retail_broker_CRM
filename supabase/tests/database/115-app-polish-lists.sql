BEGIN;
SELECT plan(16);

-- app-polish (spec app-polish, plan answer 1): the contacts list view and its counts.
-- Setup as the superuser. Ids: 115 + kind + n.
-- Agency a: manager 1, broker 2, broker 3 (deactivated). Agency b: manager 4.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-115000000001', 'manager@ap1.example'),
  ('00000000-0000-0000-0000-115000000002', 'broker@ap1.example'),
  ('00000000-0000-0000-0000-115000000003', 'gone@ap1.example'),
  ('00000000-0000-0000-0000-115000000004', 'manager@ap2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-11510000000a', 'App polish 1', 'app-polish-1'),
  ('00000000-0000-0000-0000-11510000000b', 'App polish 2', 'app-polish-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115000000001', 'manager', 'active'),
  ('00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115000000003', 'broker', 'deactivated'),
  ('00000000-0000-0000-0000-11510000000b', '00000000-0000-0000-0000-115000000004', 'manager', 'active');

INSERT INTO stages (id, agency_id, name, sort_order) VALUES
  ('00000000-0000-0000-0000-115600000001', '00000000-0000-0000-0000-11510000000a', 'New', 1),
  ('00000000-0000-0000-0000-115600000002', '00000000-0000-0000-0000-11510000000b', 'New', 1);

-- Contacts in agency a:
--   1 Both     buyer (primary, hot, broker) and seller (participant, cold, manager, updated later)
--   2 Lost     only a lost buyer deal
--   3 Orphan   tenant deal owned by the deactivated broker
--   4 Owner    owner of an active property, no deal
--   5 Former   ended owner of an active property
--   6 Archived archived, with an open buyer deal
--   7 Nobody   buyer deal with no owner, warm
-- Agency b: 8 Beta buyer.
INSERT INTO contacts (id, agency_id, first_name, display_name, type, status) VALUES
  ('00000000-0000-0000-0000-115200000001', '00000000-0000-0000-0000-11510000000a', 'Both', 'Both', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000002', '00000000-0000-0000-0000-11510000000a', 'Lost', 'Lost', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000003', '00000000-0000-0000-0000-11510000000a', 'Orphan', 'Orphan', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000004', '00000000-0000-0000-0000-11510000000a', 'Owner', 'Owner', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000005', '00000000-0000-0000-0000-11510000000a', 'Former', 'Former', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000006', '00000000-0000-0000-0000-11510000000a', 'Archived', 'Archived', 'person', 'archived'),
  ('00000000-0000-0000-0000-115200000007', '00000000-0000-0000-0000-11510000000a', 'Nobody', 'Nobody', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000008', '00000000-0000-0000-0000-11510000000b', 'Beta', 'Beta', 'person', 'active');

INSERT INTO opportunities (id, agency_id, title, type, stage_id, status, temperature, assigned_to, primary_contact_id, updated_at) VALUES
  ('00000000-0000-0000-0000-115700000001', '00000000-0000-0000-0000-11510000000a', 'Both buys', 'buyer', '00000000-0000-0000-0000-115600000001', 'active', 'hot',
   '00000000-0000-0000-0000-115000000002', '00000000-0000-0000-0000-115200000001', now() - interval '2 days'),
  ('00000000-0000-0000-0000-115700000002', '00000000-0000-0000-0000-11510000000a', 'Someone sells', 'seller', '00000000-0000-0000-0000-115600000001', 'nurture', 'cold',
   '00000000-0000-0000-0000-115000000001', NULL, now() - interval '1 day'),
  ('00000000-0000-0000-0000-115700000003', '00000000-0000-0000-0000-11510000000a', 'Lost buys', 'buyer', '00000000-0000-0000-0000-115600000001', 'lost', 'hot',
   '00000000-0000-0000-0000-115000000002', '00000000-0000-0000-0000-115200000002', now()),
  ('00000000-0000-0000-0000-115700000004', '00000000-0000-0000-0000-11510000000a', 'Orphan rents', 'tenant', '00000000-0000-0000-0000-115600000001', 'active', 'warm',
   '00000000-0000-0000-0000-115000000003', '00000000-0000-0000-0000-115200000003', now()),
  ('00000000-0000-0000-0000-115700000005', '00000000-0000-0000-0000-11510000000a', 'Archived buys', 'buyer', '00000000-0000-0000-0000-115600000001', 'active', 'hot',
   '00000000-0000-0000-0000-115000000002', '00000000-0000-0000-0000-115200000006', now()),
  ('00000000-0000-0000-0000-115700000006', '00000000-0000-0000-0000-11510000000a', 'Nobody buys', 'buyer', '00000000-0000-0000-0000-115600000001', 'active', 'warm',
   NULL, '00000000-0000-0000-0000-115200000007', now()),
  ('00000000-0000-0000-0000-115700000007', '00000000-0000-0000-0000-11510000000b', 'Beta buys', 'buyer', '00000000-0000-0000-0000-115600000002', 'active', 'hot',
   '00000000-0000-0000-0000-115000000004', '00000000-0000-0000-0000-115200000008', now());

INSERT INTO opportunity_participants (opportunity_id, agency_id, contact_id, role) VALUES
  ('00000000-0000-0000-0000-115700000002', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115200000001', 'seller');

INSERT INTO properties (id, agency_id, code, type, settlement_id, status) VALUES
  ('00000000-0000-0000-0000-115400000001', '00000000-0000-0000-0000-11510000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active');
INSERT INTO property_parties (agency_id, property_id, contact_id, role, ended_at) VALUES
  ('00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000001', '00000000-0000-0000-0000-115200000004', 'owner', NULL),
  ('00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000001', '00000000-0000-0000-0000-115200000005', 'owner', now() - interval '1 year');

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- ── Contacts: contact_list_v (AC-1, AC-2) ───────────────────────────────────

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-115000000002');

SELECT results_eq(
  $$ SELECT display_name, roles FROM contact_list_v WHERE status = 'active' AND roles <> '{}' ORDER BY display_name $$,
  $$ VALUES ('Both', ARRAY['buyer','owner']), ('Nobody', ARRAY['buyer']), ('Orphan', ARRAY['tenant']), ('Owner', ARRAY['owner']) $$,
  'roles come from open deals (primary or participant) and open owner parties of active properties'
);
SELECT results_eq(
  $$ SELECT roles, temperature FROM contact_list_v WHERE display_name IN ('Lost', 'Former') ORDER BY display_name $$,
  $$ VALUES (ARRAY[]::text[], NULL::text), (ARRAY[]::text[], NULL::text) $$,
  'a lost-only deal and an ended party give no role and no temperature'
);
SELECT is(
  (SELECT temperature FROM contact_list_v WHERE display_name = 'Both'),
  'hot',
  'temperature is the hottest open deal'
);
SELECT is(
  (SELECT responsible_id FROM contact_list_v WHERE display_name = 'Both'),
  '00000000-0000-0000-0000-115000000001'::uuid,
  'the responsible broker owns the latest-updated open deal'
);
SELECT results_eq(
  $$ SELECT display_name, has_active_owner FROM contact_list_v
     WHERE status = 'active' AND roles <> '{}' ORDER BY display_name $$,
  $$ VALUES ('Both', true), ('Nobody', false), ('Orphan', false), ('Owner', false) $$,
  'a deal owned by a deactivated member or nobody is no active owner'
);
SELECT is(
  (SELECT count(*)::int FROM contact_list_v WHERE roles @> '{buyer}' AND status = 'active'),
  2,
  'the buyer filter returns the two active buyers'
);
SELECT is(
  (SELECT count(*)::int FROM contact_list_v WHERE display_name = 'Beta'),
  0,
  'another agency''s contact is not in the view'
);

-- ── Contacts: contact_list_counts() (AC-1, AC-3) ────────────────────────────

SELECT results_eq(
  $$ SELECT all_count, buyer, owner, tenant, no_responsible FROM contact_list_counts() $$,
  $$ VALUES (6, 2, 2, 1, 3) $$,
  'the counts match the view: archived contacts are left out, Beta never counts'
);
SELECT is(
  (SELECT buyer FROM contact_list_counts()),
  (SELECT count(*)::int FROM contact_list_v WHERE roles @> '{buyer}' AND status = 'active'),
  'the buyer count equals the buyer tab rows'
);
SELECT is(
  (SELECT owner FROM contact_list_counts()),
  (SELECT count(*)::int FROM contact_list_v WHERE roles @> '{owner}' AND status = 'active'),
  'the owner count equals the owner tab rows'
);
SELECT is(
  (SELECT no_responsible FROM contact_list_counts()),
  (SELECT count(*)::int FROM contact_list_v WHERE roles <> '{}' AND NOT has_active_owner AND status = 'active'),
  'no_responsible equals the rows of the "no responsible" filter'
);

SELECT pg_temp.act_as('00000000-0000-0000-0000-115000000004');
SELECT results_eq(
  $$ SELECT all_count, buyer, owner, tenant, no_responsible FROM contact_list_counts() $$,
  $$ VALUES (1, 1, 0, 0, 0) $$,
  'Beta''s manager counts only Beta'
);
SELECT results_eq(
  $$ SELECT display_name FROM contact_list_v $$,
  $$ VALUES ('Beta') $$,
  'Beta''s manager sees only Beta in the view'
);

RESET ROLE;
SET ROLE anon;
SELECT throws_ok(
  $$ SELECT * FROM contact_list_v $$,
  '42501', NULL,
  'anon cannot read the view'
);
SELECT throws_ok(
  $$ SELECT * FROM contact_list_counts() $$,
  '42501', NULL,
  'anon cannot call the counts'
);
RESET ROLE;

SELECT is(
  (SELECT reloptions FROM pg_class WHERE relname = 'contact_list_v'),
  ARRAY['security_invoker=true'],
  'the view runs as the caller'
);

SELECT * FROM finish();
ROLLBACK;
