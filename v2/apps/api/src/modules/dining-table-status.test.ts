import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..", "..", "..");

function allowedStatuses(): string[] {
  const sql = readFileSync(
    join(repoRoot, "supabase", "migrations", "20261215170000_v2_dining_tables_qr.sql"),
    "utf8",
  );
  const m = /CHECK \(status IN \(([^)]*)\)\)/.exec(sql);
  assert.ok(m, "v2.dining_tables status CHECK not found in migration");
  return [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : [];
  });
}

test("every v2.dining_tables status write satisfies dining_tables_status_check", () => {
  const allowed = allowedStatuses();
  const writes: { file: string; status: string }[] = [];
  for (const file of sourceFiles(join(here, ".."))) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/UPDATE\s+v2\.dining_tables\s+SET\s+status\s*=\s*'([a-z_]+)'/g)) {
      writes.push({ file, status: m[1]! });
    }
  }
  assert.ok(writes.length > 0, "expected at least one dining_tables status write");
  const bad = writes.filter((w) => !allowed.includes(w.status));
  assert.deepEqual(bad, [], `statuses must be one of ${allowed.join(", ")}`);
});
