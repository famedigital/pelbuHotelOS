# Pelbu Suites Olakha — network map (live scan)

**Scan time:** 2026-11-19 ~11:51–11:58 Asia/Thimphu  
**Scanner PC:** `PELBU_OS` Ethernet **`192.168.1.124`** (DHCP from FortiGate MGMT `192.168.1.1`) — previously this desk was often on Staff `50.47`.

No config was changed during this scan.

---

## FortiGate-30E interfaces (live)

| Interface | Alias | IP | Status | Portal |
|-----------|--------|-----|--------|--------|
| `wan` | Nano | `103.80.111.81/26` | up | — |
| `lan` | Device Management | `192.168.1.1/24` | up (hard-switch) | no |
| `lan2` | Server Network | `192.168.10.1/24` | up | no |
| `lan3` | Staff Network | `192.168.50.1/24` | up | **captive-portal** |
| `Guest-Pelbu` | Pelbu Suites Guest Portal | `192.168.40.1/24` VLAN **40** on **lan3** | up | **captive-portal** |
| `lan4` | CCTV Network | `192.168.60.1/24` | up | no |
| `fortilink` | — | `169.254.1.1` | up | — |

### DHCP servers (all enabled)

| Scope | Gateway | Pool |
|-------|---------|------|
| `lan` MGMT | `192.168.1.1` | `1.110–1.210` |
| `lan3` Staff | `192.168.50.1` | `50.20–50.240` |
| `Guest-Pelbu` | `192.168.40.1` | `40.10–40.200` |
| `lan2` Server | `192.168.10.1` | `10.180–10.240` |
| `lan4` CCTV | `192.168.60.1` | `60.100–60.200` |

---

## Lease counts (FortiGate DHCP Monitor)

| Scope | Leases | Notes |
|-------|--------|-------|
| Staff `lan3` | **72** | Phones + GWN + FO PCs |
| Guest `Guest-Pelbu` | **25** | Guest Wi‑Fi path is alive |
| MGMT `lan` | **15** | Includes phones (bad — MGMT leak) + APs |
| Server `lan2` | **2** | pfSense + this PC (old) |
| CCTV `lan4` | **1** | Only this PC MAC once — **no NVR/cameras** |
| **Total** | **115** | **108** unique MACs |

---

## Infrastructure (reachable from this PC on MGMT)

| Host | IP | Ping | Role |
|------|-----|------|------|
| FortiGate | `192.168.1.1` | UP | Firewall |
| Wi‑Tek switch | `192.168.1.5` | UP | AP/desk switch |
| TP-Link SG2428P | `192.168.1.6` | UP | AP/desk switch |
| Staff gateway | `192.168.50.1` | UP | Visible from MGMT (L2 leak / routing) |
| Guest gateway | `192.168.40.1` | DOWN from MGMT PC | Exists on FG; Wi‑Fi clients still get `40.x` leases |
| CCTV gateway | `192.168.60.1` | DOWN from MGMT PC | Interface up on FG; no real CCTV leases |
| Server `10.1` / `10.5` / NVR `10.53` | — | DOWN from MGMT | Not reachable on this cable |
| pfSense `10.180` | lease exists | DOWN from MGMT | Spare VM |

---

## Grandstream GWN APs

- **Unique GWN MACs in DHCP (`c0:74:ad…`): 19**
- Target historically ~28 — **~9 still missing** from controller/DHCP
- **Split brain:** most GWN leases on **`50.x`**; some APs live on **`1.x`**

### Live on MGMT `1.x` (ping UP)

| IP | MAC | Note |
|----|-----|------|
| `192.168.1.123` | `c0:74:ad:c0:4d:78` | Lobby / old Master MAC |
| `192.168.1.125` | `c0:74:ad:c0:3f:90` | Was “3rd Floor 1” |
| `192.168.1.147` | `c0:74:ad:c0:3f:f0` | |

ARP also saw `1.133` / `1.137` / `1.141` earlier; those pings were DOWN at end of scan.

### Sample GWN leases still on Staff `50.x`

`50.20`, `50.52–54`, `50.56`, `50.58`, `50.63–64`, `50.69`, `50.72`, `50.74–76`, `50.78–79`, `50.84`, `50.87–88`, …

Old Master UI IP `50.54` (MAC `…4d:78`) is **not** that lease anymore — `…4d:78` is now **`1.123`**.

---

## Headless / Trusted-Devices candidates (no portal)

These cannot use a branded login page. Confirm on site, then MAC-allow:

| IP (lease) | MAC | Hostname | Guess | Needs WAN? |
|------------|-----|----------|-------|------------|
| `192.168.50.35` | `a0:d7:f3:54:96:30` | Samsung | **Likely TV** | Yes (apps) |
| `192.168.50.51` | `50:af:73:3d:59:10` | Restaurant | POS / fixed PC | Maybe |
| `192.168.50.85` / `.71` / `.122` | `ac:50:de:ed:80:79` | PelbuFO | FO workstation | Yes |
| `192.168.50.86` | `00:be:43:b7:64:1e` | PelbuFO | FO NIC | Yes |
| `192.168.50.30` / `1.111` | `00:be:43…` / `ac:50:de:ee:45:05` | DESKTOP-GLKTI5J | Desktop | Yes |
| `192.168.50.21` | `00:1b:09:0b:09:02` | (none) | Unknown fixed gear | ? |
| `192.168.10.180` | `08:00:27:cb:4e:00` | pelbupfSense | VM — keep off guest path | No guest |
| GWN APs | `c0:74:ad…` | — | Infrastructure | No portal |
| Switches | `1.5` / `1.6` | — | Infrastructure | No portal |

### Not found this scan

- **NVR** (`cctv-nvr` was `192.168.10.53`) — no lease, no ping  
- **CCTV cameras** on `60.x` — no leases (only scanner MAC once on `60.100`)  
- **D-Link switch** mgmt IP — unknown (not answering on known ranges from this PC)

→ Physically check D-Link + NVR power/uplink to FortiGate **`lan4`**.

---

## Humans (portal required) — sample Staff phones

Many Android/iPhone hostnames on `50.x` and also wrongly on `1.x` / `40.x` (same people dual-homed). Examples: `Rajiv-s-S25-Ultra`, `Choki-s-A57`, `iPhone`, `Tab-60-Pro`, etc.

**Enterprise target:** Staff humans → branded Staff portal on `50.x` only; Guests → branded Guest portal on `40.x` only; phones should **not** get MGMT `1.x` leases.

---

## Smoking guns (why it feels chaotic)

1. **MGMT + Staff L2 merge** — this PC on `1.124` still ARPs `50.85`/`50.86`; phones get DHCP on **both** `1.x` and `50.x`.
2. **GWN split** — APs on both `1.x` and `50.x` (mesh/controller unstable).
3. **CCTV empty** — `lan4` DHCP on, but no NVR/cameras in leases.
4. **Guest works** — 25× `40.x` leases; Guest-Pelbu portal is on **lan3** VLAN 40 (not lan2).

---

## Next (after you approve apply)

1. Finish Trusted-Devices list (confirm Samsung TV / Restaurant / FO PCs on site).  
2. Seal switch ports (Staff PVID 50 / AP hybrid / FG uplinks) — no wholesale re-cable.  
3. Enforce branded portals for Staff + Guest; Trusted-Devices bypass above auth policies.  
4. Hunt NVR on D-Link / `lan4`.
