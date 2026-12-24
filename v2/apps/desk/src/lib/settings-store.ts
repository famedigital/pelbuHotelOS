import { create } from "zustand";
import { DEFAULT_GST_RATE } from "@hos-v2/domain";

function readBootProperty(): { slug: string; name: string } {
  if (typeof window === "undefined") return { slug: "", name: "" };
  try {
    const raw = sessionStorage.getItem("hos.v2.desk.property");
    if (raw) {
      const parsed = JSON.parse(raw) as { slug?: string; name?: string };
      return { slug: parsed.slug ?? "", name: parsed.name ?? "" };
    }
  } catch {
    /* ignore */
  }
  return {
    slug: localStorage.getItem("hos.v2.propertySlug") ?? "",
    name: "",
  };
}

function bootHotelInitial(): string {
  const { slug, name } = readBootProperty();
  const src = (name || slug || "HT").replace(/[^A-Za-z]/g, "");
  return (src.slice(0, 2) || "HT").toUpperCase();
}

function bootHotelName(): string {
  const { name, slug } = readBootProperty();
  return name || slug || "Hotel";
}

function onboardedKey(propertyId: string | null): string {
  return propertyId ? `hos_hotel_onboarded:${propertyId}` : "hos_hotel_onboarded";
}

function readOnboarded(propertyId: string | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(onboardedKey(propertyId)) === "true";
  } catch {
    return false;
  }
}

export type Dzongkhag =
  | "Paro"
  | "Thimphu"
  | "Punakha"
  | "Bumthang"
  | "Wangdue"
  | "Haa"
  | "Trashigang";

export type RoomCategory = {
  id: string;
  code: string;
  name: string;
  maxOcc: number;
};

export type FloorDef = {
  id: string;
  label: string;
  sort: number;
};

export type SettingsRoom = {
  id: string;
  number: string;
  floorId: string;
  categoryId: string;
};

/** Print / invoice identity persisted on `v2.properties` (server truth). */
export type PropertyPrintProfile = {
  tpn: string;
  tradeLicense: string;
  dzongkhag: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
  invoiceFooter: string;
  bankName: string;
  bankAccount: string;
  mbobAccount: string;
  gstTpn: string;
  bankQrUrl: string;
  invoiceDesign: unknown;
  dotStars: number | null;
  checkInTime: string;
  checkOutTime: string;
};

/** `/v1/settings/snapshot` payload (DB-backed when the API has Postgres). */
export type SettingsSnapshot = {
  property?: {
    id: string;
    name: string;
    slug?: string;
    scRate?: number;
    gstRate?: number;
    gstEnabled?: boolean;
  };
  profile?: PropertyPrintProfile | null;
  roomTypes?: { id: string; code: string; name: string; baseOccupancy?: number }[];
  rooms?: { id: string; number: string; floor: string | null; roomTypeId: string }[];
};

type SettingsState = {
  /** Tenant whose profile is loaded; null until the first snapshot. */
  profilePropertyId: string | null;
  profileLoaded: boolean;
  hotelName: string;
  dzongkhag: Dzongkhag;
  tpn: string;
  gstTpn: string;
  dotStars: number;
  tradeLicense: string;
  checkInTime: string;
  checkOutTime: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
  bankQrUrl: string;
  invoiceDesign: unknown;
  invoiceFooter: string;
  bankName: string;
  mbobAccount: string;
  scEnabled: boolean;
  scRate: number;
  tipPoolSharePct: number;
  bstEnabled: boolean;
  bstRate: number;
  /** 2–4 letter hotel code for FN / INV numbers (e.g. DH). Empty → derive from hotelName. */
  hotelInitial: string;
  psbnPrefix: string;
  invPrefix: string;
  /** DRC e-invoice API — staged blocks live fiscal submit. */
  drcEinvoiceStatus: "staged" | "live";
  mbobMerchantId: string;
  mbobQrNote: string;
  bnbAccountName: string;
  bnbAccountNo: string;
  tillFloatLimit: number;
  tillMaxCash: number;
  floors: FloorDef[];
  categories: RoomCategory[];
  rooms: SettingsRoom[];
  hasCompletedHotelOnboarding: boolean;
  hasCompletedStaffTour: boolean;
  isHotelOnboardingOpen: boolean;
  isStaffTourOpen: boolean;
  openHotelOnboarding: () => void;
  closeHotelOnboarding: () => void;
  completeHotelOnboarding: (patch: {
    hotelName: string;
    dzongkhag: Dzongkhag;
    dotStars: number;
    tradeLicense: string;
    tpn: string;
    scEnabled: boolean;
    bstEnabled: boolean;
    roomsCount?: number;
    startingTill?: number;
  }) => void;
  startStaffTour: () => void;
  closeStaffTour: () => void;
  completeStaffTour: () => void;
  /** Blank every tenant-scoped field before another property's snapshot lands. */
  resetForProperty: (propertyId: string | null) => void;
  /** Apply server identity, fiscal rates, print profile and inventory. */
  applyServerSnapshot: (propertyId: string, snap: SettingsSnapshot) => void;
  updateProfile: (patch: Partial<Pick<SettingsState,
    | "hotelName"
    | "dzongkhag"
    | "tpn"
    | "gstTpn"
    | "dotStars"
    | "tradeLicense"
    | "checkInTime"
    | "checkOutTime"
    | "address"
    | "phone"
    | "email"
    | "logoUrl"
    | "invoiceFooter"
  >>) => void;
  updateFiscal: (patch: Partial<Pick<SettingsState,
    | "scEnabled"
    | "scRate"
    | "tipPoolSharePct"
    | "bstEnabled"
    | "bstRate"
    | "hotelInitial"
    | "psbnPrefix"
    | "invPrefix"
    | "drcEinvoiceStatus"
  >>) => void;
  updatePayments: (patch: Partial<Pick<SettingsState,
    | "mbobMerchantId"
    | "mbobQrNote"
    | "bnbAccountName"
    | "bnbAccountNo"
    | "bankName"
    | "mbobAccount"
    | "bankQrUrl"
    | "tillFloatLimit"
    | "tillMaxCash"
  >>) => void;
  setInvoiceDesign: (design: unknown) => void;
  /** Floor label to pick when adding rooms; persisted on the room row (`rooms.floor`). */
  addFloor: (label: string) => void;
};

const DZONGKHAG_VALUES: Dzongkhag[] = [
  "Paro",
  "Thimphu",
  "Punakha",
  "Bumthang",
  "Wangdue",
  "Haa",
  "Trashigang",
];

function asDzongkhag(raw: string | null | undefined, fallback: Dzongkhag): Dzongkhag {
  const hit = DZONGKHAG_VALUES.find((d) => d.toLowerCase() === (raw ?? "").trim().toLowerCase());
  return hit ?? fallback;
}

const BOOT_INITIAL = bootHotelInitial();
const BOOT_NAME = bootHotelName();

/** Tenant-scoped blanks — never another hotel's TPN, rooms or bank details. */
function blankTenantFields(hotelName: string, initial: string) {
  return {
    hotelName,
    dzongkhag: "Thimphu" as Dzongkhag,
    tpn: "",
    gstTpn: "",
    dotStars: 3,
    tradeLicense: "",
    checkInTime: "14:00",
    checkOutTime: "12:00",
    address: "",
    phone: "",
    email: "",
    logoUrl: "",
    bankQrUrl: "",
    invoiceDesign: null,
    invoiceFooter: "",
    bankName: "",
    mbobAccount: "",
    hotelInitial: initial,
    psbnPrefix: `${initial}PSBN`,
    invPrefix: `${initial}INV`,
    mbobMerchantId: "",
    mbobQrNote: "",
    bnbAccountName: hotelName,
    bnbAccountNo: "",
    floors: [] as FloorDef[],
    categories: [] as RoomCategory[],
    rooms: [] as SettingsRoom[],
  };
}

export const useSettingsStore = create<SettingsState>((set) => ({
  profilePropertyId: null,
  profileLoaded: false,
  ...blankTenantFields(BOOT_NAME, BOOT_INITIAL),
  scEnabled: true,
  scRate: 0.1,
  tipPoolSharePct: 100,
  bstEnabled: false,
  bstRate: DEFAULT_GST_RATE,
  drcEinvoiceStatus: "staged",
  tillFloatLimit: 10000,
  tillMaxCash: 100000,

  hasCompletedHotelOnboarding: readOnboarded(
    typeof window !== "undefined" ? localStorage.getItem("hos.v2.propertyId") : null,
  ),
  hasCompletedStaffTour:
    typeof window !== "undefined"
      ? localStorage.getItem("hos_staff_tour_completed") === "true"
      : false,
  // Never auto-open for existing hotels. Settings / new-tenant CTA only.
  isHotelOnboardingOpen: false,
  isStaffTourOpen: false,

  openHotelOnboarding: () => set({ isHotelOnboardingOpen: true }),
  closeHotelOnboarding: () => {
    if (typeof window !== "undefined") {
      localStorage.setItem("hos_hotel_onboard_dismissed", "true");
    }
    set({ isHotelOnboardingOpen: false });
  },

  completeHotelOnboarding: (patch) => {
    set((s) => {
      if (typeof window !== "undefined") {
        localStorage.setItem(onboardedKey(s.profilePropertyId), "true");
      }
      return {
        ...s,
        hotelName: patch.hotelName,
        dzongkhag: patch.dzongkhag,
        dotStars: patch.dotStars,
        tradeLicense: patch.tradeLicense,
        tpn: patch.tpn,
        scEnabled: patch.scEnabled,
        bstEnabled: patch.bstEnabled,
        hasCompletedHotelOnboarding: true,
        isHotelOnboardingOpen: false,
        isStaffTourOpen: true,
      };
    });
  },

  startStaffTour: () => set({ isStaffTourOpen: true }),
  closeStaffTour: () => set({ isStaffTourOpen: false }),
  completeStaffTour: () => {
    if (typeof window !== "undefined") {
      localStorage.setItem("hos_staff_tour_completed", "true");
    }
    set({ hasCompletedStaffTour: true, isStaffTourOpen: false });
  },

  resetForProperty: (propertyId) => {
    const { name, slug } = readBootProperty();
    const hotelName = name || slug || "Hotel";
    const initial = bootHotelInitial();
    set({
      ...blankTenantFields(hotelName, initial),
      profilePropertyId: propertyId,
      profileLoaded: false,
      hasCompletedHotelOnboarding: readOnboarded(propertyId),
    });
  },

  applyServerSnapshot: (propertyId, snap) =>
    set((s) => {
      const switched = s.profilePropertyId !== propertyId;
      const base = switched ? blankTenantFields(s.hotelName, s.hotelInitial) : {};
      const p = snap.profile ?? null;
      const prop = snap.property;
      const floorLabels = [
        ...new Set((snap.rooms ?? []).map((r) => r.floor?.trim() || "—")),
      ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const floors: FloorDef[] = floorLabels.map((label, i) => ({
        id: `fl:${label}`,
        label,
        sort: i,
      }));
      const categories: RoomCategory[] = (snap.roomTypes ?? []).map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        maxOcc: t.baseOccupancy ?? 2,
      }));
      const rooms: SettingsRoom[] = (snap.rooms ?? [])
        .map((r) => ({
          id: r.id,
          number: r.number,
          floorId: `fl:${r.floor?.trim() || "—"}`,
          categoryId: r.roomTypeId,
        }))
        .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
      const fiscal =
        prop && typeof prop.scRate === "number"
          ? {
              scEnabled: prop.scRate > 0,
              scRate: prop.scRate > 0 ? prop.scRate : s.scRate,
              bstEnabled: Boolean(prop.gstEnabled),
              bstRate: DEFAULT_GST_RATE,
            }
          : {};
      const hasInventory = snap.rooms !== undefined || snap.roomTypes !== undefined;
      return {
        ...base,
        ...fiscal,
        profilePropertyId: propertyId,
        profileLoaded: p != null || (!switched && s.profileLoaded),
        hasCompletedHotelOnboarding:
          readOnboarded(propertyId) || (hasInventory ? rooms.length > 0 : s.rooms.length > 0),
        hotelName: prop?.name?.trim() || s.hotelName,
        ...(p
          ? {
              tpn: p.tpn,
              gstTpn: p.gstTpn ?? "",
              tradeLicense: p.tradeLicense,
              dzongkhag: asDzongkhag(p.dzongkhag, "Thimphu"),
              address: p.address,
              phone: p.phone,
              email: p.email,
              logoUrl: p.logoUrl,
              bankQrUrl: p.bankQrUrl ?? "",
              invoiceDesign: p.invoiceDesign ?? s.invoiceDesign,
              invoiceFooter: p.invoiceFooter,
              bankName: p.bankName,
              bnbAccountNo: p.bankAccount,
              bnbAccountName: prop?.name?.trim() || s.hotelName,
              mbobAccount: p.mbobAccount,
              mbobMerchantId: p.mbobAccount,
              dotStars: p.dotStars ?? 3,
              checkInTime: p.checkInTime,
              checkOutTime: p.checkOutTime,
            }
          : {}),
        ...(hasInventory || switched ? { floors, categories, rooms } : {}),
      };
    }),

  updateProfile: (patch) => set((s) => ({ ...s, ...patch })),
  updateFiscal: (patch) => set((s) => ({ ...s, ...patch })),
  updatePayments: (patch) => set((s) => ({ ...s, ...patch })),
  setInvoiceDesign: (design) => set({ invoiceDesign: design }),

  addFloor: (label) =>
    set((s) => {
      const clean = label.trim();
      if (!clean || s.floors.some((f) => f.label === clean)) return s;
      return { floors: [...s.floors, { id: `fl:${clean}`, label: clean, sort: s.floors.length }] };
    }),
}));

/** Profile fields the print header needs; empty list = ready to print. */
export function missingPrintProfileFields(): string[] {
  const s = useSettingsStore.getState();
  const missing: string[] = [];
  if (!s.tpn.trim()) missing.push("TPN");
  if (!s.address.trim()) missing.push("Address");
  if (!s.phone.trim()) missing.push("Phone");
  return missing;
}
