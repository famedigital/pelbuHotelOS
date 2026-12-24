# M04 — Design

**Status:** PRODUCTION 2026-11-14  
**Migration:** `v2/packages/db/migrations/0018_agency_fleet.sql`

---

## 1. Table `v2.agency_drivers`

| Column | Type | Null | Notes |
|--------|------|------|-------|
| id | uuid PK | N | |
| agency_org_id | uuid FK → agency_orgs | N | CASCADE |
| full_name | text | N | |
| phone | text | Y | |
| license_no | text | Y | driving licence |
| preferred | boolean | N | default false |
| status | text | N | `active` \| `inactive` |
| notes | text | Y | |
| created_at / updated_at | timestamptz | N | |

Indexes: `(agency_org_id, status)`, preferred partial, license lower.

## 2. Table `v2.agency_vehicles`

| Column | Type | Null | Notes |
|--------|------|------|-------|
| id | uuid PK | N | |
| agency_org_id | uuid FK | N | CASCADE |
| plate | text | N | unique per org (lower) |
| vehicle_type | text | N | e.g. `suv`, `hiace`, `bus`, `car` |
| seats | int | N | default 7, ≥1 |
| default_driver_id | uuid FK → agency_drivers | Y | SET NULL |
| preferred | boolean | N | |
| status | text | N | active/inactive |
| rsta_expiry | date | Y | |
| insurance_expiry | date | Y | |
| notes | text | Y | |
| created_at / updated_at | timestamptz | N | |

UNIQUE `(agency_org_id, lower(plate))`.

GRANT both tables to `v2_app`.

## 3. Commands

| Command | Permission |
|---------|------------|
| `agency.driver.list\|create\|update\|setStatus` | `agency.fleet.read` / `agency.fleet.write` |
| `agency.vehicle.list\|create\|update\|setStatus` | same |

All assert `agencyOrgIdFromActor`. Vehicle create verifies optional driver belongs to same org.

## 4. Permissions

```
agency.fleet.read
agency.fleet.write
```

Agent matrix gets both.

## 5. UI

PartnerShell: rename Fleet nav label to **Fleet** (was “Guides & cars”).  
`PartnerFleetPanel`: two sections — Drivers / Vehicles — add forms + lists + deactivate.  
Wire `tab === "fleet"` away from MarketplaceDeskPanel.

## 6. Tests

- `driver_sort_preferred_first`  
- `vehicle_sort_preferred_first`  

## 7. Non-goals

Assign to trips, marketplace jobs, hotel dorm beds.
