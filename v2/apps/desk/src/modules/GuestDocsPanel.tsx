/**
 * Guests & Docs — one roster line per room; photo/OCR expands on demand.
 * OCR fills name / passport / nationality; FO reviews thumbnail + Save.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, CloudUpload, ImagePlus, Loader2, UserRound } from "lucide-react";
import { NationalityCombobox } from "../components/NationalityCombobox";
import { GuestRosterImportBar } from "../components/GuestRosterImportBar";
import { toast } from "sonner";
import { Badge, Button, useIsPhone, useIsTablet } from "@hos-v2/ui";
import type { Stay } from "../lib/front-office-store";
import { newIdempotencyKey } from "../lib/api";
import { isApiUuid } from "../lib/fo-remote";
import {
  attachGuestDocPhoto,
  listGuestDocPhotos,
  type GuestDocPhoto,
} from "../lib/guest-docs-remote";
import { nextScanTargetStayId } from "../lib/guest-docs-scan-queue";
import { applyRosterImportToDrafts } from "../lib/guest-roster-import";
import {
  guestPreregUrl,
  issueGuestPrereg,
  listGuestPreregStatus,
} from "../lib/guest-prereg-remote";
import { hermesOcrDocument } from "../lib/hermes-remote";
import { compressImageFile, formatBytes, type CompressedImage } from "../lib/image-compress";
import type { GuestDocsRowDraft } from "../lib/guest-docs-drafts";

export type { GuestDocsRowDraft };

export function docsStatusForStay(s: {
  passportOrCid?: string | null;
  guestName?: string | null;
  isDeferredPartyId?: (id: string) => boolean;
}): "ok" | "deferred" | "due" {
  const id = (s.passportOrCid ?? "").trim();
  if (
    s.isDeferredPartyId?.(id) ||
    /^PARTY:/i.test(id) ||
    /^pending$/i.test(id)
  ) {
    return "deferred";
  }
  if (!id || id.length < 4) {
    const named = (s.guestName ?? "").trim().length >= 2;
    return named ? "deferred" : "due";
  }
  return "ok";
}

export function docsStatusLabel(status: "ok" | "deferred" | "due"): string {
  if (status === "ok") return "ID ok";
  if (status === "deferred") return "ID deferred";
  return "Docs due";
}

type Props = {
  drafts: GuestDocsRowDraft[];
  onDraftsChange: (next: GuestDocsRowDraft[]) => void;
  stays: Stay[];
  focusStay: Stay | null;
  isGroupHub: boolean;
  busyId: string | null;
  saveAllBusy: boolean;
  setBusyId: (id: string | null) => void;
  isDeferredPartyId: (id: string | null | undefined) => boolean;
  onSaveRow: (
    row: GuestDocsRowDraft,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onSaveAll: () => Promise<void>;
};

function DocCaptureButton({
  stayId,
  kind,
  useCamera,
  disabled,
  onFile,
}: {
  stayId: string;
  kind: "passport" | "sdf";
  useCamera: boolean;
  disabled: boolean;
  onFile: (file: File) => void;
}) {
  const label =
    kind === "passport"
      ? useCamera
        ? "Take passport photo"
        : "Upload passport"
      : useCamera
        ? "Take SDF photo"
        : "Upload SDF";
  const Icon = useCamera ? Camera : ImagePlus;
  return (
    <label
      className={[
        "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-semibold transition-colors",
        kind === "passport"
          ? "bg-[var(--hos-primary)] text-[var(--hos-primary-on-container,#fff)]"
          : "border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)] hover:text-[var(--hos-ink)]",
        disabled ? "pointer-events-none opacity-50" : "",
      ].join(" ")}
    >
      <Icon className="size-4 shrink-0" strokeWidth={2.25} aria-hidden />
      {label}
      <input
        type="file"
        accept="image/*"
        {...(useCamera ? { capture: "environment" as const } : {})}
        className="sr-only"
        data-testid={
          kind === "passport"
            ? `stayhub-scan-passport-${stayId}`
            : `stayhub-scan-sdf-${stayId}`
        }
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

export function GuestDocsPanel({
  drafts,
  onDraftsChange,
  stays,
  focusStay,
  isGroupHub,
  busyId,
  saveAllBusy,
  setBusyId,
  isDeferredPartyId,
  onSaveRow,
  onSaveAll,
}: Props) {
  const isPhone = useIsPhone();
  const isTablet = useIsTablet();
  const useCamera = isPhone || isTablet;
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [companionOpen, setCompanionOpen] = useState<Record<string, boolean>>(
    {},
  );
  const [openStayId, setOpenStayId] = useState<string | null>(null);
  const [savedPhotos, setSavedPhotos] = useState<Record<string, GuestDocPhoto[]>>({});
  const [uploading, setUploading] = useState<Record<string, boolean>>({});
  const stayIdsKey = useMemo(
    () => drafts.map((d) => d.stayId).sort().join(","),
    [drafts],
  );
  const scanInputRef = useRef<HTMLInputElement>(null);
  const [scanQueue, setScanQueue] = useState<
    Array<{ name: string; stayId: string | null; status: "queued" | "done" | "unmatched" | "failed" }>
  >([]);
  const [scanBusy, setScanBusy] = useState(false);
  const [preregBusy, setPreregBusy] = useState(false);
  const [preregNote, setPreregNote] = useState<string | null>(null);

  const bookingIdForStay = (stay: Stay | null): string | null => {
    if (!stay) return null;
    if (isApiUuid(stay.apiBookingId)) return stay.apiBookingId;
    if (isApiUuid(stay.id)) return stay.id;
    return null;
  };

  useEffect(() => {
    const ids = stayIdsKey ? stayIdsKey.split(",") : [];
    if (ids.length === 0) return;
    let cancelled = false;
    void listGuestDocPhotos(ids).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        console.error("[GuestDocs] list photos failed", res.error);
        return;
      }
      const byStay: Record<string, GuestDocPhoto[]> = {};
      for (const p of res.data.photos) (byStay[p.stayId] ??= []).push(p);
      setSavedPhotos(byStay);
    });
    return () => {
      cancelled = true;
    };
  }, [stayIdsKey]);

  const uploadPhoto = async (
    stayId: string,
    kind: "passport" | "sdf",
    img: CompressedImage,
    idempotencyKey: string,
    sdfRef?: string,
  ): Promise<void> => {
    setUploading((u) => ({ ...u, [stayId]: true }));
    try {
      const res = await attachGuestDocPhoto({
        stayId,
        kind,
        mime: img.mime,
        dataBase64: img.dataBase64,
        originalBytes: img.originalBytes,
        sdfRef,
        idempotencyKey,
      });
      if (!res.ok) {
        console.error("[GuestDocs] photo upload failed", { stayId, kind, error: res.error });
        toast.error(`${kind === "sdf" ? "SDF" : "ID"} photo not saved`, {
          description: res.error,
          action: {
            label: "Retry",
            onClick: () => void uploadPhoto(stayId, kind, img, idempotencyKey, sdfRef),
          },
        });
        return;
      }
      const photo = res.data.photo;
      setSavedPhotos((prev) => {
        const list = (prev[stayId] ?? []).filter((p) => p.id !== photo.id);
        return { ...prev, [stayId]: [photo, ...list] };
      });
      toast.success(
        `${kind === "sdf" ? "SDF" : "ID"} photo saved · ${formatBytes(photo.bytes)}`,
      );
    } finally {
      setUploading((u) => ({ ...u, [stayId]: false }));
    }
  };

  useEffect(() => {
    return () => {
      for (const url of Object.values(previews)) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revoke on unmount only
  }, []);

  const patchRow = (stayId: string, patch: Partial<GuestDocsRowDraft>) => {
    onDraftsChange(
      drafts.map((r) => (r.stayId === stayId ? { ...r, ...patch } : r)),
    );
  };

  const setPreview = (stayId: string, file: File) => {
    setPreviews((prev) => {
      const old = prev[stayId];
      if (old) URL.revokeObjectURL(old);
      return { ...prev, [stayId]: URL.createObjectURL(file) };
    });
  };

  const runOcr = async (
    row: GuestDocsRowDraft,
    file: File,
    hintKind: "passport" | "sdf",
  ) => {
    setBusyId(row.stayId);
    setPreview(row.stayId, file);
    let img: CompressedImage;
    try {
      img = await compressImageFile(file);
    } catch (err) {
      console.error("[GuestDocs] compress", err);
      toast.error(err instanceof Error ? err.message : "Could not read the photo");
      setBusyId(null);
      return;
    }
    const uploadKey = newIdempotencyKey();
    let sdfRef: string | undefined;
    try {
      const res = await hermesOcrDocument({
        mime: img.mime,
        dataBase64: img.dataBase64,
        hintKind,
        createDraft: false,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      sdfRef = hintKind === "sdf" ? res.data.ocr.sdfRef || undefined : undefined;
      patchRow(row.stayId, {
        guestName: res.data.ocr.fullName || row.guestName,
        passportOrCid: res.data.ocr.passportOrCid || row.passportOrCid,
        nationality: res.data.ocr.nationality || row.nationality,
      });
      if (hintKind === "sdf" && res.data.ocr.sdfRef) {
        toast.message(`SDF ref ${res.data.ocr.sdfRef} — review fields & Save`);
      } else {
        toast.success(
          res.data.simulated
            ? "OCR filled (simulated) — review photo & Save"
            : "OCR filled — review photo & Save",
        );
      }
    } catch (err) {
      console.error("[GuestDocs] OCR", err);
      toast.error(err instanceof Error ? err.message : "OCR failed");
    } finally {
      setBusyId(null);
      void uploadPhoto(row.stayId, hintKind, img, uploadKey, sdfRef);
    }
  };

  const saveRow = (row: GuestDocsRowDraft) => {
    void (async () => {
      setBusyId(row.stayId);
      try {
        const res = await onSaveRow(row);
        if (!res.ok) toast.error(res.error);
        else toast.success(`Saved · ${row.guestName || "guest"}`);
      } finally {
        setBusyId(null);
      }
    })();
  };

  const readyCount = drafts.filter((row) => {
    const live =
      stays.find((s) => s.id === row.stayId) ??
      (focusStay?.id === row.stayId ? focusStay : null);
    return (
      docsStatusForStay({
        passportOrCid: row.passportOrCid || live?.passportOrCid,
        guestName: row.guestName || live?.guestName,
        isDeferredPartyId: (id) => isDeferredPartyId(id),
      }) === "ok"
    );
  }).length;

  const openRow = drafts.find((d) => d.stayId === openStayId) ?? null;
  const openLive = openRow
    ? (stays.find((s) => s.id === openRow.stayId) ??
      (focusStay?.id === openRow.stayId ? focusStay : null))
    : null;
  const openPhotos = openRow ? (savedPhotos[openRow.stayId] ?? []) : [];
  const openPreview = openRow
    ? (previews[openRow.stayId] ?? openPhotos[0]?.thumbUrl)
    : undefined;
  const openBusy = openRow
    ? busyId === openRow.stayId || saveAllBusy
    : false;
  const openUploading = openRow ? uploading[openRow.stayId] === true : false;
  const openCompanion = openRow
    ? companionOpen[openRow.stayId] ||
      Boolean(openRow.companionName.trim()) ||
      Boolean(openRow.companionPassportOrCid.trim())
    : false;

  return (
    <div className="grid gap-3" data-testid="stayhub-guests-docs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <strong className="text-sm text-[var(--hos-ink)]">
            Guests &amp; Docs
          </strong>
          <p className="m-0 mt-0.5 text-[11px] leading-snug text-[var(--hos-ink-3)]">
            One line per room. Type passport / CID down the column. Open photo only when OCR is needed.
            {isGroupHub ? ` ${readyCount} of ${drafts.length} IDs ready.` : ""}
          </p>
        </div>
        {isGroupHub && drafts.length > 1 ? (
          <Button
            size="sm"
            className="hos-btn-ink !min-h-10 !rounded-xl !px-4"
            data-testid="stayhub-guests-save-all"
            disabled={saveAllBusy || busyId !== null}
            onClick={() => void onSaveAll()}
          >
            {saveAllBusy ? "Saving…" : "Save all"}
          </Button>
        ) : null}
      </div>

      <GuestRosterImportBar
        stays={drafts.map((row) => {
          const live =
            stays.find((s) => s.id === row.stayId) ??
            (focusStay?.id === row.stayId ? focusStay : null);
          return {
            stayId: row.stayId,
            confirmationNo: live?.confirmationNo ?? "",
            roomNumber: live?.roomNumber ?? null,
            guestName: row.guestName,
          };
        })}
        disabled={saveAllBusy || busyId !== null || scanBusy}
        applyLabel="Fill roster from file"
        onApply={(matches) => {
          onDraftsChange(applyRosterImportToDrafts(drafts, matches));
          toast.success("Roster filled — review IDs, then Save");
        }}
      />

      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          data-testid="stayhub-scan-queue"
          disabled={saveAllBusy || busyId !== null || scanBusy}
          onClick={() => scanInputRef.current?.click()}
        >
          {scanBusy ? "Scanning…" : "Scan queue"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          data-testid="stayhub-prereg-links"
          disabled={preregBusy}
          onClick={() => {
            void (async () => {
              setPreregBusy(true);
              setPreregNote(null);
              try {
                const urls: string[] = [];
                for (const row of drafts) {
                  const live =
                    stays.find((s) => s.id === row.stayId) ??
                    (focusStay?.id === row.stayId ? focusStay : null);
                  const bookingId = bookingIdForStay(live);
                  if (!bookingId) continue;
                  const res = await issueGuestPrereg(bookingId);
                  if (!res.ok) {
                    toast.error(res.error);
                    return;
                  }
                  urls.push(
                    `Rm ${live?.roomNumber ?? "—"} · ${guestPreregUrl(res.data.token)}`,
                  );
                }
                if (urls.length === 0) {
                  toast.error("Save the booking first so a pre-reg link can be issued");
                  return;
                }
                await navigator.clipboard.writeText(urls.join("\n"));
                const bookingIds = drafts
                  .map((row) => {
                    const live =
                      stays.find((s) => s.id === row.stayId) ??
                      (focusStay?.id === row.stayId ? focusStay : null);
                    return bookingIdForStay(live);
                  })
                  .filter((id): id is string => Boolean(id));
                const status = await listGuestPreregStatus(bookingIds);
                const submitted = status.ok
                  ? status.data.rows.filter((r) => r.submitted).length
                  : 0;
                setPreregNote(
                  `${urls.length} pre-reg link${urls.length === 1 ? "" : "s"} copied · ${submitted} already submitted`,
                );
                toast.success("Pre-reg links copied");
              } catch (err) {
                console.error("[StayHub] pre-reg issue failed", err);
                toast.error(err instanceof Error ? err.message : "Could not issue pre-reg links");
              } finally {
                setPreregBusy(false);
              }
            })();
          }}
        >
          {preregBusy ? "Issuing…" : "Copy pre-reg links"}
        </Button>
        <input
          ref={scanInputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          data-testid="stayhub-scan-queue-input"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length === 0) return;
            void (async () => {
              setScanBusy(true);
              const filled = new Set<string>();
              const nextQueue: typeof scanQueue = [];
              let nextDrafts = drafts;
              try {
                for (const file of files) {
                  const stayId = nextScanTargetStayId(
                    nextDrafts,
                    filled,
                    isDeferredPartyId,
                  );
                  if (!stayId) {
                    nextQueue.push({ name: file.name, stayId: null, status: "unmatched" });
                    continue;
                  }
                  const row = nextDrafts.find((d) => d.stayId === stayId);
                  if (!row) {
                    nextQueue.push({ name: file.name, stayId: null, status: "unmatched" });
                    continue;
                  }
                  setBusyId(stayId);
                  setPreview(stayId, file);
                  try {
                    const img = await compressImageFile(file);
                    const res = await hermesOcrDocument({
                      mime: img.mime,
                      dataBase64: img.dataBase64,
                      hintKind: "passport",
                      createDraft: false,
                    });
                    if (!res.ok) {
                      nextQueue.push({ name: file.name, stayId, status: "failed" });
                      toast.error(res.error);
                      continue;
                    }
                    nextDrafts = nextDrafts.map((d) =>
                      d.stayId === stayId
                        ? {
                            ...d,
                            guestName: res.data.ocr.fullName || d.guestName,
                            passportOrCid: res.data.ocr.passportOrCid || d.passportOrCid,
                            nationality: res.data.ocr.nationality || d.nationality,
                          }
                        : d,
                    );
                    onDraftsChange(nextDrafts);
                    filled.add(stayId);
                    nextQueue.push({ name: file.name, stayId, status: "done" });
                    void uploadPhoto(stayId, "passport", img, newIdempotencyKey());
                  } catch (err) {
                    console.error("[GuestDocs] scan queue", err);
                    nextQueue.push({ name: file.name, stayId, status: "failed" });
                    toast.error(err instanceof Error ? err.message : "OCR failed");
                  }
                }
                setScanQueue(nextQueue);
                toast.success("Scan queue finished — review IDs, then Save");
              } finally {
                setBusyId(null);
                setScanBusy(false);
              }
            })();
          }}
        />
      </div>
      {preregNote ? (
        <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">{preregNote}</p>
      ) : null}
      {scanQueue.length > 0 ? (
        <ul className="m-0 list-none space-y-1 p-0 text-[11px]" data-testid="stayhub-scan-queue-list">
          {scanQueue.map((item, i) => (
            <li key={`${item.name}-${i}`} className="text-[var(--hos-ink-2)]">
              {item.name} · {item.status}
              {item.stayId
                ? ` · Rm ${
                    (stays.find((s) => s.id === item.stayId) ?? focusStay)?.roomNumber ?? "—"
                  }`
                : ""}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
        <table className="w-full min-w-[640px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-ink)_3%,var(--hos-cell))] text-[10px] uppercase tracking-wide text-[var(--hos-ink-3)]">
              <th className="px-2 py-2">Room</th>
              <th className="px-2 py-2">Guest name</th>
              <th className="px-2 py-2">Passport / CID</th>
              <th className="px-2 py-2">Nationality</th>
              <th className="px-2 py-2">Status</th>
              <th className="px-2 py-2">Photo</th>
              <th className="px-2 py-2"> </th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((row) => {
              const live =
                stays.find((s) => s.id === row.stayId) ??
                (focusStay?.id === row.stayId ? focusStay : null);
              const status = docsStatusForStay({
                passportOrCid: row.passportOrCid || live?.passportOrCid,
                guestName: row.guestName || live?.guestName,
                isDeferredPartyId: (id) => isDeferredPartyId(id),
              });
              const busy = busyId === row.stayId || saveAllBusy;
              const photos = savedPhotos[row.stayId] ?? [];
              return (
                <tr
                  key={row.stayId}
                  data-testid={`stayhub-guest-row-${row.stayId}`}
                  className={`border-b border-[var(--hos-line)] ${
                    openStayId === row.stayId
                      ? "bg-[color-mix(in_srgb,var(--hos-primary)_7%,var(--hos-cell))]"
                      : "bg-[var(--hos-cell)]"
                  }`}
                >
                  <td className="px-2 py-2 align-middle">
                    <strong className="block font-mono text-[12px] text-[var(--hos-ink)]">
                      Rm {live?.roomNumber ?? "—"}
                    </strong>
                    <span className="text-[10px] text-[var(--hos-ink-3)]">
                      {live?.typeCode ?? ""}
                    </span>
                  </td>
                  <td className="px-2 py-2 align-middle">
                    <input
                      value={row.guestName}
                      onChange={(e) =>
                        patchRow(row.stayId, { guestName: e.target.value })
                      }
                      data-testid={`stayhub-guest-name-${row.stayId}`}
                      aria-label={`Guest name for room ${live?.roomNumber ?? row.stayId}`}
                      className="hos-input !min-h-9 !rounded-lg !text-[13px]"
                      autoComplete="name"
                    />
                  </td>
                  <td className="px-2 py-2 align-middle">
                    <input
                      value={row.passportOrCid}
                      onChange={(e) =>
                        patchRow(row.stayId, {
                          passportOrCid: e.target.value,
                        })
                      }
                      placeholder="Passport / CID"
                      data-testid={`stayhub-guest-cid-${row.stayId}`}
                      aria-label={`Passport or CID for room ${live?.roomNumber ?? row.stayId}`}
                      className="hos-input !min-h-9 !rounded-lg !font-mono !text-[13px]"
                      autoComplete="off"
                    />
                  </td>
                  <td className="px-2 py-2 align-middle">
                    <NationalityCombobox
                      data-testid={`stayhub-guest-nat-${row.stayId}`}
                      aria-label="Nationality"
                      value={row.nationality}
                      onChange={(nationality) =>
                        patchRow(row.stayId, { nationality })
                      }
                      className="hos-input !min-h-9 !rounded-lg !text-[16px] md:!text-[13px]"
                    />
                  </td>
                  <td className="px-2 py-2 align-middle">
                    <Badge
                      tone={
                        status === "ok"
                          ? "success"
                          : status === "deferred"
                            ? "vip"
                            : "danger"
                      }
                    >
                      {docsStatusLabel(status)}
                    </Badge>
                  </td>
                  <td className="px-2 py-2 align-middle">
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        className="!h-8 !rounded-full !px-2.5 text-[10px]"
                        onClick={() =>
                          setOpenStayId((cur) =>
                            cur === row.stayId ? null : row.stayId,
                          )
                        }
                      >
                        {photos.length > 0 || previews[row.stayId]
                          ? "View photo"
                          : "Add photo"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="!h-8 !rounded-full !px-2.5 text-[10px]"
                        onClick={() => {
                          setOpenStayId(row.stayId);
                          setCompanionOpen((p) => ({ ...p, [row.stayId]: true }));
                        }}
                      >
                        Companion
                      </Button>
                    </div>
                  </td>
                  <td className="px-2 py-2 align-middle">
                    <Button
                      size="sm"
                      className="hos-btn-ink !h-8 !rounded-full !px-2.5 text-[10px]"
                      data-testid={`stayhub-guest-save-${row.stayId}`}
                      disabled={busy}
                      onClick={() => saveRow(row)}
                    >
                      {busyId === row.stayId ? "Saving…" : "Save"}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {openRow ? (
        <div className="grid gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 sm:grid-cols-[7.5rem_1fr]">
          <div className="relative mx-auto aspect-[3/4] w-full max-w-[7.5rem] overflow-hidden rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] sm:mx-0">
            {openPreview ? (
              <img
                src={openPreview}
                alt="ID document preview"
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-[10px] text-[var(--hos-ink-3)]">
                <UserRound className="size-7 opacity-40" strokeWidth={1.5} />
                No photo yet
              </div>
            )}
            {openBusy ? (
              <div className="absolute inset-0 flex items-center justify-center bg-[rgba(15,23,42,0.45)]">
                <Loader2 className="size-6 animate-spin text-white" strokeWidth={2} />
              </div>
            ) : null}
          </div>
          <div className="grid gap-2">
            <strong className="text-[13px] text-[var(--hos-ink)]">
              Rm {openLive?.roomNumber ?? "—"} · {openRow.guestName || "guest"}
            </strong>
            <div className="flex flex-col gap-2 sm:flex-row">
              <DocCaptureButton
                stayId={openRow.stayId}
                kind="passport"
                useCamera={useCamera}
                disabled={openBusy}
                onFile={(file) => void runOcr(openRow, file, "passport")}
              />
              <DocCaptureButton
                stayId={openRow.stayId}
                kind="sdf"
                useCamera={useCamera}
                disabled={openBusy}
                onFile={(file) => void runOcr(openRow, file, "sdf")}
              />
            </div>
            {openUploading || openPhotos.length > 0 ? (
              <div
                className="flex flex-wrap items-center gap-1.5 text-[11px]"
                data-testid={`stayhub-doc-photos-${openRow.stayId}`}
              >
                {openUploading ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--hos-line)] px-2 py-0.5 text-[var(--hos-ink-3)]">
                    <Loader2 className="size-3 animate-spin" strokeWidth={2} />
                    Saving photo…
                  </span>
                ) : null}
                {openPhotos.slice(0, 4).map((p) => (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--hos-line)] bg-[var(--hos-canvas-2)] px-2 py-0.5 font-medium text-[var(--hos-ink-2)] hover:text-[var(--hos-ink)]"
                    title={`Saved ${new Date(p.createdAt).toLocaleString("en-GB")}${
                      p.originalBytes ? ` · from ${formatBytes(p.originalBytes)}` : ""
                    }`}
                  >
                    <CloudUpload className="size-3 text-[var(--hos-teal)]" strokeWidth={2} />
                    {p.kind === "sdf" ? "SDF" : "ID"}
                    {p.sdfRef ? ` ${p.sdfRef}` : ""} · {formatBytes(p.bytes)}
                  </a>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              className="justify-self-start text-[12px] font-semibold text-[var(--hos-primary)] underline-offset-2 hover:underline"
              onClick={() =>
                setCompanionOpen((p) => ({
                  ...p,
                  [openRow.stayId]: !openCompanion,
                }))
              }
            >
              {openCompanion ? "Hide companion" : "Add sharing companion"}
            </button>
            {openCompanion ? (
              <div className="grid gap-2 rounded-xl border border-dashed border-[var(--hos-line)] bg-[var(--hos-canvas-2)] p-2.5">
                <label className="grid gap-0.5 text-[11px] font-medium text-[var(--hos-ink-2)]">
                  Companion name
                  <input
                    value={openRow.companionName}
                    onChange={(e) =>
                      patchRow(openRow.stayId, {
                        companionName: e.target.value,
                      })
                    }
                    placeholder="Optional"
                    data-testid={`stayhub-companion-name-${openRow.stayId}`}
                    className="hos-input !min-h-10 !rounded-xl !text-[13px]"
                  />
                </label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="grid gap-0.5 text-[11px] font-medium text-[var(--hos-ink-2)]">
                    Companion ID
                    <input
                      value={openRow.companionPassportOrCid}
                      onChange={(e) =>
                        patchRow(openRow.stayId, {
                          companionPassportOrCid: e.target.value,
                        })
                      }
                      placeholder="Optional"
                      className="hos-input !min-h-10 !rounded-xl !font-mono !text-[13px]"
                    />
                  </label>
                  <label className="grid gap-0.5 text-[11px] font-medium text-[var(--hos-ink-2)]">
                    Nat.
                    <NationalityCombobox
                      data-testid={`stayhub-companion-nat-${openRow.stayId}`}
                      aria-label="Companion nationality"
                      value={openRow.companionNationality}
                      onChange={(companionNationality) =>
                        patchRow(openRow.stayId, { companionNationality })
                      }
                      placeholder="Click to pick · type to search"
                      className="hos-input !min-h-10 !rounded-xl !text-[16px] md:!text-[13px]"
                    />
                  </label>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
