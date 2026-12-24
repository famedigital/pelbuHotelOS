import * as Dialog from "@radix-ui/react-dialog";
import { Drawer } from "vaul";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Badge, Button, useIsPhone } from "@hos-v2/ui";
import { ChevronDown, Sparkles, Zap } from "lucide-react";
import {
  ROOM_TYPE_OPTIONS,
  addDays,
  formatNu,
  nightsBetween,
  roomOpenForStay,
  taxBreakdown,
  useFrontOfficeStore,
  type BookingSource,
  type MealPlan,
  type RoomTypeCode,
  type Stay,
  ymd,
} from "../lib/front-office-store";
import {
  defaultRateCardIdForProfile,
  quoteFromCard,
  rateCardById,
  resolveRateCardId,
  stayExtraBedNightNet,
  stayMealNightNet,
  useCommercialStore,
} from "../lib/commercial-store";
import { cardsForAgentPickup } from "../lib/rate-card-assign";
import {
  agencyDirectoryKey,
  properAgentDirectory,
  quoteRoomNight,
} from "@hos-v2/domain";
import {
  normalizeRoomTypeCode,
  rateSheetTypeMeta,
  sellableTypeOptionsFromRooms,
} from "../lib/rate-sheet-inventory";
import { fastBookAllowsUniformPartyRate } from "../lib/fast-book-uniform";
import { fastBookProfileFor, type FastBookProfileId } from "../lib/agent-picker";
import { occupancyCodeFromAdults } from "../lib/stay-occupancy";
import { holdDeskRoom, releaseDeskHold } from "../lib/room-hold";
import {
  predictNearbyPartySet,
  rankNearbyRooms,
} from "../lib/nearby-party-rooms";
import { AgentCombobox, type AgentComboboxHandle } from "../components/AgentCombobox";
import { FastBookAgentPanel, type FastBookAgentDone } from "./fastbook/FastBookAgentPanel";

const MEALS: { id: MealPlan; label: string; desc: string }[] = [
  { id: "EP", label: "EP", desc: "Room only" },
  { id: "CP", label: "CP", desc: "Breakfast" },
  { id: "MAP", label: "MAP", desc: "B + D" },
  { id: "AP", label: "AP", desc: "All meals" },
];

type ProfileId = FastBookProfileId;

const PROFILES: { id: ProfileId; label: string; source: BookingSource }[] = [
  { id: "agent", label: "Agent", source: "agent" },
  { id: "walk_in", label: "Walk-in", source: "walk_in" },
  { id: "corporate", label: "Corporate", source: "direct" },
];

const TENDERS = ["Cash", "RMA mBoB QR", "Credit Card", "Bank Wire"] as const;

const fieldClass =
  "hos-input w-full !min-h-11 !rounded-xl !border-[var(--hos-line)] !bg-[var(--hos-cell)] !px-3 !py-2.5 !text-[16px] text-[var(--hos-ink)] outline-none focus:!border-[var(--hos-primary)] md:!min-h-0 md:!py-2 md:!text-[13px]";

/** Prefer a rate-sheet type that still has clean/inspected free inventory. */
function defaultSellableTypeCode(
  rooms: ReturnType<typeof useFrontOfficeStore.getState>["rooms"],
  stays: ReturnType<typeof useFrontOfficeStore.getState>["stays"],
): RoomTypeCode {
  const occupied = new Set(
    stays
      .filter((s) =>
        ["confirmed", "held", "checked_in"].includes(s.status),
      )
      .map((s) => s.roomId)
      .filter(Boolean),
  );
  const options = sellableTypeOptionsFromRooms(rooms);
  for (const t of options) {
    const free = rooms.some(
      (r) =>
        normalizeRoomTypeCode(r.typeCode) === t.code &&
        (r.hkStatus === "clean" || r.hkStatus === "inspected") &&
        !occupied.has(r.id),
    );
    if (free) return t.code;
  }
  return options[0]?.code ?? ROOM_TYPE_OPTIONS[0]?.code ?? "deluxe_twin";
}

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div>
      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
        {label}
      </span>
      <div className="flex items-center rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          onClick={() => onChange(Math.max(min, value - 1))}
          className="hos-btn-tactile flex size-10 items-center justify-center rounded-[10px] text-[15px] font-bold text-[var(--hos-ink)] hover:bg-[rgba(17,17,17,0.05)] md:size-8"
        >
          −
        </button>
        <span className="flex-1 text-center font-mono text-[13px] font-black tabular-nums tracking-tight text-[var(--hos-ink)]">
          {value}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          onClick={() => onChange(Math.min(max, value + 1))}
          className="hos-btn-tactile flex size-10 items-center justify-center rounded-[10px] text-[15px] font-bold text-[var(--hos-ink)] hover:bg-[rgba(17,17,17,0.05)] md:size-8"
        >
          +
        </button>
      </div>
    </div>
  );
}

function FastBookShell({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const isPhone = useIsPhone();
  const reduce = useReducedMotion();

  if (isPhone) {
    return (
      <Drawer.Root open={open} onOpenChange={onOpenChange} handleOnly>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[80] bg-[rgba(9,13,22,0.55)]" />
          <Drawer.Content className="hos-cell fixed inset-x-0 bottom-0 z-[90] flex h-[96dvh] max-h-[96dvh] flex-col overflow-hidden rounded-t-[20px] border border-[var(--hos-line)] shadow-[var(--hos-elevated-shadow)] outline-none [transform:translateZ(0)] [backdrop-filter:none]">
            <Drawer.Handle className="!mx-auto !mt-1.5 !mb-0.5 !h-1.5 !w-11 shrink-0 !rounded-full !bg-[rgba(60,60,67,0.3)]" />
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {children}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-[rgba(9,13,22,0.52)] backdrop-blur-[28px]" />
        <Dialog.Content asChild>
          <motion.div
            className="fixed left-1/2 top-1/2 z-[90] w-[min(880px,96vw)] -translate-x-1/2 -translate-y-1/2 outline-none"
            initial={reduce ? false : { opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
          >
            <div className="hos-surface-glass flex max-h-[90dvh] flex-col overflow-hidden rounded-[24px] border border-[var(--hos-glass-border)] shadow-[var(--hos-shadow-volaro-lg)] [transform:translateZ(0)] [backdrop-filter:blur(var(--hos-blur-l3))]">
              {children}
            </div>
          </motion.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function FastBookModal() {
  const isPhone = useIsPhone();
  const open = useFrontOfficeStore((s) => s.fastBookOpen);
  const prefill = useFrontOfficeStore((s) => s.fastBookPrefill);
  const closeFastBook = useFrontOfficeStore((s) => s.closeFastBook);
  const createBooking = useFrontOfficeStore((s) => s.createBooking);
  const updateStayRate = useFrontOfficeStore((s) => s.updateStayRate);
  const openFastBookConfirm = useFrontOfficeStore((s) => s.openFastBookConfirm);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const stays = useFrontOfficeStore((s) => s.stays);
  const roomHolds = useFrontOfficeStore((s) => s.roomHolds);
  const holdTokens = useRef<Record<string, string>>({});
  const agents = useCommercialStore((s) => s.agents);
  const bookingAgents = useMemo(
    () => properAgentDirectory(agents.filter((a) => a.active)),
    [agents],
  );
  const rateCards = useCommercialStore((s) => s.rateCards);
  const agentLinks = useCommercialStore((s) => s.agentLinks);
  const cells = useCommercialStore((s) => s.cells);
  const propertyMealRates = useCommercialStore((s) => s.propertyMealRates);
  const season = useCommercialStore((s) => s.season);
  const [submitting, setSubmitting] = useState(false);

  const [profile, setProfile] = useState<ProfileId>("agent");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [checkIn, setCheckIn] = useState(businessDate);
  const [checkOut, setCheckOut] = useState(() => addDays(businessDate, 1));
  const [roomsCount, setRoomsCount] = useState(1);
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [extraBeds, setExtraBeds] = useState(0);
  /** Focused slot when editing type from the type grid (multi-room). */
  const [activeLineIdx, setActiveLineIdx] = useState(0);
  const [roomLines, setRoomLines] = useState<
    { key: string; typeCode: RoomTypeCode; roomId: string }[]
  >([{ key: "r0", typeCode: "deluxe_twin", roomId: "" }]);
  const [mealPlan, setMealPlan] = useState<MealPlan>("MAP");
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const [agentQuery, setAgentQuery] = useState("");
  const [agentPanelOpen, setAgentPanelOpen] = useState(false);
  /* Set before setState so a same-tick Esc / outside-dismiss sees the panel as open. */
  const agentPanelOpenRef = useRef(false);
  const agentPickerRef = useRef<AgentComboboxHandle>(null);
  const selectLockRef = useRef(false);
  const lockNativeSelect = () => {
    selectLockRef.current = true;
  };
  const unlockNativeSelect = () => {
    window.setTimeout(() => {
      selectLockRef.current = false;
    }, 250);
  };
  const cardCodeById = useMemo(
    () => Object.fromEntries(rateCards.map((c) => [c.id, c.code])),
    [rateCards],
  );

  const openAgentPanel = (text: string) => {
    agentPanelOpenRef.current = true;
    setAgentQuery(text);
    setAgentPanelOpen(true);
  };
  const closeAgentPanel = () => {
    agentPanelOpenRef.current = false;
    setAgentPanelOpen(false);
  };
  const onAgentAdded = ({ agentId, rateCardId: linked }: FastBookAgentDone) => {
    const all = useCommercialStore.getState().agents;
    const directory = properAgentDirectory(all.filter((a) => a.active));
    const raw = all.find((a) => a.id === agentId);
    const pick =
      directory.find((a) => a.id === agentId) ??
      (raw ? directory.find((a) => agencyDirectoryKey(a.name) === agencyDirectoryKey(raw.name)) : undefined);
    if (!pick) {
      toast.error("Agent saved but not loaded on this desk yet", {
        description: "Close Fast Book and reopen, then pick them from the list",
      });
      closeAgentPanel();
      return;
    }
    setSelectedAgentId(pick.id);
    const publicId = useCommercialStore.getState().rateCards.find((c) => c.code === "PUBLIC")?.id ?? "";
    setRateCardId(linked ?? publicId);
    setUniformRate(false);
    setUniformNightlyNet(0);
    closeAgentPanel();
  };
  const [rateCardId, setRateCardId] = useState(
    () => rateCards.find((c) => c.code === "PUBLIC")?.id ?? "",
  );
  const [voucherNo, setVoucherNo] = useState("");
  const [asHold, setAsHold] = useState(false);
  const [depositAmount, setDepositAmount] = useState(0);
  const [depositTender, setDepositTender] = useState<(typeof TENDERS)[number]>("Cash");
  const [showMore, setShowMore] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  /** Same EP room net on every peer despite type — agents + multi-room parties. */
  const [uniformRate, setUniformRate] = useState(false);
  const [uniformNightlyNet, setUniformNightlyNet] = useState(0);

  const source: BookingSource =
    PROFILES.find((p) => p.id === profile)?.source ?? "walk_in";

  useEffect(() => {
    if (open) return;
    const tokens = Object.values(holdTokens.current);
    holdTokens.current = {};
    for (const token of tokens) void releaseDeskHold(token);
  }, [open]);

  const releaseHoldsForDateChange = () => {
    const tokens = Object.values(holdTokens.current);
    holdTokens.current = {};
    for (const token of tokens) void releaseDeskHold(token);
    setRoomLines((prev) => prev.map((line) => (line.roomId ? { ...line, roomId: "" } : line)));
  };

  useEffect(() => {
    if (!open) return;
    const today = businessDate || ymd(new Date());
    setGuestName(prefill?.guestName ?? "");
    setGuestPhone(prefill?.guestPhone ?? "");
    setGuestEmail(prefill?.guestEmail ?? "");
    setCheckIn(prefill?.checkIn ?? today);
    setCheckOut(prefill?.checkOut ?? addDays(prefill?.checkIn ?? today, 1));
    const fo = useFrontOfficeStore.getState();
    const seedType =
      prefill?.typeCode ??
      defaultSellableTypeCode(fo.rooms, fo.stays);
    setMealPlan(prefill?.mealPlan ?? "MAP");
    setAsHold(Boolean(prefill?.asHold));
    setDepositAmount(prefill?.depositAmount ?? 0);
    setRoomsCount(1);
    setActiveLineIdx(0);
    setRoomLines([
      {
        key: "r0",
        typeCode: seedType,
        roomId: prefill?.roomId ?? "",
      },
    ]);
    setAdults(2);
    setChildren(0);
    setExtraBeds(0);
    setShowMore(false);
    setVoucherNo("");
    const nextProfile = fastBookProfileFor(prefill?.source);
    setProfile(nextProfile);
    setSelectedAgentId("");
    setAgentQuery("");
    setAgentPanelOpen(false);
    agentPanelOpenRef.current = false;
    setRateCardId(
      defaultRateCardIdForProfile(useCommercialStore.getState().rateCards, nextProfile),
    );
    setUniformRate(false);
    setUniformNightlyNet(0);
  }, [open, prefill, businessDate]);

  /* Agent removed from the directory (suspended / property switch) → drop the stale pick. */
  useEffect(() => {
    if (!selectedAgentId) return;
    if (bookingAgents.some((a) => a.id === selectedAgentId)) return;
    setSelectedAgentId("");
  }, [bookingAgents, selectedAgentId]);

  /** Mixed-category parties only — never default-on, never for a single room. */
  const showUniformRate = fastBookAllowsUniformPartyRate(roomLines);

  useEffect(() => {
    if (showUniformRate) return;
    if (!uniformRate && uniformNightlyNet === 0) return;
    setUniformRate(false);
    setUniformNightlyNet(0);
  }, [showUniformRate, uniformRate, uniformNightlyNet]);

  const setRoomsCountSafe = (n: number) => {
    const next = Math.max(1, Math.min(8, n));
    setRoomsCount(next);
    setRoomLines((prev) => {
      if (next === prev.length) return prev;
      if (next < prev.length) return prev.slice(0, next);
      const pad = [...prev];
      const last = pad[pad.length - 1] ?? {
        key: "r0",
        typeCode: (roomLines[0]?.typeCode ?? "deluxe_twin") as RoomTypeCode,
        roomId: "",
      };
      while (pad.length < next) {
        pad.push({
          key: `r${pad.length}-${Date.now()}`,
          typeCode: last.typeCode,
          roomId: "",
        });
      }
      return pad;
    });
    setActiveLineIdx((idx) => Math.min(idx, next - 1));
    setExtraBeds((b) => Math.min(b, next));
  };

  const typeOptions = useMemo(
    () => sellableTypeOptionsFromRooms(rooms),
    [rooms],
  );
  const typeCode = normalizeRoomTypeCode(
    roomLines[activeLineIdx]?.typeCode ?? roomLines[0]?.typeCode ?? "deluxe_twin",
  );
  const typeMeta =
    typeOptions.find((t) => t.code === typeCode) ??
    rateSheetTypeMeta(typeCode);
  const nights = nightsBetween(checkIn, checkOut);
  const activeCards = rateCards.filter((c) => c.active);
  const agentPickupCards = useMemo(
    () =>
      cardsForAgentPickup({
        agentId: selectedAgentId || null,
        agentLinks,
        rateCards,
      }),
    [selectedAgentId, agentLinks, rateCards],
  );

  useEffect(() => {
    if (profile !== "agent" || !selectedAgentId) return;
    if (agentPickupCards.some((c) => c.id === rateCardId)) return;
    const first = agentPickupCards[0]?.id;
    if (first) setRateCardId(first);
  }, [profile, selectedAgentId, agentPickupCards, rateCardId]);

  const pickupCardId = resolveRateCardId({
    agents,
    rateCards,
    agentId: profile === "agent" ? selectedAgentId || null : null,
    explicitCardId: rateCardId || null,
    profile,
  });

  const cardNightly = useMemo(() => {
    if (!pickupCardId) return typeMeta.nightlyNet;
    return quoteFromCard({
      cells,
      rateCardId: pickupCardId,
      typeCode,
      season,
      mealPlan,
      adults,
      fallbackNet: typeMeta.nightlyNet,
    });
  }, [pickupCardId, cells, season, mealPlan, typeCode, adults, typeMeta.nightlyNet]);

  /*
   * Preview = exactly what check-in posts: EP room band per room + meals for the
   * real adults/children (card meal costs, else hotel per-guest rate) + extra bed.
   */
  /* Per room line: a custom CP/MAP/AP card row for that room type replaces EP + meal costs. */
  const mealAllRoomsPerNight = useMemo(
    () =>
      roomLines.slice(0, roomsCount).reduce(
        (sum, line) =>
          sum +
          stayMealNightNet({
            plan: mealPlan,
            adults,
            children,
            rateCardId: pickupCardId || null,
            typeCode: line.typeCode,
          }),
        0,
      ),
    [mealPlan, adults, children, pickupCardId, rateCards, agents, propertyMealRates, roomLines, roomsCount, cells, season],
  );
  const extraBedCount = Math.min(extraBeds, roomsCount);
  const extraBedCharge = roomLines.slice(0, extraBedCount).reduce((sum, line) => {
    const bedNet = stayExtraBedNightNet({
      rateCardId: pickupCardId || null,
      agentId: profile === "agent" ? selectedAgentId || null : null,
      typeCode: line.typeCode,
    });
    return sum + bedNet * nights;
  }, 0);
  const extraBedLabelNet = stayExtraBedNightNet({
    rateCardId: pickupCardId || null,
    agentId: profile === "agent" ? selectedAgentId || null : null,
    typeCode: roomLines[0]?.typeCode ?? typeCode,
  });

  const quote = useMemo(() => {
    let baseRoomNet = 0;
    if (uniformRate && showUniformRate) {
      baseRoomNet = Math.max(0, uniformNightlyNet) * nights * roomsCount;
    } else {
      for (const line of roomLines) {
        const meta =
          typeOptions.find((t) => t.code === normalizeRoomTypeCode(line.typeCode)) ??
          rateSheetTypeMeta(line.typeCode);
        const fallback = meta?.nightlyNet ?? typeMeta.nightlyNet;
        const roomNet = pickupCardId
          ? quoteFromCard({
              cells,
              rateCardId: pickupCardId,
              typeCode: line.typeCode,
              season,
              mealPlan: "EP",
              adults,
              fallbackNet: fallback,
            })
          : fallback;
        baseRoomNet += quoteRoomNight({
          roomNet,
          plan: "EP",
          adults,
          propertyRates: propertyMealRates,
        }).room * nights;
      }
    }
    const mealNet = mealAllRoomsPerNight * nights;
    const totalNet = baseRoomNet + mealNet + extraBedCharge;
    const tax = taxBreakdown(totalNet);
    return {
      nights,
      roomsCount,
      baseNet: baseRoomNet,
      mealNet,
      totalNet,
      sc: tax.scAmount,
      bst: tax.bstAmount,
      totalDue: tax.totalAmount,
    };
  }, [
    uniformRate,
    showUniformRate,
    uniformNightlyNet,
    roomLines,
    pickupCardId,
    cells,
    season,
    adults,
    nights,
    roomsCount,
    mealAllRoomsPerNight,
    extraBedCharge,
    propertyMealRates,
    typeMeta.nightlyNet,
  ]);

  /* Seed uniform Nu from active card EP when turning the toggle on. */
  useEffect(() => {
    if (!uniformRate || !showUniformRate) return;
    if (uniformNightlyNet > 0) return;
    const ep = pickupCardId
      ? quoteFromCard({
          cells,
          rateCardId: pickupCardId,
          typeCode,
          season,
          mealPlan: "EP",
          adults,
          fallbackNet: typeMeta.nightlyNet,
        })
      : typeMeta.nightlyNet;
    setUniformNightlyNet(ep);
  }, [
    uniformRate,
    showUniformRate,
    uniformNightlyNet,
    pickupCardId,
    cells,
    typeCode,
    season,
    adults,
    typeMeta.nightlyNet,
  ]);

  const claimedRoomIds = useMemo(
    () => new Set(roomLines.map((l) => l.roomId).filter(Boolean)),
    [roomLines],
  );

  const candidatesForType = (code: RoomTypeCode, keepRoomId?: string) => {
    const want = normalizeRoomTypeCode(code);
    const probe = {
      id: "__fast-book__",
      checkIn,
      checkOut,
    } as Stay;
    const free = rooms.filter(
      (r) =>
        normalizeRoomTypeCode(r.typeCode) === want &&
        (r.id === keepRoomId || roomOpenForStay(stays, r, probe)) &&
        (keepRoomId ? r.id === keepRoomId || !claimedRoomIds.has(r.id) : !claimedRoomIds.has(r.id)),
    );
    const anchors = rooms.filter((r) => claimedRoomIds.has(r.id) && r.id !== keepRoomId);
    if (roomsCount > 1 && anchors.length > 0) {
      const ranked = rankNearbyRooms(free, anchors, free.length);
      const order = new Map(ranked.map((row, i) => [row.room.id, i]));
      return [...free].sort(
        (a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999) || a.number.localeCompare(b.number),
      );
    }
    return free.sort((a, b) => {
      const rank = (h: string) =>
        h === "inspected" ? 0 : h === "clean" ? 1 : h === "dirty" ? 2 : 3;
      return rank(a.hkStatus) - rank(b.hkStatus) || a.number.localeCompare(b.number);
    });
  };

  const selectedPartyRooms = rooms.filter((r) => claimedRoomIds.has(r.id));
  const nearbyPrediction =
    roomsCount > 1 && selectedPartyRooms.length === 0
      ? predictNearbyPartySet(
          roomLines.map((line) => ({
            candidates: candidatesForType(line.typeCode),
          })),
        )
      : null;

  const applyHeldRoom = async (idx: number, roomId: string) => {
    const line = roomLines[idx];
    if (!line) return false;
    const lineKey = line.key;
    if (!roomId) {
      await releaseDeskHold(holdTokens.current[lineKey]);
      delete holdTokens.current[lineKey];
      setRoomLines((prev) => prev.map((l, i) => (i === idx ? { ...l, roomId: "" } : l)));
      return true;
    }
    const held = await holdDeskRoom({
      deskRoomId: roomId,
      checkIn,
      checkOut,
      previousToken: holdTokens.current[lineKey],
    });
    if (!held.ok) {
      const room = rooms.find((r) => r.id === roomId);
      toast.error(`Room ${room?.number ?? ""} was just taken`, {
        description: held.error,
      });
      return false;
    }
    holdTokens.current[lineKey] = held.holdToken;
    setRoomLines((prev) => prev.map((l, i) => (i === idx ? { ...l, roomId } : l)));
    return true;
  };

  const mixSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const line of roomLines) {
      counts.set(line.typeCode, (counts.get(line.typeCode) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([code, n]) => (n > 1 ? `${n}×${code}` : code))
      .join(" · ");
  }, [roomLines]);

  const submit = () => {
    if (submitting || agentPanelOpenRef.current) return;
    if (profile === "agent" && !bookingAgents.some((a) => a.id === selectedAgentId)) {
      toast.error("Select or add a tour operator");
      agentPickerRef.current?.focus();
      return;
    }
    if (!guestName.trim()) {
      toast.error("Lead guest name is required");
      return;
    }
    if (nights < 1) {
      toast.error("Check-out date must be after check-in date");
      return;
    }
    if (uniformRate && showUniformRate && uniformNightlyNet < 100) {
      toast.error("Set party EP room net", {
        description: "Uniform rate is on — enter nightly EP Nu before booking",
      });
      return;
    }
    if (!uniformRate && quote.totalDue < 1) {
      toast.error("Quote is empty", {
        description: "Pick a rate card / room type with a sellable nightly net",
      });
      return;
    }

    setSubmitting(true);
    void (async () => {
      try {
        const agent = bookingAgents.find((a) => a.id === selectedAgentId);
        if (profile === "agent" && !agent) {
          toast.error("Select or add a tour operator");
          agentPickerRef.current?.focus();
          return;
        }
        const created = await createBooking({
          guestName,
          guestPhone,
          guestEmail,
          typeCode: roomLines[0]?.typeCode ?? typeCode,
          checkIn,
          checkOut,
          mealPlan,
          source,
          asHold,
          depositAmount: depositAmount > 0 ? depositAmount : undefined,
          roomId: roomLines[0]?.roomId || null,
          agencyName: profile === "agent" ? agent?.name ?? null : null,
          agentId: profile === "agent" ? agent?.id ?? null : null,
          groupName:
            profile === "agent"
              ? guestName.trim() || undefined
              : profile === "corporate"
                ? "Corporate"
                : undefined,
          roomsCount: roomLines.length,
          roomLines: roomLines.map((l) => ({
            typeCode: l.typeCode,
            roomId: l.roomId || null,
          })),
          uniformNightlyNet:
            uniformRate && showUniformRate ? Math.max(0, uniformNightlyNet) : null,
          adults,
          children,
          extraBeds: Math.min(extraBeds, roomLines.length),
        });
        if (!created.ok) {
          toast.error(created.error);
          return;
        }
        if (created.assignWarning) {
          toast.error(created.assignWarning, {
            description: "Booking saved — assign the room in StayHub",
          });
        }
        const stay = created.stay;
        const party = created.stays;

        /*
         * FO folio = room nightlyNet + stayMealNet (card meal costs × real pax).
         * Uniform: stamp same EP net on every peer. Else: card EP band per type.
         */
        const useUniform = uniformRate && showUniformRate;
        if (useUniform || pickupCardId) {
          for (const peer of party) {
            const meta =
              typeOptions.find((t) => t.code === normalizeRoomTypeCode(peer.typeCode)) ??
              rateSheetTypeMeta(peer.typeCode);
            const roomNet = useUniform
              ? Math.max(0, uniformNightlyNet)
              : quoteFromCard({
                  cells,
                  rateCardId: pickupCardId!,
                  typeCode: peer.typeCode,
                  season,
                  mealPlan: "EP",
                  adults,
                  fallbackNet: meta?.nightlyNet ?? typeMeta.nightlyNet,
                });
            const rateRes = await updateStayRate(peer.id, {
              nightlyNet: roomNet,
              mealPlan,
            });
            if (!rateRes.ok) {
              console.error("[fast-book] updateStayRate failed", rateRes.error);
              toast.error(rateRes.error, {
                description: "Booking created but card rate was not applied",
              });
              /* Still open confirmation — do not abort the booking on rate patch failure. */
            }
          }
        }

        toast.success(
          `${stay.confirmationNo} · ${asHold ? "Hold reserved" : "Booking confirmed"}`,
          {
            description:
              party.length > 1
                ? `${guestName} · ${party.length} rooms (${mixSummary})${
                    useUniform ? ` · uniform ${formatNu(uniformNightlyNet)}/n` : ""
                  } · ${occupancyCodeFromAdults(adults) ?? ""} · ${nights}N · ${mealPlan} · ${formatNu(quote.totalDue)}`
                : `${guestName} · 1 rm · ${typeCode}${
                    useUniform ? ` · uniform ${formatNu(uniformNightlyNet)}/n` : ""
                  } · ${occupancyCodeFromAdults(adults) ?? ""} · ${nights}N · ${mealPlan} · ${formatNu(quote.totalDue)} · Stay open`,
          },
        );

        /* createBooking already closed Fast Book. Delay confirmation past Radix/Vaul
         * exit (~200ms). Do NOT auto-open StayHub — agent gets proforma, same-day
         * walk-in can check in, future stays stay reserved. */
        const stayId = stay.id;
        window.setTimeout(() => {
          const card = useCommercialStore
            .getState()
            .rateCards.find((c) => c.id === pickupCardId);
          openFastBookConfirm(
            stayId,
            card ? `${card.code} · ${card.name}` : null,
          );
        }, 320);
      } catch (err) {
        console.error("[fast-book] submit failed", err);
        toast.error(err instanceof Error ? err.message : "Could not create booking");
      } finally {
        setSubmitting(false);
      }
    })();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- submit closes over latest form state
  }, [open, guestName, nights, profile, checkIn, checkOut, roomLines, mealPlan]);

  const TitleTag = isPhone ? Drawer.Title : Dialog.Title;
  const DescTag = isPhone ? Drawer.Description : Dialog.Description;
  const CloseTag = isPhone ? Drawer.Close : Dialog.Close;

  const rateCode = rateCardById(rateCards, pickupCardId)?.code ?? "—";

  return (
    <FastBookShell
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        if (agentPanelOpenRef.current || selectLockRef.current) {
          if (agentPanelOpenRef.current) closeAgentPanel();
          return;
        }
        closeFastBook();
      }}
    >
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {agentPanelOpen ? (
          <FastBookAgentPanel initialName={agentQuery} onClose={closeAgentPanel} onDone={onAgentAdded} />
        ) : null}
        <div className="hos-module-chrome relative z-20 shrink-0 rounded-none border-x-0 border-t-0 px-3.5 pb-2.5 pt-1.5 md:px-5 md:py-3">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[rgba(17,17,17,0.04)] via-transparent to-[color-mix(in_srgb,var(--hos-primary)_6%,transparent)]" />
          <div className="relative flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="hidden size-8 shrink-0 items-center justify-center rounded-xl bg-[#111] text-white shadow-[0_8px_18px_-10px_#111] sm:flex md:size-9">
                <Zap className="size-3.5" strokeWidth={2.25} />
              </span>
              <div className="min-w-0">
                <TitleTag className="m-0 truncate text-[1.05rem] font-extrabold tracking-tight text-[var(--hos-ink)] md:text-[1.15rem]">
                  Fast Book
                </TitleTag>
                <DescTag className="m-0 mt-0.5 font-mono text-[10px] tabular-nums text-[var(--hos-ink-3)] md:text-[11px]">
                  {checkIn.slice(5)} → {checkOut.slice(5)} · {nights}N ·{" "}
                  <span className="font-semibold text-[var(--hos-ink)]">
                    {formatNu(quote.totalDue)}
                  </span>
                </DescTag>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <kbd className="hos-keycap hidden md:inline">⌘↵</kbd>
              <CloseTag asChild>
                <button
                  type="button"
                  className="hos-btn-tactile flex size-11 items-center justify-center rounded-xl text-sm font-bold text-[var(--hos-ink-3)] hover:bg-[rgba(17,17,17,0.06)] hover:text-[var(--hos-ink)] md:size-9"
                  aria-label="Close"
                >
                  ✕
                </button>
              </CloseTag>
            </div>
          </div>

          <div className="relative mt-2 flex flex-wrap items-center gap-2 md:mt-2.5">
            <div className="hos-mobile-segment-rail !mx-0 flex flex-nowrap !gap-1 !overflow-visible !px-0">
              {PROFILES.map((p) => {
                const active = profile === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-active={active ? "true" : undefined}
                    onClick={() => {
                      setProfile(p.id);
                      setUniformRate(false);
                      setUniformNightlyNet(0);
                      if (p.id !== "agent") {
                        setRateCardId(defaultRateCardIdForProfile(rateCards, p.id));
                      }
                    }}
                    className="hos-mobile-segment !min-h-10 !rounded-full !px-3.5 !text-[13px] md:!min-h-9 md:!text-[12px]"
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            {profile === "agent" ? (
              <div className="order-last grid w-full min-w-0 basis-full grid-cols-1 gap-2 sm:order-none sm:max-w-xl sm:flex-1 sm:basis-auto sm:grid-cols-[minmax(0,1.15fr)_minmax(8.75rem,0.85fr)]">
                <AgentCombobox
                  ref={agentPickerRef}
                  agents={bookingAgents}
                  value={selectedAgentId}
                  cardCodeById={cardCodeById}
                  invalid={!selectedAgentId}
                  onPick={(ag) => {
                    setSelectedAgentId(ag?.id ?? "");
                    if (ag) {
                      const nextCards = cardsForAgentPickup({
                        agentId: ag.id,
                        agentLinks,
                        rateCards,
                      });
                      setRateCardId(nextCards[0]?.id ?? ag.rateCardId);
                      setUniformRate(false);
                      setUniformNightlyNet(0);
                    } else {
                      setRateCardId("");
                    }
                  }}
                  onAddNew={openAgentPanel}
                  className="!min-h-11 rounded-full border px-3.5 text-[16px] font-semibold text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)] sm:!min-h-9 sm:text-[12px]"
                />
                <select
                  aria-label="Rate card"
                  data-testid="fast-book-rate-card"
                  disabled={!selectedAgentId}
                  value={
                    agentPickupCards.some((c) => c.id === pickupCardId)
                      ? pickupCardId
                      : (agentPickupCards[0]?.id ?? "")
                  }
                  onPointerDown={lockNativeSelect}
                  onFocus={lockNativeSelect}
                  onBlur={unlockNativeSelect}
                  onChange={(e) => setRateCardId(e.target.value)}
                  className="!min-h-11 w-full rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3.5 text-[16px] font-semibold text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)] disabled:opacity-50 sm:!min-h-9 sm:text-[12px]"
                >
                  {!selectedAgentId ? <option value="">Rate card</option> : null}
                  {agentPickupCards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <Badge
              tone={asHold ? "danger" : "success"}
              className="ml-auto border border-[var(--hos-line)]"
            >
              {asHold ? "HOLD" : "CONFIRMED"}
            </Badge>
          </div>
        </div>

        <div
          className="hos-scrollbar-slim grid min-h-0 flex-1 touch-pan-y grid-cols-1 content-start gap-2.5 overflow-y-auto overscroll-contain scroll-py-4 p-3 text-xs [-webkit-overflow-scrolling:touch] md:grid-cols-2 md:gap-3 md:p-5"
          onFocusCapture={(e) => {
            if (!isPhone) return;
            const el = e.target as HTMLElement;
            if (!/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
            window.setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 280);
          }}
        >
          <div className="flex flex-col gap-2.5">
            <div className="hos-luxury-card space-y-2.5 p-3">
              <h3 className="m-0 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-[var(--hos-primary)]">
                Guest
              </h3>
              <label className="grid gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                  Lead name <span className="text-[var(--hos-ruby)]">*</span>
                </span>
                <input
                  autoFocus={!isPhone}
                  data-testid="fast-book-guest-name"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Guest full name"
                  autoComplete="name"
                  autoCapitalize="words"
                  enterKeyHint="next"
                  className={fieldClass}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submit();
                  }}
                />
              </label>
              <label className="grid gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                  Phone
                </span>
                <input
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  placeholder="+975-17…"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  className={fieldClass}
                />
              </label>
            </div>

            <div className="hos-luxury-card space-y-3 p-3.5">
              <h3 className="m-0 text-[10px] font-black uppercase tracking-[0.16em] text-[var(--hos-primary)]">
                Stay
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                    Check-in
                  </span>
                  <input
                    type="date"
                    value={checkIn}
                    onChange={(e) => {
                      releaseHoldsForDateChange();
                      setCheckIn(e.target.value);
                      if (e.target.value >= checkOut) {
                        setCheckOut(addDays(e.target.value, 1));
                      }
                    }}
                    className={`${fieldClass} !font-mono !tabular-nums`}
                  />
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                    Check-out
                  </span>
                  <input
                    type="date"
                    value={checkOut}
                    onChange={(e) => {
                      releaseHoldsForDateChange();
                      setCheckOut(e.target.value);
                    }}
                    className={`${fieldClass} !font-mono !tabular-nums`}
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--hos-line)] pt-3 min-[360px]:grid-cols-3">
                <Stepper
                  label="Rooms"
                  value={roomsCount}
                  min={1}
                  max={8}
                  onChange={setRoomsCountSafe}
                />
                <div className="grid gap-1">
                  <Stepper
                    label="Adults"
                    value={adults}
                    min={1}
                    max={16}
                    onChange={setAdults}
                  />
                  <p
                    className="m-0 text-center font-mono text-[11px] font-bold tracking-wide text-[var(--hos-ink)]"
                    data-testid="fast-book-occupancy"
                  >
                    {occupancyCodeFromAdults(adults)}
                  </p>
                </div>
                <Stepper
                  label="Children"
                  value={children}
                  min={0}
                  max={8}
                  onChange={setChildren}
                />
              </div>
              <p className="rounded-xl border border-[color-mix(in_srgb,var(--hos-teal)_35%,transparent)] bg-[color-mix(in_srgb,var(--hos-teal)_10%,transparent)] px-3 py-2 text-[11px] font-semibold text-[var(--hos-teal)]">
                Bhutanese child policy · 0–5 free · 6–11 50% meal
              </p>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5" data-testid="fast-book-extra-beds">
                <Stepper
                  label={roomsCount > 1 ? `Extra beds (max ${roomsCount})` : "Extra bed"}
                  value={Math.min(extraBeds, roomsCount)}
                  min={0}
                  max={roomsCount}
                  onChange={setExtraBeds}
                />
                <span className="pb-2.5 font-mono text-[11px] tabular-nums text-[var(--hos-ink-3)]">
                  +{formatNu(extraBedLabelNet)}/n each
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div className="hos-luxury-card space-y-3 p-3.5">
              <h3 className="m-0 text-[10px] font-black uppercase tracking-[0.16em] text-[var(--hos-primary)]">
                Room & meal
              </h3>
              {roomsCount > 1 ? (
                <p className="m-0 rounded-xl border border-[color-mix(in_srgb,var(--hos-primary)_28%,transparent)] bg-[color-mix(in_srgb,var(--hos-primary)_8%,transparent)] px-2.5 py-1.5 text-[11px] text-[var(--hos-ink-2)]">
                  Mixed types OK — tap a room row below, then a type card to set that
                  slot. Assign lists only units of that type.
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                {typeOptions.map((t) => {
                  const isSel = typeCode === t.code;
                  const inMix = roomLines.some(
                    (l) => normalizeRoomTypeCode(l.typeCode) === t.code,
                  );
                  const availableCount = rooms.filter(
                    (r) =>
                      normalizeRoomTypeCode(r.typeCode) === t.code &&
                      roomOpenForStay(stays, r, {
                        id: "__fast-book__",
                        checkIn,
                        checkOut,
                      } as Stay),
                  ).length;
                  const nightRate = isSel ? cardNightly : t.nightlyNet;
                  return (
                    <motion.button
                      key={t.code}
                      type="button"
                      whileTap={{ scale: 0.985 }}
                      onClick={() => {
                        setRoomLines((prev) =>
                          prev.map((line, i) =>
                            i === activeLineIdx
                              ? { ...line, typeCode: t.code, roomId: "" }
                              : line,
                          ),
                        );
                      }}
                      className={`hos-btn-tactile relative flex flex-col overflow-hidden rounded-2xl border p-2.5 text-left transition-shadow ${
                        isSel
                          ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_10%,transparent)] shadow-[0_0_0_1px_color-mix(in_srgb,var(--hos-primary)_25%,transparent),0_8px_20px_-12px_color-mix(in_srgb,var(--hos-primary)_45%,transparent)]"
                          : inMix
                            ? "border-[color-mix(in_srgb,var(--hos-primary)_40%,var(--hos-line))] bg-[var(--hos-cell)]"
                            : "border-[var(--hos-line)] bg-[var(--hos-cell)] hover:border-[color-mix(in_srgb,var(--hos-primary)_35%,transparent)]"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span
                          className={`truncate text-[12px] font-bold tracking-tight ${
                            isSel ? "text-[var(--hos-primary)]" : "text-[var(--hos-ink)]"
                          }`}
                        >
                          {t.name}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                            availableCount === 0
                              ? "bg-[rgba(239,68,68,0.12)] text-[var(--hos-ruby)]"
                              : "bg-[rgba(16,185,129,0.14)] text-[var(--hos-emerald)]"
                          }`}
                        >
                          {availableCount}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--hos-ink-3)]">
                        <span className="font-mono font-semibold">{t.code}</span>
                        <span className="font-mono font-bold tabular-nums text-[var(--hos-ink)]">
                          {formatNu(nightRate)}
                          <span className="font-medium text-[var(--hos-ink-3)]">/n</span>
                        </span>
                      </div>
                    </motion.button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
                  Room assignment · by type
                </span>
                {roomsCount > 1 && nearbyPrediction ? (
                  <div
                    className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-2"
                    data-testid="fast-book-nearby-set"
                  >
                    <p className="m-0 text-[11px] font-semibold text-[var(--hos-ink)]">
                      Suggested together · {nearbyPrediction.map((r) => r.number).join(" · ")}
                    </p>
                    <p className="m-0 mt-0.5 text-[10px] text-[var(--hos-ink-3)]">
                      Nearby rooms for this party. Tap to hold them.
                    </p>
                    <button
                      type="button"
                      className="hos-btn-tactile mt-1.5 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-bg)] px-2 py-1 text-[11px] font-semibold text-[var(--hos-ink)]"
                      onClick={() => {
                        void (async () => {
                          for (let i = 0; i < nearbyPrediction.length; i += 1) {
                            const room = nearbyPrediction[i];
                            if (!room) continue;
                            const ok = await applyHeldRoom(i, room.id);
                            if (!ok) return;
                          }
                        })();
                      }}
                    >
                      Use nearby rooms
                    </button>
                  </div>
                ) : null}
                {roomLines.map((line, idx) => {
                  const candidates = candidatesForType(line.typeCode, line.roomId || undefined);
                  const meta =
          typeOptions.find((t) => t.code === normalizeRoomTypeCode(line.typeCode)) ??
          rateSheetTypeMeta(line.typeCode);
                  const isActive = idx === activeLineIdx;
                  return (
                    <div
                      key={line.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => setActiveLineIdx(idx)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setActiveLineIdx(idx);
                        }
                      }}
                      className={`grid gap-1.5 rounded-xl border p-2.5 ${
                        isActive
                          ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_6%,transparent)]"
                          : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[var(--hos-ink)]">
                          Room {idx + 1}
                          {roomsCount > 1 ? (
                            <span className="ml-1 font-mono text-[10px] text-[var(--hos-ink-3)]">
                              · {line.typeCode}
                            </span>
                          ) : null}
                        </span>
                        {roomsCount > 1 ? (
                          <select
                            value={line.typeCode}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const code = e.target.value as RoomTypeCode;
                              setActiveLineIdx(idx);
                              setRoomLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, typeCode: code, roomId: "" }
                                    : l,
                                ),
                              );
                            }}
                            className="hos-input !min-h-10 !rounded-lg !px-2 !py-1 !text-[16px] md:!min-h-8 md:!text-[11px]"
                            aria-label={`Type for room ${idx + 1}`}
                          >
                            {typeOptions.map((t) => (
                              <option key={t.code} value={t.code}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-mono text-[10px] text-[var(--hos-ink-3)]">
                            {meta?.name ?? line.typeCode}
                          </span>
                        )}
                      </div>
                      <select
                        data-testid={idx === 0 ? "fast-book-room" : undefined}
                        value={line.roomId}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const id = e.target.value;
                          setActiveLineIdx(idx);
                          void applyHeldRoom(idx, id);
                        }}
                        className={fieldClass}
                      >
                        <option value="">
                          Unassigned · needs {line.typeCode}
                          {candidates.length === 0 ? " (none free)" : ""}
                        </option>
                        {candidates.map((r) => (
                          <option key={r.id} value={r.id}>
                            Rm {r.number} · {r.typeName} · {r.hkStatus}
                          </option>
                        ))}
                      </select>
                      {roomsCount > 1 && !line.roomId && selectedPartyRooms.length > 0 ? (
                        <div className="flex flex-wrap gap-1" data-testid={`fast-book-nearby-${idx}`}>
                          {rankNearbyRooms(candidates, selectedPartyRooms, 3).map((hint) => (
                            <button
                              key={hint.room.id}
                              type="button"
                              className="rounded-full border border-[var(--hos-line)] bg-[var(--hos-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--hos-ink)]"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveLineIdx(idx);
                                void applyHeldRoom(idx, hint.room.id);
                              }}
                            >
                              Rm {hint.room.number} · {hint.reason}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div>
                <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
                  Meal plan
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {MEALS.map((m) => {
                    const isSel = mealPlan === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMealPlan(m.id)}
                        className={`hos-btn-tactile min-h-12 rounded-xl px-1 py-1.5 text-center md:min-h-0 md:py-2 ${
                          isSel
                            ? "hos-btn-ink shadow-[0_8px_18px_-10px_#111]"
                            : "border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
                        }`}
                      >
                        <div className="text-[12px] font-bold">{m.label}</div>
                        <div
                          className={`text-[9px] ${isSel ? "text-white/70" : "opacity-80"}`}
                        >
                          {m.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {showUniformRate ? (
                <div
                  className={`space-y-2 rounded-2xl border p-3 ${
                    profile === "agent"
                      ? "border-[rgba(245,158,11,0.45)] bg-[rgba(245,158,11,0.08)]"
                      : "border-[color-mix(in_srgb,var(--hos-primary)_30%,transparent)] bg-[color-mix(in_srgb,var(--hos-primary)_6%,transparent)]"
                  }`}
                >
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={uniformRate}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setUniformRate(on);
                        if (!on) setUniformNightlyNet(0);
                      }}
                      className="mt-0.5 size-4 rounded border-[var(--hos-line)]"
                      data-testid="fast-book-uniform-rate"
                    />
                    <span className="min-w-0">
                      <span className="block text-[12px] font-bold text-[var(--hos-ink)]">
                        Uniform party rate · all rooms
                      </span>
                      <span className="block text-[10px] text-[var(--hos-ink-3)]">
                        {profile === "agent"
                          ? "Agent contract: same EP room net despite EXE / DLX / VAL. Meals still from meal plan."
                          : "Same EP room net on every room despite category. Meals still from meal plan."}
                      </span>
                    </span>
                  </label>
                  {uniformRate ? (
                    <label className="grid gap-1.5">
                      <span className="text-[11px] font-semibold text-[var(--hos-ink)]">
                        Party room net (EP) · Nu / night
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={50}
                        value={uniformNightlyNet || ""}
                        onChange={(e) =>
                          setUniformNightlyNet(Math.max(0, Number(e.target.value) || 0))
                        }
                        className={`${fieldClass} !font-mono !tabular-nums`}
                        data-testid="fast-book-uniform-net"
                        placeholder="e.g. 4500"
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}

              {profile === "agent" ? (
                <div className="space-y-2 rounded-2xl border border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.06)] p-3">
                  <input
                    placeholder="Voucher / MoU ref"
                    value={voucherNo}
                    onChange={(e) => setVoucherNo(e.target.value)}
                    className={fieldClass}
                  />
                </div>
              ) : null}

              {profile !== "agent" ? (
              <label className="grid gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                  Rate card
                </span>
                <select
                  value={pickupCardId}
                  onChange={(e) => setRateCardId(e.target.value)}
                  className={fieldClass}
                  data-testid="fast-book-rate-card"
                >
                  {activeCards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <p className="m-0 flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--hos-ink-3)]">
                <Sparkles className="size-3 text-[var(--hos-brass)]" strokeWidth={2} />
                Card {rateCode} · {formatNu(cardNightly)}/n net
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              data-testid="fast-book-more"
              className="text-left text-[12px] font-bold text-[var(--hos-primary)]"
            >
              {showMore ? "Hide extras" : "More — deposit, hold, email"}
            </button>

            {showMore ? (
              <div className="hos-luxury-card space-y-2.5 p-3.5">
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                    Email
                  </span>
                  <input
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="guest@domain.com"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    className={fieldClass}
                  />
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="grid gap-1.5">
                    <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                      Deposit Nu
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={depositAmount || ""}
                      onChange={(e) => setDepositAmount(Number(e.target.value) || 0)}
                      className={`${fieldClass} !font-mono !tabular-nums`}
                    />
                  </label>
                  <label className="grid gap-1.5">
                    <span className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
                      Tender
                    </span>
                    <select
                      value={depositTender}
                      onChange={(e) =>
                        setDepositTender(e.target.value as (typeof TENDERS)[number])
                      }
                      className={fieldClass}
                    >
                      {TENDERS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2.5 text-[12px] font-semibold text-[var(--hos-ink)]">
                  <input
                    type="checkbox"
                    checked={asHold}
                    onChange={(e) => setAsHold(e.target.checked)}
                    className="size-4 rounded"
                  />
                  Tentative hold
                  <span className="ml-auto text-[10px] font-medium text-[var(--hos-ink-3)]">
                    releases 18:00
                  </span>
                </label>
              </div>
            ) : null}
          </div>
        </div>

        {/* Docked quote + actions — never sticky-over-scroll (was clipping the live quote). */}
        <div className="shrink-0 border-t border-[var(--hos-line)] bg-[var(--hos-surface)]">
          <div className="border-b border-[var(--hos-line)] px-3.5 py-1.5 md:px-5 md:py-2.5">
            <button
              type="button"
              onClick={() => setQuoteOpen((v) => !v)}
              aria-expanded={quoteOpen}
              className="flex w-full items-center justify-between gap-2 text-left md:pointer-events-none"
              data-testid="fast-book-quote-toggle"
            >
              <div className="min-w-0">
                <strong className="flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.14em] text-[var(--hos-primary)]">
                  <Sparkles className="size-2.5" strokeWidth={2} />
                  Live GST quote
                </strong>
                <p className="m-0 truncate text-[10px] text-[var(--hos-ink-3)]">
                  {roomsCount} rm × {nights}N · {mixSummary || typeMeta.name} ·{" "}
                  {mealPlan}
                  {uniformRate && showUniformRate
                    ? ` · uniform ${formatNu(uniformNightlyNet)}/n EP`
                    : ""}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-mono text-[1.2rem] font-black tabular-nums leading-none tracking-tight text-[var(--hos-ink)] md:text-[1.35rem]">
                  {formatNu(quote.totalDue)}
                </div>
                <div className="mt-0.5 flex items-center justify-end gap-1 text-[9px] font-bold text-[var(--hos-emerald)]">
                  All-in tax inclusive
                  <ChevronDown
                    className={`size-3 text-[var(--hos-ink-3)] transition-transform duration-200 motion-reduce:transition-none md:hidden ${
                      quoteOpen ? "rotate-180" : ""
                    }`}
                    strokeWidth={2.25}
                    aria-hidden
                  />
                </div>
              </div>
            </button>
            <div className={`mt-2 grid-cols-2 gap-1.5 md:grid md:grid-cols-4 ${quoteOpen ? "grid" : "hidden"}`}>
              {(
                [
                  { label: "Room net", value: quote.baseNet },
                  { label: "Meals + extra bed", value: quote.totalNet - quote.baseNet },
                  { label: "10% SC", value: quote.sc },
                  { label: "GST (5%)", value: quote.bst },
                ] as const
              ).map((row) => (
                <div
                  key={row.label}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5"
                >
                  <span className="block text-[9px] font-medium text-[var(--hos-ink-3)]">
                    {row.label}
                  </span>
                  <strong className="font-mono text-[11px] tabular-nums text-[var(--hos-ink)]">
                    {formatNu(row.value)}
                  </strong>
                </div>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 bg-[var(--hos-cell)] px-3.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:px-5 md:py-2.5 md:pb-2.5">
            <CloseTag asChild>
              <Button variant="ghost" size="sm" className="!hidden !rounded-xl sm:!inline-flex sm:!min-h-11 md:!min-h-9">
                Cancel
              </Button>
            </CloseTag>
            <Button
              size="sm"
              magnetic
              data-testid="fast-book-submit"
              disabled={submitting || !guestName.trim() || nights < 1}
              onClick={submit}
              className="hos-btn-ink hos-btn-spring !min-h-12 flex-1 gap-1.5 !rounded-xl px-4 text-[15px] font-bold md:!min-h-9 md:flex-none md:text-[13px]"
            >
              <Zap className="size-3.5" strokeWidth={2.25} />
              {submitting
                ? "Creating…"
                : isPhone && !guestName.trim()
                  ? "Enter guest name"
                  : asHold
                  ? "Create hold"
                  : isPhone
                    ? "Confirm Booking"
                    : "Create booking"}
            </Button>
          </div>
        </div>
      </div>
    </FastBookShell>
  );
}
