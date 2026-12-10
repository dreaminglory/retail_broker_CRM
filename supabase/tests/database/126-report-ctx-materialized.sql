-- manager-insight Task 19 (AC-14): every report function evaluates its context once a call
-- (`ctx AS MATERIALIZED`). An inlined ctx re-ran report_scope() and mandate_agency_timezone() per
-- row: report_funnel took 478 ms on 2,000 deals instead of 38 (scripts/manager-insight/scale.sql).
BEGIN;
SELECT plan(2);

SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private') AND p.prosrc ~ 'WITH ctx AS \('),
  0, 'no function has an inlinable ctx CTE');
SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private') AND p.prosrc ~ 'WITH ctx AS MATERIALIZED \('),
  7, 'the seven report bodies materialize ctx');

SELECT * FROM finish();
ROLLBACK;
