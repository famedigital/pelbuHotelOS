import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChefHat,
  ClipboardList,
  Copy,
  History,
  Maximize2,
  Printer,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { PERSONAL_CHECKOUT_GATE_BTN, dietSummary, hasAllergy, stayCoversOn } from "@hos-v2/domain";
import { Badge, Button, Odometer } from "@hos-v2/ui";
import {
  folioBalance,
  formatNu,
  useFrontOfficeStore,
  type GroupMeta,
  type Stay,
} from "../lib/front-office-store";
import { runCommandRaw, sessionPropertyId } from "../lib/api";

type SettledCheck = {
  id: string;
  billNo: string;
  tableLabel: string;
  channel: string;
  settledAt: string | null;
  guestName: string | null;
  tenders: string;
  net: number;
  sc: number;
  bst: number;
  total: number;
  lines: { name: string; qty: number; netUnit: number }[];
};
import { useFiscalStore } from "../lib/fiscal-store";
import { useOpsStore } from "../lib/ops-store";
import { useSettingsStore } from "../lib/settings-store";
import { useExtrasStore } from "../lib/extras-store";
import { stayPax } from "../lib/stay-pax";

type PrintLogistics = {
  nationality: string;
  agency: string;
  agencyContact: string;
  guide: string;
  guideLicense: string;
  guidePhone: string;
  driver: string;
  driverPhone: string;
  vehicle: string;
  driverDorm: string;
  groupName: string;
  arrival: string;
  departure: string;
};

function joinTrip(time: string | null | undefined, flight: string | null | undefined, extra?: string | null): string {
  return [time?.trim(), flight?.trim(), extra?.trim()].filter(Boolean).join(" · ");
}

/** StayHub · Trip & Diet (server) first; legacy group meta only fills gaps. */
function logisticsForStay(
  stay: Stay,
  groupMeta: Record<string, GroupMeta>,
): PrintLogistics {
  const meta = stay.groupId ? groupMeta[stay.groupId] : undefined;
  const lg = stay.logistics;
  return {
    nationality: stay.nationality?.trim() || "—",
    agency: (lg?.agencyName || stay.agencyName || meta?.agencyName)?.trim() || "Direct / walk-in",
    agencyContact: meta?.agencyContact?.trim() || "",
    guide: (lg?.guideName || meta?.guideName)?.trim() || "—",
    guideLicense: (lg?.guideLicense || meta?.guideLicense)?.trim() || "",
    guidePhone: (lg?.guidePhone || meta?.guidePhone)?.trim() || "",
    driver: (lg?.driverName || meta?.driverName)?.trim() || "—",
    driverPhone: lg?.driverPhone?.trim() || "",
    vehicle: (lg?.vehiclePlate || meta?.vehicleNo)?.trim() || "—",
    driverDorm: meta?.driverDormBed?.trim() || "",
    groupName: stay.groupName?.trim() || meta?.name?.trim() || "—",
    arrival: joinTrip(lg?.arrivalTime, lg?.arrivalFlight, lg?.pickupPoint),
    departure: joinTrip(lg?.departureTime, lg?.departureFlight),
  };
}

export type PassKind = "kitchen" | "fb" | "hk" | "fo";

type PrintFormat = "a4" | "thermal80";

/** Ops default: clipboards A4 · F&B guest slip 80mm. */
export const DEFAULT_FORMAT_BY_PASS: Record<PassKind, PrintFormat> = {
  kitchen: "a4",
  fb: "thermal80",
  hk: "a4",
  fo: "a4",
};

type DepartmentPrintModalProps = {
  open: boolean;
  onClose: () => void;
  initialPass?: PassKind;
  /** Prefill FO reg / guest search (Stay deep-link). */
  initialStayId?: string | null;
  /** Full-page studio vs floating modal. */
  variant?: "modal" | "page";
  /** Sync route when pass changes (page mode). */
  onPassChange?: (pass: PassKind) => void;
};

const PASSES: {
  id: PassKind;
  label: string;
  short: string;
  hint: string;
  Icon: typeof ChefHat;
}[] = [
  {
    id: "kitchen",
    label: "Kitchen Briefing",
    short: "Kitchen",
    hint: "Covers · groups · diets",
    Icon: ChefHat,
  },
  {
    id: "fb",
    label: "F&B Guest Check",
    short: "F&B",
    hint: "Roster · guest slip",
    Icon: Sparkles,
  },
  {
    id: "hk",
    label: "HK Floor Run",
    short: "HK",
    hint: "Linen · maid · VIP",
    Icon: ClipboardList,
  },
  {
    id: "fo",
    label: "FO Handover / Reg",
    short: "FO",
    hint: "Reg · immigration · till",
    Icon: Users,
  },
];

type DietRow = { room: string; guest: string; diet: string; allergy: boolean };

const PRINT_JOBS_KEY = "hos-v2-dept-print-jobs";
const LAST_PRINT_KEY = "hos-v2-dept-print-last";
const MAX_PRINT_JOBS = 24;

const DIET_FLAG_LABEL: Record<string, string> = {
  diet_veg_strict: "Strict Vegetarian",
  diet_gluten_free: "Gluten Allergy",
  diet_no_pork: "No Pork / Beef",
  diet_jain: "Jain · No root vegetables",
  diet_nut_free: "Nut-free / VIP plating",
};

type DeptPrintJob = {
  id: string;
  pass: PassKind;
  format: PrintFormat;
  businessDate: string;
  at: string;
  label: string;
};

function loadPrintJobs(): DeptPrintJob[] {
  try {
    const raw = localStorage.getItem(PRINT_JOBS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DeptPrintJob[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error("[print-studio] load jobs failed", err);
    return [];
  }
}

function dietForStay(stay: Stay): string | null {
  const lg = stay.logistics;
  if (lg && (lg.dietTags.length > 0 || lg.allergyNote?.trim())) {
    return dietSummary(lg.dietTags, lg.allergyNote) || null;
  }
  const flags = stay.stayFlags ?? [];
  const diets = flags
    .filter((f) => f.startsWith("diet_"))
    .map((f) => DIET_FLAG_LABEL[f] ?? f.replace(/^diet_/, "").replace(/_/g, " "));
  if (diets.length) return diets.join(" · ");
  if (stay.vip && flags.includes("vip_nut_free")) return DIET_FLAG_LABEL.diet_nut_free;
  return null;
}

function occupancyLabel(
  roomHk: string,
  stay: Stay | undefined,
  businessDate: string,
): string {
  if (roomHk === "ooo") return "OOO";
  if (!stay) {
    if (roomHk === "dirty") return "Vacant Dirty";
    if (roomHk === "clean" || roomHk === "inspected") return "Vacant Ready";
    return "Vacant";
  }
  if (stay.status === "checked_in" && stay.checkOut === businessDate) return "Departing";
  if (stay.status === "checked_in") return "Stayover";
  if (stay.checkIn === businessDate) return "Arriving";
  return "Assigned";
}

/** HK run order: departures, then arrivals to turn, dirty vacants, stayovers, ready, OOO. */
function hkPriority(roomHk: string, stay: Stay | undefined, businessDate: string): number {
  if (roomHk === "ooo") return 9;
  if (stay?.status === "checked_in" && stay.checkOut === businessDate) return 0;
  if (stay && stay.status !== "checked_in" && stay.checkIn === businessDate) return stay.vip ? 1 : 2;
  if (!stay && roomHk === "dirty") return 3;
  if (stay?.status === "checked_in") return stay.vip ? 4 : 5;
  return 6;
}

function relativePrintTime(iso: string | null): string {
  if (!iso) return "Never printed this shift";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return new Date(iso).toLocaleString("en-GB");
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleString("en-GB");
}

function floorLabel(floor: number): string {
  if (floor === 0) return "Ground";
  if (floor === 1) return "1st";
  if (floor === 2) return "2nd";
  if (floor === 3) return "3rd";
  return `${floor}th`;
}

export function DepartmentPrintModal({
  open,
  onClose,
  initialPass = "kitchen",
  initialStayId = null,
  variant = "modal",
  onPassChange,
}: DepartmentPrintModalProps) {
  const reduce = useReducedMotion();
  const isPage = variant === "page";
  const [pass, setPass] = useState<PassKind>(initialPass);
  const [format, setFormat] = useState<PrintFormat>(
    DEFAULT_FORMAT_BY_PASS[initialPass],
  );
  const [formatManual, setFormatManual] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [printJobs, setPrintJobs] = useState<DeptPrintJob[]>(() => loadPrintJobs());
  const [fbOrderId, setFbOrderId] = useState<string>("");
  const [foGuestQuery, setFoGuestQuery] = useState("");
  const [foStayId, setFoStayId] = useState<string | null>(initialStayId);
  const [hkFloor, setHkFloor] = useState<number | "all">("all");
  const [hkDirtyOnly, setHkDirtyOnly] = useState(false);
  const [zoom, setZoom] = useState(1);
  /** When true, ResizeObserver must not override user ± until Fit / pass / format. */
  const [zoomManual, setZoomManual] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const sheetCssMm = format === "thermal80" ? 80 : 210;

  const fitZoomToStage = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const pad = 16;
    const usable = Math.max(120, el.clientWidth - pad);
    /* CSS mm ≈ 96dpi CSS pixels — screen zoom only; print CSS clears transform. */
    const nativePx = (sheetCssMm / 25.4) * 96;
    const next = Math.min(2, Math.max(0.4, (usable * 0.94) / nativePx));
    setZoom(Number(next.toFixed(2)));
    setZoomManual(false);
  }, [sheetCssMm]);

  useEffect(() => {
    if (!open) return;
    const nextPass: PassKind = initialStayId ? "fo" : initialPass;
    setPass(nextPass);
    setFormatManual(false);
    setFormat(DEFAULT_FORMAT_BY_PASS[nextPass]);
    setZoomManual(false);
    if (initialStayId) setFoStayId(initialStayId);
  }, [open, initialPass, initialStayId]);

  useEffect(() => {
    if (!open) return;
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      if (!zoomManual) fitZoomToStage();
      return;
    }
    const ro = new ResizeObserver(() => {
      if (!zoomManual) fitZoomToStage();
    });
    ro.observe(el);
    if (!zoomManual) fitZoomToStage();
    return () => ro.disconnect();
  }, [open, format, pass, zoomManual, fitZoomToStage, isPage]);

  useEffect(() => {
    if (!open) return;
    document.body.dataset.printFormat = format;
    return () => {
      delete document.body.dataset.printFormat;
    };
  }, [open, format]);

  const selectPass = useCallback(
    (next: PassKind) => {
      setPass(next);
      setFormatManual(false);
      setFormat(DEFAULT_FORMAT_BY_PASS[next]);
      setZoomManual(false);
      onPassChange?.(next);
    },
    [onPassChange],
  );

  const pickFormat = useCallback((next: PrintFormat) => {
    setFormatManual(true);
    setFormat(next);
    setZoomManual(false);
  }, []);

  const persistJob = useCallback((job: DeptPrintJob) => {
    setPrintJobs((prev) => {
      const next = [job, ...prev].slice(0, MAX_PRINT_JOBS);
      try {
        localStorage.setItem(PRINT_JOBS_KEY, JSON.stringify(next));
        localStorage.setItem(LAST_PRINT_KEY, job.at);
      } catch (err) {
        console.error("[print-studio] persist job failed", err);
      }
      return next;
    });
  }, []);

  const hotelName = useSettingsStore((s) => s.hotelName);
  const dzongkhag = useSettingsStore((s) => s.dzongkhag);
  const hotelAddress = useSettingsStore((s) => s.address);
  const hotelPhone = useSettingsStore((s) => s.phone);
  const hotelTpn = useSettingsStore((s) => s.tpn);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const stays = useFrontOfficeStore((s) => s.stays);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const groupMeta = useFrontOfficeStore((s) => s.groupMeta);
  const [orders, setOrders] = useState<SettledCheck[]>([]);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  useEffect(() => {
    if (!open || pass !== "fb" || !businessDate) return;
    let cancelled = false;
    void runCommandRaw<{ checks: SettledCheck[] }>("pos.settledChecks.list", {
      propertyId: sessionPropertyId(),
      businessDate,
    }).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        console.error("[print] settled checks load failed", res.error);
        setOrdersError(res.error);
        return;
      }
      setOrdersError(null);
      setOrders(res.data.checks);
    });
    return () => {
      cancelled = true;
    };
  }, [open, pass, businessDate]);
  const tillBalance = useFiscalStore((s) => s.tillBalance);
  const purchases = useFiscalStore((s) => s.purchases);
  const maids = useOpsStore((s) => s.maids);
  const assignments = useOpsStore((s) => s.assignments);
  const tillShifts = useExtrasStore((s) => s.tillShifts);

  const inHouse = useMemo(
    () => stays.filter((s) => s.status === "checked_in"),
    [stays],
  );

  /** DOT / RBP style — foreign nationals with guide & vehicle. */
  const immigrationRows = useMemo(
    () =>
      inHouse
        .filter((s) => {
          const nat = s.nationality?.trim().toLowerCase() ?? "";
          return nat && nat !== "bhutanese";
        })
        .map((s) => ({ stay: s, log: logisticsForStay(s, groupMeta) })),
    [inHouse, groupMeta],
  );

  /** Everyone the kitchen feeds today: in-house plus today's expected arrivals. */
  const kitchenStays = useMemo(
    () =>
      stays.filter(
        (s) =>
          s.status === "checked_in" ||
          ((s.status === "confirmed" || s.status === "held") && s.checkIn === businessDate),
      ),
    [stays, businessDate],
  );

  const covers = useMemo(() => {
    let pax = 0;
    let breakfast = 0;
    let lunch = 0;
    let dinner = 0;
    let estimated = 0;
    for (const s of kitchenStays) {
      const n = stayPax(s);
      if (s.adults == null && s.children == null) estimated += 1;
      pax += n;
      const c = stayCoversOn({
        date: businessDate,
        checkIn: s.checkIn,
        checkOut: s.checkOut,
        pax: n,
        planForNight: (night) => s.dailyPlans?.find((d) => d.date === night)?.mealPlan ?? s.mealPlan,
      });
      breakfast += c.breakfast;
      lunch += c.lunch;
      dinner += c.dinner;
    }
    return { pax, breakfast, lunch, dinner, estimated };
  }, [kitchenStays, businessDate]);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        pax: number;
        timing: string;
        rooms: string[];
        agency: string;
        guide: string;
        guidePhone: string;
        guideLicense: string;
        driver: string;
        vehicle: string;
        nationalities: string[];
      }
    >();
    for (const s of kitchenStays) {
      if (!s.groupName && !s.groupId) continue;
      const log = logisticsForStay(s, groupMeta);
      const key = s.groupId ?? s.groupName ?? s.id;
      const cur = map.get(key) ?? {
        name: log.groupName !== "—" ? log.groupName : (s.groupName ?? "Group"),
        pax: 0,
        timing: "Standard service",
        rooms: [],
        agency: log.agency,
        guide: log.guide,
        guidePhone: log.guidePhone,
        guideLicense: log.guideLicense,
        driver: log.driver,
        vehicle: log.vehicle,
        nationalities: [],
      };
      cur.pax += stayPax(s);
      if (s.roomNumber && !cur.rooms.includes(s.roomNumber)) {
        cur.rooms.push(s.roomNumber);
      }
      if (log.nationality !== "—" && !cur.nationalities.includes(log.nationality)) {
        cur.nationalities.push(log.nationality);
      }
      if (cur.timing === "Standard service") {
        const trip = [
          s.checkIn === businessDate && log.arrival ? `Arr ${log.arrival}` : "",
          s.checkOut === businessDate && log.departure ? `Dep ${log.departure}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        const note = s.notes?.trim();
        if (trip) cur.timing = trip;
        else if (note) cur.timing = note;
      }
      map.set(key, cur);
    }
    return [...map.values()];
  }, [kitchenStays, groupMeta, businessDate]);

  const diets: DietRow[] = useMemo(
    () =>
      kitchenStays
        .map((s) => {
          const diet = dietForStay(s);
          if (!diet) return null;
          return {
            room: s.roomNumber ?? "—",
            guest: s.guestName,
            diet,
            allergy: s.logistics ? hasAllergy(s.logistics.dietTags, s.logistics.allergyNote) : false,
          };
        })
        .filter((r): r is DietRow => r != null)
        .sort((a, b) => Number(b.allergy) - Number(a.allergy) || a.room.localeCompare(b.room)),
    [kitchenStays],
  );

  const openShift = tillShifts.find((t) => !t.closedAt);
  const cashPurchases = purchases
    .filter((p) => p.paymentMode === "cash")
    .reduce((s, p) => s + p.grandTotalBtn, 0);
  const unresolved = inHouse.filter((s) => folioBalance(s) > PERSONAL_CHECKOUT_GATE_BTN);

  const fbOrder =
    orders.find((o) => o.id === fbOrderId) ?? orders[0] ?? null;

  const foCandidates = useMemo(() => {
    const q = foGuestQuery.trim().toLowerCase();
    return stays
      .filter((s) => s.status === "checked_in" || s.status === "confirmed")
      .filter(
        (s) =>
          !q ||
          s.guestName.toLowerCase().includes(q) ||
          (s.roomNumber?.toLowerCase().includes(q) ?? false) ||
          s.confirmationNo.toLowerCase().includes(q),
      );
  }, [stays, foGuestQuery]);

  const foRegStay =
    (foStayId ? stays.find((s) => s.id === foStayId) : null) ??
    foCandidates[0] ??
    inHouse[0] ??
    null;

  const lastPrintAt = useMemo(() => {
    try {
      return localStorage.getItem(LAST_PRINT_KEY);
    } catch (err) {
      console.error("[print-studio] read last print failed", err);
      return null;
    }
  }, [printJobs]);

  const sinceMs = lastPrintAt ? Date.parse(lastPrintAt) : 0;

  const handoverDeltas = useMemo(() => {
    const arrivals = stays.filter(
      (s) =>
        s.checkIn === businessDate &&
        (s.status === "confirmed" || s.status === "checked_in"),
    );
    const folioPosts = inHouse.flatMap((s) =>
      s.folioLines
        .filter(
          (l) =>
            !l.voided &&
            l.kind !== "payment" &&
            (sinceMs === 0 || Date.parse(l.postedAt) > sinceMs),
        )
        .map((l) => ({
          room: s.roomNumber ?? "—",
          guest: s.guestName,
          desc: l.description,
          amt: l.totalAmount,
        })),
    );
    return { arrivals, folioPosts };
  }, [stays, inHouse, businessDate, sinceMs]);

  const floors = useMemo(() => {
    const set = new Set(rooms.map((r) => r.floor));
    return [...set].sort((a, b) => a - b);
  }, [rooms]);

  const filteredHkRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (hkFloor !== "all" && r.floor !== hkFloor) return false;
      if (hkDirtyOnly && r.hkStatus !== "dirty") return false;
      return true;
    });
  }, [rooms, hkFloor, hkDirtyOnly]);

  /** In-house occupant first, else today's assigned arrival — HK must see arrivals, not "vacant". */
  const hkStayForRoom = useMemo(() => {
    const m = new Map<string, Stay>();
    for (const s of stays) {
      if (!s.roomId) continue;
      if (s.status === "checked_in") m.set(s.roomId, s);
    }
    for (const s of stays) {
      if (!s.roomId || m.has(s.roomId)) continue;
      if ((s.status === "confirmed" || s.status === "held") && s.checkIn === businessDate) m.set(s.roomId, s);
    }
    return m;
  }, [stays, businessDate]);

  const hkStats = useMemo(
    () => ({
      dirty: rooms.filter((r) => r.hkStatus === "dirty").length,
      ready: rooms.filter((r) => r.hkStatus === "clean" || r.hkStatus === "inspected")
        .length,
      ooo: rooms.filter((r) => r.hkStatus === "ooo").length,
    }),
    [rooms],
  );

  const passKpi = useMemo(() => {
    switch (pass) {
      case "kitchen":
        return [
          { label: "Pax", value: covers.pax },
          { label: "BF", value: covers.breakfast },
          { label: "Diets", value: diets.length },
          { label: "Groups", value: groups.length },
        ];
      case "fb":
        return [
          { label: "In-house", value: inHouse.length },
          { label: "Tickets", value: orders.length },
          {
            label: "Open total",
            value: Math.round(fbOrder?.total ?? 0),
            money: true,
          },
        ];
      case "hk":
        return [
          { label: "Dirty", value: hkStats.dirty },
          { label: "Ready", value: hkStats.ready },
          { label: "OOO", value: hkStats.ooo },
          { label: "Shown", value: filteredHkRooms.length },
        ];
      case "fo":
        return [
          { label: "Arrivals", value: handoverDeltas.arrivals.length },
          { label: "Foreign", value: immigrationRows.length },
          { label: "Open folios", value: unresolved.length },
          {
            label: "Till",
            value: Math.round(tillBalance - cashPurchases),
            money: true,
          },
        ];
    }
  }, [
    pass,
    covers,
    diets.length,
    groups.length,
    inHouse.length,
    orders.length,
    fbOrder?.total,
    hkStats,
    filteredHkRooms.length,
    handoverDeltas,
    immigrationRows.length,
    unresolved.length,
    tillBalance,
    cashPurchases,
  ]);

  const doPrint = useCallback(
    (reprintJob?: DeptPrintJob) => {
      const activePass = reprintJob?.pass ?? pass;
      const activeFormat = reprintJob?.format ?? format;
      const label = PASSES.find((p) => p.id === activePass)?.label ?? activePass;
      if (reprintJob) {
        setPass(reprintJob.pass);
        setFormat(reprintJob.format);
        onPassChange?.(reprintJob.pass);
      }
      const job: DeptPrintJob = {
        id: crypto.randomUUID(),
        pass: activePass,
        format: activeFormat,
        businessDate,
        at: new Date().toISOString(),
        label,
      };
      persistJob(job);
      toast.success(reprintJob ? "Reprint queued" : "Print queued", {
        description: `${label} · ${activeFormat.toUpperCase()} · ${businessDate}`,
      });
      window.setTimeout(() => window.print(), 80);
    },
    [pass, format, businessDate, persistJob, onPassChange],
  );

  const copySummary = useCallback(async () => {
    const label = PASSES.find((p) => p.id === pass)?.label ?? pass;
    const root = document.getElementById("hos-print-root");
    const body =
      root?.innerText?.trim().slice(0, 3500) ||
      `${label} · ${businessDate}`;
    const text = `${hotelName} · ${label} (${businessDate})\n${"—".repeat(28)}\n${body}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Copied for WhatsApp / Telegram");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Copy blocked by browser — please use Print");
    }
  }, [pass, businessDate, hotelName]);

  const sendToInnoraBot = useCallback(async () => {
    const label = PASSES.find((p) => p.id === pass)?.label ?? pass;
    const root = document.getElementById("hos-print-root");
    const snippet =
      root?.innerText?.trim().slice(0, 3200) ||
      `${label} · business date ${businessDate}\n(Open Print Studio sheet for full clipboard.)`;
    const { hermesPostDepartmentPass } = await import("../lib/hermes-remote");
    const res = await hermesPostDepartmentPass({ pass, text: snippet });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Sent to Innora Bot", {
      description:
        res.data.delivery === "telegram"
          ? `Chat ${res.data.chatId}`
          : `Queued locally (${res.data.error ?? "bot offline"})`,
    });
  }, [pass, businessDate]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        doPrint();
        return;
      }
      if (typing) return;
      const idx = Number(e.key);
      if (idx >= 1 && idx <= 4) {
        e.preventDefault();
        selectPass(PASSES[idx - 1]!.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, doPrint, selectPass]);

  const filtersBlock = (
    <>
      {pass === "fb" ? (
        <label className="grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
          F&amp;B settled ticket
          <select
            value={fbOrder?.id ?? ""}
            onChange={(e) => setFbOrderId(e.target.value)}
            className="hos-input !rounded-[10px] !py-2 !text-[12.5px]"
          >
            {orders.length === 0 ? (
              <option value="">{ordersError ? "Could not load checks" : "No settled checks today"}</option>
            ) : (
              orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.billNo || o.id.slice(0, 8)} · {o.tableLabel || "Walk-up"} ·{" "}
                  {formatNu(o.total)}
                </option>
              ))
            )}
          </select>
        </label>
      ) : null}

      {pass === "fo" ? (
        <div className="grid gap-2">
          <label className="grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
            Find guest
            <div className="hos-search-field relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--hos-ink-3)]"
                strokeWidth={1.8}
                aria-hidden
              />
              <input
                value={foGuestQuery}
                onChange={(e) => setFoGuestQuery(e.target.value)}
                placeholder="Name · room · conf"
                className="hos-input w-full !rounded-[10px] !py-2 !pl-8 !text-[12.5px]"
              />
            </div>
          </label>
          <label className="grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
            Registration card
            <select
              value={foRegStay?.id ?? ""}
              onChange={(e) => setFoStayId(e.target.value)}
              className="hos-input !rounded-[10px] !py-2 !text-[12.5px]"
            >
              {foCandidates.length === 0 ? (
                <option value="">No matches</option>
              ) : (
                foCandidates.map((s) => (
                  <option key={s.id} value={s.id}>
                    Rm {s.roomNumber ?? "—"} · {s.guestName}
                  </option>
                ))
              )}
            </select>
          </label>
        </div>
      ) : null}

      {pass === "hk" ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[140px] flex-1 grid gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
            Floor
            <select
              value={hkFloor === "all" ? "all" : String(hkFloor)}
              onChange={(e) =>
                setHkFloor(
                  e.target.value === "all" ? "all" : Number(e.target.value),
                )
              }
              className="hos-input !rounded-[10px] !py-2 !text-[12.5px]"
            >
              <option value="all">All floors</option>
              {floors.map((f) => (
                <option key={f} value={f}>
                  {floorLabel(f)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            role="switch"
            aria-checked={hkDirtyOnly}
            onClick={() => setHkDirtyOnly((v) => !v)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-[12px] font-semibold transition ${
              hkDirtyOnly
                ? "border-[var(--hos-ruby,#b3261b)] bg-[var(--hos-tile-4,#f3dccf)] text-[var(--hos-ruby,#b3261b)]"
                : "border-[var(--hos-line)] bg-[var(--hos-canvas-2)] text-[var(--hos-ink-2)]"
            }`}
          >
            Dirty only
          </button>
        </div>
      ) : null}
    </>
  );

  const studioBody = (
    <div
      className={`flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row ${
        isPage
          ? "rounded-[18px] border border-[var(--hos-line)] bg-[var(--hos-cell)] shadow-[var(--hos-card-shadow)]"
          : ""
      }`}
    >
      {/* —— DESKTOP LEFT CONTROL RAIL (lg+) —— */}
      <aside className="no-print hidden w-[312px] shrink-0 flex-col border-r border-[var(--hos-line)] bg-[var(--hos-cell)] lg:flex">
        <div className="flex items-start justify-between gap-2 border-b border-[var(--hos-line)] px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="m-0 text-[1.25rem] font-semibold leading-tight tracking-[-0.02em] text-[var(--hos-ink)]">
                Print Studio
              </h2>
              <Badge tone="default">{businessDate.slice(5)}</Badge>
            </div>
            <p className="m-0 mt-0.5 text-[11.5px] font-medium text-[var(--hos-ink-3)]">
              Auto-sized · Last printed {relativePrintTime(lastPrintAt)}
            </p>
          </div>
          {!isPage ? (
            <Button
              size="sm"
              variant="ghost"
              className="!size-8 !min-h-8 !p-0"
              onClick={onClose}
              aria-label="Close print studio"
            >
              <X className="size-4" strokeWidth={2} />
            </Button>
          ) : null}
        </div>

        <div className="hos-scrollbar-slim flex-1 space-y-4 overflow-y-auto px-3.5 py-3.5">
          {/* Pass cards */}
          <div className="space-y-1.5">
            <div className="px-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--hos-ink-3)]">
              Document Pass (keys 1–4)
            </div>
            {PASSES.map((p, i) => {
              const active = pass === p.id;
              const Icon = p.Icon;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPass(p.id)}
                  className={`flex w-full items-center gap-2.5 rounded-[13px] border px-3 py-2 text-left transition-all ${
                    active
                      ? "border-[var(--hos-accent)] bg-[var(--hos-tile-1,#f7e5b2)] shadow-[var(--hos-card-shadow)]"
                      : "border-[var(--hos-line)] bg-[var(--hos-canvas-2)] hover:border-[var(--hos-line-2)] hover:bg-[var(--hos-cell)]"
                  }`}
                >
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-[10px] ${
                      active
                        ? "bg-[var(--hos-accent)] text-[var(--hos-accent-ink,#1f1603)] shadow-[var(--hos-accent-glow)]"
                        : "border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
                    }`}
                  >
                    <Icon className="size-4" strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1.5">
                      <span
                        className={`truncate text-[13px] font-semibold ${
                          active ? "text-[var(--hos-accent-ink,#1f1603)]" : "text-[var(--hos-ink)]"
                        }`}
                      >
                        {p.label}
                      </span>
                      <kbd className="rounded border border-[var(--hos-line)] bg-[var(--hos-cell)]/70 px-1.5 font-mono text-[9.5px] text-[var(--hos-ink-3)]">
                        {i + 1}
                      </kbd>
                    </span>
                    <span
                      className={`block truncate text-[11px] ${
                        active ? "text-[var(--hos-accent-ink,#1f1603)]/80" : "text-[var(--hos-ink-3)]"
                      }`}
                    >
                      {p.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* 2x2 Pastel KPI summary */}
          <div className="grid grid-cols-2 gap-1.5">
            {passKpi.map((k, idx) => {
              const tileBg = [
                "bg-[var(--hos-tile-1,#f7e5b2)]",
                "bg-[var(--hos-tile-2,#dce8da)]",
                "bg-[var(--hos-tile-3,#d9e5f3)]",
                "bg-[var(--hos-tile-4,#f3dccf)]",
              ][idx % 4];
              return (
                <div
                  key={k.label}
                  className={`rounded-[12px] border border-[var(--hos-line)] px-2.5 py-2 ${tileBg}`}
                >
                  <div className="truncate text-[10.5px] font-medium text-[var(--hos-ink-2)]">
                    {k.label}
                  </div>
                  {"money" in k && k.money ? (
                    <Odometer
                      value={k.value}
                      prefix="Nu. "
                      className="text-[14px] font-semibold tabular-nums tracking-tight text-[var(--hos-ink)]"
                    />
                  ) : (
                    <Odometer
                      value={k.value}
                      className="text-[15px] font-semibold tabular-nums tracking-tight text-[var(--hos-ink)]"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Paper size */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--hos-ink-3)]">
                Paper Size
              </span>
              <span className="rounded-full bg-[var(--hos-tile-2,#dce8da)] px-2 py-0.5 text-[10px] font-semibold text-[var(--hos-emerald)]">
                {formatManual ? "Custom" : "Auto-picked"}
              </span>
            </div>
            <div className="levena-seg-track grid grid-cols-2 gap-1 p-1">
              {(["a4", "thermal80"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => pickFormat(f)}
                  className={`h-8 rounded-[8px] text-[12px] font-semibold transition ${
                    format === f
                      ? "levena-seg-thumb text-[var(--hos-ink)]"
                      : "text-[var(--hos-ink-3)] hover:text-[var(--hos-ink)]"
                  }`}
                >
                  {f === "a4" ? "A4 Sheet" : "80mm Slip"}
                </button>
              ))}
            </div>
          </div>

          {/* Contextual filters */}
          {pass !== "kitchen" ? (
            <div className="space-y-2 rounded-[14px] border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] p-2.5">
              {filtersBlock}
            </div>
          ) : null}

          {/* Recent prints toggle */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="flex w-full items-center justify-between rounded-[11px] border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] px-3 py-2 text-[12px] font-semibold text-[var(--hos-ink-2)] transition hover:text-[var(--hos-ink)]"
            >
              <span className="inline-flex items-center gap-2">
                <History className="size-3.5" strokeWidth={2} />
                Recent Prints
              </span>
              <span className="rounded-full bg-[var(--hos-cell)] px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums">
                {printJobs.length}
              </span>
            </button>
            <AnimatePresence>
              {historyOpen ? (
                <motion.div
                  initial={reduce ? false : { height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={reduce ? undefined : { height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="hos-scrollbar-slim max-h-40 space-y-1 overflow-y-auto pt-1">
                    {printJobs.length === 0 ? (
                      <p className="m-0 rounded-[10px] border border-dashed border-[var(--hos-line)] py-3 text-center text-[11px] text-[var(--hos-ink-3)]">
                        No prints yet today
                      </p>
                    ) : (
                      printJobs.map((j) => (
                        <div
                          key={j.id}
                          className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[var(--hos-ink)]">{j.label}</div>
                            <div className="text-[10px] text-[var(--hos-ink-3)]">
                              {j.format.toUpperCase()} ·{" "}
                              {new Date(j.at).toLocaleTimeString("en-GB", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="!h-7 !min-h-7 !px-2 !text-[11px]"
                            onClick={() => doPrint(j)}
                          >
                            Reprint
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>

        {/* Desktop pinned action footer */}
        <div className="shrink-0 space-y-2 border-t border-[var(--hos-line)] bg-[var(--hos-cell)] p-3.5">
          <Button
            size="md"
            variant="primary"
            className="w-full"
            onClick={() => doPrint()}
          >
            <Printer className="size-4" strokeWidth={2.2} />
            Print Now
          </Button>
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void copySummary()}
            >
              {copied ? (
                <Check className="size-3.5 text-[var(--hos-emerald)]" strokeWidth={2.4} />
              ) : (
                <Copy className="size-3.5" strokeWidth={2} />
              )}
              {copied ? "Copied!" : "Copy Text"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void sendToInnoraBot()}
            >
              <Send className="size-3.5" strokeWidth={2} />
              Send Bot
            </Button>
          </div>
        </div>
      </aside>

      {/* —— MOBILE / TABLET COMPACT HEADER (< lg) —— */}
      <header className="no-print shrink-0 border-b border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-2 lg:hidden">
        <div className="flex items-center gap-2">
          <div className="levena-seg-track grid flex-1 grid-cols-4 gap-0.5 p-0.5">
            {PASSES.map((p) => {
              const active = pass === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPass(p.id)}
                  className={`h-8 truncate rounded-[8px] px-1 text-[11.5px] font-semibold transition ${
                    active
                      ? "bg-[var(--hos-accent)] text-[var(--hos-accent-ink,#1f1603)] shadow-sm"
                      : "text-[var(--hos-ink-3)]"
                  }`}
                >
                  {p.short}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setMobileOptionsOpen((v) => !v)}
            aria-expanded={mobileOptionsOpen}
            aria-label="Print options"
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border px-2.5 text-[12px] font-semibold transition ${
              mobileOptionsOpen
                ? "border-[var(--hos-accent)] bg-[var(--hos-tile-1,#f7e5b2)] text-[var(--hos-accent-ink,#1f1603)]"
                : "border-[var(--hos-line)] bg-[var(--hos-canvas-2)] text-[var(--hos-ink-2)]"
            }`}
          >
            <SlidersHorizontal className="size-3.5" strokeWidth={2} />
            <span className="hidden sm:inline">Options</span>
          </button>
          {!isPage ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print studio"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] text-[var(--hos-ink-2)]"
            >
              <X className="size-4" strokeWidth={2} />
            </button>
          ) : null}
        </div>

        <AnimatePresence>
          {mobileOptionsOpen ? (
            <motion.div
              initial={reduce ? false : { height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={reduce ? undefined : { height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="space-y-2.5 pt-2.5">
                <div className="grid grid-cols-4 gap-1">
                  {passKpi.map((k, idx) => {
                    const tileBg = [
                      "bg-[var(--hos-tile-1,#f7e5b2)]",
                      "bg-[var(--hos-tile-2,#dce8da)]",
                      "bg-[var(--hos-tile-3,#d9e5f3)]",
                      "bg-[var(--hos-tile-4,#f3dccf)]",
                    ][idx % 4];
                    return (
                      <div
                        key={k.label}
                        className={`rounded-[10px] border border-[var(--hos-line)] px-2 py-1.5 ${tileBg}`}
                      >
                        <div className="truncate text-[9.5px] font-medium text-[var(--hos-ink-2)]">
                          {k.label}
                        </div>
                        <div className="truncate text-[13px] font-semibold tabular-nums text-[var(--hos-ink)]">
                          {"money" in k && k.money ? `Nu. ${k.value}` : k.value}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <div className="levena-seg-track grid flex-1 grid-cols-2 gap-1 p-0.5">
                    {(["a4", "thermal80"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => pickFormat(f)}
                        className={`h-8 rounded-[8px] text-[12px] font-semibold transition ${
                          format === f
                            ? "levena-seg-thumb text-[var(--hos-ink)]"
                            : "text-[var(--hos-ink-3)]"
                        }`}
                      >
                        {f === "a4" ? "A4 Sheet" : "80mm Slip"}
                      </button>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void sendToInnoraBot()}
                  >
                    <Send className="size-3.5" strokeWidth={2} />
                    Bot
                  </Button>
                </div>
                {pass !== "kitchen" ? filtersBlock : null}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </header>

      {/* —— RIGHT / MAIN FULL-HEIGHT LIVE PREVIEW STAGE —— */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--hos-canvas-2)]">
        {/* Floating zoom bar */}
        <div className="no-print flex shrink-0 items-center justify-between gap-2 border-b border-[var(--hos-line)] bg-[var(--hos-cell)]/70 px-3 py-1.5">
          <div className="min-w-0 truncate text-[12px] font-semibold text-[var(--hos-ink-2)]">
            {PASSES.find((p) => p.id === pass)?.label}
            <span className="ml-1.5 font-normal text-[var(--hos-ink-3)]">
              · {format === "thermal80" ? "80mm Thermal" : "A4 Clipboard"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out"
              className="levena-pill-btn inline-flex size-7 items-center justify-center"
              onClick={() => {
                setZoomManual(true);
                setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(1))));
              }}
            >
              <ZoomOut className="size-3.5" strokeWidth={2} />
            </button>
            <span className="min-w-[2.75rem] text-center font-mono text-[11px] font-semibold tabular-nums text-[var(--hos-ink-2)]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              className="levena-pill-btn inline-flex size-7 items-center justify-center"
              onClick={() => {
                setZoomManual(true);
                setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(1))));
              }}
            >
              <ZoomIn className="size-3.5" strokeWidth={2} />
            </button>
            <button
              type="button"
              aria-label="Fit to screen"
              title="Fit width"
              className="levena-pill-btn inline-flex h-7 items-center gap-1 px-2 text-[11px] font-semibold"
              onClick={() => fitZoomToStage()}
            >
              <Maximize2 className="size-3" strokeWidth={2} aria-hidden />
              Fit
            </button>
          </div>
        </div>

      {/* Warm Stone Preview Stage — smooth transition, crisp paper elevation */}
      <div
        ref={stageRef}
        className="hos-print-stage hos-scroll-thin min-h-0 flex-1 overflow-auto bg-[var(--hos-canvas-2)] p-3 sm:p-5"
      >
        <div
          className="hos-print-zoom mx-auto origin-top transition-transform duration-150"
          style={{
            transform: `scale(${zoom})`,
            width: format === "thermal80" ? "80mm" : "210mm",
            maxWidth: format === "thermal80" ? "80mm" : "210mm",
            marginBottom: `${(zoom - 1) * (format === "thermal80" ? 200 : 900)}px`,
          }}
        >
        <motion.div
          key={`${pass}-${format}`}
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduce ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <div
            id="hos-print-root"
            className={`pass-sheet rounded-[14px] border border-black/10 bg-white p-6 text-[#0f172a] shadow-[0_18px_46px_-22px_rgba(20,20,18,0.35)] ${
              format === "thermal80"
                ? "pass-thermal mx-auto max-w-[80mm] rounded-lg p-3 text-[11px] shadow-md"
                : ""
            }`}
          >
            <header className="mb-4 flex items-start justify-between gap-3 border-b-2 border-black pb-3">
              <div>
                <h1 className="m-0 text-xl font-black uppercase tracking-tight">
                  {hotelName}
                </h1>
                <p className="m-0 mt-0.5 text-xs font-semibold">
                  {hotelAddress ? `${hotelAddress} · ` : ""}
                  {dzongkhag} Dzongkhag · Kingdom of Bhutan
                </p>
                {hotelPhone || hotelTpn ? (
                  <p className="m-0 mt-0.5 text-[11px]">
                    {[hotelPhone, hotelTpn ? `TPN ${hotelTpn}` : ""].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                <p className="m-0 mt-1 text-[11px] font-bold uppercase tracking-wide">
                  {PASSES.find((p) => p.id === pass)?.label}
                </p>
              </div>
              <div className="rounded border border-black px-2.5 py-2 text-right text-[11px]">
                <div className="font-bold">BUSINESS DATE</div>
                <div className="font-mono text-sm font-black">{businessDate}</div>
                <div className="mt-1 font-mono text-[10px]">
                  {format === "a4" ? "A4" : "80mm"} ·{" "}
                  {new Date().toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </div>
              </div>
            </header>

            {pass === "kitchen" ? (
              <section className="space-y-4">
                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    1. Meal covers summary
                  </h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Metric</th>
                        <th>Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>
                          Pax today (in-house + arrivals)
                          {covers.estimated > 0 ? (
                            <div className="text-[9px]">
                              {covers.estimated} room{covers.estimated === 1 ? "" : "s"} without pax count — counted as 1
                            </div>
                          ) : null}
                        </td>
                        <td className="font-mono font-bold">{covers.pax}</td>
                      </tr>
                      <tr>
                        <td>Breakfast (after a CP / MAP / AP night)</td>
                        <td className="font-mono font-bold">{covers.breakfast}</td>
                      </tr>
                      <tr>
                        <td>Lunch (AP)</td>
                        <td className="font-mono font-bold">{covers.lunch}</td>
                      </tr>
                      <tr>
                        <td>Dinner (MAP / AP)</td>
                        <td className="font-mono font-bold">{covers.dinner}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    2. Group schedules · agent · guide · vehicle
                  </h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Tour group</th>
                        <th>Pax</th>
                        <th>Nationality</th>
                        <th>Agent</th>
                        <th>Guide / TCR</th>
                        <th>Driver / vehicle</th>
                        <th>Timing</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((g) => (
                        <tr key={g.name}>
                          <td className="font-semibold">
                            {g.name}
                            <div className="font-mono text-[9px] font-normal">
                              Rm {g.rooms.sort().join(", ") || "—"}
                            </div>
                          </td>
                          <td className="font-mono">{g.pax}</td>
                          <td>{g.nationalities.join(", ") || "—"}</td>
                          <td>{g.agency}</td>
                          <td>
                            {g.guide}
                            {g.guideLicense ? (
                              <div className="text-[9px]">{g.guideLicense}</div>
                            ) : null}
                            {g.guidePhone ? (
                              <div className="font-mono text-[9px]">{g.guidePhone}</div>
                            ) : null}
                          </td>
                          <td>
                            {g.driver}
                            <div className="font-mono text-[9px]">{g.vehicle}</div>
                          </td>
                          <td>{g.timing}</td>
                        </tr>
                      ))}
                      {groups.length === 0 ? (
                        <tr>
                          <td colSpan={7}>No active tour groups</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    2b. In-house & arriving guest logistics
                  </h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Rm</th>
                        <th>Guest</th>
                        <th>Nat.</th>
                        <th>Pax</th>
                        <th>Meal</th>
                        <th>Agent</th>
                        <th>Guide</th>
                        <th>Vehicle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {kitchenStays.map((s) => {
                        const log = logisticsForStay(s, groupMeta);
                        const arriving = s.status !== "checked_in";
                        return (
                          <tr key={s.id}>
                            <td className="font-mono font-bold">
                              {s.roomNumber ?? "—"}
                            </td>
                            <td>
                              {s.vip ? <strong>VIP · </strong> : null}
                              {s.guestName}
                              {arriving ? (
                                <div className="text-[9px]">Arriving{log.arrival ? ` · ${log.arrival}` : ""}</div>
                              ) : null}
                            </td>
                            <td>{log.nationality}</td>
                            <td className="font-mono">{stayPax(s)}</td>
                            <td>{s.mealPlan}</td>
                            <td>{log.agency}</td>
                            <td>
                              {log.guide}
                              {log.guidePhone ? (
                                <div className="font-mono text-[9px]">
                                  {log.guidePhone}
                                </div>
                              ) : null}
                            </td>
                            <td className="font-mono text-[10px]">{log.vehicle}</td>
                          </tr>
                        );
                      })}
                      {kitchenStays.length === 0 ? (
                        <tr>
                          <td colSpan={8}>No in-house guests or arrivals today</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    3. Strict dietary alerts
                  </h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Room</th>
                        <th>Guest</th>
                        <th>Diet / Allergy</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diets.map((d) => (
                        <tr key={`${d.room}-${d.guest}`}>
                          <td className="font-mono font-bold">{d.room}</td>
                          <td>{d.guest}</td>
                          <td className="font-semibold">
                            {d.allergy ? <span className="font-black">⚠ ALLERGY · </span> : null}
                            {d.diet}
                          </td>
                        </tr>
                      ))}
                      {diets.length === 0 ? (
                        <tr>
                          <td colSpan={3}>No dietary restrictions recorded for today</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-6 text-[11px]">
                  <div>
                    <div className="border-b border-black pb-8">Head Chef signature</div>
                    <div className="mt-1 text-[10px]">Name / Time</div>
                  </div>
                  <div>
                    <div className="border-b border-black pb-8">
                      F&B Manager signature
                    </div>
                    <div className="mt-1 text-[10px]">Name / Time</div>
                  </div>
                </div>
              </section>
            ) : null}

            {pass === "fb" ? (
              <section className="space-y-4">
                {/* 80mm = guest slip first; A4 also prints day roster for service board */}
                <div
                  className={
                    format === "thermal80"
                      ? "border border-black p-2"
                      : "border border-black p-3"
                  }
                >
                  <h3 className="m-0 text-[11px] font-black uppercase">
                    Guest check slip · 10% SC · GST (5%)
                  </h3>
                  {fbOrder ? (
                    <>
                      <p className="m-0 mt-2 text-[11px]">
                        {fbOrder.billNo || fbOrder.id.slice(0, 8)} ·{" "}
                        {fbOrder.tableLabel || "Walk-up"}
                        {fbOrder.guestName ? ` · ${fbOrder.guestName}` : ""}
                        {fbOrder.tenders ? ` · ${fbOrder.tenders}` : ""}
                      </p>
                      {fbOrder.lines.length > 0 ? (
                        <table className="mt-2">
                          <thead>
                            <tr>
                              <th>Item</th>
                              <th>Qty</th>
                              <th>Amt</th>
                            </tr>
                          </thead>
                          <tbody>
                            {fbOrder.lines.map((line, i) => (
                              <tr key={`${line.name}-${i}`}>
                                <td>{line.name}</td>
                                <td className="font-mono">{line.qty}</td>
                                <td className="font-mono">
                                  {formatNu(line.netUnit * line.qty)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      <table className="mt-2">
                        <thead>
                          <tr>
                            <th>Tax stack</th>
                            <th>Amt</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>Settled F&B net</td>
                            <td className="font-mono">{formatNu(fbOrder.net)}</td>
                          </tr>
                          <tr>
                            <td>10% Service Charge</td>
                            <td className="font-mono">{formatNu(fbOrder.sc)}</td>
                          </tr>
                          <tr>
                            <td>GST (5%) on (Base+SC)</td>
                            <td className="font-mono">{formatNu(fbOrder.bst)}</td>
                          </tr>
                          <tr>
                            <td className="font-bold">Total</td>
                            <td className="font-mono font-bold">
                              {formatNu(fbOrder.total)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </>
                  ) : (
                    <p className="m-0 mt-2 text-[11px]">
                      No settled POS ticket — settle a check in F&B to print a guest slip.
                    </p>
                  )}
                  <div className="mt-4 border-b border-black pb-8 text-[11px]">
                    Guest signature
                  </div>
                </div>

                {format === "a4" ? (
                  <div>
                    <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                      Dining reservation roster (clipboard)
                    </h3>
                    <table>
                      <thead>
                        <tr>
                          <th>Room</th>
                          <th>Guest</th>
                          <th>Nat.</th>
                          <th>Covers</th>
                          <th>Meal</th>
                          <th>Agent</th>
                          <th>Guide</th>
                          <th>Vehicle</th>
                        </tr>
                      </thead>
                      <tbody>
                        {inHouse.map((s) => {
                          const log = logisticsForStay(s, groupMeta);
                          return (
                            <tr key={s.id}>
                              <td className="font-mono font-bold">
                                {s.roomNumber}
                              </td>
                              <td>{s.guestName}</td>
                              <td>{log.nationality}</td>
                              <td className="font-mono">{stayPax(s)}</td>
                              <td>{s.mealPlan}</td>
                              <td>{log.agency}</td>
                              <td>{log.guide}</td>
                              <td className="font-mono text-[10px]">
                                {log.vehicle}
                              </td>
                            </tr>
                          );
                        })}
                        {inHouse.length === 0 ? (
                          <tr>
                            <td colSpan={8}>No in-house guests</td>
                          </tr>
                        ) : null}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>
            ) : null}

            {pass === "hk" ? (
              <section className="space-y-3">
                <div className="flex flex-wrap gap-3 text-[11px] font-bold">
                  <span>Dirty: {hkStats.dirty}</span>
                  <span>Vacant ready: {hkStats.ready}</span>
                  <span>OOO: {hkStats.ooo}</span>
                  <span>Listed: {filteredHkRooms.length}</span>
                </div>
                <div>
                  <h3 className="mb-1 text-[11px] font-black uppercase">
                    Ground · Public areas
                  </h3>
                  <p className="m-0 text-[11px]">
                    Lobby · Restaurant · Bar · Spa · Lift · Stairs — amenity check ☐
                  </p>
                </div>
                {floors
                  .map((floor) => {
                    const floorRooms = filteredHkRooms
                      .filter((r) => r.floor === floor)
                      .sort(
                        (a, b) =>
                          hkPriority(a.hkStatus, hkStayForRoom.get(a.id), businessDate) -
                            hkPriority(b.hkStatus, hkStayForRoom.get(b.id), businessDate) ||
                          a.number.localeCompare(b.number, undefined, { numeric: true }),
                      );
                    if (floorRooms.length === 0) return null;
                    return (
                      <div key={floor}>
                        <h3 className="mb-1 text-[11px] font-black uppercase">
                          {floorLabel(floor)} Floor
                        </h3>
                        <table>
                          <thead>
                            <tr>
                              <th>Room</th>
                              <th>Type</th>
                              <th>Occupancy</th>
                              <th>Linen ☐</th>
                              <th>VIP / timing</th>
                              <th>Maid</th>
                              <th>Sup. ☐</th>
                            </tr>
                          </thead>
                          <tbody>
                            {floorRooms.map((r) => {
                              const stay = hkStayForRoom.get(r.id);
                              const maidId = assignments[r.id];
                              const maid = maids.find((m) => m.id === maidId);
                              const lg = stay?.logistics;
                              const timing =
                                stay && stay.checkIn === businessDate && stay.status !== "checked_in"
                                  ? lg?.arrivalTime
                                    ? `Arr ${lg.arrivalTime}`
                                    : "Arr today"
                                  : stay && stay.checkOut === businessDate && lg?.departureTime
                                    ? `Dep ${lg.departureTime}`
                                    : "";
                              return (
                                <tr key={r.id}>
                                  <td className="font-mono font-bold">{r.number}</td>
                                  <td>{r.typeCode}</td>
                                  <td>
                                    {occupancyLabel(r.hkStatus, stay, businessDate)}
                                  </td>
                                  <td className="text-center">☐</td>
                                  <td>
                                    {[stay?.vip ? "VIP tray" : "", timing].filter(Boolean).join(" · ") || "—"}
                                  </td>
                                  <td>{maid?.name ?? "—"}</td>
                                  <td className="text-center">☐</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  })}
                {filteredHkRooms.length === 0 ? (
                  <p className="m-0 text-[11px]">No rooms match floor / dirty filters.</p>
                ) : null}
              </section>
            ) : null}

            {pass === "fo" ? (
              <section className="space-y-5">
                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    Bhutan TCB / Immigration registration card
                  </h3>
                  {foRegStay ? (
                    (() => {
                      const log = logisticsForStay(foRegStay, groupMeta);
                      return (
                        <table>
                          <tbody>
                            <tr>
                              <th>Full name</th>
                              <td>{foRegStay.guestName}</td>
                            </tr>
                            <tr>
                              <th>Passport / CID</th>
                              <td>
                                {foRegStay.passportOrCid || "________________"}
                              </td>
                            </tr>
                            <tr>
                              <th>Nationality</th>
                              <td>{log.nationality}</td>
                            </tr>
                            <tr>
                              <th>Pax / meal plan</th>
                              <td>
                                {stayPax(foRegStay)} · {foRegStay.mealPlan}
                              </td>
                            </tr>
                            <tr>
                              <th>Visa number</th>
                              <td>________________</td>
                            </tr>
                            <tr>
                              <th>Arrival / Departure</th>
                              <td>
                                {foRegStay.checkIn}
                                {log.arrival ? ` (${log.arrival})` : ""} → {foRegStay.checkOut}
                                {log.departure ? ` (${log.departure})` : ""}
                              </td>
                            </tr>
                            <tr>
                              <th>Room #</th>
                              <td className="font-mono font-bold">
                                {foRegStay.roomNumber ?? "—"}
                              </td>
                            </tr>
                            <tr>
                              <th>Conf / phone</th>
                              <td>
                                {foRegStay.confirmationNo}
                                {foRegStay.guestPhone
                                  ? ` · ${foRegStay.guestPhone}`
                                  : ""}
                              </td>
                            </tr>
                            <tr>
                              <th>Tour / group</th>
                              <td>{log.groupName}</td>
                            </tr>
                            <tr>
                              <th>Agent / tour operator</th>
                              <td>
                                {log.agency}
                                {log.agencyContact ? (
                                  <div className="text-[10px]">{log.agencyContact}</div>
                                ) : null}
                              </td>
                            </tr>
                            <tr>
                              <th>Guide · TCR · phone</th>
                              <td>
                                {log.guide}
                                {log.guideLicense ? ` · ${log.guideLicense}` : ""}
                                {log.guidePhone ? ` · ${log.guidePhone}` : ""}
                              </td>
                            </tr>
                            <tr>
                              <th>Driver / vehicle</th>
                              <td>
                                {log.driver}
                                {log.vehicle !== "—" ? ` · ${log.vehicle}` : ""}
                                {log.driverDorm ? (
                                  <div className="text-[10px]">
                                    Dorm: {log.driverDorm}
                                  </div>
                                ) : null}
                              </td>
                            </tr>
                            <tr>
                              <th>Declaration</th>
                              <td>
                                I declare the above particulars are true. Signature:
                                ________________
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      );
                    })()
                  ) : (
                    <p className="text-[11px]">No guest selected for reg card.</p>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    In-house · nationality · agent · guide · car
                  </h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Rm</th>
                        <th>Guest</th>
                        <th>Nat.</th>
                        <th>Agent</th>
                        <th>Guide</th>
                        <th>Driver / vehicle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inHouse.map((s) => {
                        const log = logisticsForStay(s, groupMeta);
                        return (
                          <tr key={`log-${s.id}`}>
                            <td className="font-mono font-bold">
                              {s.roomNumber ?? "—"}
                            </td>
                            <td>{s.guestName}</td>
                            <td>{log.nationality}</td>
                            <td>{log.agency}</td>
                            <td>
                              {log.guide}
                              {log.guidePhone ? (
                                <div className="font-mono text-[9px]">
                                  {log.guidePhone}
                                </div>
                              ) : null}
                            </td>
                            <td>
                              {log.driver}
                              {log.driverPhone ? (
                                <div className="font-mono text-[9px]">{log.driverPhone}</div>
                              ) : null}
                              <div className="font-mono text-[9px]">{log.vehicle}</div>
                            </td>
                          </tr>
                        );
                      })}
                      {inHouse.length === 0 ? (
                        <tr>
                          <td colSpan={6}>No in-house guests</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    Tourist police / immigration manifest · {businessDate}
                  </h3>
                  <p className="m-0 mb-2 text-[10px]">
                    Foreign nationals in-house · passport · nationality · agent ·
                    guide · vehicle (DOT / RBP clipboard)
                  </p>
                  <table>
                    <thead>
                      <tr>
                        <th>Guest</th>
                        <th>Passport / CID</th>
                        <th>Nat.</th>
                        <th>Rm</th>
                        <th>In → Out</th>
                        <th>Agent</th>
                        <th>Guide · TCR</th>
                        <th>Vehicle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {immigrationRows.map(({ stay: s, log }) => (
                        <tr key={`imm-${s.id}`}>
                          <td className="font-semibold">{s.guestName}</td>
                          <td className="font-mono text-[10px]">
                            {s.passportOrCid || "—"}
                          </td>
                          <td>{log.nationality}</td>
                          <td className="font-mono font-bold">
                            {s.roomNumber ?? "—"}
                          </td>
                          <td className="font-mono text-[10px]">
                            {s.checkIn} → {s.checkOut}
                          </td>
                          <td>{log.agency}</td>
                          <td>
                            {log.guide}
                            {log.guideLicense ? (
                              <div className="text-[9px]">{log.guideLicense}</div>
                            ) : null}
                          </td>
                          <td className="font-mono text-[10px]">{log.vehicle}</td>
                        </tr>
                      ))}
                      {immigrationRows.length === 0 ? (
                        <tr>
                          <td colSpan={8}>
                            No foreign nationals in-house (Bhutanese-only house)
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    Since last print
                    {lastPrintAt
                      ? ` · ${new Date(lastPrintAt).toLocaleString("en-GB")}`
                      : " · (full shift)"}
                  </h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Arrivals today</th>
                        <th>Room</th>
                        <th>Guest</th>
                      </tr>
                    </thead>
                    <tbody>
                      {handoverDeltas.arrivals.map((s) => (
                        <tr key={s.id}>
                          <td className="font-mono">{s.checkIn}</td>
                          <td className="font-mono">{s.roomNumber ?? "TBA"}</td>
                          <td>{s.guestName}</td>
                        </tr>
                      ))}
                      {handoverDeltas.arrivals.length === 0 ? (
                        <tr>
                          <td colSpan={3}>No new arrivals on business date</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                  <h4 className="mb-1 mt-3 text-[11px] font-bold uppercase">
                    Folio posts since last print
                  </h4>
                  <table>
                    <thead>
                      <tr>
                        <th>Rm</th>
                        <th>Guest</th>
                        <th>Line</th>
                        <th>Amt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {handoverDeltas.folioPosts.slice(0, 16).map((row, i) => (
                        <tr key={`${row.room}-${i}`}>
                          <td className="font-mono">{row.room}</td>
                          <td>{row.guest}</td>
                          <td>{row.desc}</td>
                          <td className="font-mono">{formatNu(row.amt)}</td>
                        </tr>
                      ))}
                      {handoverDeltas.folioPosts.length === 0 ? (
                        <tr>
                          <td colSpan={4}>No new folio charges</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                  <p className="m-0 mt-2 text-[11px]">
                    Till live {formatNu(tillBalance)} · cash purchases deducted{" "}
                    {formatNu(cashPurchases)}.
                  </p>
                </div>

                <div>
                  <h3 className="mb-2 border-b border-black pb-1 text-[11px] font-black uppercase">
                    Shift handover slip
                  </h3>
                  <table>
                    <tbody>
                      <tr>
                        <th>Opening till cash</th>
                        <td className="font-mono">
                          {openShift ? formatNu(openShift.openingFloat) : "No open till shift"}
                        </td>
                      </tr>
                      <tr>
                        <th>Total cash inflows (live till)</th>
                        <td className="font-mono">{formatNu(tillBalance)}</td>
                      </tr>
                      <tr>
                        <th>Cash purchase bills deducted</th>
                        <td className="font-mono">{formatNu(cashPurchases)}</td>
                      </tr>
                      <tr>
                        <th>Net closing drawer cash</th>
                        <td className="font-mono font-bold">
                          {formatNu(tillBalance - cashPurchases)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <h4 className="mb-1 mt-3 text-[11px] font-bold uppercase">
                    Unresolved guest folios
                  </h4>
                  <table>
                    <thead>
                      <tr>
                        <th>Room</th>
                        <th>Guest</th>
                        <th>Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unresolved.map((s) => (
                        <tr key={s.id}>
                          <td className="font-mono">{s.roomNumber}</td>
                          <td>{s.guestName}</td>
                          <td className="font-mono">{formatNu(folioBalance(s))}</td>
                        </tr>
                      ))}
                      {unresolved.length === 0 ? (
                        <tr>
                          <td colSpan={3}>All in-house folios clear</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                  <div className="mt-4 grid grid-cols-2 gap-4 text-[11px]">
                    <div className="border-b border-black pb-8">Outgoing cashier</div>
                    <div className="border-b border-black pb-8">Incoming cashier</div>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        </motion.div>
        </div>
      </div>

      {/* Mobile / Tablet sticky print dock */}
      <div className="no-print shrink-0 border-t border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 lg:hidden">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            className="!min-h-11 px-3"
            onClick={() => setMobileOptionsOpen((v) => !v)}
          >
            <SlidersHorizontal className="size-3.5" strokeWidth={2} />
            Options
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="!min-h-11 px-3"
            onClick={() => void copySummary()}
          >
            {copied ? (
              <Check className="size-3.5 text-[var(--hos-emerald)]" strokeWidth={2.4} />
            ) : (
              <Copy className="size-3.5" strokeWidth={2} />
            )}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            className="!min-h-11 flex-1"
            onClick={() => doPrint()}
          >
            <Printer className="size-4" strokeWidth={2.2} />
            Print {PASSES.find((p) => p.id === pass)?.short}
          </Button>
        </div>
      </div>
      </div>
    </div>
  );

  if (isPage) {
    if (!open) return null;
    return (
      <div className="flex h-full min-h-0 w-full flex-1 flex-col">
        {studioBody}
      </div>
    );
  }

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="no-print fixed inset-0 z-[95] flex items-end justify-center bg-[rgba(15,23,42,0.72)] p-0 sm:items-center sm:p-4"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduce ? undefined : { opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal
            aria-label="Department print studio"
            initial={reduce ? false : { opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: 12 }}
            transition={{ type: "spring", stiffness: 380, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-[min(96dvh,100%)] max-h-[96dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl border border-[var(--hos-line)] bg-[var(--hos-cell)] shadow-[0_24px_64px_-16px_rgba(15,23,42,0.55)] sm:h-auto sm:max-h-[94vh] sm:rounded-2xl"
          >
            {studioBody}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
