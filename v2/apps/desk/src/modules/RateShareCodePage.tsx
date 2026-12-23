import { useEffect, useState, useTransition } from "react";
import { Navigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Button, GlassPanel, ModuleFrame } from "@hos-v2/ui";
import { openPublicSheet, unlockMouSheet, type PublicSheet } from "../lib/rate-share-remote";
import { RateSheetPrintView } from "./RateSheetPrintView";

const unlockKey = (code: string) => `hos-rate-share-unlock:${code}`;

type SavedUnlock = { contact: string; code: string };

function readSavedUnlock(code: string): SavedUnlock | null {
  try {
    const raw = sessionStorage.getItem(unlockKey(code));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedUnlock>;
    return typeof v.contact === "string" && typeof v.code === "string" ? { contact: v.contact, code: v.code } : null;
  } catch (err) {
    console.warn("[rate-share] saved unlock unreadable", err);
    return null;
  }
}

function saveUnlock(code: string, v: SavedUnlock): void {
  try {
    sessionStorage.setItem(unlockKey(code), JSON.stringify(v));
  } catch (err) {
    console.warn("[rate-share] sessionStorage unavailable", err);
  }
}

/** Old /r/:code links opened inside the desk SPA (local dev without the nginx proxy). */
export function RateShortLinkRedirect() {
  const { code = "" } = useParams<{ code: string }>();
  return <Navigate to={`/rates/s/${encodeURIComponent(code)}`} replace />;
}

export function RateShareCodePage() {
  const { code = "" } = useParams<{ code: string }>();
  const [state, setState] = useState<PublicSheet | { kind: "loading" }>({ kind: "loading" });
  const [gate, setGate] = useState<Extract<PublicSheet, { kind: "mou_gate" }> | null>(null);
  const [step, setStep] = useState<"verify" | "sign">("verify");
  const [contact, setContact] = useState("");
  const [otp, setOtp] = useState("");
  const [signer, setSigner] = useState("");
  const [formError, setFormError] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const first = await openPublicSheet(code);
      if (cancelled) return;
      if (first.kind === "mou_gate") {
        setGate(first);
        const saved = readSavedUnlock(code);
        if (saved && !first.locked) {
          const again = await unlockMouSheet(code, saved);
          if (cancelled) return;
          if (again.kind === "sheet") {
            setState(again);
            return;
          }
        }
      }
      setState(first);
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  const hotelName =
    state.kind === "sheet" ? state.propertyName : gate?.propertyName || "";

  useEffect(() => {
    if (!hotelName) return;
    const prev = document.title;
    document.title = `${hotelName} · Rate sheet`;
    return () => {
      document.title = prev;
    };
  }, [hotelName]);

  const submit = () => {
    setFormError("");
    if (step === "sign" && signer.trim().length < 2) {
      setFormError("Type your full name to accept");
      return;
    }
    startTransition(async () => {
      const res = await unlockMouSheet(code, {
        contact: contact.trim(),
        code: otp.trim(),
        signerName: step === "sign" ? signer.trim() : undefined,
      });
      if (res.kind === "needs_sign") {
        setStep("sign");
        return;
      }
      if (res.kind === "error") {
        setFormError(res.error);
        return;
      }
      if (res.kind === "sheet") {
        saveUnlock(code, { contact: contact.trim(), code: otp.trim() });
        if (res.signedBy) toast.success("MoU accepted", { description: res.signedBy });
        setState(res);
      }
    });
  };

  if (state.kind === "loading") {
    return (
      <ModuleFrame title="Rate sheet" description="Opening…">
        <div className="mx-auto h-[60vh] max-w-[210mm] animate-pulse rounded-xl bg-[var(--hos-cell)]" />
      </ModuleFrame>
    );
  }

  if (state.kind === "error") {
    return (
      <ModuleFrame title="Rate sheet" description="Link unavailable">
        <GlassPanel className="mx-auto max-w-md p-4">
          <p className="m-0 text-sm text-[var(--hos-ink)]">{state.error}</p>
        </GlassPanel>
      </ModuleFrame>
    );
  }

  if (state.kind === "mou_gate" || state.kind === "needs_sign") {
    const g = gate;
    return (
      <ModuleFrame
        title={g?.propertyName ? `${g.propertyName} · MoU rates` : "Confidential MoU rates"}
        description="Verify your agency, then accept the terms to view"
      >
        <GlassPanel className="mx-auto max-w-md space-y-3 p-4">
          {g?.agentName ? (
            <p className="m-0 text-[12px] text-[var(--hos-ink-3)]">
              Agency: <strong className="text-[var(--hos-ink)]">{g.agentName}</strong>
            </p>
          ) : null}
          {g?.locked ? (
            <p className="m-0 text-sm font-semibold text-[var(--hos-ruby,#ef4444)]">
              Too many wrong attempts — ask the hotel for a new link.
            </p>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <label className="flex flex-col gap-1 text-[11px]">
                <span className="text-[var(--hos-ink-3)]">
                  Email or phone on file{g?.contactHint ? ` (${g.contactHint})` : ""}
                </span>
                <input
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  disabled={step === "sign"}
                  autoComplete="email"
                  className="hos-cell rounded-lg px-2.5 py-2.5 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px]">
                <span className="text-[var(--hos-ink-3)]">6-digit code from the hotel</span>
                <input
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  disabled={step === "sign"}
                  inputMode="numeric"
                  className="hos-cell rounded-lg px-2.5 py-2.5 font-mono text-sm tracking-[0.3em]"
                />
              </label>
              {step === "sign" ? (
                <>
                  <p className="m-0 text-[12px] leading-relaxed text-[var(--hos-ink-2)]">
                    By accepting, you confirm these MoU rates are confidential, for your agency&apos;s bookings
                    only, and not for public redistribution. Your typed name and today&apos;s date are recorded.
                  </p>
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="text-[var(--hos-ink-3)]">Full name</span>
                    <input
                      value={signer}
                      onChange={(e) => setSigner(e.target.value)}
                      autoComplete="name"
                      className="hos-cell rounded-lg px-2.5 py-2.5 text-sm"
                    />
                  </label>
                </>
              ) : null}
              {formError ? (
                <p className="m-0 text-[12px] font-medium text-[var(--hos-ruby,#ef4444)]">{formError}</p>
              ) : null}
              <Button type="submit" size="sm" className="!min-h-11 w-full" disabled={pending}>
                {pending ? "Checking…" : step === "sign" ? "Accept & view rates" : "Verify"}
              </Button>
            </form>
          )}
        </GlassPanel>
      </ModuleFrame>
    );
  }

  const { pack } = state;
  return (
    <ModuleFrame
      title={state.propertyName}
      description={state.title.split(" · ").slice(1).join(" · ") || "Rate sheet"}
      actions={
        <Button size="sm" onClick={() => window.print()}>
          Print / Save PDF
        </Button>
      }
    >
      {state.signedBy ? (
        <GlassPanel className="mb-3 p-3">
          <p className="m-0 text-[12px] text-[var(--hos-ink-2)]">
            MoU accepted by <strong>{state.signedBy}</strong>
          </p>
        </GlassPanel>
      ) : null}
      <div className="overflow-x-auto bg-[var(--hos-canvas)] py-4">
        <RateSheetPrintView pack={pack} printRoot />
      </div>
    </ModuleFrame>
  );
}
