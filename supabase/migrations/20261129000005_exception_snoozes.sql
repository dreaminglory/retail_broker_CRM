-- work-views, Task 8 (AD-071): snoozing a deal item on Exceptions until a date. Append-only
-- except for ending a snooze early ("Върни сега") or replacing it. Read only by Exceptions.
--
-- Writes: the app calls snooze_exception / end_exception_snooze, SECURITY INVOKER, so they write
-- with the caller's own privileges (founder, Task 8): owners and managers may INSERT a row in
-- their own name and UPDATE only ended_at / ended_by. The rules hold for a direct API write too,
-- because the triggers below enforce them, not the RPCs. Refusals are i18n keys:
--   errors.forbidden                         not an owner or manager
--   ExceptionsPage.snooze.errors.rule        not a deal rule
--   ExceptionsPage.snooze.errors.until       not after now, or more than 31 days ahead
--   ExceptionsPage.snooze.errors.reason      reason over 200 characters
--   ExceptionsPage.snooze.errors.notFound    no such deal (or open snooze) in the caller's agency
--   ExceptionsPage.snooze.errors.critical    the rule is saved as critical
--   ExceptionsPage.snooze.errors.ended       the snooze has already ended

CREATE TABLE exception_snoozes (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id      UUID        NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  rule_key       TEXT        NOT NULL,
  opportunity_id UUID        NOT NULL,
  snoozed_by     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  snoozed_until  TIMESTAMPTZ NOT NULL,
  reason         TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at       TIMESTAMPTZ,
  ended_by       UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  -- The snooze goes with its deal, like the deal's tasks.
  CONSTRAINT fk_exception_snoozes_opportunity FOREIGN KEY (agency_id, opportunity_id)
    REFERENCES opportunities (agency_id, id) ON DELETE CASCADE,
  CONSTRAINT exception_snoozes_rule_key_check CHECK (rule_key IN ('deal_no_next_action', 'deal_stale')),
  CONSTRAINT exception_snoozes_window_check CHECK (
    snoozed_until > created_at AND snoozed_until <= created_at + interval '31 days'
  ),
  CONSTRAINT exception_snoozes_reason_length CHECK (reason IS NULL OR char_length(reason) <= 200),
  -- ended_by may go NULL with its user; it is never set on an open snooze.
  CONSTRAINT exception_snoozes_ended_check CHECK (ended_by IS NULL OR ended_at IS NOT NULL)
);

-- One open snooze per deal; the RPC ends the open one before inserting.
CREATE UNIQUE INDEX uq_exception_snoozes_open ON exception_snoozes (opportunity_id) WHERE ended_at IS NULL;
-- Exceptions reads the agency's open snoozes.
CREATE INDEX idx_exception_snoozes_agency_open ON exception_snoozes (agency_id, snoozed_until) WHERE ended_at IS NULL;
CREATE INDEX idx_exception_snoozes_agency_id ON exception_snoozes (agency_id);

-- ── Rules that RLS cannot express ────────────────────────────────────────────

-- A new snooze: never on a rule saved as critical (a missing row is the rule's default,
-- `attention` for both deal rules, pinned in rules.test.ts); stamped now, open.
CREATE FUNCTION enforce_exception_snooze_insert() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF COALESCE((SELECT severity FROM exception_rules
               WHERE agency_id = NEW.agency_id AND rule_key = NEW.rule_key), 'attention') = 'critical' THEN
    RAISE EXCEPTION 'ExceptionsPage.snooze.errors.critical';
  END IF;
  NEW.created_at := now();
  NEW.ended_at := NULL;
  NEW.ended_by := NULL;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION enforce_exception_snooze_insert() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER exception_snoozes_insert
  BEFORE INSERT ON exception_snoozes
  FOR EACH ROW EXECUTE FUNCTION enforce_exception_snooze_insert();

-- Ending a snooze: once, by the caller, at now (or at its own end when it had already run out).
CREATE FUNCTION enforce_exception_snooze_end() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'ExceptionsPage.snooze.errors.ended';
  END IF;
  NEW.ended_at := LEAST(now(), OLD.snoozed_until);
  NEW.ended_by := (SELECT auth.uid());
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION enforce_exception_snooze_end() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER exception_snoozes_end
  BEFORE UPDATE ON exception_snoozes
  FOR EACH ROW EXECUTE FUNCTION enforce_exception_snooze_end();

-- ── RLS ──────────────────────────────────────────────────────────────────────

ALTER TABLE exception_snoozes ENABLE ROW LEVEL SECURITY;
ALTER TABLE exception_snoozes FORCE ROW LEVEL SECURITY;

CREATE POLICY "config_select" ON exception_snoozes
  FOR SELECT USING (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  );

CREATE POLICY "config_insert" ON exception_snoozes
  FOR INSERT WITH CHECK (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
    AND snoozed_by = (SELECT auth.uid())
  );

CREATE POLICY "config_update" ON exception_snoozes
  FOR UPDATE USING (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  )
  WITH CHECK (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  );

-- No DELETE: rows go with their deal. Only these columns can be written.
REVOKE ALL ON exception_snoozes FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON exception_snoozes FROM authenticated;
GRANT INSERT (agency_id, rule_key, opportunity_id, snoozed_by, snoozed_until, reason) ON exception_snoozes TO authenticated;
GRANT UPDATE (ended_at, ended_by) ON exception_snoozes TO authenticated;

-- ── RPCs ─────────────────────────────────────────────────────────────────────

-- Snooze a deal item until p_until (the agency midnight starting the chosen date, computed by
-- the app). Ends any open snooze on the deal first, in the same transaction.
CREATE OR REPLACE FUNCTION public.snooze_exception(
  p_opportunity_id UUID,
  p_rule_key TEXT,
  p_until TIMESTAMPTZ,
  p_reason TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_agency_id UUID := current_agency_id();
  v_reason    TEXT := NULLIF(btrim(p_reason), '');
  v_id        UUID;
BEGIN
  IF COALESCE(current_user_role(), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;
  IF p_rule_key IS NULL OR p_rule_key NOT IN ('deal_no_next_action', 'deal_stale') THEN
    RAISE EXCEPTION 'ExceptionsPage.snooze.errors.rule';
  END IF;
  IF p_until IS NULL OR p_until <= now() OR p_until > now() + interval '31 days' THEN
    RAISE EXCEPTION 'ExceptionsPage.snooze.errors.until';
  END IF;
  IF v_reason IS NOT NULL AND char_length(v_reason) > 200 THEN
    RAISE EXCEPTION 'ExceptionsPage.snooze.errors.reason';
  END IF;
  PERFORM 1 FROM opportunities WHERE id = p_opportunity_id AND agency_id = v_agency_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ExceptionsPage.snooze.errors.notFound';
  END IF;

  UPDATE exception_snoozes SET ended_at = now()
  WHERE opportunity_id = p_opportunity_id AND agency_id = v_agency_id AND ended_at IS NULL;

  INSERT INTO exception_snoozes (agency_id, rule_key, opportunity_id, snoozed_by, snoozed_until, reason)
  VALUES (v_agency_id, p_rule_key, p_opportunity_id, (SELECT auth.uid()), p_until, v_reason)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.snooze_exception(UUID, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.snooze_exception(UUID, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

-- "Върни сега": end an open snooze at once.
CREATE OR REPLACE FUNCTION public.end_exception_snooze(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_user_role(), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'errors.forbidden';
  END IF;
  UPDATE exception_snoozes SET ended_at = now()
  WHERE id = p_id AND agency_id = current_agency_id() AND ended_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ExceptionsPage.snooze.errors.notFound';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.end_exception_snooze(UUID) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.end_exception_snooze(UUID) TO authenticated;
