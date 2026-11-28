-- ==============================================================================
-- data-history, Task 8 (AD-067, FR-AUD-08): properties_readable and audit_readable.
-- As 20261128000006: security_invoker, SELECT to authenticated only, names next to ids, joins
-- matched on agency_id.
-- ==============================================================================

-- ── properties_readable ──────────────────────────────────────────────────────

CREATE VIEW public.properties_readable WITH (security_invoker = true) AS
  SELECT
    p.id,
    p.agency_id,
    p.code,
    p.type,
    p.status,
    p.rooms,
    p.area_m2,
    p.plot_m2,
    p.floor,
    p.floors_total,
    p.construction,
    p.year_built,
    p.settlement_id,
    s.name_bg                                              AS settlement_name,
    p.area_id,
    a.name                                                 AS area_name,
    p.address,
    p.location_note,
    p.description,
    p.assigned_to,
    COALESCE(NULLIF(owner.display_name, ''), owner.email)  AS owner_name,
    -- The open listing (active or reserved). A property can have a sale and a rent one open at
    -- once; this shows the newest, and open_listing_count says when there are two.
    ol.offer_type                                          AS open_listing_type,
    ol.price                                               AS open_listing_price,
    ol.status                                              AS open_listing_status,
    (SELECT count(*)::int FROM listings l
      WHERE l.agency_id = p.agency_id AND l.property_id = p.id AND l.status IN ('active', 'reserved')
    )                                                      AS open_listing_count,
    -- Current parties (not ended): owners first, then by when they were added.
    (SELECT string_agg(c.display_name, ', ' ORDER BY
              array_position(ARRAY['owner', 'co_owner', 'representative', 'occupant'], pp.role), pp.created_at)
      FROM property_parties pp
      JOIN contacts c ON c.id = pp.contact_id AND c.agency_id = pp.agency_id
      WHERE pp.agency_id = p.agency_id AND pp.property_id = p.id AND pp.ended_at IS NULL
    )                                                      AS party_names,
    p.external_ref,
    p.import_job_id,
    p.created_by,
    COALESCE(NULLIF(creator.display_name, ''), creator.email) AS creator_name,
    p.created_at,
    p.updated_at
  FROM properties p
  LEFT JOIN settlements s    ON s.id = p.settlement_id
  LEFT JOIN areas a          ON a.id = p.area_id AND a.agency_id = p.agency_id
  LEFT JOIN profiles owner   ON owner.id = p.assigned_to
  LEFT JOIN profiles creator ON creator.id = p.created_by
  LEFT JOIN LATERAL (
    SELECT l.offer_type, l.price, l.status FROM listings l
    WHERE l.agency_id = p.agency_id AND l.property_id = p.id AND l.status IN ('active', 'reserved')
    ORDER BY l.listed_at DESC NULLS LAST, l.created_at DESC
    LIMIT 1
  ) ol ON true;

-- ── audit_readable ───────────────────────────────────────────────────────────

CREATE VIEW public.audit_readable WITH (security_invoker = true) AS
  SELECT
    al.id,
    al.agency_id,
    al.entity_type,
    al.entity_id,
    -- What the row is about, as a person would name it. NULL when the record is gone.
    CASE al.entity_type
      WHEN 'opportunity' THEN o.title
      WHEN 'contact'     THEN c.display_name
      WHEN 'property'    THEN '#' || p.code
      WHEN 'inquiry'     THEN COALESCE(i.caller_name, i.caller_phone, i.caller_email)
      WHEN 'listing'     THEN '#' || lp.code
    END                                                         AS entity_label,
    al.action,
    al.field_name,
    al.old_value,
    al.new_value,
    al.metadata,
    al.performed_by,
    COALESCE(NULLIF(performer.display_name, ''), performer.email) AS performer_name,
    al.performed_at
  FROM audit_log al
  LEFT JOIN profiles performer ON performer.id = al.performed_by
  LEFT JOIN opportunities o ON al.entity_type = 'opportunity' AND o.id = al.entity_id AND o.agency_id = al.agency_id
  LEFT JOIN contacts c      ON al.entity_type = 'contact'     AND c.id = al.entity_id AND c.agency_id = al.agency_id
  LEFT JOIN properties p    ON al.entity_type = 'property'    AND p.id = al.entity_id AND p.agency_id = al.agency_id
  LEFT JOIN inquiries i     ON al.entity_type = 'inquiry'     AND i.id = al.entity_id AND i.agency_id = al.agency_id
  LEFT JOIN listings l      ON al.entity_type = 'listing'     AND l.id = al.entity_id AND l.agency_id = al.agency_id
  LEFT JOIN properties lp   ON lp.id = l.property_id AND lp.agency_id = l.agency_id;

-- ── Grants: members only ─────────────────────────────────────────────────────

REVOKE ALL ON public.properties_readable, public.audit_readable FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.properties_readable, public.audit_readable TO authenticated;
