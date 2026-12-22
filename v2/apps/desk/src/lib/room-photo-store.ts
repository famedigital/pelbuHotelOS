/**
 * Room type photo library — server truth from /v1/room-photos. Rate sheets and Settings read this.
 * Local state only changes after the server ACKs an upload, removal or cover change.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { rateSheetPhotoPick, type RoomPhotoCategory } from "@hos-v2/domain";
import { API_BASE, newIdempotencyKey, sessionPropertyId } from "./api";
import { prepareRegistryUpload, registryFetch } from "./registry-remote";

export type RoomPhoto = {
  id: string;
  roomTypeId: string;
  typeCode: string;
  typeName: string;
  category: RoomPhotoCategory;
  caption: string | null;
  isCover: boolean;
  width: number | null;
  height: number | null;
  bytes: number;
  createdAt: string;
};

type Ok<T> = { ok: true; data: T };
type Err = { ok: false; error: string };

type RoomPhotoState = {
  propertyId: string;
  photos: RoomPhoto[];
  status: "idle" | "loading" | "ready" | "error";
  error: string;
  hydrate: (force?: boolean) => Promise<Ok<null> | Err>;
  upload: (input: { roomTypeId: string; category: RoomPhotoCategory; file: File }) => Promise<Ok<RoomPhoto> | Err>;
  archive: (id: string) => Promise<Ok<null> | Err>;
  setCover: (id: string) => Promise<Ok<null> | Err>;
};

export function roomPhotoUrl(id: string): string {
  return `${API_BASE}/v1/room-photos/file/${encodeURIComponent(id)}`;
}

let inflight: Promise<Ok<null> | Err> | null = null;

export const useRoomPhotoStore = create<RoomPhotoState>((set, get) => ({
  propertyId: "",
  photos: [],
  status: "idle",
  error: "",

  hydrate: async (force = false) => {
    const propertyId = sessionPropertyId();
    if (!propertyId) return { ok: false, error: "No active property selected" };
    const cur = get();
    if (!force && cur.propertyId === propertyId && cur.status === "ready") return { ok: true, data: null };
    if (inflight && !force) return inflight;
    if (cur.propertyId !== propertyId) set({ propertyId, photos: [], status: "loading", error: "" });
    else set({ status: "loading", error: "" });
    inflight = (async () => {
      const res = await registryFetch<{ photos: RoomPhoto[] }>(
        `/v1/room-photos?propertyId=${encodeURIComponent(propertyId)}`,
      );
      inflight = null;
      if (sessionPropertyId() !== propertyId) return { ok: false, error: "Property changed" } as Err;
      if (!res.ok) {
        console.error("[room-photos] load failed", { propertyId, error: res.error });
        set({ status: "error", error: res.error });
        return { ok: false, error: res.error } as Err;
      }
      set({ propertyId, photos: res.data.photos, status: "ready", error: "" });
      return { ok: true, data: null } as Ok<null>;
    })();
    return inflight;
  },

  upload: async ({ roomTypeId, category, file }) => {
    const propertyId = sessionPropertyId();
    if (!propertyId) return { ok: false, error: "No active property selected" };
    const prepared = await prepareRegistryUpload(file, "photo");
    if (!prepared.ok) return { ok: false, error: prepared.error };
    const res = await registryFetch<{ photo: RoomPhoto; deduped: boolean }>("/v1/room-photos", {
      method: "POST",
      body: {
        propertyId,
        roomTypeId,
        category,
        mime: prepared.data.mime,
        dataBase64: prepared.data.dataBase64,
        idempotencyKey: newIdempotencyKey(),
      },
    });
    if (!res.ok) return { ok: false, error: res.error };
    const photo = res.data.photo;
    set((s) =>
      s.propertyId === propertyId
        ? { photos: s.photos.some((p) => p.id === photo.id) ? s.photos : [...s.photos, photo] }
        : s,
    );
    return { ok: true, data: photo };
  },

  archive: async (id) => {
    const propertyId = sessionPropertyId();
    if (!propertyId) return { ok: false, error: "No active property selected" };
    const res = await registryFetch<{ nextCoverId: string | null }>(
      `/v1/room-photos/${encodeURIComponent(id)}/archive`,
      { method: "POST", body: { propertyId } },
    );
    if (!res.ok) return { ok: false, error: res.error };
    const next = res.data.nextCoverId;
    set((s) => ({
      photos: s.photos
        .filter((p) => p.id !== id)
        .map((p) => (next && p.id === next ? { ...p, isCover: true } : p)),
    }));
    return { ok: true, data: null };
  },

  setCover: async (id) => {
    const propertyId = sessionPropertyId();
    if (!propertyId) return { ok: false, error: "No active property selected" };
    const target = get().photos.find((p) => p.id === id);
    if (!target) return { ok: false, error: "Photo not found" };
    const res = await registryFetch<Record<string, never>>(`/v1/room-photos/${encodeURIComponent(id)}/cover`, {
      method: "POST",
      body: { propertyId },
    });
    if (!res.ok) return { ok: false, error: res.error };
    set((s) => ({
      photos: s.photos.map((p) =>
        p.roomTypeId === target.roomTypeId ? { ...p, isCover: p.id === id } : p,
      ),
    }));
    return { ok: true, data: null };
  },
}));

/** Rate sheet strip URLs for one room type code (case-insensitive — desk codes vary in case). */
export function rateSheetPhotoUrls(photos: readonly RoomPhoto[], typeCode: string, limit = 3): string[] {
  const code = typeCode.trim().toLowerCase();
  return rateSheetPhotoPick(
    photos.filter((p) => p.typeCode.trim().toLowerCase() === code),
    limit,
  ).map((p) => roomPhotoUrl(p.id));
}

/** Load this hotel's room photos once and re-render rate sheets when they arrive or change. */
export function useRoomPhotosForRates(): RoomPhoto[] {
  const photos = useRoomPhotoStore((s) => s.photos);
  const hydrate = useRoomPhotoStore((s) => s.hydrate);
  useEffect(() => {
    void hydrate().then((res) => {
      if (!res.ok && res.error !== "Property changed") {
        console.warn("[room-photos] rate sheet photos unavailable", res.error);
      }
    });
  }, [hydrate]);
  return photos;
}
