/** M03 — agency guide pool UI */
import { useCallback, useEffect, useId, useState, useTransition } from "react";
import { Badge, Button, GlassPanel } from "@hos-v2/ui";
import { newIdempotencyKey, runCommand } from "../../lib/api";
import { toast } from "sonner";

type Guide = {
  id: string;
  fullName: string;
  licenseNo: string | null;
  languages: string[];
  phone: string | null;
  preferred: boolean;
  status: "active" | "inactive";
  notes: string | null;
};

export function PartnerGuidesPanel() {
  const formId = useId();
  const [guides, setGuides] = useState<Guide[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [languages, setLanguages] = useState("English, Dzongkha");
  const [preferred, setPreferred] = useState(false);
  const [pending, startTransition] = useTransition();

  const reload = useCallback(async () => {
    setLoading(true);
    const res = await runCommand<{ guides: Guide[] }>(
      "agency.guide.list",
      { includeInactive: showInactive },
      { bufferOffline: false },
    );
    if (!res.ok) {
      setError(res.error);
      setGuides([]);
    } else {
      setError(null);
      setGuides(res.data.guides);
    }
    setLoading(false);
  }, [showInactive]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function addGuide() {
    startTransition(() => {
      void (async () => {
        const langs = languages
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const res = await runCommand<{ guide: Guide }>(
          "agency.guide.create",
          {
            fullName: name.trim(),
            phone: phone.trim() || null,
            languages: langs,
            preferred,
            idempotencyKey: newIdempotencyKey(),
          },
          { bufferOffline: false },
        );
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Guide saved · ${res.data.guide.fullName}`);
        setName("");
        setPhone("");
        setPreferred(false);
        await reload();
      })();
    });
  }

  return (
    <div className="grid gap-4" data-testid="partner-guides">
      <GlassPanel className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-[1.15rem] font-extrabold text-[var(--hos-ink)]">
            Guide pool
          </h2>
          <label className="flex items-center gap-2 text-[12px] text-[var(--hos-ink-2)]">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            Show inactive
          </label>
        </div>
        <p className="mt-1 text-[12px] text-[var(--hos-ink-3)]">
          Agency-owned roster · not hotel visit masters. Assign to trips in a later module.
        </p>
      </GlassPanel>

      <GlassPanel className="p-4">
        <h3 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">
          Add guide
        </h3>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
            Full name
            <input
              id={`${formId}-name`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
          </label>
          <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)]">
            Phone
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
          </label>
          <label className="grid gap-1 text-[12px] font-medium text-[var(--hos-ink-2)] md:col-span-2">
            Languages (comma-separated)
            <input
              value={languages}
              onChange={(e) => setLanguages(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--hos-ink-2)]">
            <input
              type="checkbox"
              checked={preferred}
              onChange={(e) => setPreferred(e.target.checked)}
            />
            Preferred
          </label>
        </div>
        <Button
          className="hos-btn-ink mt-3"
          disabled={pending || !name.trim()}
          onClick={addGuide}
        >
          {pending ? "Saving…" : "Save guide"}
        </Button>
      </GlassPanel>

      <GlassPanel className="p-4">
        {loading ? (
          <p className="m-0 text-sm text-[var(--hos-ink-3)]">Loading…</p>
        ) : error ? (
          <p className="m-0 text-sm text-[var(--hos-ruby)]">{error}</p>
        ) : guides.length === 0 ? (
          <p className="m-0 text-sm text-[var(--hos-ink-3)]" data-testid="partner-guides-empty">
            No guides yet — add your first licensed guide above.
          </p>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {guides.map((g) => (
              <li
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2"
              >
                <div>
                  <strong className="text-[var(--hos-ink)]">{g.fullName}</strong>
                  {g.preferred ? (
                    <Badge tone="vip" className="ml-2">
                      Preferred
                    </Badge>
                  ) : null}
                  {g.status !== "active" ? (
                    <Badge tone="muted" className="ml-2">
                      Inactive
                    </Badge>
                  ) : null}
                  <p className="m-0 mt-0.5 text-[11px] text-[var(--hos-ink-3)]">
                    {[g.phone, g.languages.join(", ")].filter(Boolean).join(" · ") ||
                      "No phone / languages"}
                  </p>
                </div>
                {g.status === "active" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void (async () => {
                        const res = await runCommand(
                          "agency.guide.setStatus",
                          { id: g.id, status: "inactive" },
                          { bufferOffline: false },
                        );
                        if (!res.ok) toast.error(res.error);
                        else {
                          toast.message("Guide marked inactive");
                          await reload();
                        }
                      })();
                    }}
                  >
                    Deactivate
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void (async () => {
                        const res = await runCommand(
                          "agency.guide.setStatus",
                          { id: g.id, status: "active" },
                          { bufferOffline: false },
                        );
                        if (!res.ok) toast.error(res.error);
                        else await reload();
                      })();
                    }}
                  >
                    Reactivate
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </GlassPanel>
    </div>
  );
}
