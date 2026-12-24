import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stayExtraBedNightNet, useCommercialStore, type RateCard, type RateCell } from "./commercial-store";

const meals = {
  breakfastAdult: null,
  breakfastChild: null,
  lunchAdult: null,
  lunchChild: null,
  dinnerAdult: null,
  dinnerChild: null,
};

const card: RateCard = {
  id: "card-public",
  code: "PUBLIC",
  name: "Public",
  kind: "public",
  active: true,
  mealCosts: meals,
};

function epCell(extraNet: number): RateCell {
  return {
    rateCardId: card.id,
    roomTypeId: "rt-deluxe",
    typeCode: "deluxe_doubl",
    season: "peak",
    mealPlan: "EP",
    netAmount: 2100,
    doubleNet: 2100,
    singleNet: 2100,
    extraNet,
    childNet: 600,
    derived: false,
    custom: false,
  };
}

describe("stayExtraBedNightNet", () => {
  it("charges the rate-card Extra band, not the old Nu 1500 default", () => {
    useCommercialStore.setState({
      cardsLoaded: true,
      rateCards: [card],
      cells: [epCell(1800)],
      season: "peak",
      agents: [],
      propertyMealRates: { cp: 450, map: 950, ap: 1450, extraBed: 1500 },
    });
    assert.equal(
      stayExtraBedNightNet({ rateCardId: card.id, typeCode: "deluxe_doubl" }),
      1800,
    );
  });

  it("uses the hotel extra-bed rate when the card Extra is zero", () => {
    useCommercialStore.setState({
      cardsLoaded: true,
      rateCards: [card],
      cells: [epCell(0)],
      season: "peak",
      agents: [],
      propertyMealRates: { cp: 450, map: 950, ap: 1450, extraBed: 1800 },
    });
    assert.equal(
      stayExtraBedNightNet({ rateCardId: card.id, typeCode: "deluxe_doubl" }),
      1800,
    );
  });
});
