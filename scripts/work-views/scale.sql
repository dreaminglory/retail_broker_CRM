-- Speed check for the work-views screens (spec work-views AC-12, FR-LST-08; plan Task 14).
-- Builds the scale data of scripts/smart-lists/scale.sql in a scratch agency (2,000 properties
-- with an open listing each, 2,000 buyer/tenant deals with requirements, 5,000 inquiries, tasks)
-- plus a contact with a phone for each deal, then times, as that agency's manager (RLS on), the
-- queries each screen makes, summed per screen, and prints min / median / p95 / max in ms:
--   * Exceptions: the rules and snoozes, then getDashboardData's queries (unassigned inquiries,
--     overdue tasks, deals with no next action, the two workload counts, deactivated members).
--   * Inquiries: the desk figures' rows; and for a selected known caller the contact lookup, the
--     caller's deals and match_properties (page of 3) for up to two of them.
--   * Today (Mine): the week strip's due dates, Overdue and Due today, At risk, the rules.
-- Times are the database's only; PostgREST and the page add their own (docs/archive/work-views-plan.md, "Scale check").
-- Everything runs in one transaction that is rolled back.
--
-- LOCAL STACK ONLY. It refuses to run unless the seeded agency 11111111-1111-… exists.
--   docker exec -i supabase_db_retail_broker_crm_application psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/work-views/scale.sql
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM agencies WHERE id = '11111111-1111-1111-1111-111111111111') THEN
    RAISE EXCEPTION 'Not the local seeded stack: refusing to add scale data';
  END IF;
END $$;

SELECT set_config('scale.agency', gen_random_uuid()::text, true);
SELECT set_config('scale.user', gen_random_uuid()::text, true);
SELECT set_config('scale.sofia', (SELECT id FROM settlements WHERE ekatte = '68134')::text, true);

INSERT INTO auth.users (id, email) VALUES (current_setting('scale.user')::uuid, 'wv-scale@example.com');
INSERT INTO agencies (id, name, slug) VALUES (current_setting('scale.agency')::uuid, 'WV Scale', 'wv-scale-agency');
INSERT INTO agency_memberships (agency_id, user_id, role, status)
VALUES (current_setting('scale.agency')::uuid, current_setting('scale.user')::uuid, 'manager', 'active');
SELECT seed_agency_defaults(current_setting('scale.agency')::uuid);
SELECT set_config('scale.stage', (SELECT id FROM stages WHERE agency_id = current_setting('scale.agency')::uuid ORDER BY sort_order LIMIT 1)::text, true);

-- Eight areas of Sofia
INSERT INTO areas (id, agency_id, settlement_id, name)
SELECT ('00000000-0000-0000-0000-00000000000' || n)::uuid, current_setting('scale.agency')::uuid, current_setting('scale.sofia')::uuid, 'Area ' || n
FROM generate_series(1, 8) n;

-- 2,000 properties: mostly apartments, a few of every other type
INSERT INTO properties (agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, settlement_id, area_id)
SELECT current_setting('scale.agency')::uuid, 0, t.type,
       CASE WHEN t.type = 'apartment' THEN 1 + (g % 4) END,
       CASE WHEN t.type = 'plot' THEN NULL WHEN g % 11 = 0 THEN NULL ELSE 30 + (g * 7) % 120 END,
       CASE WHEN t.type IN ('plot', 'house') THEN 300 + (g * 13) % 1500 END,
       CASE WHEN t.type IN ('house', 'plot') THEN NULL WHEN g % 9 = 0 THEN NULL ELSE 1 + g % 7 END,
       CASE WHEN t.type = 'plot' THEN NULL ELSE 7 END,
       CASE WHEN t.type IN ('plot', 'garage') THEN NULL WHEN g % 7 = 0 THEN NULL ELSE (ARRAY['brick', 'panel', 'epk'])[1 + g % 3] END,
       current_setting('scale.sofia')::uuid,
       CASE WHEN g % 13 = 0 THEN NULL ELSE ('00000000-0000-0000-0000-00000000000' || (1 + g % 8))::uuid END
FROM generate_series(1, 2000) g
CROSS JOIN LATERAL (SELECT (ARRAY['apartment','apartment','apartment','apartment','apartment','apartment','studio','maisonette','house','house_floor','plot','garage'])[1 + g % 12] AS type) t;

-- One open listing each: 70% sale, 30% rent; a tenth reserved
INSERT INTO listings (agency_id, property_id, offer_type, price, status, listed_at)
SELECT p.agency_id, p.id,
       CASE WHEN n % 10 < 7 THEN 'sale' ELSE 'rent' END,
       CASE WHEN n % 10 < 7 THEN 60000 + (n * 997) % 340000 ELSE 300 + (n * 31) % 1200 END,
       CASE WHEN n % 10 = 0 THEN 'reserved' ELSE 'active' END,
       now() - (n % 120) * interval '1 day'
FROM (SELECT p.*, row_number() OVER (ORDER BY p.code) AS n FROM properties p WHERE p.agency_id = current_setting('scale.agency')::uuid) p;

-- 2,000 buyer (70%) and tenant (30%) deals, active or nurture
INSERT INTO opportunities (id, agency_id, title, type, status, stage_id, assigned_to)
SELECT gen_random_uuid(), current_setting('scale.agency')::uuid, 'Deal ' || g,
       CASE WHEN g % 10 < 7 THEN 'buyer' ELSE 'tenant' END,
       CASE WHEN g % 8 = 0 THEN 'nurture' ELSE 'active' END,
       current_setting('scale.stage')::uuid, current_setting('scale.user')::uuid
FROM generate_series(1, 2000) g;

-- Their requirements: budget, rooms, one or two areas; budget, location and type are must-haves
-- on most, m² and floor on some (written as the table owner, like the pgTAP fixtures)
INSERT INTO requirements (agency_id, opportunity_id, budget_min, budget_max, property_types, rooms_min, rooms_max,
                          area_m2_min, area_m2_max, floor_min, not_top_floor, construction,
                          type_must, budget_must, location_must, rooms_must, area_m2_must, floor_must, location_keys)
SELECT o.agency_id, o.id,
       CASE WHEN o.type = 'buyer' THEN 80000 + (n * 1009) % 150000 ELSE 300 + (n * 17) % 400 END,
       CASE WHEN o.type = 'buyer' THEN 180000 + (n * 1009) % 200000 ELSE 700 + (n * 17) % 500 END,
       ARRAY['apartment', 'studio'],
       1 + n % 3, 3 + n % 2,
       CASE WHEN n % 3 = 0 THEN 40 END, CASE WHEN n % 3 = 0 THEN 110 END,
       CASE WHEN n % 4 = 0 THEN 2 END, n % 5 = 0,
       CASE WHEN n % 2 = 0 THEN ARRAY['brick', 'epk'] ELSE '{}' END,
       true, n % 10 <> 0, n % 10 <> 1, n % 3 = 1, n % 3 = 0, n % 4 = 0,
       (SELECT array_agg(k ORDER BY k) FROM (VALUES
          (current_setting('scale.sofia') || ':00000000-0000-0000-0000-00000000000' || (1 + n % 8)),
          (current_setting('scale.sofia') || ':00000000-0000-0000-0000-00000000000' || (1 + (n + 3) % 8))
        ) v(k))
FROM (SELECT o.*, row_number() OVER (ORDER BY o.title) AS n FROM opportunities o WHERE o.agency_id = current_setting('scale.agency')::uuid) o;

-- 5,000 inquiries: 40% new, a third unassigned, spread over 90 days
INSERT INTO inquiries (agency_id, assigned_to, status, caller_name, caller_phone, received_at, raw_payload)
SELECT current_setting('scale.agency')::uuid,
       CASE WHEN g % 3 = 0 THEN NULL ELSE current_setting('scale.user')::uuid END,
       CASE WHEN g % 10 < 4 THEN 'new' WHEN g % 10 < 6 THEN 'contacted' WHEN g % 10 < 8 THEN 'converted' ELSE 'dismissed' END,
       'Caller ' || g, '+3598881' || lpad(g::text, 5, '0'),
       now() - (g % 90) * interval '1 day' - (g % 24) * interval '1 hour', '{}'::jsonb
FROM generate_series(1, 5000) g;

-- Tasks and touches per deal (n = its row number): a fifth has no task (no next action), a fifth
-- an overdue one, a fifth one due today (Sofia, later today), the rest a future one. A third has
-- a completed task and a quarter a note, at different ages, so last touch varies.
-- The tasks trigger sets next_action_at on each insert.
INSERT INTO tasks (agency_id, opportunity_id, assigned_to, title, task_type, due_at, status)
SELECT o.agency_id, o.id, o.assigned_to, 'Task ' || o.n, 'call',
       CASE o.n % 5 WHEN 1 THEN now() - interval '2 days'
                    WHEN 2 THEN least((date_trunc('day', now() AT TIME ZONE 'Europe/Sofia') + interval '1 day' - interval '1 second') AT TIME ZONE 'Europe/Sofia', now() + interval '2 hours')
                    ELSE now() + (1 + o.n % 9) * interval '1 day' END,
       'pending'
FROM (SELECT o.*, row_number() OVER (ORDER BY o.title) AS n FROM opportunities o WHERE o.agency_id = current_setting('scale.agency')::uuid) o
WHERE o.n % 5 <> 0;
INSERT INTO tasks (agency_id, opportunity_id, assigned_to, title, task_type, due_at, status, completed_at)
SELECT o.agency_id, o.id, o.assigned_to, 'Done ' || o.n, 'call', now() - (o.n % 40) * interval '1 day', 'completed',
       now() - (o.n % 40) * interval '1 day'
FROM (SELECT o.*, row_number() OVER (ORDER BY o.title) AS n FROM opportunities o WHERE o.agency_id = current_setting('scale.agency')::uuid) o
WHERE o.n % 3 = 0;
INSERT INTO notes (agency_id, opportunity_id, created_by, content, created_at)
SELECT o.agency_id, o.id, o.assigned_to, 'Note ' || o.n, now() - (o.n % 25) * interval '1 day'
FROM (SELECT o.*, row_number() OVER (ORDER BY o.title) AS n FROM opportunities o WHERE o.agency_id = current_setting('scale.agency')::uuid) o
WHERE o.n % 4 = 0;
-- Hot and seller deals so the threshold lists have rows
UPDATE opportunities SET temperature = 'hot' WHERE agency_id = current_setting('scale.agency')::uuid AND title ~ '[05]$';
UPDATE opportunities SET type = 'seller' WHERE agency_id = current_setting('scale.agency')::uuid AND title ~ '[27]$' AND NOT EXISTS (SELECT 1 FROM requirements r WHERE r.opportunity_id = opportunities.id);

ANALYZE properties; ANALYZE listings; ANALYZE opportunities; ANALYZE requirements; ANALYZE opportunity_properties;
ANALYZE inquiries; ANALYZE tasks; ANALYZE notes;

-- A contact with a phone for each deal, as its primary contact (the caller lookup's index).
INSERT INTO contacts (agency_id, type, first_name, last_name, display_name)
SELECT current_setting('scale.agency')::uuid, 'person', 'Caller', g::text, 'Caller ' || g
FROM generate_series(1, 2000) g;
INSERT INTO contact_methods (agency_id, contact_id, type, value, is_primary)
SELECT c.agency_id, c.id, 'phone', '+3598877' || lpad(c.last_name, 5, '0'), true
FROM contacts c WHERE c.agency_id = current_setting('scale.agency')::uuid;
UPDATE opportunities o SET primary_contact_id = c.id
FROM (SELECT o2.id, row_number() OVER (ORDER BY o2.title) AS n FROM opportunities o2
      WHERE o2.agency_id = current_setting('scale.agency')::uuid) r, contacts c
WHERE o.id = r.id AND c.agency_id = o.agency_id AND c.last_name = r.n::text;
ANALYZE contacts; ANALYZE contact_methods; ANALYZE opportunities;

CREATE TEMP TABLE scale_timing (fn TEXT, ms NUMERIC, n INT);
GRANT ALL ON scale_timing TO authenticated;

-- Timings, as the scratch manager (RLS on)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('scale.user'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_agency UUID := current_setting('scale.agency')::uuid;
  v_user UUID := current_setting('scale.user')::uuid;
  v_day0 TIMESTAMPTZ := (date_trunc('day', now() AT TIME ZONE 'Europe/Sofia')) AT TIME ZONE 'Europe/Sofia';
  v_start TIMESTAMPTZ; v_n INT; v_total INT; i INT; v_contact UUID; v_deal UUID;
BEGIN
  FOR i IN 1..20 LOOP
    -- Exceptions (getExceptionDataAction): rules, snoozes, then the sections at the default rules.
    v_start := clock_timestamp(); v_total := 0;
    PERFORM * FROM exception_rules WHERE agency_id = v_agency;
    PERFORM * FROM exception_snoozes WHERE agency_id = v_agency AND ended_at IS NULL AND snoozed_until > now();
    SELECT count(*) INTO v_n FROM (SELECT id, caller_name, subject, received_at, source_description FROM inquiries
      WHERE agency_id = v_agency AND status = 'new' AND assigned_to IS NULL AND received_at < now() - interval '15 minutes'
      ORDER BY received_at) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT id, title, due_at, assigned_to FROM tasks
      WHERE agency_id = v_agency AND status = 'pending' AND due_at < now() AND assigned_to IS NOT NULL ORDER BY due_at) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT o.id, o.title, o.updated_at, o.created_at, o.assigned_to, s.name FROM opportunities o
      JOIN stages s ON s.id = o.stage_id WHERE o.agency_id = v_agency AND o.status = 'active' AND o.next_action_at IS NULL) q;
    v_total := v_total + v_n;
    PERFORM assigned_to FROM opportunities WHERE agency_id = v_agency AND status = 'active' AND assigned_to IS NOT NULL;
    PERFORM assigned_to FROM tasks WHERE agency_id = v_agency AND status = 'pending' AND assigned_to IS NOT NULL;
    PERFORM user_id FROM agency_memberships WHERE agency_id = v_agency AND status = 'deactivated';
    INSERT INTO scale_timing VALUES ('Exceptions: all queries', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_total);

    -- Inquiries: the desk figures' rows (the last 30 agency days or still new, imports left out).
    v_start := clock_timestamp();
    SELECT count(*) INTO v_n FROM (SELECT id, status, received_at, contacted_at, caller_name, caller_phone, source_id FROM inquiries
      WHERE agency_id = v_agency AND import_job_id IS NULL AND (received_at >= v_day0 - interval '29 days' OR status = 'new')
      ORDER BY received_at DESC, id) q;
    INSERT INTO scale_timing VALUES ('Inquiries: desk figures', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);

    -- A known caller selected: the lookup, their deals, the top 3 matches for up to two deals.
    v_start := clock_timestamp(); v_total := 0;
    SELECT cm.contact_id INTO v_contact FROM contact_methods cm JOIN contacts c ON c.id = cm.contact_id
      WHERE cm.agency_id = v_agency AND c.status = 'active' AND cm.type = 'phone'
        AND cm.value = '+3598877' || lpad((1 + (i * 97) % 2000)::text, 5, '0')
      LIMIT 20;
    FOR v_deal IN SELECT o.id FROM opportunities o JOIN requirements r ON r.opportunity_id = o.id
                  WHERE o.agency_id = v_agency AND o.status IN ('active', 'nurture') AND o.type IN ('buyer', 'tenant')
                    AND o.primary_contact_id = v_contact ORDER BY o.created_at DESC LIMIT 2 LOOP
      SELECT count(*) INTO v_n FROM match_properties(v_deal, false, 3, 0);
      v_total := v_total + v_n;
    END LOOP;
    INSERT INTO scale_timing VALUES ('Inquiries: known caller matches', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_total);

    -- Today (Mine): the week's due dates, Overdue and Due today, At risk, the rules.
    v_start := clock_timestamp(); v_total := 0;
    PERFORM due_at FROM tasks WHERE agency_id = v_agency AND status = 'pending' AND assigned_to = v_user
      AND due_at >= v_day0 AND due_at < v_day0 + interval '7 days';
    SELECT count(*) INTO v_n FROM (SELECT t.id, o.title FROM tasks t LEFT JOIN opportunities o ON o.id = t.opportunity_id
      WHERE t.agency_id = v_agency AND t.status = 'pending' AND t.assigned_to = v_user AND t.due_at < v_day0 + interval '1 day'
      ORDER BY t.due_at) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT o.id FROM opportunities o JOIN stages s ON s.id = o.stage_id
      WHERE o.agency_id = v_agency AND o.status = 'active' AND o.next_action_at IS NULL AND o.assigned_to = v_user
      ORDER BY o.updated_at) q;
    v_total := v_total + v_n;
    PERFORM * FROM exception_rules WHERE agency_id = v_agency;
    INSERT INTO scale_timing VALUES ('Today: week, tasks, at risk, rules', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_total);
  END LOOP;
END $$;

SELECT fn, count(*) AS runs,
       round(min(ms), 1) AS min_ms,
       round((percentile_cont(0.5) WITHIN GROUP (ORDER BY ms))::numeric, 1) AS median_ms,
       round((percentile_cont(0.95) WITHIN GROUP (ORDER BY ms))::numeric, 1) AS p95_ms,
       round(max(ms), 1) AS max_ms,
       max(n) AS rows
FROM scale_timing GROUP BY fn ORDER BY fn;

ROLLBACK;
