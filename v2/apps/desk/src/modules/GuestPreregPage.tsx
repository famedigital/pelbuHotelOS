/**
 * Guest pre-registration — /prereg/{token}
 * Token is the capability. Guest fills ID before arrival; desk StayHub stays the editor.
 */
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { apiAbsoluteUrl } from "../lib/api";

type PreregOpen = {
  propertyName: string;
  confirmationNo: string;
  checkIn: string;
  checkOut: string;
  guestName: string;
  passportOrCid: string;
  nationality: string;
  companionName: string;
  companionPassportOrCid: string;
  companionNationality: string;
  submitted: boolean;
  expired: boolean;
  closed: boolean;
};

type ApiBody<T> = { ok: boolean; data?: T; error?: string };

async function readBody<T>(res: Response): Promise<ApiBody<T>> {
  try {
    return (await res.json()) as ApiBody<T>;
  } catch {
    return { ok: false, error: "Could not read the hotel reply" };
  }
}

function newKey(): string {
  return crypto.randomUUID();
}

export function GuestPreregPage() {
  const { token = "" } = useParams();
  const [data, setData] = useState<PreregOpen | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [guestName, setGuestName] = useState("");
  const [passportOrCid, setPassportOrCid] = useState("");
  const [nationality, setNationality] = useState("");
  const [companionName, setCompanionName] = useState("");
  const [companionPassportOrCid, setCompanionPassportOrCid] = useState("");
  const [companionNationality, setCompanionNationality] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        apiAbsoluteUrl(`/v1/guest/prereg/${encodeURIComponent(token)}`).toString(),
      );
      const body = await readBody<PreregOpen>(res);
      if (!res.ok || !body.ok || !body.data) {
        setLoadError(body.error || "This pre-registration link is not valid");
        return;
      }
      setLoadError(null);
      setData(body.data);
      setGuestName(body.data.guestName);
      setPassportOrCid(body.data.passportOrCid);
      setNationality(body.data.nationality);
      setCompanionName(body.data.companionName);
      setCompanionPassportOrCid(body.data.companionPassportOrCid);
      setCompanionNationality(body.data.companionNationality);
      setDone(body.data.submitted);
    } catch (err) {
      console.error("[guest-prereg] load failed", err);
      setLoadError(err instanceof Error ? err.message : "Network error");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    if (!guestName.trim()) {
      setFormError("Guest name is required");
      return;
    }
    if (passportOrCid.trim().length < 4) {
      setFormError("Passport / CID must be at least 4 characters");
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const res = await fetch(
        apiAbsoluteUrl(`/v1/guest/prereg/${encodeURIComponent(token)}`).toString(),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guestName: guestName.trim(),
            passportOrCid: passportOrCid.trim(),
            nationality: nationality.trim() || undefined,
            companionName: companionName.trim() || undefined,
            companionPassportOrCid: companionPassportOrCid.trim() || undefined,
            companionNationality: companionNationality.trim() || undefined,
            idempotencyKey: newKey(),
          }),
        },
      );
      const body = await readBody<{ idempotent: boolean }>(res);
      if (!res.ok || !body.ok) {
        setFormError(body.error || "Could not save pre-registration");
        return;
      }
      setDone(true);
    } catch (err) {
      console.error("[guest-prereg] submit failed", err);
      setFormError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const field =
    "mt-1 block w-full rounded-xl border border-[#d8cbb8] bg-white px-3 py-2.5 text-[16px] text-[#2a2118] outline-none focus:border-[#8a5a20]";

  return (
    <div className="min-h-screen bg-[#f6efe4] px-4 py-8 text-[#2a2118]">
      <div className="mx-auto w-full max-w-md rounded-2xl border border-[#e4d7c4] bg-[#fffaf3] p-5 shadow-sm">
        <p className="m-0 text-[11px] font-bold uppercase tracking-[0.14em] text-[#8a5a20]">
          Guest pre-registration
        </p>
        {loadError ? (
          <p className="mt-3 text-sm text-[#9b2c2c]">{loadError}</p>
        ) : !data ? (
          <p className="mt-3 text-sm text-[#6b5b4a]">Loading your stay…</p>
        ) : (
          <>
            <h1 className="mt-2 text-xl font-bold">{data.propertyName}</h1>
            <p className="mt-1 text-sm text-[#6b5b4a]">
              {data.confirmationNo} · {data.checkIn} → {data.checkOut}
            </p>
            {data.expired || data.closed ? (
              <p className="mt-4 text-sm text-[#9b2c2c]">
                {data.expired
                  ? "This pre-registration link has expired. Please contact the front desk."
                  : "This stay is closed for pre-registration."}
              </p>
            ) : done ? (
              <p className="mt-4 text-sm text-[#0f6b3c]">
                Thank you. The front desk has your passport / CID for arrival.
              </p>
            ) : (
              <form
                className="mt-4 grid gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
              >
                <label className="text-xs font-semibold">
                  Guest name
                  <input className={field} value={guestName} onChange={(e) => setGuestName(e.target.value)} autoComplete="name" />
                </label>
                <label className="text-xs font-semibold">
                  Passport / CID
                  <input className={field} value={passportOrCid} onChange={(e) => setPassportOrCid(e.target.value)} autoComplete="off" />
                </label>
                <label className="text-xs font-semibold">
                  Nationality
                  <input className={field} value={nationality} onChange={(e) => setNationality(e.target.value)} />
                </label>
                <label className="text-xs font-semibold">
                  Companion name (optional)
                  <input className={field} value={companionName} onChange={(e) => setCompanionName(e.target.value)} />
                </label>
                <label className="text-xs font-semibold">
                  Companion passport / CID
                  <input className={field} value={companionPassportOrCid} onChange={(e) => setCompanionPassportOrCid(e.target.value)} />
                </label>
                <label className="text-xs font-semibold">
                  Companion nationality
                  <input className={field} value={companionNationality} onChange={(e) => setCompanionNationality(e.target.value)} />
                </label>
                {formError ? <p className="m-0 text-sm text-[#9b2c2c]">{formError}</p> : null}
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-11 rounded-xl bg-[#8a5a20] px-4 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {busy ? "Saving…" : "Submit to front desk"}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
