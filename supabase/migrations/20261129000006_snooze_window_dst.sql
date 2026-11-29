-- work-views, Phase 3–4 review finding 1 (AD-071): a snooze ends at the agency midnight that
-- starts the chosen date, at most day +31. Across the October clock change those 31 agency days
-- hold 31 × 24 h + 1 h, so the last date the dialog offers could be refused by the 31 × 24 h
-- limit. Both the table's CHECK and snooze_exception now allow 31 days and 1 hour; the app keeps
-- the date itself to day +31 (snoozeDateError) and mirrors the window in MAX_SNOOZE_WINDOW_MS.

ALTER TABLE exception_snoozes DROP CONSTRAINT exception_snoozes_window_check;
ALTER TABLE exception_snoozes ADD CONSTRAINT exception_snoozes_window_check CHECK (
  snoozed_until > created_at AND snoozed_until <= created_at + interval '31 days 1 hour'
);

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
  IF p_until IS NULL OR p_until <= now() OR p_until > now() + interval '31 days 1 hour' THEN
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

-- CREATE OR REPLACE keeps the grants; restated so the file stands on its own.
REVOKE EXECUTE ON FUNCTION public.snooze_exception(UUID, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.snooze_exception(UUID, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;
