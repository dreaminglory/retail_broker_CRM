-- Speed check for the property-deals screens (spec property-deals, FR-LST-08; plan Task 17).
-- Builds the volume of scripts/work-views/scale.sql in a scratch agency (2,000 properties with an
-- open listing each, 2,000 buyer/tenant deals with requirements, 5,000 inquiries, tasks), then,
-- through the module's own RPCs as that agency's manager (the write guards refuse anything else):
--   * a viewing on every deal, of a property whose listing fits it: a third done (the link
--     viewed), a third scheduled and past (feedback due), a third ahead;
--   * a pending offer on half the deals; an accepted one on a tenth, with a deposit paid 10 days
--     ago (half with a preliminary contract);
--   * a mandate on half the listings, exclusive on every other one, expiring 0–60 days out;
--   * one busy property: 40 more deals with a viewing and a pending offer on it.
-- Then it times, as the manager (RLS on), 20 runs each, and prints min / median / p95 / max in ms:
--   * Deal page: the deal's viewings (with attendees) and offers (with the listing).
--   * Property page (the busy one): its viewings, offers with their deals, mandates.
--   * Exceptions: every section's query at the default rules, the two new ones included.
--   * /lists: the counts of the 11 built-in lists, and a page of each new list.
--   * The "На оглед" chip: the layout's viewings around now (every dashboard page).
-- Times are the database's only; PostgREST and the page add their own. Everything runs in one
-- transaction that is rolled back.
--
-- LOCAL STACK ONLY. It refuses to run unless the seeded agency 11111111-1111-… exists.
--   docker exec -i supabase_db_retail_broker_crm_application psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/property-deals/scale.sql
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

INSERT INTO auth.users (id, email) VALUES (current_setting('scale.user')::uuid, 'pd-scale@example.com');
INSERT INTO agencies (id, name, slug) VALUES (current_setting('scale.agency')::uuid, 'PD Scale', 'pd-scale-agency');
INSERT INTO agency_memberships (agency_id, user_id, role, status)
VALUES (current_setting('scale.agency')::uuid, current_setting('scale.user')::uuid, 'manager', 'active');
SELECT seed_agency_defaults(current_setting('scale.agency')::uuid);
SELECT set_config('scale.stage', (SELECT id FROM stages WHERE agency_id = current_setting('scale.agency')::uuid ORDER BY sort_order LIMIT 1)::text, true);

-- The work-views volume (scripts/work-views/scale.sql), unchanged.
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

-- 40 more buyer deals for the busy property
INSERT INTO opportunities (id, agency_id, title, type, status, stage_id, assigned_to)
SELECT gen_random_uuid(), current_setting('scale.agency')::uuid, 'Busy ' || g, 'buyer', 'active',
       current_setting('scale.stage')::uuid, current_setting('scale.user')::uuid
FROM generate_series(1, 40) g;

ANALYZE properties; ANALYZE listings; ANALYZE opportunities; ANALYZE requirements; ANALYZE opportunity_properties;
ANALYZE inquiries; ANALYZE tasks; ANALYZE notes;

CREATE TEMP TABLE scale_timing (fn TEXT, ms NUMERIC, n INT);
GRANT ALL ON scale_timing TO authenticated;
-- Each deal with a property whose open listing fits it: buyer ↔ sale, tenant ↔ rent, by rank.
CREATE TEMP TABLE scale_pairs AS
WITH d AS (
  SELECT o.id, o.type, row_number() OVER (PARTITION BY o.type ORDER BY o.title) AS k
  FROM opportunities o WHERE o.agency_id = current_setting('scale.agency')::uuid AND o.title LIKE 'Deal %'
), p AS (
  SELECT l.property_id, l.id AS listing_id, l.offer_type, l.price,
         row_number() OVER (PARTITION BY l.offer_type ORDER BY l.property_id) AS k
  FROM listings l WHERE l.agency_id = current_setting('scale.agency')::uuid
)
SELECT d.id AS deal_id, p.property_id, p.listing_id, p.offer_type, p.price,
       row_number() OVER (ORDER BY d.id) AS n
FROM d JOIN p ON p.k = d.k AND p.offer_type = CASE d.type WHEN 'buyer' THEN 'sale' ELSE 'rent' END;
GRANT ALL ON scale_pairs TO authenticated;

-- Everything below as the scratch manager (RLS on, auth.uid() set), through the RPCs.
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('scale.user'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_user UUID := current_setting('scale.user')::uuid;
  v_busy UUID;
  r RECORD; v_viewing UUID; v_offer UUID;
BEGIN
  FOR r IN SELECT * FROM scale_pairs LOOP
    v_viewing := schedule_viewing(
      r.deal_id, r.property_id,
      CASE r.n % 3 WHEN 0 THEN now() - (1 + r.n % 20) * interval '1 day'
                   WHEN 1 THEN now() - (1 + r.n % 20) * interval '1 day'
                   ELSE now() + (1 + r.n % 20) * interval '1 day' END,
      45, v_user, '[]'::jsonb, 'Viewing ' || r.n);
    IF r.n % 3 = 0 THEN
      PERFORM complete_viewing(v_viewing, 'done', (ARRAY['high', 'medium', 'low'])[1 + r.n % 3], 'Feedback ' || r.n);
    END IF;
    IF r.n % 2 = 0 THEN
      v_offer := make_offer(r.deal_id, r.property_id, round(r.price * 0.95), NULL, NULL, NULL);
      IF r.n % 10 = 0 THEN
        PERFORM decide_offer(v_offer, 'accepted');
        IF r.offer_type = 'sale' THEN
          PERFORM record_deposit(v_offer, 5000, current_date - 10, CASE WHEN r.n % 20 = 0 THEN current_date - 3 END);
        END IF;
      END IF;
    END IF;
  END LOOP;

  -- A mandate on half the listings; every other one exclusive, expiring 0–60 days out.
  FOR r IN SELECT l.id, row_number() OVER (ORDER BY l.id) AS n FROM listings l
           WHERE l.agency_id = current_setting('scale.agency')::uuid AND l.status IN ('active', 'reserved') LOOP
    CONTINUE WHEN r.n % 2 = 1;
    PERFORM save_mandate(r.id, NULL, false,
      CASE WHEN r.n % 4 = 0 THEN 'exclusive' ELSE 'non_exclusive' END,
      current_date - 30, CASE WHEN r.n % 4 = 0 THEN current_date + (r.n % 61)::int END, NULL, NULL, 'Renew contract');
  END LOOP;

  -- The busy property: a sale listing's property with 40 more deals viewing it and offering.
  SELECT property_id INTO v_busy FROM scale_pairs WHERE offer_type = 'sale' ORDER BY n LIMIT 1;
  PERFORM set_config('scale.busy', v_busy::text, true);
  FOR r IN SELECT o.id, row_number() OVER (ORDER BY o.title) AS n FROM opportunities o
           WHERE o.agency_id = current_setting('scale.agency')::uuid AND o.title LIKE 'Busy %' LOOP
    PERFORM schedule_viewing(r.id, v_busy, now() + r.n * interval '1 hour', 45, v_user, NULL, 'Busy viewing ' || r.n);
    PERFORM make_offer(r.id, v_busy, 150000 + r.n * 1000, NULL, NULL, NULL);
  END LOOP;
END $$;

RESET ROLE;
ANALYZE viewings; ANALYZE viewing_attendees; ANALYZE offers; ANALYZE mandates; ANALYZE tasks; ANALYZE opportunity_properties;
SELECT (SELECT count(*) FROM viewings WHERE agency_id = current_setting('scale.agency')::uuid) AS viewings,
       (SELECT count(*) FROM offers WHERE agency_id = current_setting('scale.agency')::uuid) AS offers,
       (SELECT count(*) FROM offers WHERE agency_id = current_setting('scale.agency')::uuid AND deposit_amount IS NOT NULL) AS deposits,
       (SELECT count(*) FROM mandates WHERE agency_id = current_setting('scale.agency')::uuid) AS mandates;

-- The 11 built-in lists as a manager sees them (src/domain/smart-lists/built-in.ts, Mine scope).
CREATE TEMP TABLE scale_lists (key TEXT, entity TEXT, filter JSONB);
GRANT ALL ON scale_lists TO authenticated;
INSERT INTO scale_lists VALUES
  ('no-next-action', 'opportunity', '{"status":["active"],"next_action":"none","assigned_to":"me","sort":"last_touch_asc"}'),
  ('overdue', 'opportunity', '{"status":["active"],"next_action":"overdue","assigned_to":"me","sort":"next_action_asc"}'),
  ('due-today', 'opportunity', '{"status":["active"],"next_action":"today","assigned_to":"me","sort":"next_action_asc"}'),
  ('hot-no-touch', 'opportunity', '{"status":["active"],"temperature":["hot"],"no_touch_days":3,"assigned_to":"me","sort":"last_touch_asc"}'),
  ('sellers-need-update', 'opportunity', '{"status":["active"],"type":["seller","landlord"],"no_touch_days":14,"assigned_to":"me","sort":"last_touch_asc"}'),
  ('new-matches', 'opportunity', '{"status":["active","nurture"],"type":["buyer","tenant"],"has_new_matches":true,"assigned_to":"me","sort":"last_touch_asc"}'),
  ('viewings-feedback', 'opportunity', '{"status":["active"],"viewing_feedback_due":true,"assigned_to":"me","sort":"viewing_due_asc"}'),
  ('offers-pending', 'opportunity', '{"status":["active"],"offer_pending":true,"assigned_to":"me","sort":"offer_pending_asc"}'),
  ('unassigned-deals', 'opportunity', '{"status":["active"],"assigned_to":"unassigned","sort":"created_desc"}'),
  ('new-inquiries', 'inquiry', '{"status":["new"],"assigned_to":"me","sort":"received_asc"}'),
  ('unassigned-inquiries', 'inquiry', '{"status":["new"],"assigned_to":"unassigned","sort":"received_asc"}');

SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('scale.user'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_agency UUID := current_setting('scale.agency')::uuid;
  v_user UUID := current_setting('scale.user')::uuid;
  v_busy UUID := current_setting('scale.busy')::uuid;
  v_today DATE := (now() AT TIME ZONE 'Europe/Sofia')::date;
  v_start TIMESTAMPTZ; v_n INT; v_total INT; i INT; v_deal UUID;
BEGIN
  FOR i IN 1..20 LOOP
    -- Deal page: a deal with a viewing and an offer (listForDeal for each).
    SELECT deal_id INTO v_deal FROM scale_pairs WHERE n % 10 = 0 ORDER BY n OFFSET i LIMIT 1; -- a viewing and an accepted offer
    v_start := clock_timestamp(); v_total := 0;
    SELECT count(*) INTO v_n FROM (SELECT v.*, (SELECT json_agg(json_build_object('id', a.id, 'contact', c.display_name))
        FROM viewing_attendees a LEFT JOIN contacts c ON c.id = a.contact_id WHERE a.viewing_id = v.id) AS attendees
      FROM viewings v WHERE v.agency_id = v_agency AND v.opportunity_id = v_deal ORDER BY v.scheduled_at DESC) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT f.*, l.offer_type, l.price FROM offers f JOIN listings l ON l.id = f.listing_id
      WHERE f.agency_id = v_agency AND f.opportunity_id = v_deal ORDER BY f.created_at DESC) q;
    v_total := v_total + v_n;
    INSERT INTO scale_timing VALUES ('Deal page: viewings and offers', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_total);

    -- Property page (the busy property): viewings with attendees, offers with deals, mandates.
    v_start := clock_timestamp(); v_total := 0;
    SELECT count(*) INTO v_n FROM (SELECT v.*, (SELECT json_agg(json_build_object('id', a.id, 'contact', c.display_name))
        FROM viewing_attendees a LEFT JOIN contacts c ON c.id = a.contact_id WHERE a.viewing_id = v.id) AS attendees
      FROM viewings v WHERE v.agency_id = v_agency AND v.property_id = v_busy ORDER BY v.scheduled_at DESC) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT f.*, l.offer_type, l.price, o.title FROM offers f JOIN listings l ON l.id = f.listing_id
      JOIN opportunities o ON o.id = f.opportunity_id WHERE f.agency_id = v_agency AND f.property_id = v_busy ORDER BY f.created_at DESC) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT m.*, l.offer_type, l.status, c.display_name FROM mandates m JOIN listings l ON l.id = m.listing_id
      LEFT JOIN contacts c ON c.id = m.signed_with WHERE m.agency_id = v_agency AND m.property_id = v_busy
      ORDER BY m.starts_on DESC, m.created_at DESC) q;
    v_total := v_total + v_n;
    INSERT INTO scale_timing VALUES ('Property page (busy): viewings, offers, mandates', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_total);

    -- Exceptions: the two new sections alone, then every section (work-views' queries + these).
    v_start := clock_timestamp(); v_total := 0;
    SELECT count(*) INTO v_n FROM (SELECT m.id, m.property_id, m.expires_on, p.code, p.assigned_to FROM mandates m
      JOIN properties p ON p.id = m.property_id WHERE m.agency_id = v_agency AND m.kind = 'exclusive' AND m.ended_on IS NULL
        AND m.expires_on <= v_today + 14 ORDER BY m.expires_on) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT f.id, f.opportunity_id, f.deposit_amount, f.deposit_paid_on, o.title, o.assigned_to FROM offers f
      JOIN opportunities o ON o.id = f.opportunity_id WHERE f.agency_id = v_agency AND f.deposit_amount IS NOT NULL
        AND f.preliminary_contract_on IS NULL AND f.deposit_paid_on <= v_today - 7 AND o.status = 'active' ORDER BY f.deposit_paid_on) q;
    v_total := v_total + v_n;
    INSERT INTO scale_timing VALUES ('Exceptions: the two new sections', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_total);
    PERFORM * FROM exception_rules WHERE agency_id = v_agency;
    PERFORM * FROM exception_snoozes WHERE agency_id = v_agency AND ended_at IS NULL AND snoozed_until > now();
    SELECT count(*) INTO v_n FROM (SELECT id FROM inquiries WHERE agency_id = v_agency AND status = 'new' AND assigned_to IS NULL
      AND received_at < now() - interval '15 minutes' ORDER BY received_at) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT id FROM tasks WHERE agency_id = v_agency AND status = 'pending' AND due_at < now()
      AND assigned_to IS NOT NULL ORDER BY due_at) q;
    v_total := v_total + v_n;
    SELECT count(*) INTO v_n FROM (SELECT o.id, s.name FROM opportunities o JOIN stages s ON s.id = o.stage_id
      WHERE o.agency_id = v_agency AND o.status = 'active' AND o.next_action_at IS NULL) q;
    v_total := v_total + v_n;
    PERFORM assigned_to FROM opportunities WHERE agency_id = v_agency AND status = 'active' AND assigned_to IS NOT NULL;
    PERFORM assigned_to FROM tasks WHERE agency_id = v_agency AND status = 'pending' AND assigned_to IS NOT NULL;
    PERFORM user_id FROM agency_memberships WHERE agency_id = v_agency AND status = 'deactivated';
    INSERT INTO scale_timing VALUES ('Exceptions: all sections', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_total);

    -- /lists: the overview's counts, then a page of each new list.
    v_start := clock_timestamp();
    SELECT count(*) INTO v_n FROM smart_list_counts((SELECT jsonb_agg(to_jsonb(l)) FROM scale_lists l));
    INSERT INTO scale_timing VALUES ('/lists overview: counts of 11 lists', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    -- new-matches is AD-062's accepted exception; apart from it, and the two new lists alone.
    v_start := clock_timestamp();
    SELECT count(*) INTO v_n FROM smart_list_counts((SELECT jsonb_agg(to_jsonb(l)) FROM scale_lists l WHERE key <> 'new-matches'));
    INSERT INTO scale_timing VALUES ('/lists overview: counts of 10, no new-matches', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp();
    SELECT count(*) INTO v_n FROM smart_list_counts((SELECT jsonb_agg(to_jsonb(l)) FROM scale_lists l WHERE key IN ('viewings-feedback', 'offers-pending')));
    INSERT INTO scale_timing VALUES ('/lists overview: counts of the 2 new lists', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp();
    SELECT count(*) INTO v_n FROM smart_list_opportunities((SELECT filter FROM scale_lists WHERE key = 'viewings-feedback'), 20, 0, NULL);
    INSERT INTO scale_timing VALUES ('/lists page: viewings without feedback', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp();
    SELECT count(*) INTO v_n FROM smart_list_opportunities((SELECT filter FROM scale_lists WHERE key = 'offers-pending'), 20, 0, NULL);
    INSERT INTO scale_timing VALUES ('/lists page: offers waiting', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);

    -- The "На оглед" chip: the layout's viewings around now, on every dashboard page.
    v_start := clock_timestamp();
    SELECT count(*) INTO v_n FROM (SELECT scheduled_at, duration_minutes, status FROM viewings
      WHERE agency_id = v_agency AND assigned_to = v_user AND status = 'scheduled'
        AND scheduled_at > now() - interval '240 minutes' AND scheduled_at < now() + interval '24 hours' ORDER BY scheduled_at) q;
    INSERT INTO scale_timing VALUES ('Layout: "На оглед" chip', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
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
