-- 20261130000008_mandates.sql
-- spec: property-deals, Task 11 (AD-075). The agency's contract on a listing, with an expiry
-- reminder task.
--
--   mandates   listing (and its property), kind, start, expiry, signed with, notes, ended_on
--   tasks.mandate_id   the expiry reminder ("Подновяване на договор #1042")
--
-- Writes go through save_mandate and end_mandate only (SECURITY INVOKER, so RLS applies). They
-- set the transaction-local flag app.mandate_write around their write; guard_mandate_write
-- refuses any insert or update without it. The listing-close trigger sets it to 'system' and
-- merge_contacts to 'merge'. sync_mandate_reminder keeps one pending reminder per mandate in step
-- with the expiry (D3). Refusals are i18n keys:
--   errors.forbidden                  no agency
--   errors.not_found                  no such listing or mandate (on that listing) in the agency
--   errors.mandate.listing_closed     the listing isn't active or reserved
--   errors.mandate.kind               the kind isn't exclusive or non_exclusive
--   errors.mandate.starts_on          no start date
--   errors.mandate.expiry_required    an exclusive mandate without an expiry
--   errors.mandate.expiry_order       the expiry isn't after the start
--   errors.mandate.notes              notes over 500 characters
--   errors.mandate.signed_with        signed with a contact who isn't an open party of the property
--   errors.mandate.open_exists        the listing already has an open mandate (D1)
--   errors.mandate.ended              the mandate has ended (read-only)
--   errors.mandate.through_rpc        a direct insert or update

-- ── The reminder's due time ──────────────────────────────────────────────────
-- 14 days before the expiry at 10:00 agency time; tomorrow 10:00 when that has passed (AD-075).
-- Wall-clock arithmetic in the agency's zone, so a DST change never shifts the hour.

CREATE OR REPLACE FUNCTION public.mandate_reminder_due(
  p_expires_on DATE,
  p_timezone   TEXT,
  p_now        TIMESTAMPTZ
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_tz  TEXT := COALESCE(NULLIF(p_timezone, ''), 'Europe/Sofia');
  v_due TIMESTAMPTZ := ((p_expires_on - 14) + TIME '10:00') AT TIME ZONE v_tz;
BEGIN
  IF v_due <= p_now THEN
    v_due := (((p_now AT TIME ZONE v_tz)::date + 1) + TIME '10:00') AT TIME ZONE v_tz;
  END IF;
  RETURN v_due;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mandate_reminder_due(DATE, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mandate_reminder_due(DATE, TEXT, TIMESTAMPTZ) TO authenticated;

-- The agency's timezone (Europe/Sofia when unset) and its calendar today.
CREATE OR REPLACE FUNCTION public.mandate_agency_timezone(p_agency_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT NULLIF(a.settings->>'timezone', '') FROM agencies a WHERE a.id = p_agency_id),
    'Europe/Sofia'
  );
$$;

REVOKE EXECUTE ON FUNCTION public.mandate_agency_timezone(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mandate_agency_timezone(UUID) TO authenticated;

-- ── mandates ─────────────────────────────────────────────────────────────────

CREATE TABLE mandates (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id    UUID        NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  listing_id   UUID        NOT NULL,
  -- Always the listing's property (set by the guard), so the property page reads one index.
  property_id  UUID        NOT NULL,
  kind         TEXT        NOT NULL CHECK (kind IN ('exclusive', 'non_exclusive')),
  starts_on    DATE        NOT NULL,
  expires_on   DATE,
  signed_with  UUID,
  notes        TEXT        CHECK (notes IS NULL OR char_length(notes) <= 500),
  ended_on     DATE,
  created_by   UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mandates_exclusive_expiry CHECK (kind <> 'exclusive' OR expires_on IS NOT NULL),
  CONSTRAINT mandates_expiry_after_start CHECK (expires_on IS NULL OR expires_on > starts_on),
  CONSTRAINT uq_mandates_agency_id_id UNIQUE (agency_id, id),
  CONSTRAINT fk_mandates_listing FOREIGN KEY (agency_id, listing_id)
    REFERENCES listings (agency_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_mandates_property FOREIGN KEY (agency_id, property_id)
    REFERENCES properties (agency_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_mandates_signed_with FOREIGN KEY (agency_id, signed_with)
    REFERENCES contacts (agency_id, id) ON DELETE SET NULL (signed_with)
);

-- One open mandate per listing (D1).
CREATE UNIQUE INDEX uq_mandates_one_open ON mandates (listing_id) WHERE ended_on IS NULL;
CREATE INDEX idx_mandates_agency_id ON mandates (agency_id);
CREATE INDEX idx_mandates_agency_property ON mandates (agency_id, property_id, starts_on DESC);
CREATE INDEX idx_mandates_signed_with ON mandates (signed_with) WHERE signed_with IS NOT NULL;
-- "Изтичащ ексклузивен договор" (Task 13).
CREATE INDEX idx_mandates_agency_exclusive_open ON mandates (agency_id, expires_on)
  WHERE ended_on IS NULL AND kind = 'exclusive';

CREATE TRIGGER set_mandates_updated_at
  BEFORE UPDATE ON mandates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ── tasks.mandate_id: the expiry reminder ────────────────────────────────────

ALTER TABLE tasks ADD COLUMN mandate_id UUID;
ALTER TABLE tasks ADD CONSTRAINT fk_tasks_mandate FOREIGN KEY (agency_id, mandate_id)
  REFERENCES mandates (agency_id, id) ON DELETE SET NULL (mandate_id);
-- At most one pending reminder per mandate (D3).
CREATE UNIQUE INDEX uq_tasks_mandate_pending ON tasks (mandate_id)
  WHERE mandate_id IS NOT NULL AND status = 'pending';
CREATE INDEX idx_tasks_mandate_id ON tasks (mandate_id) WHERE mandate_id IS NOT NULL;

-- ── RLS (rule 1: any member writes; owner/manager hard-delete) ───────────────

ALTER TABLE mandates ENABLE ROW LEVEL SECURITY;
ALTER TABLE mandates FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_select" ON mandates
  FOR SELECT USING (agency_id = current_agency_id());
CREATE POLICY "tenant_insert" ON mandates
  FOR INSERT WITH CHECK (agency_id = current_agency_id());
CREATE POLICY "tenant_update" ON mandates
  FOR UPDATE USING (agency_id = current_agency_id())
  WITH CHECK (agency_id = current_agency_id());
CREATE POLICY "tenant_delete" ON mandates
  FOR DELETE USING (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  );

-- Column grants: the RPCs run as the caller, so they need these; the guard holds every other
-- writer. The listing and the property never change.
REVOKE ALL ON mandates FROM anon;
REVOKE INSERT, UPDATE, TRUNCATE ON mandates FROM authenticated;
GRANT INSERT (agency_id, listing_id, kind, starts_on, expires_on, signed_with, notes, created_by)
  ON mandates TO authenticated;
GRANT UPDATE (kind, starts_on, expires_on, signed_with, notes, ended_on) ON mandates TO authenticated;

-- ── Writes only through the RPCs; an ended mandate is read-only (D2, D4) ─────

CREATE OR REPLACE FUNCTION public.guard_mandate_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_flag TEXT := COALESCE(current_setting('app.mandate_write', true), '');
BEGIN
  IF v_flag NOT IN ('rpc', 'system', 'merge') THEN
    RAISE EXCEPTION 'errors.mandate.through_rpc';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT property_id INTO NEW.property_id
    FROM listings WHERE id = NEW.listing_id AND agency_id = NEW.agency_id;
    NEW.ended_on := NULL;
  ELSE
    NEW.listing_id := OLD.listing_id;
    NEW.property_id := OLD.property_id;
    -- A merge moves signed_with on ended mandates too; nothing else touches them.
    IF OLD.ended_on IS NOT NULL AND v_flag <> 'merge' THEN
      RAISE EXCEPTION 'errors.mandate.ended';
    END IF;
  END IF;

  -- D4: signed with an open party of the property. Ending that party later doesn't end the
  -- mandate, and a merge moves it to the winner, who is an open party by then.
  IF NEW.signed_with IS NOT NULL AND v_flag <> 'merge'
     AND (TG_OP = 'INSERT' OR NEW.signed_with IS DISTINCT FROM OLD.signed_with)
     AND NOT EXISTS (
       SELECT 1 FROM property_parties
       WHERE property_id = NEW.property_id AND agency_id = NEW.agency_id
         AND contact_id = NEW.signed_with AND ended_at IS NULL
     ) THEN
    RAISE EXCEPTION 'errors.mandate.signed_with';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_mandate_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_guard_mandate_write
  BEFORE INSERT OR UPDATE ON mandates
  FOR EACH ROW EXECUTE FUNCTION guard_mandate_write();

-- ── The expiry reminder (D3) ─────────────────────────────────────────────────
-- On insert, or a new expiry: move the pending reminder, or create one ("Подновяване на договор
-- #code", from app.mandate_reminder_title when the RPC passes the caller's language) for the
-- property's responsible broker (the caller when there is none active), on the property's open
-- subject deal when there is one. Ending the mandate or clearing its expiry cancels it.

CREATE OR REPLACE FUNCTION public.sync_mandate_reminder()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_due      TIMESTAMPTZ;
  v_property properties;
  v_deal     UUID;
  v_assignee UUID;
  v_title    TEXT;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.ended_on IS NOT DISTINCT FROM OLD.ended_on
     AND NEW.expires_on IS NOT DISTINCT FROM OLD.expires_on THEN
    RETURN NEW;
  END IF;

  IF NEW.ended_on IS NOT NULL OR NEW.expires_on IS NULL THEN
    UPDATE tasks
    SET status = 'cancelled', outcome = 'mandates.outcome.reminderCancelled'
    WHERE mandate_id = NEW.id AND agency_id = NEW.agency_id AND status = 'pending';
    RETURN NEW;
  END IF;

  v_due := mandate_reminder_due(NEW.expires_on, mandate_agency_timezone(NEW.agency_id), now());

  UPDATE tasks SET due_at = v_due
  WHERE mandate_id = NEW.id AND agency_id = NEW.agency_id AND status = 'pending';
  IF FOUND THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_property FROM properties WHERE id = NEW.property_id AND agency_id = NEW.agency_id;

  SELECT op.opportunity_id INTO v_deal
  FROM opportunity_properties op
  JOIN opportunities o ON o.id = op.opportunity_id
  WHERE op.property_id = NEW.property_id AND op.agency_id = NEW.agency_id
    AND op.relation = 'subject' AND o.status IN ('active', 'nurture')
  ORDER BY o.created_at DESC
  LIMIT 1;

  v_assignee := CASE WHEN EXISTS (
                  SELECT 1 FROM agency_memberships m
                  WHERE m.agency_id = NEW.agency_id AND m.user_id = v_property.assigned_to AND m.status = 'active'
                ) THEN v_property.assigned_to
                ELSE COALESCE((SELECT auth.uid()), NEW.created_by) END;

  v_title := COALESCE(
    NULLIF(btrim(current_setting('app.mandate_reminder_title', true)), ''),
    'Подновяване на договор #' || v_property.code
  );

  INSERT INTO tasks (agency_id, opportunity_id, contact_id, property_id, mandate_id, title, task_type, due_at, assigned_to, created_by)
  VALUES (NEW.agency_id, v_deal, NEW.signed_with, NEW.property_id, NEW.id, v_title, 'follow_up', v_due, v_assignee,
          COALESCE((SELECT auth.uid()), NEW.created_by));

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_mandate_reminder() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_sync_mandate_reminder
  AFTER INSERT OR UPDATE ON mandates
  FOR EACH ROW EXECUTE FUNCTION sync_mandate_reminder();

-- ── Closing or withdrawing the listing ends its open mandate (D2) ────────────

CREATE OR REPLACE FUNCTION public.end_mandate_on_listing_close()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_flag   TEXT := COALESCE(current_setting('app.mandate_write', true), '');
  v_reason TEXT := COALESCE(current_setting('app.mandate_end_reason', true), '');
BEGIN
  PERFORM set_config('app.mandate_write', 'system', true);
  PERFORM set_config('app.mandate_end_reason', 'listing_closed', true);

  UPDATE mandates
  SET ended_on = (now() AT TIME ZONE mandate_agency_timezone(NEW.agency_id))::date
  WHERE listing_id = NEW.id AND agency_id = NEW.agency_id AND ended_on IS NULL;

  PERFORM set_config('app.mandate_write', v_flag, true);
  PERFORM set_config('app.mandate_end_reason', v_reason, true);
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.end_mandate_on_listing_close() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_end_mandate_on_listing_close
  AFTER UPDATE OF status ON listings
  FOR EACH ROW
  WHEN (NEW.status IN ('closed', 'withdrawn') AND OLD.status NOT IN ('closed', 'withdrawn'))
  EXECUTE FUNCTION end_mandate_on_listing_close();

-- ── Audit (AD-020) ───────────────────────────────────────────────────────────
-- One `mandate` row per change; metadata carries the property (the property timeline reads it
-- through metadata.property_id) and the terms, so an entry reads on its own. An end carries its
-- reason: ended | renewed | listing_closed. A merge's move of signed_with is the merge's record.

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
    VALUES (NEW.agency_id, 'mandate', NEW.id, 'created', NEW.kind, v_meta, v_user);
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

CREATE TRIGGER trg_audit_mandate_changes
  AFTER INSERT OR UPDATE ON mandates
  FOR EACH ROW EXECUTE FUNCTION audit_mandate_changes();

-- ── save_mandate ─────────────────────────────────────────────────────────────
-- p_mandate_id NULL: a new mandate on the listing (refused while one is open).
-- p_mandate_id set, p_renew false: edit the open mandate's terms.
-- p_mandate_id set, p_renew true: end it today (reason `renewed`) and add a new one, so the
-- history stays (FR-MAN-02). p_reminder_title is the reminder task's title in the caller's
-- language; it is used only when a reminder is created. Returns the saved (or new) mandate id.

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
    END IF;

    BEGIN
      INSERT INTO mandates (agency_id, listing_id, kind, starts_on, expires_on, signed_with, notes, created_by)
      VALUES (v_agency, p_listing_id, p_kind, p_starts_on, p_expires_on, p_signed_with, v_notes, v_user)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'errors.mandate.open_exists';
    END;
  END IF;

  PERFORM set_config('app.mandate_write', '', true);
  PERFORM set_config('app.mandate_reminder_title', '', true);
  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_mandate(UUID, UUID, BOOLEAN, TEXT, DATE, DATE, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_mandate(UUID, UUID, BOOLEAN, TEXT, DATE, DATE, UUID, TEXT, TEXT) TO authenticated;

-- ── end_mandate ──────────────────────────────────────────────────────────────
-- Ends an open mandate today (agency time); its pending reminder is cancelled.

CREATE OR REPLACE FUNCTION public.end_mandate(p_mandate_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency  UUID := current_agency_id();
  v_mandate mandates;
BEGIN
  IF v_agency IS NULL THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;

  SELECT * INTO v_mandate FROM mandates WHERE id = p_mandate_id AND agency_id = v_agency FOR UPDATE;
  IF v_mandate.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_mandate.ended_on IS NOT NULL THEN
    RAISE EXCEPTION 'errors.mandate.ended';
  END IF;

  PERFORM set_config('app.mandate_write', 'rpc', true);
  PERFORM set_config('app.mandate_end_reason', 'ended', true);
  UPDATE mandates
  SET ended_on = (now() AT TIME ZONE mandate_agency_timezone(v_agency))::date
  WHERE id = v_mandate.id;
  PERFORM set_config('app.mandate_write', '', true);
  PERFORM set_config('app.mandate_end_reason', '', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.end_mandate(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_mandate(UUID) TO authenticated;

-- ── merge_contacts moves mandates' signed_with (C4) ──────────────────────────
-- Body as in 20261130000001 plus the mandates block. Grants carry over.

CREATE OR REPLACE FUNCTION public.merge_contacts(
  p_agency_id UUID,
  p_winner_id UUID,
  p_loser_id  UUID
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_snapshot JSONB;
BEGIN
  IF COALESCE(current_user_role(), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;
  IF p_agency_id IS DISTINCT FROM current_agency_id() THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF p_winner_id = p_loser_id THEN
    RAISE EXCEPTION 'errors.merge_self';
  END IF;

  -- The merge keeps its own record (merge_history and the loser's archive row): the
  -- contact and contact method history triggers skip what it moves and deletes (AD-067).
  PERFORM set_config('app.audit_skip', 'merge', true);

  -- In id order, so two opposite merges can't deadlock.
  PERFORM 1 FROM contacts
  WHERE id IN (p_winner_id, p_loser_id) AND agency_id = p_agency_id
  ORDER BY id
  FOR UPDATE;

  IF NOT EXISTS (SELECT 1 FROM contacts WHERE id = p_winner_id AND agency_id = p_agency_id) THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;

  SELECT (to_jsonb(c) - 'search_vector') || jsonb_build_object(
    'contact_methods',
    (SELECT COALESCE(jsonb_agg(to_jsonb(m)), '[]'::jsonb) FROM contact_methods m WHERE m.contact_id = c.id)
  )
  INTO v_snapshot
  FROM contacts c
  WHERE c.id = p_loser_id AND c.agency_id = p_agency_id;

  IF v_snapshot IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;

  -- Contact methods: drop exact duplicates, move the rest
  DELETE FROM contact_methods l
  USING contact_methods w
  WHERE l.contact_id = p_loser_id
    AND l.agency_id = p_agency_id
    AND w.contact_id = p_winner_id
    AND w.agency_id = p_agency_id
    AND w.type = l.type
    AND w.value = l.value;

  UPDATE contact_methods
  SET contact_id = p_winner_id, is_primary = false
  WHERE contact_id = p_loser_id AND agency_id = p_agency_id;

  UPDATE opportunities
  SET primary_contact_id = p_winner_id
  WHERE primary_contact_id = p_loser_id AND agency_id = p_agency_id;

  -- Participants: a deal the winner is already on keeps the winner's row (P1)
  DELETE FROM opportunity_participants l
  USING opportunity_participants w
  WHERE l.contact_id = p_loser_id
    AND l.agency_id = p_agency_id
    AND w.contact_id = p_winner_id
    AND w.agency_id = p_agency_id
    AND w.opportunity_id = l.opportunity_id;

  UPDATE opportunity_participants
  SET contact_id = p_winner_id
  WHERE contact_id = p_loser_id AND agency_id = p_agency_id;

  -- Property parties: where both are open parties of one property, the loser's row ends
  -- and stays as history; everything else moves (one open party per contact).
  UPDATE property_parties l
  SET ended_at = now()
  FROM property_parties w
  WHERE l.contact_id = p_loser_id
    AND l.agency_id = p_agency_id
    AND l.ended_at IS NULL
    AND w.contact_id = p_winner_id
    AND w.agency_id = p_agency_id
    AND w.property_id = l.property_id
    AND w.ended_at IS NULL;

  UPDATE property_parties
  SET contact_id = p_winner_id
  WHERE contact_id = p_loser_id AND agency_id = p_agency_id;

  -- Mandates: signed_with follows the contact, ended mandates included (D4).
  PERFORM set_config('app.mandate_write', 'merge', true);
  UPDATE mandates
  SET signed_with = p_winner_id
  WHERE signed_with = p_loser_id AND agency_id = p_agency_id;
  PERFORM set_config('app.mandate_write', '', true);

  -- Viewing attendees: a viewing the winner already attends keeps the winner's row.
  DELETE FROM viewing_attendees l
  USING viewing_attendees w
  WHERE l.contact_id = p_loser_id
    AND l.agency_id = p_agency_id
    AND w.contact_id = p_winner_id
    AND w.agency_id = p_agency_id
    AND w.viewing_id = l.viewing_id;

  UPDATE viewing_attendees
  SET contact_id = p_winner_id
  WHERE contact_id = p_loser_id AND agency_id = p_agency_id;

  UPDATE inquiries
  SET contact_id = p_winner_id
  WHERE contact_id = p_loser_id AND agency_id = p_agency_id;

  UPDATE tasks
  SET contact_id = p_winner_id
  WHERE contact_id = p_loser_id AND agency_id = p_agency_id;

  UPDATE notes
  SET contact_id = p_winner_id
  WHERE contact_id = p_loser_id AND agency_id = p_agency_id;

  UPDATE contacts
  SET status = 'archived'
  WHERE id = p_loser_id AND agency_id = p_agency_id;

  INSERT INTO merge_history (agency_id, winner_contact_id, loser_contact_id, merged_by, loser_snapshot)
  VALUES (p_agency_id, p_winner_id, p_loser_id, auth.uid(), v_snapshot);

  -- Off again, so later writes in the same transaction are history as usual.
  PERFORM set_config('app.audit_skip', '', true);
END;
$$;
