import { create } from "zustand";
import {
  canIssueTaxInvoice,
  formatNu,
  folioTotals,
  useFrontOfficeStore,
  folioBalance,
} from "./front-office-store";
import { useFiscalStore } from "./fiscal-store";
import { useFnbStore } from "./fnb-store";
import {
  allocateFolioNo,
  allocateInvoiceNo,
  allocatePsbnNo,
  allocateReceiptNo,
  peekNextFolioNo,
  peekNextInvoiceNo,
  peekNextPsbnNo,
} from "./doc-numbers";
import { commandIdempotencyKey, isApiUuid, syncIssueFiscalDocRemote } from "./fo-remote";
export type FiscalDoc = {
  id: string;
  kind: "PSBN" | "INV" | "RCP";
  docNo: string;
  party: string;
  partyType: "guest" | "agent";
  /** Sealed taxable amount — immutable after issue. */
  amount: number;
  /** Lifecycle (RRCO): never use paid here. */
  status: "issued" | "void" | "superseded";
  /** Collection state — independent of GST sales. */
  settlementStatus: "unpaid" | "partial" | "paid";
  at: string;
  /** Lead guest / group when billed to agent city ledger. */
  guestName?: string;
  /** Desk confirmation / booking ref for partner reconciliation. */
  stayRef?: string;
  /** Stay id when issued from StayHub. */
  stayId?: string;
  folioId?: string;
  rcpDocNo?: string;
  externalRef?: string;
  tender?: string;
  voidReason?: string;
};

/** Paid for AR / UI badges (settlement, not lifecycle). */
export function fiscalIsPaid(d: FiscalDoc): boolean {
  return d.settlementStatus === "paid";
}

export function fiscalIsVoid(d: FiscalDoc): boolean {
  return d.status === "void" || d.status === "superseded";
}

export type TillShift = {
  id: string;
  openedAt: string;
  closedAt: string | null;
  openingFloat: number;
  expected: number;
  counted: number | null;
  variance: number | null;
  cashier: string;
};

export type ChannelConn = {
  id: string;
  name: string;
  status: "connected" | "degraded" | "offline";
  lastPush: string;
  roomsMapped: number;
};

export type LoyaltyMember = {
  id: string;
  name: string;
  tier: "druk_gold" | "tashi_silver" | "norbu";
  points: number;
  nights: number;
  phone: string;
};

export type GuideReg = {
  id: string;
  name: string;
  tcr: string;
  phone: string;
  languages: string;
  verified: boolean;
  initials: string;
  activeTours: string[];
  mealVoucherActive: boolean;
  guideBed: string | null;
};

export type VehicleFuelLog = {
  id: string;
  at: string;
  litres: number;
  amountNu: number;
  station: string;
};

export type VehicleReg = {
  id: string;
  plate: string;
  type: "coaster" | "hiace" | "suv";
  seats: number;
  driver: string;
  dormBed: string;
  rstaExpiry: string;
  insuranceExpiry: string;
  fuelLogs: VehicleFuelLog[];
};

export type EventBooking = {
  id: string;
  hall: "druk" | "valley";
  title: string;
  date: string;
  pax: number;
  package: string;
  netAmount: number;
  status: "tentative" | "confirmed" | "invoiced";
};

export type ServiceJob = {
  id: string;
  kind: "airport" | "hotspring" | "hike" | "bike";
  guest: string;
  room: string | null;
  when: string;
  detail: string;
  status: "booked" | "dispatched" | "done";
  netAmount: number;
};

export type Campaign = {
  id: string;
  name: string;
  code: string;
  discountPct: number;
  active: boolean;
  starts: string;
  ends: string;
};

type ExtrasState = {
  fiscalDocs: FiscalDoc[];
  tillShifts: TillShift[];
  bankDeposits: { id: string; amount: number; ref: string; matchedShiftId: string | null; at: string }[];
  channelConns: ChannelConn[];
  stopSell: boolean;
  minStay: number;
  lastForcePush: string | null;
  lastChannelPushStatus: "idle" | "queued" | "accepted" | "failed";
  lastChannelPushError: string | null;
  loyalty: LoyaltyMember[];
  guides: GuideReg[];
  vehicles: VehicleReg[];
  events: EventBooking[];
  services: ServiceJob[];
  cms: {
    heroTitle: string;
    heroSub: string;
    story: string;
    restaurantHours: string;
    menuNote: string;
  };
  campaigns: Campaign[];
  waTemplate: string;
  emailTemplate: string;
  website: {
    domain: string;
    seoTitle: string;
    seoDesc: string;
    bookingEngine: boolean;
    sslOk: boolean;
  };
  aiLog: { id: string; q: string; a: string; at: string }[];
  issueFiscal: (input: {
    kind: "PSBN" | "INV";
    party: string;
    partyType: "guest" | "agent";
    amount: number;
    guestName?: string;
    stayRef?: string;
    stayId?: string;
  }) => FiscalDoc;
  /**
   * Desk-explicit tax invoice for a stay. Complementary / no-bill blocked.
   * Uses PSBN for agent city ledger, INV for walk-in / direct guest.
   * Gapless sequence via finance.issueFiscalDoc when API/Postgres bound.
   */
  issueStayTaxInvoice: (
    stayId: string,
  ) => Promise<
    | {
        ok: true;
        doc: FiscalDoc;
      }
    | { ok: false; error: string }
  >;
  /** @deprecated Prefer settleFiscalWithReceipt — naked paid flip is not RRCO-safe. */
  markFiscalPaid: (id: string) => { ok: true } | { ok: false; error: string };
  settleFiscalWithReceipt: (input: {
    id: string;
    tender: "cash" | "card" | "mbob" | "bank" | "agent_credit" | "rma_qr";
    externalRef?: string;
    amount?: number;
  }) =>
    | { ok: true; doc: FiscalDoc; rcpDocNo: string }
    | { ok: false; error: string };
  voidFiscalDoc: (
    id: string,
    reason: string,
  ) => { ok: true; doc: FiscalDoc } | { ok: false; error: string };
  reissueFiscalDoc: (
    id: string,
    reason: string,
  ) => { ok: true; doc: FiscalDoc; priorDocNo: string } | { ok: false; error: string };
  peekGaplessDocNo: (kind: "PSBN" | "INV" | "FN") => string;
  closeTillShift: (counted: number) => TillShift;
  matchDeposit: (amount: number, ref: string, shiftId: string) => void;
  forceChannelPush: () => Promise<
    { ok: true; bookingId: string } | { ok: false; error: string }
  >;
  setStopSell: (v: boolean) => void;
  setMinStay: (n: number) => void;
  upsertGuide: (input: {
    id?: string;
    name: string;
    tcr: string;
    phone: string;
    languages: string;
  }) => GuideReg;
  /** Replace seed guides with vault rows from GET /v1/partners/snapshot. */
  hydrateGuides: (
    rows: {
      id: string;
      name: string;
      tcr: string;
      phone: string;
      languages: string;
      verified: boolean;
      active: boolean;
    }[],
  ) => void;
  issueVoucher: (memberId: string, points: number) => { ok: true; code: string } | { ok: false; error: string };
  enrolLoyalty: (name: string, phone: string) => LoyaltyMember;
  bookEvent: (input: Omit<EventBooking, "id" | "status">) => EventBooking;
  invoiceEvent: (id: string) => { ok: true } | { ok: false; error: string };
  bookService: (input: Omit<ServiceJob, "id" | "status">) => ServiceJob;
  advanceService: (id: string) => void;
  updateCms: (patch: Partial<ExtrasState["cms"]>) => void;
  toggleCampaign: (id: string) => void;
  addCampaign: (c: Omit<Campaign, "id">) => void;
  updateTemplates: (wa: string, email: string) => void;
  updateWebsite: (patch: Partial<ExtrasState["website"]>) => void;
  askAi: (q: string) => string;
  ownerPulse: () => {
    occPct: number;
    adr: number;
    revpar: number;
    gross: number;
    tillFlags: string[];
    voidFlags: string[];
  };
};

export function peekGaplessDocNoExternal(kind: "PSBN" | "INV" | "FN"): string {
  if (kind === "PSBN") return peekNextPsbnNo();
  if (kind === "FN") return peekNextFolioNo();
  return peekNextInvoiceNo();
}

export function nextFolioNo(): string {
  return allocateFolioNo();
}

export const useExtrasStore = create<ExtrasState>((set, get) => ({
  fiscalDocs: [
    {
      id: "fd-1",
      kind: "PSBN",
      docNo: "DHPSBN01041",
      party: "Jean-Pierre Dubois",
      partyType: "guest",
      amount: 28500,
      status: "issued",
      settlementStatus: "unpaid",
      at: new Date().toISOString(),
      guestName: "Jean-Pierre Dubois",
      stayRef: "PS-2026-1401",
    },
    {
      id: "fd-yap-1",
      kind: "INV",
      docNo: "DHINV00879",
      party: "Yangphel Adventure Travel",
      partyType: "agent",
      amount: 168000,
      status: "issued",
      settlementStatus: "unpaid",
      at: new Date(Date.now() - 12 * 86400000).toISOString(),
      guestName: "Yangphel Autumn Cultural · group",
      stayRef: "GRP-YAP-104",
    },
    {
      id: "fd-yap-2",
      kind: "INV",
      docNo: "DHINV00862",
      party: "Yangphel Adventure Travel",
      partyType: "agent",
      amount: 92400,
      status: "issued",
      settlementStatus: "paid",
      at: new Date(Date.now() - 28 * 86400000).toISOString(),
      guestName: "Sophie Laurent party",
      stayRef: "PS-2026-1188",
    },
    {
      id: "fd-yap-3",
      kind: "INV",
      docNo: "DHINV00841",
      party: "Yangphel Adventure Travel",
      partyType: "agent",
      amount: 45600,
      status: "issued",
      settlementStatus: "unpaid",
      at: new Date(Date.now() - 45 * 86400000).toISOString(),
      guestName: "Marcus Weber · FIT",
      stayRef: "PS-2026-1092",
    },
    {
      id: "fd-yap-4",
      kind: "PSBN",
      docNo: "DHPSBN00998",
      party: "Yangphel Adventure Travel",
      partyType: "agent",
      amount: 18600,
      status: "issued",
      settlementStatus: "paid",
      at: new Date(Date.now() - 5 * 86400000).toISOString(),
      guestName: "Henri Martin",
      stayRef: "PS-2026-1320",
    },
    {
      id: "fd-yap-5",
      kind: "INV",
      docNo: "DHINV00810",
      party: "Yangphel Adventure Travel",
      partyType: "agent",
      amount: 71200,
      status: "issued",
      settlementStatus: "unpaid",
      at: new Date(Date.now() - 62 * 86400000).toISOString(),
      guestName: "Autumn trek · 4 rooms",
      stayRef: "GRP-YAP-091",
    },
    {
      id: "fd-yap-6",
      kind: "INV",
      docNo: "DHINV00788",
      party: "Yangphel Adventure Travel",
      partyType: "agent",
      amount: 33800,
      status: "void",
      settlementStatus: "unpaid",
      at: new Date(Date.now() - 70 * 86400000).toISOString(),
      guestName: "Cancelled hold · Dubois",
      stayRef: "PS-2026-1011",
    },
    {
      id: "fd-da-1",
      kind: "INV",
      docNo: "DHINV00885",
      party: "Druk Asia Tours & Treks",
      partyType: "agent",
      amount: 125000,
      status: "issued",
      settlementStatus: "unpaid",
      at: new Date(Date.now() - 8 * 86400000).toISOString(),
      guestName: "Druk Asia Heritage Circuit",
      stayRef: "GRP-DA-44",
    },
    {
      id: "fd-da-2",
      kind: "INV",
      docNo: "DHINV00855",
      party: "Druk Asia Tours & Treks",
      partyType: "agent",
      amount: 54200,
      status: "issued",
      settlementStatus: "paid",
      at: new Date(Date.now() - 33 * 86400000).toISOString(),
      guestName: "Tokyo FIT · 2N",
      stayRef: "PS-2026-1204",
    },
    {
      id: "fd-bp-1",
      kind: "INV",
      docNo: "DHINV00890",
      party: "Blue Poppy Tours",
      partyType: "agent",
      amount: 42000,
      status: "issued",
      settlementStatus: "unpaid",
      at: new Date(Date.now() - 3 * 86400000).toISOString(),
      guestName: "Blue Poppy weekend",
      stayRef: "GRP-BP-12",
    },
  ],
  tillShifts: [
    {
      id: "shift-1",
      openedAt: new Date(Date.now() - 8 * 3600_000).toISOString(),
      closedAt: null,
      openingFloat: 10000,
      expected: 48250,
      counted: null,
      variance: null,
      cashier: "Karma Dorji",
    },
  ],
  bankDeposits: [],
  channelConns: [
    { id: "bcom", name: "Booking.com", status: "connected", lastPush: "2m ago", roomsMapped: 24 },
    { id: "agoda", name: "Agoda", status: "connected", lastPush: "2m ago", roomsMapped: 24 },
    { id: "mmt", name: "MakeMyTrip", status: "degraded", lastPush: "48m ago", roomsMapped: 18 },
    { id: "exp", name: "Expedia", status: "connected", lastPush: "5m ago", roomsMapped: 24 },
  ],
  stopSell: false,
  minStay: 1,
  lastForcePush: null,
  lastChannelPushStatus: "idle",
  lastChannelPushError: null,
  loyalty: [
    { id: "ly-1", name: "Dr. Henri Martin", tier: "druk_gold", points: 12400, nights: 18, phone: "+33-6-112233" },
    { id: "ly-2", name: "Rachel Tan", tier: "tashi_silver", points: 4200, nights: 6, phone: "+65-9881-2201" },
    { id: "ly-3", name: "Elena Rossi", tier: "norbu", points: 900, nights: 2, phone: "+39-340-112233" },
  ],
  guides: [
    {
      id: "g1",
      name: "Tshering Norbu",
      tcr: "TCR-8492",
      phone: "+975-17618293",
      languages: "English · French · Dzongkha",
      verified: true,
      initials: "TN",
      activeTours: ["Yangphel Autumn Cultural Explorer", "BTCL Heritage Circuit"],
      mealVoucherActive: true,
      guideBed: "Guide Bed #04",
    },
    {
      id: "g2",
      name: "Sonam Tobgay",
      tcr: "TCR-6120",
      phone: "+975-17119922",
      languages: "English · Japanese · Dzongkha",
      verified: true,
      initials: "ST",
      activeTours: ["Druk Asia Photography Expedition"],
      mealVoucherActive: true,
      guideBed: "Guide Bed #07",
    },
    {
      id: "g3",
      name: "Karma Wangdi",
      tcr: "TCR-2201",
      phone: "+975-17882201",
      languages: "English · German · Dzongkha",
      verified: false,
      initials: "KW",
      activeTours: [],
      mealVoucherActive: false,
      guideBed: null,
    },
  ],
  vehicles: [
    {
      id: "v1",
      plate: "BP-1-A8921",
      type: "coaster",
      seats: 22,
      driver: "Kinley Wangchuk",
      dormBed: "Staff Dorm #02",
      rstaExpiry: "2026-08-14",
      insuranceExpiry: "2026-11-30",
      fuelLogs: [
        { id: "fl1", at: new Date(Date.now() - 86400000).toISOString(), litres: 48, amountNu: 3840, station: "BOC Paro" },
      ],
    },
    {
      id: "v2",
      plate: "BP-2-B3419",
      type: "hiace",
      seats: 12,
      driver: "Pema Dorji",
      dormBed: "Staff Dorm #05",
      rstaExpiry: "2026-04-02",
      insuranceExpiry: "2027-01-15",
      fuelLogs: [
        { id: "fl2", at: new Date(Date.now() - 2 * 86400000).toISOString(), litres: 32, amountNu: 2560, station: "Druk Petroleum" },
      ],
    },
    {
      id: "v3",
      plate: "BP-1-C1102",
      type: "suv",
      seats: 6,
      driver: "Namgay Tshering",
      dormBed: "Driver Dorm #01",
      rstaExpiry: "2025-12-20",
      insuranceExpiry: "2026-06-01",
      fuelLogs: [],
    },
    {
      id: "v4",
      plate: "BP-1-A2041",
      type: "hiace",
      seats: 12,
      driver: "Tashi",
      dormBed: "Bed B-02",
      rstaExpiry: "2027-03-01",
      insuranceExpiry: "2027-06-15",
      fuelLogs: [],
    },
  ],
  events: [
    {
      id: "ev-1",
      hall: "druk",
      title: "RTC Faculty Symposium",
      date: new Date().toISOString().slice(0, 10),
      pax: 40,
      package: "Morning tea + Conference lunch + AV",
      netAmount: 68000,
      status: "confirmed",
    },
  ],
  services: [
    {
      id: "sv-1",
      kind: "airport",
      guest: "Christopher Lee",
      room: "203",
      when: new Date(Date.now() + 3 * 3600_000).toISOString(),
      detail: "PBH arrival KB400 · SUV",
      status: "booked",
      netAmount: 3500,
    },
    {
      id: "sv-2",
      kind: "hotspring",
      guest: "Sophie Laurent",
      room: "103",
      when: new Date(Date.now() + 6 * 3600_000).toISOString(),
      detail: "Hot stone bath · 90 min",
      status: "booked",
      netAmount: 4500,
    },
  ],
  cms: {
    heroTitle: "Himalayan stillness, sovereign hospitality",
    heroSub: "Boutique rooms above the Paro valley",
    story: "A family-run Himalayan house for travellers who want quiet luxury and Bhutanese warmth.",
    restaurantHours: "Breakfast 07:00–10:00 · Dinner 18:30–21:30",
    menuNote: "MAP dinner includes Ema Datshi or vegetarian thali.",
  },
  campaigns: [
    {
      id: "camp-1",
      name: "Paro Tshechu Stay",
      code: "PAROTSHECHU15",
      discountPct: 15,
      active: true,
      starts: "2026-03-20",
      ends: "2026-04-05",
    },
    {
      id: "camp-2",
      name: "Thimphu Tshechu",
      code: "THIMPHU10",
      discountPct: 10,
      active: false,
      starts: "2026-09-25",
      ends: "2026-10-05",
    },
  ],
  waTemplate:
    "Kuzuzangpo {{guest}}! Your stay at {{hotel}} is confirmed {{checkIn}}–{{checkOut}}. Room {{room}}. Safe travels.",
  emailTemplate:
    "Dear {{guest}},\n\nThank you for choosing {{hotel}}. Confirmation {{ref}}.\nCheck-in {{checkIn}} from 14:00.\n\nWarm regards,\nFront Desk",
  website: {
    domain: "book.demo-hotel.bt",
    seoTitle: "Demo Hotel · Paro Boutique Stay",
    seoDesc: "Book direct — valley views, MAP dining, airport transfers.",
    bookingEngine: true,
    sslOk: true,
  },
  aiLog: [],

  peekGaplessDocNo: (kind) => peekGaplessDocNoExternal(kind),

  markFiscalPaid: (id) => {
    const res = get().settleFiscalWithReceipt({
      id,
      tender: "cash",
      externalRef: "desk-mark-paid",
    });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  },

  settleFiscalWithReceipt: ({ id, tender, externalRef, amount }) => {
    const hit = get().fiscalDocs.find((d) => d.id === id);
    if (!hit) return { ok: false, error: "FISCAL_DOC_NOT_FOUND" };
    if (hit.status !== "issued") {
      return { ok: false, error: "ONLY_ISSUED_DOCS_CAN_BE_SETTLED" };
    }
    if (hit.kind === "RCP") return { ok: false, error: "NOT_A_TAX_INVOICE" };
    const pay = Math.round((amount ?? hit.amount) * 100) / 100;
    if (!(pay > 0) || pay > hit.amount + 0.009) {
      return { ok: false, error: "PAYMENT_AMOUNT_INVALID" };
    }
    const rcpDocNo = allocateReceiptNo();
    const fullyPaid = pay >= hit.amount - 0.009;
    const updated: FiscalDoc = {
      ...hit,
      amount: hit.amount,
      settlementStatus: fullyPaid ? "paid" : "partial",
      rcpDocNo,
      externalRef: externalRef?.trim() || hit.externalRef,
      tender,
    };
    const rcp: FiscalDoc = {
      id: crypto.randomUUID(),
      kind: "RCP",
      docNo: rcpDocNo,
      party: hit.party,
      partyType: hit.partyType,
      amount: pay,
      status: "issued",
      settlementStatus: "paid",
      at: new Date().toISOString(),
      guestName: hit.guestName,
      stayRef: hit.stayRef,
      stayId: hit.stayId,
      tender,
      externalRef: externalRef?.trim() || undefined,
    };
    set((s) => ({
      fiscalDocs: [rcp, ...s.fiscalDocs.map((d) => (d.id === id ? updated : d))],
    }));
    return { ok: true, doc: updated, rcpDocNo };
  },

  voidFiscalDoc: (id, reason) => {
    const hit = get().fiscalDocs.find((d) => d.id === id);
    if (!hit) return { ok: false, error: "FISCAL_DOC_NOT_FOUND" };
    if (hit.status !== "issued") {
      return { ok: false, error: "ONLY_ISSUED_DOCS_CAN_BE_VOIDED" };
    }
    if (hit.kind === "RCP") return { ok: false, error: "CANNOT_VOID_RECEIPT" };
    const trimmed = reason.trim();
    if (trimmed.length < 2) return { ok: false, error: "VOID_REASON_REQUIRED" };
    const updated: FiscalDoc = {
      ...hit,
      status: "void",
      voidReason: trimmed,
      amount: hit.amount,
    };
    set((s) => ({
      fiscalDocs: s.fiscalDocs.map((d) => (d.id === id ? updated : d)),
    }));
    return { ok: true, doc: updated };
  },

  reissueFiscalDoc: (id, reason) => {
    const voided = get().voidFiscalDoc(id, reason);
    if (!voided.ok) return voided;
    const prior = voided.doc;
    const kind = prior.kind === "PSBN" ? ("PSBN" as const) : ("INV" as const);
    const doc = get().issueFiscal({
      kind,
      party: prior.party,
      partyType: prior.partyType,
      amount: prior.amount,
      guestName: prior.guestName,
      stayRef: prior.stayRef,
      stayId: prior.stayId,
    });
    set((s) => ({
      fiscalDocs: s.fiscalDocs.map((d) =>
        d.id === id
          ? { ...d, status: "superseded" as const, voidReason: reason.trim() }
          : d,
      ),
    }));
    return { ok: true, doc, priorDocNo: prior.docNo };
  },

  issueFiscal: ({
    kind,
    party,
    partyType,
    amount,
    guestName,
    stayRef,
    stayId,
  }) => {
    const docNo = kind === "PSBN" ? allocatePsbnNo() : allocateInvoiceNo();
    const doc: FiscalDoc = {
      id: crypto.randomUUID(),
      kind,
      docNo,
      party,
      partyType,
      amount,
      status: "issued",
      settlementStatus: "unpaid",
      at: new Date().toISOString(),
      guestName,
      stayRef,
      stayId,
    };
    set((s) => ({ fiscalDocs: [doc, ...s.fiscalDocs] }));
    return doc;
  },

  issueStayTaxInvoice: async (stayId) => {
    const fo = useFrontOfficeStore.getState();
    const stay = fo.stays.find((s) => s.id === stayId);
    if (!stay) return { ok: false, error: "Stay not found" };
    const gate = canIssueTaxInvoice(stay);
    if (!gate.ok) return gate;

    const existing = get().fiscalDocs.find(
      (d) =>
        d.stayId === stayId &&
        d.status === "issued" &&
        (d.kind === "INV" || d.kind === "PSBN"),
    );
    if (existing) {
      const taxKind = existing.kind === "PSBN" ? ("PSBN" as const) : ("INV" as const);
      const linked = fo.attachTaxInvoice(stayId, {
        id: existing.id,
        docNo: existing.docNo,
        kind: taxKind,
        at: existing.at,
      });
      if (!linked.ok) return linked;
      return { ok: true, doc: existing };
    }

    const totals = folioTotals(stay);
    const amount = Math.max(totals.charged, 0);
    if (amount <= 0) {
      return {
        ok: false,
        error: "No taxable charges on folio — post charges before tax invoice",
      };
    }

    const agentBill = stay.source === "agent" && Boolean(stay.agencyName?.trim());
    const kind = agentBill ? ("PSBN" as const) : ("INV" as const);
    const party = agentBill
      ? stay.agencyName!.trim()
      : stay.guestName.trim();
    const partyType = agentBill ? ("agent" as const) : ("guest" as const);
    const folioId =
      partyType === "agent" && isApiUuid(stay.apiAgencyFolioId)
        ? stay.apiAgencyFolioId
        : stay.apiFolioId;
    if (!isApiUuid(folioId)) {
      return {
        ok: false,
        error: "Folio not synced to API — cannot issue gapless tax invoice",
      };
    }

    const remote = await syncIssueFiscalDocRemote({
      folioId,
      kind,
      amount,
      party,
      partyType,
      guestName: stay.guestName,
      stayRef: stay.confirmationNo,
      bookingId: isApiUuid(stay.apiBookingId) ? stay.apiBookingId : undefined,
      settlementStatus: totals.balance <= 0.5 ? "paid" : "unpaid",
      idempotencyKey: commandIdempotencyKey(
        "tax-inv",
        stay.apiBookingId ?? stay.id,
        kind,
        String(Math.round(amount * 100)),
      ),
    });
    if (!remote.ok) return { ok: false, error: remote.error };

    const doc: FiscalDoc = {
      id: remote.data.id,
      kind: remote.data.kind === "PSBN" ? "PSBN" : "INV",
      docNo: remote.data.docNo,
      party,
      partyType,
      amount: remote.data.amount,
      status: "issued",
      settlementStatus:
        remote.data.settlementStatus === "paid"
          ? "paid"
          : remote.data.settlementStatus === "partial"
            ? "partial"
            : "unpaid",
      at: new Date().toISOString(),
      guestName: stay.guestName,
      stayRef: stay.confirmationNo,
      stayId: stay.id,
      folioId,
    };
    set((s) => ({ fiscalDocs: [doc, ...s.fiscalDocs] }));
    const linked = fo.attachTaxInvoice(stayId, {
      id: doc.id,
      docNo: doc.docNo,
      kind,
      at: doc.at,
    });
    if (!linked.ok) return linked;
    return { ok: true, doc };
  },

  closeTillShift: (counted) => {
    const open = get().tillShifts.find((t) => !t.closedAt);
    const till = useFiscalStore.getState().tillBalance;
    const expected = open?.expected ?? till;
    const shift: TillShift = {
      id: open?.id ?? crypto.randomUUID(),
      openedAt: open?.openedAt ?? new Date().toISOString(),
      closedAt: new Date().toISOString(),
      openingFloat: open?.openingFloat ?? 10000,
      expected,
      counted,
      variance: counted - expected,
      cashier: open?.cashier ?? "Karma Dorji",
    };
    set((s) => ({
      tillShifts: [
        shift,
        ...s.tillShifts.filter((t) => t.id !== shift.id),
        {
          id: crypto.randomUUID(),
          openedAt: new Date().toISOString(),
          closedAt: null,
          openingFloat: counted,
          expected: counted,
          counted: null,
          variance: null,
          cashier: "Karma Dorji",
        },
      ],
    }));
    return shift;
  },

  matchDeposit: (amount, ref, shiftId) => {
    set((s) => ({
      bankDeposits: [
        {
          id: crypto.randomUUID(),
          amount,
          ref,
          matchedShiftId: shiftId,
          at: new Date().toISOString(),
        },
        ...s.bankDeposits,
      ],
    }));
  },

  forceChannelPush: async () => {
    set({
      lastChannelPushStatus: "failed",
      lastChannelPushError: "Channex / OTA channel manager sync is not connected yet.",
    });
    return {
      ok: false as const,
      error: "Channex / OTA channel manager sync is not connected yet.",
    };
  },

  setStopSell: (v) => set({ stopSell: v }),
  setMinStay: (n) => set({ minStay: Math.max(1, n) }),

  upsertGuide: (input) => {
    const existing = input.id
      ? get().guides.find((g) => g.id === input.id)
      : undefined;
    if (existing) {
      const next: GuideReg = {
        ...existing,
        name: input.name.trim(),
        tcr: input.tcr.trim(),
        phone: input.phone.trim(),
        languages: input.languages.trim(),
      };
      set((s) => ({
        guides: s.guides.map((g) => (g.id === existing.id ? next : g)),
      }));
      void import("./api").then(({ newIdempotencyKey, runCommand }) => {
        void runCommand("registry.upsertGuide", {
          name: next.name,
          cid: next.tcr || undefined,
          idempotencyKey: newIdempotencyKey(),
        });
      });
      return next;
    }
    const name = input.name.trim();
    const initials = name
      .split(/\s+/)
      .map((p) => p[0] ?? "")
      .join("")
      .slice(0, 2)
      .toUpperCase();
    const row: GuideReg = {
      id: crypto.randomUUID(),
      name,
      tcr: input.tcr.trim(),
      phone: input.phone.trim(),
      languages: input.languages.trim() || "Dzongkha · English",
      verified: false,
      initials: initials || "GD",
      activeTours: [],
      mealVoucherActive: true,
      guideBed: null,
    };
    set((s) => ({ guides: [row, ...s.guides] }));
    void import("./api").then(({ newIdempotencyKey, runCommand }) => {
      void runCommand("registry.upsertGuide", {
        name: row.name,
        cid: row.tcr || undefined,
        idempotencyKey: row.id,
      }).then((remote) => {
        if (remote.ok && remote.data && typeof remote.data === "object" && "id" in remote.data) {
          const apiId = String((remote.data as { id: string }).id);
          set((s) => ({
            guides: s.guides.map((g) => (g.id === row.id ? { ...g, id: apiId } : g)),
          }));
        }
      });
    });
    return row;
  },

  hydrateGuides: (rows) => {
    if (rows.length === 0) return;
    const prevById = new Map(get().guides.map((g) => [g.id, g]));
    const mapped: GuideReg[] = rows
      .filter((r) => r.active !== false)
      .map((row) => {
        const prev = prevById.get(row.id);
        const name = row.name.trim() || "Guide";
        const initials = name
          .split(/\s+/)
          .map((p) => p[0] ?? "")
          .join("")
          .slice(0, 2)
          .toUpperCase();
        return {
          id: row.id,
          name,
          tcr: row.tcr.trim(),
          phone: row.phone.trim(),
          languages: row.languages.trim() || prev?.languages || "Dzongkha · English",
          verified: row.verified,
          initials: initials || prev?.initials || "GD",
          activeTours: prev?.activeTours ?? [],
          mealVoucherActive: prev?.mealVoucherActive ?? false,
          guideBed: prev?.guideBed ?? null,
        };
      });
    set({ guides: mapped });
  },

  issueVoucher: (memberId, points) => {
    const m = get().loyalty.find((x) => x.id === memberId);
    if (!m) return { ok: false, error: "Member not found" };
    if (points <= 0 || points > m.points) return { ok: false, error: "Insufficient points" };
    set((s) => ({
      loyalty: s.loyalty.map((x) =>
        x.id === memberId ? { ...x, points: x.points - points } : x,
      ),
    }));
    return { ok: true, code: `VCH-${Date.now().toString().slice(-6)}` };
  },

  enrolLoyalty: (name, phone) => {
    const m: LoyaltyMember = {
      id: crypto.randomUUID(),
      name,
      phone,
      tier: "norbu",
      points: 200,
      nights: 0,
    };
    set((s) => ({ loyalty: [m, ...s.loyalty] }));
    void import("./api").then(({ newIdempotencyKey, runCommand }) => {
      void runCommand("loyalty.enrol", {
        guestId: m.id,
        idempotencyKey: newIdempotencyKey(),
      }).then((remote) => {
        if (!remote.ok) {
          console.error("[loyalty] enrol remote failed", remote.error);
        }
      });
    });
    return m;
  },

  bookEvent: (input) => {
    const ev: EventBooking = { ...input, id: crypto.randomUUID(), status: "confirmed" };
    set((s) => ({ events: [ev, ...s.events] }));
    return ev;
  },

  invoiceEvent: (id) => {
    const ev = get().events.find((e) => e.id === id);
    if (!ev) return { ok: false, error: "Event not found" };
    get().issueFiscal({
      kind: "INV",
      party: ev.title,
      partyType: "agent",
      amount: Math.round(ev.netAmount * 1.21),
    });
    set((s) => ({
      events: s.events.map((e) => (e.id === id ? { ...e, status: "invoiced" } : e)),
    }));
    return { ok: true };
  },

  bookService: (input) => {
    const job: ServiceJob = { ...input, id: crypto.randomUUID(), status: "booked" };
    set((s) => ({ services: [job, ...s.services] }));
    return job;
  },

  advanceService: (id) => {
    set((s) => ({
      services: s.services.map((j) => {
        if (j.id !== id) return j;
        const next =
          j.status === "booked" ? "dispatched" : j.status === "dispatched" ? "done" : "done";
        return { ...j, status: next };
      }),
    }));
  },

  updateCms: (patch) => set((s) => ({ cms: { ...s.cms, ...patch } })),
  toggleCampaign: (id) =>
    set((s) => ({
      campaigns: s.campaigns.map((c) => (c.id === id ? { ...c, active: !c.active } : c)),
    })),
  addCampaign: (c) =>
    set((s) => ({ campaigns: [{ ...c, id: crypto.randomUUID() }, ...s.campaigns] })),
  updateTemplates: (wa, email) => set({ waTemplate: wa, emailTemplate: email }),
  updateWebsite: (patch) => set((s) => ({ website: { ...s.website, ...patch } })),

  askAi: (q) => {
    const fo = useFrontOfficeStore.getState();
    const lower = q.toLowerCase();
    let a = "I can help with arrivals, balances, groups, and rooms. Try a more specific desk question.";
    if (lower.includes("unassigned")) {
      const list = fo.stays
        .filter((s) => !s.roomId && ["confirmed", "held"].includes(s.status))
        .map((s) => `${s.confirmationNo} · ${s.guestName} · ${s.typeCode}`)
        .join("\n");
      a = list
        ? `Unassigned arrivals:\n${list}`
        : "No unassigned near-term arrivals.";
    } else if (lower.includes("balance") || lower.includes("folio")) {
      const open = fo.stays
        .filter((s) => s.status === "checked_in" && folioBalance(s) > 0)
        .map((s) => `${s.roomNumber} ${s.guestName}: ${formatNu(folioBalance(s))}`)
        .join("\n");
      a = open || "All in-house folios are settled.";
    } else if (lower.includes("dirty") || lower.includes("housekeep")) {
      const dirty = fo.rooms.filter((r) => r.hkStatus === "dirty").map((r) => r.number);
      a = dirty.length ? `Dirty rooms: ${dirty.join(", ")}` : "No dirty rooms.";
    } else {
      a = "Live LLM assistant is not connected yet. Local desk queries supported: unassigned arrivals, open folio balances, dirty rooms.";
    }
    set((s) => ({
      aiLog: [{ id: crypto.randomUUID(), q, a, at: new Date().toISOString() }, ...s.aiLog].slice(0, 20),
    }));
    return a;
  },

  ownerPulse: () => {
    const fo = useFrontOfficeStore.getState();
    const fnb = useFnbStore.getState();
    const fiscal = useFiscalStore.getState();
    const inHouse = fo.stays.filter((s) => s.status === "checked_in");
    const occ = fo.rooms.filter((r) => inHouse.some((s) => s.roomId === r.id)).length;
    const occPct = Math.round((occ / fo.rooms.length) * 100);
    const roomRev = inHouse.reduce((s, st) => s + st.nightlyNet, 0);
    const adr = occ ? Math.round(roomRev / occ) : 0;
    const revpar = Math.round(roomRev / fo.rooms.length);
    const gross =
      roomRev +
      fnb.orders.reduce((s, o) => s + o.total, 0) +
      fiscal.purchases.reduce((s, p) => s + p.grandTotalBtn, 0);
    const openShift = get().tillShifts.find((t) => !t.closedAt);
    const tillFlags: string[] = [];
    if (openShift && !openShift.counted) tillFlags.push("Till shift still open — not reconciled");
    if (fnb.cart.length > 0) tillFlags.push(`POS cart has ${fnb.cart.length} unsold lines`);
    const voidFlags = fnb.kots
      .filter((k) => k.status === "cancelled")
      .map((k) => `Voided KOT ${k.ticketNo}`);
    return { occPct, adr, revpar, gross: roomRev + fnb.orders.reduce((s, o) => s + o.total, 0), tillFlags, voidFlags };
  },
}));

export { formatNu };
