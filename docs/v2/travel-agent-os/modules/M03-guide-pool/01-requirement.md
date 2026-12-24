# M03 — Agency guide pool

**Status:** PRODUCTION 2026-11-14  
**Layer:** L1–L3  
**Depends on:** M01 PRODUCTION (agency_org_id)  
**Blocks:** M07 trip staff assign

---

## 1. Purpose

Agency-owned **guide roster** (not hotel `guides` visit masters): CRUD, preferred flag, languages, license hint, phone. Always visible under Travel Agent OS Resources.

## 2. Actors

| Actor | Needs |
|-------|--------|
| Agency owner / ops | Add/edit/deactivate guides |
| Agency viewer | Read-only list |
| Hotel FO | Unchanged — hotel guides table separate |
| Guide portal (M11) | Later consume assignments; not built here |

## 3. User stories

1. **Given** Soultrips org, **when** ops opens Resources → Guides, **then** they see agency guides (empty state OK).  
2. **Given** ops adds guide “Dorji” with phone + languages, **when** saved, **then** row persists scoped to org.  
3. **Given** guide marked preferred, **when** list loads, **then** preferred sort first.  
4. **Given** org A guide id, **when** org B lists guides, **then** A’s guide never appears.  
5. **Given** inactive guide, **when** list default filter active, **then** hidden unless “Show inactive”.

## 4. In scope

- Table `v2.agency_guides` + indexes + grants  
- Commands: `agency.guide.list|create|update|setStatus`  
- UI: `/partner` Resources → Guides (nav item)  
- Zod validation; idempotency on create  
- Unit: org scoping helper / sort preferred  

## 5. Out of scope

- Trip assignment (M07)  
- National guides scrape / GMS  
- Guide companion app (M11)  
- Hotel `v2.guides` mutation  

## 6. Entities

- `agency_guides` (org-owned)

## 7. Privacy

- Phone visible to agency members only  
- Never expose other orgs’ guides  

## 8. Acceptance

- [x] Migration + Drizzle  
- [x] Cross-org list returns empty/403 (org claim asserted in commands)  
- [x] Partner UI empty + create + list  
- [x] Domain/API tests green  
- [x] Droplet migrated  

## 9. Dependencies

M01 agency_orgs + members + portal auth with `agencyOrgId` claim.
