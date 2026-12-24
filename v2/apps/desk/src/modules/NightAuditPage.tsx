import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState, useTransition } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  GlassPanel,
  SheetFrame,
  SheetGrid,
  SheetMoreMenu,
  SheetRibbon,
} from "@hos-v2/ui";
import {
  CheckCircle2,
  Circle,
  Lock,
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
import { verifyDeskManagerPinRemote } from "../lib/desk-pin";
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
  const [pinChecking, setPinChecking] = useState(false);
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
    if (pinChecking || pending) return;
    if (!/^\d{4,8}$/.test(pin.trim())) {
      toast.error("GM PIN required", { description: "Enter a 4–8 digit manager PIN" });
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
    setPinChecking(true);
    void verifyDeskManagerPinRemote(pin)
      .then((pinGate) => {
        if (!pinGate.ok) {
          setPinChecking(false);
          toast.error("GM PIN required", { description: pinGate.error });
          return;
        }
        start(() => {
          setPinChecking(false);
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
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[night-audit] manager PIN check failed", { err: msg });
        setPinChecking(false);
        toast.error("GM PIN required", {
          description: "Unable to verify manager PIN — check network connection",
        });
      });
  };

  return (
    <SheetFrame>
      <SheetRibbon
        title="Night audit"
        chips={
          <>
            <span className="hos-sheet-chip">Date {businessDate}</span>
            <span className="hos-sheet-chip">Hard gates {hardBlockers.length}</span>
            <span className="hos-sheet-chip">Last close {lastAuditDate ?? "—"}</span>
            <span className="hos-sheet-chip">Next {nextDate.slice(5)}</span>
            <span className="hos-sheet-chip">
              {readiness.score}% · {readiness.label}
            </span>
          </>
        }
        more={
          <SheetMoreMenu
            items={[
              {
                id: "police",
                label: "Police CSV",
                onSelect: () => {
                  const r = exportPoliceManifestCsv();
                  toast.success("Police manifest", {
                    description: `${r.rows} rows · ${r.filename}`,
                  });
                },
              },
              {
                id: "gst",
                label: "GST return CSV",
                onSelect: () => {
                  const r = exportBst3Csv();
                  toast.success("GST return draft", { description: r.filename });
                },
              },
              {
                id: "pack",
                label: "Night audit pack",
                onSelect: () => navigate(`/reports?report=manager_flash`),
              },
              { id: "desk", label: "Back to Desk", onSelect: () => navigate("/desk") },
            ]}
          />
        }
        primary={
          <Button
            size="sm"
            disabled={!canCloseDay || hardBlockers.length > 0 || pending || pinChecking}
            onClick={run}
          >
            {!canCloseDay
              ? "Manager login required"
              : hardBlockers.length > 0
                ? `Clear ${hardBlockers.length} hard gate(s)`
                : pinChecking
                  ? "Checking PIN…"
                  : pending
                    ? "Sealing night…"
                    : "Run night audit"}
          </Button>
        }
      />
      <SheetGrid>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2">
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-2">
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
                disabled={!canCloseDay || hardBlockers.length > 0 || pending || pinChecking}
                onClick={run}
              >
                <Sparkles className="size-4" strokeWidth={2} />
                {!canCloseDay
                  ? "Manager login required to close"
                  : hardBlockers.length > 0
                    ? `Clear ${hardBlockers.length} hard gate(s)`
                    : pinChecking
                      ? "Checking PIN…"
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
      </SheetGrid>
    </SheetFrame>
  );
}
