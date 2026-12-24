import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeWizardDeptStaff,
  WIZARD_DEPT_STAFF,
  wizardDeptStaffError,
} from "./wizard-dept-staff.js";

function completeRows() {
  return WIZARD_DEPT_STAFF.map((seat, index) => ({
    role: seat.role,
    displayName: `${seat.label} Person`,
    pin: String(5100 + index),
  }));
}

test("wizard dept staff requires GM, Manager, FO, F&B, and HK", () => {
  assert.equal(
    wizardDeptStaffError([]),
    "Enter a name and PIN for GM, Manager, FO, F&B, and HK",
  );
  const missingHk = completeRows().filter((row) => row.role !== "hk");
  assert.equal(
    wizardDeptStaffError(missingHk),
    "Enter a name and PIN for GM, Manager, FO, F&B, and HK",
  );
});

test("wizard dept staff requires a name and a 4-digit PIN on every seat", () => {
  const blankGm = completeRows().map((row) =>
    row.role === "gm" ? { ...row, displayName: "  " } : row,
  );
  assert.equal(wizardDeptStaffError(blankGm), "GM name is required");

  const shortPin = completeRows().map((row) =>
    row.role === "fo" ? { ...row, pin: "12" } : row,
  );
  assert.equal(wizardDeptStaffError(shortPin), "FO: PIN must be exactly 4 digits");
});

test("wizard dept staff rejects a PIN shared by two seats", () => {
  const clash = completeRows().map((row) =>
    row.role === "hk" ? { ...row, pin: "5100" } : row,
  );
  assert.equal(wizardDeptStaffError(clash), "HK PIN is already used by GM");
});

test("wizard dept staff normalizes trimmed names and canonical desk roles", () => {
  const rows = completeRows().map((row) =>
    row.role === "manager" ? { ...row, displayName: "  Sonam  ", pin: " 6281 " } : row,
  );
  assert.equal(wizardDeptStaffError(rows), null);
  const seats = normalizeWizardDeptStaff(rows);
  const manager = seats.find((seat) => seat.role === "manager");
  assert.equal(manager?.displayName, "Sonam");
  assert.equal(manager?.pin, "6281");
  assert.equal(manager?.deskRole, "fo_manager");
  assert.equal(seats.find((seat) => seat.role === "fnb")?.homeRoute, "/pos");
  assert.equal(seats.find((seat) => seat.role === "hk")?.homeRoute, "/housekeeping");
});
