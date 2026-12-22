/**
 * Innora Hotel OS — In-App Reservation & Front Office Training Center (/training)
 * Staff can ASK questions, READ step-by-step SOP modules, LOOK at cheat sheets, and take a self-check quiz.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  HelpCircle,
  MessageSquareText,
  Printer,
  RotateCcw,
  Search,
} from "lucide-react";
import { Badge, Button, GlassPanel, ModuleFrame } from "@hos-v2/ui";
import { DEFAULT_DEPT_SOP } from "../lib/dept-sop";
import {
  BILLING_MODES,
  FO_QUIZ_ITEMS,
  FO_TRAINING_LESSONS,
  FO_TRAINING_QA,
  FO_TRAINING_TRACKS,
  MEAL_PLANS,
  answerFoTrainingQuestion,
  type TrainingTrack,
} from "../lib/fo-training-kb";
import { useSettingsStore } from "../lib/settings-store";

type TabId = "ask" | "read" | "reference" | "quiz";

const DONE_KEY = "hos-fo-training-done-v1";
const CHECK_KEY = "hos-fo-training-checks-v1";

function readSet(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function FoTrainingPage() {
  const startStaffTour = useSettingsStore((s) => s.startStaffTour);

  const [tab, setTab] = useState<TabId>("read");
  const [track, setTrack] = useState<TrainingTrack | "all">("all");
  const [activeLessonId, setActiveLessonId] = useState(FO_TRAINING_LESSONS[0]!.id);
  const [query, setQuery] = useState("");
  const [doneIds, setDoneIds] = useState<string[]>(() => readSet(DONE_KEY));
  const [checkedItems, setCheckedItems] = useState<string[]>(() => readSet(CHECK_KEY));
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});

  useEffect(() => {
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify(doneIds));
    } catch {
      /* ignore */
    }
  }, [doneIds]);

  useEffect(() => {
    try {
      localStorage.setItem(CHECK_KEY, JSON.stringify(checkedItems));
    } catch {
      /* ignore */
    }
  }, [checkedItems]);

  const filteredLessons = useMemo(
    () => FO_TRAINING_LESSONS.filter((l) => track === "all" || l.track === track),
    [track],
  );

  const activeLesson =
    filteredLessons.find((l) => l.id === activeLessonId) ??
    filteredLessons[0] ??
    FO_TRAINING_LESSONS[0]!;

  const qaResult = useMemo(() => answerFoTrainingQuestion(query), [query]);

  const completedCount = doneIds.length;
  const totalLessons = FO_TRAINING_LESSONS.length;
  const progressPct = Math.round((completedCount / totalLessons) * 100);

  const quizAnswered = Object.keys(quizAnswers).length;
  const quizCorrect = FO_QUIZ_ITEMS.filter((q) => quizAnswers[q.id] === q.correctIndex).length;

  function toggleDone(id: string) {
    setDoneIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function toggleCheck(key: string) {
    setCheckedItems((cur) => (cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key]));
  }

  return (
    <ModuleFrame
      title="Reservation & FO Training"
      description="Read SOPs, ask questions, check quick-reference guides, and test yourself — inside Innora Hotel OS"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => startStaffTour()}>
            <GraduationCap className="mr-1.5 size-3.5" />
            Live Desk Tour
          </Button>
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            <Printer className="mr-1.5 size-3.5" />
            Print
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Progress & mode switcher */}
        <GlassPanel className="flex flex-wrap items-center justify-between gap-3 p-3.5">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Training sections">
            {(
              [
                { id: "read", label: "Read SOPs", icon: BookOpen },
                { id: "ask", label: "Ask FO Coach", icon: MessageSquareText },
                { id: "reference", label: "Quick Reference", icon: ClipboardCheck },
                { id: "quiz", label: "Self-Check Quiz", icon: HelpCircle },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  tab === id
                    ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                    : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)] hover:border-[var(--hos-primary)]"
                }`}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="m-0 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                Your progress
              </p>
              <p className="m-0 text-xs font-bold tabular-nums text-[var(--hos-ink)]">
                {completedCount}/{totalLessons} modules ({progressPct}%)
              </p>
            </div>
            <div className="h-2 w-24 overflow-hidden rounded-full bg-[var(--hos-line)]">
              <div
                className="h-full rounded-full bg-[var(--hos-emerald)] transition-[width]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </GlassPanel>

        {/* ASK TAB */}
        {tab === "ask" ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            <GlassPanel className="flex flex-col gap-3 p-4">
              <div>
                <h2 className="m-0 text-base font-bold text-[var(--hos-ink)]">Ask the Reservation &amp; FO Coach</h2>
                <p className="m-0 mt-0.5 text-xs text-[var(--hos-ink-3)]">
                  Type any day-to-day question in plain English. Instant answers grounded in Innora Hotel OS SOPs.
                </p>
              </div>
              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-3 size-4 text-[var(--hos-ink-3)]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. how do I split a folio? guest wants to extend 1 night? mBoB missing?"
                  className="w-full rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] py-2.5 pl-9 pr-3 text-sm text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)]"
                />
              </label>

              <div className="flex flex-wrap gap-1.5">
                {FO_TRAINING_QA.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setQuery(item.question)}
                    className="cursor-pointer rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-1 text-[11px] text-[var(--hos-ink-2)] hover:border-[var(--hos-primary)]"
                  >
                    {item.question}
                  </button>
                ))}
              </div>

              <div className="space-y-3 pt-1">
                {qaResult.matches.length === 0 ? (
                  <p className="text-sm text-[var(--hos-ink-3)]">
                    No exact FAQ match — try words like <strong className="text-[var(--hos-ink)]">extend</strong>,{" "}
                    <strong className="text-[var(--hos-ink)]">mBoB</strong>,{" "}
                    <strong className="text-[var(--hos-ink)]">void</strong>,{" "}
                    <strong className="text-[var(--hos-ink)]">FOC</strong>, or{" "}
                    <strong className="text-[var(--hos-ink)]">night audit</strong>.
                  </p>
                ) : (
                  qaResult.matches.map((qa) => (
                    <article
                      key={qa.id}
                      className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3.5"
                    >
                      <h3 className="m-0 text-sm font-bold text-[var(--hos-ink)]">{qa.question}</h3>
                      <p className="m-0 mt-1 text-xs text-[var(--hos-ink-2)]">{qa.answer}</p>
                      <ol className="m-0 mt-2 list-decimal space-y-1 pl-5 text-xs text-[var(--hos-ink)]">
                        {qa.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setTrack("all");
                            setActiveLessonId(qa.lessonId);
                            setTab("read");
                          }}
                        >
                          Read full module
                        </Button>
                        <Button size="sm" variant="ghost" asChild>
                          <Link to={qa.route}>
                            {qa.routeLabel} <ArrowRight className="ml-1 size-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </GlassPanel>

            <GlassPanel className="flex flex-col gap-2.5 p-4">
              <strong className="text-sm text-[var(--hos-ink)]">Related SOP Modules</strong>
              {(qaResult.relatedLessons.length > 0 ? qaResult.relatedLessons : FO_TRAINING_LESSONS.slice(0, 4)).map(
                (lesson) => (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => {
                      setTrack("all");
                      setActiveLessonId(lesson.id);
                      setTab("read");
                    }}
                    className="flex cursor-pointer flex-col gap-0.5 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 text-left hover:border-[var(--hos-primary)]"
                  >
                    <span className="text-xs font-bold text-[var(--hos-ink)]">
                      {lesson.order}. {lesson.title}
                    </span>
                    <span className="text-[11px] text-[var(--hos-ink-3)]">{lesson.summary}</span>
                  </button>
                ),
              )}
            </GlassPanel>
          </div>
        ) : null}

        {/* READ SOPs TAB */}
        {tab === "read" ? (
          <div className="grid gap-4 lg:grid-cols-[290px_1fr]">
            <GlassPanel className="flex flex-col gap-2 p-3">
              <div className="flex flex-wrap gap-1 pb-1">
                {FO_TRAINING_TRACKS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTrack(t.id)}
                    className={`cursor-pointer rounded-md border px-2 py-1 text-[10px] font-bold uppercase tracking-wide ${
                      track === t.id
                        ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                        : "border-[var(--hos-line)] text-[var(--hos-ink-3)] hover:border-[var(--hos-primary)]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <ul className="m-0 list-none space-y-1 p-0">
                {filteredLessons.map((l) => {
                  const active = l.id === activeLesson.id;
                  const done = doneIds.includes(l.id);
                  return (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => setActiveLessonId(l.id)}
                        className={`flex w-full cursor-pointer items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                          active
                            ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_10%,var(--hos-cell))] font-bold text-[var(--hos-ink)]"
                            : "border-transparent hover:bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
                        }`}
                      >
                        <span>
                          {l.order}. {l.title}
                        </span>
                        {done ? <CheckCircle2 className="size-4 shrink-0 text-[var(--hos-emerald)]" /> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </GlassPanel>

            <GlassPanel className="flex flex-col gap-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hos-line)] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="default">Module {activeLesson.order}</Badge>
                    <span className="text-[11px] font-semibold text-[var(--hos-ink-3)]">
                      {activeLesson.durationMin} min read
                    </span>
                  </div>
                  <h2 className="m-0 mt-1 text-xl font-bold text-[var(--hos-ink)]">{activeLesson.title}</h2>
                  <p className="m-0 mt-0.5 text-sm text-[var(--hos-ink-2)]">{activeLesson.summary}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" asChild>
                    <Link to={activeLesson.route}>
                      {activeLesson.routeLabel} <ArrowRight className="ml-1 size-3.5" />
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => toggleDone(activeLesson.id)}
                    className={doneIds.includes(activeLesson.id) ? "bg-[var(--hos-emerald)] text-white" : "hos-btn-ink"}
                  >
                    <CheckCircle2 className="mr-1 size-3.5" />
                    {doneIds.includes(activeLesson.id) ? "Completed" : "Mark complete"}
                  </Button>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 text-xs text-[var(--hos-ink-2)]">
                <strong className="text-[var(--hos-ink)]">When to use: </strong>
                {activeLesson.whenToUse}
              </div>

              <div>
                <h3 className="m-0 mb-2 text-xs font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
                  Step-by-step SOP
                </h3>
                <ol className="m-0 list-decimal space-y-2 pl-5 text-sm text-[var(--hos-ink)]">
                  {activeLesson.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3.5">
                  <h3 className="m-0 mb-2 text-xs font-bold uppercase tracking-wide text-[var(--hos-emerald)]">
                    Shift Checklist
                  </h3>
                  <ul className="m-0 list-none space-y-1.5 p-0 text-xs">
                    {activeLesson.checklist.map((item) => {
                      const key = `${activeLesson.id}:${item}`;
                      const checked = checkedItems.includes(key);
                      return (
                        <li key={key}>
                          <label className="flex cursor-pointer items-start gap-2 text-[var(--hos-ink)]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCheck(key)}
                              className="mt-0.5 accent-[var(--hos-emerald)]"
                            />
                            <span className={checked ? "line-through opacity-60" : ""}>{item}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="rounded-xl border border-[var(--hos-ruby,#b42318)]/30 bg-[var(--hos-ruby,#b42318)]/5 p-3.5">
                  <h3 className="m-0 mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--hos-ruby,#b42318)]">
                    <AlertTriangle className="size-3.5" />
                    Common Mistakes to Avoid
                  </h3>
                  <ul className="m-0 list-disc space-y-1.5 pl-4 text-xs text-[var(--hos-ink)]">
                    {activeLesson.mistakes.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {activeLesson.shortcuts?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {activeLesson.shortcuts.map((s) => (
                    <span
                      key={s}
                      className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 font-mono text-[11px] text-[var(--hos-ink)]"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              ) : null}
            </GlassPanel>
          </div>
        ) : null}

        {/* QUICK REFERENCE TAB */}
        {tab === "reference" ? (
          <div className="grid gap-4 md:grid-cols-2">
            <GlassPanel className="p-4">
              <h3 className="m-0 mb-2 text-sm font-bold text-[var(--hos-ink)]">Meal Plans</h3>
              <div className="space-y-2 text-xs">
                {MEAL_PLANS.map((m) => (
                  <div key={m.code} className="flex justify-between gap-2 border-b border-[var(--hos-line)] pb-1.5">
                    <strong className="text-[var(--hos-ink)]">
                      {m.code} · {m.name}
                    </strong>
                    <span className="text-right text-[var(--hos-ink-3)]">{m.detail}</span>
                  </div>
                ))}
              </div>
            </GlassPanel>

            <GlassPanel className="p-4">
              <h3 className="m-0 mb-2 text-sm font-bold text-[var(--hos-ink)]">Billing Modes</h3>
              <div className="space-y-2 text-xs">
                {BILLING_MODES.map((b) => (
                  <div key={b.code} className="border-b border-[var(--hos-line)] pb-1.5">
                    <strong className="text-[var(--hos-ink)]">{b.code}</strong>
                    <p className="m-0 mt-0.5 text-[var(--hos-ink-3)]">{b.detail}</p>
                  </div>
                ))}
              </div>
            </GlassPanel>

            <GlassPanel className="p-4">
              <h3 className="m-0 mb-2 text-sm font-bold text-[var(--hos-ink)]">Front Office Shift Clocks</h3>
              <div className="space-y-2 text-xs">
                {DEFAULT_DEPT_SOP.foShifts.map((s) => (
                  <div key={s.id} className="flex justify-between border-b border-[var(--hos-line)] pb-1.5">
                    <strong className="text-[var(--hos-ink)]">{s.label}</strong>
                    <span className="font-mono tabular-nums text-[var(--hos-ink-2)]">
                      {s.start} – {s.end}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-1">
                  <strong className="text-[var(--hos-ink)]">Reservations Desk</strong>
                  <span className="font-mono tabular-nums text-[var(--hos-ink-2)]">
                    {DEFAULT_DEPT_SOP.reservationsHours.start} – {DEFAULT_DEPT_SOP.reservationsHours.end}
                  </span>
                </div>
              </div>
            </GlassPanel>

            <GlassPanel className="p-4">
              <h3 className="m-0 mb-2 text-sm font-bold text-[var(--hos-ink)]">Keyboard Shortcuts</h3>
              <ul className="m-0 list-none space-y-1.5 p-0 text-xs text-[var(--hos-ink)]">
                <li>
                  <code className="font-mono font-bold">⌘K / Ctrl+K</code> — Global search (guest, ref, room)
                </li>
                <li>
                  <code className="font-mono font-bold">⌘B / Ctrl+B</code> — Fast Book new reservation
                </li>
                <li>
                  <code className="font-mono font-bold">⌘J / Ctrl+J</code> — Action Dispatcher
                </li>
                <li>
                  <code className="font-mono font-bold">J / K</code> — Next / previous row on Desk worklist
                </li>
              </ul>
            </GlassPanel>
          </div>
        ) : null}

        {/* QUIZ TAB */}
        {tab === "quiz" ? (
          <GlassPanel className="flex flex-col gap-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hos-line)] pb-3">
              <div>
                <h2 className="m-0 text-lg font-bold text-[var(--hos-ink)]">FO &amp; Reservations Self-Check</h2>
                <p className="m-0 text-xs text-[var(--hos-ink-3)]">
                  Score {quizCorrect}/{FO_QUIZ_ITEMS.length} · {quizAnswered}/{FO_QUIZ_ITEMS.length} answered
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setQuizAnswers({})}>
                <RotateCcw className="mr-1 size-3.5" />
                Reset quiz
              </Button>
            </div>

            <div className="space-y-4">
              {FO_QUIZ_ITEMS.map((item, qi) => {
                const picked = quizAnswers[item.id];
                const answered = picked !== undefined;
                const isRight = picked === item.correctIndex;
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4"
                  >
                    <p className="m-0 text-sm font-bold text-[var(--hos-ink)]">
                      {qi + 1}. {item.question}
                    </p>
                    <div className="mt-2.5 grid gap-1.5">
                      {item.options.map((opt, oi) => {
                        const chosen = picked === oi;
                        const correct = oi === item.correctIndex;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setQuizAnswers((cur) => ({ ...cur, [item.id]: oi }))}
                            className={`cursor-pointer rounded-lg border px-3 py-2 text-left text-xs transition ${
                              answered && correct
                                ? "border-[var(--hos-emerald)] bg-[var(--hos-emerald)]/15 font-semibold text-[var(--hos-ink)]"
                                : chosen && !correct
                                  ? "border-[var(--hos-ruby,#b42318)] bg-[var(--hos-ruby,#b42318)]/10 text-[var(--hos-ink)]"
                                  : "border-[var(--hos-line)] bg-[var(--hos-canvas)] text-[var(--hos-ink-2)] hover:border-[var(--hos-primary)]"
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {answered ? (
                      <p
                        className={`m-0 mt-2 text-xs font-medium ${
                          isRight ? "text-[var(--hos-emerald)]" : "text-[var(--hos-ruby,#b42318)]"
                        }`}
                      >
                        {isRight ? "Correct — " : "Not quite — "}
                        {item.explanation}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </GlassPanel>
        ) : null}
      </div>
    </ModuleFrame>
  );
}
