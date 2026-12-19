/**
 * Provision a new hotel tenant in Hotel OS v2 (Wave 2 onboarding: Kangku Resort,
 * Migmar Hotel, Hotel Lobesa, etc.). Zero hardcoded credentials.
 *
 * Usage (PowerShell):
 *   $env:DATABASE_URL="postgres://..."
 *   $env:HOTEL_NAME="Kangku Resort"
 *   $env:HOTEL_SLUG="kangku-resort"
 *   $env:OWNER_EMAIL="owner@kangkuresort.bt"
 *   $env:OWNER_NAME="Hotel Owner"
 *   $env:OWNER_PIN="2468"
 *   node scripts/cutover/provision-hotel.mjs
 */
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const postgres = require("../../v2/packages/db/node_modules/postgres");

function hashPin(pin) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pin, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

function reqEnv(name) {
  const val = String(process.env[name] ?? "").trim();
  if (!val) {
    console.error(`ERROR: Missing required env var ${name}`);
    process.exit(1);
  }
  return val;
}

async function main() {
  const databaseUrl = reqEnv("DATABASE_URL");
  const name = reqEnv("HOTEL_NAME");
  const slug = reqEnv("HOTEL_SLUG").toLowerCase();
  const ownerEmail = reqEnv("OWNER_EMAIL").toLowerCase();
  const ownerName = (process.env.OWNER_NAME || `${name} Admin`).trim();
  const ownerPin = reqEnv("OWNER_PIN");
  const tier = (process.env.SUBSCRIPTION_TIER || "standard").trim();
  const mrrBtn = Number(process.env.SUBSCRIPTION_MRR_BTN || "0") || 0;

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error("HOTEL_SLUG must be lowercase alphanumeric with hyphens.");
  }
  if (!/^\d{4,8}$/.test(ownerPin)) {
    throw new Error("OWNER_PIN must be 4–8 digits.");
  }

  const sql = postgres(databaseUrl, { max: 1, prepare: false });
  try {
    const existing = await sql`SELECT id FROM v2.properties WHERE slug = ${slug} LIMIT 1`;
    if (existing.length > 0) {
      console.log(`Property "${slug}" already exists (${existing[0].id}). Skipping.`);
      return;
    }

    const orgId = randomUUID();
    const propertyId = randomUUID();
    const staffId = randomUUID();
    const year = new Date().getUTCFullYear();
    const pinHash = hashPin(ownerPin);
    const authUserId = randomUUID();

    await sql.begin(async (tx) => {
      await tx`
        INSERT INTO v2.organizations (id, name)
        VALUES (${orgId}::uuid, ${name})
      `;
      await tx`
        INSERT INTO v2.properties (id, organization_id, name, slug, sc_rate, gst_rate, gst_enabled, current_business_date)
        VALUES (${propertyId}::uuid, ${orgId}::uuid, ${name}, ${slug}, 0.10, 0.05, true, (now() AT TIME ZONE 'Asia/Thimphu')::date)
      `;
      for (const kind of ["INV", "RCP", "CRN", "POS", "KOT", "BKG"]) {
        await tx`
          INSERT INTO v2.property_sequences (property_id, kind, year, last_value)
          VALUES (${propertyId}::uuid, ${kind}, ${year}, 0)
          ON CONFLICT DO NOTHING
        `;
      }
      await tx`
        INSERT INTO v2.org_members (organization_id, auth_user_id, email, role)
        VALUES (${orgId}::uuid, ${authUserId}::uuid, ${ownerEmail}, 'owner')
        ON CONFLICT DO NOTHING
      `;
      await tx`
        INSERT INTO v2.staff (id, property_id, display_name, role, desk_role, employee_code, home_route, pin_hash, pin_reset_required, can_login, active)
        VALUES (${staffId}::uuid, ${propertyId}::uuid, ${ownerName}, 'owner', 'gm', 'ADMIN-01', '/desk', ${pinHash}, false, true, true)
      `;
      try {
        await tx`
          INSERT INTO v2.tenant_subscriptions (property_id, tier, status, mrr_btn)
          VALUES (${propertyId}::uuid, ${tier}, 'trial', ${mrrBtn})
          ON CONFLICT DO NOTHING
        `;
      } catch {
        /* 0026_ops_platform_control_plane.sql may not be applied yet */
      }
      try {
        await tx`
          INSERT INTO v2.pos_outlets (property_id, code, name, outlet_type)
          VALUES (${propertyId}::uuid, 'MAIN', ${`${name} Restaurant`}, 'restaurant')
          ON CONFLICT DO NOTHING
        `;
      } catch {
        /* 0024_pos_stock_print_jobs.sql may not be applied yet */
      }
    });

    console.log(JSON.stringify({ ok: true, organizationId: orgId, propertyId, staffId, slug, name }, null, 2));
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error("Provisioning failed:", err);
  process.exit(1);
});
