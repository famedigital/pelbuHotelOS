/**
 * Cross-platform, tracked migration runner for v2/packages/db/migrations/*.sql.
 * - Uses v2.schema_migrations ledger with SHA-256 checksums.
 * - Wraps each migration file in a transaction (fail closed on error).
 * - Preserves TLS verification (never sets rejectUnauthorized: false).
 * - Blocks any NEW duplicate numeric prefix >= 0023 (legacy 0005 & 0016 are tracked by full filename).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(__dirname, "../packages/db/migrations");
const require = createRequire(import.meta.url);
const postgres = require("../packages/db/node_modules/postgres");

function stripQuotes(raw) {
  const s = String(raw ?? "").trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

const LEGACY_DUPLICATE_PREFIXES = new Set(["0005", "0016"]);

async function main() {
  const databaseUrl = stripQuotes(process.env.DATABASE_URL);
  if (!databaseUrl) {
    console.error("ERROR: DATABASE_URL is required.");
    process.exit(1);
  }

  const dryRun = process.argv.includes("--dry-run");
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  const seenPrefixes = new Map();
  for (const file of files) {
    const m = /^(\d{4})_/.exec(file);
    if (!m) continue;
    const prefix = m[1];
    if (seenPrefixes.has(prefix) && !LEGACY_DUPLICATE_PREFIXES.has(prefix)) {
      console.error(`ERROR: Duplicate migration prefix ${prefix}: ${seenPrefixes.get(prefix)} and ${file}`);
      process.exit(1);
    }
    seenPrefixes.set(prefix, file);
  }

  const sql = postgres(databaseUrl, { max: 1, prepare: false });
  try {
    await sql.unsafe(`
      CREATE SCHEMA IF NOT EXISTS v2;
      CREATE TABLE IF NOT EXISTS v2.schema_migrations (
        id text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now(),
        checksum text
      );
    `);

    const appliedRows = await sql`SELECT id, checksum FROM v2.schema_migrations`;
    const applied = new Map(appliedRows.map((r) => [r.id, r.checksum]));

    let pendingCount = 0;
    for (const file of files) {
      const content = readFileSync(join(migrationsDir, file), "utf8");
      const checksum = sha256(content);
      if (applied.has(file)) {
        const prev = applied.get(file);
        if (prev && prev !== checksum) {
          console.warn(`WARN: Checksum changed for already-applied migration ${file} (skipping).`);
        }
        continue;
      }
      pendingCount += 1;
      if (dryRun) {
        console.log(`[dry-run] pending: ${file}`);
        continue;
      }
      console.log(`Applying ${file}...`);
      await sql.begin(async (tx) => {
        await tx.unsafe(content);
        await tx`
          INSERT INTO v2.schema_migrations (id, checksum)
          VALUES (${file}, ${checksum})
          ON CONFLICT (id) DO NOTHING
        `;
      });
      console.log(`Applied ${file}`);
    }

    if (pendingCount === 0) {
      console.log("All v2 migrations are already applied.");
    } else if (dryRun) {
      console.log(`${pendingCount} pending migration(s).`);
    } else {
      console.log(`Successfully applied ${pendingCount} migration(s).`);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
