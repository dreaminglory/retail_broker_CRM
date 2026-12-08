-- ==============================================================================
-- app-polish, Task 3 (FR-CON-16…18, spec app-polish "What is read, not stored"; plan answer 1):
-- the contacts list as a view, and its tab counts in one pass. Read-time figures (AD-069): no
-- counter columns, nothing stored.
--
-- A contact's open deals are the `active` and `nurture` deals where it is the primary contact or
-- a participant in a role (buyer, seller, landlord, tenant): a representative or an adviser
-- takes nothing from a deal. From them and from its open property parties:
--   roles            buyer  : primary of a buyer deal, or a `buyer` participant
--                    owner  : primary of a seller or landlord deal, a `seller`/`landlord`
--                             participant, or an open `owner`/`co_owner` party of an active property
--                    tenant : primary of a tenant deal, or a `tenant` participant
--   temperature      the hottest of the open deals (hot > warm > cold); NULL without one
--   responsible_id   assigned_to of the open deal with the latest updated_at
--   has_active_owner some open deal is owned by an active member of the agency
-- The primary contact counts with the deal's type as its role: most deals have no participant
-- row for it, and a buyer deal's primary contact is the buyer.
--
-- Set-based: one aggregate per contact over the caller's agency, joined by id. A LATERAL per
-- contact cost ~0.05 ms a row, too slow for the counts at 4,000 contacts.
--
-- WITH (security_invoker = true): the caller's RLS on every table decides what they see, as the
-- readable views (AD-067). Joins also match agency_id.
-- ==============================================================================

CREATE VIEW public.contact_list_v WITH (security_invoker = true) AS
  SELECT
    c.id,
    c.agency_id,
    c.type,
    c.first_name,
    c.last_name,
    c.company_name,
    c.display_name,
    c.notes,
    c.status,
    c.external_ref,
    c.import_job_id,
    c.created_by,
    c.created_at,
    c.updated_at,
    COALESCE(r.roles, '{}'::text[]) AS roles,
    d.temperature,
    d.responsible_id,
    COALESCE(d.has_active_owner, false) AS has_active_owner
  FROM contacts c
  LEFT JOIN (
    SELECT x.agency_id, x.contact_id, array_agg(DISTINCT x.role ORDER BY x.role) AS roles
    FROM (
      SELECT o.agency_id, o.primary_contact_id AS contact_id,
             CASE o.type WHEN 'buyer' THEN 'buyer' WHEN 'tenant' THEN 'tenant' ELSE 'owner' END AS role
      FROM opportunities o
      WHERE o.primary_contact_id IS NOT NULL AND o.status IN ('active', 'nurture')
      UNION ALL
      SELECT p.agency_id, p.contact_id,
             CASE p.role WHEN 'buyer' THEN 'buyer' WHEN 'tenant' THEN 'tenant' ELSE 'owner' END
      FROM opportunity_participants p
      JOIN opportunities o ON o.id = p.opportunity_id AND o.agency_id = p.agency_id
      WHERE p.contact_id IS NOT NULL
        AND p.role IN ('buyer', 'seller', 'landlord', 'tenant')
        AND o.status IN ('active', 'nurture')
      UNION ALL
      SELECT pp.agency_id, pp.contact_id, 'owner'
      FROM property_parties pp
      JOIN properties pr ON pr.id = pp.property_id AND pr.agency_id = pp.agency_id
      WHERE pp.role IN ('owner', 'co_owner') AND pp.ended_at IS NULL AND pr.status = 'active'
    ) x
    GROUP BY x.agency_id, x.contact_id
  ) r ON r.agency_id = c.agency_id AND r.contact_id = c.id
  LEFT JOIN (
    SELECT
      l.agency_id,
      l.contact_id,
      (array_agg(o.temperature ORDER BY CASE o.temperature WHEN 'hot' THEN 0 WHEN 'warm' THEN 1 ELSE 2 END)
         FILTER (WHERE o.temperature IS NOT NULL))[1] AS temperature,
      (array_agg(o.assigned_to ORDER BY o.updated_at DESC, o.id))[1] AS responsible_id,
      bool_or(m.user_id IS NOT NULL) AS has_active_owner
    FROM (
      SELECT agency_id, primary_contact_id AS contact_id, id AS opportunity_id
      FROM opportunities WHERE primary_contact_id IS NOT NULL
      UNION
      SELECT agency_id, contact_id, opportunity_id
      FROM opportunity_participants
      WHERE contact_id IS NOT NULL AND role IN ('buyer', 'seller', 'landlord', 'tenant')
    ) l
    JOIN opportunities o
      ON o.id = l.opportunity_id AND o.agency_id = l.agency_id AND o.status IN ('active', 'nurture')
    LEFT JOIN agency_memberships m
      ON m.agency_id = o.agency_id AND m.user_id = o.assigned_to AND m.status = 'active'
    GROUP BY l.agency_id, l.contact_id
  ) d ON d.agency_id = c.agency_id AND d.contact_id = c.id;

REVOKE ALL ON public.contact_list_v FROM PUBLIC, anon;
GRANT SELECT ON public.contact_list_v TO authenticated;

-- The tab counts and the summary's "без отговорник" in one pass over the caller's active
-- contacts. INVOKER: RLS keeps it to the caller's agency; the filter says so too.
CREATE FUNCTION public.contact_list_counts()
RETURNS TABLE (all_count INT, buyer INT, owner INT, tenant INT, no_responsible INT)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    count(*)::int,
    count(*) FILTER (WHERE v.roles @> '{buyer}')::int,
    count(*) FILTER (WHERE v.roles @> '{owner}')::int,
    count(*) FILTER (WHERE v.roles @> '{tenant}')::int,
    count(*) FILTER (WHERE v.roles <> '{}' AND NOT v.has_active_owner)::int
  FROM contact_list_v v
  WHERE v.agency_id = current_agency_id() AND v.status = 'active'
$$;

REVOKE EXECUTE ON FUNCTION public.contact_list_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contact_list_counts() TO authenticated;
