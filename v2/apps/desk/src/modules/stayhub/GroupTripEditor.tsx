import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import { newIdempotencyKey } from "../../lib/api";
import { useFrontOfficeStore, type Stay } from "../../lib/front-office-store";
import type { StayLogisticsPatch } from "../../lib/stay-logistics-remote";
import { FIELD_CLASS, RegistryPickField } from "./RegistryPickField";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Server caps one stay.updateLogistics call at 60 bookings. */
const MAX_ROOMS_PER_SAVE = 60;

type Crew = {
  guideRegistryId: string | null;
  guideName: string;
  guidePhone: string;
  guideLicense: string;
  driverRegistryId: string | null;
  driverName: string;
  driverPhone: string;
  vehicleRegistryId: string | null;
  vehiclePlate: string;
};

function crewFrom(members: Stay[]): Crew {
  const lg =
    members.find((m) => m.logistics?.guideName || m.logistics?.driverName || m.logistics?.vehiclePlate)
      ?.logistics ?? null;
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
  };
}

function crewSig(m: Stay): string {
  const lg = m.logistics;
  return [lg?.guideName ?? "", lg?.driverName ?? "", lg?.vehiclePlate ?? ""].join("|").toLowerCase();
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
        {label}
      </span>
      {children}
    </label>
  );
}

/** Set one guide, driver and vehicle for every room in a tour group (server: stay.updateLogistics, atomic). */
export function GroupTripEditor({ members, canEdit }: { members: Stay[]; canEdit: boolean }) {
  const updateStayLogistics = useFrontOfficeStore((s) => s.updateStayLogistics);
  const targets = useMemo(
    () => members.filter((m) => !["cancelled", "no_show"].includes(m.status)),
    [members],
  );
  const synced = targets.filter((m) => m.apiBookingId && UUID_RE.test(m.apiBookingId));
  const unsyncedCount = targets.length - synced.length;

  const serverSig = targets
    .map(
      (m) =>
        `${m.id}:${m.logistics?.version ?? 0}:${m.logistics?.guideName ?? ""}:${m.logistics?.driverName ?? ""}:${m.logistics?.vehiclePlate ?? ""}`,
    )
    .join(",");
  const [draft, setDraft] = useState<Crew>(() => crewFrom(targets));
  const [dirty, setDirty] = useState(false);
  const [saveKey, setSaveKey] = useState(() => newIdempotencyKey());
  const [pending, start] = useTransition();

  useEffect(() => {
    if (dirty) return;
    setDraft(crewFrom(targets));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resync only when server truth changes
  }, [serverSig]);

  const mixed = new Set(targets.map(crewSig)).size > 1;
  const disabled = !canEdit || pending;

  const set = <K extends keyof Crew>(k: K, v: Crew[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setDirty(true);
  };

  const save = () => {
    if (synced.length === 0) {
      toast.error("No group rooms are synced to the server yet");
      return;
    }
    if (synced.length > MAX_ROOMS_PER_SAVE) {
      toast.error(`Groups over ${MAX_ROOMS_PER_SAVE} rooms: set the crew from StayHub in batches`);
      return;
    }
    const patch: StayLogisticsPatch = { ...draft };
    const key = saveKey;
    start(async () => {
      const res = await updateStayLogistics(
        synced.map((m) => m.id),
        { logistics: patch },
        key,
      );
      if (!res.ok) {
        toast.error("Guide & driver not saved", { description: res.error });
        return;
      }
      setSaveKey(newIdempotencyKey());
      setDirty(false);
      toast.success(`Guide & driver set on ${res.count} room${res.count === 1 ? "" : "s"}`, {
        description:
          unsyncedCount > 0
            ? `${unsyncedCount} room${unsyncedCount === 1 ? "" : "s"} not synced yet — set those from StayHub later`
            : "Print Studio sheets now read these details",
      });
    });
  };

  if (targets.length === 0) {
    return (
      <p className="m-0 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-6 text-center text-[12px] text-[var(--hos-ink-3)]">
        No rooms in this group yet. Add rooms, then set the guide and driver here.
      </p>
    );
  }

  return (
    <div className="grid gap-3" data-testid="group-trip-editor">
      {mixed ? (
        <p className="m-0 rounded-lg border border-[color-mix(in_srgb,var(--hos-brass)_40%,transparent)] bg-[color-mix(in_srgb,var(--hos-brass)_8%,transparent)] px-2.5 py-2 text-[11px] text-[var(--hos-brass-ink)]">
          Rooms in this group have different guides or drivers. Saving sets the details below on all{" "}
          {synced.length} rooms.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <section className="grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
          <h3 className="m-0 text-[13px] font-medium text-[var(--hos-ink)]">Tour guide</h3>
          <RegistryPickField
            kind="guide"
            label="Guide"
            testId="group-trip-guide"
            value={draft.guideName}
            linked={Boolean(draft.guideRegistryId)}
            disabled={disabled}
            onText={(v) => {
              setDraft((d) => ({ ...d, guideName: v, guideRegistryId: null }));
              setDirty(true);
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
          <div className="grid grid-cols-2 gap-2">
            <Field label="Licence">
              <input
                className={FIELD_CLASS}
                value={draft.guideLicense}
                disabled={disabled}
                onChange={(e) => set("guideLicense", e.target.value)}
              />
            </Field>
            <Field label="Phone">
              <input
                className={FIELD_CLASS}
                value={draft.guidePhone}
                disabled={disabled}
                inputMode="tel"
                onChange={(e) => set("guidePhone", e.target.value)}
              />
            </Field>
          </div>
        </section>

        <section className="grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
          <h3 className="m-0 text-[13px] font-medium text-[var(--hos-ink)]">Driver & vehicle</h3>
          <RegistryPickField
            kind="driver"
            label="Driver"
            testId="group-trip-driver"
            value={draft.driverName}
            linked={Boolean(draft.driverRegistryId)}
            disabled={disabled}
            onText={(v) => {
              setDraft((d) => ({ ...d, driverName: v, driverRegistryId: null }));
              setDirty(true);
            }}
            onPick={(p) => {
              setDraft((d) => ({
                ...d,
                driverRegistryId: p.id,
                driverName: p.displayName,
                driverPhone: p.phone ?? d.driverPhone,
              }));
              setDirty(true);
            }}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Driver phone">
              <input
                className={FIELD_CLASS}
                value={draft.driverPhone}
                disabled={disabled}
                inputMode="tel"
                onChange={(e) => set("driverPhone", e.target.value)}
              />
            </Field>
            <RegistryPickField
              kind="vehicle"
              label="Vehicle plate"
              value={draft.vehiclePlate}
              linked={Boolean(draft.vehicleRegistryId)}
              disabled={disabled}
              onText={(v) => {
                setDraft((d) => ({ ...d, vehiclePlate: v.toUpperCase(), vehicleRegistryId: null }));
                setDirty(true);
              }}
              onPick={(p) => {
                setDraft((d) => ({ ...d, vehicleRegistryId: p.id, vehiclePlate: p.plate || p.displayName }));
                setDirty(true);
              }}
            />
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {unsyncedCount > 0 ? (
          <span className="mr-auto text-[11px] text-[var(--hos-ink-3)]">
            {unsyncedCount} room{unsyncedCount === 1 ? "" : "s"} not synced yet — skipped
          </span>
        ) : dirty ? (
          <span className="mr-auto text-[11px] text-[var(--hos-ink-3)]">Unsaved changes</span>
        ) : null}
        {dirty ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setDraft(crewFrom(targets));
              setDirty(false);
            }}
          >
            Discard
          </Button>
        ) : null}
        <Button
          size="sm"
          disabled={disabled || !dirty || synced.length === 0}
          onClick={save}
          data-testid="group-trip-save"
        >
          {pending ? "Saving…" : `Save for all ${synced.length} room${synced.length === 1 ? "" : "s"}`}
        </Button>
      </div>
    </div>
  );
}
