-- 0034_spatial_property_twin.sql
-- Additive schema for the 3D Spatial Property Twin (geo bearing, views, adjacency, wayfinding, LiDAR URL).

CREATE TABLE IF NOT EXISTS v2.property_spatial_config (
  property_id uuid PRIMARY KEY,
  lat double precision,
  lng double precision,
  bearing_deg real NOT NULL DEFAULT 0,
  model_url text,
  model_kind text NOT NULL DEFAULT 'parametric',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.room_spatial (
  room_id uuid PRIMARY KEY,
  property_id uuid NOT NULL,
  floor integer NOT NULL DEFAULT 0,
  wing text NOT NULL DEFAULT 'main',
  pos_x real NOT NULL DEFAULT 0,
  pos_y real NOT NULL DEFAULT 0,
  width real NOT NULL DEFAULT 4,
  depth real NOT NULL DEFAULT 5,
  facing_deg real,
  view_type text NOT NULL DEFAULT 'standard',
  view_score smallint NOT NULL DEFAULT 2,
  connecting_room_id uuid,
  noise_zone text NOT NULL DEFAULT 'quiet',
  wayfinding_hint text NOT NULL DEFAULT '',
  panorama_url text,
  view_photo_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_room_spatial_property_floor
  ON v2.room_spatial (property_id, floor);
