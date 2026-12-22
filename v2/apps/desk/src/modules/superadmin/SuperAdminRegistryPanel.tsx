import { REGISTRY_KINDS, type RegistryKind, type RegistryStatus } from "@hos-v2/domain";
import { Badge, Button, EmptyState, GlassPanel, MorphTabs } from "@hos-v2/ui";
import { Check, Plus, Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { newIdempotencyKey } from "../../lib/api";
import {
  actOnProfile,
  createPlatformProfile,
  fetchPlatformProfile,
  fetchRegistryQueue,
  prepareRegistryUpload,
  updatePlatformProfile,
  uploadRegistryFile,
  REGISTRY_DOC_KINDS,
  type PlatformProfileDetail,
  type QueueCount,
  type QueueProfile,
  type RegistryAction,
  type RegistryDocKind,
} from "../../lib/registry-remote";
import { draftErrors, draftFromProfile, draftToInput, emptyDraft, RegistryFields, type RegistryDraft } from "../registry/RegistryFields";
import { DOC_KIND_LABEL, REGISTRY_KIND_LABEL, RegistryAvatar, RegistryBadge, RegistryFileTile } from "../registry/RegistryParts";

type StatusFilter = RegistryStatus | "all";
const STATUS_TABS: Array<{ id: StatusFilter; label: string }> = [
  { id: "submitted", label: "To verify" },
  { id: "listed", label: "Listed" },
  { id: "verified", label: "Verified" },
  { id: "rejected", label: "Rejected" },
  { id: "suspended", label: "Suspended" },
  { id: "merged", label: "Merged" },
  { id: "all", label: "All" },
];
const PAGE = 50;

function useDriverOptions(token: string): Array<{ id: string; displayName: string }> {
  const [drivers, setDrivers] = useState<Array<{ id: string; displayName: string }>>([]);
  useEffect(() => {
    const ac = new AbortController();
    void fetchRegistryQueue(token, { kind: "driver", limit: 200 }, ac.signal).then((res) => {
      if (res.ok) {
        setDrivers(
          res.data.profiles
            .filter((p) => p.status !== "merged" && p.status !== "rejected")
            .map((p) => ({ id: p.id, displayName: `${p.displayName}${p.licenseNo ? ` · ${p.licenseNo}` : ""}` })),
        );
      } else if (res.error !== "ABORTED") {
        console.error("[superadmin] driver options failed", res.error);
      }
    });
    return () => ac.abort();
  }, [token]);
  return drivers;
}

function ProfileEditor({
  token,
  profileId,
  onChanged,
  onSelect,
}: {
  token: string;
  profileId: string;
  onChanged: () => void;
  onSelect: (id: string) => void;
}) {
  const [detail, setDetail] = useState<PlatformProfileDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<RegistryDraft>(emptyDraft);
  const [dirty, setDirty] = useState(false);
  const [reason, setReason] = useState("");
  const [askReason, setAskReason] = useState<null | "reject" | "suspend">(null);
  const [docKind, setDocKind] = useState<RegistryDocKind>("photo");
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const drivers = useDriverOptions(token);

  const load = useCallback(() => {
    void fetchPlatformProfile(token, profileId).then((res) => {
      if (res.ok) {
        setDetail(res.data);
        setDraft(draftFromProfile(res.data.profile));
        setDirty(false);
        setError(null);
      } else {
        setError(res.error);
      }
    });
  }, [token, profileId]);

  useEffect(() => {
    setDetail(null);
    setAskReason(null);
    setReason("");
    load();
  }, [load]);

  if (error) {
    return (
      <GlassPanel className="p-4 text-xs text-[var(--hos-ruby)]">
        {error}
        <Button size="sm" variant="secondary" className="ml-2" onClick={load}>
          Retry
        </Button>
      </GlassPanel>
    );
  }
  if (!detail) {
    return <div className="h-96 animate-pulse rounded-2xl bg-[var(--hos-canvas-2)]" />;
  }

  const p = detail.profile;
  const readOnly = p.status === "merged";
  const errors = draftErrors(p.kind, draft);

  const save = () => {
    if (errors.length) {
      toast.error(errors[0]);
      return;
    }
    const { kind: _kind, ...fields } = draftToInput(p.kind, draft);
    start(async () => {
      const res = await updatePlatformProfile(token, p.id, {
        ...fields,
        internalNotes: draft.internalNotes.trim() || null,
      });
      if (!res.ok) {
        toast.error("Not saved", { description: res.error });
        return;
      }
      toast.success("Profile saved");
      load();
      onChanged();
    });
  };

  const act = (action: RegistryAction, extra: { reason?: string; mergeIntoId?: string } = {}) => {
    if (dirty) {
      toast.error("Save your edits first");
      return;
    }
    start(async () => {
      const res = await actOnProfile(token, p.id, { action, ...extra, idempotencyKey: newIdempotencyKey() });
      if (!res.ok) {
        toast.error(`Could not ${action}`, { description: res.error });
        return;
      }
      toast.success(
        action === "verify"
          ? `${p.displayName} is now Verified for every hotel`
          : action === "merge"
            ? "Merged — hotels now point at the surviving profile"
            : `Profile ${res.data.status ?? action}`,
      );
      setAskReason(null);
      setReason("");
      if (action === "merge" && extra.mergeIntoId) onSelect(extra.mergeIntoId);
      else load();
      onChanged();
    });
  };

  const missing = detail.readiness.ok ? [] : detail.readiness.missing;

  return (
    <GlassPanel className="relative flex flex-col gap-4 p-4" data-testid="sa-registry-editor">
      <div className="flex flex-wrap items-start gap-3">
        <RegistryAvatar name={p.displayName} fileId={p.photoFileId} token={token} size={64} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="text-base text-[var(--hos-ink)]">{p.displayName}</strong>
            <RegistryBadge badge={p.badge} />
            <Badge tone="muted">{REGISTRY_KIND_LABEL[p.kind].one}</Badge>
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--hos-ink-3)]">
            Source {p.source}
            {p.statusReason ? ` · ${p.statusReason}` : ""}
            {p.verifiedBy ? ` · verified by ${p.verifiedBy}` : ""}
          </div>
        </div>
      </div>

      {!readOnly ? (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--hos-line)] p-3">
          <strong className="text-xs text-[var(--hos-ink)]">Verification checklist</strong>
          {missing.length === 0 ? (
            <p className="m-0 flex items-center gap-1 text-xs text-[var(--hos-emerald)]">
              <Check className="size-3.5" aria-hidden /> Ready to verify
            </p>
          ) : (
            <p className="m-0 text-xs text-[var(--hos-ruby)]" data-testid="sa-readiness-missing">
              Missing: {missing.join(", ")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {p.status !== "verified" ? (
              <Button size="sm" disabled={pending || missing.length > 0} onClick={() => act("verify")} data-testid="sa-verify">
                Verify
              </Button>
            ) : null}
            {p.status === "listed" || p.status === "submitted" ? (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => setAskReason("reject")}>
                Reject
              </Button>
            ) : null}
            {p.status !== "suspended" && p.status !== "rejected" ? (
              <Button size="sm" variant="danger" disabled={pending} onClick={() => setAskReason("suspend")}>
                Suspend
              </Button>
            ) : null}
            {p.status === "rejected" || p.status === "suspended" ? (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => act("reinstate")}>
                Reinstate
              </Button>
            ) : null}
          </div>
          {askReason ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                autoFocus
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setAskReason(null);
                }}
                placeholder={askReason === "reject" ? "Why is this rejected?" : "Why is this suspended?"}
                className="min-w-[240px] flex-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
              />
              <Button size="sm" disabled={pending || !reason.trim()} onClick={() => act(askReason, { reason: reason.trim() })}>
                Confirm {askReason}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAskReason(null)}>
                Cancel
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <strong className="text-xs text-[var(--hos-ink)]">Documents</strong>
        {detail.files.length === 0 ? (
          <p className="m-0 text-xs text-[var(--hos-ink-3)]">No documents on file.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {detail.files.map((f) => (
              <RegistryFileTile key={f.id} file={f} token={token} />
            ))}
          </div>
        )}
        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={docKind}
              onChange={(e) => setDocKind(e.target.value as RegistryDocKind)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
            >
              {REGISTRY_DOC_KINDS.map((k) => (
                <option key={k} value={k}>
                  {DOC_KIND_LABEL[k]}
                </option>
              ))}
            </select>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              data-testid="sa-doc-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                start(async () => {
                  const prepared = await prepareRegistryUpload(file, docKind);
                  if (!prepared.ok) {
                    toast.error(prepared.error);
                    return;
                  }
                  const res = await uploadRegistryFile(
                    { profileId: p.id, docKind, ...prepared.data },
                    { platformToken: token },
                  );
                  if (!res.ok) {
                    toast.error("Upload failed", { description: res.error });
                    return;
                  }
                  toast.success(res.data.deduped ? "Already on file" : `${DOC_KIND_LABEL[docKind]} uploaded`);
                  load();
                  onChanged();
                });
              }}
            />
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => fileRef.current?.click()}>
              Upload
            </Button>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-xs text-[var(--hos-ink)]">Profile</strong>
          {!readOnly ? (
            <Button size="sm" disabled={pending || !dirty || errors.length > 0} onClick={save} data-testid="sa-save">
              Save profile
            </Button>
          ) : null}
        </div>
        <fieldset disabled={readOnly || pending} className="m-0 border-0 p-0">
          <RegistryFields
            kind={p.kind}
            draft={draft}
            onChange={(next) => {
              setDraft(next);
              setDirty(true);
            }}
            showInternal
            drivers={p.kind === "vehicle" ? drivers : undefined}
          />
        </fieldset>
      </div>

      {detail.duplicates.length > 0 && !readOnly ? (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--hos-line)] p-3">
          <strong className="text-xs text-[var(--hos-ink)]">Possible duplicates</strong>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {detail.duplicates.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  className="border-0 bg-transparent p-0 text-left font-semibold text-[var(--hos-primary)] underline"
                  onClick={() => onSelect(d.id)}
                >
                  {d.displayName || d.id.slice(0, 8)}
                </button>
                <span className="text-[var(--hos-ink-3)]">
                  same {d.reason} · {d.strength} · {d.status}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pending || d.status === "merged"}
                  onClick={() => act("merge", { mergeIntoId: d.id, reason: `Duplicate of ${d.displayName}` })}
                >
                  Merge into this
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <strong className="text-xs text-[var(--hos-ink)]">Hotels using ({detail.hotels.length})</strong>
          {detail.hotels.length === 0 ? (
            <span className="text-xs text-[var(--hos-ink-3)]">None yet</span>
          ) : (
            detail.hotels.map((h) => (
              <span key={h.propertyId} className="text-xs text-[var(--hos-ink-2)]">
                {h.name} <span className="font-mono text-[10px] text-[var(--hos-ink-3)]">{h.slug}</span>
              </span>
            ))
          )}
        </div>
        <div className="flex flex-col gap-1">
          <strong className="text-xs text-[var(--hos-ink)]">History</strong>
          <ul className="m-0 flex max-h-48 list-none flex-col gap-1 overflow-auto p-0">
            {detail.events.map((e, i) => (
              <li key={`${e.createdAt}-${i}`} className="text-[11px] text-[var(--hos-ink-2)]">
                <span className="font-semibold">{e.action}</span> · {e.propertyName ?? e.actor} ·{" "}
                <span className="text-[var(--hos-ink-3)]">{new Date(e.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </GlassPanel>
  );
}

function CreatePanel({
  token,
  onClose,
  onCreated,
}: {
  token: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [kind, setKind] = useState<RegistryKind>("guide");
  const [draft, setDraft] = useState<RegistryDraft>(emptyDraft);
  const [pending, start] = useTransition();
  const drivers = useDriverOptions(token);
  const errors = draftErrors(kind, draft);

  return (
    <div className="absolute inset-0 z-20 overflow-auto rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-solid,var(--hos-canvas))] p-4 shadow-xl">
      <div className="mb-3 flex items-center justify-between gap-2">
        <strong className="text-sm text-[var(--hos-ink)]">New registry profile</strong>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close">
          <X className="size-4" />
        </Button>
      </div>
      <MorphTabs
        glowId="saCreateKind"
        value={kind}
        onChange={setKind}
        items={REGISTRY_KINDS.map((k) => ({ id: k, label: REGISTRY_KIND_LABEL[k].one }))}
      />
      <div className="mt-3">
        <RegistryFields
          kind={kind}
          draft={draft}
          onChange={setDraft}
          showInternal
          drivers={kind === "vehicle" ? drivers : undefined}
        />
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button
          size="sm"
          disabled={pending || errors.length > 0}
          onClick={() =>
            start(async () => {
              const res = await createPlatformProfile(token, {
                ...draftToInput(kind, draft),
                internalNotes: draft.internalNotes.trim() || null,
              });
              if (!res.ok) {
                toast.error("Not created", { description: res.error });
                return;
              }
              toast.success("Profile created — add photo and licence, then verify");
              onCreated(res.data.profileId);
            })
          }
        >
          {pending ? "Creating…" : "Create"}
        </Button>
        {errors.length > 0 && draft.displayName.trim() ? (
          <span className="text-[11px] text-[var(--hos-ruby)]">{errors[0]}</span>
        ) : null}
      </div>
    </div>
  );
}

export function SuperAdminRegistryPanel({ token }: { token: string }) {
  const [status, setStatus] = useState<StatusFilter>("submitted");
  const [kind, setKind] = useState<RegistryKind | "all">("all");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [rows, setRows] = useState<QueueProfile[]>([]);
  const [counts, setCounts] = useState<QueueCount[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    void fetchRegistryQueue(
      token,
      {
        status: status === "all" ? undefined : status,
        kind: kind === "all" ? undefined : kind,
        q: debounced,
        limit: PAGE,
      },
      ac.signal,
    ).then((res) => {
      if (ac.signal.aborted) return;
      setLoading(false);
      if (res.ok) {
        setRows(res.data.profiles);
        setCounts(res.data.counts);
        setTotal(res.data.total);
        setError(null);
      } else if (res.error !== "ABORTED") {
        setError(res.error);
      }
    });
    return () => ac.abort();
  }, [token, status, kind, debounced, tick]);

  const loadMore = () => {
    setLoading(true);
    void fetchRegistryQueue(token, {
      status: status === "all" ? undefined : status,
      kind: kind === "all" ? undefined : kind,
      q: debounced,
      limit: PAGE,
      offset: rows.length,
    }).then((res) => {
      setLoading(false);
      if (res.ok) {
        setRows((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...res.data.profiles.filter((r) => !seen.has(r.id))];
        });
      } else {
        toast.error("Could not load more", { description: res.error });
      }
    });
  };

  const countFor = (s: StatusFilter) =>
    counts
      .filter((c) => (s === "all" || c.status === s) && (kind === "all" || c.kind === kind))
      .reduce((n, c) => n + c.n, 0);

  return (
    <div className="relative flex flex-col gap-3" data-testid="sa-registry">
      <GlassPanel className="flex flex-wrap items-center gap-2 p-3">
        <MorphTabs
          glowId="saRegistryStatus"
          value={status}
          onChange={(s) => {
            setStatus(s);
            setSelected(null);
          }}
          items={STATUS_TABS.map((t) => ({ id: t.id, label: t.label, count: countFor(t.id) }))}
        />
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as RegistryKind | "all")}
          className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
        >
          <option value="all">All kinds</option>
          {REGISTRY_KINDS.map((k) => (
            <option key={k} value={k}>
              {REGISTRY_KIND_LABEL[k].many}
            </option>
          ))}
        </select>
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-[var(--hos-ink-3)]" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (q) setQ("");
                else e.currentTarget.blur();
              }
            }}
            placeholder="Name, licence, plate, phone, email"
            className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-1.5 pl-8 pr-2 text-xs"
            data-testid="sa-registry-search"
          />
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="size-4" aria-hidden />
          New profile
        </Button>
      </GlassPanel>

      {error ? (
        <GlassPanel className="flex items-center justify-between p-3 text-xs text-[var(--hos-ruby)]">
          {error}
          <Button size="sm" variant="secondary" onClick={() => setTick((n) => n + 1)}>
            Retry
          </Button>
        </GlassPanel>
      ) : null}

      <div className="grid gap-3 xl:grid-cols-[minmax(320px,420px)_1fr]">
        <div className="flex flex-col gap-2">
          {loading && rows.length === 0 ? (
            [0, 1, 2, 3, 4].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-[var(--hos-canvas-2)]" />)
          ) : rows.length === 0 ? (
            <EmptyState
              title={status === "submitted" ? "Nothing waiting for verification" : "No profiles"}
              description="Hotel submissions land here automatically."
            />
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0" data-testid="sa-registry-list">
              {rows.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(p.id)}
                    className={`hos-cell flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left ${
                      selected === p.id ? "border-[var(--hos-primary)]" : "border-transparent"
                    }`}
                    data-testid="sa-registry-row"
                  >
                    <RegistryAvatar name={p.displayName} fileId={p.photoFileId} token={token} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <strong className="truncate text-xs text-[var(--hos-ink)]">{p.displayName}</strong>
                        <RegistryBadge badge={p.badge} />
                      </div>
                      <div className="truncate text-[10px] text-[var(--hos-ink-3)]">
                        {REGISTRY_KIND_LABEL[p.kind].one}
                        {p.licenseNo ? ` · ${p.licenseNo}` : ""}
                        {p.plate ? ` · ${p.plate}` : ""}
                        {p.submittedByPropertyName ? ` · from ${p.submittedByPropertyName}` : ""}
                      </div>
                    </div>
                    <div className="text-right text-[10px] tabular-nums text-[var(--hos-ink-3)]">
                      <div>{p.hotelsUsing} hotels</div>
                      <div>{p.fileCount} docs</div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && rows.length < total ? (
            <Button size="sm" variant="secondary" className="self-center" disabled={loading} onClick={loadMore}>
              {loading ? "Loading…" : `Load more (${total - rows.length} left)`}
            </Button>
          ) : null}
        </div>
        <div>
          {selected ? (
            <ProfileEditor
              key={selected}
              token={token}
              profileId={selected}
              onChanged={() => setTick((n) => n + 1)}
              onSelect={setSelected}
            />
          ) : (
            <EmptyState title="Select a profile" description="Check the photo, licence and contact, then verify." />
          )}
        </div>
      </div>

      {creating ? (
        <CreatePanel
          token={token}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setStatus("all");
            setSelected(id);
            setTick((n) => n + 1);
          }}
        />
      ) : null}
    </div>
  );
}
