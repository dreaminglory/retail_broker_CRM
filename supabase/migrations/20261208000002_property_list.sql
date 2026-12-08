-- ==============================================================================
-- app-polish, Task 5 (FR-PRP-12, FR-PRP-13; spec app-polish rules 5, 6, 9 and "What is read, not
-- stored"): the properties list as a view with its tab and price change, and the tab counts in one
-- pass. Read-time figures (AD-069): nothing stored.
--
--   tab              reserved : an active property with a `reserved` listing
--                    closed   : an active property with a listing closed in the last 90 days, or an
--                               archived property with any closed listing
--                    archived : the other archived properties
--                    active   : the other active properties, with or without listings
--                    Checked in that order (founder decision 2), so each property is in one tab.
--   price_changes    for each open (active or reserved) listing, its latest price change in the
--                    last 30 days from audit_log (written by audit_listing_changes): a JSON array
--                    of {listing_id, delta (new minus old), changed_at}, newest first; NULL when
--                    none. The row shows every open listing, so each gets its own chip.
--   last_drop_at     the newest of those changes that went down; NULL when none
--
-- Set-based (one aggregate per property over the caller's agency, joined by id), as
-- contact_list_v. WITH (security_invoker = true): the caller's RLS on every table decides.
-- ==============================================================================

CREATE VIEW public.property_list_v WITH (security_invoker = true) AS
  SELECT
    p.id,
    p.agency_id,
    p.code,
    p.type,
    p.rooms,
    p.area_m2,
    p.plot_m2,
    p.floor,
    p.floors_total,
    p.construction,
    p.year_built,
    p.settlement_id,
    p.area_id,
    p.address,
    p.address_key,
    p.location_note,
    p.description,
    p.assigned_to,
    p.status,
    p.external_ref,
    p.import_job_id,
    p.created_by,
    p.created_at,
    p.updated_at,
    CASE
      WHEN p.status = 'active' AND COALESCE(f.has_reserved, false) THEN 'reserved'
      WHEN (p.status = 'active' AND COALESCE(f.closed_recently, false))
        OR (p.status = 'archived' AND COALESCE(f.has_closed, false)) THEN 'closed'
      WHEN p.status = 'archived' THEN 'archived'
      ELSE 'active'
    END AS tab,
    c.price_changes,
    c.last_drop_at
  FROM properties p
  LEFT JOIN (
    SELECT
      l.agency_id,
      l.property_id,
      bool_or(l.status = 'reserved') AS has_reserved,
      bool_or(l.status = 'closed') AS has_closed,
      bool_or(l.status = 'closed' AND COALESCE(l.closed_at, l.updated_at) > now() - interval '90 days') AS closed_recently
    FROM listings l
    GROUP BY l.agency_id, l.property_id
  ) f ON f.agency_id = p.agency_id AND f.property_id = p.id
  LEFT JOIN (
    SELECT
      l.agency_id,
      l.property_id,
      jsonb_agg(jsonb_build_object('listing_id', ch.listing_id, 'delta', ch.delta, 'changed_at', ch.changed_at)
                ORDER BY ch.changed_at DESC, ch.listing_id) AS price_changes,
      max(ch.changed_at) FILTER (WHERE ch.delta < 0) AS last_drop_at
    FROM (
      SELECT
        a.agency_id,
        a.entity_id AS listing_id,
        (array_agg(a.new_value::numeric - a.old_value::numeric ORDER BY a.performed_at DESC, a.id))[1] AS delta,
        max(a.performed_at) AS changed_at
      FROM audit_log a
      WHERE a.entity_type = 'listing' AND a.field_name = 'price'
        AND a.performed_at > now() - interval '30 days'
        AND a.old_value IS NOT NULL AND a.new_value IS NOT NULL
      GROUP BY a.agency_id, a.entity_id
    ) ch
    JOIN listings l ON l.id = ch.listing_id AND l.agency_id = ch.agency_id AND l.status IN ('active', 'reserved')
    GROUP BY l.agency_id, l.property_id
  ) c ON c.agency_id = p.agency_id AND c.property_id = p.id;

REVOKE ALL ON public.property_list_v FROM PUBLIC, anon;
GRANT SELECT ON public.property_list_v TO authenticated;

-- The four tab counts and "с намалена цена тази седмица": properties in Активни or С капаро with
-- an open listing whose latest change went down in the last 7 agency days (today and the six
-- before, in the agency's timezone). INVOKER: RLS keeps it to the caller's agency.
CREATE FUNCTION public.property_list_counts()
RETURNS TABLE (active INT, reserved INT, closed INT, archived INT, dropped_this_week INT)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
  WITH tz AS (
    SELECT COALESCE(
      (SELECT NULLIF(a.settings->>'timezone', '') FROM agencies a WHERE a.id = current_agency_id()),
      'Europe/Sofia'
    ) AS name
  ), week_start AS (
    SELECT (date_trunc('day', now() AT TIME ZONE tz.name) - interval '6 days') AT TIME ZONE tz.name AS at FROM tz
  )
  SELECT
    count(*) FILTER (WHERE v.tab = 'active')::int,
    count(*) FILTER (WHERE v.tab = 'reserved')::int,
    count(*) FILTER (WHERE v.tab = 'closed')::int,
    count(*) FILTER (WHERE v.tab = 'archived')::int,
    count(*) FILTER (WHERE v.tab IN ('active', 'reserved')
                       AND v.last_drop_at >= (SELECT at FROM week_start))::int
  FROM property_list_v v
  WHERE v.agency_id = current_agency_id()
$$;

REVOKE EXECUTE ON FUNCTION public.property_list_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.property_list_counts() TO authenticated;
