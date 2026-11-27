BEGIN;
SELECT plan(9);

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

INSERT INTO contacts (id, agency_id, type, first_name, last_name, company_name, display_name, notes) VALUES
  ('00000000-0000-0000-0000-107200000001', '00000000-0000-0000-0000-10710000000a', 'person', 'Ivan', 'Ivanov', NULL, 'Ivan Ivanov', 'Old note'),
  ('00000000-0000-0000-0000-107200000002', '00000000-0000-0000-0000-10710000000a', 'person', 'Winner', NULL, NULL, 'Winner', NULL),
  ('00000000-0000-0000-0000-107200000003', '00000000-0000-0000-0000-10710000000a', 'person', 'Loser', NULL, NULL, 'Loser', NULL);

INSERT INTO contact_methods (agency_id, contact_id, type, value, is_primary) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000002', 'phone', '+359888107001', true),
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000003', 'phone', '+359888107001', true),
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107200000003', 'email', 'loser@dh.example', false);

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
   ORDER BY performed_at DESC, id DESC LIMIT 1),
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

SELECT * FROM finish();
ROLLBACK;
