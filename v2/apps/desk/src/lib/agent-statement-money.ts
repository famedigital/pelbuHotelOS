/** Apply unallocated agent receipts to statement dues. */

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export type StatementOnAccountApply = {
  onAccount: number;
  applied: number;
  netDue: number;
  creditBalance: number;
};

export type StatementStayRef = {
  id: string;
  confirmationNo: string;
  folioNo?: string | null;
  taxInvoiceNo?: string | null;
  apiFolioId?: string;
  apiAgencyFolioId?: string;
};

export type StatementFiscalRef = {
  docNo: string;
  stayId?: string;
  stayRef?: string;
  folioId?: string;
};

/** Stay lines already carry paid/due; skip the matching tax invoice so a receipt is not counted twice. */
export function fiscalDocCoveredByStay(
  doc: StatementFiscalRef,
  stays: StatementStayRef[],
  listedStayIds: Set<string>,
): boolean {
  for (const s of stays) {
    if (!listedStayIds.has(s.id)) continue;
    if (doc.stayId && doc.stayId === s.id) return true;
    if (doc.folioId && (doc.folioId === s.apiAgencyFolioId || doc.folioId === s.apiFolioId)) return true;
    if (doc.stayRef && doc.stayRef === s.confirmationNo) return true;
    if (doc.docNo && (doc.docNo === s.taxInvoiceNo || doc.docNo === s.folioNo)) return true;
  }
  return false;
}

export function applyStatementOnAccount(due: number, onAccount: number): StatementOnAccountApply {
  const credit = round2(Math.max(0, onAccount));
  const open = round2(Math.max(0, due));
  const applied = round2(Math.min(open, credit));
  return {
    onAccount: credit,
    applied,
    netDue: round2(open - applied),
    creditBalance: round2(credit - applied),
  };
}
