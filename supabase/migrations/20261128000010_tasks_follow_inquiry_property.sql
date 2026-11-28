-- ==============================================================================
-- data-history, review fix (AD-068 as amended): an inquiry or property reassigned from a member
-- deactivated in its agency takes that member's pending tasks on it too, like a deal (…09).
-- Without it a "Keep it with them" left tasks on inquiries and properties with nobody able to
-- move them from Exceptions. Same function for all three tables; the link column follows
-- TG_TABLE_NAME. Tasks of an active previous owner stay theirs; unassigning moves nothing.
-- SECURITY INVOKER: the caller may already update the agency's tasks under RLS.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.tasks_follow_deactivated_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.assigned_to IS NULL OR NEW.assigned_to IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM agency_memberships
    WHERE agency_id = NEW.agency_id AND user_id = OLD.assigned_to AND status = 'deactivated'
  ) THEN
    RETURN NEW;
  END IF;

  UPDATE tasks SET assigned_to = NEW.assigned_to
  WHERE agency_id = NEW.agency_id
    AND assigned_to = OLD.assigned_to
    AND status = 'pending'
    AND CASE TG_TABLE_NAME
          WHEN 'opportunities' THEN opportunity_id = NEW.id
          WHEN 'inquiries'     THEN inquiry_id = NEW.id
          WHEN 'properties'    THEN property_id = NEW.id
        END;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.tasks_follow_deactivated_owner() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_tasks_follow_deactivated_owner
  AFTER UPDATE OF assigned_to ON inquiries
  FOR EACH ROW
  WHEN (OLD.assigned_to IS DISTINCT FROM NEW.assigned_to)
  EXECUTE FUNCTION tasks_follow_deactivated_owner();

CREATE TRIGGER trg_tasks_follow_deactivated_owner
  AFTER UPDATE OF assigned_to ON properties
  FOR EACH ROW
  WHEN (OLD.assigned_to IS DISTINCT FROM NEW.assigned_to)
  EXECUTE FUNCTION tasks_follow_deactivated_owner();
