import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button, GlassPanel } from "@hos-v2/ui";
import {
  ROOM_PHOTO_CATEGORIES,
  ROOM_PHOTO_CATEGORY_LABEL,
  ROOM_PHOTO_MAX_PER_CATEGORY,
  orderRoomPhotos,
  type RoomPhotoCategory,
} from "@hos-v2/domain";
import { useSettingsStore } from "../lib/settings-store";
import { roomPhotoUrl, useRoomPhotoStore, type RoomPhoto } from "../lib/room-photo-store";
import { RoomPhotoCamera } from "./RoomPhotoCamera";

type Progress = { category: RoomPhotoCategory; done: number; total: number } | null;

/** Settings → Rooms & Floors: photo library per room type, grouped by what the photo shows. */
export function RoomPhotosPanel({ canEdit }: { canEdit: boolean }) {
  const categories = useSettingsStore((s) => s.categories);
  const photos = useRoomPhotoStore((s) => s.photos);
  const status = useRoomPhotoStore((s) => s.status);
  const loadError = useRoomPhotoStore((s) => s.error);
  const hydrate = useRoomPhotoStore((s) => s.hydrate);
  const upload = useRoomPhotoStore((s) => s.upload);
  const archive = useRoomPhotoStore((s) => s.archive);
  const setCover = useRoomPhotoStore((s) => s.setCover);

  const [typeId, setTypeId] = useState(categories[0]?.id ?? "");
  const [progress, setProgress] = useState<Progress>(null);
  const [busyId, setBusyId] = useState("");
  const [confirmId, setConfirmId] = useState("");
  const [cameraCat, setCameraCat] = useState<RoomPhotoCategory | "">("");

  useEffect(() => {
    void hydrate().then((res) => {
      if (!res.ok && res.error !== "Property changed") toast.error("Room photos not loaded", { description: res.error });
    });
  }, [hydrate]);

  useEffect(() => {
    if (!categories.some((c) => c.id === typeId)) setTypeId(categories[0]?.id ?? "");
  }, [categories, typeId]);

  const countByType = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of photos) m.set(p.roomTypeId, (m.get(p.roomTypeId) ?? 0) + 1);
    return m;
  }, [photos]);

  const typePhotos = useMemo(
    () => orderRoomPhotos(photos.filter((p) => p.roomTypeId === typeId)),
    [photos, typeId],
  );

  const runUpload = async (category: RoomPhotoCategory, files: File[]) => {
    if (!typeId || files.length === 0 || progress) return;
    const room = ROOM_PHOTO_MAX_PER_CATEGORY - typePhotos.filter((p) => p.category === category).length;
    if (room <= 0) {
      toast.error(`${ROOM_PHOTO_CATEGORY_LABEL[category]} already has ${ROOM_PHOTO_MAX_PER_CATEGORY} photos`);
      return;
    }
    const batch = files.slice(0, room);
    if (batch.length < files.length) {
      toast.message(`Only ${room} more fit in ${ROOM_PHOTO_CATEGORY_LABEL[category]} — uploading the first ${room}`);
    }
    let ok = 0;
    const failures: string[] = [];
    for (let i = 0; i < batch.length; i++) {
      setProgress({ category, done: i, total: batch.length });
      const file = batch[i]!;
      const res = await upload({ roomTypeId: typeId, category, file });
      if (res.ok) ok += 1;
      else failures.push(`${file.name}: ${res.error}`);
    }
    setProgress(null);
    if (ok > 0) toast.success(`${ok} photo${ok === 1 ? "" : "s"} added to ${ROOM_PHOTO_CATEGORY_LABEL[category]}`);
    if (failures.length > 0) {
      toast.error(`${failures.length} photo${failures.length === 1 ? "" : "s"} not uploaded`, {
        description: failures.slice(0, 3).join(" · "),
      });
    }
  };

  const runCover = async (p: RoomPhoto) => {
    if (busyId) return;
    setBusyId(p.id);
    const res = await setCover(p.id);
    setBusyId("");
    if (!res.ok) toast.error("Cover not changed", { description: res.error });
    else toast.success("Cover photo set — rate cards show it first");
  };

  const runRemove = async (p: RoomPhoto) => {
    if (busyId) return;
    setBusyId(p.id);
    const res = await archive(p.id);
    setBusyId("");
    setConfirmId("");
    if (!res.ok) toast.error("Photo not removed", { description: res.error });
    else toast.success("Photo removed");
  };

  const selected = categories.find((c) => c.id === typeId);

  return (
    <GlassPanel className="relative flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong className="text-sm">Room photos</strong>
        <span className="text-[11px] text-[var(--hos-muted)]">
          Rate cards and agent packs use these. The ★ cover shows first, then one photo per category.
        </span>
      </div>

      {categories.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--hos-line)] p-4 text-xs text-[var(--hos-muted)]">
          Add a room category above first — photos are filed under each category.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Room category">
            {categories.map((c) => {
              const n = countByType.get(c.id) ?? 0;
              const on = c.id === typeId;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setTypeId(c.id);
                    setConfirmId("");
                  }}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    on
                      ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-[var(--hos-on-primary,#fff)]"
                      : "border-[var(--hos-line)] bg-[var(--hos-cell)] hover:border-[var(--hos-primary)]"
                  }`}
                >
                  {c.name}
                  <span className={`ml-1.5 tabular-nums ${on ? "opacity-80" : "text-[var(--hos-muted)]"}`}>{n}</span>
                </button>
              );
            })}
          </div>

          {status === "loading" && photos.length === 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-busy>
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="aspect-[4/3] animate-pulse rounded-lg bg-[var(--hos-cell)]" />
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {status === "error" ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--hos-ruby,#ef4444)] p-3 text-xs">
                  <span>Photos could not load: {loadError}</span>
                  <Button size="sm" onClick={() => void hydrate(true)}>
                    Retry
                  </Button>
                </div>
              ) : null}
              {ROOM_PHOTO_CATEGORIES.map((cat) => (
                <CategoryRow
                  key={cat}
                  category={cat}
                  typeName={selected?.name ?? ""}
                  photos={typePhotos.filter((p) => p.category === cat)}
                  canEdit={canEdit}
                  progress={progress?.category === cat ? progress : null}
                  uploadLocked={Boolean(progress)}
                  busyId={busyId}
                  confirmId={confirmId}
                  onPick={(files) => void runUpload(cat, files)}
                  onCamera={() => setCameraCat(cat)}
                  onCover={(p) => void runCover(p)}
                  onAskRemove={(id) => setConfirmId(id)}
                  onRemove={(p) => void runRemove(p)}
                />
              ))}
            </div>
          )}
        </>
      )}
      {cameraCat ? (
        <RoomPhotoCamera
          categoryLabel={ROOM_PHOTO_CATEGORY_LABEL[cameraCat]}
          remaining={
            ROOM_PHOTO_MAX_PER_CATEGORY - typePhotos.filter((p) => p.category === cameraCat).length
          }
          onCancel={() => setCameraCat("")}
          onDone={(files) => {
            const cat = cameraCat;
            setCameraCat("");
            void runUpload(cat, files);
          }}
        />
      ) : null}
    </GlassPanel>
  );
}

function CategoryRow(props: {
  category: RoomPhotoCategory;
  typeName: string;
  photos: RoomPhoto[];
  canEdit: boolean;
  progress: Progress;
  uploadLocked: boolean;
  busyId: string;
  confirmId: string;
  onPick: (files: File[]) => void;
  onCamera: () => void;
  onCover: (p: RoomPhoto) => void;
  onAskRemove: (id: string) => void;
  onRemove: (p: RoomPhoto) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const label = ROOM_PHOTO_CATEGORY_LABEL[props.category];
  const full = props.photos.length >= ROOM_PHOTO_MAX_PER_CATEGORY;

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold">{label}</span>
        <span className="tabular-nums text-[var(--hos-muted)]">
          {props.photos.length}/{ROOM_PHOTO_MAX_PER_CATEGORY}
        </span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 hos-scrollbar-slim">
        {props.photos.map((p) => {
          const confirming = props.confirmId === p.id;
          const busy = props.busyId === p.id;
          return (
            <figure
              key={p.id}
              className="group relative m-0 h-24 w-32 shrink-0 overflow-hidden rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)]"
            >
              <img
                src={roomPhotoUrl(p.id)}
                alt={`${props.typeName} · ${label}`}
                loading="lazy"
                className="h-full w-full object-cover"
              />
              {p.isCover ? (
                <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  <Star className="h-3 w-3 fill-current" aria-hidden /> Cover
                </span>
              ) : null}
              {props.canEdit && confirming ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/80 text-[11px] text-white">
                  <span>Remove this photo?</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => props.onRemove(p)}
                      className="rounded bg-red-600 px-2 py-0.5 font-semibold disabled:opacity-60"
                    >
                      {busy ? "Removing…" : "Remove"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => props.onAskRemove("")}
                      className="rounded bg-white/20 px-2 py-0.5"
                    >
                      Keep
                    </button>
                  </div>
                </div>
              ) : props.canEdit ? (
                <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-gradient-to-t from-black/75 to-transparent p-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  {!p.isCover ? (
                    <button
                      type="button"
                      disabled={Boolean(props.busyId)}
                      onClick={() => props.onCover(p)}
                      title="Make cover photo"
                      aria-label="Make cover photo"
                      className="rounded bg-black/60 p-1 text-amber-300 hover:bg-black/80 disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Star className="h-3.5 w-3.5" />}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={Boolean(props.busyId)}
                    onClick={() => props.onAskRemove(p.id)}
                    title="Remove photo"
                    aria-label="Remove photo"
                    className="rounded bg-black/60 p-1 text-white hover:bg-red-600 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
            </figure>
          );
        })}
        {props.canEdit && !full ? (
          <>
            <button
              type="button"
              disabled={props.uploadLocked}
              onClick={() => inputRef.current?.click()}
              className="flex h-24 w-32 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--hos-line)] text-[11px] text-[var(--hos-muted)] hover:border-[var(--hos-primary)] hover:text-[var(--hos-primary)] disabled:cursor-wait disabled:opacity-60"
            >
              {props.progress ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Uploading {props.progress.done + 1}/{props.progress.total}
                </>
              ) : (
                <>
                  <ImagePlus className="h-4 w-4" aria-hidden />
                  Add {label.toLowerCase()} photos
                </>
              )}
            </button>
            <button
              type="button"
              disabled={props.uploadLocked}
              onClick={props.onCamera}
              className="flex h-24 w-32 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--hos-line)] text-[11px] text-[var(--hos-muted)] hover:border-[var(--hos-primary)] hover:text-[var(--hos-primary)] disabled:cursor-wait disabled:opacity-60"
            >
              <Camera className="h-4 w-4" aria-hidden />
              Camera · multiple
            </button>
          </>
        ) : null}
        {props.photos.length === 0 && !props.canEdit ? (
          <span className="text-[11px] text-[var(--hos-muted)]">No photos yet</span>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          props.onPick(files);
        }}
      />
    </section>
  );
}
