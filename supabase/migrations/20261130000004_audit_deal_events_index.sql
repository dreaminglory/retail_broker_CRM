-- 20261130000004_audit_deal_events_index.sql
-- spec: property-deals, Task 6 (AD-073). The deal timeline reads its viewings' audit rows by
-- metadata.opportunity_id, as the property timeline reads link and listing rows by
-- metadata.property_id (idx_audit_property). Offer rows (AD-074) will use it too.

CREATE INDEX idx_audit_deal_events
  ON audit_log (agency_id, (metadata ->> 'opportunity_id'), performed_at DESC)
  WHERE entity_type IN ('viewing', 'offer');
