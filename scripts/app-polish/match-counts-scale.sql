-- Speed check for the Купувачи column (spec app-polish rule 7, FR-PRP-14; review of Phases 1–3).
-- Builds the scale data of scripts/smart-lists/scale.sql (2,000 properties with an open listing,
-- 2,000 buyer/tenant deals with requirements) and times match_counts for pages of 50 properties
-- as the scratch broker (RLS on), next to the same count made with match_evaluate on every pair
-- (no pre-filter), which is what the first version did. Rolled back.
--
-- LOCAL STACK ONLY.
--   docker exec -i supabase_db_retail_broker_crm_application psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/app-polish/match-counts-scale.sql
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
VALUES (current_setting('scale.agency')::uuid, current_setting('scale.user')::uuid, 'broker', 'active');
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

CREATE TEMP TABLE mc_timing (fn TEXT, ms NUMERIC, n BIGINT);
GRANT ALL ON mc_timing TO authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('scale.user'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_start TIMESTAMPTZ; v_n BIGINT; v_page INT; v_ids UUID[];
BEGIN
  FOR v_page IN 0..9 LOOP
    v_ids := ARRAY(SELECT p.id FROM properties p JOIN listings l ON l.property_id = p.id AND l.status = 'active'
                   WHERE p.agency_id = current_agency_id() ORDER BY p.code DESC LIMIT 50 OFFSET v_page * 50);
    v_start := clock_timestamp();
    SELECT sum(buyers) INTO v_n FROM match_counts(v_ids);
    INSERT INTO mc_timing VALUES ('match_counts, page of 50', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    IF v_page < 3 THEN
      v_start := clock_timestamp();
      SELECT count(*) INTO v_n
      FROM properties p
      JOIN listings l ON l.property_id = p.id AND l.agency_id = p.agency_id AND l.status IN ('active', 'reserved')
      JOIN opportunities o ON o.agency_id = p.agency_id AND o.status IN ('active', 'nurture')
       AND o.type = CASE l.offer_type WHEN 'sale' THEN 'buyer' ELSE 'tenant' END
      JOIN requirements r ON r.opportunity_id = o.id AND r.agency_id = o.agency_id
      LEFT JOIN opportunity_properties op ON op.opportunity_id = o.id AND op.property_id = p.id AND op.agency_id = p.agency_id
      WHERE p.id = ANY (v_ids) AND p.agency_id = current_agency_id() AND p.status = 'active' AND op.id IS NULL
        AND (match_evaluate(r, p, l)->>'listed')::BOOLEAN;
      INSERT INTO mc_timing VALUES ('reference: match_evaluate on every pair, page of 50', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    END IF;
  END LOOP;
END $$;

SELECT fn, count(*) AS runs, round(min(ms)) AS min_ms,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ms)::numeric) AS median_ms,
       round(max(ms)) AS max_ms, min(n) AS min_buyers, max(n) AS max_buyers
FROM mc_timing GROUP BY fn ORDER BY fn;

ROLLBACK;
