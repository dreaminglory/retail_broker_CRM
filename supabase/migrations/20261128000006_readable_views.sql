-- ==============================================================================
-- data-history, Task 7 (AD-067, FR-AUD-08): readable views for Studio, SQL and exports.
-- Each shows its table's own columns (without search_vector) and a name next to every id it
-- references. WITH (security_invoker = true): the reader's RLS on every table decides what they
-- see, so a member of one agency reads no row of another and anon reads nothing. They store
-- nothing and add no rule; no screen reads them yet (manager-insight will).
-- Member names: profiles.display_name, else the email. Joins also match agency_id, so a name
-- never comes from another agency's row.
-- ==============================================================================

-- ── deals_readable ───────────────────────────────────────────────────────────

CREATE VIEW public.deals_readable WITH (security_invoker = true) AS
  SELECT
    o.id,
    o.agency_id,
    o.title,
    o.type,
    o.status,
    o.temperature,
    o.stage_id,
    s.name                                            AS stage_name,
    o.assigned_to,
    COALESCE(NULLIF(owner.display_name, ''), owner.email) AS owner_name,
    o.primary_contact_id,
    c.display_name                                    AS contact_name,
    o.source_id,
    ls.name                                           AS source_name,
    o.inquiry_id,
    o.expected_value,
    o.currency,
    o.notes,
    o.next_action_at,
    na.title                                          AS next_action_title,
    o.closed_at,
    o.lost_reason,
    o.created_by,
    COALESCE(NULLIF(creator.display_name, ''), creator.email) AS creator_name,
    o.created_at,
    o.updated_at
  FROM opportunities o
  LEFT JOIN stages s        ON s.id = o.stage_id AND s.agency_id = o.agency_id
  LEFT JOIN profiles owner  ON owner.id = o.assigned_to
  LEFT JOIN contacts c      ON c.id = o.primary_contact_id AND c.agency_id = o.agency_id
  LEFT JOIN lead_sources ls ON ls.id = o.source_id AND ls.agency_id = o.agency_id
  LEFT JOIN profiles creator ON creator.id = o.created_by
  -- The pending task next_action_at comes from (sync_opportunity_next_action: earliest due).
  LEFT JOIN LATERAL (
    SELECT t.title FROM tasks t
    WHERE t.agency_id = o.agency_id AND t.opportunity_id = o.id
      AND t.status = 'pending' AND t.due_at IS NOT NULL
    ORDER BY t.due_at, t.created_at
    LIMIT 1
  ) na ON true;

-- ── tasks_readable ───────────────────────────────────────────────────────────

CREATE VIEW public.tasks_readable WITH (security_invoker = true) AS
  SELECT
    t.id,
    t.agency_id,
    t.title,
    t.description,
    t.task_type,
    t.status,
    t.channel,
    t.outcome,
    t.due_at,
    t.completed_at,
    t.assigned_to,
    COALESCE(NULLIF(assignee.display_name, ''), assignee.email) AS assignee_name,
    t.created_by,
    COALESCE(NULLIF(creator.display_name, ''), creator.email)   AS creator_name,
    t.opportunity_id,
    o.title                                                      AS deal_title,
    t.contact_id,
    c.display_name                                               AS contact_name,
    t.property_id,
    p.code                                                       AS property_code,
    t.inquiry_id,
    i.caller_name                                                AS inquiry_caller,
    t.created_at,
    t.updated_at
  FROM tasks t
  LEFT JOIN profiles assignee ON assignee.id = t.assigned_to
  LEFT JOIN profiles creator  ON creator.id = t.created_by
  LEFT JOIN opportunities o   ON o.id = t.opportunity_id AND o.agency_id = t.agency_id
  LEFT JOIN contacts c        ON c.id = t.contact_id AND c.agency_id = t.agency_id
  LEFT JOIN properties p      ON p.id = t.property_id AND p.agency_id = t.agency_id
  LEFT JOIN inquiries i       ON i.id = t.inquiry_id AND i.agency_id = t.agency_id;

-- ── contacts_readable ────────────────────────────────────────────────────────

CREATE VIEW public.contacts_readable WITH (security_invoker = true) AS
  SELECT
    c.id,
    c.agency_id,
    c.type,
    c.display_name,
    c.first_name,
    c.last_name,
    c.company_name,
    c.status,
    c.notes,
    -- The primary phone or email, else the oldest of that type.
    (SELECT m.value FROM contact_methods m
      WHERE m.agency_id = c.agency_id AND m.contact_id = c.id AND m.type = 'phone'
      ORDER BY m.is_primary DESC, m.created_at, m.id LIMIT 1) AS primary_phone,
    (SELECT m.value FROM contact_methods m
      WHERE m.agency_id = c.agency_id AND m.contact_id = c.id AND m.type = 'email'
      ORDER BY m.is_primary DESC, m.created_at, m.id LIMIT 1) AS primary_email,
    -- Open = active or nurture, as primary contact or participant (as the join step counts).
    (SELECT count(*)::int FROM opportunities o
      WHERE o.agency_id = c.agency_id AND o.status IN ('active', 'nurture')
        AND (o.primary_contact_id = c.id
             OR EXISTS (SELECT 1 FROM opportunity_participants op
                        WHERE op.agency_id = c.agency_id AND op.opportunity_id = o.id AND op.contact_id = c.id))
    ) AS open_deal_count,
    c.external_ref,
    c.import_job_id,
    c.created_by,
    COALESCE(NULLIF(creator.display_name, ''), creator.email) AS creator_name,
    c.created_at,
    c.updated_at
  FROM contacts c
  LEFT JOIN profiles creator ON creator.id = c.created_by;

-- ── inquiries_readable ───────────────────────────────────────────────────────

CREATE VIEW public.inquiries_readable WITH (security_invoker = true) AS
  SELECT
    i.id,
    i.agency_id,
    i.status,
    i.caller_name,
    i.caller_phone,
    i.caller_email,
    i.subject,
    i.description,
    i.source_id,
    ls.name                                                 AS source_name,
    i.source_description,
    i.assigned_to,
    COALESCE(NULLIF(broker.display_name, ''), broker.email) AS broker_name,
    i.contact_id,
    c.display_name                                          AS contact_name,
    i.opportunity_id,
    o.title                                                 AS deal_title,
    i.dismissed_reason,
    i.external_ref,
    i.raw_payload,
    i.import_job_id,
    i.received_at,
    i.contacted_at,
    i.joined_at,
    i.created_by,
    COALESCE(NULLIF(creator.display_name, ''), creator.email) AS creator_name,
    i.created_at,
    i.updated_at
  FROM inquiries i
  LEFT JOIN lead_sources ls  ON ls.id = i.source_id AND ls.agency_id = i.agency_id
  LEFT JOIN profiles broker  ON broker.id = i.assigned_to
  LEFT JOIN contacts c       ON c.id = i.contact_id AND c.agency_id = i.agency_id
  LEFT JOIN opportunities o  ON o.id = i.opportunity_id AND o.agency_id = i.agency_id
  LEFT JOIN profiles creator ON creator.id = i.created_by;

-- ── Grants: members only ─────────────────────────────────────────────────────

REVOKE ALL ON public.deals_readable, public.tasks_readable, public.contacts_readable, public.inquiries_readable
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.deals_readable, public.tasks_readable, public.contacts_readable, public.inquiries_readable
  TO authenticated;
