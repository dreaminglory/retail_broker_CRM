BEGIN;
SELECT plan(52);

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

-- Inquiry history (section 3): two brokers with display names, two sources, four inquiries.
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-107000000003', 'ana@dh1.example', '{"display_name": "Ana Broker"}'),
  ('00000000-0000-0000-0000-107000000004', 'boris@dh1.example', '{"display_name": "Boris Broker"}');
INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107000000003', 'broker', 'active'),
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107000000004', 'broker', 'active');
INSERT INTO lead_sources (id, agency_id, name, channel) VALUES
  ('00000000-0000-0000-0000-107500000001', '00000000-0000-0000-0000-10710000000a', 'DH Portal', 'portal'),
  ('00000000-0000-0000-0000-107500000002', '00000000-0000-0000-0000-10710000000a', 'DH Website', 'website');
INSERT INTO inquiries (id, agency_id, source_id, assigned_to, status, caller_name, caller_phone, subject, description) VALUES
  ('00000000-0000-0000-0000-107400000001', '00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107500000001',
   '00000000-0000-0000-0000-107000000003', 'new', 'Caller One', '+359888107101', 'Flat', 'Secret text'),
  ('00000000-0000-0000-0000-107400000002', '00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107500000001',
   '00000000-0000-0000-0000-107000000003', 'new', 'Caller Two', '+359888107102', 'House', NULL),
  ('00000000-0000-0000-0000-107400000003', '00000000-0000-0000-0000-10710000000a', NULL,
   '00000000-0000-0000-0000-107000000003', 'new', 'Caller Three', '+359888107103', NULL, NULL),
  ('00000000-0000-0000-0000-107400000004', '00000000-0000-0000-0000-10710000000a', NULL,
   '00000000-0000-0000-0000-107000000003', 'contacted', 'Caller Four', '+359888107104', NULL, NULL);

-- Assignment names (section 4): a deal and a property owned by Ana.
INSERT INTO stages (id, agency_id, name, sort_order) VALUES
  ('00000000-0000-0000-0000-107600000001', '00000000-0000-0000-0000-10710000000a', 'New', 1);
INSERT INTO opportunities (id, agency_id, title, type, stage_id, assigned_to) VALUES
  ('00000000-0000-0000-0000-107700000001', '00000000-0000-0000-0000-10710000000a', 'DH deal', 'buyer',
   '00000000-0000-0000-0000-107600000001', '00000000-0000-0000-0000-107000000003');
INSERT INTO properties (id, agency_id, code, type, settlement_id, assigned_to) VALUES
  ('00000000-0000-0000-0000-107800000001', '00000000-0000-0000-0000-10710000000a', 9107, 'garage',
   (SELECT id FROM settlements ORDER BY id LIMIT 1), '00000000-0000-0000-0000-107000000003');

-- Readable views (section 5): a deal of Ivan's from DH Website, Boris's. Its tasks go in at the
-- start of section 5, after section 3 has closed the inquiries (a dismissal cancels their calls).
INSERT INTO opportunities (id, agency_id, title, type, stage_id, assigned_to, primary_contact_id, source_id, created_by) VALUES
  ('00000000-0000-0000-0000-107700000002', '00000000-0000-0000-0000-10710000000a', 'DH deal 2', 'buyer',
   '00000000-0000-0000-0000-107600000001', '00000000-0000-0000-0000-107000000004',
   '00000000-0000-0000-0000-107200000001', '00000000-0000-0000-0000-107500000002', '00000000-0000-0000-0000-107000000001');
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

-- ── Section 3: inquiries (FR-AUD-07) ────────────────────────────────────────

-- Reassign, edit the caller phone, dismiss with a reason → three rows.
UPDATE inquiries SET assigned_to = '00000000-0000-0000-0000-107000000004'
WHERE id = '00000000-0000-0000-0000-107400000001';
UPDATE inquiries SET caller_phone = '+359888107199'
WHERE id = '00000000-0000-0000-0000-107400000001';
UPDATE inquiries SET status = 'dismissed', dismissed_reason = 'duplicate'
WHERE id = '00000000-0000-0000-0000-107400000001';

SELECT results_eq(
  $$ SELECT entity_type, action, field_name, performed_by FROM audit_log
     WHERE entity_id = '00000000-0000-0000-0000-107400000001' ORDER BY action $$,
  $$ VALUES ('inquiry'::text, 'assignment_change'::text, 'assigned_to'::text, '00000000-0000-0000-0000-107000000001'::uuid),
            ('inquiry', 'field_change', 'details', '00000000-0000-0000-0000-107000000001'::uuid),
            ('inquiry', 'status_change', 'status', '00000000-0000-0000-0000-107000000001'::uuid) $$,
  'reassign, phone edit and dismissal write one row each, by the caller'
);
SELECT is(
  (SELECT metadata FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107400000001' AND action = 'assignment_change'),
  '{"old_email": "ana@dh1.example", "new_email": "boris@dh1.example", "old_name": "Ana Broker", "new_name": "Boris Broker"}'::jsonb,
  'the assignment row has both emails and names, and no reason outside a handover'
);
SELECT is(
  (SELECT metadata->'changes' FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107400000001' AND field_name = 'details'),
  '[{"field": "caller_phone", "from": "+359888107101", "to": "+359888107199"}]'::jsonb,
  'the details row has the old and new phone'
);
SELECT results_eq(
  $$ SELECT old_value, new_value, metadata FROM audit_log
     WHERE entity_id = '00000000-0000-0000-0000-107400000001' AND action = 'status_change' $$,
  $$ VALUES ('new'::text, 'dismissed'::text, '{"dismissed_reason": "duplicate"}'::jsonb) $$,
  'the status row carries the dismissal reason'
);

-- Source by name, description as changed only, one row for one save.
UPDATE inquiries SET source_id = '00000000-0000-0000-0000-107500000002', description = 'New secret', subject = 'Big flat'
WHERE id = '00000000-0000-0000-0000-107400000002';
SELECT is(
  (SELECT metadata->'changes' FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107400000002' AND field_name = 'details'),
  '[{"field": "source", "from": "DH Portal", "to": "DH Website"}, {"field": "subject", "from": "House", "to": "Big flat"}, {"field": "description", "changed": true}]'::jsonb,
  'source stored by name, description without its text, in one row'
);

-- AC-6: renaming the source later leaves the old name in the entry.
UPDATE lead_sources SET name = 'DH Portal renamed' WHERE id = '00000000-0000-0000-0000-107500000001';
SELECT is(
  (SELECT metadata->'changes'->0->>'from' FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107400000002' AND field_name = 'details'),
  'DH Portal',
  'a renamed source keeps its old name in history'
);

-- Converting (status, contact_id) and joining (plus joined_at) write one status row only.
UPDATE inquiries SET status = 'converted', contact_id = '00000000-0000-0000-0000-107200000001'
WHERE id = '00000000-0000-0000-0000-107400000003';
UPDATE inquiries SET status = 'converted', contact_id = '00000000-0000-0000-0000-107200000001', joined_at = now()
WHERE id = '00000000-0000-0000-0000-107400000004';
SELECT results_eq(
  $$ SELECT entity_id, action, old_value, new_value FROM audit_log
     WHERE entity_id IN ('00000000-0000-0000-0000-107400000003', '00000000-0000-0000-0000-107400000004')
     ORDER BY entity_id $$,
  $$ VALUES ('00000000-0000-0000-0000-107400000003'::uuid, 'status_change'::text, 'new'::text, 'converted'::text),
            ('00000000-0000-0000-0000-107400000004'::uuid, 'status_change', 'contacted', 'converted') $$,
  'convert and join write one status row each and nothing for the links'
);

-- contacted_at and an unchanged save write nothing.
UPDATE inquiries SET contacted_at = now(), caller_name = caller_name WHERE id = '00000000-0000-0000-0000-107400000002';
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107400000002'),
  1, 'contacted_at and same-value saves write nothing'
);

-- A handover sets app.audit_reason in its transaction; the assignment row carries it.
SELECT set_config('app.audit_reason', 'member_deactivated', true);
UPDATE inquiries SET assigned_to = '00000000-0000-0000-0000-107000000004'
WHERE id = '00000000-0000-0000-0000-107400000002';
SELECT set_config('app.audit_reason', '', true);
SELECT is(
  (SELECT metadata->>'reason' FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107400000002' AND action = 'assignment_change'),
  'member_deactivated',
  'the assignment row carries app.audit_reason when set'
);

-- ── Section 4: names and a reason on deal and property assignments ─────────

UPDATE opportunities SET assigned_to = '00000000-0000-0000-0000-107000000004'
WHERE id = '00000000-0000-0000-0000-107700000001';
SELECT is(
  (SELECT metadata FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107700000001' AND action = 'assignment_change'),
  '{"old_email": "ana@dh1.example", "new_email": "boris@dh1.example", "old_name": "Ana Broker", "new_name": "Boris Broker"}'::jsonb,
  'a deal reassignment keeps both names next to the emails, and no reason by hand'
);

SELECT set_config('app.audit_reason', 'member_deactivated', true);
UPDATE properties SET assigned_to = '00000000-0000-0000-0000-107000000004'
WHERE id = '00000000-0000-0000-0000-107800000001';
UPDATE opportunities SET assigned_to = NULL
WHERE id = '00000000-0000-0000-0000-107700000001';
SELECT set_config('app.audit_reason', '', true);

SELECT is(
  (SELECT metadata FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107800000001' AND action = 'assignment_change'),
  '{"old_email": "ana@dh1.example", "new_email": "boris@dh1.example", "old_name": "Ana Broker", "new_name": "Boris Broker", "reason": "member_deactivated"}'::jsonb,
  'a property reassignment in a handover carries the names and the reason'
);
SELECT is(
  (SELECT metadata FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-107700000001'
     AND action = 'assignment_change' AND new_value IS NULL),
  '{"old_email": "boris@dh1.example", "new_email": null, "old_name": "Boris Broker", "new_name": null, "reason": "member_deactivated"}'::jsonb,
  'unassigning keeps the old name and empty new ones'
);

-- ── Section 5: readable views (FR-AUD-08, AC-7) ─────────────────────────────

RESET ROLE;
INSERT INTO tasks (id, agency_id, opportunity_id, contact_id, property_id, inquiry_id, title, due_at, task_type, assigned_to, created_by) VALUES
  ('00000000-0000-0000-0000-107900000001', '00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107700000002',
   '00000000-0000-0000-0000-107200000001', '00000000-0000-0000-0000-107800000001', '00000000-0000-0000-0000-107400000001',
   'Call back', now() + interval '1 day', 'call', '00000000-0000-0000-0000-107000000004', '00000000-0000-0000-0000-107000000001'),
  ('00000000-0000-0000-0000-107900000002', '00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107700000002',
   NULL, NULL, NULL, 'Later', now() + interval '3 days', 'other', '00000000-0000-0000-0000-107000000004', NULL);
SET ROLE authenticated;

SELECT results_eq(
  $$ SELECT title, stage_name, owner_name, contact_name, source_name, next_action_title, next_action_at IS NOT NULL, creator_name
     FROM deals_readable WHERE id = '00000000-0000-0000-0000-107700000002' $$,
  $$ VALUES ('DH deal 2'::text, 'New'::text, 'Boris Broker'::text, (SELECT display_name FROM contacts WHERE id = '00000000-0000-0000-0000-107200000001'), 'DH Website'::text, 'Call back'::text, true, 'manager'::text) $$,
  'deals_readable names the stage, owner, contact, source, next action and creator'
);
SELECT results_eq(
  $$ SELECT title, assignee_name, creator_name, deal_title, contact_name, property_code, inquiry_caller
     FROM tasks_readable WHERE id = '00000000-0000-0000-0000-107900000001' $$,
  $$ VALUES ('Call back'::text, 'Boris Broker'::text, 'manager'::text, 'DH deal 2'::text, (SELECT display_name FROM contacts WHERE id = '00000000-0000-0000-0000-107200000001'), (SELECT code FROM properties WHERE id = '00000000-0000-0000-0000-107800000001'), 'Caller One'::text) $$,
  'tasks_readable names the assignee, creator, deal, contact, property and inquiry'
);
SELECT results_eq(
  $$ SELECT display_name, primary_phone, primary_email, open_deal_count
     FROM contacts_readable
     WHERE id IN ('00000000-0000-0000-0000-107200000001', '00000000-0000-0000-0000-107200000002')
     ORDER BY id $$,
  $$ VALUES ((SELECT display_name FROM contacts WHERE id = '00000000-0000-0000-0000-107200000001'), NULL::text, NULL::text, 1),
            ('Winner', '+359888107001', 'loser@dh.example', 0) $$,
  'contacts_readable shows the primary phone and email and the open deal count'
);
SELECT results_eq(
  $$ SELECT caller_name, source_name, broker_name, contact_name, deal_title
     FROM inquiries_readable
     WHERE id IN ('00000000-0000-0000-0000-107400000002', '00000000-0000-0000-0000-107400000003')
     ORDER BY id $$,
  $$ VALUES ('Caller Two'::text, 'DH Website'::text, 'Boris Broker'::text, NULL::text, NULL::text),
            ('Caller Three', NULL, 'Ana Broker', (SELECT display_name FROM contacts WHERE id = '00000000-0000-0000-0000-107200000001'), NULL) $$,
  'inquiries_readable names the source, broker, contact and deal'
);

-- Another agency reads no Alpha row through any view.
SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-107000000002", "role": "authenticated"}', true);
SELECT is((SELECT count(*)::int FROM deals_readable WHERE agency_id = '00000000-0000-0000-0000-10710000000a'), 0, 'deals_readable: no row of another agency');
SELECT is((SELECT count(*)::int FROM tasks_readable WHERE agency_id = '00000000-0000-0000-0000-10710000000a'), 0, 'tasks_readable: no row of another agency');
SELECT is((SELECT count(*)::int FROM contacts_readable WHERE agency_id = '00000000-0000-0000-0000-10710000000a'), 0, 'contacts_readable: no row of another agency');
SELECT is((SELECT count(*)::int FROM inquiries_readable WHERE agency_id = '00000000-0000-0000-0000-10710000000a'), 0, 'inquiries_readable: no row of another agency');
SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-107000000001", "role": "authenticated"}', true);

-- anon can't select any view.
SET ROLE anon;
SELECT throws_ok($$ SELECT count(*) FROM deals_readable $$, '42501', NULL, 'anon cannot read deals_readable');
SELECT throws_ok($$ SELECT count(*) FROM tasks_readable $$, '42501', NULL, 'anon cannot read tasks_readable');
SELECT throws_ok($$ SELECT count(*) FROM contacts_readable $$, '42501', NULL, 'anon cannot read contacts_readable');
SELECT throws_ok($$ SELECT count(*) FROM inquiries_readable $$, '42501', NULL, 'anon cannot read inquiries_readable');
SET ROLE authenticated;

-- ── Section 6: properties_readable and audit_readable ───────────────────────

RESET ROLE;
INSERT INTO listings (agency_id, property_id, offer_type, price, status) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107800000001', 'sale', 50000, 'active');
INSERT INTO property_parties (agency_id, property_id, contact_id, role) VALUES
  ('00000000-0000-0000-0000-10710000000a', '00000000-0000-0000-0000-107800000001', '00000000-0000-0000-0000-107200000001', 'owner');
SET ROLE authenticated;

SELECT results_eq(
  $$ SELECT settlement_name, area_name, owner_name, open_listing_type, open_listing_price, open_listing_status, party_names
     FROM properties_readable WHERE id = '00000000-0000-0000-0000-107800000001' $$,
  $$ VALUES ((SELECT name_bg FROM settlements ORDER BY id LIMIT 1), NULL::text, 'Boris Broker'::text, 'sale'::text, 50000::numeric, 'active'::text,
             (SELECT display_name FROM contacts WHERE id = '00000000-0000-0000-0000-107200000001')) $$,
  'properties_readable names the settlement, owner broker, open listing and current parties'
);
SELECT results_eq(
  $$ SELECT DISTINCT entity_type, entity_label, performer_name FROM audit_readable
     WHERE (entity_id = '00000000-0000-0000-0000-107700000001' AND new_value = '00000000-0000-0000-0000-107000000004')
        OR (entity_id = '00000000-0000-0000-0000-107800000001' AND action = 'assignment_change')
        OR (entity_id = '00000000-0000-0000-0000-107400000001' AND field_name = 'details')
        OR (entity_id = '00000000-0000-0000-0000-107200000001' AND field_name = 'details')
     ORDER BY entity_type $$,
  $$ VALUES ('contact'::text, (SELECT display_name FROM contacts WHERE id = '00000000-0000-0000-0000-107200000001'), 'manager'::text),
            ('inquiry', 'Caller One', 'manager'),
            ('opportunity', 'DH deal', 'manager'),
            ('property', '#' || (SELECT code FROM properties WHERE id = '00000000-0000-0000-0000-107800000001'), 'manager') $$,
  'audit_readable labels deal, contact, property and inquiry rows and names the performer'
);

SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-107000000002", "role": "authenticated"}', true);
SELECT is((SELECT count(*)::int FROM properties_readable WHERE agency_id = '00000000-0000-0000-0000-10710000000a'), 0, 'properties_readable: no row of another agency');
SELECT is((SELECT count(*)::int FROM audit_readable WHERE agency_id = '00000000-0000-0000-0000-10710000000a'), 0, 'audit_readable: no row of another agency');
SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-107000000001", "role": "authenticated"}', true);

SET ROLE anon;
SELECT throws_ok($$ SELECT count(*) FROM properties_readable $$, '42501', NULL, 'anon cannot read properties_readable');
SELECT throws_ok($$ SELECT count(*) FROM audit_readable $$, '42501', NULL, 'anon cannot read audit_readable');
SET ROLE authenticated;

-- Tenancy: the other agency reads none of these rows; a member can't rewrite them (AC-8).
SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-107000000002", "role": "authenticated"}', true);
SELECT is(
  (SELECT count(*)::int FROM audit_log WHERE entity_type IN ('contact', 'inquiry')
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
