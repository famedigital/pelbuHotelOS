import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button, ModuleFrame } from "@hos-v2/ui";
import { newIdempotencyKey, runCommand, sessionPropertyId } from "../lib/api";
import {
  STANDEE_MENU_CTA,
  buildStandeeCardsHtml,
  qrImageUrl,
  standeeShopDisplayName,
  tableBadge,
} from "../lib/standee-print";

type FloorTable = {
  id: string;
  label: string;
  seats: number;
  qrToken: string | null;
};

export function DiningStandeePage() {
  const [, start] = useTransition();
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [shopName, setShopName] = useState("Restaurant");
  const [mobile, setMobile] = useState("");

  const load = useCallback(() => {
    start(async () => {
      const ensured = await runCommand<{ tables: FloorTable[] }>(
        "dining.ensureFloor",
        {
          propertyId: sessionPropertyId(),
          idempotencyKey: newIdempotencyKey(),
        },
      );
      if (!ensured.ok) {
        toast.error(ensured.error || "Could not load tables");
        return;
      }
      const list = ensured.data?.tables ?? [];
      /* Ensure every table has a QR before print. */
      for (const t of list) {
        if (t.qrToken) continue;
        await runCommand("dining.ensureQr", {
          propertyId: sessionPropertyId(),
          tableId: t.id,
          idempotencyKey: newIdempotencyKey(),
        });
      }
      const again = await runCommand<{ tables: FloorTable[] }>(
        "dining.listTables",
        {
          propertyId: sessionPropertyId(),
          idempotencyKey: newIdempotencyKey(),
        },
      );
      if (again.ok) setTables(again.data?.tables ?? list);
      else setTables(list);
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const printTables = useMemo(
    () =>
      tables
        .filter((t) => t.qrToken)
        .map((t) => ({
          name: t.label,
          token: t.qrToken!,
          guestUrl: `${origin}/t/${t.qrToken}`,
        })),
    [tables, origin],
  );

  return (
    <ModuleFrame
      title="Print standees"
      description="Table tents — scan for guest MENU (Gokora style)"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" asChild>
            <Link to="/tables">Tables</Link>
          </Button>
          <Button
            size="sm"
            className="hos-btn-ink"
            disabled={printTables.length === 0}
            onClick={() => {
              const html = buildStandeeCardsHtml({
                shop: { shopName, mobile },
                tables: printTables,
              });
              const w = window.open("", "_blank", "noopener,noreferrer");
              if (!w) {
                toast.error("Allow pop-ups to print standees");
                return;
              }
              w.document.write(html);
              w.document.close();
            }}
          >
            Print all ({printTables.length})
          </Button>
        </div>
      }
    >
      <div className="mb-4 grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 sm:grid-cols-2">
        <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Restaurant name
          <input
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-sm font-semibold"
          />
        </label>
        <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Phone (optional)
          <input
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            placeholder="+975…"
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-sm font-semibold"
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {printTables.map((t) => (
          <div
            key={t.token}
            className="flex flex-col items-center gap-1 rounded-xl border-2 border-[#0f3d2e] bg-[radial-gradient(120%_60%_at_50%_0%,#efe8dc_0%,#f7f4ef_42%,#ffffff_42%)] p-3 text-[#0f3d2e]"
          >
            <p className="text-[8px] font-bold uppercase tracking-[0.2em] text-[#c45c26]">
              Guest dining
            </p>
            <p className="text-center text-sm font-black tracking-wide">
              {standeeShopDisplayName(shopName)}
            </p>
            <span className="rounded-full bg-[#0f3d2e] px-2.5 py-0.5 text-[9px] font-bold tracking-[0.14em] text-white">
              {tableBadge(t.name)}
            </span>
            <img
              src={qrImageUrl(t.guestUrl, 160)}
              alt={tableBadge(t.name)}
              className="mt-1 h-28 w-28 rounded-lg bg-white p-1 ring-1 ring-[#0f3d2e]"
            />
            <p className="mt-1 text-center text-[10px] font-black">
              {STANDEE_MENU_CTA}
            </p>
          </div>
        ))}
      </div>
    </ModuleFrame>
  );
}
