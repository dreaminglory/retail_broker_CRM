-- ==============================================================================
-- data-history, Phase 5 review (AD-068 as amended): bulk_update_opportunities
--   * "updated" counts the deals actually changed; an active deal that already had that owner
--     or stage is "unchanged" (it gets no history entry either); closed deals stay "skipped";
--   * Add task on a deal with no owner gives the task to the caller, so it lands on someone's
--     Today instead of nobody's.
-- Same body as 20261128000011 otherwise; grants restated.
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
  v_ids      UUID[];
  v_found    INT;
  v_active   INT;
  v_changed  INT := 0;
  v_owner    UUID;
  v_stage    UUID;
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
    BEGIN
      v_owner := (p_change ->> 'assigned_to')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'errors.bulk.invalid_change';
    END;
    IF v_owner IS NULL OR NOT EXISTS (
      SELECT 1 FROM agency_memberships
      WHERE agency_id = v_agency AND user_id = v_owner AND status = 'active'
    ) THEN
      RAISE EXCEPTION 'errors.assignee_not_member';
    END IF;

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
    IF v_stage IS NULL OR NOT EXISTS (
      SELECT 1 FROM stages WHERE id = v_stage AND agency_id = v_agency
    ) THEN
      RAISE EXCEPTION 'errors.bulk.stage_invalid';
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

    INSERT INTO tasks (agency_id, opportunity_id, title, task_type, due_at, assigned_to, created_by, status)
    SELECT v_agency, o.id, v_title, v_type, v_due, COALESCE(o.assigned_to, (SELECT auth.uid())), (SELECT auth.uid()), 'pending'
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
