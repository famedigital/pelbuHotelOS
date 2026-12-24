# Hotel OS Bhutan — Cursor Handoff (Dec 2026)

Updated: `2026-12-22`
Live Desk: `https://desk-v2.165.22.211.20.sslip.io/`
Live Public Web: `https://innorahotel.com/`
Droplet SSH alias: `do-droplet` (`165.22.211.20`), app dir `/opt/hos-v2`, deploy script `bash droplet-deploy-v2-stack.sh`.

> Remember `AGENTS.md`: `v2/` is live on DigitalOcean (`hos-v2-desk` / `hos-v2-api` / `hos-v2-web`). Do not treat `v1/web/` as production. Never commit `.env*` or `backups/`.

---

## 1. Built, Deployed & Verified Live

### A. Multi-Hotel Owner Provisioning
- Existing `Hotel Puna Tshang Chu` (`punatshangchu@innora.com`, 16 rooms) left untouched.
- Created org **`Budda Hotels Group`** (`e5000000-0000-4000-8000-000000000001`), login **`budda@innorahotel.com`** / `12345678`, Desk PIN `1111` (`Budda (Owner)`), and 3 empty (`roomCount: 0`) properties:
  1. `punatshangchu-cottage` — Punatshangchu Cottage, Punakha
  2. `hotel-lobesa` — Hotel Lobesa, Punakha
  3. `hotel-gomju` — Hotel Gomju, Paro

### B. Master Catalogs & 8-Step Hotel Setup Wizard
- `v2/packages/domain/src/catalog/`:
  - `bhutan-food-menu.ts` (72 food items)
  - `bhutan-liquor-catalog.ts` (57 liquor SKUs w/ Bhutan Duty Free `bottleMl`, `bottlesPerCarton`, `pegMl`)
  - `bhutan-travel-agents.ts` (`BHUTAN_TRAVEL_AGENTS_CATALOG`, 75 real Bhutan & India agents)
- `v2/apps/desk/src/modules/OnboardingCatalogSteps.tsx` & `HotelOnboardingWizard.tsx`: 8-step wizard (Identity, Inventory incl. Single building vs Multiple cottages/blocks & floors per cottage, Fiscal, Food Menu, Bar & Drinks, Travel Agents, Desk, Launch).
- `supabase/migrations/20261222174500_v2_agents_contact_fields.sql` (applied live): `phone`, `email`, `website` on `v2.agents`.
- `v2/apps/api/src/modules/onboarding-commission.ts`: `POST /v1/onboarding/commission` (supports cottage/block room numbering like `C1-101`).
- Fixed keyboard input hijacking in `PinGateway.tsx` + `onKeyDown` stopPropagation in `HotelOnboardingWizard.tsx`.

### C. Phases 1–4 Ops Suite & Owner Command Dashboard
- `supabase/migrations/20261222175000_hotel_ops_suite.sql` (applied live): `v2.ta_bulk_settlements`, `v2.ta_bulk_settlement_lines`, `v2.shift_handovers`, `v2.bar_bottle_audits`, `v2.disciplinary_logs`.
- `v2/apps/api/src/modules/hotel-ops-suite.ts` & `v2/apps/api/src/modules/owner-dashboard.ts` (registered in `v2/apps/api/src/index.ts`).
- `v2/apps/desk/src/modules/OwnerCommandPage.tsx` mounted at `/owner/command` (strictly isolated by `session.organizationId`).
- Verified live: `GET /v1/owner/overview` returns only `Budda Hotels Group`'s 3 hotels for `budda@innorahotel.com`.

### D. Reservation & FO Upgrades #1 and #2 (Live)
- **#1 Per-Property Meal-Plan Rates + Persistent `daily_plans`**
  - Migration `supabase/migrations/20261222181000_meal_plan_rates_and_daily_plans.sql` applied live (`cp_rate_per_pax=450`, `map_rate_per_pax=950`, `ap_rate_per_pax=1450`, `extra_bed_rate=1500` on `v2.properties`; `daily_plans jsonb` on `v2.booking_lines`).
  - API: `v2/apps/api/src/modules/meal-plan-rates.ts` (`GET/PUT /v1/properties/meal-plan-rates`, `PUT /v1/bookings/:bookingId/lines/:lineId/daily-plans`).
  - Desk: Fixed `API_BASE` + `sessionBearer` import in `v2/apps/desk/src/lib/front-office-store.ts`.
  - Synced previously untracked `wave-pos-checks.ts` and all modified/untracked `v2/apps/api/src` files to droplet.
  - Verified live: `/health` → `{"ok":true,"app":"hos-v2-api","db":true,"modules":36,"commands":190}` and `GET /v1/properties/meal-plan-rates` returns defaults.
- **#2 Group Quick-Entry & Bulk Room Assignment**
  - `v2/apps/desk/src/modules/GroupsPage.tsx`:
    - 75-agent autocomplete via `BHUTAN_TRAVEL_AGENTS_CATALOG` `<datalist>` (auto-fills phone/email).
    - Check-in/check-out dates, optional uniform nightly net rate override (Nu.), and dynamic per-room-type `− / +` steppers.
    - Auto-assigns free non-OOO rooms on create (`createBooking(..., { roomLines, uniformNightlyNet })`).
    - One-click `Auto-assign (N)` button for unassigned active group members.
  - Typechecked (`@hos-v2/desk` exit 0) and deployed live.

### E. Pelbu Suites Reconciliations & Standalone Bill (Local Files)
All in `c:\GitHub\Hotel OS Bhutan\`:
- `calendar-bookings-invoices-sep-dec-2026.xlsx` & `-with-notes.xlsx`
- `reconciliation-calendar-vs-billed-oct-dec-2026.xlsx` & `reconciliation-matched-unmatched-oct-dec-2026.xlsx`
- `bank-vs-bills-trace-oct-dec-2026.xlsx`
- `full-bank-and-bills-reconciliation-oct-dec-2026.xlsx` & `-v2.xlsx`
- `jdmc-tl-ceo-silverpine-sep-dec-2026.xlsx`
- `rajiv-sir-and-cash-bookings-sep-dec-2026.xlsx`
- `pelbu-bill-pema-thinley-20-dec-2026.html` (standalone manual bill, unlinked from DB, Nu. 11,500 incl. 15% tax)

---

## 2. What Is Left (Ready for Cursor to Finish)

### A. Finish #3 — `GroupInvoiceModal.tsx` (PARTIALLY EDITED LOCALLY)
File: `v2/apps/desk/src/modules/GroupInvoiceModal.tsx`
- **Already edited locally (NOT yet deployed):**
  - Added `scOverride`, `gstOverride`, `tdsEnabled` state + `isLocked` check (`taxInvoiceNo` already issued).
  - Added `adjustedTotals` calculation (`net`, `sc`, `bst`, `grossCharged`, `tds`, `netAfterTds`, `paid`, `balance`).
  - Added `SC` / `GST` / `2% TDS` toggle buttons + `Locked · INV` badge in the modal header toolbar.
  - Updated `payableWords` to use `adjustedTotals.balance`.
- **Still needed in `GroupInvoiceModal.tsx`:**
  1. Wire the `<tfoot>` rows (lines ~480–560) to render `adjustedTotals.sc`, `adjustedTotals.bst`, an optional `Less: 2% TDS` row when `tdsEnabled` is true, `adjustedTotals.netAfterTds` (Net payable), and `adjustedTotals.balance`.
  2. Update `rowSpan` on the Tax summary `<td>` if adding the TDS row.
  3. Run `pnpm.cmd --dir v2 --filter @hos-v2/desk exec tsc --noEmit`.

### B. Build #4 — Payment-Channel Tagging & Bulk TA Settlement UI
File: `v2/apps/desk/src/modules/AgentsPage.tsx`
- Backend is **already live** in `v2/apps/api/src/modules/hotel-ops-suite.ts`:
  - `GET /v1/ops/bulk-settlements`
  - `POST /v1/ops/bulk-settlement` (channels: `BNB | mBoB | mPay | ePay | HDFC | UPI | DK | Cash | Owner`, fields: `agentName`, `channel`, `referenceNo`, `grossAmount`, `tdsAmount`, `receivedDate`, `notes`, `allocations`)
- Wire a payment-channel `<select>`, `2% TDS` toggle/input (showing `Net Received`), submit to `POST /v1/ops/bulk-settlement` alongside existing local `allocateWireBatch` / `recordPayment`, and display recent settlements from `GET /v1/ops/bulk-settlements`.

### C. Build #5 — Tomorrow's Departures & Guide-Sign Print Pack
File: `v2/apps/desk/src/modules/ReservationsPage.tsx`
- Add a `Print Pack` button in header actions using existing `printHtmlDocument` + `escapePrintHtml`.
- Render printable A4 pack with:
  1. Tomorrow's Departures (Room #, Guest/Group, Agency, Dates, Meal Plan, Balance Due)
  2. Tomorrow's Arrivals (Room #, Guest/Group, Agency, Nights, Meal Plan, Notes)
  3. Guide-Sign Sheet (signature lines for Tour Guide, Driver, Duty Manager)

### D. Deploy #3–#5 to Droplet
```powershell
tar -czf v2-345.tgz -C "c:\GitHub\Hotel OS Bhutan\v2" "apps/desk/src/modules/GroupInvoiceModal.tsx" "apps/desk/src/modules/AgentsPage.tsx" "apps/desk/src/modules/ReservationsPage.tsx"
scp v2-345.tgz do-droplet:/tmp/v2-345.tgz
ssh do-droplet "tar -xzf /tmp/v2-345.tgz -C /opt/hos-v2 && rm -f /tmp/v2-345.tgz && cd /opt/hos-v2 && bash droplet-deploy-v2-stack.sh"
```

### E. Pelbu Suites Data Cleanup Items (Bookkeeping, Not Code)
- 2 suspected Nov double-bills (`Heritage Xplorer` Ingrid Vidmar 21,333.33; `JDMC` Fanjing Kong 10,381)
- 3 Oct date typos, 2 zero-amount bills
- Unbilled Dec 15–31 stays, Sep 2026 outside Q4 statement
- 2 duplicate salary remarks (`renuka nov` 12,690×2; `choki` 2,000×2)

### F. Untracked Files Note
Several `v2/apps/api/src/modules/*.ts` files (incl. `wave-pos-checks.ts`, `meal-plan-rates.ts`, `hotel-ops-suite.ts`, `owner-dashboard.ts`, `onboarding-commission.ts`) and `v2/packages/domain/src/catalog/*` are live on the droplet but still untracked in git — commit them when ready.
