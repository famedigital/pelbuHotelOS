import { Link } from "react-router-dom";
import { ModuleFrame } from "@hos-v2/ui";
import { BarPackPanel } from "./BarPackPanel";

/** Sidebar · Add items — receive carton/bottle into bar SKUs (+ beer pack). */
export function StockAddPage() {
  return (
    <ModuleFrame
      title="Add items"
      description="Receive carton or bottle into stock · optional new beer pack"
      actions={
        <div className="flex flex-wrap gap-2">
          <Link
            to="/stock/new-spirit"
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs font-semibold text-[var(--hos-primary)]"
          >
            New spirit
          </Link>
          <Link
            to="/stock"
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs font-semibold text-[var(--hos-primary)]"
          >
            ← Stock table
          </Link>
        </div>
      }
    >
      <BarPackPanel mode="receive" />
    </ModuleFrame>
  );
}
