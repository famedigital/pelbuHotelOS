# M03 — Test evidence

**Status:** DONE 2026-11-14

## Unit

```
pnpm --dir v2/packages/domain exec node --import tsx --test src/agency/*.test.ts
→ 17 pass (includes guide_sort_preferred_first)
```

## Droplet

- Migration `0016_agency_guides` applied; `\d v2.agency_guides` matches design
- `/health` ok · commands include `agency.guide.list|create|update|setStatus`
- Desk nginx bundle `PartnerPortalPage-*.js` contains `agency.guide.list`
- Desk HTTP 200
