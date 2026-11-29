-- ==============================================================================
-- data-history, module review fixes (AD-068 as amended):
--   bulk_update_opportunities
--     * Add task on a deal whose owner isn't an active member (none, or deactivated) gives the
--       task to the caller, so it lands on someone's Today (000012 covered only "no owner");
--     * a terminal stage is refused (errors.bulk.stage_terminal): closing stays the close
--       dialog's job, so a bulk move can't leave an active deal in "Won" (closes known gap 1);
--     * takes the new owner's member lock before checking them, so a concurrent deactivate_member
--       either finishes first (and the owner is refused) or waits for this change and then hands
--       the deals on with the rest of the leaver's work.
--   deactivate_member
--     * takes the leaver's and the receiver's member locks, in key order, before any check, so
--       "deactivate A, give to B" and "deactivate B, give to A" at once can't hand work to a member
--       who is deactivated by then: the second waits, then finds the receiver gone.
-- The member lock is a transaction advisory lock on (hashtext('agency_member'), hashtext(user_id)),
-- not a row lock: FOR SHARE on agency_memberships would need its UPDATE policy, which managers
-- don't pass. Each RPC takes member locks before any row lock, so the two can't deadlock.
-- Bodies otherwise as in 20261128000012 and 20261128000008; grants restated.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.bulk_update_opportunities(
  p_ids    UUID[],
  p_change JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency   UUID := current_agency_id();
  v_caller   UUID := (SELECT auth.uid());
  v_ids      UUID[];
  v_found    INT;
  v_active   INT;
  v_changed  INT := 0;
  v_owner    UUID;
  v_stage    UUID;
  v_terminal BOOLEAN;
  v_title    TEXT;
  v_type     TEXT;
  v_due      TIMESTAMPTZ;
BEGIN
  IF v_agency IS NULL OR COALESCE(current_user_role(), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT id), '{}') INTO v_ids
  FROM unnest(COALESCE(p_ids, '{}')) AS id
  WHERE id IS NOT NULL;

  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'errors.bulk.empty';
  END IF;
  IF cardinality(v_ids) > 200 THEN
    RAISE EXCEPTION 'errors.bulk.too_many';
  END IF;

  IF p_change IS NULL OR jsonb_typeof(p_change) <> 'object'
     OR (SELECT count(*) FROM jsonb_object_keys(p_change)) <> 1
     OR NOT (p_change ?| ARRAY['assigned_to', 'stage_id', 'task']) THEN
    RAISE EXCEPTION 'errors.bulk.invalid_change';
  END IF;

  -- The new owner first: locked, so they can't be deactivated between this check and the write.
  IF p_change ? 'assigned_to' THEN
    BEGIN
      v_owner := (p_change ->> 'assigned_to')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'errors.bulk.invalid_change';
    END;
    IF v_owner IS NULL THEN
      RAISE EXCEPTION 'errors.assignee_not_member';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('agency_member'), hashtext(v_owner::text));
    IF NOT EXISTS (
      SELECT 1 FROM agency_memberships
      WHERE agency_id = v_agency AND user_id = v_owner AND status = 'active'
    ) THEN
      RAISE EXCEPTION 'errors.assignee_not_member';
    END IF;
  END IF;

  -- Locked, so a concurrent close or reassignment can't slip between the count and the write.
  PERFORM 1 FROM opportunities
  WHERE id = ANY (v_ids) AND agency_id = v_agency
  FOR UPDATE;
  GET DIAGNOSTICS v_found = ROW_COUNT;

  IF v_found <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;

  SELECT count(*) INTO v_active FROM opportunities
  WHERE id = ANY (v_ids) AND agency_id = v_agency AND status = 'active';

  IF p_change ? 'assigned_to' THEN
    UPDATE opportunities SET assigned_to = v_owner
    WHERE id = ANY (v_ids) AND agency_id = v_agency AND status = 'active'
      AND assigned_to IS DISTINCT FROM v_owner;
    GET DIAGNOSTICS v_changed = ROW_COUNT;

  ELSIF p_change ? 'stage_id' THEN
    BEGIN
      v_stage := (p_change ->> 'stage_id')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'errors.bulk.invalid_change';
    END;
    SELECT is_terminal INTO v_terminal FROM stages WHERE id = v_stage AND agency_id = v_agency;
    IF v_stage IS NULL OR NOT FOUND THEN
      RAISE EXCEPTION 'errors.bulk.stage_invalid';
    END IF;
    IF v_terminal THEN
      RAISE EXCEPTION 'errors.bulk.stage_terminal';
    END IF;

    UPDATE opportunities SET stage_id = v_stage
    WHERE id = ANY (v_ids) AND agency_id = v_agency AND status = 'active'
      AND stage_id IS DISTINCT FROM v_stage;
    GET DIAGNOSTICS v_changed = ROW_COUNT;

  ELSE
    IF jsonb_typeof(p_change -> 'task') <> 'object' THEN
      RAISE EXCEPTION 'errors.bulk.invalid_change';
    END IF;
    v_title := btrim(p_change -> 'task' ->> 'title');
    v_type  := p_change -> 'task' ->> 'task_type';
    IF v_title IS NULL OR v_title = '' OR length(v_title) > 300
       OR v_type IS NULL OR v_type NOT IN ('call', 'follow_up', 'viewing', 'meeting', 'email', 'other') THEN
      RAISE EXCEPTION 'errors.bulk.invalid_change';
    END IF;
    BEGIN
      v_due := (p_change -> 'task' ->> 'due_at')::TIMESTAMPTZ;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
      RAISE EXCEPTION 'errors.bulk.invalid_change';
    END;
    IF v_due IS NULL THEN
      RAISE EXCEPTION 'errors.bulk.invalid_change';
    END IF;

    -- The deal's owner when they are an active member; otherwise (none, or deactivated) the caller.
    INSERT INTO tasks (agency_id, opportunity_id, title, task_type, due_at, assigned_to, created_by, status)
    SELECT v_agency, o.id, v_title, v_type, v_due,
           CASE WHEN EXISTS (
                  SELECT 1 FROM agency_memberships m
                  WHERE m.agency_id = v_agency AND m.user_id = o.assigned_to AND m.status = 'active'
                ) THEN o.assigned_to ELSE v_caller END,
           v_caller, 'pending'
    FROM opportunities o
    WHERE o.id = ANY (v_ids) AND o.agency_id = v_agency AND o.status = 'active';
    GET DIAGNOSTICS v_changed = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'updated', v_changed, 'unchanged', v_active - v_changed, 'skipped', v_found - v_active
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.bulk_update_opportunities(UUID[], JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_update_opportunities(UUID[], JSONB) TO authenticated;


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
  v_leaver     UUID;
  v_key_a      INT;
  v_key_b      INT;
  v_deals      INT := 0;
  v_inquiries  INT := 0;
  v_properties INT := 0;
  v_tasks      INT := 0;
BEGIN
  IF v_agency IS NULL OR COALESCE(current_user_role(), '') <> 'owner' THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;

  SELECT user_id INTO v_leaver FROM agency_memberships
  WHERE id = p_membership_id AND agency_id = v_agency;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;

  -- The leaver's and the receiver's member locks, lower key first, before any check: two owners
  -- can't hand work to each other's leaver, nor a bulk change give deals to a member mid-leave.
  v_key_a := hashtext(v_leaver::text);
  v_key_b := hashtext(COALESCE(p_hand_to_user_id, v_leaver)::text);
  PERFORM pg_advisory_xact_lock(hashtext('agency_member'), LEAST(v_key_a, v_key_b));
  IF v_key_a <> v_key_b THEN
    PERFORM pg_advisory_xact_lock(hashtext('agency_member'), GREATEST(v_key_a, v_key_b));
  END IF;

  -- Locked, so two owners can't deactivate the same member at once; read after the member locks.
  SELECT * INTO v_member FROM agency_memberships
  WHERE id = p_membership_id AND agency_id = v_agency
  FOR UPDATE;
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
