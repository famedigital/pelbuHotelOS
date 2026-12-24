import assert from "node:assert/strict";
import test from "node:test";
import {
  rateCardCloneLabel,
  rateCardCloneSources,
  type RateCard,
} from "./commercial-store";

function card(partial: Pick<RateCard, "id" | "code" | "name" | "active">): RateCard {
  return {
    kind: "custom",
    mealCosts: {
      breakfastAdult: null,
      breakfastChild: null,
      lunchAdult: null,
      lunchChild: null,
      dinnerAdult: null,
      dinnerChild: null,
    },
    ...partial,
  };
}

test("clone sources keep off cards after on cards", () => {
  const sources = rateCardCloneSources([
    card({ id: "2", code: "OLD", name: "Last year", active: false }),
    card({ id: "1", code: "PUBLIC", name: "Public", active: true }),
    card({ id: "3", code: "AGT", name: "Agent", active: true }),
  ]);
  assert.deepEqual(
    sources.map((c) => c.code),
    ["AGT", "PUBLIC", "OLD"],
  );
  assert.equal(rateCardCloneLabel(sources[2]!), "OLD · Last year · off");
  assert.equal(rateCardCloneLabel(sources[0]!), "AGT · Agent");
  assert.equal(rateCardCloneLabel(sources[2]!, { codeOnly: true }), "OLD · off");
});
