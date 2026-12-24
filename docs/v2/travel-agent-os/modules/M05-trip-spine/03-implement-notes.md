# M05 — Implement notes

**Status:** DONE 2026-11-14

## Shipped

- Migration `0019_agency_trips` (+ `agency_orgs.trip_seq`)
- Commands `agency.trip.list|get|create|update|setStatus|day.update`
- Permissions `agency.trips.read|write`
- Domain `expandTripCalendarDays` / `assertContiguousTripDays` / `formatTripCode`
- Partner UI Operate → Trips

## Atomic create

CTE: bump `trip_seq` → insert trip (`TRP-YYYY-####`) → insert days.
