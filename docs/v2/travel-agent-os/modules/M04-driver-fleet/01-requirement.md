# M04 — Agency driver + vehicle pool

**Status:** PRODUCTION 2026-11-14  
**Layer:** L1–L3  
**Depends on:** M01 PRODUCTION (agency_org_id)  
**Blocks:** M07 trip staff assign

---

## 1. Purpose

Agency-owned **driver roster** and **vehicle fleet** (not hotel `fleet_vehicles` / dorm beds): CRUD, preferred flag, plate uniqueness per org, soft deactivate. Resources → Fleet in Travel Agent OS.

## 2. Actors

| Actor | Needs |
|-------|--------|
| Agency owner / ops | Add/edit/deactivate drivers & vehicles |
| Agency viewer | Read-only list |
| Hotel FO | Unchanged — property `fleet_vehicles` separate |
| Driver portal (M11) | Later consume assignments; not built here |

## 3. User stories

1. **Given** Soultrips org, **when** ops opens Resources → Fleet, **then** they see drivers + vehicles (empty OK).  
2. **Given** ops adds driver “Tashi” with phone, **when** saved, **then** row persists scoped to org.  
3. **Given** ops adds vehicle plate `BP-1-A1234` seats 7, **when** saved, **then** unique per org.  
4. **Given** preferred driver/vehicle, **when** list loads, **then** preferred sort first.  
5. **Given** org A vehicle id, **when** org B lists, **then** A’s rows never appear.  
6. **Given** inactive driver, **when** default filter active, **then** hidden unless “Show inactive”.

## 4. In scope

- Tables `v2.agency_drivers`, `v2.agency_vehicles` + indexes + grants  
- Commands: `agency.driver.*` and `agency.vehicle.*` (list|create|update|setStatus)  
- UI: `/partner` Resources → Fleet (`PartnerFleetPanel`) — replaces marketplace placeholder on that tab  
- Zod + idempotency on create  
- Unit: preferred sort helpers  

## 5. Out of scope

- Trip assignment (M07)  
- RSTA scraping / insurance renewals automation  
- Driver companion app (M11)  
- Hotel `v2.fleet_vehicles` mutation  

## 6. Entities

- `agency_drivers` (org-owned)  
- `agency_vehicles` (org-owned; optional `default_driver_id`)

## 7. Privacy

- Phone visible to agency members only  
- Never expose other orgs’ fleet  

## 8. Acceptance

- [x] Migration + Drizzle  
- [x] Cross-org list empty / claim-gated  
- [x] Partner UI empty + create + list (drivers & vehicles)  
- [x] Domain tests green  
- [x] Droplet migrated  

## 9. Dependencies

M01 agency_orgs + portal auth with `agencyOrgId` claim.
