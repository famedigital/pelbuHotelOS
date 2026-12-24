import { create } from "zustand";
import {
  cleanAgentDisplayName,
  customPlanMealNet,
  DEFAULT_GST_RATE,
  mealNetPerNight,
  type MealComponentCosts,
  type PropertyMealPlanRates,
} from "@hos-v2/domain";
import { apiGet, newIdempotencyKey, runCommand, runCommandRaw, sessionPropertyId } from "./api";
import { setPropertyTaxPolicy } from "./property-tax-policy";
import { useSettingsStore } from "./settings-store";
import { groupAgentLinks } from "./rate-card-assign";
import { pickExtraBedNet } from "./extra-bed-plans";
import {
  setTenantRoomTypeNets,
  subscribeTenantRoomTypes,
  tenantRoomTypes,
} from "./rate-sheet-inventory";

export type MealPlan = "EP" | "CP" | "MAP" | "AP";
export type Season = "peak" | "lean";
/** @deprecated Prefer scOn / gstOn + inclusive display toggles */
export type EntryMode = "net" | "sc_incl" | "all_in";
export type RateCardKind = "public" | "personal" | "agent" | "mou" | "custom";

const SC_RATE = 0.1;
const GST_RATE = DEFAULT_GST_RATE;
const MEAL_PLANS: MealPlan[] = ["EP", "CP", "MAP", "AP"];
const SEASONS: Season[] = ["peak", "lean"];

export type RoomTypeCode =
  | "deluxe_queen"
  | "deluxe_king"
  | "deluxe_twin"
  | "suite"
  | (string & {});

/** @deprecated Use RateCard.id — kept for gradual call-site migration */
export type RatePlanCode = string;

export type MealCosts = MealComponentCosts;

export type RateCard = {
  id: string;
  code: string;
  name: string;
  kind: RateCardKind;
  active: boolean;
  /** Breakfast / lunch / dinner per guest; null = use property meal-plan rate. */
  mealCosts: MealCosts;
};

/** Occupancy / add-on band on a rate card cell */
export type OccupancyBand = "double" | "single" | "extra" | "child";

export type RateCell = {
  rateCardId: string;
  roomTypeId: string;
  typeCode: RoomTypeCode;
  season: Season;
  mealPlan: MealPlan;
  /** @deprecated Prefer doubleNet — kept for Fast Book / Partner pickup */
  netAmount: number;
  /** 2 adults (room + plan meals for 2) */
  doubleNet: number;
  /** 1 adult */
  singleNet: number;
  /** Extra bed (+1 adult meals on the plan) */
  extraNet: number;
  /** Child sharing (child meals on the plan) */
  childNet: number;
  /** True for CP/MAP/AP computed as EP room net + meal costs. */
  derived: boolean;
  /** True for a CP/MAP/AP row typed on the card (agent contract rate), overriding EP + meals. */
  custom: boolean;
};

export type RoomTypeOption = { id: string; code: RoomTypeCode; name: string };

export function cellBandNet(cell: RateCell, band: OccupancyBand): number {
  if (band === "single") return cell.singleNet;
  if (band === "extra") return cell.extraNet;
  if (band === "child") return cell.childNet;
  return cell.doubleNet ?? cell.netAmount;
}

export type Agent = {
  id: string;
  name: string;
  code: string;
  contact: string;
  creditLimit: number;
  /** Open agent-folio balance (server ledger). */
  usedCredit: number;
  /** Unapplied receipts held on account. */
  onAccount: number;
  termsDays: number;
  /** Default linked card (first open link); falls back to PUBLIC when the agent has no link. */
  rateCardId: string;
  /** Every open card linked to this agent. Empty when unlinked. */
  rateCardIds: string[];
  /** True only when `v2.agent_rate_card_links` has an open row. Unlinked agents still quote PUBLIC. */
  rateCardLinked?: boolean;
  aging: { current: number; d30: number; d60: number; d90: number };
  active: boolean;
  creditHold?: boolean;
  /** National registry status; only `verified` earns the Verified badge. */
  registryStatus?: string | null;
};

type ServerCard = {
  id: string;
  code: string;
  name: string;
  kind: RateCardKind;
  active: boolean;
  mealCosts: MealCosts;
};

type ServerCell = {
  rateCardId: string;
  roomTypeId: string;
  typeCode: string;
  season: Season;
  mealPlan: MealPlan;
  doubleNet: number;
  singleNet: number;
  extraNet: number;
  childNet: number;
};

export type RateCardSnapshot = {
  cards: ServerCard[];
  cells: ServerCell[];
  links: { agentId: string; rateCardId: string; validFrom: string }[];
  propertyMealRates: { cp: number; map: number; ap: number; extraBed: number };
};

type AgentLedgerRow = {
  agentId: string;
  aging: { current: number; d30: number; d60: number; d90: number };
  outstanding: number;
  onAccount: number;
};

type PartnerRow = {
  id: string;
  name: string;
  code: string;
  creditLimit: number;
  creditHold: boolean;
  contact: string;
  status: string;
  registryStatus?: string | null;
};

type Result = { ok: true } | { ok: false; error: string };

type CommercialState = {
  /** Legacy single mode — kept in sync with SC/GST toggles for older call sites */
  entryMode: EntryMode;
  scOn: boolean;
  scInclusive: boolean;
  gstOn: boolean;
  gstInclusive: boolean;
  season: Season;
  mealPlan: MealPlan;
  selectedRateCardId: string;
  /** Server load state for the current property. */
  cardsLoaded: boolean;
  cardsError: string | null;
  rateCards: RateCard[];
  /** EP room cells from the server + derived CP/MAP/AP cells. */
  cells: RateCell[];
  roomTypes: RoomTypeOption[];
  propertyMealRates: PropertyMealPlanRates & { extraBed: number };
  agentLinks: Record<string, string[]>;
  partnerRows: PartnerRow[];
  ledger: Record<string, AgentLedgerRow>;
  agents: Agent[];
  /** True once the server agent list for this property has arrived (even if empty). */
  agentsLoaded: boolean;
  agentsError: string | null;
  setAgentsError: (error: string) => void;
  setEntryMode: (m: EntryMode) => void;
  setScOn: (v: boolean) => Promise<Result>;
  setScInclusive: (v: boolean) => void;
  setGstOn: (v: boolean) => Promise<Result>;
  setGstInclusive: (v: boolean) => void;
  /** Apply DB tax flags after settings snapshot / property save. Skips while a toggle persist is in flight. */
  applyPropertyTaxFlags: (flags: { scOn: boolean; gstOn: boolean }) => void;
  taxPersistInFlight: boolean;
  setSeason: (s: Season) => void;
  setMealPlan: (m: MealPlan) => void;
  selectRateCard: (id: string) => void;
  /** Drop every tenant-scoped row (cards, agents, ledger) before another property loads. */
  resetForProperty: () => void;
  hydrateRateCards: () => Promise<Result>;
  hydrateAgentLedger: () => Promise<Result>;
  setOccupancyRate: (
    rateCardId: string,
    typeCode: RoomTypeCode,
    band: OccupancyBand,
    net: number,
  ) => Promise<Result>;
  /** Remove the custom CP/MAP/AP row for the current season/plan → back to EP + meal costs. */
  clearPlanRate: (rateCardId: string, typeCode: RoomTypeCode) => Promise<Result>;
  setMealCosts: (rateCardId: string, patch: Partial<MealCosts>) => Promise<Result>;
  createRateCard: (input: {
    code: string;
    name: string;
    kind: RateCardKind;
    cloneFromId?: string;
    agentId?: string | null;
  }) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  renameRateCard: (id: string, name: string) => Promise<Result>;
  archiveRateCard: (id: string) => Promise<Result>;
  /**
   * Add a card to the agent. `unlink` closes only that card.
   * `rateCardId` null clears every open link (back to PUBLIC).
   */
  assignAgentRateCard: (
    agentId: string,
    rateCardId: string | null,
    opts?: { unlink?: boolean },
  ) => Promise<Result>;
  /** Replace agents with vault rows from GET /v1/partners/snapshot. */
  hydrateAgents: (rows: PartnerRow[]) => void;
  quoteDisplay: (net: number) => {
    net: number;
    sc: number;
    bst: number;
    total: number;
    input: number;
  };
  shownFromNet: (net: number) => number;
  netFromShown: (shown: number) => number;
  setCreditHold: (agentId: string, hold: boolean) => Promise<Result>;
};

const ZERO_AGING = { current: 0, d30: 0, d60: 0, d90: 0 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function slugifyCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
}

function syncEntryMode(
  scOn: boolean,
  scInclusive: boolean,
  gstInclusive: boolean,
  gstOn: boolean,
): EntryMode {
  if (scOn && scInclusive && gstInclusive && gstOn) return "all_in";
  if (scOn && scInclusive) return "sc_incl";
  return "net";
}

/** Pure tax split from base net (SC 10%; GST on net+SC when enabled). */
export function rateTaxSplit(
  net: number,
  opts: { scOn?: boolean; gstOn?: boolean } = {},
) {
  const scOn = opts.scOn !== false;
  const gstOn = opts.gstOn !== false;
  const base = Math.max(0, Math.round(net));
  const sc = scOn ? Math.round(base * SC_RATE) : 0;
  const gst = gstOn ? Math.round((base + sc) * GST_RATE) : 0;
  return {
    net: base,
    sc,
    gst,
    bst: gst,
    total: base + sc + gst,
  };
}

export function shownPriceFromNet(
  net: number,
  opts: {
    scOn: boolean;
    scInclusive: boolean;
    gstInclusive: boolean;
    gstOn: boolean;
  },
): number {
  const t = rateTaxSplit(net, { scOn: opts.scOn, gstOn: opts.gstOn });
  let n = t.net;
  if (opts.scOn && opts.scInclusive) n += t.sc;
  if (opts.gstOn && opts.gstInclusive) n += t.gst;
  return n;
}

export function netFromShownPrice(
  shown: number,
  opts: {
    scOn: boolean;
    scInclusive: boolean;
    gstInclusive: boolean;
    gstOn: boolean;
  },
): number {
  const raw = Math.max(0, Number(shown) || 0);
  const { scOn, scInclusive, gstInclusive, gstOn } = opts;
  const inclSc = scOn && scInclusive;
  const inclGst = gstOn && gstInclusive;
  if (inclSc && inclGst) return Math.round(raw / (1 + SC_RATE) / (1 + GST_RATE));
  if (inclSc) return Math.round(raw / (1 + SC_RATE));
  if (inclGst) {
    if (scOn) return Math.round(raw / (1 + GST_RATE * (1 + SC_RATE)));
    return Math.round(raw / (1 + GST_RATE));
  }
  return Math.round(raw);
}

/** Meal add-on per band for one night (double = 2 adults, single = 1, extra = +1 adult, child = 1 child). */
export function mealAddForBand(input: {
  plan: MealPlan;
  band: OccupancyBand;
  cardCosts: MealCosts | null | undefined;
  propertyRates: PropertyMealPlanRates;
}): number {
  const pax =
    input.band === "double"
      ? { adults: 2, children: 0 }
      : input.band === "child"
        ? { adults: 0, children: 1 }
        : { adults: 1, children: 0 };
  return mealNetPerNight({
    plan: input.plan,
    adults: pax.adults,
    children: pax.children,
    cardCosts: input.cardCosts,
    propertyRates: input.propertyRates,
  }).total;
}

/**
 * Meal charge for one stay-night: the stay's rate card meal costs (agent link →
 * agency match → PUBLIC) × real adults/children; property per-guest rate when the
 * card is incomplete. Same math as the rate grid and Fast Book preview.
 */
export function stayMealNightNet(input: {
  plan: MealPlan;
  adults?: number | null;
  children?: number | null;
  agencyName?: string | null;
  agentId?: string | null;
  rateCardId?: string | null;
  /** Room type on the stay — needed to honour a custom CP/MAP/AP row on the card. */
  typeCode?: string | null;
}): number {
  if (input.plan === "EP") return 0;
  const s = useCommercialStore.getState();
  const cardId = resolveRateCardId({
    agents: s.agents,
    rateCards: s.rateCards,
    agentId: input.agentId,
    agencyName: input.agencyName,
    explicitCardId: input.rateCardId,
  });
  const card = s.rateCards.find((c) => c.id === cardId);
  const hasAdults = input.adults != null && Number.isFinite(Number(input.adults));
  const hasChildren = input.children != null && Number.isFinite(Number(input.children));
  const adults = hasAdults ? Math.max(0, Math.floor(Number(input.adults))) : hasChildren ? 0 : 1;
  const children = hasChildren ? Math.max(0, Math.floor(Number(input.children))) : 0;
  if (input.typeCode) {
    const planRow = findRateCell(s.cells, cardId, input.typeCode, s.season, input.plan);
    const epRow = findRateCell(s.cells, cardId, input.typeCode, s.season, "EP");
    if (planRow?.custom && epRow) {
      return customPlanMealNet({ plan: planRow, ep: epRow, adults, children });
    }
  }
  return mealNetPerNight({
    plan: input.plan,
    adults,
    children,
    cardCosts: card?.mealCosts,
    propertyRates: s.propertyMealRates,
  }).total;
}

/**
 * Extra-bed nightly net for a stay. Uses the resolved rate card's EP Extra band
 * (room only — MAP/AP Extra on the grid also includes meals). Hotel extra-bed
 * rate fills in when that card has no Extra amount.
 */
export function stayExtraBedNightNet(input: {
  agencyName?: string | null;
  agentId?: string | null;
  rateCardId?: string | null;
  typeCode?: string | null;
}): number {
  const s = useCommercialStore.getState();
  const cardId = resolveRateCardId({
    agents: s.agents,
    rateCards: s.rateCards,
    agentId: input.agentId,
    agencyName: input.agencyName,
    explicitCardId: input.rateCardId,
  });
  const typeCode = input.typeCode?.trim() ?? "";
  const cell =
    typeCode && cardId
      ? findRateCell(s.cells, cardId, typeCode, s.season, "EP") ??
        s.cells.find(
          (c) =>
            c.rateCardId === cardId &&
            c.typeCode === typeCode &&
            c.mealPlan === "EP",
        )
      : undefined;
  return pickExtraBedNet({
    cardExtraNet: cell ? cell.extraNet : null,
    propertyExtraBed: s.propertyMealRates.extraBed,
    ratesLoaded: s.cardsLoaded,
    unloadedFallback: 1500,
  });
}

/** Per-pax breakfast / lunch / dinner nets used on the hotel bill Food rows. */
export function stayMealPrintRates(input: {
  adults?: number | null;
  children?: number | null;
  agencyName?: string | null;
  agentId?: string | null;
  rateCardId?: string | null;
}): { breakfast: number; lunch: number; dinner: number } {
  const s = useCommercialStore.getState();
  const cardId = resolveRateCardId({
    agents: s.agents,
    rateCards: s.rateCards,
    agentId: input.agentId,
    agencyName: input.agencyName,
    explicitCardId: input.rateCardId,
  });
  const card = s.rateCards.find((c) => c.id === cardId);
  const hasAdults = input.adults != null && Number.isFinite(Number(input.adults));
  const hasChildren = input.children != null && Number.isFinite(Number(input.children));
  const adults = hasAdults ? Math.max(0, Math.floor(Number(input.adults))) : hasChildren ? 0 : 1;
  const children = hasChildren ? Math.max(0, Math.floor(Number(input.children))) : 0;
  const pax = Math.max(1, adults + children);
  const quoted = mealNetPerNight({
    plan: "AP",
    adults,
    children,
    cardCosts: card?.mealCosts,
    propertyRates: s.propertyMealRates,
  });
  if (quoted.source === "card") {
    const byMeal = Object.fromEntries(quoted.components.map((c) => [c.meal, c.total]));
    return {
      breakfast: Math.round(((byMeal.breakfast ?? 0) / pax) * 100) / 100,
      lunch: Math.round(((byMeal.lunch ?? 0) / pax) * 100) / 100,
      dinner: Math.round(((byMeal.dinner ?? 0) / pax) * 100) / 100,
    };
  }
  const cp = Math.max(0, Number(s.propertyMealRates.cp) || 0);
  const map = Math.max(0, Number(s.propertyMealRates.map) || 0);
  const ap = Math.max(0, Number(s.propertyMealRates.ap) || 0);
  return {
    breakfast: cp,
    dinner: Math.max(0, Math.round((map - cp) * 100) / 100),
    lunch: Math.max(0, Math.round((ap - map) * 100) / 100),
  };
}

const cellKey = (cardId: string, typeCode: string, season: Season, plan: MealPlan) =>
  `${cardId}|${typeCode}|${season}|${plan}`;

/** Server cells → full grid: EP rows, custom CP/MAP/AP rows as typed, other plans = EP + meal costs. */
function buildCells(
  cards: RateCard[],
  serverCells: ServerCell[],
  propertyRates: PropertyMealPlanRates,
): RateCell[] {
  const out: RateCell[] = [];
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const customByKey = new Map<string, ServerCell>();
  for (const c of serverCells) {
    if (c.mealPlan !== "EP") customByKey.set(cellKey(c.rateCardId, c.typeCode, c.season, c.mealPlan), c);
  }
  for (const c of serverCells) {
    if (c.mealPlan !== "EP") continue;
    const card = cardById.get(c.rateCardId);
    for (const plan of MEAL_PLANS) {
      const custom = plan === "EP" ? undefined : customByKey.get(cellKey(c.rateCardId, c.typeCode, c.season, plan));
      if (custom) {
        out.push({
          rateCardId: c.rateCardId,
          roomTypeId: c.roomTypeId,
          typeCode: c.typeCode,
          season: c.season,
          mealPlan: plan,
          netAmount: custom.doubleNet,
          doubleNet: custom.doubleNet,
          singleNet: custom.singleNet,
          extraNet: custom.extraNet,
          childNet: custom.childNet,
          derived: false,
          custom: true,
        });
        continue;
      }
      const add = (band: OccupancyBand) =>
        plan === "EP"
          ? 0
          : mealAddForBand({ plan, band, cardCosts: card?.mealCosts, propertyRates });
      const doubleNet = Math.round(c.doubleNet + add("double"));
      out.push({
        rateCardId: c.rateCardId,
        roomTypeId: c.roomTypeId,
        typeCode: c.typeCode,
        season: c.season,
        mealPlan: plan,
        netAmount: doubleNet,
        doubleNet,
        singleNet: Math.round(c.singleNet + add("single")),
        extraNet: Math.round(c.extraNet + add("extra")),
        childNet: Math.round(c.childNet + add("child")),
        derived: plan !== "EP",
        custom: false,
      });
    }
  }
  return out;
}

function mapAgents(
  rows: PartnerRow[],
  links: Record<string, string[]>,
  ledger: Record<string, AgentLedgerRow>,
  cards: RateCard[],
): Agent[] {
  const publicId = cards.find((c) => c.kind === "public" && c.active)?.id ?? "";
  return rows.map((row) => {
    const led = ledger[row.id];
    const rateCardIds = links[row.id] ?? [];
    return {
      id: row.id,
      name: cleanAgentDisplayName(row.name) || row.name,
      code: row.code,
      contact: row.contact,
      creditLimit: row.creditLimit,
      usedCredit: led?.outstanding ?? 0,
      onAccount: led?.onAccount ?? 0,
      termsDays: 30,
      rateCardId: rateCardIds[0] ?? publicId,
      rateCardIds,
      rateCardLinked: rateCardIds.length > 0,
      aging: led?.aging ?? ZERO_AGING,
      active:
        row.status !== "rejected" &&
        row.status !== "suspended" &&
        row.registryStatus !== "rejected" &&
        row.registryStatus !== "suspended",
      creditHold: row.creditHold,
      registryStatus: row.registryStatus ?? null,
    };
  });
}

async function persistPropertyTaxFlags(flags: {
  scOn: boolean;
  gstOn: boolean;
}): Promise<Result> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active property selected" };
  const settings = useSettingsStore.getState();
  const scRate = flags.scOn ? (settings.scRate > 0 ? settings.scRate : SC_RATE) : 0;
  const res = await runCommandRaw<{
    scRate: number;
    gstRate: number;
    gstEnabled: boolean;
  }>("settings.updateProperty", {
    propertyId,
    scRate,
    gstRate: flags.gstOn ? DEFAULT_GST_RATE : 0,
    gstEnabled: flags.gstOn,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) {
    console.error("[commercial] tax flag persist failed", {
      propertyId,
      scOn: flags.scOn,
      gstOn: flags.gstOn,
      error: res.error,
    });
    return { ok: false, error: res.error };
  }
  useSettingsStore.getState().updateFiscal({
    scEnabled: res.data.scRate > 0,
    scRate: res.data.scRate > 0 ? res.data.scRate : settings.scRate,
    bstEnabled: Boolean(res.data.gstEnabled),
    bstRate: DEFAULT_GST_RATE,
  });
  return { ok: true };
}

export const useCommercialStore = create<CommercialState>((set, get) => {
  const applySnapshot = (snap: RateCardSnapshot) => {
    const rateCards: RateCard[] = snap.cards.map((c) => ({ ...c }));
    const propertyMealRates = snap.propertyMealRates;
    const cells = buildCells(rateCards, snap.cells, propertyMealRates);
    const agentLinks = groupAgentLinks(snap.links);
    const publicCard = rateCards.find((c) => c.kind === "public" && c.active);
    if (publicCard) {
      const nets = new Map<string, number>();
      for (const c of snap.cells) {
        if (c.rateCardId === publicCard.id && c.season === "peak" && c.mealPlan === "EP") {
          nets.set(c.typeCode, c.doubleNet);
        }
      }
      setTenantRoomTypeNets(nets);
    }
    set((s) => {
      const selectedStill = rateCards.some((c) => c.id === s.selectedRateCardId && c.active);
      return {
        cardsLoaded: true,
        cardsError: null,
        rateCards,
        cells,
        propertyMealRates,
        agentLinks,
        selectedRateCardId: selectedStill ? s.selectedRateCardId : (publicCard?.id ?? rateCards[0]?.id ?? ""),
        agents: mapAgents(s.partnerRows, agentLinks, s.ledger, rateCards),
      };
    });
  };

  const runCardCommand = async (
    command: string,
    input: Record<string, unknown>,
  ): Promise<{ ok: true; snap: RateCardSnapshot } | { ok: false; error: string }> => {
    const res = await runCommand<RateCardSnapshot>(
      command,
      { ...input, idempotencyKey: newIdempotencyKey() },
      { bufferOffline: false },
    );
    if (!res.ok) return { ok: false, error: res.error };
    applySnapshot(res.data);
    return { ok: true, snap: res.data };
  };

  return {
    entryMode: "net",
    scOn: true,
    scInclusive: false,
    /** Default OFF — hotel not GST-eligible (new license) */
    gstOn: false,
    gstInclusive: false,
    taxPersistInFlight: false,
    season: "peak",
    mealPlan: "EP",
    selectedRateCardId: "",
    cardsLoaded: false,
    cardsError: null,
    rateCards: [],
    cells: [],
    roomTypes: tenantRoomTypes().flatMap((t) => (t.apiId ? [{ id: t.apiId, code: t.code, name: t.name }] : [])),
    propertyMealRates: { cp: 0, map: 0, ap: 0, extraBed: 0 },
    agentLinks: {},
    partnerRows: [],
    ledger: {},
    agents: [],
    agentsLoaded: false,
    agentsError: null,
    setAgentsError: (error) => set({ agentsError: error }),

    setEntryMode: (m) => {
      if (m === "net") {
        set({ entryMode: "net", scInclusive: false, gstInclusive: false });
        return;
      }
      if (m === "sc_incl") {
        setPropertyTaxPolicy({ scOn: true });
        set({ entryMode: "sc_incl", scOn: true, scInclusive: true, gstInclusive: false });
        return;
      }
      setPropertyTaxPolicy({ scOn: true, gstOn: true });
      set({ entryMode: "all_in", scOn: true, scInclusive: true, gstOn: true, gstInclusive: true });
    },
    applyPropertyTaxFlags: ({ scOn, gstOn }) => {
      if (get().taxPersistInFlight) return;
      set((s) => {
        const scInclusive = scOn ? s.scInclusive : false;
        const gstInclusive = gstOn ? s.gstInclusive : false;
        setPropertyTaxPolicy({ scOn, gstOn });
        return {
          scOn,
          gstOn,
          scInclusive,
          gstInclusive,
          entryMode: syncEntryMode(scOn, scInclusive, gstInclusive, gstOn),
        };
      });
    },
    setScOn: async (v) => {
      const prev = get();
      const scInclusive = v ? prev.scInclusive : false;
      setPropertyTaxPolicy({ scOn: v });
      set({
        scOn: v,
        scInclusive,
        entryMode: syncEntryMode(v, scInclusive, prev.gstInclusive, prev.gstOn),
        taxPersistInFlight: true,
      });
      const saved = await persistPropertyTaxFlags({ scOn: v, gstOn: prev.gstOn });
      set({ taxPersistInFlight: false });
      if (!saved.ok) {
        setPropertyTaxPolicy({ scOn: prev.scOn });
        set({
          scOn: prev.scOn,
          scInclusive: prev.scInclusive,
          entryMode: prev.entryMode,
        });
      }
      return saved;
    },
    setScInclusive: (v) =>
      set((s) => {
        const scInclusive = s.scOn ? v : false;
        return {
          scInclusive,
          entryMode: syncEntryMode(s.scOn, scInclusive, s.gstInclusive, s.gstOn),
        };
      }),
    setGstOn: async (v) => {
      const prev = get();
      const gstInclusive = v ? prev.gstInclusive : false;
      setPropertyTaxPolicy({ gstOn: v });
      set({
        gstOn: v,
        gstInclusive,
        entryMode: syncEntryMode(prev.scOn, prev.scInclusive, gstInclusive, v),
        taxPersistInFlight: true,
      });
      const saved = await persistPropertyTaxFlags({ scOn: prev.scOn, gstOn: v });
      set({ taxPersistInFlight: false });
      if (!saved.ok) {
        setPropertyTaxPolicy({ gstOn: prev.gstOn });
        set({
          gstOn: prev.gstOn,
          gstInclusive: prev.gstInclusive,
          entryMode: prev.entryMode,
        });
      }
      return saved;
    },
    setGstInclusive: (v) =>
      set((s) => {
        const gstInclusive = s.gstOn ? v : false;
        return {
          gstInclusive,
          entryMode: syncEntryMode(s.scOn, s.scInclusive, gstInclusive, s.gstOn),
        };
      }),
    setSeason: (s) => set({ season: s }),
    setMealPlan: (m) => set({ mealPlan: m }),
    selectRateCard: (id) => set({ selectedRateCardId: id }),

    resetForProperty: () => {
      setPropertyTaxPolicy({ scOn: true, gstOn: false });
      set({
        cardsLoaded: false,
        cardsError: null,
        rateCards: [],
        cells: [],
        selectedRateCardId: "",
        propertyMealRates: { cp: 0, map: 0, ap: 0, extraBed: 0 },
        agentLinks: {},
        partnerRows: [],
        ledger: {},
        agents: [],
        agentsLoaded: false,
        agentsError: null,
        scOn: true,
        scInclusive: false,
        gstOn: false,
        gstInclusive: false,
        taxPersistInFlight: false,
        entryMode: "net",
      });
    },

    hydrateRateCards: async () => {
      try {
        const res = await apiGet<RateCardSnapshot & { ok: boolean; error?: string }>("/v1/rate-cards");
        if (!res.ok) {
          set({ cardsError: res.error ?? "Rate cards failed to load" });
          return { ok: false, error: res.error ?? "Rate cards failed to load" };
        }
        applySnapshot(res);
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Rate cards failed to load";
        console.error("[commercial] rate cards hydrate failed", err);
        set({ cardsError: msg });
        return { ok: false, error: msg };
      }
    },

    hydrateAgentLedger: async () => {
      try {
        const res = await apiGet<{ ok: boolean; error?: string; agents?: AgentLedgerRow[] }>(
          "/v1/party-ledger/agents",
        );
        if (!res.ok) return { ok: false, error: res.error ?? "Agent ledger failed to load" };
        const ledger = Object.fromEntries((res.agents ?? []).map((a) => [a.agentId, a]));
        set((s) => ({ ledger, agents: mapAgents(s.partnerRows, s.agentLinks, ledger, s.rateCards) }));
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Agent ledger failed to load";
        console.error("[commercial] agent ledger hydrate failed", err);
        return { ok: false, error: msg };
      }
    },

    setOccupancyRate: async (rateCardId, typeCode, band, net) => {
      const { season, mealPlan, cells, roomTypes } = get();
      const value = Math.max(0, Math.round(net));
      /* CP/MAP/AP: the first edit pins the whole row, seeding untouched bands with what the grid showed. */
      const existing = cells.find(
        (c) =>
          c.rateCardId === rateCardId &&
          c.typeCode === typeCode &&
          c.season === season &&
          c.mealPlan === mealPlan,
      );
      if (mealPlan !== "EP" && !existing) {
        return { ok: false, error: `Set the EP room rate for ${typeCode} first` };
      }
      const roomTypeId = existing?.roomTypeId ?? roomTypes.find((t) => t.code === typeCode)?.id;
      if (!roomTypeId) return { ok: false, error: `Room type ${typeCode} is not on the server yet` };
      const cell = {
        roomTypeId,
        season,
        mealPlan,
        doubleNet: existing?.doubleNet ?? 0,
        singleNet: existing?.singleNet ?? 0,
        extraNet: existing?.extraNet ?? 0,
        childNet: existing?.childNet ?? 0,
      };
      if (band === "double") cell.doubleNet = value;
      else if (band === "single") cell.singleNet = value;
      else if (band === "extra") cell.extraNet = value;
      else cell.childNet = value;
      const res = await runCardCommand("rates.cardSetCells", { rateCardId, cells: [cell] });
      return res.ok ? { ok: true } : res;
    },

    clearPlanRate: async (rateCardId, typeCode) => {
      const { season, mealPlan, cells } = get();
      if (mealPlan === "EP") return { ok: false, error: "EP is the base room rate — edit it instead" };
      const row = cells.find(
        (c) =>
          c.rateCardId === rateCardId &&
          c.typeCode === typeCode &&
          c.season === season &&
          c.mealPlan === mealPlan,
      );
      if (!row?.custom) return { ok: true };
      const res = await runCardCommand("rates.cardClearPlanCell", {
        rateCardId,
        roomTypeId: row.roomTypeId,
        season,
        mealPlan,
      });
      return res.ok ? { ok: true } : res;
    },

    setMealCosts: async (rateCardId, patch) => {
      const res = await runCardCommand("rates.cardUpdate", { rateCardId, mealCosts: patch });
      return res.ok ? { ok: true } : res;
    },

    createRateCard: async ({ code, name, kind, cloneFromId, agentId }) => {
      const slug = slugifyCode(code || name);
      if (!slug) return { ok: false, error: "Code is required" };
      if (!name.trim()) return { ok: false, error: "Name is required" };
      if (get().rateCards.some((c) => c.code.toUpperCase() === slug)) {
        return { ok: false, error: `Code ${slug} already exists` };
      }
      const res = await runCardCommand("rates.cardCreate", {
        code: slug,
        name: name.trim(),
        kind,
        cloneFromId: cloneFromId && UUID_RE.test(cloneFromId) ? cloneFromId : null,
        agentId: agentId ?? null,
      });
      if (!res.ok) return res;
      const created = res.snap.cards.find((c) => c.code === slug);
      if (!created) return { ok: false, error: "Card saved but not returned by the server" };
      set({ selectedRateCardId: created.id });
      return { ok: true, id: created.id };
    },

    renameRateCard: async (id, name) => {
      if (!name.trim()) return { ok: false, error: "Name is required" };
      const res = await runCardCommand("rates.cardUpdate", { rateCardId: id, name: name.trim() });
      return res.ok ? { ok: true } : res;
    },

    archiveRateCard: async (id) => {
      const res = await runCardCommand("rates.cardUpdate", { rateCardId: id, active: false });
      return res.ok ? { ok: true } : res;
    },

    assignAgentRateCard: async (agentId, rateCardId, opts) => {
      if (!UUID_RE.test(agentId)) return { ok: false, error: "Agent not synced to the server" };
      if (opts?.unlink && !rateCardId) return { ok: false, error: "Pick the rate card to unlink" };
      const res = await runCardCommand("rates.cardAssignAgent", {
        agentId,
        rateCardId,
        unlink: opts?.unlink === true,
      });
      return res.ok ? { ok: true } : res;
    },

    hydrateAgents: (rows) =>
      set((s) => ({
        partnerRows: rows,
        agents: mapAgents(rows, s.agentLinks, s.ledger, s.rateCards),
        agentsLoaded: true,
        agentsError: null,
      })),

    quoteDisplay: (net) => {
      const { scOn, gstOn } = get();
      const t = rateTaxSplit(net, { scOn, gstOn });
      return { net: t.net, sc: t.sc, bst: t.gst, total: t.total, input: net };
    },
    shownFromNet: (net) => {
      const { scOn, scInclusive, gstInclusive, gstOn } = get();
      return shownPriceFromNet(net, { scOn, scInclusive, gstInclusive, gstOn });
    },
    netFromShown: (shown) => {
      const { scOn, scInclusive, gstInclusive, gstOn } = get();
      return netFromShownPrice(shown, { scOn, scInclusive, gstInclusive, gstOn });
    },

    setCreditHold: async (agentId, hold) => {
      const agent = get().agents.find((a) => a.id === agentId);
      if (!agent) return { ok: false, error: "Agent not found" };
      if (!UUID_RE.test(agentId)) {
        return { ok: false, error: "Agent not synced to API — credit hold blocked" };
      }
      const remote = await runCommand("agents.creditHold", {
        agentId,
        hold,
        idempotencyKey: newIdempotencyKey(),
      });
      if (!remote.ok) return { ok: false, error: remote.error };
      set((s) => ({
        agents: s.agents.map((a) => (a.id === agentId ? { ...a, creditHold: hold } : a)),
      }));
      return { ok: true };
    },
  };
});

subscribeTenantRoomTypes(() => {
  useCommercialStore.setState({
    roomTypes: tenantRoomTypes().flatMap((t) =>
      t.apiId ? [{ id: t.apiId, code: t.code, name: t.name }] : [],
    ),
  });
});

export const ALL_SEASONS = SEASONS;

export function rateCardById(
  cards: RateCard[],
  id: string | undefined | null,
): RateCard | undefined {
  return cards.find((c) => c.id === id);
}

/** Clone sources include archived (off) cards so old contract prices can be copied. */
export function rateCardCloneSources(cards: RateCard[]): RateCard[] {
  return [...cards].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.code.localeCompare(b.code);
  });
}

export function rateCardCloneLabel(card: RateCard, opts?: { codeOnly?: boolean }): string {
  const base = opts?.codeOnly ? card.code : `${card.code} · ${card.name}`;
  return card.active ? base : `${base} · off`;
}

export function cellsForCard(
  cells: RateCell[],
  rateCardId: string,
  season: Season,
  mealPlan: MealPlan,
): RateCell[] {
  return cells.filter(
    (c) => c.rateCardId === rateCardId && c.season === season && c.mealPlan === mealPlan,
  );
}

export function findRateCell(
  cells: RateCell[],
  rateCardId: string,
  typeCode: string,
  season: Season,
  mealPlan: MealPlan,
): RateCell | undefined {
  return cells.find(
    (c) =>
      c.rateCardId === rateCardId &&
      c.typeCode === typeCode &&
      c.season === season &&
      c.mealPlan === mealPlan,
  );
}

/** Occupancy band from adult count — extra/child stay additive at desk. */
export function bandFromAdults(adults: number): OccupancyBand {
  return adults === 1 ? "single" : "double";
}

/**
 * Net from a rate card cell for the band. CP/MAP/AP cells already include the
 * plan's meals for that band (see `buildCells`).
 */
export function quoteFromCard(input: {
  cells: RateCell[];
  rateCardId: string;
  typeCode: string;
  season: Season;
  mealPlan: MealPlan;
  band?: OccupancyBand;
  adults?: number;
  fallbackNet?: number;
}): number {
  const band =
    input.band ?? (input.adults != null ? bandFromAdults(input.adults) : "double");
  const cell = findRateCell(input.cells, input.rateCardId, input.typeCode, input.season, input.mealPlan);
  if (!cell) return Math.max(0, Math.round(input.fallbackNet ?? 0));
  return cellBandNet(cell, band);
}

function codeEq(card: RateCard, code: string): boolean {
  return card.code.trim().toUpperCase() === code;
}

/** Agents with a live `agent_rate_card_links` row on this card. Unlinked agents quote PUBLIC and do not count here. */
export function agentsAssignedToCard(agents: Agent[], cardId: string | null | undefined): Agent[] {
  if (!cardId) return [];
  return agents.filter(
    (a) => a.active && a.rateCardLinked && (a.rateCardIds ?? []).includes(cardId),
  );
}

/** Desk default card for a FastBook / StayHub profile when staff have not picked one. */
export function defaultRateCardIdForProfile(
  rateCards: RateCard[],
  profile?: "walk_in" | "corporate" | "agent" | null,
): string {
  const active = rateCards.filter((c) => c.active);
  const publicId =
    active.find((c) => c.kind === "public")?.id ?? active[0]?.id ?? "";
  if (profile === "corporate") {
    return active.find((c) => codeEq(c, "CORP"))?.id ?? publicId;
  }
  if (profile === "walk_in" || !profile) {
    return (
      active.find((c) => codeEq(c, "WALKIN"))?.id ??
      active.find((c) => c.kind === "personal")?.id ??
      publicId
    );
  }
  return publicId;
}

/**
 * Resolve which rate card to use for desk / partner / stay quote pickup.
 * Priority: explicit → agent link → agency name match → walk-in WALKIN / PERSONAL → PUBLIC.
 */
export function resolveRateCardId(input: {
  agents: Agent[];
  rateCards: RateCard[];
  agentId?: string | null;
  agencyName?: string | null;
  explicitCardId?: string | null;
  profile?: "walk_in" | "corporate" | "agent";
}): string {
  const active = input.rateCards.filter((c) => c.active);
  if (input.explicitCardId) {
    const hit = active.find((c) => c.id === input.explicitCardId);
    if (hit) return hit.id;
  }
  if (input.agentId) {
    const ag = input.agents.find((a) => a.id === input.agentId && a.active);
    if (ag?.rateCardId) {
      const card = active.find((c) => c.id === ag.rateCardId);
      if (card) return card.id;
    }
  }
  if (input.agencyName?.trim()) {
    const name = input.agencyName.trim().toLowerCase();
    const ag = input.agents.find(
      (a) =>
        a.active &&
        (a.name.toLowerCase() === name ||
          a.code.toLowerCase() === name ||
          a.name.toLowerCase().includes(name)),
    );
    if (ag?.rateCardId) {
      const card = active.find((c) => c.id === ag.rateCardId);
      if (card) return card.id;
    }
  }
  return defaultRateCardIdForProfile(input.rateCards, input.profile);
}
