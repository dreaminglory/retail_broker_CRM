-- work-views, Task 7 (AD-070): per-agency settings of the Exceptions rules. A row exists only
-- once an owner or manager has saved the settings screen; a missing row means the rule's default,
-- defined once in src/domain/exceptions/rules.ts. Not audited (no new entity type): the screen
-- shows the last updated_by / updated_at.

CREATE TABLE exception_rules (
  agency_id   UUID        NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  rule_key    TEXT        NOT NULL,
  enabled     BOOLEAN     NOT NULL,
  -- Minutes for unassigned_inquiry, days for deal_stale and overdue_tasks, 0 for a rule with no
  -- threshold. The ranges mirror RULE_DEFINITIONS in rules.ts.
  threshold   INTEGER     NOT NULL,
  severity    TEXT        NOT NULL,
  updated_by  UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (agency_id, rule_key),
  CONSTRAINT exception_rules_rule_key_check CHECK (rule_key IN (
    'unassigned_inquiry', 'deal_no_next_action', 'deal_stale', 'overdue_tasks', 'owner_deactivated'
  )),
  CONSTRAINT exception_rules_severity_check CHECK (severity IN ('critical', 'attention', 'info')),
  CONSTRAINT exception_rules_threshold_check CHECK (
    CASE rule_key
      WHEN 'unassigned_inquiry' THEN threshold BETWEEN 0 AND 1440
      WHEN 'deal_stale'         THEN threshold BETWEEN 1 AND 90
      WHEN 'overdue_tasks'      THEN threshold BETWEEN 0 AND 30
      ELSE threshold = 0
    END
  ),
  -- AD-068's safety net: work left with a deactivated member always shows.
  CONSTRAINT exception_rules_owner_deactivated_on CHECK (rule_key <> 'owner_deactivated' OR enabled)
);

-- The primary key (agency_id, rule_key) serves every read: all rows of one agency.

CREATE TRIGGER set_exception_rules_updated_at
  BEFORE UPDATE ON exception_rules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ── RLS ──────────────────────────────────────────────────────────────────────
-- Read by every member (the inquiry desk target and Today's card read the inquiry threshold);
-- written by owners and managers, in their own name (as stages, AD-045). No DELETE: switching a
-- rule off is a row with enabled = false.

ALTER TABLE exception_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE exception_rules FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_select" ON exception_rules
  FOR SELECT USING (agency_id = current_agency_id());

CREATE POLICY "config_insert" ON exception_rules
  FOR INSERT WITH CHECK (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
    AND updated_by = (SELECT auth.uid())
  );

CREATE POLICY "config_update" ON exception_rules
  FOR UPDATE USING (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
  )
  WITH CHECK (
    agency_id = current_agency_id()
    AND current_user_role() IN ('owner', 'manager')
    AND updated_by = (SELECT auth.uid())
  );

REVOKE ALL ON exception_rules FROM anon;
REVOKE DELETE, TRUNCATE ON exception_rules FROM authenticated;
