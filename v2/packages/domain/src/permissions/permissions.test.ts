import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeActorRole,
  permission,
  roleAllows,
} from "./index.js";

test("normalizeActorRole maps live FO aliases", () => {
  assert.equal(normalizeActorRole("fo"), "fo_agent");
  assert.equal(normalizeActorRole("front_desk"), "fo_agent");
  assert.equal(normalizeActorRole("FO Manager"), "fo_manager");
  assert.equal(normalizeActorRole("owner"), "owner");
  assert.equal(normalizeActorRole("admin"), "admin");
  assert.equal(normalizeActorRole("property_admin"), "admin");
});

test("fo deskRole can void/rebuild package charges", () => {
  assert.equal(roleAllows("fo", permission("finance", "write")), true);
  assert.equal(roleAllows("front_desk", permission("finance", "write")), true);
  assert.equal(roleAllows("fo_agent", permission("finance", "write")), true);
});

test("FO PIN 1111 (fo / fo_agent) can open POS shift", () => {
  assert.equal(roleAllows("fo", permission("pos", "write")), true);
  assert.equal(roleAllows("fo_agent", permission("pos", "write")), true);
  assert.equal(roleAllows("front_desk", permission("pos", "write")), true);
});

test("cashier PIN can ring and reprint POS, not purchases", () => {
  assert.equal(normalizeActorRole("cashier"), "cashier");
  assert.equal(roleAllows("cashier", permission("pos", "write")), true);
  assert.equal(roleAllows("cashier", permission("pos", "view")), true);
  assert.equal(roleAllows("cashier", permission("purchases", "write")), false);
});

test("reservations PIN can FOC (stayview + finance write)", () => {
  assert.equal(normalizeActorRole("reservations"), "reservations");
  assert.equal(normalizeActorRole("reservation"), "reservations");
  assert.equal(roleAllows("reservations", permission("stayview", "write")), true);
  assert.equal(roleAllows("reservations", permission("finance", "write")), true);
  assert.equal(roleAllows("reservations", permission("groups", "write")), true);
});

test("night_audit.run is manager authority, not front desk", () => {
  assert.equal(roleAllows("fo_agent", permission("night_audit", "run")), false);
  assert.equal(roleAllows("front_desk", permission("night_audit", "run")), false);
  assert.equal(roleAllows("accountant", permission("night_audit", "run")), false);
  assert.equal(roleAllows("fo_manager", permission("night_audit", "run")), true);
  assert.equal(roleAllows("night_auditor", permission("night_audit", "run")), true);
  assert.equal(roleAllows("gm", permission("night_audit", "run")), true);
  assert.equal(roleAllows("owner", permission("night_audit", "run")), true);
});

test("staff PIN write is manager / HR authority", () => {
  assert.equal(roleAllows("fo_agent", permission("hr", "write")), false);
  assert.equal(roleAllows("fo", permission("hr", "write")), false);
  assert.equal(roleAllows("accountant", permission("hr", "write")), false);
  assert.equal(roleAllows("accountant", permission("hr", "view")), true);
  assert.equal(roleAllows("fo_manager", permission("hr", "write")), true);
  assert.equal(roleAllows("gm", permission("hr", "write")), true);
  assert.equal(roleAllows("owner", permission("hr", "write")), true);
  assert.equal(roleAllows("admin", permission("hr", "write")), true);
  assert.equal(roleAllows("hr", permission("hr", "write")), true);
  assert.equal(normalizeActorRole("hr_admin"), "hr");
});

test("permissions_agent_has_agency_org_read", () => {
  assert.equal(roleAllows("agent", permission("agency", "org.read")), true);
  assert.equal(roleAllows("partner", permission("agency", "org.read")), true);
  assert.equal(roleAllows("guide", permission("guide", "assignment.read")), true);
  assert.equal(roleAllows("driver", permission("driver", "assignment.read")), true);
  assert.equal(roleAllows("agent", permission("finance", "write")), false);
});
