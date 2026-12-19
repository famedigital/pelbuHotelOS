/** Trips studio — tour operator itinerary (T2+) */
import { useCallback, useEffect, useId, useState, useTransition } from "react";
import { Badge, Button, GlassPanel } from "@hos-v2/ui";
import { newIdempotencyKey, runCommand } from "../../lib/api";
import { toast } from "sonner";
import { PartnerTripOpsPanel } from "./PartnerTripOpsPanel";

type Trip = {
  id: string;
  code: string;
  clientName: string;
  paxAdults: number;
  paxChildren: number;
  status: string;
  startDate: string;
  endDate: string;
  landSellChh?: number | null;
  sdfSellChh?: number | null;
  vehicleLabel?: string | null;
  entryGateway?: string | null;
  templateId?: string | null;
};

type TripDay = {
  id: string;
  dayIndex: number;
  date: string;
  title: string;
  narrative: string;
  overnightDzongkhag: string | null;
  move?: string;
  sights?: string[];
  meals?: string;
  activityIds?: string[];
};

type Template = {
  id: string;
  slug: string;
  name: string;
  subtype: string;
  dayCount: number;
  route: string;
};

type CatalogHotel = {
  id: string;
  name: string;
  dzongkhag: string;
  city: string;
  hasLiveInventory: boolean;
  innoraPropertyId: string | null;
};

type Activity = {
  id: string;
  name: string;
  cityKey: string;
  description: string;
};

type StudioTab = "timeline" | "stays" | "crew" | "money" | "docs" | "share";

export function PartnerTripsPanel() {
  const formId = useId();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null);
  const [days, setDays] = useState<TripDay[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [studioTab, setStudioTab] = useState<StudioTab>("timeline");
  const [showWizard, setShowWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [clientName, setClientName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [dayCount, setDayCount] = useState(3);
  const [paxAdults, setPaxAdults] = useState(2);
  const [templateId, setTemplateId] = useState("");
  const [activities, setActivities] = useState<Activity[]>([]);
  const [hotels, setHotels] = useState<CatalogHotel[]>([]);
  const [dzongkhagFilter, setDzongkhagFilter] = useState("");
  const [pending, startTransition] = useTransition();

  const reloadList = useCallback(async () => {
    setLoading(true);
    const [res, tpl] = await Promise.all([
      runCommand<{ trips: Trip[] }>("agency.trip.list", {}, { bufferOffline: false }),
      runCommand<{ templates: Template[] }>(
        "agency.trip.template.list",
        {},
        { bufferOffline: false },
      ),
    ]);
    if (!res.ok) {
      setError(res.error);
      setTrips([]);
    } else {
      setError(null);
      setTrips(res.data.trips);
    }
    if (tpl.ok) {
      setTemplates(tpl.data.templates);
      if (!templateId && tpl.data.templates[0]) {
        setTemplateId(tpl.data.templates[0].id);
      }
    }
    setLoading(false);
  }, [templateId]);

  const loadTrip = useCallback(async (id: string) => {
    const res = await runCommand<{ trip: Trip; days: TripDay[] }>(
      "agency.trip.get",
      { id },
      { bufferOffline: false },
    );
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setSelectedId(id);
    setSelectedTrip(res.data.trip);
    setDays(res.data.days);
    setStudioTab("timeline");
  }, []);

  useEffect(() => {
    void reloadList();
    void runCommand("agency.catalog.ensureSeeded", {}, { bufferOffline: false });
  }, [reloadList]);

  useEffect(() => {
    if (!selectedId) return;
    void (async () => {
      const act = await runCommand<{ activities: Activity[] }>(
        "agency.catalog.activities.list",
        {},
        { bufferOffline: false },
      );
      if (act.ok) setActivities(act.data.activities);
    })();
  }, [selectedId]);

  useEffect(() => {
    if (studioTab !== "stays" && !showWizard) return;
    void (async () => {
      const res = await runCommand<{ hotels: CatalogHotel[] }>(
        "agency.catalog.hotels.byDzongkhag",
        { dzongkhag: dzongkhagFilter || undefined },
        { bufferOffline: false },
      );
      if (res.ok) setHotels(res.data.hotels);
    })();
  }, [studioTab, dzongkhagFilter, showWizard]);

  function createBlankTrip() {
    startTransition(() => {
      void (async () => {
        const res = await runCommand<{ trip: Trip; days: TripDay[] }>(
          "agency.trip.create",
          {
            clientName: clientName.trim(),
            startDate,
            dayCount,
            paxAdults,
            idempotencyKey: newIdempotencyKey(),
          },
          { bufferOffline: false },
        );
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Trip ${res.data.trip.code} created`);
        setShowWizard(false);
        setClientName("");
        await reloadList();
        await loadTrip(res.data.trip.id);
      })();
    });
  }

  function createFromTemplate() {
    startTransition(() => {
      void (async () => {
        const res = await runCommand<{ trip: Trip; days: TripDay[] }>(
          "agency.trip.createFromTemplate",
          {
            templateId,
            clientName: clientName.trim(),
            startDate,
            paxAdults,
            seedCatalogStays: true,
            idempotencyKey: newIdempotencyKey(),
          },
          { bufferOffline: false },
        );
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Trip ${res.data.trip.code} from template`);
        setShowWizard(false);
        setClientName("");
        await reloadList();
        await loadTrip(res.data.trip.id);
      })();
    });
  }

  function saveDay(day: TripDay) {
    if (!selectedId) return;
    startTransition(() => {
      void (async () => {
        const res = await runCommand<{ day: TripDay }>(
          "agency.trip.day.update",
          {
            tripId: selectedId,
            dayId: day.id,
            title: day.title,
            narrative: day.narrative,
            overnightDzongkhag: day.overnightDzongkhag,
            move: day.move,
            sights: day.sights,
            meals: day.meals,
            activityIds: day.activityIds,
          },
          { bufferOffline: false },
        );
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Day ${day.dayIndex + 1} saved`);
        setDays((prev) => prev.map((d) => (d.id === day.id ? { ...d, ...res.data.day } : d)));
      })();
    });
  }

  function setStatus(status: string) {
    if (!selectedId) return;
    startTransition(() => {
      void (async () => {
        const res = await runCommand<{ trip: Trip }>(
          "agency.trip.setStatus",
          { id: selectedId, status },
          { bufferOffline: false },
        );
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setSelectedTrip(res.data.trip);
        await reloadList();
        toast.success(`Status → ${status}`);
      })();
    });
  }

  const tabs: { id: StudioTab; label: string }[] = [
    { id: "timeline", label: "Timeline" },
    { id: "stays", label: "Stays" },
    { id: "crew", label: "Crew" },
    { id: "money", label: "Money" },
    { id: "docs", label: "Docs" },
    { id: "share", label: "Share" },
  ];

  if (selectedId && selectedTrip) {
    return (
      <div className="grid gap-4" data-testid="partner-trips-studio">
        <GlassPanel className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <button
                type="button"
                className="mb-2 text-[12px] font-semibold text-[var(--hos-ink-3)] underline-offset-2 hover:underline"
                onClick={() => {
                  setSelectedId(null);
                  setSelectedTrip(null);
                  setDays([]);
                }}
              >
                ← All trips
              </button>
              <h2 className="m-0 text-[1.15rem] font-extrabold text-[var(--hos-ink)]">
                {selectedTrip.code} · {selectedTrip.clientName}
              </h2>
              <p className="mt-1 text-[12px] text-[var(--hos-ink-3)]">
                {selectedTrip.startDate} → {selectedTrip.endDate}
                {selectedTrip.vehicleLabel ? ` · ${selectedTrip.vehicleLabel}` : ""}
                {selectedTrip.entryGateway ? ` · ${selectedTrip.entryGateway}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{selectedTrip.status}</Badge>
              <select
                className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-[12px]"
                value={selectedTrip.status}
                onChange={(e) => setStatus(e.target.value)}
                disabled={pending}
              >
                {["draft", "confirmed", "in_progress", "completed", "cancelled"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-1 border-b border-[var(--hos-line)] pb-2">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`trips-tab-${t.id}`}
                className={`rounded-md px-3 py-1.5 text-[12px] font-bold ${
                  studioTab === t.id
                    ? "bg-[var(--hos-ink)] text-[var(--hos-canvas)]"
                    : "text-[var(--hos-ink-2)] hover:bg-[var(--hos-cell)]"
                }`}
                onClick={() => setStudioTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </GlassPanel>

        {studioTab === "timeline" ? (
          <GlassPanel className="p-4">
            <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              Day builder
            </h3>
            <div className="mt-3 grid gap-3">
              {days.map((day) => (
                <div
                  key={day.id}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3"
                  data-testid={`trip-day-${day.dayIndex}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-[13px] text-[var(--hos-ink)]">
                      Day {day.dayIndex + 1} · {day.date}
                    </strong>
                    <Button
                      type="button"
                      size="sm"
                      disabled={pending}
                      onClick={() => saveDay(day)}
                    >
                      Save day
                    </Button>
                  </div>
                  <div className="mt-2 grid gap-2 md:grid-cols-2">
                    <label className="grid gap-1 text-[11px] font-medium text-[var(--hos-ink-2)]">
                      Move / title
                      <input
                        className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-[13px]"
                        value={day.move || day.title}
                        onChange={(e) =>
                          setDays((prev) =>
                            prev.map((d) =>
                              d.id === day.id
                                ? { ...d, move: e.target.value, title: e.target.value }
                                : d,
                            ),
                          )
                        }
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] font-medium text-[var(--hos-ink-2)]">
                      Overnight dzongkhag
                      <input
                        className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-[13px]"
                        value={day.overnightDzongkhag ?? ""}
                        onChange={(e) =>
                          setDays((prev) =>
                            prev.map((d) =>
                              d.id === day.id
                                ? { ...d, overnightDzongkhag: e.target.value || null }
                                : d,
                            ),
                          )
                        }
                      />
                    </label>
                  </div>
                  <label className="mt-2 grid gap-1 text-[11px] font-medium text-[var(--hos-ink-2)]">
                    Journal
                    <textarea
                      className="min-h-[72px] rounded-md border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-[13px]"
                      value={day.narrative}
                      onChange={(e) =>
                        setDays((prev) =>
                          prev.map((d) =>
                            d.id === day.id ? { ...d, narrative: e.target.value } : d,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="mt-2 grid gap-1 text-[11px] font-medium text-[var(--hos-ink-2)]">
                    Sights (comma-separated)
                    <input
                      className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-[13px]"
                      value={(day.sights ?? []).join(", ")}
                      onChange={(e) =>
                        setDays((prev) =>
                          prev.map((d) =>
                            d.id === day.id
                              ? {
                                  ...d,
                                  sights: e.target.value
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                }
                              : d,
                          ),
                        )
                      }
                    />
                  </label>
                  {activities.length > 0 ? (
                    <div className="mt-2">
                      <p className="m-0 text-[11px] font-medium text-[var(--hos-ink-2)]">
                        Activities
                      </p>
                      <div className="mt-1 flex max-h-24 flex-wrap gap-1 overflow-auto">
                        {activities.slice(0, 24).map((a) => {
                          const on = (day.activityIds ?? []).includes(a.id);
                          return (
                            <button
                              key={a.id}
                              type="button"
                              className={`rounded-full border px-2 py-0.5 text-[10px] ${
                                on
                                  ? "border-[var(--hos-ink)] bg-[var(--hos-ink)] text-[var(--hos-canvas)]"
                                  : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                              }`}
                              onClick={() =>
                                setDays((prev) =>
                                  prev.map((d) => {
                                    if (d.id !== day.id) return d;
                                    const cur = new Set(d.activityIds ?? []);
                                    if (cur.has(a.id)) cur.delete(a.id);
                                    else cur.add(a.id);
                                    return { ...d, activityIds: [...cur] };
                                  }),
                                )
                              }
                            >
                              {a.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </GlassPanel>
        ) : null}

        {studioTab === "stays" ? (
          <GlassPanel className="p-4">
            <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
              Stay picker by dzongkhag
            </h3>
            <p className="mt-1 text-[12px] text-[var(--hos-ink-3)]">
              Innora-linked hotels show live inventory. Catalog hotels are selectable without
              allotment.
            </p>
            <label className="mt-3 grid max-w-xs gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
              Filter dzongkhag
              <input
                className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5"
                value={dzongkhagFilter}
                onChange={(e) => setDzongkhagFilter(e.target.value)}
                placeholder="Paro, Thimphu…"
              />
            </label>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {hotels.map((h) => (
                <div
                  key={h.id}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <strong className="text-[13px] text-[var(--hos-ink)]">{h.name}</strong>
                      <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
                        {h.city} · {h.dzongkhag}
                      </p>
                    </div>
                    <Badge>
                      {h.hasLiveInventory ? "Innora inventory" : "External · no inventory"}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <PartnerTripOpsPanel
                tripId={selectedId}
                tripCode={selectedTrip.code}
                mode="stays"
              />
            </div>
          </GlassPanel>
        ) : null}

        {studioTab === "crew" ||
        studioTab === "money" ||
        studioTab === "docs" ||
        studioTab === "share" ? (
          <PartnerTripOpsPanel
            tripId={selectedId}
            tripCode={selectedTrip.code}
            mode={studioTab}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-4" data-testid="partner-trips">
      <GlassPanel className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-[1.15rem] font-extrabold text-[var(--hos-ink)]">Trips</h2>
            <p className="mt-1 text-[12px] text-[var(--hos-ink-3)]">
              Tour operator studio · templates, day builder, catalog stays, Innora holds, doc packs
            </p>
          </div>
          <Button
            type="button"
            data-testid="trips-new"
            onClick={() => {
              setShowWizard(true);
              setWizardStep(0);
            }}
          >
            New trip
          </Button>
        </div>
      </GlassPanel>

      {showWizard ? (
        <GlassPanel className="p-4" data-testid="trips-wizard">
          <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
            Brief wizard · step {wizardStep + 1} / 3
          </h3>
          {wizardStep === 0 ? (
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
                Client name
                <input
                  id={`${formId}-client`}
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5"
                />
              </label>
              <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
                Start date
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5"
                />
              </label>
              <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
                Adults
                <input
                  type="number"
                  min={1}
                  value={paxAdults}
                  onChange={(e) => setPaxAdults(Number(e.target.value) || 1)}
                  className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5"
                />
              </label>
            </div>
          ) : null}
          {wizardStep === 1 ? (
            <div className="mt-3 grid gap-2">
              <p className="m-0 text-[12px] text-[var(--hos-ink-2)]">
                Choose a route template (or skip for a blank calendar).
              </p>
              {templates.map((t) => (
                <label
                  key={t.id}
                  className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${
                    templateId === t.id
                      ? "border-[var(--hos-ink)] bg-[var(--hos-cell)]"
                      : "border-[var(--hos-line)]"
                  }`}
                >
                  <input
                    type="radio"
                    name="template"
                    checked={templateId === t.id}
                    onChange={() => setTemplateId(t.id)}
                  />
                  <span>
                    <strong className="text-[13px]">{t.name}</strong>
                    <span className="mt-0.5 block text-[11px] text-[var(--hos-ink-3)]">
                      {t.subtype} · {t.route}
                    </span>
                  </span>
                </label>
              ))}
              <label className="grid max-w-xs gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
                Blank trip day count (if no template)
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={dayCount}
                  onChange={(e) => setDayCount(Number(e.target.value) || 1)}
                  className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5"
                />
              </label>
            </div>
          ) : null}
          {wizardStep === 2 ? (
            <div className="mt-3 text-[13px] text-[var(--hos-ink-2)]">
              <p>
                <strong>{clientName || "Client"}</strong> from {startDate || "—"} ·{" "}
                {templateId
                  ? templates.find((t) => t.id === templateId)?.name ?? "template"
                  : `${dayCount}-day blank`}
              </p>
              <p className="text-[12px] text-[var(--hos-ink-3)]">
                Template trips seed catalog overnights (no live inventory until you upgrade an
                Innora-linked house). Staff and packs are edited in the studio.
              </p>
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowWizard(false)}>
              Cancel
            </Button>
            {wizardStep > 0 ? (
              <Button type="button" variant="ghost" onClick={() => setWizardStep((s) => s - 1)}>
                Back
              </Button>
            ) : null}
            {wizardStep < 2 ? (
              <Button
                type="button"
                disabled={!clientName.trim() || !startDate}
                onClick={() => setWizardStep((s) => s + 1)}
              >
                Next
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  data-testid="trips-create-template"
                  disabled={pending || !templateId}
                  onClick={createFromTemplate}
                >
                  Create from template
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={createBlankTrip}
                >
                  Create blank
                </Button>
              </>
            )}
          </div>
        </GlassPanel>
      ) : null}

      <GlassPanel className="p-4">
        <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Library
        </h3>
        {loading ? (
          <p className="mt-2 text-[13px] text-[var(--hos-ink-3)]">Loading…</p>
        ) : error ? (
          <p className="mt-2 text-[13px] text-[var(--hos-ruby)]">{error}</p>
        ) : trips.length === 0 ? (
          <p className="mt-2 text-[13px] text-[var(--hos-ink-3)]">No trips yet.</p>
        ) : (
          <ul className="mt-3 grid gap-2 p-0" style={{ listStyle: "none" }}>
            {trips.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  data-testid={`trip-card-${t.code}`}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2.5 text-left"
                  onClick={() => void loadTrip(t.id)}
                >
                  <span>
                    <strong className="text-[13px] text-[var(--hos-ink)]">
                      {t.code} · {t.clientName}
                    </strong>
                    <span className="mt-0.5 block text-[11px] text-[var(--hos-ink-3)]">
                      {t.startDate} → {t.endDate}
                    </span>
                  </span>
                  <Badge>{t.status}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </GlassPanel>
    </div>
  );
}
