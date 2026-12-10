-- manager-insight (spec/manager-insight.md "Табло" items 13–14), Task 11. AD-083: computed at read
-- time, broker scope in SQL.

-- ── Здраве на портфолиото ────────────────────────────────────────────────────

-- One row:
--   on_market_60          active properties with an `active` listing whose listed_at is 60 or more
--                         agency days before the agency's today (a property counts once)
--   unowned_properties    active properties whose assigned_to is NULL or not an active member
--   unowned_contacts      contact_list_counts().no_responsible (AD-080), the contacts list's
--                         "Без отговорник"
-- A broker gets on_market_60 for their own properties; the two "Без отговорник" counts are
-- agency-wide figures about other people's work and are NULL for a broker (spec item 13).
-- p_today defaults to the agency's today; tests pass a fixed day.
CREATE OR REPLACE FUNCTION public.report_portfolio_health(p_today DATE DEFAULT NULL)
RETURNS TABLE (on_market_60 INTEGER, unowned_properties INTEGER, unowned_contacts INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ctx AS (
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
$$;

REVOKE EXECUTE ON FUNCTION public.report_portfolio_health(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_portfolio_health(DATE) TO authenticated;

-- ── Натовареност днес ────────────────────────────────────────────────────────

-- Per active member, as Today counts them for that member (FR-TOD-05):
--   overdue          pending tasks with due_at < now
--   due_today        pending tasks with now <= due_at < the agency's next midnight
--   no_next_action   active deals with no next_action_at (Today's "В риск", O4)
-- A broker gets their own row only.
CREATE OR REPLACE FUNCTION public.report_workload_today()
RETURNS TABLE (member_id UUID, display_name TEXT, due_today INTEGER, overdue INTEGER, no_next_action INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ctx AS (
    SELECT current_agency_id() AS agency_id,
           report_scope(NULL) AS broker,
           now() AS t_now,
           (((now() AT TIME ZONE mandate_agency_timezone(current_agency_id()))::date + 1)::timestamp
              AT TIME ZONE mandate_agency_timezone(current_agency_id())) AS t_midnight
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

REVOKE EXECUTE ON FUNCTION public.report_workload_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_workload_today() TO authenticated;
