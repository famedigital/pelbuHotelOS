import {
  PUNATSHANGCHU_STATIONERY,
  formatPunaInvoiceDate,
  formatPunaMoney,
  sumPunatshangchuBillRows,
  type PunatshangchuBillRow,
} from "../lib/punatshangchu-invoice";

export type PunatshangchuInvoiceSheetProps = {
  title: string;
  docNo: string;
  registrationNo: string;
  issueDateIso: string;
  billToName: string;
  billToDetail?: string | null;
  guestDetails: string;
  checkIn: string;
  checkOut: string;
  rows: PunatshangchuBillRow[];
  preparedBy: string;
  compact?: boolean;
  emptyHint?: string;
};

export function PunatshangchuInvoiceSheet({
  title,
  docNo,
  registrationNo,
  issueDateIso,
  billToName,
  billToDetail,
  guestDetails,
  checkIn,
  checkOut,
  rows,
  preparedBy,
  compact = false,
  emptyHint = "No lines on this folio yet.",
}: PunatshangchuInvoiceSheetProps) {
  const totals = sumPunatshangchuBillRows(rows);
  const staff = preparedBy.trim() || "Front desk";

  return (
    <article
      id="hos-print-root"
      className={`hos-fiscal-sheet hos-puna-invoice mx-auto flex w-full max-w-[210mm] flex-col bg-white text-black shadow-[0_16px_40px_rgba(26,20,16,0.16)] ${
        compact ? "min-h-0 px-4 py-4" : "min-h-[297mm] px-[14mm] py-[10mm]"
      }`}
    >
      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src={PUNATSHANGCHU_STATIONERY.logoSrc}
            alt=""
            className="h-[78px] w-[78px] shrink-0 object-contain"
          />
          <div className="min-w-0">
            <p className="text-[26px] leading-none font-bold tracking-tight">
              {PUNATSHANGCHU_STATIONERY.hotelName}
            </p>
            <p className="mt-1 text-[18px] leading-none">
              {PUNATSHANGCHU_STATIONERY.locality}
            </p>
          </div>
        </div>
        <div className="shrink-0 text-[12.5px] leading-[1.35] font-semibold">
          <p>Contact: {PUNATSHANGCHU_STATIONERY.contact}</p>
          <p>TPN# {PUNATSHANGCHU_STATIONERY.tpn}</p>
          <p>GST TPN# {PUNATSHANGCHU_STATIONERY.gstTpn}</p>
          <p>License# {PUNATSHANGCHU_STATIONERY.license}</p>
          <p>BoB A/c# {PUNATSHANGCHU_STATIONERY.bobAccount}</p>
          <p className="font-medium">{PUNATSHANGCHU_STATIONERY.email}</p>
        </div>
      </header>

      <h1 className="mt-5 text-center text-[20px] font-bold tracking-[0.04em] underline underline-offset-4">
        {title}
      </h1>

      <div className="mt-4 flex items-start justify-between gap-4 text-[13.5px] leading-snug">
        <div>
          <p>
            <span className="font-semibold">No:</span> {docNo}
          </p>
          <p>
            <span className="font-semibold">Registration:</span> {registrationNo}
          </p>
        </div>
        <p>
          <span className="font-semibold">Date:</span>{" "}
          {formatPunaInvoiceDate(issueDateIso)}
        </p>
      </div>

      <div className="mt-4 text-[13.5px] leading-snug">
        <p className="font-semibold">To:</p>
        <p>{billToName}</p>
        {billToDetail ? <p>{billToDetail}</p> : null}
        <p>Please find attached the following bills:</p>
      </div>

      <div className="mt-4 text-[13.5px] leading-snug">
        <p>
          <span className="font-semibold">Guest Details :</span> {guestDetails}
        </p>
        <p>
          <span className="font-semibold">Check-In Date:</span>{" "}
          {formatPunaInvoiceDate(checkIn)}
        </p>
        <p>
          <span className="font-semibold">Check-Out Date:</span>{" "}
          {formatPunaInvoiceDate(checkOut)}
        </p>
      </div>

      <table className="mt-4 w-full border-collapse text-[12px]">
        <thead>
          <tr>
            <th className="w-8 border border-black px-1 py-1 text-center font-bold">#</th>
            <th className="border border-black px-1.5 py-1 text-center font-bold">Bill Type</th>
            <th className="border border-black px-1.5 py-1 text-center font-bold">Bill No.</th>
            <th className="border border-black px-1.5 py-1 text-center font-bold">
              Item × Qty × Rate
            </th>
            <th className="border border-black px-1.5 py-1 text-center font-bold">S/Charge</th>
            <th className="border border-black px-1.5 py-1 text-center font-bold">GST</th>
            <th className="border border-black px-1.5 py-1 text-center font-bold">Amount</th>
            <th className="border border-black px-1.5 py-1 text-center font-bold">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={8}
                className="border border-black px-2 py-6 text-center text-[12px]"
              >
                {emptyHint}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={`${row.billNo}-${row.billType}-${index}`} className="align-top">
                <td className="border border-black px-1 py-1.5 text-center">{index + 1}</td>
                <td className="border border-black px-1.5 py-1.5 text-center">{row.billType}</td>
                <td className="border border-black px-1.5 py-1.5 text-center whitespace-nowrap">
                  {row.billNo}
                </td>
                <td className="border border-black px-1.5 py-1.5">
                  {row.items.map((item) => (
                    <p key={item} className="leading-snug">
                      {item}
                    </p>
                  ))}
                </td>
                <td className="border border-black px-1.5 py-1.5 text-right tabular-nums">
                  {formatPunaMoney(row.sc)}
                </td>
                <td className="border border-black px-1.5 py-1.5 text-right tabular-nums">
                  {formatPunaMoney(row.gst)}
                </td>
                <td className="border border-black px-1.5 py-1.5 text-right tabular-nums">
                  {formatPunaMoney(row.amount)}
                </td>
                <td className="border border-black px-1.5 py-1.5 text-center">{row.status}</td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot>
          <tr className="font-bold">
            <td className="border border-black px-1 py-1.5" colSpan={3}>
              <p className="text-center">Total (Nu)</p>
            </td>
            <td className="border border-black px-1.5 py-1.5 text-right tabular-nums">
              {formatPunaMoney(totals.net)}
            </td>
            <td className="border border-black px-1.5 py-1.5 text-right tabular-nums">
              {formatPunaMoney(totals.sc)}
            </td>
            <td className="border border-black px-1.5 py-1.5 text-right tabular-nums">
              {formatPunaMoney(totals.gst)}
            </td>
            <td className="border border-black px-1.5 py-1.5 text-right tabular-nums">
              {formatPunaMoney(totals.amount)}
            </td>
            <td className="border border-black px-1.5 py-1.5" />
          </tr>
        </tfoot>
      </table>

      <div className="mt-4 text-[13.5px] leading-snug font-semibold">
        <p>Thank you for doing business with us!!! Visit us again!</p>
        <p>Warm regards!</p>
      </div>

      <footer className="mt-auto grid grid-cols-[1.15fr_0.9fr_1fr] items-end gap-3 pt-8 text-[12.5px]">
        <div>
          <p>Prepared By: {staff}</p>
          <p>Printed By: {staff}</p>
        </div>
        <div className="pb-6 text-center">
          <p className="mt-10 border-t border-black pt-1">Customer's/ Guide's Signature</p>
        </div>
        <div className="text-center">
          <p className="mt-10 border-t border-black pt-1 font-semibold">Authorized signature</p>
          <p className="font-semibold">{PUNATSHANGCHU_STATIONERY.hotelName}</p>
        </div>
      </footer>
    </article>
  );
}
