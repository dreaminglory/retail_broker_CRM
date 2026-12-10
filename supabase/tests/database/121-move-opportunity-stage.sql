-- spec: manager-insight "Board close" (AD-084). move_opportunity_stage: open moves, terminal closes,
-- rights (the deal's owner or an owner/manager), refusals, isolation and grants.
BEGIN;
SELECT plan(26);

-- Ids: 121 + kind + n.
--   users     ...121000000001 manager A, ...02 broker 1 A, ...03 broker 2 A, ...04 broker B
--   agencies  ...12110000000a / b
--   deals     ...1213000000NN (agency A unless noted)
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-121000000001', 'manager@mv1.example'),
  ('00000000-0000-0000-0000-121000000002', 'broker1@mv1.example'),
  ('00000000-0000-0000-0000-121000000003', 'broker2@mv1.example'),
  ('00000000-0000-0000-0000-121000000004', 'broker@mv2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-12110000000a', 'Move 1', 'move-1'),
  ('00000000-0000-0000-0000-12110000000b', 'Move 2', 'move-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-12110000000a', '00000000-0000-0000-0000-121000000001', 'manager', 'active'),
  ('00000000-0000-0000-0000-12110000000a', '00000000-0000-0000-0000-121000000002', 'broker', 'active'),
  ('00000000-0000-0000-0000-12110000000a', '00000000-0000-0000-0000-121000000003', 'broker', 'active'),
  ('00000000-0000-0000-0000-12110000000b', '00000000-0000-0000-0000-121000000004', 'broker', 'active');

SELECT seed_agency_defaults('00000000-0000-0000-0000-12110000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-12110000000b');

CREATE TEMP TABLE st ON COMMIT DROP AS
SELECT s.agency_id, s.sort_order, s.id, s.terminal_type FROM stages s
 WHERE s.agency_id IN ('00000000-0000-0000-0000-12110000000a', '00000000-0000-0000-0000-12110000000b');
GRANT SELECT ON st TO authenticated;

-- d1 B1 open move · d2 B2 (not broker 1's) · d3 B1 already won · d4 B1 won close · d5 B1 lost close
-- d6 B1 nurture close · d7 B1 mismatch and missing reason · d8 B2 moved by the manager
-- d9 agency B
INSERT INTO opportunities (id, agency_id, title, type, stage_id, assigned_to, status)
SELECT d.id::uuid, d.agency::uuid, d.title, 'buyer',
       (SELECT id FROM st WHERE st.agency_id = d.agency::uuid AND st.sort_order = 1),
       d.broker::uuid, d.status
FROM (VALUES
  ('00000000-0000-0000-0000-121300000001', '00000000-0000-0000-0000-12110000000a', 'd1', '00000000-0000-0000-0000-121000000002', 'active'),
  ('00000000-0000-0000-0000-121300000002', '00000000-0000-0000-0000-12110000000a', 'd2', '00000000-0000-0000-0000-121000000003', 'active'),
  ('00000000-0000-0000-0000-121300000003', '00000000-0000-0000-0000-12110000000a', 'd3', '00000000-0000-0000-0000-121000000002', 'won'),
  ('00000000-0000-0000-0000-121300000004', '00000000-0000-0000-0000-12110000000a', 'd4', '00000000-0000-0000-0000-121000000002', 'active'),
  ('00000000-0000-0000-0000-121300000005', '00000000-0000-0000-0000-12110000000a', 'd5', '00000000-0000-0000-0000-121000000002', 'active'),
  ('00000000-0000-0000-0000-121300000006', '00000000-0000-0000-0000-12110000000a', 'd6', '00000000-0000-0000-0000-121000000002', 'active'),
  ('00000000-0000-0000-0000-121300000007', '00000000-0000-0000-0000-12110000000a', 'd7', '00000000-0000-0000-0000-121000000002', 'active'),
  ('00000000-0000-0000-0000-121300000008', '00000000-0000-0000-0000-12110000000a', 'd8', '00000000-0000-0000-0000-121000000003', 'active'),
  ('00000000-0000-0000-0000-121300000009', '00000000-0000-0000-0000-12110000000b', 'd9', '00000000-0000-0000-0000-121000000004', 'active')
) AS d(id, agency, title, broker, status);

-- ── broker 1 ─────────────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-121000000002');

SELECT lives_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000001',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND sort_order = 3)) $$,
  'a broker moves their own deal to an open stage'
);
SELECT results_eq(
  $$ SELECT s.sort_order, o.status FROM opportunities o JOIN stages s ON s.id = o.stage_id
      WHERE o.id = '00000000-0000-0000-0000-121300000001' $$,
  $$ VALUES (3, 'active'::text) $$,
  'an open move changes the stage only'
);
SELECT results_eq(
  $$ SELECT action, metadata->>'old_stage_name', metadata->>'new_stage_name' FROM audit_log
      WHERE entity_id = '00000000-0000-0000-0000-121300000001' AND action IN ('stage_change', 'status_change') $$,
  $$ VALUES ('stage_change'::text, 'Нов'::text, 'Квалифициран'::text) $$,
  'an open move writes one stage audit row'
);

SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000002',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND sort_order = 3)) $$,
  'P0001', 'errors.board.not_owner',
  'a broker cannot move another broker''s deal'
);
SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000002',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND terminal_type = 'won'),
       '{"outcome": "won"}') $$,
  'P0001', 'errors.board.not_owner',
  'a broker cannot close another broker''s deal'
);
SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000003',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND sort_order = 3)) $$,
  'P0001', 'errors.board.closed',
  'a closed deal is not moved'
);

-- Closes.
SELECT lives_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000004',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND terminal_type = 'won'),
       '{"outcome": "won"}') $$,
  'a won close into the won stage'
);
SELECT results_eq(
  $$ SELECT st.terminal_type, o.status, o.closed_at IS NOT NULL, o.lost_reason
       FROM opportunities o JOIN st ON st.id = o.stage_id WHERE o.id = '00000000-0000-0000-0000-121300000004' $$,
  $$ VALUES ('won'::text, 'won'::text, true, NULL::text) $$,
  'a won close sets the won stage, status and closed_at'
);
SELECT lives_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000005',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND terminal_type = 'lost'),
       '{"outcome": "lost", "lost_reason": "  Bought elsewhere  "}') $$,
  'a lost close with a reason'
);
SELECT results_eq(
  $$ SELECT st.terminal_type, o.status, o.closed_at IS NOT NULL, o.lost_reason
       FROM opportunities o JOIN st ON st.id = o.stage_id WHERE o.id = '00000000-0000-0000-0000-121300000005' $$,
  $$ VALUES ('lost'::text, 'lost'::text, true, 'Bought elsewhere'::text) $$,
  'a lost close sets all four fields, the reason trimmed'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log
    WHERE entity_id = '00000000-0000-0000-0000-121300000005' AND action IN ('stage_change', 'status_change')),
  2,
  'a close writes one stage and one status audit row'
);
SELECT lives_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000006',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND terminal_type = 'nurture'),
       '{"outcome": "nurture"}') $$,
  'a nurture close'
);
SELECT results_eq(
  $$ SELECT st.terminal_type, o.status, o.closed_at IS NOT NULL
       FROM opportunities o JOIN st ON st.id = o.stage_id WHERE o.id = '00000000-0000-0000-0000-121300000006' $$,
  $$ VALUES ('nurture'::text, 'nurture'::text, true) $$,
  'a nurture close sets the nurture stage, status and closed_at'
);

-- Refusals on d7; it stays as it was.
SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000007',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND terminal_type = 'lost'),
       '{"outcome": "won"}') $$,
  'P0001', 'errors.board.close_mismatch',
  'a won close into a lost stage is refused'
);
SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000007',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND terminal_type = 'won')) $$,
  'P0001', 'errors.board.close_mismatch',
  'a terminal stage without a close is refused'
);
SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000007',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND terminal_type = 'lost'),
       '{"outcome": "lost", "lost_reason": "   "}') $$,
  'P0001', 'errors.board.reason_required',
  'a lost close without a reason is refused'
);
SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000007',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000b' AND sort_order = 3)) $$,
  'P0001', 'errors.board.stage_agency',
  'another agency''s stage is refused'
);
SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000007', gen_random_uuid()) $$,
  'P0001', 'errors.board.stage_agency',
  'an unknown stage is refused'
);
SELECT results_eq(
  $$ SELECT s.sort_order, o.status, o.closed_at FROM opportunities o JOIN stages s ON s.id = o.stage_id
      WHERE o.id = '00000000-0000-0000-0000-121300000007' $$,
  $$ VALUES (1, 'active'::text, NULL::timestamptz) $$,
  'refused moves leave the deal as it was'
);
SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000009',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000b' AND sort_order = 3)) $$,
  'P0001', 'errors.not_found',
  'another agency''s deal is not found'
);

-- ── the manager ──────────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-121000000001');

SELECT lives_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000008',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND sort_order = 6)) $$,
  'a manager moves any broker''s deal'
);
SELECT lives_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000008',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND terminal_type = 'lost'),
       '{"outcome": "lost", "lost_reason": "Price"}') $$,
  'a manager closes any broker''s deal'
);
SELECT is(
  (SELECT status FROM opportunities WHERE id = '00000000-0000-0000-0000-121300000008'),
  'lost',
  'the manager''s close took effect'
);

-- ── agency B's broker ────────────────────────────────────────────────────────
SELECT tests.authenticate_as('00000000-0000-0000-0000-121000000004');

SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000002',
       (SELECT id FROM st WHERE agency_id = '00000000-0000-0000-0000-12110000000a' AND sort_order = 3)) $$,
  'P0001', 'errors.not_found',
  'Beta cannot move Alpha''s deal'
);

-- ── anon ─────────────────────────────────────────────────────────────────────
SELECT tests.clear_auth();

SELECT throws_ok(
  $$ SELECT move_opportunity_stage('00000000-0000-0000-0000-121300000002', gen_random_uuid()) $$,
  '42501', NULL,
  'anon cannot call move_opportunity_stage'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.move_opportunity_stage(uuid, uuid, jsonb)', 'EXECUTE'),
  'anon has no EXECUTE on move_opportunity_stage'
);

SELECT * FROM finish();
ROLLBACK;
