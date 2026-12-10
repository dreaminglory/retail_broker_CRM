-- ==============================================================================
-- Seed Data for Development
-- Creates two Agencies (Alpha Imoti, Beta Estates), 3 Users each (Owner, Manager, Broker),
-- Contacts, Opportunities, Inquiries, Tasks and Notes.
-- Logins (password123): owner|manager|broker|broker2@alpha.bg and owner|manager|broker|broker2@beta.bg.
-- Task due dates are relative to now(), so Today always has overdue, due-today and
-- upcoming work after a `db reset` (Sprint 6, slice 6.1).
-- ==============================================================================

DO $$
DECLARE
  -- Agency 1: Alpha Imoti
  v_agency_1 UUID := '11111111-1111-1111-1111-111111111111';
  v_user_1_owner UUID := '11111111-2222-2222-2222-222222222222';
  v_user_1_manager UUID := '11111111-3333-3333-3333-333333333333';
  v_user_1_broker UUID := '11111111-4444-4444-4444-444444444444';

  v_stage_1_new UUID;
  v_stage_1_active UUID;
  v_stage_1_won UUID;
  
  v_source_1_portal UUID;
  v_source_1_website UUID;

  v_contact_1_1 UUID := '11111111-5555-5555-5555-555555555551';
  v_contact_1_2 UUID := '11111111-5555-5555-5555-555555555552';

  v_opp_1_1 UUID := '11111111-6666-6666-6666-666666666661';
  v_inq_1_1 UUID := '11111111-7777-7777-7777-777777777771';

  -- Agency 2: Beta Estates
  v_agency_2 UUID := '22222222-1111-1111-1111-111111111111';
  v_user_2_owner UUID := '22222222-2222-2222-2222-222222222222';
  v_user_2_manager UUID := '22222222-3333-3333-3333-333333333333';
  v_user_2_broker UUID := '22222222-4444-4444-4444-444444444444';

  v_stage_2_new UUID;
  v_stage_2_active UUID;
  v_stage_2_won UUID;
  
  v_source_2_portal UUID;
  v_source_2_website UUID;

  v_contact_2_1 UUID := '22222222-5555-5555-5555-555555555551';
  v_contact_2_2 UUID := '22222222-5555-5555-5555-555555555552';

  v_opp_2_1 UUID := '22222222-6666-6666-6666-666666666661';
  v_inq_2_1 UUID := '22222222-7777-7777-7777-777777777771';

  -- Today in agency time (Europe/Sofia, src/lib/time/agency-day.ts): 23:00 local, or a few
  -- minutes from now when the seed runs later than that, but never past local midnight.
  v_due_today TIMESTAMPTZ := least(
    greatest(
      (date_trunc('day', now() AT TIME ZONE 'Europe/Sofia') + interval '23 hours') AT TIME ZONE 'Europe/Sofia',
      now() + interval '5 minutes'
    ),
    (date_trunc('day', now() AT TIME ZONE 'Europe/Sofia') + interval '1 day' - interval '1 second') AT TIME ZONE 'Europe/Sofia'
  );

BEGIN
  -- 1. Create Users (Password for all: password123)
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
    email_change, phone_change
  ) VALUES 
  -- Alpha Imoti Users
  (v_user_1_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@alpha.bg', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"first_name":"Alice", "last_name":"AlphaOwner"}', now(), now(), '', '', '', '', '', ''),
  (v_user_1_manager, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'manager@alpha.bg', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"first_name":"Bob", "last_name":"AlphaManager"}', now(), now(), '', '', '', '', '', ''),
  (v_user_1_broker, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'broker@alpha.bg', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"first_name":"Charlie", "last_name":"AlphaBroker"}', now(), now(), '', '', '', '', '', ''),
  -- Beta Estates Users
  (v_user_2_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@beta.bg', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"first_name":"Diana", "last_name":"BetaOwner"}', now(), now(), '', '', '', '', '', ''),
  (v_user_2_manager, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'manager@beta.bg', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"first_name":"Evan", "last_name":"BetaManager"}', now(), now(), '', '', '', '', '', ''),
  (v_user_2_broker, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'broker@beta.bg', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"first_name":"Fiona", "last_name":"BetaBroker"}', now(), now(), '', '', '', '', '', '');

  -- Provide identity linkage for users
  INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at) VALUES
  (gen_random_uuid(), v_user_1_owner, v_user_1_owner::text, format('{"sub":"%s","email":"owner@alpha.bg"}', v_user_1_owner)::jsonb, 'email', now(), now()),
  (gen_random_uuid(), v_user_1_manager, v_user_1_manager::text, format('{"sub":"%s","email":"manager@alpha.bg"}', v_user_1_manager)::jsonb, 'email', now(), now()),
  (gen_random_uuid(), v_user_1_broker, v_user_1_broker::text, format('{"sub":"%s","email":"broker@alpha.bg"}', v_user_1_broker)::jsonb, 'email', now(), now()),
  (gen_random_uuid(), v_user_2_owner, v_user_2_owner::text, format('{"sub":"%s","email":"owner@beta.bg"}', v_user_2_owner)::jsonb, 'email', now(), now()),
  (gen_random_uuid(), v_user_2_manager, v_user_2_manager::text, format('{"sub":"%s","email":"manager@beta.bg"}', v_user_2_manager)::jsonb, 'email', now(), now()),
  (gen_random_uuid(), v_user_2_broker, v_user_2_broker::text, format('{"sub":"%s","email":"broker@beta.bg"}', v_user_2_broker)::jsonb, 'email', now(), now());

  -- 2. Create Agencies
  INSERT INTO public.agencies (id, name, slug) VALUES 
  (v_agency_1, 'Alpha Imoti', 'alpha-imoti'),
  (v_agency_2, 'Beta Estates', 'beta-estates');

  -- 3. Create Agency Memberships
  INSERT INTO public.agency_memberships (user_id, agency_id, role, status) VALUES
  (v_user_1_owner, v_agency_1, 'owner', 'active'),
  (v_user_1_manager, v_agency_1, 'manager', 'active'),
  (v_user_1_broker, v_agency_1, 'broker', 'active'),
  (v_user_2_owner, v_agency_2, 'owner', 'active'),
  (v_user_2_manager, v_agency_2, 'manager', 'active'),
  (v_user_2_broker, v_agency_2, 'broker', 'active');

  -- (Profiles are auto-created by the handle_new_user trigger on auth.users insert)

  -- 4. Seed Defaults for both agencies
  PERFORM public.seed_agency_defaults(v_agency_1, 'en');
  PERFORM public.seed_agency_defaults(v_agency_2, 'en');

  -- Fetch stage and source IDs for Alpha
  SELECT id INTO v_stage_1_new FROM public.stages WHERE agency_id = v_agency_1 AND name = 'New' LIMIT 1;
  SELECT id INTO v_stage_1_active FROM public.stages WHERE agency_id = v_agency_1 AND name = 'Active' LIMIT 1;
  SELECT id INTO v_stage_1_won FROM public.stages WHERE agency_id = v_agency_1 AND name = 'Won' LIMIT 1;
  SELECT id INTO v_source_1_portal FROM public.lead_sources WHERE agency_id = v_agency_1 AND name = 'Imot.bg' LIMIT 1;
  SELECT id INTO v_source_1_website FROM public.lead_sources WHERE agency_id = v_agency_1 AND name = 'Agency Website' LIMIT 1;

  -- Fetch stage and source IDs for Beta
  SELECT id INTO v_stage_2_new FROM public.stages WHERE agency_id = v_agency_2 AND name = 'New' LIMIT 1;
  SELECT id INTO v_stage_2_active FROM public.stages WHERE agency_id = v_agency_2 AND name = 'Active' LIMIT 1;
  SELECT id INTO v_stage_2_won FROM public.stages WHERE agency_id = v_agency_2 AND name = 'Won' LIMIT 1;
  SELECT id INTO v_source_2_portal FROM public.lead_sources WHERE agency_id = v_agency_2 AND name = 'Imot.bg' LIMIT 1;
  SELECT id INTO v_source_2_website FROM public.lead_sources WHERE agency_id = v_agency_2 AND name = 'Agency Website' LIMIT 1;

  -- 5. Create Contacts
  INSERT INTO public.contacts (id, agency_id, first_name, last_name, company_name, display_name, type) VALUES
  (v_contact_1_1, v_agency_1, 'Ivan', 'Ivanov', NULL, 'Ivan Ivanov', 'person'),
  (v_contact_1_2, v_agency_1, NULL, NULL, 'AlphaCorp', 'AlphaCorp', 'organization'),
  (v_contact_2_1, v_agency_2, 'Maria', 'Petrova', NULL, 'Maria Petrova', 'person'),
  (v_contact_2_2, v_agency_2, NULL, NULL, 'BetaHoldings', 'BetaHoldings', 'organization');

  INSERT INTO public.contact_methods (agency_id, contact_id, type, value, is_primary) VALUES
  (v_agency_1, v_contact_1_1, 'phone', '+359888111222', true),
  (v_agency_1, v_contact_1_2, 'email', 'office@alphacorp.bg', true),
  (v_agency_2, v_contact_2_1, 'phone', '+359888333444', true),
  (v_agency_2, v_contact_2_2, 'email', 'office@betaholdings.bg', true);

  -- 6. Create Inquiries
  INSERT INTO public.inquiries (id, agency_id, contact_id, source_id, status, raw_payload) VALUES
  (v_inq_1_1, v_agency_1, v_contact_1_1, v_source_1_portal, 'converted', '{"message": "Interested in Alpha property."}'::jsonb),
  (v_inq_2_1, v_agency_2, v_contact_2_1, v_source_2_website, 'converted', '{"message": "Looking for Beta options."}'::jsonb);

  -- 7. Create Opportunities
  INSERT INTO public.opportunities (id, agency_id, title, type, stage_id, source_id, inquiry_id, primary_contact_id, assigned_to, status, expected_value) VALUES
  (v_opp_1_1, v_agency_1, 'Alpha Opp 1', 'buyer', v_stage_1_active, v_source_1_portal, v_inq_1_1, v_contact_1_1, v_user_1_broker, 'active', 200000),
  (v_opp_2_1, v_agency_2, 'Beta Opp 1', 'seller', v_stage_2_new, v_source_2_website, v_inq_2_1, v_contact_2_1, v_user_2_broker, 'active', 150000);

  -- 8. Create Opportunity Participants
  INSERT INTO public.opportunity_participants (opportunity_id, agency_id, contact_id, role) VALUES
  (v_opp_1_1, v_agency_1, v_contact_1_1, 'buyer'),
  (v_opp_2_1, v_agency_2, v_contact_2_1, 'seller');

  -- 9. Create Tasks
  INSERT INTO public.tasks (agency_id, opportunity_id, assigned_to, title, task_type, due_at, status) VALUES
  (v_agency_1, v_opp_1_1, v_user_1_broker, 'Call Alpha lead', 'call', now() + interval '1 day', 'pending'),
  (v_agency_2, v_opp_2_1, v_user_2_broker, 'Prepare Beta docs', 'other', now() - interval '2 days', 'pending'),
  -- Alpha Today: one overdue, one due today, one upcoming, for the broker and the manager
  (v_agency_1, v_opp_1_1, v_user_1_broker, 'Send Ivan the shortlist', 'email', now() - interval '1 day', 'pending'),
  (v_agency_1, v_opp_1_1, v_user_1_broker, 'Confirm viewing with Ivan', 'call', v_due_today, 'pending'),
  (v_agency_1, v_opp_1_1, v_user_1_manager, 'Review Ivan''s financing', 'other', now() + interval '3 days', 'pending');

  -- 9b. New inquiries with BG mobile, Sofia landline and foreign phones (E.164)
  INSERT INTO public.inquiries (agency_id, source_id, assigned_to, status, caller_name, caller_phone, caller_email, subject, received_at, raw_payload) VALUES
  (v_agency_1, v_source_1_portal, v_user_1_broker, 'new', 'Georgi Dimitrov', '+359887654321', NULL, '2-bedroom in Lozenets', now() - interval '2 hours', '{"message": "Is the Lozenets flat still available?"}'::jsonb),
  (v_agency_1, v_source_1_website, NULL, 'new', 'Elena Stoyanova', '+35929876543', 'elena.stoyanova@example.bg', 'Office space near the centre', now() - interval '30 minutes', '{"message": "Please call me at the office."}'::jsonb),
  (v_agency_1, v_source_1_portal, v_user_1_broker, 'new', 'John Smith', '+447700900123', 'john.smith@example.co.uk', 'Holiday flat in Bansko', now() - interval '1 day', '{"message": "Buying from the UK."}'::jsonb),
  (v_agency_2, v_source_2_portal, v_user_2_broker, 'new', 'Klaus Weber', '+4915123456789', NULL, 'Sea-view apartment in Varna', now() - interval '3 hours', '{"message": "Looking for a sea view."}'::jsonb);

  -- 9c. Phone loop (spec phone-loop, T11): per agency a BG mobile and a landline `new` inquiry
  -- (Alpha's are in 9b), a contact with a saved Viber method and one active deal (Ivan, Maria),
  -- and a pending call due today for the broker (Alpha's is "Confirm viewing with Ivan").
  INSERT INTO public.contact_methods (agency_id, contact_id, type, value, is_primary) VALUES
  (v_agency_1, v_contact_1_1, 'viber', '+359898111222', false),
  (v_agency_2, v_contact_2_1, 'viber', '+359898333444', false);

  INSERT INTO public.inquiries (agency_id, source_id, assigned_to, status, caller_name, caller_phone, caller_email, subject, received_at, raw_payload) VALUES
  (v_agency_2, v_source_2_portal, v_user_2_broker, 'new', 'Desislava Todorova', '+359878112233', NULL, 'Flat in Sea Garden', now() - interval '1 hour', '{"message": "Call me on my mobile."}'::jsonb),
  (v_agency_2, v_source_2_website, NULL, 'new', 'Varna Office Ltd', '+35952611223', NULL, 'Office lease in Varna', now() - interval '20 minutes', '{"message": "Please call the office line."}'::jsonb);

  INSERT INTO public.tasks (agency_id, opportunity_id, contact_id, assigned_to, title, task_type, due_at, status) VALUES
  (v_agency_2, v_opp_2_1, v_contact_2_1, v_user_2_broker, 'Call Maria about the valuation', 'call', v_due_today, 'pending');

  -- 10. Create Notes
  INSERT INTO public.notes (agency_id, opportunity_id, created_by, content) VALUES
  (v_agency_1, v_opp_1_1, v_user_1_broker, 'Client is highly interested.'),
  (v_agency_2, v_opp_2_1, v_user_2_broker, 'Waiting on missing documents.');

END $$;

-- ==============================================================================
-- Properties (spec: properties, Task 4). Areas for Sofia and Plovdiv in both agencies,
-- 8 properties each across the seven types, sale and rent listings (one reserved, one
-- withdrawn, one closed), parties on the seeded contacts, candidate links in several
-- statuses on Alpha's buyer deal and a subject link on Beta's seller deal.
-- Codes come from the trigger (Alpha and Beta both start at #1001, in insert order).
-- No `selected` link: the E2E and manual checks add one.
-- ==============================================================================
DO $$
DECLARE
  v_agency_1 UUID := '11111111-1111-1111-1111-111111111111';
  v_broker_1 UUID := '11111111-4444-4444-4444-444444444444';
  v_manager_1 UUID := '11111111-3333-3333-3333-333333333333';
  v_agency_2 UUID := '22222222-1111-1111-1111-111111111111';
  v_broker_2 UUID := '22222222-4444-4444-4444-444444444444';

  v_sofia   UUID := (SELECT id FROM public.settlements WHERE ekatte = '68134');
  v_plovdiv UUID := (SELECT id FROM public.settlements WHERE ekatte = '56784');
  v_varna   UUID := (SELECT id FROM public.settlements WHERE ekatte = '10135');

  -- Areas: <agency>-8888-0000-0000-00000000000N
  v_a1_lozenets  UUID := '11111111-8888-0000-0000-000000000001';
  v_a1_mladost   UUID := '11111111-8888-0000-0000-000000000002';
  v_a1_center    UUID := '11111111-8888-0000-0000-000000000003';
  v_a1_karshiyaka UUID := '11111111-8888-0000-0000-000000000004';
  v_a1_trakia    UUID := '11111111-8888-0000-0000-000000000005';
  v_a2_lozenets  UUID := '22222222-8888-0000-0000-000000000001';
  v_a2_mladost   UUID := '22222222-8888-0000-0000-000000000002';
  v_a2_center    UUID := '22222222-8888-0000-0000-000000000003';
  v_a2_karshiyaka UUID := '22222222-8888-0000-0000-000000000004';
  v_a2_trakia    UUID := '22222222-8888-0000-0000-000000000005';

  -- Properties: <agency>-9999-0000-0000-00000000000N
  v_p1_1 UUID := '11111111-9999-0000-0000-000000000001';
  v_p1_2 UUID := '11111111-9999-0000-0000-000000000002';
  v_p1_3 UUID := '11111111-9999-0000-0000-000000000003';
  v_p1_4 UUID := '11111111-9999-0000-0000-000000000004';
  v_p1_5 UUID := '11111111-9999-0000-0000-000000000005';
  v_p1_6 UUID := '11111111-9999-0000-0000-000000000006';
  v_p1_7 UUID := '11111111-9999-0000-0000-000000000007';
  v_p1_8 UUID := '11111111-9999-0000-0000-000000000008';
  v_p2_1 UUID := '22222222-9999-0000-0000-000000000001';
  v_p2_2 UUID := '22222222-9999-0000-0000-000000000002';
  v_p2_3 UUID := '22222222-9999-0000-0000-000000000003';
  v_p2_4 UUID := '22222222-9999-0000-0000-000000000004';
  v_p2_5 UUID := '22222222-9999-0000-0000-000000000005';
  v_p2_6 UUID := '22222222-9999-0000-0000-000000000006';
  v_p2_7 UUID := '22222222-9999-0000-0000-000000000007';
  v_p2_8 UUID := '22222222-9999-0000-0000-000000000008';
BEGIN
  INSERT INTO public.areas (id, agency_id, settlement_id, name, sort_order) VALUES
  (v_a1_lozenets,   v_agency_1, v_sofia,   'Лозенец',   1),
  (v_a1_mladost,    v_agency_1, v_sofia,   'Младост 1', 2),
  (v_a1_center,     v_agency_1, v_sofia,   'Център',    3),
  (v_a1_karshiyaka, v_agency_1, v_plovdiv, 'Кършияка',  1),
  (v_a1_trakia,     v_agency_1, v_plovdiv, 'Тракия',    2),
  (v_a2_lozenets,   v_agency_2, v_sofia,   'Лозенец',   1),
  (v_a2_mladost,    v_agency_2, v_sofia,   'Младост 1', 2),
  (v_a2_center,     v_agency_2, v_sofia,   'Център',    3),
  (v_a2_karshiyaka, v_agency_2, v_plovdiv, 'Кършияка',  1),
  (v_a2_trakia,     v_agency_2, v_plovdiv, 'Тракия',    2);

  -- One row per insert so the codes follow this order.
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p1_1, v_agency_1, 0, 'apartment',   2, 68,  NULL, 4,    6,    'brick',  2008, v_sofia,   v_a1_lozenets,   'ул. Кричим 12, вх. А, ап. 9',  v_broker_1,  'Двустаен с южно изложение и гледка към Витоша.');
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p1_2, v_agency_1, 0, 'studio',      1, 38,  NULL, 2,    8,    'panel',  1985, v_sofia,   v_a1_mladost,    'бл. 14, вх. Б, ап. 21',        v_broker_1,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p1_3, v_agency_1, 0, 'maisonette',  4, 120, NULL, 6,    7,    'brick',  2015, v_sofia,   v_a1_center,     'ул. Солунска 30',              v_manager_1, 'Мезонет с тераса.');
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p1_4, v_agency_1, 0, 'house',       5, 180, 600,  NULL, 2,    'brick',  2001, v_plovdiv, v_a1_karshiyaka, 'ул. Ягодово 7',                v_broker_1,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p1_5, v_agency_1, 0, 'house_floor', 3, 95,  NULL, 1,    2,    'brick',  1978, v_plovdiv, v_a1_trakia,     'ул. Съединение 4, ет. 1',      v_broker_1,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p1_6, v_agency_1, 0, 'plot',        NULL, NULL, 1500, NULL, NULL, NULL,   NULL, v_plovdiv, NULL,            'местност Остромила',           v_manager_1, 'Регулиран парцел.');
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p1_7, v_agency_1, 0, 'garage',      NULL, 18, NULL,  -1,   6,    'brick',  2008, v_sofia,   v_a1_lozenets,   'ул. Кричим 12, гараж 3',       v_broker_1,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p1_8, v_agency_1, 0, 'apartment',   3, 92,  NULL, 5,    8,    'epk',    1992, v_sofia,   v_a1_mladost,    'бл. 102, вх. 3, ап. 15',       v_broker_1,  'Още без обява.');

  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p2_1, v_agency_2, 0, 'apartment',   3, 85,  NULL, 3,    5,    'brick',  2012, v_sofia,   v_a2_lozenets,   'ул. Златовръх 5, ап. 7',       v_broker_2,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p2_2, v_agency_2, 0, 'studio',      1, 42,  NULL, 7,    10,   'panel',  1988, v_sofia,   v_a2_mladost,    'бл. 8, вх. А, ап. 40',         v_broker_2,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p2_3, v_agency_2, 0, 'maisonette',  4, 140, NULL, 4,    5,    'brick',  2019, v_sofia,   v_a2_center,     'бул. Витоша 88',               v_broker_2,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p2_4, v_agency_2, 0, 'house',       6, 210, 800,  NULL, 3,    'brick',  2005, v_plovdiv, v_a2_karshiyaka, 'ул. Хризантема 2',             v_broker_2,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p2_5, v_agency_2, 0, 'house_floor', 2, 70,  NULL, 2,    2,    'brick',  1970, v_plovdiv, v_a2_trakia,     'ул. Освобождение 11, ет. 2',   v_broker_2,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p2_6, v_agency_2, 0, 'plot',        NULL, NULL, 900, NULL, NULL, NULL,   NULL, v_varna,   NULL,            'м-т Траката',                  v_broker_2,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p2_7, v_agency_2, 0, 'garage',      NULL, 20, NULL,  -1,   5,    'brick',  2012, v_sofia,   v_a2_lozenets,   'ул. Златовръх 5, гараж 1',     v_broker_2,  NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, plot_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  (v_p2_8, v_agency_2, 0, 'apartment',   2, 64,  NULL, 9,    12,   'brick',  2021, v_varna,   NULL,            'кв. Бриз, ул. Перла 3',        v_broker_2,  'С гледка към морето.');

  -- Listings: sale and rent; one reserved, one closed, one withdrawn per agency.
  -- A closed or withdrawn listing is inserted with that status (updates are refused).
  INSERT INTO public.listings (agency_id, property_id, offer_type, price, status, listed_at, closed_at) VALUES
  (v_agency_1, v_p1_1, 'sale', 185000, 'active',    now() - interval '20 days', NULL),
  (v_agency_1, v_p1_2, 'rent', 450,    'active',    now() - interval '10 days', NULL),
  (v_agency_1, v_p1_3, 'sale', 320000, 'reserved',  now() - interval '45 days', NULL),
  (v_agency_1, v_p1_4, 'sale', 260000, 'active',    now() - interval '30 days', NULL),
  (v_agency_1, v_p1_4, 'rent', 1200,   'withdrawn', now() - interval '90 days', now() - interval '60 days'),
  (v_agency_1, v_p1_5, 'rent', 700,    'active',    now() - interval '5 days',  NULL),
  (v_agency_1, v_p1_6, 'sale', 90000,  'active',    now() - interval '60 days', NULL),
  (v_agency_1, v_p1_7, 'sale', 25000,  'closed',    now() - interval '120 days', now() - interval '15 days'),
  (v_agency_2, v_p2_1, 'sale', 240000, 'active',    now() - interval '12 days', NULL),
  (v_agency_2, v_p2_2, 'rent', 550,    'active',    now() - interval '3 days',  NULL),
  (v_agency_2, v_p2_3, 'sale', 410000, 'reserved',  now() - interval '40 days', NULL),
  (v_agency_2, v_p2_4, 'sale', 295000, 'active',    now() - interval '25 days', NULL),
  (v_agency_2, v_p2_5, 'rent', 600,    'withdrawn', now() - interval '80 days', now() - interval '50 days'),
  (v_agency_2, v_p2_6, 'sale', 70000,  'active',    now() - interval '70 days', NULL),
  (v_agency_2, v_p2_7, 'sale', 28000,  'closed',    now() - interval '100 days', now() - interval '20 days'),
  (v_agency_2, v_p2_8, 'rent', 800,    'active',    now() - interval '7 days',  NULL);

  -- Parties on the seeded contacts (Ivan Ivanov, AlphaCorp; Maria Petrova, BetaHoldings).
  INSERT INTO public.property_parties (agency_id, property_id, contact_id, role, ended_at) VALUES
  (v_agency_1, v_p1_1, '11111111-5555-5555-5555-555555555552', 'owner',          NULL),
  (v_agency_1, v_p1_3, '11111111-5555-5555-5555-555555555552', 'representative', NULL),
  (v_agency_1, v_p1_5, '11111111-5555-5555-5555-555555555551', 'co_owner',       NULL),
  (v_agency_1, v_p1_7, '11111111-5555-5555-5555-555555555551', 'owner',          now() - interval '15 days'),
  (v_agency_2, v_p2_1, '22222222-5555-5555-5555-555555555551', 'owner',          NULL),
  (v_agency_2, v_p2_3, '22222222-5555-5555-5555-555555555552', 'owner',          NULL),
  (v_agency_2, v_p2_8, '22222222-5555-5555-5555-555555555552', 'occupant',       NULL);

  -- Alpha's buyer deal (Alpha Opp 1): candidates in several statuses.
  INSERT INTO public.opportunity_properties (agency_id, opportunity_id, property_id, relation, status, rejected_reason) VALUES
  (v_agency_1, '11111111-6666-6666-6666-666666666661', v_p1_1, 'candidate', 'offered',   NULL),
  (v_agency_1, '11111111-6666-6666-6666-666666666661', v_p1_3, 'candidate', 'viewed',    NULL),
  (v_agency_1, '11111111-6666-6666-6666-666666666661', v_p1_8, 'candidate', 'candidate', NULL),
  (v_agency_1, '11111111-6666-6666-6666-666666666661', v_p1_2, 'candidate', 'rejected',  'Твърде малък');

  -- Beta's seller deal (Beta Opp 1, Maria Petrova): her apartment is the subject.
  INSERT INTO public.opportunity_properties (agency_id, opportunity_id, property_id, relation) VALUES
  (v_agency_2, '22222222-6666-6666-6666-666666666661', v_p2_1, 'subject');
END $$;

-- ==============================================================================
-- Requirements (spec: requirements, Task 3). Buyer and tenant deals with their contacts,
-- a next task each, and requirements saved through save_requirement as each agency's broker,
-- so they pass the same checks and audit as the app's saves (AD-059).
--   Alpha Opp 1 (buyer, Ivan Ivanov): AC-1-like, Лозенец and Център in Sofia
--   Alpha Opp 2 (tenant, Petar Georgiev): a monthly budget only
--   Alpha Opp 3 (buyer, Nadezhda Koleva): no requirement (empty state, E2E)
--   Beta Opp 2 (buyer, Stefan Nikolov): Лозенец in Sofia and the whole of Varna
--   Beta Opp 3 (tenant, Radka Ilieva): Тракия in Plovdiv, monthly budget
--   Beta Opp 4 (buyer, Todor Marinov): no requirement
-- ==============================================================================
DO $$
DECLARE
  v_agency_1 UUID := '11111111-1111-1111-1111-111111111111';
  v_broker_1 UUID := '11111111-4444-4444-4444-444444444444';
  v_agency_2 UUID := '22222222-1111-1111-1111-111111111111';
  v_broker_2 UUID := '22222222-4444-4444-4444-444444444444';

  v_sofia   UUID := (SELECT id FROM public.settlements WHERE ekatte = '68134');
  v_plovdiv UUID := (SELECT id FROM public.settlements WHERE ekatte = '56784');
  v_varna   UUID := (SELECT id FROM public.settlements WHERE ekatte = '10135');

  v_stage_1 UUID := (SELECT id FROM public.stages WHERE agency_id = '11111111-1111-1111-1111-111111111111' AND name = 'Active' LIMIT 1);
  v_stage_2 UUID := (SELECT id FROM public.stages WHERE agency_id = '22222222-1111-1111-1111-111111111111' AND name = 'Active' LIMIT 1);

  v_opp_1_1 UUID := '11111111-6666-6666-6666-666666666661';
  v_opp_1_2 UUID := '11111111-6666-6666-6666-666666666662';
  v_opp_1_3 UUID := '11111111-6666-6666-6666-666666666663';
  v_opp_2_2 UUID := '22222222-6666-6666-6666-666666666662';
  v_opp_2_3 UUID := '22222222-6666-6666-6666-666666666663';
  v_opp_2_4 UUID := '22222222-6666-6666-6666-666666666664';

  v_contact_1_3 UUID := '11111111-5555-5555-5555-555555555553';
  v_contact_1_4 UUID := '11111111-5555-5555-5555-555555555554';
  v_contact_2_3 UUID := '22222222-5555-5555-5555-555555555553';
  v_contact_2_4 UUID := '22222222-5555-5555-5555-555555555554';
  v_contact_2_5 UUID := '22222222-5555-5555-5555-555555555555';
BEGIN
  INSERT INTO public.contacts (id, agency_id, first_name, last_name, display_name, type) VALUES
  (v_contact_1_3, v_agency_1, 'Petar',    'Georgiev', 'Petar Georgiev',  'person'),
  (v_contact_1_4, v_agency_1, 'Nadezhda', 'Koleva',   'Nadezhda Koleva', 'person'),
  (v_contact_2_3, v_agency_2, 'Stefan',   'Nikolov',  'Stefan Nikolov',  'person'),
  (v_contact_2_4, v_agency_2, 'Radka',    'Ilieva',   'Radka Ilieva',    'person'),
  (v_contact_2_5, v_agency_2, 'Todor',    'Marinov',  'Todor Marinov',   'person');

  INSERT INTO public.contact_methods (agency_id, contact_id, type, value, is_primary) VALUES
  (v_agency_1, v_contact_1_3, 'phone', '+359888555101', true),
  (v_agency_1, v_contact_1_4, 'phone', '+359888555102', true),
  (v_agency_2, v_contact_2_3, 'phone', '+359888555201', true),
  (v_agency_2, v_contact_2_4, 'phone', '+359888555202', true),
  (v_agency_2, v_contact_2_5, 'phone', '+359888555203', true);

  INSERT INTO public.opportunities (id, agency_id, title, type, stage_id, primary_contact_id, assigned_to, status, expected_value) VALUES
  (v_opp_1_2, v_agency_1, 'Alpha Opp 2', 'tenant', v_stage_1, v_contact_1_3, v_broker_1, 'active', 800),
  (v_opp_1_3, v_agency_1, 'Alpha Opp 3', 'buyer',  v_stage_1, v_contact_1_4, v_broker_1, 'active', 120000),
  (v_opp_2_2, v_agency_2, 'Beta Opp 2',  'buyer',  v_stage_2, v_contact_2_3, v_broker_2, 'active', 260000),
  (v_opp_2_3, v_agency_2, 'Beta Opp 3',  'tenant', v_stage_2, v_contact_2_4, v_broker_2, 'active', 550),
  (v_opp_2_4, v_agency_2, 'Beta Opp 4',  'buyer',  v_stage_2, v_contact_2_5, v_broker_2, 'active', 90000);

  INSERT INTO public.opportunity_participants (opportunity_id, agency_id, contact_id, role) VALUES
  (v_opp_1_2, v_agency_1, v_contact_1_3, 'tenant'),
  (v_opp_1_3, v_agency_1, v_contact_1_4, 'buyer'),
  (v_opp_2_2, v_agency_2, v_contact_2_3, 'buyer'),
  (v_opp_2_3, v_agency_2, v_contact_2_4, 'tenant'),
  (v_opp_2_4, v_agency_2, v_contact_2_5, 'buyer');

  -- Every deal has a next action; none of these is overdue or due today.
  INSERT INTO public.tasks (agency_id, opportunity_id, assigned_to, title, task_type, due_at, status) VALUES
  (v_agency_1, v_opp_1_2, v_broker_1, 'Send Petar rentals in his budget', 'email', now() + interval '2 days', 'pending'),
  (v_agency_1, v_opp_1_3, v_broker_1, 'Ask Nadezhda what she is looking for', 'call', now() + interval '4 days', 'pending'),
  (v_agency_2, v_opp_2_2, v_broker_2, 'Shortlist for Stefan', 'other', now() + interval '2 days', 'pending'),
  (v_agency_2, v_opp_2_3, v_broker_2, 'Call Radka about Trakia', 'call', now() + interval '3 days', 'pending'),
  (v_agency_2, v_opp_2_4, v_broker_2, 'First call with Todor', 'call', now() + interval '5 days', 'pending');

  -- Alpha, as its broker
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_broker_1, 'role', 'authenticated')::text, true);

  PERFORM public.save_requirement(v_opp_1_1,
    '{"budget_min": 150000, "budget_max": 200000, "property_types": ["apartment", "maisonette"],
      "rooms_min": 2, "rooms_max": 3, "not_top_floor": true, "construction": ["brick"],
      "financing": "mortgage", "wishes": "Паркомясто или гараж; асансьор.",
      "budget_must": true, "location_must": true, "type_must": true}'::jsonb,
    jsonb_build_array(
      jsonb_build_object('settlement_id', v_sofia, 'area_id', '11111111-8888-0000-0000-000000000001'),
      jsonb_build_object('settlement_id', v_sofia, 'area_id', '11111111-8888-0000-0000-000000000003')
    ));

  PERFORM public.save_requirement(v_opp_1_2,
    '{"budget_max": 800, "budget_must": true}'::jsonb,
    '[]'::jsonb);

  -- Beta, as its broker
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_broker_2, 'role', 'authenticated')::text, true);

  PERFORM public.save_requirement(v_opp_2_2,
    '{"budget_min": 200000, "budget_max": 300000, "property_types": ["apartment"],
      "rooms_min": 3, "rooms_max": 4, "area_m2_min": 80, "floor_min": 2,
      "construction": ["brick", "epk"], "financing": "cash",
      "budget_must": true, "location_must": true, "type_must": true, "rooms_must": true}'::jsonb,
    jsonb_build_array(
      jsonb_build_object('settlement_id', v_sofia, 'area_id', '22222222-8888-0000-0000-000000000001'),
      jsonb_build_object('settlement_id', v_varna)
    ));

  PERFORM public.save_requirement(v_opp_2_3,
    '{"budget_min": 400, "budget_max": 600, "property_types": ["studio", "apartment"],
      "rooms_max": 2, "location_must": true, "wishes": "С домашен любимец."}'::jsonb,
    jsonb_build_array(
      jsonb_build_object('settlement_id', v_plovdiv, 'area_id', '22222222-8888-0000-0000-000000000005')
    ));

  PERFORM set_config('request.jwt.claims', '', true);
END $$;

-- ==============================================================================
-- Matching (spec: matching, Task 4, AD-060). New properties that hit every match result for
-- the seeded requirements. Alpha Opp 1 (buyer): apartment or maisonette, 2–3 rooms, Лозенец or
-- Център, €150–200k, not top floor, brick; type, budget and location are must-haves.
--   ...9011  exact: 2-room Лозенец at €185,000                    100%
--   ...9012  3-room Лозенец at €209,000                           budget "close" on a must-have: hidden
--   ...9013  2-room Лозенец, no m², no construction at €175,000   "?" on construction
--   ...9014  3-room Център, reserved at €195,000                  100%, listed after the active ones
--   ...9015  2-room Лозенец, rent only at €750                    never shown to a buyer
-- Beta Opp 2 (buyer) gets an exact match, a near miss and one with unrecorded values; Beta Opp 3
-- (tenant, Тракия must-have) the same.
-- ==============================================================================
DO $$
DECLARE
  v_agency_1 UUID := '11111111-1111-1111-1111-111111111111';
  v_broker_1 UUID := '11111111-4444-4444-4444-444444444444';
  v_agency_2 UUID := '22222222-1111-1111-1111-111111111111';
  v_broker_2 UUID := '22222222-4444-4444-4444-444444444444';

  v_sofia   UUID := (SELECT id FROM public.settlements WHERE ekatte = '68134');
  v_plovdiv UUID := (SELECT id FROM public.settlements WHERE ekatte = '56784');

  v_a1_lozenets UUID := '11111111-8888-0000-0000-000000000001';
  v_a1_center   UUID := '11111111-8888-0000-0000-000000000003';
  v_a2_lozenets UUID := '22222222-8888-0000-0000-000000000001';
  v_a2_trakia   UUID := '22222222-8888-0000-0000-000000000005';
BEGIN
  -- One row per insert so the codes follow this order.
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('11111111-9999-0000-0000-000000000011', v_agency_1, 0, 'apartment', 2, 72,   3, 6, 'brick', 2010, v_sofia, v_a1_lozenets, 'ул. Незабравка 4, ап. 8',   v_broker_1, 'Съвпада напълно с търсенето на Иван.');
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('11111111-9999-0000-0000-000000000012', v_agency_1, 0, 'apartment', 3, 90,   2, 6, 'brick', 2014, v_sofia, v_a1_lozenets, 'ул. Хубча 9, ап. 5',      v_broker_1, NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('11111111-9999-0000-0000-000000000013', v_agency_1, 0, 'apartment', 2, NULL, 3, 6, NULL,    NULL, v_sofia, v_a1_lozenets, 'ул. Крум Попов 21, ап. 12', v_broker_1, 'Квадратура и строителство още не са вписани.');
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('11111111-9999-0000-0000-000000000014', v_agency_1, 0, 'apartment', 3, 88,   2, 5, 'brick', 2016, v_sofia, v_a1_center,   'ул. Граф Игнатиев 15, ап. 4', v_broker_1, NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('11111111-9999-0000-0000-000000000015', v_agency_1, 0, 'apartment', 2, 65,   2, 4, 'brick', 2005, v_sofia, v_a1_lozenets, 'ул. Златен рог 3, ап. 6',  v_broker_1, 'Само под наем.');

  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('22222222-9999-0000-0000-000000000011', v_agency_2, 0, 'apartment', 3, 90,   3, 5, 'brick', 2013, v_sofia, v_a2_lozenets, 'ул. Козяк 7, ап. 10',     v_broker_2, NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('22222222-9999-0000-0000-000000000012', v_agency_2, 0, 'apartment', 3, 88,   3, 5, 'brick', 2015, v_sofia, v_a2_lozenets, 'ул. Хаджикоцев 2, ап. 3', v_broker_2, NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('22222222-9999-0000-0000-000000000013', v_agency_2, 0, 'apartment', 3, NULL, NULL, 5, 'brick', 2011, v_sofia, v_a2_lozenets, 'ул. Златовръх 11, ап. 2', v_broker_2, 'Етаж и квадратура не са вписани.');
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('22222222-9999-0000-0000-000000000014', v_agency_2, 0, 'studio',    NULL, 40, 3, 6, 'brick', 2009, v_plovdiv, v_a2_trakia,  'ул. Тракия 17, ап. 9',    v_broker_2, NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('22222222-9999-0000-0000-000000000015', v_agency_2, 0, 'studio',    NULL, 42, 2, 6, 'brick', 2009, v_plovdiv, v_a2_trakia,  'ул. Тракия 17, ап. 4',    v_broker_2, NULL);
  INSERT INTO public.properties (id, agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to, description) VALUES
  ('22222222-9999-0000-0000-000000000016', v_agency_2, 0, 'apartment', 2, 55,   2, 4, 'brick', 1999, v_plovdiv, NULL,          'ул. Брезовско шосе 40, ап. 7', v_broker_2, 'Кварталът не е вписан.');

  INSERT INTO public.listings (agency_id, property_id, offer_type, price, status, listed_at) VALUES
  (v_agency_1, '11111111-9999-0000-0000-000000000011', 'sale', 185000, 'active',   now() - interval '6 days'),
  (v_agency_1, '11111111-9999-0000-0000-000000000012', 'sale', 209000, 'active',   now() - interval '9 days'),
  (v_agency_1, '11111111-9999-0000-0000-000000000013', 'sale', 175000, 'active',   now() - interval '4 days'),
  (v_agency_1, '11111111-9999-0000-0000-000000000014', 'sale', 195000, 'reserved', now() - interval '14 days'),
  (v_agency_1, '11111111-9999-0000-0000-000000000015', 'rent', 750,    'active',   now() - interval '2 days'),
  (v_agency_2, '22222222-9999-0000-0000-000000000011', 'sale', 250000, 'active',   now() - interval '8 days'),
  (v_agency_2, '22222222-9999-0000-0000-000000000012', 'sale', 310000, 'active',   now() - interval '10 days'),
  (v_agency_2, '22222222-9999-0000-0000-000000000013', 'sale', 230000, 'active',   now() - interval '3 days'),
  (v_agency_2, '22222222-9999-0000-0000-000000000014', 'rent', 500,    'active',   now() - interval '5 days'),
  (v_agency_2, '22222222-9999-0000-0000-000000000015', 'rent', 660,    'active',   now() - interval '6 days'),
  (v_agency_2, '22222222-9999-0000-0000-000000000016', 'rent', 550,    'active',   now() - interval '1 day');
END $$;

-- ==============================================================================
-- conversion-join (Task 4). Per agency: a new inquiry from a contact who already has an
-- active deal with an owner (Ivan Ivanov / Maria Petrova), a new inquiry from a contact whose
-- deal is in nurture and who also has a won deal that must not be offered (Nina Georgieva /
-- Petar Dimitrov), and a pending invitation sent a day ago.
-- ==============================================================================
DO $$
DECLARE
  v_agency_1 UUID := '11111111-1111-1111-1111-111111111111';
  v_owner_1 UUID := '11111111-2222-2222-2222-222222222222';
  v_broker_1 UUID := '11111111-4444-4444-4444-444444444444';
  v_agency_2 UUID := '22222222-1111-1111-1111-111111111111';
  v_owner_2 UUID := '22222222-2222-2222-2222-222222222222';
  v_broker_2 UUID := '22222222-4444-4444-4444-444444444444';

  v_c1 UUID := '11111111-5555-5555-5555-555555555591';
  v_c2 UUID := '22222222-5555-5555-5555-555555555591';
  v_pending_1 UUID := '11111111-2222-2222-2222-aaaaaaaaaaa1';
  v_pending_2 UUID := '22222222-2222-2222-2222-aaaaaaaaaaa1';

  v_new_1 UUID; v_won_1 UUID; v_portal_1 UUID;
  v_new_2 UUID; v_won_2 UUID; v_portal_2 UUID;
BEGIN
  SELECT id INTO v_new_1 FROM public.stages WHERE agency_id = v_agency_1 AND name = 'New' LIMIT 1;
  SELECT id INTO v_won_1 FROM public.stages WHERE agency_id = v_agency_1 AND name = 'Won' LIMIT 1;
  SELECT id INTO v_portal_1 FROM public.lead_sources WHERE agency_id = v_agency_1 AND name = 'Imot.bg' LIMIT 1;
  SELECT id INTO v_new_2 FROM public.stages WHERE agency_id = v_agency_2 AND name = 'New' LIMIT 1;
  SELECT id INTO v_won_2 FROM public.stages WHERE agency_id = v_agency_2 AND name = 'Won' LIMIT 1;
  SELECT id INTO v_portal_2 FROM public.lead_sources WHERE agency_id = v_agency_2 AND name = 'Imot.bg' LIMIT 1;

  INSERT INTO public.contacts (id, agency_id, first_name, last_name, display_name, type) VALUES
  (v_c1, v_agency_1, 'Nina', 'Georgieva', 'Nina Georgieva', 'person'),
  (v_c2, v_agency_2, 'Petar', 'Dimitrov', 'Petar Dimitrov', 'person');

  INSERT INTO public.contact_methods (agency_id, contact_id, type, value, is_primary) VALUES
  (v_agency_1, v_c1, 'phone', '+359888555001', true),
  (v_agency_2, v_c2, 'phone', '+359888555002', true);

  INSERT INTO public.opportunities (agency_id, title, type, stage_id, primary_contact_id, assigned_to, status, closed_at, lost_reason) VALUES
  (v_agency_1, 'Nina: 2-bedroom, on hold', 'buyer', v_new_1, v_c1, v_broker_1, 'nurture', now() - interval '20 days', 'timing'),
  (v_agency_1, 'Nina: studio, bought', 'buyer', v_won_1, v_c1, v_broker_1, 'won', now() - interval '90 days', NULL),
  (v_agency_2, 'Petar: office, on hold', 'buyer', v_new_2, v_c2, v_broker_2, 'nurture', now() - interval '20 days', 'timing'),
  (v_agency_2, 'Petar: flat, bought', 'buyer', v_won_2, v_c2, v_broker_2, 'won', now() - interval '90 days', NULL);

  INSERT INTO public.inquiries (agency_id, source_id, assigned_to, status, caller_name, caller_phone, subject, received_at, raw_payload) VALUES
  (v_agency_1, v_portal_1, v_owner_1, 'new', 'Ivan Ivanov', '+359888111222', 'Another flat in Mladost', now() - interval '20 minutes', '{"message": "I called last week, one more question."}'::jsonb),
  (v_agency_1, v_portal_1, v_owner_1, 'new', 'Nina Georgieva', '+359888555001', 'Back in the market', now() - interval '10 minutes', '{"message": "We are looking again."}'::jsonb),
  (v_agency_2, v_portal_2, v_owner_2, 'new', 'Maria Petrova', '+359888333444', 'Selling the garage too', now() - interval '20 minutes', '{"message": "Can you list the garage as well?"}'::jsonb),
  (v_agency_2, v_portal_2, v_owner_2, 'new', 'Petar Dimitrov', '+359888555002', 'Back in the market', now() - interval '10 minutes', '{"message": "Looking again."}'::jsonb);

  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, invited_at, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
    email_change, phone_change
  ) VALUES
  (v_pending_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pending@alpha.bg', '', NULL, '{"provider":"email","providers":["email"]}', '{}', now() - interval '1 day', now() - interval '1 day', now() - interval '1 day', '', '', '', '', '', ''),
  (v_pending_2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pending@beta.bg', '', NULL, '{"provider":"email","providers":["email"]}', '{}', now() - interval '1 day', now() - interval '1 day', now() - interval '1 day', '', '', '', '', '', '');

  INSERT INTO public.agency_memberships (user_id, agency_id, role, status, invitation_email, invited_by, invited_at, invitation_sent_at) VALUES
  (v_pending_1, v_agency_1, 'broker', 'invited', 'pending@alpha.bg', v_owner_1, now() - interval '1 day', now() - interval '1 day'),
  (v_pending_2, v_agency_2, 'broker', 'invited', 'pending@beta.bg', v_owner_2, now() - interval '1 day', now() - interval '1 day');
END $$;

-- ==============================================================================
-- smart-lists (Task 5, AD-062). Per agency, rows that land in each built-in list and one
-- just outside each threshold. All titles and caller names start with "SL " so other suites
-- and screens can tell them apart. Times are relative to now().
--
--   no-next-action        SL No action (active, no task)
--   overdue               SL Overdue (task due 2 days ago)
--   due-today             SL Due today (task due later today, agency time)
--   hot-no-touch          SL Hot touched 4d IN; SL Hot touched 2d out (hot, note 4 / 2 days ago)
--   sellers-need-update   SL Seller touched 15d IN; SL Seller touched 13d out
--   new-matches           already seeded: Alpha Opp 1 and 2, Beta Opp 2 and 3 (matching seed);
--                         Opp 3 / Opp 4 (no requirement) are the near misses
--   unassigned-deals      SL Unassigned deal (active, no owner, has a next action)
--   new-inquiries         SL New inquiry (assigned), SL Unassigned inquiry
--   unassigned-inquiries  SL Unassigned inquiry; SL Contacted inquiry (contacted) is out
-- plus one personal list (the broker's) and one shared list (the manager's).
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_due_today TIMESTAMPTZ := least(
    greatest(
      (date_trunc('day', now() AT TIME ZONE 'Europe/Sofia') + interval '23 hours') AT TIME ZONE 'Europe/Sofia',
      now() + interval '5 minutes'
    ),
    (date_trunc('day', now() AT TIME ZONE 'Europe/Sofia') + interval '1 day' - interval '1 second') AT TIME ZONE 'Europe/Sofia'
  );
  v_stage UUID;
  v_source UUID;
  v_opp UUID;
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444444'::uuid, '11111111-3333-3333-3333-333333333333'::uuid),
      ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444444'::uuid, '22222222-3333-3333-3333-333333333333'::uuid)
    ) AS t(agency_id, broker_id, manager_id)
  LOOP
    SELECT id INTO v_stage FROM public.stages WHERE agency_id = v_a.agency_id AND name = 'Active' LIMIT 1;
    SELECT id INTO v_source FROM public.lead_sources WHERE agency_id = v_a.agency_id AND name = 'Imot.bg' LIMIT 1;

    -- Deals. created_at is 30 days back so a deal's last touch is its latest note.
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, temperature, created_at) VALUES
      (v_a.agency_id, 'SL No action',         'buyer',  v_stage, v_source, v_a.broker_id, 'active', 'warm', now() - interval '30 days'),
      (v_a.agency_id, 'SL Overdue',           'buyer',  v_stage, v_source, v_a.broker_id, 'active', 'warm', now() - interval '30 days'),
      (v_a.agency_id, 'SL Due today',         'buyer',  v_stage, v_source, v_a.broker_id, 'active', 'warm', now() - interval '30 days'),
      (v_a.agency_id, 'SL Hot touched 4d',    'buyer',  v_stage, v_source, v_a.broker_id, 'active', 'hot',  now() - interval '30 days'),
      (v_a.agency_id, 'SL Hot touched 2d',    'buyer',  v_stage, v_source, v_a.broker_id, 'active', 'hot',  now() - interval '30 days'),
      (v_a.agency_id, 'SL Seller touched 15d','seller', v_stage, v_source, v_a.broker_id, 'active', 'warm', now() - interval '30 days'),
      (v_a.agency_id, 'SL Seller touched 13d','seller', v_stage, v_source, v_a.broker_id, 'active', 'warm', now() - interval '30 days'),
      (v_a.agency_id, 'SL Unassigned deal',   'buyer',  v_stage, v_source, NULL,          'active', 'cold', now() - interval '30 days');

    -- Next actions: every SL deal but "No action" has one, so each lands in its own list only.
    -- The tasks have no assignee on purpose: they only give the deal its next_action_at, and
    -- leave the broker's Today and daily digest (which count assigned tasks) as they were.
    INSERT INTO public.tasks (agency_id, opportunity_id, assigned_to, title, task_type, due_at, status)
    SELECT v_a.agency_id, o.id, NULL, 'SL task for ' || o.title, 'call',
           CASE o.title WHEN 'SL Overdue' THEN now() - interval '2 days'
                        WHEN 'SL Due today' THEN v_due_today
                        ELSE now() + interval '6 days' END,
           'pending'
    FROM public.opportunities o
    WHERE o.agency_id = v_a.agency_id AND o.title LIKE 'SL %' AND o.title <> 'SL No action';

    -- Touches: a note on the day that puts each deal on its side of the threshold.
    INSERT INTO public.notes (agency_id, opportunity_id, created_by, content, created_at)
    SELECT v_a.agency_id, o.id, v_a.broker_id, 'SL note', now() - t.ago
    FROM (VALUES
      ('SL Hot touched 4d', interval '4 days'), ('SL Hot touched 2d', interval '2 days'),
      ('SL Seller touched 15d', interval '15 days'), ('SL Seller touched 13d', interval '13 days')
    ) AS t(title, ago)
    JOIN public.opportunities o ON o.agency_id = v_a.agency_id AND o.title = t.title;

    -- Inquiries.
    INSERT INTO public.inquiries (agency_id, source_id, assigned_to, status, caller_name, caller_phone, subject, received_at, raw_payload) VALUES
      (v_a.agency_id, v_source, v_a.broker_id, 'new',       'SL New inquiry',       '+359888900001', 'SL assigned',   now() - interval '4 hours',  '{"message": "SL"}'::jsonb),
      (v_a.agency_id, v_source, NULL,          'new',       'SL Unassigned inquiry','+359888900002', 'SL unassigned', now() - interval '5 hours',  '{"message": "SL"}'::jsonb),
      (v_a.agency_id, v_source, NULL,          'contacted', 'SL Contacted inquiry', '+359888900003', 'SL contacted',  now() - interval '2 days',   '{"message": "SL"}'::jsonb);

    -- Saved lists: the broker's personal one and the manager's shared one.
    INSERT INTO public.smart_lists (agency_id, created_by, name, entity, filter, shared) VALUES
      (v_a.agency_id, v_a.broker_id,  'SL My hot deals',  'opportunity', '{"temperature":["hot"],"assigned_to":"me"}'::jsonb, false),
      (v_a.agency_id, v_a.manager_id, 'SL Team overdue',  'opportunity', '{"next_action":"overdue"}'::jsonb, true);
  END LOOP;
END $$;

-- ==============================================================================
-- data-history (Task 1, AD-068). Per agency, a second broker (broker2@alpha.bg,
-- broker2@beta.bg) whose work a handover moves: open deals with pending tasks, a `new`
-- inquiry and an active property. Their closed deal and completed task are history and must
-- stay put. Titles and caller names start with "DH " so other suites can tell them apart.
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_stage UUID;
  v_won UUID;
  v_source UUID;
  v_open_1 UUID;
  v_open_2 UUID;
  v_closed UUID;
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444445'::uuid, 'broker2@alpha.bg', 'Gergana', 'AlphaBroker2'),
      ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444445'::uuid, 'broker2@beta.bg',  'Hristo',  'BetaBroker2')
    ) AS t(agency_id, user_id, email, first_name, last_name)
  LOOP
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
      email_change, phone_change
    ) VALUES (
      v_a.user_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_a.email,
      crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('first_name', v_a.first_name, 'last_name', v_a.last_name), now(), now(),
      '', '', '', '', '', ''
    );
    INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at) VALUES
      (gen_random_uuid(), v_a.user_id, v_a.user_id::text,
       jsonb_build_object('sub', v_a.user_id::text, 'email', v_a.email), 'email', now(), now());
    INSERT INTO public.agency_memberships (user_id, agency_id, role, status) VALUES
      (v_a.user_id, v_a.agency_id, 'broker', 'active');

    SELECT id INTO v_stage FROM public.stages WHERE agency_id = v_a.agency_id AND name = 'Active' LIMIT 1;
    SELECT id INTO v_won FROM public.stages WHERE agency_id = v_a.agency_id AND name = 'Won' LIMIT 1;
    SELECT id INTO v_source FROM public.lead_sources WHERE agency_id = v_a.agency_id AND name = 'Imot.bg' LIMIT 1;

    -- Open work.
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, temperature)
    VALUES (v_a.agency_id, 'DH Open buyer', 'buyer', v_stage, v_source, v_a.user_id, 'active', 'warm')
    RETURNING id INTO v_open_1;
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, temperature)
    VALUES (v_a.agency_id, 'DH Open seller', 'seller', v_stage, v_source, v_a.user_id, 'active', 'hot')
    RETURNING id INTO v_open_2;

    INSERT INTO public.tasks (agency_id, opportunity_id, assigned_to, created_by, title, task_type, due_at, status) VALUES
      (v_a.agency_id, v_open_1, v_a.user_id, v_a.user_id, 'DH Call the buyer',   'call',    now() + interval '1 day',  'pending'),
      (v_a.agency_id, v_open_2, v_a.user_id, v_a.user_id, 'DH Send the pricing', 'email',   now() + interval '3 days', 'pending');

    INSERT INTO public.inquiries (agency_id, source_id, assigned_to, status, caller_name, caller_phone, subject, received_at, raw_payload) VALUES
      (v_a.agency_id, v_source, v_a.user_id, 'new', 'DH New inquiry', '+359888910001', 'DH flat in Lozenets', now() - interval '3 hours', '{"message": "DH"}'::jsonb);

    INSERT INTO public.properties (agency_id, code, type, rooms, area_m2, floor, floors_total, construction, year_built, settlement_id, area_id, address, assigned_to)
    SELECT v_a.agency_id, 0, 'apartment', 2, 64, 3, 6, 'brick', 2010, p.settlement_id, p.area_id, 'DH ул. Тестова 1', v_a.user_id
    FROM public.properties p
    WHERE p.agency_id = v_a.agency_id AND p.settlement_id IS NOT NULL
    ORDER BY p.created_at
    LIMIT 1;

    -- History that a handover must leave alone.
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, closed_at)
    VALUES (v_a.agency_id, 'DH Closed won', 'buyer', v_won, v_source, v_a.user_id, 'won', now() - interval '40 days')
    RETURNING id INTO v_closed;
    INSERT INTO public.tasks (agency_id, opportunity_id, assigned_to, created_by, title, task_type, due_at, status, outcome, completed_at) VALUES
      (v_a.agency_id, v_closed, v_a.user_id, v_a.user_id, 'DH Signed the deed', 'meeting', now() - interval '41 days', 'completed', 'Signed', now() - interval '40 days');
  END LOOP;
END $$;

-- ==============================================================================
-- work-views (Task 1, AD-069). Per agency, titles and caller names start with "WV ":
--   * a `new` inquiry from a known buyer: Alpha's caller phone is Ivan Ivanov's (Alpha Opp 1,
--     buyer with a requirement and matches), Beta's is Stefan Nikolov's (Beta Opp 2). FR-INQ-20.
--   * inquiries over the last 30 days with first contact 8, 12, 25, 40 and 180 minutes after
--     they came in (median 25 min), one converted; a dismissal with no `contacted_at`; one
--     imported (left out of every figure); one 40 days ago (outside the 30-day window).
--     `contacted_at` is stamped by trg_inquiry_contacted_at, which ignores written values, so
--     the seed switches it off while it writes the history.
--   * pending tasks for the broker on each of the next 6 days (today already has some), one
--     each of call, viewing, follow_up and meeting and two more calls, on Alpha Opp 1 / Beta
--     Opp 2 so no deal's next action changes list.
--   * an active deal with no next action untouched for 10 days (Exceptions: stale).
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_stage UUID;
  v_portal UUID;
  v_website UUID;
  v_job UUID;
  v_stale UUID;
  v_day0 TIMESTAMP := date_trunc('day', now() AT TIME ZONE 'Europe/Sofia');
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444444'::uuid,
       '11111111-6666-6666-6666-666666666661'::uuid, '+359888111222'),
      ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444444'::uuid,
       '22222222-6666-6666-6666-666666666662'::uuid, '+359888555201')
    ) AS t(agency_id, broker_id, buyer_opp_id, buyer_phone)
  LOOP
    SELECT id INTO v_stage FROM public.stages WHERE agency_id = v_a.agency_id AND name = 'Active' LIMIT 1;
    SELECT id INTO v_portal FROM public.lead_sources WHERE agency_id = v_a.agency_id AND name = 'Imot.bg' LIMIT 1;
    SELECT id INTO v_website FROM public.lead_sources WHERE agency_id = v_a.agency_id AND name = 'Agency Website' LIMIT 1;

    -- The known buyer calls again.
    INSERT INTO public.inquiries (agency_id, source_id, assigned_to, status, caller_name, caller_phone, subject, received_at, raw_payload) VALUES
      (v_a.agency_id, v_portal, v_a.broker_id, 'new', 'WV Known buyer', v_a.buyer_phone, 'WV anything new in my budget?', now() - interval '12 minutes', '{"message": "WV Any new flats like the last ones?"}'::jsonb);

    -- The stale deal: no task, last touched 10 days ago (updated_at is only bumped on UPDATE).
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, temperature, created_at, updated_at)
    VALUES (v_a.agency_id, 'WV Stale deal', 'buyer', v_stage, v_portal, v_a.broker_id, 'active', 'warm', now() - interval '20 days', now() - interval '10 days')
    RETURNING id INTO v_stale;

    -- An inquiry import that brought one historical inquiry in.
    INSERT INTO public.import_jobs (agency_id, entity_type, status, file_name, file_sha256, file_size_bytes, total_rows, valid_count, created_count, created_by, completed_at)
    VALUES (v_a.agency_id, 'inquiry', 'completed', 'wv-inquiries.csv', repeat('a', 64), 120, 1, 1, 1, v_a.broker_id, now() - interval '3 days')
    RETURNING id INTO v_job;

    ALTER TABLE public.inquiries DISABLE TRIGGER trg_inquiry_contacted_at;

    INSERT INTO public.inquiries (agency_id, source_id, assigned_to, status, caller_name, caller_phone, subject, received_at, contacted_at, opportunity_id, dismissed_reason, import_job_id, raw_payload)
    SELECT v_a.agency_id, t.source, v_a.broker_id, t.status, t.caller, t.phone, 'WV ' || t.caller,
           now() - t.ago, CASE WHEN t.delay IS NOT NULL THEN now() - t.ago + t.delay END,
           CASE WHEN t.status = 'converted' THEN v_stale END,
           CASE WHEN t.status = 'dismissed' THEN 'not_interested' END,
           CASE WHEN t.imported THEN v_job END,
           '{"message": "WV"}'::jsonb
    FROM (VALUES
      ('WV Replied 8 min',   v_portal,  'contacted', '+359888920001', interval '2 days',  interval '8 minutes',   false),
      ('WV Replied 12 min',  v_website, 'contacted', '+359888920002', interval '5 days',  interval '12 minutes',  false),
      ('WV Replied 25 min',  v_portal,  'converted', '+359888920003', interval '9 days',  interval '25 minutes',  false),
      ('WV Replied 40 min',  v_website, 'contacted', '+359888920004', interval '14 days', interval '40 minutes',  false),
      ('WV Replied 3 h',     v_portal,  'contacted', '+359888920005', interval '20 days', interval '3 hours',    false),
      ('WV Dismissed',       v_portal,  'dismissed', '+359888920006', interval '6 days',  NULL,                  false),
      ('WV Imported',        v_portal,  'contacted', '+359888920007', interval '3 days',  interval '1 minute',    true),
      ('WV Old 40 days',     v_website, 'contacted', '+359888920008', interval '40 days', interval '5 minutes',   false)
    ) AS t(caller, source, status, phone, ago, delay, imported);

    ALTER TABLE public.inquiries ENABLE TRIGGER trg_inquiry_contacted_at;

    -- The week ahead: 10:00 agency time on days +1…+6.
    INSERT INTO public.tasks (agency_id, opportunity_id, assigned_to, created_by, title, task_type, due_at, status)
    SELECT v_a.agency_id, v_a.buyer_opp_id, v_a.broker_id, v_a.broker_id, t.title, t.kind,
           (v_day0 + t.days * interval '1 day' + interval '10 hours') AT TIME ZONE 'Europe/Sofia', 'pending'
    FROM (VALUES
      ('WV Call about the mortgage offer', 'call',      1),
      ('WV Viewing in Lozenets',           'viewing',   2),
      ('WV Follow up after the viewing',   'follow_up', 3),
      ('WV Meeting at the notary',         'meeting',   4),
      ('WV Call the seller back',          'call',      5),
      ('WV Second viewing',                'viewing',   6)
    ) AS t(title, kind, days);
  END LOOP;
END $$;

-- ==============================================================================
-- property-deals (Task 2, AD-073). Viewings through schedule_viewing, as each agency's broker,
-- on its buyer deal (Alpha Opp 1 / Beta Opp 2); the deal's primary contact attends as client.
--   tomorrow 11:00                         scheduled (AC-1-like); creates the candidate link
-- On properties that are not seeded matches of the deal, so the matching lists keep their rows.
--   yesterday 17:00                        still scheduled: "без обратна връзка" (AC-9)
--   in 3 days, then its task cancelled     cancelled with the task's reason
--   5 days ago, completed done             interest high with feedback, on the offered link (stays offered)
--   3 days ago, completed no-show          the link stays as it was
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_day0 TIMESTAMP := date_trunc('day', now() AT TIME ZONE 'Europe/Sofia');
  v_cancel UUID;
  v_done UUID;
  v_noshow UUID;
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-4444-4444-4444-444444444444'::uuid, '11111111-6666-6666-6666-666666666661'::uuid,
       '11111111-9999-0000-0000-000000000004'::uuid, '11111111-9999-0000-0000-000000000006'::uuid,
       '11111111-9999-0000-0000-000000000003'::uuid),
      ('22222222-4444-4444-4444-444444444444'::uuid, '22222222-6666-6666-6666-666666666662'::uuid,
       '22222222-9999-0000-0000-000000000004'::uuid, '22222222-9999-0000-0000-000000000006'::uuid,
       '22222222-9999-0000-0000-000000000003'::uuid)
    ) AS t(broker_id, deal_id, tomorrow_property, past_property, cancelled_property)
    CROSS JOIN LATERAL (VALUES (
      CASE WHEN t.broker_id = '11111111-4444-4444-4444-444444444444'::uuid
        THEN '11111111-9999-0000-0000-000000000001'::uuid ELSE '22222222-9999-0000-0000-000000000001'::uuid END
    )) AS d(done_property)
  LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a.broker_id, 'role', 'authenticated')::text, true);

    PERFORM public.schedule_viewing(v_a.deal_id, v_a.tomorrow_property,
      (v_day0 + interval '1 day 11 hours') AT TIME ZONE 'Europe/Sofia', 45, v_a.broker_id, NULL,
      'Оглед #' || (SELECT code FROM public.properties WHERE id = v_a.tomorrow_property));

    PERFORM public.schedule_viewing(v_a.deal_id, v_a.past_property,
      (v_day0 - interval '1 day' + interval '17 hours') AT TIME ZONE 'Europe/Sofia', 60, v_a.broker_id, NULL,
      'Оглед #' || (SELECT code FROM public.properties WHERE id = v_a.past_property));

    v_cancel := public.schedule_viewing(v_a.deal_id, v_a.cancelled_property,
      (v_day0 + interval '3 days 15 hours') AT TIME ZONE 'Europe/Sofia', 45, v_a.broker_id, NULL,
      'Оглед #' || (SELECT code FROM public.properties WHERE id = v_a.cancelled_property));
    UPDATE public.tasks SET status = 'cancelled', outcome = 'Клиентът отложи огледа'
    WHERE id = (SELECT task_id FROM public.viewings WHERE id = v_cancel);

    v_done := public.schedule_viewing(v_a.deal_id, v_a.done_property,
      (v_day0 - interval '5 days' + interval '11 hours') AT TIME ZONE 'Europe/Sofia', 45, v_a.broker_id, NULL,
      'Оглед #' || (SELECT code FROM public.properties WHERE id = v_a.done_property));
    PERFORM public.complete_viewing(v_done, 'done', 'high', 'Харесва му, иска паркомясто.');

    v_noshow := public.schedule_viewing(v_a.deal_id, v_a.tomorrow_property,
      (v_day0 - interval '3 days' + interval '16 hours') AT TIME ZONE 'Europe/Sofia', 30, v_a.broker_id, NULL,
      'Оглед #' || (SELECT code FROM public.properties WHERE id = v_a.tomorrow_property));
    PERFORM public.complete_viewing(v_noshow, 'no_show', NULL, NULL);
  END LOOP;

  PERFORM set_config('request.jwt.claims', '', true);
END $$;

-- ==============================================================================
-- property-deals (Task 7, AD-074). An offer chain through make_offer, as Alpha's broker, on
-- Alpha's buyer deal (Alpha Opp 1) and its offered sale listing (185 000): the client offered
-- 170 000, the owner countered 180 000, which is still pending (Оферти чакащи отговор).
-- ==============================================================================
DO $$
DECLARE
  v_first UUID;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', '11111111-4444-4444-4444-444444444444', 'role', 'authenticated')::text, true);

  v_first := public.make_offer('11111111-6666-6666-6666-666666666661', '11111111-9999-0000-0000-000000000001',
    170000, (now() AT TIME ZONE 'Europe/Sofia')::date + 3, 'С ипотечен кредит, сделка до 60 дни', NULL);
  PERFORM public.make_offer('11111111-6666-6666-6666-666666666661', '11111111-9999-0000-0000-000000000001',
    180000, (now() AT TIME ZONE 'Europe/Sofia')::date + 5, NULL, v_first);

  PERFORM set_config('request.jwt.claims', '', true);
END $$;

-- ==============================================================================
-- property-deals (Task 11, AD-075). Mandates through save_mandate, as each agency's broker:
--   #1001's sale listing   exclusive, signed with its owner, started 5 months ago and expiring in
--                          10 days (AC-8: "Изтичащ ексклузивен договор"); its reminder is due
--                          tomorrow 10:00, since 14 days before has passed
--   #1004's sale listing   non-exclusive, no expiry, no reminder
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_today DATE := (now() AT TIME ZONE 'Europe/Sofia')::date;
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-4444-4444-4444-444444444444'::uuid, '11111111-9999-0000-0000-000000000001'::uuid,
       '11111111-9999-0000-0000-000000000004'::uuid, '11111111-5555-5555-5555-555555555552'::uuid),
      ('22222222-4444-4444-4444-444444444444'::uuid, '22222222-9999-0000-0000-000000000001'::uuid,
       '22222222-9999-0000-0000-000000000004'::uuid, '22222222-5555-5555-5555-555555555551'::uuid)
    ) AS t(broker_id, exclusive_property, open_property, owner_id)
  LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a.broker_id, 'role', 'authenticated')::text, true);

    PERFORM public.save_mandate(
      (SELECT id FROM public.listings WHERE property_id = v_a.exclusive_property AND offer_type = 'sale'),
      NULL, false, 'exclusive', v_today - 150, v_today + 10, v_a.owner_id, 'Ключ в офиса',
      'Подновяване на договор #' || (SELECT code FROM public.properties WHERE id = v_a.exclusive_property));

    PERFORM public.save_mandate(
      (SELECT id FROM public.listings WHERE property_id = v_a.open_property AND offer_type = 'sale'),
      NULL, false, 'non_exclusive', v_today - 30, NULL, NULL, NULL,
      'Подновяване на договор #' || (SELECT code FROM public.properties WHERE id = v_a.open_property));
  END LOOP;

  PERFORM set_config('request.jwt.claims', '', true);
END $$;

-- ==============================================================================
-- app-polish (Task 3, spec app-polish rules 1–4). Contacts for the role tabs, temperature pills
-- and "Без отговорник". Names start with "AP " so other suites can tell them apart. Per agency:
--   AP Hot buyer      active buyer deal, hot, the broker's
--   AP Cold seller    nurture seller deal, cold, the manager's       → Собственици, Студен
--   AP Lost buyer     only a lost buyer deal                          → no tab, no pill
--   AP No owner       Alpha: active tenant deal owned by a deactivated broker (leaver@alpha.bg);
--                     Beta: active tenant deal with no owner. Both count as "Без отговорник".
--                     Beta keeps no deactivated member (an Exceptions suite relies on that).
-- Ivan Ivanov (Alpha) and Maria Petrova (Beta) are already in two roles from earlier sections.
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_stage UUID;
  v_lost UUID;
  v_contact UUID;
  v_leaver UUID := '11111111-4444-4444-4444-44444444444f';
BEGIN
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
    email_change, phone_change
  ) VALUES (
    v_leaver, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'leaver@alpha.bg',
    crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
    jsonb_build_object('first_name', 'Lyuben', 'last_name', 'Leaver'), now(), now(),
    '', '', '', '', '', ''
  );
  INSERT INTO public.agency_memberships (user_id, agency_id, role, status) VALUES
    (v_leaver, '11111111-1111-1111-1111-111111111111', 'broker', 'deactivated');

  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444444'::uuid,
       '11111111-3333-3333-3333-333333333333'::uuid, v_leaver),
      ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444444'::uuid,
       '22222222-3333-3333-3333-333333333333'::uuid, NULL::uuid)
    ) AS t(agency_id, broker_id, manager_id, gone_id)
  LOOP
    SELECT id INTO v_stage FROM public.stages WHERE agency_id = v_a.agency_id AND name = 'Active' LIMIT 1;
    SELECT id INTO v_lost FROM public.stages WHERE agency_id = v_a.agency_id AND terminal_type = 'lost' LIMIT 1;

    INSERT INTO public.contacts (agency_id, type, first_name, last_name, display_name, created_by)
    VALUES (v_a.agency_id, 'person', 'AP', 'Hot buyer', 'AP Hot buyer', v_a.broker_id) RETURNING id INTO v_contact;
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, assigned_to, status, temperature, primary_contact_id)
    VALUES (v_a.agency_id, 'AP Hot buyer', 'buyer', v_stage, v_a.broker_id, 'active', 'hot', v_contact);

    INSERT INTO public.contacts (agency_id, type, first_name, last_name, display_name, created_by)
    VALUES (v_a.agency_id, 'person', 'AP', 'Cold seller', 'AP Cold seller', v_a.broker_id) RETURNING id INTO v_contact;
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, assigned_to, status, temperature, primary_contact_id)
    VALUES (v_a.agency_id, 'AP Cold seller', 'seller', v_stage, v_a.manager_id, 'nurture', 'cold', v_contact);

    INSERT INTO public.contacts (agency_id, type, first_name, last_name, display_name, created_by)
    VALUES (v_a.agency_id, 'person', 'AP', 'Lost buyer', 'AP Lost buyer', v_a.broker_id) RETURNING id INTO v_contact;
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, assigned_to, status, temperature, primary_contact_id, closed_at, lost_reason)
    VALUES (v_a.agency_id, 'AP Lost buyer', 'buyer', v_lost, v_a.broker_id, 'lost', 'hot', v_contact, now() - interval '10 days', 'Купи от друга агенция');

    INSERT INTO public.contacts (agency_id, type, first_name, last_name, display_name, created_by)
    VALUES (v_a.agency_id, 'person', 'AP', 'No owner', 'AP No owner', v_a.broker_id) RETURNING id INTO v_contact;
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, assigned_to, status, temperature, primary_contact_id)
    VALUES (v_a.agency_id, 'AP No owner', 'tenant', v_stage, v_a.gone_id, 'active', 'warm', v_contact);
  END LOOP;
END $$;

-- ==============================================================================
-- app-polish (Task 5, spec app-polish rules 5–7). Property tabs and price chips. Per agency,
-- on the properties section's listings (#1001 is the first property of each agency):
--   #1001 sale   dropped by € 10 000 5 days ago       → Активни, down chip, "dropped this week"
--   #1004 sale   dropped 40 days ago                   → no chip (older than 30 days)
--   #1006 sale   rose by € 5 000 3 days ago            → up chip, not a drop
--   #1007        a closed rent listing next to its closed sale → still one row, in Сключени
-- The reserved (#1003) and closed sale (#1007) listings come from the properties section.
-- The audit rows are what the listing price trigger writes, dated in the past; the listings
-- already carry the new prices.
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_listing UUID;
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444444'::uuid, '11111111'),
      ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444444'::uuid, '22222222')
    ) AS t(agency_id, broker_id, prefix)
  LOOP
    SELECT id INTO v_listing FROM public.listings
    WHERE property_id = (v_a.prefix || '-9999-0000-0000-000000000001')::uuid AND offer_type = 'sale';
    INSERT INTO public.audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, performed_by, performed_at)
    SELECT v_a.agency_id, 'listing', v_listing, 'field_change', 'price', (price + 10000)::text, price::text, v_a.broker_id, now() - interval '5 days'
    FROM public.listings WHERE id = v_listing;

    SELECT id INTO v_listing FROM public.listings
    WHERE property_id = (v_a.prefix || '-9999-0000-0000-000000000004')::uuid AND offer_type = 'sale';
    INSERT INTO public.audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, performed_by, performed_at)
    SELECT v_a.agency_id, 'listing', v_listing, 'field_change', 'price', (price + 15000)::text, price::text, v_a.broker_id, now() - interval '40 days'
    FROM public.listings WHERE id = v_listing;

    SELECT id INTO v_listing FROM public.listings
    WHERE property_id = (v_a.prefix || '-9999-0000-0000-000000000006')::uuid AND offer_type = 'sale';
    INSERT INTO public.audit_log (agency_id, entity_type, entity_id, action, field_name, old_value, new_value, performed_by, performed_at)
    SELECT v_a.agency_id, 'listing', v_listing, 'field_change', 'price', (price - 5000)::text, price::text, v_a.broker_id, now() - interval '3 days'
    FROM public.listings WHERE id = v_listing;

    INSERT INTO public.listings (agency_id, property_id, offer_type, price, status, listed_at, closed_at)
    VALUES (v_a.agency_id, (v_a.prefix || '-9999-0000-0000-000000000007')::uuid, 'rent', 350, 'closed',
            now() - interval '200 days', now() - interval '150 days');
  END LOOP;
END $$;

-- ── app-polish: in-app notifications for broker@ (AD-076) ───────────────────
-- Seeded directly (no signed-in user, so the triggers write nothing here). The manager handed
-- 12 deals over within one minute (one grouped bell row), then gave a task, an inquiry and a
-- property; one older property row is already read.
DO $$
DECLARE
  v_a RECORD;
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444444'::uuid, '11111111-3333-3333-3333-333333333333'::uuid),
      ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444444'::uuid, '22222222-3333-3333-3333-333333333333'::uuid)
    ) AS t(agency_id, broker_id, manager_id)
  LOOP
    INSERT INTO public.notifications (agency_id, user_id, kind, entity_type, entity_id, actor_id, created_at)
    SELECT v_a.agency_id, v_a.broker_id, 'deal_assigned', 'opportunity', o.id, v_a.manager_id,
           now() - interval '3 hours' + (row_number() OVER (ORDER BY o.id)) * interval '2 seconds'
    FROM (SELECT id FROM public.opportunities
          WHERE agency_id = v_a.agency_id AND assigned_to = v_a.broker_id
          ORDER BY created_at DESC, id LIMIT 12) o;

    INSERT INTO public.notifications (agency_id, user_id, kind, entity_type, entity_id, actor_id, created_at)
    SELECT v_a.agency_id, v_a.broker_id, 'task_assigned', 'task', t.id, v_a.manager_id, now() - interval '25 minutes'
    FROM public.tasks t
    WHERE t.agency_id = v_a.agency_id AND t.assigned_to = v_a.broker_id AND t.status = 'pending'
    ORDER BY t.due_at, t.id LIMIT 1;

    INSERT INTO public.notifications (agency_id, user_id, kind, entity_type, entity_id, actor_id, created_at)
    SELECT v_a.agency_id, v_a.broker_id, 'inquiry_assigned', 'inquiry', i.id, v_a.manager_id, now() - interval '10 minutes'
    FROM public.inquiries i
    WHERE i.agency_id = v_a.agency_id AND i.assigned_to = v_a.broker_id
    ORDER BY i.created_at DESC, i.id LIMIT 1;

    INSERT INTO public.notifications (agency_id, user_id, kind, entity_type, entity_id, actor_id, created_at, read_at)
    SELECT v_a.agency_id, v_a.broker_id, 'property_assigned', 'property', p.id, v_a.manager_id,
           now() - interval '2 days', now() - interval '1 day'
    FROM public.properties p
    WHERE p.agency_id = v_a.agency_id AND p.assigned_to = v_a.broker_id
    ORDER BY p.code, p.id LIMIT 1;
  END LOOP;
END $$;

-- ==============================================================================
-- manager-insight (Task 3, AD-083, AD-085). Per agency, titles and caller names start with
-- "MI " so other suites can tell them apart. Dates are relative to the agency month:
--   * this month: a won deal with an accepted offer (and a paid deposit) above its expected
--     value, one with only an expected value, one with neither ("без стойност"), a lost deal;
--     a deal at each funnel step (done viewing, pending offer, paid deposit, nothing);
--   * last month: a won deal with an accepted offer; the 10 months before: one won deal each,
--     so "Спечелени по месеци" has twelve bars;
--   * this month's inquiries from Imot.bg, OLX and Agency Website, contacted 10 min to 3 h
--     after they came in, one not yet contacted, one converted.
-- broker2 gets only closed (won) MI deals: their open work is counted by the data-history
-- handover suites. The offers sit on an MI garage whose listing is closed, so no list or match changes.
-- Accepted offers, done viewings and contacted inquiries are written directly, so the offer and
-- viewing write guards and trg_inquiry_contacted_at are off for that part (as work-views does).
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_tz TEXT := 'Europe/Sofia';
  v_m0 TIMESTAMPTZ := (date_trunc('month', now() AT TIME ZONE 'Europe/Sofia')) AT TIME ZONE 'Europe/Sofia';
  -- Halfway between the start of this month and now: always this month, always past.
  v_now_m TIMESTAMPTZ := v_m0 + (now() - v_m0) / 2;
  v_open UUID;
  v_won UUID;
  v_lost UUID;
  v_portal UUID;
  v_olx UUID;
  v_website UUID;
  v_property UUID;
  v_listing UUID;
  v_deal UUID;
  v_task UUID;
  n INT;
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444444'::uuid, '11111111-4444-4444-4444-444444444445'::uuid),
      ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444444'::uuid, '22222222-4444-4444-4444-444444444445'::uuid)
    ) AS t(agency_id, broker_id, broker2_id)
  LOOP
    SELECT id INTO v_open FROM public.stages WHERE agency_id = v_a.agency_id AND name = 'Active' LIMIT 1;
    SELECT id INTO v_won FROM public.stages WHERE agency_id = v_a.agency_id AND terminal_type = 'won' ORDER BY sort_order LIMIT 1;
    SELECT id INTO v_lost FROM public.stages WHERE agency_id = v_a.agency_id AND terminal_type = 'lost' ORDER BY sort_order LIMIT 1;
    SELECT id INTO v_portal FROM public.lead_sources WHERE agency_id = v_a.agency_id AND name = 'Imot.bg' LIMIT 1;
    SELECT id INTO v_olx FROM public.lead_sources WHERE agency_id = v_a.agency_id AND name = 'OLX' LIMIT 1;
    SELECT id INTO v_website FROM public.lead_sources WHERE agency_id = v_a.agency_id AND name = 'Agency Website' LIMIT 1;

    -- The property and listing go through their triggers (code, audit) as usual.
    INSERT INTO public.properties (agency_id, type, settlement_id, status, assigned_to)
    VALUES (v_a.agency_id, 'garage', (SELECT id FROM public.settlements WHERE ekatte = '68134'), 'active', v_a.broker_id)
    RETURNING id INTO v_property;
    INSERT INTO public.listings (agency_id, property_id, offer_type, price, status)
    VALUES (v_a.agency_id, v_property, 'sale', 20000, 'closed')
    RETURNING id INTO v_listing;

    ALTER TABLE public.offers DISABLE TRIGGER trg_guard_offer_write;
    ALTER TABLE public.viewings DISABLE TRIGGER trg_guard_viewing_write;
    ALTER TABLE public.inquiries DISABLE TRIGGER trg_inquiry_contacted_at;

    -- This month: won with an accepted offer above the expected value, and a paid deposit.
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, expected_value, created_at, closed_at)
    VALUES (v_a.agency_id, 'MI Won with offer', 'buyer', v_won, v_portal, v_a.broker_id, 'won', 180000, v_now_m - interval '25 days', v_now_m)
    RETURNING id INTO v_deal;
    INSERT INTO public.offers (agency_id, opportunity_id, property_id, listing_id, side, amount, status, decided_at, deposit_amount, deposit_paid_on)
    VALUES (v_a.agency_id, v_deal, v_property, v_listing, 'client', 200000, 'accepted', v_now_m - interval '3 days', 10000, (v_now_m - interval '2 days')::date);

    -- This month: won with only an expected value; won with neither.
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, expected_value, created_at, closed_at) VALUES
      (v_a.agency_id, 'MI Won expected only', 'buyer', v_won, v_olx, v_a.broker2_id, 'won', 95000, v_now_m - interval '40 days', v_now_m),
      (v_a.agency_id, 'MI Won no value', 'buyer', v_won, v_website, v_a.broker_id, 'won', NULL, v_now_m - interval '1 hour', v_now_m);

    -- This month: lost.
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, lost_reason, created_at, closed_at)
    VALUES (v_a.agency_id, 'MI Lost', 'buyer', v_lost, v_portal, v_a.broker_id, 'lost', 'price', v_now_m - interval '2 hours', v_now_m);

    -- Funnel: created this month, one at each step.
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, expected_value, created_at)
    VALUES (v_a.agency_id, 'MI Funnel viewing', 'buyer', v_open, v_portal, v_a.broker_id, 'active', 120000, v_now_m - interval '3 hours')
    RETURNING id INTO v_deal;
    INSERT INTO public.tasks (agency_id, opportunity_id, property_id, assigned_to, title, task_type, status, due_at, completed_at)
    VALUES (v_a.agency_id, v_deal, v_property, v_a.broker_id, 'MI Viewing', 'viewing', 'completed', v_now_m - interval '1 hour', v_now_m - interval '1 hour')
    RETURNING id INTO v_task;
    INSERT INTO public.viewings (agency_id, opportunity_id, property_id, task_id, scheduled_at, assigned_to, status, interest, completed_at)
    VALUES (v_a.agency_id, v_deal, v_property, v_task, v_now_m - interval '1 hour', v_a.broker_id, 'done', 'medium', v_now_m - interval '1 hour');

    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, expected_value, created_at)
    VALUES (v_a.agency_id, 'MI Funnel offer', 'buyer', v_open, v_olx, v_a.broker_id, 'active', 140000, v_now_m - interval '3 hours')
    RETURNING id INTO v_deal;
    INSERT INTO public.offers (agency_id, opportunity_id, property_id, listing_id, side, amount, status)
    VALUES (v_a.agency_id, v_deal, v_property, v_listing, 'client', 130000, 'pending');

    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, expected_value, created_at)
    VALUES (v_a.agency_id, 'MI Funnel deposit', 'buyer', v_open, v_website, v_a.broker_id, 'active', 160000, v_now_m - interval '3 hours')
    RETURNING id INTO v_deal;
    INSERT INTO public.offers (agency_id, opportunity_id, property_id, listing_id, side, amount, status, decided_at, deposit_amount, deposit_paid_on)
    VALUES (v_a.agency_id, v_deal, v_property, v_listing, 'client', 155000, 'accepted', v_now_m - interval '2 hours', 5000, (v_now_m - interval '1 hour')::date);

    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, created_at)
    VALUES (v_a.agency_id, 'MI Funnel new', 'buyer', v_open, v_portal, v_a.broker_id, 'active', v_now_m - interval '3 hours');

    -- Last month: won with an accepted offer.
    INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, expected_value, created_at, closed_at)
    VALUES (v_a.agency_id, 'MI Won last month', 'buyer', v_won, v_olx, v_a.broker2_id, 'won', 140000, v_m0 - interval '50 days', v_m0 - interval '10 days')
    RETURNING id INTO v_deal;
    INSERT INTO public.offers (agency_id, opportunity_id, property_id, listing_id, side, amount, status, decided_at)
    VALUES (v_a.agency_id, v_deal, v_property, v_listing, 'client', 150000, 'accepted', v_m0 - interval '12 days');

    -- The ten months before: one won deal each.
    FOR n IN 2..11 LOOP
      INSERT INTO public.opportunities (agency_id, title, type, stage_id, source_id, assigned_to, status, expected_value, created_at, closed_at)
      VALUES (v_a.agency_id, 'MI Won ' || n || ' months ago', 'buyer', v_won, v_portal,
              CASE WHEN n % 2 = 0 THEN v_a.broker_id ELSE v_a.broker2_id END, 'won', 60000 + n * 15000,
              (v_m0 - make_interval(months => n)) - interval '20 days',
              (v_m0 - make_interval(months => n)) + interval '5 days');
    END LOOP;

    -- This month's inquiries.
    INSERT INTO public.inquiries (agency_id, source_id, assigned_to, status, caller_name, caller_phone, subject, received_at, created_at, contacted_at, raw_payload)
    SELECT v_a.agency_id, t.source, t.broker, t.status, t.caller, t.phone, 'MI ' || t.caller,
           v_now_m - t.ago, v_now_m - t.ago,
           CASE WHEN t.delay IS NOT NULL THEN v_now_m - t.ago + t.delay END,
           '{"message": "MI"}'::jsonb
    FROM (VALUES
      ('MI Portal 10 min',  v_portal,  v_a.broker_id,  'contacted', '+359888930001', interval '6 hours', interval '10 minutes'),
      ('MI Portal 45 min',  v_portal,  v_a.broker_id,  'contacted', '+359888930002', interval '5 hours', interval '45 minutes'),
      ('MI Portal waiting', v_portal,  v_a.broker_id,  'new',       '+359888930003', interval '4 hours', NULL),
      ('MI OLX 2 h',        v_olx,     v_a.broker_id,  'contacted', '+359888930004', interval '7 hours', interval '2 hours'),
      ('MI Website 3 h',    v_website, v_a.broker_id,  'contacted', '+359888930005', interval '8 hours', interval '3 hours')
    ) AS t(caller, source, broker, status, phone, ago, delay);

    ALTER TABLE public.offers ENABLE TRIGGER trg_guard_offer_write;
    ALTER TABLE public.viewings ENABLE TRIGGER trg_guard_viewing_write;
    ALTER TABLE public.inquiries ENABLE TRIGGER trg_inquiry_contacted_at;
  END LOOP;
END $$;

-- ==============================================================================
-- manager-insight (Task 11). Per agency, for Табло's "Здраве на портфолиото": an MI garage on the
-- market for 70 days (the broker's) and an MI garage with no owner. Garages, so no buyer's
-- matches change.
-- ==============================================================================
DO $$
DECLARE
  v_a RECORD;
  v_property UUID;
BEGIN
  FOR v_a IN
    SELECT * FROM (VALUES
      ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444444'::uuid),
      ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444444'::uuid)
    ) AS t(agency_id, broker_id)
  LOOP
    INSERT INTO public.properties (agency_id, type, settlement_id, status, assigned_to, location_note)
    VALUES (v_a.agency_id, 'garage', (SELECT id FROM public.settlements WHERE ekatte = '68134'), 'active', v_a.broker_id, 'MI 70 days on the market')
    RETURNING id INTO v_property;
    INSERT INTO public.listings (agency_id, property_id, offer_type, price, status, listed_at)
    VALUES (v_a.agency_id, v_property, 'sale', 18000, 'active', now() - interval '70 days');

    INSERT INTO public.properties (agency_id, type, settlement_id, status, assigned_to, location_note)
    VALUES (v_a.agency_id, 'garage', (SELECT id FROM public.settlements WHERE ekatte = '68134'), 'active', NULL, 'MI no owner');
  END LOOP;
END $$;

-- ==============================================================================
-- manager-insight (Task 16, AD-086). Per agency, 14 days of exception snapshots ending yesterday
-- (agency-local), so "Последни 12 седмици" shows two weeks of bars. Every day has a no-owner row
-- for each of the seven rules (zero when empty), as the cron writes it; broker and broker2 hold
-- stale deals, overdue tasks and (broker) expiring mandates. Critical: no-next-action deals (the
-- no-owner row) and expiring mandates in the last week. Counts per day d (1 = yesterday):
--   no owner: unassigned inquiry d % 3, no-next-action 1 (1 critical); broker: stale 2 + d % 2,
--   overdue tasks 3 + d % 3, mandates 1 (critical when d <= 7); broker2: stale 1, overdue tasks 2.
-- ==============================================================================
INSERT INTO public.exception_snapshots (agency_id, day, rule, broker_id, open_count, critical_count)
SELECT a.agency_id, ((now() AT TIME ZONE 'Europe/Sofia')::date - d), r.rule,
       CASE r.who WHEN 'broker' THEN a.broker_id WHEN 'broker2' THEN a.broker2_id END,
       CASE r.rule || '/' || r.who
         WHEN 'unassigned_inquiry/none' THEN d % 3
         WHEN 'deal_no_next_action/none' THEN 1
         WHEN 'deal_stale/broker' THEN 2 + d % 2
         WHEN 'overdue_tasks/broker' THEN 3 + d % 3
         WHEN 'mandate_expiring/broker' THEN 1
         WHEN 'deal_stale/broker2' THEN 1
         WHEN 'overdue_tasks/broker2' THEN 2
         ELSE 0
       END,
       CASE
         WHEN r.rule = 'deal_no_next_action' AND r.who = 'none' THEN 1
         WHEN r.rule = 'mandate_expiring' AND r.who = 'broker' AND d <= 7 THEN 1
         ELSE 0
       END
  FROM (VALUES
         ('11111111-1111-1111-1111-111111111111'::uuid, '11111111-4444-4444-4444-444444444444'::uuid, '11111111-4444-4444-4444-444444444445'::uuid),
         ('22222222-1111-1111-1111-111111111111'::uuid, '22222222-4444-4444-4444-444444444444'::uuid, '22222222-4444-4444-4444-444444444445'::uuid)
       ) AS a(agency_id, broker_id, broker2_id)
 CROSS JOIN generate_series(1, 14) AS d
 CROSS JOIN (VALUES
         ('unassigned_inquiry', 'none'), ('deal_no_next_action', 'none'), ('deal_stale', 'none'),
         ('overdue_tasks', 'none'), ('owner_deactivated', 'none'), ('mandate_expiring', 'none'),
         ('deposit_no_contract', 'none'),
         ('deal_stale', 'broker'), ('overdue_tasks', 'broker'), ('mandate_expiring', 'broker'),
         ('deal_stale', 'broker2'), ('overdue_tasks', 'broker2')
       ) AS r(rule, who);
