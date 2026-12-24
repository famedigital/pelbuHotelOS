# M03 — Design

**Status:** PRODUCTION 2026-11-14  
**Migration:** `v2/packages/db/migrations/0016_agency_guides.sql`

---

## 1. Table `v2.agency_guides`

| Column | Type | Null | Notes |
|--------|------|------|-------|
| id | uuid PK | N | |
| agency_org_id | uuid FK → agency_orgs | N | CASCADE |
| full_name | text | N | |
| license_no | text | Y | TCB / license hint |
| languages | text[] | N | default `{}` |
| phone | text | Y | |
| preferred | boolean | N | default false |
| status | text | N | `active` \| `inactive` |
| national_guide_id | uuid | Y | optional later FK |
| notes | text | Y | |
| created_at | timestamptz | N | |
| updated_at | timestamptz | N | |

Indexes:
```sql
CREATE INDEX agency_guides_org_status_idx ON v2.agency_guides (agency_org_id, status);
CREATE INDEX agency_guides_org_preferred_idx ON v2.agency_guides (agency_org_id, preferred DESC) WHERE status = 'active';
CREATE INDEX agency_guides_license_lower_idx ON v2.agency_guides (agency_org_id, lower(license_no)) WHERE license_no IS NOT NULL;
```

GRANT to `v2_app`.

## 2. Commands

| Command | Permission | Input |
|---------|------------|-------|
| `agency.guide.list` | `agency.guides.read` | `{ includeInactive?: boolean }` |
| `agency.guide.create` | `agency.guides.write` | name, phone?, languages[], licenseNo?, preferred?, idempotencyKey |
| `agency.guide.update` | `agency.guides.write` | id + patch |
| `agency.guide.setStatus` | `agency.guides.write` | id, status |

All assert `agencyOrgIdFromActor`. Create/update verify row `agency_org_id` matches claims.

## 3. Permissions (extend agent role)

```
agency.guides.read
agency.guides.write
```

Viewer role later: read only — M01 member roles not yet enforced beyond owner; M03: any agent portal role with matrix grants can write (owner/ops). Keep simple: agent matrix gets both.

## 4. UI

PartnerShell nav: **Resources → Guides** (`guides` nav id).  
Page: list + “Add guide” form (name required, phone, languages comma-separated, preferred checkbox).  
Empty state. Soft-deactivate via Inactive (not hard delete).

## 5. Tests

- `guide_sort_preferred_first` (domain pure sort helper)
- API command registration smoke via unit if feasible; else integration on droplet list empty

## 6. Non-goals

Assign to trips, PDF packs, marketplace jobs.
