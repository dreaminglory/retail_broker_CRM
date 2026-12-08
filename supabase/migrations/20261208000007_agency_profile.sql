-- 20261208000007_agency_profile.sql
-- app-polish FR-SET-07, AD-078: the agency's name, timezone and logo, owner only.
--
-- 1. agencies.logo_path: the object's path in the agency-logos bucket, NULL for no logo.
-- 2. The old owners_can_update_agency policy let an owner change every column (slug,
--    property_code_seq, any settings key). It goes: the only member write to agencies is now
--    update_agency_profile, which touches name, settings.timezone and logo_path only.
-- 3. The agency-logos bucket (public read, ≤ 512 KB, PNG/JPEG/WebP) and its Storage policies:
--    the owner writes inside their agency's folder only.

ALTER TABLE agencies ADD COLUMN logo_path TEXT NULL;

-- `<agency id>/<file>`, one level, no traversal. The RPC checks the agency part.
ALTER TABLE agencies
  ADD CONSTRAINT agencies_logo_path_format CHECK (
    logo_path IS NULL
    OR (logo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$' AND logo_path NOT LIKE '%..%')
  );

DROP POLICY IF EXISTS "owners_can_update_agency" ON agencies;

CREATE OR REPLACE FUNCTION public.update_agency_profile(p_name TEXT, p_timezone TEXT, p_logo_path TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_agency UUID := current_agency_id();
  v_name   TEXT := btrim(coalesce(p_name, ''));
BEGIN
  IF v_agency IS NULL THEN
    RAISE EXCEPTION 'errors.unauthorized' USING ERRCODE = '42501';
  END IF;
  IF current_user_role() IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'errors.forbidden' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'errors.agency.name_length' USING ERRCODE = '22023';
  END IF;
  IF p_timezone IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = p_timezone) THEN
    RAISE EXCEPTION 'errors.agency.timezone_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_logo_path IS NOT NULL
     AND (split_part(p_logo_path, '/', 1) <> v_agency::text
          OR p_logo_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'
          OR p_logo_path LIKE '%..%') THEN
    RAISE EXCEPTION 'errors.agency.logo_invalid' USING ERRCODE = '22023';
  END IF;

  UPDATE agencies
  SET name      = v_name,
      settings  = jsonb_set(coalesce(settings, '{}'::jsonb), '{timezone}', to_jsonb(p_timezone)),
      logo_path = p_logo_path
  WHERE id = v_agency;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_agency_profile(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_agency_profile(TEXT, TEXT, TEXT) TO authenticated;

-- ── Storage ─────────────────────────────────────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('agency-logos', 'agency-logos', true, 524288, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Reads go through the public URL (no policy needed). The owner may also list and remove their
-- own folder's files; nobody else writes to the bucket.
CREATE POLICY "agency_logos_owner_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'agency-logos'
    AND (storage.foldername(name))[1] = public.current_agency_id()::text
    AND public.current_user_role() = 'owner'
  );

CREATE POLICY "agency_logos_owner_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'agency-logos'
    AND (storage.foldername(name))[1] = public.current_agency_id()::text
    AND public.current_user_role() = 'owner'
  );

CREATE POLICY "agency_logos_owner_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'agency-logos'
    AND (storage.foldername(name))[1] = public.current_agency_id()::text
    AND public.current_user_role() = 'owner'
  )
  WITH CHECK (
    bucket_id = 'agency-logos'
    AND (storage.foldername(name))[1] = public.current_agency_id()::text
    AND public.current_user_role() = 'owner'
  );

CREATE POLICY "agency_logos_owner_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'agency-logos'
    AND (storage.foldername(name))[1] = public.current_agency_id()::text
    AND public.current_user_role() = 'owner'
  );
