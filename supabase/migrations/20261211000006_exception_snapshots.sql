-- manager-insight (spec "Exception snapshots"), Task 15. AD-086: once a day at the agency's 08:xx
-- the cron records how many Exceptions items are open per rule and responsible member, for the
-- 12-week trend. Written only by the cron (service role) through record_exception_snapshot; read
-- by owners and managers; no member writes. Rows older than 400 days go in the same call.

CREATE TABLE exception_snapshots (
  agency_id      UUID    NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  day            DATE    NOT NULL,          -- agency-local
  rule           TEXT    NOT NULL,
  -- NULL = no responsible member. A deleted user takes their history with them: SET NULL could
  -- collide with the day's no-owner row.
  broker_id      UUID    REFERENCES auth.users(id) ON DELETE CASCADE,
  open_count     INTEGER NOT NULL CHECK (open_count >= 0),
  critical_count INTEGER NOT NULL CHECK (critical_count >= 0 AND critical_count <= open_count),
  CONSTRAINT exception_snapshots_rule_check CHECK (rule IN (
    'unassigned_inquiry', 'deal_no_next_action', 'deal_stale', 'overdue_tasks',
    'owner_deactivated', 'mandate_expiring', 'deposit_no_contract'
  ))
);

-- One row per agency, day, rule and member, the no-owner row included.
CREATE UNIQUE INDEX uq_exception_snapshots_key ON exception_snapshots
  (agency_id, day, rule, COALESCE(broker_id, '00000000-0000-0000-0000-000000000000'::uuid));

ALTER TABLE exception_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE exception_snapshots FORCE ROW LEVEL SECURITY;

CREATE POLICY "manager_select" ON exception_snapshots
  FOR SELECT USING (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  );
-- No INSERT/UPDATE/DELETE policy: members never write. The service role bypasses RLS.

REVOKE ALL ON exception_snapshots FROM anon, authenticated;
GRANT SELECT ON exception_snapshots TO authenticated;
GRANT SELECT, INSERT, DELETE ON exception_snapshots TO service_role;

-- Replaces the agency's rows for p_day with p_rows (a rerun the same day keeps the latest), and
-- deletes its rows older than 400 days. One transaction. p_rows: [{rule, broker_id, open_count,
-- critical_count}]. Returns the rows written.
CREATE OR REPLACE FUNCTION public.record_exception_snapshot(p_agency UUID, p_day DATE, p_rows JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_written INTEGER;
BEGIN
  DELETE FROM exception_snapshots WHERE agency_id = p_agency AND day = p_day;

  INSERT INTO exception_snapshots (agency_id, day, rule, broker_id, open_count, critical_count)
  SELECT p_agency, p_day, r.rule, r.broker_id, r.open_count, r.critical_count
    FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb))
         AS r(rule TEXT, broker_id UUID, open_count INTEGER, critical_count INTEGER);
  GET DIAGNOSTICS v_written = ROW_COUNT;

  DELETE FROM exception_snapshots WHERE agency_id = p_agency AND day < p_day - 400;
  RETURN v_written;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_exception_snapshot(UUID, DATE, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_exception_snapshot(UUID, DATE, JSONB) TO service_role;
