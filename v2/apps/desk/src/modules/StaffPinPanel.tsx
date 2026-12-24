import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge, Button, EmptyState, FieldInput, GlassPanel } from "@hos-v2/ui";
import { deskCan } from "../lib/desk-auth";
import {
  createStaffWithPinRemote,
  listStaffPinRoster,
  setStaffPinRemote,
  type StaffPinRow,
} from "../lib/staff-pin-remote";

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "").slice(0, 4);
}

export function StaffPinPanel() {
  const canView = deskCan("hr", "view");
  const canWrite = deskCan("hr", "write");
  const [pending, startTransition] = useTransition();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staff, setStaff] = useState<StaffPinRow[]>([]);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("fo_agent");
  const [newPin, setNewPin] = useState("");
  const [newConfirm, setNewConfirm] = useState("");

  const load = useCallback(() => {
    if (!canView) {
      setLoading(false);
      setStaff([]);
      return;
    }
    setLoading(true);
    void listStaffPinRoster().then((res) => {
      setLoading(false);
      if (!res.ok) {
        console.error("[settings] staff PIN roster", { err: res.error });
        setError(res.error);
        setStaff([]);
        return;
      }
      setError(null);
      setStaff(res.staff);
      setSelectedId((current) => current || res.staff[0]?.id || "");
    });
  }, [canView]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter((row) =>
      `${row.displayName} ${row.role} ${row.deskRole} ${row.employeeCode} ${row.department}`
        .toLowerCase()
        .includes(q),
    );
  }, [query, staff]);

  const selected = staff.find((row) => row.id === selectedId) ?? filtered[0] ?? null;

  if (!canView) {
    return (
      <EmptyState
        title="Staff PIN setup needs a manager login"
        description="Unlock as Owner, GM, Property Admin, FO Manager, or HR, then open Settings → Staff PIN."
      />
    );
  }

  if (loading) {
    return (
      <GlassPanel className="p-4">
        <p className="m-0 text-sm text-[var(--hos-ink-2)]">Loading staff roster…</p>
      </GlassPanel>
    );
  }

  if (error) {
    return (
      <EmptyState
        title="Staff roster did not load"
        description={error}
        action={
          <Button size="sm" onClick={load}>
            Retry
          </Button>
        }
      />
    );
  }

  const savePin = () => {
    if (!selected || !canWrite || pending) return;
    startTransition(async () => {
      const res = await setStaffPinRemote({
        staffId: selected.id,
        pin,
        confirmPin,
      });
      if (!res.ok) {
        toast.error("PIN not saved", { description: res.error });
        return;
      }
      toast.success(`PIN saved for ${selected.displayName}`, {
        description: "They can unlock the PIN pad with this 4-digit PIN.",
      });
      setPin("");
      setConfirmPin("");
      load();
    });
  };

  const addStaff = () => {
    if (!canWrite || pending) return;
    if (newPin || newConfirm) {
      if (newPin !== newConfirm) {
        toast.error("PIN not saved", { description: "PIN confirmation does not match" });
        return;
      }
    }
    startTransition(async () => {
      const res = await createStaffWithPinRemote({
        displayName: newName,
        role: newRole,
        pin: newPin || undefined,
      });
      if (!res.ok) {
        toast.error("Staff not saved", { description: res.error });
        return;
      }
      toast.success("Staff saved");
      setNewName("");
      setNewPin("");
      setNewConfirm("");
      load();
    });
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(240px,320px)_1fr]">
      <GlassPanel className="flex flex-col gap-2 p-3">
        <strong className="text-sm text-[var(--hos-ink)]">Staff roster</strong>
        <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
          Set the 4-digit PIN each person types on the PIN Gateway.
        </p>
        <FieldInput
          label="Find staff"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Name, role, or code"
        />
        {filtered.length === 0 ? (
          <EmptyState
            title="No staff"
            description="Add a staff member, then set their PIN."
          />
        ) : (
          filtered.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => {
                setSelectedId(row.id);
                setPin("");
                setConfirmPin("");
              }}
              className={`w-full rounded-xl border px-3 py-2 text-left ${
                selected?.id === row.id
                  ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_8%,transparent)]"
                  : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--hos-ink)]">{row.displayName}</span>
                <Badge tone={row.pinSet && !row.pinResetRequired ? "success" : "default"}>
                  {row.pinSet && !row.pinResetRequired ? "PIN set" : "Needs PIN"}
                </Badge>
              </div>
              <div className="text-[10px] text-[var(--hos-ink-3)]">
                {(row.deskRole || row.role).replaceAll("_", " ")}
                {row.employeeCode ? ` · ${row.employeeCode}` : ""}
                {row.active ? "" : " · inactive"}
              </div>
            </button>
          ))
        )}
      </GlassPanel>

      <div className="flex flex-col gap-4">
        {selected ? (
          <GlassPanel className="grid max-w-xl gap-3 p-4">
            <div>
              <h2 className="m-0 text-lg font-bold text-[var(--hos-ink)]">{selected.displayName}</h2>
              <p className="m-0 text-xs text-[var(--hos-ink-3)]">
                {(selected.deskRole || selected.role).replaceAll("_", " ")}
                {selected.canLogin ? " · can unlock desk" : " · desk login will turn on when PIN is saved"}
              </p>
            </div>
            {canWrite ? (
              <>
                <FieldInput
                  label="New 4-digit PIN"
                  value={pin}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  onChange={(e) => setPin(digitsOnly(e.target.value))}
                />
                <FieldInput
                  label="Confirm new PIN"
                  value={confirmPin}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  onChange={(e) => setConfirmPin(digitsOnly(e.target.value))}
                />
                <Button disabled={pending || pin.length !== 4 || confirmPin.length !== 4} onClick={savePin}>
                  {pending ? "Saving…" : "Save PIN"}
                </Button>
              </>
            ) : (
              <p className="m-0 text-xs text-[var(--hos-ink-2)]">
                This login can view the roster. Saving a PIN needs Owner, GM, Property Admin, FO Manager, or HR.
              </p>
            )}
          </GlassPanel>
        ) : null}

        {canWrite ? (
          <GlassPanel className="grid max-w-xl gap-3 p-4">
            <strong className="text-sm text-[var(--hos-ink)]">Add staff</strong>
            <FieldInput
              label="Display name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <FieldInput
              label="Role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              hint="fo_agent, fo_manager, waiter, hk, kitchen, accountant, owner, admin"
            />
            <FieldInput
              label="PIN (optional)"
              value={newPin}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              onChange={(e) => setNewPin(digitsOnly(e.target.value))}
            />
            <FieldInput
              label="Confirm staff PIN"
              value={newConfirm}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              onChange={(e) => setNewConfirm(digitsOnly(e.target.value))}
            />
            <Button disabled={pending || !newName.trim()} onClick={addStaff}>
              {pending ? "Saving…" : "Save staff"}
            </Button>
          </GlassPanel>
        ) : null}
      </div>
    </div>
  );
}
