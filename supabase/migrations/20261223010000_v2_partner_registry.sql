-- National partner registry: agents, guides, drivers, vehicles shared by every tenant hotel.
-- Innora superadmin verifies profiles (Verified badge); hotels submit + adopt.
-- Live API connects as v2_app (no BYPASSRLS): every RLS table here carries a v2_app policy,
-- tenant scope is enforced by the API (property_id from the signed desk token).
-- Additive + idempotent. Hotel rows (v2.agents / v2.tour_guides / v2.fleet_vehicles) are only linked,
-- never deleted or rewritten.

BEGIN;

-- ── Platform control plane (0026 subset — live ledger stops at 0021) ───────
CREATE TABLE IF NOT EXISTS v2.platform_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  role text NOT NULL DEFAULT 'support',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.tenant_subscriptions (
  property_id uuid PRIMARY KEY REFERENCES v2.properties(id) ON DELETE RESTRICT,
  tier text NOT NULL DEFAULT 'standard',
  status text NOT NULL DEFAULT 'trial',
  mrr_btn numeric(12,2) NOT NULL DEFAULT 0,
  billing_cycle text NOT NULL DEFAULT 'monthly',
  paid_through date,
  grace_until date,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ── Normalisers (mirror @hos-v2/domain registry) ──────────────────────────
CREATE OR REPLACE FUNCTION v2.registry_code_key(v text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT upper(regexp_replace(coalesce(v, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

CREATE OR REPLACE FUNCTION v2.registry_name_key(v text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  WITH b AS (
    SELECT regexp_replace(
      replace(regexp_replace(lower(coalesce(v, '')), '\(.*?\)', '', 'g'), '&', 'and'),
      '[^a-z0-9]', '', 'g') AS base
  ), s AS (
    SELECT base, regexp_replace(base,
      '(privatelimited|pvtltd|pvt|ltd|llp|inc|co|company|toursandtreks|toursandtravels|tourandtravels|travelsandtours|travels|travel|tours|tour|treks|holidays|adventures?)+$',
      '') AS stripped
    FROM b
  )
  SELECT CASE WHEN length(stripped) >= 3 THEN stripped ELSE base END FROM s;
$$;

CREATE OR REPLACE FUNCTION v2.registry_phone_key(v text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  WITH d AS (SELECT regexp_replace(split_part(coalesce(v, ''), '/', 1), '[^0-9]', '', 'g') AS digits)
  SELECT CASE WHEN length(digits) >= 8 THEN right(digits, 8) ELSE '' END FROM d;
$$;

-- ── Registry profiles ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS v2.registry_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('agent', 'guide', 'driver', 'vehicle')),
  display_name text NOT NULL CHECK (length(trim(display_name)) >= 2),
  legal_name text,
  license_no text,
  license_expiry date,
  plate text,
  vehicle_type text CHECK (vehicle_type IS NULL OR vehicle_type IN ('suv', 'sedan', 'hiace', 'coaster', 'bus', 'other')),
  seats int CHECK (seats IS NULL OR (seats >= 1 AND seats <= 80)),
  model text,
  rsta_expiry date,
  insurance_expiry date,
  linked_driver_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL,
  phone text,
  email text,
  website text,
  address text,
  contact_person text,
  market text CHECK (market IS NULL OR market IN ('bhutan', 'jaigaon', 'india')),
  dzongkhag text,
  languages text[] NOT NULL DEFAULT '{}',
  gender text,
  bio text,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('listed', 'submitted', 'verified', 'rejected', 'suspended', 'merged')),
  status_reason text,
  source text NOT NULL DEFAULT 'hotel',
  legacy_public_id uuid,
  submitted_by_property_id uuid REFERENCES v2.properties(id) ON DELETE SET NULL,
  submitted_by text,
  verified_at timestamptz,
  verified_by text,
  merged_into_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL,
  photo_file_id uuid,
  internal_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT registry_vehicle_plate_chk CHECK (kind <> 'vehicle' OR length(v2.registry_code_key(plate)) > 0),
  CONSTRAINT registry_merge_target_chk CHECK ((status = 'merged') = (merged_into_id IS NOT NULL)),
  CONSTRAINT registry_verified_stamp_chk CHECK (status <> 'verified' OR verified_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS registry_profiles_legacy_uidx
  ON v2.registry_profiles (kind, legacy_public_id) WHERE legacy_public_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS registry_profiles_license_uidx
  ON v2.registry_profiles (kind, v2.registry_code_key(license_no))
  WHERE status <> 'merged' AND kind IN ('guide', 'driver') AND v2.registry_code_key(license_no) <> '';
CREATE UNIQUE INDEX IF NOT EXISTS registry_profiles_plate_uidx
  ON v2.registry_profiles (v2.registry_code_key(plate))
  WHERE status <> 'merged' AND kind = 'vehicle';
CREATE INDEX IF NOT EXISTS registry_profiles_kind_status_name_idx
  ON v2.registry_profiles (kind, status, lower(display_name));
CREATE INDEX IF NOT EXISTS registry_profiles_name_key_idx
  ON v2.registry_profiles (kind, v2.registry_name_key(display_name));
CREATE INDEX IF NOT EXISTS registry_profiles_email_idx
  ON v2.registry_profiles (kind, lower(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS registry_profiles_queue_idx
  ON v2.registry_profiles (created_at DESC) WHERE status = 'submitted';

-- Evidence files (photo, licence, RSTA, insurance). Bytes stay in Postgres: small, private,
-- served only through the authenticated API. Rows are never deleted — superseded instead.
CREATE TABLE IF NOT EXISTS v2.registry_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES v2.registry_profiles(id) ON DELETE RESTRICT,
  doc_kind text NOT NULL CHECK (doc_kind IN ('photo', 'license', 'rsta', 'insurance', 'permit', 'other')),
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  byte_size int NOT NULL CHECK (byte_size > 0 AND byte_size <= 3145728),
  sha256 text NOT NULL,
  content bytea NOT NULL,
  uploaded_by text NOT NULL,
  uploaded_by_property_id uuid REFERENCES v2.properties(id) ON DELETE SET NULL,
  superseded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS registry_files_profile_idx
  ON v2.registry_files (profile_id, doc_kind, created_at DESC) WHERE superseded_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS registry_files_dedupe_uidx
  ON v2.registry_files (profile_id, doc_kind, sha256) WHERE superseded_at IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_profiles_photo_fk') THEN
    ALTER TABLE v2.registry_profiles
      ADD CONSTRAINT registry_profiles_photo_fk
      FOREIGN KEY (photo_file_id) REFERENCES v2.registry_files(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS v2.registry_events (
  id bigserial PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES v2.registry_profiles(id) ON DELETE RESTRICT,
  action text NOT NULL,
  actor text NOT NULL,
  actor_role text NOT NULL,
  property_id uuid REFERENCES v2.properties(id) ON DELETE SET NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS registry_events_profile_idx ON v2.registry_events (profile_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS registry_events_idem_uidx
  ON v2.registry_events (idempotency_key) WHERE idempotency_key IS NOT NULL;

-- ── Hotel links (per-property commercial rows keep credit / bookings) ──────
ALTER TABLE v2.agents ADD COLUMN IF NOT EXISTS registry_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL;
ALTER TABLE v2.tour_guides ADD COLUMN IF NOT EXISTS registry_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL;
ALTER TABLE v2.fleet_vehicles ADD COLUMN IF NOT EXISTS registry_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL;
ALTER TABLE v2.fleet_vehicles ADD COLUMN IF NOT EXISTS driver_registry_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agents_property_registry_uidx
  ON v2.agents (property_id, registry_id) WHERE registry_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tour_guides_property_registry_uidx
  ON v2.tour_guides (property_id, registry_id) WHERE registry_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS fleet_vehicles_property_registry_uidx
  ON v2.fleet_vehicles (property_id, registry_id) WHERE registry_id IS NOT NULL;

-- ── Privileges + RLS (v2_app is the live API role) ────────────────────────
DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT SELECT, INSERT, UPDATE ON v2.registry_profiles, v2.registry_files, v2.registry_events,
      v2.platform_staff, v2.tenant_subscriptions TO v2_app;
    GRANT USAGE, SELECT ON SEQUENCE v2.registry_events_id_seq TO v2_app;
    GRANT EXECUTE ON FUNCTION v2.registry_code_key(text), v2.registry_name_key(text),
      v2.registry_phone_key(text) TO v2_app;
    FOREACH t IN ARRAY ARRAY['registry_profiles', 'registry_files', 'registry_events', 'platform_staff', 'tenant_subscriptions']
    LOOP
      EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = t || '_v2_app'
      ) THEN
        EXECUTE format('CREATE POLICY %I ON v2.%I FOR ALL TO v2_app USING (true) WITH CHECK (true)', t || '_v2_app', t);
      END IF;
    END LOOP;
  END IF;
END $$;

-- ── Seed: agents (TCB directory + legacy trade partners) ──────────────────
INSERT INTO v2.registry_profiles (
  kind, display_name, phone, email, website, contact_person, market, dzongkhag,
  status, source, legacy_public_id, internal_notes
)
SELECT
  'agent',
  trim(a.company_name),
  NULLIF(trim(a.contact_phone), ''),
  NULLIF(lower(trim(a.contact_email)), ''),
  NULLIF(trim(substring(a.notes FROM 'website:([^\n]+)')), ''),
  NULLIF(trim(a.contact_name), ''),
  a.market,
  NULLIF(trim(a.dzongkhag), ''),
  'listed',
  CASE WHEN a.status = 'directory' THEN 'tcb-directory' ELSE 'legacy-partner' END,
  a.id,
  NULLIF(trim(substring(a.notes FROM 'source_url:([^\n]+)')), '')
FROM public.agents a
WHERE a.status IN ('approved', 'directory')
  AND length(trim(a.company_name)) >= 2
ON CONFLICT (kind, legacy_public_id) WHERE legacy_public_id IS NOT NULL DO NOTHING;

-- Jaigaon / India agents (pelbusuites marketing seeds) — skip any already present by name or email.
INSERT INTO v2.registry_profiles (
  kind, display_name, market, email, phone, website, address, contact_person, internal_notes, status, source
)
SELECT 'agent', s.name, s.market, s.email, s.phone, s.website, s.address, s.contact, s.notes, 'listed', 'trade-seed'
FROM (VALUES
  ('All Ways Tours and Travels', 'jaigaon', 'allwaystour@gmail.com', '+91 90021 05450 / +91 99337 12575', NULL, 'Jaigaon, West Bengal', 'Pema Sherpa', 'Also reservationindias@gmail.com; JTWA President contact listed'),
  ('AV Tours & Travels', 'jaigaon', 'avtourstravels2017@gmail.com', '+91 97359 07558', NULL, 'Jaigaon, West Bengal', 'Sunil Tamang', 'WhatsApp number published on JTWA'),
  ('Bhutan Tours and Travels', 'jaigaon', 'gopskarma@gmail.com', '+91 97353 11130', NULL, 'Jaigaon, West Bengal', 'Gopal Chhetri', NULL),
  ('Bhutan Travels World', 'jaigaon', 'bhutan_tours@yahoo.com', '+91 99335 93654 / +91 77978 13303', 'https://www.mileswithbhutan.com/', 'N.S. Road, SBI Complex, Jaigaon, West Bengal', 'Kalawati Gurung', 'Also operates as Miles With BTW / Bhutan Travel World Jaigaon office'),
  ('Dynamic Tourism', 'jaigaon', 'dynamicanilkumar@gmail.com', '+91 99323 23888', NULL, 'Jaigaon, West Bengal', 'Anil Kumar Kansobonic', NULL),
  ('Ganesh Tour & Travels', 'jaigaon', 'ganeshtourandtravel@gmail.com', '+91 70630 57115 / +91 97333 89346', NULL, 'National Highway 317A Jaigaon, Jaigaon, West Bengal', 'Arjun Verma', NULL),
  ('Gemini Tours & Travels', 'jaigaon', 'geminitourstravels@gmail.com', '+91 81162 36978 / +91 92337 80026', 'https://www.geminibhutan.com/', 'R.P Center, S.B.I Building, N.S Road, Near Bhutan Gate, Jaigaon 736182, Jaigaon, West Bengal', 'Harish Morwani', 'JTWA Secretary; also +975 17778777 / 77778777; Also info@geminibhutan.com'),
  ('Green Heaven Travels', 'jaigaon', 'greenheaventravels@gmail.com', '+91 97333 86512', NULL, 'Jaigaon, West Bengal', 'Dipen Biswakarma', NULL),
  ('RS Travels', 'jaigaon', 'rstravels86@gmail.com', '+91 87688 41510 / +91 95478 60049 / +91 62950 19250', 'https://www.rstravels.co.in/', 'Subham Complex, ICICI Bank Building, Opp. Bhutan Gate, N.S Road, Jaigaon, West Bengal', 'Rakesh Sharma', 'Long-standing border operator'),
  ('R. L. Tours and Travel Agency', 'jaigaon', 'rltourandtravels@gmail.com', '+91 97344 10376 / +91 97332 66102 / +91 96356 26409', 'https://rltravelers.com/', 'Phuentsholing-Jaigaon Bhutan entry gate pedestrian, Nirma Hotel Building, H M D Road, Jaigaon, West Bengal', 'Rahul Lepcha', 'Also +975 77417404; JTWA Treasurer'),
  ('Travel & Living', 'jaigaon', 'tnlbhutan@gmail.com', '+91 92339 20559 / +91 97358 61202', 'https://www.tnlbhutan.in/', 'Hotel Evan Building, Near Bhutan Gate, N.S. Road, Jaigaon 736182, Jaigaon, West Bengal', 'Dipankar Sarkar', 'Also +975 7779 0089'),
  ('Trip to Bhutan', 'jaigaon', 'info@triptobhutan.co.in', '+91 95645 77021 / +91 98001 46888', NULL, 'Jaigaon, West Bengal', 'Rajnish Singh', 'Also rajnishs931@gmail.com'),
  ('Yolmo Holidays', 'jaigaon', 'yolmoholidays@gmail.com', '+91 70766 64698', NULL, 'Jaigaon, West Bengal', 'Pemba Gyamso Lama', NULL),
  ('India Bhutan Tours', 'jaigaon', 'indiabhutantour@gmail.com', '+91 86707 30838', NULL, 'Jaigaon, West Bengal', 'Afroj Khan', NULL),
  ('Yak n Yeti Tours', 'jaigaon', 'yaknyeti_tours@yahoo.com', '+91 95475 05519', NULL, 'Jaigaon, West Bengal', 'Suraj Gurung', NULL),
  ('Jaigaon Tour & Travels', 'jaigaon', 'info@jaigaontourandtravels.com', '+91 97759 54266 / +91 98324 41146', 'https://www.jaigaontourandtravels.com/', '1st Floor, Vatika Restaurant Building, Opp. Bhutan Main Gate, Jaigaon 736182, Jaigaon, West Bengal', NULL, 'Also jaigaontourtravels@gmail.com / bhutan69@gmail.com; +975 77611646'),
  ('Jai Guru Tours and Travels', 'jaigaon', 'jaigurutravels@gmail.com', '+91 95936 60920 / +91 81167 16777 / +91 83287 71130', 'https://jaigurutours.com/', 'N.S. Road, Jaigaon 736182, Jaigaon, West Bengal', NULL, 'Also jaigurutoursandtravels7@gmail.com'),
  ('IUExplore', 'jaigaon', 'iuexplore07@gmail.com', NULL, 'https://iuexplore.com/', 'Manglabari, Near Krishna Mandir, Bhutan Connecting Road, Jaigaon 736182, Jaigaon, West Bengal', NULL, 'Travel consultant; group & private Bhutan packages; WhatsApp via website'),
  ('New Indo Bhutan Tour', 'jaigaon', 'info@newindobhutantour.com', '+91 87688 06012 / +91 77976 41595 / +91 80161 21586', 'https://www.newindobhutantour.com/', 'Near Punjab National Bank, Tribeni Toll, Jaigaon 736182, Jaigaon, West Bengal', NULL, 'Also booking@newindobhutantour.com; +975 17565659'),
  ('Kamakhya Bhutan', 'jaigaon', 'info@kamakhyabhutan.com', '+91 99325 02310', 'https://www.kamakhyabhutan.com/', 'Sriram Complex, Opposite Police Station, N.S Road, Jaigaon 736182, Jaigaon, West Bengal', NULL, 'Also +975 77244790'),
  ('Sunshine Travels', 'jaigaon', 'sunshinetourandtravelsindia@gmail.com', '+91 85388 33174 / +91 81163 74561', 'https://www.sunshinetourandtravels.com/', 'B2 Ground Floor, Ved Vyas School Building, N.S.Road, opp. Domino''s Pizza, Jaigaon 736182, Jaigaon, West Bengal', 'Lalit Mundra', 'Also sunshinetravelsbhutan@gmail.com; +975 77767734'),
  ('Dooars Bhutan Tours', 'jaigaon', 'contactdooarsbhutan@gmail.com', '+91 80013 19627 / +91 97494 74700', 'https://www.dooarsbhutantours.com/', 'R.P Center, SBI Building, N.S Road, Jaigaon 736182, Jaigaon, West Bengal', 'Avinash Chhetri', 'Also dooarsbhutantours@gmail.com'),
  ('Bhutan Travel Services', 'jaigaon', 'bhutantservices@gmail.com', '+91 75850 93224', 'https://www.bhutantravelservice.com/', 'KB Pradhan Plaza, Opposite HDFC Bank, Jaigaon, West Bengal', NULL, 'Also +975 1737 9999'),
  ('Sri Balaji Tours', 'jaigaon', 'sribalajitours18@gmail.com', '+91 75840 60390', 'https://www.sribalajitoursbhutan.com/', 'R.P Centre, SBI Building, N.S. Road, Near Bhutan Gate, Jaigaon 736182, Jaigaon, West Bengal', 'Rajkumar Gupta', 'Also +975 1760 5709'),
  ('Miles With BTW / Bhutan Travel World', 'jaigaon', 'btwtravelinfo@gmail.com', '+91 77978 13303', 'https://www.mileswithbhutan.com/', 'N.S Road, SBI Complex, Jaigaon, Alipurduar, West Bengal', NULL, 'Related to Bhutan Travels World (JTWA); Thimphu office Simthokha; +975 17740306'),
  ('Roamcrafts Tourism and Hospitality', 'jaigaon', 'info@roamcrafts.com', '+91 89272 20754', 'https://roamcrafts.com/', 'Bus Stand / Jaigaon Indo-Bhutan border, Jaigaon, West Bengal', NULL, 'Also sales@roamcrafts.com; MSME'),
  ('NatureWings Holidays Ltd.', 'india', 'naturewings.m@gmail.com', '+91 98300 13505 / +91 99035 39505', 'https://www.naturewings.com/', 'Kolkata, West Bengal', NULL, 'Bhutan specialist; also Mumbai/Delhi offices; TCB-linked messaging'),
  ('Kesari Tours Pvt. Ltd.', 'india', 'holiday@kesari.in', '1800 266 1100 / WhatsApp +91 99303 30066', 'https://www.kesari.in/', 'Mumbai, Maharashtra', NULL, 'Group + FIT Bhutan tours'),
  ('Thomas Cook India', 'india', 'enquiry@thomascook.in', '1800 2099 100', 'https://www.thomascook.in/', 'Mumbai, Maharashtra', NULL, 'Bhutan packages on site; HQ Marathon Futurex Lower Parel'),
  ('Veena World', 'india', 'travel@veenaworld.com', '1800 313 5555 / +91 22 2101 7979 / +91 22 2101 6969', 'https://www.veenaworld.com/', 'Mumbai, Maharashtra', NULL, 'Blissful Bhutan and related packages'),
  ('Travel Corporation (India) Ltd. / TCI', 'india', 'info@tci.co.in', '+91 124 4703400', 'https://www.tci.co.in/', 'Gurugram, Haryana', NULL, 'Network covers India Nepal Bhutan Sri Lanka'),
  ('Tripwizard Solutions', 'india', 'lalit.garg@tripwizard.co.in', '+91 89187 74375', 'https://tripwizard.co.in/', 'Siliguri, West Bengal', 'Lalit Garg', 'B2B DMC Bhutan Sikkim Darjeeling'),
  ('Travelers Hub', 'india', 'b2b@travelershub.in', '+91 81455 10008', 'https://www.travelershub.in/', 'Siliguri, West Bengal', NULL, 'B2B Bhutan DMC; Sevoke Road Siliguri'),
  ('Musafirana Tourism Services', 'india', 'info@musafirana.com', '+91 90514 19829', 'https://musafirana.com/', 'Kolkata, West Bengal', NULL, 'B2B; Kolkata and Bengaluru; IATO/ADTOI affiliations per site'),
  ('Dreamland Travel', 'india', 'info@dreamlandtravel.co.in', '+91 11 4550 1020', 'https://holiday.dreamlandtravel.co.in/', 'New Delhi, Delhi', NULL, 'Essence of Bhutan packages'),
  ('Arts Travels', 'india', 'info@artstravels.in', '+91 98100 29609 / +91 96500 29609', 'https://artstravels.in/', 'New Delhi, Delhi', NULL, 'Malviya Nagar; also travel@artstravels.in'),
  ('Mountain Adventure Tours & Travels', 'india', 'info@mountainadventure.co.in', '+91 354 2251134', 'https://www.mountainadventure.co.in/', 'Darjeeling, West Bengal', NULL, 'Sikkim–Bhutan; also 1971mato@gmail.com'),
  ('Sheeya Tours & Travels', 'india', 'sales@sheeyatourntravels.com', '+91 99324 31887 / +91 95639 75401', 'https://www.sheeyatourntravels.com/', 'Siliguri, West Bengal', NULL, 'Also info@sheeyatourntravels.com'),
  ('Dream Way Destinations', 'india', 'info@dreamwaydestinations.com', '+91 97334 65000 / +91 94740 92500', 'https://www.dreamwaydestinations.com/', NULL, NULL, 'Cars and packages for Bhutan'),
  ('Sharma Tours', 'india', 'holiday@sharmatours.in', '+91 74790 41101', 'https://www.renta-cab.com/', 'Siliguri, West Bengal', NULL, 'Also sharma33578@gmail.com / rentacab.slg@gmail.com'),
  ('Gemini Travels', 'india', 'info@geminitravels.com', '+91 22 2102 6004 / +91 22 2102 2105', 'http://www.geminitravels.com/', 'Mumbai, Maharashtra', NULL, 'Listed for Bhutan vehicle logistics'),
  ('Yatra Partner Programme', 'india', 'partners@yatra.com', '0124 4983607', 'https://partner.yatra.com/', 'Gurugram, Haryana', NULL, 'Partner onboarding channel — not a single tour operator; Also partner@yatra.com')
) AS s(name, market, email, phone, website, address, contact, notes)
WHERE NOT EXISTS (
  SELECT 1 FROM v2.registry_profiles r
  WHERE r.kind = 'agent'
    AND (
      v2.registry_name_key(r.display_name) = v2.registry_name_key(s.name)
      OR (s.email IS NOT NULL AND lower(r.email) = lower(s.email))
    )
);

-- ── Seed: guides (national vault, Innora-verified rows keep their badge) ───
INSERT INTO v2.registry_profiles (
  kind, display_name, license_no, phone, dzongkhag, languages, gender,
  status, source, legacy_public_id, verified_at, verified_by, submitted_by_property_id, internal_notes
)
SELECT DISTINCT ON (v2.registry_code_key(ng.license_no))
  'guide',
  trim(ng.full_name),
  trim(ng.license_no),
  NULLIF(trim(ng.phone), ''),
  ng.dzongkhag_code,
  COALESCE(ng.languages, '{}'),
  NULLIF(trim(ng.gender), ''),
  CASE ng.status
    WHEN 'verified' THEN 'verified'
    WHEN 'rejected' THEN 'rejected'
    WHEN 'suspended' THEN 'suspended'
    ELSE 'submitted'
  END,
  'national-guides',
  ng.id,
  CASE WHEN ng.status = 'verified' THEN COALESCE(ng.verified_at, ng.updated_at, now()) END,
  CASE WHEN ng.status = 'verified' THEN COALESCE(ng.verified_by_email, 'innora-vault') END,
  CASE WHEN EXISTS (SELECT 1 FROM v2.properties vp WHERE vp.id = ng.submitted_by_property_id)
       THEN ng.submitted_by_property_id END,
  NULLIF(trim(ng.notes), '')
FROM public.national_guides ng
WHERE length(trim(ng.full_name)) >= 2
  AND length(v2.registry_code_key(ng.license_no)) >= 3
  AND NOT EXISTS (
    SELECT 1 FROM v2.registry_profiles r
    WHERE r.kind = 'guide' AND r.status <> 'merged'
      AND v2.registry_code_key(r.license_no) = v2.registry_code_key(ng.license_no)
  )
ORDER BY v2.registry_code_key(ng.license_no), (ng.status = 'verified') DESC, ng.updated_at DESC
ON CONFLICT (kind, legacy_public_id) WHERE legacy_public_id IS NOT NULL DO NOTHING;

-- Hotel-only guides (real licence, not yet in the national list) → submitted for review.
INSERT INTO v2.registry_profiles (
  kind, display_name, license_no, phone, languages, status, source, submitted_by_property_id
)
SELECT DISTINCT ON (v2.registry_code_key(g.tcr_license_no))
  'guide', trim(g.full_name), trim(g.tcr_license_no), NULLIF(trim(g.phone), ''),
  COALESCE(g.languages, '{}'), 'submitted', 'hotel', g.property_id
FROM v2.tour_guides g
WHERE length(trim(g.full_name)) >= 2
  AND length(v2.registry_code_key(g.tcr_license_no)) >= 3
  AND g.tcr_license_no !~* '^(TCR|PG)-[0-9a-f]{8}$'
  AND g.tcr_license_no !~* 'test'
  AND NOT EXISTS (
    SELECT 1 FROM v2.registry_profiles r
    WHERE r.kind = 'guide' AND r.status <> 'merged'
      AND v2.registry_code_key(r.license_no) = v2.registry_code_key(g.tcr_license_no)
  )
ORDER BY v2.registry_code_key(g.tcr_license_no), g.active DESC, g.full_name;

WITH cand AS (
  SELECT g.id AS row_id, g.property_id, r.id AS rid
  FROM v2.tour_guides g
  JOIN v2.registry_profiles r
    ON r.kind = 'guide' AND r.status <> 'merged'
   AND v2.registry_code_key(r.license_no) = v2.registry_code_key(g.tcr_license_no)
  WHERE g.registry_id IS NULL AND v2.registry_code_key(g.tcr_license_no) <> ''
), ranked AS (
  SELECT c.*, row_number() OVER (PARTITION BY c.property_id, c.rid ORDER BY c.row_id) AS rn
  FROM cand c
  WHERE NOT EXISTS (SELECT 1 FROM v2.tour_guides x WHERE x.property_id = c.property_id AND x.registry_id = c.rid)
)
UPDATE v2.tour_guides g SET registry_id = ranked.rid
FROM ranked WHERE g.id = ranked.row_id AND ranked.rn = 1;

-- ── Link hotel agents → registry (ETL id map / same id first, then name) ───
CREATE TABLE IF NOT EXISTS v2.etl_id_map (
  entity text NOT NULL,
  public_id uuid NOT NULL,
  property_id uuid NOT NULL,
  v2_id uuid NOT NULL,
  PRIMARY KEY (entity, public_id, property_id)
);

CREATE OR REPLACE FUNCTION v2.registry_link_hotel_agents()
RETURNS int LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  WITH legacy AS (
    SELECT a.id AS row_id, COALESCE(m.public_id, a.id) AS public_id
    FROM v2.agents a
    LEFT JOIN v2.etl_id_map m ON m.entity = 'agent' AND m.property_id = a.property_id AND m.v2_id = a.id
    WHERE a.registry_id IS NULL
  ), cand AS (
    SELECT DISTINCT ON (a.id)
      a.id AS row_id, a.property_id, r.id AS rid,
      COALESCE(r.legacy_public_id = l.public_id, false) AS legacy_hit,
      EXISTS (SELECT 1 FROM v2.bookings b WHERE b.agent_id = a.id) AS has_bookings
    FROM v2.agents a
    JOIN legacy l ON l.row_id = a.id
    JOIN v2.registry_profiles r
      ON r.kind = 'agent' AND r.status <> 'merged'
     AND (r.legacy_public_id = l.public_id
          OR v2.registry_name_key(r.display_name) = v2.registry_name_key(a.name))
    ORDER BY a.id, (r.legacy_public_id = l.public_id) DESC NULLS LAST, (r.status = 'verified') DESC, r.created_at
  ), ranked AS (
    SELECT c.*, row_number() OVER (
      PARTITION BY c.property_id, c.rid
      ORDER BY c.has_bookings DESC, c.legacy_hit DESC, c.row_id
    ) AS rn
    FROM cand c
    WHERE NOT EXISTS (SELECT 1 FROM v2.agents x WHERE x.property_id = c.property_id AND x.registry_id = c.rid)
  )
  UPDATE v2.agents a SET registry_id = ranked.rid
  FROM ranked WHERE a.id = ranked.row_id AND ranked.rn = 1;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

SELECT v2.registry_link_hotel_agents();

-- Hotel-created agents with no national match → one submitted profile per distinct name.
INSERT INTO v2.registry_profiles (kind, display_name, phone, email, website, status, source, submitted_by_property_id)
SELECT DISTINCT ON (v2.registry_name_key(a.name))
  'agent', trim(a.name), NULLIF(trim(a.phone), ''), NULLIF(lower(trim(a.email)), ''),
  NULLIF(trim(a.website), ''), 'submitted', 'hotel', a.property_id
FROM v2.agents a
JOIN v2.properties p ON p.id = a.property_id
WHERE a.registry_id IS NULL
  AND length(trim(a.name)) >= 2
  AND p.slug <> 'demo-hotel'
  AND NOT EXISTS (
    SELECT 1 FROM v2.registry_profiles r
    WHERE r.kind = 'agent' AND r.status <> 'merged'
      AND v2.registry_name_key(r.display_name) = v2.registry_name_key(a.name)
  )
ORDER BY v2.registry_name_key(a.name), a.name;

SELECT v2.registry_link_hotel_agents();

-- ── Seed: hotel fleet vehicles ────────────────────────────────────────────
INSERT INTO v2.registry_profiles (
  kind, display_name, plate, vehicle_type, seats, model, rsta_expiry, insurance_expiry,
  phone, contact_person, status, source, submitted_by_property_id
)
SELECT DISTINCT ON (v2.registry_code_key(f.plate))
  'vehicle',
  COALESCE(NULLIF(trim(f.model), ''), initcap(f.vehicle_type)) || ' ' || trim(f.plate),
  trim(f.plate),
  CASE WHEN f.vehicle_type IN ('suv', 'sedan', 'hiace', 'coaster', 'bus') THEN f.vehicle_type ELSE 'other' END,
  CASE WHEN f.seats BETWEEN 1 AND 80 THEN f.seats END,
  NULLIF(trim(f.model), ''),
  f.rsta_expiry, f.insurance_expiry,
  NULLIF(trim(f.driver_phone), ''),
  NULLIF(trim(f.driver_name), ''),
  'submitted', 'hotel', f.property_id
FROM v2.fleet_vehicles f
WHERE length(v2.registry_code_key(f.plate)) > 0
  AND NOT EXISTS (
    SELECT 1 FROM v2.registry_profiles r
    WHERE r.kind = 'vehicle' AND r.status <> 'merged'
      AND v2.registry_code_key(r.plate) = v2.registry_code_key(f.plate)
  )
ORDER BY v2.registry_code_key(f.plate), f.active DESC;

UPDATE v2.fleet_vehicles f
SET registry_id = r.id
FROM v2.registry_profiles r
WHERE f.registry_id IS NULL
  AND r.kind = 'vehicle' AND r.status <> 'merged'
  AND v2.registry_code_key(r.plate) = v2.registry_code_key(f.plate)
  AND NOT EXISTS (SELECT 1 FROM v2.fleet_vehicles x WHERE x.property_id = f.property_id AND x.registry_id = r.id);

INSERT INTO v2.registry_events (profile_id, action, actor, actor_role, payload)
SELECT r.id, 'imported', 'migration:20261223010000', 'system', jsonb_build_object('source', r.source)
FROM v2.registry_profiles r
WHERE NOT EXISTS (SELECT 1 FROM v2.registry_events e WHERE e.profile_id = r.id AND e.action = 'imported');

COMMIT;
