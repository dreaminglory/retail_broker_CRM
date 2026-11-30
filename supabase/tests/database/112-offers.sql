-- spec: property-deals (AD-074). Offers: schema, RLS, make_offer, decide_offer, the guard and audit.
BEGIN;
SELECT plan(58);

-- Setup as the superuser. Ids: 112 + kind + n.
--   users     ...112000000001 broker A, ...02 manager A, ...03 broker B
--   agencies  ...11210000000a / b
--   contacts  ...112200000001 buyer A, ...02 owner A
--   deals     ...112300000001 buyer A, ...02 seller A, ...03 tenant A, ...04 lost buyer A
--   props     ...112400000001 sale active, ...02 sale reserved, ...03 rent active,
--             ...04 closed sale only, ...05 sale active (rejected link), ...06 sale active (no link)
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-112000000001', 'broker@of1.example'),
  ('00000000-0000-0000-0000-112000000002', 'manager@of1.example'),
  ('00000000-0000-0000-0000-112000000003', 'broker@of2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-11210000000a', 'Offers 1', 'offers-1'),
  ('00000000-0000-0000-0000-11210000000b', 'Offers 2', 'offers-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112000000001', 'broker', 'active'),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112000000002', 'manager', 'active'),
  ('00000000-0000-0000-0000-11210000000b', '00000000-0000-0000-0000-112000000003', 'broker', 'active');

SELECT seed_agency_defaults('00000000-0000-0000-0000-11210000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-11210000000b');

INSERT INTO contacts (id, agency_id, first_name, display_name, type) VALUES
  ('00000000-0000-0000-0000-112200000001', '00000000-0000-0000-0000-11210000000a', 'Buyer', 'Buyer', 'person'),
  ('00000000-0000-0000-0000-112200000002', '00000000-0000-0000-0000-11210000000a', 'Owner', 'Owner', 'person');

INSERT INTO opportunities (id, agency_id, title, type, primary_contact_id, assigned_to, status, stage_id)
SELECT o.id::uuid, '00000000-0000-0000-0000-11210000000a', o.title, o.type, o.contact::uuid,
       '00000000-0000-0000-0000-112000000001', 'active',
       (SELECT id FROM stages s WHERE s.agency_id = '00000000-0000-0000-0000-11210000000a' ORDER BY sort_order LIMIT 1)
FROM (VALUES
  ('00000000-0000-0000-0000-112300000001', 'Buyer A', 'buyer', '00000000-0000-0000-0000-112200000001'),
  ('00000000-0000-0000-0000-112300000002', 'Seller A', 'seller', '00000000-0000-0000-0000-112200000002'),
  ('00000000-0000-0000-0000-112300000003', 'Tenant A', 'tenant', '00000000-0000-0000-0000-112200000001'),
  ('00000000-0000-0000-0000-112300000004', 'Lost A', 'buyer', '00000000-0000-0000-0000-112200000001')
) AS o(id, title, type, contact);

INSERT INTO properties (id, agency_id, code, type, settlement_id, status)
SELECT p.id::uuid, '00000000-0000-0000-0000-11210000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'
FROM (VALUES
  ('00000000-0000-0000-0000-112400000001'), ('00000000-0000-0000-0000-112400000002'),
  ('00000000-0000-0000-0000-112400000003'), ('00000000-0000-0000-0000-112400000004'),
  ('00000000-0000-0000-0000-112400000005'), ('00000000-0000-0000-0000-112400000006')
) AS p(id);

INSERT INTO listings (agency_id, property_id, offer_type, price, status) VALUES
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112400000001', 'sale', 235000, 'active'),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112400000002', 'sale', 150000, 'reserved'),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112400000003', 'rent', 700, 'active'),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112400000004', 'sale', 90000, 'closed'),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112400000005', 'sale', 120000, 'active'),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112400000006', 'sale', 110000, 'active');

INSERT INTO opportunity_properties (agency_id, opportunity_id, property_id, relation, status, rejected_reason) VALUES
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000001', 'candidate', 'viewed', NULL),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000002', 'candidate', 'candidate', NULL),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000004', 'candidate', 'candidate', NULL),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000005', 'candidate', 'rejected', 'Too far'),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112300000003', '00000000-0000-0000-0000-112400000003', 'candidate', 'candidate', NULL),
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112300000004', '00000000-0000-0000-0000-112400000001', 'candidate', 'candidate', NULL);
INSERT INTO opportunity_properties (agency_id, opportunity_id, property_id, relation) VALUES
  ('00000000-0000-0000-0000-11210000000a', '00000000-0000-0000-0000-112300000002', '00000000-0000-0000-0000-112400000001', 'subject');

UPDATE opportunities SET status = 'lost' WHERE id = '00000000-0000-0000-0000-112300000004';

CREATE FUNCTION pg_temp.act_as(p_user TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',
    format('{"sub": "00000000-0000-0000-0000-%s", "role": "authenticated"}', p_user), true);
  SET ROLE authenticated;
END;
$$;

CREATE FUNCTION pg_temp.link_status(p_deal TEXT, p_property TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT status FROM opportunity_properties
  WHERE opportunity_id = ('00000000-0000-0000-0000-' || p_deal)::uuid
    AND property_id = ('00000000-0000-0000-0000-' || p_property)::uuid;
$$;

-- ── Schema ───────────────────────────────────────────────────────────────────

SELECT has_table('offers', 'offers exists');
SELECT col_type_is('offers', 'amount', 'numeric(12,2)', 'amounts are numeric(12,2) EUR (AD-037)');

-- ── AC-5: offer → counter → accept ───────────────────────────────────────────

SELECT pg_temp.act_as('112000000001');

SELECT set_config('test.o1', make_offer(
  '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000001',
  220000, current_date + 7, '  С ипотечен кредит  ', NULL)::text, true);

SELECT results_eq(
  $$ SELECT o.side, o.status, o.amount, o.valid_until = current_date + 7, o.conditions, o.decided_at IS NULL, l.offer_type
     FROM offers o JOIN listings l ON l.id = o.listing_id WHERE o.id = current_setting('test.o1')::uuid $$,
  $$ VALUES ('client'::text, 'pending'::text, 220000.00::numeric(12,2), true, 'С ипотечен кредит'::text, true, 'sale'::text) $$,
  'a first offer is the client''s, pending, on the property''s sale listing'
);
SELECT is(pg_temp.link_status('112300000001', '112400000001'), 'offered', 'the first offer moves a viewed link to offered');

SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000001',
       225000, NULL, NULL, NULL) $$,
  'P0001', 'errors.offer.pending_exists', 'a second pending offer on the link is refused'
);

SELECT set_config('test.o2', make_offer(
  '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000001',
  230000, NULL, NULL, current_setting('test.o1')::uuid)::text, true);

SELECT results_eq(
  $$ SELECT status, decided_at IS NOT NULL FROM offers WHERE id = current_setting('test.o1')::uuid $$,
  $$ VALUES ('countered'::text, true) $$,
  'a counter sets its parent countered and decided'
);
SELECT results_eq(
  $$ SELECT side, status, parent_id FROM offers WHERE id = current_setting('test.o2')::uuid $$,
  $$ SELECT 'owner'::text, 'pending'::text, current_setting('test.o1')::uuid $$,
  'the counter is the owner''s, pending, answering the first offer'
);
SELECT throws_ok(
  format($$ SELECT make_offer('00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000001',
       228000, NULL, NULL, %L) $$, current_setting('test.o1')),
  'P0001', 'errors.offer.parent', 'a countered offer can''t be countered again'
);

SELECT set_config('test.o3', make_offer(
  '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000001',
  228000, NULL, NULL, current_setting('test.o2')::uuid)::text, true);
SELECT is(
  (SELECT side FROM offers WHERE id = current_setting('test.o3')::uuid),
  'client', 'sides alternate'
);

SELECT lives_ok(
  format($$ SELECT decide_offer(%L, 'accepted') $$, current_setting('test.o3')),
  'the owner accepts the client''s counter'
);
SELECT results_eq(
  $$ SELECT status, decided_at IS NOT NULL FROM offers WHERE id = current_setting('test.o3')::uuid $$,
  $$ VALUES ('accepted'::text, true) $$,
  'the offer is accepted and decided'
);
SELECT is(pg_temp.link_status('112300000001', '112400000001'), 'selected', 'accepting selects the link');
SELECT results_eq(
  $$ SELECT status FROM opportunities WHERE id = '00000000-0000-0000-0000-112300000001' $$,
  $$ VALUES ('active'::text) $$,
  'accepting doesn''t close the deal (A5)'
);

-- ── F3: decided offers are read-only ─────────────────────────────────────────

SELECT throws_ok(
  format($$ SELECT decide_offer(%L, 'rejected') $$, current_setting('test.o3')),
  'P0001', 'errors.offer.decided', 'a decided offer can''t be decided again'
);
SELECT throws_ok(
  $$ UPDATE offers SET status = 'rejected' WHERE id = current_setting('test.o3')::uuid $$,
  'P0001', 'errors.offer.through_rpc', 'a direct status update is refused'
);
SELECT throws_ok(
  $$ UPDATE offers SET amount = 1 WHERE id = current_setting('test.o3')::uuid $$,
  '42501', NULL, 'a member can''t change an offer''s amount'
);
SELECT throws_ok(
  $$ INSERT INTO offers (agency_id, opportunity_id, property_id, listing_id, side, amount)
     SELECT agency_id, opportunity_id, property_id, listing_id, 'client', 1
     FROM offers WHERE id = current_setting('test.o3')::uuid $$,
  'P0001', 'errors.offer.through_rpc', 'a direct insert is refused'
);

-- Even with the flag, a decided offer stays read-only.
SELECT set_config('app.offer_write', 'rpc', true);
SELECT throws_ok(
  $$ UPDATE offers SET status = 'rejected' WHERE id = current_setting('test.o3')::uuid $$,
  'P0001', 'errors.offer.decided', 'the guard refuses a change to a decided offer'
);
SELECT set_config('app.offer_write', '', true);

-- ── L7: one selected link per deal ───────────────────────────────────────────

SELECT set_config('test.o4', make_offer(
  '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000002',
  140000, NULL, NULL, NULL)::text, true);
SELECT is(pg_temp.link_status('112300000001', '112400000002'), 'offered', 'a reserved listing takes an offer');
SELECT throws_ok(
  format($$ SELECT decide_offer(%L, 'accepted') $$, current_setting('test.o4')),
  'P0001', 'errors.offer.other_selected', 'accepting while another link is selected is refused'
);
SELECT lives_ok(
  format($$ SELECT decide_offer(%L, 'rejected') $$, current_setting('test.o4')),
  'the offer can be rejected'
);
SELECT is(pg_temp.link_status('112300000001', '112400000002'), 'offered', 'rejecting leaves the link offered');

SELECT set_config('test.o5', make_offer(
  '00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000002',
  145000, NULL, NULL, NULL)::text, true);
SELECT results_eq(
  $$ SELECT side, parent_id IS NULL FROM offers WHERE id = current_setting('test.o5')::uuid $$,
  $$ VALUES ('client'::text, true) $$,
  'after a rejection a new chain starts on the link'
);
SELECT lives_ok(
  format($$ SELECT decide_offer(%L, 'withdrawn') $$, current_setting('test.o5')),
  'the offer can be withdrawn'
);
SELECT is((SELECT status FROM offers WHERE id = current_setting('test.o5')::uuid), 'withdrawn', 'withdrawn is final');

-- ── Where an offer can't be made ─────────────────────────────────────────────

SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000002', '00000000-0000-0000-0000-112400000001', 200000, NULL, NULL, NULL) $$,
  'P0001', 'errors.offer.deal_type', 'a seller deal gets no offer'
);
SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000004', 80000, NULL, NULL, NULL) $$,
  'P0001', 'errors.offer.no_open_listing', 'a closed listing gets no offer'
);
SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000005', 100000, NULL, NULL, NULL) $$,
  'P0001', 'errors.offer.link_rejected', 'a rejected property gets no offer'
);
SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000001', '00000000-0000-0000-0000-112400000006', 100000, NULL, NULL, NULL) $$,
  'P0001', 'errors.offer.no_link', 'a property that isn''t a candidate of the deal gets no offer'
);
SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000004', '00000000-0000-0000-0000-112400000001', 100000, NULL, NULL, NULL) $$,
  'P0001', 'errors.offer.deal_closed', 'a closed deal gets no offer'
);
SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000003', '00000000-0000-0000-0000-112400000003', 0, NULL, NULL, NULL) $$,
  'P0001', 'errors.offer.amount', 'the amount must be above zero'
);
SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000003', '00000000-0000-0000-0000-112400000003', 650, NULL, repeat('x', 1001), NULL) $$,
  'P0001', 'errors.offer.conditions', 'conditions are at most 1,000 characters'
);
SELECT set_config('test.o6', make_offer(
  '00000000-0000-0000-0000-112300000003', '00000000-0000-0000-0000-112400000003',
  650, NULL, NULL, NULL)::text, true);
SELECT is(
  (SELECT l.offer_type FROM offers o JOIN listings l ON l.id = o.listing_id WHERE o.id = current_setting('test.o6')::uuid),
  'rent', 'a tenant deal''s offer is on the rent listing'
);
SELECT throws_ok(
  format($$ SELECT decide_offer(%L, 'countered') $$, current_setting('test.o6')),
  'P0001', 'errors.offer.decision', 'countering goes through make_offer, not decide_offer'
);

-- ── Audit ────────────────────────────────────────────────────────────────────

SELECT results_eq(
  $$ SELECT action, old_value, new_value, metadata->>'property_id', metadata->>'amount', metadata->>'side'
     FROM audit_log WHERE entity_type = 'offer' AND entity_id = current_setting('test.o1')::uuid
     ORDER BY performed_at, action $$,
  $$ VALUES ('created'::text, NULL::text, 'pending'::text, '00000000-0000-0000-0000-112400000001'::text, '220000.00'::text, 'client'::text),
            ('status_change', 'pending', 'countered', '00000000-0000-0000-0000-112400000001', '220000.00', 'client') $$,
  'each offer change is one audit row carrying the property and the amount'
);
SELECT is(
  (SELECT metadata->>'parent_id' FROM audit_log
   WHERE entity_type = 'offer' AND entity_id = current_setting('test.o2')::uuid AND action = 'created'),
  current_setting('test.o1'), 'a counter''s audit row names the offer it answers'
);

-- ── Task 10: the deposit (AC-6, part) ────────────────────────────────────────

SELECT lives_ok(
  format($$ SELECT record_deposit(%L, 5000, current_date - 1, NULL) $$, current_setting('test.o3')),
  'a broker records a €5,000 deposit on the accepted sale offer'
);
SELECT results_eq(
  $$ SELECT deposit_amount, deposit_paid_on = current_date - 1, preliminary_contract_on FROM offers WHERE id = current_setting('test.o3')::uuid $$,
  $$ VALUES (5000.00::numeric(12,2), true, NULL::date) $$,
  'the deposit and its date are on the offer; the contract date can come later'
);
SELECT is(
  (SELECT status FROM listings WHERE property_id = '00000000-0000-0000-0000-112400000001' AND offer_type = 'sale'),
  'reserved', 'the deposit reserves the active listing'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_type = 'offer' AND entity_id = current_setting('test.o3')::uuid AND field_name = 'deposit'),
  1, 'the deposit is one audit row on the offer'
);
SELECT lives_ok(
  format($$ SELECT record_deposit(%L, 5000, current_date - 1, current_date + 10) $$, current_setting('test.o3')),
  'the broker adds the preliminary contract date later'
);
SELECT throws_ok(
  format($$ SELECT record_deposit(%L, 5500, current_date - 1, current_date + 10) $$, current_setting('test.o3')),
  'P0001', 'errors.offer.deposit_locked', 'a broker can''t change the deposit once set'
);
SELECT throws_ok(
  format($$ SELECT record_deposit(%L, 5000, current_date - 1, current_date + 11) $$, current_setting('test.o3')),
  'P0001', 'errors.offer.deposit_locked', 'nor the contract date once set'
);
SELECT throws_ok(
  $$ UPDATE offers SET deposit_amount = 1 WHERE id = current_setting('test.o3')::uuid $$,
  'P0001', 'errors.offer.through_rpc', 'a direct deposit update is refused'
);
SELECT throws_ok(
  format($$ SELECT record_deposit(%L, 5000, current_date, NULL) $$, current_setting('test.o4')),
  'P0001', 'errors.offer.deposit_not_accepted', 'a rejected offer takes no deposit'
);
SELECT lives_ok(
  format($$ SELECT decide_offer(%L, 'accepted') $$, current_setting('test.o6')),
  'the tenant accepts the rent offer'
);
SELECT throws_ok(
  format($$ SELECT record_deposit(%L, 650, current_date, NULL) $$, current_setting('test.o6')),
  'P0001', 'errors.offer.deposit_rent', 'a rent offer takes no deposit (A3)'
);
SELECT throws_ok(
  format($$ SELECT record_deposit(%L, 5000, NULL, NULL) $$, current_setting('test.o3')),
  'P0001', 'errors.offer.deposit_paid_on', 'the deposit needs its paid date'
);
SELECT throws_ok(
  format($$ SELECT record_deposit(%L, 0, current_date, NULL) $$, current_setting('test.o3')),
  'P0001', 'errors.offer.deposit_amount', 'the deposit is above zero'
);

SELECT pg_temp.act_as('112000000002');
SELECT lives_ok(
  format($$ SELECT record_deposit(%L, 6000, current_date - 2, current_date + 12) $$, current_setting('test.o3')),
  'a manager corrects the deposit'
);
SELECT results_eq(
  $$ SELECT deposit_amount, deposit_paid_on = current_date - 2, preliminary_contract_on = current_date + 12 FROM offers WHERE id = current_setting('test.o3')::uuid $$,
  $$ VALUES (6000.00::numeric(12,2), true, true) $$,
  'the correction is saved'
);
SELECT pg_temp.act_as('112000000001');

-- ── AC-10: RLS ───────────────────────────────────────────────────────────────

DELETE FROM offers WHERE id = current_setting('test.o6')::uuid;
SELECT is(
  (SELECT count(*)::int FROM offers WHERE id = current_setting('test.o6')::uuid),
  1, 'a broker can''t delete an offer'
);

SELECT pg_temp.act_as('112000000003');
SELECT is((SELECT count(*)::int FROM offers), 0, 'Beta reads no Alpha offers');
SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000003', '00000000-0000-0000-0000-112400000003', 600, NULL, NULL, NULL) $$,
  'P0001', 'errors.not_found', 'Beta can''t make an offer on an Alpha deal'
);
SELECT throws_ok(
  format($$ SELECT decide_offer(%L, 'rejected') $$, current_setting('test.o6')),
  'P0001', 'errors.not_found', 'Beta can''t decide an Alpha offer'
);

RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
SET ROLE anon;
SELECT throws_ok($$ SELECT count(*) FROM offers $$, '42501', NULL, 'anon reads no offers');
SELECT throws_ok(
  $$ SELECT make_offer('00000000-0000-0000-0000-112300000003', '00000000-0000-0000-0000-112400000003', 600, NULL, NULL, NULL) $$,
  '42501', NULL, 'anon can''t make an offer'
);

SELECT pg_temp.act_as('112000000002');
DELETE FROM offers WHERE id = current_setting('test.o1')::uuid;
SELECT is(
  (SELECT count(*)::int FROM offers WHERE id IN (current_setting('test.o1')::uuid, current_setting('test.o2')::uuid, current_setting('test.o3')::uuid)),
  0, 'a manager can delete an offer, and its counters go with it'
);

SELECT * FROM finish();

ROLLBACK;
