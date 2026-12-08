-- Scale check for app-polish (Task 19, AC-14; FR-LST-08: a list page under 300 ms at p95).
-- The data of scripts/app-polish/match-counts-scale.sql (2,000 properties with a listing, 2,000
-- buyer/tenant deals with requirements, 5,000 inquiries, tasks and notes), plus 3,000 contacts
-- (2,000 as the deals' primary contacts, 600 property owners) and 500 unread notifications. Then,
-- 20 runs each, as the scratch manager (RLS on): /contacts page and count per tab and the tab
-- counts; /properties page (with open listings and owners) and count per tab and the tab counts;
-- match_counts for 25 and 50 ids; the bell count and list; and a 500-deal owner change with the
-- notify_assignment trigger on. Rolled back.
--
-- LOCAL STACK ONLY.
--   docker exec -i supabase_db_retail_broker_crm_application psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/app-polish/scale.sql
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

INSERT INTO auth.users (id, email) VALUES (current_setting('scale.user')::uuid, 'scale@example.com');
INSERT INTO agencies (id, name, slug) VALUES (current_setting('scale.agency')::uuid, 'Scale', 'scale-agency');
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


-- Two brokers to hand deals to, and an actor for the bell rows.
SELECT set_config('scale.broker_a', gen_random_uuid()::text, true);
SELECT set_config('scale.broker_b', gen_random_uuid()::text, true);
INSERT INTO auth.users (id, email) VALUES
  (current_setting('scale.broker_a')::uuid, 'scale-a@example.com'),
  (current_setting('scale.broker_b')::uuid, 'scale-b@example.com');
INSERT INTO agency_memberships (agency_id, user_id, role, status) VALUES
  (current_setting('scale.agency')::uuid, current_setting('scale.broker_a')::uuid, 'broker', 'active'),
  (current_setting('scale.agency')::uuid, current_setting('scale.broker_b')::uuid, 'broker', 'active');

-- 3,000 contacts: the first 2,000 are the deals' primary contacts, 600 own a property.
INSERT INTO contacts (agency_id, type, first_name, display_name)
SELECT current_setting('scale.agency')::uuid, 'person', 'Contact ' || g, 'Contact ' || lpad(g::text, 4, '0')
FROM generate_series(1, 3000) g;
UPDATE opportunities o SET primary_contact_id = c.id
FROM (SELECT id, row_number() OVER (ORDER BY display_name) AS n FROM contacts WHERE agency_id = current_setting('scale.agency')::uuid) c,
     (SELECT id, row_number() OVER (ORDER BY title) AS n FROM opportunities WHERE agency_id = current_setting('scale.agency')::uuid) d
WHERE o.id = d.id AND c.n = d.n;
INSERT INTO property_parties (agency_id, property_id, contact_id, role)
SELECT current_setting('scale.agency')::uuid, p.id, c.id, 'owner'
FROM (SELECT id, row_number() OVER (ORDER BY code) AS n FROM properties WHERE agency_id = current_setting('scale.agency')::uuid) p
JOIN (SELECT id, row_number() OVER (ORDER BY display_name) AS n FROM contacts WHERE agency_id = current_setting('scale.agency')::uuid) c
  ON c.n = 2000 + p.n
WHERE p.n <= 600;

-- 500 unread bell rows for the scratch manager.
INSERT INTO notifications (agency_id, user_id, kind, entity_type, entity_id, actor_id, created_at)
SELECT current_setting('scale.agency')::uuid, current_setting('scale.user')::uuid, 'deal_assigned', 'opportunity', o.id,
       current_setting('scale.broker_a')::uuid, now() - (o.n * interval '7 minutes')
FROM (SELECT id, row_number() OVER (ORDER BY title) AS n FROM opportunities WHERE agency_id = current_setting('scale.agency')::uuid) o
WHERE o.n <= 500;

ANALYZE properties; ANALYZE listings; ANALYZE opportunities; ANALYZE requirements; ANALYZE opportunity_properties;
ANALYZE inquiries; ANALYZE tasks; ANALYZE notes; ANALYZE contacts; ANALYZE property_parties; ANALYZE notifications;

CREATE TEMP TABLE scale_timing (what TEXT, ms NUMERIC);
GRANT ALL ON scale_timing TO authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('scale.user'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_start TIMESTAMPTZ; v_run INT; v_tab TEXT; v_ids UUID[]; v_deals UUID[]; v_to UUID; v_n BIGINT;
  v_agency UUID := current_agency_id();
BEGIN
  v_deals := ARRAY(SELECT id FROM opportunities WHERE agency_id = v_agency ORDER BY title LIMIT 500);
  FOR v_run IN 1..20 LOOP
    -- /contacts: a page of 50 and the total, per tab; then the tab counts.
    FOREACH v_tab IN ARRAY ARRAY['all', 'buyer', 'owner', 'tenant'] LOOP
      v_start := clock_timestamp();
      PERFORM * FROM contact_list_v
      WHERE agency_id = v_agency AND status = 'active' AND (v_tab = 'all' OR roles @> ARRAY[v_tab])
      ORDER BY display_name, id LIMIT 50;
      SELECT count(*) INTO v_n FROM contact_list_v
      WHERE agency_id = v_agency AND status = 'active' AND (v_tab = 'all' OR roles @> ARRAY[v_tab]);
      INSERT INTO scale_timing VALUES ('contacts page + count: ' || v_tab, extract(epoch FROM clock_timestamp() - v_start) * 1000);
    END LOOP;
    v_start := clock_timestamp();
    PERFORM * FROM contact_list_counts();
    INSERT INTO scale_timing VALUES ('contacts tab counts', extract(epoch FROM clock_timestamp() - v_start) * 1000);

    -- /properties: a page of 50 with open listings and current owners, and the total, per tab.
    FOREACH v_tab IN ARRAY ARRAY['active', 'reserved', 'closed', 'archived'] LOOP
      v_start := clock_timestamp();
      PERFORM p.*,
        (SELECT json_agg(l) FROM listings l WHERE l.property_id = p.id AND l.status IN ('active', 'reserved')),
        (SELECT json_agg(c.display_name) FROM property_parties pp JOIN contacts c ON c.id = pp.contact_id
          WHERE pp.property_id = p.id AND pp.role = 'owner' AND pp.ended_at IS NULL)
      FROM property_list_v p WHERE p.agency_id = v_agency AND p.tab = v_tab ORDER BY p.code DESC LIMIT 50;
      SELECT count(*) INTO v_n FROM property_list_v WHERE agency_id = v_agency AND tab = v_tab;
      INSERT INTO scale_timing VALUES ('properties page + count: ' || v_tab, extract(epoch FROM clock_timestamp() - v_start) * 1000);
    END LOOP;
    v_start := clock_timestamp();
    PERFORM * FROM property_list_counts();
    INSERT INTO scale_timing VALUES ('properties tab counts', extract(epoch FROM clock_timestamp() - v_start) * 1000);

    -- The Купувачи column: match_counts for 25 and 50 ids (a page, streamed).
    v_ids := ARRAY(SELECT id FROM properties WHERE agency_id = v_agency ORDER BY code DESC LIMIT 50 OFFSET (v_run % 10) * 50);
    v_start := clock_timestamp();
    PERFORM * FROM match_counts(v_ids[1:25]);
    INSERT INTO scale_timing VALUES ('match_counts 25 ids', extract(epoch FROM clock_timestamp() - v_start) * 1000);
    v_start := clock_timestamp();
    PERFORM * FROM match_counts(v_ids);
    INSERT INTO scale_timing VALUES ('match_counts 50 ids', extract(epoch FROM clock_timestamp() - v_start) * 1000);

    -- The bell: the count on every page load, the list when it opens.
    v_start := clock_timestamp();
    SELECT count(*) INTO v_n FROM notifications WHERE user_id = auth.uid() AND agency_id = v_agency AND read_at IS NULL;
    INSERT INTO scale_timing VALUES ('bell count (500 unread)', extract(epoch FROM clock_timestamp() - v_start) * 1000);
    v_start := clock_timestamp();
    PERFORM * FROM notifications WHERE user_id = auth.uid() AND agency_id = v_agency ORDER BY created_at DESC, id DESC LIMIT 100;
    INSERT INTO scale_timing VALUES ('bell list (100 rows)', extract(epoch FROM clock_timestamp() - v_start) * 1000);

    -- A 500-deal owner change by the manager: the trigger writes 500 bell rows.
    v_to := CASE WHEN v_run % 2 = 1 THEN current_setting('scale.broker_a')::uuid ELSE current_setting('scale.broker_b')::uuid END;
    v_start := clock_timestamp();
    UPDATE opportunities SET assigned_to = v_to WHERE id = ANY (v_deals) AND agency_id = v_agency;
    INSERT INTO scale_timing VALUES ('500-deal owner change (trigger on)', extract(epoch FROM clock_timestamp() - v_start) * 1000);
  END LOOP;
END $$;

RESET ROLE;
SELECT what, count(*) AS runs,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ms)::numeric, 1) AS median_ms,
       round(percentile_cont(0.95) WITHIN GROUP (ORDER BY ms)::numeric, 1) AS p95_ms,
       round(max(ms), 1) AS max_ms
FROM scale_timing GROUP BY what ORDER BY what;
SELECT count(*) AS bell_rows_written_by_trigger FROM notifications
WHERE agency_id = current_setting('scale.agency')::uuid AND kind = 'deal_assigned' AND user_id <> current_setting('scale.user')::uuid;

ROLLBACK;
