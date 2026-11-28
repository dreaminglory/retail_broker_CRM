BEGIN;
SELECT plan(22);

-- data-history (AD-067): contact, contact method and inquiry history triggers, the readable
-- views. Setup as the superuser. Ids: 107 + kind + n.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-107000000001', 'manager@dh1.example'),
  ('00000000-0000-0000-0000-107000000002', 'manager@dh2.example');

INSERT INTO agencies (id, name, slug) VALUES
  ('00000000-0000-0000-0000-10710000000a', 'History 1', 'history-1'),
  ('00000000-0000-0000-0000-10710000000b', 'History 2', 'history-2');

INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107000000001', 'manager', 'active'),
  ('00000000-0000-0000-0000-10710000000b', '00000000-0000-0000-0000-107000000002', 'manager', 'active');

-- Created a day ago, so their methods fall outside the 60-second creation window.
INSERT INTO contacts (id, agency_id, type, first_name, last_name, company_name, display_name, notes, created_at) VALUES
  ('00000000-0000-0000-0000-107200000001', '00000000-0000-0000-0000-10710000000a', 'person', 'Ivan', 'Ivanov', NULL, 'Ivan Ivanov', 'Old note', now() - interval '1 day'),
  ('00000000-0000-0000-0000-107200000002', '00000000-0000-0000-0000-10710000000a', 'person', 'Winner', NULL, NULL, 'Winner', NULL, now() - interval '1 day'),
  ('00000000-0000-0000-0000-107200000003', '00000000-0000-0000-0000-10710000000a', 'person', 'Loser', NULL, NULL, 'Loser', NULL, now() - interval '1 day'),
  ('00000000-0000-0000-0000-107200000004', '00000000-0000-0000-0000-10710000000a', 'person', 'Methods', NULL, NULL, 'Methods', NULL, now() - interval '1 day'),
  ('00000000-0000-0000-0000-107200000005', '00000000-0000-0000-0000-10710000000a', 'person', 'At 59 s', NULL, NULL, 'At 59 s', NULL, now() - interval '59 seconds'),
  ('00000000-0000-0000-0000-107200000006', '00000000-0000-0000-0000-10710000000a', 'person', 'At 61 s', NULL, NULL, 'At 61 s', NULL, now() - interval '61 seconds'),
  ('00000000-0000-0000-0000-107200000007', '00000000-0000-0000-0000-10710000000a', 'person', 'Doomed', NULL, NULL, 'Doomed', NULL, now() - interval '1 day');

-- Setup rows are not history: the method trigger is off while they go in.
ALTER TABLE contact_methods DISABLE TRIGGER trg_audit_contact_methods;
INSERT INTO contact_methods (agency_id, contact_id, type, value, is_primary) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000002', 'phone', '+359888107001', true),
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000003', 'phone', '+359888107001', true),
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000003', 'email', 'loser@dh.example', false);
INSERT INTO contact_methods (id, agency_id, contact_id, type, value, label, is_primary) VALUES
  ('00000000-0000-0000-0000-107300000001', '00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000004', 'phone', '+359888107010', 'Old work', true),
  ('00000000-0000-0000-0000-107300000002', '00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000007', 'phone', '+359888107070', NULL, true);
ALTER TABLE contact_methods ENABLE TRIGGER trg_audit_contact_methods;

SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-107000000001", "role": "authenticated"}', true);
SET ROLE authenticated;

-- ── Section 1: contact details (FR-AUD-05) ──────────────────────────────────

-- AC-1: last name and company in one save → one row with both changes, by the caller.
UPDATE contacts SET last_name = 'Petrov', company_name = 'Petrov OOD', display_name = 'Ivan Petrov'
WHERE id = '00000000-0000-0000-0000-107200000001';

SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000001' AND field_name = 'details'),
  1, 'one save that changes two fields writes one details row'
);
SELECT is(
  (SELECT metadata->'changes' FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000001' AND field_name = 'details'),
  '[{"field": "last_name", "from": "Ivanov", "to": "Petrov"}, {"field": "company_name", "from": null, "to": "Petrov OOD"}]'::jsonb,
  'the row lists each changed field with its old and new value'
);
SELECT results_eq(
  $$ SELECT entity_type, action, performed_by FROM audit_log
     WHERE entity_id = '00000000-0000-0000-0000-107200000001' AND field_name = 'details' $$,
  $$ VALUES ('contact'::text, 'field_change'::text, '00000000-0000-0000-0000-107000000001'::uuid) $$,
  'the row is a contact field_change performed by the caller (AC-8)'
);

-- Saving the same values writes nothing.
UPDATE contacts SET last_name = 'Petrov', company_name = 'Petrov OOD'
WHERE id = '00000000-0000-0000-0000-107200000001';
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000001' AND field_name = 'details'),
  1, 'a save with no change writes nothing'
);

-- display_name is derived: changing it alone writes nothing.
UPDATE contacts SET display_name = 'Ivan P.' WHERE id = '00000000-0000-0000-0000-107200000001';
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000001' AND field_name = 'details'),
  1, 'display_name alone writes nothing'
);

-- Notes: recorded as changed, never the text.
UPDATE contacts SET notes = 'New secret note' WHERE id = '00000000-0000-0000-0000-107200000001';
SELECT is(
  (SELECT metadata->'changes' FROM audit_log
   WHERE entity_id = '00000000-0000-0000-0000-107200000001' AND field_name = 'details'
     AND metadata->'changes' @> '[{"field": "notes"}]'),
  '[{"field": "notes", "changed": true}]'::jsonb,
  'a notes edit is recorded as changed, without the text'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log
   WHERE entity_id = '00000000-0000-0000-0000-107200000001' AND metadata::text LIKE '%secret%'),
  0, 'the note text is nowhere in audit_log'
);

-- AC-3 (details part): a merge writes no details rows, on either contact.
SELECT lives_ok(
  $$ SELECT merge_contacts('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000002', '00000000-0000-0000-0000-107200000003') $$,
  'merge_contacts still runs'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log
   WHERE entity_id IN ('00000000-0000-0000-0000-107200000002', '00000000-0000-0000-0000-107200000003')
     AND field_name IN ('details', 'contact_method')),
  0, 'a merge writes no details or method rows'
);

-- ── Section 2: contact methods (FR-AUD-06) ──────────────────────────────────

-- AC-2: add a phone, make it primary the way the repository does (clear all, then set one),
-- remove the old one → three rows.
INSERT INTO contact_methods (id, agency_id, contact_id, type, value, is_primary) VALUES
  ('00000000-0000-0000-0000-107300000003', '00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000004', 'phone', '+359888107011', false);
UPDATE contact_methods SET is_primary = false WHERE contact_id = '00000000-0000-0000-0000-107200000004';
UPDATE contact_methods SET is_primary = true WHERE id = '00000000-0000-0000-0000-107300000003';
DELETE FROM contact_methods WHERE id = '00000000-0000-0000-0000-107300000001';

SELECT results_eq(
  $$ SELECT metadata FROM audit_log
     WHERE entity_type = 'contact' AND entity_id = '00000000-0000-0000-0000-107200000004' AND field_name = 'contact_method'
     ORDER BY metadata->>'event' $$,
  $$ VALUES
       ('{"event": "added", "type": "phone", "value": "+359888107011", "label": null}'::jsonb),
       ('{"event": "primary", "type": "phone", "value": "+359888107011", "label": null}'::jsonb),
       ('{"event": "removed", "type": "phone", "value": "+359888107010", "label": "Old work"}'::jsonb) $$,
  'add, make primary and remove write one row each; the removed number stays readable (AC-2)'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log
   WHERE entity_id = '00000000-0000-0000-0000-107200000004' AND field_name = 'contact_method'
     AND (action <> 'field_change' OR performed_by IS DISTINCT FROM '00000000-0000-0000-0000-107000000001')),
  0, 'method rows are field_change rows performed by the caller'
);

-- Losing primary, or an update that changes nothing, writes nothing.
UPDATE contact_methods SET is_primary = false WHERE id = '00000000-0000-0000-0000-107300000003';
UPDATE contact_methods SET is_primary = false WHERE id = '00000000-0000-0000-0000-107300000003';
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000004' AND field_name = 'contact_method'),
  3, 'losing primary, or an update that changes nothing, writes nothing'
);

-- AC-2: a new contact saved with two methods writes no method rows (the creation window).
INSERT INTO contacts (id, agency_id, type, first_name, display_name) VALUES
  ('00000000-0000-0000-0000-107200000008', '00000000-0000-0000-0000-10710000000a', 'person', 'Brand new', 'Brand new');
INSERT INTO contact_methods (agency_id, contact_id, type, value, is_primary) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000008', 'phone', '+359888107080', true),
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000008', 'email', 'new@dh.example', false);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000008'),
  0, 'a new contact with two methods writes no method rows'
);

-- The window is pinned: 59 s after creation is silent, 61 s is written.
INSERT INTO contact_methods (agency_id, contact_id, type, value) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000005', 'phone', '+359888107050'),
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000006', 'phone', '+359888107060');
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000005' AND field_name = 'contact_method'),
  0, 'a method added 59 s after its contact was created writes nothing'
);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000006' AND field_name = 'contact_method'),
  1, 'a method added 61 s after its contact was created is written'
);

-- AC-4: deleting a contact (as import revert does) cascades to its methods silently.
DELETE FROM contacts WHERE id = '00000000-0000-0000-0000-107200000007';
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107200000007' AND field_name = 'contact_method'),
  0, 'a cascade delete of a contact writes no method rows'
);
SELECT is(
  (SELECT count(*)::int FROM contact_methods WHERE contact_id = '00000000-0000-0000-0000-107200000007'),
  0, 'the deleted contact''s methods are gone'
);

-- AC-3: the merge in section 1 moved and dropped the loser's methods without a row.
SELECT is(
  (SELECT count(*)::int FROM contact_methods WHERE contact_id = '00000000-0000-0000-0000-107200000002'),
  2, 'the merge moved the loser''s email and dropped its duplicate phone'
);

-- A method inserted as primary writes added, then primary (review fix).
INSERT INTO contact_methods (agency_id, contact_id, type, value, is_primary) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000001', 'viber', '+359888107012', true);
SELECT results_eq(
  $$ SELECT metadata->>'event' FROM audit_log
     WHERE entity_id = '00000000-0000-0000-0000-107200000001' AND field_name = 'contact_method'
     ORDER BY metadata->>'event' $$,
  $$ VALUES ('added'), ('primary') $$,
  'a method inserted as primary writes added and primary'
);

-- A member can't move created_at, which the creation window reads (A2, review fix).
UPDATE contacts SET created_at = now() + interval '1 day' WHERE id = '00000000-0000-0000-0000-107200000006';
SELECT ok(
  (SELECT created_at < now() FROM contacts WHERE id = '00000000-0000-0000-0000-107200000006'),
  'a member cannot change a contact''s created_at'
);

-- Tenancy: the other agency reads none of these rows; a member can't rewrite them (AC-8).
SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-107000000002", "role": "authenticated"}', true);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE field_name IN ('details', 'contact_method')
     AND agency_id = '00000000-0000-0000-0000-10710000000a'),
  0, 'another agency reads none of the history rows'
);
SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-107000000001", "role": "authenticated"}', true);
UPDATE audit_log SET metadata = '{}' WHERE field_name = 'contact_method';
SELECT is(
  (SELECT count(*)::int FROM audit_log
   WHERE agency_id = '00000000-0000-0000-0000-10710000000a' AND field_name = 'contact_method' AND metadata = '{}'),
  0, 'a member cannot rewrite a history row'
);

SELECT * FROM finish();
ROLLBACK;
