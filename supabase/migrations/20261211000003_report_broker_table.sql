-- manager-insight (spec/manager-insight.md "Отчети"), Task 9. AD-083: computed at read time,
-- broker scope enforced in SQL.
--
-- report_broker_table(p_from, p_to): one row per active member of the caller's agency, plus one
-- total row (member_id NULL, is_total). A figure belongs to the record's current assigned_to, so
-- the total covers the records of active members only and its counts equal the sum of the member
-- rows (AC-9); work still on a deactivated member, or on no one, is in no row (it shows on Табло's
-- agency figures). Medians and the win rate of the total are computed over the same records, not
-- summed. Called by a broker: the total row and their own row only (AC-8).
-- Inquiry figures use received_at and leave out imports, as report_kpis (AD-083, AD-069).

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
  WITH ctx AS (
    SELECT current_agency_id() AS agency_id,
           (p_from::timestamp AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_from,
           ((p_to + 1)::timestamp AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_to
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
   WHERE k.is_total
      OR current_user_role() <> 'broker'
      OR k.member_id = auth.uid()
   ORDER BY k.is_total DESC, COALESCE(c.won_count, 0) DESC, k.member_id;
$$;

REVOKE EXECUTE ON FUNCTION public.report_broker_table(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_broker_table(DATE, DATE) TO authenticated;
