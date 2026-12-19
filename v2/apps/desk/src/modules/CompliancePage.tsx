import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { getCatalog, type StarLevel } from "@hos-v2/domain";
import {
  Badge,
  Button,
  EmptyState,
  GlassPanel,
  KpiCard,
  ModuleFrame,
  StatusLegend,
} from "@hos-v2/ui";
import { runCommandRaw, sessionPropertyId } from "../lib/api";
import {
  exportBst3Csv,
  exportPoliceManifestCsv,
  exportRrcoBinderCsv,
} from "../lib/compliance-export";
import { readDeskProperty } from "../lib/desk-session";
import { buildCompliancePackHtml } from "../lib/compliance-pack";
import { useFiscalStore } from "../lib/fiscal-store";
import { useFrontOfficeStore } from "../lib/front-office-store";

type DotAssessmentRow = {
  id: string;
  title: string;
  star_rating: number;
  status: string;
  created_at?: string | null;
};

type ComplianceDocRow = {
  id: string;
  title: string;
  doc_number?: string | null;
  issuer?: string | null;
  reference_no?: string | null;
  issuing_authority?: string | null;
  expiry_date?: string | null;
  status: string;
};

export function CompliancePage() {
  const reduce = useReducedMotion();
  const property = readDeskProperty();
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<"bst3" | "police" | "dot" | "vault" | "isr" | "bafra" | "pack" | "rrco">("bst3");
  const [isrVersion, setIsrVersion] = useState("v1");
  const [isrRules, setIsrRules] = useState<Array<{ id: string; version_label: string; status: string }>>([]);
  const [bafraKind, setBafraKind] = useState<"waste" | "temp" | "cleaning" | "gas">("temp");
  const [bafraRows, setBafraRows] = useState<Array<Record<string, unknown>>>([]);
  const [vaultTitle, setVaultTitle] = useState("");
  const [vaultUrl, setVaultUrl] = useState("");
  const [vaultExpiry, setVaultExpiry] = useState("");
  const [wasteItem, setWasteItem] = useState("");
  const [wasteQty, setWasteQty] = useState("");
  const [tempEquip, setTempEquip] = useState("");
  const [tempC, setTempC] = useState("");
  const [tpn, setTpn] = useState("");
  const [license, setLicense] = useState("");

  /* DOT HCS 2024 state */
  const [starLevel, setStarLevel] = useState<StarLevel>(3);
  const [newTitle, setNewTitle] = useState("");
  const [assessments, setAssessments] = useState<DotAssessmentRow[]>([]);
  const [docs, setDocs] = useState<ComplianceDocRow[]>([]);

  const catalog = useMemo(() => getCatalog(starLevel), [starLevel]);

  const loadCompliance = useCallback(() => {
    const propertyId = sessionPropertyId();
    if (!propertyId) return;
    start(async () => {
      const [aRes, dRes] = await Promise.all([
        runCommandRaw<{ assessments: DotAssessmentRow[] }>("dot.assessments.list", { propertyId }),
        runCommandRaw<{ documents: ComplianceDocRow[] }>("compliance.docs.list", { propertyId }),
      ]);
      if (aRes.ok) setAssessments(aRes.data.assessments ?? []);
      if (dRes.ok) setDocs(dRes.data.documents ?? []);
      const [isrRes, bafraRes] = await Promise.all([
        runCommandRaw<{ rules: Array<{ id: string; version_label: string; status: string }> }>("isr.list", { propertyId }),
        runCommandRaw<{ rows: Array<Record<string, unknown>> }>("fnb.logs.list", { propertyId, kind: bafraKind }),
      ]);
      if (isrRes.ok) setIsrRules(isrRes.data.rules ?? []);
      if (bafraRes.ok) setBafraRows(bafraRes.data.rows ?? []);
    });
  }, [bafraKind]);

  useEffect(() => {
    loadCompliance();
  }, [loadCompliance]);

  const reportPayload = useFiscalStore((s) => s.reportPayload);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const stays = useFrontOfficeStore((s) => s.stays);
  const bst = reportPayload("bst3");

  const foreignCount = useMemo(
    () =>
      stays.filter(
        (s) =>
          s.status === "checked_in" &&
          s.nationality.trim().toLowerCase() !== "bhutanese",
      ).length,
    [stays],
  );

  const createAssessment = () => {
    const propertyId = sessionPropertyId();
    if (!propertyId) {
      toast.error("No active property selected.");
      return;
    }
    const title =
      newTitle.trim() || `${property?.name ?? "Hotel"} ${starLevel}-Star HCS 2024`;
    start(async () => {
      const res = await runCommandRaw("dot.assessments.create", {
        propertyId,
        title,
        starRating: starLevel,
      });
      if (!res.ok) {
        toast.error("Could not create DOT assessment", { description: res.error });
        return;
      }
      toast.success("DOT assessment created", { description: title });
      setNewTitle("");
      loadCompliance();
    });
  };

  return (
    <ModuleFrame
      title="Compliance"
      description="GST / BST-3 returns · Tourist police manifest · DOT HCS 2024 · Compliance Vault · RRCO"
      actions={
        <StatusLegend
          dense
          items={[
            { id: "bst", label: "Tax", swatch: "var(--hos-primary)" },
            { id: "police", label: "Police", swatch: "var(--hos-brass)" },
            { id: "dot", label: "DOT", swatch: "var(--hos-emerald)" },
            { id: "rrco", label: "RRCO", swatch: "var(--hos-ink-3)" },
          ]}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard label="DOT catalog" value={`${starLevel}★`} delta={`${catalog.stats.leafCriteria} criteria`} />
          <KpiCard label="Assessments" value={assessments.length} delta="Persisted" />
          <KpiCard label="Vault docs" value={docs.length} delta="Licences & permits" />
          <KpiCard label="Foreign in-house" value={foreignCount} delta={businessDate} />
        </div>

        <div className="relative flex w-fit flex-wrap rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-1">
          {(["bst3", "police", "dot", "vault", "isr", "bafra", "pack", "rrco"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className="relative px-3 py-1.5 text-xs font-semibold uppercase"
            >
              {tab === t ? (
                <motion.span
                  layoutId="compTab"
                  className="absolute inset-0 rounded-lg border border-[var(--hos-primary)]/30 bg-[var(--hos-primary)]/15"
                  transition={{ type: "spring", stiffness: 500, damping: 35 }}
                />
              ) : null}
              <span
                className={`relative z-10 ${tab === t ? "text-[var(--hos-primary)]" : "text-[var(--hos-ink-2)]"}`}
              >
                {t}
              </span>
            </button>
          ))}
        </div>

        {tab === "bst3" ? (
          <GlassPanel className="flex flex-col gap-3 p-4">
            <strong className="text-sm text-[var(--hos-ink)]">DRC Tax / BST-3 Return</strong>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[11px] text-[var(--hos-ink-3)]">
                TPN
                <input
                  value={tpn}
                  onChange={(e) => setTpn(e.target.value)}
                  placeholder="Enter property TPN"
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs text-[var(--hos-ink)]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-[var(--hos-ink-3)]">
                DOT licence
                <input
                  value={license}
                  onChange={(e) => setLicense(e.target.value)}
                  placeholder="Enter DOT licence number"
                  className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs text-[var(--hos-ink)]"
                />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                  <tr>
                    <th className="py-1.5">Line</th>
                    <th className="py-1.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hos-line)]">
                  {bst.rows.map((row, i) => (
                    <tr key={i} className={i === 0 ? "text-[10px] font-semibold uppercase text-[var(--hos-ink-3)]" : ""}>
                      {row.map((cell, j) => (
                        <td key={j} className={`py-1.5 ${j === row.length - 1 ? "hos-num text-right font-mono" : ""}`}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <motion.div whileTap={reduce ? undefined : { scale: 0.97 }}>
              <Button
                className="hos-btn-ink"
                onClick={() => {
                  const r = exportBst3Csv({ tpn, license });
                  toast.success("Return CSV downloaded", {
                    description: `${r.filename} · tip-pool SC attached`,
                  });
                }}
              >
                Download tax return CSV
              </Button>
            </motion.div>
          </GlassPanel>
        ) : null}

        {tab === "police" ? (
          <GlassPanel className="flex flex-col gap-3 p-4">
            <strong className="text-sm text-[var(--hos-ink)]">
              Tourist Police / Immigration manifest
            </strong>
            <p className="m-0 text-xs text-[var(--hos-ink-3)]">
              Daily in-house foreign nationals for RBP / immigration — live from desk stays ({foreignCount} tonight).
            </p>
            <Badge tone="default">{businessDate}</Badge>
            <motion.div whileTap={reduce ? undefined : { scale: 0.97 }}>
              <Button
                className="hos-btn-ink"
                onClick={() => {
                  const r = exportPoliceManifestCsv({ asOfDate: businessDate });
                  toast.success("Police manifest downloaded", {
                    description: `${r.rows} guest(s) · ${r.filename}`,
                  });
                }}
              >
                Download police CSV
              </Button>
            </motion.div>
          </GlassPanel>
        ) : null}

        {tab === "dot" ? (
          <div className="flex flex-col gap-3">
            <GlassPanel className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-[var(--hos-ink)]">
                  DOT HCS 2024 Self-Assessment ({starLevel}-Star)
                </strong>
                <div className="flex gap-1.5">
                  {([3, 4] as const).map((s) => (
                    <Button
                      key={s}
                      size="sm"
                      variant={starLevel === s ? "primary" : "secondary"}
                      onClick={() => setStarLevel(s)}
                    >
                      {s}-Star
                    </Button>
                  ))}
                </div>
              </div>
              <p className="m-0 text-xs text-[var(--hos-ink-3)]">
                {catalog.sections.length} sections · {catalog.entryGate.length} entry gates ·{" "}
                {catalog.stats.leafCriteria} criteria · {catalog.scoring.mandatoryRequired} mandatory (M) required.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={`${property?.name ?? "Hotel"} ${starLevel}-Star HCS 2024`}
                  className="min-w-[220px] flex-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-1.5 text-xs text-[var(--hos-ink)]"
                />
                <Button size="sm" disabled={pending} onClick={createAssessment}>
                  New assessment
                </Button>
              </div>
            </GlassPanel>

            <GlassPanel className="p-4">
              <strong className="text-sm text-[var(--hos-ink)]">Saved assessments</strong>
              {assessments.length === 0 ? (
                <div className="mt-2">
                  <EmptyState
                    title="No DOT assessments yet"
                    description="Create a 3-star or 4-star HCS 2024 self-assessment above."
                  />
                </div>
              ) : (
                <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
                  {assessments.map((a) => (
                    <li key={a.id} className="hos-cell flex items-center justify-between rounded-lg px-3 py-2 text-xs">
                      <span>
                        <strong>{a.title}</strong> · {a.star_rating}★
                      </span>
                      <Badge tone={a.status === "submitted" ? "success" : "default"}>{a.status}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </GlassPanel>

            <GlassPanel className="p-4">
              <strong className="text-sm text-[var(--hos-ink)]">Official HCS 2024 sections ({starLevel}★)</strong>
              <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
                {catalog.sections.map((sec) => (
                  <li key={sec.key} className="hos-cell flex items-center justify-between rounded-lg px-3 py-2 text-xs">
                    <span className="font-medium text-[var(--hos-ink)]">
                      {sec.order}. {sec.title}
                    </span>
                    <span className="text-[var(--hos-ink-3)]">
                      {sec.criteria.length} items · M cap {sec.caps.M ?? 0}
                    </span>
                  </li>
                ))}
              </ul>
            </GlassPanel>
          </div>
        ) : null}

        {tab === "vault" ? (
          <GlassPanel className="p-4">
            <strong className="text-sm text-[var(--hos-ink)]">Compliance Document Vault</strong>
            {docs.length === 0 ? (
              <div className="mt-2">
                <EmptyState
                  title="No compliance documents on file"
                  description="Licences, BAFRA permits, fire NOCs, and insurance certificates appear here."
                />
              </div>
            ) : (
              <table className="mt-3 w-full text-left text-xs">
                <thead className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                  <tr>
                    <th className="py-1.5">Document</th>
                    <th className="py-1.5">Ref</th>
                    <th className="py-1.5">Issuer</th>
                    <th className="py-1.5">Expiry</th>
                    <th className="py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hos-line)]">
                  {docs.map((d) => (
                    <tr key={d.id}>
                      <td className="py-1.5 font-medium">{d.title}</td>
                      <td className="py-1.5 font-mono text-[var(--hos-ink-2)]">{d.reference_no ?? d.doc_number ?? "—"}</td>
                      <td className="py-1.5 text-[var(--hos-ink-2)]">{d.issuing_authority ?? d.issuer ?? "—"}</td>
                      <td className="py-1.5">{d.expiry_date ? String(d.expiry_date).slice(0, 10) : "—"}</td>
                      <td className="py-1.5">
                        <Badge tone={d.status === "active" ? "success" : "danger"}>{d.status}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </GlassPanel>
        ) : null}

        {tab === "vault" ? (
          <GlassPanel className="flex flex-col gap-2 p-4">
            <strong className="text-sm">Add vault document</strong>
            <div className="grid gap-2 sm:grid-cols-3">
              <input value={vaultTitle} onChange={(e) => setVaultTitle(e.target.value)} placeholder="Title" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
              <input value={vaultUrl} onChange={(e) => setVaultUrl(e.target.value)} placeholder="File URL" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
              <input type="date" value={vaultExpiry} onChange={(e) => setVaultExpiry(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
            </div>
            <Button
              size="sm"
              disabled={pending}
              onClick={() => {
                const propertyId = sessionPropertyId();
                if (!propertyId || !vaultTitle.trim() || !vaultUrl.trim()) {
                  toast.error("Title and file URL required");
                  return;
                }
                start(async () => {
                  const res = await runCommandRaw("compliance.docs.upsert", {
                    propertyId,
                    title: vaultTitle,
                    fileUrl: vaultUrl,
                    expiryDate: vaultExpiry || null,
                  });
                  if (!res.ok) {
                    toast.error("Could not save document", { description: res.error });
                    return;
                  }
                  toast.success("Document saved");
                  setVaultTitle("");
                  setVaultUrl("");
                  setVaultExpiry("");
                  loadCompliance();
                });
              }}
            >
              Save document
            </Button>
          </GlassPanel>
        ) : null}

        {tab === "isr" ? (
          <GlassPanel className="flex flex-col gap-2 p-4">
            <strong className="text-sm">Internal Service Rules</strong>
            <div className="flex flex-wrap gap-2">
              <input value={isrVersion} onChange={(e) => setIsrVersion(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
              <Button
                size="sm"
                onClick={() => {
                  const propertyId = sessionPropertyId();
                  if (!propertyId) return;
                  start(async () => {
                    const res = await runCommandRaw("isr.upsert", {
                      propertyId,
                      versionLabel: isrVersion,
                      contentJson: { propertyName: property?.name ?? "", draftedAt: new Date().toISOString() },
                    });
                    if (!res.ok) toast.error(res.error);
                    else {
                      toast.success("ISR draft saved");
                      loadCompliance();
                    }
                  });
                }}
              >
                Save draft
              </Button>
            </div>
            {isrRules.length === 0 ? (
              <EmptyState title="No ISR versions" description="Create a draft for this property." />
            ) : (
              <ul className="m-0 list-none space-y-1.5 p-0">
                {isrRules.map((r) => (
                  <li key={r.id} className="hos-cell flex items-center justify-between rounded-lg px-3 py-2 text-xs">
                    <span>
                      {r.version_label} · {r.status}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const propertyId = sessionPropertyId();
                        if (!propertyId) return;
                        const next = r.status === "draft" ? "submitted" : r.status === "submitted" ? "approved" : "active";
                        start(async () => {
                          const res = await runCommandRaw("isr.transition", { propertyId, id: r.id, status: next });
                          if (!res.ok) toast.error(res.error);
                          else loadCompliance();
                        });
                      }}
                    >
                      Advance
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </GlassPanel>
        ) : null}

        {tab === "bafra" ? (
          <GlassPanel className="flex flex-col gap-2 p-4">
            <strong className="text-sm">BAFRA kitchen logs</strong>
            <div className="flex flex-wrap gap-1.5">
              {(["waste", "temp", "cleaning", "gas"] as const).map((k) => (
                <Button key={k} size="sm" variant={bafraKind === k ? "primary" : "secondary"} onClick={() => setBafraKind(k)}>
                  {k}
                </Button>
              ))}
            </div>
            {bafraKind === "waste" ? (
              <div className="grid gap-2 sm:grid-cols-3">
                <input value={wasteItem} onChange={(e) => setWasteItem(e.target.value)} placeholder="Item" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
                <input value={wasteQty} onChange={(e) => setWasteQty(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Qty" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
                <Button
                  size="sm"
                  onClick={() => {
                    const propertyId = sessionPropertyId();
                    if (!propertyId) return;
                    start(async () => {
                      const res = await runCommandRaw("fnb.logs.create", {
                        propertyId,
                        kind: "waste",
                        payload: { itemName: wasteItem, qty: Number(wasteQty), uom: "kg" },
                      });
                      if (!res.ok) toast.error(res.error);
                      else {
                        setWasteItem("");
                        setWasteQty("");
                        loadCompliance();
                      }
                    });
                  }}
                >
                  Log waste
                </Button>
              </div>
            ) : null}
            {bafraKind === "temp" ? (
              <div className="grid gap-2 sm:grid-cols-3">
                <input value={tempEquip} onChange={(e) => setTempEquip(e.target.value)} placeholder="Equipment" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
                <input value={tempC} onChange={(e) => setTempC(e.target.value.replace(/[^0-9.-]/g, ""))} placeholder="°C" className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
                <Button
                  size="sm"
                  onClick={() => {
                    const propertyId = sessionPropertyId();
                    if (!propertyId) return;
                    start(async () => {
                      const res = await runCommandRaw("fnb.logs.create", {
                        propertyId,
                        kind: "temp",
                        payload: { equipmentName: tempEquip, tempC: Number(tempC), inRange: true },
                      });
                      if (!res.ok) toast.error(res.error);
                      else {
                        setTempEquip("");
                        setTempC("");
                        loadCompliance();
                      }
                    });
                  }}
                >
                  Log temp
                </Button>
              </div>
            ) : null}
            {bafraRows.length === 0 ? (
              <EmptyState title="No log rows" description="Record the first kitchen check for this property." />
            ) : (
              <ul className="m-0 list-none space-y-1 p-0 text-xs">
                {bafraRows.slice(0, 20).map((row, i) => (
                  <li key={String(row.id ?? i)} className="hos-cell rounded-lg px-3 py-2">
                    {JSON.stringify(row)}
                  </li>
                ))}
              </ul>
            )}
          </GlassPanel>
        ) : null}

        {tab === "pack" ? (
          <GlassPanel className="p-4">
            <strong className="text-sm">32-document printable pack</strong>
            <p className="mt-1 text-xs text-[var(--hos-ink-3)]">
              Tenant-parameterized DOT / MoLHR / BAFRA forms and wall posters for {property?.name ?? "this hotel"}.
            </p>
            <Button
              className="mt-3"
              onClick={() => {
                const html = buildCompliancePackHtml({
                  propertyName: property?.name ?? "Hotel",
                  propertySlug: property?.slug ?? "",
                  tpn,
                  license,
                });
                const w = window.open("", "_blank", "noopener,noreferrer");
                if (!w) {
                  toast.error("Allow pop-ups to print the pack");
                  return;
                }
                w.document.write(html);
                w.document.close();
                w.focus();
                w.print();
              }}
            >
              Print pack
            </Button>
          </GlassPanel>
        ) : null}

        {tab === "rrco" ? (
          <GlassPanel className="p-4">
            <strong className="text-sm">RRCO compliance audit binder</strong>
            <p className="mt-1 text-xs text-[var(--hos-ink-3)]">
              Packs tax snapshot, void/discount folio lines, and night audit closes for Regional Revenue & Customs.
            </p>
            <Button
              className="hos-btn-ink mt-3"
              onClick={() => {
                const r = exportRrcoBinderCsv({ tpn });
                toast.success("RRCO binder exported", {
                  description: r.filename,
                });
              }}
            >
              Export audit binder CSV
            </Button>
          </GlassPanel>
        ) : null}
      </div>
    </ModuleFrame>
  );
}
