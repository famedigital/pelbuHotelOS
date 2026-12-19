#!/usr/bin/env node
/**
 * Integration smoke test verifying default-deny auth and /health readiness on hos-v2-api.
 * Usage:
 *   API_BASE=http://127.0.0.1:4200 node scripts/verify-tenant-isolation.mjs
 * Optional cross-tenant tokens:
 *   TOKEN_A=<jwt for prop A> PROPERTY_B=<uuid of prop B>
 */
const API_BASE = (process.env.API_BASE || "http://127.0.0.1:4200").replace(/\/+$/, "");
const TOKEN_A = process.env.TOKEN_A || "";
const PROPERTY_B = process.env.PROPERTY_B || "";

const PROTECTED_GETS = [
  "/v1/desk/day",
  "/v1/reservations",
  "/v1/stayview",
  "/v1/guests",
  "/v1/groups",
  "/v1/hr/staff",
  "/v1/outbox",
  "/v1/superadmin/tenants",
  "/v1/catalog/rev",
  "/v1/kds/tickets",
];

let failed = 0;

async function check(label, url, init, allowedStatuses) {
  const res = await fetch(url, init);
  if (!allowedStatuses.includes(res.status)) {
    console.error(`FAIL [${label}] ${url} -> HTTP ${res.status} (expected ${allowedStatuses.join("/")})`);
    failed += 1;
  } else {
    console.log(`PASS [${label}] ${url} -> HTTP ${res.status}`);
  }
}

async function main() {
  await check("health", `${API_BASE}/health`, {}, [200]);

  for (const path of PROTECTED_GETS) {
    await check("unauth-401", `${API_BASE}${path}`, {}, [401]);
  }

  await check("unauth-command", `${API_BASE}/v1/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command: "pos.sales.list", input: {} }),
  }, [401]);

  await check("cron-no-secret", `${API_BASE}/v1/cron/tick`, { method: "POST" }, [401, 503]);

  if (TOKEN_A && PROPERTY_B) {
    await check(
      "cross-tenant-desk",
      `${API_BASE}/v1/desk/day?propertyId=${encodeURIComponent(PROPERTY_B)}`,
      { headers: { Authorization: `Bearer ${TOKEN_A}` } },
      [401, 403, 404],
    );
    await check(
      "cross-tenant-command",
      `${API_BASE}/v1/command`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN_A}` },
        body: JSON.stringify({ command: "pos.sales.list", input: { propertyId: PROPERTY_B } }),
      },
      [401, 403],
    );
  } else {
    console.log("INFO: Set TOKEN_A and PROPERTY_B to also verify cross-tenant 403 isolation.");
  }

  if (failed > 0) {
    console.error(`\n${failed} check(s) failed.`);
    process.exit(1);
  }
  console.log("\nAll auth & isolation checks passed.");
}

main().catch((err) => {
  console.error("ERROR:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
