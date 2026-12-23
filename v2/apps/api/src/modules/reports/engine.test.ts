import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import type { ReportColumn } from "@hos-v2/domain/reports";
import { capRows, shapeRows, totalsRow } from "./engine.js";
import { serialGaps } from "./defs-ops.js";

const cols: ReportColumn[] = [
  { key: "name", label: "Name", type: "text" },
  { key: "qty", label: "Qty", type: "int", total: true },
  { key: "amt", label: "Amount", type: "money", total: true },
  { key: "pct", label: "Share", type: "pct" },
];

describe("report engine", () => {
  it("shapeRows coerces Postgres numeric text and drops undeclared keys", () => {
    const rows = shapeRows(
      cols,
      [{ name: "Rooms", qty: "3", amt: "1234.567", pct: null, secret: "x", booking_id: "b1" }],
      ["booking_id"],
    );
    assert.deepEqual(rows, [{ name: "Rooms", qty: 3, amt: 1234.57, pct: null, booking_id: "b1" }]);
  });

  it("totalsRow sums only total columns and labels the first text column", () => {
    const t = totalsRow(cols, [
      { name: "a", qty: 1, amt: 10.1, pct: 50 },
      { name: "b", qty: 2, amt: 20.2, pct: 50 },
    ]);
    assert.deepEqual(t, { name: "Total", qty: 3, amt: 30.3, pct: null });
  });

  it("capRows flags truncation past the cap", () => {
    const many = Array.from({ length: 5001 }, (_, i) => ({ name: String(i) }));
    const r = capRows(many);
    assert.equal(r.rows.length, 5000);
    assert.equal(r.truncated, true);
  });
});

describe("fiscal serial gaps", () => {
  it("finds missing serials per prefix, keeps zero padding", () => {
    assert.deepEqual(
      serialGaps(["INV-2026-0001", "INV-2026-0002", "INV-2026-0005", "RCP-2026-0010", "RCP-2026-0011"]),
      ["INV-2026-0003", "INV-2026-0004"],
    );
    assert.deepEqual(serialGaps(["INV-2026-0001", "INV-2026-0001"]), []);
  });
});
