import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button, EmptyState, GlassPanel, ModuleFrame } from "@hos-v2/ui";
import { runCommandRaw, sessionPropertyId } from "../lib/api";
import { readDeskProperty } from "../lib/desk-session";
import "../styles/hospitality.css";

type OutletRow = {
  id: string;
  code: string;
  name: string;
  outlet_type: string;
  tpn?: string | null;
  phone?: string | null;
  address?: string | null;
  receipt_header?: string | null;
  receipt_footer?: string | null;
  tax_mode?: string | null;
  sc_rate?: string | number | null;
  gst_rate?: string | number | null;
  opening_hours?: string | null;
  printer_host?: string | null;
  printer_port?: number | null;
};

const emptyForm = {
  id: "",
  code: "MAIN",
  name: "",
  outletType: "restaurant" as "restaurant" | "bar" | "cafe" | "room_service" | "banquet",
  tpn: "",
  phone: "",
  address: "",
  receiptHeader: "",
  receiptFooter: "",
  taxMode: "gst_exclusive" as "gst_exclusive" | "gst_inclusive" | "exempt",
  scRate: "0.10",
  gstRate: "0.05",
  openingHours: "",
  printerHost: "",
  printerPort: "9100",
};

export function RestaurantProfilePage() {
  const property = readDeskProperty();
  const [pending, start] = useTransition();
  const [outlets, setOutlets] = useState<OutletRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    ...emptyForm,
    name: property?.name ? `${property.name} Restaurant` : "",
  });
  const [emvStatic, setEmvStatic] = useState(() => {
    try {
      return localStorage.getItem("hos-emv-static") || "";
    } catch {
      return "";
    }
  });

  const load = useCallback(() => {
    const propertyId = sessionPropertyId();
    if (!propertyId) {
      setError("No active property selected.");
      return;
    }
    start(async () => {
      const res = await runCommandRaw<{ outlets: OutletRow[] }>("pos.outlets.list", { propertyId });
      if (!res.ok) {
        setError(res.error);
        setOutlets([]);
        return;
      }
      setError(null);
      setOutlets(res.data.outlets ?? []);
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = () => {
    const propertyId = sessionPropertyId();
    if (!propertyId) {
      toast.error("No active property selected.");
      return;
    }
    const scRate = Number(form.scRate);
    const gstRate = Number(form.gstRate);
    const printerPort = Number(form.printerPort);
    if (!form.name.trim() || !form.code.trim()) {
      toast.error("Outlet code and name are required.");
      return;
    }
    if (!Number.isFinite(scRate) || !Number.isFinite(gstRate)) {
      toast.error("Enter numeric SC and GST rates.");
      return;
    }
    start(async () => {
      const res = await runCommandRaw("pos.outlets.upsert", {
        propertyId,
        id: form.id || undefined,
        code: form.code,
        name: form.name,
        outletType: form.outletType,
        tpn: form.tpn || null,
        phone: form.phone || null,
        address: form.address || null,
        receiptHeader: form.receiptHeader || null,
        receiptFooter: form.receiptFooter || null,
        taxMode: form.taxMode,
        scRate,
        gstRate,
        openingHours: form.openingHours || null,
        printerHost: form.printerHost || null,
        printerPort: Number.isFinite(printerPort) ? printerPort : 9100,
      });
      if (!res.ok) {
        toast.error("Could not save restaurant profile", { description: res.error });
        return;
      }
      toast.success("Restaurant profile saved");
      setForm({ ...emptyForm, name: property?.name ? `${property.name} Restaurant` : "" });
      load();
    });
  };

  return (
    <ModuleFrame
      title="Restaurant Profile"
      description="Outlet branding, TPN, tax mode, receipt header/footer, and printer target"
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <GlassPanel className="p-4">
          <strong className="text-sm text-[var(--hos-ink)]">Outlets</strong>
          {error ? <p className="mt-2 text-xs text-[var(--hos-danger)]">{error}</p> : null}
          {outlets.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title={pending ? "Loading outlets…" : "No outlets yet"}
                description="Save the first restaurant or bar profile for this property."
              />
            </div>
          ) : (
            <ul className="m-0 mt-3 list-none space-y-2 p-0">
              {outlets.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    className="hos-cell flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs"
                    onClick={() =>
                      setForm({
                        id: o.id,
                        code: o.code,
                        name: o.name,
                        outletType: (o.outlet_type as typeof form.outletType) || "restaurant",
                        tpn: o.tpn ?? "",
                        phone: o.phone ?? "",
                        address: o.address ?? "",
                        receiptHeader: o.receipt_header ?? "",
                        receiptFooter: o.receipt_footer ?? "",
                        taxMode: (o.tax_mode as typeof form.taxMode) || "gst_exclusive",
                        scRate: String(o.sc_rate ?? 0.1),
                        gstRate: String(o.gst_rate ?? 0.05),
                        openingHours: o.opening_hours ?? "",
                        printerHost: o.printer_host ?? "",
                        printerPort: String(o.printer_port ?? 9100),
                      })
                    }
                  >
                    <span>
                      <strong>{o.name}</strong> · {o.code}
                    </span>
                    <span className="text-[var(--hos-ink-3)]">{o.outlet_type}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>

        <GlassPanel className="flex flex-col gap-2 p-4">
          <strong className="text-sm">{form.id ? "Edit outlet" : "New outlet"}</strong>
          {(
            [
              ["code", "Code"],
              ["name", "Name"],
              ["tpn", "TPN"],
              ["phone", "Phone"],
              ["address", "Address"],
              ["receiptHeader", "Receipt header"],
              ["receiptFooter", "Receipt footer"],
              ["openingHours", "Opening hours"],
              ["printerHost", "Printer host"],
              ["printerPort", "Printer port"],
              ["scRate", "SC rate"],
              ["gstRate", "GST rate"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="grid gap-1 text-[11px] text-[var(--hos-ink-3)]">
              {label}
              <input
                value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs text-[var(--hos-ink)]"
              />
            </label>
          ))}
          <label className="grid gap-1 text-[11px] text-[var(--hos-ink-3)]">
            Outlet type
            <select
              value={form.outletType}
              onChange={(e) =>
                setForm((f) => ({ ...f, outletType: e.target.value as typeof form.outletType }))
              }
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
            >
              <option value="restaurant">Restaurant</option>
              <option value="bar">Bar</option>
              <option value="cafe">Cafe</option>
              <option value="room_service">Room service</option>
              <option value="banquet">Banquet</option>
            </select>
          </label>
          <label className="grid gap-1 text-[11px] text-[var(--hos-ink-3)]">
            Tax mode
            <select
              value={form.taxMode}
              onChange={(e) => setForm((f) => ({ ...f, taxMode: e.target.value as typeof form.taxMode }))}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
            >
              <option value="gst_exclusive">GST exclusive</option>
              <option value="gst_inclusive">GST inclusive</option>
              <option value="exempt">Exempt</option>
            </select>
          </label>
          <label className="grid gap-1 text-[11px] text-[var(--hos-ink-3)]">
            mBoB / mPAY Static EMV QR (for live dynamic QR on /pos &amp; /pos/display)
            <textarea
              rows={2}
              value={emvStatic}
              placeholder="000201010211..."
              onChange={(e) => {
                const v = e.target.value.trim();
                setEmvStatic(v);
                try {
                  if (v) localStorage.setItem("hos-emv-static", v);
                  else localStorage.removeItem("hos-emv-static");
                } catch {
                  /* ignore */
                }
              }}
              className="rounded-none border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 font-mono text-[11px] text-[var(--hos-ink)]"
            />
          </label>
          <Button disabled={pending} onClick={save}>
            Save profile
          </Button>
        </GlassPanel>
      </div>
    </ModuleFrame>
  );
}
