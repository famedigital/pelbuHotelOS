import { amountInWordsNu } from "../lib/amount-in-words";
import type { AgentStatementDoc } from "../lib/b2b-portfolio";
import { formatNu } from "../lib/front-office-store";
import { hotelLetterheadFromStore } from "../lib/hotel-letterhead";
import { stayPaperDocNo } from "../lib/paper-numbers";
import { HotelBillLetterhead } from "./HotelStayBillSheet";
import { PaidUnpaidBar } from "./PaidUnpaidBar";

function moneyPlain(n: number) {
  return n.toLocaleString("en-BT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function shortDate(iso: string) {
  const d = iso.slice(0, 10);
  const parts = d.split("-");
  if (parts.length !== 3) return d;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export type AgentStatementLetterhead = {
  hotelName: string;
  dzongkhag: string;
  tpn: string;
  phone?: string;
  email?: string;
  scEnabled: boolean;
  scRate: number;
};

/** Printable A4 statement of account for one B2B agent. */
export function AgentStatementView({
  doc,
  letterhead,
  printRoot = false,
}: {
  doc: AgentStatementDoc;
  letterhead: AgentStatementLetterhead;
  printRoot?: boolean;
}) {
  const scPct = Math.round((letterhead.scRate || 0) * 100);
  const periodLabel = `${shortDate(doc.from)} – ${shortDate(doc.to)}`;
  const postedLines = doc.lines.filter((l) => l.kind !== "proforma");
  const proformaLines = doc.lines.filter((l) => l.kind === "proforma");
  const onAccount = doc.onAccount ?? 0;
  const postedPayable = doc.netDue ?? doc.totalDue;
  const creditBalance = doc.creditBalance ?? 0;
  const proformaDue = doc.proformaDue ?? 0;
  const expectedDue = doc.expectedDue ?? postedPayable;
  const wordsIsExpected = postedLines.length === 0 && proformaLines.length > 0;
  const wordsAmount = wordsIsExpected ? expectedDue : postedPayable;
  const renderRow = (line: AgentStatementDoc["lines"][number], i: number) => (
    <tr key={line.id} className="border-b border-[#e5e7eb] align-top">
      <td className="py-2 pr-2 tabular-nums">{i + 1}</td>
      <td className="py-2 pr-2 whitespace-nowrap tabular-nums">{shortDate(line.invDate)}</td>
      <td className="py-2 pr-2 font-mono font-semibold">
        {stayPaperDocNo({ storedDocNo: line.folioNo, issueDateIso: line.invDate })}
      </td>
      <td className="py-2 pr-2">{line.guestRef}</td>
      <td className="py-2 pr-2">{line.roomPlan}</td>
      <td className="py-2 pr-2 whitespace-nowrap">{line.stayDates}</td>
      <td className="py-2 pr-2 text-right tabular-nums">{line.nights || "—"}</td>
      <td className="py-2 text-right font-mono tabular-nums">{moneyPlain(line.amount)}</td>
    </tr>
  );

  return (
    <article
      className={`hos-agent-soa mx-auto w-full max-w-[210mm] bg-white text-[#111] shadow-sm ${
        printRoot ? "hos-agent-soa-print-root" : ""
      }`}
    >
      <div className="border border-[#e5e7eb] p-6 sm:p-8">
        <HotelBillLetterhead letterhead={hotelLetterheadFromStore()} />
        <header className="mt-4 border-b border-[#e5e7eb] pb-4 text-center">
          <h2 className="m-0 text-sm font-bold uppercase tracking-[0.14em]">
            Statement of Account
          </h2>
          <p className="m-0 mt-1 font-mono text-[12px] font-semibold">
            {stayPaperDocNo({ storedDocNo: doc.agentCode, issueDateIso: doc.statementDate })}
          </p>
        </header>

        <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wide text-[#6b7280]">
              To
            </div>
            <div className="mt-1 text-sm font-semibold">{doc.agentName}</div>
            <div className="text-[11px] text-[#4b5563]">
              {doc.agentCode}
              {doc.agentContact ? ` · ${doc.agentContact}` : ""}
            </div>
          </div>
          <div className="sm:text-right">
            <div>
              Statement date: <strong>{shortDate(doc.statementDate)}</strong>
            </div>
            <div>
              Billing period: <strong>{periodLabel}</strong>
            </div>
            <div>
              Invoices: <strong>{postedLines.length}</strong>
              {proformaLines.length > 0 ? (
                <>
                  {" "}· Pro-forma: <strong>{proformaLines.length}</strong>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mt-4 no-print">
          <PaidUnpaidBar paid={doc.totalPaid + Math.min(onAccount, doc.totalDue)} unpaid={postedPayable} />
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-[10px] sm:text-[11px]">
            <thead>
              <tr className="border-b-2 border-[#111] text-[9px] uppercase tracking-wide text-[#6b7280]">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Inv. date</th>
                <th className="py-2 pr-2">Folio / Inv.</th>
                <th className="py-2 pr-2">Guest / Ref.</th>
                <th className="py-2 pr-2">Room &amp; plan</th>
                <th className="py-2 pr-2">Stay dates</th>
                <th className="py-2 pr-2 text-right">Nts</th>
                <th className="py-2 text-right">Amount (Nu.)</th>
              </tr>
            </thead>
            <tbody>
              {doc.lines.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#6b7280]">
                    {onAccount > 0.005
                      ? "No invoices in this period. Credit on account is shown below."
                      : "No invoices in this period for this operator."}
                  </td>
                </tr>
              ) : (
                <>
                  {postedLines.map(renderRow)}
                  {proformaLines.length > 0 ? (
                    <>
                      <tr data-testid="agent-soa-proforma-header">
                        <td
                          colSpan={8}
                          className="bg-[#f3f4f6] py-1.5 pl-2 text-[9px] font-bold uppercase tracking-wide text-[#374151]"
                        >
                          Upcoming / in-house (PRO-FORMA, not a tax invoice)
                        </td>
                      </tr>
                      {proformaLines.map((line, i) => renderRow(line, postedLines.length + i))}
                    </>
                  ) : null}
                </>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[#111]">
                <td colSpan={7} className="py-2 text-right text-xs font-bold uppercase">
                  {proformaLines.length > 0 ? "Invoiced outstanding (Nu.)" : "Outstanding on bills (Nu.)"}
                </td>
                <td className="py-2 text-right font-mono text-sm font-bold tabular-nums">
                  {moneyPlain(doc.totalDue)}
                </td>
              </tr>
              {onAccount > 0.005 ? (
                <tr>
                  <td colSpan={7} className="py-1 text-right text-[10px] font-semibold uppercase text-[#4b5563]">
                    Less: on account (Nu.)
                  </td>
                  <td className="py-1 text-right font-mono text-xs font-semibold tabular-nums">
                    {moneyPlain(onAccount)}
                  </td>
                </tr>
              ) : null}
              <tr className="border-t border-[#9ca3af]">
                <td colSpan={7} className="py-2 text-right text-xs font-bold uppercase">
                  {creditBalance > 0.005 ? "Credit balance (Nu.)" : "Total net amount payable (Nu.)"}
                </td>
                <td className="py-2 text-right font-mono text-sm font-bold tabular-nums">
                  {moneyPlain(creditBalance > 0.005 ? creditBalance : postedPayable)}
                </td>
              </tr>
              {proformaLines.length > 0 ? (
                <>
                  <tr>
                    <td colSpan={7} className="py-1 text-right text-[10px] font-semibold uppercase text-[#4b5563]">
                      Pro-forma due, net of advances (Nu.)
                    </td>
                    <td className="py-1 text-right font-mono text-xs font-semibold tabular-nums">
                      {moneyPlain(proformaDue)}
                    </td>
                  </tr>
                  <tr className="border-t border-[#9ca3af]">
                    <td colSpan={7} className="py-2 text-right text-xs font-bold uppercase">
                      Expected due (Nu.)
                    </td>
                    <td className="py-2 text-right font-mono text-sm font-bold tabular-nums">
                      {moneyPlain(expectedDue)}
                    </td>
                  </tr>
                </>
              ) : null}
            </tfoot>
          </table>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-[#374151]">
          <strong>
            {wordsIsExpected
              ? "Expected due (in words):"
              : creditBalance > 0.005
                ? "Credit balance (in words):"
                : "Total amount payable (in words):"}
          </strong>{" "}
          {amountInWordsNu(creditBalance > 0.005 && !wordsIsExpected ? creditBalance : wordsAmount)}.
        </p>
        <p className="m-0 text-[10px] text-[#6b7280]">
          Collected {formatNu(doc.totalPaid)} · Outstanding {formatNu(doc.totalDue)}
          {onAccount > 0.005 ? ` · On account ${formatNu(onAccount)}` : ""}
          {` · Net payable ${formatNu(postedPayable)}`}
          {creditBalance > 0.005 ? ` · Credit ${formatNu(creditBalance)}` : ""}
          {` · Gross billed ${formatNu(doc.totalAmount)}`}
          {proformaLines.length > 0
            ? ` · Pro-forma ${formatNu(doc.proformaAmount ?? 0)} (advance ${formatNu(doc.proformaPaid ?? 0)})`
            : ""}
        </p>

        <div className="mt-4 text-[10px] text-[#4b5563]">
          <div className="font-bold uppercase tracking-wide text-[#6b7280]">Notes</div>
          <ol className="mt-1 list-decimal space-y-0.5 pl-4">
            {letterhead.scEnabled ? (
              <li>
                Amounts are inclusive of applicable {scPct}% service charge where charged
                on the folio.
              </li>
            ) : (
              <li>Amounts follow the property tax and billing policy in force.</li>
            )}
            <li>Please settle outstanding dues as per MoU credit terms.</li>
            {onAccount > 0.005 ? (
              <li>On account is money already received and not yet applied to a bill. It reduces the net amount payable.</li>
            ) : null}
            {proformaLines.length > 0 ? (
              <li>
                Pro-forma rows are booked stays not yet charged; they carry the booking
                reference only and are not tax invoices. Final amounts follow the posted folio.
              </li>
            ) : null}
          </ol>
        </div>

        <div className="mt-10 grid grid-cols-2 gap-8 text-[11px]">
          <div>
            <div className="min-h-[48px] border-b border-[#9ca3af]" />
            <div className="mt-1 text-[#6b7280]">Prepared by ({letterhead.hotelName})</div>
          </div>
          <div>
            <div className="min-h-[48px] border-b border-[#9ca3af]" />
            <div className="mt-1 text-[#6b7280]">Authorized signatory</div>
          </div>
        </div>
      </div>
    </article>
  );
}
