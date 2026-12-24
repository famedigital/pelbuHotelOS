# T-trips-studio — PRODUCTION

**Status:** PRODUCTION (2026-11-14)

## Shipped

- Migration `v2/packages/db/migrations/0021_agency_trips_studio.sql` — catalog hotels, templates, dual-source stays, day builder columns.
- Domain: `agency/catalog/*` (solo-road template, stay-source validation, hotel/activity seeds), expanded `docs.ts` packs (guest / voucher / ops / field / receipt).
- API: `agency-catalog.ts`, `agency.trip.createFromTemplate` / `applyTemplate`, dual-source `stay.create`, pack-aware `doc.generateItinerary`, `voucher.generate`, share open returns `guestHtml`.
- Desk: Partner Trips studio (wizard + timeline + stays by dzongkhag + ops modes), TripShare HTML viewer.
- Tests: domain catalog + docs; e2e `agency-trips-studio.spec.ts`.

## Evidence

- `pnpm --dir v2/packages/domain test` — **91 pass** (includes catalog + docs packs).
- Droplet: migration `0021_agency_trips_studio` applied; API health commands include `agency.trip.createFromTemplate`, `agency.catalog.*`, `agency.trip.voucher.generate`; desk **200**.
- Playwright live: `PLAYWRIGHT_BASE_URL=https://desk.innorahotel.com` → `agency-trips-studio.spec.ts` **1 passed** (Soultrips agent → template → timeline).

## Notes

- Off-network catalog stays use `hold_status=external`; `placeHold` rejected with `NO_LIVE_INVENTORY`.
- W4 live Innora hold proof remains separate HOLD.
