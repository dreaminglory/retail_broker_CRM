-- 20261130000003_viewing_backfill.sql
-- spec: property-deals, Task 5 (AD-073, FR-VIE-04). Viewing tasks from before the module become
-- viewing records, once each.
--
-- Every `viewing` task with a deal and a property gets one viewing (`migrated = true`, duration
-- 45, the task's time and broker): pending → scheduled, completed → done (the outcome as feedback
-- unless it is an i18n key; interest NULL, which only migrated rows may have; completed_at from
-- the task), cancelled → cancelled (the outcome as the reason, same rule). The deal's primary
-- contact attends as client. Each insert is audited as `created` with metadata.migrated = true;
-- the timelines hide those rows, since the task itself is already in the history.
--
-- Left as plain tasks: a viewing task without a property (as the spec says), and a pending one
-- without a due date, whose viewing would have no time (V2). Such a task completes as before,
-- and mark_property_viewed keeps L13 for it.
--
-- The backfill is a function so the pgTAP suite can run it on legacy tasks; no one is granted it.

-- A migrated row is inserted by the backfill only (members have no INSERT on `migrated`): it
-- keeps the status it maps to instead of starting `scheduled`. Body otherwise as in
-- 20261130000001; the trigger and the revoked grants carry over.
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
  IF NEW.status IN ('done', 'no_show') THEN
    NEW.completed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.backfill_viewings_from_tasks()
RETURNS INT
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  -- An outcome a trigger or RPC wrote as an i18n key (phoneLoop.cancelledByDismiss), not text.
  v_key   CONSTANT TEXT := '^[A-Za-z]+(\.[A-Za-z_]+)+$';
  v_count INT;
BEGIN
  WITH legacy AS (
    SELECT t.*
    FROM tasks t
    JOIN opportunities o ON o.id = t.opportunity_id AND o.agency_id = t.agency_id
    JOIN properties p ON p.id = t.property_id AND p.agency_id = t.agency_id
    WHERE t.task_type = 'viewing'
      AND NOT (t.status = 'pending' AND t.due_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM viewings v WHERE v.task_id = t.id)
  ),
  inserted AS (
    INSERT INTO viewings (
      agency_id, opportunity_id, property_id, task_id, scheduled_at, duration_minutes, assigned_to,
      status, interest, feedback, cancel_reason, completed_at, migrated, created_by, created_at
    )
    SELECT
      l.agency_id, l.opportunity_id, l.property_id, l.id,
      COALESCE(l.due_at, l.completed_at, l.created_at), 45, l.assigned_to,
      CASE l.status WHEN 'pending' THEN 'scheduled' WHEN 'completed' THEN 'done' ELSE 'cancelled' END,
      NULL,
      CASE WHEN l.status = 'completed' AND l.outcome !~ v_key THEN left(NULLIF(btrim(l.outcome), ''), 2000) END,
      CASE WHEN l.status = 'cancelled' AND l.outcome !~ v_key THEN left(NULLIF(btrim(l.outcome), ''), 500) END,
      CASE WHEN l.status = 'completed' THEN COALESCE(l.completed_at, l.updated_at) END,
      true, l.created_by, l.created_at
    FROM legacy l
    RETURNING id, agency_id, opportunity_id
  ),
  attendees AS (
    INSERT INTO viewing_attendees (agency_id, viewing_id, contact_id, role)
    SELECT i.agency_id, i.id, o.primary_contact_id, 'client'
    FROM inserted i
    JOIN opportunities o ON o.id = i.opportunity_id AND o.agency_id = i.agency_id
    JOIN contacts c ON c.id = o.primary_contact_id AND c.agency_id = i.agency_id
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM inserted;

  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.backfill_viewings_from_tasks() FROM PUBLIC, anon, authenticated;

SELECT public.backfill_viewings_from_tasks();
