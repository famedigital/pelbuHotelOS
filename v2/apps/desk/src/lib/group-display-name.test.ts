import assert from "node:assert/strict";
import test from "node:test";
import { groupMainName } from "./group-display-name";

const members = [
  { guestName: "Ms. Dema", status: "cancelled" },
  { guestName: "Mr. Smith", status: "confirmed" },
];

test("group named after the agent shows the lead guest as main name", () => {
  assert.equal(
    groupMainName({ name: "AD-Atlas Discovery Gateways", agencyName: "AD-Atlas Discovery Gateways", members }),
    "Mr. Smith",
  );
});

test("a real group name is kept as the main name", () => {
  assert.equal(
    groupMainName({ name: "Spring Birding Tour", agencyName: "AD-Atlas Discovery Gateways", members }),
    "Spring Birding Tour",
  );
});

test("agent-named group with no usable guest keeps its name", () => {
  assert.equal(
    groupMainName({ name: "Atlas", agencyName: "atlas", members: [{ guestName: "", status: "confirmed" }] }),
    "Atlas",
  );
});
