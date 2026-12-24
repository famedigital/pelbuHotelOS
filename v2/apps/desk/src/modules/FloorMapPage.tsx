import {
  Compass,
  ExternalLink,
  Eye,
  Layers,
  MapPin,
  Navigation,
  RotateCcw,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { lazy, Suspense, useMemo, useState } from "react";
import {
  Badge,
  Button,
  GlassPanel,
  ModuleFrame,
  SpotlightCard,
  StatusLegend,
} from "@hos-v2/ui";
import {
  useFrontOfficeStore,
  type HkStatus,
  type Room,
  type Stay,
} from "../lib/front-office-store";
import { useOpsStore } from "../lib/ops-store";
import {
  compassLabel,
  findNearbyRoomClusters,
  resolveRoomSpatial,
  useSpatialStore,
  viewTypeColor,
  viewTypeLabel,
  type NoiseZone,
  type RoomSpatialMeta,
  type ViewType,
} from "../lib/spatial-store";
import type {
  ColorMode,
  SpatialRoomRenderItem,
  StaySignal,
} from "./spatial/Property3DViewport";
import { PropertyPlaceSearch } from "./spatial/PropertyPlaceSearch";
import { useSettingsStore } from "../lib/settings-store";

const Property3DViewport = lazy(() =>
  import("./spatial/Property3DViewport").then((m) => ({
    default: m.Property3DViewport,
  })),
);

const Panorama360Modal = lazy(() =>
  import("./spatial/Panorama360Modal").then((m) => ({
    default: m.Panorama360Modal,
  })),
);

type PageTab = "3d" | "nearby" | "2d" | "builder";

function floorLabel(n: number): string {
  if (n === 0) return "Ground Floor";
  if (n === 1) return "1st Floor";
  if (n === 2) return "2nd Floor";
  if (n === 3) return "3rd Floor";
  return `Floor ${n}`;
}

type Amenity = { id: string; label: string; zone: string };

const GROUND_AMENITIES: Amenity[] = [
  { id: "lobby", label: "Lobby", zone: "front" },
  { id: "restaurant", label: "Restaurant", zone: "dining" },
  { id: "bar", label: "Bar", zone: "dining" },
  { id: "spa", label: "Spa", zone: "wellness" },
  { id: "lift", label: "Lift", zone: "core" },
  { id: "stairs", label: "Stairs", zone: "core" },
];

const VIEW_TYPES: ViewType[] = [
  "mountain",
  "valley",
  "river",
  "garden",
  "courtyard",
  "street",
  "none",
];

function stayForRoom(room: Room, stays: Stay[], businessDate: string): Stay | undefined {
  return stays.find(
    (s) =>
      s.roomId === room.id &&
      !["cancelled", "no_show", "checked_out"].includes(s.status) &&
      s.checkIn <= businessDate &&
      businessDate < s.checkOut,
  );
}

function signalFor(_room: Room, stay: Stay | undefined, businessDate: string): StaySignal {
  if (!stay) return "vacant";
  if (stay.status === "checked_in") {
    return stay.checkOut === businessDate ? "departing" : "in_house";
  }
  if (["confirmed", "held"].includes(stay.status)) {
    return stay.checkIn <= businessDate ? "arriving" : "vacant";
  }
  return "vacant";
}

function hkFill(hk: HkStatus): string {
  switch (hk) {
    case "clean":
      return "bg-[rgba(16,185,129,0.22)]";
    case "dirty":
      return "bg-[rgba(245,158,11,0.28)]";
    case "inspected":
      return "bg-[color-mix(in_srgb,var(--hos-primary)_22%,transparent)]";
    case "ooo":
      return "bg-[rgba(239,68,68,0.28)]";
    case "occupied":
      return "bg-[color-mix(in_srgb,var(--hos-primary)_14%,transparent)]";
    default:
      return "bg-[var(--hos-cell)]";
  }
}

function stayBorder(signal: StaySignal): string {
  switch (signal) {
    case "vacant":
      return "border-[rgba(15,23,42,0.12)] shadow-none";
    case "arriving":
      return "border-cyan-400 shadow-[0_0_0_1px_rgba(34,211,238,0.45),0_0_18px_-4px_rgba(34,211,238,0.55)] animate-pulse";
    case "in_house":
      return "border-[var(--hos-primary)] shadow-[0_0_0_1px_color-mix(in_srgb,var(--hos-primary)_35%,transparent),0_0_20px_-6px_color-mix(in_srgb,var(--hos-primary)_55%,transparent)]";
    case "departing":
      return "border-orange-400 shadow-[0_0_0_1px_rgba(251,146,60,0.45),0_0_18px_-4px_rgba(251,146,60,0.5)]";
    default:
      return "border-[var(--hos-line)]";
  }
}

function paxGuess(stay: Stay | undefined): number {
  if (!stay) return 0;
  if (stay.typeCode.includes("T")) return 2;
  if (stay.typeCode.startsWith("EXE") || stay.typeCode.startsWith("VAL")) return 2;
  return stay.vip ? 2 : 1;
}

export function FloorMapPage() {
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const stays = useFrontOfficeStore((s) => s.stays);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const openStay = useFrontOfficeStore((s) => s.openStay);
  const workOrders = useOpsStore((s) => s.workOrders);

  const hotelName = useSettingsStore((s) => s.hotelName);
  const dzongkhag = useSettingsStore((s) => s.dzongkhag);
  const spatialConfig = useSpatialStore((s) => s.config);
  const savedSpatial = useSpatialStore((s) => s.rooms);
  const setSpatialConfig = useSpatialStore((s) => s.setConfig);
  const setRoomMeta = useSpatialStore((s) => s.setRoomMeta);
  const resetSpatial = useSpatialStore((s) => s.resetAll);

  const [tab, setTab] = useState<PageTab>("3d");
  const [explode, setExplode] = useState(0.35);
  const [colorMode, setColorMode] = useState<ColorMode>("status");
  const [isolatedFloor, setIsolatedFloor] = useState<number | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [highlightClusterIds, setHighlightClusterIds] = useState<string[]>([]);
  const [panoramaOpen, setPanoramaOpen] = useState<{
    title: string;
    subtitle?: string;
    imageUrl: string;
  } | null>(null);

  // Nearby Finder controls
  const [groupCount, setGroupCount] = useState(2);
  const [vacantOnly, setVacantOnly] = useState(true);
  const [sameFloorOnly, setSameFloorOnly] = useState(true);
  const [minViewScore, setMinViewScore] = useState(1);

  const floors = useMemo(() => {
    const nums = [...new Set(rooms.map((r) => r.floor))].sort((a, b) => a - b);
    const withGround = nums[0] === 0 ? nums : [0, ...nums];
    return withGround.map((id) => ({ id, label: floorLabel(id) }));
  }, [rooms]);

  const [floor2d, setFloor2d] = useState<number>(
    () => floors.find((f) => f.id === 1)?.id ?? floors[0]?.id ?? 1,
  );

  // Resolve spatial metadata for every room
  const spatialById = useMemo(() => {
    const byFloor = new Map<number, Room[]>();
    for (const r of rooms) {
      const list = byFloor.get(r.floor) ?? [];
      list.push(r);
      byFloor.set(r.floor, list);
    }
    const out: Record<string, RoomSpatialMeta> = {};
    for (const r of rooms) {
      out[r.id] = resolveRoomSpatial(r, byFloor.get(r.floor) ?? [r], savedSpatial[r.id]);
    }
    return out;
  }, [rooms, savedSpatial]);

  const renderItems: SpatialRoomRenderItem[] = useMemo(
    () =>
      rooms.map((room) => {
        const stay = stayForRoom(room, stays, businessDate);
        return {
          room,
          meta: spatialById[room.id]!,
          signal: signalFor(room, stay, businessDate),
          hk: room.hkStatus,
          selected: room.id === selectedRoomId,
        };
      }),
    [rooms, stays, businessDate, spatialById, selectedRoomId],
  );

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) ?? null,
    [rooms, selectedRoomId],
  );
  const selectedMeta = selectedRoom ? spatialById[selectedRoom.id] : null;
  const selectedStay = selectedRoom
    ? stayForRoom(selectedRoom, stays, businessDate)
    : undefined;

  const nearbyClusters = useMemo(() => {
    const pool = vacantOnly
      ? rooms.filter((r) => !stayForRoom(r, stays, businessDate) && r.hkStatus !== "ooo")
      : rooms;
    return findNearbyRoomClusters(pool, spatialById, groupCount, {
      minViewScore,
      sameFloorOnly,
    });
  }, [rooms, stays, businessDate, spatialById, groupCount, vacantOnly, sameFloorOnly, minViewScore]);

  const floorRooms = useMemo(
    () =>
      rooms
        .filter((r) => r.floor === floor2d)
        .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })),
    [rooms, floor2d],
  );

  const openWo = (roomId: string) =>
    workOrders.some(
      (w) => w.roomId === roomId && (w.status === "open" || w.status === "in_progress"),
    );

  const openRoomStay = (room: Room) => {
    const stay =
      stayForRoom(room, stays, businessDate) ??
      stays.find(
        (s) =>
          s.roomId === room.id &&
          ["confirmed", "held", "checked_in"].includes(s.status),
      );
    if (stay) openStay(stay.id);
  };

  const mapExternalUrl =
    spatialConfig.lat != null && spatialConfig.lng != null
      ? `https://www.openstreetmap.org/?mlat=${spatialConfig.lat}&mlon=${spatialConfig.lng}#map=18/${spatialConfig.lat}/${spatialConfig.lng}`
      : null;

  return (
    <ModuleFrame
      title="Floor Map · 3D Twin"
      description="Interactive 3D building, view directions, friends & family clusters, and staff wayfinding"
      actions={
        <StatusLegend
          dense
          items={[
            { id: "clean", label: "Clean", swatch: "#10b981" },
            { id: "dirty", label: "Dirty", swatch: "#f59e0b" },
            { id: "in", label: "In-house", swatch: "#3b82f6" },
            { id: "arriving", label: "Arriving", swatch: "#06b6d4" },
            { id: "ooo", label: "OOO", swatch: "#ef4444" },
          ]}
        />
      }
    >
      <div className="flex flex-col gap-3">
        {/* Top Mode Tabs */}
        <div className="relative flex gap-1 overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-1">
          {(
            [
              { id: "3d", label: "3D Twin", Icon: Layers },
              { id: "nearby", label: "Nearby Finder", Icon: Users },
              { id: "2d", label: "2D Grid", Icon: MapPin },
              { id: "builder", label: "Spatial Builder", Icon: Compass },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className="relative flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-semibold text-[var(--hos-ink-2)]"
            >
              {tab === id ? (
                <motion.span
                  layoutId="spatialModeTab"
                  className="absolute inset-0 rounded-lg border border-[var(--hos-primary)]/30 bg-[var(--hos-primary)]/15"
                  transition={{ type: "spring", stiffness: 480, damping: 34 }}
                />
              ) : null}
              <Icon className="relative z-10 size-3.5" aria-hidden />
              <span className={`relative z-10 ${tab === id ? "text-[var(--hos-primary)]" : ""}`}>
                {label}
              </span>
            </button>
          ))}
        </div>

        {/* ── TAB 1: 3D TWIN ─────────────────────────────────────────────── */}
        {tab === "3d" ? (
          <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
            <div className="flex flex-col gap-2.5">
              {/* Controls bar */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2.5 text-xs">
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "status", label: "Status", Icon: Layers },
                      { id: "view", label: "View Grade", Icon: Eye },
                      { id: "noise", label: "Noise", Icon: Volume2 },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setColorMode(id)}
                      className={`inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 font-semibold transition-colors ${
                        colorMode === id
                          ? "bg-[var(--hos-primary)] text-white"
                          : "bg-[var(--hos-line)]/40 text-[var(--hos-ink-2)]"
                      }`}
                    >
                      <Icon className="size-3.5" aria-hidden />
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-1 items-center gap-2 sm:min-w-[160px]">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                    Explode
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={explode}
                    onChange={(e) => setExplode(Number(e.target.value))}
                    className="h-2 flex-1 accent-[var(--hos-primary)]"
                    aria-label="Explode floors"
                  />
                </div>

                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setIsolatedFloor(null)}
                    className={`min-h-8 rounded-md px-2 text-[11px] font-semibold ${
                      isolatedFloor === null
                        ? "bg-[var(--hos-ink)] text-[var(--hos-canvas)]"
                        : "bg-[var(--hos-line)]/40 text-[var(--hos-ink-2)]"
                    }`}
                  >
                    All
                  </button>
                  {floors
                    .filter((f) => f.id > 0)
                    .map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setIsolatedFloor(f.id)}
                        className={`min-h-8 rounded-md px-2 text-[11px] font-semibold ${
                          isolatedFloor === f.id
                            ? "bg-[var(--hos-ink)] text-[var(--hos-canvas)]"
                            : "bg-[var(--hos-line)]/40 text-[var(--hos-ink-2)]"
                        }`}
                      >
                        F{f.id}
                      </button>
                    ))}
                </div>

                {highlightClusterIds.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setHighlightClusterIds([])}
                    className="inline-flex min-h-8 items-center gap-1 rounded-md bg-sky-500/15 px-2 text-[11px] font-semibold text-sky-600"
                  >
                    Clear group highlight <X className="size-3" />
                  </button>
                ) : null}
              </div>

              <Suspense
                fallback={
                  <div className="flex h-[min(62dvh,560px)] w-full items-center justify-center rounded-2xl border border-[var(--hos-line)] bg-[#0f172a] text-sm text-slate-300">
                    Loading 3D Property Twin…
                  </div>
                }
              >
                <Property3DViewport
                  items={renderItems}
                  bearingDeg={spatialConfig.bearingDeg}
                  explodeFactor={explode}
                  isolatedFloor={isolatedFloor}
                  colorMode={colorMode}
                  highlightClusterIds={highlightClusterIds}
                  modelUrl={spatialConfig.modelUrl}
                  placeName={spatialConfig.placeName ?? ""}
                  lat={spatialConfig.lat}
                  lng={spatialConfig.lng}
                  onSelectRoom={(id) => setSelectedRoomId(id)}
                />
              </Suspense>

              <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
                Drag to orbit · Pinch/scroll to zoom · Tap any 3D room for view rating & staff wayfinding.
                {spatialConfig.modelUrl ? " · LiDAR backdrop linked." : " · Ready for future 360° & LiDAR (.glb/.splat) scan."}
              </p>
            </div>

            {/* Room Detail & Staff Wayfinding Inspector */}
            <GlassPanel className="flex flex-col gap-3 p-4">
              {selectedRoom && selectedMeta ? (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xl font-bold tabular-nums text-[var(--hos-ink)]">
                        Room {selectedRoom.number}
                      </div>
                      <div className="text-xs text-[var(--hos-ink-3)]">
                        {floorLabel(selectedRoom.floor)} · {selectedMeta.wing} Wing · {selectedRoom.typeCode}
                      </div>
                    </div>
                    <Badge
                      tone={
                        selectedRoom.hkStatus === "clean" || selectedRoom.hkStatus === "inspected"
                          ? "success"
                          : selectedRoom.hkStatus === "ooo"
                            ? "danger"
                            : "vip"
                      }
                    >
                      {selectedRoom.hkStatus}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2.5">
                      <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                        Window View
                      </div>
                      <div
                        className="mt-0.5 font-semibold"
                        style={{ color: viewTypeColor(selectedMeta.viewType) }}
                      >
                        {viewTypeLabel(selectedMeta.viewType)}
                      </div>
                      <div className="text-[11px] text-[var(--hos-ink-3)]">
                        {"★".repeat(selectedMeta.viewScore)}{"☆".repeat(5 - selectedMeta.viewScore)} · Facing {compassLabel(selectedMeta.facingDeg)} ({selectedMeta.facingDeg}°)
                      </div>
                    </div>

                    <div className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2.5">
                      <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                        Occupancy & Noise
                      </div>
                      <div className="mt-0.5 truncate font-semibold text-[var(--hos-ink)]">
                        {selectedStay?.guestName ?? "Vacant"}
                      </div>
                      <div className="text-[11px] capitalize text-[var(--hos-ink-3)]">
                        {selectedMeta.noiseZone} zone
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-sky-700 dark:text-sky-300">
                      <Navigation className="size-3.5" aria-hidden />
                      Staff Wayfinding Directions
                    </div>
                    <p className="m-0 mt-1 leading-relaxed text-[var(--hos-ink)]">
                      {selectedMeta.wayfindingHint}
                    </p>
                  </div>

                  {selectedMeta.panoramaUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPanoramaOpen({
                          title: `Room ${selectedRoom.number}`,
                          subtitle: `${viewTypeLabel(selectedMeta.viewType)} · ${selectedMeta.wayfindingHint}`,
                          imageUrl: selectedMeta.panoramaUrl,
                        })
                      }
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/15 px-3 text-xs font-semibold text-sky-700 dark:text-sky-300"
                    >
                      <Eye className="size-3.5" aria-hidden />
                      Step Inside · 360° Walkthrough
                    </button>
                  ) : null}

                  <div className="flex gap-2">
                    {selectedStay ? (
                      <Button size="sm" onClick={() => openRoomStay(selectedRoom)} className="flex-1">
                        Open StayHub
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setTab("builder")}
                      className="flex-1"
                    >
                      Edit Room Map
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
                  <Compass className="mb-2 size-8 text-[var(--hos-ink-3)] opacity-60" aria-hidden />
                  <p className="m-0 text-sm font-semibold text-[var(--hos-ink)]">
                    Tap any room in 3D
                  </p>
                  <p className="m-0 mt-1 text-xs text-[var(--hos-ink-3)]">
                    See window view rating, compass facing, noise zone, guest status, and turn-by-turn directions for new staff.
                  </p>
                </div>
              )}
            </GlassPanel>
          </div>
        ) : null}

        {/* ── TAB 2: NEARBY FINDER (Friends & Family) ────────────────────── */}
        {tab === "nearby" ? (
          <GlassPanel className="flex flex-col gap-4 p-4">
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 text-xs">
              <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                Rooms needed
                <select
                  value={groupCount}
                  onChange={(e) => setGroupCount(Number(e.target.value))}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 text-sm font-semibold"
                >
                  {[2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} rooms together
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                Minimum View
                <select
                  value={minViewScore}
                  onChange={(e) => setMinViewScore(Number(e.target.value))}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2.5 text-sm font-semibold"
                >
                  <option value={1}>Any view</option>
                  <option value={3}>Garden+ (3★)</option>
                  <option value={4}>Valley+ (4★)</option>
                  <option value={5}>Mountain Only (5★)</option>
                </select>
              </label>

              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 font-semibold text-[var(--hos-ink)]">
                <input
                  type="checkbox"
                  checked={vacantOnly}
                  onChange={(e) => setVacantOnly(e.target.checked)}
                />
                Vacant only
              </label>

              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 font-semibold text-[var(--hos-ink)]">
                <input
                  type="checkbox"
                  checked={sameFloorOnly}
                  onChange={(e) => setSameFloorOnly(e.target.checked)}
                />
                Same floor only
              </label>
            </div>

            {nearbyClusters.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--hos-ink-3)]">
                No matching room groups found. Try relaxing "Same floor only", "Minimum View", or "Vacant only".
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {nearbyClusters.map((c, idx) => (
                  <div
                    key={c.roomIds.join("-")}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--hos-primary)]">
                          Option #{idx + 1}
                        </span>
                        {c.hasConnecting ? (
                          <Badge tone="success">Connecting door</Badge>
                        ) : null}
                      </div>
                      <div className="mt-1 text-sm font-bold text-[var(--hos-ink)]">
                        {c.summary}
                      </div>
                      <div className="mt-1 text-xs text-[var(--hos-ink-3)]">
                        Avg View ★{c.avgView} · Proximity score {c.score}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {c.rooms.map((r) => (
                          <Badge key={r.id} tone="default">
                            {r.number} ({spatialById[r.id]?.viewType})
                          </Badge>
                        ))}
                      </div>
                    </div>

                    <Button
                      size="sm"
                      onClick={() => {
                        setHighlightClusterIds(c.roomIds);
                        setIsolatedFloor(c.floorSpan === 1 ? (c.rooms[0]?.floor ?? null) : null);
                        setSelectedRoomId(c.roomIds[0] ?? null);
                        setTab("3d");
                      }}
                    >
                      Highlight in 3D
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </GlassPanel>
        ) : null}

        {/* ── TAB 3: 2D GRID (Original Fast Board) ───────────────────────── */}
        {tab === "2d" ? (
          <div className="flex flex-col gap-3">
            <div className="relative flex gap-1 overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-1">
              {floors.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFloor2d(f.id)}
                  className="relative flex-1 whitespace-nowrap px-3 py-2 text-xs font-semibold text-[var(--hos-ink-2)]"
                >
                  {floor2d === f.id ? (
                    <motion.span
                      layoutId="floorMapTab"
                      className="absolute inset-0 rounded-lg border border-[var(--hos-primary)]/30 bg-[var(--hos-primary)]/15"
                      transition={{ type: "spring", stiffness: 480, damping: 34 }}
                    />
                  ) : null}
                  <span className={`relative z-10 ${floor2d === f.id ? "text-[var(--hos-primary)]" : ""}`}>
                    {f.label}
                  </span>
                </button>
              ))}
            </div>

            <GlassPanel className="overflow-hidden p-4">
              {floor2d === 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {GROUND_AMENITIES.map((a) => (
                    <div
                      key={a.id}
                      className="hos-cell flex min-h-[92px] flex-col justify-between rounded-2xl border border-[var(--hos-line)] p-3"
                    >
                      <span className="text-[10px] uppercase tracking-wide text-[var(--hos-ink-3)]">
                        {a.zone}
                      </span>
                      <strong className="text-sm text-[var(--hos-ink)]">{a.label}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {floorRooms.map((room) => {
                    const stay = stayForRoom(room, stays, businessDate);
                    const signal = signalFor(room, stay, businessDate);
                    const pax = paxGuess(stay);
                    const maint = openWo(room.id);
                    const meta = spatialById[room.id]!;
                    return (
                      <SpotlightCard
                        key={room.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openRoomStay(room)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openRoomStay(room);
                          }
                        }}
                        className={`relative flex min-h-[112px] cursor-pointer flex-col items-start justify-between !rounded-2xl border-2 p-3 text-left transition-shadow ${hkFill(room.hkStatus)} ${stayBorder(signal)}`}
                      >
                        {maint ? (
                          <span className="absolute left-2 top-2 rounded bg-[var(--hos-ruby)]/15 px-1 py-0.5 text-[9px] font-bold uppercase text-[var(--hos-ruby)]">
                            WO
                          </span>
                        ) : null}
                        {pax > 0 ? (
                          <span className="absolute right-2 top-2 rounded-full bg-[rgba(15,23,42,0.08)] px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums">
                            {pax}p
                          </span>
                        ) : null}
                        <div>
                          <div className="text-lg font-bold tabular-nums text-[var(--hos-ink)]">
                            {room.number}
                          </div>
                          <div className="text-[10px] font-medium text-[var(--hos-ink-3)]">
                            {room.typeCode} · ★{meta.viewScore} {meta.viewType}
                          </div>
                        </div>
                        <div className="w-full truncate text-[11px] font-semibold text-[var(--hos-ink)]">
                          {stay?.guestName ?? "Vacant"}
                        </div>
                      </SpotlightCard>
                    );
                  })}
                </div>
              )}
            </GlassPanel>
          </div>
        ) : null}

        {/* ── TAB 4: SPATIAL BUILDER (Admin Geo + Room Positions + LiDAR) ── */}
        {tab === "builder" ? (
          <div className="grid gap-3 lg:grid-cols-2">
            <GlassPanel className="flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between">
                <h3 className="m-0 text-sm font-bold text-[var(--hos-ink)]">
                  Property Map Location & LiDAR Scan
                </h3>
                <Button size="sm" variant="secondary" onClick={resetSpatial}>
                  <RotateCcw className="mr-1 size-3.5" /> Reset
                </Button>
              </div>

              <PropertyPlaceSearch
                hotelName={hotelName}
                near={dzongkhag}
                placeName={spatialConfig.placeName ?? ""}
                lat={spatialConfig.lat}
                lng={spatialConfig.lng}
                onPin={(hit) => {
                  setSpatialConfig({
                    lat: hit.lat,
                    lng: hit.lng,
                    placeName: hit.label,
                  });
                  setTab("3d");
                }}
                onOpenTwin={() => setTab("3d")}
              />

              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                  Latitude
                  <input
                    type="number"
                    step="0.0001"
                    value={spatialConfig.lat ?? ""}
                    onChange={(e) =>
                      setSpatialConfig({ lat: e.target.value ? Number(e.target.value) : null })
                    }
                    className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5"
                  />
                </label>
                <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                  Longitude
                  <input
                    type="number"
                    step="0.0001"
                    value={spatialConfig.lng ?? ""}
                    onChange={(e) =>
                      setSpatialConfig({ lng: e.target.value ? Number(e.target.value) : null })
                    }
                    className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5"
                  />
                </label>
              </div>

              <label className="grid gap-1 text-xs font-semibold text-[var(--hos-ink-2)]">
                Building Front Bearing: {spatialConfig.bearingDeg}° ({compassLabel(spatialConfig.bearingDeg)})
                <input
                  type="range"
                  min={0}
                  max={359}
                  value={spatialConfig.bearingDeg}
                  onChange={(e) => setSpatialConfig({ bearingDeg: Number(e.target.value) })}
                  className="accent-[var(--hos-primary)]"
                />
              </label>

              <label className="grid gap-1 text-xs font-semibold text-[var(--hos-ink-2)]">
                LiDAR / 3D Model URL (Phase 3 `.glb` / `.splat`)
                <input
                  type="url"
                  placeholder="https://.../property-scan.glb"
                  value={spatialConfig.modelUrl}
                  onChange={(e) => setSpatialConfig({ modelUrl: e.target.value })}
                  className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5"
                />
              </label>

              {mapExternalUrl ? (
                <a
                  href={mapExternalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 text-xs font-semibold text-[var(--hos-primary)]"
                >
                  Open Pin on Free OpenStreetMap <ExternalLink className="size-3.5" />
                </a>
              ) : null}
            </GlassPanel>

            <GlassPanel className="flex flex-col gap-3 p-4">
              <h3 className="m-0 text-sm font-bold text-[var(--hos-ink)]">
                Edit Room View, Position & Wayfinding
              </h3>

              <select
                value={selectedRoomId ?? rooms[0]?.id ?? ""}
                onChange={(e) => setSelectedRoomId(e.target.value)}
                className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 text-sm font-semibold"
              >
                {rooms
                  .slice()
                  .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      Room {r.number} (Floor {r.floor} · {r.typeCode})
                    </option>
                  ))}
              </select>

              {(() => {
                const target = rooms.find((r) => r.id === (selectedRoomId ?? rooms[0]?.id));
                if (!target) return null;
                const m = spatialById[target.id]!;
                return (
                  <div className="grid gap-2.5 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                        View Type
                        <select
                          value={m.viewType}
                          onChange={(e) =>
                            setRoomMeta(target.id, { viewType: e.target.value as ViewType })
                          }
                          className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2"
                        >
                          {VIEW_TYPES.map((vt) => (
                            <option key={vt} value={vt}>
                              {viewTypeLabel(vt)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                        View Rating (1–5)
                        <select
                          value={m.viewScore}
                          onChange={(e) =>
                            setRoomMeta(target.id, {
                              viewScore: Number(e.target.value) as 1 | 2 | 3 | 4 | 5,
                            })
                          }
                          className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2"
                        >
                          {[1, 2, 3, 4, 5].map((s) => (
                            <option key={s} value={s}>
                              {"★".repeat(s)} ({s}/5)
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                        X (m)
                        <input
                          type="number"
                          step="0.5"
                          value={m.posX}
                          onChange={(e) => setRoomMeta(target.id, { posX: Number(e.target.value) })}
                          className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2"
                        />
                      </label>
                      <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                        Y (m)
                        <input
                          type="number"
                          step="0.5"
                          value={m.posY}
                          onChange={(e) => setRoomMeta(target.id, { posY: Number(e.target.value) })}
                          className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2"
                        />
                      </label>
                      <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                        Noise
                        <select
                          value={m.noiseZone}
                          onChange={(e) =>
                            setRoomMeta(target.id, { noiseZone: e.target.value as NoiseZone })
                          }
                          className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2"
                        >
                          <option value="quiet">Quiet</option>
                          <option value="moderate">Moderate</option>
                          <option value="lively">Lively</option>
                        </select>
                      </label>
                    </div>

                    <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                      Staff Wayfinding Hint
                      <textarea
                        rows={2}
                        value={m.wayfindingHint}
                        onChange={(e) =>
                          setRoomMeta(target.id, { wayfindingHint: e.target.value })
                        }
                        className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2"
                      />
                    </label>

                    <label className="grid gap-1 font-semibold text-[var(--hos-ink-2)]">
                      360° Panorama URL (Phase 2)
                      <input
                        type="url"
                        placeholder="https://.../room-360.jpg"
                        value={m.panoramaUrl}
                        onChange={(e) => setRoomMeta(target.id, { panoramaUrl: e.target.value })}
                        className="min-h-10 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5"
                      />
                    </label>
                  </div>
                );
              })()}
            </GlassPanel>
          </div>
        ) : null}
      </div>

      {panoramaOpen ? (
        <Suspense fallback={null}>
          <Panorama360Modal
            title={panoramaOpen.title}
            subtitle={panoramaOpen.subtitle}
            imageUrl={panoramaOpen.imageUrl}
            onClose={() => setPanoramaOpen(null)}
          />
        </Suspense>
      ) : null}
    </ModuleFrame>
  );
}
