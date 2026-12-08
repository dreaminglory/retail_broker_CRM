-- 20261208000003_match_counts.sql
-- app-polish, Task 7 (spec app-polish rule 7, FR-PRP-14): the Купувачи column of /properties.
--
-- match_counts(p_property_ids) gives, for each listed property, the number of rows its matches
-- section shows by default: open buyer/tenant deals with a requirement that fit one of the
-- property's open listings and are not linked to it yet. Same joins and test as
-- match_opportunities (20261106000003) with p_include_linked = false, so the two never disagree.
-- Properties without a match are left out (the caller reads them as 0). One call per page of
-- rows, at most 50 ids (the list's page size). Read-time, nothing stored (AD-069).

CREATE OR REPLACE FUNCTION public.match_counts(p_property_ids UUID[])
RETURNS TABLE (property_id UUID, buyers INT)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF cardinality(p_property_ids) > 50 THEN
    RAISE EXCEPTION 'validation.failed' USING DETAIL = 'match_counts takes at most 50 property ids';
  END IF;

  RETURN QUERY
  SELECT p.id, count(*)::INT
  FROM properties p
  JOIN listings l
    ON l.property_id = p.id AND l.agency_id = p.agency_id AND l.status IN ('active', 'reserved')
  JOIN opportunities o
    ON o.agency_id = p.agency_id
   AND o.status IN ('active', 'nurture')
   AND o.type = CASE l.offer_type WHEN 'sale' THEN 'buyer' ELSE 'tenant' END
  JOIN requirements r
    ON r.opportunity_id = o.id AND r.agency_id = o.agency_id
  LEFT JOIN opportunity_properties op
    ON op.opportunity_id = o.id AND op.property_id = p.id AND op.agency_id = p.agency_id
  CROSS JOIN LATERAL (SELECT match_evaluate(r, p, l) AS ev) e
  WHERE p.id = ANY (p_property_ids)
    AND p.agency_id = current_agency_id()
    AND p.status = 'active'
    AND op.id IS NULL
    AND (e.ev->>'listed')::BOOLEAN
  GROUP BY p.id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.match_counts(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_counts(UUID[]) TO authenticated;
