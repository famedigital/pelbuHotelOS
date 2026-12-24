import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Building2, AlertTriangle, Printer, CheckCircle2 } from "lucide-react";
import { Button, GlassPanel, KpiCard, ModuleFrame } from "@hos-v2/ui";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { API_BASE } from "../lib/api";
import { readHotelToken } from "../lib/auth-session";

type TabId = "overview" | "bookings" | "receivables" | "payables" | "staff" | "ops";

type PropertyRow = {
  id: string;
  slug: string;
  name: string;
  total_rooms: number;
  in_house: number;
  arrivals_today: number;
  departures_today: number;
  month_payments: string;
  month_payables: string;
  open_utilities: string;
  active_staff: number;
  menu_count: number;
  agent_count: number;
  open_strikes: number;
};

type OverviewData = {
  ok: boolean;
  kpis: {
    totalRooms: number;
    inHouse: number;
    arrivalsToday: number;
    departuresToday: number;
    monthPayments: number;
    monthPayables: number;
    openUtilities: number;
    activeStaff: number;
    openStrikes: number;
    occupancyPct: number;
    netCashMonth: number;
  };
  properties: PropertyRow[];
  alerts: {
    barVariances: Array<{
      property_name: string;
      audit_date: string;
      item_name: string;
      expected_ml: number;
      physical_ml: number;
      variance_ml: number;
      variance_nu: number | string | null;
      outgoing_staff: string | null;
    }>;
    handoversPendingReview: Array<{ id: string; property_name: string; business_date: string; window_code: string; cash_counted: number; expected_cash: number | null; outgoing_staff: string }>;
  };
};

function fmt(n: number | string | null | undefined) {
  const v = Number(n ?? 0);
  return `Nu. ${v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function OwnerCommandPage() {
  const [tab, setTab] = useState<TabId>("overview");
  const [propertyId, setPropertyId] = useState<string>("all");
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [bookings, setBookings] = useState<{ bookings: any[]; topAgents: any[] } | null>(null);
  const [receivables, setReceivables] = useState<{ byMethod: any[]; openFolios: any[]; bulkSettlements: any[] } | null>(null);
  const [payables, setPayables] = useState<{ byCategory: any[]; vendorBills: any[]; utilityBills: any[] } | null>(null);
  const [staffData, setStaffData] = useState<{ staff: any[]; salarySlips: any[]; discipline: any[] } | null>(null);
  const [opsHandovers, setOpsHandovers] = useState<any[]>([]);
  const [opsBarAudits, setOpsBarAudits] = useState<any[]>([]);

  const authHeaders = useCallback(() => {
    const token = readHotelToken() || sessionStorage.getItem("hos.v2.staff.token") || "";
    return { Authorization: `Bearer ${token}` };
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = `?propertyId=${encodeURIComponent(propertyId)}`;
      const h = authHeaders();
      const [ovRes, bkRes, arRes, apRes, stRes, hoRes, baRes] = await Promise.all([
        fetch(`${API_BASE}/v1/owner/overview${qs}`, { headers: h }),
        fetch(`${API_BASE}/v1/owner/bookings${qs}`, { headers: h }),
        fetch(`${API_BASE}/v1/owner/receivables${qs}`, { headers: h }),
        fetch(`${API_BASE}/v1/owner/payables${qs}`, { headers: h }),
        fetch(`${API_BASE}/v1/owner/staff${qs}`, { headers: h }),
        fetch(`${API_BASE}/v1/ops/shift-handovers`, { headers: h }),
        fetch(`${API_BASE}/v1/ops/bar-audits`, { headers: h }),
      ]);
      if (ovRes.ok) setOverview(await ovRes.json());
      if (bkRes.ok) setBookings(await bkRes.json());
      if (arRes.ok) setReceivables(await arRes.json());
      if (apRes.ok) setPayables(await apRes.json());
      if (stRes.ok) setStaffData(await stRes.json());
      if (hoRes.ok) {
        const d = await hoRes.json();
        setOpsHandovers(d.handovers ?? []);
      }
      if (baRes.ok) {
        const d = await baRes.json();
        setOpsBarAudits(d.audits ?? []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load owner dashboard");
    } finally {
      setLoading(false);
    }
  }, [propertyId, authHeaders]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const reviewHandover = async (id: string) => {
    const res = await fetch(`${API_BASE}/v1/ops/shift-handovers/${id}/review`, {
      method: "POST",
      headers: authHeaders(),
    });
    if (res.ok) {
      toast.success("Handover marked reviewed");
      void loadAll();
    } else {
      toast.error("Could not mark reviewed");
    }
  };

  const k = overview?.kpis;
  const properties = overview?.properties ?? [];

  const tabs: Array<{ id: TabId; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "bookings", label: "Bookings & Agents" },
    { id: "receivables", label: "Receivables (AR)" },
    { id: "payables", label: "Payables (AP)" },
    { id: "staff", label: "Staff & Payroll" },
    { id: "ops", label: "Operations Guard" },
  ];

  return (
    <ModuleFrame
      title="Owner Command Center"
      description="Live multi-property executive view — strictly scoped to your organization"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={propertyId}
            onChange={(e) => setPropertyId(e.target.value)}
            className="hos-input !min-h-9 !rounded-xl !px-3 !text-xs font-medium"
          >
            <option value="all">All Properties ({properties.length})</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <Button variant="ghost" onClick={() => window.print()} className="!h-9 gap-1.5 !px-3 text-xs">
            <Printer className="size-3.5" /> Print
          </Button>
          <Button onClick={() => void loadAll()} disabled={loading} className="hos-btn-primary !h-9 gap-1.5 !px-3 text-xs">
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      }
    >
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiCard label="Occupancy" value={`${k?.occupancyPct ?? 0}%`} delta={`${k?.inHouse ?? 0} / ${k?.totalRooms ?? 0} keys`} />
        <KpiCard label="Arrivals Today" value={String(k?.arrivalsToday ?? 0)} delta={`${k?.departuresToday ?? 0} departures`} />
        <KpiCard label="Month Collected" value={fmt(k?.monthPayments)} delta="Real payments in" />
        <KpiCard label="Month Payables" value={fmt(k?.monthPayables)} delta={`Open utils: ${fmt(k?.openUtilities)}`} />
        <KpiCard label="Net Cash (Mo)" value={fmt(k?.netCashMonth)} delta="Collected − Payables" />
        <KpiCard label="Active Staff" value={String(k?.activeStaff ?? 0)} delta={`${k?.openStrikes ?? 0} strikes (30d)`} />
      </div>

      {/* Tabs */}
      <div className="mt-4 flex flex-wrap gap-1.5 border-b border-[var(--hos-line)] pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === t.id
                ? "bg-[var(--hos-ink)] text-white"
                : "text-[var(--hos-ink-3)] hover:bg-[var(--hos-surface-2)] hover:text-[var(--hos-ink)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Overview */}
      {tab === "overview" && (
        <div className="mt-4 space-y-4">
          <GlassPanel className="overflow-x-auto p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--hos-ink)]">
              <Building2 className="size-4 text-[var(--hos-gold)]" /> Portfolio Comparison
            </h3>
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                  <th className="py-2 pr-3">Property</th>
                  <th className="py-2 px-2 text-right">Keys</th>
                  <th className="py-2 px-2 text-right">In-House</th>
                  <th className="py-2 px-2 text-right">Arr / Dep</th>
                  <th className="py-2 px-2 text-right">Menu</th>
                  <th className="py-2 px-2 text-right">Agents</th>
                  <th className="py-2 px-2 text-right">Staff</th>
                  <th className="py-2 px-2 text-right">Mo. Collected</th>
                  <th className="py-2 pl-2 text-right">Mo. Payables</th>
                </tr>
              </thead>
              <tbody>
                {properties.map((p) => (
                  <tr key={p.id} className="border-b border-[var(--hos-line)]/50">
                    <td className="py-2 pr-3 font-medium text-[var(--hos-ink)]">{p.name}</td>
                    <td className="py-2 px-2 text-right font-mono">{p.total_rooms}</td>
                    <td className="py-2 px-2 text-right font-mono">{p.in_house}</td>
                    <td className="py-2 px-2 text-right font-mono">{p.arrivals_today} / {p.departures_today}</td>
                    <td className="py-2 px-2 text-right font-mono">{p.menu_count}</td>
                    <td className="py-2 px-2 text-right font-mono">{p.agent_count}</td>
                    <td className="py-2 px-2 text-right font-mono">{p.active_staff}</td>
                    <td className="py-2 px-2 text-right font-mono text-emerald-700">{fmt(p.month_payments)}</td>
                    <td className="py-2 pl-2 text-right font-mono text-rose-700">{fmt(p.month_payables)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GlassPanel>

          <div className="grid gap-4 md:grid-cols-2">
            <GlassPanel className="p-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--hos-ink)]">
                <AlertTriangle className="size-4 text-amber-600" /> Handovers Pending Review ({overview?.alerts.handoversPendingReview.length ?? 0})
              </h3>
              {(overview?.alerts.handoversPendingReview ?? []).length === 0 ? (
                <p className="text-xs text-[var(--hos-ink-3)]">All recorded handovers reviewed.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {overview?.alerts.handoversPendingReview.map((h) => (
                    <div key={h.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--hos-line)] p-2">
                      <div>
                        <div className="font-medium text-[var(--hos-ink)]">{h.property_name} · {h.window_code}</div>
                        <div className="text-[var(--hos-ink-3)]">{h.business_date} · Out: {h.outgoing_staff} · Cash: {fmt(h.cash_counted)}</div>
                      </div>
                      <Button variant="ghost" onClick={() => void reviewHandover(h.id)} className="!h-7 !px-2 text-[11px]">
                        <CheckCircle2 className="mr-1 size-3.5" /> Approve
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </GlassPanel>

            <GlassPanel className="p-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--hos-ink)]">
                <AlertTriangle className="size-4 text-rose-600" /> Bar count shortages ({overview?.alerts.barVariances.length ?? 0})
                <Link to="/bar-stock?tab=owner" className="ml-auto text-[11px] font-semibold text-[var(--hos-primary)]">
                  Bar stock →
                </Link>
              </h3>
              {(overview?.alerts.barVariances ?? []).length === 0 ? (
                <p className="text-xs text-[var(--hos-ink-3)]">No bottles short at accepted shift counts.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {overview?.alerts.barVariances.map((v, i) => (
                    <div key={i} className="flex justify-between rounded-lg border border-[var(--hos-line)] p-2">
                      <span>
                        {v.property_name} · {v.item_name} ({v.audit_date})
                        {v.outgoing_staff ? ` · ${v.outgoing_staff}` : ""}
                      </span>
                      <span className="font-mono font-semibold text-rose-700">
                        {Number(v.variance_ml)} {Number(v.variance_nu) ? `· ${fmt(v.variance_nu)}` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </GlassPanel>
          </div>
        </div>
      )}

      {/* Tab 2: Bookings & Agents */}
      {tab === "bookings" && (
        <div className="mt-4 space-y-4">
          <GlassPanel className="overflow-x-auto p-4">
            <h3 className="mb-3 text-sm font-semibold">Recent Bookings ({bookings?.bookings.length ?? 0})</h3>
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                  <th className="py-2">Code</th><th className="py-2">Property</th><th className="py-2">Guest</th>
                  <th className="py-2">Agent</th><th className="py-2">Check-In</th><th className="py-2">Check-Out</th>
                  <th className="py-2 text-right">Nights</th><th className="py-2 pl-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {(bookings?.bookings ?? []).map((b) => (
                  <tr key={b.id} className="border-b border-[var(--hos-line)]/50">
                    <td className="py-1.5 font-mono">{b.code}</td>
                    <td className="py-1.5">{b.property_name}</td>
                    <td className="py-1.5">{b.guest_name}</td>
                    <td className="py-1.5">{b.agent_name}</td>
                    <td className="py-1.5 font-mono">{b.check_in}</td>
                    <td className="py-1.5 font-mono">{b.check_out}</td>
                    <td className="py-1.5 text-right font-mono">{b.nights}</td>
                    <td className="py-1.5 pl-2 capitalize">{b.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GlassPanel>

          <GlassPanel className="overflow-x-auto p-4">
            <h3 className="mb-3 text-sm font-semibold">Travel Agent Directory ({bookings?.topAgents.length ?? 0})</h3>
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                  <th className="py-2">Agent</th><th className="py-2">Code</th><th className="py-2">Phone</th>
                  <th className="py-2">Email</th><th className="py-2">Website</th><th className="py-2 text-right">Bookings</th>
                </tr>
              </thead>
              <tbody>
                {(bookings?.topAgents ?? []).map((a, i) => (
                  <tr key={i} className="border-b border-[var(--hos-line)]/50">
                    <td className="py-1.5 font-medium">{a.name}</td>
                    <td className="py-1.5 font-mono">{a.code}</td>
                    <td className="py-1.5">{a.phone || "—"}</td>
                    <td className="py-1.5">{a.email || "—"}</td>
                    <td className="py-1.5">{a.website || "—"}</td>
                    <td className="py-1.5 text-right font-mono">{a.bookings_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GlassPanel>
        </div>
      )}

      {/* Tab 3: Receivables */}
      {tab === "receivables" && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <GlassPanel className="p-4">
              <h3 className="mb-3 text-sm font-semibold">Payments by Channel</h3>
              {(receivables?.byMethod ?? []).length === 0 ? (
                <p className="text-xs text-[var(--hos-ink-3)]">No payments recorded yet.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {receivables?.byMethod.map((m, i) => (
                    <div key={i} className="flex justify-between rounded-lg border border-[var(--hos-line)] px-3 py-2">
                      <span className="font-medium uppercase">{m.method} ({m.txns})</span>
                      <span className="font-mono font-semibold text-emerald-700">{fmt(m.total_btn)}</span>
                    </div>
                  ))}
                </div>
              )}
            </GlassPanel>

            <GlassPanel className="p-4">
              <h3 className="mb-3 text-sm font-semibold">Bulk TA Settlements ({receivables?.bulkSettlements.length ?? 0})</h3>
              {(receivables?.bulkSettlements ?? []).length === 0 ? (
                <p className="text-xs text-[var(--hos-ink-3)]">No bulk settlements recorded yet.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {receivables?.bulkSettlements.map((s) => (
                    <div key={s.id} className="flex justify-between rounded-lg border border-[var(--hos-line)] px-3 py-2">
                      <div>
                        <div className="font-medium">{s.agent_name} · {s.channel}</div>
                        <div className="text-[var(--hos-ink-3)]">{s.received_date} · TDS: {fmt(s.tds_amount)}</div>
                      </div>
                      <span className="font-mono font-semibold">{fmt(s.net_received)}</span>
                    </div>
                  ))}
                </div>
              )}
            </GlassPanel>
          </div>

          <GlassPanel className="overflow-x-auto p-4">
            <h3 className="mb-3 text-sm font-semibold">Open Folios ({receivables?.openFolios.length ?? 0})</h3>
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                  <th className="py-2">Property</th><th className="py-2">Booking</th><th className="py-2">Party</th>
                  <th className="py-2">Type</th><th className="py-2">Check-Out</th><th className="py-2 text-right">Paid</th>
                </tr>
              </thead>
              <tbody>
                {(receivables?.openFolios ?? []).map((f) => (
                  <tr key={f.id} className="border-b border-[var(--hos-line)]/50">
                    <td className="py-1.5">{f.property_name}</td>
                    <td className="py-1.5 font-mono">{f.booking_code}</td>
                    <td className="py-1.5">{f.party_name}</td>
                    <td className="py-1.5 capitalize">{f.payer_type}</td>
                    <td className="py-1.5 font-mono">{f.check_out}</td>
                    <td className="py-1.5 text-right font-mono">{fmt(f.paid_btn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GlassPanel>
        </div>
      )}

      {/* Tab 4: Payables */}
      {tab === "payables" && (
        <div className="mt-4 space-y-4">
          <GlassPanel className="p-4">
            <h3 className="mb-3 text-sm font-semibold">OpEx by Category</h3>
            {(payables?.byCategory ?? []).length === 0 ? (
              <p className="text-xs text-[var(--hos-ink-3)]">No vendor/procurement bills recorded yet.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {payables?.byCategory.map((c, i) => (
                  <div key={i} className="flex justify-between rounded-lg border border-[var(--hos-line)] px-3 py-2 text-xs">
                    <span>{c.category} ({c.bills_count})</span>
                    <span className="font-mono font-semibold text-rose-700">{fmt(c.total_btn)}</span>
                  </div>
                ))}
              </div>
            )}
          </GlassPanel>

          <GlassPanel className="overflow-x-auto p-4">
            <h3 className="mb-3 text-sm font-semibold">Vendor Bills ({payables?.vendorBills.length ?? 0})</h3>
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                  <th className="py-2">Property</th><th className="py-2">Bill No</th><th className="py-2">Date</th>
                  <th className="py-2">Supplier</th><th className="py-2">Category</th><th className="py-2 text-right">Amount</th><th className="py-2 pl-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {(payables?.vendorBills ?? []).map((b) => (
                  <tr key={b.id} className="border-b border-[var(--hos-line)]/50">
                    <td className="py-1.5">{b.property_name}</td>
                    <td className="py-1.5 font-mono">{b.bill_no}</td>
                    <td className="py-1.5 font-mono">{b.bill_date}</td>
                    <td className="py-1.5">{b.supplier_name}</td>
                    <td className="py-1.5">{b.category}</td>
                    <td className="py-1.5 text-right font-mono">{fmt(b.grand_total_btn)}</td>
                    <td className="py-1.5 pl-2 capitalize">{b.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GlassPanel>
        </div>
      )}

      {/* Tab 5: Staff & Payroll */}
      {tab === "staff" && (
        <div className="mt-4 space-y-4">
          <GlassPanel className="overflow-x-auto p-4">
            <h3 className="mb-3 text-sm font-semibold">Active Roster ({staffData?.staff.length ?? 0})</h3>
            <table className="w-full min-w-[580px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                  <th className="py-2">Property</th><th className="py-2">Name</th><th className="py-2">Role</th>
                  <th className="py-2">Code</th><th className="py-2 text-right">Tip Pts</th><th className="py-2 pl-2">Active</th>
                </tr>
              </thead>
              <tbody>
                {(staffData?.staff ?? []).map((s) => (
                  <tr key={s.id} className="border-b border-[var(--hos-line)]/50">
                    <td className="py-1.5">{s.property_name}</td>
                    <td className="py-1.5 font-medium">{s.display_name}</td>
                    <td className="py-1.5 capitalize">{s.role}</td>
                    <td className="py-1.5 font-mono">{s.employee_code || "—"}</td>
                    <td className="py-1.5 text-right font-mono">{s.tip_points}</td>
                    <td className="py-1.5 pl-2">{s.active ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GlassPanel>

          <GlassPanel className="overflow-x-auto p-4">
            <h3 className="mb-3 text-sm font-semibold">3-Strike Disciplinary Log ({staffData?.discipline.length ?? 0})</h3>
            {(staffData?.discipline ?? []).length === 0 ? (
              <p className="text-xs text-[var(--hos-ink-3)]">No disciplinary records logged.</p>
            ) : (
              <table className="w-full min-w-[580px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                    <th className="py-2">Date</th><th className="py-2">Property</th><th className="py-2">Staff</th>
                    <th className="py-2">Dept</th><th className="py-2">Strike</th><th className="py-2">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {staffData?.discipline.map((d) => (
                    <tr key={d.id} className="border-b border-[var(--hos-line)]/50">
                      <td className="py-1.5 font-mono">{d.incident_date}</td>
                      <td className="py-1.5">{d.property_name}</td>
                      <td className="py-1.5 font-medium">{d.staff_name}</td>
                      <td className="py-1.5">{d.department}</td>
                      <td className="py-1.5 font-mono text-rose-700">#{d.strike_level}</td>
                      <td className="py-1.5">{d.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </GlassPanel>
        </div>
      )}

      {/* Tab 6: Operations Guard */}
      {tab === "ops" && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <GlassPanel className="p-4">
            <h3 className="mb-3 text-sm font-semibold">Digital Shift Handovers ({opsHandovers.length})</h3>
            {opsHandovers.length === 0 ? (
              <p className="text-xs text-[var(--hos-ink-3)]">No shift handovers recorded yet.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {opsHandovers.map((h) => (
                  <div key={h.id} className="rounded-lg border border-[var(--hos-line)] p-2.5">
                    <div className="flex justify-between font-medium">
                      <span>{h.business_date} · {h.window_code}</span>
                      <span className="font-mono">{fmt(h.cash_counted)}</span>
                    </div>
                    <div className="text-[var(--hos-ink-3)]">Out: {h.outgoing_staff} · In: {h.incoming_staff || "—"} · Keys: {h.keys_handed_over}</div>
                  </div>
                ))}
              </div>
            )}
          </GlassPanel>

          <GlassPanel className="p-4">
            <h3 className="mb-1 text-sm font-semibold">Manual bar audits — history ({opsBarAudits.length})</h3>
            <p className="mb-3 text-[11px] text-[var(--hos-ink-3)]">
              Retired. New counts are blind and signed by two bartenders on{" "}
              <Link to="/bar-stock?tab=count" className="font-semibold text-[var(--hos-primary)]">
                Bar stock
              </Link>
              .
            </p>
            {opsBarAudits.length === 0 ? (
              <p className="text-xs text-[var(--hos-ink-3)]">No manual audits on record.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {opsBarAudits.map((a) => (
                  <div key={a.id} className="flex justify-between rounded-lg border border-[var(--hos-line)] p-2.5">
                    <div>
                      <div className="font-medium">{a.item_name}</div>
                      <div className="text-[var(--hos-ink-3)]">{a.audit_date} · Exp {a.expected_ml} ml vs Phys {a.physical_ml} ml</div>
                    </div>
                    <span className={`font-mono font-semibold ${Number(a.variance_ml) < 0 ? "text-rose-700" : "text-emerald-700"}`}>
                      {a.variance_ml} ml
                    </span>
                  </div>
                ))}
              </div>
            )}
          </GlassPanel>
        </div>
      )}
    </ModuleFrame>
  );
}
