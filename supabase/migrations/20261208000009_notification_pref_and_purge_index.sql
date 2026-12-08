-- 20261208000009_notification_pref_and_purge_index.sql
-- app-polish review fixes (FR-NTF-06, AD-076).
--
-- 1. set_notification_pref: turns one kind on or off in one statement. The app used to read the
--    prefs, change a key and write them all back, so two quick toggles could lose one.
--    SECURITY INVOKER: the caller's own row under users_update_own_profile, nobody else's.
-- 2. The 90-day purge filters read rows by created_at; the partial index was on read_at.

CREATE OR REPLACE FUNCTION public.set_notification_pref(p_kind TEXT, p_enabled BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'errors.unauthorized' USING ERRCODE = '42501';
  END IF;
  IF p_kind IS NULL OR p_enabled IS NULL
     OR p_kind NOT IN ('inquiry_assigned', 'deal_assigned', 'task_assigned', 'property_assigned') THEN
    RAISE EXCEPTION 'validation.failed' USING ERRCODE = '22023';
  END IF;

  UPDATE profiles
  SET notification_prefs = jsonb_set(notification_prefs, ARRAY[p_kind], to_jsonb(p_enabled))
  WHERE id = (SELECT auth.uid());
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_notification_pref(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_notification_pref(TEXT, BOOLEAN) TO authenticated;

DROP INDEX IF EXISTS idx_notifications_read_at;
CREATE INDEX idx_notifications_read_created ON notifications (created_at) WHERE read_at IS NOT NULL;
