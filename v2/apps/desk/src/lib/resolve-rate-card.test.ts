import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agentsAssignedToCard,
  defaultRateCardIdForProfile,
  resolveRateCardId,
  type Agent,
  type RateCard,
} from "./commercial-store";

const meals = {
  breakfastAdult: null,
  breakfastChild: null,
  lunchAdult: null,
  lunchChild: null,
  dinnerAdult: null,
  dinnerChild: null,
};

function card(
  partial: Pick<RateCard, "id" | "code" | "name" | "kind"> & { active?: boolean },
): RateCard {
  return {
    active: partial.active ?? true,
    mealCosts: meals,
    ...partial,
  };
}

function agent(partial: Pick<Agent, "id" | "name" | "code" | "rateCardId">): Agent {
  return {
    contact: "",
    creditLimit: 0,
    usedCredit: 0,
    onAccount: 0,
    termsDays: 30,
    rateCardIds: [partial.rateCardId],
    rateCardLinked: true,
    aging: { current: 0, d30: 0, d60: 0, d90: 0 },
    active: true,
    ...partial,
  };
}

const cards: RateCard[] = [
  card({ id: "pub", code: "PUBLIC", name: "Public / walk-in", kind: "public" }),
  card({ id: "walk", code: "WALKIN", name: "Desk walk-in", kind: "personal" }),
  card({ id: "corp", code: "CORP", name: "Corporate", kind: "custom" }),
  card({ id: "agt", code: "AGT", name: "Agent common", kind: "agent" }),
];

describe("resolveRateCardId", () => {
  it("lets FastBook walk-in pick an explicit card", () => {
    assert.equal(
      resolveRateCardId({
        agents: [],
        rateCards: cards,
        explicitCardId: "agt",
        profile: "walk_in",
      }),
      "agt",
    );
  });

  it("defaults walk-in to WALKIN when that card exists", () => {
    assert.equal(
      resolveRateCardId({ agents: [], rateCards: cards, profile: "walk_in" }),
      "walk",
    );
    assert.equal(defaultRateCardIdForProfile(cards, "walk_in"), "walk");
  });

  it("defaults walk-in to personal then PUBLIC when WALKIN is missing", () => {
    const noWalk = cards.filter((c) => c.code !== "WALKIN");
    assert.equal(
      resolveRateCardId({
        agents: [],
        rateCards: [
          ...noWalk,
          card({ id: "per", code: "FIT", name: "FIT", kind: "personal" }),
        ],
        profile: "walk_in",
      }),
      "per",
    );
    assert.equal(
      resolveRateCardId({ agents: [], rateCards: noWalk, profile: "walk_in" }),
      "pub",
    );
  });

  it("defaults corporate to CORP else PUBLIC", () => {
    assert.equal(
      resolveRateCardId({ agents: [], rateCards: cards, profile: "corporate" }),
      "corp",
    );
    assert.equal(
      resolveRateCardId({
        agents: [],
        rateCards: cards.filter((c) => c.code !== "CORP"),
        profile: "corporate",
      }),
      "pub",
    );
  });

  it("uses the agent linked card when no explicit pick", () => {
    assert.equal(
      resolveRateCardId({
        agents: [agent({ id: "a1", name: "Soul", code: "SOUL", rateCardId: "agt" })],
        rateCards: cards,
        agentId: "a1",
        profile: "agent",
      }),
      "agt",
    );
  });
});

describe("agentsAssignedToCard", () => {
  it("counts only agents with a live link, not unlinked PUBLIC fallback", () => {
    const linked = agent({ id: "a1", name: "Soul", code: "SOUL", rateCardId: "agt" });
    const unlinked: Agent = {
      ...agent({ id: "a2", name: "New Co", code: "NEW", rateCardId: "pub" }),
      rateCardIds: [],
      rateCardLinked: false,
    };
    const multi: Agent = {
      ...agent({ id: "a3", name: "Dual", code: "DUAL", rateCardId: "agt" }),
      rateCardIds: ["agt", "pub"],
    };
    assert.deepEqual(
      agentsAssignedToCard([linked, unlinked], "pub").map((a) => a.id),
      [],
    );
    assert.deepEqual(
      agentsAssignedToCard([linked, unlinked], "agt").map((a) => a.id),
      ["a1"],
    );
    assert.deepEqual(
      agentsAssignedToCard([linked, multi], "pub").map((a) => a.id),
      ["a3"],
    );
  });
});
