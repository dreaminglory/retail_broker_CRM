-- 20261208000008_notifications_in_app.sql
-- app-polish FR-NTF-04..06, AD-076: in-app notifications for work someone else gives you.
-- Written only by the SECURITY DEFINER trigger function notify_assignment() on the four
-- assignable tables; members read their own rows and set read_at, nothing else. The text is
-- built at read time (i18n keys + the entity's current title), so nothing here is translated.

CREATE TABLE notifications (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id   UUID        NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        TEXT        NOT NULL CHECK (kind IN ('inquiry_assigned', 'deal_assigned', 'task_assigned', 'property_assigned')),
  entity_type TEXT        NOT NULL CHECK (entity_type IN ('inquiry', 'opportunity', 'task', 'property')),
  entity_id   UUID        NOT NULL,
  actor_id    UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at     TIMESTAMPTZ,
  CONSTRAINT notifications_kind_matches_entity CHECK (
    (kind, entity_type) IN (
      ('inquiry_assigned', 'inquiry'),
      ('deal_assigned', 'opportunity'),
      ('task_assigned', 'task'),
      ('property_assigned', 'property')
    )
  )
);

-- The bell: the unread count and the newest rows of one user.
CREATE INDEX idx_notifications_user_read_created ON notifications (user_id, read_at, created_at DESC);
CREATE INDEX idx_notifications_agency_id ON notifications (agency_id);
-- The 90-day purge of read rows (daily-digest cron).
CREATE INDEX idx_notifications_read_at ON notifications (read_at) WHERE read_at IS NOT NULL;

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;

-- Own rows in the active agency only: a manager can't read a broker's bell.
CREATE POLICY "notifications_select_own" ON notifications
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND agency_id = current_agency_id());

CREATE POLICY "notifications_update_own" ON notifications
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND agency_id = current_agency_id())
  WITH CHECK (user_id = (SELECT auth.uid()) AND agency_id = current_agency_id());

REVOKE ALL ON notifications FROM anon, authenticated;
GRANT SELECT ON notifications TO authenticated;
-- Marking read is the only change a member can make.
GRANT UPDATE (read_at) ON notifications TO authenticated;

-- ── Preferences ──────────────────────────────────────────────────────────────
-- A missing key means on; keys are the four kinds, values booleans.
ALTER TABLE profiles
  ADD COLUMN notification_prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT profiles_notification_prefs_shape CHECK (
    jsonb_typeof(notification_prefs) = 'object'
    AND (notification_prefs - ARRAY['inquiry_assigned', 'deal_assigned', 'task_assigned', 'property_assigned']) = '{}'::jsonb
    AND NOT jsonb_path_exists(notification_prefs, '$.* ? (@.type() != "boolean")')
  );

-- ── The trigger ──────────────────────────────────────────────────────────────
-- One row when a member other than the recipient sets the recipient as the assignee. Nothing
-- for: self-assignment, system writes (auth.uid() NULL: cron, service role, web forms), imports
-- (import_job_id set where the table has it), a recipient who isn't an active member of the
-- row's agency, or a kind the recipient turned off. Bulk changes and the handover fire once
-- per row, so they write one row per record (the bell groups them).
CREATE OR REPLACE FUNCTION public.notify_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor       UUID := auth.uid();
  v_kind        TEXT;
  v_entity_type TEXT;
BEGIN
  IF NEW.assigned_to IS NULL OR v_actor IS NULL OR NEW.assigned_to = v_actor THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN
    RETURN NULL;
  END IF;
  -- Imported rows carry their job; tasks and deals have no such column.
  IF (to_jsonb(NEW) ->> 'import_job_id') IS NOT NULL THEN
    RETURN NULL;
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'inquiries'     THEN v_kind := 'inquiry_assigned';  v_entity_type := 'inquiry';
    WHEN 'opportunities' THEN v_kind := 'deal_assigned';     v_entity_type := 'opportunity';
    WHEN 'tasks'         THEN v_kind := 'task_assigned';     v_entity_type := 'task';
    WHEN 'properties'    THEN v_kind := 'property_assigned'; v_entity_type := 'property';
    ELSE RETURN NULL;
  END CASE;

  INSERT INTO notifications (agency_id, user_id, kind, entity_type, entity_id, actor_id)
  SELECT NEW.agency_id, NEW.assigned_to, v_kind, v_entity_type, NEW.id, v_actor
  FROM agency_memberships m
  JOIN profiles p ON p.id = m.user_id
  WHERE m.user_id = NEW.assigned_to
    AND m.agency_id = NEW.agency_id
    AND m.status = 'active'
    AND COALESCE((p.notification_prefs ->> v_kind)::boolean, true);

  RETURN NULL;
END;
$$;

-- A trigger function only; nobody calls it directly.
REVOKE EXECUTE ON FUNCTION public.notify_assignment() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER notify_inquiries_assignment
  AFTER INSERT OR UPDATE OF assigned_to ON inquiries
  FOR EACH ROW EXECUTE FUNCTION notify_assignment();

CREATE TRIGGER notify_opportunities_assignment
  AFTER INSERT OR UPDATE OF assigned_to ON opportunities
  FOR EACH ROW EXECUTE FUNCTION notify_assignment();

CREATE TRIGGER notify_tasks_assignment
  AFTER INSERT OR UPDATE OF assigned_to ON tasks
  FOR EACH ROW EXECUTE FUNCTION notify_assignment();

CREATE TRIGGER notify_properties_assignment
  AFTER INSERT OR UPDATE OF assigned_to ON properties
  FOR EACH ROW EXECUTE FUNCTION notify_assignment();
