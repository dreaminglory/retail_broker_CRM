-- 20261130000005_viewing_review_fixes.sql
-- spec: property-deals, Phase 1 checkpoint review (AD-073).
--
--   1. A viewing's outcome (status, interest, feedback, cancel reason, completion time) is written
--      only by complete_viewing, cancel_viewing and the task sync. They set the transaction-local
--      flag app.viewing_outcome around their write; guard_viewing_write refuses an outcome change
--      without it (errors.viewing.complete_through_viewing), so a direct UPDATE can't finish a
--      viewing and leave its task pending (V3).
--   2. schedule_viewing: NULL attendees means the deal's primary contact as client; [] means
--      nobody; anything that isn't a list is refused (errors.viewing.attendee).
--   3. schedule_viewing refuses a closed deal (won, lost, archived: errors.viewing.deal_closed) and
--      a property the deal rejected (errors.viewing.link_rejected) (V4).
--   4. A member attendee is an active member of the viewing's agency, on any insert or update
--      (trigger, errors.assignee_not_member); schedule_viewing no longer checks it itself (V5).
--
-- Every function body is the previous one (20261130000001…03) plus the change above; triggers and
-- grants carry over.

-- ── 1. The outcome goes through the viewing RPCs ─────────────────────────────

CREATE OR REPLACE FUNCTION public.guard_viewing_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_task tasks;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.migrated THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_task FROM tasks WHERE id = NEW.task_id AND agency_id = NEW.agency_id;

  IF TG_OP = 'INSERT' THEN
    IF v_task.id IS NULL
       OR v_task.task_type IS DISTINCT FROM 'viewing'
       OR v_task.status IS DISTINCT FROM 'pending'
       OR v_task.opportunity_id IS DISTINCT FROM NEW.opportunity_id
       OR v_task.property_id IS DISTINCT FROM NEW.property_id
       OR v_task.due_at IS NULL THEN
      RAISE EXCEPTION 'errors.viewing.task_locked';
    END IF;
    NEW.scheduled_at := v_task.due_at;
    NEW.assigned_to := v_task.assigned_to;
    NEW.status := 'scheduled';
    NEW.interest := NULL;
    NEW.completed_at := NULL;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'scheduled' THEN
    RAISE EXCEPTION 'errors.viewing.closed';
  END IF;
  IF NEW.scheduled_at IS DISTINCT FROM v_task.due_at
     OR NEW.assigned_to IS DISTINCT FROM v_task.assigned_to THEN
    RAISE EXCEPTION 'errors.viewing.move_through_task';
  END IF;
  IF (NEW.status, NEW.interest, NEW.feedback, NEW.cancel_reason, NEW.completed_at)
       IS DISTINCT FROM (OLD.status, OLD.interest, OLD.feedback, OLD.cancel_reason, OLD.completed_at)
     AND COALESCE(current_setting('app.viewing_outcome', true), '') <> 'rpc' THEN
    RAISE EXCEPTION 'errors.viewing.complete_through_viewing';
  END IF;
  IF NEW.status IN ('done', 'no_show') THEN
    NEW.completed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_viewing_from_task()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_viewing viewings;
BEGIN
  SELECT * INTO v_viewing FROM viewings WHERE task_id = NEW.id AND agency_id = NEW.agency_id;
  IF v_viewing.id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
     OR NEW.property_id IS DISTINCT FROM OLD.property_id
     OR NEW.task_type IS DISTINCT FROM OLD.task_type
     OR NEW.due_at IS NULL
     OR (OLD.status <> 'pending' AND NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'errors.viewing.task_locked';
  END IF;

  IF v_viewing.status <> 'scheduled' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'completed' AND OLD.status = 'pending' THEN
    RAISE EXCEPTION 'errors.viewing.complete_through_viewing';
  END IF;

  IF NEW.due_at IS DISTINCT FROM OLD.due_at OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    UPDATE viewings
    SET scheduled_at = NEW.due_at, assigned_to = NEW.assigned_to
    WHERE id = v_viewing.id;
  END IF;

  IF NEW.status = 'cancelled' AND OLD.status = 'pending' THEN
    PERFORM set_config('app.viewing_outcome', 'rpc', true);
    UPDATE viewings
    SET status = 'cancelled', cancel_reason = COALESCE(cancel_reason, NULLIF(btrim(NEW.outcome), ''))
    WHERE id = v_viewing.id;
    PERFORM set_config('app.viewing_outcome', '', true);
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_viewing(
  p_viewing_id UUID,
  p_status     TEXT,
  p_interest   TEXT,
  p_feedback   TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency   UUID := current_agency_id();
  v_viewing  viewings;
  v_feedback TEXT := NULLIF(btrim(p_feedback), '');
BEGIN
  SELECT * INTO v_viewing FROM viewings WHERE id = p_viewing_id AND agency_id = v_agency FOR UPDATE;
  IF v_viewing.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('done', 'no_show') THEN
    RAISE EXCEPTION 'errors.viewing.status';
  END IF;
  IF v_viewing.status <> 'scheduled' THEN
    RAISE EXCEPTION 'errors.viewing.closed';
  END IF;
  IF p_status = 'done' AND (p_interest IS NULL OR p_interest NOT IN ('high', 'medium', 'low', 'none')) THEN
    RAISE EXCEPTION 'errors.viewing.interest_required';
  END IF;
  IF v_feedback IS NOT NULL AND char_length(v_feedback) > 2000 THEN
    RAISE EXCEPTION 'errors.viewing.feedback';
  END IF;

  -- The viewing first: the task sync then lets its task complete (V3).
  PERFORM set_config('app.viewing_outcome', 'rpc', true);
  UPDATE viewings
  SET status = p_status,
      interest = CASE WHEN p_status = 'done' THEN p_interest END,
      feedback = v_feedback
  WHERE id = v_viewing.id;
  PERFORM set_config('app.viewing_outcome', '', true);

  UPDATE tasks
  SET status = 'completed',
      outcome = CASE WHEN p_status = 'done' THEN 'viewings.outcome.done' ELSE 'viewings.outcome.noShow' END,
      completed_at = now()
  WHERE id = v_viewing.task_id AND agency_id = v_agency AND status = 'pending';
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_viewing(
  p_viewing_id UUID,
  p_reason     TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency  UUID := current_agency_id();
  v_viewing viewings;
  v_reason  TEXT := NULLIF(btrim(p_reason), '');
BEGIN
  SELECT * INTO v_viewing FROM viewings WHERE id = p_viewing_id AND agency_id = v_agency FOR UPDATE;
  IF v_viewing.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_viewing.status <> 'scheduled' THEN
    RAISE EXCEPTION 'errors.viewing.closed';
  END IF;
  IF v_reason IS NOT NULL AND char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'errors.viewing.feedback';
  END IF;

  PERFORM set_config('app.viewing_outcome', 'rpc', true);
  UPDATE viewings SET status = 'cancelled', cancel_reason = v_reason WHERE id = v_viewing.id;
  PERFORM set_config('app.viewing_outcome', '', true);

  UPDATE tasks
  SET status = 'cancelled', outcome = 'viewings.outcome.cancelled'
  WHERE id = v_viewing.task_id AND agency_id = v_agency AND status = 'pending';
END;
$$;

-- ── 4. Member attendees are members (before schedule_viewing, which relies on it) ──

CREATE OR REPLACE FUNCTION public.guard_viewing_attendee_member()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM agency_memberships
    WHERE agency_id = NEW.agency_id AND user_id = NEW.user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'errors.assignee_not_member';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_viewing_attendee_member() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_guard_viewing_attendee_member
  BEFORE INSERT OR UPDATE OF user_id ON viewing_attendees
  FOR EACH ROW EXECUTE FUNCTION guard_viewing_attendee_member();

-- ── 2 and 3. schedule_viewing ────────────────────────────────────────────────
-- p_attendees: NULL adds the deal's primary contact as `client`; [] adds nobody; otherwise a list
-- of {"contact_id": uuid} | {"user_id": uuid} with "role": client|owner|co_broker|other.

CREATE OR REPLACE FUNCTION public.schedule_viewing(
  p_opportunity_id UUID,
  p_property_id    UUID,
  p_scheduled_at   TIMESTAMPTZ,
  p_duration       INT,
  p_assigned_to    UUID,
  p_attendees      JSONB,
  p_title          TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency   UUID := current_agency_id();
  v_user     UUID := (SELECT auth.uid());
  v_deal     opportunities;
  v_status   TEXT;
  v_assignee UUID := COALESCE(p_assigned_to, (SELECT auth.uid()));
  v_title    TEXT := NULLIF(btrim(p_title), '');
  v_task_id  UUID;
  v_id       UUID;
  v_item     JSONB;
  v_contact  UUID;
  v_member   UUID;
BEGIN
  IF v_agency IS NULL THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;

  SELECT * INTO v_deal FROM opportunities WHERE id = p_opportunity_id AND agency_id = v_agency;
  IF v_deal.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_deal.type NOT IN ('buyer', 'tenant') THEN
    RAISE EXCEPTION 'errors.viewing.deal_type';
  END IF;
  IF v_deal.status NOT IN ('active', 'nurture') THEN
    RAISE EXCEPTION 'errors.viewing.deal_closed';
  END IF;

  SELECT status INTO v_status FROM properties WHERE id = p_property_id AND agency_id = v_agency;
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_status = 'archived' THEN
    RAISE EXCEPTION 'properties.errors.archived';
  END IF;

  IF EXISTS (
    SELECT 1 FROM opportunity_properties
    WHERE opportunity_id = p_opportunity_id AND property_id = p_property_id
      AND agency_id = v_agency AND status = 'rejected'
  ) THEN
    RAISE EXCEPTION 'errors.viewing.link_rejected';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM listings
    WHERE property_id = p_property_id AND agency_id = v_agency
      AND status IN ('active', 'reserved')
      AND offer_type = CASE v_deal.type WHEN 'buyer' THEN 'sale' ELSE 'rent' END
  ) THEN
    RAISE EXCEPTION 'errors.viewing.no_open_listing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM agency_memberships
    WHERE agency_id = v_agency AND user_id = v_assignee AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'errors.assignee_not_member';
  END IF;

  IF v_title IS NULL THEN
    RAISE EXCEPTION 'errors.viewing.title';
  END IF;

  IF p_attendees IS NOT NULL AND jsonb_typeof(p_attendees) <> 'array' THEN
    RAISE EXCEPTION 'errors.viewing.attendee';
  END IF;

  INSERT INTO opportunity_properties (agency_id, opportunity_id, property_id, relation, status, source, created_by)
  VALUES (v_agency, p_opportunity_id, p_property_id, 'candidate', 'candidate', 'viewing', v_user)
  ON CONFLICT (opportunity_id, property_id) DO NOTHING;

  INSERT INTO tasks (agency_id, opportunity_id, contact_id, property_id, title, task_type, due_at, assigned_to, created_by)
  VALUES (v_agency, p_opportunity_id, v_deal.primary_contact_id, p_property_id, v_title, 'viewing',
          p_scheduled_at, v_assignee, v_user)
  RETURNING id INTO v_task_id;

  INSERT INTO viewings (agency_id, opportunity_id, property_id, task_id, scheduled_at, duration_minutes, assigned_to, created_by)
  VALUES (v_agency, p_opportunity_id, p_property_id, v_task_id, p_scheduled_at, COALESCE(p_duration, 45), v_assignee, v_user)
  RETURNING id INTO v_id;

  IF p_attendees IS NULL THEN
    IF v_deal.primary_contact_id IS NOT NULL THEN
      INSERT INTO viewing_attendees (agency_id, viewing_id, contact_id, role)
      VALUES (v_agency, v_id, v_deal.primary_contact_id, 'client');
    END IF;
    RETURN v_id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_attendees) LOOP
    BEGIN
      v_contact := NULLIF(v_item ->> 'contact_id', '')::UUID;
      v_member := NULLIF(v_item ->> 'user_id', '')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'errors.viewing.attendee';
    END;
    IF (v_contact IS NULL) = (v_member IS NULL)
       OR COALESCE(v_item ->> 'role', '') NOT IN ('client', 'owner', 'co_broker', 'other') THEN
      RAISE EXCEPTION 'errors.viewing.attendee';
    END IF;
    IF v_contact IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM contacts WHERE id = v_contact AND agency_id = v_agency
    ) THEN
      RAISE EXCEPTION 'errors.not_found';
    END IF;

    -- A member attendee is checked by trg_guard_viewing_attendee_member.
    INSERT INTO viewing_attendees (agency_id, viewing_id, contact_id, user_id, role)
    VALUES (v_agency, v_id, v_contact, v_member, v_item ->> 'role')
    ON CONFLICT DO NOTHING;
  END LOOP;

  RETURN v_id;
END;
$$;
