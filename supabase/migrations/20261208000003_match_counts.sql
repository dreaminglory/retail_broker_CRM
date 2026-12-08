-- 20261208000003_match_counts.sql
-- app-polish, Task 7 (spec app-polish rule 7, FR-PRP-14): the Купувачи column of /properties.
--
-- match_counts(p_property_ids) gives, for each listed property, the number of rows its matches
-- section shows by default: open buyer/tenant deals with a requirement that fit one of the
-- property's open listings and are not linked to it yet. It counts private.deal_match_rows, the
-- one place the deal x listing join lives (20261108000003): match_evaluate decides, after the
-- view's pre-filter drops pairs a must-have already rules out. Calling match_evaluate on every
-- pair took ~4.6 s for a page of 50 at 2,000 deals (scripts/app-polish/match-counts-scale.sql).
-- Same deals as match_opportunities with p_include_linked = false; 115-app-polish-lists.sql
-- compares the two for every seeded property. Properties without a match are left out (the
-- caller reads them as 0). One call per page of rows, at most 50 ids. Read-time (AD-069).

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
  SELECT d.property_id, count(*)::INT
  FROM private.deal_match_rows d
  WHERE d.property_id = ANY (p_property_ids)
    AND d.is_new
  GROUP BY d.property_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.match_counts(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_counts(UUID[]) TO authenticated;
