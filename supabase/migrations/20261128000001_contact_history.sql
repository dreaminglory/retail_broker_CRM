-- ==============================================================================
-- data-history, Task 2 (AD-067, FR-AUD-05): contact detail changes are history.
-- trg_audit_contact_details writes one field_change / details row per save that changes
-- type, first_name, last_name, company_name or notes (notes as changed only, no text).
-- merge_contacts sets app.audit_skip = 'merge' (transaction-local); the history triggers
-- skip on it. Body otherwise as in 20261103000002; grants carry over.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.audit_contact_details()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old     JSONB := to_jsonb(OLD);
  v_new     JSONB := to_jsonb(NEW);
  v_field   TEXT;
  v_changes JSONB := '[]'::jsonb;
BEGIN
  IF current_setting('app.audit_skip', true) = 'merge' THEN
    RETURN NEW;
  END IF;

  FOREACH v_field IN ARRAY ARRAY['type', 'first_name', 'last_name', 'company_name'] LOOP
    IF v_old->v_field IS DISTINCT FROM v_new->v_field THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'field', v_field, 'from', v_old->v_field, 'to', v_new->v_field
      ));
    END IF;
  END LOOP;

  -- Notes are recorded as edited, never their text (founder, 2026-11-27).
  IF OLD.notes IS DISTINCT FROM NEW.notes THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'notes', 'changed', true));
  END IF;

  IF jsonb_array_length(v_changes) = 0 THEN
    RETURN NEW;
  END IF;

  INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, metadata, performed_by)
  VALUES (NEW.agency_id, 'contact', NEW.id, 'field_change', 'details',
          jsonb_build_object('changes', v_changes), (SELECT auth.uid()));

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_contact_details() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_audit_contact_details
  AFTER UPDATE OF type, first_name, last_name, company_name, notes ON contacts
  FOR EACH ROW EXECUTE FUNCTION audit_contact_details();

-- ── merge_contacts sets the skip flag ────────────────────────────────────────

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
