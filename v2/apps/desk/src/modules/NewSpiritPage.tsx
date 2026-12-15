import { Link } from "react-router-dom";
import { ModuleFrame } from "@hos-v2/ui";
import { BarPackPanel } from "./BarPackPanel";

/** Sidebar · New spirit — create pour pack (ml ledger). */
export function NewSpiritPage() {
  return (
    <ModuleFrame
      title="New spirit"
      description="Bottle ml · pek size · case factor — then receive stock"
      actions={
        <Link
          to="/stock"
          className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs font-semibold text-[var(--hos-primary)]"
        >
          ← Stock table
        </Link>
      }
    >
      <BarPackPanel mode="spirit" />
    </ModuleFrame>
  );
}
