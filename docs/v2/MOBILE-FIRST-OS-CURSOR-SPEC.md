# Hotel OS v2 (Innora) — Mobile-First & Tablet-Native Engineering Spec

> **Purpose:** Complete, execution-ready implementation blueprint for Cursor to transform **Innora / Hotel OS v2** (`v2/apps/desk` & `v2/packages/ui`) into a **100% mobile- and tablet-operable OS** where every operational workflow can be completed from a phone or tablet without layout breakage, viewport zoom, or soft-keyboard overlap.

---

## 1. Root-Cause Audit (Current State in Repo)

Inspection of `v2/apps/desk` and `v2/packages/ui` reveals the exact technical reasons why mobile/tablet usage currently degrades during typing and complex workflows:

| Gap | Current Location | Impact on Mobile / Tablet |
|---|---|---|
| **Missing keyboard viewport directive** | [`v2/apps/desk/index.html`](../../v2/apps/desk/index.html#L5) | Uses `<meta name="viewport" content="width=device-width, initial-scale=1.0" />` without `viewport-fit=cover` or `interactive-widget=resizes-content`. On Android Chrome/PWA, the soft keyboard overlays fixed bottom bars and clips modal footers. |
| **No `visualViewport` keyboard tracking** | Entire `v2/` codebase | Zero `window.visualViewport` listeners exist. On iOS Safari, `100dvh` and `88vh` modals do not shrink when the keyboard opens, pushing headers off-screen and hiding active inputs behind the keyboard. |
| **iOS Safari input auto-zoom (`< 16px`)** | [`FastBookModal.tsx`](../../v2/apps/desk/src/modules/FastBookModal.tsx), `tokens.css` | Inputs styled with `text-[14px]` / `text-xs` trigger iOS Safari automatic page zoom on focus, breaking the screen aspect ratio and requiring horizontal pan. |
| **Bottom dock collision during typing** | [`MobileNav.tsx`](../../v2/apps/desk/src/shell/MobileNav.tsx), [`PartnerShell.tsx`](../../v2/apps/desk/src/modules/partner/PartnerShell.tsx) | Fixed `bottom-0` navigation bars stay visible when the keyboard opens, eating vertical space or floating awkwardly above the keyboard. |
| **Partial mobile coverage** | [`v2/apps/desk/src/modules/mobile/`](../../v2/apps/desk/src/modules/mobile/) | Only 7 modules (`Desk`, `Housekeeping`, `KDS`, `POS`, `Rates`, `StayView`) have mobile/tablet views. 20+ modules (`Reservations`, `Groups`, `Guests`, `Agents`, `Finance`, `NightAudit`, `Reports`, `Laundry`, `Purchases`, `Stock`, `HR`, `Owner`, `PartnerTrips`, `Telegram`) still render desktop tables or dense multi-column forms on phones. |

---

## 2. Core Engine: Keyboard, Safe-Area & Ratio Preservation

**Goal:** Whenever any user taps an `<input>`, `<textarea>`, or `<select>` on iOS or Android, the screen must **never zoom**, **never clip the focused field**, **hide non-essential bottom docks**, and **keep the primary Submit/Save action visible directly above the keyboard**.

### 2.1 Viewport Meta Contract
Update [`v2/apps/desk/index.html`](../../v2/apps/desk/index.html#L5) (and `v2/apps/web/index.html`):
```html
<meta
  name="viewport"
  content="width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content"
/>
```
* `viewport-fit=cover`: Enables full edge-to-edge rendering with `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`.
* `interactive-widget=resizes-content`: Instructs Android Chromium / WebView to resize the layout viewport cleanly when the virtual keyboard opens.

### 2.2 Global `useVisualViewportKeyboard` Hook
Create `v2/packages/ui/src/hooks/useVisualViewportKeyboard.ts` and mount it once in `App.tsx` (root shell):

```typescript
// Behavior contract for Cursor to implement:
// 1. Listen to window.visualViewport "resize" and "scroll" events (fallback to window resize).
// 2. Compute:
//    const vvh = vv.height;
//    const kbHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
//    const isKeyboardOpen = kbHeight > 120; // ignore minor browser chrome bar shifts
// 3. Set CSS custom properties on document.documentElement.style:
//    --hos-vvh: `${vvh}px`
//    --hos-kb-height: `${kbHeight}px`
//    document.documentElement.dataset.keyboardOpen = isKeyboardOpen ? "true" : "false"
// 4. Listen to "focusin" on document:
//    If target matches input | textarea | select (excluding checkbox/radio/date):
//    After 140ms (allowing OS keyboard animation to settle), call:
//    target.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
```

### 2.3 CSS Ratio & Anti-Zoom Rules (`v2/packages/ui/src/tokens.css`)
Add the following invariants to `tokens.css`:
```css
:root {
  --hos-vvh: 100dvh;
  --hos-kb-height: 0px;
}

/* Prevent iOS Safari from auto-zooming and breaking screen ratio on input tap */
@media (pointer: coarse) {
  input:not([type="checkbox"]):not([type="radio"]),
  select,
  textarea {
    font-size: max(16px, 1rem) !important;
  }
}

/* Hide bottom navigation docks while typing so keyboard + form have full screen */
html[data-keyboard-open="true"] .hos-mobile-dock {
  display: none !important;
}

/* Keyboard-aware modal/sheet max-height */
.hos-sheet-keyboard-safe {
  max-height: calc(var(--hos-vvh, 100dvh) - env(safe-area-inset-top, 0px) - 12px);
  display: flex;
  flex-direction: column;
}
```
* Apply `.hos-mobile-dock` class to the bottom navigation bars in `MobileNav.tsx` and `PartnerShell.tsx`.
* Apply `.hos-sheet-keyboard-safe` to `StaySheet.tsx`, `FastBookModal.tsx`, `StayHubDrawer.tsx`, `InvoiceModal.tsx`, and `RatesMobileView.tsx` bottom sheets (replacing fixed `88vh` / `100dvh`).

---

## 3. Modern UI & UX Technologies for Mobile-First Hospitality

To ensure **all work can be done from mobile and tablet** faster than desktop, adopt these 7 modern web platform & UI patterns:

### 3.1 CSS Container Queries (`@container`) Instead of Page-Only Breakpoints
* **Problem:** Using global `md:` / `lg:` media queries forces duplicating components between mobile and tablet split-panes.
* **Solution:** Wrap domain cards (`ReservationCard`, `TripCard`, `FolioSummaryCard`, `AgentDossierCard`) in `@container` wrappers (`container-type: inline-size`). A component automatically renders as a compact 1-row card inside a 340px tablet master-detail sidebar and expands to a multi-column card when given 600px+.

### 3.2 Tactile Vaul Snap-Point Sheets (`vaul` already installed)
* **Pattern:** Replace centered desktop modals on `< 1024px` with **Vaul bottom sheets** supporting 3 detents (`snapPoints={[0.4, 0.72, 0.96]}`):
  * `40%`: Quick peek (room status toggle, quick payment confirmation).
  * `72%`: Standard work (edit guest, post POS/laundry charge).
  * `96%`: Full-screen form (`FastBookModal`, `TripCreateWizard`, `AgentPrintPackOverlay`).
* **Keyboard rule:** When `data-keyboard-open="true"`, automatically snap to `0.96` or clamp to `--hos-vvh` with a sticky footer `Submit` bar docked right above the keyboard.

### 3.3 Zero-Typing Input Controls (Keypad, Steppers & Chips)
Staff on phones should rarely need a full QWERTY keyboard for numbers or common actions:
* **In-App Numeric Keypad / Quick Chips:** For cash settlement, folio payments, room counts, and laundry quantities, render an inline **tactile keypad** + quick preset chips (`Exact`, `Nu. 500`, `Nu. 1,000`, `Nu. 5,000`, `+1 / -1` steppers). Set `inputMode="decimal"` / `inputMode="numeric"` on manual amount fields.
* **Voice-to-Note / Dictation Ready:** Ensure notes fields (`specialInstructions`, `housekeepingNotes`) use standard native `<textarea>` with clear labels so iOS/Android OS keyboard microphone dictation works natively.

### 3.4 Swipe-to-Act Lists & Long-Press Context Menus
* **Arrivals / Departures / Housekeeping Cards:**
  * **Swipe Right (Emerald):** Primary forward action (`Check In`, `Mark Clean`, `Approve`).
  * **Swipe Left (Brass/Sapphire):** Secondary action (`Assign Room`, `Call Guest`, `View Folio`).
  * Always keep a visible 44×44px `⋯` action button on the card as an accessible non-swipe alternative.

### 3.5 Tablet Master-Detail Split View (`768px – 1199px`)
* Create a reusable `<TabletMasterDetail>` layout component in `@hos-v2/ui`:
  * **Tablet Landscape (`>= 960px`):** `380px` scrollable master list on the left + live detail panel (`StayHub`, `Agent Dossier`, `Trip Timeline`, `Folio`) on the right—zero back-and-forth route transitions.
  * **Phone (`< 768px`) / Narrow Portrait:** Full-width master list; tapping an item pushes the detail into a full-height sheet or nested view with a sticky top-left `← Back` bar.

### 3.6 Native Hardware Web APIs (Zero Native Wrapper Required)
1. **1-Tap Camera Capture (`<input type="file" accept="image/*" capture="environment">`) + Canvas Compression:**
   * Build `compressImageForUpload(file, { maxWidth: 1600, quality: 0.78 })` in `v2/apps/desk/src/lib/image-compress.ts`.
   * Wire to: Passport/CID scan in `StayHubDrawer` & `Hermes`, Bank Deposit Slip upload in `PartnerMoneyPanel`, and Purchase Receipt upload in `PurchasesPage`.
2. **Web Share API (`navigator.share`):**
   * On `TripSharePage`, `RateSheetShareModal`, and `InvoiceModal`, add a `Share` button that triggers the native iOS/Android share sheet directly to WhatsApp/Telegram (with clipboard fallback on desktop).
3. **Web Vibration Micro-Haptics (`navigator.vibrate(10)`):**
   * Wrap in `triggerHaptic("light" | "success" | "warning")` (safe no-op if unsupported) for PIN pad taps, POS item additions, HK room clean toggles, and Checkout completion.
4. **Screen Wake Lock API (`navigator.wakeLock.request("screen")`):**
   * Enable automatically on **KDS (`/kds`)**, **POS (`/pos`)**, and **Driver Hub (`/driver`)** so wall-mounted kitchen tablets and vehicle phones never dim or lock mid-service.
5. **View Transitions API (`document.startViewTransition`):**
   * Enhance route and card-to-sheet transitions (respecting `prefers-reduced-motion`).

---

## 4. Phased Cursor Implementation Plan

Execute in strict bottom-up order. Do not skip verification gates between phases.

### Phase 1: Viewport, Keyboard & Shell Foundation
* **Files:**
  * `v2/apps/desk/index.html` (viewport meta + `interactive-widget=resizes-content`)
  * `v2/packages/ui/src/hooks/useVisualViewportKeyboard.ts` (new hook)
  * `v2/packages/ui/src/tokens.css` (16px coarse-pointer input lock, `.hos-mobile-dock`, `.hos-sheet-keyboard-safe`)
  * `v2/packages/ui/src/components/StaySheet.tsx` (keyboard-safe height + sticky footer)
  * `v2/packages/ui/src/components/TabletMasterDetail.tsx` (new responsive split-pane component)
  * `v2/apps/desk/src/shell/App.tsx` (mount `useVisualViewportKeyboard`)
  * `v2/apps/desk/src/shell/MobileNav.tsx` & `v2/apps/desk/src/modules/partner/PartnerShell.tsx` (apply `.hos-mobile-dock`, ensure 48px touch targets)
  * `v2/apps/desk/src/modules/FastBookModal.tsx` & `v2/apps/desk/src/modules/StayHubDrawer.tsx` (apply `.hos-sheet-keyboard-safe`, `inputMode`, 16px inputs)

### Phase 2: Front Office & Finance Mobile Parity
Convert remaining desktop-only tables into `<ResponsiveDataList>` + `<TabletMasterDetail>` + swipeable cards:
* [`ReservationsPage.tsx`](../../v2/apps/desk/src/modules/ReservationsPage.tsx) — Card stack on phone with filter chips + inline `StayHub` sheet; 2-pane split on tablet.
* [`GroupsPage.tsx`](../../v2/apps/desk/src/modules/GroupsPage.tsx) — Collapsible group blocks + 1-tap bulk check-in button in thumb zone.
* [`GuestsPage.tsx`](../../v2/apps/desk/src/modules/GuestsPage.tsx) & [`AgentsPage.tsx`](../../v2/apps/desk/src/modules/AgentsPage.tsx) — Search-first mobile list + swipeable statement/call actions.
* [`FinancePage.tsx`](../../v2/apps/desk/src/modules/FinancePage.tsx) & [`NightAuditPage.tsx`](../../v2/apps/desk/src/modules/NightAuditPage.tsx) — Mobile KPI strip + step-by-step night audit checklist cards (no wide horizontal tables).

### Phase 3: Back-of-House & Owner Mobile Parity
* [`LaundryPage.tsx`](../../v2/apps/desk/src/modules/LaundryPage.tsx) — Thumb-friendly garment dropdown + `+/-` stepper rows + bottom sticky `Post to Folio` bar.
* [`PurchasesPage.tsx`](../../v2/apps/desk/src/modules/PurchasesPage.tsx) & [`StockPage.tsx`](../../v2/apps/desk/src/modules/StockPage.tsx) — Camera receipt capture + `+/-` stock count steppers.
* [`OwnerPage.tsx`](../../v2/apps/desk/src/modules/OwnerPage.tsx) — Horizontal snap-scroll KPI cards (`snap-x snap-mandatory`), plain-English P&L cards, 1-tap period switcher (`YTD` / `Season` / `Month`).
* `v2/apps/desk/src/modules/telegram/*` — Mobile-native inbox & pair wizard sheets; camera passport OCR trigger.

### Phase 4: Partner OS & Field Companions (`@hos-v2/desk`)
* [`PartnerTripsPanel.tsx`](../../v2/apps/desk/src/modules/partner/PartnerTripsPanel.tsx) & `PartnerTripOpsPanel.tsx` — Step-by-step mobile trip wizard inside `.hos-sheet-keyboard-safe`, native `Web Share` button for client/guide/driver links.
* [`GuideCompanionPage.tsx`](../../v2/apps/desk/src/modules/ecosystem/GuideCompanionPage.tsx) & [`DriverCompanionPage.tsx`](../../v2/apps/desk/src/modules/ecosystem/DriverCompanionPage.tsx) — Full offline-ready PWA polish, Wake Lock on active route, 1-tap `tel:` and WhatsApp triggers.

---

## 5. Mandatory Mobile & Tablet Playwright Verification Matrix

Create `v2/apps/desk/e2e/mobile-keyboard-ratio.spec.ts` covering these exact viewports before marking any phase complete:

| Device Profile | Viewport | Keyboard / Orientation Checks |
|---|---|---|
| **iPhone 14 / 15** | `390 × 844` | 1. No horizontal overflow (`document.documentElement.scrollWidth <= 390`).<br>2. All `<input>` elements compute `font-size >= 16px`.<br>3. Focusing input inside `FastBookModal` keeps Submit button visible and hides `.hos-mobile-dock`. |
| **Android Compact** | `360 × 800` | Simulate soft keyboard (`visualViewport` shrink to `360 × 460`) -> assert active input stays inside `[0, 460]` and modal does not overflow top/bottom. |
| **iPad Air Portrait** | `820 × 1180` | `<TabletMasterDetail>` renders clean single/rail layout with `>= 44px` touch targets. |
| **iPad Air Landscape** | `1180 × 820` | `<TabletMasterDetail>` renders 2-pane split (`Reservations` / `StayHub`) without overlapping text. |

### Verification Commands
```bash
pnpm --dir v2 -r run typecheck
pnpm --dir v2 --filter @hos-v2/desk run test:unit
PLAYWRIGHT_CHANNEL=chrome pnpm --dir v2 --filter @hos-v2/desk exec playwright test e2e/mobile-keyboard-ratio.spec.ts
```

---

## 6. Menu & Navigation Accessibility Audit (Mobile & Tablet)

Inspecting [`MobileNav.tsx`](../../v2/apps/desk/src/shell/MobileNav.tsx) and [`App.tsx`](../../v2/apps/desk/src/shell/App.tsx) uncovered 6 concrete menu blockers that Cursor must fix before module work:

1. **Missing `"print"` label in `MobileNav.tsx`:** `SIDEBAR_GROUPS` (`front_office`) includes `"print"`, but `TITLE` in `MobileNav.tsx` omits `"print"`, causing it to render raw lowercase `"print"`. Add `"print": "Print Studio"`.
2. **Hardcoded Bottom Dock (`DOCK`):** `MobileNav.tsx` always shows `Desk | StayView | Rooms | POS | More` even for Kitchen (`/kds`), Reservations (`/reservations`), Owner (`/owner`), or F&B (`/pos`) staff. **Fix:** Derive the 4 primary bottom-dock tabs from `deskRole` (matching `simpleRailItems` in `dept-sop.ts`), falling back to `Desk | StayView | Rooms | POS` for GM/Admin.
3. **Broken `PIN Gateway` button in `MobileNav.tsx`:** Currently calls `navigate("/")`, which redirects authenticated staff right back to their `homeRoute` without opening the PIN switch pad. **Fix:** Wire to `navigate("/pin")` or open a switch-staff PIN sheet directly.
4. **No Search/Filter inside Mobile `More` Drawer:** Scrolling 41 modules across 6 sections on a 6-inch phone is slow. **Fix:** Add a sticky 16px `"Find module..."` search input at the top of the `More` drawer (`Drawer.Content`) using `.hos-sheet-keyboard-safe` so typing filters all 41 modules live.
5. **Hardcoded `"KD"` Avatar in Mobile Header ([`App.tsx`](../../v2/apps/desk/src/shell/App.tsx#L1111)):** Mobile header displays static `"KD"` instead of the signed-in staff member's initials (`readDeskStaff()`).
6. **Tablet Portrait Sidebar (`768px – 1023px`):** Default `railCollapsed` to `true` when `useIsTablet()` is true, turning the left sidebar into a 64px icon rail so tablet portrait keeps `704px` of working canvas instead of `528px`.

---

## 7. Module-by-Module Mobile & Tablet Specification (All Modules)

Every module has unique operational workflows. Cursor must implement mobile/tablet parity **module by module** following each item's exact requirements below:

### A. Shell, Auth & Global Modals

| # | Module / Component | File Path | Unique Mobile & Tablet Requirements |
|---|---|---|---|
| **01** | **Unified Login** | `UnifiedLoginPage.tsx` | Full `100dvh` with `.hos-sheet-keyboard-safe`; `16px` email/password inputs (`autoComplete="email"`, `current-password`); `Show password` toggle >= 44px; Sign-in button pinned above keyboard while typing. |
| **02** | **PIN Gateway** | `PinGateway.tsx` | Large 64×64px circular tactile PIN buttons; trigger `triggerHaptic("light")` on digit tap; zero OS keyboard popup on PIN pad; compact 2-column staff grid on tablet. |
| **03** | **Fast Book Modal** | `FastBookModal.tsx` | On `< 1024px`, render as full-height Vaul sheet with `.hos-sheet-keyboard-safe`; `16px` inputs; `+/-` steppers for nights/rooms/adults; sticky bottom `Book` bar docked directly above soft keyboard. |
| **04** | **StayHub Drawer** | `StayHubDrawer.tsx` | Full-height mobile sheet (`96%`) with horizontal scrollable tab pills (`Overview · Rooms · Guests · Folio · Pay`); `inputMode="decimal"` + quick Nu. chips (`Exact`, `500`, `1000`) for payments; camera `capture="environment"` for guest passport/CID. |
| **05** | **Invoice & Group Invoice** | `InvoiceModal.tsx`, `GroupInvoiceModal.tsx` | Single-column fiscal preview on phone (no clipped 800px print box); sticky bottom bar with `Print`, `Download PDF`, and native `Web Share` (`navigator.share`). |
| **06** | **Action Dispatcher (`⌘J`)** | `ActionDispatcherModal.tsx` | Triggerable from mobile header search icon; `.hos-sheet-keyboard-safe` layout so suggestion chips remain visible above the keyboard. |

### B. Front Office Group (`SIDEBAR_GROUPS[1]`)

| # | Module | Route & File | Status | Unique Mobile & Tablet Requirements |
|---|---|---|---|---|
| **07** | **Desk (Today)** | `/desk` (`DeskMobileView.tsx`, `DeskTabletView.tsx`) | Existing | Add swipe-right gesture on Arrival cards for 1-tap Check-In; ensure search bar uses `16px` font and hides bottom dock while typing. |
| **08** | **Reservations** | `/reservations` (`ReservationsPage.tsx`) | **Needs Mobile/Tablet** | **Phone:** Replace desktop ledger table with `ResponsiveDataList` cards showing Guest, Dates, Agent badge, Balance due (Ruby if `> 0.50`), and 1-tap `Open StayHub`. **Tablet:** `<TabletMasterDetail>` with list on left, live `StayHub` summary on right. |
| **09** | **StayView** | `/stayview` (`StayViewMobileView.tsx`, `MobileRackCalendar.tsx`) | Existing | Enforce `touch-action: pan-x pan-y` on rack grid; long-press room cell opens Vaul action sheet (Assign, Move, Check-in) without accidental drag. |
| **10** | **Guests (CRM)** | `/guests` (`GuestsPage.tsx`) | **Needs Mobile/Tablet** | Search-first sticky header (`16px`); guest cards with 1-tap `tel:` call, WhatsApp link, stay count badge, and camera passport scan upload. |
| **11** | **Innora Bot (Telegram)** | `/telegram/*` (`TelegramLayout.tsx` + 8 subpages) | **Needs Mobile/Tablet** | Horizontal scrollable sub-route pills (`Overview · Chats · Docs · Bills · Alerts`); mobile-safe `PairWizard` Vaul sheet; camera upload on `Docs` tab for OCR testing. |
| **12** | **Night Audit** | `/night-audit` (`NightAuditPage.tsx`) | **Needs Mobile/Tablet** | Vertical step-by-step readiness checklist cards (unassigned rooms, open departures, unposted room charges); 1-tap deep link to fix each blocker; bottom sticky `Run Night Audit` button with PIN pad confirm. |
| **13** | **Print Studio** | `/print` (`PrintStudioPage.tsx`) | **Needs Mobile/Tablet** | Register in `MobileNav` `TITLE`; mobile card grid for print passes (Registration Card, Arrival Sheet, Tiger's Nest Manifest, Kitchen Brief); add native `Web Share` / PDF export. |

### C. Reservations & Commercial Group (`SIDEBAR_GROUPS[0]`)

| # | Module | Route & File | Status | Unique Mobile & Tablet Requirements |
|---|---|---|---|---|
| **14** | **Groups** | `/groups` (`GroupsPage.tsx`) | **Needs Mobile/Tablet** | Accordion cards per Tour Group showing pax count, rooming progress (`4/6 assigned`), and total balance; sticky thumb-zone `Bulk Check-In` and `Group Invoice` buttons. |
| **15** | **Rates** | `/rates` (`RatesMobileView.tsx`) | Existing | Replace `max-h-[88vh]` on line 841 edit drawer with `.hos-sheet-keyboard-safe`; use `inputMode="numeric"` for Nu. rate overrides. |
| **16** | **Agents** | `/agents` (`AgentsPage.tsx`) | **Needs Mobile/Tablet** | Booking-gated mobile cards showing Agent Name, Open Dues, and Unpaid Stays count; 1-tap `Print Statement` & `Web Share` SOA; tablet 2-pane split into Agent Dossier. |
| **17** | **Partner Portal** | `/partner` (`PartnerPortalPage.tsx`, `PartnerShell.tsx`) | Partial | Add `.hos-mobile-dock` to `PartnerShell` bottom bar; convert `PartnerMoneyPanel` city ledger table to mobile cards; make `PartnerTripsPanel` 5-step Trip Wizard `.hos-sheet-keyboard-safe` with `16px` inputs; add camera upload for Deposit Slips. |
| **18** | **Channel Manager** | `/channel` (`ChannelPage.tsx`) | **Needs Mobile/Tablet** | Mobile OTA property/room mapping cards; large `>= 44px` toggle switches for availability sync and inventory push. |

### D. Housekeeping Group (`SIDEBAR_GROUPS[2]`)

| # | Module | Route & File | Status | Unique Mobile & Tablet Requirements |
|---|---|---|---|---|
| **19** | **Housekeeping** | `/housekeeping` (`HousekeepingMobileView.tsx`) | Existing | Add swipe-right on room card to cycle `Dirty → Clean → Inspected` with `triggerHaptic("success")`; add camera capture (`capture="environment"`) for maintenance issue photos. |
| **20** | **Laundry** | `/laundry` (`LaundryPage.tsx`) | Partial | Keep bag dropdown intake; ensure garment `<select>` and custom price inputs are `16px`; make `+/-` qty steppers `44×44px`; dock `Post to Folio` summary bar at bottom (hidden when keyboard open). |
| **21** | **Floor Map** | `/floormap` (`FloorMapPage.tsx`) | **Needs Mobile/Tablet** | Touch pan/zoom container with floor selector pills (`G`, `1F`, `2F`, `3F`); tapping any room opens a compact `40%` Vaul inspector sheet with room status and guest name. |

### E. F&B & Inventory Group (`SIDEBAR_GROUPS[3]`)

| # | Module | Route & File | Status | Unique Mobile & Tablet Requirements |
|---|---|---|---|---|
| **22** | **POS** | `/pos` (`PosMobileView.tsx`, `PosTabletView.tsx`) | Existing | Activate `navigator.wakeLock` during active shift; replace free-text cash amount input with in-app tactile numeric keypad + quick Nu. chips; `.hos-sheet-keyboard-safe` on modifier/note dialogs. |
| **23** | **KDS (Kitchen)** | `/kds` (`KdsMobileView.tsx`) | Existing | Activate `navigator.wakeLock` so kitchen tablets never sleep; `48px` minimum `Bump / Ready` buttons; optional audio chime + haptic on new ticket arrival. |
| **24** | **Purchases** | `/purchases` (`PurchasesPage.tsx`) | **Needs Mobile/Tablet** | Mobile-first bill entry sheet with 1-tap Camera Receipt capture (`capture="environment"` + compression); `inputMode="decimal"` for Nu. amounts; card list of recent supplier bills. |
| **25** | **Stock / Inventory** | `/stock` (`StockPage.tsx`) | **Needs Mobile/Tablet** | Mobile stock-count cards with large `+/-` quantity steppers (no keyboard needed for routine counts); `16px` search bar at top. |

### F. Owner, Finance & HR Group (`SIDEBAR_GROUPS[4]`)

| # | Module | Route & File | Status | Unique Mobile & Tablet Requirements |
|---|---|---|---|---|
| **26** | **Owner Home** | `/owner` (`OwnerPage.tsx`) | **Needs Mobile/Tablet** | Horizontal snap-scroll KPI hero strip (`Rooms Filled`, `Money In`, `Money Out`, `Profit`); 1-tap `YTD / Season / Month` pills; vertical bar list for Expenses and Top Agents. |
| **27** | **Finance** | `/finance` (`FinancePage.tsx`) | **Needs Mobile/Tablet** | Scrollable tab pills (`P&L · Income · Expense · Ledger`); convert wide financial tables to stacked summary cards on phone; `.hos-sheet-keyboard-safe` on New Expense / Journal entry drawer. |
| **28** | **Bank Recon** | `/bank-recon` (`BankReconPage.tsx`) | **Needs Mobile/Tablet** | Swipe-to-match bank deposit cards against open agent/guest invoices; camera slip preview modal; large `Confirm Match` button. |
| **29** | **Reports** | `/reports` (`ReportsPage.tsx`) | **Needs Mobile/Tablet** | Mobile report selector dropdown/sheet; executive KPI summary cards above data tables; `Export CSV` + `Web Share` buttons in sticky footer. |
| **30** | **Compliance** | `/compliance` (`CompliancePage.tsx`) | **Needs Mobile/Tablet** | Mobile DRC / RBP Immigration Manifest readiness cards; 1-tap `Download / Share Manifest` button; flag missing passport/visa rows clearly. |
| **31** | **HR & Payroll** | `/hr` (`HrPage.tsx`) | **Needs Mobile/Tablet** | Mobile staff roster cards with `tel:` call button, department badge, and shift status; 1-tap swipe/button approval for salary advances & leave; `inputMode="numeric"` for amounts. |
| **32** | **Staff Portal** | `/staff-portal` (`StaffPortalPage.tsx`) | **Needs Mobile/Tablet** | Built mobile-first for staff phones: My Shift Schedule, My Service Charge / Tip Pool estimate, and Advance Request form (`.hos-sheet-keyboard-safe`). |

### G. More / Ecosystem / Admin Group (`SIDEBAR_GROUPS[5]`)

| # | Module | Route & File | Status | Unique Mobile & Tablet Requirements |
|---|---|---|---|---|
| **33** | **Registry** | `/registry` (`RegistryPage.tsx`) | **Needs Mobile/Tablet** | Tabbed mobile cards (`Vendors · Guides · Drivers`); 1-tap `tel:` call & `Web Share` contact; `16px` add/edit form inside Vaul sheet. |
| **34** | **Loyalty** | `/loyalty` (`LoyaltyPage.tsx`) | **Needs Mobile/Tablet** | Mobile member tier cards with points balance and `+/-` points adjustment sheet (`inputMode="numeric"`). |
| **35** | **Guide Companion** | `/guide`, `/ecosystem/guide` (`GuideCompanionPage.tsx`) | Partial | PWA mobile-first layout; offline itinerary cache; `Wake Lock` during active tour day; 1-tap `Dispatch 05:30 Tiger's Nest Breakfast` and `tel:` Hotel Desk button. |
| **36** | **Driver Companion** | `/driver`, `/ecosystem/driver` (`DriverCompanionPage.tsx`) | Partial | PWA mobile-first layout; PBH Flight Radar status card; Dorm Bed B-02 confirmation badge; `Wake Lock` + 1-tap `Arriving at Hotel` alert. |
| **37** | **Utilities** | `/utilities` (`UtilitiesPage.tsx`) | **Needs Mobile/Tablet** | Mobile meter-reading cards (Electricity, Water, Diesel/Gas) with `inputMode="decimal"` numeric input + camera meter-photo proof. |
| **38** | **AMC (Maintenance)** | `/amc` (`AmcPage.tsx`) | **Needs Mobile/Tablet** | Mobile contract cards with expiry countdown badges and 1-tap vendor `tel:` call. |
| **39** | **Services** | `/services` (`ServicesPage.tsx`) | **Needs Mobile/Tablet** | Mobile service-catalog grid (Spa, Cab, Extra Bed) with 1-tap `Post to Guest Room` Vaul sheet. |
| **40** | **Events** | `/events` (`EventsPage.tsx`) | **Needs Mobile/Tablet** | Mobile event/banquet cards showing hall, pax stepper, and meal plan; `.hos-sheet-keyboard-safe` event editor. |
| **41** | **Website / CMS / Marketing** | `/website`, `/cms`, `/marketing` | **Needs Mobile/Tablet** | Stacked mobile form editors (`16px` inputs) + client-side compressed image upload + `Web Share` for Social Clips. |
| **42** | **Innora AI** | `/innora-ai` (`InnoraAiPage.tsx`) | **Needs Mobile/Tablet** | Chat-app layout inside `.hos-sheet-keyboard-safe` so the message input stays docked directly above the soft keyboard while reading replies. |
| **43** | **Settings** | `/settings` (`SettingsPage.tsx`) | **Needs Mobile/Tablet** | iOS-style grouped inset sections (`ios-inset-group`); `16px` inputs for hotel tax/SC rates and business date; sticky `Save Settings` bar above keyboard. |
| **44** | **SuperAdmin** | `/superadmin` (`SuperAdminPage.tsx`) | **Needs Mobile/Tablet** | Mobile tenant status cards + 1-tap copy HOS bypass token button (using Clipboard API + toast). |
| **45** | **Public Share & Gateway** | `/portals`, `/rates/share/:token`, `/trip-share/:token` | Partial | 100% mobile-responsive read/share layouts with native `Web Share` CTA and zero horizontal overflow at `360px`. |
