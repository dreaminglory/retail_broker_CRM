-- spec: property-deals, Task 14 (FR-VIE-05, FR-OFF-06, AC-9). smart_list_opportunities_at's two
-- new keys at a fixed instant: viewing_feedback_due (a `scheduled` viewing whose time plus
-- duration has passed) and offer_pending (a `pending` offer), their oldest-first sorts, the counts,
-- and another agency's rows never showing.
--
-- The clock: 2026-12-01 10:00 UTC. Setup as the superuser; viewings and offers go in with the
-- write guards and their task/audit triggers off (session_replication_role), as their RPCs are
-- tested in 111 and 112. Ids: 114 + kind + n.
BEGIN;
SELECT plan(12);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-114000000001', 'broker@slpd1.example'),
  ('00000000-0000-0000-0000-114000000002', 'broker@slpd2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-11410000000a', 'SL deals 1', 'sl-deals-1'),
  ('00000000-0000-0000-0000-11410000000b', 'SL deals 2', 'sl-deals-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114000000001', 'broker', 'active'),
  ('00000000-0000-0000-0000-11410000000b', '00000000-0000-0000-0000-114000000002', 'broker', 'active');

SELECT seed_agency_defaults('00000000-0000-0000-0000-11410000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-11410000000b');

-- Deals: 1 past viewing, 2 viewing tomorrow, 3 viewing in progress, 4 past viewing done,
-- 5 two past viewings (the older one first in the sort), 6 another agency's past viewing.
INSERT INTO opportunities (id, agency_id, title, type, assigned_to, status, stage_id, created_at)
SELECT o.id::uuid, o.agency::uuid, o.title, 'buyer', o.owner::uuid, 'active',
       (SELECT id FROM stages s WHERE s.agency_id = o.agency::uuid ORDER BY sort_order LIMIT 1),
       o.created::timestamptz
FROM (VALUES
  ('00000000-0000-0000-0000-114300000001', '00000000-0000-0000-0000-11410000000a', 'Past viewing',     '00000000-0000-0000-0000-114000000001', '2026-11-01 08:00+00'),
  ('00000000-0000-0000-0000-114300000002', '00000000-0000-0000-0000-11410000000a', 'Viewing tomorrow', '00000000-0000-0000-0000-114000000001', '2026-11-02 08:00+00'),
  ('00000000-0000-0000-0000-114300000003', '00000000-0000-0000-0000-11410000000a', 'Viewing now',      '00000000-0000-0000-0000-114000000001', '2026-11-03 08:00+00'),
  ('00000000-0000-0000-0000-114300000004', '00000000-0000-0000-0000-11410000000a', 'Viewing done',     '00000000-0000-0000-0000-114000000001', '2026-11-04 08:00+00'),
  ('00000000-0000-0000-0000-114300000005', '00000000-0000-0000-0000-11410000000a', 'Two past',         '00000000-0000-0000-0000-114000000001', '2026-11-05 08:00+00'),
  ('00000000-0000-0000-0000-114300000006', '00000000-0000-0000-0000-11410000000b', 'Other agency',     '00000000-0000-0000-0000-114000000002', '2026-11-06 08:00+00')
) AS o(id, agency, title, owner, created);

INSERT INTO properties (id, agency_id, code, type, settlement_id, status) VALUES
  ('00000000-0000-0000-0000-114400000001', '00000000-0000-0000-0000-11410000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active'),
  ('00000000-0000-0000-0000-114400000002', '00000000-0000-0000-0000-11410000000b', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active');
INSERT INTO listings (id, agency_id, property_id, offer_type, price, status) VALUES
  ('00000000-0000-0000-0000-114500000001', '00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114400000001', 'sale', 100000, 'active'),
  ('00000000-0000-0000-0000-114500000002', '00000000-0000-0000-0000-11410000000b', '00000000-0000-0000-0000-114400000002', 'sale', 100000, 'active');

SET LOCAL session_replication_role = replica;

INSERT INTO viewings (agency_id, opportunity_id, property_id, task_id, scheduled_at, duration_minutes, assigned_to, status, interest, completed_at)
SELECT v.agency::uuid, v.deal::uuid, v.prop::uuid, gen_random_uuid(), v.at::timestamptz, v.mins, v.owner::uuid, v.status,
       CASE WHEN v.status = 'done' THEN 'high' END, CASE WHEN v.status = 'done' THEN v.at::timestamptz + INTERVAL '1 hour' END
FROM (VALUES
  -- Ended 09:45, before 10:00: due.
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000001', '00000000-0000-0000-0000-114400000001', '2026-12-01 09:00+00', 45, '00000000-0000-0000-0000-114000000001', 'scheduled'),
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000002', '00000000-0000-0000-0000-114400000001', '2026-12-02 09:00+00', 45, '00000000-0000-0000-0000-114000000001', 'scheduled'),
  -- 09:30 + 45 min ends 10:15: still on.
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000003', '00000000-0000-0000-0000-114400000001', '2026-12-01 09:30+00', 45, '00000000-0000-0000-0000-114000000001', 'scheduled'),
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000004', '00000000-0000-0000-0000-114400000001', '2026-11-30 09:00+00', 45, '00000000-0000-0000-0000-114000000001', 'done'),
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000005', '00000000-0000-0000-0000-114400000001', '2026-11-25 09:00+00', 60, '00000000-0000-0000-0000-114000000001', 'scheduled'),
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000005', '00000000-0000-0000-0000-114400000001', '2026-11-28 09:00+00', 60, '00000000-0000-0000-0000-114000000001', 'scheduled'),
  ('00000000-0000-0000-0000-11410000000b', '00000000-0000-0000-0000-114300000006', '00000000-0000-0000-0000-114400000002', '2026-11-20 09:00+00', 45, '00000000-0000-0000-0000-114000000002', 'scheduled')
) AS v(agency, deal, prop, at, mins, owner, status);

-- Pending offers: deal 1 on 28 Nov, deal 2 on 20 Nov (oldest), deal 6 in the other agency;
-- deal 4's offer is accepted.
INSERT INTO offers (agency_id, opportunity_id, property_id, listing_id, side, amount, status, decided_at, created_at)
SELECT x.agency::uuid, x.deal::uuid, x.prop::uuid, x.listing::uuid, 'client', 95000, x.status,
       CASE WHEN x.status = 'pending' THEN NULL ELSE x.at::timestamptz END, x.at::timestamptz
FROM (VALUES
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000001', '00000000-0000-0000-0000-114400000001', '00000000-0000-0000-0000-114500000001', 'pending',  '2026-11-28 09:00+00'),
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000002', '00000000-0000-0000-0000-114400000001', '00000000-0000-0000-0000-114500000001', 'pending',  '2026-11-20 09:00+00'),
  ('00000000-0000-0000-0000-11410000000a', '00000000-0000-0000-0000-114300000004', '00000000-0000-0000-0000-114400000001', '00000000-0000-0000-0000-114500000001', 'accepted', '2026-11-10 09:00+00'),
  ('00000000-0000-0000-0000-11410000000b', '00000000-0000-0000-0000-114300000006', '00000000-0000-0000-0000-114400000002', '00000000-0000-0000-0000-114500000002', 'pending',  '2026-11-01 09:00+00')
) AS x(agency, deal, prop, listing, status, at);

SET LOCAL session_replication_role = origin;

CREATE FUNCTION pg_temp.titles(p_filter jsonb) RETURNS text[] LANGUAGE sql AS $$
  SELECT COALESCE(array_agg(r.title ORDER BY r.n), ARRAY[]::text[])
  FROM (SELECT o.title, row_number() OVER () AS n
        FROM smart_list_opportunities_at('2026-12-01 10:00+00', p_filter, 100, 0, NULL) o) r
$$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-114000000001', 'role', 'authenticated')::text, true);

-- ── viewing_feedback_due (FR-VIE-05) ─────────────────────────────────────────

SELECT is(
  pg_temp.titles('{"viewing_feedback_due": true, "sort": "viewing_due_asc"}'),
  ARRAY['Two past', 'Past viewing'],
  'viewing_feedback_due lists deals with a past scheduled viewing, oldest viewing first (AC-9)'
);
SELECT ok(
  NOT ('Viewing tomorrow' = ANY (pg_temp.titles('{"viewing_feedback_due": true}'))),
  'a viewing tomorrow is not due'
);
SELECT ok(
  NOT ('Viewing now' = ANY (pg_temp.titles('{"viewing_feedback_due": true}'))),
  'a viewing still in its time window is not due'
);
SELECT ok(
  NOT ('Viewing done' = ANY (pg_temp.titles('{"viewing_feedback_due": true}'))),
  'a completed viewing is not due'
);
SELECT is(
  (SELECT count(*)::int FROM smart_list_opportunities_at('2026-12-01 10:00+00', '{"viewing_feedback_due": true}', 100, 0, NULL)),
  2,
  'a deal with two due viewings is one row'
);
SELECT is(
  pg_temp.titles('{"viewing_feedback_due": false}'),
  pg_temp.titles('{}'),
  'viewing_feedback_due false filters nothing'
);

-- ── offer_pending (FR-OFF-06) ────────────────────────────────────────────────

SELECT is(
  pg_temp.titles('{"offer_pending": true, "sort": "offer_pending_asc"}'),
  ARRAY['Viewing tomorrow', 'Past viewing'],
  'offer_pending lists deals with a pending offer, oldest offer first; an accepted one is not pending (AC-9)'
);
SELECT is(
  pg_temp.titles('{"offer_pending": true, "viewing_feedback_due": true}'),
  ARRAY['Past viewing'],
  'the two keys combine'
);

-- ── Sorts, keyset paging, counts ─────────────────────────────────────────────

SELECT is(
  pg_temp.titles('{"offer_pending": true, "sort": "viewing_due_asc"}'),
  pg_temp.titles('{"offer_pending": true, "sort": "created_desc"}'),
  'a sort without its key falls back to newest first'
);
SELECT is(
  (SELECT array_agg(o.title) FROM smart_list_opportunities_at('2026-12-01 10:00+00', '{"offer_pending": true, "sort": "offer_pending_asc"}', 10, 0,
     (SELECT sort_key FROM smart_list_opportunities_at('2026-12-01 10:00+00', '{"offer_pending": true, "sort": "offer_pending_asc"}', 1, 0, NULL))) o),
  ARRAY['Past viewing'],
  'p_after continues after the first row of the oldest-offer sort'
);
SELECT results_eq(
  $$ SELECT key, count FROM smart_list_counts('[
       {"key": "v", "entity": "opportunity", "filter": {"viewing_feedback_due": true, "sort": "viewing_due_asc"}},
       {"key": "o", "entity": "opportunity", "filter": {"offer_pending": true, "sort": "offer_pending_asc"}}
     ]'::jsonb) $$,
  -- smart_list_counts reads now(), not the fixed instant: compare with the list at now().
  $$ VALUES
       ('v', (SELECT count(*)::int FROM smart_list_opportunities('{"viewing_feedback_due": true}', 100, 0, NULL))),
       ('o', (SELECT count(*)::int FROM smart_list_opportunities('{"offer_pending": true}', 100, 0, NULL))) $$,
  'smart_list_counts counts both lists as their rows'
);

-- ── Another agency ───────────────────────────────────────────────────────────

SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-114000000002', 'role', 'authenticated')::text, true);
SELECT is(
  pg_temp.titles('{"viewing_feedback_due": true, "offer_pending": true}'),
  ARRAY['Other agency'],
  'each agency sees only its own deals'
);

SELECT * FROM finish();
ROLLBACK;
