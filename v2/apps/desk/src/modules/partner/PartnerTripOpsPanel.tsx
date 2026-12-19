/** Trip ops — stays / crew / money / docs / share (mode-filtered for studio) */
import { useCallback, useEffect, useState, useTransition } from "react";
import { Badge, Button, GlassPanel } from "@hos-v2/ui";
import { newIdempotencyKey, runCommand } from "../../lib/api";
import { toast } from "sonner";

type OpsMode = "all" | "stays" | "crew" | "money" | "docs" | "share";

type Props = { tripId: string; tripCode: string; mode?: OpsMode };

type Stay = {
  id: string;
  propertyName: string;
  checkIn: string;
  checkOut: string;
  mealPlan: string;
  holdStatus: string;
  confirmationNo: string | null;
  source?: string;
  hasLiveInventory?: boolean;
  catalogHotelId?: string | null;
  propertyId?: string | null;
  dzongkhag?: string | null;
};

type Guide = { id: string; fullName: string };
type Driver = { id: string; fullName: string };
type Vehicle = { id: string; plate: string };

type BudgetLine = {
  id: string;
  kind: string;
  label: string;
  qty: number;
  unitChh: number;
  amountChh: number;
};

type Margin = {
  costChh: number;
  sellChh: number;
  marginChh: number;
  marginBps: number;
};

type CatalogHotel = {
  id: string;
  name: string;
  dzongkhag: string;
  hasLiveInventory: boolean;
  innoraPropertyId: string | null;
};

type InnoraLink = { propertyId: string; propertyName: string };

export function PartnerTripOpsPanel({ tripId, tripCode, mode = "all" }: Props) {
  const show = (m: OpsMode) => mode === "all" || mode === m;
  const [stays, setStays] = useState<Stay[]>([]);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [guideId, setGuideId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [lines, setLines] = useState<BudgetLine[]>([]);
  const [margin, setMargin] = useState<Margin | null>(null);
  const [sellChh, setSellChh] = useState(150000);
  const [budgetLabel, setBudgetLabel] = useState("Hotel net");
  const [budgetKind, setBudgetKind] = useState("hotel");
  const [budgetAmount, setBudgetAmount] = useState(75000);
  const [shares, setShares] = useState<{ id: string; tier: string; revokedAt: string | null }[]>(
    [],
  );
  const [docs, setDocs] = useState<{ id: string; title: string; status: string; docKind?: string }[]>(
    [],
  );
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [catalogHotelId, setCatalogHotelId] = useState("");
  const [staySource, setStaySource] = useState<"innora" | "catalog">("catalog");
  const [manualName, setManualName] = useState("");
  const [catalogHotels, setCatalogHotels] = useState<CatalogHotel[]>([]);
  const [innoraLinks, setInnoraLinks] = useState<InnoraLink[]>([]);
  const [pending, startTransition] = useTransition();

  const reload = useCallback(async () => {
    const [st, staff, bud, sh, doc, g, d, v, links, cat] = await Promise.all([
      runCommand<{ stays: Stay[] }>("agency.trip.stay.list", { tripId }, { bufferOffline: false }),
      runCommand<{
        staff: { guideId: string | null; driverId: string | null; vehicleId: string | null } | null;
      }>("agency.trip.staff.get", { tripId }, { bufferOffline: false }),
      runCommand<{ lines: BudgetLine[]; margin: Margin }>(
        "agency.trip.budget.list",
        { tripId },
        { bufferOffline: false },
      ),
      runCommand<{ shares: { id: string; tier: string; revokedAt: string | null }[] }>(
        "agency.trip.share.list",
        { tripId },
        { bufferOffline: false },
      ),
      runCommand<{ documents: { id: string; title: string; status: string; docKind: string }[] }>(
        "agency.trip.doc.list",
        { tripId },
        { bufferOffline: false },
      ),
      runCommand<{ guides: Guide[] }>("agency.guide.list", {}, { bufferOffline: false }),
      runCommand<{ drivers: Driver[] }>("agency.driver.list", {}, { bufferOffline: false }),
      runCommand<{ vehicles: Vehicle[] }>("agency.vehicle.list", {}, { bufferOffline: false }),
      runCommand<{
        links: { propertyId: string; propertyName: string }[];
      }>("agency.org.hotelLinks.list", {}, { bufferOffline: false }),
      runCommand<{ hotels: CatalogHotel[]; innoraLinks: InnoraLink[] }>(
        "agency.catalog.hotels.byDzongkhag",
        {},
        { bufferOffline: false },
      ),
    ]);
    if (st.ok) setStays(st.data.stays);
    if (staff.ok && staff.data.staff) {
      setGuideId(staff.data.staff.guideId ?? "");
      setDriverId(staff.data.staff.driverId ?? "");
      setVehicleId(staff.data.staff.vehicleId ?? "");
    }
    if (bud.ok) {
      setLines(bud.data.lines);
      setMargin(bud.data.margin);
    }
    if (sh.ok) setShares(sh.data.shares);
    if (doc.ok) setDocs(doc.data.documents);
    if (g.ok) setGuides(g.data.guides);
    if (d.ok) setDrivers(d.data.drivers);
    if (v.ok) setVehicles(v.data.vehicles);
    if (links.ok) {
      setInnoraLinks(links.data.links);
      if (links.data.links[0]) setPropertyId(links.data.links[0]!.propertyId);
    }
    if (cat.ok) {
      setCatalogHotels(cat.data.hotels);
      if (cat.data.innoraLinks?.length) {
        setInnoraLinks(cat.data.innoraLinks);
      }
      if (cat.data.hotels[0]) setCatalogHotelId(cat.data.hotels[0]!.id);
    }
  }, [tripId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function openHtml(html: string) {
    const w = window.open("", "_blank");
    if (w) {
      w.document.write(html);
      w.document.close();
    }
  }

  function generatePack(pack: string, stayId?: string) {
    startTransition(() => {
      void (async () => {
        const res = await runCommand<{ contentHtml: string; title: string }>(
          "agency.trip.doc.generateItinerary",
          {
            tripId,
            pack,
            stayId,
            idempotencyKey: newIdempotencyKey(),
          },
          { bufferOffline: false },
        );
        if (!res.ok) toast.error(res.error);
        else {
          toast.success(res.data.title);
          openHtml(res.data.contentHtml);
          await reload();
        }
      })();
    });
  }

  return (
    <div className="grid gap-4" data-testid="partner-trip-ops">
      {show("stays") ? (
        <GlassPanel className="p-4">
          <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
            Stays · {tripCode}
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={staySource === "innora" ? "primary" : "secondary"}
              onClick={() => setStaySource("innora")}
            >
              Innora (live)
            </Button>
            <Button
              size="sm"
              variant={staySource === "catalog" ? "primary" : "secondary"}
              onClick={() => setStaySource("catalog")}
            >
              Catalog / external
            </Button>
          </div>
          <div className="mt-2 grid gap-2 md:grid-cols-2 lg:grid-cols-4">
            <input
              type="date"
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
            <input
              type="date"
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
            {staySource === "innora" ? (
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
              >
                <option value="">Innora hotel…</option>
                {innoraLinks.map((l) => (
                  <option key={l.propertyId} value={l.propertyId}>
                    {l.propertyName}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={catalogHotelId}
                onChange={(e) => setCatalogHotelId(e.target.value)}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
              >
                <option value="">Catalog hotel…</option>
                {catalogHotels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.dzongkhag})
                    {h.hasLiveInventory ? " · Innora" : ""}
                  </option>
                ))}
              </select>
            )}
            {staySource === "catalog" ? (
              <input
                placeholder="Or type manual house name"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
              />
            ) : null}
            <Button
              className="hos-btn-ink"
              disabled={
                pending ||
                !checkIn ||
                !checkOut ||
                (staySource === "innora" ? !propertyId : !catalogHotelId && !manualName.trim())
              }
              onClick={() => {
                startTransition(() => {
                  void (async () => {
                    const payload =
                      staySource === "innora"
                        ? {
                            tripId,
                            source: "innora" as const,
                            propertyId,
                            checkIn,
                            checkOut,
                            idempotencyKey: newIdempotencyKey(),
                          }
                        : manualName.trim() && !catalogHotelId
                          ? {
                              tripId,
                              source: "manual" as const,
                              propertyName: manualName.trim(),
                              checkIn,
                              checkOut,
                              idempotencyKey: newIdempotencyKey(),
                            }
                          : {
                              tripId,
                              source: "catalog" as const,
                              catalogHotelId,
                              checkIn,
                              checkOut,
                              idempotencyKey: newIdempotencyKey(),
                            };
                    const res = await runCommand("agency.trip.stay.create", payload, {
                      bufferOffline: false,
                    });
                    if (!res.ok) toast.error(res.error);
                    else {
                      toast.success("Stay added");
                      await reload();
                    }
                  })();
                });
              }}
            >
              Add stay
            </Button>
          </div>
          <ul className="mt-3 m-0 grid list-none gap-2 p-0">
            {stays.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
              >
                <div>
                  <strong>{s.propertyName}</strong>{" "}
                  <Badge tone="muted">{s.holdStatus}</Badge>{" "}
                  <Badge>{s.hasLiveInventory ? "Live inventory" : "No inventory"}</Badge>
                  <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
                    {s.checkIn} → {s.checkOut} · {s.mealPlan}
                    {s.dzongkhag ? ` · ${s.dzongkhag}` : ""}
                    {s.confirmationNo ? ` · ${s.confirmationNo}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {s.holdStatus === "planned" && s.hasLiveInventory ? (
                    <Button
                      size="sm"
                      className="hos-btn-ink"
                      disabled={pending}
                      onClick={() => {
                        startTransition(() => {
                          void (async () => {
                            const res = await runCommand(
                              "agency.trip.stay.placeHold",
                              { stayId: s.id, idempotencyKey: newIdempotencyKey() },
                              { bufferOffline: false },
                            );
                            if (!res.ok) toast.error(res.error);
                            else {
                              toast.success("Hold placed on hotel");
                              await reload();
                            }
                          })();
                        });
                      }}
                    >
                      Place hold
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => generatePack("voucher", s.id)}
                  >
                    Voucher
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </GlassPanel>
      ) : null}

      {show("crew") ? (
        <GlassPanel className="p-4">
          <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
            Staff
          </h3>
          <div className="mt-2 grid gap-2 md:grid-cols-3">
            <select
              value={guideId}
              onChange={(e) => setGuideId(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            >
              <option value="">Guide…</option>
              {guides.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.fullName}
                </option>
              ))}
            </select>
            <select
              value={driverId}
              onChange={(e) => setDriverId(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            >
              <option value="">Driver…</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName}
                </option>
              ))}
            </select>
            <select
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            >
              <option value="">Vehicle…</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate}
                </option>
              ))}
            </select>
          </div>
          <Button
            className="hos-btn-ink mt-2"
            disabled={pending}
            onClick={() => {
              startTransition(() => {
                void (async () => {
                  const res = await runCommand(
                    "agency.trip.staff.assign",
                    {
                      tripId,
                      guideId: guideId || null,
                      driverId: driverId || null,
                      vehicleId: vehicleId || null,
                      idempotencyKey: newIdempotencyKey(),
                    },
                    { bufferOffline: false },
                  );
                  if (!res.ok) toast.error(res.error);
                  else toast.success("Staff assigned");
                })();
              });
            }}
          >
            Save staff
          </Button>
        </GlassPanel>
      ) : null}

      {show("money") ? (
        <GlassPanel className="p-4">
          <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
            Budget · land / SDF (chhetrum)
          </h3>
          {margin ? (
            <p className="m-0 mt-1 text-[12px] text-[var(--hos-ink-3)]">
              Cost {margin.costChh} · Sell {margin.sellChh} · Margin {margin.marginChh} (
              {(margin.marginBps / 100).toFixed(2)}%)
            </p>
          ) : null}
          <div className="mt-2 grid gap-2 md:grid-cols-4">
            <select
              value={budgetKind}
              onChange={(e) => setBudgetKind(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            >
              {["sdf", "hotel", "guide", "vehicle", "entry", "misc", "sell"].map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <input
              value={budgetLabel}
              onChange={(e) => setBudgetLabel(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
            <input
              type="number"
              value={budgetAmount}
              onChange={(e) => setBudgetAmount(Number(e.target.value) || 0)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
            <Button
              className="hos-btn-ink"
              disabled={pending}
              onClick={() => {
                startTransition(() => {
                  void (async () => {
                    const res = await runCommand(
                      "agency.trip.budget.upsertLine",
                      {
                        tripId,
                        kind: budgetKind,
                        label: budgetLabel,
                        qty: 1,
                        unitChh: budgetAmount,
                        idempotencyKey: newIdempotencyKey(),
                      },
                      { bufferOffline: false },
                    );
                    if (!res.ok) toast.error(res.error);
                    else await reload();
                  })();
                });
              }}
            >
              Add line
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              type="number"
              value={sellChh}
              onChange={(e) => setSellChh(Number(e.target.value) || 0)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                startTransition(() => {
                  void (async () => {
                    const res = await runCommand(
                      "agency.trip.budget.setSell",
                      { tripId, clientGrossSellChh: sellChh },
                      { bufferOffline: false },
                    );
                    if (!res.ok) toast.error(res.error);
                    else await reload();
                  })();
                });
              }}
            >
              Set sell (chh)
            </Button>
          </div>
          <ul className="mt-2 m-0 list-none p-0 text-[12px] text-[var(--hos-ink-2)]">
            {lines.map((l) => (
              <li key={l.id}>
                {l.kind} · {l.label} · {l.amountChh} chh
              </li>
            ))}
          </ul>
        </GlassPanel>
      ) : null}

      {show("docs") ? (
        <GlassPanel className="p-4">
          <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
            Doc packs
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {(
              [
                ["guest", "Guest letter"],
                ["ops", "Ops pack"],
                ["field", "Field pack"],
                ["receipt", "Receipt"],
              ] as const
            ).map(([pack, label]) => (
              <Button
                key={pack}
                className="hos-btn-ink"
                data-testid={`trips-pack-${pack}`}
                disabled={pending}
                onClick={() => generatePack(pack)}
              >
                {label}
              </Button>
            ))}
          </div>
          <ul className="mt-3 m-0 list-none p-0 text-[12px] text-[var(--hos-ink-2)]">
            {docs.map((d) => (
              <li key={d.id}>
                {d.title} · {d.status}
              </li>
            ))}
          </ul>
        </GlassPanel>
      ) : null}

      {show("share") ? (
        <GlassPanel className="p-4">
          <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
            Shares
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {(["guest", "guide", "driver", "hotel"] as const).map((tier) => (
              <Button
                key={tier}
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => {
                  startTransition(() => {
                    void (async () => {
                      const res = await runCommand<{ token: string; path: string }>(
                        "agency.trip.share.issue",
                        {
                          tripId,
                          tier,
                          idempotencyKey: newIdempotencyKey(),
                        },
                        { bufferOffline: false },
                      );
                      if (!res.ok) toast.error(res.error);
                      else {
                        const url = `${window.location.origin}${res.data.path}`;
                        await navigator.clipboard.writeText(url);
                        toast.success(`${tier} link copied`);
                        await reload();
                      }
                    })();
                  });
                }}
              >
                Share {tier}
              </Button>
            ))}
          </div>
          <p className="m-0 mt-2 text-[11px] text-[var(--hos-ink-3)]">
            Active shares: {shares.filter((s) => !s.revokedAt).length}
          </p>
        </GlassPanel>
      ) : null}
    </div>
  );
}
