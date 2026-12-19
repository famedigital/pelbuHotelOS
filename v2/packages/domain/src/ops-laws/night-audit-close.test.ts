import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canRunNightAudit, explainNightAuditFailure } from "./night-audit-close.js";

describe("night audit close authority", () => {
  it("allows GM, owner, admin, FO manager, and night auditor", () => {
    for (const role of ["gm", "owner", "admin", "fo_manager", "night_auditor", "manager"]) {
      assert.equal(canRunNightAudit(role), true, role);
    }
  });

  it("blocks front desk and other departments", () => {
    for (const role of ["fo", "fo_agent", "front_desk", "reservations", "fnb", "hk", "accountant", ""]) {
      assert.equal(canRunNightAudit(role), false, role || "(empty)");
    }
  });

  it("explains Forbidden night_audit.run with the signed-in role", () => {
    const explained = explainNightAuditFailure({
      error: "Forbidden: night_audit.run",
      deskRole: "fo_agent",
    });
    assert.equal(explained.title, "This login cannot close the day");
    assert.match(explained.description, /fo_agent/);
    assert.match(explained.description, /night auditor/);
  });

  it("lists hard-gate details when the day cannot close", () => {
    const explained = explainNightAuditFailure({
      error: "command failed",
      hardBlockers: [
        { label: "Departures not checked out", detail: "2 still in-house" },
        { label: "Departing open balances", detail: "1 folios unpaid" },
      ],
    });
    assert.equal(explained.title, "Day not closed — hard gates still open");
    assert.match(explained.description, /2 still in-house/);
    assert.match(explained.description, /1 folios unpaid/);
  });
});
