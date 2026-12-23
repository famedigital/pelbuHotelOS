import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Building2, X } from "lucide-react";
import { toast } from "sonner";
import { writeHotelGate } from "../lib/auth-session";
import { readDeskProperty, writeDeskSession } from "../lib/desk-session";
import {
  fetchAuthProperties,
  switchHotelWithOwnerPin,
  type AuthProperty,
} from "../lib/pin-auth-api";

type Props = { onClose: () => void };

/** Owner-only hotel switch: pick another org hotel, then that hotel's owner PIN. */
export function SwitchHotelPanel({ onClose }: Props) {
  const current = readDeskProperty();
  const [hotels, setHotels] = useState<AuthProperty[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [targetId, setTargetId] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const pinRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchAuthProperties(ctrl.signal)
      .then((rows) => {
        if (ctrl.signal.aborted) return;
        const others = rows.filter((r) => r.id !== current?.id);
        setHotels(others);
        if (others.length === 1) setTargetId(others[0]!.id);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        console.error("[switch-hotel] property list failed", err);
        setLoadError(err instanceof Error ? err.message : "Could not load hotels");
      });
    return () => ctrl.abort();
  }, [current?.id]);

  useEffect(() => {
    if (targetId) pinRef.current?.focus();
  }, [targetId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, pending]);

  const submit = () => {
    if (pending) return;
    if (!targetId) {
      setError("Pick a hotel");
      return;
    }
    if (!/^\d{4,8}$/.test(pin)) {
      setError("Enter the 4–8 digit owner PIN");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await switchHotelWithOwnerPin({ propertyId: targetId, pin });
      if (!res.ok) {
        setPin("");
        setError(res.error);
        toast.error("Hotel not switched", { description: res.error });
        return;
      }
      const { data } = res;
      writeHotelGate(data.hotelToken, {
        id: data.property.id,
        slug: data.property.slug,
        name: data.property.name,
        roomCount: data.property.roomCount,
      });
      writeDeskSession(
        data.token,
        {
          id: data.staff.id,
          fullName: data.staff.fullName,
          deskRole: data.staff.deskRole,
          employeeCode: data.staff.employeeCode,
          homeRoute: data.homeRoute,
        },
        { id: data.property.id, slug: data.property.slug, name: data.property.name },
      );
      toast.success(`Switched to ${data.property.name}`);
      /* Full reload drops every in-memory store of the previous hotel. */
      window.location.assign(data.homeRoute || "/owner");
    });
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="switch-hotel-title"
        data-testid="switch-hotel-panel"
        className="w-full max-w-sm rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-surface)] p-5 shadow-xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="switch-hotel-title" className="m-0 text-[16px] font-medium text-[var(--hos-ink)]">
              Switch hotel
            </h2>
            <p className="m-0 mt-1 text-[12px] text-[var(--hos-ink-3)]">
              Now in {current?.name ?? "this hotel"}. The owner PIN of the next hotel signs you in there.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={pending}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--hos-ink-3)] hover:bg-[var(--hos-canvas-2)]"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {loadError ? (
          <p className="m-0 rounded-xl border border-[var(--hos-line)] p-3 text-[12px] text-[var(--hos-ruby)]">
            {loadError}
          </p>
        ) : hotels === null ? (
          <div className="grid gap-2" aria-busy="true" aria-label="Loading hotels">
            {[0, 1].map((i) => (
              <div key={i} className="h-11 rounded-xl bg-[var(--hos-canvas-2)]" />
            ))}
          </div>
        ) : hotels.length === 0 ? (
          <p className="m-0 rounded-xl border border-[var(--hos-line)] p-3 text-[12px] text-[var(--hos-ink-3)]">
            Your organization has no other hotel yet.
          </p>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <div role="radiogroup" aria-label="Hotel" className="flex flex-col gap-2">
              {hotels.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  role="radio"
                  aria-checked={targetId === h.id}
                  data-testid={`switch-hotel-${h.slug}`}
                  onClick={() => {
                    setTargetId(h.id);
                    setError(null);
                  }}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-[13px] transition-colors ${
                    targetId === h.id
                      ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_8%,transparent)] text-[var(--hos-ink)]"
                      : "border-[var(--hos-line)] text-[var(--hos-ink-2)] hover:text-[var(--hos-ink)]"
                  }`}
                >
                  <Building2 className="size-4 text-[var(--hos-ink-3)]" strokeWidth={1.5} aria-hidden />
                  <span className="flex-1 font-medium">{h.name}</span>
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-[12px] text-[var(--hos-ink-3)]">
              Owner PIN
              <input
                ref={pinRef}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                value={pin}
                data-testid="switch-hotel-pin"
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/g, ""));
                  setError(null);
                }}
                className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2.5 font-mono text-[16px] tracking-[0.3em] text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)]"
              />
            </label>
            {error ? (
              <p role="alert" className="m-0 text-[12px] text-[var(--hos-ruby)]">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={pending || !targetId || pin.length < 4}
              data-testid="switch-hotel-submit"
              className="rounded-xl bg-[var(--hos-primary)] px-4 py-2.5 text-[13px] font-medium text-white disabled:opacity-50"
            >
              {pending ? "Checking PIN…" : "Switch hotel"}
            </button>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
