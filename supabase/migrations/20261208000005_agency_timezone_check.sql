-- 20261208000005_agency_timezone_check.sql
-- app-polish review fix: agencies.settings->>'timezone' must be a zone Postgres knows, or absent
-- (Europe/Sofia is the default). Eight functions (smart lists, last touch, mandates, the
-- properties counts) turn it into the agency-local day with AT TIME ZONE; an unknown zone would
-- make each of them fail for that agency. Checked where it is stored, the strongest layer.
-- An existing bad value is dropped first, which is what every reader already falls back to.

CREATE OR REPLACE FUNCTION public.is_valid_timezone(p_tz TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
  IF p_tz IS NULL THEN
    RETURN true;
  END IF;
  IF p_tz = '' THEN
    RETURN false;
  END IF;
  PERFORM TIMESTAMPTZ '2000-01-01 00:00Z' AT TIME ZONE p_tz;
  RETURN true;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_valid_timezone(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_valid_timezone(TEXT) TO authenticated, service_role;

UPDATE agencies SET settings = settings - 'timezone'
WHERE NOT public.is_valid_timezone(settings->>'timezone');

ALTER TABLE agencies
  ADD CONSTRAINT agencies_settings_timezone_valid CHECK (public.is_valid_timezone(settings->>'timezone'));
