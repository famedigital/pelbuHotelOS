import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ROOM_PHOTO_CATEGORIES } from "@hos-v2/domain";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..", "..", "..");

const quoted = (s: string) => [...s.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!);

test("room_type_photos category CHECK matches the domain category list", () => {
  const sql = readFileSync(join(repoRoot, "supabase", "migrations", "20261223030000_v2_room_type_photos.sql"), "utf8");
  const m = /category text NOT NULL CHECK \(category IN \(([^)]*)\)\)/.exec(sql);
  assert.ok(m, "category CHECK not found in migration");
  assert.deepEqual(quoted(m[1]!), [...ROOM_PHOTO_CATEGORIES]);
});

test("cover promotion after removal uses the domain category order", () => {
  const src = readFileSync(join(here, "room-photos.ts"), "utf8");
  const m = /array_position\(ARRAY\[([^\]]*)\]/.exec(src);
  assert.ok(m, "cover promotion ordering not found");
  assert.deepEqual(quoted(m[1]!), [...ROOM_PHOTO_CATEGORIES]);
});

test("room photo image route is public and every other room photo route is not", () => {
  const index = readFileSync(join(here, "..", "index.ts"), "utf8");
  assert.match(index, /path\.startsWith\("\/v1\/room-photos\/file\/"\)/);
  assert.doesNotMatch(index, /path\.startsWith\("\/v1\/room-photos\/?"\)/);
});
