# M05 — Test evidence

**Status:** DONE 2026-11-14

## Unit

```
pnpm --dir v2/packages/domain exec node --import tsx --test src/agency/*.test.ts
→ 24 pass (includes expand/assert/format trip helpers)
```

## Droplet

- `OK 0019_agency_trips`
- health ok · commands=120 · six `agency.trip.*` registered
- Desk bundle contains `agency.trip.list` · HTTP 200
