/**
 * Guest table QR — /t/{token}
 * Mobile-first menu (Gokora / Food Planet layout): search, category chips, dish cards,
 * prep note sheet, one cart sent as a single idempotent order, table tab and service calls.
 * Only sell_online + active + not-86'd items reach this page (server filtered).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Bell, Check, Droplets, Minus, Plus, Receipt, Search, X } from "lucide-react";
import { apiAbsoluteUrl } from "../lib/api";

type GuestMenuItem = {
  id: string;
  name: string;
  category: string;
  netPrice: number;
  description?: string | null;
};

type GuestTabLine = { id: string; name: string; qty: number; lineNet: number; status: string };

type GuestOpen = {
  table: { id: string; label: string; seats: number };
  propertyId: string;
  propertyName: string;
  menu: GuestMenuItem[];
  openLines?: GuestTabLine[] | null;
  dueNu?: number;
  billRequested?: boolean;
};

type CartLine = { key: string; menuItemId: string; name: string; priceNu: number; qty: number; note: string };

const PREP_CHIPS = [
  "Less spicy",
  "Extra spicy",
  "No onion",
  "Less oil",
  "More gravy",
  "Allergy",
  "Pack to go",
];

const PHONE_KEY = "hos-guest-phone";
const POLL_MS = 10_000;
const GREEN = "#0f3d2e";
const SAFFRON = "#e8b86d";

function nu(n: number): string {
  return `Nu ${Math.round(n).toLocaleString("en-IN")}`;
}

function categoryLabel(raw: string): string {
  const s = raw.replace(/[_-]+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "Menu";
}

const TILE_TONES = [
  "bg-[#f3e6cf] text-[#7a4b12]",
  "bg-[#dcebe3] text-[#0f3d2e]",
  "bg-[#f6dcd3] text-[#8a2f17]",
  "bg-[#e1e4f2] text-[#2c3a73]",
  "bg-[#efe3f0] text-[#5c2a63]",
];

function toneFor(category: string): string {
  let h = 0;
  for (const ch of category) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILE_TONES[h % TILE_TONES.length]!;
}

async function readBody<T>(res: Response): Promise<{ ok?: boolean; error?: string; data?: T }> {
  try {
    return (await res.json()) as { ok?: boolean; error?: string; data?: T };
  } catch (err) {
    console.error("[guest-qr] non-JSON response", { status: res.status, err });
    return { ok: false, error: `Server returned HTTP ${res.status}` };
  }
}

export function GuestTableOrderPage() {
  const { token = "" } = useParams();
  const [data, setData] = useState<GuestOpen | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [askDish, setAskDish] = useState<GuestMenuItem | null>(null);
  const [askNote, setAskNote] = useState("");
  const [phone, setPhone] = useState(() => localStorage.getItem(PHONE_KEY) || "");
  const [sending, setSending] = useState(false);
  const [banner, setBanner] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [serviceBusy, setServiceBusy] = useState<string | null>(null);
  const sendKeyRef = useRef<string | null>(null);
  const sendingRef = useRef(false);

  const load = useCallback(
    async (quiet: boolean) => {
      try {
        const res = await fetch(apiAbsoluteUrl(`/v1/guest/table/${encodeURIComponent(token)}`).toString());
        const body = await readBody<GuestOpen>(res);
        if (!res.ok || !body.ok || !body.data) {
          if (!quiet) setLoadError(body.error || "This table QR is not open");
          return;
        }
        setLoadError(null);
        setData(body.data);
      } catch (err) {
        console.error("[guest-qr] menu load failed", err);
        if (!quiet) setLoadError(err instanceof Error ? err.message : "Network error");
      }
    },
    [token],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "hidden" || sendingRef.current) return;
      void load(true);
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 4500);
    return () => window.clearTimeout(id);
  }, [banner]);

  const categories = useMemo(() => {
    if (!data) return [] as Array<{ key: string; label: string; count: number }>;
    const counts = new Map<string, number>();
    for (const m of data.menu) counts.set(m.category, (counts.get(m.category) ?? 0) + 1);
    return [
      { key: "all", label: "All", count: data.menu.length },
      ...[...counts.keys()]
        .sort((a, b) => a.localeCompare(b))
        .map((key) => ({ key, label: categoryLabel(key), count: counts.get(key) ?? 0 })),
    ];
  }, [data]);

  const sections = useMemo(() => {
    if (!data) return [] as Array<{ key: string; label: string; items: GuestMenuItem[] }>;
    const q = search.trim().toLowerCase();
    const match = (m: GuestMenuItem) =>
      !q ||
      m.name.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      (m.description ?? "").toLowerCase().includes(q);
    const byCat = new Map<string, GuestMenuItem[]>();
    for (const m of data.menu) {
      if (category !== "all" && m.category !== category) continue;
      if (!match(m)) continue;
      const bag = byCat.get(m.category) ?? [];
      bag.push(m);
      byCat.set(m.category, bag);
    }
    return [...byCat.keys()]
      .sort((a, b) => a.localeCompare(b))
      .map((key) => ({ key, label: categoryLabel(key), items: byCat.get(key) ?? [] }));
  }, [data, category, search]);

  const cartCount = cart.reduce((n, l) => n + l.qty, 0);
  const cartNu = cart.reduce((n, l) => n + l.qty * l.priceNu, 0);
  const qtyFor = (id: string) => cart.filter((l) => l.menuItemId === id).reduce((n, l) => n + l.qty, 0);

  const changeCart = (updater: (prev: CartLine[]) => CartLine[]) => {
    sendKeyRef.current = null;
    setCart(updater);
  };

  const confirmAdd = () => {
    if (!askDish) return;
    const d = askDish;
    const note = askNote.trim().slice(0, 200);
    const key = `${d.id}::${note}`;
    changeCart((prev) => {
      const hit = prev.find((l) => l.key === key);
      if (hit) return prev.map((l) => (l.key === key ? { ...l, qty: Math.min(20, l.qty + 1) } : l));
      return [...prev, { key, menuItemId: d.id, name: d.name, priceNu: d.netPrice, qty: 1, note }];
    });
    setAskDish(null);
    setAskNote("");
  };

  const setLineQty = (key: string, qty: number) => {
    changeCart((prev) =>
      qty <= 0 ? prev.filter((l) => l.key !== key) : prev.map((l) => (l.key === key ? { ...l, qty: Math.min(20, qty) } : l)),
    );
  };

  const decItem = (menuItemId: string) => {
    const last = [...cart].reverse().find((l) => l.menuItemId === menuItemId);
    if (last) setLineQty(last.key, last.qty - 1);
  };

  const sendOrder = async () => {
    if (!cart.length || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    if (!sendKeyRef.current) sendKeyRef.current = crypto.randomUUID();
    const trimmedPhone = phone.trim();
    localStorage.setItem(PHONE_KEY, trimmedPhone);
    try {
      const res = await fetch(apiAbsoluteUrl(`/v1/guest/table/${encodeURIComponent(token)}/order`).toString(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          lines: cart.map((l) => ({ menuItemId: l.menuItemId, qty: l.qty, note: l.note || undefined })),
          guestPhone: trimmedPhone || undefined,
          idempotencyKey: sendKeyRef.current,
        }),
      });
      const body = await readBody<unknown>(res);
      if (!res.ok || !body.ok) {
        setBanner({ tone: "error", text: body.error || "Order not sent — try again" });
        return;
      }
      sendKeyRef.current = null;
      setCart([]);
      setCartOpen(false);
      setBanner({ tone: "ok", text: `Sent to the kitchen for ${data?.table.label ?? "your table"}` });
      await load(true);
    } catch (err) {
      console.error("[guest-qr] order send failed", err);
      setBanner({ tone: "error", text: "Network problem — your order was not sent. Try again." });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const callService = async (kind: "waiter" | "water" | "bill") => {
    if (serviceBusy) return;
    setServiceBusy(kind);
    try {
      const res = await fetch(apiAbsoluteUrl(`/v1/guest/table/${encodeURIComponent(token)}/service`).toString(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind }),
      });
      const body = await readBody<unknown>(res);
      if (!res.ok || !body.ok) {
        setBanner({ tone: "error", text: body.error || "Request not sent" });
        return;
      }
      setBanner({
        tone: "ok",
        text:
          kind === "bill"
            ? "Bill requested — staff will bring it to your table"
            : kind === "water"
              ? "Water requested"
              : "A waiter is on the way",
      });
      if (kind === "bill") await load(true);
    } catch (err) {
      console.error("[guest-qr] service call failed", { kind, err });
      setBanner({ tone: "error", text: "Network problem — request not sent" });
    } finally {
      setServiceBusy(null);
    }
  };

  if (loadError && !data) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center bg-[#efece7] p-6 text-slate-900">
        <h1 className="m-0 text-2xl font-semibold">Table menu</h1>
        <p className="mt-2 text-sm text-slate-500">{loadError}</p>
        <button
          type="button"
          onClick={() => void load(false)}
          className="mt-4 self-start rounded-2xl px-4 py-2.5 text-sm font-semibold text-white"
          style={{ background: GREEN }}
        >
          Try again
        </button>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg items-center justify-center bg-[#efece7] p-6">
        <div className="text-center">
          <div className="mx-auto mb-3 h-10 w-10 rounded-2xl bg-[#0f3d2e]/15" />
          <p className="text-sm text-slate-500">Opening menu…</p>
        </div>
      </main>
    );
  }

  const tab = data.openLines ?? [];
  const dueNu = data.dueNu ?? 0;

  const tabPanel =
    tab.length > 0 ? (
      <section
        data-testid="guest-table-tab"
        className="rounded-[1.25rem] bg-white p-4 shadow-sm ring-1 ring-slate-900/5"
      >
        <div className="flex items-baseline justify-between">
          <h2 className="m-0 text-[15px] font-semibold">Your table so far</h2>
          <span className="font-mono text-[14px] font-semibold tabular-nums">{nu(dueNu)}</span>
        </div>
        <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
          {tab.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate">
                {l.qty}× {l.name}
              </span>
              <span className="shrink-0 font-mono tabular-nums text-slate-500">{nu(l.lineNet)}</span>
            </li>
          ))}
        </ul>
        <p className="m-0 mt-2 text-[11px] text-slate-500">Prices before GST and service charge</p>
      </section>
    ) : null;

  const menuColumn = (
    <>
      <div className="sticky top-0 z-[2] space-y-2 bg-[#efece7]/95 px-3 pb-2 pt-2">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") (e.target as HTMLInputElement).blur();
            }}
            placeholder="Search dishes"
            aria-label="Search dishes"
            data-testid="guest-menu-search"
            className="w-full rounded-2xl border-0 bg-white py-3 pl-10 pr-3 text-sm shadow-sm outline-none ring-1 ring-slate-900/5 focus:ring-2 focus:ring-[#0f3d2e]/30"
          />
        </label>
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5" role="tablist" aria-label="Menu categories">
          {categories.map((c) => (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={category === c.key}
              onClick={() => setCategory(c.key)}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition-colors ${
                category === c.key ? "text-white" : "bg-white text-slate-700 ring-1 ring-slate-900/5"
              }`}
              style={category === c.key ? { background: GREEN } : undefined}
            >
              {c.label}
              <span className={`font-mono text-[11px] ${category === c.key ? "text-white/70" : "text-slate-400"}`}>
                {c.count}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-4 px-3 pb-36 lg:pb-8">
        {sections.map((section) => (
          <section key={section.key} data-testid={`guest-cat-${section.key}`}>
            <h2 className="m-0 mb-1.5 px-0.5 py-1.5 text-[13px] font-semibold text-slate-500">{section.label}</h2>
            <ul className="m-0 list-none space-y-1.5 p-0">
              {section.items.map((d) => {
                const inCart = qtyFor(d.id);
                return (
                  <li
                    key={d.id}
                    data-testid="guest-dish"
                    className="flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-sm ring-1 ring-slate-900/5"
                  >
                    <div
                      aria-hidden
                      className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-[18px] font-semibold ${toneFor(d.category)}`}
                    >
                      {d.name.trim().charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-[14px] font-semibold">{d.name}</p>
                      {d.description ? (
                        <p className="m-0 mt-0.5 line-clamp-2 text-[12px] leading-snug text-slate-500">
                          {d.description}
                        </p>
                      ) : null}
                      <p className="m-0 mt-0.5 font-mono text-[13px] tabular-nums text-slate-700">{nu(d.netPrice)}</p>
                    </div>
                    {inCart > 0 ? (
                      <div className="flex shrink-0 items-center gap-1 rounded-xl bg-[#f3f1ed] p-0.5">
                        <button
                          type="button"
                          aria-label={`Remove one ${d.name}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg"
                          onClick={() => decItem(d.id)}
                        >
                          <Minus className="h-4 w-4" aria-hidden />
                        </button>
                        <span className="min-w-[1.25rem] text-center font-mono text-sm tabular-nums">{inCart}</span>
                        <button
                          type="button"
                          aria-label={`Add another ${d.name}`}
                          disabled={data.billRequested}
                          className="flex h-9 w-9 items-center justify-center rounded-lg disabled:opacity-40"
                          onClick={() => {
                            setAskDish(d);
                            setAskNote("");
                          }}
                        >
                          <Plus className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        data-testid="guest-dish-add"
                        disabled={data.billRequested}
                        className="shrink-0 rounded-xl px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-40"
                        style={{ background: GREEN }}
                        onClick={() => {
                          setAskDish(d);
                          setAskNote("");
                        }}
                      >
                        Add
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {sections.length === 0 ? (
          <p className="m-0 rounded-xl bg-white px-4 py-8 text-center text-sm text-slate-500 ring-1 ring-slate-900/5">
            {data.menu.length === 0
              ? "The guest menu is not published yet — please ask a waiter"
              : search.trim()
                ? "No dishes match that search"
                : "No dishes in this category"}
          </p>
        ) : null}
      </div>
    </>
  );

  const cartList = (
    <ul className="m-0 list-none space-y-2 p-0">
      {cart.map((l) => (
        <li key={l.key} className="flex items-center gap-3 rounded-2xl bg-[#f7f5f1] p-2.5">
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[14px] font-semibold">{l.name}</p>
            <p className="m-0 font-mono text-[12px] tabular-nums text-slate-500">
              {nu(l.priceNu)}
              {l.note ? ` · ${l.note}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-white p-0.5 ring-1 ring-slate-900/5">
            <button
              type="button"
              aria-label={`Remove one ${l.name}`}
              className="flex h-9 w-9 items-center justify-center"
              onClick={() => setLineQty(l.key, l.qty - 1)}
            >
              <Minus className="h-4 w-4" aria-hidden />
            </button>
            <span className="min-w-[1.25rem] text-center font-mono text-sm tabular-nums">{l.qty}</span>
            <button
              type="button"
              aria-label={`Add one ${l.name}`}
              className="flex h-9 w-9 items-center justify-center"
              onClick={() => setLineQty(l.key, l.qty + 1)}
            >
              <Plus className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );

  const sendControls = (
    <>
      <input
        type="tel"
        inputMode="tel"
        placeholder="+975 phone (optional)"
        aria-label="Phone number (optional)"
        value={phone}
        onChange={(e) => setPhone(e.target.value.slice(0, 40))}
        className="w-full rounded-2xl border-0 bg-[#f3f1ed] px-4 py-3.5 text-sm outline-none ring-1 ring-slate-900/5 focus:ring-2 focus:ring-[#0f3d2e]/30"
      />
      <button
        type="button"
        disabled={sending || data.billRequested || cart.length === 0}
        data-testid="guest-send-order"
        className="w-full rounded-2xl py-3.5 text-[15px] font-semibold text-slate-950 disabled:opacity-40"
        style={{ background: SAFFRON }}
        onClick={() => void sendOrder()}
      >
        {sending ? "Sending…" : `Send to kitchen · ${nu(cartNu)}`}
      </button>
    </>
  );

  return (
    <main
      className="mx-auto flex min-h-dvh max-w-lg flex-col bg-[#efece7] text-slate-900 lg:max-w-6xl"
      data-testid="guest-table-order"
    >
      <header
        className="sticky top-0 z-20 px-3 pb-2.5 pt-[max(0.65rem,env(safe-area-inset-top))] text-[#f7f4ef]"
        style={{ background: GREEN }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="m-0 truncate text-[12px] font-medium" style={{ color: SAFFRON }}>
              {data.propertyName}
            </p>
            <h1 className="m-0 truncate text-lg font-semibold">
              {data.table.label}
              {data.billRequested ? " · bill requested" : ""}
            </h1>
          </div>
          {dueNu > 0 ? (
            <p className="m-0 shrink-0 font-mono text-[13px] font-semibold tabular-nums text-white/85">{nu(dueNu)}</p>
          ) : null}
        </div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto">
          {(
            [
              ["waiter", "Waiter", Bell],
              ["water", "Water", Droplets],
              ["bill", "Bill", Receipt],
            ] as const
          ).map(([kind, label, Icon]) => (
            <button
              key={kind}
              type="button"
              disabled={serviceBusy !== null || (data.billRequested && kind === "bill")}
              data-testid={`guest-service-${kind}`}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold text-[#0f3d2e] ring-1 ring-black/10 disabled:opacity-50"
              style={{ background: kind === "bill" ? SAFFRON : "#f7f4ef" }}
              onClick={() => void callService(kind)}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
              {serviceBusy === kind ? "Sending…" : label}
            </button>
          ))}
        </div>
      </header>

      {banner ? (
        <p
          role={banner.tone === "error" ? "alert" : "status"}
          className={`m-0 flex items-center gap-2 px-4 py-2.5 text-xs font-medium ${
            banner.tone === "error" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"
          }`}
        >
          {banner.tone === "ok" ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
          {banner.text}
        </p>
      ) : null}

      <div className="mt-2 px-3 lg:hidden">{tabPanel}</div>
      <div className="flex min-h-0 flex-1 flex-col lg:hidden">{menuColumn}</div>

      <div className="hidden min-h-0 flex-1 gap-4 px-3 py-3 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl ring-1 ring-slate-900/5">{menuColumn}</div>
        <aside className="flex min-h-0 flex-col gap-3">
          {tabPanel}
          <div className="rounded-[1.25rem] bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
            <h3 className="m-0 text-[16px] font-semibold">Your order</h3>
            {cart.length === 0 ? (
              <p className="m-0 mt-2 text-[13px] text-slate-500">Add dishes from the menu</p>
            ) : (
              <div className="mt-2 flex flex-col gap-2.5">
                <div className="max-h-[40vh] overflow-y-auto">{cartList}</div>
                {sendControls}
              </div>
            )}
          </div>
        </aside>
      </div>

      {cartCount > 0 && !cartOpen ? (
        <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg px-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] lg:hidden">
          <button
            type="button"
            data-testid="guest-cart-bar"
            className="flex w-full items-center justify-between rounded-[1.35rem] px-5 py-4 text-left text-white shadow-[0_16px_40px_rgba(15,61,46,0.35)]"
            style={{ background: GREEN }}
            onClick={() => setCartOpen(true)}
          >
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold leading-tight">
                {cartCount} item{cartCount === 1 ? "" : "s"} ready
              </span>
              <span className="mt-0.5 block text-[11px] font-medium opacity-75">Review, then send to kitchen</span>
            </span>
            <span className="shrink-0 font-mono text-lg font-semibold tabular-nums">{nu(cartNu)}</span>
          </button>
        </div>
      ) : null}

      {cartOpen && cartCount > 0 ? (
        <div className="fixed inset-0 z-30 mx-auto flex max-w-lg flex-col justify-end lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close order"
            onClick={() => setCartOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Your order"
            className="relative z-10 max-h-[min(80dvh,660px)] overflow-hidden rounded-t-[1.75rem] bg-white shadow-[0_-20px_50px_rgba(15,23,42,0.2)]"
          >
            <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between px-5 pb-2 pt-3">
              <h3 className="m-0 text-xl font-semibold">Your order</h3>
              <button
                type="button"
                className="text-[13px] font-semibold text-slate-500"
                onClick={() => setCartOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="max-h-[40dvh] overflow-y-auto px-4 pb-2">{cartList}</div>
            <div className="space-y-2.5 border-t border-slate-100 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              <div className="flex items-baseline justify-between px-1">
                <span className="text-[12px] font-medium text-slate-500">Total before tax</span>
                <span className="font-mono text-2xl font-semibold tabular-nums">{nu(cartNu)}</span>
              </div>
              {sendControls}
            </div>
          </div>
        </div>
      ) : null}

      {askDish ? (
        <div className="fixed inset-0 z-40 flex flex-col justify-end" data-testid="guest-prep-ask">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close"
            onClick={() => setAskDish(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Add ${askDish.name}`}
            className="relative z-10 mx-auto w-full max-w-lg overflow-hidden rounded-t-[1.75rem] bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-4">
              <div className="min-w-0">
                <h3 className="m-0 truncate text-xl font-semibold">{askDish.name}</h3>
                <p className="m-0 mt-0.5 font-mono text-sm text-slate-500">{nu(askDish.netPrice)}</p>
                {askDish.description ? (
                  <p className="m-0 mt-1 text-[13px] leading-snug text-slate-500">{askDish.description}</p>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Close"
                className="rounded-full p-2"
                onClick={() => setAskDish(null)}
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <div className="flex flex-wrap gap-2 px-5 pb-3">
              {PREP_CHIPS.map((chip) => {
                const parts = askNote.split(" · ").filter(Boolean);
                const on = parts.includes(chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={on}
                    className={`rounded-full px-3 py-2 text-[12px] font-semibold ${
                      on ? "text-white" : "bg-[#f3f1ed] text-slate-700 ring-1 ring-slate-900/5"
                    }`}
                    style={on ? { background: GREEN } : undefined}
                    onClick={() => {
                      const next = on ? parts.filter((p) => p !== chip) : [...parts, chip];
                      setAskNote(next.join(" · ").slice(0, 200));
                    }}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
            <div className="px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <input
                className="w-full rounded-2xl border-0 bg-[#f3f1ed] px-4 py-3.5 text-sm outline-none ring-1 ring-slate-900/5"
                value={askNote}
                onChange={(e) => setAskNote(e.target.value.slice(0, 200))}
                placeholder="Note for the kitchen (optional)"
                aria-label="Note for the kitchen"
              />
              <div className="mt-3 grid grid-cols-[0.9fr_1.4fr] gap-2">
                <button
                  type="button"
                  className="rounded-2xl py-3.5 text-[13px] font-semibold text-slate-600 ring-1 ring-slate-900/10"
                  onClick={() => setAskDish(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="guest-prep-confirm"
                  className="rounded-2xl py-3.5 text-[13px] font-semibold text-slate-950"
                  style={{ background: SAFFRON }}
                  onClick={confirmAdd}
                >
                  Add to order
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
