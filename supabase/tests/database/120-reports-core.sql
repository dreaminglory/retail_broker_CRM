-- spec: manager-insight (AD-083, AD-085). report_kpis, report_won_by_month, report_funnel,
-- report_sources and deal_value on a fixed fixture; broker scope forced; Beta isolated; anon refused.
BEGIN;
SELECT plan(23);

-- Ids: 120 + kind + n.
--   users     ...120000000001 owner A, ...02 broker 1 A, ...03 broker 2 A, ...04 owner B
--   agencies  ...12010000000a / b (Europe/Sofia by default)
--   sources   ...120200000001 'Src A', ...02 'Src B'
--   deals     ...1203000000NN   inquiries ...1205000000NN   offers ...1206000000NN
--   viewings  ...1207000000NN   tasks     ...1208000000NN
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-120000000001', 'owner@rp1.example'),
  ('00000000-0000-0000-0000-120000000002', 'broker1@rp1.example'),
  ('00000000-0000-0000-0000-120000000003', 'broker2@rp1.example'),
  ('00000000-0000-0000-0000-120000000004', 'owner@rp2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-12010000000a', 'Reports 1', 'reports-1'),
  ('00000000-0000-0000-0000-12010000000b', 'Reports 2', 'reports-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-12010000000a', '00000000-0000-0000-0000-120000000001', 'owner', 'active'),
  ('00000000-0000-0000-0000-12010000000a', '00000000-0000-0000-0000-120000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-12010000000a', '00000000-0000-0000-0000-120000000003', 'broker', 'active'),
  ('00000000-0000-0000-0000-12010000000b', '00000000-0000-0000-0000-120000000004', 'owner', 'active');

SELECT seed_agency_defaults('00000000-0000-0000-0000-12010000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-12010000000b');

-- The fixture writes closed, accepted and contacted records directly, so the write guards and
-- their task/audit triggers are off while it is built (as 114).
SET LOCAL session_replication_role = replica;

INSERT INTO lead_sources (id, agency_id, name, channel) VALUES
  ('00000000-0000-0000-0000-120200000001', '00000000-0000-0000-0000-12010000000a', 'Src A', 'other'),
  ('00000000-0000-0000-0000-120200000002', '00000000-0000-0000-0000-12010000000a', 'Src B', 'other');

INSERT INTO properties (id, agency_id, code, type, settlement_id, status) VALUES
  ('00000000-0000-0000-0000-120400000001', '00000000-0000-0000-0000-12010000000a', 0, 'garage',
   (SELECT id FROM settlements WHERE ekatte = '68134'), 'active');
INSERT INTO listings (id, agency_id, property_id, offer_type, price, status) VALUES
  ('00000000-0000-0000-0000-120410000001', '00000000-0000-0000-0000-12010000000a',
   '00000000-0000-0000-0000-120400000001', 'sale', 200000, 'active');

-- B1 = broker 1, B2 = broker 2. Times are Europe/Sofia.
--   d1  won  B1 created 11-02 closed 11-10  expected 180k, rejected 190k, accepted 200k → 200k
--   d2  won  B1 created 10-15 closed 11-20  expected 50k, no offer                       →  50k
--   d3  won  B2 created 11-05 closed 11-25  no value                                    → none
--   d4  won  B2 created 09-01 closed 10-20  expected 70k                                 (October)
--   d5  lost B1 created 11-03 closed 11-12  done viewing
--   d6  open B2 created 11-06               accepted offer with deposit
--   d7  open B1 created 11-07               pending offer
--   d8  open B1 created 11-08               nothing
--   d9  won  B2 created 08-01 closed 11-30 23:30 expected 10k                             (November)
--   d10 won  B2 created 08-01 closed 12-01 00:30 expected 99 999                          (December)
INSERT INTO opportunities (id, agency_id, title, type, stage_id, assigned_to, status, expected_value, created_at, closed_at)
SELECT d.id::uuid, '00000000-0000-0000-0000-12010000000a', d.title, 'buyer',
       (SELECT id FROM stages s WHERE s.agency_id = '00000000-0000-0000-0000-12010000000a' ORDER BY sort_order LIMIT 1),
       d.broker::uuid, d.status, d.expected, d.created::timestamptz, d.closed::timestamptz
FROM (VALUES
  ('00000000-0000-0000-0000-120300000001', 'd1', '00000000-0000-0000-0000-120000000002', 'won',    180000, '2026-11-02 10:00 Europe/Sofia', '2026-11-10 12:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120300000002', 'd2', '00000000-0000-0000-0000-120000000002', 'won',     50000, '2026-10-15 10:00 Europe/Sofia', '2026-11-20 12:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120300000003', 'd3', '00000000-0000-0000-0000-120000000003', 'won',      NULL, '2026-11-05 10:00 Europe/Sofia', '2026-11-25 12:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120300000004', 'd4', '00000000-0000-0000-0000-120000000003', 'won',     70000, '2026-09-01 10:00 Europe/Sofia', '2026-10-20 12:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120300000005', 'd5', '00000000-0000-0000-0000-120000000002', 'lost',     NULL, '2026-11-03 10:00 Europe/Sofia', '2026-11-12 12:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120300000006', 'd6', '00000000-0000-0000-0000-120000000003', 'active',   NULL, '2026-11-06 10:00 Europe/Sofia', NULL),
  ('00000000-0000-0000-0000-120300000007', 'd7', '00000000-0000-0000-0000-120000000002', 'active',   NULL, '2026-11-07 10:00 Europe/Sofia', NULL),
  ('00000000-0000-0000-0000-120300000008', 'd8', '00000000-0000-0000-0000-120000000002', 'active',   NULL, '2026-11-08 10:00 Europe/Sofia', NULL),
  ('00000000-0000-0000-0000-120300000009', 'd9', '00000000-0000-0000-0000-120000000003', 'won',     10000, '2026-08-01 10:00 Europe/Sofia', '2026-11-30 23:30 Europe/Sofia'),
  ('00000000-0000-0000-0000-120300000010', 'd10', '00000000-0000-0000-0000-120000000003', 'won',    99999, '2026-08-01 10:00 Europe/Sofia', '2026-12-01 00:30 Europe/Sofia')
) AS d(id, title, broker, status, expected, created, closed);

INSERT INTO offers (id, agency_id, opportunity_id, property_id, listing_id, side, amount, status, decided_at, deposit_amount, deposit_paid_on)
SELECT f.id::uuid, '00000000-0000-0000-0000-12010000000a', f.deal::uuid,
       '00000000-0000-0000-0000-120400000001', '00000000-0000-0000-0000-120410000001',
       'client', f.amount, f.status, f.decided::timestamptz, f.deposit, f.paid_on::date
FROM (VALUES
  ('00000000-0000-0000-0000-120600000001', '00000000-0000-0000-0000-120300000001', 190000, 'rejected', '2026-11-05 10:00 Europe/Sofia', NULL, NULL),
  ('00000000-0000-0000-0000-120600000002', '00000000-0000-0000-0000-120300000001', 200000, 'accepted', '2026-11-09 10:00 Europe/Sofia', NULL, NULL),
  ('00000000-0000-0000-0000-120600000003', '00000000-0000-0000-0000-120300000006', 150000, 'accepted', '2026-11-15 10:00 Europe/Sofia', 5000, '2026-11-16'),
  ('00000000-0000-0000-0000-120600000004', '00000000-0000-0000-0000-120300000007',  90000, 'pending',  NULL, NULL, NULL)
) AS f(id, deal, amount, status, decided, deposit, paid_on);

-- Done viewings: on d5 by B1 (11-12), on d2 by B2 (11-14), on d6 by B2 (10-30, October).
-- A scheduled one on d7 counts nowhere.
INSERT INTO tasks (id, agency_id, opportunity_id, title, task_type, status, assigned_to)
SELECT t.id::uuid, '00000000-0000-0000-0000-12010000000a', t.deal::uuid, 'Viewing', 'viewing', t.status, t.broker::uuid
FROM (VALUES
  ('00000000-0000-0000-0000-120800000001', '00000000-0000-0000-0000-120300000005', 'completed', '00000000-0000-0000-0000-120000000002'),
  ('00000000-0000-0000-0000-120800000002', '00000000-0000-0000-0000-120300000002', 'completed', '00000000-0000-0000-0000-120000000003'),
  ('00000000-0000-0000-0000-120800000003', '00000000-0000-0000-0000-120300000006', 'completed', '00000000-0000-0000-0000-120000000003'),
  ('00000000-0000-0000-0000-120800000004', '00000000-0000-0000-0000-120300000007', 'pending',   '00000000-0000-0000-0000-120000000002')
) AS t(id, deal, status, broker);

INSERT INTO viewings (id, agency_id, opportunity_id, property_id, task_id, scheduled_at, assigned_to, status, interest, completed_at)
SELECT v.id::uuid, '00000000-0000-0000-0000-12010000000a', v.deal::uuid, '00000000-0000-0000-0000-120400000001',
       v.task::uuid, v.at::timestamptz, v.broker::uuid, v.status, v.interest, v.done::timestamptz
FROM (VALUES
  ('00000000-0000-0000-0000-120700000001', '00000000-0000-0000-0000-120300000005', '00000000-0000-0000-0000-120800000001', '2026-11-12 10:00 Europe/Sofia', '00000000-0000-0000-0000-120000000002', 'done', 'high', '2026-11-12 11:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120700000002', '00000000-0000-0000-0000-120300000002', '00000000-0000-0000-0000-120800000002', '2026-11-14 10:00 Europe/Sofia', '00000000-0000-0000-0000-120000000003', 'done', 'low',  '2026-11-14 11:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120700000003', '00000000-0000-0000-0000-120300000006', '00000000-0000-0000-0000-120800000003', '2026-10-30 10:00 Europe/Sofia', '00000000-0000-0000-0000-120000000003', 'done', 'high', '2026-10-30 11:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120700000004', '00000000-0000-0000-0000-120300000007', '00000000-0000-0000-0000-120800000004', '2026-12-20 10:00 Europe/Sofia', '00000000-0000-0000-0000-120000000002', 'scheduled', NULL, NULL)
) AS v(id, deal, task, at, broker, status, interest, done);

-- November inquiries: i1 Src A B1 1 h (→ d1), i2 Src A B1 3 h, i3 Src B B2 2 h,
-- i4 Src B B2 not contacted, i5 no source B1 dismissed, not contacted. i6 is October.
INSERT INTO inquiries (id, agency_id, source_id, assigned_to, status, opportunity_id, received_at, contacted_at)
SELECT i.id::uuid, '00000000-0000-0000-0000-12010000000a', i.source::uuid, i.broker::uuid, i.status, i.deal::uuid,
       i.created::timestamptz, i.contacted::timestamptz
FROM (VALUES
  ('00000000-0000-0000-0000-120500000001', '00000000-0000-0000-0000-120200000001', '00000000-0000-0000-0000-120000000002', 'converted', '00000000-0000-0000-0000-120300000001', '2026-11-02 09:00 Europe/Sofia', '2026-11-02 10:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120500000002', '00000000-0000-0000-0000-120200000001', '00000000-0000-0000-0000-120000000002', 'contacted', NULL, '2026-11-03 09:00 Europe/Sofia', '2026-11-03 12:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120500000003', '00000000-0000-0000-0000-120200000002', '00000000-0000-0000-0000-120000000003', 'contacted', NULL, '2026-11-04 09:00 Europe/Sofia', '2026-11-04 11:00 Europe/Sofia'),
  ('00000000-0000-0000-0000-120500000004', '00000000-0000-0000-0000-120200000002', '00000000-0000-0000-0000-120000000003', 'new',       NULL, '2026-11-05 09:00 Europe/Sofia', NULL),
  ('00000000-0000-0000-0000-120500000005', NULL,                                   '00000000-0000-0000-0000-120000000002', 'dismissed', NULL, '2026-11-06 09:00 Europe/Sofia', NULL),
  ('00000000-0000-0000-0000-120500000006', '00000000-0000-0000-0000-120200000001', '00000000-0000-0000-0000-120000000002', 'contacted', NULL, '2026-10-10 09:00 Europe/Sofia', '2026-10-10 09:30 Europe/Sofia')
) AS i(id, source, broker, status, deal, created, contacted);

-- i7 came in with an import in November: it counts in no inquiry figure (AD-069).
INSERT INTO inquiries (id, agency_id, source_id, assigned_to, status, received_at, import_job_id) VALUES
  ('00000000-0000-0000-0000-120500000007', '00000000-0000-0000-0000-12010000000a', '00000000-0000-0000-0000-120200000001',
   '00000000-0000-0000-0000-120000000002', 'new', '2026-11-07 09:00 Europe/Sofia', '00000000-0000-0000-0000-120900000001');

SET LOCAL session_replication_role = origin;

-- ── as the owner of agency A ─────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-120000000001');

SELECT is(
  (SELECT deal_value(o) FROM opportunities o WHERE id = '00000000-0000-0000-0000-120300000001'),
  200000::numeric,
  'deal_value: the latest accepted offer beats the expected value'
);
SELECT is(
  (SELECT deal_value(o) FROM opportunities o WHERE id = '00000000-0000-0000-0000-120300000003'),
  NULL::numeric,
  'deal_value: no accepted offer and no expected value is none'
);

SELECT results_eq(
  $$ SELECT won_count, won_value, won_without_value, new_inquiries, viewings_done, median_speed_seconds, uncontacted
       FROM report_kpis('2026-11-01', '2026-11-30') $$,
  $$ VALUES (4, 260000::numeric, 1, 5, 2, 7200::numeric, 1) $$,
  'report_kpis: November for the agency equals the hand count'
);
SELECT results_eq(
  $$ SELECT won_count, won_value, new_inquiries, viewings_done FROM report_kpis('2026-10-01', '2026-10-31') $$,
  $$ VALUES (1, 70000::numeric, 1, 1) $$,
  'report_kpis: October for the agency equals the hand count'
);
SELECT results_eq(
  $$ SELECT won_count, won_value, won_without_value, new_inquiries, viewings_done, median_speed_seconds, uncontacted
       FROM report_kpis('2026-11-01', '2026-11-30', '00000000-0000-0000-0000-120000000002') $$,
  $$ VALUES (2, 250000::numeric, 0, 3, 1, 7200::numeric, 0) $$,
  'report_kpis: the owner can pick one broker'
);
SELECT is(
  (SELECT won_count FROM report_kpis('2026-12-01', '2026-12-01')),
  1,
  'report_kpis: a deal closed 00:30 Sofia on 1 Dec counts in December, not November'
);
SELECT is(
  (SELECT won_count FROM report_kpis('2026-11-30', '2026-11-30')),
  1,
  'report_kpis: a deal closed 23:30 Sofia on 30 Nov counts on 30 Nov'
);

SELECT results_eq(
  $$ SELECT step, deals FROM report_funnel('2026-11-01', '2026-11-30') $$,
  $$ VALUES ('created', 6), ('viewing', 5), ('offer', 4), ('deposit', 3), ('won', 2) $$,
  'report_funnel: reached-or-later counts for the November cohort'
);
SELECT is_empty(
  $$ SELECT 1 FROM (
       SELECT deals, lag(deals) OVER (ORDER BY step_order) AS prev FROM report_funnel('2026-11-01', '2026-11-30')
     ) s WHERE s.deals > s.prev $$,
  'report_funnel: no step is larger than the one before'
);
SELECT results_eq(
  $$ SELECT deals FROM report_funnel('2026-11-01', '2026-11-30', '00000000-0000-0000-0000-120000000002') $$,
  $$ VALUES (4), (3), (2), (1), (1) $$,
  'report_funnel: broker 1 cohort; a deal won with no viewing counts at every step'
);
SELECT results_eq(
  $$ SELECT deals FROM report_funnel('2026-12-01', '2026-12-31') $$,
  $$ VALUES (0), (0), (0), (0), (0) $$,
  'report_funnel: deals created before the period are in no step'
);

SELECT is(
  (SELECT sum(inquiries)::int FROM report_sources('2026-11-01', '2026-11-30')),
  (SELECT new_inquiries FROM report_kpis('2026-11-01', '2026-11-30')),
  'report_sources: the rows sum to the new inquiries tile'
);
SELECT results_eq(
  $$ SELECT source_name, inquiries, became_deal FROM report_sources('2026-11-01', '2026-11-30') $$,
  $$ VALUES ('Src A'::text, 2, 1), ('Src B'::text, 2, 0), (NULL::text, 1, 0) $$,
  'report_sources: by source, most first, with the deals they became; no source last'
);

SELECT is(
  (SELECT count(*)::int FROM report_won_by_month(12, NULL, '2026-11-15')),
  12,
  'report_won_by_month: twelve rows'
);
SELECT results_eq(
  $$ SELECT month, won_count, won_value, won_without_value FROM report_won_by_month(12, NULL, '2026-11-15')
      WHERE month IN ('2025-12-01', '2026-10-01', '2026-11-01') $$,
  $$ VALUES ('2025-12-01'::date, 0, 0::numeric, 0), ('2026-10-01'::date, 1, 70000::numeric, 0),
            ('2026-11-01'::date, 4, 260000::numeric, 1) $$,
  'report_won_by_month: first month, October and November (the current month) as hand-counted'
);

-- ── as broker 1, asking for broker 2 ─────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-120000000002');

SELECT results_eq(
  $$ SELECT won_count, won_value, new_inquiries FROM report_kpis('2026-11-01', '2026-11-30', '00000000-0000-0000-0000-120000000003') $$,
  $$ VALUES (2, 250000::numeric, 3) $$,
  'broker scope: a broker passing another broker''s id gets their own figures'
);
SELECT results_eq(
  $$ SELECT won_count, won_value, new_inquiries FROM report_kpis('2026-11-01', '2026-11-30') $$,
  $$ VALUES (2, 250000::numeric, 3) $$,
  'broker scope: a broker asking for the agency gets their own figures'
);
SELECT results_eq(
  $$ SELECT deals FROM report_funnel('2026-11-01', '2026-11-30', '00000000-0000-0000-0000-120000000003') $$,
  $$ VALUES (4), (3), (2), (1), (1) $$,
  'broker scope: report_funnel is forced to the caller'
);
SELECT is(
  (SELECT sum(inquiries)::int FROM report_sources('2026-11-01', '2026-11-30', '00000000-0000-0000-0000-120000000003')),
  3,
  'broker scope: report_sources is forced to the caller'
);
SELECT is(
  (SELECT won_count FROM report_won_by_month(12, '00000000-0000-0000-0000-120000000003', '2026-11-15') WHERE month = '2026-11-01'),
  2,
  'broker scope: report_won_by_month is forced to the caller'
);

-- ── as the owner of agency B ─────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-120000000004');

SELECT results_eq(
  $$ SELECT won_count, won_value, new_inquiries, viewings_done FROM report_kpis('2026-11-01', '2026-11-30') $$,
  $$ VALUES (0, 0::numeric, 0, 0) $$,
  'isolation: Beta sees none of Alpha in report_kpis'
);
SELECT is_empty(
  $$ SELECT 1 FROM report_sources('2026-11-01', '2026-11-30') $$,
  'isolation: Beta sees none of Alpha in report_sources'
);

-- ── anon ─────────────────────────────────────────────────────────────────────
SELECT tests.clear_auth();

SELECT throws_ok(
  $$ SELECT * FROM report_kpis('2026-11-01', '2026-11-30') $$,
  '42501', NULL,
  'anon cannot call report_kpis'
);

SELECT * FROM finish();
ROLLBACK;
