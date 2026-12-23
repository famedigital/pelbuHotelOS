/** Stay logistics captured once in StayHub and read by every department sheet (kitchen, HK, FO, F&B). */
import { mealsForPlan, type MealPlanCode } from "../rates/meal-quote.js";

export const DIET_TAGS = [
  "vegetarian",
  "vegan",
  "jain",
  "halal",
  "gluten_free",
  "dairy_free",
  "no_pork",
  "no_beef",
  "no_egg",
  "nut_allergy",
  "seafood_allergy",
] as const;
export type DietTag = (typeof DIET_TAGS)[number];

export const DIET_TAG_LABEL: Record<DietTag, string> = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  jain: "Jain",
  halal: "Halal",
  gluten_free: "Gluten-free",
  dairy_free: "Dairy-free",
  no_pork: "No pork",
  no_beef: "No beef",
  no_egg: "No egg",
  nut_allergy: "Nut allergy",
  seafood_allergy: "Seafood allergy",
};

/** Allergies are safety-critical on kitchen paper — printed first and highlighted. */
export const ALLERGY_TAGS: ReadonlySet<DietTag> = new Set<DietTag>(["nut_allergy", "seafood_allergy"]);

export function isDietTag(v: string): v is DietTag {
  return (DIET_TAGS as readonly string[]).includes(v);
}

/** Dedupe, drop unknown values and keep the canonical order (allergies first). */
export function normalizeDietTags(tags: readonly string[]): DietTag[] {
  const set = new Set(tags.filter(isDietTag));
  const ordered = DIET_TAGS.filter((t) => set.has(t));
  return [...ordered.filter((t) => ALLERGY_TAGS.has(t)), ...ordered.filter((t) => !ALLERGY_TAGS.has(t))];
}

/** One line for kitchen paper: "Nut allergy · Vegetarian — no cashew in curry". Empty when nothing recorded. */
export function dietSummary(tags: readonly string[], allergyNote?: string | null): string {
  const labels = normalizeDietTags(tags).map((t) => DIET_TAG_LABEL[t]);
  const note = allergyNote?.trim() ?? "";
  if (labels.length === 0) return note;
  return note ? `${labels.join(" · ")} — ${note}` : labels.join(" · ");
}

export function hasAllergy(tags: readonly string[], allergyNote?: string | null): boolean {
  return normalizeDietTags(tags).some((t) => ALLERGY_TAGS.has(t)) || /allerg/i.test(allergyNote ?? "");
}

/** "HH:MM" 24h, or empty. */
export function normalizeClockTime(v: string | null | undefined): string {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(v ?? "");
  if (!m) return "";
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return "";
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export type PaxCount = { adults: number; children: number; known: boolean };

/** Recorded pax, else room occupancy default (2 adults) flagged as unknown so paper can mark it "est.". */
export function stayPaxCount(adults: number | null | undefined, children: number | null | undefined, defaultAdults = 2): PaxCount {
  const a = Number.isFinite(adults ?? NaN) ? Math.max(0, Math.trunc(adults as number)) : null;
  const c = Number.isFinite(children ?? NaN) ? Math.max(0, Math.trunc(children as number)) : null;
  if (a == null && c == null) return { adults: defaultAdults, children: 0, known: false };
  const total = (a ?? 0) + (c ?? 0);
  if (total === 0) return { adults: defaultAdults, children: 0, known: false };
  return { adults: a ?? 0, children: c ?? 0, known: true };
}

export type MealCovers = { breakfast: number; lunch: number; dinner: number };

function includes(plan: MealPlanCode, meal: "breakfast" | "lunch" | "dinner"): number {
  return mealsForPlan(plan).includes(meal) ? 1 : 0;
}

/**
 * Covers one stay generates on `date`, using that night's plan for dinner and the previous night's
 * plan for breakfast (a guest eats breakfast the morning after a CP/MAP/AP night, including checkout day).
 * Lunch follows the night's plan and is skipped on the checkout day.
 */
export function stayCoversOn(input: {
  date: string;
  checkIn: string;
  checkOut: string;
  pax: number;
  planForNight: (night: string) => MealPlanCode;
}): MealCovers {
  const { date, checkIn, checkOut, pax } = input;
  if (pax <= 0 || date < checkIn || date > checkOut) return { breakfast: 0, lunch: 0, dinner: 0 };
  const prevNight = shiftDate(date, -1);
  const morningPlan = prevNight >= checkIn ? input.planForNight(prevNight) : null;
  const nightPlan = date < checkOut ? input.planForNight(date) : null;
  return {
    breakfast: morningPlan ? includes(morningPlan, "breakfast") * pax : 0,
    lunch: nightPlan ? includes(nightPlan, "lunch") * pax : 0,
    dinner: nightPlan ? includes(nightPlan, "dinner") * pax : 0,
  };
}

function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}
