import assert from "node:assert/strict";
import test from "node:test";
import type { StayLogistics } from "./stay-logistics-remote";
import { pickHydratedLogistics } from "./stay-logistics-hydrate";

function lg(partial: Partial<StayLogistics>): StayLogistics {
  return {
    guideRegistryId: null,
    guideName: null,
    guidePhone: null,
    guideLicense: null,
    driverRegistryId: null,
    driverName: null,
    driverPhone: null,
    vehicleRegistryId: null,
    vehiclePlate: null,
    arrivalTime: null,
    arrivalFlight: null,
    pickupPoint: null,
    departureTime: null,
    departureFlight: null,
    dietTags: [],
    allergyNote: null,
    agentId: null,
    agencyName: null,
    version: 1,
    updatedBy: null,
    updatedAt: null,
    ...partial,
  };
}

test("keeps desk guide when a stale poll returns no logistics row", () => {
  const prev = lg({ guideName: "Tashi Dorji", version: 2 });
  assert.equal(pickHydratedLogistics(null, prev)?.guideName, "Tashi Dorji");
});

test("keeps newer desk logistics over an older API snapshot", () => {
  const prev = lg({ guideName: "Tashi Dorji", version: 2 });
  const api = lg({ guideName: null, version: 1 });
  assert.equal(pickHydratedLogistics(api, prev)?.guideName, "Tashi Dorji");
});

test("takes API logistics when it is the same or newer version", () => {
  const prev = lg({ guideName: "Old Guide", version: 2 });
  const api = lg({ guideName: "Tashi Dorji", version: 2 });
  assert.equal(pickHydratedLogistics(api, prev)?.guideName, "Tashi Dorji");
});
