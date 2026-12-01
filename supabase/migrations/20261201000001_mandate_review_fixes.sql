-- 20261201000001_mandate_review_fixes.sql
-- spec: property-deals, Phase 3 review (AD-075). Four fixes to 20261130000008/09:
--
--   1. An edit of several terms is one `field_change` audit row (spec rule 7: one timeline entry
--      per change). metadata.changes holds {field: {old, new}} for every changed term;
--      field_name is `expires_on` when the expiry moved (the entry reads "expiry moved"), else
--      `terms`, and old_value/new_value then carry the expiry.
--   2. A renewal's `created` row names the mandate it renews from app.mandate_renews, set by
--      save_mandate, instead of guessing from updated_at = now().
--   3. Deleting a mandate (owner/manager, or the property's delete cascading) cancels its pending
--      reminder, as ending it does; it no longer stays pending with no mandate.
--   4. The pending reminder follows the property's responsible broker: a new active assignee
--      takes reminders held by the previous one (or, when there was none, by whoever got them).
--      A reminder handed to someone else stays theirs.

-- ── 1, 2: audit ──────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.audit_mandate_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user    UUID := (SELECT auth.uid());
  v_meta    JSONB := jsonb_strip_nulls(jsonb_build_object(
    'listing_id', NEW.listing_id,
    'property_id', NEW.property_id,
    'property_code', (SELECT code FROM properties WHERE id = NEW.property_id),
    'offer_type', (SELECT offer_type FROM listings WHERE id = NEW.listing_id),
    'kind', NEW.kind,
    'starts_on', NEW.starts_on,
    'expires_on', NEW.expires_on
  ));
  v_changes JSONB := '{}'::jsonb;
  v_expiry  BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'created', NEW.kind,
            v_meta || jsonb_strip_nulls(jsonb_build_object(
              'renews', NULLIF(current_setting('app.mandate_renews', true), '')::uuid)),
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
    v_changes := v_changes || jsonb_build_object('kind', jsonb_build_object('old', OLD.kind, 'new', NEW.kind));
  END IF;
  IF NEW.starts_on IS DISTINCT FROM OLD.starts_on THEN
    v_changes := v_changes || jsonb_build_object('starts_on', jsonb_build_object('old', OLD.starts_on, 'new', NEW.starts_on));
  END IF;
  IF NEW.expires_on IS DISTINCT FROM OLD.expires_on THEN
    v_changes := v_changes || jsonb_build_object('expires_on', jsonb_build_object('old', OLD.expires_on, 'new', NEW.expires_on));
  END IF;
  IF NEW.signed_with IS DISTINCT FROM OLD.signed_with THEN
    v_changes := v_changes || jsonb_build_object('signed_with', jsonb_build_object('old', OLD.signed_with, 'new', NEW.signed_with));
  END IF;
  IF NEW.notes IS DISTINCT FROM OLD.notes THEN
    v_changes := v_changes || jsonb_build_object('notes', jsonb_build_object('old', OLD.notes, 'new', NEW.notes));
  END IF;

  IF v_changes = '{}'::jsonb THEN
    RETURN NEW;
  END IF;

  v_expiry := v_changes ? 'expires_on';
  INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
  VALUES (NEW.agency_id, 'mandate', NEW.id, 'field_change',
          CASE WHEN v_expiry THEN 'expires_on' ELSE 'terms' END,
          CASE WHEN v_expiry THEN OLD.expires_on::text END,
          CASE WHEN v_expiry THEN NEW.expires_on::text END,
          v_meta || jsonb_build_object('changes', v_changes),
          v_user);

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_mandate_changes() FROM PUBLIC, anon, authenticated;

-- ── 2: save_mandate sets app.mandate_renews around a renewal's insert ────────
-- Body as in 20261130000008 plus that flag.

CREATE OR REPLACE FUNCTION public.save_mandate(
  p_listing_id     UUID,
  p_mandate_id     UUID,
  p_renew          BOOLEAN,
  p_kind           TEXT,
  p_starts_on      DATE,
  p_expires_on     DATE,
  p_signed_with    UUID,
  p_notes          TEXT,
  p_reminder_title TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency  UUID := current_agency_id();
  v_user    UUID := (SELECT auth.uid());
  v_listing listings;
  v_mandate mandates;
  v_notes   TEXT := NULLIF(btrim(p_notes), '');
  v_today   DATE;
  v_id      UUID;
BEGIN
  IF v_agency IS NULL THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;

  -- The listing row is the lock that serialises mandate writes on one listing.
  SELECT * INTO v_listing FROM listings WHERE id = p_listing_id AND agency_id = v_agency FOR UPDATE;
  IF v_listing.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_listing.status NOT IN ('active', 'reserved') THEN
    RAISE EXCEPTION 'errors.mandate.listing_closed';
  END IF;

  IF p_kind IS NULL OR p_kind NOT IN ('exclusive', 'non_exclusive') THEN
    RAISE EXCEPTION 'errors.mandate.kind';
  END IF;
  IF p_starts_on IS NULL THEN
    RAISE EXCEPTION 'errors.mandate.starts_on';
  END IF;
  IF p_kind = 'exclusive' AND p_expires_on IS NULL THEN
    RAISE EXCEPTION 'errors.mandate.expiry_required';
  END IF;
  IF p_expires_on IS NOT NULL AND p_expires_on <= p_starts_on THEN
    RAISE EXCEPTION 'errors.mandate.expiry_order';
  END IF;
  IF v_notes IS NOT NULL AND char_length(v_notes) > 500 THEN
    RAISE EXCEPTION 'errors.mandate.notes';
  END IF;

  IF p_mandate_id IS NOT NULL THEN
    SELECT * INTO v_mandate FROM mandates
    WHERE id = p_mandate_id AND agency_id = v_agency AND listing_id = p_listing_id
    FOR UPDATE;
    IF v_mandate.id IS NULL THEN
      RAISE EXCEPTION 'errors.not_found';
    END IF;
    IF v_mandate.ended_on IS NOT NULL THEN
      RAISE EXCEPTION 'errors.mandate.ended';
    END IF;
  END IF;

  PERFORM set_config('app.mandate_write', 'rpc', true);
  PERFORM set_config('app.mandate_reminder_title', COALESCE(btrim(p_reminder_title), ''), true);

  IF p_mandate_id IS NOT NULL AND NOT COALESCE(p_renew, false) THEN
    UPDATE mandates
    SET kind = p_kind, starts_on = p_starts_on, expires_on = p_expires_on,
        signed_with = p_signed_with, notes = v_notes
    WHERE id = v_mandate.id;
    v_id := v_mandate.id;
  ELSE
    IF p_mandate_id IS NOT NULL THEN
      v_today := (now() AT TIME ZONE mandate_agency_timezone(v_agency))::date;
      PERFORM set_config('app.mandate_end_reason', 'renewed', true);
      UPDATE mandates SET ended_on = v_today WHERE id = v_mandate.id;
      PERFORM set_config('app.mandate_end_reason', '', true);
      PERFORM set_config('app.mandate_renews', v_mandate.id::text, true);
    END IF;

    BEGIN
      INSERT INTO mandates (agency_id, listing_id, kind, starts_on, expires_on, signed_with, notes, created_by)
      VALUES (v_agency, p_listing_id, p_kind, p_starts_on, p_expires_on, p_signed_with, v_notes, v_user)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'errors.mandate.open_exists';
    END;
    PERFORM set_config('app.mandate_renews', '', true);
  END IF;

  PERFORM set_config('app.mandate_write', '', true);
  PERFORM set_config('app.mandate_reminder_title', '', true);
  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_mandate(UUID, UUID, BOOLEAN, TEXT, DATE, DATE, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_mandate(UUID, UUID, BOOLEAN, TEXT, DATE, DATE, UUID, TEXT, TEXT) TO authenticated;

-- ── 3: a deleted mandate's pending reminder is cancelled ─────────────────────
-- BEFORE DELETE, while the task still points at the mandate (the FK then sets mandate_id NULL).
-- Runs as the caller: deleting a mandate is owner/manager only, and they update the agency's tasks.

CREATE OR REPLACE FUNCTION public.cancel_mandate_reminder_on_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  UPDATE tasks
  SET status = 'cancelled', outcome = 'mandates.outcome.reminderCancelled'
  WHERE mandate_id = OLD.id AND agency_id = OLD.agency_id AND status = 'pending';
  RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cancel_mandate_reminder_on_delete() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_cancel_mandate_reminder_on_delete
  BEFORE DELETE ON mandates
  FOR EACH ROW EXECUTE FUNCTION cancel_mandate_reminder_on_delete();

-- ── 4: the reminder follows the property's responsible broker ────────────────
-- Only to an active member; unassigning the property moves nothing. Runs as the caller, who may
-- already update the agency's tasks under RLS.

CREATE OR REPLACE FUNCTION public.mandate_reminders_follow_property()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.assigned_to IS NULL OR NOT EXISTS (
    SELECT 1 FROM agency_memberships
    WHERE agency_id = NEW.agency_id AND user_id = NEW.assigned_to AND status = 'active'
  ) THEN
    RETURN NEW;
  END IF;

  UPDATE tasks t
  SET assigned_to = NEW.assigned_to
  FROM mandates m
  WHERE m.property_id = NEW.id AND m.agency_id = NEW.agency_id
    AND t.mandate_id = m.id AND t.agency_id = NEW.agency_id
    AND t.status = 'pending'
    AND (OLD.assigned_to IS NULL OR t.assigned_to = OLD.assigned_to);

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mandate_reminders_follow_property() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_mandate_reminders_follow_property
  AFTER UPDATE OF assigned_to ON properties
  FOR EACH ROW
  WHEN (OLD.assigned_to IS DISTINCT FROM NEW.assigned_to)
  EXECUTE FUNCTION mandate_reminders_follow_property();
