/**
 * Stay / department bill body. Empty Room / Food / Bar / Cafe / Conference
 * sections are omitted so a room-only stay never prints unused bars.
 */
import type { FolioLine } from "./front-office-store";
import type { StayFnbOrder } from "./stay-logistics-remote";
import type { PaperDept } from "./paper-numbers";
import { withOccupancyLabel } from "./stay-occupancy";

export type BillDeptId =
  | "room"
  | "food"
  | "bar"
  | "cafe"
  | "conference"
  | "laundry"
  | "minibar"
  | "transport"
  | "other";

export type RoomBillRow = {
  name: string;
  roomLabel: string;
  checkIn: string;
  checkOut: string;
  nationality: string;
  nights: number;
  rate: number;
  amount: number;
};

export function roomNoWithCategory(
  roomNumber?: string | null,
  category?: string | null,
): string {
  const no = (roomNumber ?? "").trim();
  const cat = (category ?? "").trim();
  if (no && cat) return `${no} · ${cat}`;
  return no || cat || "—";
}

/** Fast Book stamps extra rooms as `Name · #2`. Room number lives on the Room column. */
export function stripStayRoomIndexSuffix(name: string): string {
  return name.replace(/\s*[·•]\s*#\d+\s*$/u, "").trim();
}

/** Guest Details on the hotel bill: one mention per party name, no room index. */
export function billGuestDetails(
  names: Array<string | null | undefined>,
  fallback = "—",
): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const cleaned = stripStayRoomIndexSuffix((raw ?? "").trim());
    if (!cleaned) continue;
    const key = cleaned.toLocaleLowerCase("en");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out.join(", ") || fallback;
}

export type ItemBillRow = {
  name: string;
  qty: number;
  rate: number;
  amount: number;
};

export type BillSection =
  | { id: "room"; title: "Room"; dept: "R"; roomRows: RoomBillRow[] }
  | { id: Exclude<BillDeptId, "room">; title: string; dept: PaperDept | null; items: ItemBillRow[] };

export type MealPrintRates = {
  breakfast: number;
  lunch: number;
  dinner: number;
};

export type StayBillContext = {
  guestName: string;
  checkIn: string;
  checkOut: string;
  nationality: string;
  nights: number;
  roomNumber?: string | null;
  roomCategory?: string | null;
  adults?: number | null;
  pax?: number;
  mealRates?: MealPrintRates | null;
};

const MEAL_PLAN_LINE =
  /^(?:meal plan\s+)?(CP|MAP|AP)(?:\s+meal plan)?(?:\s*·\s*\d{4}-\d{2}-\d{2})?$/i;

export function parseMealPlanFolio(
  description: string,
): "CP" | "MAP" | "AP" | null {
  const match = description.trim().match(MEAL_PLAN_LINE);
  const plan = match?.[1]?.toUpperCase();
  if (plan === "CP" || plan === "MAP" || plan === "AP") return plan;
  return null;
}

function mealUnitLabel(count: number, unit: "nights" | "mornings"): string {
  if (unit === "mornings") return count === 1 ? "morning" : "mornings";
  return count === 1 ? "night" : "nights";
}

export function mealFoodRowName(
  meal: "Breakfast" | "Lunch" | "Dinner",
  pax: number,
  rate: number,
  count: number,
  unit: "nights" | "mornings",
): string {
  const rateText = Number.isInteger(rate) ? String(rate) : money2(rate).toFixed(2);
  return `${meal} × ${pax} pax × ${rateText} × ${count} ${mealUnitLabel(count, unit)}`;
}

const MEAL_FOOD_ROW =
  /^(Breakfast|Lunch|Dinner) × (\d+) pax × ([0-9]+(?:\.[0-9]+)?) × (\d+) (night|nights|morning|mornings)$/;

/** Combine identical meal-plan food rows across rooms on a group bill. */
export function mergeMealFoodRows(items: ItemBillRow[]): ItemBillRow[] {
  const out: ItemBillRow[] = [];
  const index = new Map<string, number>();
  for (const row of items) {
    const parsed = row.name.match(MEAL_FOOD_ROW);
    if (!parsed) {
      out.push(row);
      continue;
    }
    const meal = parsed[1] as "Breakfast" | "Lunch" | "Dinner";
    const rate = Number(parsed[3]);
    const count = Number(parsed[4]);
    const unit = parsed[5]?.startsWith("morning") ? "mornings" : "nights";
    const key = `${meal}|${rate}|${count}|${unit}`;
    const at = index.get(key);
    if (at == null) {
      index.set(key, out.length);
      out.push({ ...row });
      continue;
    }
    const prev = out[at]!;
    const prevPax = Number(prev.name.match(MEAL_FOOD_ROW)?.[2] ?? 0);
    const nextPax = prevPax + Number(parsed[2]);
    prev.qty += row.qty;
    prev.amount = money2(prev.amount + row.amount);
    prev.name = mealFoodRowName(meal, nextPax, rate, count, unit);
  }
  return out;
}

function allocateMealShare(
  posted: number,
  weight: number,
  weightTotal: number,
  last: boolean,
  allocated: number,
): number {
  if (last) return money2(posted - allocated);
  if (weightTotal <= 0) return 0;
  return money2((posted * weight) / weightTotal);
}

function mealPlanFoodRows(input: {
  lines: FolioLine[];
  pax: number;
  rates?: MealPrintRates | null;
}): ItemBillRow[] {
  const nights = { breakfast: 0, lunch: 0, dinner: 0 };
  let postedNet = 0;
  let postedTotal = 0;
  for (const line of input.lines) {
    const plan = parseMealPlanFolio(line.description);
    if (!plan) continue;
    postedNet = money2(postedNet + line.netAmount);
    postedTotal = money2(postedTotal + line.totalAmount);
    if (plan === "CP" || plan === "MAP" || plan === "AP") nights.breakfast += 1;
    if (plan === "AP") nights.lunch += 1;
    if (plan === "MAP" || plan === "AP") nights.dinner += 1;
  }
  if (postedTotal === 0 && postedNet === 0) return [];
  const pax = Math.max(1, Math.floor(input.pax || 1));
  const rates = input.rates ?? { breakfast: 0, lunch: 0, dinner: 0 };
  const parts: Array<{
    meal: "Breakfast" | "Lunch" | "Dinner";
    count: number;
    unit: "nights" | "mornings";
    rate: number;
    weight: number;
  }> = [];
  if (nights.breakfast > 0) {
    parts.push({
      meal: "Breakfast",
      count: nights.breakfast,
      unit: "mornings",
      rate: rates.breakfast,
      weight: Math.max(0, rates.breakfast) * pax * nights.breakfast,
    });
  }
  if (nights.lunch > 0) {
    parts.push({
      meal: "Lunch",
      count: nights.lunch,
      unit: "nights",
      rate: rates.lunch,
      weight: Math.max(0, rates.lunch) * pax * nights.lunch,
    });
  }
  if (nights.dinner > 0) {
    parts.push({
      meal: "Dinner",
      count: nights.dinner,
      unit: "nights",
      rate: rates.dinner,
      weight: Math.max(0, rates.dinner) * pax * nights.dinner,
    });
  }
  if (parts.length === 0) return [];
  let weightTotal = parts.reduce((sum, part) => sum + part.weight, 0);
  if (weightTotal <= 0) {
    for (const part of parts) part.weight = pax * part.count;
    weightTotal = parts.reduce((sum, part) => sum + part.weight, 0);
    for (const part of parts) {
      part.rate = money2(postedNet / Math.max(1, weightTotal));
    }
  }
  const rows: ItemBillRow[] = [];
  let allocated = 0;
  parts.forEach((part, i) => {
    const amount = allocateMealShare(
      postedTotal,
      part.weight,
      weightTotal,
      i === parts.length - 1,
      allocated,
    );
    allocated = money2(allocated + amount);
    const rate =
      part.rate > 0
        ? money2(part.rate)
        : money2(amount / Math.max(1, pax * part.count));
    rows.push({
      name: mealFoodRowName(part.meal, pax, rate, part.count, part.unit),
      qty: pax * part.count,
      rate,
      amount,
    });
  });
  return rows;
}

const SECTION_TITLE: Record<BillDeptId, string> = {
  room: "Room",
  food: "Food",
  bar: "Bar",
  cafe: "Cafe",
  conference: "Conference",
  laundry: "Laundry",
  minibar: "Minibar",
  transport: "Transport",
  other: "Other",
};

const SECTION_ORDER: BillDeptId[] = [
  "room",
  "food",
  "bar",
  "cafe",
  "conference",
  "laundry",
  "minibar",
  "transport",
  "other",
];

export function paperDeptForSection(id: BillDeptId): PaperDept | null {
  if (id === "room") return "R";
  if (id === "food") return "F";
  if (id === "bar") return "B";
  if (id === "cafe") return "CA";
  if (id === "conference") return "CF";
  return null;
}

export function classifyPosItem(input: {
  name?: string | null;
  station?: string | null;
  category?: string | null;
  outletLabel?: string | null;
}): Exclude<BillDeptId, "room"> {
  const blob = `${input.category ?? ""} ${input.station ?? ""} ${input.outletLabel ?? ""} ${input.name ?? ""}`.toLowerCase();
  if (/\b(banquet|conference|function|beo|hall)\b/.test(blob) || (input.category ?? "").toLowerCase() === "banquet") {
    return "conference";
  }
  if ((input.category ?? "").toLowerCase() === "cafe" || /\b(cafe|café|coffee)\b/.test(blob)) return "cafe";
  if ((input.station ?? "").toLowerCase() === "bar" || (input.category ?? "").toLowerCase() === "bar" || /\bbar\b/.test(blob)) {
    return "bar";
  }
  return "food";
}

export function classifyFolioCharge(line: Pick<FolioLine, "kind" | "description">): BillDeptId {
  if (line.kind === "room") return "room";
  if (line.kind === "laundry") return "laundry";
  if (line.kind === "minibar") return "minibar";
  if (line.kind === "transport") return "transport";
  if (line.kind === "fb") {
    return classifyPosItem({ name: line.description });
  }
  const desc = (line.description ?? "").toLowerCase();
  if (/\b(banquet|conference|function)\b/.test(desc)) return "conference";
  return "other";
}

function money2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function buildStayBillSections(input: {
  stay: StayBillContext;
  lines: FolioLine[];
  fnbOrders?: StayFnbOrder[] | null;
}): BillSection[] {
  const chargeLines = input.lines.filter((l) => !l.voided && l.kind !== "payment");
  const roomRows: RoomBillRow[] = [];
  const items = new Map<Exclude<BillDeptId, "room">, ItemBillRow[]>();

  const pushItem = (dept: Exclude<BillDeptId, "room">, row: ItemBillRow) => {
    const list = items.get(dept) ?? [];
    list.push(row);
    items.set(dept, list);
  };

  const usedFolioFb = new Set<string>();
  const fnb = input.fnbOrders ?? [];

  for (const order of fnb) {
    for (const item of order.items) {
      if (item.voided) continue;
      const dept = classifyPosItem({
        name: item.name,
        station: item.station,
        category: item.category,
        outletLabel: order.outletLabel,
      });
      pushItem(dept, {
        name: item.name,
        qty: item.qty,
        rate: money2(item.netUnit),
        amount: money2(item.lineNet),
      });
      if (order.folioLineId) usedFolioFb.add(order.folioLineId);
    }
  }

  const mealPlanLines: FolioLine[] = [];
  for (const line of chargeLines) {
    const dept = classifyFolioCharge(line);
    if (dept === "food" && parseMealPlanFolio(line.description)) {
      mealPlanLines.push(line);
      continue;
    }
    if (dept === "room") {
      const nights = Math.max(1, input.stay.nights || 1);
      roomRows.push({
        name: stripStayRoomIndexSuffix(input.stay.guestName) || input.stay.guestName,
        roomLabel: withOccupancyLabel(
          roomNoWithCategory(input.stay.roomNumber, input.stay.roomCategory),
          input.stay.adults,
        ),
        checkIn: input.stay.checkIn,
        checkOut: input.stay.checkOut,
        nationality: input.stay.nationality || "—",
        nights,
        rate: money2(line.netAmount / nights),
        amount: money2(line.totalAmount),
      });
      continue;
    }
    if (dept === "food" || dept === "bar" || dept === "cafe" || dept === "conference") {
      if (line.kind === "fb" && usedFolioFb.has(line.id)) continue;
      pushItem(dept, {
        name: line.description.trim() || SECTION_TITLE[dept],
        qty: 1,
        rate: money2(line.netAmount),
        amount: money2(line.totalAmount),
      });
      continue;
    }
    pushItem(dept, {
      name: line.description.trim() || SECTION_TITLE[dept],
      qty: 1,
      rate: money2(line.netAmount),
      amount: money2(line.totalAmount),
    });
  }

  for (const row of mealPlanFoodRows({
    lines: mealPlanLines,
    pax: input.stay.pax ?? 1,
    rates: input.stay.mealRates,
  })) {
    pushItem("food", row);
  }

  const sections: BillSection[] = [];
  for (const id of SECTION_ORDER) {
    if (id === "room") {
      if (roomRows.length > 0) sections.push({ id: "room", title: "Room", dept: "R", roomRows });
      continue;
    }
    const rows = items.get(id) ?? [];
    if (rows.length === 0) continue;
    sections.push({
      id,
      title: SECTION_TITLE[id],
      dept: paperDeptForSection(id),
      items: rows,
    });
  }
  return sections;
}

export function inferPosPaperDept(
  lines: { name: string; station?: string | null; category?: string | null }[],
  tableLabel?: string | null,
): PaperDept {
  const counts: Record<"food" | "bar" | "cafe" | "conference", number> = {
    food: 0,
    bar: 0,
    cafe: 0,
    conference: 0,
  };
  for (const line of lines) {
    const dept = classifyPosItem({ ...line, outletLabel: tableLabel });
    if (dept === "bar" || dept === "cafe" || dept === "conference" || dept === "food") counts[dept] += 1;
  }
  const ranked = (Object.entries(counts) as [keyof typeof counts, number][]).sort((a, b) => b[1] - a[1]);
  const top = ranked[0];
  if (!top || top[1] === 0) return "F";
  return paperDeptForSection(top[0]) ?? "F";
}
