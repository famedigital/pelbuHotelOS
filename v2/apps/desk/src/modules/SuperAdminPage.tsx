import {
  Badge,
  Button,
  GlassPanel,
  KpiCard,
  ModuleFrame,
  MorphTabs,
  StatusLegend,
} from "@hos-v2/ui";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { API_BASE } from "../lib/api";
import { formatNu } from "../lib/front-office-store";
import {
  platformMe,
  readPlatformToken,
  storePlatformToken,
  type PlatformStaffDto,
} from "../lib/registry-remote";
import { PlatformLoginPanel } from "./superadmin/PlatformLoginPanel";
import { SuperAdminRegistryPanel } from "./superadmin/SuperAdminRegistryPanel";

type TenantRow = {
  propertyId: string;
  name: string;
  slug: string;
  tier: string;
  status: string;
  mrrBtn: number;
  paidThrough: string | null;
  graceUntil: string | null;
};

type TenantsPayload = { tenants: TenantRow[] };

const platformAdminToken = readPlatformToken;

type GateState =
  | { phase: "checking" }
  | { phase: "signed_out" }
  | { phase: "signed_in"; token: string; staff: PlatformStaffDto };

/** Innora platform console — own platform login, independent of any hotel session. */
export function SuperAdminPage() {
  const [gate, setGate] = useState<GateState>({ phase: "checking" });
  const [tab, setTab] = useState<"registry" | "tenants">("registry");

  useEffect(() => {
    const token = readPlatformToken();
    if (!token) {
      setGate({ phase: "signed_out" });
      return;
    }
    void platformMe(token).then((res) => {
      if (res.ok) setGate({ phase: "signed_in", token, staff: res.data.staff });
      else {
        storePlatformToken(null);
        setGate({ phase: "signed_out" });
      }
    });
  }, []);

  if (gate.phase === "checking") {
    return <div className="m-6 h-64 animate-pulse rounded-2xl bg-[var(--hos-canvas-2)]" />;
  }
  if (gate.phase === "signed_out") {
    return (
      <PlatformLoginPanel
        onSignedIn={(staff) => {
          const token = readPlatformToken();
          if (token) setGate({ phase: "signed_in", token, staff });
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="m-0 text-2xl font-bold text-[var(--hos-ink)]">Innora platform</h1>
          <Badge tone="default" className="border border-[var(--hos-primary)]">
            SuperAdmin
          </Badge>
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--hos-ink-3)]">
          {gate.staff.displayName} · {gate.staff.email}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              storePlatformToken(null);
              setGate({ phase: "signed_out" });
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
      <MorphTabs
        glowId="saTopTab"
        value={tab}
        onChange={setTab}
        size="md"
        className="w-fit"
        items={[
          { id: "registry", label: "Partner verification" },
          { id: "tenants", label: "Hotels & billing" },
        ]}
      />
      {tab === "registry" ? <SuperAdminRegistryPanel token={gate.token} /> : <TenantsConsole />}
    </div>
  );
}

/**
 * SaaS tenants from `/v1/superadmin/tenants`.
 * Mock TENANTS arrays are banned here.
 */
function TenantsConsole() {
  const navigate = useNavigate();
  const [, start] = useTransition();
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bypassProperty, setBypassProperty] = useState("");
  const [subTier, setSubTier] = useState<"standard" | "pro" | "enterprise">("standard");
  const [subStatus, setSubStatus] = useState<"trial" | "active" | "past_due" | "suspended" | "cancelled">("trial");
  const [subMrr, setSubMrr] = useState("0");
  const [subPaidThrough, setSubPaidThrough] = useState("");
  const [subGraceUntil, setSubGraceUntil] = useState("");
  const [tokens, setTokens] = useState<{ code: string; property: string; expires: string }[]>([]);
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newOwner, setNewOwner] = useState("");
  const [newPin, setNewPin] = useState("");

  const load = useCallback(() => {
    start(async () => {
      try {
        setLoadError(null);
        const token = platformAdminToken();
        const res = await fetch(`${API_BASE}/v1/superadmin/tenants`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) {
          const text = await res.text();
          throw new Error(text || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as TenantsPayload;
        const list = json.tenants ?? [];
        setTenants(list);
        if (!bypassProperty && list[0]) setBypassProperty(list[0].propertyId);
      } catch (err) {
        console.error("[SuperAdminPage] load tenants", err);
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(msg);
        setTenants([]);
        toast.error("Could not load SaaS tenants — use /admin for platform console", {
          description: msg.slice(0, 160),
        });
      }
    });
  }, [bypassProperty]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const sel = tenants.find((t) => t.propertyId === bypassProperty);
    if (!sel) return;
    setSubTier(
      sel.tier === "pro" || sel.tier === "enterprise" ? sel.tier : "standard",
    );
    setSubStatus(
      sel.status === "active" ||
        sel.status === "past_due" ||
        sel.status === "suspended" ||
        sel.status === "cancelled"
        ? sel.status
        : "trial",
    );
    setSubMrr(String(sel.mrrBtn ?? 0));
    setSubPaidThrough(sel.paidThrough ? sel.paidThrough.slice(0, 10) : "");
    setSubGraceUntil(sel.graceUntil ? sel.graceUntil.slice(0, 10) : "");
  }, [bypassProperty, tenants]);

  const mrr = useMemo(
    () =>
      tenants
        .filter((t) => t.status === "active" || t.status === "grace" || t.status === "past_due")
        .reduce((s, t) => s + Number(t.mrrBtn || 0), 0),
    [tenants],
  );
  const arr = mrr * 12;
  const pastDue = tenants.filter(
    (t) =>
      t.status === "past_due" ||
      t.status === "suspended" ||
      t.status === "soft_lock" ||
      t.status === "hard_lock",
  ).length;

  return (
    <ModuleFrame
      title="Super Admin"
      description="Tenants · platform controls"
      actions={
        <StatusLegend
          dense
          items={[
            { id: "live", label: "Live", swatch: "var(--hos-emerald)" },
            { id: "trial", label: "Trial", swatch: "var(--hos-brass)" },
            { id: "off", label: "Suspended", swatch: "var(--hos-ruby)" },
          ]}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="m-0 text-2xl font-bold text-[var(--hos-ink)]">SaaS SuperAdmin</h1>
            <Badge tone="default" className="border border-[var(--hos-primary)]">
              Live API
            </Badge>
          </div>
          <p className="m-0 mt-0.5 text-xs text-[var(--hos-ink-3)]">
            Wired to <code>/v1/superadmin/tenants</code>. Full MoU · Innora Bot · OTA commission console:{" "}
            <strong>/admin</strong> on Innora web.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard label="Tenants" value={tenants.length} delta="National portfolio" />
          <KpiCard label="MRR" value={formatNu(mrr)} delta="Nu / month" />
          <KpiCard label="ARR" value={formatNu(arr)} delta="Run-rate" />
          <KpiCard label="Locked" value={pastDue} />
        </div>

        {loadError ? (
          <GlassPanel className="p-3.5 text-sm text-[var(--hos-danger)]">
            {loadError}
            <div className="mt-2">
              <Button size="sm" variant="secondary" onClick={load}>
                Retry
              </Button>
            </div>
          </GlassPanel>
        ) : null}

        <GlassPanel className="flex flex-col gap-2 p-3.5">
          <strong className="text-sm text-[var(--hos-ink)]">Provision hotel tenant</strong>
          <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
            Creates org, property, sequences, owner staff, and default restaurant outlet. PIN is hashed server-side.
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Hotel name" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
            <input value={newSlug} onChange={(e) => setNewSlug(e.target.value)} placeholder="slug-like-kangku-resort" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 font-mono text-xs" />
            <input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="Owner email" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
            <input value={newOwner} onChange={(e) => setNewOwner(e.target.value)} placeholder="Owner name" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
            <input value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="Owner PIN" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
          </div>
          <Button
            size="sm"
            onClick={() => {
              start(async () => {
                try {
                  const token = platformAdminToken();
                  const res = await fetch(`${API_BASE}/v1/superadmin/tenants`, {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    },
                    body: JSON.stringify({
                      name: newName,
                      slug: newSlug,
                      ownerEmail: newEmail,
                      ownerName: newOwner,
                      ownerPin: newPin,
                    }),
                  });
                  const json = (await res.json()) as { ok?: boolean; error?: string; propertyId?: string };
                  if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
                  toast.success("Tenant provisioned", { description: json.propertyId });
                  setNewName("");
                  setNewSlug("");
                  setNewEmail("");
                  setNewOwner("");
                  setNewPin("");
                  load();
                } catch (err) {
                  console.error("[SuperAdminPage] create tenant", err);
                  toast.error(err instanceof Error ? err.message : "Provision failed");
                }
              });
            }}
          >
            Create tenant
          </Button>
        </GlassPanel>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_360px]">
          <GlassPanel className="overflow-x-auto p-3.5">
            <strong className="text-sm text-[var(--hos-ink)]">Tenant portfolio</strong>
            {tenants.length === 0 && !loadError ? (
              <p className="mt-3 text-xs text-[var(--hos-ink-3)]">
                No tenants returned. Onboard via platform admin or check API auth.
              </p>
            ) : (
              <table className="mt-3 w-full min-w-[720px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                    <th className="px-2 py-2">Property</th>
                    <th className="px-2 py-2">Tier</th>
                    <th className="px-2 py-2">MRR</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-2 py-2">Paid through</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hos-line)]">
                  {tenants.map((t) => (
                    <tr key={t.propertyId}>
                      <td className="px-2 py-2">
                        <strong>{t.name}</strong>
                        <div className="font-mono text-[10px] text-[var(--hos-ink-3)]">
                          {t.slug}
                        </div>
                      </td>
                      <td className="px-2 py-2 capitalize">{t.tier}</td>
                      <td className="px-2 py-2 font-mono font-semibold">
                        {formatNu(t.mrrBtn)}
                      </td>
                      <td className="px-2 py-2">
                        <Badge
                          tone={
                            t.status === "active"
                              ? "success"
                              : t.status === "grace"
                                ? "vip"
                                : "danger"
                          }
                        >
                          {t.status}
                        </Badge>
                      </td>
                      <td className="px-2 py-2 text-[var(--hos-ink-3)]">
                        {t.paidThrough ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </GlassPanel>

          <div className="flex flex-col gap-4">
            <GlassPanel className="flex flex-col gap-2 p-3.5">
              <strong className="text-sm text-[var(--hos-ink)]">Subscription & billing</strong>
              <select
                value={bypassProperty}
                onChange={(e) => setBypassProperty(e.target.value)}
                className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
              >
                {tenants.map((t) => (
                  <option key={t.propertyId} value={t.propertyId}>
                    {t.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={subTier}
                  onChange={(e) => setSubTier(e.target.value as "standard" | "pro" | "enterprise")}
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
                >
                  <option value="standard">Standard</option>
                  <option value="pro">Pro</option>
                  <option value="enterprise">Enterprise</option>
                </select>
                <select
                  value={subStatus}
                  onChange={(e) =>
                    setSubStatus(
                      e.target.value as "trial" | "active" | "past_due" | "suspended" | "cancelled",
                    )
                  }
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
                >
                  <option value="trial">Trial</option>
                  <option value="active">Active</option>
                  <option value="past_due">Past due</option>
                  <option value="suspended">Suspended</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <input
                inputMode="decimal"
                value={subMrr}
                onChange={(e) => setSubMrr(e.target.value.replace(/[^0-9.]/g, ""))}
                placeholder="MRR (Nu)"
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-0.5 text-[10px] text-[var(--hos-ink-3)]">
                  Paid through
                  <input
                    type="date"
                    value={subPaidThrough}
                    onChange={(e) => setSubPaidThrough(e.target.value)}
                    className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs text-[var(--hos-ink)]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-[var(--hos-ink-3)]">
                  Grace until
                  <input
                    type="date"
                    value={subGraceUntil}
                    onChange={(e) => setSubGraceUntil(e.target.value)}
                    className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs text-[var(--hos-ink)]"
                  />
                </label>
              </div>
              <Button
                size="sm"
                disabled={!bypassProperty}
                onClick={() => {
                  const mrrNum = Number(subMrr);
                  if (!Number.isFinite(mrrNum) || mrrNum < 0) {
                    toast.error("Enter a valid non-negative MRR amount");
                    return;
                  }
                  start(async () => {
                    try {
                      const token = platformAdminToken();
                      const res = await fetch(
                        `${API_BASE}/v1/superadmin/tenants/${encodeURIComponent(bypassProperty)}/subscription`,
                        {
                          method: "POST",
                          headers: {
                            "Content-Type": "application/json",
                            ...(token ? { Authorization: `Bearer ${token}` } : {}),
                          },
                          body: JSON.stringify({
                            tier: subTier,
                            status: subStatus,
                            mrrBtn: mrrNum,
                            billingCycle: "monthly",
                            paidThrough: subPaidThrough || null,
                            graceUntil: subGraceUntil || null,
                          }),
                        },
                      );
                      if (!res.ok) throw new Error(await res.text());
                      toast.success("Subscription saved");
                      load();
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not save subscription");
                    }
                  });
                }}
              >
                Save subscription
              </Button>
            </GlassPanel>

            <GlassPanel className="p-3.5">
              <strong className="text-sm text-[var(--hos-ink)]">48h emergency bypass</strong>
              <p className="mt-1 text-[11px] text-[var(--hos-ink-3)]">
                Calls <code>POST /v1/superadmin/bypass-token</code> (platform admin JWT required).
              </p>
              <select
                value={bypassProperty}
                onChange={(e) => setBypassProperty(e.target.value)}
                className="mt-2 w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
              >
                {tenants.map((t) => (
                  <option key={t.propertyId} value={t.propertyId}>
                    {t.name}
                  </option>
                ))}
              </select>
              <Button
                className="mt-2 w-full"
                size="sm"
                disabled={!bypassProperty}
                onClick={() => {
                  start(async () => {
                    try {
                      const token = platformAdminToken();
                      const res = await fetch(`${API_BASE}/v1/superadmin/bypass-token`, {
                        method: "POST",
                        headers: {
                          "Content-Type": "application/json",
                          ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        },
                        body: JSON.stringify({ propertyId: bypassProperty }),
                      });
                      if (!res.ok) throw new Error(await res.text());
                      const json = (await res.json()) as {
                        token: string;
                        expiresAt: string;
                      };
                      const prop =
                        tenants.find((t) => t.propertyId === bypassProperty)?.slug ??
                        bypassProperty;
                      setTokens((t) => [
                        { code: json.token, property: prop, expires: json.expiresAt },
                        ...t,
                      ]);
                      toast.success(`Bypass ${json.token}`, {
                        description: `Valid 48h for ${prop}`,
                      });
                    } catch (err) {
                      console.error("[SuperAdminPage] bypass", err);
                      toast.error(
                        err instanceof Error ? err.message : "Bypass failed — use /admin/hotels",
                      );
                    }
                  });
                }}
              >
                Generate HOS token
              </Button>
              <ul className="mt-3 m-0 list-none space-y-2 p-0">
                {tokens.map((t) => (
                  <li key={t.code} className="hos-cell rounded-lg px-2 py-2 font-mono text-[11px]">
                    <strong className="text-[var(--hos-primary)]">{t.code}</strong>
                    <div className="text-[var(--hos-ink-3)]">
                      {t.property} · exp {new Date(t.expires).toLocaleString()}
                    </div>
                  </li>
                ))}
              </ul>
            </GlassPanel>

            <GlassPanel className="p-3.5">
              <strong className="text-sm text-[var(--hos-ink)]">Property Controls</strong>
              <p className="mt-1 text-[11px] text-[var(--hos-ink-3)]">
                Configure hotel tax rates, business date, MoU registry, Innora Bot fleet, and room types in Settings or Owner Home.
              </p>
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate("/settings")}
                >
                  Open Settings
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate("/owner")}
                >
                  Owner Home
                </Button>
              </div>
            </GlassPanel>
          </div>
        </div>
      </div>
    </ModuleFrame>
  );
}
