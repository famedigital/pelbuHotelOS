# Hotel OS v2 — UI/UX Design System v2.2 ("Legacy Display")

> **Audience:** Cursor + GLM implementers building under top-level `v2/`.
> **Scope:** `v2/packages/ui`, `v2/apps/desk`, `v2/apps/web`. Does **not** restyle Innora `web/`.
> **Status:** Canonical for the clean `v2/` product. Root Wave `apps/*` Alpine tokens are non-canonical.
> Companion: [UX-GUARDRAILS.md](./UX-GUARDRAILS.md) · [MODULES.md](./MODULES.md)

Superseded for history only:
[`3D-GLASSMORPHISM-DESIGN-SYSTEM.md`](../architecture/3D-GLASSMORPHISM-DESIGN-SYSTEM.md) ·
prior "Alpine Glass" / Glacier Blue notes.

---

## 0. Legacy Display (v2.2 visual direction)

Tuned for **5–9-year-old hotel and tour-agent monitors** where cool blues wash out. Warm brass CTAs, ivory/espresso surfaces, opaque data cells, low blur.

Source of truth: `v2/packages/ui/src/tokens.css`. Desk switcher: Day / HC / Night (`data-theme`).

| Theme (`data-theme`) | Role | Canvas / ink | Primary CTA |
|---|---|---|---|
| `high-contrast` (**FO default**) | Worst old TN/IPS | White `#FFFFFF` / near-black `#0A0A0A` | Amber `#C2410C`; **zero blur** |
| `brass-day` (alias `light`) | Daytime FO (optional) | Ivory `#F7F4EE` / espresso `#1A1410` | Brass `#B45309` / mid `#D97706` |
| `midnight-brass` (alias `midnight`) | Night desk | Espresso `#0E0D0C` / ivory ink | Brass `#E8C47A` (no washed lapis) |

| Token family | Notes |
|---|---|
| `--hos-primary*` | Brand CTA — brass/amber only; **never reintroduce electric blue** |
| `--hos-brass` / gold | Aligns with primary in this pack; VIP badges stay metal |
| Status | Emerald clean, Ruby dirty/unpaid, Teal groups/inspected — status only |
| Blur | ≤8px Day/Night; `0` in High Contrast; data grids always opaque |
| Washes | Use `color-mix(in srgb, var(--hos-primary) …)` — no hard-coded `rgba(37,99,235,…)` |

White/paper on brass `#B45309` meets AA for primary buttons.

**Styling engine for `v2/`:** Tailwind CSS v4 with design tokens as CSS variables (`@theme`), plus Radix/shadcn-style locals. Root Wave desk (no Tailwind) is frozen reference — do not extend it.

---

## 1. Principles (priority order)

1. **Legibility beats atmosphere.** Numbers, room numbers, guest names, money — readable at 1 m under glare on old LCDs.
2. **Glass is chrome; data is ceramic.** Shell/header/drawers/docks = light glass (or solid in HC). Table cells, rack cells, folio lines, inputs, keypads = **opaque**.
3. **Motion explains state**, never decorates. Springs for interaction; fixed duration only for opacity/color.
4. **Instant feedback, honest settlement.** Press < 16 ms. **Money never optimistic** — pending until API ack.
5. **One primary accent.** Brass/amber is the CTA. Status colours for status only — do not use blue as brand.
6. **Thin-page ban.** No mock rows; empty states have one primary action ([UX-GUARDRAILS](./UX-GUARDRAILS.md)).

---

## 2. Spatial depth

```
L3  FLOAT     palette, toasts, popovers     blur 28 · α .86
L2  SHEET     StayHub, Fast Book, PIN       blur 20 · α .82
L1  PANEL     header, rail, KPI cards       blur 12 · α .72
L0  CANVAS    warm ivory / espresso mesh    no blur
DATA          cells / rows / folio / inputs OPAQUE — no backdrop-filter
```

- Max **3** backdrop-filtered layers stacked.
- Never blur repeated rows/cells.
- `transform: translateZ(0)` on glass for GPU compositing.
- Respect `prefers-reduced-motion` and `prefers-reduced-transparency` (solid fallbacks).
- **L0 still water** (`StillWaterSurface`, opt-in via `GlassShell stillWater`): **Off by default on desk** (60fps FO). When enabled: transparent when calm, local directional wake, lazy WebGL, ≤30fps, half-res, auto-disable on frame budget. Fine pointer only; never on racks/tables/POS/KDS.

---

## 3. Analytics cards

KPI tiles: odometer number, mini sparkline, delta chip (▲ 12% vs last week), soft brass/teal area charts (ECharts or visx wrapper in `v2/packages/ui/charts`). Hover tooltip on glass.

---

## 4. Motion

- Hover lift (−2 px) + primary glow
- Card stagger on load (30 ms)
- Shared-element list → StayHub drawer
- Spring physics; interruptible
- L0 still-water mesh wake (see spatial depth note above)

---

## 5. Breakpoints (per module)

| Surface | Phone 390 | Tablet 768 | Desk 1280+ |
|---|---|---|---|
| FO Desk / Reservations | agenda cards + bottom-sheet StayHub | split list + sheet | full + 420px StayHub |
| StayView | 7-day agenda | 7-day rack | full rack |
| POS | — | tablet-first | tablet |
| KDS | — | wall dark | wall dark, no glass |
| HK / Laundry / Staff | mobile-first | ok | ok |
| Owner | phone-first | ok | ok |

---

## 6. Component kit (Phase 2+)

Must exist in `v2/packages/ui` before Wave modules ship UI:

- Data table (search, filters, saved views, group-by, multi-select, export)
- Command bar (`cmdk`)
- Drawer / bottom sheet (`vaul`)
- Undo toast (`sonner`) — non-money only
- Confirm card + manager-PIN popover — money
- PIN pad, TactileButton, Odometer (COPY from Wave UI shells)

---

## 7. Accessibility

- WCAG 2.1 AA (≥ 4.5:1) on all text on glass
- i18next EN + Dzongkha
- No purple as brand (groups = Teal)
