import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, DeskSidebar, EmptyState } from "@hos-v2/ui";
import { ACCOUNT_GROUP_LABEL, type AccountGroup } from "@hos-v2/domain";
import {
  createExpense,
  fetchExpenses,
  fetchHeads,
  newIdempotencyKey,
  rawAmount,
  upsertAccountHead,
  voidExpense,
  type AccountHead,
  type ExpenseEntry,
} from "../../lib/finance-books-api";
import { FIELD, LABEL, LoadError, SkeletonRows, TableShell, TD, TH, csv, nu, useServerData } from "./finance-ui";

type Panel = { kind: "none" } | { kind: "expense" } | { kind: "head" } | { kind: "void"; row: ExpenseEntry };

export function ExpenseTab({ from, to, onPosted }: { from: string; to: string; onPosted: () => void }) {
  const expenses = useServerData(() => fetchExpenses(from, to), [from, to]);
  const heads = useServerData(() => fetchHeads(), []);
  const [panel, setPanel] = useState<Panel>({ kind: "none" });
  const [showVoided, setShowVoided] = useState(false);

  const all = expenses.data ?? [];
  const rows = useMemo(() => all.filter((r) => showVoided || !r.voidedAt), [all, showVoided]);
  const byDept = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of all) if (!r.voidedAt) m.set(r.department, (m.get(r.department) ?? 0) + r.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [all]);
  const total = byDept.reduce((s, [, v]) => s + v, 0);

  function exportRows() {
    const res = csv(
      `expenses-${from}_${to}.csv`,
      ["Date", "Department", "Head", "Payee", "Mode", "Journal", "Amount", "TDS", "Note", "Voided"],
      rows.map((r) => [
        r.occurredOn,
        r.department,
        r.head,
        r.payee,
        r.paymentMode,
        r.journalNo ?? "",
        r.amount,
        r.tds,
        r.note,
        r.voidedAt ? `void: ${r.voidReason ?? ""}` : "",
      ]),
    );
    toast.success(`Exported ${res.rows} expenses`, { description: res.filename });
  }

  const afterSave = (keepOpen = false) => {
    if (!keepOpen) setPanel({ kind: "none" });
    expenses.reload();
    onPosted();
  };

  const recentPayees = useMemo(() => {
    const seen = new Set<string>();
    for (const row of all) {
      const name = row.payee.trim();
      if (name) seen.add(name);
    }
    return [...seen].slice(0, 24);
  }, [all]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto">
      {expenses.error ? <LoadError message={expenses.error} onRetry={expenses.reload} /> : null}
      {heads.error ? <LoadError message={heads.error} onRetry={heads.reload} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs">
            <span className="text-[var(--hos-ink-3)]">Total</span>{" "}
            <span className="font-mono font-bold tabular-nums">{nu(total)}</span>
          </div>
          {byDept.map(([d, v]) => (
            <div key={d} className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs">
              <span className="text-[var(--hos-ink-3)]">{d}</span>{" "}
              <span className="font-mono font-semibold tabular-nums">{nu(v)}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--hos-ink-3)]">
            <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} />
            Show voided
          </label>
          <Button size="sm" variant="ghost" onClick={() => setPanel({ kind: "head" })} data-testid="finance-add-head">
            <Plus className="mr-1 size-3.5" /> Head
          </Button>
          <Button size="sm" variant="secondary" onClick={exportRows} disabled={rows.length === 0}>
            <Download className="mr-1 size-3.5" /> CSV
          </Button>
          <Button
            size="sm"
            onClick={() => setPanel({ kind: "expense" })}
            disabled={!heads.data}
            data-testid="finance-new-expense"
          >
            <Plus className="mr-1 size-3.5" /> Record expense
          </Button>
        </div>
      </div>

      {expenses.loading && !expenses.data ? (
        <SkeletonRows />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No expenses in this period"
          description="Record non-purchase spend (repairs, fees, utilities) with + Expense. Purchase bills live in Purchases."
        />
      ) : (
        <TableShell minWidth={860}>
          <thead>
            <tr className="border-b border-[var(--hos-line)]">
              <th className={TH}>Date</th>
              <th className={TH}>Head</th>
              <th className={TH}>Payee</th>
              <th className={TH}>Mode</th>
              <th className={`${TH} text-right`}>Amount</th>
              <th className={`${TH} text-right`}>TDS</th>
              <th className={TH} />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--hos-line)]">
            {rows.map((r) => (
              <tr key={r.id} className={r.voidedAt ? "opacity-50" : undefined}>
                <td className={`${TD} font-mono text-[11px]`}>{r.occurredOn}</td>
                <td className={TD}>
                  <span className="text-[var(--hos-ink-3)]">{r.department} ·</span>{" "}
                  <span className="font-semibold">{r.head}</span>
                  {r.note ? <div className="text-[10px] text-[var(--hos-ink-3)]">{r.note}</div> : null}
                </td>
                <td className={TD}>{r.payee || "—"}</td>
                <td className={TD}>
                  <Badge tone="muted">{r.paymentMode}</Badge>
                  {r.journalNo ? <span className="ml-1 font-mono text-[10px]">{r.journalNo}</span> : null}
                </td>
                <td className={`${TD} text-right font-mono font-semibold tabular-nums`}>{nu(r.amount)}</td>
                <td className={`${TD} text-right font-mono tabular-nums`}>{r.tds ? nu(r.tds) : "—"}</td>
                <td className={`${TD} text-right`}>
                  {r.voidedAt ? (
                    <span title={r.voidReason ?? undefined}>
                      <Badge tone="danger">Void</Badge>
                    </span>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setPanel({ kind: "void", row: r })}>
                      Void
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      </div>

      {panel.kind === "expense" && heads.data ? (
        <ExpensePanel
          heads={heads.data}
          recentPayees={recentPayees}
          onClose={() => setPanel({ kind: "none" })}
          onSaved={afterSave}
          onHeadCreated={() => heads.reload()}
        />
      ) : null}
      {panel.kind === "head" ? (
        <HeadPanel
          heads={heads.data ?? []}
          onClose={() => setPanel({ kind: "none" })}
          onSaved={() => {
            setPanel({ kind: "none" });
            heads.reload();
          }}
        />
      ) : null}
      {panel.kind === "void" ? (
        <VoidPanel row={panel.row} onClose={() => setPanel({ kind: "none" })} onSaved={() => afterSave()} />
      ) : null}
    </div>
  );
}

function todayThimphu(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Thimphu" });
}

function SidebarShell({
  kicker,
  title,
  badge,
  onClose,
  children,
  footer,
  testId,
}: {
  kicker: string;
  title: string;
  badge?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  testId: string;
}) {
  return (
    <DeskSidebar open kicker={kicker} title={title} badge={badge} onClose={onClose} footer={footer} testId={testId}>
      {children}
    </DeskSidebar>
  );
}

export function groupHeads(heads: AccountHead[]): [string, AccountHead[]][] {
  const m = new Map<string, AccountHead[]>();
  for (const h of heads) {
    if (!h.active) continue;
    m.set(h.department, [...(m.get(h.department) ?? []), h]);
  }
  return [...m.entries()];
}

function ExpensePanel({
  heads,
  recentPayees,
  onClose,
  onSaved,
  onHeadCreated,
}: {
  heads: AccountHead[];
  recentPayees: string[];
  onClose: () => void;
  onSaved: (keepOpen?: boolean) => void;
  onHeadCreated: () => void;
}) {
  const today = todayThimphu();
  const [date, setDate] = useState(today);
  const [headId, setHeadId] = useState("");
  const [amount, setAmount] = useState("");
  const [tds, setTds] = useState("");
  const [payee, setPayee] = useState("");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"cash" | "bank">("cash");
  const [journal, setJournal] = useState("");
  const [pending, start] = useTransition();
  const [addingHead, setAddingHead] = useState(false);
  const [newHeadName, setNewHeadName] = useState("");
  const [newHeadDept, setNewHeadDept] = useState("Admin");
  const [newHeadGroup, setNewHeadGroup] = useState<AccountGroup>("indirect_expense");
  const [headBusy, setHeadBusy] = useState(false);
  const key = useRef(newIdempotencyKey());

  const selected = heads.find((h) => h.id === headId);
  const direct = selected?.accountGroup === "direct_expense" || selected?.accountGroup === "stock";
  const departments = [...new Set(heads.map((h) => h.department))];
  const amt = Number(amount) || 0;
  const tdsN = Number(tds) || 0;
  const canSave = Boolean(headId) && amt > 0 && tdsN <= amt && (mode === "cash" || journal.trim() !== "") && !pending;

  function resetForm() {
    setDate(today);
    setAmount("");
    setTds("");
    setPayee("");
    setNote("");
    setJournal("");
    setMode("cash");
    key.current = newIdempotencyKey();
  }

  function save(keepOpen: boolean) {
    if (!canSave) return;
    start(async () => {
      const res = await createExpense(
        {
          occurredOn: date,
          headId,
          amount: amt,
          tds: tdsN,
          payee: payee.trim(),
          note: note.trim(),
          paymentMode: mode,
          journalNo: mode === "bank" ? journal.trim() : null,
        },
        key.current,
      );
      if (!res.ok) {
        toast.error("Expense not saved", { description: res.error });
        return;
      }
      toast.success(res.data.replay ? "Expense already saved" : `Expense ${nu(amt)} saved`);
      if (keepOpen) resetForm();
      onSaved(keepOpen);
    });
  }

  async function addHead() {
    const name = newHeadName.trim();
    const department = newHeadDept.trim();
    if (!name || !department || headBusy) return;
    setHeadBusy(true);
    const res = await upsertAccountHead({
      department,
      name,
      accountGroup: newHeadGroup,
      gstHintPct: 0,
    });
    setHeadBusy(false);
    if (!res.ok) {
      toast.error("Head not saved", { description: res.error });
      return;
    }
    setHeadId(res.data.id);
    setNewHeadName("");
    setAddingHead(false);
    onHeadCreated();
    toast.success(`${department} · ${name} added`);
  }

  return (
    <SidebarShell
      kicker="Expense"
      title="Record expense"
      testId="finance-expense-sidebar"
      onClose={onClose}
      badge={
        selected ? (
          <span className="rounded-full border border-[var(--hos-line)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--hos-ink-2)]">
            {direct ? "Direct" : "Indirect"}
          </span>
        ) : null
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" disabled={!canSave} onClick={() => save(true)} data-testid="finance-expense-save-another">
            Save & add another
          </Button>
          <Button size="sm" disabled={!canSave} onClick={() => save(false)} data-testid="finance-expense-save">
            {pending ? "Saving…" : "Save expense"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2.5">
          <label className={LABEL}>
            Amount (Nu)
            <span className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-sm font-bold text-[var(--hos-ink-3)]">Nu</span>
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(rawAmount(e.target.value))}
                placeholder="0"
                className="w-full bg-transparent font-mono text-2xl font-bold tabular-nums text-[var(--hos-ink)] outline-none"
                data-testid="finance-expense-amount"
              />
            </span>
          </label>
        </div>

        <div className={LABEL}>
          Paid by
          <div className="grid grid-cols-2 gap-2">
            {(["cash", "bank"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-xl border px-2 py-2 text-xs font-semibold capitalize ${
                  mode === m ? "border-[var(--hos-primary)] text-[var(--hos-primary)]" : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                }`}
              >
                {m === "bank" ? "Bank" : "Cash"}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Account head</span>
            <button type="button" className="text-[11px] font-semibold text-[var(--hos-primary)]" onClick={() => setAddingHead((v) => !v)}>
              {addingHead ? "Close" : "New head"}
            </button>
          </div>
          <select value={headId} onChange={(e) => setHeadId(e.target.value)} className={FIELD} data-testid="finance-expense-head">
            <option value="">Select head…</option>
            {groupHeads(heads).map(([dept, list]) => (
              <optgroup key={dept} label={dept}>
                {list.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} · {ACCOUNT_GROUP_LABEL[h.accountGroup]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {addingHead ? (
            <div className="mt-1 grid gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2">
              <input
                value={newHeadName}
                onChange={(e) => setNewHeadName(e.target.value)}
                placeholder="Head name"
                className={FIELD}
                maxLength={60}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  list="finance-expense-departments"
                  value={newHeadDept}
                  onChange={(e) => setNewHeadDept(e.target.value)}
                  className={FIELD}
                  maxLength={40}
                />
                <datalist id="finance-expense-departments">
                  {departments.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
                <select value={newHeadGroup} onChange={(e) => setNewHeadGroup(e.target.value as AccountGroup)} className={FIELD}>
                  {GROUPS.map((g) => (
                    <option key={g} value={g}>{ACCOUNT_GROUP_LABEL[g]}</option>
                  ))}
                </select>
              </div>
              <Button size="sm" disabled={headBusy || !newHeadName.trim()} onClick={() => void addHead()}>
                {headBusy ? "Saving…" : "Add head"}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className={LABEL}>
            Date
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={FIELD} />
          </label>
          <label className={LABEL}>
            TDS withheld
            <input inputMode="decimal" value={tds} onChange={(e) => setTds(rawAmount(e.target.value))} className={`${FIELD} font-mono`} />
          </label>
        </div>

        {mode === "bank" ? (
          <label className={LABEL}>
            Journal / cheque no.
            <input value={journal} onChange={(e) => setJournal(e.target.value)} className={FIELD} maxLength={64} />
          </label>
        ) : null}

        <label className={LABEL}>
          Payee
          <input
            list="finance-expense-payees"
            value={payee}
            onChange={(e) => setPayee(e.target.value)}
            className={FIELD}
            maxLength={120}
            placeholder="Who was paid?"
          />
          <datalist id="finance-expense-payees">
            {recentPayees.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>

        <label className={LABEL}>
          Note
          <textarea value={note} onChange={(e) => setNote(e.target.value)} className={`${FIELD} min-h-[72px] resize-none`} maxLength={500} />
        </label>
        {tdsN > amt ? <p className="m-0 text-xs text-[var(--hos-ruby)]">TDS cannot exceed the amount.</p> : null}
      </div>
    </SidebarShell>
  );
}

const GROUPS: AccountGroup[] = ["direct_expense", "indirect_expense", "stock"];

export function HeadPanel({
  heads,
  defaultDepartment,
  onClose,
  onSaved,
}: {
  heads: AccountHead[];
  defaultDepartment?: string;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const departments = [...new Set(heads.map((h) => h.department))];
  const [department, setDepartment] = useState(defaultDepartment ?? departments[0] ?? "Admin");
  const [name, setName] = useState("");
  const [group, setGroup] = useState<AccountGroup>("direct_expense");
  const [gst, setGst] = useState("0");
  const [pending, start] = useTransition();
  const canSave = department.trim() !== "" && name.trim() !== "" && !pending;

  function save() {
    if (!canSave) return;
    start(async () => {
      const res = await upsertAccountHead({
        department: department.trim(),
        name: name.trim(),
        accountGroup: group,
        gstHintPct: Number(gst) || 0,
      });
      if (!res.ok) {
        toast.error("Head not saved", { description: res.error });
        return;
      }
      toast.success(`${department.trim()} · ${name.trim()} added`);
      onSaved(res.data.id);
    });
  }

  return (
    <SidebarShell
      kicker="Head"
      title="Add account head"
      testId="finance-head-sidebar"
      onClose={onClose}
      footer={
        <Button className="w-full" onClick={save} disabled={!canSave} data-testid="finance-head-save">
          {pending ? "Saving…" : "Add head"}
        </Button>
      }
    >
      <div className="grid gap-3">
        <label className={LABEL}>
          Department
          <input
            list="finance-departments"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className={FIELD}
            maxLength={40}
          />
          <datalist id="finance-departments">
            {departments.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </label>
        <label className={LABEL}>
          Head name
          <input value={name} onChange={(e) => setName(e.target.value)} className={FIELD} maxLength={60} data-testid="finance-head-name" />
        </label>
        <label className={LABEL}>
          Type
          <select value={group} onChange={(e) => setGroup(e.target.value as AccountGroup)} className={FIELD}>
            {GROUPS.map((g) => (
              <option key={g} value={g}>
                {ACCOUNT_GROUP_LABEL[g]}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Usual GST %
          <input inputMode="decimal" value={gst} onChange={(e) => setGst(rawAmount(e.target.value))} className={FIELD} />
        </label>
      </div>
      <p className="mt-2 text-[11px] text-[var(--hos-ink-3)]">
        Stock purchase heads feed cost of sales through stock lots; direct and indirect heads go straight to the P&amp;L.
      </p>
    </SidebarShell>
  );
}

function VoidPanel({ row, onClose, onSaved }: { row: ExpenseEntry; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <SidebarShell
      kicker="Void"
      title={`Void ${row.head}`}
      testId="finance-expense-void-sidebar"
      onClose={onClose}
      footer={
        <Button
          className="w-full"
          disabled={reason.trim().length < 3 || pending}
          onClick={() =>
            start(async () => {
              const res = await voidExpense(row.id, reason.trim());
              if (!res.ok) {
                toast.error("Void failed", { description: res.error });
                return;
              }
              toast.success("Expense voided");
              onSaved();
            })
          }
        >
          {pending ? "Voiding…" : "Void expense"}
        </Button>
      }
    >
      <p className="m-0 mb-2 text-xs text-[var(--hos-ink-2)]">
        The row stays in the register marked void. Record a corrected expense afterwards if needed.
      </p>
      <p className="m-0 mb-3 font-mono text-sm font-bold tabular-nums">{nu(row.amount)}</p>
      <label className={LABEL}>
        Reason
        <input value={reason} onChange={(e) => setReason(e.target.value)} className={FIELD} maxLength={300} autoFocus />
      </label>
    </SidebarShell>
  );
}
