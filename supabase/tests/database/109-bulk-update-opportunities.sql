BEGIN;
SELECT plan(37);

-- data-history (AD-068, FR-OPP-17, AC-12): bulk_update_opportunities changes the owner, the stage
-- or adds a task on many deals in one transaction. Setup as the superuser. Ids: 109 + kind + n.
--   users: 1 owner, 2 manager, 3 broker, 4 broker (new owner), 5 deactivated broker,
--          9 owner of the other agency.
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-109000000001', 'owner@bu1.example',   '{"display_name": "Olga Owner"}'),
  ('00000000-0000-0000-0000-109000000002', 'manager@bu1.example', '{"display_name": "Mila Manager"}'),
  ('00000000-0000-0000-0000-109000000003', 'broker@bu1.example',  '{"display_name": "Boris Broker"}'),
  ('00000000-0000-0000-0000-109000000004', 'new@bu1.example',     '{"display_name": "Nina New"}'),
  ('00000000-0000-0000-0000-109000000005', 'gone@bu1.example',    '{"display_name": "Gone Broker"}'),
  ('00000000-0000-0000-0000-109000000009', 'other@bu2.example',   '{"display_name": "Other Agency"}');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-10910000000a', 'Bulk 1', 'bulk-1'),
  ('00000000-0000-0000-0000-10910000000b', 'Bulk 2', 'bulk-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-10910000000a', '00000000-0000-0000-0000-109000000001', 'owner',   'active'),
  ('00000000-0000-0000-0000-10910000000a', '00000000-0000-0000-0000-109000000002', 'manager', 'active'),
  ('00000000-0000-0000-0000-10910000000a', '00000000-0000-0000-0000-109000000003', 'broker',  'active'),
  ('00000000-0000-0000-0000-10910000000a', '00000000-0000-0000-0000-109000000004', 'broker',  'active'),
  ('00000000-0000-0000-0000-10910000000a', '00000000-0000-0000-0000-109000000005', 'broker',  'deactivated'),
  ('00000000-0000-0000-0000-10910000000b', '00000000-0000-0000-0000-109000000009', 'owner',   'active');

INSERT INTO stages (id, agency_id, name, sort_order, is_terminal, terminal_type) VALUES
  ('00000000-0000-0000-0000-109300000001', '00000000-0000-0000-0000-10910000000a', 'New', 1, false, NULL),
  ('00000000-0000-0000-0000-109300000002', '00000000-0000-0000-0000-10910000000a', 'Viewing', 2, false, NULL),
  ('00000000-0000-0000-0000-109300000003', '00000000-0000-0000-0000-10910000000a', 'Won', 3, true, 'won'),
  ('00000000-0000-0000-0000-109300000009', '00000000-0000-0000-0000-10910000000b', 'Other', 1, false, NULL);

-- Deals: 1 and 2 active (broker), 3 won (broker), 4 and 6 active of the deactivated broker,
-- 5 active with no owner, 9 other agency.
INSERT INTO opportunities (id, agency_id, title, type, stage_id, assigned_to, status) VALUES
  ('00000000-0000-0000-0000-109400000001', '00000000-0000-0000-0000-10910000000a', 'Deal 1', 'buyer',  '00000000-0000-0000-0000-109300000001', '00000000-0000-0000-0000-109000000003', 'active'),
  ('00000000-0000-0000-0000-109400000002', '00000000-0000-0000-0000-10910000000a', 'Deal 2', 'seller', '00000000-0000-0000-0000-109300000001', '00000000-0000-0000-0000-109000000003', 'active'),
  ('00000000-0000-0000-0000-109400000003', '00000000-0000-0000-0000-10910000000a', 'Deal 3', 'buyer',  '00000000-0000-0000-0000-109300000003', '00000000-0000-0000-0000-109000000003', 'won'),
  ('00000000-0000-0000-0000-109400000004', '00000000-0000-0000-0000-10910000000a', 'Deal 4', 'buyer',  '00000000-0000-0000-0000-109300000001', '00000000-0000-0000-0000-109000000005', 'active'),
  ('00000000-0000-0000-0000-109400000005', '00000000-0000-0000-0000-10910000000a', 'Deal 5', 'buyer',  '00000000-0000-0000-0000-109300000001', NULL, 'active'),
  ('00000000-0000-0000-0000-109400000006', '00000000-0000-0000-0000-10910000000a', 'Deal 6', 'buyer',  '00000000-0000-0000-0000-109300000001', '00000000-0000-0000-0000-109000000005', 'active'),
  ('00000000-0000-0000-0000-109400000009', '00000000-0000-0000-0000-10910000000b', 'Other',  'buyer',  '00000000-0000-0000-0000-109300000009', '00000000-0000-0000-0000-109000000009', 'active');

INSERT INTO tasks (id, agency_id, opportunity_id, title, due_at, task_type, assigned_to, status) VALUES
  ('00000000-0000-0000-0000-109700000001', '00000000-0000-0000-0000-10910000000a', '00000000-0000-0000-0000-109400000004', 'Left behind', now() + interval '3 days', 'call', '00000000-0000-0000-0000-109000000005', 'pending');

-- The agency's deals as one fingerprint, to check "nothing changed" after a refused call.
CREATE TEMP VIEW bulk_deals AS
  SELECT string_agg(o.title || ':' || COALESCE(o.assigned_to::text, '-') || ':' || o.stage_id::text, ', ' ORDER BY o.title) AS fp,
         (SELECT count(*) FROM tasks t WHERE t.agency_id = '00000000-0000-0000-0000-10910000000a') AS tasks
  FROM opportunities o WHERE o.agency_id = '00000000-0000-0000-0000-10910000000a';
GRANT SELECT ON bulk_deals TO authenticated;
CREATE TEMP TABLE before_fp AS SELECT * FROM bulk_deals;
GRANT SELECT ON before_fp TO authenticated;

CREATE FUNCTION pg_temp.as_user(p_user TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- ── Section 1: grants ───────────────────────────────────────────────────────

SELECT ok(
  NOT has_function_privilege('anon', 'public.bulk_update_opportunities(uuid[], jsonb)', 'EXECUTE'),
  'anon cannot run bulk_update_opportunities'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.bulk_update_opportunities(uuid[], jsonb)', 'EXECUTE'),
  'authenticated can run bulk_update_opportunities'
);
SELECT is(
  (SELECT prosecdef FROM pg_proc WHERE proname = 'bulk_update_opportunities'),
  false, 'bulk_update_opportunities is SECURITY INVOKER (RLS stays a second check)'
);

SET ROLE authenticated;

-- ── Section 2: refused, nothing changed ─────────────────────────────────────

SELECT pg_temp.as_user('00000000-0000-0000-0000-109000000003');
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid],
       '{"assigned_to": "00000000-0000-0000-0000-109000000004"}') $$,
  'P0001', 'errors.forbidden', 'a broker cannot bulk-update deals'
);

SELECT pg_temp.as_user('00000000-0000-0000-0000-109000000002');
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid, '00000000-0000-0000-0000-109400000009'],
       '{"assigned_to": "00000000-0000-0000-0000-109000000004"}') $$,
  'P0001', 'errors.not_found', 'a deal of another agency in the selection refuses the whole call'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid, gen_random_uuid()],
       '{"assigned_to": "00000000-0000-0000-0000-109000000004"}') $$,
  'P0001', 'errors.not_found', 'an unknown id refuses the whole call'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 201)),
       '{"assigned_to": "00000000-0000-0000-0000-109000000004"}') $$,
  'P0001', 'errors.bulk.too_many', '201 ids are refused'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY[]::uuid[], '{"assigned_to": "00000000-0000-0000-0000-109000000004"}') $$,
  'P0001', 'errors.bulk.empty', 'an empty selection is refused'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid],
       '{"assigned_to": "00000000-0000-0000-0000-109000000005"}') $$,
  'P0001', 'errors.assignee_not_member', 'a deactivated member cannot become the owner'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid],
       '{"assigned_to": "00000000-0000-0000-0000-109000000009"}') $$,
  'P0001', 'errors.assignee_not_member', 'a member of another agency cannot become the owner'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid],
       '{"stage_id": "00000000-0000-0000-0000-109300000009"}') $$,
  'P0001', 'errors.bulk.stage_invalid', 'a stage of another agency is refused'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid],
       '{"stage_id": "00000000-0000-0000-0000-109300000002", "assigned_to": "00000000-0000-0000-0000-109000000004"}') $$,
  'P0001', 'errors.bulk.invalid_change', 'two changes at once are refused'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid], '{"status": "won"}') $$,
  'P0001', 'errors.bulk.invalid_change', 'an unknown change is refused'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid],
       '{"task": {"title": " ", "task_type": "call", "due_at": "2026-12-01T08:00:00Z"}}') $$,
  'P0001', 'errors.bulk.invalid_change', 'a task without a title is refused'
);
SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid],
       '{"task": {"title": "Call", "task_type": "call"}}') $$,
  'P0001', 'errors.bulk.invalid_change', 'a task without a due date is refused'
);
SELECT ok(
  (SELECT b.fp = f.fp AND b.tasks = f.tasks FROM bulk_deals b, before_fp f),
  'refused calls change no deal and add no task'
);

-- ── Section 3: change owner (AC-12) ─────────────────────────────────────────

SELECT is(
  bulk_update_opportunities(
    ARRAY['00000000-0000-0000-0000-109400000001'::uuid, '00000000-0000-0000-0000-109400000002', '00000000-0000-0000-0000-109400000003'],
    '{"assigned_to": "00000000-0000-0000-0000-109000000004"}'),
  '{"updated": 2, "unchanged": 0, "skipped": 1}'::jsonb,
  'three deals, one closed: two updated, one skipped'
);
SELECT results_eq(
  $$ SELECT title, assigned_to FROM opportunities WHERE id IN ('00000000-0000-0000-0000-109400000001', '00000000-0000-0000-0000-109400000002', '00000000-0000-0000-0000-109400000003') ORDER BY title $$,
  $$ VALUES ('Deal 1'::text, '00000000-0000-0000-0000-109000000004'::uuid),
            ('Deal 2', '00000000-0000-0000-0000-109000000004'),
            ('Deal 3', '00000000-0000-0000-0000-109000000003') $$,
  'the active deals have the new owner; the closed deal keeps its owner'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE action = 'assignment_change'
     AND entity_id IN ('00000000-0000-0000-0000-109400000001', '00000000-0000-0000-0000-109400000002')
     AND performed_by = '00000000-0000-0000-0000-109000000002'),
  2, 'each changed deal has its own assignment entry by the manager (rule 17)'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-109400000003'),
  0, 'the skipped deal has no entry'
);
SELECT is(
  bulk_update_opportunities(
    ARRAY['00000000-0000-0000-0000-109400000001'::uuid, '00000000-0000-0000-0000-109400000002'],
    '{"assigned_to": "00000000-0000-0000-0000-109000000004"}'),
  '{"updated": 0, "unchanged": 2, "skipped": 0}'::jsonb,
  'deals that already have that owner count as unchanged, not updated'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE action = 'assignment_change'
     AND entity_id IN ('00000000-0000-0000-0000-109400000001', '00000000-0000-0000-0000-109400000002')),
  2, 'an unchanged deal gets no second entry'
);

-- A deal of a deactivated owner takes their pending tasks to the new owner (A4).
SELECT is(
  bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000004'::uuid],
    '{"assigned_to": "00000000-0000-0000-0000-109000000002"}'),
  '{"updated": 1, "unchanged": 0, "skipped": 0}'::jsonb, 'the deactivated owner''s deal is updated'
);
SELECT is(
  (SELECT assigned_to FROM tasks WHERE id = '00000000-0000-0000-0000-109700000001'),
  '00000000-0000-0000-0000-109000000002'::uuid,
  'its left-behind pending task follows the new owner'
);

-- ── Section 4: move to stage (rule 18) ──────────────────────────────────────

SELECT throws_ok(
  $$ SELECT bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000001'::uuid],
       '{"stage_id": "00000000-0000-0000-0000-109300000003"}') $$,
  'P0001', 'errors.bulk.stage_terminal', 'a terminal stage is refused: closing stays the close dialog''s job'
);
SELECT is(
  bulk_update_opportunities(
    ARRAY['00000000-0000-0000-0000-109400000001'::uuid, '00000000-0000-0000-0000-109400000003'],
    '{"stage_id": "00000000-0000-0000-0000-109300000002"}'),
  '{"updated": 1, "unchanged": 0, "skipped": 1}'::jsonb,
  'moving an active and a closed deal: one updated, one skipped'
);
SELECT results_eq(
  $$ SELECT stage_id, status FROM opportunities WHERE id = '00000000-0000-0000-0000-109400000001' $$,
  $$ VALUES ('00000000-0000-0000-0000-109300000002'::uuid, 'active'::text) $$,
  'the moved deal is in the new stage and still active'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE action = 'stage_change' AND entity_id = '00000000-0000-0000-0000-109400000001'),
  1, 'the moved deal has a stage entry'
);

-- ── Section 5: add task (owner) ─────────────────────────────────────────────

SELECT pg_temp.as_user('00000000-0000-0000-0000-109000000001');
SELECT is(
  bulk_update_opportunities(
    ARRAY['00000000-0000-0000-0000-109400000001'::uuid, '00000000-0000-0000-0000-109400000002', '00000000-0000-0000-0000-109400000003'],
    '{"task": {"title": "Call back", "task_type": "call", "due_at": "2026-12-01T08:00:00Z"}}'),
  '{"updated": 2, "unchanged": 0, "skipped": 1}'::jsonb,
  'an owner adds a task on two active deals; the closed one is skipped'
);
SELECT results_eq(
  $$ SELECT o.title, t.assigned_to, t.status, t.created_by FROM tasks t JOIN opportunities o ON o.id = t.opportunity_id
     WHERE t.title = 'Call back' ORDER BY o.title $$,
  $$ VALUES ('Deal 1'::text, '00000000-0000-0000-0000-109000000004'::uuid, 'pending'::text, '00000000-0000-0000-0000-109000000001'::uuid),
            ('Deal 2', '00000000-0000-0000-0000-109000000004', 'pending', '00000000-0000-0000-0000-109000000001') $$,
  'one pending task per active deal, assigned to the deal''s owner, created by the caller'
);
SELECT results_eq(
  $$ SELECT next_action_at FROM opportunities WHERE id IN ('00000000-0000-0000-0000-109400000001', '00000000-0000-0000-0000-109400000002') $$,
  $$ VALUES ('2026-12-01T08:00:00Z'::timestamptz), ('2026-12-01T08:00:00Z'::timestamptz) $$,
  'next_action_at follows the new task through the tasks trigger'
);
SELECT is(
  (SELECT count(*)::int FROM tasks WHERE opportunity_id = '00000000-0000-0000-0000-109400000003'),
  0, 'the closed deal got no task'
);

-- A deal with no owner: its task goes to the caller, so it shows on someone's Today.
SELECT is(
  bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000005'::uuid],
    '{"task": {"title": "Find an owner", "task_type": "other", "due_at": "2026-12-02T08:00:00Z"}}'),
  '{"updated": 1, "unchanged": 0, "skipped": 0}'::jsonb,
  'an ownerless deal gets the task'
);
SELECT is(
  (SELECT assigned_to FROM tasks WHERE opportunity_id = '00000000-0000-0000-0000-109400000005'),
  '00000000-0000-0000-0000-109000000001'::uuid,
  'the task of an ownerless deal is assigned to the caller'
);

-- A deal still owned by a deactivated member: its task goes to the caller too, not to nobody's Today.
SELECT is(
  bulk_update_opportunities(ARRAY['00000000-0000-0000-0000-109400000006'::uuid],
    '{"task": {"title": "Owner gone", "task_type": "call", "due_at": "2026-12-03T08:00:00Z"}}'),
  '{"updated": 1, "unchanged": 0, "skipped": 0}'::jsonb,
  'a deal of a deactivated owner gets the task'
);
SELECT is(
  (SELECT assigned_to FROM tasks WHERE title = 'Owner gone'),
  '00000000-0000-0000-0000-109000000001'::uuid,
  'the task of a deactivated owner''s deal is assigned to the caller'
);

-- Duplicates in the selection count once.
SELECT is(
  bulk_update_opportunities(
    ARRAY['00000000-0000-0000-0000-109400000002'::uuid, '00000000-0000-0000-0000-109400000002'],
    '{"stage_id": "00000000-0000-0000-0000-109300000002"}'),
  '{"updated": 1, "unchanged": 0, "skipped": 0}'::jsonb,
  'a repeated id counts once'
);

SELECT * FROM finish();
ROLLBACK;
