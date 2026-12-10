-- manager-insight (spec/manager-insight.md "Weekly report"), Task 13. AD-087: the weekly owner report
-- is sent by the digest cron with the service role, which has no user and so no
-- current_agency_id(). The figures must still have one definition, so:
--   * the bodies of report_kpis, report_broker_table and report_workload_today move to
--     private.*_for(p_agency, …), which take the agency (and broker) explicitly;
--   * the public functions keep their signatures and behaviour and call them with
--     current_agency_id() and report_scope() (AD-083), so 120, 122 and 123 still hold;
--   * weekly_report_data(p_agency, …) gathers one week's figures for the cron and is granted to
--     service_role only.
-- The private functions are SECURITY INVOKER: under a member's role RLS still applies, and every
-- query also filters by p_agency, which is what keeps the service role to one agency.

-- ── profiles and deliveries ─────────────────────────────────────────────────

ALTER TABLE public.profiles
  ADD COLUMN weekly_report_enabled BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.notification_deliveries DROP CONSTRAINT notification_deliveries_kind_check;
ALTER TABLE public.notification_deliveries
  ADD CONSTRAINT notification_deliveries_kind_check
  CHECK (kind IN ('daily_digest', 'inquiry_assigned', 'weekly_report'));

GRANT USAGE ON SCHEMA private TO service_role;

-- ── report_kpis ──────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.report_kpis_for(p_agency UUID, p_from DATE, p_to DATE, p_broker UUID)
RETURNS TABLE (
  won_count             INTEGER,
  won_value             NUMERIC,
  won_without_value     INTEGER,
  new_inquiries         INTEGER,
  viewings_done         INTEGER,
  median_speed_seconds  NUMERIC,
  uncontacted           INTEGER
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ctx AS (
    SELECT p_agency AS agency_id,
           p_broker AS broker,
           (p_from::timestamp AT TIME ZONE mandate_agency_timezone(p_agency)) AS t_from,
           ((p_to + 1)::timestamp AT TIME ZONE mandate_agency_timezone(p_agency)) AS t_to
  ),
  won AS (
    SELECT deal_value(o) AS value
      FROM opportunities o, ctx
     WHERE o.agency_id = ctx.agency_id
       AND o.status = 'won'
       AND o.closed_at >= ctx.t_from AND o.closed_at < ctx.t_to
       AND (ctx.broker IS NULL OR o.assigned_to = ctx.broker)
  ),
  inq AS (
    SELECT
      count(*)::int AS total,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM i.contacted_at - i.received_at))
        FILTER (WHERE i.contacted_at IS NOT NULL) AS median_speed,
      count(*) FILTER (WHERE i.contacted_at IS NULL AND i.status <> 'dismissed')::int AS uncontacted
      FROM inquiries i, ctx
     WHERE i.agency_id = ctx.agency_id
       AND i.received_at >= ctx.t_from AND i.received_at < ctx.t_to
       AND i.import_job_id IS NULL
       AND (ctx.broker IS NULL OR i.assigned_to = ctx.broker)
  ),
  vw AS (
    SELECT count(*)::int AS total
      FROM viewings v, ctx
     WHERE v.agency_id = ctx.agency_id
       AND v.status = 'done'
       AND v.completed_at >= ctx.t_from AND v.completed_at < ctx.t_to
       AND (ctx.broker IS NULL OR v.assigned_to = ctx.broker)
  )
  SELECT
    (SELECT count(*)::int FROM won),
    (SELECT COALESCE(sum(value), 0) FROM won),
    (SELECT count(*)::int FROM won WHERE value IS NULL),
    inq.total,
    vw.total,
    round(inq.median_speed::numeric, 0),
    inq.uncontacted
  FROM inq, vw;
$$;

CREATE OR REPLACE FUNCTION public.report_kpis(p_from DATE, p_to DATE, p_broker UUID DEFAULT NULL)
RETURNS TABLE (
  won_count             INTEGER,
  won_value             NUMERIC,
  won_without_value     INTEGER,
  new_inquiries         INTEGER,
  viewings_done         INTEGER,
  median_speed_seconds  NUMERIC,
  uncontacted           INTEGER
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT * FROM private.report_kpis_for(current_agency_id(), p_from, p_to, report_scope(p_broker));
$$;

-- ── report_broker_table ──────────────────────────────────────────────────────

-- Every active member's row and the total; the public function hides other members from a broker.
CREATE OR REPLACE FUNCTION private.report_broker_table_for(p_agency UUID, p_from DATE, p_to DATE)
RETURNS TABLE (
  member_id             UUID,
  is_total              BOOLEAN,
  display_name          TEXT,
  won_count             INTEGER,
  won_value             NUMERIC,
  won_without_value     INTEGER,
  lost_count            INTEGER,
  new_deals             INTEGER,
  calls                 INTEGER,
  viewings_done         INTEGER,
  median_speed_seconds  NUMERIC,
  win_rate              NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ctx AS (
    SELECT p_agency AS agency_id,
           (p_from::timestamp AT TIME ZONE mandate_agency_timezone(p_agency)) AS t_from,
           ((p_to + 1)::timestamp AT TIME ZONE mandate_agency_timezone(p_agency)) AS t_to
  ),
  members AS (
    SELECT m.user_id
      FROM agency_memberships m, ctx
     WHERE m.agency_id = ctx.agency_id AND m.status = 'active'
  ),
  closed AS (
    SELECT o.assigned_to AS member_id, grouping(o.assigned_to) = 1 AS is_total,
           count(*) FILTER (WHERE o.status = 'won')::int AS won_count,
           COALESCE(sum(deal_value(o)) FILTER (WHERE o.status = 'won'), 0) AS won_value,
           count(*) FILTER (WHERE o.status = 'won' AND deal_value(o) IS NULL)::int AS won_without_value,
           count(*) FILTER (WHERE o.status = 'lost')::int AS lost_count
      FROM opportunities o, ctx
     WHERE o.agency_id = ctx.agency_id
       AND o.status IN ('won', 'lost')
       AND o.closed_at >= ctx.t_from AND o.closed_at < ctx.t_to
       AND o.assigned_to IN (SELECT user_id FROM members)
     GROUP BY GROUPING SETS ((o.assigned_to), ())
  ),
  created AS (
    SELECT o.assigned_to AS member_id, grouping(o.assigned_to) = 1 AS is_total, count(*)::int AS new_deals
      FROM opportunities o, ctx
     WHERE o.agency_id = ctx.agency_id
       AND o.created_at >= ctx.t_from AND o.created_at < ctx.t_to
       AND o.assigned_to IN (SELECT user_id FROM members)
     GROUP BY GROUPING SETS ((o.assigned_to), ())
  ),
  called AS (
    SELECT t.assigned_to AS member_id, grouping(t.assigned_to) = 1 AS is_total, count(*)::int AS calls
      FROM tasks t, ctx
     WHERE t.agency_id = ctx.agency_id
       AND t.task_type = 'call' AND t.status = 'completed'
       AND t.completed_at >= ctx.t_from AND t.completed_at < ctx.t_to
       AND t.assigned_to IN (SELECT user_id FROM members)
     GROUP BY GROUPING SETS ((t.assigned_to), ())
  ),
  viewed AS (
    SELECT v.assigned_to AS member_id, grouping(v.assigned_to) = 1 AS is_total, count(*)::int AS viewings_done
      FROM viewings v, ctx
     WHERE v.agency_id = ctx.agency_id
       AND v.status = 'done'
       AND v.completed_at >= ctx.t_from AND v.completed_at < ctx.t_to
       AND v.assigned_to IN (SELECT user_id FROM members)
     GROUP BY GROUPING SETS ((v.assigned_to), ())
  ),
  speed AS (
    SELECT i.assigned_to AS member_id, grouping(i.assigned_to) = 1 AS is_total,
           round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM i.contacted_at - i.received_at)))::numeric, 0)
             AS median_speed_seconds
      FROM inquiries i, ctx
     WHERE i.agency_id = ctx.agency_id
       AND i.received_at >= ctx.t_from AND i.received_at < ctx.t_to
       AND i.import_job_id IS NULL
       AND i.contacted_at IS NOT NULL
       AND i.assigned_to IN (SELECT user_id FROM members)
     GROUP BY GROUPING SETS ((i.assigned_to), ())
  ),
  keys AS (
    SELECT user_id AS member_id, false AS is_total FROM members
    UNION ALL
    SELECT NULL::uuid, true
  )
  SELECT k.member_id,
         k.is_total,
         CASE WHEN k.is_total THEN NULL ELSE COALESCE(NULLIF(p.display_name, ''), p.email) END,
         COALESCE(c.won_count, 0),
         COALESCE(c.won_value, 0),
         COALESCE(c.won_without_value, 0),
         COALESCE(c.lost_count, 0),
         COALESCE(n.new_deals, 0),
         COALESCE(ca.calls, 0),
         COALESCE(v.viewings_done, 0),
         s.median_speed_seconds,
         CASE WHEN COALESCE(c.won_count, 0) + COALESCE(c.lost_count, 0) = 0 THEN NULL
              ELSE round(c.won_count::numeric / (c.won_count + c.lost_count), 4) END
    FROM keys k
    LEFT JOIN profiles p ON p.id = k.member_id
    LEFT JOIN closed  c  ON c.is_total  = k.is_total AND c.member_id  IS NOT DISTINCT FROM k.member_id
    LEFT JOIN created n  ON n.is_total  = k.is_total AND n.member_id  IS NOT DISTINCT FROM k.member_id
    LEFT JOIN called  ca ON ca.is_total = k.is_total AND ca.member_id IS NOT DISTINCT FROM k.member_id
    LEFT JOIN viewed  v  ON v.is_total  = k.is_total AND v.member_id  IS NOT DISTINCT FROM k.member_id
    LEFT JOIN speed   s  ON s.is_total  = k.is_total AND s.member_id  IS NOT DISTINCT FROM k.member_id
   ORDER BY k.is_total DESC, COALESCE(c.won_count, 0) DESC, k.member_id;
$$;

CREATE OR REPLACE FUNCTION public.report_broker_table(p_from DATE, p_to DATE)
RETURNS TABLE (
  member_id             UUID,
  is_total              BOOLEAN,
  display_name          TEXT,
  won_count             INTEGER,
  won_value             NUMERIC,
  won_without_value     INTEGER,
  lost_count            INTEGER,
  new_deals             INTEGER,
  calls                 INTEGER,
  viewings_done         INTEGER,
  median_speed_seconds  NUMERIC,
  win_rate              NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT r.*
    FROM private.report_broker_table_for(current_agency_id(), p_from, p_to) r
   WHERE r.is_total
      OR current_user_role() <> 'broker'
      OR r.member_id = auth.uid()
   ORDER BY r.is_total DESC, r.won_count DESC, r.member_id;
$$;

-- ── report_workload_today ────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.report_workload_for(p_agency UUID, p_broker UUID)
RETURNS TABLE (member_id UUID, display_name TEXT, due_today INTEGER, overdue INTEGER, no_next_action INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ctx AS (
    SELECT p_agency AS agency_id,
           p_broker AS broker,
           now() AS t_now,
           (((now() AT TIME ZONE mandate_agency_timezone(p_agency))::date + 1)::timestamp
              AT TIME ZONE mandate_agency_timezone(p_agency)) AS t_midnight
  ),
  members AS (
    SELECT m.user_id
      FROM agency_memberships m, ctx
     WHERE m.agency_id = ctx.agency_id AND m.status = 'active'
       AND (ctx.broker IS NULL OR m.user_id = ctx.broker)
  ),
  work AS (
    SELECT t.assigned_to AS member_id,
           count(*) FILTER (WHERE t.due_at < ctx.t_now)::int AS overdue,
           count(*) FILTER (WHERE t.due_at >= ctx.t_now AND t.due_at < ctx.t_midnight)::int AS due_today
      FROM tasks t, ctx
     WHERE t.agency_id = ctx.agency_id
       AND t.status = 'pending'
       AND t.due_at < ctx.t_midnight
       AND t.assigned_to IN (SELECT user_id FROM members)
     GROUP BY t.assigned_to
  ),
  idle AS (
    SELECT o.assigned_to AS member_id, count(*)::int AS no_next_action
      FROM opportunities o, ctx
     WHERE o.agency_id = ctx.agency_id
       AND o.status = 'active'
       AND o.next_action_at IS NULL
       AND o.assigned_to IN (SELECT user_id FROM members)
     GROUP BY o.assigned_to
  )
  SELECT m.user_id,
         COALESCE(NULLIF(p.display_name, ''), p.email),
         COALESCE(w.due_today, 0),
         COALESCE(w.overdue, 0),
         COALESCE(i.no_next_action, 0)
    FROM members m
    LEFT JOIN profiles p ON p.id = m.user_id
    LEFT JOIN work w ON w.member_id = m.user_id
    LEFT JOIN idle i ON i.member_id = m.user_id
   ORDER BY COALESCE(w.overdue, 0) DESC, COALESCE(w.due_today, 0) DESC,
            COALESCE(NULLIF(p.display_name, ''), p.email), m.user_id;
$$;

CREATE OR REPLACE FUNCTION public.report_workload_today()
RETURNS TABLE (member_id UUID, display_name TEXT, due_today INTEGER, overdue INTEGER, no_next_action INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT * FROM private.report_workload_for(current_agency_id(), report_scope(NULL));
$$;

-- The private functions are reached through the public ones (members) or weekly_report_data
-- (service role). The private schema isn't exposed by the API.
REVOKE EXECUTE ON FUNCTION private.report_kpis_for(UUID, DATE, DATE, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.report_broker_table_for(UUID, DATE, DATE) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.report_workload_for(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.report_kpis_for(UUID, DATE, DATE, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.report_broker_table_for(UUID, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.report_workload_for(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.deal_value(opportunities) TO service_role;
GRANT EXECUTE ON FUNCTION public.mandate_agency_timezone(UUID) TO service_role;

-- ── weekly_report_data ───────────────────────────────────────────────────────

-- One agency's figures for the weekly owner report (spec item 20): the week p_from..p_to and the
-- week before, the per-member rows of that week, and each member's overdue tasks now. Every
-- member row is returned; the report goes to owners and managers only.
CREATE OR REPLACE FUNCTION public.weekly_report_data(
  p_agency    UUID,
  p_from      DATE,
  p_to        DATE,
  p_prev_from DATE,
  p_prev_to   DATE
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'current',  (SELECT to_jsonb(k) FROM private.report_kpis_for(p_agency, p_from, p_to, NULL) k),
    'previous', (SELECT to_jsonb(k) FROM private.report_kpis_for(p_agency, p_prev_from, p_prev_to, NULL) k),
    'members',  COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'member_id', b.member_id,
               'display_name', b.display_name,
               'won_count', b.won_count,
               'won_value', b.won_value,
               'viewings_done', b.viewings_done,
               'overdue', COALESCE(w.overdue, 0))
             ORDER BY b.won_count DESC, b.viewings_done DESC, b.display_name)
        FROM private.report_broker_table_for(p_agency, p_from, p_to) b
        LEFT JOIN private.report_workload_for(p_agency, NULL) w ON w.member_id = b.member_id
       WHERE NOT b.is_total), '[]'::jsonb)
  );
$$;

REVOKE EXECUTE ON FUNCTION public.weekly_report_data(UUID, DATE, DATE, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.weekly_report_data(UUID, DATE, DATE, DATE, DATE) TO service_role;
