import assert from "node:assert/strict";
import test from "node:test";
import {
  assignBlockReason,
  canTickAssign,
  cardsForAgentPickup,
  groupAgentLinks,
} from "./rate-card-assign.ts";

const links = { a1: ["card-soul", "card-winter"], a2: ["card-mou"] };

test("unlinked agent can be assigned", () => {
  assert.equal(
    canTickAssign({
      agentId: "a3",
      targetCardId: "card-soul",
      targetKind: "agent",
      agentLinks: links,
    }),
    true,
  );
});

test("agent already on this card can stay ticked", () => {
  assert.equal(
    canTickAssign({
      agentId: "a1",
      targetCardId: "card-soul",
      targetKind: "agent",
      agentLinks: links,
    }),
    true,
  );
});

test("agent on one card can also be assigned to another card", () => {
  assert.equal(
    assignBlockReason({
      agentId: "a1",
      targetCardId: "card-public",
      targetKind: "public",
      agentLinks: links,
      cardCode: (id) => id,
      agentName: (id) => id,
    }),
    null,
  );
});

test("MoU card rejects a second agent", () => {
  assert.equal(
    assignBlockReason({
      agentId: "a3",
      targetCardId: "card-mou",
      targetKind: "mou",
      agentLinks: links,
      cardCode: (id) => id,
      agentName: (id) => (id === "a2" ? "drukasia" : id),
    }),
    "This MoU card already has drukasia. One agent per MoU card.",
  );
});

test("FastBook pickup lists every linked card for the agent", () => {
  const cards = [
    { id: "pub", kind: "public", active: true },
    { id: "card-soul", kind: "custom", active: true },
    { id: "card-winter", kind: "custom", active: true },
  ];
  assert.deepEqual(
    cardsForAgentPickup({ agentId: "a1", agentLinks: links, rateCards: cards }).map((c) => c.id),
    ["card-soul", "card-winter"],
  );
  assert.deepEqual(
    cardsForAgentPickup({ agentId: "a3", agentLinks: links, rateCards: cards }).map((c) => c.id),
    ["pub"],
  );
});

test("groupAgentLinks keeps every open card", () => {
  assert.deepEqual(
    groupAgentLinks([
      { agentId: "a1", rateCardId: "card-soul" },
      { agentId: "a1", rateCardId: "card-winter" },
    ]),
    { a1: ["card-soul", "card-winter"] },
  );
});
