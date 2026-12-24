/**
 * Hotel Invoice Design studio — factory letterhead + sectioned body.
 * Staff toggle Gokora-style field blocks; until a design is saved, papers print the factory layout.
 */
import { useEffect, useMemo, useState, useTransition } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button, ModuleFrame } from "@hos-v2/ui";
import {
  FACTORY_INVOICE_DESIGN,
  invoiceDesignWithPropertyDefaults,
  parseInvoiceDesign,
  type InvoiceDesign,
} from "../lib/invoice-design";
import { isPunatshangchuCottagesPaper } from "../lib/punatshangchu-invoice";
import { readDeskProperty } from "../lib/desk-session";
import { loadInvoiceDesign, saveInvoiceDesign } from "../lib/invoice-design-remote";
import { hotelLetterheadFromStore } from "../lib/hotel-letterhead";
import { HotelStayBillSheet } from "./HotelStayBillSheet";
import { useSettingsStore } from "../lib/settings-store";
import { formatPaperDocNo } from "../lib/paper-numbers";

const TOGGLES: {
  key: keyof Omit<InvoiceDesign, "paper" | "footerNote" | "preparedByName" | "preparedByDesignation">;
  label: string;
}[] = [
  { key: "showLogo", label: "Logo" },
  { key: "showAddress", label: "Address" },
  { key: "showTpn", label: "TPN" },
  { key: "showGstTpn", label: "GST TPN" },
  { key: "showLicense", label: "License" },
  { key: "showAccount", label: "Bank account" },
  { key: "showBankQr", label: "Bank QR" },
  { key: "showEmail", label: "Email" },
  { key: "showSignatures", label: "Signatures" },
];

export function InvoiceDesignPage() {
  const hotelName = useSettingsStore((s) => s.hotelName);
  const letterheadKey = useSettingsStore((s) =>
    [
      s.hotelName,
      s.address,
      s.phone,
      s.email,
      s.tpn,
      s.gstTpn,
      s.tradeLicense,
      s.logoUrl,
      s.bankName,
      s.bnbAccountNo,
      s.bankQrUrl,
      s.dzongkhag,
    ].join("\u001f"),
  );
  const punatshangchuPaper = isPunatshangchuCottagesPaper({
    slug: readDeskProperty()?.slug,
    name: hotelName || readDeskProperty()?.name,
  });
  const [design, setDesign] = useState<InvoiceDesign>(() =>
    invoiceDesignWithPropertyDefaults(
      parseInvoiceDesign(useSettingsStore.getState().invoiceDesign),
      punatshangchuPaper,
    ),
  );
  const [pending, start] = useTransition();
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadInvoiceDesign()
      .then((d) => {
        if (!cancelled) setDesign(invoiceDesignWithPropertyDefaults(d, punatshangchuPaper));
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[invoice-design] page load", msg);
        if (!cancelled) setLoadError(msg);
      });
    return () => {
      cancelled = true;
    };
  }, [punatshangchuPaper]);

  const previewLetterhead = useMemo(() => {
    const base = hotelLetterheadFromStore();
    return { ...base, design };
  }, [design, hotelName, letterheadKey]);

  const save = () => {
    start(async () => {
      const res = await saveInvoiceDesign(design);
      if (!res.ok) {
        toast.error("Design not saved", { description: res.error });
        return;
      }
      toast.success("Invoice design saved");
    });
  };

  return (
    <ModuleFrame title="Invoice Design" description="Letterhead, account, QR and sectioned hotel bills">
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <aside className="rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-surface)] p-4">
          <p className="m-0 text-xs text-[var(--hos-ink-3)]">
            Factory paper prints logo, address, TPN, GST TPN, license, account and bank QR. Empty department bars stay hidden.
          </p>
          <div className="mt-3 grid gap-2">
            <label className="grid gap-1 text-xs font-medium">
              Paper
              <select
                value={design.paper}
                onChange={(e) => setDesign((d) => ({ ...d, paper: e.target.value === "80" ? "80" : "a4" }))}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm"
              >
                <option value="a4">A4</option>
                <option value="80">80 mm</option>
              </select>
            </label>
            {TOGGLES.map((t) => (
              <label key={t.key} className="flex items-center justify-between text-xs font-medium">
                {t.label}
                <input
                  type="checkbox"
                  checked={design[t.key]}
                  onChange={(e) => setDesign((d) => ({ ...d, [t.key]: e.target.checked }))}
                />
              </label>
            ))}
            <label className="grid gap-1 text-xs font-medium">
              Prepared by
              <input
                value={design.preparedByName}
                maxLength={80}
                onChange={(e) => setDesign((d) => ({ ...d, preparedByName: e.target.value }))}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm"
                placeholder="Name on the invoice"
              />
            </label>
            <label className="grid gap-1 text-xs font-medium">
              Footer note
              <textarea
                value={design.footerNote}
                maxLength={500}
                onChange={(e) => setDesign((d) => ({ ...d, footerNote: e.target.value }))}
                className="min-h-16 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm"
              />
            </label>
          </div>
          {loadError ? <p className="mt-2 text-xs text-red-600">{loadError}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={pending} onClick={save}>
              {pending ? "Saving…" : "Save design"}
            </Button>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() =>
                setDesign(
                  invoiceDesignWithPropertyDefaults({ ...FACTORY_INVOICE_DESIGN }, punatshangchuPaper),
                )
              }
            >
              Reset factory
            </Button>
          </div>
          <p className="mt-3 text-[11px] text-[var(--hos-ink-3)]">
            Account and QR images are set in{" "}
            <Link className="underline" to="/settings?tab=payments">
              Settings → Payments
            </Link>
            .
          </p>
        </aside>
        <div className="overflow-auto rounded-2xl bg-[#ebe6df] p-4">
          <HotelStayBillSheet
            letterhead={previewLetterhead}
            title="TAX INVOICE"
            paperNo={formatPaperDocNo({ dept: "R", year: 2026, serial: 42 })}
            ledgerNo="INV00042"
            registrationNo="PREVIEW"
            issueDateIso="2026-12-24"
            billToName="Preview guest"
            guestDetails="Preview guest, Preview guest 2"
            groupName="Preview group"
            groupRoomCount={2}
            checkIn="2026-12-22"
            checkOut="2026-12-24"
            sections={[
              {
                id: "room",
                title: "Room",
                dept: "R",
                roomRows: [
                  {
                    name: "Preview guest",
                    roomLabel: "C1-101 · Cottage · DBL",
                    checkIn: "2026-12-22",
                    checkOut: "2026-12-24",
                    nationality: "BT",
                    nights: 2,
                    rate: 3500,
                    amount: 8050,
                  },
                  {
                    name: "Preview guest 2",
                    roomLabel: "C1-102 · Cottage · SGL",
                    checkIn: "2026-12-22",
                    checkOut: "2026-12-24",
                    nationality: "BT",
                    nights: 2,
                    rate: 3500,
                    amount: 8050,
                  },
                ],
              },
              {
                id: "food",
                title: "Food",
                dept: "F",
                items: [
                  {
                    name: "Breakfast × 4 pax × 300 × 2 mornings",
                    qty: 8,
                    rate: 300,
                    amount: 2760,
                  },
                  {
                    name: "Dinner × 4 pax × 500 × 2 nights",
                    qty: 8,
                    rate: 500,
                    amount: 4600,
                  },
                ],
              },
            ]}
            net={14000}
            sc={1400}
            gst={700}
            total={16100}
            scPct={10}
            gstPct={5}
            preparedBy={design.preparedByName || "Front desk"}
            compact
          />
        </div>
      </div>
    </ModuleFrame>
  );
}
