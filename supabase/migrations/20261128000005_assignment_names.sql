-- ==============================================================================
-- data-history, Task 6 (AD-067, AD-068): assignment entries carry names and a reason.
-- audit_assignment_metadata(old, new) builds the metadata every assignment_change row uses:
-- old_email, new_email (as before), old_name, new_name (profiles.display_name at the time, so a
-- later rename doesn't rewrite history), and `reason` when the transaction set
-- app.audit_reason (deactivate_member sets 'member_deactivated'). Deal, property and inquiry
-- triggers use it. Bodies otherwise as in 20261003000001, 20261109000006 and 20261128000004.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.audit_assignment_metadata(p_old UUID, p_new UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meta   JSONB;
  v_reason TEXT := NULLIF(current_setting('app.audit_reason', true), '');
BEGIN
  v_meta := jsonb_build_object(
    'old_email', get_user_email(p_old),
    'new_email', get_user_email(p_new),
    'old_name',  (SELECT NULLIF(display_name, '') FROM profiles WHERE id = p_old),
    'new_name',  (SELECT NULLIF(display_name, '') FROM profiles WHERE id = p_new)
  );
  IF v_reason IS NOT NULL THEN
    v_meta := v_meta || jsonb_build_object('reason', v_reason);
  END IF;
  RETURN v_meta;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_assignment_metadata(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- ── Deals ────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.audit_opportunity_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_user_id UUID := (SELECT auth.uid());
BEGIN
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (
      NEW.agency_id, 'opportunity', NEW.id, 'assignment_change', 'assigned_to',
      OLD.assigned_to::TEXT, NEW.assigned_to::TEXT,
      audit_assignment_metadata(OLD.assigned_to, NEW.assigned_to),
      current_user_id
    );
  END IF;

  IF NEW.stage_id IS DISTINCT FROM OLD.stage_id THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (
      NEW.agency_id, 'opportunity', NEW.id, 'stage_change', 'stage_id',
      OLD.stage_id::TEXT, NEW.stage_id::TEXT,
      jsonb_build_object('old_stage_name', get_stage_name(OLD.stage_id), 'new_stage_name', get_stage_name(NEW.stage_id)),
      current_user_id
    );
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'opportunity', NEW.id, 'status_change', 'status', OLD.status, NEW.status, NULL, current_user_id);
  END IF;

  IF NEW.primary_contact_id IS DISTINCT FROM OLD.primary_contact_id THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (
      NEW.agency_id, 'opportunity', NEW.id, 'field_change', 'primary_contact_id',
      OLD.primary_contact_id::TEXT, NEW.primary_contact_id::TEXT, NULL, current_user_id
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_opportunity_changes() FROM PUBLIC, anon, authenticated;

-- ── Properties ───────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.audit_property_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := (SELECT auth.uid());
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, metadata, performed_by)
    VALUES (
      NEW.agency_id, 'property', NEW.id, 'created',
      jsonb_strip_nulls(jsonb_build_object(
        'code', NEW.code,
        'import_job_id', NEW.import_job_id,
        'file_name', (
          SELECT j.file_name FROM import_jobs j
          WHERE NEW.import_job_id IS NOT NULL
            AND j.id = NEW.import_job_id
            AND j.agency_id = NEW.agency_id
        )
      )),
      v_user
    );
    RETURN NEW;
  END IF;

  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (
      NEW.agency_id, 'property', NEW.id, 'assignment_change', 'assigned_to',
      OLD.assigned_to::TEXT, NEW.assigned_to::TEXT,
      audit_assignment_metadata(OLD.assigned_to, NEW.assigned_to),
      v_user
    );
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, performed_by)
    VALUES (
      NEW.agency_id, 'property', NEW.id,
      CASE WHEN NEW.status = 'archived' THEN 'archived' ELSE 'status_change' END,
      'status', OLD.status, NEW.status, v_user
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_property_changes() FROM PUBLIC, anon, authenticated;

-- ── Inquiries: the same helper (emails now from auth.users, as deals and properties) ──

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
BEGIN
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

  IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'inquiry', NEW.id, 'assignment_change', 'assigned_to',
            OLD.assigned_to::TEXT, NEW.assigned_to::TEXT,
            audit_assignment_metadata(OLD.assigned_to, NEW.assigned_to), v_user);
  END IF;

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
