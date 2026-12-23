import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import { ALLERGY_TAGS, DIET_TAGS, DIET_TAG_LABEL, normalizeClockTime, type DietTag } from "@hos-v2/domain";
import { newIdempotencyKey } from "../../lib/api";
import { useCommercialStore } from "../../lib/commercial-store";
import { useFrontOfficeStore, type Stay } from "../../lib/front-office-store";
import type { StayLogisticsPatch } from "../../lib/stay-logistics-remote";
import { FIELD_CLASS, RegistryPickField } from "./RegistryPickField";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Draft = {
  guideRegistryId: string | null;
  guideName: string;
  guidePhone: string;
  guideLicense: string;
  driverRegistryId: string | null;
  driverName: string;
  driverPhone: string;
  vehicleRegistryId: string | null;
  vehiclePlate: string;
  arrivalTime: string;
  arrivalFlight: string;
  pickupPoint: string;
  departureTime: string;
  departureFlight: string;
  dietTags: DietTag[];
  allergyNote: string;
  agentId: string | null;
  agencyName: string;
  adults: string;
  children: string;
  guestPhone: string;
  vip: boolean;
};

function draftFrom(stay: Stay): Draft {
  const lg = stay.logistics;
  return {
    guideRegistryId: lg?.guideRegistryId ?? null,
    guideName: lg?.guideName ?? "",
    guidePhone: lg?.guidePhone ?? "",
    guideLicense: lg?.guideLicense ?? "",
    driverRegistryId: lg?.driverRegistryId ?? null,
    driverName: lg?.driverName ?? "",
    driverPhone: lg?.driverPhone ?? "",
    vehicleRegistryId: lg?.vehicleRegistryId ?? null,
    vehiclePlate: lg?.vehiclePlate ?? "",
    arrivalTime: lg?.arrivalTime ?? "",
    arrivalFlight: lg?.arrivalFlight ?? "",
    pickupPoint: lg?.pickupPoint ?? "",
    departureTime: lg?.departureTime ?? "",
    departureFlight: lg?.departureFlight ?? "",
    dietTags: (lg?.dietTags ?? []).filter((t): t is DietTag => (DIET_TAGS as readonly string[]).includes(t)),
    allergyNote: lg?.allergyNote ?? "",
    agentId: lg?.agentId ?? null,
    agencyName: lg?.agencyName ?? stay.agencyName ?? "",
    adults: stay.adults != null ? String(stay.adults) : "",
    children: stay.children != null ? String(stay.children) : "",
    guestPhone: stay.guestPhone ?? "",
    vip: stay.vip,
  };
}

/** Raw digits only while typing (no live formatting). */
function digits(v: string, max = 2): string {
  return v.replace(/\D/g, "").slice(0, max);
}

function paxValue(v: string): number | null {
  if (!v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(20, Math.max(0, Math.trunc(n))) : null;
}

function tripPatch(d: Draft): StayLogisticsPatch {
  return {
    guideRegistryId: d.guideRegistryId,
    guideName: d.guideName,
    guidePhone: d.guidePhone,
    guideLicense: d.guideLicense,
    driverRegistryId: d.driverRegistryId,
    driverName: d.driverName,
    driverPhone: d.driverPhone,
    vehicleRegistryId: d.vehicleRegistryId,
    vehiclePlate: d.vehiclePlate,
    arrivalTime: d.arrivalTime,
    arrivalFlight: d.arrivalFlight,
    pickupPoint: d.pickupPoint,
    departureTime: d.departureTime,
    departureFlight: d.departureFlight,
    agentId: d.agentId,
    agencyName: d.agencyName,
  };
}

function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
        {label}
      </span>
      {children}
    </label>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-2">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">{title}</p>
        {hint ? <p className="m-0 text-[10px] text-[var(--hos-ink-3)]">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function StayTripPanel({ stay, party, canEdit }: { stay: Stay; party: Stay[]; canEdit: boolean }) {
  const updateStayLogistics = useFrontOfficeStore((s) => s.updateStayLogistics);
  const agents = useCommercialStore((s) => s.agents);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(stay));
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"room" | "party" | null>(null);
  const [saveKey, setSaveKey] = useState(() => newIdempotencyKey());

  const syncSig = `${stay.id}|${stay.logistics?.version ?? 0}|${stay.adults ?? ""}|${stay.children ?? ""}|${stay.vip}|${stay.guestPhone}`;
  useEffect(() => {
    if (dirty) return;
    setDraft(draftFrom(stay));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resync only when server truth changes
  }, [syncSig]);
  useEffect(() => {
    setDirty(false);
    setDraft(draftFrom(stay));
    setSaveKey(newIdempotencyKey());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- new stay opened
  }, [stay.id]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setDirty(true);
  };

  const timeErr = useMemo(() => {
    for (const [label, v] of [
      ["Arrival time", draft.arrivalTime],
      ["Departure time", draft.departureTime],
    ] as const) {
      if (v.trim() && !normalizeClockTime(v)) return `${label} must be HH:MM`;
    }
    return null;
  }, [draft.arrivalTime, draft.departureTime]);

  const partyOthers = party.filter((p) => p.id !== stay.id);
  const disabled = !canEdit || pending || busy != null;

  const run = (scope: "room" | "party") => {
    if (timeErr) {
      toast.error(timeErr);
      return;
    }
    const ids = scope === "party" ? party.map((p) => p.id) : [stay.id];
    const key = saveKey;
    setBusy(scope);
    start(async () => {
      const res =
        scope === "party"
          ? await updateStayLogistics(ids, { logistics: tripPatch(draft) }, key)
          : await updateStayLogistics(
              ids,
              {
                logistics: { ...tripPatch(draft), dietTags: draft.dietTags, allergyNote: draft.allergyNote },
                adults: paxValue(draft.adults),
                children: paxValue(draft.children),
                guestPhone: draft.guestPhone,
                vip: draft.vip,
              },
              key,
            );
      setBusy(null);
      if (!res.ok) {
        toast.error("Trip & diet not saved", { description: res.error });
        return;
      }
      setSaveKey(newIdempotencyKey());
      setDirty(false);
      toast.success(
        scope === "party" ? `Trip applied to ${res.count} rooms` : "Trip & diet saved",
        { description: "Print Studio sheets now read these details" },
      );
    });
  };

  const toggleDiet = (t: DietTag) => {
    set("dietTags", draft.dietTags.includes(t) ? draft.dietTags.filter((x) => x !== t) : [...draft.dietTags, t]);
  };

  const unsynced = !stay.apiBookingId;

  return (
    <div className="grid gap-2" data-testid="stayhub-trip-panel">
      {unsynced ? (
        <p className="m-0 rounded-lg border border-[var(--hos-line)] px-2.5 py-2 text-[11px] text-[var(--hos-ink-2)]">
          This stay is not synced to the server yet — trip details can be saved once it syncs.
        </p>
      ) : null}

      <Section title="Guide · driver · vehicle" hint="Search the registry or type a name">
        <div className="grid gap-2 sm:grid-cols-3">
          <RegistryPickField
            kind="guide"
            label="Guide"
            testId="stayhub-trip-guide"
            value={draft.guideName}
            linked={Boolean(draft.guideRegistryId)}
            disabled={disabled}
            onText={(v) => {
              set("guideName", v);
              set("guideRegistryId", null);
            }}
            onPick={(p) => {
              setDraft((d) => ({
                ...d,
                guideRegistryId: p.id,
                guideName: p.displayName,
                guidePhone: p.phone ?? d.guidePhone,
                guideLicense: p.licenseNo ?? d.guideLicense,
              }));
              setDirty(true);
            }}
          />
          <Field label="Guide phone">
            <input className={FIELD_CLASS} value={draft.guidePhone} disabled={disabled} inputMode="tel" onChange={(e) => set("guidePhone", e.target.value)} />
          </Field>
          <Field label="Guide licence">
            <input className={FIELD_CLASS} value={draft.guideLicense} disabled={disabled} onChange={(e) => set("guideLicense", e.target.value)} />
          </Field>
          <RegistryPickField
            kind="driver"
            label="Driver"
            value={draft.driverName}
            linked={Boolean(draft.driverRegistryId)}
            disabled={disabled}
            onText={(v) => {
              set("driverName", v);
              set("driverRegistryId", null);
            }}
            onPick={(p) => {
              setDraft((d) => ({ ...d, driverRegistryId: p.id, driverName: p.displayName, driverPhone: p.phone ?? d.driverPhone }));
              setDirty(true);
            }}
          />
          <Field label="Driver phone">
            <input className={FIELD_CLASS} value={draft.driverPhone} disabled={disabled} inputMode="tel" onChange={(e) => set("driverPhone", e.target.value)} />
          </Field>
          <RegistryPickField
            kind="vehicle"
            label="Vehicle plate"
            value={draft.vehiclePlate}
            linked={Boolean(draft.vehicleRegistryId)}
            disabled={disabled}
            onText={(v) => {
              set("vehiclePlate", v.toUpperCase());
              set("vehicleRegistryId", null);
            }}
            onPick={(p) => {
              setDraft((d) => ({ ...d, vehicleRegistryId: p.id, vehiclePlate: p.plate || p.displayName }));
              setDirty(true);
            }}
          />
        </div>
      </Section>

      <Section title="Arrival · departure">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Field label="Arrive (HH:MM)">
            <input data-testid="stayhub-trip-arrival-time" className={FIELD_CLASS} value={draft.arrivalTime} disabled={disabled} placeholder="14:30" inputMode="numeric" onChange={(e) => set("arrivalTime", e.target.value.replace(/[^\d:.]/g, "").slice(0, 5))} />
          </Field>
          <Field label="Arrival flight">
            <input className={FIELD_CLASS} value={draft.arrivalFlight} disabled={disabled} placeholder="KB 540" onChange={(e) => set("arrivalFlight", e.target.value.toUpperCase())} />
          </Field>
          <Field label="Pickup point">
            <input className={FIELD_CLASS} value={draft.pickupPoint} disabled={disabled} placeholder="Paro airport" onChange={(e) => set("pickupPoint", e.target.value)} />
          </Field>
          <Field label="Depart (HH:MM)">
            <input className={FIELD_CLASS} value={draft.departureTime} disabled={disabled} placeholder="09:00" inputMode="numeric" onChange={(e) => set("departureTime", e.target.value.replace(/[^\d:.]/g, "").slice(0, 5))} />
          </Field>
          <Field label="Departure flight">
            <input className={FIELD_CLASS} value={draft.departureFlight} disabled={disabled} onChange={(e) => set("departureFlight", e.target.value.toUpperCase())} />
          </Field>
        </div>
        {timeErr ? <p className="m-0 mt-1 text-[11px] text-[var(--hos-ruby)]">{timeErr}</p> : null}
      </Section>

      <Section title="Agency">
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Tour operator">
            <select
              className={FIELD_CLASS}
              disabled={disabled}
              value={draft.agentId ?? ""}
              onChange={(e) => {
                const a = agents.find((x) => x.id === e.target.value);
                setDraft((d) => ({ ...d, agentId: a && UUID_RE.test(a.id) ? a.id : null, agencyName: a ? a.name : d.agencyName }));
                setDirty(true);
              }}
            >
              <option value="">— Not linked —</option>
              {agents
                .filter((a) => a.active && UUID_RE.test(a.id))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.code}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Agency name on paper">
            <input className={FIELD_CLASS} value={draft.agencyName} disabled={disabled} onChange={(e) => set("agencyName", e.target.value)} />
          </Field>
        </div>
      </Section>

      <Section title="This room · guests & diet" hint={`Room ${stay.roomNumber ?? "unassigned"}`}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Field label="Adults">
            <input data-testid="stayhub-trip-adults" className={FIELD_CLASS} value={draft.adults} disabled={disabled} inputMode="numeric" placeholder="2" onChange={(e) => set("adults", digits(e.target.value))} />
          </Field>
          <Field label="Children">
            <input className={FIELD_CLASS} value={draft.children} disabled={disabled} inputMode="numeric" placeholder="0" onChange={(e) => set("children", digits(e.target.value))} />
          </Field>
          <Field label="Guest phone">
            <input className={FIELD_CLASS} value={draft.guestPhone} disabled={disabled} inputMode="tel" onChange={(e) => set("guestPhone", e.target.value)} />
          </Field>
          <label className="flex items-end gap-2 pb-1.5 text-[12px] font-medium text-[var(--hos-ink)]">
            <input type="checkbox" checked={draft.vip} disabled={disabled} onChange={(e) => set("vip", e.target.checked)} />
            VIP guest
          </label>
        </div>
        <p className="m-0 mt-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">Dietary needs</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {DIET_TAGS.map((t) => {
            const on = draft.dietTags.includes(t);
            const allergy = ALLERGY_TAGS.has(t);
            return (
              <button
                key={t}
                type="button"
                disabled={disabled}
                aria-pressed={on}
                onClick={() => toggleDiet(t)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  on
                    ? allergy
                      ? "border-[var(--hos-ruby)] bg-[color-mix(in_srgb,var(--hos-ruby)_12%,transparent)] text-[var(--hos-ruby)]"
                      : "border-[var(--hos-emerald)] bg-[color-mix(in_srgb,var(--hos-emerald)_12%,transparent)] text-[var(--hos-emerald)]"
                    : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                }`}
              >
                {DIET_TAG_LABEL[t]}
              </button>
            );
          })}
        </div>
        <Field label="Allergy / kitchen note" className="mt-2">
          <input className={FIELD_CLASS} value={draft.allergyNote} disabled={disabled} maxLength={300} placeholder="e.g. no cashew in curries" onChange={(e) => set("allergyNote", e.target.value)} />
        </Field>
      </Section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {dirty ? <span className="mr-auto text-[11px] text-[var(--hos-ink-3)]">Unsaved changes</span> : null}
        {dirty ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy != null}
            onClick={() => {
              setDraft(draftFrom(stay));
              setDirty(false);
            }}
          >
            Discard
          </Button>
        ) : null}
        {partyOthers.length > 0 ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled || unsynced}
            onClick={() => run("party")}
            data-testid="stayhub-trip-apply-party"
          >
            {busy === "party" ? "Applying…" : `Apply guide, vehicle & times to all ${party.length} rooms`}
          </Button>
        ) : null}
        <Button size="sm" disabled={disabled || unsynced || !dirty} onClick={() => run("room")} data-testid="stayhub-trip-save">
          {busy === "room" ? "Saving…" : "Save trip & diet"}
        </Button>
      </div>
    </div>
  );
}
