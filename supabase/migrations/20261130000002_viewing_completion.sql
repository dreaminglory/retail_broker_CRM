-- 20261130000002_viewing_completion.sql
-- spec: property-deals, Task 4 (AD-073). Completing and cancelling a viewing, and L13 on viewings.
--
--   complete_viewing(viewing, done | no_show, interest, feedback)  viewing first, then its task
--   cancel_viewing(viewing, reason)                                viewing first, then its task
--   trg_viewing_marks_viewed                                       done: candidate → viewed
--   mark_property_viewed                                           skips a task that has a viewing
--
-- The task outcomes are i18n keys (viewings.outcome.done | noShow | cancelled): the viewing's own
-- feedback shows on the timeline from its audit row. Refusals:
--   errors.not_found                  no such viewing in the caller's agency
--   errors.viewing.status             complete_viewing takes done or no_show only
--   errors.viewing.interest_required  done without an interest
--   errors.viewing.closed             the viewing isn't scheduled any more
--   errors.viewing.feedback           feedback over 2,000 or a reason over 500 characters

-- ── L13 on viewings ──────────────────────────────────────────────────────────
-- candidate → viewed; a missing link (removed by hand since scheduling) comes back as viewed on a
-- buyer or tenant deal of an active property; offered, rejected and selected links never move.

CREATE OR REPLACE FUNCTION public.viewing_marks_viewed()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  UPDATE opportunity_properties
  SET status = 'viewed'
  WHERE opportunity_id = NEW.opportunity_id
    AND property_id = NEW.property_id
    AND agency_id = NEW.agency_id
    AND status = 'candidate';

  IF FOUND OR EXISTS (
    SELECT 1 FROM opportunity_properties
    WHERE opportunity_id = NEW.opportunity_id AND property_id = NEW.property_id
  ) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM opportunities
    WHERE id = NEW.opportunity_id AND agency_id = NEW.agency_id AND type IN ('buyer', 'tenant')
  ) AND EXISTS (
    SELECT 1 FROM properties
    WHERE id = NEW.property_id AND agency_id = NEW.agency_id AND status = 'active'
  ) THEN
    INSERT INTO opportunity_properties (agency_id, opportunity_id, property_id, relation, status, source, created_by)
    VALUES (NEW.agency_id, NEW.opportunity_id, NEW.property_id, 'candidate', 'viewed', 'viewing', (SELECT auth.uid()))
    ON CONFLICT (opportunity_id, property_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.viewing_marks_viewed() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_viewing_marks_viewed
  AFTER UPDATE OF status ON viewings
  FOR EACH ROW
  WHEN (NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done')
  EXECUTE FUNCTION viewing_marks_viewed();

-- The task trigger keeps L13 for viewing tasks without a viewing (from before the module, or a
-- direct writer: L16 is not a CHECK). A task with a viewing is the viewing's business: a no-show
-- completes its task and must not mark the property viewed (plan answer 2). Body as in
-- 20261106000001 plus the first check; the trigger and the revoked grants carry over.
CREATE OR REPLACE FUNCTION public.mark_property_viewed()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_type TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM viewings WHERE task_id = NEW.id AND agency_id = NEW.agency_id) THEN
    RETURN NEW;
  END IF;

  UPDATE opportunity_properties
  SET status = 'viewed'
  WHERE opportunity_id = NEW.opportunity_id
    AND property_id = NEW.property_id
    AND agency_id = NEW.agency_id
    AND status = 'candidate';

  IF FOUND OR EXISTS (
    SELECT 1 FROM opportunity_properties
    WHERE opportunity_id = NEW.opportunity_id AND property_id = NEW.property_id
  ) THEN
    RETURN NEW;
  END IF;

  SELECT type INTO v_type FROM opportunities WHERE id = NEW.opportunity_id AND agency_id = NEW.agency_id;

  IF v_type IN ('buyer', 'tenant') AND EXISTS (
    SELECT 1 FROM properties
    WHERE id = NEW.property_id AND agency_id = NEW.agency_id AND status = 'active'
  ) THEN
    INSERT INTO opportunity_properties (agency_id, opportunity_id, property_id, relation, status, source, created_by)
    VALUES (NEW.agency_id, NEW.opportunity_id, NEW.property_id, 'candidate', 'viewed', 'viewing', (SELECT auth.uid()))
    ON CONFLICT (opportunity_id, property_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- ── complete_viewing ─────────────────────────────────────────────────────────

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
  UPDATE viewings
  SET status = p_status,
      interest = CASE WHEN p_status = 'done' THEN p_interest END,
      feedback = v_feedback
  WHERE id = v_viewing.id;

  UPDATE tasks
  SET status = 'completed',
      outcome = CASE WHEN p_status = 'done' THEN 'viewings.outcome.done' ELSE 'viewings.outcome.noShow' END,
      completed_at = now()
  WHERE id = v_viewing.task_id AND agency_id = v_agency AND status = 'pending';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.complete_viewing(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_viewing(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- ── cancel_viewing ───────────────────────────────────────────────────────────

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

  UPDATE viewings SET status = 'cancelled', cancel_reason = v_reason WHERE id = v_viewing.id;

  UPDATE tasks
  SET status = 'cancelled', outcome = 'viewings.outcome.cancelled'
  WHERE id = v_viewing.task_id AND agency_id = v_agency AND status = 'pending';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cancel_viewing(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_viewing(UUID, TEXT) TO authenticated;
