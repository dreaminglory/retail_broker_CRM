-- 20261130000001_viewings.sql
-- spec: property-deals, Task 2 (AD-073). A viewing is a record with exactly one `viewing` task.
--
--   viewings            deal, property, time, duration, broker, status, interest, feedback
--   viewing_attendees   a contact or a member (never both), with a role
--
-- Writes: schedule_viewing (SECURITY INVOKER, so RLS applies) inserts the candidate link when
-- it is missing, the task, the viewing and its attendees in one transaction. The task stays the
-- source of the time and the broker: sync_viewing_from_task copies a changed `due_at` or
-- `assigned_to` to the viewing and cancels it with the task; guard_viewing_update refuses a
-- viewing whose time or broker differs from its task's, so a direct write can't split them.
-- Refusals are i18n keys:
--   errors.not_found                         no such deal, property or viewing in the agency
--   errors.assignee_not_member               the broker or a member attendee isn't an active member
--   errors.viewing.deal_type                 not a buyer or tenant deal (L10)
--   properties.errors.archived               the property is archived (L12)
--   errors.viewing.no_open_listing           no active or reserved listing fits the deal type
--   errors.viewing.title                     empty task title
--   errors.viewing.attendee                  an attendee with neither or both of contact and user
--   errors.viewing.complete_through_viewing  a plain completion of a scheduled viewing's task
--   errors.viewing.task_locked               the task's deal, property, type or due date
--                                            changed, or a finished task reopened
--   errors.viewing.move_through_task         the viewing's time or broker differs from its task
--   errors.viewing.closed                    a done, no-show or cancelled viewing changed

-- ── Composite key on tasks and the audit entity types ────────────────────────

ALTER TABLE tasks ADD CONSTRAINT uq_tasks_agency_id_id UNIQUE (agency_id, id);

-- `offer` and `mandate` are used from Tasks 7 and 11 (AD-074, AD-075).
ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('opportunity', 'contact', 'inquiry', 'property', 'listing', 'viewing', 'offer', 'mandate'));

-- ── viewings ─────────────────────────────────────────────────────────────────

CREATE TABLE viewings (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id         UUID        NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  opportunity_id    UUID        NOT NULL,
  property_id       UUID        NOT NULL,
  task_id           UUID        NOT NULL,
  scheduled_at      TIMESTAMPTZ NOT NULL,
  duration_minutes  SMALLINT    NOT NULL DEFAULT 45 CHECK (duration_minutes BETWEEN 15 AND 240),
  assigned_to       UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  status            TEXT        NOT NULL DEFAULT 'scheduled'
                                CHECK (status IN ('scheduled', 'done', 'cancelled', 'no_show')),
  interest          TEXT        CHECK (interest IN ('high', 'medium', 'low', 'none')),
  feedback          TEXT        CHECK (feedback IS NULL OR char_length(feedback) <= 2000),
  cancel_reason     TEXT        CHECK (cancel_reason IS NULL OR char_length(cancel_reason) <= 500),
  completed_at      TIMESTAMPTZ,
  -- Rows backfilled from viewing tasks before the module (Task 5).
  migrated          BOOLEAN     NOT NULL DEFAULT false,
  created_by        UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A done viewing has an interest, except a migrated one (AD-073); only a done one has it.
  CONSTRAINT viewings_interest_when_done CHECK (
    (status = 'done' AND (interest IS NOT NULL OR migrated))
    OR (status <> 'done' AND interest IS NULL)
  ),
  CONSTRAINT uq_viewings_task UNIQUE (task_id),
  CONSTRAINT uq_viewings_agency_id_id UNIQUE (agency_id, id),
  CONSTRAINT fk_viewings_opportunity FOREIGN KEY (agency_id, opportunity_id)
    REFERENCES opportunities (agency_id, id) ON DELETE CASCADE,
  -- Like links: a property with viewings is archived, not deleted.
  CONSTRAINT fk_viewings_property FOREIGN KEY (agency_id, property_id)
    REFERENCES properties (agency_id, id) ON DELETE RESTRICT,
  -- Deleting the task (owner/manager, T2) deletes its viewing.
  CONSTRAINT fk_viewings_task FOREIGN KEY (agency_id, task_id)
    REFERENCES tasks (agency_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_viewings_agency_id ON viewings (agency_id);
CREATE INDEX idx_viewings_opportunity ON viewings (opportunity_id, scheduled_at DESC);
CREATE INDEX idx_viewings_agency_property ON viewings (agency_id, property_id, scheduled_at DESC);
-- "На оглед" and the "без обратна връзка" list read scheduled viewings by time (Tasks 14, 15).
CREATE INDEX idx_viewings_agency_scheduled ON viewings (agency_id, assigned_to, scheduled_at)
  WHERE status = 'scheduled';

CREATE TRIGGER set_viewings_updated_at
  BEFORE UPDATE ON viewings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ── viewing_attendees ────────────────────────────────────────────────────────

CREATE TABLE viewing_attendees (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id   UUID        NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  viewing_id  UUID        NOT NULL,
  contact_id  UUID,
  user_id     UUID        REFERENCES auth.users(id) ON DELETE CASCADE,
  role        TEXT        NOT NULL CHECK (role IN ('client', 'owner', 'co_broker', 'other')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT viewing_attendees_one_party CHECK ((contact_id IS NULL) <> (user_id IS NULL)),
  CONSTRAINT fk_viewing_attendees_viewing FOREIGN KEY (agency_id, viewing_id)
    REFERENCES viewings (agency_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_viewing_attendees_contact FOREIGN KEY (agency_id, contact_id)
    REFERENCES contacts (agency_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX uq_viewing_attendees_contact ON viewing_attendees (viewing_id, contact_id)
  WHERE contact_id IS NOT NULL;
CREATE UNIQUE INDEX uq_viewing_attendees_user ON viewing_attendees (viewing_id, user_id)
  WHERE user_id IS NOT NULL;
CREATE INDEX idx_viewing_attendees_agency_id ON viewing_attendees (agency_id);
CREATE INDEX idx_viewing_attendees_contact ON viewing_attendees (contact_id) WHERE contact_id IS NOT NULL;

-- ── RLS (rule 1: any member writes; owner/manager hard-delete) ───────────────

ALTER TABLE viewings ENABLE ROW LEVEL SECURITY;
ALTER TABLE viewings FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_select" ON viewings
  FOR SELECT USING (agency_id = current_agency_id());
CREATE POLICY "tenant_insert" ON viewings
  FOR INSERT WITH CHECK (agency_id = current_agency_id());
CREATE POLICY "tenant_update" ON viewings
  FOR UPDATE USING (agency_id = current_agency_id())
  WITH CHECK (agency_id = current_agency_id());
CREATE POLICY "tenant_delete" ON viewings
  FOR DELETE USING (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  );

ALTER TABLE viewing_attendees ENABLE ROW LEVEL SECURITY;
ALTER TABLE viewing_attendees FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_select" ON viewing_attendees
  FOR SELECT USING (agency_id = current_agency_id());
CREATE POLICY "tenant_insert" ON viewing_attendees
  FOR INSERT WITH CHECK (agency_id = current_agency_id());
-- Only merge_contacts moves an attendee (contact_id, C4).
CREATE POLICY "tenant_update" ON viewing_attendees
  FOR UPDATE USING (agency_id = current_agency_id())
  WITH CHECK (agency_id = current_agency_id());
CREATE POLICY "tenant_delete" ON viewing_attendees
  FOR DELETE USING (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  );

-- Column grants: `migrated` and the status on insert are never the caller's; the deal,
-- property and task of a viewing never change.
REVOKE ALL ON viewings, viewing_attendees FROM anon;
REVOKE INSERT, UPDATE, TRUNCATE ON viewings, viewing_attendees FROM authenticated;
GRANT INSERT (agency_id, opportunity_id, property_id, task_id, scheduled_at, duration_minutes, assigned_to, created_by)
  ON viewings TO authenticated;
GRANT UPDATE (scheduled_at, duration_minutes, assigned_to, status, interest, feedback, cancel_reason, completed_at)
  ON viewings TO authenticated;
GRANT INSERT (agency_id, viewing_id, contact_id, user_id, role) ON viewing_attendees TO authenticated;
GRANT UPDATE (contact_id) ON viewing_attendees TO authenticated;

-- ── A viewing matches its task (V1) ──────────────────────────────────────────
-- On insert the task must be a pending `viewing` task on the same deal and property; the
-- viewing takes its time and broker from it. On update the time and broker must still equal
-- the task's (the sync trigger below moves them), and a finished viewing is read-only.

CREATE OR REPLACE FUNCTION public.guard_viewing_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_task tasks;
BEGIN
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

REVOKE EXECUTE ON FUNCTION public.guard_viewing_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_guard_viewing_write
  BEFORE INSERT OR UPDATE ON viewings
  FOR EACH ROW EXECUTE FUNCTION guard_viewing_write();

-- ── Task → viewing sync (plan answer 1) ──────────────────────────────────────
-- Runs as the caller after the task update, so the viewing write goes through RLS, the guard
-- above and the audit trigger. The guard reads the task's new values, so a copied time or
-- broker passes. No trigger runs the other way: the viewing RPCs write the task themselves.

CREATE OR REPLACE FUNCTION public.sync_viewing_from_task()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_viewing viewings;
BEGIN
  SELECT * INTO v_viewing FROM viewings WHERE task_id = NEW.id AND agency_id = NEW.agency_id;
  IF v_viewing.id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
     OR NEW.property_id IS DISTINCT FROM OLD.property_id
     OR NEW.task_type IS DISTINCT FROM OLD.task_type
     OR NEW.due_at IS NULL
     OR (OLD.status <> 'pending' AND NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'errors.viewing.task_locked';
  END IF;

  IF v_viewing.status <> 'scheduled' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'completed' AND OLD.status = 'pending' THEN
    RAISE EXCEPTION 'errors.viewing.complete_through_viewing';
  END IF;

  IF NEW.due_at IS DISTINCT FROM OLD.due_at OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    UPDATE viewings
    SET scheduled_at = NEW.due_at, assigned_to = NEW.assigned_to
    WHERE id = v_viewing.id;
  END IF;

  IF NEW.status = 'cancelled' AND OLD.status = 'pending' THEN
    UPDATE viewings
    SET status = 'cancelled', cancel_reason = COALESCE(cancel_reason, NULLIF(btrim(NEW.outcome), ''))
    WHERE id = v_viewing.id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_viewing_from_task() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_sync_viewing_from_task
  AFTER UPDATE OF due_at, assigned_to, status, opportunity_id, property_id, task_type ON tasks
  FOR EACH ROW
  WHEN (NEW.task_type = 'viewing' OR OLD.task_type = 'viewing')
  EXECUTE FUNCTION sync_viewing_from_task();

-- ── Audit (AD-020) ───────────────────────────────────────────────────────────
-- One `viewing` row per change. metadata carries the deal and the property, so both timelines
-- read it (the property one through metadata.property_id, as for links).

CREATE OR REPLACE FUNCTION public.audit_viewing_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := (SELECT auth.uid());
  v_meta JSONB := jsonb_build_object(
    'opportunity_id', NEW.opportunity_id,
    'property_id', NEW.property_id,
    'property_code', (SELECT code FROM properties WHERE id = NEW.property_id),
    'scheduled_at', NEW.scheduled_at,
    'migrated', NEW.migrated
  );
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'viewing', NEW.id, 'created', NEW.status, v_meta, v_user);
    RETURN NEW;
  END IF;

  IF NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'viewing', NEW.id, 'field_change', 'scheduled_at',
            OLD.scheduled_at::TEXT, NEW.scheduled_at::TEXT, v_meta, v_user);
  END IF;

  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'viewing', NEW.id, 'assignment_change', 'assigned_to',
            OLD.assigned_to::TEXT, NEW.assigned_to::TEXT,
            v_meta || audit_assignment_metadata(OLD.assigned_to, NEW.assigned_to), v_user);
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'viewing', NEW.id, 'status_change', 'status', OLD.status, NEW.status,
            v_meta || jsonb_strip_nulls(jsonb_build_object(
              'interest', NEW.interest, 'feedback', NEW.feedback, 'cancel_reason', NEW.cancel_reason
            )),
            v_user);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_viewing_changes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_audit_viewing_changes
  AFTER INSERT OR UPDATE ON viewings
  FOR EACH ROW EXECUTE FUNCTION audit_viewing_changes();

-- ── schedule_viewing ─────────────────────────────────────────────────────────
-- p_attendees: [{"contact_id": uuid} | {"user_id": uuid}, "role": client|owner|co_broker|other].
-- NULL or [] adds the deal's primary contact as `client`. p_assigned_to NULL is the caller.
-- Returns the viewing id.

CREATE OR REPLACE FUNCTION public.schedule_viewing(
  p_opportunity_id UUID,
  p_property_id    UUID,
  p_scheduled_at   TIMESTAMPTZ,
  p_duration       INT,
  p_assigned_to    UUID,
  p_attendees      JSONB,
  p_title          TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency   UUID := current_agency_id();
  v_user     UUID := (SELECT auth.uid());
  v_deal     opportunities;
  v_status   TEXT;
  v_assignee UUID := COALESCE(p_assigned_to, (SELECT auth.uid()));
  v_title    TEXT := NULLIF(btrim(p_title), '');
  v_task_id  UUID;
  v_id       UUID;
  v_item     JSONB;
  v_contact  UUID;
  v_member   UUID;
BEGIN
  IF v_agency IS NULL THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;

  SELECT * INTO v_deal FROM opportunities WHERE id = p_opportunity_id AND agency_id = v_agency;
  IF v_deal.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_deal.type NOT IN ('buyer', 'tenant') THEN
    RAISE EXCEPTION 'errors.viewing.deal_type';
  END IF;

  SELECT status INTO v_status FROM properties WHERE id = p_property_id AND agency_id = v_agency;
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_status = 'archived' THEN
    RAISE EXCEPTION 'properties.errors.archived';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM listings
    WHERE property_id = p_property_id AND agency_id = v_agency
      AND status IN ('active', 'reserved')
      AND offer_type = CASE v_deal.type WHEN 'buyer' THEN 'sale' ELSE 'rent' END
  ) THEN
    RAISE EXCEPTION 'errors.viewing.no_open_listing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM agency_memberships
    WHERE agency_id = v_agency AND user_id = v_assignee AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'errors.assignee_not_member';
  END IF;

  IF v_title IS NULL THEN
    RAISE EXCEPTION 'errors.viewing.title';
  END IF;

  INSERT INTO opportunity_properties (agency_id, opportunity_id, property_id, relation, status, source, created_by)
  VALUES (v_agency, p_opportunity_id, p_property_id, 'candidate', 'candidate', 'viewing', v_user)
  ON CONFLICT (opportunity_id, property_id) DO NOTHING;

  INSERT INTO tasks (agency_id, opportunity_id, contact_id, property_id, title, task_type, due_at, assigned_to, created_by)
  VALUES (v_agency, p_opportunity_id, v_deal.primary_contact_id, p_property_id, v_title, 'viewing',
          p_scheduled_at, v_assignee, v_user)
  RETURNING id INTO v_task_id;

  INSERT INTO viewings (agency_id, opportunity_id, property_id, task_id, scheduled_at, duration_minutes, assigned_to, created_by)
  VALUES (v_agency, p_opportunity_id, p_property_id, v_task_id, p_scheduled_at, COALESCE(p_duration, 45), v_assignee, v_user)
  RETURNING id INTO v_id;

  IF p_attendees IS NULL OR jsonb_typeof(p_attendees) <> 'array' OR jsonb_array_length(p_attendees) = 0 THEN
    IF v_deal.primary_contact_id IS NOT NULL THEN
      INSERT INTO viewing_attendees (agency_id, viewing_id, contact_id, role)
      VALUES (v_agency, v_id, v_deal.primary_contact_id, 'client');
    END IF;
    RETURN v_id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_attendees) LOOP
    BEGIN
      v_contact := NULLIF(v_item ->> 'contact_id', '')::UUID;
      v_member := NULLIF(v_item ->> 'user_id', '')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'errors.viewing.attendee';
    END;
    IF (v_contact IS NULL) = (v_member IS NULL)
       OR COALESCE(v_item ->> 'role', '') NOT IN ('client', 'owner', 'co_broker', 'other') THEN
      RAISE EXCEPTION 'errors.viewing.attendee';
    END IF;
    IF v_member IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM agency_memberships
      WHERE agency_id = v_agency AND user_id = v_member AND status = 'active'
    ) THEN
      RAISE EXCEPTION 'errors.assignee_not_member';
    END IF;
    IF v_contact IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM contacts WHERE id = v_contact AND agency_id = v_agency
    ) THEN
      RAISE EXCEPTION 'errors.not_found';
    END IF;

    INSERT INTO viewing_attendees (agency_id, viewing_id, contact_id, user_id, role)
    VALUES (v_agency, v_id, v_contact, v_member, v_item ->> 'role')
    ON CONFLICT DO NOTHING;
  END LOOP;

  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.schedule_viewing(UUID, UUID, TIMESTAMPTZ, INT, UUID, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schedule_viewing(UUID, UUID, TIMESTAMPTZ, INT, UUID, JSONB, TEXT) TO authenticated;

-- ── merge_contacts moves viewing attendees (C4) ──────────────────────────────
-- Body as in 20261128000001 plus the viewing_attendees block. Grants carry over.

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
