-- manager-insight review (FR-RPT-06, AD-083). The private report bodies took the broker scope on
-- trust: the public wrappers apply report_scope(), but a broker calling private.*_for directly
-- with no broker would get the whole agency. The private schema is not exposed through the API, so
-- this was not reachable; now the bodies apply the rule themselves and do not depend on that:
--   * report_kpis_for and report_workload_for read report_scope(p_broker) in ctx;
--   * report_broker_table_for keeps, for a broker, the total row and their own row.
-- The service role (the weekly cron) has no user, so current_user_role() is NULL and nothing
-- changes for it (IS DISTINCT FROM, not <>). Bodies unchanged otherwise; grants kept.
-- Test: 127-report-private-scope.sql.

CREATE OR REPLACE FUNCTION private.report_kpis_for(p_agency uuid, p_from date, p_to date, p_broker uuid)
 RETURNS TABLE(won_count integer, won_value numeric, won_without_value integer, new_inquiries integer, viewings_done integer, median_speed_seconds numeric, uncontacted integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ctx AS MATERIALIZED (
    SELECT p_agency AS agency_id,
           report_scope(p_broker) AS broker,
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
$function$

;

CREATE OR REPLACE FUNCTION private.report_broker_table_for(p_agency uuid, p_from date, p_to date)
 RETURNS TABLE(member_id uuid, is_total boolean, display_name text, won_count integer, won_value numeric, won_without_value integer, lost_count integer, new_deals integer, calls integer, viewings_done integer, median_speed_seconds numeric, win_rate numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ctx AS MATERIALIZED (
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
   WHERE k.is_total OR current_user_role() IS DISTINCT FROM 'broker' OR k.member_id = auth.uid()
   ORDER BY k.is_total DESC, COALESCE(c.won_count, 0) DESC, k.member_id;
$function$

;

CREATE OR REPLACE FUNCTION private.report_workload_for(p_agency uuid, p_broker uuid)
 RETURNS TABLE(member_id uuid, display_name text, due_today integer, overdue integer, no_next_action integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ctx AS MATERIALIZED (
    SELECT p_agency AS agency_id,
           report_scope(p_broker) AS broker,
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
$function$

;
