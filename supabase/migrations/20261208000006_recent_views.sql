-- 20261208000006_recent_views.sql
-- app-polish FR-SHL-02, AD-077: "Последно отворени". One row per user, agency and record, the
-- newest 20 kept. Titles are resolved at read time under RLS, so a merged, deleted or foreign
-- record never shows. Written only through record_view (no INSERT/UPDATE policy for members).

CREATE TABLE recent_views (
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agency_id   UUID        NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  entity_type TEXT        NOT NULL CHECK (entity_type IN ('contact', 'opportunity', 'property', 'inquiry')),
  entity_id   UUID        NOT NULL,
  viewed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, agency_id, entity_type, entity_id)
);

-- The sidebar's read and the keep-20 trim: newest first per user and agency.
CREATE INDEX idx_recent_views_user_agency_viewed ON recent_views (user_id, agency_id, viewed_at DESC);
CREATE INDEX idx_recent_views_agency_id ON recent_views (agency_id);

ALTER TABLE recent_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE recent_views FORCE ROW LEVEL SECURITY;

-- Own rows in the active agency only; nobody else's history, not even a manager's view of it.
CREATE POLICY "recent_views_select_own" ON recent_views
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND agency_id = current_agency_id());

CREATE POLICY "recent_views_delete_own" ON recent_views
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND agency_id = current_agency_id());

REVOKE ALL ON recent_views FROM anon;
REVOKE INSERT, UPDATE ON recent_views FROM authenticated;
GRANT SELECT, DELETE ON recent_views TO authenticated;

-- Records that the caller opened a record. SECURITY DEFINER because members can't write the
-- table; it checks itself that the record is in the caller's agency (read under the caller's
-- RLS is not possible from a definer, so the agency is compared explicitly), upserts and trims
-- to the newest 20. Error codes are i18n keys.
CREATE OR REPLACE FUNCTION public.record_view(p_entity_type TEXT, p_entity_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user   UUID := auth.uid();
  v_agency UUID := current_agency_id();
  v_found  BOOLEAN;
BEGIN
  IF v_user IS NULL OR v_agency IS NULL THEN
    RAISE EXCEPTION 'errors.unauthorized' USING ERRCODE = '42501';
  END IF;

  v_found := CASE p_entity_type
    WHEN 'contact'     THEN EXISTS (SELECT 1 FROM contacts      WHERE id = p_entity_id AND agency_id = v_agency)
    WHEN 'opportunity' THEN EXISTS (SELECT 1 FROM opportunities WHERE id = p_entity_id AND agency_id = v_agency)
    WHEN 'property'    THEN EXISTS (SELECT 1 FROM properties    WHERE id = p_entity_id AND agency_id = v_agency)
    WHEN 'inquiry'     THEN EXISTS (SELECT 1 FROM inquiries     WHERE id = p_entity_id AND agency_id = v_agency)
    ELSE NULL
  END;

  IF v_found IS NULL THEN
    RAISE EXCEPTION 'errors.not_found' USING ERRCODE = '22023';
  END IF;
  IF NOT v_found THEN
    RAISE EXCEPTION 'errors.not_found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO recent_views (user_id, agency_id, entity_type, entity_id, viewed_at)
  VALUES (v_user, v_agency, p_entity_type, p_entity_id, now())
  ON CONFLICT (user_id, agency_id, entity_type, entity_id) DO UPDATE SET viewed_at = EXCLUDED.viewed_at;

  DELETE FROM recent_views
  WHERE user_id = v_user AND agency_id = v_agency
    AND (entity_type, entity_id) NOT IN (
      SELECT entity_type, entity_id FROM recent_views
      WHERE user_id = v_user AND agency_id = v_agency
      ORDER BY viewed_at DESC, entity_id
      LIMIT 20
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_view(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_view(TEXT, UUID) TO authenticated;
