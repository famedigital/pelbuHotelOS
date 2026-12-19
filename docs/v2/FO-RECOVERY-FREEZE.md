# FO recovery freeze (2026-11)

**Status:** Active until Phase 2 acceptance (create → edit → cancel → assign → CI → folio pay → tax invoice → CO on Coolify `desk-v2` + API).

## Ship path

- Host: DigitalOcean droplet + Coolify
- Product: `v2/` only — Vite desk (`hos-v2-desk`), Fastify API (`hos-v2-api`), Vite public web
- Archive: Innora Next (`v1/web`), root Wave `apps/*` — do not extend as desk

## In scope

- FO: Reservations, StayView, StayHub, Folio, fiscal invoice, night-audit date writer as needed for CO
- Legacy Display contrast (`high-contrast` default for FO)
- Phone layouts for those FO screens only

## Hard freeze (reject PRs)

- Travel Agent OS / partner deep work
- Guide / driver companions
- POS / KDS redesign
- Wave C–H deep UI
- Marketing homepage polish
- Next.js / Innora desk work

### Narrow exception (2026-12 — Puna Tshang Chu)

Authorized **liquor multi-UOM only**: bar pour packs (carton/bottle receive → pek/bottle sell on shared ml ledger), Stock `BarPackPanel`, POS pek/bottle tiles. Not a full Gokora embed, parties/khata, or POS chrome redesign beyond sell-size labels.

## Done-when

Lived click on droplet + `pnpm --dir v2 test` + FO Playwright evidence. IMPLEMENTATION.md checkboxes do not count.
