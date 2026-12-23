/**
 * Room-night quote = room band net + meal components per guest.
 * Meal plans are built from parts (Bhutan desk norm):
 *   EP = room only · CP = breakfast · MAP = breakfast + dinner · AP = breakfast + lunch + dinner.
 * A rate card's component costs win when every component the plan needs has an
 * adult price; otherwise the property's per-guest plan rate applies.
 */

export type MealPlanCode = "EP" | "CP" | "MAP" | "AP";
export type MealComponent = "breakfast" | "lunch" | "dinner";

export type MealComponentCosts = {
  breakfastAdult: number | null;
  breakfastChild: number | null;
  lunchAdult: number | null;
  lunchChild: number | null;
  dinnerAdult: number | null;
  dinnerChild: number | null;
};

/** Property-level per-guest nightly add-on for each plan (fallback). */
export type PropertyMealPlanRates = { cp: number; map: number; ap: number };

export const EMPTY_MEAL_COSTS: MealComponentCosts = {
  breakfastAdult: null,
  breakfastChild: null,
  lunchAdult: null,
  lunchChild: null,
  dinnerAdult: null,
  dinnerChild: null,
};

export function mealsForPlan(plan: MealPlanCode): MealComponent[] {
  if (plan === "CP") return ["breakfast"];
  if (plan === "MAP") return ["breakfast", "dinner"];
  if (plan === "AP") return ["breakfast", "lunch", "dinner"];
  return [];
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function clampCount(n: number | null | undefined): number {
  const v = Math.floor(Number(n) || 0);
  return v > 0 ? v : 0;
}

export type MealNightQuote = {
  plan: MealPlanCode;
  source: "card" | "property" | "none";
  components: { meal: MealComponent; adult: number; child: number; total: number }[];
  total: number;
};

/** Meal cost for one night. Child price blank on the card = adult price. */
export function mealNetPerNight(input: {
  plan: MealPlanCode;
  adults: number;
  children?: number;
  cardCosts?: MealComponentCosts | null;
  propertyRates: PropertyMealPlanRates;
}): MealNightQuote {
  const plan = input.plan;
  const meals = mealsForPlan(plan);
  const adults = clampCount(input.adults);
  const children = clampCount(input.children);
  if (meals.length === 0 || adults + children === 0) {
    return { plan, source: "none", components: [], total: 0 };
  }
  const costs = input.cardCosts ?? EMPTY_MEAL_COSTS;
  const cardComplete = meals.every((m) => costs[`${m}Adult`] != null);
  if (cardComplete) {
    const components = meals.map((meal) => {
      const adultPrice = Number(costs[`${meal}Adult`]);
      const childPrice = Number(costs[`${meal}Child`] ?? adultPrice);
      const adult = round2(adultPrice * adults);
      const child = round2(childPrice * children);
      return { meal, adult, child, total: round2(adult + child) };
    });
    return {
      plan,
      source: "card",
      components,
      total: round2(components.reduce((s, c) => s + c.total, 0)),
    };
  }
  const perPax = plan === "CP" ? input.propertyRates.cp : plan === "MAP" ? input.propertyRates.map : input.propertyRates.ap;
  const total = round2(Math.max(0, Number(perPax) || 0) * (adults + children));
  return { plan, source: "property", components: [], total };
}

/** One rate-card row: room nets per occupancy band. */
export type CardBandNets = {
  doubleNet: number;
  singleNet: number;
  extraNet: number;
  childNet: number;
};

/** Card net for real pax: 1 adult = single, 2+ = double plus extra band per adult beyond 2, child band per child. */
export function occupancyNet(bands: CardBandNets, adults: number, children = 0): number {
  const a = clampCount(adults);
  const c = clampCount(children);
  const base = a >= 2 ? bands.doubleNet : a === 1 ? bands.singleNet : 0;
  const extras = Math.max(0, a - 2) * bands.extraNet;
  return round2(Math.max(0, base) + Math.max(0, extras) + c * Math.max(0, bands.childNet));
}

/**
 * Meal portion of a custom CP/MAP/AP card row (agent contracts that are not EP + meals):
 * the folio keeps the EP room line, so meals = plan row − EP row for the same pax. Never negative.
 */
export function customPlanMealNet(input: {
  plan: CardBandNets;
  ep: CardBandNets;
  adults: number;
  children?: number;
}): number {
  const diff =
    occupancyNet(input.plan, input.adults, input.children) -
    occupancyNet(input.ep, input.adults, input.children);
  return round2(Math.max(0, diff));
}

export type RoomNightQuote = {
  room: number;
  extraBeds: number;
  meals: MealNightQuote;
  total: number;
};

/**
 * One night's net (before SC / GST): room band + extra beds + meals.
 * `roomNet` is the card's room-only band for the occupancy (single/double).
 */
export function quoteRoomNight(input: {
  roomNet: number;
  plan: MealPlanCode;
  adults: number;
  children?: number;
  extraBeds?: number;
  extraBedNet?: number;
  cardCosts?: MealComponentCosts | null;
  propertyRates: PropertyMealPlanRates;
}): RoomNightQuote {
  const room = round2(Math.max(0, Number(input.roomNet) || 0));
  const extraBeds = round2(clampCount(input.extraBeds) * Math.max(0, Number(input.extraBedNet) || 0));
  const meals = mealNetPerNight({
    plan: input.plan,
    adults: input.adults,
    children: input.children,
    cardCosts: input.cardCosts,
    propertyRates: input.propertyRates,
  });
  return { room, extraBeds, meals, total: round2(room + extraBeds + meals.total) };
}
