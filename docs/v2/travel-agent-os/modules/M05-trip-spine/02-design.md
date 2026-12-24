# M05 — Design

**Status:** PRODUCTION 2026-11-14  
**Migration:** `v2/packages/db/migrations/0019_agency_trips.sql`

---

## 1. Schema

### `agency_orgs` additive

| Column | Type | Notes |
|--------|------|-------|
| trip_seq | int NOT NULL DEFAULT 0 | atomic code counter |

### `v2.agency_trips`

| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| agency_org_id | uuid FK CASCADE | |
| code | text | unique per org; `TRP-YYYY-####` |
| client_name | text | |
| pax_adults | int ≥0 | default 1 |
| pax_children | int ≥0 | default 0 |
| dietary_notes | text? | |
| arrival_flight | text? | |
| status | text | draft\|confirmed\|in_progress\|completed\|cancelled |
| start_date | date | first day |
| end_date | date | last day (≥ start) |
| client_gross_sell_chh | bigint? | nullable until M08 |
| sdf_total_chh | bigint? | nullable until M08 |
| version | int | default 1 |
| created_at / updated_at | timestamptz | |

UNIQUE `(agency_org_id, code)`. Index `(agency_org_id, status, start_date DESC)`.

### `v2.agency_trip_days`

| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| trip_id | uuid FK CASCADE | |
| day_index | int ≥0 | |
| date | date | |
| title | text | default `Day N` |
| narrative | text | default '' |
| overnight_dzongkhag | text? | |
| created_at / updated_at | timestamptz | |

UNIQUE `(trip_id, day_index)` · UNIQUE `(trip_id, date)`.

## 2. Code mint

```sql
UPDATE v2.agency_orgs SET trip_seq = trip_seq + 1
 WHERE id = $org FOR UPDATE -- via CTE
 RETURNING trip_seq
→ code = 'TRP-' || year || '-' || lpad(seq::text, 4, '0')
```

## 3. Commands

| Command | Perm |
|---------|------|
| `agency.trip.list` | trips.read |
| `agency.trip.get` | trips.read |
| `agency.trip.create` | trips.write + idempotencyKey |
| `agency.trip.update` | trips.write |
| `agency.trip.setStatus` | trips.write |
| `agency.trip.day.update` | trips.write |

Create input: clientName, paxAdults?, paxChildren?, startDate, dayCount (1–30), dietaryNotes?, arrivalFlight?, preferred status draft.

Create atomically inserts trip + day rows from `expandTripCalendarDays`.

## 4. Domain

`expandTripCalendarDays(startDate, dayCount)` → `{ dayIndex, date }[]`  
`assertContiguousTripDays(days)` throws if gaps.

## 5. UI

Nav **Trips** under Operate. `PartnerTripsPanel`: list, create form, select trip → day list editable.

## 6. Non-goals

Stays, staff, budget, PDF.
