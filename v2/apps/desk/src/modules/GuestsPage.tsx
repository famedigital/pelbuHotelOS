import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  guestCrmMatchesQuery,
  guestCrmSearchHaystack,
  stayOverlapsRange,
  staysToCsv,
  sumGuestStayMoney,
  type GuestStayMoneyInput,
} from "@hos-v2/domain";
import {
  Badge,
  Button,
  EmptyState,
  GlassPanel,
  SheetFrame,
  SheetGrid,
  SheetMoreMenu,
  SheetRibbon,
} from "@hos-v2/ui";
import { readDeskProperty } from "../lib/desk-session";
import {
  folioTotals,
  formatNu,
  isDeferredPartyId,
  useFrontOfficeStore,
  type Stay,
} from "../lib/front-office-store";
import { escapePrintHtml, printHtmlDocument } from "../lib/print-html";
import { occupancyCodeFromAdults, withOccupancyLabel } from "../lib/stay-occupancy";
import { GuestRosterImportBar } from "../components/GuestRosterImportBar";
import { guestPreregUrl, issueGuestPrereg } from "../lib/guest-prereg-remote";
import { isApiUuid } from "../lib/fo-remote";

type GuestDossier = {
  key: string;
  name: string;
  nationality: string;
  passportOrCid: string;
  phone: string;
  email: string;
  vip: boolean;
  stays: Stay[];
  ltv: number;
  flag: "vip" | "frequent" | "spender" | "normal";
};

function stayMoney(s: Stay): GuestStayMoneyInput {
  const t = folioTotals(s);
  return {
    checkIn: s.checkIn,
    checkOut: s.checkOut,
    charged: t.charged,
    paid: t.paid,
    balance: t.balance,
    guestName: s.guestName,
    confirmationNo: s.confirmationNo,
    roomNumber: s.roomNumber,
    status: s.status,
    companions: s.companions?.map((c) => ({ name: c.name, fullName: c.name })),
    notes: s.notes,
    agencyName: s.agencyName,
    groupName: s.groupName,
  };
}

function notesKey(propertySlug: string, dossierKey: string): string {
  return `hos.v2.guestNotes.${propertySlug}.${dossierKey}`;
}

export function GuestsPage() {
  const navigate = useNavigate();
  const stays = useFrontOfficeStore((s) => s.stays);
  const openStay = useFrontOfficeStore((s) => s.openStay);
  const openFastBook = useFrontOfficeStore((s) => s.openFastBook);
  const updateStayGuestRoster = useFrontOfficeStore((s) => s.updateStayGuestRoster);
  const propertySlug =
    readDeskProperty()?.slug?.trim() ||
    localStorage.getItem("hos.v2.propertySlug")?.trim() ||
    "demo-hotel";

  const [q, setQ] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [kpi, setKpi] = useState<"all" | "inhouse" | "vip" | "unpaid" | "missing">(
    "all",
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [prefNote, setPrefNote] = useState("");
  const [prefTick, setPrefTick] = useState(0);

  const dossiers = useMemo(() => {
    const map = new Map<string, GuestDossier>();
    for (const s of stays) {
      const key = (s.agencyName || s.groupName || s.passportOrCid || s.guestName).trim();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          name: s.agencyName || s.groupName || s.guestName,
          nationality: s.nationality,
          passportOrCid: s.passportOrCid,
          phone: s.guestPhone,
          email: s.guestEmail,
          vip: s.vip,
          stays: [s],
          ltv: Math.max(0, folioTotals(s).charged) + s.depositPaid,
          flag: s.vip ? "vip" : "normal",
        });
      } else {
        existing.stays.push(s);
        existing.vip = existing.vip || s.vip;
        existing.ltv += folioTotals(s).charged + s.depositPaid;
        if (!existing.nationality && s.nationality) existing.nationality = s.nationality;
      }
    }
    for (const d of map.values()) {
      if (d.stays.length >= 2) d.flag = d.vip ? "vip" : "frequent";
      if (d.ltv > 40000) d.flag = d.vip ? "vip" : "spender";
      if (d.vip) d.flag = "vip";
    }
    return [...map.values()].sort((a, b) => b.ltv - a.ltv);
  }, [stays]);

  const searched = useMemo(() => {
    return dossiers.filter((d) => {
      const dateScoped = d.stays.filter((s) =>
        stayOverlapsRange(s, fromDate, toDate),
      );
      if (dateScoped.length === 0) return false;
      const hay = guestCrmSearchHaystack({
        name: d.name,
        passportOrCid: d.passportOrCid,
        nationality: d.nationality,
        phone: d.phone,
        stays: dateScoped.map(stayMoney),
      });
      return guestCrmMatchesQuery(hay, q);
    });
  }, [dossiers, q, fromDate, toDate]);

  const missingId = (d: GuestDossier) => {
    const id = (d.passportOrCid ?? "").trim();
    return !id || id.length < 4 || isDeferredPartyId(id);
  };
  const unpaidGuest = (d: GuestDossier) =>
    d.stays.some((s) => folioTotals(s).balance > 0.5);
  const inHouseGuest = (d: GuestDossier) =>
    d.stays.some((s) => s.status === "checked_in");

  const kpiCounts = useMemo(
    () => ({
      inhouse: searched.filter(inHouseGuest).length,
      vip: searched.filter((d) => d.flag === "vip").length,
      unpaid: searched.filter(unpaidGuest).length,
      missing: searched.filter(missingId).length,
    }),
    [searched],
  );

  const filtered = useMemo(() => {
    if (kpi === "inhouse") return searched.filter(inHouseGuest);
    if (kpi === "vip") return searched.filter((d) => d.flag === "vip");
    if (kpi === "unpaid") return searched.filter(unpaidGuest);
    if (kpi === "missing") return searched.filter(missingId);
    return searched;
  }, [searched, kpi]);

  const selected = filtered.find((d) => d.key === selectedKey) ?? filtered[0] ?? null;

  const selectedStays = useMemo(() => {
    if (!selected) return [];
    return selected.stays
      .filter((s) => stayOverlapsRange(s, fromDate, toDate))
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  }, [selected, fromDate, toDate]);

  const money = useMemo(
    () => sumGuestStayMoney(selectedStays.map(stayMoney)),
    [selectedStays],
  );

  useEffect(() => {
    if (!selected) {
      setPrefNote("");
      return;
    }
    try {
      setPrefNote(localStorage.getItem(notesKey(propertySlug, selected.key)) ?? "");
    } catch {
      setPrefNote("");
    }
  }, [selected?.key, propertySlug, prefTick]);

  const savePref = () => {
    if (!selected) return;
    try {
      localStorage.setItem(notesKey(propertySlug, selected.key), prefNote.trim());
      setPrefTick((n) => n + 1);
      toast.success("Desk note saved", { description: selected.name });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save note");
    }
  };

  const exportCsv = () => {
    if (!selected || selectedStays.length === 0) {
      toast.error("Nothing to export");
      return;
    }
    const csv = staysToCsv(selectedStays.map(stayMoney));
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selected.name.replace(/[^\w.-]+/g, "_")}-stays.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV exported", { description: `${selectedStays.length} stay(s)` });
  };

  const printDossier = () => {
    if (!selected) return;
    try {
      const rows = selectedStays
        .map((s) => {
          const t = folioTotals(s);
          return `<tr>
          <td>${escapePrintHtml(s.confirmationNo)}</td>
          <td>${escapePrintHtml(s.guestName)}</td>
          <td>${escapePrintHtml(s.checkIn)} → ${escapePrintHtml(s.checkOut)}</td>
          <td>${escapePrintHtml(withOccupancyLabel(s.roomNumber ?? "—", s.adults))}</td>
          <td>${escapePrintHtml(s.status)}</td>
          <td style="text-align:right">${t.charged.toFixed(2)}</td>
          <td style="text-align:right">${t.paid.toFixed(2)}</td>
          <td style="text-align:right">${t.balance.toFixed(2)}</td>
        </tr>`;
        })
        .join("");
      printHtmlDocument(
        `<!doctype html><html><head><title>${escapePrintHtml(selected.name)} · Guests CRM</title>
<style>
  body{font-family:Georgia,serif;padding:24px;color:#111}
  h1{font-size:20px;margin:0 0 6px}
  .meta{color:#555;font-size:13px;margin-bottom:14px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th,td{border:1px solid #ccc;padding:6px 8px}
  th{background:#f4f4f4;text-align:left}
  .kpis{display:flex;gap:16px;margin:12px 0 18px;font-size:13px}
</style></head><body>
<h1>${escapePrintHtml(selected.name)}</h1>
<div class="meta">${escapePrintHtml(propertySlug)} · ${escapePrintHtml(fromDate || "any")} → ${escapePrintHtml(toDate || "any")} · ${selectedStays.length} stay(s)</div>
<div class="kpis">
  <div><strong>Total</strong> Nu ${money.charged.toFixed(2)}</div>
  <div><strong>Paid</strong> Nu ${money.paid.toFixed(2)}</div>
  <div><strong>Unpaid</strong> Nu ${money.unpaid.toFixed(2)}</div>
</div>
${prefNote.trim() ? `<p><strong>Desk notes</strong><br/>${escapePrintHtml(prefNote.trim())}</p>` : ""}
<table>
  <thead><tr><th>Conf</th><th>Guest</th><th>Stay</th><th>Rm</th><th>Status</th><th>Charged</th><th>Paid</th><th>Balance</th></tr></thead>
  <tbody>${rows}</tbody>
</table>
</body></html>`,
        `${selected.name} · Guests CRM`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Print failed");
    }
  };

  return (
    <SheetFrame>
      <SheetRibbon
        title="Guests"
        find={
          <>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQ("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search name, guest, conf #, room"
              aria-label="Search guests"
              className="min-w-[180px] flex-1"
            />
            <input type="date" aria-label="From" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            <input type="date" aria-label="To" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </>
        }
        chips={
          <>
            <span className="hos-sheet-chip">Profiles {dossiers.length}</span>
            <span className="hos-sheet-chip">VIP {dossiers.filter((d) => d.flag === "vip").length}</span>
            <span className="hos-sheet-chip">Frequent {dossiers.filter((d) => d.flag === "frequent").length}</span>
            <span className="hos-sheet-chip">LTV {formatNu(dossiers.reduce((s, d) => s + d.ltv, 0))}</span>
          </>
        }
        more={
          <SheetMoreMenu
            items={[
              { id: "csv", label: "Export CSV", onSelect: exportCsv, disabled: !selected },
              { id: "print", label: "Print", onSelect: printDossier, disabled: !selected },
              { id: "insights", label: "Insights", onSelect: () => navigate("/reports?intel=guests") },
            ]}
          />
        }
        primary={
          <Button size="sm" onClick={() => openFastBook()}>
            Fast Book guest
          </Button>
        }
      />
      <SheetGrid>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["inhouse", "In-house", kpiCounts.inhouse],
                ["vip", "VIP", kpiCounts.vip],
                ["unpaid", "Unpaid", kpiCounts.unpaid],
                ["missing", "Missing ID", kpiCounts.missing],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                aria-pressed={kpi === id}
                onClick={() => setKpi((cur) => (cur === id ? "all" : id))}
                className={`rounded-xl border px-3 py-2 text-left ${
                  kpi === id
                    ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_10%,var(--hos-cell))]"
                    : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
                  {label}
                </div>
                <div className="mt-0.5 text-xl font-bold tabular-nums text-[var(--hos-ink)]">
                  {count}
                </div>
              </button>
            ))}
          </div>
          <GuestRosterImportBar
            stays={stays
              .filter((s) => stayOverlapsRange(s, fromDate, toDate))
              .map((s) => ({
                stayId: s.id,
                confirmationNo: s.confirmationNo,
                roomNumber: s.roomNumber,
                guestName: s.guestName,
              }))}
            applyLabel="Save matched IDs"
            onApply={async (matches) => {
              let ok = 0;
              for (const match of matches) {
                const res = await updateStayGuestRoster(match.stayId, {
                  guestName: match.row.guestName || undefined,
                  passportOrCid: match.row.passportOrCid || undefined,
                  nationality: match.row.nationality || undefined,
                  companions: match.row.companionName.trim()
                    ? [
                        {
                          name: match.row.companionName.trim(),
                          passportOrCid: match.row.companionPassportOrCid.trim() || undefined,
                          nationality: match.row.companionNationality.trim() || undefined,
                        },
                      ]
                    : undefined,
                });
                if (!res.ok) {
                  toast.error(res.error, { description: `Saved ${ok}/${matches.length}` });
                  return;
                }
                ok += 1;
              }
              toast.success(`Guest IDs saved · ${ok}`);
            }}
          />
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-hidden lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.9fr)]">
          <GlassPanel className="flex min-h-0 flex-col overflow-hidden p-0">
            {filtered.length === 0 ? (
              <div className="p-3">
                <EmptyState title="No guests" description="Widen dates, clear search, or reset the KPI filter." />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-ink)_3%,var(--hos-cell))] text-[10px] uppercase tracking-wide text-[var(--hos-ink-3)]">
                      <th className="px-3 py-2">Guest</th>
                      <th className="px-3 py-2">Passport / CID</th>
                      <th className="px-3 py-2">Nationality</th>
                      <th className="px-3 py-2 text-right">Stays</th>
                      <th className="px-3 py-2 text-right">LTV</th>
                      <th className="px-3 py-2">Flag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((d) => (
                      <tr
                        key={d.key}
                        tabIndex={0}
                        onClick={() => setSelectedKey(d.key)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedKey(d.key);
                          }
                        }}
                        className={`cursor-pointer border-b border-[var(--hos-line)] ${
                          selected?.key === d.key
                            ? "bg-[color-mix(in_srgb,var(--hos-primary)_8%,var(--hos-cell))]"
                            : "bg-[var(--hos-cell)] hover:bg-[color-mix(in_srgb,var(--hos-primary)_5%,var(--hos-cell))]"
                        }`}
                      >
                        <td className="px-3 py-2">
                          <strong className="block text-[var(--hos-ink)]">{d.name}</strong>
                          <span className="text-[10px] text-[var(--hos-ink-3)]">
                            {d.phone || "no phone"}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          {missingId(d) ? (
                            <span className="text-[var(--hos-ruby)]">
                              {d.passportOrCid || "Missing"}
                            </span>
                          ) : (
                            d.passportOrCid
                          )}
                        </td>
                        <td className="px-3 py-2">{d.nationality || "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.stays.length}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatNu(d.ltv)}
                        </td>
                        <td className="px-3 py-2">
                          <Badge
                            tone={
                              d.flag === "vip"
                                ? "vip"
                                : d.flag === "spender"
                                  ? "teal"
                                  : d.flag === "frequent"
                                    ? "default"
                                    : "muted"
                            }
                          >
                            {d.flag}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassPanel>

          {selected ? (
            <GlassPanel className="min-h-0 overflow-auto p-3">
              <h2 className="m-0 text-lg font-bold text-[var(--hos-ink)]">{selected.name}</h2>
              <p className="mt-1 text-xs text-[var(--hos-ink-3)]">
                {selected.passportOrCid || "—"} · {selected.nationality || "—"} ·{" "}
                {selected.phone || "no phone"}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge tone={selected.vip ? "vip" : "muted"}>
                  {selected.vip ? "VIP" : "Standard"}
                </Badge>
                <Badge tone="teal">{selected.flag}</Badge>
                <Badge tone="default">LTV {formatNu(selected.ltv)}</Badge>
              </div>

              <div className="mt-3 flex flex-wrap gap-2 text-[12px] font-semibold tabular-nums">
                <span className="hos-sheet-chip">Total {formatNu(money.charged)}</span>
                <span className="hos-sheet-chip">Paid {formatNu(money.paid)}</span>
                <span className="hos-sheet-chip">Unpaid {formatNu(money.unpaid)}</span>
              </div>

              <div className="mt-4 hos-cell rounded-xl p-3 text-xs">
                <strong>Preferences (desk notes)</strong>
                <textarea
                  className="mt-2 w-full resize-y rounded-lg border border-[var(--hos-line)] bg-[var(--hos-panel)] px-2.5 py-2 text-xs text-[var(--hos-ink)]"
                  rows={3}
                  placeholder="Pillow / floor / dietary / group ops notes…"
                  value={prefNote}
                  onChange={(e) => setPrefNote(e.target.value)}
                />
                <Button className="mt-2" size="sm" variant="secondary" onClick={savePref}>
                  Save note
                </Button>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2">
                <strong className="block text-sm">
                  Stay history · {selectedStays.length}
                </strong>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void (async () => {
                        const stay = selectedStays.find((s) => s.status !== "checked_out") ?? selectedStays[0];
                        if (!stay) {
                          toast.error("No stay to pre-register");
                          return;
                        }
                        const bookingId = isApiUuid(stay.apiBookingId)
                          ? stay.apiBookingId
                          : isApiUuid(stay.id)
                            ? stay.id
                            : null;
                        if (!bookingId) {
                          toast.error("Save the booking first so a pre-reg link can be issued");
                          return;
                        }
                        const res = await issueGuestPrereg(bookingId);
                        if (!res.ok) {
                          toast.error(res.error);
                          return;
                        }
                        await navigator.clipboard.writeText(guestPreregUrl(res.data.token));
                        toast.success("Pre-reg link copied");
                      })();
                    }}
                  >
                    Pre-reg link
                  </Button>
                  <Button size="sm" variant="ghost" onClick={exportCsv}>
                    Export
                  </Button>
                  <Button size="sm" variant="ghost" onClick={printDossier}>
                    Print
                  </Button>
                </div>
              </div>
              <ul className="mt-2 m-0 list-none space-y-2 p-0">
                {selectedStays.length === 0 ? (
                  <li className="text-xs text-[var(--hos-ink-3)]">No stays in date range.</li>
                ) : (
                  selectedStays.map((s) => {
                    const t = folioTotals(s);
                    return (
                      <li
                        key={s.id}
                        className="hos-cell flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--hos-primary)]">
                            {s.confirmationNo} · {s.guestName}
                          </div>
                          <div className="text-[var(--hos-ink-3)]">
                            {s.checkIn} → {s.checkOut} · Rm {s.roomNumber ?? "—"}
                            {occupancyCodeFromAdults(s.adults)
                              ? ` · ${occupancyCodeFromAdults(s.adults)}`
                              : ""}{" "}
                            · {s.status}
                          </div>
                          <div className="mt-0.5 tabular-nums text-[10px] text-[var(--hos-ink-2)]">
                            Total {formatNu(t.charged)} · Paid {formatNu(t.paid)} · Bal{" "}
                            {formatNu(t.balance)}
                          </div>
                        </div>
                        <Button size="sm" variant="secondary" onClick={() => openStay(s.id)}>
                          StayHub
                        </Button>
                      </li>
                    );
                  })
                )}
              </ul>
            </GlassPanel>
          ) : (
            <GlassPanel className="flex min-h-0 items-center justify-center p-4">
              <EmptyState title="Pick a guest" description="Click a row to see stays, LTV, and StayHub." />
            </GlassPanel>
          )}
          </div>
        </div>
      </SheetGrid>
    </SheetFrame>
  );
}
