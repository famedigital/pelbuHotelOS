import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import {
  CalendarDays,
  CloudOff,
  Contrast,
  KeyRound,
  LogOut,
  Moon,
  Printer,
  Search,
  Sparkles,
  Sun,
  Zap,
} from "lucide-react";

/** Legacy Display theme pack — tuned for 5–9yo FO monitors. */
type DeskTheme = "brass-day" | "high-contrast" | "midnight-brass";

const DESK_THEMES: readonly DeskTheme[] = [
  "brass-day",
  "high-contrast",
  "midnight-brass",
] as const;

function migrateDeskTheme(raw: string | null): DeskTheme {
  if (raw === "brass-day" || raw === "high-contrast" || raw === "midnight-brass") {
    return raw;
  }
  if (raw === "light") return "high-contrast";
  if (raw === "midnight" || raw === "dark") return "midnight-brass";
  /* Default High Contrast — 5–9yo hotel LCDs wash out Brass Day. */
  return "high-contrast";
}

function nextDeskTheme(theme: DeskTheme): DeskTheme {
  const i = DESK_THEMES.indexOf(theme);
  return DESK_THEMES[(i + 1) % DESK_THEMES.length]!;
}

function deskThemeLabel(theme: DeskTheme): string {
  switch (theme) {
    case "brass-day":
      return "Day";
    case "high-contrast":
      return "HC";
    case "midnight-brass":
      return "Night";
  }
}

function deskThemeTitle(theme: DeskTheme): string {
  switch (theme) {
    case "brass-day":
      return "Brass Day — warm ivory for daytime desk";
    case "high-contrast":
      return "High Contrast — max ink for old monitors";
    case "midnight-brass":
      return "Midnight Brass — night desk";
  }
}
import { NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { toast, Toaster } from "sonner";
import {
  Button,
  CommandPalette,
  CurrencyCell,
  InnoraLogo,
  KeycapBadge,
  LedBeacon,
  PageTransition,
  SIDEBAR_GROUPS,
  springButter,
  useIsPhone,
  type CommandItem,
} from "@hos-v2/ui";
import { ModuleIcon } from "./module-icons";
import { openPosTillTab, posTillHref } from "../lib/open-pos-till";
import {
  stayOnDate,
  useFrontOfficeStore,
} from "../lib/front-office-store";
import { useFiscalStore } from "../lib/fiscal-store";
import { useSettingsStore } from "../lib/settings-store";
import { readDeskHomeRoute, readDeskStaff } from "../lib/desk-session";
import { endSession, type SessionEndKind } from "../lib/end-session";
import { SessionEndDialog } from "../modules/SessionEndDialog";
import {
  readNavPro,
  simpleRailItems,
  writeNavPro,
} from "../lib/dept-sop";
import { apiGet, HOS_PROPERTY_CHANGED_EVENT, runCommandRaw, sessionPropertyId } from "../lib/api";
import { hydratePartnersRemote } from "../lib/partners-remote";
import { nightAuditReadiness } from "../lib/action-dispatcher";
import {
  flushOfflineBuffer,
  subscribeOfflineBuffer,
  type OfflineBufferSnapshot,
} from "../lib/offline-buffer";
import {
  onLiveEvent,
  startLiveSync,
  subscribeLiveSync,
  type LiveSnapshot,
} from "../lib/live-sync";
import { PinGateway } from "../modules/PinGateway";
import { UnifiedLoginPage } from "../modules/UnifiedLoginPage";
import { readDeskToken } from "../lib/desk-session";
import { readHotelToken, readPortalMeta, readPortalToken } from "../lib/auth-session";
import { DeskPage } from "../modules/DeskPage";
import { StayViewPage } from "../modules/StayViewPage";
import { FastBookModal } from "../modules/FastBookModal";
import { StayHubDrawer } from "../modules/StayHubDrawer";
import { DepartmentPrintModal } from "../modules/DepartmentPrintModal";
import { ActionDispatcherModal } from "../modules/ActionDispatcherModal";
import { HotelOnboardingWizard } from "../modules/HotelOnboardingWizard";
import { InteractiveStaffTour } from "../modules/InteractiveStaffTour";
import { MobileNav } from "./MobileNav";

const SettingsPage = lazy(() =>
  import("../modules/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const HrPage = lazy(() => import("../modules/HrPage").then((m) => ({ default: m.HrPage })));
const RatesPage = lazy(() =>
  import("../modules/RatesPage").then((m) => ({ default: m.RatesPage })),
);
const RateSheetSharePage = lazy(() =>
  import("../modules/RateSheetSharePage").then((m) => ({
    default: m.RateSheetSharePage,
  })),
);
const TripSharePage = lazy(() =>
  import("../modules/partner/TripSharePage").then((m) => ({
    default: m.TripSharePage,
  })),
);
const PublicGatewayPage = lazy(() =>
  import("../modules/partner/PublicGatewayPage").then((m) => ({
    default: m.PublicGatewayPage,
  })),
);
const ReservationsPage = lazy(() =>
  import("../modules/ReservationsPage").then((m) => ({ default: m.ReservationsPage })),
);
const GuestsPage = lazy(() =>
  import("../modules/GuestsPage").then((m) => ({ default: m.GuestsPage })),
);
const GroupsPage = lazy(() =>
  import("../modules/GroupsPage").then((m) => ({ default: m.GroupsPage })),
);
const NightAuditPage = lazy(() =>
  import("../modules/NightAuditPage").then((m) => ({ default: m.NightAuditPage })),
);
const PosPage = lazy(() => import("../modules/PosPage").then((m) => ({ default: m.PosPage })));
const KdsPage = lazy(() => import("../modules/KdsPage").then((m) => ({ default: m.KdsPage })));
const HousekeepingPage = lazy(() =>
  import("../modules/HousekeepingPage").then((m) => ({ default: m.HousekeepingPage })),
);
const LaundryPage = lazy(() =>
  import("../modules/LaundryPage").then((m) => ({ default: m.LaundryPage })),
);
const AgentsPage = lazy(() =>
  import("../modules/AgentsPage").then((m) => ({ default: m.AgentsPage })),
);
const PartnerPortalPage = lazy(() =>
  import("../modules/PartnerPortalPage").then((m) => ({ default: m.PartnerPortalPage })),
);
const GuideCompanionPage = lazy(() =>
  import("../modules/ecosystem/GuideCompanionPage").then((m) => ({
    default: m.GuideCompanionPage,
  })),
);
const DriverCompanionPage = lazy(() =>
  import("../modules/ecosystem/DriverCompanionPage").then((m) => ({
    default: m.DriverCompanionPage,
  })),
);
const ReportsPage = lazy(() =>
  import("../modules/ReportsPage").then((m) => ({ default: m.ReportsPage })),
);
const PurchasesPage = lazy(() =>
  import("../modules/PurchasesPage").then((m) => ({ default: m.PurchasesPage })),
);
const StockPage = lazy(() =>
  import("../modules/StockPage").then((m) => ({ default: m.StockPage })),
);
const StockAddPage = lazy(() =>
  import("../modules/StockAddPage").then((m) => ({ default: m.StockAddPage })),
);
const NewSpiritPage = lazy(() =>
  import("../modules/NewSpiritPage").then((m) => ({ default: m.NewSpiritPage })),
);
const MenuPage = lazy(() =>
  import("../modules/MenuPage").then((m) => ({ default: m.MenuPage })),
);
const DiningTablesPage = lazy(() =>
  import("../modules/DiningTablesPage").then((m) => ({
    default: m.DiningTablesPage,
  })),
);
const DiningStandeePage = lazy(() =>
  import("../modules/DiningStandeePage").then((m) => ({
    default: m.DiningStandeePage,
  })),
);
const GuestTableOrderPage = lazy(() =>
  import("../modules/GuestTableOrderPage").then((m) => ({
    default: m.GuestTableOrderPage,
  })),
);
const UtilitiesPage = lazy(() =>
  import("../modules/UtilitiesPage").then((m) => ({ default: m.UtilitiesPage })),
);
const AmcPage = lazy(() => import("../modules/AmcPage").then((m) => ({ default: m.AmcPage })));
const BankReconPage = lazy(() =>
  import("../modules/BankReconPage").then((m) => ({ default: m.BankReconPage })),
);
const SuperAdminPage = lazy(() =>
  import("../modules/SuperAdminPage").then((m) => ({ default: m.SuperAdminPage })),
);
const FinancePage = lazy(() =>
  import("../modules/FinancePage").then((m) => ({ default: m.FinancePage })),
);
const GstHubPage = lazy(() =>
  import("../modules/gst/GstHubPage").then((m) => ({ default: m.GstHubPage })),
);
const GstFilingPage = lazy(() =>
  import("../modules/gst/GstFilingPage").then((m) => ({ default: m.GstFilingPage })),
);
const GstRemitPage = lazy(() =>
  import("../modules/gst/GstRemitPage").then((m) => ({ default: m.GstRemitPage })),
);
const CompliancePage = lazy(() =>
  import("../modules/CompliancePage").then((m) => ({ default: m.CompliancePage })),
);
const TelegramLayout = lazy(() =>
  import("../modules/telegram/TelegramLayout").then((m) => ({
    default: m.TelegramLayout,
  })),
);
const TelegramOverviewPage = lazy(() =>
  import("../modules/telegram/TelegramOverviewPage").then((m) => ({
    default: m.TelegramOverviewPage,
  })),
);
const TelegramChatsPage = lazy(() =>
  import("../modules/telegram/TelegramChatsPage").then((m) => ({
    default: m.TelegramChatsPage,
  })),
);
const TelegramDocsPage = lazy(() =>
  import("../modules/telegram/TelegramDocsPage").then((m) => ({
    default: m.TelegramDocsPage,
  })),
);
const TelegramBillsPage = lazy(() =>
  import("../modules/telegram/TelegramBillsPage").then((m) => ({
    default: m.TelegramBillsPage,
  })),
);
const TelegramPaymentsPage = lazy(() =>
  import("../modules/telegram/TelegramPaymentsPage").then((m) => ({
    default: m.TelegramPaymentsPage,
  })),
);
const TelegramAlertsPage = lazy(() =>
  import("../modules/telegram/TelegramAlertsPage").then((m) => ({
    default: m.TelegramAlertsPage,
  })),
);
const TelegramLogPage = lazy(() =>
  import("../modules/telegram/TelegramLogPage").then((m) => ({
    default: m.TelegramLogPage,
  })),
);
const TelegramSetupPage = lazy(() =>
  import("../modules/telegram/TelegramSetupPage").then((m) => ({
    default: m.TelegramSetupPage,
  })),
);
const ChannelPage = lazy(() =>
  import("../modules/ChannelPage").then((m) => ({ default: m.ChannelPage })),
);
const LoyaltyPage = lazy(() =>
  import("../modules/LoyaltyPage").then((m) => ({ default: m.LoyaltyPage })),
);
const RegistryPage = lazy(() =>
  import("../modules/RegistryPage").then((m) => ({ default: m.RegistryPage })),
);
const StaffPortalPage = lazy(() =>
  import("../modules/StaffPortalPage").then((m) => ({ default: m.StaffPortalPage })),
);
const OwnerPage = lazy(() =>
  import("../modules/OwnerPage").then((m) => ({ default: m.OwnerPage })),
);
const EventsPage = lazy(() =>
  import("../modules/EventsPage").then((m) => ({ default: m.EventsPage })),
);
const ServicesPage = lazy(() =>
  import("../modules/ServicesPage").then((m) => ({ default: m.ServicesPage })),
);
const CmsPage = lazy(() => import("../modules/CmsPage").then((m) => ({ default: m.CmsPage })));
const MarketingPage = lazy(() =>
  import("../modules/MarketingPage").then((m) => ({ default: m.MarketingPage })),
);
const InnoraAiPage = lazy(() =>
  import("../modules/InnoraAiPage").then((m) => ({ default: m.InnoraAiPage })),
);
const WebsiteNotesPage = lazy(() =>
  import("../modules/WebsiteNotesPage").then((m) => ({ default: m.WebsiteNotesPage })),
);
const FloorMapPage = lazy(() =>
  import("../modules/FloorMapPage").then((m) => ({ default: m.FloorMapPage })),
);
const PrintStudioPage = lazy(() =>
  import("../modules/PrintStudioPage").then((m) => ({ default: m.PrintStudioPage })),
);

function RouteFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <div className="hos-glass-card flex items-center gap-2 rounded-full px-4 py-2 text-xs text-[var(--hos-ink-3)]">
        <span className="hos-live-dot" data-status="connecting" aria-hidden />
        Loading module…
      </div>
    </div>
  );
}

const TITLE: Record<string, string> = {
  desk: "Desk (Today)",
  reservations: "Reservations",
  stayview: "StayView",
  groups: "Groups",
  guests: "Guests",
  telegram: "Innora Bot",
  "night-audit": "Night Audit",
  housekeeping: "Housekeeping",
  laundry: "Laundry",
  floormap: "Floor Map",
  pos: "POS",
  menu: "Menu",
  tables: "Tables",
  standees: "Standees",
  kds: "KDS",
  rates: "Rates",
  agents: "Agents",
  partner: "Partner Portal",
  guide: "Guide Marketplace",
  driver: "Fleet Marketplace",
  channel: "Channel",
  loyalty: "Loyalty",
  registry: "Guides & Fleet",
  finance: "Finance",
  gst: "GST",
  purchases: "Purchases",
  stock: "Stock",
  "stock-add": "Add items",
  "new-spirit": "New spirit",
  "bank-recon": "Bank recon",
  utilities: "Utilities",
  amc: "AMC",
  compliance: "Compliance",
  hr: "HR",
  "staff-portal": "Staff Portal",
  reports: "Reports",
  owner: "Owner",
  settings: "Settings",
  superadmin: "Super-admin",
  cms: "CMS",
  marketing: "Marketing",
  "innora-ai": "Innora AI",
  services: "Services",
  events: "Events & Banquets",
  website: "Website notes",
  print: "Print Studio",
};

/** Every sidebar module has a deep page — ModulePage stubs are retired. */
const DEEP = new Set(Object.keys(TITLE));

function navBadge(
  id: string,
  arrivalsLeft: number,
  occPct: number,
  dirty: number,
): string | null {
  if (id === "desk" && arrivalsLeft > 0) return String(arrivalsLeft);
  if (id === "stayview") return `${occPct}%`;
  if (id === "housekeeping" && dirty > 0) return String(dirty);
  return null;
}

function ProfileMenuPortal({
  open,
  anchorRef,
  theme,
  onClose,
  onSwitchStaff,
  onToggleTheme,
  onLogoutHotel,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  theme: DeskTheme;
  onClose: () => void;
  onSwitchStaff: () => void;
  onToggleTheme: () => void;
  onLogoutHotel: () => void;
}) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchorRef.current) {
      setPos(null);
      return;
    }
    const place = () => {
      const r = anchorRef.current!.getBoundingClientRect();
      setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) {
        onClose();
        return;
      }
      if (t.closest("[data-hos-profile-menu]") || t.closest("[data-hos-profile-panel]")) {
        return;
      }
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open || !pos || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="menu"
      data-hos-profile-panel
      className="hos-board-chrome fixed z-[200] w-48 overflow-hidden p-1"
      style={{ top: pos.top, right: pos.right }}
    >
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-[var(--hos-ink)] hover:bg-[var(--hos-canvas-2)]"
        onClick={onSwitchStaff}
      >
        <KeyRound className="size-3.5" />
        Switch staff
      </button>
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-[var(--hos-ink)] hover:bg-[var(--hos-canvas-2)]"
        onClick={onToggleTheme}
        title={deskThemeTitle(nextDeskTheme(theme))}
      >
        {theme === "brass-day" ? (
          <Contrast className="size-3.5" />
        ) : theme === "high-contrast" ? (
          <Moon className="size-3.5" />
        ) : (
          <Sun className="size-3.5" />
        )}
        Theme → {deskThemeLabel(nextDeskTheme(theme))}
      </button>
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-[var(--hos-ruby)] hover:bg-[var(--hos-canvas-2)]"
        onClick={onLogoutHotel}
      >
        <LogOut className="size-3.5" />
        Log out hotel
      </button>
    </div>,
    document.body,
  );
}

export function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const isPhone = useIsPhone();
  const [railCollapsed, setRailCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(min-width: 768px) and (max-width: 1023px)").matches;
  });
  const [navPro, setNavPro] = useState(() => readNavPro());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dispatcherOpen, setDispatcherOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [sessionEnd, setSessionEnd] = useState<SessionEndKind | null>(null);
  const profileAnchorRef = useRef<HTMLButtonElement | null>(null);
  const [offlineSnap, setOfflineSnap] = useState<OfflineBufferSnapshot>({
    pending: 0,
    online: true,
    syncing: false,
    lastSyncAt: null,
    lastError: null,
  });
  const openFastBook = useFrontOfficeStore((s) => s.openFastBook);
  const hydrateFromApi = useFrontOfficeStore((s) => s.hydrateFromApi);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const stays = useFrontOfficeStore((s) => s.stays);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const deferredStays = useDeferredValue(stays);
  const deferredRooms = useDeferredValue(rooms);
  const tillBalance = useFiscalStore((s) => s.tillBalance);
  const hotelName = useSettingsStore((s) => s.hotelName);
  const hotelInitial = useSettingsStore((s) => s.hotelInitial);
  const dotStars = useSettingsStore((s) => s.dotStars);
  const [liveSnap, setLiveSnap] = useState<LiveSnapshot>({
    status: "idle",
    cursor: 0,
    lastEventAt: null,
    lastEventType: null,
    lastError: null,
    eventsReceived: 0,
    mode: "none",
  });
  const auditReady = useMemo(
    () => nightAuditReadiness(),
    [deferredStays, businessDate, deferredRooms],
  );

  const arrivalsLeft = useMemo(
    () =>
      deferredStays.filter(
        (st) =>
          st.checkIn === businessDate && ["confirmed", "held"].includes(st.status),
      ).length,
    [deferredStays, businessDate],
  );
  const dirtyCount = useMemo(
    () => deferredRooms.filter((r) => r.hkStatus === "dirty").length,
    [deferredRooms],
  );
  const occPct = useMemo(() => {
    const occTonight = deferredRooms.filter((r) =>
      deferredStays.some((s) => s.roomId === r.id && stayOnDate(s, businessDate)),
    ).length;
    return deferredRooms.length
      ? Math.round((occTonight / deferredRooms.length) * 100)
      : 0;
  }, [deferredRooms, deferredStays, businessDate]);

  const bizLabel = useMemo(() => {
    const d = new Date(`${businessDate}T12:00:00`);
    return d.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
    });
  }, [businessDate]);

  const deskStaff = useMemo(() => readDeskStaff(), [location.pathname, navPro]);
  const visibleSidebarGroups = useMemo(() => {
    if (navPro) return SIDEBAR_GROUPS;
    const allow = new Set(simpleRailItems(deskStaff?.deskRole));
    /* Property Admin (`*`) — every module without toggling Show all. */
    if (allow.has("*")) return SIDEBAR_GROUPS;
    allow.add("settings");
    return SIDEBAR_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((id) => allow.has(id)),
    })).filter((g) => g.items.length > 0);
  }, [deskStaff?.deskRole, navPro]);

  const [theme, setTheme] = useState<DeskTheme>(() => {
    if (typeof window === "undefined") return "high-contrast";
    return migrateDeskTheme(localStorage.getItem("hos_theme"));
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    if (theme === "midnight-brass") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    localStorage.setItem("hos_theme", theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiGet<{
          ok: boolean;
          tillBalanceBtn?: number;
          error?: string;
        }>(`/v1/finance/till?propertyId=${sessionPropertyId()}`);
        if (cancelled || !res.ok || typeof res.tillBalanceBtn !== "number") {
          return;
        }
        useFiscalStore.setState({ tillBalance: res.tillBalanceBtn });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn("[shell] till chip using local fiscal store", { err: msg });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key.toLowerCase() === "b") {
        e.preventDefault();
        openFastBook();
      }
      if (meta && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
      if (meta && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setDispatcherOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openFastBook]);

  useEffect(() => {
    const unsub = subscribeOfflineBuffer(setOfflineSnap);
    const sync = () => {
      void flushOfflineBuffer(runCommandRaw);
    };
    window.addEventListener("online", sync);
    if (navigator.onLine) sync();
    return () => {
      unsub();
      window.removeEventListener("online", sync);
    };
  }, []);

  useEffect(() => {
    const name = useSettingsStore.getState().hotelName;
    void import("../lib/hotel-identity")
      .then(({ applyPropertyHotelIdentity }) => applyPropertyHotelIdentity(name))
      .catch((err) => {
        console.warn("[shell] hotel identity boot skipped", err);
      });
  }, []);

  /** New empty hotel (e.g. presentation `new-hotel-setup`) → open commissioning wizard. */
  useEffect(() => {
    try {
      if (localStorage.getItem("hos_open_setup_wizard") !== "1") return;
      localStorage.removeItem("hos_open_setup_wizard");
      useSettingsStore.getState().openHotelOnboarding();
    } catch (err) {
      console.warn("[shell] setup wizard auto-open skipped", err);
    }
  }, [location.pathname]);

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    const run = () => {
      const propertyId = sessionPropertyId();
      void hydrateFromApi().then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          console.warn("[shell] FO hydrate deferred", res.error, { propertyId });
          attempt += 1;
          if (attempt < 4) {
            window.setTimeout(run, 600 * attempt);
          }
          return;
        }
        if (res.merged === 0) {
          console.warn("[shell] FO hydrate returned 0 bookings", { propertyId });
        }
      });
      void hydratePartnersRemote().then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          console.warn("[shell] partners hydrate deferred", res.error, {
            propertyId,
          });
        }
      });
    };
    run();
    const onPropertyChanged = () => {
      attempt = 0;
      run();
    };
    window.addEventListener(HOS_PROPERTY_CHANGED_EVENT, onPropertyChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(HOS_PROPERTY_CHANGED_EVENT, onPropertyChanged);
    };
  }, [hydrateFromApi]);

  useEffect(() => {
    const stop = startLiveSync();
    const unsubSnap = subscribeLiveSync(setLiveSnap);
    let folioHydrateTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubEvents = onLiveEvent((ev, source) => {
      /* Tab broadcasts included — same pattern as Tumble Jumble broadcastLive(self). */
      const t = ev.type.toLowerCase();
      const moneyOrStay =
        t.includes("folio") ||
        t.includes("payment") ||
        t.includes("charge") ||
        t.includes("void") ||
        t.includes("check") ||
        t.includes("booking") ||
        t.includes("settle") ||
        t.includes("desk.fo") ||
        t.includes("patched");
      if (moneyOrStay) {
        /* Fast debounce — optimistic store already moved; hydrate confirms. */
        if (folioHydrateTimer) clearTimeout(folioHydrateTimer);
        folioHydrateTimer = setTimeout(() => {
          void hydrateFromApi().then((res) => {
            if (!res.ok) {
              console.warn("[shell] live folio hydrate failed", res.error);
            }
          });
        }, source === "tab" ? 200 : 400);
      }
    });
    return () => {
      stop();
      unsubSnap();
      unsubEvents();
      if (folioHydrateTimer) clearTimeout(folioHydrateTimer);
    };
  }, [hydrateFromApi]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px) and (max-width: 1023px)");
    const sync = () => {
      if (mq.matches) setRailCollapsed(true);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  /* StayView needs max rack width — collapse rail while on the tape chart. */
  useEffect(() => {
    if (location.pathname === "/stayview") {
      setRailCollapsed(true);
    }
  }, [location.pathname]);

  const commandItems = useMemo<CommandItem[]>(
    () => [
      {
        id: "desk",
        label: "Desk · Today",
        hint: "FO",
        group: "Front Office",
        onSelect: () => navigate("/desk"),
      },
      {
        id: "reservations",
        label: "Reservations",
        hint: "FO",
        group: "Front Office",
        onSelect: () => navigate("/reservations"),
      },
      {
        id: "fast-book",
        label: "Fast Book",
        hint: "⌘B",
        group: "Front Office",
        onSelect: () => openFastBook(),
      },
      {
        id: "stayview",
        label: "StayView rack",
        hint: "FO",
        group: "Front Office",
        onSelect: () => navigate("/stayview"),
      },
      {
        id: "guests",
        label: "Guests",
        group: "Front Office",
        onSelect: () => navigate("/guests"),
      },
      {
        id: "telegram",
        label: "Innora Bot",
        hint: "OCR",
        group: "Front Office",
        onSelect: () => navigate("/telegram"),
      },
      {
        id: "groups",
        label: "Groups",
        group: "Front Office",
        onSelect: () => navigate("/groups"),
      },
      {
        id: "night-audit",
        label: "Night Audit Cockpit",
        hint: auditReady.blockers === 0 ? "Ready" : `${auditReady.blockers} gates`,
        group: "Front Office",
        onSelect: () => navigate("/night-audit"),
      },
      {
        id: "action-dispatch",
        label: "Action Dispatcher",
        hint: "⌘J",
        group: "Front Office",
        onSelect: () => setDispatcherOpen(true),
      },
      {
        id: "gst",
        label: "GST Hub · DRC filing",
        group: "Finance",
        onSelect: () => navigate("/gst"),
      },
      {
        id: "compliance",
        label: "Compliance · BST-3 / Police",
        group: "Finance",
        onSelect: () => navigate("/compliance"),
      },
      {
        id: "pos",
        label: "POS Till",
        hint: "F&B · new tab",
        group: "F&B",
        onSelect: () => openPosTillTab(),
      },
      {
        id: "menu",
        label: "Menu catalog",
        hint: "F&B",
        group: "F&B",
        onSelect: () => navigate("/menu"),
      },
      {
        id: "tables",
        label: "Restaurant tables",
        hint: "Floor · QR",
        group: "F&B",
        onSelect: () => navigate("/tables"),
      },
      {
        id: "standees",
        label: "Print standees",
        hint: "Table QR tents",
        group: "F&B",
        onSelect: () => navigate("/standees"),
      },
      {
        id: "kds",
        label: "KDS Kitchen Pass",
        hint: "F&B",
        group: "F&B",
        onSelect: () => navigate("/kds"),
      },
      {
        id: "housekeeping",
        label: "Housekeeping",
        group: "Rooms",
        onSelect: () => navigate("/housekeeping"),
      },
      {
        id: "laundry",
        label: "Laundry",
        group: "Rooms",
        onSelect: () => navigate("/laundry"),
      },
      {
        id: "floormap",
        label: "Floor Map",
        group: "Rooms",
        onSelect: () => navigate("/floormap"),
      },
      {
        id: "print-passes",
        label: "Print Passes Studio",
        group: "Front Office",
        onSelect: () => navigate("/print"),
      },
      {
        id: "rates",
        label: "Rates",
        group: "Sales",
        onSelect: () => navigate("/rates"),
      },
      {
        id: "agents",
        label: "B2B Agents",
        group: "Sales",
        onSelect: () => navigate("/agents"),
      },
      {
        id: "agent-statement",
        label: "Agent print pack",
        hint: "Master · invoices · summary · print",
        group: "Sales",
        onSelect: () => navigate("/agents?print=1"),
      },
      {
        id: "partner",
        label: "Partner Portal",
        group: "Sales",
        onSelect: () => navigate("/partner"),
      },
      {
        id: "finance",
        label: "Finance hub",
        hint: "Income · expenses · AR",
        group: "Finance",
        onSelect: () => navigate("/finance"),
      },
      {
        id: "income",
        label: "Income",
        hint: "Bookings · collected · dues",
        group: "Finance",
        onSelect: () => navigate("/finance?tab=income"),
      },
      {
        id: "expenses",
        label: "Expenses",
        hint: "Bills · monthwise spend",
        group: "Finance",
        onSelect: () => navigate("/finance?tab=expense"),
      },
      {
        id: "guide",
        label: "Guide Marketplace",
        hint: "Mobile",
        group: "Field",
        onSelect: () => navigate("/ecosystem/guide"),
      },
      {
        id: "driver",
        label: "Fleet Marketplace",
        hint: "Outdoor",
        group: "Field",
        onSelect: () => navigate("/ecosystem/driver"),
      },
      {
        id: "reports",
        label: "16 DRC Reports",
        group: "Finance",
        onSelect: () => navigate("/reports"),
      },
      {
        id: "purchases",
        label: "Purchases / Till",
        group: "Finance",
        onSelect: () => navigate("/purchases"),
      },
      {
        id: "stock",
        label: "Stock on-hand",
        group: "Finance",
        onSelect: () => navigate("/stock"),
      },
      {
        id: "stock-add",
        label: "Add stock items",
        group: "Finance",
        onSelect: () => navigate("/stock/add"),
      },
      {
        id: "new-spirit",
        label: "New spirit pack",
        group: "Finance",
        onSelect: () => navigate("/stock/new-spirit"),
      },
      {
        id: "hr",
        label: "HR",
        group: "People",
        onSelect: () => navigate("/hr"),
      },
      {
        id: "superadmin",
        label: "SuperAdmin SaaS",
        group: "Platform",
        onSelect: () => navigate("/superadmin"),
      },
      {
        id: "settings",
        label: "Settings",
        group: "Platform",
        onSelect: () => navigate("/settings"),
      },
      {
        id: "pin",
        label: "PIN Gateway",
        group: "Navigate",
        onSelect: () => navigate("/"),
      },
    ],
    [navigate, openFastBook, auditReady.blockers],
  );

  const toggleTheme = () => setTheme((t) => nextDeskTheme(t));
  const selectTheme = (next: DeskTheme) => setTheme(next);

  const closeProfile = useCallback(() => setProfileOpen(false), []);
  const onProfileSwitchStaff = useCallback(() => {
    setProfileOpen(false);
    setSessionEnd("staff");
  }, []);
  const onProfileToggleTheme = useCallback(() => {
    setProfileOpen(false);
    toggleTheme();
  }, []);
  const onProfileLogoutHotel = useCallback(() => {
    setProfileOpen(false);
    setSessionEnd("hotel");
  }, []);
  const confirmSessionEnd = useCallback(() => {
    const kind = sessionEnd;
    setSessionEnd(null);
    if (!kind) return;
    endSession(kind);
    if (kind === "staff") {
      navigate("/pin", { replace: true });
      return;
    }
    navigate("/login", { replace: true });
  }, [navigate, sessionEnd]);

  const railWidth = railCollapsed ? 64 : 210;

  const isDeskRoute = location.pathname === "/desk";
  const isStayViewRoute = location.pathname === "/stayview";
  const isPrintRoute = location.pathname.startsWith("/print");
  const isPinRoute = location.pathname === "/" || location.pathname === "/pin";
  const isLoginRoute =
    location.pathname === "/login" || location.pathname.startsWith("/login/");
  const isShareRoute =
    location.pathname.startsWith("/rates/share/") ||
    location.pathname.startsWith("/trip-share/") ||
    location.pathname.startsWith("/t/") ||
    location.pathname === "/portals";
  const isFieldPortalRoute =
    location.pathname === "/partner" ||
    location.pathname === "/guide" ||
    location.pathname === "/driver" ||
    location.pathname === "/ecosystem/guide" ||
    location.pathname === "/ecosystem/driver";
  /** F&B till — full screen like GoKora Restaurant Counter (no desk rail). */
  const isPosRoute = location.pathname === "/pos";
  /** PIN, logins, rate share, field portals, POS till — no desk rail / FO dock. */
  const isChromeLess =
    isPinRoute ||
    isLoginRoute ||
    isShareRoute ||
    isFieldPortalRoute ||
    isPosRoute;
  /* StayView / Print Studio fill the main pane; phone dock clearance kept on print */
  const isZeroScrollRoute =
    isPinRoute ||
    isPrintRoute ||
    isPosRoute ||
    (isStayViewRoute && !isPhone) ||
    (isDeskRoute && !isPhone);

  return (
    <div
      className={[
        /* Transparent so GlassShell StillWaterSurface L0 shows through gaps */
        "grid h-dvh max-w-full overflow-x-hidden overflow-y-hidden bg-transparent",
        isPhone ? "hos-fo-contrast" : "",
        isChromeLess ? "grid-rows-[1fr]" : "grid-rows-[46px_1fr]",
      ].join(" ")}
    >
        {isChromeLess ? null : (
        <header
          data-tour="header"
          className="hos-surface-glass z-10 flex h-[46px] max-w-full shrink-0 items-center overflow-x-hidden overflow-y-visible px-3"
        >
          {/* Phone sticky top bar — keep under 390px (till + 2×48 controls fit) */}
          <div className="flex w-full min-w-0 items-center gap-1.5 md:hidden">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <InnoraLogo
                size="xs"
                variant="sovereign"
                showText={false}
                animated={false}
                className="shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1">
                  <strong className="truncate text-[13px] font-bold tracking-tight text-[var(--hos-ink)]">
                    {hotelName}
                  </strong>
                  <span className="hidden shrink-0 font-mono text-[10px] font-bold tracking-tight text-[var(--hos-brass)] min-[360px]:inline">
                    {"★".repeat(Math.max(1, Math.min(5, dotStars)))}
                  </span>
                </div>
                <p className="m-0 truncate font-mono text-[10px] tabular-nums text-[var(--hos-ink-3)]">
                  {bizLabel}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                className="hos-btn-primary inline-flex size-9 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl"
                data-tour="fast-book"
                onClick={() => openFastBook()}
                aria-label="Fast Book"
                title="Fast Book"
              >
                <Zap className="size-4" strokeWidth={2.25} />
              </button>
              <div
                className="hos-cell flex max-w-[6.5rem] items-center gap-1 rounded-full px-2 py-1 text-[10px]"
                data-glow="emerald"
              >
                <LedBeacon tone="emerald" />
                <CurrencyCell
                  amount={tillBalance}
                  showCents={false}
                  className="truncate text-[11px] text-[var(--hos-ink)]"
                />
              </div>
              <button
                type="button"
                className="hos-btn-tactile inline-flex size-9 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[var(--hos-glass-border)] bg-[var(--hos-surface)]"
                onClick={() => setPaletteOpen(true)}
                aria-label="Search"
              >
                <Search className="size-4" strokeWidth={1.75} />
              </button>
              <div className="relative" data-hos-profile-menu>
                <button
                  ref={isPhone ? profileAnchorRef : undefined}
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  className="hos-btn-tactile flex size-9 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--hos-glass-border)] bg-[var(--hos-surface)]"
                  title="Staff menu"
                  aria-label="Staff menu"
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                >
                  <span className="hos-btn-primary flex size-6 items-center justify-center rounded-full text-[10px] font-semibold text-white">
                    KD
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Tablet / desktop chrome */}
          <div className="hidden w-full min-w-0 items-center gap-2 md:flex">
            <div className="flex min-w-0 shrink-0 items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="hos-btn-tactile !h-8 !min-h-8 !px-2"
                aria-label={railCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={() => setRailCollapsed((v) => !v)}
              >
                {railCollapsed ? "»" : "«"}
              </Button>
              <button
                type="button"
                className="hos-btn-tactile flex min-w-0 items-center gap-2 rounded-lg text-left"
                onClick={() => setPrintOpen(true)}
                title="innorahotel.com · Sovereign Desk"
                aria-label="innorahotel.com · Sovereign Desk"
              >
                <InnoraLogo
                  size="xs"
                  variant="sovereign"
                  showText={false}
                  animated={false}
                  className="shrink-0"
                />
                <div className="min-w-0 max-w-[140px] lg:max-w-none">
                  <div className="flex items-center gap-1.5">
                    <strong className="truncate text-[14px] font-bold tracking-tight text-[var(--hos-ink)]">
                      {hotelName}
                    </strong>
                    <span className="hidden font-mono text-[10px] tracking-tight text-[var(--hos-brass)] xl:inline">
                      {"★".repeat(Math.max(1, Math.min(5, dotStars)))}
                    </span>
                  </div>
                  <p className="m-0 hidden truncate text-[10px] text-[var(--hos-ink-3)] lg:block font-mono">
                    {hotelInitial || "PS"} · desk.innorahotel.com
                  </p>
                </div>
              </button>
            </div>

            <button
              type="button"
              data-tour="search"
              onClick={() => setPaletteOpen(true)}
              className="no-print mx-auto flex min-w-0 w-full max-w-[200px] flex-1 items-center gap-2 rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-left text-[12px] text-[var(--hos-ink-3)] shadow-[var(--hos-card-shadow)] transition-[box-shadow,border-color] hover:border-[color-mix(in_srgb,var(--hos-primary)_35%,var(--hos-line))] hover:shadow-[var(--hos-elevated-shadow)] lg:max-w-[320px] lg:px-3.5 lg:py-2 lg:text-[13px]"
            >
              <Search className="size-3 shrink-0 text-[var(--hos-primary)]" strokeWidth={1.75} />
              <span className="truncate">Search reservation, guest, room #</span>
              <KeycapBadge keys="⌘K" className="ml-auto hidden lg:inline-flex" />
            </button>

            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <span className="hos-glass-card hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-[var(--hos-ink-2)] lg:inline-flex">
                <CalendarDays className="size-3 text-[var(--hos-primary)]" strokeWidth={1.75} />
                <span className="font-mono tabular-nums tracking-tight">{bizLabel}</span>
                <span className="text-[var(--hos-ink-3)]">· S1</span>
              </span>

              <button
                type="button"
                onClick={() => navigate("/night-audit")}
                className={[
                  "hidden items-center gap-1.5 rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-[11px] font-medium text-[var(--hos-ink-2)] md:inline-flex",
                  auditReady.blockers > 0 && auditReady.score < 50
                    ? "!border-[color-mix(in_srgb,var(--hos-ruby)_40%,transparent)] !text-[var(--hos-ruby)]"
                    : "",
                ].join(" ")}
                title="Night audit readiness"
              >
                <span className="hidden lg:inline">Audit</span>
                <span className="font-mono font-semibold tabular-nums text-[var(--hos-ink)]">
                  {auditReady.score}%
                </span>
              </button>

              {offlineSnap.pending > 0 || !offlineSnap.online ? (
                <button
                  type="button"
                  onClick={() => {
                    void flushOfflineBuffer(runCommandRaw).then((r) => {
                      toast.message(
                        r.flushed
                          ? `Flushed ${r.flushed}`
                          : offlineSnap.online
                            ? "Queue idle"
                            : "Still offline",
                        {
                          description: `${offlineSnap.pending} pending · idempotent replay`,
                        },
                      );
                    });
                  }}
                  className="hos-glass-card inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-[var(--hos-brass-ink)]"
                  title="Offline command buffer"
                >
                  <CloudOff className="size-3" strokeWidth={2} />
                  <span className="font-mono tabular-nums">
                    {offlineSnap.syncing ? "…" : offlineSnap.pending}
                  </span>
                </button>
              ) : null}

              <div
                className="hos-glass-card flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px]"
                data-glow={
                  liveSnap.status === "live"
                    ? "emerald"
                    : liveSnap.status === "offline"
                      ? "ruby"
                      : "amber"
                }
                title={
                  liveSnap.lastError
                    ? `Live sync · ${liveSnap.lastError}`
                    : `Live sync · ${liveSnap.mode} · cursor ${liveSnap.cursor}`
                }
              >
                <LedBeacon
                  tone={
                    liveSnap.status === "live"
                      ? "emerald"
                      : liveSnap.status === "offline"
                        ? "ruby"
                        : "brass"
                  }
                  pulse={liveSnap.status !== "offline"}
                />
                <span className="hidden font-medium text-[var(--hos-ink-3)] lg:inline">
                  {liveSnap.status === "live"
                    ? "Live"
                    : liveSnap.status === "poll"
                      ? "Poll"
                      : liveSnap.status === "connecting"
                        ? "Sync"
                        : liveSnap.status === "offline"
                          ? "Offline"
                          : "Till"}
                </span>
                <CurrencyCell
                  amount={tillBalance}
                  showCents
                  className="text-[11px] text-[var(--hos-ink)]"
                />
              </div>

              <button
                type="button"
                className="hos-btn-tactile no-print hidden size-8 items-center justify-center rounded-lg border border-[var(--hos-glass-border)] bg-[var(--hos-surface)] sm:inline-flex"
                onClick={() => setDispatcherOpen(true)}
                aria-label="Action dispatcher"
                title="Action Dispatcher ⌘J"
              >
                <Sparkles className="size-3.5" strokeWidth={1.75} />
              </button>

              <button
                type="button"
                className="hos-btn-tactile no-print inline-flex size-8 items-center justify-center rounded-lg border border-[var(--hos-glass-border)] bg-[var(--hos-surface)]"
                onClick={() => setPrintOpen(true)}
                aria-label="Print passes"
              >
                <Printer className="size-3.5" strokeWidth={1.75} />
              </button>

              <Button
                size="sm"
                magnetic
                data-tour="fast-book"
                onClick={() => openFastBook()}
                aria-label="Fast Book"
                className="hos-btn-gemini hos-btn-spring !h-9 !min-h-9 gap-1.5 !rounded-full !px-4 text-[13px] font-medium"
              >
                <Zap className="size-3.5 lg:hidden" strokeWidth={2} />
                <span className="hidden lg:inline">Fast Book</span>
                <KeycapBadge
                  keys="⌘B"
                  className="hidden border-white/25 bg-white/12 text-white lg:inline"
                />
              </Button>

              <div
                role="group"
                aria-label="Display theme"
                className="hos-btn-tactile inline-flex h-8 items-center rounded-full border border-[var(--hos-glass-border)] bg-[var(--hos-surface)] p-0.5"
                title={deskThemeTitle(theme)}
              >
                {(
                  [
                    { id: "brass-day" as const, label: "Day", Icon: Sun },
                    { id: "high-contrast" as const, label: "HC", Icon: Contrast },
                    { id: "midnight-brass" as const, label: "Night", Icon: Moon },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => selectTheme(id)}
                      className={`inline-flex h-7 items-center gap-1 rounded-full px-2 text-[10px] font-bold uppercase tracking-[0.04em] transition ${
                        active
                          ? "bg-[var(--hos-primary)] text-[var(--hos-paper)] shadow-[var(--hos-primary-glow)]"
                          : "text-[var(--hos-ink-3)] hover:text-[var(--hos-ink)]"
                      }`}
                      aria-pressed={active}
                      aria-label={deskThemeTitle(id)}
                      title={deskThemeTitle(id)}
                    >
                      <Icon className="size-3" strokeWidth={1.75} />
                      <span className="hidden xl:inline">{label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative" data-hos-profile-menu>
                <button
                  ref={!isPhone ? profileAnchorRef : undefined}
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  className="hos-btn-tactile flex items-center gap-1 rounded-full border border-[var(--hos-glass-border)] bg-[var(--hos-surface)] py-0.5 pl-0.5 pr-1.5 text-[10px] font-semibold text-[var(--hos-ink-2)]"
                  title="Staff menu"
                  aria-label="Staff menu"
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                >
                  <span className="hos-btn-primary flex size-5 items-center justify-center rounded-full text-[9px] font-bold text-white">
                    KD
                  </span>
                  <span className="hidden lg:inline">Karma</span>
                </button>
              </div>
            </div>
          </div>
        </header>
        )}
        <ProfileMenuPortal
          open={profileOpen}
          anchorRef={profileAnchorRef}
          theme={theme}
          onClose={closeProfile}
          onSwitchStaff={onProfileSwitchStaff}
          onToggleTheme={onProfileToggleTheme}
          onLogoutHotel={onProfileLogoutHotel}
        />

        <div className="flex min-h-0 min-w-0 overflow-hidden">
          {isChromeLess ? null : (
          <nav
            style={{ width: railWidth }}
            className="hos-glass hos-scrollbar-slim hidden h-full shrink-0 overflow-y-auto border-b-0 border-l-0 border-t-0 p-2 md:flex md:flex-col"
            aria-label="Desk modules"
          >
            <NavLink
              to="/"
              end
              title="PIN Gateway"
              className={({ isActive }) =>
                [
                  "relative mb-1 flex items-center rounded-full py-2 text-[13px] transition-colors",
                  railCollapsed ? "justify-center px-2" : "gap-2.5 px-3",
                  isActive
                    ? "font-medium text-[var(--hos-primary-on-container)]"
                    : "font-medium text-[var(--hos-ink-2)] hover:bg-[color-mix(in_srgb,var(--hos-primary)_8%,transparent)]",
                ].join(" ")
              }
            >
              {location.pathname === "/" || location.pathname === "/pin" ? (
                <motion.span
                  layoutId="activeNavPill"
                  className="absolute inset-0 rounded-full bg-[var(--hos-primary-container)]"
                  transition={springButter}
                />
              ) : null}
              <span className="relative z-10 shrink-0">
                <ModuleIcon id="pin" className="size-3.5" />
              </span>
              {!railCollapsed ? (
                <span className="relative z-10 truncate">PIN Gateway</span>
              ) : null}
            </NavLink>
            {visibleSidebarGroups.map((g) => (
              <div key={g.id} className="mb-1">
                {!railCollapsed ? (
                  <h3 className="hos-rail-section" data-tone={g.tone}>
                    {g.label}
                  </h3>
                ) : (
                  <div
                    className="mx-auto mb-1 mt-2 h-0.5 w-5 rounded-full opacity-70"
                    style={{
                      background:
                        g.tone === "sapphire"
                          ? "var(--hos-primary)"
                          : g.tone === "emerald"
                            ? "var(--hos-emerald)"
                            : g.tone === "brass"
                              ? "var(--hos-brass)"
                              : g.tone === "ruby"
                                ? "var(--hos-ruby)"
                                : g.tone === "teal"
                                  ? "var(--hos-teal)"
                                  : "var(--hos-ink-3)",
                    }}
                    aria-hidden
                  />
                )}
                {g.items.map((id) => {
                  const path =
                    id === "guide"
                      ? "/ecosystem/guide"
                      : id === "driver"
                        ? "/ecosystem/driver"
                        : id === "pos"
                          ? posTillHref()
                          : id === "stock-add"
                            ? "/stock/add"
                            : id === "new-spirit"
                              ? "/stock/new-spirit"
                              : `/${id}`;
                  const active =
                    location.pathname === `/${id}` ||
                    location.pathname === path.split("?")[0] ||
                    (id === "guide" && location.pathname === "/guide") ||
                    (id === "driver" && location.pathname === "/driver");
                  const badge = navBadge(id, arrivalsLeft, occPct, dirtyCount);
                  // POS: new tab, full-screen till (no desk sidebar) — GoKora Restaurant style.
                  if (id === "pos") {
                    return (
                      <a
                        key={id}
                        href={posTillHref()}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="POS · opens full-screen till in a new tab"
                        className={[
                          "relative mb-0.5 flex items-center gap-2.5 truncate rounded-full px-3 py-2 text-[13px] transition-colors",
                          "font-medium text-[var(--hos-ink-2)] hover:bg-[color-mix(in_srgb,var(--hos-primary)_7%,transparent)] hover:text-[var(--hos-ink)]",
                        ].join(" ")}
                        onClick={(e) => {
                          e.preventDefault();
                          openPosTillTab();
                        }}
                      >
                        <span className="relative z-10 shrink-0 text-[var(--hos-brass)]">
                          <ModuleIcon id={id} className="size-3.5" />
                        </span>
                        {!railCollapsed ? (
                          <span className="relative z-10 min-w-0 flex-1 truncate">
                            {TITLE[id] ?? id}
                            <span className="ml-1 text-[10px] font-normal text-[var(--hos-ink-3)]">
                              ↗
                            </span>
                          </span>
                        ) : null}
                      </a>
                    );
                  }
                  return (
                    <NavLink
                      key={id}
                      to={path}
                      end
                      title={TITLE[id] ?? id}
                      className={({ isActive }) =>
                        [
                          "relative mb-0.5 flex items-center gap-2.5 truncate rounded-full px-3 py-2 text-[13px] transition-colors",
                          isActive || active
                            ? "font-medium text-[var(--hos-primary-on-container)]"
                            : "font-medium text-[var(--hos-ink-2)] hover:bg-[color-mix(in_srgb,var(--hos-primary)_7%,transparent)] hover:text-[var(--hos-ink)]",
                        ].join(" ")
                      }
                    >
                      {active ? (
                        <motion.span
                          layoutId="activeNavPill"
                          className="absolute inset-0 rounded-full bg-[var(--hos-primary-container)]"
                          transition={springButter}
                        />
                      ) : null}
                      <span
                        className={[
                          "relative z-10 shrink-0",
                          active ? "text-[var(--hos-primary)]" : "",
                        ].join(" ")}
                      >
                        <ModuleIcon id={id} className="size-3.5" />
                      </span>
                      {!railCollapsed ? (
                        <span className="relative z-10 min-w-0 flex-1 truncate">
                          {TITLE[id] ?? id}
                          {!DEEP.has(id) ? " ·" : ""}
                        </span>
                      ) : null}
                      {badge && !railCollapsed ? (
                        <span className="relative z-10 ml-auto rounded-full bg-[color-mix(in_srgb,var(--hos-primary)_16%,transparent)] px-1.5 py-0.5 text-[9px] font-bold tabular-nums text-[var(--hos-primary)]">
                          {badge}
                        </span>
                      ) : null}
                    </NavLink>
                  );
                })}
              </div>
            ))}
            <button
              type="button"
              className="mt-auto flex items-center gap-2 rounded-full px-3 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--hos-ink-2)] hover:bg-[color-mix(in_srgb,var(--hos-primary)_8%,transparent)]"
              onClick={() => {
                const next = !navPro;
                setNavPro(next);
                writeNavPro(next);
              }}
              title={navPro ? "Show role modules only" : "Show all modules"}
            >
              <Zap className="size-3.5 shrink-0" aria-hidden />
              {!railCollapsed ? (navPro ? "Simple rail" : "Show all") : null}
            </button>
          </nav>
          )}

          <main
            className={[
              "desk-main min-h-0 min-w-0 max-w-full flex-1 box-border",
              isChromeLess
                ? "p-0"
                : isStayViewRoute
                  /* Edge-to-edge rack on phone; dock clearance matches glass-dock height once */
                  ? "px-0 pt-0 pb-[var(--mobile-dock-clearance)] md:p-2 md:pb-2"
                  : isPrintRoute
                    /* Print Studio fills column; phone keeps dock clearance */
                    ? "p-0 pb-[var(--mobile-dock-clearance)] md:pb-0"
                  /* Symmetric gutters; md+ has no dock so drop the dock clearance */
                  : "px-3 pt-3 pb-[var(--mobile-dock-clearance)] md:p-3 md:pb-3",
              /* Non–zero-scroll modules need both axes (wide ledgers / mobile) */
              isZeroScrollRoute
                ? "flex flex-col overflow-hidden"
                : "hos-scrollbar-slim overflow-auto",
            ].join(" ")}
          >
            <PageTransition
              routeKey={location.pathname}
              className={
                isZeroScrollRoute
                  ? "flex min-h-0 w-full max-w-full flex-1 flex-col"
                  : "min-h-0 w-full max-w-full"
              }
            >
              <Suspense fallback={<RouteFallback />}>
                <AppRoutes location={location} />
              </Suspense>
            </PageTransition>
          </main>
        </div>

        {/* Floating quick dock retired — iOS Clear uses nav bar + phone tab bar */}
        {isChromeLess ? null : (
          <MobileNav moreOpen={moreOpen} onMoreOpenChange={setMoreOpen} />
        )}
        <FastBookModal />
        <StayHubDrawer />
        <DepartmentPrintModal open={printOpen} onClose={() => setPrintOpen(false)} />
        <HotelOnboardingWizard />
        <InteractiveStaffTour />

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          items={commandItems}
          placeholder="Jump to module or Fast Book…"
        />
        <ActionDispatcherModal
          open={dispatcherOpen}
          onOpenChange={setDispatcherOpen}
        />
        <SessionEndDialog
          open={sessionEnd != null}
          kind={sessionEnd ?? "hotel"}
          onCancel={() => setSessionEnd(null)}
          onConfirm={confirmSessionEnd}
        />
        <Toaster
          position={isPhone ? "top-center" : "top-right"}
          visibleToasts={2}
          duration={2600}
          gap={8}
          offset={isChromeLess ? 14 : 54}
          toastOptions={{
            className: "hos-toast",
          }}
        />
    </div>
  );
}

function AuthEntry() {
  if (readDeskToken()) return <Navigate to={readDeskHomeRoute()} replace />;
  if (readHotelToken()) return <Navigate to="/pin" replace />;
  if (readPortalToken()) {
    const meta = readPortalMeta();
    return <Navigate to={meta?.homeRoute || "/partner"} replace />;
  }
  return <Navigate to="/login" replace />;
}

function RequireStaffSession({ children }: { children?: React.ReactNode }) {
  if (!readDeskToken()) {
    if (readHotelToken()) return <Navigate to="/pin" replace />;
    return <Navigate to="/login" replace />;
  }
  return children ? <>{children}</> : <Outlet />;
}

function RequirePortalSession({
  role,
  children,
}: {
  role: "agent" | "guide" | "driver";
  children: React.ReactNode;
}) {
  const token = readPortalToken();
  const meta = readPortalMeta();
  if (!token || meta?.role !== role) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function AppRoutes({ location }: { location: ReturnType<typeof useLocation> }) {
  return (
    <Routes location={location}>
      <Route path="/" element={<AuthEntry />} />
      <Route path="/portals" element={<PublicGatewayPage />} />
      <Route path="/login" element={<UnifiedLoginPage />} />
      <Route path="/login/hotel" element={<Navigate to="/login" replace />} />
      <Route path="/login/:role" element={<Navigate to="/login" replace />} />
      <Route path="/pin" element={<PinGateway />} />
      <Route path="/rates/share/:token" element={<RateSheetSharePage />} />
      <Route path="/trip-share/:token" element={<TripSharePage />} />
      <Route path="/t/:token" element={<GuestTableOrderPage />} />
      <Route element={<RequireStaffSession />}>
      <Route path="/desk" element={<DeskPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/hr" element={<HrPage />} />
      <Route path="/rates" element={<RatesPage />} />
      <Route path="/reservations" element={<ReservationsPage />} />
      <Route path="/stayview" element={<StayViewPage />} />
      <Route path="/guests" element={<GuestsPage />} />
      <Route path="/telegram" element={<TelegramLayout />}>
        <Route index element={<TelegramOverviewPage />} />
        <Route path="chats" element={<TelegramChatsPage />} />
        <Route path="docs" element={<TelegramDocsPage />} />
        <Route path="bills" element={<TelegramBillsPage />} />
        <Route path="payments" element={<TelegramPaymentsPage />} />
        <Route path="alerts" element={<TelegramAlertsPage />} />
        <Route path="log" element={<TelegramLogPage />} />
        <Route path="setup" element={<TelegramSetupPage />} />
      </Route>
      <Route path="/groups" element={<GroupsPage />} />
      <Route path="/night-audit" element={<NightAuditPage />} />
      <Route path="/pos" element={<PosPage />} />
      <Route path="/menu" element={<MenuPage />} />
      <Route path="/tables" element={<DiningTablesPage />} />
      <Route path="/standees" element={<DiningStandeePage />} />
      <Route path="/kds" element={<KdsPage />} />
      <Route path="/housekeeping" element={<HousekeepingPage />} />
      <Route path="/laundry" element={<LaundryPage />} />
      <Route path="/floormap" element={<FloorMapPage />} />
      <Route path="/agents" element={<AgentsPage />} />
      <Route path="/reports" element={<ReportsPage />} />
      <Route path="/purchases" element={<PurchasesPage />} />
      <Route path="/stock" element={<StockPage />} />
      <Route path="/stock/add" element={<StockAddPage />} />
      <Route path="/stock/new-spirit" element={<NewSpiritPage />} />
      <Route path="/bank-recon" element={<BankReconPage />} />
      <Route path="/utilities" element={<UtilitiesPage />} />
      <Route path="/amc" element={<AmcPage />} />
      <Route path="/superadmin" element={<SuperAdminPage />} />
      <Route path="/finance" element={<FinancePage />} />
      <Route path="/gst" element={<GstHubPage />} />
      <Route path="/gst/filing" element={<GstFilingPage />} />
      <Route path="/gst/remit" element={<GstRemitPage />} />
      <Route path="/compliance" element={<CompliancePage />} />
      <Route path="/channel" element={<ChannelPage />} />
      <Route path="/loyalty" element={<LoyaltyPage />} />
      <Route path="/registry" element={<RegistryPage />} />
      <Route path="/staff-portal" element={<StaffPortalPage />} />
      <Route path="/owner" element={<OwnerPage />} />
      <Route path="/events" element={<EventsPage />} />
      <Route path="/services" element={<ServicesPage />} />
      <Route path="/cms" element={<CmsPage />} />
      <Route path="/marketing" element={<MarketingPage />} />
      <Route path="/innora-ai" element={<InnoraAiPage />} />
      <Route path="/website" element={<WebsiteNotesPage />} />
      <Route path="/print" element={<PrintStudioPage />} />
      <Route path="/print/:pass" element={<PrintStudioPage />} />
      </Route>
      <Route
        path="/partner"
        element={
          <RequirePortalSession role="agent">
            <PartnerPortalPage />
          </RequirePortalSession>
        }
      />
      <Route
        path="/ecosystem/guide"
        element={
          <RequirePortalSession role="guide">
            <GuideCompanionPage />
          </RequirePortalSession>
        }
      />
      <Route
        path="/ecosystem/driver"
        element={
          <RequirePortalSession role="driver">
            <DriverCompanionPage />
          </RequirePortalSession>
        }
      />
      <Route
        path="/guide"
        element={
          <RequirePortalSession role="guide">
            <GuideCompanionPage />
          </RequirePortalSession>
        }
      />
      <Route
        path="/driver"
        element={
          <RequirePortalSession role="driver">
            <DriverCompanionPage />
          </RequirePortalSession>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
