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
