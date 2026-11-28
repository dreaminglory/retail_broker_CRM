-- ==============================================================================
-- data-history, phase 1 review fixes (AD-067).
-- 1. A method inserted as primary (after the creation window) writes `added` and then
--    `primary`, so the new primary is on the history like one set from the list.
-- 2. contacts.created_at can't be changed through the API. The 60-second creation window
--    reads it, so a member moving it forward could add methods with no history (A2).
--    Writes from SECURITY DEFINER functions, the service role and migrations are unaffected.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.audit_contact_methods()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row        contact_methods := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  v_created_at TIMESTAMPTZ;
  v_events     TEXT[];
  v_event      TEXT;
BEGIN
  IF current_setting('app.audit_skip', true) = 'merge' THEN
    RETURN v_row;
  END IF;

  SELECT created_at INTO v_created_at
  FROM contacts
  WHERE id = v_row.contact_id AND agency_id = v_row.agency_id;

  -- The contact is gone: its methods went with it, and so does their history.
  IF v_created_at IS NULL THEN
    RETURN v_row;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Saved with the contact (A2): the create path inserts methods right after it.
    IF now() - v_created_at < interval '60 seconds' THEN
      RETURN v_row;
    END IF;
    v_events := CASE WHEN NEW.is_primary THEN ARRAY['added', 'primary'] ELSE ARRAY['added'] END;
  ELSIF TG_OP = 'DELETE' THEN
    v_events := ARRAY['removed'];
  ELSIF NEW.is_primary AND NOT OLD.is_primary THEN
    v_events := ARRAY['primary'];
  ELSE
    RETURN v_row;
  END IF;

  FOREACH v_event IN ARRAY v_events LOOP
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, metadata, performed_by)
    VALUES (
      v_row.agency_id, 'contact', v_row.contact_id, 'field_change', 'contact_method',
      jsonb_build_object('event', v_event, 'type', v_row.type, 'value', v_row.value, 'label', v_row.label),
      (SELECT auth.uid())
    );
  END LOOP;

  RETURN v_row;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_contact_methods() FROM PUBLIC, anon, authenticated;

-- ── created_at stays as it was for API callers ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.keep_contact_created_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- INVOKER on purpose: current_user is the caller's role, `authenticated` for app requests.
  IF current_user IN ('authenticated', 'anon') THEN
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.keep_contact_created_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_keep_contact_created_at
  BEFORE UPDATE OF created_at ON contacts
  FOR EACH ROW EXECUTE FUNCTION keep_contact_created_at();
