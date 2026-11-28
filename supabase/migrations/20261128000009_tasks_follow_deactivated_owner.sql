-- ==============================================================================
-- data-history, Task 11 (AD-068 as amended, spec rule 12, A4): when a deal whose owner is
-- deactivated in its agency gets a new owner, that owner's pending tasks on the deal go with it.
-- A trigger rather than service code, so every path (deal page, Exceptions, bulk change) does it
-- in the same transaction as the reassignment. Tasks of an active previous owner stay theirs, as
-- before; unassigning moves nothing. During deactivate_member the leaver is still active while
-- deals move (the RPC moves their tasks itself), so nothing moves twice.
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

  IF EXISTS (
    SELECT 1 FROM agency_memberships
    WHERE agency_id = NEW.agency_id AND user_id = OLD.assigned_to AND status = 'deactivated'
  ) THEN
    UPDATE tasks SET assigned_to = NEW.assigned_to
    WHERE agency_id = NEW.agency_id
      AND opportunity_id = NEW.id
      AND assigned_to = OLD.assigned_to
      AND status = 'pending';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.tasks_follow_deactivated_owner() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_tasks_follow_deactivated_owner
  AFTER UPDATE OF assigned_to ON opportunities
  FOR EACH ROW
  WHEN (OLD.assigned_to IS DISTINCT FROM NEW.assigned_to)
  EXECUTE FUNCTION tasks_follow_deactivated_owner();
