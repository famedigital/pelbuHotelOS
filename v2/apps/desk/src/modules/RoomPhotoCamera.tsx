import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";

type Shot = { id: string; file: File; url: string };

function stopStream(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}

async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser cannot open the camera");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "OverconstrainedError" || name === "NotFoundError") {
      return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
    throw err;
  }
}

function cameraErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was blocked. Allow camera access and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found on this device.";
  }
  if (name === "NotReadableError") return "The camera is already in use.";
  return err instanceof Error ? err.message : "Camera could not start";
}

async function captureFrame(video: HTMLVideoElement): Promise<File> {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) throw new Error("Camera is still starting — wait a moment");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("Canvas 2D unavailable for camera capture");
  g.drawImage(video, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Camera capture produced no image"))),
      "image/jpeg",
      0.86,
    ),
  );
  return new File([blob], `room-${Date.now()}.jpg`, { type: "image/jpeg" });
}

/** In-panel camera: click several shots, then hand the files back for upload. */
export function RoomPhotoCamera(props: {
  categoryLabel: string;
  remaining: number;
  onCancel: () => void;
  onDone: (files: File[]) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const shotsRef = useRef<Shot[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  shotsRef.current = shots;
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(true);
  const [snapping, setSnapping] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setStarting(true);
    setError("");
    void openCamera()
      .then((stream) => {
        if (cancelled) {
          stopStream(stream);
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          void video.play().catch((err: unknown) => {
            console.error("[room-photo-camera] preview play failed", err);
          });
        }
      })
      .catch((err: unknown) => {
        console.error("[room-photo-camera] start failed", err);
        if (!cancelled) setError(cameraErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setStarting(false);
      });
    return () => {
      cancelled = true;
      stopStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream || error) return;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
      void video.play().catch((err: unknown) => {
        console.error("[room-photo-camera] preview play failed", err);
      });
    }
  }, [error, starting, ready]);

  useEffect(() => {
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      for (const shot of shotsRef.current) URL.revokeObjectURL(shot.url);
    };
  }, [props.onCancel]);

  const remaining = Math.max(0, props.remaining - shots.length);

  const snap = async () => {
    if (!ready || snapping || remaining <= 0) return;
    const video = videoRef.current;
    if (!video) return;
    setSnapping(true);
    try {
      const file = await captureFrame(video);
      const url = URL.createObjectURL(file);
      setShots((cur) => [...cur, { id: crypto.randomUUID(), file, url }]);
    } catch (err) {
      console.error("[room-photo-camera] capture failed", err);
      toast.error("Photo not taken", { description: err instanceof Error ? err.message : "Try again" });
    } finally {
      setSnapping(false);
    }
  };

  const dropShot = (id: string) => {
    setShots((cur) => {
      const hit = cur.find((s) => s.id === id);
      if (hit) URL.revokeObjectURL(hit.url);
      return cur.filter((s) => s.id !== id);
    });
  };

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      className="absolute inset-0 z-30 flex flex-col gap-3 overflow-y-auto rounded-[inherit] bg-[var(--hos-canvas)] p-3 pb-24 outline-none md:pb-3"
      role="dialog"
      aria-modal="true"
      aria-label={`Camera · ${props.categoryLabel}`}
    >
      <div className="flex items-center justify-between gap-2">
        <strong className="text-sm">Camera · {props.categoryLabel}</strong>
        <button
          type="button"
          onClick={props.onCancel}
          aria-label="Close camera"
          className="rounded-md p-1 text-[var(--hos-muted)] hover:bg-[var(--hos-cell)] hover:text-[var(--hos-ink)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="m-0 text-[11px] text-[var(--hos-muted)]">
        Click as many photos as you need, then save them together. {remaining} {remaining === 1 ? "slot" : "slots"} left.
      </p>
      <div className="relative min-h-48 flex-1 overflow-hidden rounded-lg border border-[var(--hos-line)] bg-black">
        {error ? (
          <div className="flex h-full min-h-48 items-center justify-center p-4 text-center text-xs text-white">
            {error}
          </div>
        ) : (
          <video
            ref={videoRef}
            className="h-full w-full object-cover"
            autoPlay
            muted
            playsInline
            onLoadedMetadata={() => setReady(true)}
            onCanPlay={() => setReady(true)}
          />
        )}
        {starting ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-white">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
            Opening camera…
          </div>
        ) : null}
      </div>
      {shots.length > 0 ? (
        <div className="flex gap-2 overflow-x-auto pb-1 hos-scrollbar-slim">
          {shots.map((shot, i) => (
            <figure key={shot.id} className="relative m-0 h-16 w-20 shrink-0 overflow-hidden rounded-md border border-[var(--hos-line)]">
              <img src={shot.url} alt={`Shot ${i + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => dropShot(shot.id)}
                aria-label={`Discard shot ${i + 1}`}
                className="absolute right-0.5 top-0.5 rounded bg-black/70 p-0.5 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </figure>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={!ready || snapping || remaining <= 0 || Boolean(error)} onClick={() => void snap()}>
          {snapping ? "Taking…" : remaining <= 0 ? "No slots left" : `Take photo (${shots.length})`}
        </Button>
        <Button
          size="sm"
          disabled={shots.length === 0}
          onClick={() => props.onDone(shots.map((s) => s.file))}
        >
          <Camera className="mr-1 h-3.5 w-3.5" aria-hidden />
          Save {shots.length} {shots.length === 1 ? "photo" : "photos"}
        </Button>
      </div>
    </div>
  );
}
