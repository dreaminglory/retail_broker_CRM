-- ==============================================================================
-- data-history, Task 4 (AD-067, FR-AUD-07): inquiry changes are history.
-- trg_audit_inquiry_changes writes, per save:
--   * one field_change / details row for caller_name, caller_phone, caller_email, source
--     (stored by name, so a renamed source keeps its old name), subject, and description
--     (recorded as changed only, no text);
--   * one assignment_change row with ids, emails and display names, and `reason` when the
--     transaction set app.audit_reason;
--   * one status_change row; a dismissal adds dismissed_reason.
-- contact_id, opportunity_id, joined_at, contacted_at, updated_at and the rest write nothing:
-- conversion, join, merge and the phone loop set them and the status row already says it.
-- Closes domain-model §6 known gap 2.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.audit_inquiry_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user    UUID := (SELECT auth.uid());
  v_old     JSONB := to_jsonb(OLD);
  v_new     JSONB := to_jsonb(NEW);
  v_field   TEXT;
  v_changes JSONB := '[]'::jsonb;
  v_meta    JSONB;
  v_reason  TEXT := NULLIF(current_setting('app.audit_reason', true), '');
BEGIN
  -- ── details ──
  FOREACH v_field IN ARRAY ARRAY['caller_name', 'caller_phone', 'caller_email'] LOOP
    IF v_old->v_field IS DISTINCT FROM v_new->v_field THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'field', v_field, 'from', v_old->v_field, 'to', v_new->v_field
      ));
    END IF;
  END LOOP;

  IF OLD.source_id IS DISTINCT FROM NEW.source_id THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'source',
      'from', (SELECT name FROM lead_sources WHERE id = OLD.source_id AND agency_id = OLD.agency_id),
      'to',   (SELECT name FROM lead_sources WHERE id = NEW.source_id AND agency_id = NEW.agency_id)
    ));
  END IF;

  IF OLD.subject IS DISTINCT FROM NEW.subject THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'subject', 'from', OLD.subject, 'to', NEW.subject
    ));
  END IF;

  -- Descriptions are recorded as edited, never their text (founder, 2026-11-27).
  IF OLD.description IS DISTINCT FROM NEW.description THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'description', 'changed', true));
  END IF;

  IF jsonb_array_length(v_changes) > 0 THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, metadata, performed_by)
    VALUES (NEW.agency_id, 'inquiry', NEW.id, 'field_change', 'details',
            jsonb_build_object('changes', v_changes), v_user);
  END IF;

  -- ── assignment ──
  IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to THEN
    v_meta := jsonb_build_object(
      'old_email', (SELECT email FROM profiles WHERE id = OLD.assigned_to),
      'new_email', (SELECT email FROM profiles WHERE id = NEW.assigned_to),
      'old_name',  (SELECT NULLIF(display_name, '') FROM profiles WHERE id = OLD.assigned_to),
      'new_name',  (SELECT NULLIF(display_name, '') FROM profiles WHERE id = NEW.assigned_to)
    );
    IF v_reason IS NOT NULL THEN
      v_meta := v_meta || jsonb_build_object('reason', v_reason);
    END IF;
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'inquiry', NEW.id, 'assignment_change', 'assigned_to',
            OLD.assigned_to::TEXT, NEW.assigned_to::TEXT, v_meta, v_user);
  END IF;

  -- ── status ──
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'inquiry', NEW.id, 'status_change', 'status', OLD.status, NEW.status,
            CASE WHEN NEW.status = 'dismissed' AND NEW.dismissed_reason IS NOT NULL
                 THEN jsonb_build_object('dismissed_reason', NEW.dismissed_reason) END,
            v_user);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_inquiry_changes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_audit_inquiry_changes
  AFTER UPDATE OF caller_name, caller_phone, caller_email, source_id, subject, description, assigned_to, status
  ON inquiries
  FOR EACH ROW EXECUTE FUNCTION audit_inquiry_changes();
