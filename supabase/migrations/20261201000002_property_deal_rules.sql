-- property-deals, Task 13 (FR-MGR-09, FR-MGR-10, AD-075): two Exceptions rules.
--   mandate_expiring     open exclusive mandates expiring within N agency days (1–60, default 14)
--   deposit_no_contract  deposits paid N or more days ago with no preliminary contract (1–60, default 7)
-- Defaults live in src/domain/exceptions/rules.ts; these CHECKs mirror its ranges. Neither rule is
-- snoozable: exception_snoozes keeps its two deal rules (X2). The reads use the partial indexes
-- idx_mandates_agency_exclusive_open and idx_offers_agency_deposit_no_contract.

ALTER TABLE exception_rules
  DROP CONSTRAINT exception_rules_rule_key_check,
  DROP CONSTRAINT exception_rules_threshold_check;

ALTER TABLE exception_rules
  ADD CONSTRAINT exception_rules_rule_key_check CHECK (rule_key IN (
    'unassigned_inquiry', 'deal_no_next_action', 'deal_stale', 'overdue_tasks', 'owner_deactivated',
    'mandate_expiring', 'deposit_no_contract'
  )),
  ADD CONSTRAINT exception_rules_threshold_check CHECK (
    CASE rule_key
      WHEN 'unassigned_inquiry'  THEN threshold BETWEEN 0 AND 1440
      WHEN 'deal_stale'          THEN threshold BETWEEN 1 AND 90
      WHEN 'overdue_tasks'       THEN threshold BETWEEN 0 AND 30
      WHEN 'mandate_expiring'    THEN threshold BETWEEN 1 AND 60
      WHEN 'deposit_no_contract' THEN threshold BETWEEN 1 AND 60
      ELSE threshold = 0
    END
  );
