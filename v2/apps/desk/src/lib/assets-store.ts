import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AssetCategory =
  | "building"
  | "plant_machinery"
  | "furniture"
  | "kitchen_bar"
  | "vehicle"
  | "it_pos"
  | "linen_crockery"
  | "other";

export type DepreciationMethod = "wdv" | "slm";
export type AssetCondition = "new" | "good" | "fair" | "poor";
export type AssetStatus = "active" | "repair" | "disposed";

export type FixedAsset = {
  id: string;
  assetCode: string;
  name: string;
  category: AssetCategory;
  location: string;
  purchaseDate: string; // YYYY-MM-DD
  costNu: number;
  salvageNu: number;
  depreciationMethod: DepreciationMethod;
  depreciationRatePct: number;
  serialNo: string;
  invoiceRef: string;
  supplier: string;
  warrantyExpiry: string; // YYYY-MM-DD or ""
  condition: AssetCondition;
  status: AssetStatus;
  disposedDate: string; // YYYY-MM-DD or ""
  disposedValueNu: number;
  notes: string;
};

export const ASSET_CATEGORIES: Array<{
  id: AssetCategory;
  label: string;
  drcRatePct: number;
  examples: string;
}> = [
  { id: "building", label: "Building & Structure", drcRatePct: 5, examples: "Hotel wing, roof, plumbing, electrical" },
  { id: "plant_machinery", label: "Plant & Machinery", drcRatePct: 15, examples: "Generator, boiler, lift, HVAC, solar" },
  { id: "furniture", label: "Furniture & Fixtures", drcRatePct: 15, examples: "Beds, wardrobes, sofas, dining tables" },
  { id: "kitchen_bar", label: "Kitchen & Bar Equipment", drcRatePct: 15, examples: "Ovens, chillers, coffee machine, tandoor" },
  { id: "vehicle", label: "Vehicles", drcRatePct: 20, examples: "Guest SUV, Coaster bus, delivery van" },
  { id: "it_pos", label: "IT, TV & POS Hardware", drcRatePct: 25, examples: "Computers, Smart TVs, POS, routers, CCTV" },
  { id: "linen_crockery", label: "Linen & Operating Equipment", drcRatePct: 33, examples: "Bedding sets, towels, crockery, glassware" },
  { id: "other", label: "Other Assets", drcRatePct: 15, examples: "Signage, gym, spa tools, decor" },
];

export function assetCategoryMeta(cat: AssetCategory) {
  return ASSET_CATEGORIES.find((c) => c.id === cat) ?? ASSET_CATEGORIES[ASSET_CATEGORIES.length - 1]!;
}

export type AssetValuation = {
  yearsElapsed: number;
  annualDepreciation: number;
  accumulatedDepreciation: number;
  writtenDownValue: number;
  disposalGainLoss: number | null;
  warrantyStatus: "none" | "active" | "expiring_soon" | "expired";
};

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(fromIso);
  const b = Date.parse(toIso);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

/**
 * Pure Bhutan DRC-style depreciation engine.
 * Supports WDV (Reducing Balance) and SLM (Straight-Line Method).
 */
export function calcAssetValuation(
  asset: FixedAsset,
  asOfIso: string = new Date().toISOString().slice(0, 10),
): AssetValuation {
  const cost = Math.max(0, Number(asset.costNu) || 0);
  const salvage = Math.max(0, Math.min(cost, Number(asset.salvageNu) || 0));
  const rate = Math.max(0, Math.min(100, Number(asset.depreciationRatePct) || 0)) / 100;
  const endDate = asset.status === "disposed" && asset.disposedDate ? asset.disposedDate : asOfIso;
  const days = Math.max(0, daysBetween(asset.purchaseDate, endDate));
  const yearsElapsed = Math.round((days / 365.25) * 100) / 100;

  let wdv = cost;
  let annualDep = 0;

  if (cost > salvage && rate > 0) {
    if (asset.depreciationMethod === "slm") {
      annualDep = Math.min(cost - salvage, (cost - salvage) * rate);
      const totalDep = Math.min(cost - salvage, annualDep * Math.max(0, yearsElapsed));
      wdv = cost - totalDep;
      if (wdv <= salvage) annualDep = 0;
    } else {
      // WDV / Reducing balance compounded by whole years + fractional remainder
      const fullYears = Math.floor(yearsElapsed);
      const rem = yearsElapsed - fullYears;
      for (let y = 0; y < fullYears; y += 1) {
        const dep = Math.min(wdv - salvage, wdv * rate);
        wdv = Math.max(salvage, wdv - dep);
      }
      if (rem > 0 && wdv > salvage) {
        const depRem = Math.min(wdv - salvage, wdv * rate * rem);
        wdv = Math.max(salvage, wdv - depRem);
      }
      annualDep = wdv > salvage ? Math.min(wdv - salvage, wdv * rate) : 0;
    }
  }

  const accumulatedDepreciation = Math.round(cost - wdv);
  const writtenDownValue = Math.round(wdv);
  const annualDepreciation = Math.round(annualDep);

  let disposalGainLoss: number | null = null;
  if (asset.status === "disposed") {
    disposalGainLoss = Math.round((Number(asset.disposedValueNu) || 0) - writtenDownValue);
  }

  let warrantyStatus: AssetValuation["warrantyStatus"] = "none";
  if (asset.warrantyExpiry) {
    const daysLeft = daysBetween(asOfIso, asset.warrantyExpiry);
    if (daysLeft < 0) warrantyStatus = "expired";
    else if (daysLeft <= 60) warrantyStatus = "expiring_soon";
    else warrantyStatus = "active";
  }

  return {
    yearsElapsed,
    annualDepreciation,
    accumulatedDepreciation,
    writtenDownValue,
    disposalGainLoss,
    warrantyStatus,
  };
}

type AssetsState = {
  assets: FixedAsset[];
  upsertAsset: (asset: FixedAsset) => void;
  disposeAsset: (id: string, disposedDate: string, disposedValueNu: number, notes?: string) => void;
  removeAsset: (id: string) => void;
};

const SEED_ASSETS: FixedAsset[] = [
  {
    id: "ast-seed-1",
    assetCode: "AST-001",
    name: "Main Kitchen Combi Oven",
    category: "kitchen_bar",
    location: "Main Kitchen",
    purchaseDate: "2024-07-15",
    costNu: 420000,
    salvageNu: 20000,
    depreciationMethod: "wdv",
    depreciationRatePct: 15,
    serialNo: "RATIONAL-24-8841",
    invoiceRef: "PUR-2024-019",
    supplier: "Bhutan Hospitality Supply",
    warrantyExpiry: "2027-07-15",
    condition: "good",
    status: "active",
    disposedDate: "",
    disposedValueNu: 0,
    notes: "Annual descaling check recommended.",
  },
  {
    id: "ast-seed-2",
    assetCode: "AST-002",
    name: "POS Touch Terminals & Thermal Printers",
    category: "it_pos",
    location: "Front Desk & Restaurant",
    purchaseDate: "2025-01-10",
    costNu: 165000,
    salvageNu: 10000,
    depreciationMethod: "wdv",
    depreciationRatePct: 25,
    serialNo: "POS-SET-02",
    invoiceRef: "PUR-2025-004",
    supplier: "Thimphu Tech Solutions",
    warrantyExpiry: "2027-01-10",
    condition: "good",
    status: "active",
    disposedDate: "",
    disposedValueNu: 0,
    notes: "2 terminals + 2 80mm kitchen/receipt printers.",
  },
];

export const useAssetsStore = create<AssetsState>()(
  persist(
    (set) => ({
      assets: SEED_ASSETS,
      upsertAsset: (asset) =>
        set((s) => {
          const exists = s.assets.some((a) => a.id === asset.id);
          return {
            assets: exists
              ? s.assets.map((a) => (a.id === asset.id ? asset : a))
              : [asset, ...s.assets],
          };
        }),
      disposeAsset: (id, disposedDate, disposedValueNu, notes) =>
        set((s) => ({
          assets: s.assets.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: "disposed",
                  disposedDate,
                  disposedValueNu,
                  notes: notes?.trim() ? notes.trim() : a.notes,
                }
              : a,
          ),
        })),
      removeAsset: (id) =>
        set((s) => ({ assets: s.assets.filter((a) => a.id !== id) })),
    }),
    { name: "hos_fixed_assets_v1" },
  ),
);
