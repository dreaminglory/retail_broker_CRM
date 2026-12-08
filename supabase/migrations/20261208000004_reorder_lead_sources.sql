-- 20261208000004_reorder_lead_sources.sql
-- app-polish review fix (FR-SRC-03): the lead-source order is saved in one statement, so a failure
-- leaves the old order whole instead of half of the new one.
--
-- reorder_lead_sources(p_ids) gives each id its position (0, 1, …). Every id must be a source of
-- the caller's agency, each once, or nothing changes. INVOKER: RLS on lead_sources applies; the
-- role check is explicit so a broker gets a refusal, not a silent no-op.

CREATE OR REPLACE FUNCTION public.reorder_lead_sources(p_ids UUID[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user_role() IS DISTINCT FROM 'owner' AND current_user_role() IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;
  IF coalesce(cardinality(p_ids), 0) = 0 OR cardinality(p_ids) > 200
     OR cardinality(p_ids) <> (SELECT count(DISTINCT id) FROM unnest(p_ids) AS id) THEN
    RAISE EXCEPTION 'validation.failed';
  END IF;
  IF (SELECT count(*) FROM lead_sources WHERE id = ANY (p_ids) AND agency_id = current_agency_id())
     <> cardinality(p_ids) THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;

  UPDATE lead_sources ls
  SET sort_order = o.position - 1
  FROM unnest(p_ids) WITH ORDINALITY AS o(id, position)
  WHERE ls.id = o.id
    AND ls.agency_id = current_agency_id()
    AND ls.sort_order IS DISTINCT FROM o.position - 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reorder_lead_sources(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_lead_sources(UUID[]) TO authenticated;
