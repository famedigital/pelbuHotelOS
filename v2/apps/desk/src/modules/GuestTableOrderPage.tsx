import { useEffect, useMemo, useState, useTransition } from "react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { apiAbsoluteUrl } from "../lib/api";

type GuestMenuItem = {
  id: string;
  name: string;
  category: string;
  netPrice: number;
};

type GuestOpen = {
  table: { id: string; label: string; seats: number };
  propertyId: string;
  propertyName: string;
  menu: GuestMenuItem[];
};

function formatNu(n: number): string {
  return `Nu. ${Math.round(n).toLocaleString("en-BT")}`;
}

export function GuestTableOrderPage() {
  const { token = "" } = useParams();
  const [, start] = useTransition();
  const [data, setData] = useState<GuestOpen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cat, setCat] = useState<string>("all");

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const url = apiAbsoluteUrl(`/v1/guest/table/${encodeURIComponent(token)}`);
        const res = await fetch(url.toString());
        const body = (await res.json()) as {
          ok?: boolean;
          error?: string;
          data?: GuestOpen;
        };
        if (!alive) return;
        if (!res.ok || !body.ok || !body.data) {
          setError(body.error || "Table QR not found");
          return;
        }
        setData(body.data);
      } catch (e) {
        if (!alive) return;
        setError(e instanceof Error ? e.message : "Network error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  const categories = useMemo(() => {
    if (!data) return [] as string[];
    return [...new Set(data.menu.map((m) => m.category))].sort();
  }, [data]);

  const items = useMemo(() => {
    if (!data) return [] as GuestMenuItem[];
    if (cat === "all") return data.menu;
    return data.menu.filter((m) => m.category === cat);
  }, [data, cat]);

  if (error) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-3 bg-[#f7f4ef] p-6 text-center text-[#0f3d2e]">
        <p className="text-lg font-black">Table QR</p>
        <p className="text-sm opacity-80">{error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-lg items-center justify-center bg-[#f7f4ef] text-sm text-[#0f3d2e]/70">
        Loading menu…
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#f7f4ef] text-[#0f3d2e]">
      <header className="sticky top-0 z-10 border-b border-[#0f3d2e]/15 bg-[#f7f4ef]/95 px-4 py-3 backdrop-blur">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#c45c26]">
          Guest dining
        </p>
        <h1 className="text-xl font-black tracking-tight">{data.propertyName}</h1>
        <p className="text-sm font-semibold opacity-80">
          {data.table.label} · order to kitchen
        </p>
      </header>

      <div className="flex gap-1 overflow-x-auto px-3 py-2">
        <button
          type="button"
          onClick={() => setCat("all")}
          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${
            cat === "all" ? "bg-[#0f3d2e] text-white" : "bg-white text-[#0f3d2e]"
          }`}
        >
          All
        </button>
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCat(c)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold capitalize ${
              cat === c ? "bg-[#0f3d2e] text-white" : "bg-white text-[#0f3d2e]"
            }`}
          >
            {c.replace(/_/g, " ")}
          </button>
        ))}
      </div>

      <ul className="space-y-2 px-3 pb-24">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-[#0f3d2e]/12 bg-white px-3 py-3 shadow-sm"
          >
            <div>
              <p className="text-sm font-bold">{item.name}</p>
              <p className="text-xs font-semibold tabular-nums opacity-70">
                {formatNu(item.netPrice)}
              </p>
            </div>
            <button
              type="button"
              disabled={busyId === item.id}
              className="rounded-lg bg-[#0f3d2e] px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              onClick={() => {
                start(async () => {
                  setBusyId(item.id);
                  try {
                    const url = apiAbsoluteUrl(
                      `/v1/guest/table/${encodeURIComponent(token)}/order`,
                    );
                    const res = await fetch(url.toString(), {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({
                        menuItemId: item.id,
                        qty: 1,
                        idempotencyKey: crypto.randomUUID(),
                      }),
                    });
                    const body = (await res.json()) as {
                      ok?: boolean;
                      error?: string;
                    };
                    if (!res.ok || !body.ok) {
                      toast.error(body.error || "Order failed");
                      return;
                    }
                    toast.success(`Sent ${item.name} to kitchen`);
                  } catch (e) {
                    toast.error(
                      e instanceof Error ? e.message : "Network error",
                    );
                  } finally {
                    setBusyId(null);
                  }
                });
              }}
            >
              {busyId === item.id ? "…" : "Order"}
            </button>
          </li>
        ))}
      </ul>

    </div>
  );
}
