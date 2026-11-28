-- ==============================================================================
-- data-history, Task 9 (AD-068, FR-TEM-09): deactivating a member hands over their open work.
-- deactivate_member(p_membership_id, p_hand_to_user_id), one transaction:
--   * the caller is an owner of the agency (FR-TEM-03, as RLS owners_can_update_memberships);
--   * the member is in the caller's agency, active, not the caller, and not the last owner;
--   * p_hand_to_user_id is another active member of the agency, or NULL (keep the work);
--   * moves the open work (active deals, new/contacted inquiries, active properties, pending
--     tasks) to that member, deactivates the membership and returns the counts per kind.
-- app.audit_reason = 'member_deactivated' while it moves, so every assignment row says why
-- (audit_assignment_metadata); cleared before it returns.
-- SECURITY INVOKER: an owner's RLS already allows each write, so RLS stays a second check.
-- Errors are i18n keys (RPCs don't see the locale).
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.deactivate_member(
  p_membership_id   UUID,
  p_hand_to_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency     UUID := current_agency_id();
  v_member     agency_memberships;
  v_deals      INT := 0;
  v_inquiries  INT := 0;
  v_properties INT := 0;
  v_tasks      INT := 0;
BEGIN
  IF v_agency IS NULL OR COALESCE(current_user_role(), '') <> 'owner' THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;

  -- Locked, so two owners can't deactivate (or hand over) the same member at once.
  SELECT * INTO v_member FROM agency_memberships
  WHERE id = p_membership_id AND agency_id = v_agency
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_member.user_id = (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'errors.members.deactivate_self';
  END IF;
  IF v_member.status <> 'active' THEN
    RAISE EXCEPTION 'errors.members.not_active';
  END IF;
  -- Unreachable while the caller must be another active owner; kept as the rule's guard.
  IF v_member.role = 'owner' AND NOT EXISTS (
    SELECT 1 FROM agency_memberships
    WHERE agency_id = v_agency AND role = 'owner' AND status = 'active' AND id <> v_member.id
  ) THEN
    RAISE EXCEPTION 'errors.members.last_owner';
  END IF;

  IF p_hand_to_user_id IS NOT NULL THEN
    IF p_hand_to_user_id = v_member.user_id OR NOT EXISTS (
      SELECT 1 FROM agency_memberships
      WHERE agency_id = v_agency AND user_id = p_hand_to_user_id AND status = 'active'
    ) THEN
      RAISE EXCEPTION 'errors.members.hand_to_invalid';
    END IF;

    PERFORM set_config('app.audit_reason', 'member_deactivated', true);

    UPDATE opportunities SET assigned_to = p_hand_to_user_id
    WHERE agency_id = v_agency AND assigned_to = v_member.user_id AND status = 'active';
    GET DIAGNOSTICS v_deals = ROW_COUNT;

    UPDATE inquiries SET assigned_to = p_hand_to_user_id
    WHERE agency_id = v_agency AND assigned_to = v_member.user_id AND status IN ('new', 'contacted');
    GET DIAGNOSTICS v_inquiries = ROW_COUNT;

    UPDATE properties SET assigned_to = p_hand_to_user_id
    WHERE agency_id = v_agency AND assigned_to = v_member.user_id AND status = 'active';
    GET DIAGNOSTICS v_properties = ROW_COUNT;

    UPDATE tasks SET assigned_to = p_hand_to_user_id
    WHERE agency_id = v_agency AND assigned_to = v_member.user_id AND status = 'pending';
    GET DIAGNOSTICS v_tasks = ROW_COUNT;

    PERFORM set_config('app.audit_reason', '', true);
  END IF;

  UPDATE agency_memberships SET status = 'deactivated' WHERE id = v_member.id;

  RETURN jsonb_build_object(
    'deals', v_deals, 'inquiries', v_inquiries, 'properties', v_properties, 'tasks', v_tasks
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.deactivate_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deactivate_member(UUID, UUID) TO authenticated;
