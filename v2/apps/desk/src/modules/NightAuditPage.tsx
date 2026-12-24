import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState, useTransition } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  GlassPanel,
  KpiCard,
  ModuleFrame,
  StatusLegend,
} from "@hos-v2/ui";
import {
  CheckCircle2,
  Circle,
  Lock,
  MoonStar,
  Sparkles,
} from "lucide-react";
import {
  canRunNightAudit,
  explainNightAuditFailure,
} from "@hos-v2/domain";
import { nightAuditReadiness } from "../lib/action-dispatcher";
import {
  exportBst3Csv,
  exportPoliceManifestCsv,
} from "../lib/compliance-export";
import { verifyDeskManagerPin } from "../lib/desk-pin";
import { readDeskStaff } from "../lib/desk-session";
import { useFrontOfficeStore } from "../lib/front-office-store";
import { useFiscalStore } from "../lib/fiscal-store";
import { playSfx } from "../lib/sfx";

const PIPELINE = [
  "Clear POS / KDS / tables / till",
  "Post room + 10% SC + 5% GST",
  "Flag no-shows · apply fee policy",
  "Advance business date",
  "Seal immutable snapshot · manager pack",
] as const;

export function NightAuditPage() {
  const reduce = useReducedMotion();
  const navigate = useNavigate();
  const [pending, start] = useTransition();
  const [pin, setPin] = useState("");
  const [phase, setPhase] = useState<number | null>(null);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const runNightAuditRemote = useFrontOfficeStore((s) => s.runNightAuditRemote);
  const buildChecklist = useFiscalStore((s) => s.buildChecklist);
  const runAutonomousNightAudit = useFiscalStore(
    (s) => s.runAutonomousNightAudit,
  );
  const lastAuditDate = useFiscalStore((s) => s.lastAuditDate);
  const auditLog = useFiscalStore((s) => s.auditLog);
  const checklist = buildChecklist();
  const deskRole = readDeskStaff()?.deskRole ?? null;
  const canCloseDay = canRunNightAudit(deskRole);
  /* Arrivals + unassigned are soft — night_audit.run marks no-shows / can proceed. */
  const hardBlockers = checklist.filter(
    (c) =>
      c.status === "blocked" && c.id !== "arrivals" && c.id !== "unassigned",
  );
  const readiness = useMemo(() => nightAuditReadiness(), [checklist, businessDate]);

  const nextDate = useMemo(() => {
    const d = new Date(`${businessDate}T12:00:00`);
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }, [businessDate]);

  const run = () => {
    const pinGate = verifyDeskManagerPin(pin);
    if (!pinGate.ok) {
      toast.error("GM PIN required", { description: pinGate.error });
      return;
    }
    if (!canCloseDay) {
      const explained = explainNightAuditFailure({
        error: "Forbidden: night_audit.run",
        deskRole,
      });
      toast.error(explained.title, { description: explained.description });
      return;
    }
    if (hardBlockers.length > 0) {
      const explained = explainNightAuditFailure({
        error: "Gates blocked",
        deskRole,
        hardBlockers,
      });
      toast.error(explained.title, { description: explained.description });
      return;
    }
    start(() => {
      setPhase(0);
      const steps = PIPELINE.length;
      let i = 0;
      const tick = async () => {
        i += 1;
        setPhase(i);
        if (i < steps) {
          window.setTimeout(() => {
            void tick();
          }, reduce ? 0 : 180);
          return;
        }
        const remote = await runNightAuditRemote();
        if (!remote.ok) {
          setPhase(null);
          const explained = explainNightAuditFailure({
            error: remote.error,
            deskRole,
            hardBlockers,
          });
          toast.error(explained.title, { description: explained.description });
          return;
        }
        const local = runAutonomousNightAudit();
        if (!local.ok) {
          toast.message(`API closed → ${remote.nextDate}`, {
            description: `Local fiscal pack: ${local.error}`,
          });
        } else {
          toast.success(`Night closed → ${remote.nextDate}`, {
            description: `API posted ${remote.postedNights} · no-shows ${remote.noShows} · tip ${local.tipPoolPoints} pts · ${pinGate.name}`,
          });
        }
        playSfx("audit");
        setPin("");
        window.setTimeout(() => setPhase(null), 600);
      };
      window.setTimeout(() => {
        void tick();
      }, reduce ? 0 : 120);
    });
  };

  return (
    <ModuleFrame
      title="Night Audit Cockpit"
      description="Autonomous 1-click rollover · pre-flight gates · fiscal seal · Bhutan DRC pack"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <StatusLegend
            dense
            className="hidden md:flex"
            items={[
              { id: "ok", label: "Clear", swatch: "var(--hos-emerald)" },
              { id: "warn", label: "Soft gate", swatch: "var(--hos-brass)" },
              { id: "block", label: "Hard gate", swatch: "var(--hos-ruby)" },
            ]}
          />
          <Badge
            tone={readiness.blockers === 0 ? "success" : "danger"}
            className="border border-[var(--hos-line)]"
          >
            {readiness.score}% · {readiness.label}
          </Badge>
          <Badge tone="default" className="border border-[var(--hos-primary)]">
            Autonomous
          </Badge>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard tile={1} label="Business date" value={businessDate} delta="Open" />
          <KpiCard
            tile={hardBlockers.length ? 4 : 2}
            label="Hard gates"
            value={hardBlockers.length}
            delta={hardBlockers.length ? "Must clear" : "Ready"}
          />
          <KpiCard tile={3} label="Last close" value={lastAuditDate ?? "—"} delta="Sealed" />
          <KpiCard tile={2} label="Rollover to" value={nextDate.slice(5)} delta="Next day" />
        </div>

        <GlassPanel className="relative overflow-hidden p-4">
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span className="levena-logo-badge">
                  <MoonStar className="size-4" strokeWidth={2.2} />
                </span>
                <div>
                  <strong className="block text-[15px] font-semibold tracking-tight text-[var(--hos-ink)]">
                    One-click autonomous close
                  </strong>
                  <p className="m-0 text-[12px] font-medium text-[var(--hos-ink-3)]">
                    Soft arrivals become no-shows automatically · hard POS, HK, and balance gates checked
                  </p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const r = exportPoliceManifestCsv();
                  toast.success("Police manifest", {
                    description: `${r.rows} rows · ${r.filename}`,
                  });
                }}
              >
                Police CSV
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const r = exportBst3Csv();
                  toast.success("GST return draft", { description: r.filename });
                }}
              >
                GST return CSV
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigate(`/reports?report=manager_flash`)}
              >
                Night audit pack
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigate("/desk")}
              >
                Back to Desk
              </Button>
            </div>
          </div>
        </GlassPanel>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <GlassPanel className="p-4">
            <strong className="text-[15px] font-semibold text-[var(--hos-ink)]">
              Pre-flight gates
            </strong>
            <ul className="mt-3 m-0 list-none space-y-2 p-0">
              {checklist.map((c) => {
                const soft = c.id === "arrivals" && c.status === "blocked";
                const blocked = c.status === "blocked" && !soft;
                const fixRoute =
                  c.id.includes("pos") || c.id.includes("till")
                    ? "/pos"
                    : c.id.includes("kds")
                      ? "/kds"
                      : c.id.includes("hk") || c.id.includes("dirty")
                        ? "/housekeeping"
                        : "/desk";
                return (
                  <li
                    key={c.id}
                    className="hos-cell flex items-center justify-between gap-2 rounded-[14px] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      {blocked ? (
                        <Lock className="mt-0.5 size-3.5 shrink-0 text-[var(--hos-ruby)]" />
                      ) : soft ? (
                        <Circle className="mt-0.5 size-3.5 shrink-0 text-[var(--hos-accent-text,var(--hos-brass))]" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[var(--hos-emerald)]" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[var(--hos-ink)]">
                          {c.label}
                        </div>
                        <div className="text-[11px] text-[var(--hos-ink-3)]">
                          {c.detail}
                          {soft ? " · handled automatically at close" : ""}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {blocked ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="!h-7 !min-h-7 !px-2.5 !text-[11px]"
                          onClick={() => navigate(fixRoute)}
                        >
                          Fix →
                        </Button>
                      ) : null}
                      <Badge
                        tone={
                          blocked ? "danger" : soft ? "vip" : "success"
                        }
                      >
                        {blocked ? "block" : soft ? "auto" : "ready"}
                      </Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          </GlassPanel>

          <GlassPanel className="flex flex-col gap-3 p-4">
            <strong className="text-sm text-[var(--hos-ink)]">
              Run rollover
            </strong>
            <ol className="m-0 list-none space-y-2 p-0">
              {PIPELINE.map((step, i) => {
                const active = phase !== null && phase === i;
                const done = phase !== null && phase > i;
                return (
                  <li
                    key={step}
                    className={[
                      "flex items-center gap-2 rounded-xl px-3 py-2 text-xs transition-colors",
                      done
                        ? "bg-[rgba(16,185,129,0.1)] text-[var(--hos-ink)]"
                        : active
                          ? "bg-[color-mix(in_srgb,var(--hos-primary)_12%,transparent)] text-[var(--hos-primary)]"
                          : "text-[var(--hos-ink-2)]",
                    ].join(" ")}
                  >
                    <span className="font-mono text-[10px] font-bold tabular-nums text-[var(--hos-ink-3)]">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="font-medium">{step}</span>
                  </li>
                );
              })}
            </ol>

            <label className="grid gap-1 text-xs font-medium text-[var(--hos-ink-2)]">
              GM PIN
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                data-testid="night-audit-pin"
                value={pin}
                onChange={(e) =>
                  setPin(e.target.value.replace(/\D/g, "").slice(0, 4))
                }
                className="hos-input rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2.5 tracking-[0.35em]"
                placeholder="••••"
                autoComplete="off"
              />
            </label>

            {!canCloseDay ? (
              <p className="m-0 text-xs font-medium text-[var(--hos-ruby)]">
                Signed in as {deskRole ?? "unknown"}. Only GM, owner, property
                admin, FO manager, or night auditor can seal the business date.
              </p>
            ) : null}

            <motion.div whileTap={reduce ? undefined : { scale: 0.98 }}>
              <Button
                variant="primary"
                className="w-full !min-h-11"
                data-testid="night-audit-run"
                disabled={!canCloseDay || hardBlockers.length > 0 || pending}
                onClick={run}
              >
                <Sparkles className="size-4" strokeWidth={2} />
                {!canCloseDay
                  ? "Manager login required to close"
                  : hardBlockers.length > 0
                    ? `Clear ${hardBlockers.length} hard gate(s)`
                    : pending
                      ? "Sealing night…"
                      : "Run autonomous night audit"}
              </Button>
            </motion.div>

            {hardBlockers.length > 0 ? (
              <p className="m-0 text-xs font-medium text-[var(--hos-ruby)]">
                {hardBlockers.map((b) => `${b.label}: ${b.detail}`).join(" · ")}
              </p>
            ) : null}

            {auditLog.length > 0 ? (
              <div className="hos-scrollbar-slim max-h-36 overflow-y-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 font-mono text-[10px] leading-relaxed text-[var(--hos-ink-3)]">
                {auditLog.map((l, i) => (
                  <div key={`${i}-${l.slice(0, 12)}`}>{l}</div>
                ))}
              </div>
            ) : null}
          </GlassPanel>
        </div>
      </div>
    </ModuleFrame>
  );
}
