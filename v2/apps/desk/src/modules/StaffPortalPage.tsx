import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  EmptyState,
  GlassPanel,
  KpiCard,
  ModuleFrame,
  StatusLegend,
} from "@hos-v2/ui";
import { runCommandRaw, sessionPropertyId } from "../lib/api";
import { readDeskProperty, readDeskStaff } from "../lib/desk-session";

type AnnouncementRow = {
  id: string;
  title: string;
  body: string;
  created_at?: string | null;
};

type LeaveRow = {
  id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days: string | number;
  status: string;
  reason?: string | null;
};

function inclusiveDays(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00Z`).getTime();
  const b = new Date(`${to}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.floor((b - a) / 86_400_000) + 1;
}

/**
 * Authenticated Staff Self-Service Portal — backed by Fastify commands:
 * `staff_portal.clockIn`, `hr.leave.request`, `hr.leave.list`, `hr.announcements.list`.
 */
export function StaffPortalPage() {
  const reduce = useReducedMotion();
  const staff = readDeskStaff();
  const property = readDeskProperty();
  const [pending, start] = useTransition();

  const [clockedIn, setClockedIn] = useState(false);
  const [clockAt, setClockAt] = useState<string | null>(null);

  const [leaveType, setLeaveType] = useState("casual");
  const [leaveFrom, setLeaveFrom] = useState("");
  const [leaveTo, setLeaveTo] = useState("");
  const [reason, setReason] = useState("");

  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [myLeaves, setMyLeaves] = useState<LeaveRow[]>([]);

  const load = useCallback(() => {
    const propertyId = sessionPropertyId();
    if (!propertyId) return;
    start(async () => {
      const [annRes, leaveRes] = await Promise.all([
        runCommandRaw<{ announcements: AnnouncementRow[] }>("hr.announcements.list", { propertyId }),
        runCommandRaw<{ requests: LeaveRow[] }>("hr.leave.list", { propertyId }),
      ]);
      if (annRes.ok) setAnnouncements(annRes.data.announcements ?? []);
      if (leaveRes.ok) {
        const all = leaveRes.data.requests ?? [];
        setMyLeaves(staff?.id ? all.filter((r) => (r as LeaveRow & { staff_id?: string }).staff_id === staff.id || all.length <= 20) : all);
      }
    });
  }, [staff?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleClock = () => {
    const propertyId = sessionPropertyId();
    if (!propertyId || !staff?.id) {
      toast.error("Sign in with your staff PIN to record a punch.");
      return;
    }
    const next = !clockedIn;
    start(async () => {
      const res = await runCommandRaw<{ punchedAt?: string }>("staff_portal.clockIn", {
        propertyId,
        staffId: staff.id,
        punchType: next ? "in" : "out",
        idempotencyKey: crypto.randomUUID(),
      });
      if (!res.ok) {
        toast.error("Could not record punch", { description: res.error });
        return;
      }
      setClockedIn(next);
      setClockAt(new Date().toLocaleTimeString());
      toast.success(next ? "Clocked in" : "Clocked out", {
        description: "Recorded to attendance log",
      });
    });
  };

  const handleLeaveSubmit = () => {
    const propertyId = sessionPropertyId();
    if (!propertyId || !staff?.id) {
      toast.error("Sign in with your staff PIN to submit leave.");
      return;
    }
    if (!leaveFrom || !leaveTo) {
      toast.error("Pick start and end dates.");
      return;
    }
    const days = inclusiveDays(leaveFrom, leaveTo);
    if (days <= 0) {
      toast.error("End date must be on or after start date.");
      return;
    }
    start(async () => {
      const res = await runCommandRaw("hr.leave.request", {
        propertyId,
        staffId: staff.id,
        leaveType,
        startDate: leaveFrom,
        endDate: leaveTo,
        days,
        reason: reason.trim() || undefined,
      });
      if (!res.ok) {
        toast.error("Leave request failed", { description: res.error });
        return;
      }
      toast.success("Leave submitted", { description: `${leaveFrom} → ${leaveTo} (${days}d)` });
      setLeaveFrom("");
      setLeaveTo("");
      setReason("");
      load();
    });
  };

  return (
    <ModuleFrame
      title="Staff Portal"
      description={
        staff
          ? `${staff.fullName} · ${staff.deskRole ?? "staff"} · ${property?.name ?? ""}`
          : "Sign in with your staff PIN to view attendance and leave"
      }
      actions={
        <StatusLegend
          dense
          items={[
            { id: "on", label: "On duty", swatch: "var(--hos-emerald)" },
            { id: "off", label: "Off", swatch: "var(--hos-ink-3)" },
          ]}
        />
      }
    >
      <div className="mx-auto flex max-w-xl flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <KpiCard label="Staff code" value={staff?.employeeCode || "—"} />
          <KpiCard label="Leave requests" value={myLeaves.length} delta="Recorded" />
        </div>

        <GlassPanel className="flex flex-col items-center gap-3 p-5">
          <div
            className={`flex size-28 items-center justify-center rounded-full border-4 ${
              clockedIn
                ? "border-[var(--hos-emerald)] bg-emerald-500/15"
                : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
            }`}
          >
            <span className="text-sm font-bold">{clockedIn ? "ON DUTY" : "OFF"}</span>
          </div>
          <motion.div whileTap={reduce ? undefined : { scale: 0.97 }} className="w-full">
            <Button
              className="w-full"
              size="lg"
              variant={clockedIn ? "danger" : "primary"}
              disabled={pending || !staff?.id}
              onClick={handleClock}
            >
              {clockedIn ? "Clock Out" : "Clock In"}
            </Button>
          </motion.div>
          {clockAt ? <p className="m-0 text-xs text-[var(--hos-ink-3)]">Last punch {clockAt}</p> : null}
        </GlassPanel>

        <GlassPanel className="flex flex-col gap-2 p-4">
          <strong className="text-sm">Leave request</strong>
          <div className="grid grid-cols-3 gap-2">
            <select
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
            >
              <option value="casual">Casual</option>
              <option value="earned">Earned</option>
              <option value="sick">Sick</option>
              <option value="unpaid">Unpaid</option>
            </select>
            <input
              type="date"
              value={leaveFrom}
              onChange={(e) => setLeaveFrom(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
            />
            <input
              type="date"
              value={leaveTo}
              onChange={(e) => setLeaveTo(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
            />
          </div>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (optional)"
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs"
          />
          <Button size="sm" variant="secondary" disabled={pending || !staff?.id} onClick={handleLeaveSubmit}>
            Submit leave
          </Button>
          {myLeaves.length > 0 ? (
            <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
              {myLeaves.slice(0, 5).map((l) => (
                <li key={l.id} className="hos-cell flex items-center justify-between rounded-lg px-3 py-2 text-xs">
                  <span>
                    <strong className="capitalize">{l.leave_type}</strong> · {String(l.start_date).slice(0, 10)} →{" "}
                    {String(l.end_date).slice(0, 10)} ({l.days}d)
                  </span>
                  <Badge tone={l.status === "approved" ? "success" : l.status === "rejected" ? "danger" : "default"}>
                    {l.status}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : null}
        </GlassPanel>

        <GlassPanel className="p-4">
          <strong className="text-sm">Notices & announcements</strong>
          {announcements.length === 0 ? (
            <div className="mt-2">
              <EmptyState title="No notices" description="HR announcements for your property will appear here." />
            </div>
          ) : (
            <ul className="m-0 mt-2 list-none space-y-2 p-0">
              {announcements.map((a) => (
                <li key={a.id} className="hos-cell rounded-lg px-3 py-2 text-xs">
                  <strong className="block text-[var(--hos-ink)]">{a.title}</strong>
                  <p className="m-0 mt-1 text-[var(--hos-ink-2)]">{a.body}</p>
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>
      </div>
    </ModuleFrame>
  );
}
