-- spec: property-deals (AD-075). Mandates: schema, RLS, save_mandate, end_mandate, the guard, the
-- expiry reminder task, the listing close and audit.
BEGIN;
SELECT plan(63);

-- Setup as the superuser. Ids: 113 + kind + n.
--   users     ...113000000001 broker A, ...02 manager A, ...03 broker B, ...04 broker A2
--   agencies  ...11310000000a / b
--   contacts  ...113200000001 owner A, ...02 stranger A, ...03 former owner A, ...04 co-owner A
--   deals     ...113300000001 seller A (subject of P1), ...02 lost seller A (subject of P2)
--   props     ...113400000001 P1 sale + rent active, broker A2 responsible
--             ...113400000002 P2 sale active, nobody responsible
--             ...113400000003 P3 sale closed only
--   listings  ...113500000001 P1 sale, ...02 P1 rent, ...03 P2 sale, ...04 P3 sale (closed)
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-113000000001', 'broker@md1.example'),
  ('00000000-0000-0000-0000-113000000002', 'manager@md1.example'),
  ('00000000-0000-0000-0000-113000000003', 'broker@md2.example'),
  ('00000000-0000-0000-0000-113000000004', 'broker2@md1.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-11310000000a', 'Mandates 1', 'mandates-1'),
  ('00000000-0000-0000-0000-11310000000b', 'Mandates 2', 'mandates-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113000000001', 'broker', 'active'),
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113000000002', 'manager', 'active'),
  ('00000000-0000-0000-0000-11310000000b', '00000000-0000-0000-0000-113000000003', 'broker', 'active'),
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113000000004', 'broker', 'active');

SELECT seed_agency_defaults('00000000-0000-0000-0000-11310000000a');
SELECT seed_agency_defaults('00000000-0000-0000-0000-11310000000b');

INSERT INTO contacts (id, agency_id, first_name, display_name, type) VALUES
  ('00000000-0000-0000-0000-113200000001', '00000000-0000-0000-0000-11310000000a', 'Owner', 'Owner', 'person'),
  ('00000000-0000-0000-0000-113200000002', '00000000-0000-0000-0000-11310000000a', 'Stranger', 'Stranger', 'person'),
  ('00000000-0000-0000-0000-113200000003', '00000000-0000-0000-0000-11310000000a', 'Former', 'Former', 'person'),
  ('00000000-0000-0000-0000-113200000004', '00000000-0000-0000-0000-11310000000a', 'Co-owner', 'Co-owner', 'person');

INSERT INTO properties (id, agency_id, code, type, settlement_id, status, assigned_to)
SELECT p.id::uuid, '00000000-0000-0000-0000-11310000000a', 0, 'garage', (SELECT id FROM settlements WHERE ekatte = '68134'), 'active', p.broker::uuid
FROM (VALUES
  ('00000000-0000-0000-0000-113400000001', '00000000-0000-0000-0000-113000000004'),
  ('00000000-0000-0000-0000-113400000002', NULL),
  ('00000000-0000-0000-0000-113400000003', NULL)
) AS p(id, broker);

INSERT INTO listings (id, agency_id, property_id, offer_type, price, status) VALUES
  ('00000000-0000-0000-0000-113500000001', '00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113400000001', 'sale', 235000, 'active'),
  ('00000000-0000-0000-0000-113500000002', '00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113400000001', 'rent', 900, 'active'),
  ('00000000-0000-0000-0000-113500000003', '00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113400000002', 'sale', 150000, 'active'),
  ('00000000-0000-0000-0000-113500000004', '00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113400000003', 'sale', 90000, 'closed');

INSERT INTO property_parties (agency_id, property_id, contact_id, role, ended_at) VALUES
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113400000001', '00000000-0000-0000-0000-113200000001', 'owner', NULL),
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113400000001', '00000000-0000-0000-0000-113200000004', 'co_owner', NULL),
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113400000001', '00000000-0000-0000-0000-113200000003', 'owner', now() - interval '1 year'),
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113400000002', '00000000-0000-0000-0000-113200000001', 'owner', NULL);

INSERT INTO opportunities (id, agency_id, title, type, primary_contact_id, assigned_to, status, stage_id)
SELECT o.id::uuid, '00000000-0000-0000-0000-11310000000a', o.title, 'seller', '00000000-0000-0000-0000-113200000001',
       '00000000-0000-0000-0000-113000000001', 'active',
       (SELECT id FROM stages s WHERE s.agency_id = '00000000-0000-0000-0000-11310000000a' ORDER BY sort_order LIMIT 1)
FROM (VALUES
  ('00000000-0000-0000-0000-113300000001', 'Seller A'),
  ('00000000-0000-0000-0000-113300000002', 'Lost seller A')
) AS o(id, title);

INSERT INTO opportunity_properties (agency_id, opportunity_id, property_id, relation) VALUES
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113300000001', '00000000-0000-0000-0000-113400000001', 'subject'),
  ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113300000002', '00000000-0000-0000-0000-113400000002', 'subject');

UPDATE opportunities SET status = 'lost' WHERE id = '00000000-0000-0000-0000-113300000002';

CREATE FUNCTION pg_temp.act_as(p_user TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',
    format('{"sub": "00000000-0000-0000-0000-%s", "role": "authenticated"}', p_user), true);
  SET ROLE authenticated;
END;
$$;

-- The agency's today (Europe/Sofia by default), as the RPCs see it.
CREATE FUNCTION pg_temp.agency_today() RETURNS DATE LANGUAGE sql AS $$
  SELECT (now() AT TIME ZONE 'Europe/Sofia')::date;
$$;

-- ── Schema ───────────────────────────────────────────────────────────────────

SELECT has_table('mandates', 'mandates exists');
SELECT has_column('tasks', 'mandate_id', 'tasks.mandate_id links the expiry reminder');

-- ── The reminder's due time (AC-7): 14 days before at 10:00 agency time ──────

SELECT is(
  mandate_reminder_due('2027-02-20', 'Europe/Sofia', '2026-11-30 12:00+00'),
  '2027-02-06 08:00+00'::timestamptz,
  'AC-7: 1 Sep–20 Feb gives a reminder on 6 Feb at 10:00 Sofia (EET, UTC+2)'
);
SELECT is(
  mandate_reminder_due('2027-04-15', 'Europe/Sofia', '2026-11-30 12:00+00'),
  '2027-04-01 07:00+00'::timestamptz,
  'across the March DST change it is still 10:00 Sofia (EEST, UTC+3)'
);
SELECT is(
  mandate_reminder_due('2026-12-14', 'Europe/Sofia', '2026-11-30 07:00+00'),
  '2026-11-30 08:00+00'::timestamptz,
  'due today at 10:00 while that is still ahead'
);
SELECT is(
  mandate_reminder_due('2026-12-14', 'Europe/Sofia', '2026-11-30 12:00+00'),
  '2026-12-01 08:00+00'::timestamptz,
  'once 10:00 has passed, tomorrow at 10:00'
);
SELECT is(
  mandate_reminder_due('2026-12-05', 'Europe/Sofia', '2026-11-30 12:00+00'),
  '2026-12-01 08:00+00'::timestamptz,
  'an expiry under 14 days away gives tomorrow at 10:00'
);

-- ── AC-7: save, the reminder, moving the expiry ──────────────────────────────

SELECT pg_temp.act_as('113000000001');

SELECT set_config('test.m1', save_mandate(
  '00000000-0000-0000-0000-113500000001', NULL, false, 'exclusive',
  current_date - 90, current_date + 80, '00000000-0000-0000-0000-113200000001',
  '  Ексклузив с ключ  ', 'Подновяване на договор #T1')::text, true);

SELECT results_eq(
  $$ SELECT kind, property_id, ended_on IS NULL, notes, created_by FROM mandates WHERE id = current_setting('test.m1')::uuid $$,
  $$ VALUES ('exclusive'::text, '00000000-0000-0000-0000-113400000001'::uuid, true, 'Ексклузив с ключ'::text,
             '00000000-0000-0000-0000-113000000001'::uuid) $$,
  'an exclusive mandate is saved on the sale listing, with the property and the trimmed notes'
);

SELECT results_eq(
  $$ SELECT title, task_type, status, assigned_to, opportunity_id, property_id, contact_id,
            due_at = mandate_reminder_due(current_date + 80, 'Europe/Sofia', now())
     FROM tasks WHERE mandate_id = current_setting('test.m1')::uuid $$,
  $$ VALUES ('Подновяване на договор #T1'::text, 'follow_up'::text, 'pending'::text,
             '00000000-0000-0000-0000-113000000004'::uuid, '00000000-0000-0000-0000-113300000001'::uuid,
             '00000000-0000-0000-0000-113400000001'::uuid, '00000000-0000-0000-0000-113200000001'::uuid, true) $$,
  'one pending follow_up reminder for the responsible broker, on the open seller deal, due 14 days before'
);

SELECT results_eq(
  $$ SELECT action, new_value, (metadata->>'property_id')::uuid, metadata->>'kind', metadata->>'offer_type'
     FROM audit_log WHERE entity_type = 'mandate' AND entity_id = current_setting('test.m1')::uuid $$,
  $$ VALUES ('created'::text, 'exclusive'::text, '00000000-0000-0000-0000-113400000001'::uuid, 'exclusive'::text, 'sale'::text) $$,
  'saving writes one mandate audit row the property timeline reads'
);

SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000001', NULL, false, 'non_exclusive',
       current_date, NULL, NULL, NULL, 'x') $$,
  'P0001', 'errors.mandate.open_exists', 'a second open mandate on the listing is refused'
);

SELECT set_config('test.m2', save_mandate(
  '00000000-0000-0000-0000-113500000002', NULL, false, 'non_exclusive',
  current_date, NULL, NULL, NULL, 'Подновяване на договор #T1')::text, true);
SELECT is(
  (SELECT count(*)::int FROM mandates WHERE property_id = '00000000-0000-0000-0000-113400000001' AND ended_on IS NULL),
  2, 'the rent listing has its own mandate'
);
SELECT is(
  (SELECT count(*)::int FROM tasks WHERE mandate_id = current_setting('test.m2')::uuid),
  0, 'a mandate without an expiry gets no reminder'
);

SELECT lives_ok(
  format($$ SELECT save_mandate('00000000-0000-0000-0000-113500000001', %L, false, 'exclusive',
       current_date - 90, current_date + 120, '00000000-0000-0000-0000-113200000001', 'Ексклузив с ключ', 'ignored') $$,
    current_setting('test.m1')),
  'moving the expiry is saved'
);
SELECT results_eq(
  $$ SELECT count(*)::int, bool_and(due_at = mandate_reminder_due(current_date + 120, 'Europe/Sofia', now())),
            bool_and(title = 'Подновяване на договор #T1')
     FROM tasks WHERE mandate_id = current_setting('test.m1')::uuid AND status = 'pending' $$,
  $$ VALUES (1, true, true) $$,
  'AC-7: moving the expiry moves the one pending reminder, keeping its title'
);
SELECT results_eq(
  $$ SELECT field_name, old_value::date = current_date + 80, new_value::date = current_date + 120
     FROM audit_log WHERE entity_type = 'mandate' AND entity_id = current_setting('test.m1')::uuid AND action = 'field_change' $$,
  $$ VALUES ('expires_on'::text, true, true) $$,
  'the expiry change is one audit row'
);

-- An edit of several terms is one timeline entry (rule 7): one row, every change in metadata.
SELECT lives_ok(
  format($$ SELECT save_mandate('00000000-0000-0000-0000-113500000001', %L, false, 'exclusive',
       current_date - 60, current_date + 150, '00000000-0000-0000-0000-113200000001', 'Нов ключ', 'ignored') $$,
    current_setting('test.m1')),
  'an edit of the start, the expiry and the notes is saved'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log
   WHERE entity_type = 'mandate' AND entity_id = current_setting('test.m1')::uuid AND action = 'field_change'),
  2, 'an edit of several terms adds one audit row'
);
SELECT results_eq(
  $$ SELECT field_name, old_value::date = current_date + 120, new_value::date = current_date + 150,
            (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(metadata->'changes') k),
            metadata->'changes'->'notes'->>'old', metadata->'changes'->'notes'->>'new'
     FROM audit_log
     WHERE entity_type = 'mandate' AND entity_id = current_setting('test.m1')::uuid AND action = 'field_change'
       AND (SELECT count(*) FROM jsonb_object_keys(metadata->'changes')) = 3 $$,
  $$ VALUES ('expires_on'::text, true, true, ARRAY['expires_on', 'notes', 'starts_on']::text[],
             'Ексклузив с ключ'::text, 'Нов ключ'::text) $$,
  'the row names the expiry (it moves the reminder) and holds each change with its old and new value'
);

-- ── Validation (i18n keys) ───────────────────────────────────────────────────

SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', NULL, false, 'exclusive', current_date, NULL, NULL, NULL, 'x') $$,
  'P0001', 'errors.mandate.expiry_required', 'an exclusive mandate needs an expiry'
);
SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', NULL, false, 'exclusive', current_date, current_date, NULL, NULL, 'x') $$,
  'P0001', 'errors.mandate.expiry_order', 'the expiry must be after the start'
);
SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', NULL, false, 'premium', current_date, NULL, NULL, NULL, 'x') $$,
  'P0001', 'errors.mandate.kind', 'an unknown kind is refused'
);
SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', NULL, false, 'non_exclusive', NULL, NULL, NULL, NULL, 'x') $$,
  'P0001', 'errors.mandate.starts_on', 'a start date is required'
);
SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', NULL, false, 'non_exclusive', current_date, NULL, NULL, repeat('a', 501), 'x') $$,
  'P0001', 'errors.mandate.notes', 'notes over 500 characters are refused'
);
SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', NULL, false, 'non_exclusive', current_date, NULL,
       '00000000-0000-0000-0000-113200000002', NULL, 'x') $$,
  'P0001', 'errors.mandate.signed_with', 'signed with a contact who is no party of the property is refused'
);
SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000001', NULL, false, 'non_exclusive', current_date, NULL,
       '00000000-0000-0000-0000-113200000003', NULL, 'x') $$,
  'P0001', 'errors.mandate.signed_with', 'signed with an ended party is refused'
);
SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000004', NULL, false, 'non_exclusive', current_date, NULL, NULL, NULL, 'x') $$,
  'P0001', 'errors.mandate.listing_closed', 'a closed listing gets no mandate'
);

-- ── Only the RPCs write ──────────────────────────────────────────────────────

SELECT throws_ok(
  $$ INSERT INTO mandates (agency_id, listing_id, kind, starts_on)
     VALUES ('00000000-0000-0000-0000-11310000000a', '00000000-0000-0000-0000-113500000003', 'non_exclusive', current_date) $$,
  'P0001', 'errors.mandate.through_rpc', 'a direct insert is refused'
);
SELECT throws_ok(
  format($$ UPDATE mandates SET notes = 'x' WHERE id = %L $$, current_setting('test.m1')),
  'P0001', 'errors.mandate.through_rpc', 'a direct update is refused'
);
SELECT throws_ok(
  format($$ INSERT INTO tasks (agency_id, title, task_type, status, mandate_id)
            VALUES ('00000000-0000-0000-0000-11310000000a', 'Second', 'follow_up', 'pending', %L) $$, current_setting('test.m1')),
  '23505', NULL, 'a mandate has at most one pending reminder'
);

-- ── Renewal keeps the history (FR-MAN-02) ────────────────────────────────────

SELECT set_config('test.m3', save_mandate(
  '00000000-0000-0000-0000-113500000001', current_setting('test.m1')::uuid, true, 'exclusive',
  current_date + 120, current_date + 485, '00000000-0000-0000-0000-113200000004', NULL,
  'Подновяване на договор #T1')::text, true);

SELECT results_eq(
  $$ SELECT id = current_setting('test.m3')::uuid, ended_on = pg_temp.agency_today()
     FROM mandates WHERE listing_id = '00000000-0000-0000-0000-113500000001' ORDER BY created_at, ended_on NULLS LAST $$,
  $$ VALUES (false, true), (true, NULL::boolean) $$,
  'a renewal ends the current mandate today and adds a new open one'
);
SELECT results_eq(
  $$ SELECT status, outcome FROM tasks WHERE mandate_id = current_setting('test.m1')::uuid $$,
  $$ VALUES ('cancelled'::text, 'mandates.outcome.reminderCancelled'::text) $$,
  'the ended mandate''s reminder is cancelled with the i18n key'
);
SELECT results_eq(
  $$ SELECT count(*)::int, bool_and(due_at = mandate_reminder_due(current_date + 485, 'Europe/Sofia', now()))
     FROM tasks WHERE mandate_id = current_setting('test.m3')::uuid AND status = 'pending' $$,
  $$ VALUES (1, true) $$,
  'the renewal has its own reminder'
);
SELECT results_eq(
  $$ SELECT new_value, metadata->>'reason' FROM audit_log
     WHERE entity_type = 'mandate' AND entity_id = current_setting('test.m1')::uuid AND action = 'status_change' $$,
  $$ VALUES ('ended'::text, 'renewed'::text) $$,
  'the replaced mandate''s end is audited as renewed'
);
SELECT results_eq(
  $$ SELECT (metadata->>'renews')::uuid FROM audit_log
     WHERE entity_type = 'mandate' AND entity_id = current_setting('test.m3')::uuid AND action = 'created' $$,
  $$ VALUES (current_setting('test.m1')::uuid) $$,
  'the renewal''s created row names the mandate it renews'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log
   WHERE entity_type = 'mandate' AND entity_id = current_setting('test.m2')::uuid AND action = 'created' AND metadata ? 'renews'),
  0, 'a new mandate on a listing renews nothing'
);
SELECT throws_ok(
  format($$ SELECT save_mandate('00000000-0000-0000-0000-113500000001', %L, false, 'exclusive',
       current_date - 90, current_date + 30, NULL, NULL, 'x') $$, current_setting('test.m1')),
  'P0001', 'errors.mandate.ended', 'an ended mandate is read-only'
);
SELECT throws_ok(
  format($$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', %L, false, 'exclusive',
       current_date, current_date + 30, NULL, NULL, 'x') $$, current_setting('test.m3')),
  'P0001', 'errors.not_found', 'a mandate is saved only on its own listing'
);

-- ── end_mandate ──────────────────────────────────────────────────────────────

SELECT lives_ok(
  format($$ SELECT end_mandate(%L) $$, current_setting('test.m2')),
  'a member ends a mandate'
);
SELECT results_eq(
  $$ SELECT ended_on = pg_temp.agency_today() FROM mandates WHERE id = current_setting('test.m2')::uuid $$,
  $$ VALUES (true) $$,
  'ending sets ended_on to the agency''s today'
);
SELECT throws_ok(
  format($$ SELECT end_mandate(%L) $$, current_setting('test.m2')),
  'P0001', 'errors.mandate.ended', 'an ended mandate can''t be ended again'
);

-- ── No subject deal, no responsible broker, a close expiry ───────────────────

SELECT set_config('test.m4', save_mandate(
  '00000000-0000-0000-0000-113500000003', NULL, false, 'exclusive',
  current_date - 30, current_date + 5, NULL, NULL, 'Подновяване на договор #T2')::text, true);
SELECT results_eq(
  $$ SELECT opportunity_id, assigned_to, contact_id, due_at = mandate_reminder_due(current_date + 5, 'Europe/Sofia', now())
     FROM tasks WHERE mandate_id = current_setting('test.m4')::uuid $$,
  $$ VALUES (NULL::uuid, '00000000-0000-0000-0000-113000000001'::uuid, NULL::uuid, true) $$,
  'without an open subject deal or a responsible broker, the reminder is the caller''s, due tomorrow 10:00'
);

SELECT lives_ok(
  format($$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', %L, false, 'non_exclusive',
       current_date - 30, NULL, NULL, NULL, 'x') $$, current_setting('test.m4')),
  'an exclusive mandate becomes non-exclusive without an expiry'
);
SELECT results_eq(
  $$ SELECT status, outcome FROM tasks WHERE mandate_id = current_setting('test.m4')::uuid $$,
  $$ VALUES ('cancelled'::text, 'mandates.outcome.reminderCancelled'::text) $$,
  'clearing the expiry cancels the reminder'
);

-- ── Merging contacts moves signed_with (C4) ──────────────────────────────────

SELECT pg_temp.act_as('113000000002');
SELECT lives_ok(
  $$ SELECT merge_contacts('00000000-0000-0000-0000-11310000000a',
       '00000000-0000-0000-0000-113200000004', '00000000-0000-0000-0000-113200000001') $$,
  'a merge runs with mandates signed with the loser'
);
SELECT is(
  (SELECT count(*)::int FROM mandates WHERE signed_with = '00000000-0000-0000-0000-113200000001'),
  0, 'the merge moves signed_with to the winner, ended mandates included'
);

-- ── The reminder follows the property's responsible broker (FR-MAN-03) ───────

UPDATE properties SET assigned_to = '00000000-0000-0000-0000-113000000002'
WHERE id = '00000000-0000-0000-0000-113400000001';
SELECT results_eq(
  $$ SELECT assigned_to FROM tasks WHERE mandate_id = current_setting('test.m3')::uuid AND status = 'pending' $$,
  $$ VALUES ('00000000-0000-0000-0000-113000000002'::uuid) $$,
  'a new responsible broker takes the pending reminder'
);
UPDATE tasks SET assigned_to = '00000000-0000-0000-0000-113000000001'
WHERE mandate_id = current_setting('test.m3')::uuid AND status = 'pending';
UPDATE properties SET assigned_to = '00000000-0000-0000-0000-113000000004'
WHERE id = '00000000-0000-0000-0000-113400000001';
SELECT results_eq(
  $$ SELECT assigned_to FROM tasks WHERE mandate_id = current_setting('test.m3')::uuid AND status = 'pending' $$,
  $$ VALUES ('00000000-0000-0000-0000-113000000001'::uuid) $$,
  'a reminder handed to someone else stays theirs'
);

SELECT pg_temp.act_as('113000000001');

-- ── Closing the listing ends the mandate (AC-7) ──────────────────────────────

UPDATE listings SET status = 'closed' WHERE id = '00000000-0000-0000-0000-113500000001';
SELECT results_eq(
  $$ SELECT ended_on = pg_temp.agency_today() FROM mandates WHERE id = current_setting('test.m3')::uuid $$,
  $$ VALUES (true) $$,
  'AC-7: closing the listing ends its open mandate'
);
SELECT results_eq(
  $$ SELECT status, outcome FROM tasks WHERE mandate_id = current_setting('test.m3')::uuid $$,
  $$ VALUES ('cancelled'::text, 'mandates.outcome.reminderCancelled'::text) $$,
  'AC-7: and cancels its reminder'
);
SELECT results_eq(
  $$ SELECT metadata->>'reason' FROM audit_log
     WHERE entity_type = 'mandate' AND entity_id = current_setting('test.m3')::uuid AND action = 'status_change' $$,
  $$ VALUES ('listing_closed'::text) $$,
  'the end is audited as the listing closing'
);

-- ── AC-10: RLS ───────────────────────────────────────────────────────────────

DELETE FROM mandates WHERE id = current_setting('test.m2')::uuid;
SELECT is(
  (SELECT count(*)::int FROM mandates WHERE id = current_setting('test.m2')::uuid),
  1, 'a broker can''t delete a mandate'
);

SELECT pg_temp.act_as('113000000003');
SELECT is((SELECT count(*)::int FROM mandates), 0, 'Beta reads no Alpha mandates');
SELECT throws_ok(
  $$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', NULL, false, 'non_exclusive', current_date, NULL, NULL, NULL, 'x') $$,
  'P0001', 'errors.not_found', 'Beta can''t add a mandate on an Alpha listing'
);
SELECT throws_ok(
  format($$ SELECT end_mandate(%L) $$, current_setting('test.m4')),
  'P0001', 'errors.not_found', 'Beta can''t end an Alpha mandate'
);

RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
SET ROLE anon;
SELECT throws_ok($$ SELECT count(*) FROM mandates $$, '42501', NULL, 'anon reads no mandates');
SELECT throws_ok(
  $$ SELECT end_mandate('00000000-0000-0000-0000-113500000001') $$,
  '42501', NULL, 'anon can''t end a mandate'
);

SELECT pg_temp.act_as('113000000002');
DELETE FROM mandates WHERE id = current_setting('test.m1')::uuid;
SELECT is(
  (SELECT count(*)::int FROM mandates WHERE id = current_setting('test.m1')::uuid),
  0, 'a manager can delete a mandate'
);
SELECT results_eq(
  $$ SELECT mandate_id FROM tasks WHERE title = 'Подновяване на договор #T1' AND status = 'cancelled' AND created_at = now()
     ORDER BY mandate_id NULLS FIRST LIMIT 1 $$,
  $$ VALUES (NULL::uuid) $$,
  'deleting a mandate keeps its reminder task, unlinked'
);

-- Deleting a mandate cancels its pending reminder, as ending it does.
SELECT lives_ok(
  format($$ SELECT save_mandate('00000000-0000-0000-0000-113500000003', %L, false, 'non_exclusive',
       current_date - 30, current_date + 60, NULL, NULL, 'Подновяване на договор #T2') $$, current_setting('test.m4')),
  'an expiry gives the mandate a pending reminder again'
);
SELECT set_config('test.r4',
  (SELECT id FROM tasks WHERE mandate_id = current_setting('test.m4')::uuid AND status = 'pending')::text, true);
DELETE FROM mandates WHERE id = current_setting('test.m4')::uuid;
SELECT results_eq(
  $$ SELECT status, outcome, mandate_id FROM tasks WHERE id = current_setting('test.r4')::uuid $$,
  $$ VALUES ('cancelled'::text, 'mandates.outcome.reminderCancelled'::text, NULL::uuid) $$,
  'deleting a mandate cancels its pending reminder'
);

-- And when the property goes, taking its mandates with it.
SELECT set_config('test.m5', save_mandate(
  '00000000-0000-0000-0000-113500000003', NULL, false, 'exclusive',
  current_date, current_date + 90, NULL, NULL, 'Подновяване на договор #T2')::text, true);
SELECT set_config('test.r5',
  (SELECT id FROM tasks WHERE mandate_id = current_setting('test.m5')::uuid AND status = 'pending')::text, true);
RESET ROLE;
DELETE FROM opportunity_properties WHERE property_id = '00000000-0000-0000-0000-113400000002';
SELECT lives_ok(
  $$ DELETE FROM properties WHERE id = '00000000-0000-0000-0000-113400000002' $$,
  'a property with an open mandate and its reminder can be deleted'
);
SELECT results_eq(
  $$ SELECT status FROM tasks WHERE id = current_setting('test.r5')::uuid $$,
  $$ VALUES ('cancelled'::text) $$,
  'the deleted property''s reminder is cancelled'
);

SELECT * FROM finish();
ROLLBACK;
