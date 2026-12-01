-- 20261130000009_mandate_renewal_audit.sql
-- spec: property-deals, Task 12 (AD-075). A renewal's `created` audit row names the mandate it
-- renews (metadata.renews), so the property timeline shows one "renewed" entry and hides the
-- replaced mandate's `ended` row (reason `renewed`).
--
-- A renewal is save_mandate ending the listing's open mandate and inserting the new one in one
-- transaction: the replaced row is the listing's mandate ended in this transaction
-- (updated_at = now(), the transaction's start). Body otherwise as in 20261130000008.

CREATE OR REPLACE FUNCTION public.audit_mandate_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := (SELECT auth.uid());
  v_meta JSONB := jsonb_strip_nulls(jsonb_build_object(
    'listing_id', NEW.listing_id,
    'property_id', NEW.property_id,
    'property_code', (SELECT code FROM properties WHERE id = NEW.property_id),
    'offer_type', (SELECT offer_type FROM listings WHERE id = NEW.listing_id),
    'kind', NEW.kind,
    'starts_on', NEW.starts_on,
    'expires_on', NEW.expires_on
  ));
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'created', NEW.kind,
            v_meta || jsonb_strip_nulls(jsonb_build_object('renews', (
              SELECT m.id FROM mandates m
              WHERE m.listing_id = NEW.listing_id AND m.agency_id = NEW.agency_id AND m.id <> NEW.id
                AND m.ended_on IS NOT NULL AND m.updated_at = now()
              ORDER BY m.created_at DESC
              LIMIT 1
            ))),
            v_user);
    RETURN NEW;
  END IF;

  IF COALESCE(current_setting('app.audit_skip', true), '') = 'merge' THEN
    RETURN NEW;
  END IF;

  IF NEW.ended_on IS NOT NULL AND OLD.ended_on IS NULL THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'status_change', 'status', 'open', 'ended',
            v_meta || jsonb_build_object(
              'reason', COALESCE(NULLIF(current_setting('app.mandate_end_reason', true), ''), 'ended'),
              'ended_on', NEW.ended_on),
            v_user);
    RETURN NEW;
  END IF;

  IF NEW.kind IS DISTINCT FROM OLD.kind THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'field_change', 'kind', OLD.kind, NEW.kind, v_meta, v_user);
  END IF;
  IF NEW.starts_on IS DISTINCT FROM OLD.starts_on THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'field_change', 'starts_on', OLD.starts_on::text, NEW.starts_on::text, v_meta, v_user);
  END IF;
  IF NEW.expires_on IS DISTINCT FROM OLD.expires_on THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'field_change', 'expires_on', OLD.expires_on::text, NEW.expires_on::text, v_meta, v_user);
  END IF;
  IF NEW.signed_with IS DISTINCT FROM OLD.signed_with THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'field_change', 'signed_with', OLD.signed_with::text, NEW.signed_with::text, v_meta, v_user);
  END IF;
  IF NEW.notes IS DISTINCT FROM OLD.notes THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'field_change', 'notes', OLD.notes, NEW.notes, v_meta, v_user);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_mandate_changes() FROM PUBLIC, anon, authenticated;
