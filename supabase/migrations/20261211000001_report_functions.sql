-- manager-insight (spec/manager-insight.md), Task 3: report functions for Табло.
-- AD-083: figures are computed at read time; one SECURITY INVOKER STABLE function per block,
-- agency from current_agency_id(), dates agency-local, broker scope forced in SQL.
-- AD-085: a won deal's value is its latest accepted offer, else expected_value, else none.

-- ── helpers ──────────────────────────────────────────────────────────────────

-- The broker a report is about: the caller when they are a broker (whatever they passed),
-- otherwise the requested broker (NULL = the whole agency).
CREATE OR REPLACE FUNCTION public.report_scope(p_broker UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE WHEN current_user_role() = 'broker' THEN auth.uid() ELSE p_broker END;
$$;

REVOKE EXECUTE ON FUNCTION public.report_scope(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_scope(UUID) TO authenticated;

-- AD-085. NULL when the deal has neither an accepted offer nor an expected value.
CREATE OR REPLACE FUNCTION public.deal_value(o opportunities)
RETURNS NUMERIC
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT f.amount
       FROM offers f
      WHERE f.opportunity_id = o.id
        AND f.agency_id = o.agency_id
        AND f.status = 'accepted'
      ORDER BY f.decided_at DESC, f.created_at DESC
      LIMIT 1),
    o.expected_value
  );
$$;

REVOKE EXECUTE ON FUNCTION public.deal_value(opportunities) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deal_value(opportunities) TO authenticated;

-- ── Табло tiles ──────────────────────────────────────────────────────────────

-- p_from..p_to are agency-local dates, both included.
-- Inquiries are placed by received_at (when they came in), as AD-069. Speed to first contact is
-- the median of contacted_at - received_at in seconds, over the
-- period's inquiries that have been contacted. Uncontacted = the period's inquiries with no
-- contacted_at that are not dismissed (a dismissed inquiry needs no contact). Imported inquiries
-- count in no inquiry figure, as AD-069.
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
  WITH ctx AS (
    SELECT current_agency_id() AS agency_id,
           report_scope(p_broker) AS broker,
           (p_from::timestamp AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_from,
           ((p_to + 1)::timestamp AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_to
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

REVOKE EXECUTE ON FUNCTION public.report_kpis(DATE, DATE, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_kpis(DATE, DATE, UUID) TO authenticated;

-- ── Спечелени по месеци ──────────────────────────────────────────────────────

-- p_months rows, oldest first, ending with the month of p_today (the agency's today when NULL).
CREATE OR REPLACE FUNCTION public.report_won_by_month(
  p_months INTEGER DEFAULT 12,
  p_broker UUID DEFAULT NULL,
  p_today  DATE DEFAULT NULL
)
RETURNS TABLE (month DATE, won_count INTEGER, won_value NUMERIC, won_without_value INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ctx AS (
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
$$;

REVOKE EXECUTE ON FUNCTION public.report_won_by_month(INTEGER, UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_won_by_month(INTEGER, UUID, DATE) TO authenticated;

-- ── Фуния на сделките ────────────────────────────────────────────────────────

-- A cohort: deals created in the period, and how many have so far reached each step or a later
-- one (plan answer 2), so the counts never rise: created ≥ viewing ≥ offer ≥ deposit ≥ won.
CREATE OR REPLACE FUNCTION public.report_funnel(p_from DATE, p_to DATE, p_broker UUID DEFAULT NULL)
RETURNS TABLE (step TEXT, step_order INTEGER, deals INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ctx AS (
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
$$;

REVOKE EXECUTE ON FUNCTION public.report_funnel(DATE, DATE, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_funnel(DATE, DATE, UUID) TO authenticated;

-- ── Източници на запитвания ──────────────────────────────────────────────────

-- New inquiries in the period by source (NULL source_id = "Без източник"), most first, and how
-- many of each became a deal. The rows sum to report_kpis.new_inquiries (AC-7).
CREATE OR REPLACE FUNCTION public.report_sources(p_from DATE, p_to DATE, p_broker UUID DEFAULT NULL)
RETURNS TABLE (source_id UUID, source_name TEXT, inquiries INTEGER, became_deal INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ctx AS (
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
$$;

REVOKE EXECUTE ON FUNCTION public.report_sources(DATE, DATE, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_sources(DATE, DATE, UUID) TO authenticated;
