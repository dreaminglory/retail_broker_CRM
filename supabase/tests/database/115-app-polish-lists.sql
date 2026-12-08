BEGIN;
SELECT plan(44);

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
--   9 Advisor  only a representative on Both's hot deal: no role, no pill, no broker
-- Agency b: 8 Beta buyer.
INSERT INTO contacts (id, agency_id, first_name, display_name, type, status) VALUES
  ('00000000-0000-0000-0000-115200000001', '00000000-0000-0000-0000-11510000000a', 'Both', 'Both', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000002', '00000000-0000-0000-0000-11510000000a', 'Lost', 'Lost', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000003', '00000000-0000-0000-0000-11510000000a', 'Orphan', 'Orphan', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000004', '00000000-0000-0000-0000-11510000000a', 'Owner', 'Owner', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000005', '00000000-0000-0000-0000-11510000000a', 'Former', 'Former', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000006', '00000000-0000-0000-0000-11510000000a', 'Archived', 'Archived', 'person', 'archived'),
  ('00000000-0000-0000-0000-115200000007', '00000000-0000-0000-0000-11510000000a', 'Nobody', 'Nobody', 'person', 'active'),
  ('00000000-0000-0000-0000-115200000009', '00000000-0000-0000-0000-11510000000a', 'Advisor', 'Advisor', 'person', 'active'),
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
  ('00000000-0000-0000-0000-115700000002', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115200000001', 'seller'),
  ('00000000-0000-0000-0000-115700000001', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115200000009', 'representative');

INSERT INTO properties (id, agency_id, code, type, settlement_id, status) VALUES
  ('00000000-0000-0000-0000-115400000001', '00000000-0000-0000-0000-11510000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active');
INSERT INTO property_parties (agency_id, property_id, contact_id, role, ended_at) VALUES
  ('00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000001', '00000000-0000-0000-0000-115200000004', 'owner', NULL),
  ('00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000001', '00000000-0000-0000-0000-115200000005', 'owner', now() - interval '1 year');

-- Properties in agency a (codes from the trigger), with listings and price changes:
--   P1 active, sale listing dropped 200,000 → 190,000 five days ago       → Активни, -10,000
--   P2 active, reserved sale listing                                       → С капаро
--   P3 active, sale listing closed 10 days ago                             → Сключени
--   P4 active, sale listing closed 200 days ago, nothing open              → Активни
--   P5 archived, rent listing closed a year ago                            → Сключени
--   P6 archived, withdrawn listing                                         → Архив
--   P7 active, no listing                                                  → Активни
--   P8 active, sale listing dropped 40 days ago                            → Активни, no change
--   P9 active, sale listing raised 2 days ago, rent listing dropped today  → Активни, +5,000 (sale is shown)
-- Agency b: P10 active, dropped yesterday.
INSERT INTO properties (id, agency_id, code, type, settlement_id, status)
SELECT ('00000000-0000-0000-0000-1154000001' || lpad(n::text, 2, '0'))::uuid,
       CASE WHEN n = 10 THEN '00000000-0000-0000-0000-11510000000b' ELSE '00000000-0000-0000-0000-11510000000a' END::uuid,
       0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'
FROM generate_series(1, 10) n;

INSERT INTO listings (id, agency_id, property_id, offer_type, price, status, listed_at, closed_at) VALUES
  ('00000000-0000-0000-0000-115500000001', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000101', 'sale', 190000, 'active',   now() - interval '60 days', NULL),
  ('00000000-0000-0000-0000-115500000002', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000102', 'sale', 150000, 'reserved', now() - interval '60 days', NULL),
  ('00000000-0000-0000-0000-115500000003', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000103', 'sale', 120000, 'closed',   now() - interval '90 days', now() - interval '10 days'),
  ('00000000-0000-0000-0000-115500000004', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000104', 'sale', 110000, 'closed',   now() - interval '300 days', now() - interval '200 days'),
  ('00000000-0000-0000-0000-115500000005', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000105', 'rent', 600,    'closed',   now() - interval '400 days', now() - interval '365 days'),
  ('00000000-0000-0000-0000-115500000006', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000106', 'sale', 90000,  'withdrawn', now() - interval '100 days', NULL),
  ('00000000-0000-0000-0000-115500000008', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000108', 'sale', 80000,  'active',   now() - interval '100 days', NULL),
  ('00000000-0000-0000-0000-115500000009', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000109', 'sale', 105000, 'active',   now() - interval '50 days', NULL),
  ('00000000-0000-0000-0000-115500000010', '00000000-0000-0000-0000-11510000000a', '00000000-0000-0000-0000-115400000109', 'rent', 700,    'active',   now() - interval '10 days', NULL),
  ('00000000-0000-0000-0000-115500000011', '00000000-0000-0000-0000-11510000000b', '00000000-0000-0000-0000-115400000110', 'sale', 70000,  'active',   now() - interval '10 days', NULL);
UPDATE properties SET status = 'archived'
WHERE id IN ('00000000-0000-0000-0000-115400000105', '00000000-0000-0000-0000-115400000106');

-- Price changes as audit_listing_changes writes them (old and new price as text).
INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_at) VALUES
  ('00000000-0000-0000-0000-11510000000a', 'listing', '00000000-0000-0000-0000-115500000001', 'field_change', 'price', '210000.00', '200000.00', '{}', now() - interval '20 days'),
  ('00000000-0000-0000-0000-11510000000a', 'listing', '00000000-0000-0000-0000-115500000001', 'field_change', 'price', '200000.00', '190000.00', '{}', now() - interval '5 days'),
  ('00000000-0000-0000-0000-11510000000a', 'listing', '00000000-0000-0000-0000-115500000008', 'field_change', 'price', '90000.00', '80000.00', '{}', now() - interval '40 days'),
  ('00000000-0000-0000-0000-11510000000a', 'listing', '00000000-0000-0000-0000-115500000009', 'field_change', 'price', '100000.00', '105000.00', '{}', now() - interval '2 days'),
  ('00000000-0000-0000-0000-11510000000a', 'listing', '00000000-0000-0000-0000-115500000010', 'field_change', 'price', '750.00', '700.00', '{}', now()),
  ('00000000-0000-0000-0000-11510000000b', 'listing', '00000000-0000-0000-0000-115500000011', 'field_change', 'price', '75000.00', '70000.00', '{}', now() - interval '1 day');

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
SELECT results_eq(
  $$ SELECT roles, temperature, responsible_id, has_active_owner FROM contact_list_v WHERE display_name = 'Advisor' $$,
  $$ VALUES (ARRAY[]::text[], NULL::text, NULL::uuid, false) $$,
  'a participant in no role (a representative) takes nothing from the deal: no pill, no broker'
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
  $$ VALUES (7, 2, 2, 1, 3) $$,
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

-- ── Properties: property_list_v (AC-4, AC-5) ────────────────────────────────

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-115000000002');

SELECT results_eq(
  $$ SELECT right(id::text, 2), tab FROM property_list_v WHERE id::text LIKE '%1154000001__' ORDER BY id $$,
  $$ VALUES ('01', 'active'), ('02', 'reserved'), ('03', 'closed'), ('04', 'active'), ('05', 'closed'),
            ('06', 'archived'), ('07', 'active'), ('08', 'active'), ('09', 'active') $$,
  'every property is in exactly one tab: reserved, then closed in 90 days or archived with a closed listing, then archived, then active'
);
SELECT results_eq(
  $$ SELECT c->>'listing_id', (c->>'delta')::numeric, (c->>'changed_at')::timestamptz > now() - interval '6 days',
            v.last_drop_at > now() - interval '6 days'
     FROM property_list_v v, jsonb_array_elements(v.price_changes) c
     WHERE v.id = '00000000-0000-0000-0000-115400000101' $$,
  $$ VALUES ('00000000-0000-0000-0000-115500000001', -10000.00::numeric, true, true) $$,
  'a drop five days ago shows its delta, the latest of that listing''s changes'
);
SELECT is(
  (SELECT price_changes FROM property_list_v WHERE id = '00000000-0000-0000-0000-115400000108'),
  NULL,
  'a drop 40 days ago shows nothing'
);
SELECT results_eq(
  $$ SELECT c->>'listing_id', (c->>'delta')::numeric
     FROM property_list_v v, jsonb_array_elements(v.price_changes) WITH ORDINALITY AS e(c, n)
     WHERE v.id = '00000000-0000-0000-0000-115400000109' ORDER BY n $$,
  $$ VALUES ('00000000-0000-0000-0000-115500000010', -50.00::numeric), ('00000000-0000-0000-0000-115500000009', 5000.00::numeric) $$,
  'with a sale and a rent open, each listing has its change, newest first: the rent drop and the sale rise'
);
SELECT is(
  (SELECT price_changes FROM property_list_v WHERE id = '00000000-0000-0000-0000-115400000103'),
  NULL,
  'a closed listing gets no chip'
);
SELECT is(
  (SELECT price_changes FROM property_list_v WHERE id = '00000000-0000-0000-0000-115400000107'),
  NULL,
  'a property without listings has no change'
);
SELECT is(
  (SELECT count(*)::int FROM property_list_v WHERE id = '00000000-0000-0000-0000-115400000110'),
  0,
  'another agency''s property is not in the view'
);

-- ── Properties: property_list_counts() ───────────────────────────────────────

SELECT results_eq(
  $$ SELECT active, reserved, closed, archived, dropped_this_week FROM property_list_counts() $$,
  $$ VALUES (6, 1, 2, 1, 2) $$,
  'the tab counts (Активни includes the contacts section''s garage) and the drops of the last 7 agency days: P1, and P9''s rent listing (a rise and an old drop are not drops)'
);
SELECT is(
  (SELECT reserved FROM property_list_counts()),
  (SELECT count(*)::int FROM property_list_v WHERE tab = 'reserved'),
  'the reserved count equals the reserved tab rows'
);
SELECT is(
  (SELECT closed FROM property_list_counts()),
  (SELECT count(*)::int FROM property_list_v WHERE tab = 'closed'),
  'the closed count equals the closed tab rows'
);

SELECT pg_temp.act_as('00000000-0000-0000-0000-115000000004');
SELECT results_eq(
  $$ SELECT active, reserved, closed, archived, dropped_this_week FROM property_list_counts() $$,
  $$ VALUES (1, 0, 0, 0, 1) $$,
  'Beta''s manager counts only Beta'
);
SELECT results_eq(
  $$ SELECT right(id::text, 2) FROM property_list_v $$,
  $$ VALUES ('10') $$,
  'Beta''s manager sees only Beta in the view'
);

RESET ROLE;
SET ROLE anon;
SELECT throws_ok($$ SELECT * FROM property_list_v $$, '42501', NULL, 'anon cannot read the property view');
SELECT throws_ok($$ SELECT * FROM property_list_counts() $$, '42501', NULL, 'anon cannot call the property counts');
RESET ROLE;

SELECT is(
  (SELECT reloptions FROM pg_class WHERE relname = 'property_list_v'),
  ARRAY['security_invoker=true'],
  'the property view runs as the caller'
);

-- ── match_counts (Task 7) ─────────────────────────────────────────────────────
-- Against the seed: Alpha's manager, every Alpha property, compared with the rows its matches
-- section shows by default (match_opportunities without linked deals).
SELECT pg_temp.act_as('11111111-3333-3333-3333-333333333333');
SELECT results_eq(
  $$ SELECT property_id, buyers FROM match_counts(ARRAY(
       SELECT id FROM properties WHERE agency_id = '11111111-1111-1111-1111-111111111111' ORDER BY code LIMIT 50))
     ORDER BY property_id $$,
  $$ SELECT p.id, m.n FROM properties p
     CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM match_opportunities(p.id, false, 100, 0)) m
     WHERE p.id IN (SELECT id FROM properties WHERE agency_id = '11111111-1111-1111-1111-111111111111' ORDER BY code LIMIT 50)
       AND m.n > 0
     ORDER BY p.id $$,
  'every Alpha property counts the rows of its matches section (AC-6)'
);
SELECT ok(
  (SELECT sum(buyers) FROM match_counts(ARRAY(SELECT id FROM properties WHERE agency_id = '11111111-1111-1111-1111-111111111111' ORDER BY code LIMIT 50))) > 0,
  'the seed has properties with buyers, so the comparison above is not empty'
);
SELECT is_empty(
  $$ SELECT * FROM match_counts(ARRAY(SELECT id FROM properties WHERE agency_id = '22222222-1111-1111-1111-111111111111')) $$,
  'Beta''s property ids count nothing for Alpha'
);
SELECT throws_ok(
  $$ SELECT * FROM match_counts(ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 51))) $$,
  'P0001', 'validation.failed',
  'more than 50 ids are refused'
);
RESET ROLE;
SET ROLE anon;
SELECT throws_ok($$ SELECT * FROM match_counts(ARRAY[]::uuid[]) $$, '42501', NULL, 'anon cannot call match_counts');
RESET ROLE;

-- ── reorder_lead_sources (review fix, FR-SRC-03) ─────────────────────────────
-- Against the seed: Alpha's active sources, reversed, in one call. Beta's id is read first:
-- Alpha's manager can't see it.
RESET ROLE;
CREATE TEMP TABLE beta_source ON COMMIT DROP AS
  SELECT id FROM lead_sources WHERE agency_id = '22222222-1111-1111-1111-111111111111' LIMIT 1;
GRANT SELECT ON beta_source TO authenticated;
SET ROLE authenticated;
SELECT pg_temp.act_as('11111111-3333-3333-3333-333333333333');
CREATE TEMP TABLE alpha_sources ON COMMIT DROP AS
  SELECT id, row_number() OVER (ORDER BY sort_order DESC, id) - 1 AS want
  FROM lead_sources WHERE agency_id = '11111111-1111-1111-1111-111111111111';
SELECT lives_ok(
  $$ SELECT reorder_lead_sources(ARRAY(SELECT id FROM alpha_sources ORDER BY want)) $$,
  'a manager saves a new order'
);
SELECT is_empty(
  $$ SELECT s.id FROM lead_sources s JOIN alpha_sources a USING (id) WHERE s.sort_order <> a.want $$,
  'each source gets its position in the order sent'
);
SELECT throws_ok(
  $$ SELECT reorder_lead_sources(ARRAY(SELECT id FROM alpha_sources ORDER BY want) ||
       (SELECT id FROM beta_source)) $$,
  'P0001', 'errors.not_found',
  'another agency''s source refuses the whole order'
);
SELECT throws_ok(
  $$ SELECT reorder_lead_sources(ARRAY[(SELECT id FROM alpha_sources LIMIT 1), (SELECT id FROM alpha_sources LIMIT 1)]) $$,
  'P0001', 'validation.failed',
  'the same source twice is refused'
);
SELECT pg_temp.act_as('11111111-4444-4444-4444-444444444444');
SELECT throws_ok(
  $$ SELECT reorder_lead_sources(ARRAY(SELECT id FROM alpha_sources ORDER BY want DESC)) $$,
  'P0001', 'errors.forbidden',
  'a broker cannot reorder'
);
SELECT is_empty(
  $$ SELECT s.id FROM lead_sources s JOIN alpha_sources a USING (id) WHERE s.sort_order <> a.want $$,
  'the refused calls changed nothing'
);
RESET ROLE;
SET ROLE anon;
SELECT throws_ok($$ SELECT reorder_lead_sources(ARRAY[]::uuid[]) $$, '42501', NULL, 'anon cannot call reorder_lead_sources');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
