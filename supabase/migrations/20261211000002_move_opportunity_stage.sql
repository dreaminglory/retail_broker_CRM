-- manager-insight (spec/manager-insight.md "Board close"), Task 6. AD-084: closing a deal moves it
-- to a terminal stage. One RPC moves a deal between stages and, for a terminal stage, closes it in
-- the same statement, so a deal in a Won stage is never left `active` by the board or the deal
-- page's close.
--
-- SECURITY INVOKER: RLS on opportunities and stages still applies. The rights check below is the
-- board's rule (the deal's owner, or an owner/manager; founder, 2026-12-10). It is a product rule,
-- not a security boundary: RLS lets any member update the agency's deals, which the deal page's
-- stage select relies on (AD-084).

CREATE OR REPLACE FUNCTION public.move_opportunity_stage(
  p_opportunity_id UUID,
  p_stage_id       UUID,
  p_close          JSONB DEFAULT NULL
)
RETURNS opportunities
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency  UUID := current_agency_id();
  v_deal    opportunities;
  v_stage   stages;
  v_outcome TEXT;
  v_reason  TEXT;
BEGIN
  SELECT * INTO v_deal
    FROM opportunities
   WHERE id = p_opportunity_id AND agency_id = v_agency
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;

  IF current_user_role() NOT IN ('owner', 'manager')
     AND v_deal.assigned_to IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'errors.board.not_owner';
  END IF;

  IF v_deal.status <> 'active' THEN
    RAISE EXCEPTION 'errors.board.closed';
  END IF;

  SELECT * INTO v_stage FROM stages WHERE id = p_stage_id AND agency_id = v_agency;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'errors.board.stage_agency';
  END IF;

  IF NOT v_stage.is_terminal THEN
    UPDATE opportunities SET stage_id = v_stage.id
     WHERE id = v_deal.id
    RETURNING * INTO v_deal;
    RETURN v_deal;
  END IF;

  v_outcome := p_close->>'outcome';
  IF v_outcome IS DISTINCT FROM v_stage.terminal_type THEN
    RAISE EXCEPTION 'errors.board.close_mismatch';
  END IF;

  IF v_outcome = 'lost' THEN
    v_reason := NULLIF(btrim(p_close->>'lost_reason'), '');
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'errors.board.reason_required';
    END IF;
  END IF;

  UPDATE opportunities
     SET stage_id    = v_stage.id,
         status      = v_outcome,
         closed_at   = now(),
         lost_reason = v_reason
   WHERE id = v_deal.id
  RETURNING * INTO v_deal;
  RETURN v_deal;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.move_opportunity_stage(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_opportunity_stage(UUID, UUID, JSONB) TO authenticated;
