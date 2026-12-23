import assert from "node:assert/strict";
import { test } from "node:test";
import {
  customPlanMealNet,
  EMPTY_MEAL_COSTS,
  mealNetPerNight,
  mealsForPlan,
  occupancyNet,
  quoteRoomNight,
} from "./meal-quote.js";

const epRow = { doubleNet: 1800, singleNet: 1600, extraNet: 800, childNet: 0 };
const mapRow = { doubleNet: 3000, singleNet: 2300, extraNet: 1300, childNet: 400 };

test("occupancyNet picks single/double and adds extra + child bands", () => {
  assert.equal(occupancyNet(epRow, 1), 1600);
  assert.equal(occupancyNet(epRow, 2), 1800);
  assert.equal(occupancyNet(epRow, 3), 2600);
  assert.equal(occupancyNet(mapRow, 2, 1), 3400);
  assert.equal(occupancyNet(epRow, 0), 0);
});

test("custom MAP row: meal line = plan row − EP row for real pax", () => {
  assert.equal(customPlanMealNet({ plan: mapRow, ep: epRow, adults: 2 }), 1200);
  assert.equal(customPlanMealNet({ plan: mapRow, ep: epRow, adults: 1 }), 700);
  assert.equal(customPlanMealNet({ plan: mapRow, ep: epRow, adults: 3, children: 1 }), 2100);
});

test("custom plan row below EP never posts a negative meal line", () => {
  const cheap = { doubleNet: 1500, singleNet: 1500, extraNet: 500, childNet: 0 };
  assert.equal(customPlanMealNet({ plan: cheap, ep: epRow, adults: 2 }), 0);
});

const property = { cp: 450, map: 950, ap: 1450 };
const card = {
  breakfastAdult: 400,
  breakfastChild: 200,
  lunchAdult: 600,
  lunchChild: null,
  dinnerAdult: 700,
  dinnerChild: 350,
};

test("MAP is breakfast + dinner; AP adds lunch", () => {
  assert.deepEqual(mealsForPlan("EP"), []);
  assert.deepEqual(mealsForPlan("CP"), ["breakfast"]);
  assert.deepEqual(mealsForPlan("MAP"), ["breakfast", "dinner"]);
  assert.deepEqual(mealsForPlan("AP"), ["breakfast", "lunch", "dinner"]);
});

test("card component costs multiply by adults and children", () => {
  const q = mealNetPerNight({ plan: "MAP", adults: 2, children: 1, cardCosts: card, propertyRates: property });
  assert.equal(q.source, "card");
  // breakfast 2×400 + 1×200 = 1000 ; dinner 2×700 + 1×350 = 1750
  assert.equal(q.total, 2750);
});

test("blank child price falls back to the adult price", () => {
  const q = mealNetPerNight({ plan: "AP", adults: 1, children: 1, cardCosts: card, propertyRates: property });
  // breakfast 400+200, lunch 600+600, dinner 700+350
  assert.equal(q.total, 2850);
});

test("incomplete card costs use the property per-guest plan rate", () => {
  const partial = { ...EMPTY_MEAL_COSTS, breakfastAdult: 400 };
  const q = mealNetPerNight({ plan: "MAP", adults: 2, cardCosts: partial, propertyRates: property });
  assert.equal(q.source, "property");
  assert.equal(q.total, 1900);
  const cp = mealNetPerNight({ plan: "CP", adults: 2, cardCosts: partial, propertyRates: property });
  assert.equal(cp.source, "card");
  assert.equal(cp.total, 800);
});

test("quoteRoomNight adds room, extra beds and meals", () => {
  const q = quoteRoomNight({
    roomNet: 5900,
    plan: "MAP",
    adults: 2,
    children: 1,
    extraBeds: 1,
    extraBedNet: 1500,
    cardCosts: card,
    propertyRates: property,
  });
  assert.equal(q.room, 5900);
  assert.equal(q.extraBeds, 1500);
  assert.equal(q.meals.total, 2750);
  assert.equal(q.total, 10150);
  const ep = quoteRoomNight({ roomNet: 5900, plan: "EP", adults: 2, propertyRates: property });
  assert.equal(ep.total, 5900);
});
