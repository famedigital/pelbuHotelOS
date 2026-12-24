import { amountInWordsNu } from "../lib/amount-in-words";
import type { BillSection } from "../lib/bill-sections";
import type { HotelLetterheadModel } from "../lib/hotel-letterhead";

function money(n: number) {
  return n.toLocaleString("en-BT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function shortDate(iso: string) {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export type HotelStayBillSheetProps = {
  letterhead: HotelLetterheadModel;
  title: string;
  paperNo: string;
  ledgerNo?: string | null;
  registrationNo?: string | null;
  issueDateIso: string;
  billToName: string;
  billToDetail?: string | null;
  guestDetails: string;
  groupName?: string | null;
  groupRoomCount?: number;
  checkIn?: string | null;
  checkOut?: string | null;
  sections: BillSection[];
  net: number;
  sc: number;
  gst: number;
  total: number;
  paid?: number;
  balance?: number;
  scPct: number;
  gstPct: number;
  preparedBy: string;
  compact?: boolean;
  thermal?: boolean;
  emptyHint?: string;
  proformaNote?: boolean;
};

export function HotelBillLetterhead({
  letterhead,
  compact = false,
}: {
  letterhead: HotelLetterheadModel;
  compact?: boolean;
}) {
  const d = letterhead.design;
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        {d.showLogo && letterhead.logoSrc ? (
          <img
            src={letterhead.logoSrc}
            alt=""
            className={compact ? "h-12 w-12 shrink-0 object-contain" : "h-[78px] w-[78px] shrink-0 object-contain"}
          />
        ) : null}
        <div className="min-w-0">
          <p className={`${compact ? "text-[18px]" : "text-[26px]"} leading-none font-bold tracking-tight`}>
            {letterhead.hotelName}
          </p>
          {d.showAddress && letterhead.address ? (
            <p className={`mt-1 leading-none ${compact ? "text-[12px]" : "text-[18px]"}`}>{letterhead.address}</p>
          ) : d.showAddress ? (
            <p className={`mt-1 leading-none ${compact ? "text-[12px]" : "text-[16px]"}`}>{letterhead.locality}</p>
          ) : null}
        </div>
      </div>
      <div className={`flex shrink-0 items-start gap-3 ${compact ? "text-[11px]" : "text-[12.5px]"} leading-[1.35] font-semibold`}>
        <div>
          {letterhead.contact ? <p>Contact: {letterhead.contact}</p> : null}
          {d.showTpn && letterhead.tpn ? <p>TPN# {letterhead.tpn}</p> : null}
          {d.showGstTpn && letterhead.gstTpn ? <p>GST TPN# {letterhead.gstTpn}</p> : null}
          {d.showLicense && letterhead.license ? <p>License# {letterhead.license}</p> : null}
          {d.showAccount && letterhead.bankAccount ? (
            <p>
              {letterhead.accountLabel} {letterhead.bankAccount}
            </p>
          ) : null}
          {d.showEmail && letterhead.email ? <p className="font-medium">{letterhead.email}</p> : null}
        </div>
        {d.showBankQr && letterhead.bankQrSrc ? (
          <img src={letterhead.bankQrSrc} alt="Bank QR" className={compact ? "h-14 w-14 object-contain" : "h-[72px] w-[72px] object-contain"} />
        ) : null}
      </div>
    </header>
  );
}

export function HotelStayBillSheet({
  letterhead,
  title,
  paperNo,
  ledgerNo,
  registrationNo,
  issueDateIso,
  billToName,
  billToDetail,
  guestDetails,
  groupName,
  groupRoomCount,
  checkIn,
  checkOut,
  sections,
  net,
  sc,
  gst,
  total,
  paid = 0,
  balance,
  scPct,
  gstPct,
  preparedBy,
  compact = false,
  thermal = false,
  emptyHint = "No lines on this folio yet.",
  proformaNote = false,
}: HotelStayBillSheetProps) {
  const staff =
    letterhead.design.preparedByName.trim() || preparedBy.trim() || "Front desk";
  const designation = letterhead.design.preparedByDesignation.trim();
  const due = balance ?? Math.max(0, total - paid);
  const words = amountInWordsNu(due > 0 ? due : total);
  const groupLabel = (groupName ?? "").trim();
  const roomsLabel =
    groupRoomCount && groupRoomCount > 0
      ? `${groupRoomCount} room${groupRoomCount === 1 ? "" : "s"}`
      : "";

  if (thermal) {
    return (
      <article
        id="hos-print-root"
        className="hos-invoice-thermal mx-auto bg-white px-3 py-4 font-mono text-[11px] leading-relaxed text-[#1a1410] shadow-[0_12px_32px_rgba(26,20,16,0.18)]"
      >
        <p className="text-center text-sm font-bold tracking-wide">{letterhead.hotelName.toUpperCase()}</p>
        {letterhead.address ? <p className="text-center text-[10px]">{letterhead.address}</p> : null}
        <p className="text-center text-[10px] text-[#5c534c]">
          {[letterhead.tpn ? `TPN ${letterhead.tpn}` : null, letterhead.gstTpn ? `GST TPN ${letterhead.gstTpn}` : null]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {letterhead.bankAccount ? (
          <p className="text-center text-[10px]">
            {letterhead.accountLabel} {letterhead.bankAccount}
          </p>
        ) : null}
        <p className="mt-2 text-center text-[10px] font-bold tracking-[0.14em] uppercase">{title}</p>
        <p className="text-center font-semibold">{paperNo}</p>
        {ledgerNo ? <p className="text-center text-[10px]">Ledger {ledgerNo}</p> : null}
        <div className="my-2 border-t border-dashed border-[#1a1410]" />
        <p className="font-bold">To {billToName}</p>
        {groupLabel ? (
          <p>
            Group {groupLabel}
            {roomsLabel ? ` · ${roomsLabel}` : ""}
          </p>
        ) : null}
        <p>Guest {guestDetails}</p>
        {checkIn && checkOut ? (
          <p>
            Stay {checkIn} → {checkOut}
          </p>
        ) : null}
        {sections.map((section) => (
          <div key={section.id} className="mt-2">
            <p className="bg-[#f4d35e] px-1 font-bold uppercase">{section.title}</p>
            {section.id === "room"
              ? section.roomRows.map((row, i) => (
                  <div key={`${row.name}-${i}`} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {row.roomLabel} · {row.name} · {row.nights}N
                    </span>
                    <span className="tabular-nums">{money(row.amount)}</span>
                  </div>
                ))
              : section.items.map((row, i) => (
                  <div key={`${row.name}-${i}`} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {row.name} × {row.qty}
                    </span>
                    <span className="tabular-nums">{money(row.amount)}</span>
                  </div>
                ))}
          </div>
        ))}
        <div className="my-2 border-t border-dashed border-[#1a1410]" />
        <div className="flex justify-between">
          <span>Net</span>
          <span>{money(net)}</span>
        </div>
        <div className="flex justify-between">
          <span>SC {scPct}%</span>
          <span>{money(sc)}</span>
        </div>
        <div className="flex justify-between">
          <span>GST {gstPct}%</span>
          <span>{money(gst)}</span>
        </div>
        <div className="flex justify-between font-bold">
          <span>TOTAL</span>
          <span>{money(total)} Ngultrum</span>
        </div>
        {paid > 0 ? (
          <>
            <div className="flex justify-between">
              <span>Paid</span>
              <span>{money(paid)}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Balance</span>
              <span>{money(due)}</span>
            </div>
          </>
        ) : null}
        <p className="mt-2 text-center text-[9px]">{words}</p>
        <p className="mt-2">Prepared By: {staff}</p>
        {designation ? <p>Designation: {designation}</p> : null}
        <p className="mt-2 text-center text-[9px] text-[#5c534c]">Thank you · {letterhead.hotelName}</p>
      </article>
    );
  }

  return (
    <article
      id="hos-print-root"
      className={`hos-fiscal-sheet hos-hotel-bill mx-auto flex w-full max-w-[210mm] flex-col bg-white text-black shadow-[0_16px_40px_rgba(26,20,16,0.16)] ${
        compact ? "min-h-0 px-4 py-4" : "min-h-[297mm] px-[14mm] py-[10mm]"
      }`}
    >
      <HotelBillLetterhead letterhead={letterhead} compact={compact} />

      <h1 className="mt-5 text-center text-[20px] font-bold tracking-[0.04em] underline underline-offset-4">{title}</h1>

      <div className="mt-4 flex items-start justify-between gap-4 text-[13.5px] leading-snug">
        <div>
          <p>
            <span className="font-semibold">No:</span> {paperNo}
          </p>
          {registrationNo ? (
            <p>
              <span className="font-semibold">Registration:</span> {registrationNo}
            </p>
          ) : null}
          {ledgerNo ? (
            <p className="text-[11px] text-[#3a322c]">
              Ledger {ledgerNo}
            </p>
          ) : null}
        </div>
        <p>
          <span className="font-semibold">Date:</span> {shortDate(issueDateIso)}
        </p>
      </div>

      <div className="mt-4 text-[13.5px] leading-snug">
        <p className="font-semibold">To:</p>
        <p className="text-[20px] leading-tight font-bold">{billToName}</p>
        {billToDetail ? <p>{billToDetail}</p> : null}
      </div>

      <div className="mt-3 text-[13.5px] leading-snug">
        {groupLabel ? (
          <p>
            <span className="font-semibold">Group Name:</span> {groupLabel}
            {roomsLabel ? ` · ${roomsLabel}` : ""}
          </p>
        ) : null}
        <p>
          <span className="font-semibold">Guest Details :</span> {guestDetails}
        </p>
        {checkIn ? (
          <p>
            <span className="font-semibold">Check-In Date:</span> {shortDate(checkIn)}
          </p>
        ) : null}
        {checkOut ? (
          <p>
            <span className="font-semibold">Check-Out Date:</span> {shortDate(checkOut)}
          </p>
        ) : null}
      </div>

      {proformaNote ? (
        <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-[#b45309]">
          Not a tax invoice · booking reference only
        </p>
      ) : null}

      <div className="mt-4 flex-1">
        {sections.length === 0 ? (
          <p className="border border-black px-2 py-6 text-center text-[12px]">{emptyHint}</p>
        ) : (
          sections.map((section) => (
            <section key={section.id} className="mb-3">
              <p className="border border-black bg-[#f4d35e] px-2 py-1 text-[12px] font-bold uppercase tracking-wide">
                {section.title}
              </p>
              {section.id === "room" ? (
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr>
                      <th className="border border-black px-1.5 py-1 text-left font-bold">Name</th>
                      <th className="border border-black px-1.5 py-1 text-left font-bold">Room</th>
                      <th className="border border-black px-1.5 py-1 text-left font-bold">Check-In</th>
                      <th className="border border-black px-1.5 py-1 text-left font-bold">Check-Out</th>
                      <th className="border border-black px-1.5 py-1 text-right font-bold">Nights</th>
                      <th className="border border-black px-1.5 py-1 text-right font-bold">Rate</th>
                      <th className="border border-black px-1.5 py-1 text-right font-bold">Total Night Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {section.roomRows.map((row, i) => (
                      <tr key={`${row.name}-${i}`}>
                        <td className="border border-black px-1.5 py-1">{row.name}</td>
                        <td className="border border-black px-1.5 py-1">{row.roomLabel}</td>
                        <td className="border border-black px-1.5 py-1 whitespace-nowrap">{shortDate(row.checkIn)}</td>
                        <td className="border border-black px-1.5 py-1 whitespace-nowrap">{shortDate(row.checkOut)}</td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">{row.nights}</td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(row.rate)}</td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr>
                      <th className="border border-black px-1.5 py-1 text-left font-bold">Item name</th>
                      <th className="border border-black px-1.5 py-1 text-right font-bold">Qty</th>
                      <th className="border border-black px-1.5 py-1 text-right font-bold">Rate</th>
                      <th className="border border-black px-1.5 py-1 text-right font-bold">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {section.items.map((row, i) => (
                      <tr key={`${row.name}-${i}`}>
                        <td className="border border-black px-1.5 py-1">{row.name}</td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">{row.qty}</td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(row.rate)}</td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          ))
        )}

        <table className="mt-2 w-full border-collapse text-[12px]">
          <tbody>
            <tr>
              <td className="border border-black px-1.5 py-1 text-right font-semibold">Net</td>
              <td className="w-32 border border-black px-1.5 py-1 text-right tabular-nums">{money(net)}</td>
            </tr>
            <tr>
              <td className="border border-black px-1.5 py-1 text-right font-semibold">SC {scPct}%</td>
              <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(sc)}</td>
            </tr>
            <tr>
              <td className="border border-black px-1.5 py-1 text-right font-semibold">GST {gstPct}%</td>
              <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(gst)}</td>
            </tr>
            <tr className="font-bold">
              <td className="border border-black px-1.5 py-1 text-right">Total</td>
              <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(total)} Ngultrum</td>
            </tr>
            {paid > 0 ? (
              <>
                <tr>
                  <td className="border border-black px-1.5 py-1 text-right">Paid</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(paid)}</td>
                </tr>
                <tr className="font-bold">
                  <td className="border border-black px-1.5 py-1 text-right">Balance</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{money(due)}</td>
                </tr>
              </>
            ) : null}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-[12.5px] font-semibold uppercase leading-snug">{words}</p>

      <div className="mt-4 text-[13.5px] leading-snug font-semibold">
        <p>Thank you for doing business with us!!! Visit us again!</p>
        {letterhead.design.footerNote ? <p className="font-medium">{letterhead.design.footerNote}</p> : null}
      </div>

      {letterhead.design.showSignatures ? (
        <footer className="mt-auto grid grid-cols-[1.15fr_0.9fr_1fr] items-end gap-3 pt-8 text-[12.5px]">
          <div>
            <p>Prepared By: {staff}</p>
            {designation ? <p>Designation: {designation}</p> : null}
            <p>Printed By: {preparedBy.trim() || staff}</p>
          </div>
          <div className="pb-6 text-center">
            <p className="mt-10 border-t border-black pt-1">Customer&apos;s/ Guide&apos;s Signature</p>
          </div>
          <div className="text-center">
            <p className="mt-10 border-t border-black pt-1 font-semibold">Authorized signature</p>
            <p className="font-semibold">{letterhead.hotelName}</p>
          </div>
        </footer>
      ) : null}
    </article>
  );
}
