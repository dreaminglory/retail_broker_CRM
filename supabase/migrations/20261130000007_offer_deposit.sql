-- 20261130000007_offer_deposit.sql
-- spec: property-deals, Task 10 (AD-074, FR-OFF-04). The deposit (капаро) and the preliminary
-- contract date on an accepted sale offer: one payment, no deposit table.
--
--   offers.deposit_amount            EUR > 0, set together with deposit_paid_on
--   offers.deposit_paid_on           the day it was paid
--   offers.preliminary_contract_on   the предварителен договор, which can be added later
--
-- record_deposit (SECURITY INVOKER) writes them and sets an `active` listing `reserved` (the listing
-- audit records it). guard_offer_write lets these three columns change on an accepted sale offer
-- only: a member sets each one once, an owner or manager may correct it (F6).
-- Refusals are i18n keys:
--   errors.offer.deposit_not_accepted   the offer isn't accepted
--   errors.offer.deposit_rent           the offer is on a rent listing (spec A3)
--   errors.offer.deposit_amount         amount missing or not > 0
--   errors.offer.deposit_paid_on        the paid date is missing
--   errors.offer.deposit_locked         a member changing a deposit field already set

ALTER TABLE offers
  ADD COLUMN deposit_amount          NUMERIC(12,2) CHECK (deposit_amount > 0),
  ADD COLUMN deposit_paid_on         DATE,
  ADD COLUMN preliminary_contract_on DATE,
  -- The amount and the paid date are one fact; the contract follows a deposit.
  ADD CONSTRAINT offers_deposit_paid_together CHECK ((deposit_amount IS NULL) = (deposit_paid_on IS NULL)),
  ADD CONSTRAINT offers_contract_after_deposit CHECK (preliminary_contract_on IS NULL OR deposit_amount IS NOT NULL),
  -- Only an accepted offer holds a deposit; the sale listing is checked by guard_offer_write.
  ADD CONSTRAINT offers_deposit_when_accepted CHECK (deposit_amount IS NULL OR status = 'accepted');

GRANT UPDATE (deposit_amount, deposit_paid_on, preliminary_contract_on) ON offers TO authenticated;

-- "Капаро без договор" (Task 13) reads deposits without a contract by agency.
CREATE INDEX idx_offers_agency_deposit_no_contract ON offers (agency_id, deposit_paid_on)
  WHERE deposit_amount IS NOT NULL AND preliminary_contract_on IS NULL;

-- ── The guard: the deposit fields are the one change a decided offer takes ───
-- Body as in 20261130000006 plus the deposit branch.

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
    NEW.deposit_amount := NULL;
    NEW.deposit_paid_on := NULL;
    NEW.preliminary_contract_on := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.deposit_amount, NEW.deposit_paid_on, NEW.preliminary_contract_on)
       IS DISTINCT FROM (OLD.deposit_amount, OLD.deposit_paid_on, OLD.preliminary_contract_on) THEN
    IF OLD.status <> 'accepted' OR NEW.status <> 'accepted' THEN
      RAISE EXCEPTION 'errors.offer.deposit_not_accepted';
    END IF;
    IF (SELECT offer_type FROM listings WHERE id = NEW.listing_id) IS DISTINCT FROM 'sale' THEN
      RAISE EXCEPTION 'errors.offer.deposit_rent';
    END IF;
    IF COALESCE(current_user_role(), '') NOT IN ('owner', 'manager') AND (
         (OLD.deposit_amount IS NOT NULL AND NEW.deposit_amount IS DISTINCT FROM OLD.deposit_amount)
      OR (OLD.deposit_paid_on IS NOT NULL AND NEW.deposit_paid_on IS DISTINCT FROM OLD.deposit_paid_on)
      OR (OLD.preliminary_contract_on IS NOT NULL AND NEW.preliminary_contract_on IS DISTINCT FROM OLD.preliminary_contract_on)
    ) THEN
      RAISE EXCEPTION 'errors.offer.deposit_locked';
    END IF;
  END IF;

  IF OLD.status <> 'pending' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'errors.offer.decided';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.decided_at := now();
  END IF;
  RETURN NEW;
END;
$$;

-- ── Audit: one `deposit` row per save ────────────────────────────────────────
-- Body as in 20261130000006 plus the deposit block. The row carries the three values.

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

  IF (NEW.deposit_amount, NEW.deposit_paid_on, NEW.preliminary_contract_on)
       IS DISTINCT FROM (OLD.deposit_amount, OLD.deposit_paid_on, OLD.preliminary_contract_on) THEN
    INSERT INTO audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, metadata, performed_by)
    VALUES (NEW.agency_id, 'offer', NEW.id, 'field_change', 'deposit',
            OLD.deposit_amount::TEXT, NEW.deposit_amount::TEXT,
            v_meta || jsonb_strip_nulls(jsonb_build_object(
              'deposit_amount', NEW.deposit_amount,
              'deposit_paid_on', NEW.deposit_paid_on,
              'preliminary_contract_on', NEW.preliminary_contract_on,
              'first', OLD.deposit_amount IS NULL
            )),
            v_user);
  END IF;

  RETURN NEW;
END;
$$;

-- ── record_deposit ───────────────────────────────────────────────────────────
-- Records or corrects the deposit of an accepted sale offer. A NULL contract date keeps the one
-- already saved (it can be added later, never cleared here). Reserves an `active` listing.

CREATE OR REPLACE FUNCTION public.record_deposit(
  p_offer_id    UUID,
  p_amount      NUMERIC,
  p_paid_on     DATE,
  p_contract_on DATE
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

  SELECT * INTO v_offer FROM offers WHERE id = p_offer_id AND agency_id = v_agency FOR UPDATE;
  IF v_offer.id IS NULL THEN
    RAISE EXCEPTION 'errors.not_found';
  END IF;
  IF v_offer.status <> 'accepted' THEN
    RAISE EXCEPTION 'errors.offer.deposit_not_accepted';
  END IF;
  IF (SELECT offer_type FROM listings WHERE id = v_offer.listing_id) IS DISTINCT FROM 'sale' THEN
    RAISE EXCEPTION 'errors.offer.deposit_rent';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'errors.offer.deposit_amount';
  END IF;
  IF p_paid_on IS NULL THEN
    RAISE EXCEPTION 'errors.offer.deposit_paid_on';
  END IF;

  PERFORM set_config('app.offer_write', 'rpc', true);
  UPDATE offers
  SET deposit_amount = p_amount,
      deposit_paid_on = p_paid_on,
      preliminary_contract_on = COALESCE(p_contract_on, preliminary_contract_on)
  WHERE id = v_offer.id;
  PERFORM set_config('app.offer_write', '', true);

  UPDATE listings SET status = 'reserved'
  WHERE id = v_offer.listing_id AND agency_id = v_agency AND status = 'active';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_deposit(UUID, NUMERIC, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_deposit(UUID, NUMERIC, DATE, DATE) TO authenticated;
