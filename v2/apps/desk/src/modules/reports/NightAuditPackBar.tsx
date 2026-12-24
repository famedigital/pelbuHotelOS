import { useState } from "react";
import { toast } from "sonner";
import { Button, GlassPanel } from "@hos-v2/ui";
import { fetchNightAuditPack } from "../../lib/reports/reports-api";
import { printReports } from "../../lib/reports/export-pdf";

export function NightAuditPackBar({ businessDate }: { businessDate: string }) {
  const [date, setDate] = useState(businessDate);
  const [busy, setBusy] = useState<"xlsx" | "pdf" | null>(null);

  const load = async () => {
    const res = await fetchNightAuditPack(date);
    if (!res.ok) {
      toast.error("Night audit pack failed", { description: res.error });
      return null;
    }
    if (res.data.reports.length === 0) {
      toast.error("Night audit pack is empty");
      return null;
    }
    return res.data;
  };

  const excel = async () => {
    setBusy("xlsx");
    try {
      const pack = await load();
      if (!pack) return;
      const { downloadReportExcel } = await import("../../lib/reports/export-excel");
      const stem = pack.reports[0]?.property.name.replace(/[^A-Za-z0-9]+/g, "-") ?? "hotel";
      await downloadReportExcel(pack.reports, {
        filename: `${stem}_night-audit-pack_${pack.businessDate}.xlsx`,
      });
      toast.success(pack.sealed ? "Sealed pack downloaded" : "Live pack downloaded", {
        description: `${pack.reports.length} reports · ${pack.businessDate}`,
      });
    } catch (err) {
      console.error("[reports] night pack excel failed", err);
      toast.error("Excel export failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const pdf = async () => {
    setBusy("pdf");
    try {
      const pack = await load();
      if (!pack) return;
      printReports(pack.reports, { title: `Night audit pack · ${pack.businessDate}` });
    } catch (err) {
      console.error("[reports] night pack print failed", err);
      toast.error("Print failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <GlassPanel className="flex flex-wrap items-end gap-2 p-3" data-testid="night-audit-pack">
      <div className="mr-auto min-w-0">
        <strong className="block text-sm font-semibold text-[var(--hos-ink)]">Night audit pack</strong>
        <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
          Ten daily reports for one business date. A closed day exports the pack frozen at night audit.
        </p>
      </div>
      <label className="flex flex-col text-[10px] font-semibold uppercase text-[var(--hos-ink-3)]">
        Business date
        <input
          type="date"
          value={date}
          max={businessDate}
          onChange={(e) => setDate(e.target.value)}
          className="hos-num mt-0.5 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs text-[var(--hos-ink)]"
        />
      </label>
      <Button size="sm" onClick={() => void excel()} disabled={busy !== null} data-testid="night-pack-xlsx">
        {busy === "xlsx" ? "Building…" : "Export pack · Excel"}
      </Button>
      <Button size="sm" variant="secondary" onClick={() => void pdf()} disabled={busy !== null} data-testid="night-pack-pdf">
        {busy === "pdf" ? "Preparing…" : "Print pack / PDF"}
      </Button>
    </GlassPanel>
  );
}
