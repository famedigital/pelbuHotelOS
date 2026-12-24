# M01 — Test evidence

**Status:** DONE 2026-11-14 (unit + droplet seed; Playwright optional)

## Unit (local)

```
pnpm --dir v2/packages/domain exec node --import tsx --test src/agency/*.test.ts
→ 17 pass (margin, share tiers, claims, guides sort)

pnpm --dir v2/apps/api exec node --import tsx --test src/platform/desk-token.test.ts
→ 4 pass
```

## Droplet

- API `/health` ok  
- Seed rows: org + member + hotel link present  
- E2E Playwright `agency-m01-login-org.spec.ts` authored — run when FO runner free:
  `PLAYWRIGHT_CHANNEL=chrome pnpm --dir v2 --filter @hos-v2/desk exec playwright test e2e/agency-m01-login-org.spec.ts`
