-- Speed check for manager-insight (spec AC-14, FR-LST-08; plan Task 19, answers 4 and 5).
-- Builds a scratch agency with a manager and four brokers: 600 properties with an open listing,
-- 2,000 deals over two years (30% won, 15% lost, the rest active across the open stages), an
-- accepted offer with a deposit on half the won deals, 3,000 viewings (2,400 done), 5,000
-- inquiries over two years (80% contacted), 3,000 completed calls and 1,500 pending tasks. Then,
-- as the manager (RLS on), times each report function for this month and for this year, the
-- board's first load (every open stage paged through smart_list_opportunities, 100 a call, plus
-- the terminal columns), and record_exception_snapshot with a day of rows. Prints min / median /
-- p95 / max in ms over 10 runs. Database time only; PostgREST and the page add their own.
-- Everything runs in one transaction that is rolled back.
--
-- LOCAL STACK ONLY. It refuses to run unless the seeded agency 11111111-1111-… exists.
--   docker exec -i supabase_db_retail_broker_crm_application psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/manager-insight/scale.sql
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM agencies WHERE id = '11111111-1111-1111-1111-111111111111') THEN
    RAISE EXCEPTION 'Not the local seeded stack: refusing to add scale data';
  END IF;
END $$;

SELECT set_config('scale.agency', gen_random_uuid()::text, true);
SELECT set_config('scale.sofia', (SELECT id FROM settlements WHERE ekatte = '68134')::text, true);

CREATE TEMP TABLE scale_users ON COMMIT DROP AS
SELECT n, gen_random_uuid() AS id, CASE WHEN n = 0 THEN 'manager' ELSE 'broker' END AS role
FROM generate_series(0, 4) n;
SELECT set_config('scale.user', (SELECT id FROM scale_users WHERE n = 0)::text, true);

INSERT INTO auth.users (id, email) SELECT id, 'mi-scale-' || n || '@example.com' FROM scale_users;
INSERT INTO agencies (id, name, slug) VALUES (current_setting('scale.agency')::uuid, 'MI Scale', 'mi-scale-agency');
INSERT INTO agency_memberships (agency_id, user_id, role, status)
SELECT current_setting('scale.agency')::uuid, id, role, 'active' FROM scale_users;
SELECT seed_agency_defaults(current_setting('scale.agency')::uuid);

CREATE TEMP TABLE scale_stages ON COMMIT DROP AS
SELECT id, sort_order, is_terminal, terminal_type, row_number() OVER (ORDER BY sort_order) AS n
FROM stages WHERE agency_id = current_setting('scale.agency')::uuid;

-- The guard triggers on offers and viewings ask for app paths; this is a fixture.
SET LOCAL session_replication_role = replica;

INSERT INTO properties (agency_id, code, type, rooms, area_m2, settlement_id, assigned_to, status)
SELECT current_setting('scale.agency')::uuid, g, 'apartment', 1 + g % 4, 40 + g % 90, current_setting('scale.sofia')::uuid,
       (SELECT id FROM scale_users WHERE n = 1 + g % 4), 'active'
FROM generate_series(1, 600) g;
INSERT INTO listings (agency_id, property_id, offer_type, price, status, listed_at)
SELECT p.agency_id, p.id, 'sale', 80000 + (p.code * 997) % 300000, 'active', now() - (p.code % 200) * interval '1 day'
FROM properties p WHERE p.agency_id = current_setting('scale.agency')::uuid;

-- 2,000 deals: g % 20 < 6 won, < 9 lost, else active; created over two years, closed after.
INSERT INTO opportunities (agency_id, title, type, status, stage_id, assigned_to, expected_value, created_at, closed_at, lost_reason)
SELECT current_setting('scale.agency')::uuid, 'MI deal ' || g, 'buyer', st.status,
       CASE st.status
         WHEN 'won'  THEN (SELECT id FROM scale_stages WHERE terminal_type = 'won')
         WHEN 'lost' THEN (SELECT id FROM scale_stages WHERE terminal_type = 'lost')
         ELSE (SELECT id FROM scale_stages WHERE NOT is_terminal ORDER BY sort_order OFFSET g % 7 LIMIT 1) END,
       (SELECT id FROM scale_users WHERE n = 1 + g % 4),
       CASE WHEN g % 5 = 0 THEN NULL ELSE 90000 + (g * 1013) % 250000 END,
       now() - (g % 730) * interval '1 day',
       CASE WHEN st.status IN ('won', 'lost') THEN now() - (g % 730) * interval '1 day' + interval '20 days' END,
       CASE WHEN st.status = 'lost' THEN 'price' END
FROM generate_series(1, 2000) g
CROSS JOIN LATERAL (SELECT CASE WHEN g % 20 < 6 THEN 'won' WHEN g % 20 < 9 THEN 'lost' ELSE 'active' END AS status) st;
UPDATE opportunities SET closed_at = least(closed_at, now() - interval '1 hour')
WHERE agency_id = current_setting('scale.agency')::uuid AND closed_at > now();

CREATE TEMP TABLE scale_deals ON COMMIT DROP AS
SELECT d.*, (SELECT p.id FROM properties p WHERE p.agency_id = current_setting('scale.agency')::uuid AND p.code = 1 + d.n % 600) AS property_id
FROM (SELECT o.id, o.status, o.assigned_to, o.created_at, o.closed_at, row_number() OVER (ORDER BY o.title) AS n
        FROM opportunities o WHERE o.agency_id = current_setting('scale.agency')::uuid) d;

INSERT INTO offers (agency_id, opportunity_id, property_id, listing_id, side, amount, status, decided_at, deposit_amount, deposit_paid_on, created_at)
SELECT current_setting('scale.agency')::uuid, d.id, d.property_id,
       (SELECT l.id FROM listings l WHERE l.property_id = d.property_id LIMIT 1),
       'client', 100000 + (d.n * 911) % 200000, 'accepted', d.closed_at - interval '5 days', 5000,
       (d.closed_at - interval '4 days')::date, d.closed_at - interval '6 days'
FROM scale_deals d WHERE d.status = 'won' AND d.n % 2 = 0;

-- 3,000 viewings, each with its viewing task; 80% done.
CREATE TEMP TABLE scale_viewings ON COMMIT DROP AS
SELECT g, gen_random_uuid() AS task_id, d.id AS deal_id, d.property_id, d.assigned_to,
       d.created_at + (g % 15) * interval '1 day' AS at
FROM generate_series(1, 3000) g JOIN scale_deals d ON d.n = 1 + g % 2000;
UPDATE scale_viewings SET at = least(at, now() - interval '1 hour');
INSERT INTO tasks (id, agency_id, opportunity_id, assigned_to, title, task_type, due_at, status, completed_at)
SELECT task_id, current_setting('scale.agency')::uuid, deal_id, assigned_to, 'Viewing ' || g, 'viewing', at,
       CASE WHEN g % 5 = 0 THEN 'pending' ELSE 'completed' END, CASE WHEN g % 5 = 0 THEN NULL ELSE at END
FROM scale_viewings;
INSERT INTO viewings (agency_id, opportunity_id, property_id, task_id, assigned_to, scheduled_at, status, interest, completed_at)
SELECT current_setting('scale.agency')::uuid, deal_id, property_id, task_id, assigned_to, at,
       CASE WHEN g % 5 = 0 THEN 'scheduled' ELSE 'done' END,
       CASE WHEN g % 5 = 0 THEN NULL ELSE (ARRAY['high', 'medium', 'low', 'none'])[1 + g % 4] END,
       CASE WHEN g % 5 = 0 THEN NULL ELSE at END
FROM scale_viewings;

-- 5,000 inquiries over two years, from three sources, 80% contacted within hours.
INSERT INTO inquiries (agency_id, assigned_to, status, caller_name, caller_phone, received_at, contacted_at, source_id, raw_payload)
SELECT current_setting('scale.agency')::uuid, (SELECT id FROM scale_users WHERE n = 1 + g % 4),
       CASE WHEN g % 5 = 0 THEN 'new' ELSE 'contacted' END,
       'Caller ' || g, '+3598882' || lpad(g::text, 5, '0'),
       now() - (g % 730) * interval '1 day' - (g % 24) * interval '1 hour',
       CASE WHEN g % 5 = 0 THEN NULL ELSE now() - (g % 730) * interval '1 day' - (g % 24) * interval '1 hour' + (g % 300) * interval '1 minute' END,
       (SELECT id FROM lead_sources WHERE agency_id = current_setting('scale.agency')::uuid ORDER BY name OFFSET g % 3 LIMIT 1),
       '{}'::jsonb
FROM generate_series(1, 5000) g;

-- 3,000 completed calls over two years; 1,500 pending tasks around today.
INSERT INTO tasks (agency_id, opportunity_id, assigned_to, title, task_type, due_at, status, completed_at)
SELECT current_setting('scale.agency')::uuid, d.id, d.assigned_to, 'Call ' || g, 'call',
       now() - (g % 730) * interval '1 day', 'completed', now() - (g % 730) * interval '1 day'
FROM generate_series(1, 3000) g JOIN scale_deals d ON d.n = 1 + g % 2000;
INSERT INTO tasks (agency_id, opportunity_id, assigned_to, title, task_type, due_at, status)
SELECT current_setting('scale.agency')::uuid, d.id, d.assigned_to, 'Todo ' || g, 'call',
       now() + ((g % 11) - 5) * interval '1 day', 'pending'
FROM generate_series(1, 1500) g JOIN scale_deals d ON d.n = 1 + (g * 7) % 2000 AND d.status = 'active';

SET LOCAL session_replication_role = origin;
ANALYZE properties; ANALYZE listings; ANALYZE opportunities; ANALYZE offers; ANALYZE viewings;
ANALYZE inquiries; ANALYZE tasks; ANALYZE agency_memberships; ANALYZE profiles;

CREATE TEMP TABLE scale_timing (fn TEXT, ms NUMERIC, n INT);
GRANT ALL ON scale_timing TO authenticated, service_role;
GRANT SELECT ON scale_users TO service_role;
GRANT SELECT ON scale_stages TO authenticated;

-- Timings, as the scratch manager (RLS on)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('scale.user'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'Europe/Sofia')::date;
  v_month DATE := date_trunc('month', (now() AT TIME ZONE 'Europe/Sofia'))::date;
  v_year DATE := date_trunc('year', (now() AT TIME ZONE 'Europe/Sofia'))::date;
  v_start TIMESTAMPTZ; v_n INT; v_total INT; v_pages INT; i INT; s RECORD; p INT;
BEGIN
  FOR i IN 1..10 LOOP
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_kpis(v_month, v_today);
    INSERT INTO scale_timing VALUES ('report_kpis (month)', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_kpis(v_year, v_today);
    INSERT INTO scale_timing VALUES ('report_kpis (year)', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_won_by_month(12);
    INSERT INTO scale_timing VALUES ('report_won_by_month (12)', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_funnel(v_year, v_today);
    INSERT INTO scale_timing VALUES ('report_funnel (year)', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_sources(v_year, v_today);
    INSERT INTO scale_timing VALUES ('report_sources (year)', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_broker_table(v_month, v_today);
    INSERT INTO scale_timing VALUES ('report_broker_table (month)', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_broker_table(v_year, v_today);
    INSERT INTO scale_timing VALUES ('report_broker_table (year)', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_portfolio_health();
    INSERT INTO scale_timing VALUES ('report_portfolio_health', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);
    v_start := clock_timestamp(); SELECT count(*) INTO v_n FROM report_workload_today();
    INSERT INTO scale_timing VALUES ('report_workload_today', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_n);

    -- Табло (owner/manager, month): kpis now and before, won by month, funnel, sources, health, workload.
    v_start := clock_timestamp();
    PERFORM * FROM report_kpis(v_month, v_today);
    PERFORM * FROM report_kpis((v_month - interval '1 month')::date, (v_today - interval '1 month')::date);
    PERFORM * FROM report_won_by_month(12);
    PERFORM * FROM report_funnel(v_month, v_today);
    PERFORM * FROM report_sources(v_month, v_today);
    PERFORM * FROM report_portfolio_health();
    PERFORM * FROM report_workload_today();
    INSERT INTO scale_timing VALUES ('Табло: all calls (sequential)', extract(epoch FROM clock_timestamp() - v_start) * 1000, 7);

    -- Отчети (month): this period and the one before.
    v_start := clock_timestamp();
    PERFORM * FROM report_broker_table(v_month, v_today);
    PERFORM * FROM report_broker_table((v_month - interval '1 month')::date, (v_today - interval '1 month')::date);
    INSERT INTO scale_timing VALUES ('Отчети: both periods (sequential)', extract(epoch FROM clock_timestamp() - v_start) * 1000, 2);

    -- The board: every open stage paged 100 at a time, then the terminal columns (30 days).
    v_start := clock_timestamp(); v_total := 0; v_pages := 0;
    FOR s IN SELECT id FROM scale_stages WHERE NOT is_terminal LOOP
      p := 0;
      LOOP
        SELECT count(*) INTO v_n FROM smart_list_opportunities(
          jsonb_build_object('status', jsonb_build_array('active'), 'stage_id', jsonb_build_array(s.id)), 100, p * 100, NULL);
        v_total := v_total + v_n; v_pages := v_pages + 1; p := p + 1;
        EXIT WHEN v_n < 100;
      END LOOP;
    END LOOP;
    PERFORM o.id FROM opportunities o
      WHERE o.agency_id = current_setting('scale.agency')::uuid AND o.status IN ('won', 'lost')
        AND o.closed_at >= now() - interval '30 days' ORDER BY o.closed_at DESC LIMIT 50;
    INSERT INTO scale_timing VALUES ('Board: first load (' || v_pages || ' list calls, sequential)', extract(epoch FROM clock_timestamp() - v_start) * 1000, v_total);
  END LOOP;
END $$;
RESET ROLE;

-- The snapshot's write, as the cron does it (service role): a day of 7 rules × 5 members.
SET LOCAL ROLE service_role;
DO $$
DECLARE v_start TIMESTAMPTZ; v_rows JSONB; i INT;
BEGIN
  SELECT jsonb_agg(jsonb_build_object('rule', r, 'broker_id', u.id, 'open_count', 3, 'critical_count', 0))
    INTO v_rows FROM unnest(ARRAY['unassigned_inquiry','deal_no_next_action','deal_stale','overdue_tasks','owner_deactivated','mandate_expiring','deposit_no_contract']) r
    CROSS JOIN scale_users u;
  FOR i IN 1..10 LOOP
    v_start := clock_timestamp();
    PERFORM record_exception_snapshot(current_setting('scale.agency')::uuid, (now() AT TIME ZONE 'Europe/Sofia')::date, v_rows);
    INSERT INTO scale_timing VALUES ('record_exception_snapshot (35 rows)', extract(epoch FROM clock_timestamp() - v_start) * 1000, 35);
  END LOOP;
END $$;
RESET ROLE;

SELECT fn AS "query",
       round(min(ms), 1) AS min_ms,
       round((percentile_cont(0.5) WITHIN GROUP (ORDER BY ms))::numeric, 1) AS median_ms,
       round((percentile_cont(0.95) WITHIN GROUP (ORDER BY ms))::numeric, 1) AS p95_ms,
       round(max(ms), 1) AS max_ms,
       max(n) AS rows
FROM scale_timing GROUP BY fn ORDER BY fn;

ROLLBACK;
