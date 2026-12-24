# M04 — Implement notes

**Status:** DONE 2026-11-14

## Shipped locally

- Migration `0018_agency_fleet` (drivers + vehicles)
- Commands `agency.driver.*` + `agency.vehicle.*`
- Permissions `agency.fleet.read|write`
- Domain `sortAgencyFleet` (2 unit tests)
- Partner UI `PartnerFleetPanel` on Resources → Fleet

## Unit

```
pnpm --dir v2/packages/domain exec node --import tsx --test src/agency/*.test.ts
→ 19 pass
```
