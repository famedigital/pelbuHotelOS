# Travel Agent OS — module catalog

Last updated: 2026-11-14

Status legend: `NOT_STARTED` · `R` · `R+D` · `IMPLEMENTING` · `TEST` · `PRODUCTION` · `BLOCKED`

| ID | Module | Layer | Depends | Status | Pack |
|----|--------|-------|---------|--------|------|
| M01 | Agency org, members, portal auth hardening | L0–L3 | — | **PRODUCTION** | [M01-agency-org](./modules/M01-agency-org/) |
| M02 | Share-tier projector + margin math | L0 | — | **PRODUCTION** | [M02-share-projector](./modules/M02-share-projector/) |
| M03 | Guide pool (agency-owned) | L1–L3 | M01 | **PRODUCTION** | [M03-guide-pool](./modules/M03-guide-pool/) |
| M04 | Driver + vehicle pool | L1–L3 | M01 | **PRODUCTION** | [M04-driver-fleet](./modules/M04-driver-fleet/) |
| M05 | Trip spine (trip + days) | L1–L3 | M01 | **PRODUCTION** | [M05-trip-spine](./modules/M05-trip-spine/) |
| M06 | Trip stays → Innora hold | L2–L3 | M05, M01 | **PRODUCTION** | [M06-m12-batch](./modules/M06-m12-batch/) |
| M07 | Trip staff assign | L2–L3 | M05, M03, M04 | **PRODUCTION** | [M06-m12-batch](./modules/M06-m12-batch/) |
| M08 | Budget & profit margin | L1–L3 | M05, M02 | **PRODUCTION** | [M06-m12-batch](./modules/M06-m12-batch/) |
| M09 | Doc vault + PDF generators | L1–L3 | M05 | **PRODUCTION** | [M06-m12-batch](./modules/M06-m12-batch/) |
| M10 | Share links issue/revoke/open | L1–L3 | M02, M05 | **PRODUCTION** | [M06-m12-batch](./modules/M06-m12-batch/) |
| M11 | Guide + Driver companions | L3 | M07, M10 | **PRODUCTION** | [M06-m12-batch](./modules/M06-m12-batch/) |
| M12 | Public gateway site | L3 | login routes | **PRODUCTION** | [M06-m12-batch](./modules/M06-m12-batch/) |
| T1 | Trips studio schema + catalog/templates + dual-source stays | L1–L2 | M05–M09 | **PRODUCTION** | [T-trips-studio](./modules/T-trips-studio/) |
| T2 | Trips studio UI (wizard, day builder, stay picker) | L3 | T1 | **PRODUCTION** | [T-trips-studio](./modules/T-trips-studio/) |
| T3 | Guest letter + hotel voucher HTML | L1–L3 | T1 | **PRODUCTION** | [T-trips-studio](./modules/T-trips-studio/) |
| T4 | Field/ops/receipt packs + land/SDF budget from template | L1–L3 | T3 | **PRODUCTION** | [T-trips-studio](./modules/T-trips-studio/) |
| T5 | Share HTML viewer + trips e2e | L3 | T2–T4 | **PRODUCTION** | [T-trips-studio](./modules/T-trips-studio/) |

## Integration waves (do not start early)

| Wave | Layer | Requires modules PRODUCTION | Status |
|------|-------|------------------------------|--------|
| W1 Organism | L5 | M01–M10 | READY (modules green — wave polish separate) |
| W2 Community | L6 | W1 + M11 | READY |
| W3 Society | L7 | W2 + M12 | READY |
| W4 Country (Hotel OS) | L8 | W1 + M06 live holds proven | HOLD — prove hold on live Soultrips→Pelbu |
| W5 Network | L9 | W4 + multi-property MoU | NOT_STARTED |

## Next action

1. M01–M12 + Trips studio (T1–T5) **PRODUCTION**.  
2. Soft-prove M06 hold + M10 share on droplet with Soultrips.  
3. W4 Country remains HOLD until live hold evidence logged.  
4. Apply migration `0021_agency_trips_studio.sql` on droplet if not yet applied.
