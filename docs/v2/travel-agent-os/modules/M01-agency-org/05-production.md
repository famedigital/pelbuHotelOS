# M01 — Production

**Status:** PRODUCTION 2026-11-14

- Droplet migrate `0015_agency_orgs` applied  
- Soultrips member + Pelbu MoU link seeded  
- `hos-v2-api` + `hos-v2-desk` rebuilt (health 200)  
- Soft proof: Organisation nav on `/partner` after re-login (token must include `agencyOrgId`)

Rollback: stop using agency commands; tables additive (safe leave-in-place).
