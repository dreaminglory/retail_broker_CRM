-- 20261130000006_offers.sql
-- spec: property-deals, Task 7 (AD-074). Offers and counter-offers on a buyer or tenant deal's
-- candidate link.
--
--   offers   deal, property, the open listing fitting the deal, side, amount (EUR), valid until,
--            conditions, status, parent (the offer it counters), decided_at
--
-- Writes go through make_offer and decide_offer only (SECURITY INVOKER, so RLS applies). They set
-- the transaction-local flag app.offer_write around their write; guard_offer_write refuses any
-- insert or update without it, so a direct write can't skip a rule below (F1–F5).
-- Refusals are i18n keys:
--   errors.forbidden                 no agency
--   errors.not_found                 no such deal, property or offer in the agency
--   errors.offer.deal_type           not a buyer or tenant deal (L10)
--   errors.offer.deal_closed         the deal is won, lost or archived
--   errors.offer.no_link             the property isn't a candidate of the deal
--   errors.offer.link_rejected       the deal rejected the property
--   errors.offer.no_open_listing     no active or reserved listing fits the deal type
--   errors.offer.amount              amount missing or not > 0
--   errors.offer.conditions          conditions over 1,000 characters
--   errors.offer.pending_exists      the link already has a pending offer (a counter needs its parent)
--   errors.offer.parent              the countered offer isn't pending on the same link
--   errors.offer.decision            the decision isn't accepted, rejected or withdrawn
--   errors.offer.decided             the offer is already decided (read-only)
--   errors.offer.other_selected      accepting while another property of the deal is selected (L7)
--   errors.offer.through_rpc         a direct insert or update

-- ── Composite key on listings ────────────────────────────────────────────────

ALTER TABLE listings ADD CONSTRAINT uq_listings_agency_id_id UNIQUE (agency_id, id);

-- ── offers ───────────────────────────────────────────────────────────────────

CREATE TABLE offers (
  id              UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id       UUID          NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  opportunity_id  UUID          NOT NULL,
  property_id     UUID          NOT NULL,
  listing_id      UUID          NOT NULL,
  parent_id       UUID,
  side            TEXT          NOT NULL CHECK (side IN ('client', 'owner')),
  -- AD-037: EUR; for a rent listing the monthly rent.
  amount          NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  valid_until     DATE,
  conditions      TEXT          CHECK (conditions IS NULL OR char_length(conditions) <= 1000),
  status          TEXT          NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn', 'countered')),
  decided_at      TIMESTAMPTZ,
  created_by      UUID          REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  -- Decided exactly when the status left pending.
  CONSTRAINT offers_decided_at CHECK ((status = 'pending') = (decided_at IS NULL)),
  CONSTRAINT offers_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id),
  CONSTRAINT uq_offers_agency_id_id UNIQUE (agency_id, id),
  -- An offer is countered at most once (F2).
  CONSTRAINT uq_offers_parent UNIQUE (parent_id),
  CONSTRAINT fk_offers_opportunity FOREIGN KEY (agency_id, opportunity_id)
    REFERENCES opportunities (agency_id, id) ON DELETE CASCADE,
  -- Like links and viewings: a property with offers is archived, not deleted.
  CONSTRAINT fk_offers_property FOREIGN KEY (agency_id, property_id)
    REFERENCES properties (agency_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_offers_listing FOREIGN KEY (agency_id, listing_id)
    REFERENCES listings (agency_id, id) ON DELETE RESTRICT,
  -- Deleting an offer (owner/manager) deletes the counters that answer it.
  CONSTRAINT fk_offers_parent FOREIGN KEY (agency_id, parent_id)
    REFERENCES offers (agency_id, id) ON DELETE CASCADE
);

-- One open offer per link (F1).
CREATE UNIQUE INDEX uq_offers_one_pending ON offers (opportunity_id, property_id) WHERE status = 'pending';
CREATE INDEX idx_offers_agency_id ON offers (agency_id);
CREATE INDEX idx_offers_opportunity ON offers (opportunity_id, property_id, created_at DESC);
CREATE INDEX idx_offers_agency_property ON offers (agency_id, property_id, created_at DESC);
-- "Оферти чакащи отговор", oldest first (Task 14).
CREATE INDEX idx_offers_agency_pending ON offers (agency_id, created_at) WHERE status = 'pending';

CREATE TRIGGER set_offers_updated_at
  BEFORE UPDATE ON offers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ── RLS (rule 1: any member writes; owner/manager hard-delete) ───────────────

ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE offers FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_select" ON offers
  FOR SELECT USING (agency_id = current_agency_id());
CREATE POLICY "tenant_insert" ON offers
  FOR INSERT WITH CHECK (agency_id = current_agency_id());
CREATE POLICY "tenant_update" ON offers
  FOR UPDATE USING (agency_id = current_agency_id())
  WITH CHECK (agency_id = current_agency_id());
CREATE POLICY "tenant_delete" ON offers
  FOR DELETE USING (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  );

-- Column grants: the RPCs run as the caller, so they need these; the guard below holds every
-- other writer. Only the status changes after insert (Task 10 adds the deposit columns).
REVOKE ALL ON offers FROM anon;
REVOKE INSERT, UPDATE, TRUNCATE ON offers FROM authenticated;
GRANT INSERT (agency_id, opportunity_id, property_id, listing_id, parent_id, side, amount, valid_until, conditions, created_by)
  ON offers TO authenticated;
GRANT UPDATE (status) ON offers TO authenticated;

-- ── Writes only through the RPCs; decided offers are read-only (F3) ──────────

CREATE OR REPLACE FUNCTION public.guard_offer_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_setting('app.offer_write', true), '') <> 'rpc' THEN
    RAISE EXCEPTION 'errors.offer.through_rpc';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'pending';
    NEW.decided_at := NULL;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'errors.offer.decided';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.decided_at := now();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_offer_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_guard_offer_write
  BEFORE INSERT OR UPDATE ON offers
  FOR EACH ROW EXECUTE FUNCTION guard_offer_write();

-- ── Audit (AD-020) ───────────────────────────────────────────────────────────
-- One `offer` row per change. metadata carries the deal and the property, so both timelines read
-- it (the property one through metadata.property_id, as for links and viewings), and the amount,
-- side and parent, so an entry reads on its own.

CREATE OR REPLACE FUNCTION public.audit_offer_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := (SELECT auth.uid());
  v_meta JSONB := jsonb_strip_nulls(jsonb_build_object(
    'opportunity_id', NEW.opportunity_id,
    'property_id', NEW.property_id,
    'property_code', (SELECT code FROM properties WHERE id = NEW.property_id),
    'offer_type', (SELECT offer_type FROM listings WHERE id = NEW.listing_id),
    'side', NEW.side,
    'amount', NEW.amount,
    'parent_id', NEW.parent_id
  ));
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'offer', NEW.id, 'created', NEW.status, v_meta, v_user);
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'offer', NEW.id, 'status_change', 'status', OLD.status, NEW.status, v_meta, v_user);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_offer_changes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_audit_offer_changes
  AFTER INSERT OR UPDATE ON offers
  FOR EACH ROW EXECUTE FUNCTION audit_offer_changes();

-- ── make_offer ───────────────────────────────────────────────────────────────
-- A first offer (p_parent_id NULL) is the client's; a counter answers the pending offer
-- p_parent_id on the same link from the other side and sets it `countered`. The offer takes the
-- property's open listing that fits the deal (buyer → sale, tenant → rent). It moves the link
-- `candidate | viewed → offered`, never backwards (F4). Returns the offer id.

CREATE OR REPLACE FUNCTION public.make_offer(
  p_opportunity_id UUID,
  p_property_id    UUID,
  p_amount         NUMERIC,
  p_valid_until    DATE,
  p_conditions     TEXT,
  p_parent_id      UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency     UUID := current_agency_id();
  v_user       UUID := (SELECT auth.uid());
  v_deal       opportunities;
  v_link       opportunity_properties;
  v_listing    UUID;
  v_parent     offers;
  v_side       TEXT := 'client';
  v_conditions TEXT := NULLIF(btrim(p_conditions), '');
  v_id         UUID;
BEGIN
  IF v_agency IS NULL THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;

  SELECT * INTO v_deal FROM opportunities WHERE id = p_opportunity_id AND agency_id = v_agency;
  IF v_deal.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_deal.type NOT IN ('buyer', 'tenant') THEN
    RAISE EXCEPTION 'errors.offer.deal_type';
  END IF;
  IF v_deal.status NOT IN ('active', 'nurture') THEN
    RAISE EXCEPTION 'errors.offer.deal_closed';
  END IF;

  -- The link row is the lock that serialises offers on one link.
  SELECT * INTO v_link FROM opportunity_properties
  WHERE opportunity_id = p_opportunity_id AND property_id = p_property_id AND agency_id = v_agency
  FOR UPDATE;
  IF v_link.id IS NULL OR v_link.relation <> 'candidate' THEN
    RAISE EXCEPTION 'errors.offer.no_link';
  END IF;
  IF v_link.status = 'rejected' THEN
    RAISE EXCEPTION 'errors.offer.link_rejected';
  END IF;

  SELECT id INTO v_listing FROM listings
  WHERE property_id = p_property_id AND agency_id = v_agency
    AND status IN ('active', 'reserved')
    AND offer_type = CASE v_deal.type WHEN 'buyer' THEN 'sale' ELSE 'rent' END;
  IF v_listing IS NULL THEN
    RAISE EXCEPTION 'errors.offer.no_open_listing';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'errors.offer.amount';
  END IF;
  IF v_conditions IS NOT NULL AND char_length(v_conditions) > 1000 THEN
    RAISE EXCEPTION 'errors.offer.conditions';
  END IF;

  PERFORM set_config('app.offer_write', 'rpc', true);

  IF p_parent_id IS NOT NULL THEN
    SELECT * INTO v_parent FROM offers WHERE id = p_parent_id AND agency_id = v_agency FOR UPDATE;
    IF v_parent.id IS NULL
       OR v_parent.opportunity_id <> p_opportunity_id
       OR v_parent.property_id <> p_property_id
       OR v_parent.status <> 'pending' THEN
      PERFORM set_config('app.offer_write', '', true);
      RAISE EXCEPTION 'errors.offer.parent';
    END IF;
    v_side := CASE v_parent.side WHEN 'client' THEN 'owner' ELSE 'client' END;
    UPDATE offers SET status = 'countered' WHERE id = v_parent.id;
  ELSIF EXISTS (
    SELECT 1 FROM offers
    WHERE opportunity_id = p_opportunity_id AND property_id = p_property_id
      AND agency_id = v_agency AND status = 'pending'
  ) THEN
    PERFORM set_config('app.offer_write', '', true);
    RAISE EXCEPTION 'errors.offer.pending_exists';
  END IF;

  BEGIN
    INSERT INTO offers (agency_id, opportunity_id, property_id, listing_id, parent_id, side, amount, valid_until, conditions, created_by)
    VALUES (v_agency, p_opportunity_id, p_property_id, v_listing, p_parent_id, v_side, p_amount, p_valid_until, v_conditions, v_user)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    PERFORM set_config('app.offer_write', '', true);
    RAISE EXCEPTION 'errors.offer.pending_exists';
  END;

  PERFORM set_config('app.offer_write', '', true);

  UPDATE opportunity_properties SET status = 'offered'
  WHERE id = v_link.id AND status IN ('candidate', 'viewed');

  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.make_offer(UUID, UUID, NUMERIC, DATE, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.make_offer(UUID, UUID, NUMERIC, DATE, TEXT, UUID) TO authenticated;

-- ── decide_offer ─────────────────────────────────────────────────────────────
-- accepted | rejected | withdrawn on a pending offer. Accepting sets the link `selected` under a
-- lock on the deal, refused while another link of the deal is `selected` (F5, L7). It never moves
-- the deal's stage or status (spec A5).

CREATE OR REPLACE FUNCTION public.decide_offer(
  p_offer_id UUID,
  p_decision TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency UUID := current_agency_id();
  v_offer  offers;
BEGIN
  IF v_agency IS NULL THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('accepted', 'rejected', 'withdrawn') THEN
    RAISE EXCEPTION 'errors.offer.decision';
  END IF;

  SELECT * INTO v_offer FROM offers WHERE id = p_offer_id AND agency_id = v_agency;
  IF v_offer.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;

  IF p_decision = 'accepted' THEN
    -- The deal row first, then the offer: one order for every accept on this deal.
    PERFORM 1 FROM opportunities WHERE id = v_offer.opportunity_id AND agency_id = v_agency FOR UPDATE;
  END IF;

  SELECT * INTO v_offer FROM offers WHERE id = p_offer_id AND agency_id = v_agency FOR UPDATE;
  IF v_offer.status <> 'pending' THEN
    RAISE EXCEPTION 'errors.offer.decided';
  END IF;

  IF p_decision = 'accepted' THEN
    IF EXISTS (
      SELECT 1 FROM opportunity_properties
      WHERE opportunity_id = v_offer.opportunity_id AND agency_id = v_agency
        AND status = 'selected' AND property_id <> v_offer.property_id
    ) THEN
      RAISE EXCEPTION 'errors.offer.other_selected';
    END IF;
  END IF;

  PERFORM set_config('app.offer_write', 'rpc', true);
  UPDATE offers SET status = p_decision WHERE id = v_offer.id;
  PERFORM set_config('app.offer_write', '', true);

  IF p_decision = 'accepted' THEN
    UPDATE opportunity_properties SET status = 'selected', rejected_reason = NULL
    WHERE opportunity_id = v_offer.opportunity_id AND property_id = v_offer.property_id
      AND agency_id = v_agency AND relation = 'candidate' AND status <> 'selected';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.decide_offer(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_offer(UUID, TEXT) TO authenticated;
