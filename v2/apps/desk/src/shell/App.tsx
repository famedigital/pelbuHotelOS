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
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  Contrast,
  Building2,
  KeyRound,
  LogOut,
  Moon,
  Plus,
  Printer,
  Search,
  Sparkles,
  Sun,
  Zap,
} from "lucide-react";

/** Display theme pack — brass-day = Levena Warm Stone, midnight-brass = Levena Dark, high-contrast = LCD safe. */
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
  if (raw === "light") return "brass-day";
  if (raw === "midnight" || raw === "dark") return "midnight-brass";
  return "brass-day";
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
  InnoraLoader,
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
import { openPosTillTab, posTillHref, writePosTabHandoff } from "../lib/open-pos-till";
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
  deskModuleAllowed,
  isOwnerDeskRole,
  readNavPro,
  simpleRailItems,
  writeNavPro,
} from "../lib/dept-sop";
import { readPlatformToken } from "../lib/registry-remote";
import { SwitchHotelPanel } from "./SwitchHotelPanel";
import {
  apiGet,
  commandsInFlightCount,
  HOS_PROPERTY_CHANGED_EVENT,
  runCommandRaw,
  sessionPropertyId,
} from "../lib/api";
import { hydratePartnersRemote } from "../lib/partners-remote";
import { useCommercialStore } from "../lib/commercial-store";
import { hydrateMaidsRemote, resetDeskTenantState } from "../lib/property-reset";
import { nightAuditReadiness } from "../lib/action-dispatcher";
import {
  flushOfflineBuffer,
  subscribeOfflineBuffer,
  type OfflineBufferSnapshot,
} from "../lib/offline-buffer";
import {
  LIVE_RESYNC_EVENT_TYPE,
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
import { FastBookConfirmSheet } from "../modules/FastBookConfirmSheet";
import { CheckInGuestGrid } from "../modules/CheckInGuestGrid";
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
const RateShareCodePage = lazy(() =>
  import("../modules/RateShareCodePage").then((m) => ({ default: m.RateShareCodePage })),
);
const RateShortLinkRedirect = lazy(() =>
  import("../modules/RateShareCodePage").then((m) => ({ default: m.RateShortLinkRedirect })),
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
const CustomerDisplayPage = lazy(() =>
  import("../modules/hospitality/CustomerDisplayPage").then((m) => ({
    default: m.CustomerDisplayPage,
  })),
);
const SalesPage = lazy(() => import("../modules/SalesPage").then((m) => ({ default: m.SalesPage })));
const RestaurantProfilePage = lazy(() =>
  import("../modules/RestaurantProfilePage").then((m) => ({ default: m.RestaurantProfilePage })),
);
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
const PurchaseBillEntryPage = lazy(() =>
  import("../modules/PurchaseBillEntryPage").then((m) => ({ default: m.PurchaseBillEntryPage })),
);
const PurchasesOpsPage = lazy(() =>
  import("../modules/PurchasesOpsPage").then((m) => ({ default: m.PurchasesOpsPage })),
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
const BarStockPage = lazy(() =>
  import("../modules/bar-stock/BarStockPage").then((m) => ({ default: m.BarStockPage })),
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
const GuestPreregPage = lazy(() =>
  import("../modules/GuestPreregPage").then((m) => ({
    default: m.GuestPreregPage,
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
const AssetsPage = lazy(() => import("../modules/AssetsPage").then((m) => ({ default: m.AssetsPage })));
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
const OwnerCommandPage = lazy(() =>
  import("../modules/OwnerCommandPage").then((m) => ({ default: m.OwnerCommandPage })),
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
const FoTrainingPage = lazy(() =>
  import("../modules/FoTrainingPage").then((m) => ({ default: m.FoTrainingPage })),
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
const InvoiceDesignPage = lazy(() =>
  import("../modules/InvoiceDesignPage").then((m) => ({ default: m.InvoiceDesignPage })),
);

function RouteFallback() {
  return <InnoraLoader label="Loading module…" hint="Syncing live property view" />;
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
  sales: "Sales",
  menu: "Products",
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
  purchases: "Purchase bills",
  stock: "Stock lots",
  "stock-add": "Add items",
  "new-spirit": "New spirit",
  "bar-stock": "Bar stock",
  "bank-recon": "Bank recon",
  utilities: "Utilities",
  amc: "AMC",
  assets: "Fixed Assets",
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
  "invoice-design": "Invoice Design",
};

/** Every sidebar module has a deep page — ModulePage stubs are retired. */
const DEEP = new Set(Object.keys(TITLE));

function OwnerOnly({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const staff = readDeskStaff();
  if (isOwnerDeskRole(staff?.deskRole)) return <>{children}</>;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-16 text-center">
      <h1 className="m-0 text-[18px] font-medium text-[var(--hos-ink)]">Owner PIN required</h1>
      <p className="m-0 text-[13px] text-[var(--hos-ink-3)]">
        The owner dashboard opens only for the hotel owner. Switch staff and enter the owner PIN.
      </p>
      <button
        type="button"
        className="rounded-xl bg-[var(--hos-primary)] px-4 py-2 text-[13px] font-medium text-white"
        onClick={() => {
          endSession("staff");
          navigate("/pin", { replace: true });
        }}
      >
        Switch staff
      </button>
    </div>
  );
}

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
  onSwitchHotel,
  onToggleTheme,
  onLogoutHotel,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  theme: DeskTheme;
  onClose: () => void;
  onSwitchStaff: () => void;
  /** Owner PIN sessions only. */
  onSwitchHotel?: () => void;
  onToggleTheme: () => void;
  onLogoutHotel: () => void;
}) {
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchorRef.current) {
      setPos(null);
      return;
    }
    const place = () => {
      const r = anchorRef.current!.getBoundingClientRect();
      if (r.top > window.innerHeight * 0.55) {
        setPos({
          bottom: Math.max(12, window.innerHeight - r.top + 8),
          left: Math.max(12, r.left),
        });
        return;
      }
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
      className="hos-board-chrome fixed z-[200] w-52 overflow-hidden p-1.5"
      style={{
        top: pos.top,
        bottom: pos.bottom,
        left: pos.left,
        right: pos.right,
      }}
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
      {onSwitchHotel ? (
        <button
          type="button"
          role="menuitem"
          data-testid="profile-switch-hotel"
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-[var(--hos-ink)] hover:bg-[var(--hos-canvas-2)]"
          onClick={onSwitchHotel}
        >
          <Building2 className="size-3.5" />
          Switch hotel
        </button>
      ) : null}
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
  const [switchHotelOpen, setSwitchHotelOpen] = useState(false);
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
  const platformAdmin = useMemo(() => Boolean(readPlatformToken()), [location.pathname]);
  const visibleSidebarGroups = useMemo(() => {
    const role = deskStaff?.deskRole;
    const gate = (id: string) => deskModuleAllowed(id, role, { platformAdmin });
    const allow = new Set(simpleRailItems(role));
    /* Show all, or Property Admin (`*`) — every module the hard gate permits. */
    const everything = navPro || allow.has("*");
    allow.add("settings");
    return SIDEBAR_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((id) => gate(id) && (everything || allow.has(id))),
    })).filter((g) => g.items.length > 0);
  }, [deskStaff?.deskRole, navPro, platformAdmin]);

  const [theme, setTheme] = useState<DeskTheme>(() => {
    if (typeof window === "undefined") return "brass-day";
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
      void flushOfflineBuffer(runCommandRaw, sessionPropertyId());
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
    let lastPropertyId = sessionPropertyId();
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
      const commercial = useCommercialStore.getState();
      void Promise.all([
        hydratePartnersRemote(),
        commercial.hydrateRateCards(),
        commercial.hydrateAgentLedger(),
        hydrateMaidsRemote(localStorage.getItem("hos.v2.propertySlug") ?? ""),
      ]).then(([partners, cards, ledger, maids]) => {
        if (cancelled) return;
        for (const [label, r] of [
          ["partners", partners],
          ["rate cards", cards],
          ["agent ledger", ledger],
          ["maid roster", maids],
        ] as const) {
          if (!r.ok) console.warn(`[shell] ${label} hydrate deferred`, r.error, { propertyId });
        }
      });
    };
    run();
    const onPropertyChanged = () => {
      const next = sessionPropertyId();
      if (next !== lastPropertyId) {
        lastPropertyId = next;
        resetDeskTenantState(next);
      }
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
    let commercialTimer: ReturnType<typeof setTimeout> | null = null;
    let hydrating = false;
    const scheduleFoHydrate = (delayMs: number) => {
      if (folioHydrateTimer) clearTimeout(folioHydrateTimer);
      folioHydrateTimer = setTimeout(() => {
        folioHydrateTimer = null;
        /* Quiet while a save/settle is in flight — the commit wins, then we re-pull. */
        if (hydrating || commandsInFlightCount() > 0) {
          scheduleFoHydrate(800);
          return;
        }
        hydrating = true;
        void hydrateFromApi()
          .then((res) => {
            if (!res.ok) console.warn("[shell] live FO hydrate failed", res.error);
          })
          .finally(() => {
            hydrating = false;
          });
      }, delayMs);
    };
    const scheduleCommercialHydrate = () => {
      if (commercialTimer) clearTimeout(commercialTimer);
      commercialTimer = setTimeout(() => {
        commercialTimer = null;
        const commercial = useCommercialStore.getState();
        void Promise.all([commercial.hydrateRateCards(), commercial.hydrateAgentLedger()]).then(
          ([cards, ledger]) => {
            if (!cards.ok) console.warn("[shell] live rate cards hydrate failed", cards.error);
            if (!ledger.ok) console.warn("[shell] live agent ledger hydrate failed", ledger.error);
          },
        );
      }, 600);
    };
    const unsubEvents = onLiveEvent((ev, source) => {
      /* Every server event for this property can change what the desk shows (stays,
         folios, rooms/HK, business date, rates) — re-pull FO truth, debounced. */
      scheduleFoHydrate(source === "tab" ? 200 : 400);
      const t = ev.type.toLowerCase();
      if (
        t === LIVE_RESYNC_EVENT_TYPE ||
        t.includes("rate") ||
        t.includes("agent") ||
        t.includes("partner") ||
        t.includes("folio") ||
        t.includes("payment")
      ) {
        scheduleCommercialHydrate();
      }
    });
    return () => {
      stop();
      unsubSnap();
      unsubEvents();
      if (folioHydrateTimer) clearTimeout(folioHydrateTimer);
      if (commercialTimer) clearTimeout(commercialTimer);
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
        label: "Compliance · GST return / Police",
        group: "Finance",
        onSelect: () => navigate("/compliance"),
      },
      {
        id: "training",
        label: "FO & Reservations Training",
        hint: "SOPs · Q&A · Quiz",
        onSelect: () => navigate("/training"),
      },
      {
        id: "pos",
        label: "POS Till",
        hint: "Counter · F&B · new tab",
        group: "F&B",
        onSelect: () => openPosTillTab(),
      },
      {
        id: "menu",
        label: "Products",
        hint: "F&B · barcode · cost · stock",
        group: "F&B",
        onSelect: () => navigate("/menu"),
      },
      {
        id: "sales",
        label: "Sales",
        hint: "F&B · POS bills",
        group: "F&B",
        onSelect: () => navigate("/sales"),
      },
      {
        id: "restaurant-profile",
        label: "Restaurant profile",
        hint: "Outlet · TPN · printer",
        group: "F&B",
        onSelect: () => navigate("/restaurant"),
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
        id: "invoice-design",
        label: "Invoice Design",
        group: "Front Office",
        onSelect: () => navigate("/invoice-design"),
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
        id: "bar-stock",
        label: "Bar stock · bottles, shift count, staff drinks",
        group: "F&B",
        onSelect: () => navigate("/bar-stock"),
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
        id: "staff-pin",
        label: "Staff PIN setup",
        group: "Platform",
        onSelect: () => navigate("/settings?tab=pins"),
      },
      {
        id: "pin",
        label: "PIN Gateway",
        group: "Navigate",
        onSelect: () => navigate("/"),
      },
    ].filter((item) =>
      deskModuleAllowed(item.id, deskStaff?.deskRole, { platformAdmin }),
    ),
    [navigate, openFastBook, auditReady.blockers, deskStaff?.deskRole, platformAdmin],
  );

  const toggleTheme = () => setTheme((t) => nextDeskTheme(t));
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

  const railWidth = railCollapsed ? 70 : 228;
  const activeRouteKey =
    location.pathname === "/" || location.pathname === "/pin"
      ? "pin"
      : location.pathname.replace(/^\//, "").split("/")[0] || "desk";
  const activeModuleTitle =
    activeRouteKey === "pin"
      ? "PIN Gateway"
      : activeRouteKey === "ecosystem"
        ? location.pathname.includes("driver")
          ? "Fleet Marketplace"
          : "Guide Marketplace"
        : (TITLE[activeRouteKey] ?? "Desk");
  const staffDisplayName = deskStaff?.fullName || "Karma";
  const staffInitials = useMemo(
    () =>
      staffDisplayName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w: string) => w[0]?.toUpperCase() ?? "")
        .join("") || "KD",
    [staffDisplayName],
  );

  const isDeskRoute = location.pathname === "/desk";
  const isStayViewRoute = location.pathname === "/stayview";
  const isPrintRoute = location.pathname.startsWith("/print");
  const isPinRoute = location.pathname === "/" || location.pathname === "/pin";
  const isLoginRoute =
    location.pathname === "/login" || location.pathname.startsWith("/login/");
  const isShareRoute =
    location.pathname.startsWith("/rates/share/") ||
    location.pathname.startsWith("/rates/s/") ||
    location.pathname.startsWith("/r/") ||
    location.pathname.startsWith("/trip-share/") ||
    location.pathname.startsWith("/t/") ||
    location.pathname.startsWith("/prereg/") ||
    location.pathname === "/portals";
  const isFieldPortalRoute =
    location.pathname === "/partner" ||
    location.pathname === "/guide" ||
    location.pathname === "/driver" ||
    location.pathname === "/ecosystem/guide" ||
    location.pathname === "/ecosystem/driver";
  /** F&B till & customer pole display — full screen like GoKora Restaurant Counter (no desk rail). */
  const isPosRoute = location.pathname === "/pos" || location.pathname === "/pos/display";
  /** PIN, logins, rate share, field portals, POS till — no desk rail / FO dock. */
  /** Innora platform console — platform login only, no hotel rail. */
  const isPlatformRoute = location.pathname === "/superadmin";
  const isChromeLess =
    isPinRoute ||
    isLoginRoute ||
    isShareRoute ||
    isFieldPortalRoute ||
    isPosRoute ||
    isPlatformRoute;
  const isSheetRoute = [
    "/finance",
    "/purchases",
    "/purchases/new",
    "/sales",
    "/menu",
    "/reservations",
    "/groups",
    "/stock",
    "/guests",
    "/agents",
    "/gst",
    "/reports",
    "/bank-recon",
    "/night-audit",
    "/rates",
  ].includes(location.pathname);
  /* StayView / Print Studio fill the main pane; phone dock clearance kept on print */
  const isZeroScrollRoute =
    isPinRoute ||
    isPrintRoute ||
    isPosRoute ||
    (isStayViewRoute && !isPhone) ||
    (isDeskRoute && !isPhone) ||
    (isSheetRoute && !isPhone);

  return (
    <div
      className={[
        "flex h-dvh w-full max-w-full overflow-hidden bg-[var(--hos-canvas)]",
        isPhone ? "hos-fo-contrast" : "",
      ].join(" ")}
    >
      {/* —— Levena Floating Rounded Desktop/Tablet Sidebar —— */}
      {isChromeLess ? null : (
        <aside
          style={{ width: railWidth }}
          className="levena-sidebar m-3 mr-0 hidden shrink-0 flex-col overflow-hidden transition-[width] duration-200 md:flex"
          aria-label="Desk navigation container"
        >
          <div
            className={[
              "flex shrink-0 items-center gap-2.5 border-b border-[var(--hos-line)] px-3 py-3",
              railCollapsed ? "justify-center" : "justify-between",
            ].join(" ")}
          >
            <button
              type="button"
              className="flex min-w-0 items-center gap-2.5 text-left"
              onClick={() => navigate("/desk")}
              title={`${hotelName} · Sovereign Desk`}
              aria-label={`${hotelName} · Sovereign Desk`}
            >
              <span className="levena-logo-badge">
                <InnoraLogo
                  size="xs"
                  variant="sovereign"
                  showText={false}
                  animated={false}
                />
              </span>
              {!railCollapsed ? (
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <strong className="truncate text-[14px] font-semibold tracking-tight text-[var(--hos-ink)]">
                      {hotelName}
                    </strong>
                    <span className="hidden font-mono text-[9.5px] text-[var(--hos-accent-text,var(--hos-brass))] xl:inline">
                      {"★".repeat(Math.max(1, Math.min(5, dotStars)))}
                    </span>
                  </div>
                  <p className="m-0 truncate font-mono text-[10px] font-medium text-[var(--hos-ink-3)]">
                    {hotelInitial || "PS"} · Hotel OS
                  </p>
                </div>
              ) : null}
            </button>

            {!railCollapsed ? (
              <button
                type="button"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-[var(--hos-ink-3)] transition-colors hover:bg-[var(--hos-canvas-2)] hover:text-[var(--hos-ink)]"
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                onClick={() => setRailCollapsed(true)}
              >
                <ChevronLeft className="size-4" strokeWidth={2} />
              </button>
            ) : null}
          </div>

          {railCollapsed ? (
            <div className="flex justify-center border-b border-[var(--hos-line)] py-1.5">
              <button
                type="button"
                className="inline-flex size-7 items-center justify-center rounded-lg text-[var(--hos-ink-3)] transition-colors hover:bg-[var(--hos-canvas-2)] hover:text-[var(--hos-ink)]"
                aria-label="Expand sidebar"
                title="Expand sidebar"
                onClick={() => setRailCollapsed(false)}
              >
                <ChevronRight className="size-4" strokeWidth={2} />
              </button>
            </div>
          ) : null}

          <nav
            className="hos-scrollbar-slim flex-1 overflow-y-auto px-2.5 py-2.5"
            aria-label="Desk modules"
          >
            <NavLink
              to="/"
              end
              title="PIN Gateway"
              className={({ isActive }) =>
                [
                  "relative mb-1.5 flex h-10 items-center rounded-[14px] text-[13.5px] font-semibold transition-colors",
                  railCollapsed ? "justify-center px-2" : "gap-2.5 px-3",
                  isActive || location.pathname === "/pin"
                    ? "text-[var(--hos-accent-ink,#1f1603)]"
                    : "text-[var(--hos-ink-2)] hover:bg-[var(--hos-canvas-2)] hover:text-[var(--hos-ink)]",
                ].join(" ")
              }
            >
              {location.pathname === "/" || location.pathname === "/pin" ? (
                <motion.span
                  layoutId="activeNavPill"
                  className="absolute inset-0 rounded-[14px] bg-[var(--hos-accent)] shadow-[var(--hos-accent-glow)]"
                  transition={springButter}
                />
              ) : null}
              <span className="relative z-10 shrink-0">
                <ModuleIcon id="pin" className="size-4" />
              </span>
              {!railCollapsed ? (
                <span className="relative z-10 truncate">PIN Gateway</span>
              ) : null}
            </NavLink>

            {visibleSidebarGroups.map((g) => (
              <div key={g.id} className="mb-1.5">
                {!railCollapsed ? (
                  <h3 className="m-0 px-3 pb-1 pt-2 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--hos-ink-3)]">
                    {g.label}
                  </h3>
                ) : (
                  <div
                    className="mx-auto my-2 h-px w-6 bg-[var(--hos-line-2)]"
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
                  if (id === "pos") {
                    return (
                      <a
                        key={id}
                        href={posTillHref()}
                        target="_blank"
                        rel="opener"
                        title="POS · opens full-screen till in a new tab"
                        className={[
                          "relative mb-0.5 flex h-10 items-center truncate rounded-[14px] text-[13.5px] font-semibold transition-colors",
                          railCollapsed ? "justify-center px-2" : "gap-2.5 px-3",
                          "text-[var(--hos-ink-2)] hover:bg-[var(--hos-canvas-2)] hover:text-[var(--hos-ink)]",
                        ].join(" ")}
                        onPointerDown={() => writePosTabHandoff()}
                        onClick={(e) => {
                          e.preventDefault();
                          openPosTillTab();
                        }}
                      >
                        <span className="relative z-10 shrink-0 text-[var(--hos-accent-text,var(--hos-brass))]">
                          <ModuleIcon id={id} className="size-4" />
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
                          "relative mb-0.5 flex h-10 items-center truncate rounded-[14px] text-[13.5px] font-semibold transition-colors",
                          railCollapsed ? "justify-center px-2" : "gap-2.5 px-3",
                          isActive || active
                            ? "text-[var(--hos-accent-ink,#1f1603)]"
                            : "text-[var(--hos-ink-2)] hover:bg-[var(--hos-canvas-2)] hover:text-[var(--hos-ink)]",
                        ].join(" ")
                      }
                    >
                      {active ? (
                        <motion.span
                          layoutId="activeNavPill"
                          className="absolute inset-0 rounded-[14px] bg-[var(--hos-accent)] shadow-[var(--hos-accent-glow)]"
                          transition={springButter}
                        />
                      ) : null}
                      <span
                        className={[
                          "relative z-10 shrink-0",
                          active
                            ? "text-[var(--hos-accent-ink,#1f1603)]"
                            : "text-[var(--hos-ink-3)]",
                        ].join(" ")}
                      >
                        <ModuleIcon id={id} className="size-4" />
                      </span>
                      {!railCollapsed ? (
                        <span className="relative z-10 min-w-0 flex-1 truncate">
                          {TITLE[id] ?? id}
                          {!DEEP.has(id) ? " ·" : ""}
                        </span>
                      ) : null}
                      {badge && !railCollapsed ? (
                        <span
                          className={[
                            "relative z-10 ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                            active
                              ? "bg-[var(--hos-accent-ink,#1f1603)]/15 text-[var(--hos-accent-ink,#1f1603)]"
                              : "bg-[var(--hos-canvas-2)] text-[var(--hos-ink-2)]",
                          ].join(" ")}
                        >
                          {badge}
                        </span>
                      ) : null}
                    </NavLink>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="mt-auto flex shrink-0 flex-col gap-1 border-t border-[var(--hos-line)] p-2.5">
            <button
              type="button"
              className={[
                "flex h-9 items-center rounded-[12px] text-[12px] font-semibold text-[var(--hos-ink-3)] transition-colors hover:bg-[var(--hos-canvas-2)] hover:text-[var(--hos-ink)]",
                railCollapsed ? "justify-center px-2" : "gap-2.5 px-3",
              ].join(" ")}
              onClick={() => {
                const next = !navPro;
                setNavPro(next);
                writeNavPro(next);
              }}
              title={navPro ? "Show role modules only" : "Show all modules"}
            >
              <Zap className="size-3.5 shrink-0" aria-hidden />
              {!railCollapsed ? (
                <span className="truncate">{navPro ? "Simple rail" : "Show all"}</span>
              ) : null}
            </button>

            <div className="relative" data-hos-profile-menu>
              <button
                ref={!isPhone ? profileAnchorRef : undefined}
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className={[
                  "flex w-full items-center rounded-[14px] p-1.5 text-left transition-colors hover:bg-[var(--hos-canvas-2)]",
                  railCollapsed ? "justify-center" : "gap-2.5",
                ].join(" ")}
                title="Staff menu"
                aria-label="Staff menu"
                aria-expanded={profileOpen}
                aria-haspopup="menu"
              >
                <span className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--hos-tile-1,var(--hos-primary-container))] text-[12px] font-bold text-[var(--hos-accent-ink,#1f1603)]">
                  {staffInitials}
                  <span
                    className="absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-[var(--hos-cell)] bg-[var(--hos-emerald)]"
                    aria-hidden
                  />
                </span>
                {!railCollapsed ? (
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-[var(--hos-ink)]">
                      {staffDisplayName}
                    </div>
                    <div className="truncate text-[11px] font-medium text-[var(--hos-ink-3)]">
                      {deskStaff?.deskRole ? deskStaff.deskRole.replace(/_/g, " ") : "Front Office"}
                    </div>
                  </div>
                ) : null}
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* —— Right Main Workspace Column —— */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {isChromeLess ? null : (
          <header
            data-tour="header"
            className={[
              "z-10 flex max-w-full shrink-0 items-center overflow-x-hidden overflow-y-visible border-b border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 md:border-b-0 md:bg-transparent",
              location.pathname === "/reservations"
                ? "h-[44px] md:h-[48px] md:px-3"
                : "h-[52px] md:h-[64px] md:px-6",
            ].join(" ")}
          >
            {/* Phone sticky top bar */}
            <div className="flex w-full min-w-0 items-center gap-1.5 md:hidden">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="levena-logo-badge !size-8 !rounded-[10px]">
                  <InnoraLogo
                    size="xs"
                    variant="sovereign"
                    showText={false}
                    animated={false}
                    className="shrink-0"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1">
                    <strong className="truncate text-[13.5px] font-semibold tracking-tight text-[var(--hos-ink)]">
                      {hotelName}
                    </strong>
                    <span className="hidden shrink-0 font-mono text-[10px] font-bold tracking-tight text-[var(--hos-accent-text,var(--hos-brass))] min-[360px]:inline">
                      {"★".repeat(Math.max(1, Math.min(5, dotStars)))}
                    </span>
                  </div>
                  <p className="m-0 truncate text-[11px] font-medium tabular-nums text-[var(--hos-ink-3)]">
                    {activeModuleTitle} · {bizLabel}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  className="levena-cta inline-flex size-9 min-h-[40px] min-w-[40px] items-center justify-center rounded-[11px]"
                  data-tour="fast-book"
                  onClick={() => openFastBook()}
                  aria-label="Fast Book"
                  title="Fast Book"
                >
                  <Plus className="size-4" strokeWidth={2.4} />
                </button>
                <div
                  className="levena-pill-btn flex max-w-[6.5rem] items-center gap-1 px-2 py-1 text-[10px]"
                  data-glow="emerald"
                >
                  <LedBeacon tone="emerald" />
                  <CurrencyCell
                    amount={tillBalance}
                    showCents={false}
                    className="truncate text-[11px] font-semibold text-[var(--hos-ink)]"
                  />
                </div>
                <button
                  type="button"
                  className="levena-pill-btn inline-flex size-9 min-h-[40px] min-w-[40px] items-center justify-center"
                  onClick={() => setPaletteOpen(true)}
                  aria-label="Search"
                >
                  <Search className="size-4" strokeWidth={1.8} />
                </button>
                <div className="relative" data-hos-profile-menu>
                  <button
                    ref={isPhone ? profileAnchorRef : undefined}
                    type="button"
                    onClick={() => setProfileOpen((v) => !v)}
                    className="flex size-9 min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-[var(--hos-line)] bg-[var(--hos-tile-1,var(--hos-primary-container))]"
                    title="Staff menu"
                    aria-label="Staff menu"
                    aria-expanded={profileOpen}
                    aria-haspopup="menu"
                  >
                    <span className="text-[11px] font-bold text-[var(--hos-accent-ink,#1f1603)]">
                      {staffInitials}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Tablet / desktop Levena topbar (breadcrumb left, compact utility pills right) */}
            <div className="hidden w-full min-w-0 items-center justify-between gap-3 md:flex">
              <div className="flex min-w-0 items-center gap-2 text-[13.5px]">
                <button
                  type="button"
                  onClick={() => navigate("/desk")}
                  className="truncate font-medium text-[var(--hos-ink-3)] transition-colors hover:text-[var(--hos-ink)]"
                >
                  {hotelName}
                </button>
                <ChevronRight
                  className="size-3.5 shrink-0 text-[var(--hos-ink-3)]"
                  strokeWidth={2}
                  aria-hidden
                />
                <span className="truncate font-semibold text-[var(--hos-ink)]">
                  {activeModuleTitle}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  data-tour="search"
                  onClick={() => setPaletteOpen(true)}
                  aria-label="Search reservation, guest, room #"
                  title="Search reservation, guest, room # (⌘K)"
                  className="levena-pill-btn no-print inline-flex h-9 items-center gap-2 px-3 text-[13px] font-medium"
                >
                  <Search className="size-4 shrink-0 text-[var(--hos-ink-2)]" strokeWidth={1.8} />
                  <span className="hidden xl:inline text-[var(--hos-ink-3)]">Search</span>
                  <KeycapBadge keys="⌘K" className="hidden xl:inline-flex" />
                </button>

                {offlineSnap.pending > 0 || !offlineSnap.online ? (
                  <button
                    type="button"
                    onClick={() => {
                      void flushOfflineBuffer(runCommandRaw, sessionPropertyId()).then((r) => {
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
                    className="levena-pill-btn inline-flex h-9 items-center gap-1.5 px-3 text-[11px] font-bold text-[var(--hos-brass-ink)]"
                    title="Offline command buffer"
                  >
                    <CloudOff className="size-3.5" strokeWidth={2} />
                    <span className="font-mono tabular-nums">
                      {offlineSnap.syncing ? "…" : offlineSnap.pending}
                    </span>
                  </button>
                ) : null}

                <div
                  className="levena-pill-btn flex h-9 items-center gap-2 px-3 text-[12.5px] font-semibold"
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
                  <span className="hidden text-[var(--hos-ink-2)] lg:inline">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="size-3.5 text-[var(--hos-ink-3)]" strokeWidth={1.75} />
                      <span className="tabular-nums">{bizLabel}</span>
                    </span>
                    <span className="mx-1.5 text-[var(--hos-ink-3)]">·</span>
                    <span>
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
                  </span>
                  <CurrencyCell
                    amount={tillBalance}
                    showCents
                    className="text-[12.5px] font-semibold text-[var(--hos-ink)]"
                  />
                </div>

                {(() => {
                  const ThemeIcon =
                    theme === "brass-day" ? Sun : theme === "high-contrast" ? Contrast : Moon;
                  const next = nextDeskTheme(theme);
                  return (
                    <button
                      type="button"
                      onClick={toggleTheme}
                      className="levena-pill-btn no-print inline-flex h-9 items-center gap-1.5 px-2.5 text-[12px] font-semibold text-[var(--hos-ink-2)]"
                      aria-label={`Display theme: ${deskThemeLabel(theme)}. Switch to ${deskThemeLabel(next)}`}
                      title={`${deskThemeTitle(theme)} · click for ${deskThemeLabel(next)}`}
                    >
                      <ThemeIcon className="size-4" strokeWidth={1.8} />
                      <span className="hidden xl:inline">{deskThemeLabel(theme)}</span>
                    </button>
                  );
                })()}

                <button
                  type="button"
                  onClick={() => navigate("/night-audit")}
                  className={[
                    "levena-pill-btn relative inline-flex h-9 items-center gap-1.5 px-2.5 text-[12px] font-semibold",
                    auditReady.blockers > 0 && auditReady.score < 50
                      ? "!border-[color-mix(in_srgb,var(--hos-ruby)_40%,transparent)] !text-[var(--hos-ruby)]"
                      : "",
                  ].join(" ")}
                  title="Night audit readiness"
                >
                  <Bell className="size-4 text-[var(--hos-ink-2)]" strokeWidth={1.8} />
                  <span className="tabular-nums text-[var(--hos-ink)]">
                    {auditReady.score}%
                  </span>
                  {auditReady.blockers > 0 ? (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--hos-accent)] px-1 text-[10px] font-bold text-[var(--hos-accent-ink,#1f1603)]">
                      {auditReady.blockers}
                    </span>
                  ) : null}
                </button>

                <button
                  type="button"
                  className="levena-pill-btn no-print hidden size-9 items-center justify-center sm:inline-flex"
                  onClick={() => setDispatcherOpen(true)}
                  aria-label="Action dispatcher"
                  title="Action Dispatcher ⌘J"
                >
                  <Sparkles className="size-4" strokeWidth={1.8} />
                </button>

                <button
                  type="button"
                  className="levena-pill-btn no-print hidden size-9 items-center justify-center lg:inline-flex"
                  onClick={() => setPrintOpen(true)}
                  aria-label="Print passes"
                  title="Print passes"
                >
                  <Printer className="size-4" strokeWidth={1.8} />
                </button>

                <Button
                  size="sm"
                  magnetic
                  data-tour="fast-book"
                  onClick={() => openFastBook()}
                  aria-label="Fast Book"
                  className="levena-cta !h-9 !min-h-9 gap-1.5 !rounded-[11px] !px-3.5 text-[13px] font-semibold"
                >
                  <Plus className="size-4" strokeWidth={2.25} />
                  <span className="hidden lg:inline">Fast Book</span>
                  <KeycapBadge
                    keys="⌘B"
                    className="hidden border-[var(--hos-accent-ink,#1f1603)]/20 bg-[var(--hos-accent-ink,#1f1603)]/10 text-[var(--hos-accent-ink,#1f1603)] xl:inline"
                  />
                </Button>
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
          onSwitchHotel={
            isOwnerDeskRole(deskStaff?.deskRole)
              ? () => {
                  setProfileOpen(false);
                  setSwitchHotelOpen(true);
                }
              : undefined
          }
          onToggleTheme={onProfileToggleTheme}
          onLogoutHotel={onProfileLogoutHotel}
        />
        {switchHotelOpen ? (
          <SwitchHotelPanel onClose={() => setSwitchHotelOpen(false)} />
        ) : null}

        <main
          className={[
            "desk-main min-h-0 min-w-0 max-w-full flex-1 box-border",
            isChromeLess
              ? "p-0"
              : isStayViewRoute
                ? "px-0 pt-0 pb-[var(--mobile-dock-clearance)] md:px-4 md:pb-4 md:pt-1"
                : isPrintRoute
                  ? "p-0 pb-[var(--mobile-dock-clearance)] md:pb-0"
                  : location.pathname === "/reservations"
                    ? "px-2 pt-1 pb-[var(--mobile-dock-clearance)] md:px-3 md:pb-2 md:pt-0"
                    : "px-3 pt-2 pb-[var(--mobile-dock-clearance)] md:px-6 md:pb-5 md:pt-1",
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
        <FastBookConfirmSheet />
        <CheckInGuestGrid />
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
        {createPortal(
          <Toaster
            position="top-center"
            visibleToasts={2}
            duration={2600}
            gap={8}
            offset={isChromeLess ? 14 : 54}
            style={{ zIndex: 1000000 }}
            toastOptions={{
              className: "hos-toast",
            }}
          />,
          document.body,
        )}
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
      <Route path="/rates/s/:code" element={<RateShareCodePage />} />
      <Route path="/r/:code" element={<RateShortLinkRedirect />} />
      <Route path="/trip-share/:token" element={<TripSharePage />} />
      <Route path="/t/:token" element={<GuestTableOrderPage />} />
      <Route path="/prereg/:token" element={<GuestPreregPage />} />
      <Route path="/superadmin" element={<SuperAdminPage />} />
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
      <Route path="/pos/display" element={<CustomerDisplayPage />} />
      <Route path="/sales" element={<SalesPage />} />
      <Route path="/restaurant" element={<RestaurantProfilePage />} />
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
      <Route path="/purchases/new" element={<PurchaseBillEntryPage />} />
      <Route path="/purchases/ops" element={<PurchasesOpsPage />} />
      <Route path="/stock" element={<StockPage />} />
      <Route path="/stock/add" element={<StockAddPage />} />
      <Route path="/stock/new-spirit" element={<NewSpiritPage />} />
      <Route path="/bar-stock" element={<BarStockPage />} />
      <Route path="/bank-recon" element={<BankReconPage />} />
      <Route path="/utilities" element={<UtilitiesPage />} />
      <Route path="/amc" element={<AmcPage />} />
      <Route path="/assets" element={<AssetsPage />} />
      <Route path="/finance" element={<FinancePage />} />
      <Route path="/gst" element={<GstHubPage />} />
      <Route path="/gst/filing" element={<GstFilingPage />} />
      <Route path="/gst/remit" element={<GstRemitPage />} />
      <Route path="/compliance" element={<CompliancePage />} />
      <Route path="/channel" element={<ChannelPage />} />
      <Route path="/loyalty" element={<LoyaltyPage />} />
      <Route path="/registry" element={<RegistryPage />} />
      <Route path="/staff-portal" element={<StaffPortalPage />} />
      <Route path="/owner" element={<OwnerOnly><OwnerPage /></OwnerOnly>} />
      <Route
        path="/owner/command"
        element={<OwnerOnly><OwnerCommandPage /></OwnerOnly>}
      />
      <Route path="/events" element={<EventsPage />} />
      <Route path="/services" element={<ServicesPage />} />
      <Route path="/cms" element={<CmsPage />} />
      <Route path="/marketing" element={<MarketingPage />} />
      <Route path="/innora-ai" element={<InnoraAiPage />} />
      <Route path="/training" element={<FoTrainingPage />} />
      <Route path="/website" element={<WebsiteNotesPage />} />
      <Route path="/print" element={<PrintStudioPage />} />
      <Route path="/print/:pass" element={<PrintStudioPage />} />
      <Route path="/invoice-design" element={<InvoiceDesignPage />} />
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
