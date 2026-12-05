-- ============================================================================
-- LEMONTEA EMERGENCY RESPONSE PLATFORM — SUPABASE SCHEMA
-- Paste this entire file into Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================

-- 1. HOSPITALS & LIVE CAPACITY
create table if not exists public.hospitals (
  id text primary key,
  name text not null,
  code text not null,
  address text not null,
  lat double precision not null,
  lng double precision not null,
  ed_free int not null default 12,
  ed_total int not null default 20,
  icu_free int not null default 4,
  icu_total int not null default 10,
  picu_free int not null default 2,
  picu_total int not null default 6,
  nicu_free int not null default 1,
  nicu_total int not null default 4,
  vent_free int not null default 3,
  vent_total int not null default 10,
  ot_free int not null default 2,
  ot_total int not null default 6,
  blood_units int not null default 18,
  blood_o_pos int not null default 8,
  ct_available boolean not null default true,
  mri_available boolean not null default true,
  cath_available boolean not null default true,
  cardiologist_oncall boolean not null default true,
  neurosurgeon_available boolean not null default true,
  trauma_available boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 2. DRIVERS & AMBULANCE FLEET
create table if not exists public.drivers (
  id text primary key,
  org_name text not null,
  org_code text not null,
  emp_id text not null,
  unit_code text not null,
  tier text not null default 'P2',
  phone text not null,
  is_online boolean not null default false,
  lat double precision not null default 17.4401,
  lng double precision not null default 78.3489,
  trips_completed int not null default 6,
  avg_response_min double precision not null default 4.2,
  updated_at timestamptz not null default now()
);

-- 3. EMERGENCY INCIDENTS (3-WAY LIVE SYNC: CITIZEN <-> DRIVER <-> HOSPITAL)
create table if not exists public.incidents (
  id text primary key,
  status text not null default 'pending',
  -- pending | enroute_scene | at_scene | enroute_hospital | at_hospital | completed | cancelled
  priority text not null default 'P1',
  level int not null default 1,
  category text not null,
  silent_sos boolean not null default false,
  who text not null default 'self',
  reporter_label text not null default 'Victim',

  -- Patient info
  patient_name text not null default 'Unknown Patient',
  patient_age text not null default 'Not available',
  patient_sex text not null default '',
  patient_phone text not null default 'Not shared',
  emergency_contact text not null default 'Not available',
  home_address text not null default 'Not available',
  blood_group text not null default '',
  allergies text not null default '',
  medical_history text not null default '',
  special_needs text not null default 'None listed',

  -- Pickup location
  pickup_address text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,

  -- Destination hospital
  hospital_id text not null default 'st-aurelia',
  hospital_name text not null default 'St. Aurelia General',
  hospital_locked boolean not null default false,
  hospital_lat double precision not null default 17.4156,
  hospital_lng double precision not null default 78.4347,

  -- Assigned ambulance & driver
  driver_id text,
  driver_emp text,
  driver_org text,
  driver_tier text,
  driver_phone text,
  ambulance_unit text,
  amb_lat double precision,
  amb_lng double precision,
  eta_seconds int not null default 180,
  distance_km double precision not null default 2.8,

  -- Live clinical updates from scene
  consciousness text not null default 'Not available',
  spo2 text not null default 'Not available',
  bp text not null default 'Not available',
  treatments text[] not null default '{}',
  mci_data jsonb,

  -- Handover & timestamps
  handover_by text,
  accepted_at timestamptz,
  scene_at timestamptz,
  onboard_at timestamptz,
  arrived_hospital_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. HOSPITAL <-> AMBULANCE CHAT (WITH ECG / PHOTO ATTACHMENTS)
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  incident_id text not null references public.incidents(id) on delete cascade,
  sender_role text not null, -- 'hospital' | 'driver' | 'system'
  sender_name text not null,
  body text not null default '',
  attachment_url text,
  attachment_name text,
  created_at timestamptz not null default now()
);

-- 5. MASS-CASUALTY INCIDENTS (MCI)
create table if not exists public.mci_events (
  id text primary key,
  hospital_id text not null default 'st-aurelia',
  incident_id text,
  title text not null,
  active boolean not null default true,
  critical_count int not null default 2,
  serious_count int not null default 4,
  stable_count int not null default 6,
  ambulances_expected int not null default 3,
  ambulances_arrived int not null default 0,
  redirected_count int not null default 2,
  support_requested boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- ENABLE REALTIME FOR ALL TABLES
-- ============================================================================
alter publication supabase_realtime add table public.hospitals;
alter publication supabase_realtime add table public.drivers;
alter publication supabase_realtime add table public.incidents;
alter publication supabase_realtime add table public.chat_messages;
alter publication supabase_realtime add table public.mci_events;

-- ============================================================================
-- GRANT PERMISSIONS TO ANON & AUTHENTICATED ROLES (REQUIRED FOR PUBLISHABLE KEYS)
-- ============================================================================
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;

-- ============================================================================
-- ROW-LEVEL SECURITY (OPEN DEMO/PILOT POLICIES — TIGHTEN FOR ENTERPRISE AUTH)
-- ============================================================================
alter table public.hospitals enable row level security;
alter table public.drivers enable row level security;
alter table public.incidents enable row level security;
alter table public.chat_messages enable row level security;
alter table public.mci_events enable row level security;

drop policy if exists "Public access hospitals" on public.hospitals;
create policy "Public access hospitals" on public.hospitals for all using (true) with check (true);

drop policy if exists "Public access drivers" on public.drivers;
create policy "Public access drivers" on public.drivers for all using (true) with check (true);

drop policy if exists "Public access incidents" on public.incidents;
create policy "Public access incidents" on public.incidents for all using (true) with check (true);

drop policy if exists "Public access chat_messages" on public.chat_messages;
create policy "Public access chat_messages" on public.chat_messages for all using (true) with check (true);

drop policy if exists "Public access mci_events" on public.mci_events;
create policy "Public access mci_events" on public.mci_events for all using (true) with check (true);

-- ============================================================================
-- STORAGE BUCKET FOR ECG & SCENE PHOTO ATTACHMENTS
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('lemontea-attachments', 'lemontea-attachments', true)
on conflict (id) do nothing;

drop policy if exists "Public read attachments" on storage.objects;
create policy "Public read attachments" on storage.objects
  for select using (bucket_id = 'lemontea-attachments');

drop policy if exists "Public upload attachments" on storage.objects;
create policy "Public upload attachments" on storage.objects
  for insert with check (bucket_id = 'lemontea-attachments');

-- ============================================================================
-- SEED DEFAULT HYDERABAD HOSPITALS
-- ============================================================================
insert into public.hospitals (id, name, code, address, lat, lng, ed_free, ed_total, icu_free, icu_total, vent_free, vent_total, blood_units, blood_o_pos)
values
  ('st-aurelia', 'St. Aurelia General', 'SA-2041', 'Road No. 12, Banjara Hills, Hyderabad', 17.4156, 78.4347, 12, 20, 4, 10, 3, 10, 18, 8),
  ('apollo-jh', 'Apollo Trauma Centre, Jubilee Hills', 'AP-1088', 'Film Nagar, Jubilee Hills, Hyderabad', 17.4153, 78.4126, 9, 18, 5, 14, 4, 12, 24, 10),
  ('care-bh', 'Care Hospitals, Banjara Hills', 'CR-3012', 'Road No. 1, Banjara Hills, Hyderabad', 17.4121, 78.4488, 7, 15, 3, 8, 2, 8, 14, 6)
on conflict (id) do nothing;
