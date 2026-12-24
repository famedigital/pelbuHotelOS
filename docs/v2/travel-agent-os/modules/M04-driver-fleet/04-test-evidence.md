# M04 — Test evidence

**Status:** DONE 2026-11-14

## Unit

```
pnpm --dir v2/packages/domain exec node --import tsx --test src/agency/*.test.ts
→ 19 pass (includes driver_sort_preferred_first, vehicle_sort_preferred_first)
```

## Droplet

- `OK 0018_agency_fleet`
- `/health` ok · modules=35 · commands=109
- Commands: `agency.driver.*` + `agency.vehicle.*` registered
- Desk bundle contains `agency.driver.list` · HTTP 200
