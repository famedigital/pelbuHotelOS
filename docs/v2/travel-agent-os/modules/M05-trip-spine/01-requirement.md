# M05 — Trip spine (trip + days)

**Status:** PRODUCTION 2026-11-14  
**Layer:** L1–L3  
**Depends on:** M01 PRODUCTION  
**Blocks:** M06 stays · M07 staff · M08 budget · M09 docs · M10 shares

---

## 1. Purpose

Agency-owned **trip header + day itinerary** — the spine every later module hangs on. No hotel holds, staff, or money lines yet.

## 2. Actors

| Actor | Needs |
|-------|--------|
| Agency owner / ops | Create trips, edit day titles/narratives, set status |
| Agency viewer | Read-only list/detail |
| Hotel FO | Unchanged |

## 3. User stories

1. **Given** Soultrips, **when** ops opens Trips, **then** list (empty OK).  
2. **Given** create client “Wangchuk FIT” start 2026-12-01 · 3 days, **when** saved, **then** trip code assigned and 3 day rows (index 0..2) exist.  
3. **Given** a day, **when** ops edits title/narrative/dzongkhag, **then** persists scoped to trip.  
4. **Given** org A trip id, **when** org B gets it, **then** NOT_FOUND.  
5. **Given** cancelled trip, **when** default list, **then** hidden unless includeCancelled.

## 4. In scope

- `v2.agency_trips` + `v2.agency_trip_days` + `agency_orgs.trip_seq`  
- Commands: list|get|create|update|setStatus|day.update  
- Domain: expand calendar days + contiguous assert  
- UI: Partner Trips panel  
- Idempotency on create  

## 5. Out of scope

- Stays / holds (M06)  
- Guide/driver assign (M07)  
- Budget lines (M08)  
- PDF / share links (M09/M10)  

## 6. Acceptance

- [x] Migration + Drizzle  
- [x] Org-scoped get/list  
- [x] Create seeds days  
- [x] Partner UI list + create + day edit  
- [x] Domain tests green  
- [x] Droplet PRODUCTION  

## 7. Dependencies

M01 `agencyOrgId` claim.
