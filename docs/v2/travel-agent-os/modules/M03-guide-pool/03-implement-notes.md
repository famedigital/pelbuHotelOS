# M03 — Implement notes

**Status:** DONE 2026-11-14

## Shipped

- Migration `0016_agency_guides` (table + indexes + GRANT)
- Commands `agency.guide.list|create|update|setStatus`
- Permissions `agency.guides.read|write` on agent matrix
- Domain `sortGuidesPreferredFirst`
- Partner UI: Resources → Guides (`PartnerGuidesPanel`)

## Droplet

- `OK 0016_agency_guides`
- API rebuilt: health modules=35 commands=101; all four `agency.guide.*` registered
- Desk 200
