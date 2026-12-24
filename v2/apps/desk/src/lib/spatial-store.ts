import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Room } from "./front-office-store";

export type ViewType =
  | "mountain"
  | "valley"
  | "river"
  | "garden"
  | "courtyard"
  | "street"
  | "none";

export type NoiseZone = "quiet" | "moderate" | "lively";

export type RoomSpatialMeta = {
  roomId: string;
  wing: string;
  posX: number;
  posY: number;
  width: number;
  depth: number;
  facingDeg: number;
  viewType: ViewType;
  viewScore: 1 | 2 | 3 | 4 | 5;
  connectingRoomId: string | null;
  noiseZone: NoiseZone;
  wayfindingHint: string;
  panoramaUrl: string;
  viewPhotoUrl: string;
};

export type PropertySpatialConfig = {
  lat: number | null;
  lng: number | null;
  placeName: string;
  bearingDeg: number;
  modelUrl: string;
  modelKind: "parametric" | "glb" | "splat";
};

export type NearbyCluster = {
  roomIds: string[];
  rooms: Room[];
  floorSpan: number;
  score: number;
  avgView: number;
  hasConnecting: boolean;
  summary: string;
};

type SpatialState = {
  config: PropertySpatialConfig;
  rooms: Record<string, RoomSpatialMeta>;
  setConfig: (patch: Partial<PropertySpatialConfig>) => void;
  setRoomMeta: (roomId: string, patch: Partial<RoomSpatialMeta>) => void;
  resetAll: () => void;
};

const DEFAULT_CONFIG: PropertySpatialConfig = {
  lat: 27.4728,
  lng: 89.6393,
  placeName: "",
  bearingDeg: 0,
  modelUrl: "",
  modelKind: "parametric",
};

/** Deterministic default spatial layout for any room without saved coordinates. */
export function resolveRoomSpatial(
  room: Room,
  allRoomsOnFloor: Room[],
  saved?: Partial<RoomSpatialMeta>,
): RoomSpatialMeta {
  const sorted = [...allRoomsOnFloor].sort((a, b) =>
    a.number.localeCompare(b.number, undefined, { numeric: true }),
  );
  const idx = Math.max(
    0,
    sorted.findIndex((r) => r.id === room.id),
  );
  const cols = Math.max(3, Math.ceil(sorted.length / 2));
  const row = idx < cols ? 0 : 1;
  const col = row === 0 ? idx : idx - cols;

  // Front row (row 0) faces valley/mountain (0°), back row faces garden/courtyard (180°)
  const spacingX = 4.6;
  const spacingY = 6.2;
  const halfW = ((cols - 1) * spacingX) / 2;
  const defaultX = Math.round((col * spacingX - halfW) * 10) / 10;
  const defaultY = row === 0 ? -spacingY / 2 : spacingY / 2;
  const defaultFacing = row === 0 ? 0 : 180;
  const isSuite =
    room.typeCode.startsWith("EXE") ||
    room.typeCode.startsWith("VAL") ||
    room.typeCode.startsWith("SUI");

  const defaultViewType: ViewType =
    row === 0
      ? isSuite || room.floor >= 2
        ? "mountain"
        : "valley"
      : room.floor === 0
        ? "garden"
        : "courtyard";

  const defaultViewScore: 1 | 2 | 3 | 4 | 5 =
    defaultViewType === "mountain"
      ? 5
      : defaultViewType === "valley"
        ? 4
        : defaultViewType === "garden"
          ? 3
          : 2;

  const side = defaultX < -1 ? "left" : defaultX > 1 ? "right" : "straight ahead";
  const doorOrder = col + 1;
  const floorName =
    room.floor === 0
      ? "Ground Floor"
      : room.floor === 1
        ? "1st Floor"
        : room.floor === 2
          ? "2nd Floor"
          : `${room.floor}th Floor`;
  const defaultHint = `${floorName} · Exit lift, go ${side}, door #${doorOrder} (${row === 0 ? "front view side" : "garden/back side"}).`;

  return {
    roomId: room.id,
    wing: saved?.wing ?? (defaultX < 0 ? "West" : "East"),
    posX: saved?.posX ?? defaultX,
    posY: saved?.posY ?? defaultY,
    width: saved?.width ?? (isSuite ? 4.4 : 3.8),
    depth: saved?.depth ?? 4.6,
    facingDeg: saved?.facingDeg ?? defaultFacing,
    viewType: saved?.viewType ?? defaultViewType,
    viewScore: saved?.viewScore ?? defaultViewScore,
    connectingRoomId: saved?.connectingRoomId ?? null,
    noiseZone: saved?.noiseZone ?? (room.floor === 0 ? "moderate" : "quiet"),
    wayfindingHint: saved?.wayfindingHint?.trim() || defaultHint,
    panoramaUrl: saved?.panoramaUrl ?? "",
    viewPhotoUrl: saved?.viewPhotoUrl ?? "",
  };
}

export function compassLabel(deg: number): string {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const norm = ((deg % 360) + 360) % 360;
  return dirs[Math.round(norm / 45) % 8] ?? "N";
}

export function viewTypeLabel(v: ViewType): string {
  switch (v) {
    case "mountain":
      return "Mountain View";
    case "valley":
      return "Valley View";
    case "river":
      return "River View";
    case "garden":
      return "Garden View";
    case "courtyard":
      return "Courtyard";
    case "street":
      return "Street Side";
    default:
      return "Interior / No View";
  }
}

export function viewTypeColor(v: ViewType): string {
  switch (v) {
    case "mountain":
      return "#0284c7";
    case "valley":
      return "#0d9488";
    case "river":
      return "#2563eb";
    case "garden":
      return "#16a34a";
    case "courtyard":
      return "#ca8a04";
    case "street":
      return "#ea580c";
    default:
      return "#64748b";
  }
}

/** Finds closest groups of `count` rooms for friends & family. */
export function findNearbyRoomClusters(
  candidateRooms: Room[],
  spatialById: Record<string, RoomSpatialMeta>,
  count: number,
  options?: { minViewScore?: number; sameFloorOnly?: boolean },
): NearbyCluster[] {
  const minView = options?.minViewScore ?? 1;
  const eligible = candidateRooms.filter((r) => {
    const m = spatialById[r.id];
    return !m || m.viewScore >= minView;
  });
  if (eligible.length < count || count < 2) return [];

  const dist = (a: Room, b: Room): number => {
    const ma = spatialById[a.id];
    const mb = spatialById[b.id];
    const floorDiff = Math.abs(a.floor - b.floor);
    const dx = (ma?.posX ?? 0) - (mb?.posX ?? 0);
    const dy = (ma?.posY ?? 0) - (mb?.posY ?? 0);
    const connectBonus =
      ma?.connectingRoomId === b.id || mb?.connectingRoomId === a.id ? -3.5 : 0;
    return Math.hypot(dx, dy) + floorDiff * 9.5 + connectBonus;
  };

  const seen = new Set<string>();
  const clusters: NearbyCluster[] = [];

  for (const anchor of eligible) {
    const pool = options?.sameFloorOnly
      ? eligible.filter((r) => r.floor === anchor.floor)
      : eligible;
    if (pool.length < count) continue;

    const picked = [...pool]
      .sort((a, b) => dist(anchor, a) - dist(anchor, b))
      .slice(0, count);
    const key = picked
      .map((r) => r.id)
      .sort()
      .join("|");
    if (seen.has(key)) continue;
    seen.add(key);

    let totalDist = 0;
    let hasConnecting = false;
    for (let i = 0; i < picked.length; i += 1) {
      for (let j = i + 1; j < picked.length; j += 1) {
        const a = picked[i]!;
        const b = picked[j]!;
        totalDist += Math.max(0, dist(a, b));
        const ma = spatialById[a.id];
        const mb = spatialById[b.id];
        if (ma?.connectingRoomId === b.id || mb?.connectingRoomId === a.id) {
          hasConnecting = true;
        }
      }
    }
    const floors = new Set(picked.map((r) => r.floor));
    const avgView =
      picked.reduce((acc, r) => acc + (spatialById[r.id]?.viewScore ?? 2), 0) /
      picked.length;
    const nums = picked
      .map((r) => r.number)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .join(", ");

    clusters.push({
      roomIds: picked.map((r) => r.id),
      rooms: picked,
      floorSpan: floors.size,
      score: Math.round(totalDist * 10) / 10,
      avgView: Math.round(avgView * 10) / 10,
      hasConnecting,
      summary:
        floors.size === 1
          ? `Same floor (${[...floors][0]}) · Rooms ${nums}`
          : `${floors.size} floors · Rooms ${nums}`,
    });
  }

  return clusters.sort((a, b) => a.score - b.score || b.avgView - a.avgView).slice(0, 6);
}

export const useSpatialStore = create<SpatialState>()(
  persist(
    (set) => ({
      config: DEFAULT_CONFIG,
      rooms: {},
      setConfig: (patch) =>
        set((s) => ({ config: { ...DEFAULT_CONFIG, ...s.config, ...patch } })),
      setRoomMeta: (roomId, patch) =>
        set((s) => ({
          rooms: {
            ...s.rooms,
            [roomId]: {
              ...(s.rooms[roomId] ?? ({ roomId } as RoomSpatialMeta)),
              ...patch,
              roomId,
            },
          },
        })),
      resetAll: () => set({ config: DEFAULT_CONFIG, rooms: {} }),
    }),
    {
      name: "hos_spatial_twin_v1",
    },
  ),
);
