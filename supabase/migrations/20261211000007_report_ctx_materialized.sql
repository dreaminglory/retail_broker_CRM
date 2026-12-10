-- manager-insight Task 19 (AC-14, plan answer 5). The report functions read their context
-- (agency, broker scope, the agency timezone's day bounds) in a `ctx` CTE. Postgres inlined it,
-- so report_scope() and mandate_agency_timezone() ran once per row of the scanned table: on the
-- scale data (scripts/manager-insight/scale.sql, 2,000 deals) report_funnel took 478 ms for a
-- year, 428 ms of it in that per-row filter. `ctx AS MATERIALIZED` evaluates them once a call.
-- Bodies unchanged otherwise; CREATE OR REPLACE keeps the grants.

CREATE OR REPLACE FUNCTION public.report_won_by_month(p_months integer DEFAULT 12, p_broker uuid DEFAULT NULL::uuid, p_today date DEFAULT NULL::date)
 RETURNS TABLE(month date, won_count integer, won_value numeric, won_without_value integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ctx AS MATERIALIZED (
    SELECT current_agency_id() AS agency_id,
           report_scope(p_broker) AS broker,
           mandate_agency_timezone(current_agency_id()) AS tz
  ),
  bounds AS (
    SELECT ctx.*,
           date_trunc('month', COALESCE(p_today, (now() AT TIME ZONE ctx.tz)::date))::date AS last_month
      FROM ctx
  ),
  months AS (
    SELECT (b.last_month - make_interval(months => g))::date AS month
      FROM bounds b, generate_series(0, GREATEST(LEAST(p_months, 36), 1) - 1) AS g
  ),
  won AS (
    SELECT date_trunc('month', o.closed_at AT TIME ZONE b.tz)::date AS month, deal_value(o) AS value
      FROM opportunities o, bounds b
     WHERE o.agency_id = b.agency_id
       AND o.status = 'won'
       AND o.closed_at >= ((b.last_month - make_interval(months => GREATEST(LEAST(p_months, 36), 1) - 1))::timestamp AT TIME ZONE b.tz)
       AND (b.broker IS NULL OR o.assigned_to = b.broker)
  )
  SELECT m.month,
         count(w.month)::int,
         COALESCE(sum(w.value), 0),
         count(w.month) FILTER (WHERE w.value IS NULL)::int
    FROM months m
    LEFT JOIN won w ON w.month = m.month
   GROUP BY m.month
   ORDER BY m.month;
$function$

;

CREATE OR REPLACE FUNCTION public.report_funnel(p_from date, p_to date, p_broker uuid DEFAULT NULL::uuid)
 RETURNS TABLE(step text, step_order integer, deals integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ctx AS MATERIALIZED (
    SELECT current_agency_id() AS agency_id,
           report_scope(p_broker) AS broker,
           (p_from::timestamp AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_from,
           ((p_to + 1)::timestamp AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_to
  ),
  cohort AS (
    SELECT
      o.status = 'won' AS is_won,
      EXISTS (SELECT 1 FROM offers f
               WHERE f.opportunity_id = o.id AND f.agency_id = o.agency_id
                 AND f.deposit_paid_on IS NOT NULL) AS has_deposit,
      EXISTS (SELECT 1 FROM offers f
               WHERE f.opportunity_id = o.id AND f.agency_id = o.agency_id) AS has_offer,
      EXISTS (SELECT 1 FROM viewings v
               WHERE v.opportunity_id = o.id AND v.agency_id = o.agency_id
                 AND v.status = 'done') AS has_viewing
      FROM opportunities o, ctx
     WHERE o.agency_id = ctx.agency_id
       AND o.created_at >= ctx.t_from AND o.created_at < ctx.t_to
       AND (ctx.broker IS NULL OR o.assigned_to = ctx.broker)
  ),
  reached AS (
    SELECT
      count(*)::int AS created,
      count(*) FILTER (WHERE has_viewing OR has_offer OR has_deposit OR is_won)::int AS viewing,
      count(*) FILTER (WHERE has_offer OR has_deposit OR is_won)::int AS offer,
      count(*) FILTER (WHERE has_deposit OR is_won)::int AS deposit,
      count(*) FILTER (WHERE is_won)::int AS won
      FROM cohort
  )
  SELECT s.step, s.step_order, s.deals
    FROM reached r,
         LATERAL (VALUES ('created', 1, r.created),
                         ('viewing', 2, r.viewing),
                         ('offer',   3, r.offer),
                         ('deposit', 4, r.deposit),
                         ('won',     5, r.won)) AS s(step, step_order, deals)
   ORDER BY s.step_order;
$function$

;

CREATE OR REPLACE FUNCTION public.report_sources(p_from date, p_to date, p_broker uuid DEFAULT NULL::uuid)
 RETURNS TABLE(source_id uuid, source_name text, inquiries integer, became_deal integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ctx AS MATERIALIZED (
    SELECT current_agency_id() AS agency_id,
           report_scope(p_broker) AS broker,
           (p_from::timestamp AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_from,
           ((p_to + 1)::timestamp AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_to
  )
  SELECT i.source_id,
         ls.name,
         count(*)::int,
         count(*) FILTER (WHERE i.opportunity_id IS NOT NULL)::int
    FROM inquiries i
    CROSS JOIN ctx
    LEFT JOIN lead_sources ls ON ls.id = i.source_id AND ls.agency_id = i.agency_id
   WHERE i.agency_id = ctx.agency_id
     AND i.received_at >= ctx.t_from AND i.received_at < ctx.t_to
     AND i.import_job_id IS NULL
     AND (ctx.broker IS NULL OR i.assigned_to = ctx.broker)
   GROUP BY i.source_id, ls.name
   ORDER BY count(*) DESC, ls.name NULLS LAST;
$function$

;

CREATE OR REPLACE FUNCTION public.report_portfolio_health(p_today date DEFAULT NULL::date)
 RETURNS TABLE(on_market_60 integer, unowned_properties integer, unowned_contacts integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ctx AS MATERIALIZED (
    SELECT current_agency_id() AS agency_id,
           report_scope(NULL) AS broker,
           current_user_role() = 'broker' AS is_broker,
           mandate_agency_timezone(current_agency_id()) AS tz
  ),
  day AS (
    SELECT ctx.*, COALESCE(p_today, (now() AT TIME ZONE ctx.tz)::date) AS today FROM ctx
  )
  SELECT
    (SELECT count(*)::int
       FROM properties p
      WHERE p.agency_id = d.agency_id
        AND p.status = 'active'
        AND (d.broker IS NULL OR p.assigned_to = d.broker)
        AND EXISTS (
          SELECT 1 FROM listings l
           WHERE l.property_id = p.id AND l.agency_id = p.agency_id
             AND l.status = 'active'
             AND (l.listed_at AT TIME ZONE d.tz)::date <= d.today - 60)),
    CASE WHEN d.is_broker THEN NULL ELSE
      (SELECT count(*)::int
         FROM properties p
        WHERE p.agency_id = d.agency_id
          AND p.status = 'active'
          AND NOT EXISTS (
            SELECT 1 FROM agency_memberships m
             WHERE m.agency_id = p.agency_id AND m.user_id = p.assigned_to AND m.status = 'active'))
    END,
    CASE WHEN d.is_broker THEN NULL ELSE (SELECT c.no_responsible FROM contact_list_counts() c) END
  FROM day d;
$function$

;

CREATE OR REPLACE FUNCTION private.report_kpis_for(p_agency uuid, p_from date, p_to date, p_broker uuid)
 RETURNS TABLE(won_count integer, won_value numeric, won_without_value integer, new_inquiries integer, viewings_done integer, median_speed_seconds numeric, uncontacted integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ctx AS MATERIALIZED (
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
$function$

;
