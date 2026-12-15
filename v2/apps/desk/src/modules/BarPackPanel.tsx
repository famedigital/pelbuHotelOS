import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button, GlassPanel } from "@hos-v2/ui";
import { DEFAULT_PEK_ML, formatPeksPerBottleLabel, peksPerBottle } from "@hos-v2/domain";
import {
  barStockHint,
  spiritPeksLabel,
  useInventoryStore,
} from "../lib/inventory-store";

type BarPackMode = "all" | "spirit" | "receive";

type Props = {
  /** Sidebar deep-links: New spirit vs Add items (receive). */
  mode?: BarPackMode;
};

/**
 * Bar pour packs — create spirit/beer SKUs; receive carton or bottle into shared ledger.
 */
export function BarPackPanel({ mode = "all" }: Props) {
  const showSpirit = mode === "all" || mode === "spirit";
  const showReceive = mode === "all" || mode === "receive";
  const showBeer = mode === "all" || mode === "receive";
  const [, start] = useTransition();
  const skus = useInventoryStore((s) => s.skus);
  const createSpiritPack = useInventoryStore((s) => s.createSpiritPack);
  const createBeerPack = useInventoryStore((s) => s.createBeerPack);
  const receiveBar = useInventoryStore((s) => s.receiveBar);

  const barSkus = useMemo(
    () => skus.filter((s) => s.category === "bar" && s.barKind),
    [skus],
  );

  const [spiritName, setSpiritName] = useState("");
  const [bottleMl, setBottleMl] = useState("300");
  const [pourMl, setPourMl] = useState(String(DEFAULT_PEK_ML));
  const [spiritCase, setSpiritCase] = useState("12");

  const [beerName, setBeerName] = useState("");
  const [beerCase, setBeerCase] = useState("24");

  const [recvSkuId, setRecvSkuId] = useState(barSkus[0]?.id ?? "");
  const [recvUnit, setRecvUnit] = useState<"carton" | "bottle">("bottle");
  const [recvQty, setRecvQty] = useState("1");

  const spiritHint = useMemo(() => {
    const b = Number(bottleMl);
    const p = Number(pourMl);
    if (!(b > 0) || !(p > 0)) return "";
    return formatPeksPerBottleLabel(b, p);
  }, [bottleMl, pourMl]);

  return (
    <GlassPanel className="flex flex-col gap-4 p-3.5">
      <div>
        <strong className="text-sm text-[var(--hos-ink)]">Bar pour packs</strong>
        <p className="m-0 mt-0.5 text-[11px] text-[var(--hos-ink-3)]">
          Buy carton or bottle · sell pek or bottle · one ml/ea ledger (staff misuse shows in
          remaining peks)
        </p>
      </div>

      <div className={`grid gap-3 ${showSpirit && showBeer ? "sm:grid-cols-2" : ""}`}>
        {showSpirit ? (
        <form
          className="grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(() => {
              const res = createSpiritPack({
                name: spiritName,
                bottleSizeMl: Number(bottleMl),
                pourMl: Number(pourMl),
                bottlesPerCase: Number(spiritCase) || 12,
              });
              if (!res.ok) {
                toast.error(res.error);
                return;
              }
              toast.success(
                `${res.sku.name} · ${peksPerBottle(res.sku.bottleSizeMl!, res.sku.standardPourMl!)} peks/btl`,
              );
              setSpiritName("");
              setRecvSkuId(res.sku.id);
            });
          }}
        >
          <strong className="text-xs text-[var(--hos-ink)]">New spirit</strong>
          <input
            value={spiritName}
            onChange={(e) => setSpiritName(e.target.value)}
            placeholder="Brand (e.g. Old Monk)"
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-xs"
            required
          />
          <div className="grid grid-cols-3 gap-2">
            <label className="grid gap-0.5 text-[10px] font-medium">
              Bottle ml
              <input
                type="number"
                min={1}
                value={bottleMl}
                onChange={(e) => setBottleMl(e.target.value)}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs"
              />
            </label>
            <label className="grid gap-0.5 text-[10px] font-medium">
              Pek ml
              <input
                type="number"
                min={1}
                value={pourMl}
                onChange={(e) => setPourMl(e.target.value)}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs"
              />
            </label>
            <label className="grid gap-0.5 text-[10px] font-medium">
              Btl/case
              <input
                type="number"
                min={1}
                value={spiritCase}
                onChange={(e) => setSpiritCase(e.target.value)}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs"
              />
            </label>
          </div>
          {spiritHint ? (
            <p className="m-0 text-[10px] font-semibold text-[var(--hos-primary)]">{spiritHint}</p>
          ) : null}
          <Button type="submit" size="sm">
            Create spirit pack
          </Button>
        </form>
        ) : null}

        {showBeer ? (
        <form
          className="grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(() => {
              const res = createBeerPack({
                name: beerName,
                bottlesPerCase: Number(beerCase) || 24,
              });
              if (!res.ok) {
                toast.error(res.error);
                return;
              }
              toast.success(`${res.sku.name} · ${res.sku.bottlesPerCase}/case`);
              setBeerName("");
              setRecvSkuId(res.sku.id);
            });
          }}
        >
          <strong className="text-xs text-[var(--hos-ink)]">New beer / mixer case</strong>
          <input
            value={beerName}
            onChange={(e) => setBeerName(e.target.value)}
            placeholder="Brand (e.g. Druk Lager)"
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-xs"
            required
          />
          <label className="grid gap-0.5 text-[10px] font-medium">
            Bottles per carton
            <input
              type="number"
              min={1}
              value={beerCase}
              onChange={(e) => setBeerCase(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs"
            />
          </label>
          <Button type="submit" size="sm" variant="secondary">
            Create beer pack
          </Button>
        </form>
        ) : null}
      </div>

      {showReceive ? (
      <form
        className="grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 sm:grid-cols-[1fr_120px_100px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          start(() => {
            const res = receiveBar({
              skuId: recvSkuId,
              unit: recvUnit,
              amount: Number(recvQty),
              ref: `GRN-${Date.now().toString(36)}`,
            });
            if (!res.ok) {
              toast.error(res.error);
              return;
            }
            toast.success(`Received · +${res.added} base units`);
          });
        }}
      >
        <label className="grid gap-0.5 text-[10px] font-medium">
          Receive into
          <select
            value={recvSkuId}
            onChange={(e) => setRecvSkuId(e.target.value)}
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-xs"
            required
          >
            {barSkus.length === 0 ? (
              <option value="">No bar SKUs</option>
            ) : (
              barSkus.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {barStockHint(s)}
                </option>
              ))
            )}
          </select>
        </label>
        <label className="grid gap-0.5 text-[10px] font-medium">
          Unit
          <select
            value={recvUnit}
            onChange={(e) => setRecvUnit(e.target.value as "carton" | "bottle")}
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-xs"
          >
            <option value="bottle">Bottle</option>
            <option value="carton">Carton</option>
          </select>
        </label>
        <label className="grid gap-0.5 text-[10px] font-medium">
          Qty
          <input
            type="number"
            min={0.001}
            step="any"
            value={recvQty}
            onChange={(e) => setRecvQty(e.target.value)}
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-2 text-xs"
            required
          />
        </label>
        <div className="flex items-end">
          <Button type="submit" size="sm" className="w-full" disabled={!recvSkuId}>
            Receive
          </Button>
        </div>
      </form>
      ) : null}

      {barSkus.length > 0 ? (
        <ul className="m-0 grid list-none gap-1 p-0 text-[11px]">
          {barSkus.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--hos-line)] px-2 py-1.5"
            >
              <span>
                <strong>{s.name}</strong>
                <span className="ml-2 text-[var(--hos-ink-3)]">
                  {s.barKind}
                  {s.barKind === "spirit" ? ` · ${spiritPeksLabel(s)}` : ""}
                </span>
              </span>
              <span className="font-mono tabular-nums text-[var(--hos-ink)]">
                {barStockHint(s)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </GlassPanel>
  );
}
