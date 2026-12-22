/** Exact port of C:\GitHub\POS\components\hospitality\kot-slip.tsx */
import type { KotSlip } from "../../lib/hospitality/types";

/** Browser-print KOT / BOT slip. */
export function KotSlipPrinter({ slips, onDone }: { slips: KotSlip[]; onDone?: () => void }) {
  if (!slips.length) return null;

  return (
    <div
      data-testid="kot-slip-preview"
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/40 p-4 print:static print:bg-white print:p-0"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-auto bg-white p-6 text-black shadow-lg print:max-h-none print:shadow-none">
        {slips.map((slip, i) => (
          <article key={`${slip.kind}-${i}`} className="mb-8 break-after-page font-mono text-sm">
            <p className="text-lg font-bold uppercase">{slip.kind}</p>
            <p>Table {slip.tableName}</p>
            <p className="text-xs uppercase">{slip.station}</p>
            <p className="mt-3 whitespace-pre-wrap">{slip.items.replace(/, /g, "\n")}</p>
            <p className="mt-4 text-xs">{new Date().toLocaleString("en-BT")}</p>
          </article>
        ))}
        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            type="button"
            className="hosp-btn hosp-btn-saffron h-10 text-sm"
            data-testid="kot-slip-print"
            onClick={() => window.print()}
          >
            Print slip
          </button>
          <button
            type="button"
            className="hosp-btn hosp-btn-line h-10 text-sm"
            data-testid="kot-slip-close"
            onClick={() => onDone?.()}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
