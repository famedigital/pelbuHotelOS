# DigitalOcean Deploy Strategy: Coolify vs Direct (Docker Compose + Caddy)

> **Status:** Proposal for Cursor review  
> **Scope:** `hos-v2-desk` (static Vite bundle), `hos-v2-api` (Fastify Node server), self-hosted Supabase/Postgres on DigitalOcean droplet.  
> **Rule:** Do **not** remove Coolify until the direct path serves live traffic, passes health checks, and automated Postgres backups are verified.

---

## 1. Who Should Do What (Ownership Split)

Per [`AGENTS.md`](../../AGENTS.md):

| Task | Owner | Why |
| :--- | :--- | :--- |
| Audit live droplet (RAM, disk, Coolify containers, active volumes, SSL/DNS) | **Cursor** | Has production cutover context (`scripts/cutover/`) and droplet ops ownership |
| Draft `Caddyfile`, `docker-compose.prod.yml`, `.github/workflows/deploy.yml` | **Either** (draftable here, **reviewed by Cursor**) | Pure repo config templates — no live secrets required |
| Configure GitHub Secrets (`DO_HOST`, `DO_USER`, `DO_SSH_KEY`, prod env) | **User + Cursor** | Never commit secrets (`.env*`) to git |
| Cut over traffic from Coolify proxy to Caddy + verify live health | **Cursor** | Production cutover + rollback safety |
| Verify daily `pg_dump` backup + restore test + uninstall Coolify | **Cursor** | Prevents data loss on live hotel Postgres |

**Bottom line:** **Cursor should execute the live droplet cutover and Coolify removal.** Static config files (`Caddyfile`, Compose, GitHub Actions workflow) can be prepared in git first and reviewed by Cursor before touching production.

---

## 2. Why Remove Coolify (Data Comparison)

Coolify v4 runs a 5-container control plane (`coolify`, `coolify-db` Postgres, `coolify-redis`, `coolify-realtime`, and proxy):

| Metric | Coolify v4 | Direct Docker Compose + Caddy | Kamal 2 (GHCR) |
| :--- | :--- | :--- | :--- |
| **Idle RAM** | ~750 MB – 1.25 GB | **~50 – 150 MB** | ~30 – 80 MB |
| **Idle CPU** | ~3–6% | **~0–1%** | ~0% |
| **Disk overhead** | ~800 MB – 1.2 GB | **< 150 MB** | minimal |
| **Build RAM spike on droplet** | 2–3.5 GB (OOM risk on 1–2 GB droplets) | **0 GB** (built on GitHub Actions) | **0 GB** (built locally/CI) |
| **SSL certificates** | Automated via Traefik/Caddy | Automated via **Caddy** (~25 MB RAM) | Automated via `kamal-proxy` |
| **Deploy speed** | Slow if building on droplet | **~20–40s** (pre-built artifact/image swap) | ~30–60s (rolling swap) |
| **Lock-in** | Medium (Coolify DB + UI state) | **None** (plain Git YAML + `Caddyfile`) | Very low (`deploy.yml` + Docker) |

### Why Direct Fits Hotel OS v2 Better
- `hos-v2-desk` is a **pure static Vite build** (`dist/`). Caddy serves it directly from disk with zero Node runtime overhead *(optional later: move `hos-v2-desk` to Cloudflare Pages for free global CDN + instant deploys)*.
- `hos-v2-api` is a single lightweight Fastify service.
- Recent commits already moved toward tarball deploys (`0191b63` / `scripts/cutover/`), so Coolify is mostly consuming ~1 GB of RAM without providing proportional value.

**Only keep Coolify if:** you prefer a browser GUI for env vars/logs/backups **and** run at least a **4 GB RAM droplet** with external CI builds (never building on the droplet).

---

## 3. Recommended Zero-Downtime Migration Plan

### Phase A — Prepare in Git (No Droplet Changes)
1. Commit and push current local `v2/` UI upgrades to GitHub (`main` or feature branch).
2. Add:
   - `Caddyfile` — serves `hos-v2-desk` static `dist/` + reverse-proxies `hos-v2-api` (and keeps Supabase/SSL routes intact).
   - `docker-compose.prod.yml` — runs `caddy` + `hos-v2-api` (connecting to existing Postgres/Supabase network).
   - `.github/workflows/deploy.yml` — runs `pnpm --filter @hos-v2/desk build`, builds API image (or tarball), uploads over SSH, restarts service cleanly, and verifies `/health`.
3. Add a cron-based `pg_dump` backup script (daily dump with retention + offsite copy).

### Phase B — Shadow Verify on Droplet (Cursor)
1. Check current droplet RAM/disk (`free -h`, `df -h`, `docker ps`, `docker volume ls`).
2. Test `pg_dump` backup and confirm restore works on a scratch DB.
3. Verify env vars currently held in Coolify are backed up into a root-only `/opt/hotel-os/.env.prod` (never committed).
4. Switch DNS/ports from Coolify proxy to Caddy (`80`/`443`).
5. Smoke-test: Desk login/PIN, StayView, Fast Book, Folio ledger, Print Studio, API health, Supabase auth/Realtime.

### Phase C — Decommission Coolify (Cursor)
1. Keep Coolify stopped (not deleted) for **48–72 hours** as an instant rollback buffer.
2. Once stable, remove Coolify containers/images (`docker system prune`) to reclaim ~1 GB RAM and ~1 GB disk.

---

## 4. Questions for Cursor to Verify Before Execution

1. What is the current droplet RAM/CPU/disk size?
2. Which containers and named volumes are managed by Coolify vs standalone (especially self-hosted Supabase/Postgres)?
3. Are current production domains (`desk-v2.*.sslip.io` or custom domains) bound solely through Coolify's Traefik/Caddy proxy?
4. Does the current `scripts/cutover/` tarball path already cover `hos-v2-api` and `hos-v2-desk` cleanly, or are there hidden Coolify env vars / pre-start commands?
5. Should `hos-v2-desk` stay served by Caddy on the droplet or move to Cloudflare Pages?

---

## 5. Copy-Paste Prompt for Cursor

```text
Review docs/v2/DO-DEPLOY-COOLIFY-VS-DIRECT.md against our current DigitalOcean droplet and scripts/cutover/ setup.
Check:
1. Droplet RAM/disk and which containers/volumes belong to Coolify vs self-hosted Supabase/Postgres.
2. Any env vars, domains, or health checks currently tied to Coolify.
3. Whether you recommend (a) GitHub Actions + Direct Docker Compose + Caddy, (b) Kamal 2, or (c) keeping Coolify with external builds.
Report findings and confirm the safest zero-downtime migration plan before changing anything on production.
```
