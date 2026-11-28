-- ==============================================================================
-- data-history, Task 3 (AD-067, FR-AUD-06): contact methods added, removed and made
-- primary are history. One field_change / contact_method row on the method's contact, with
-- { event: added | removed | primary, type, value, label }.
-- Silent: while merge_contacts runs (app.audit_skip = 'merge'); a DELETE whose contact is
-- gone (a cascade, e.g. import revert); an INSERT within 60 s of the contact's created_at
-- (saved with the new contact, or by an import in the same transaction); a method losing
-- primary (setting a new primary clears the old one first, so only the new one writes).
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
    v_event := 'added';
  ELSIF TG_OP = 'DELETE' THEN
    v_event := 'removed';
  ELSIF NEW.is_primary AND NOT OLD.is_primary THEN
    v_event := 'primary';
  ELSE
    RETURN v_row;
  END IF;

  INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, metadata, performed_by)
  VALUES (
    v_row.agency_id, 'contact', v_row.contact_id, 'field_change', 'contact_method',
    jsonb_build_object('event', v_event, 'type', v_row.type, 'value', v_row.value, 'label', v_row.label),
    (SELECT auth.uid())
  );

  RETURN v_row;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_contact_methods() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_audit_contact_methods
  AFTER INSERT OR DELETE OR UPDATE OF is_primary ON contact_methods
  FOR EACH ROW EXECUTE FUNCTION audit_contact_methods();
