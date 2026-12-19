/** M04 — agency driver + vehicle pool UI */
import { useCallback, useEffect, useId, useState, useTransition } from "react";
import { Badge, Button, GlassPanel } from "@hos-v2/ui";
import { newIdempotencyKey, runCommand } from "../../lib/api";
import { toast } from "sonner";

type Driver = {
  id: string;
  fullName: string;
  phone: string | null;
  licenseNo: string | null;
  preferred: boolean;
  status: "active" | "inactive";
};

type Vehicle = {
  id: string;
  plate: string;
  vehicleType: string;
  seats: number;
  defaultDriverId: string | null;
  preferred: boolean;
  status: "active" | "inactive";
};

export function PartnerFleetPanel() {
  const formId = useId();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [driverPreferred, setDriverPreferred] = useState(false);
  const [plate, setPlate] = useState("");
  const [vehicleType, setVehicleType] = useState("suv");
  const [seats, setSeats] = useState(7);
  const [vehiclePreferred, setVehiclePreferred] = useState(false);
  const [pending, startTransition] = useTransition();

  const reload = useCallback(async () => {
    setLoading(true);
    const [dRes, vRes] = await Promise.all([
      runCommand<{ drivers: Driver[] }>(
        "agency.driver.list",
        { includeInactive: showInactive },
        { bufferOffline: false },
      ),
      runCommand<{ vehicles: Vehicle[] }>(
        "agency.vehicle.list",
        { includeInactive: showInactive },
        { bufferOffline: false },
      ),
    ]);
    if (!dRes.ok) {
      setError(dRes.error);
      setDrivers([]);
    } else if (!vRes.ok) {
      setError(vRes.error);
      setVehicles([]);
    } else {
      setError(null);
      setDrivers(dRes.data.drivers);
      setVehicles(vRes.data.vehicles);
    }
    setLoading(false);
  }, [showInactive]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function addDriver() {
    startTransition(() => {
      void (async () => {
        const res = await runCommand<{ driver: Driver }>(
          "agency.driver.create",
          {
            fullName: driverName.trim(),
            phone: driverPhone.trim() || null,
            preferred: driverPreferred,
            idempotencyKey: newIdempotencyKey(),
          },
          { bufferOffline: false },
        );
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Driver saved · ${res.data.driver.fullName}`);
        setDriverName("");
        setDriverPhone("");
        setDriverPreferred(false);
        await reload();
      })();
    });
  }

  function addVehicle() {
    startTransition(() => {
      void (async () => {
        const res = await runCommand<{ vehicle: Vehicle }>(
          "agency.vehicle.create",
          {
            plate: plate.trim().toUpperCase(),
            vehicleType: vehicleType.trim() || "suv",
            seats,
            preferred: vehiclePreferred,
            idempotencyKey: newIdempotencyKey(),
          },
          { bufferOffline: false },
        );
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Vehicle saved · ${res.data.vehicle.plate}`);
        setPlate("");
        setVehiclePreferred(false);
        await reload();
      })();
    });
  }

  return (
    <div className="grid gap-4" data-testid="partner-fleet">
      <GlassPanel className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-[1.15rem] font-extrabold text-[var(--hos-ink)]">
            Fleet pool
          </h2>
          <label className="flex items-center gap-2 text-[12px] text-[var(--hos-ink-2)]">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            Show inactive
          </label>
        </div>
        <p className="mt-1 text-[12px] text-[var(--hos-ink-3)]">
          Agency drivers and vehicles · not hotel dorm fleet. Assign to trips later.
        </p>
      </GlassPanel>

      <GlassPanel className="p-4">
        <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Add driver
        </h3>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
            Full name
            <input
              id={`${formId}-driver-name`}
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
          </label>
          <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
            Phone
            <input
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--hos-ink-2)]">
            <input
              type="checkbox"
              checked={driverPreferred}
              onChange={(e) => setDriverPreferred(e.target.checked)}
            />
            Preferred
          </label>
        </div>
        <Button
          className="hos-btn-ink mt-3"
          disabled={pending || !driverName.trim()}
          onClick={addDriver}
        >
          {pending ? "Saving…" : "Save driver"}
        </Button>
      </GlassPanel>

      <GlassPanel className="p-4">
        <h3 className="m-0 mb-3 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Drivers
        </h3>
        {loading ? (
          <p className="m-0 text-sm text-[var(--hos-ink-3)]">Loading…</p>
        ) : error ? (
          <p className="m-0 text-sm text-[var(--hos-ruby)]">{error}</p>
        ) : drivers.length === 0 ? (
          <p className="m-0 text-sm text-[var(--hos-ink-3)]" data-testid="partner-fleet-drivers-empty">
            No drivers yet — add your first driver above.
          </p>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {drivers.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
              >
                <div>
                  <strong className="text-[var(--hos-ink)]">{d.fullName}</strong>
                  {d.preferred ? (
                    <Badge tone="vip" className="ml-2">
                      Preferred
                    </Badge>
                  ) : null}
                  {d.status !== "active" ? (
                    <Badge tone="muted" className="ml-2">
                      Inactive
                    </Badge>
                  ) : null}
                  <p className="m-0 mt-0.5 text-[11px] text-[var(--hos-ink-3)]">
                    {d.phone || "No phone"}
                  </p>
                </div>
                {d.status === "active" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void (async () => {
                        const res = await runCommand(
                          "agency.driver.setStatus",
                          { id: d.id, status: "inactive" },
                          { bufferOffline: false },
                        );
                        if (!res.ok) toast.error(res.error);
                        else {
                          toast.message("Driver marked inactive");
                          await reload();
                        }
                      })();
                    }}
                  >
                    Deactivate
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void (async () => {
                        const res = await runCommand(
                          "agency.driver.setStatus",
                          { id: d.id, status: "active" },
                          { bufferOffline: false },
                        );
                        if (!res.ok) toast.error(res.error);
                        else await reload();
                      })();
                    }}
                  >
                    Reactivate
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </GlassPanel>

      <GlassPanel className="p-4">
        <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Add vehicle
        </h3>
        <div className="mt-3 grid gap-2 md:grid-cols-3">
          <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
            Plate
            <input
              id={`${formId}-plate`}
              value={plate}
              onChange={(e) => setPlate(e.target.value)}
              placeholder="BP-1-A1234"
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
          </label>
          <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
            Type
            <select
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            >
              <option value="suv">SUV</option>
              <option value="hiace">Hiace</option>
              <option value="bus">Bus</option>
              <option value="car">Car</option>
            </select>
          </label>
          <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
            Seats
            <input
              type="number"
              min={1}
              max={60}
              value={seats}
              onChange={(e) => setSeats(Number(e.target.value) || 7)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--hos-ink-2)]">
            <input
              type="checkbox"
              checked={vehiclePreferred}
              onChange={(e) => setVehiclePreferred(e.target.checked)}
            />
            Preferred
          </label>
        </div>
        <Button
          className="hos-btn-ink mt-3"
          disabled={pending || plate.trim().length < 2}
          onClick={addVehicle}
        >
          {pending ? "Saving…" : "Save vehicle"}
        </Button>
      </GlassPanel>

      <GlassPanel className="p-4">
        <h3 className="m-0 mb-3 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Vehicles
        </h3>
        {loading ? (
          <p className="m-0 text-sm text-[var(--hos-ink-3)]">Loading…</p>
        ) : vehicles.length === 0 ? (
          <p className="m-0 text-sm text-[var(--hos-ink-3)]" data-testid="partner-fleet-vehicles-empty">
            No vehicles yet — add a plate above.
          </p>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {vehicles.map((v) => (
              <li
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
              >
                <div>
                  <strong className="text-[var(--hos-ink)]">{v.plate}</strong>
                  {v.preferred ? (
                    <Badge tone="vip" className="ml-2">
                      Preferred
                    </Badge>
                  ) : null}
                  {v.status !== "active" ? (
                    <Badge tone="muted" className="ml-2">
                      Inactive
                    </Badge>
                  ) : null}
                  <p className="m-0 mt-0.5 text-[11px] text-[var(--hos-ink-3)]">
                    {v.vehicleType} · {v.seats} seats
                  </p>
                </div>
                {v.status === "active" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void (async () => {
                        const res = await runCommand(
                          "agency.vehicle.setStatus",
                          { id: v.id, status: "inactive" },
                          { bufferOffline: false },
                        );
                        if (!res.ok) toast.error(res.error);
                        else {
                          toast.message("Vehicle marked inactive");
                          await reload();
                        }
                      })();
                    }}
                  >
                    Deactivate
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void (async () => {
                        const res = await runCommand(
                          "agency.vehicle.setStatus",
                          { id: v.id, status: "active" },
                          { bufferOffline: false },
                        );
                        if (!res.ok) toast.error(res.error);
                        else await reload();
                      })();
                    }}
                  >
                    Reactivate
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </GlassPanel>
    </div>
  );
}
