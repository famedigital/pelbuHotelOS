import type { RegistryKind } from "@hos-v2/domain";
import { Badge, Button, EmptyState, GlassPanel } from "@hos-v2/ui";
import { Check, Plus, Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { newIdempotencyKey, sessionBearer, sessionPropertyId } from "../../lib/api";
import { hydratePartnersRemote } from "../../lib/partners-remote";
import {
  adoptRegistry,
  getRegistryProfile,
  prepareRegistryUpload,
  searchRegistry,
  submitRegistry,
  uploadRegistryFile,
  type HotelRegistryProfile,
  type RegistryDocKind,
  type RegistryDuplicate,
  type RegistryFileMeta,
  type RegistryProfile,
} from "../../lib/registry-remote";
import { draftErrors, draftToInput, emptyDraft, RegistryFields, type RegistryDraft } from "./RegistryFields";
import { DOC_KIND_LABEL, REGISTRY_KIND_LABEL, RegistryAvatar, RegistryBadge, RegistryFileTile } from "./RegistryParts";

const PAGE = 40;

function keyLine(p: RegistryProfile): string {
  if (p.kind === "vehicle") {
    return [p.plate, p.vehicleType?.toUpperCase(), p.seats ? `${p.seats} seats` : null].filter(Boolean).join(" · ");
  }
  if (p.kind === "agent") {
    return [p.licenseNo, p.market === "bhutan" ? "Bhutan" : p.market === "jaigaon" ? "Jaigaon" : p.market === "india" ? "India" : null, p.dzongkhag]
      .filter(Boolean)
      .join(" · ");
  }
  return [p.licenseNo, p.languages.join(", ")].filter(Boolean).join(" · ");
}

function docKindsFor(kind: RegistryKind): RegistryDocKind[] {
  if (kind === "vehicle") return ["photo", "rsta", "insurance", "permit", "other"];
  if (kind === "agent") return ["photo", "license", "permit", "other"];
  return ["photo", "license", "permit", "other"];
}

/** Upload panel + current documents for one profile (hotel scope). */
function ProfileDocuments({
  profile,
  canUpload,
  onUploaded,
}: {
  profile: RegistryProfile;
  canUpload: boolean;
  onUploaded: () => void;
}) {
  const [files, setFiles] = useState<RegistryFileMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [docKind, setDocKind] = useState<RegistryDocKind>(profile.kind === "vehicle" ? "rsta" : "license");
  const [pending, start] = useTransition();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const token = sessionBearer();

  const load = useCallback(() => {
    void getRegistryProfile(profile.id).then((res) => {
      if (res.ok) {
        setFiles(res.data.files);
        setError(null);
      } else {
        setError(res.error);
        setFiles([]);
      }
    });
  }, [profile.id]);

  useEffect(() => {
    load();
  }, [load]);

  const photoLocked = profile.status === "verified";

  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-[var(--hos-line)] pt-3">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--hos-ink-3)]">
        <strong className="text-xs text-[var(--hos-ink)]">Documents</strong>
        {profile.status !== "verified" ? (
          <span>Innora verifies once the photo, licence and contact are on file.</span>
        ) : (
          <span>Verified by Innora{profile.verifiedAt ? ` · ${profile.verifiedAt.slice(0, 10)}` : ""}</span>
        )}
      </div>
      {error ? <p className="m-0 text-xs text-[var(--hos-ruby)]">{error}</p> : null}
      {files === null ? (
        <div className="h-24 w-36 animate-pulse rounded-xl bg-[var(--hos-canvas-2)]" />
      ) : files.length === 0 ? (
        <p className="m-0 text-xs text-[var(--hos-ink-3)]">No documents yet.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {files.map((f) => (
            <RegistryFileTile key={f.id} file={f} token={token} />
          ))}
        </div>
      )}
      {canUpload ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={docKind}
            onChange={(e) => setDocKind(e.target.value as RegistryDocKind)}
            className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
            data-testid="registry-doc-kind"
          >
            {docKindsFor(profile.kind)
              .filter((k) => !(k === "photo" && photoLocked))
              .map((k) => (
                <option key={k} value={k}>
                  {DOC_KIND_LABEL[k]}
                </option>
              ))}
          </select>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            data-testid="registry-doc-input"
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
                  { profileId: profile.id, docKind, ...prepared.data },
                  { hotel: true },
                );
                if (!res.ok) {
                  toast.error("Upload failed", { description: res.error });
                  return;
                }
                toast.success(res.data.deduped ? "Already on file" : `${DOC_KIND_LABEL[docKind]} uploaded`);
                load();
                onUploaded();
              });
            }}
          />
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => inputRef.current?.click()}>
            {pending ? "Uploading…" : "Upload"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

type AddState =
  | { step: "form" }
  | { step: "confirm"; matches: RegistryDuplicate[] };

export function AddPanel({
  kind,
  initialName,
  onClose,
  onDone,
}: {
  kind: RegistryKind;
  initialName?: string;
  onClose: () => void;
  onDone: (profile: RegistryProfile) => void;
}) {
  const [draft, setDraft] = useState<RegistryDraft>(() => ({
    ...emptyDraft(),
    displayName: initialName?.trim() ?? "",
  }));
  const [state, setState] = useState<AddState>({ step: "form" });
  const [pending, start] = useTransition();
  const keyRef = useRef(newIdempotencyKey());
  const errors = draftErrors(kind, draft);

  const submit = (force: boolean) => {
    if (errors.length) {
      toast.error(errors[0]);
      return;
    }
    start(async () => {
      const res = await submitRegistry(draftToInput(kind, draft), { force, idempotencyKey: keyRef.current });
      if (!res.ok) {
        toast.error("Not saved", { description: res.error });
        return;
      }
      if (res.data.outcome === "needs_confirmation") {
        setState({ step: "confirm", matches: res.data.matches });
        return;
      }
      toast.success(
        res.data.outcome === "created"
          ? `${res.data.profile.displayName} sent to Innora for verification`
          : `${res.data.profile.displayName} already in the national registry — added to this hotel`,
      );
      onDone(res.data.profile);
    });
  };

  const adoptExisting = (id: string) => {
    start(async () => {
      const res = await adoptRegistry(id);
      if (!res.ok) {
        toast.error("Could not add", { description: res.error });
        return;
      }
      toast.success(`${res.data.profile.displayName} added to this hotel`);
      onDone(res.data.profile);
    });
  };

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col overflow-auto rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-solid,var(--hos-canvas))] p-4 shadow-xl"
      data-testid="registry-add-panel"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <strong className="text-sm text-[var(--hos-ink)]">New {REGISTRY_KIND_LABEL[kind].one.toLowerCase()} for the national registry</strong>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close">
          <X className="size-4" />
        </Button>
      </div>
      {state.step === "form" ? (
        <>
          <p className="m-0 mb-3 text-[11px] text-[var(--hos-ink-3)]">
            Saved as <strong>Unverified</strong> and usable right away. Innora checks the licence, photo and contact, then
            awards the Verified badge for every hotel.
          </p>
          <RegistryFields kind={kind} draft={draft} onChange={setDraft} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={pending || errors.length > 0} onClick={() => submit(false)} data-testid="registry-add-submit">
              {pending ? "Saving…" : "Save & use at this hotel"}
            </Button>
            <Button size="sm" variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            {errors.length > 0 && draft.displayName.trim() ? (
              <span className="text-[11px] text-[var(--hos-ruby)]">{errors[0]}</span>
            ) : null}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2" data-testid="registry-dup-confirm">
          <p className="m-0 text-xs text-[var(--hos-ink-2)]">
            Similar {REGISTRY_KIND_LABEL[kind].many.toLowerCase()} already exist. Use one of them, or confirm this is a
            different partner.
          </p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {state.matches.map((m) => (
              <li key={m.id} className="hos-cell flex flex-wrap items-center justify-between gap-2 rounded-xl p-2.5">
                <div>
                  <strong className="text-sm text-[var(--hos-ink)]">{m.displayName || "Unnamed"}</strong>
                  <div className="text-[11px] text-[var(--hos-ink-3)]">
                    Same {m.reason} · {m.badge ?? m.status}
                  </div>
                </div>
                <Button size="sm" disabled={pending} onClick={() => adoptExisting(m.id)}>
                  Use this one
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => submit(true)} data-testid="registry-add-force">
              It&apos;s a different partner — create
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setState({ step: "form" })}>
              Back to form
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RegistryDirectory({ kind }: { kind: RegistryKind }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [rows, setRows] = useState<HotelRegistryProfile[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [adoptingId, setAdoptingId] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const propertyId = sessionPropertyId();
  const token = sessionBearer();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    void searchRegistry({ kind, q: debounced, verifiedOnly, limit: PAGE, offset: 0 }, ac.signal).then((res) => {
      if (ac.signal.aborted) return;
      setLoading(false);
      if (res.ok) {
        setRows(res.data.profiles);
        setTotal(res.data.total);
        setError(null);
      } else if (res.error !== "ABORTED") {
        setError(res.error);
        setRows([]);
        setTotal(0);
      }
    });
    return () => ac.abort();
  }, [kind, debounced, verifiedOnly, reloadTick]);

  const loadMore = () => {
    setLoading(true);
    void searchRegistry({ kind, q: debounced, verifiedOnly, limit: PAGE, offset: rows.length }).then((res) => {
      setLoading(false);
      if (res.ok) {
        setRows((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...res.data.profiles.filter((r) => !seen.has(r.id))];
        });
        setTotal(res.data.total);
      } else {
        toast.error("Could not load more", { description: res.error });
      }
    });
  };

  const adopt = async (p: HotelRegistryProfile) => {
    setAdoptingId(p.id);
    const res = await adoptRegistry(p.id);
    setAdoptingId(null);
    if (!res.ok) {
      toast.error("Could not add to this hotel", { description: res.error });
      return;
    }
    setRows((prev) => prev.map((r) => (r.id === p.id ? { ...r, hotelRowId: res.data.hotelRowId } : r)));
    toast.success(`${p.displayName} is now available at this hotel`);
    void hydratePartnersRemote();
  };

  const label = REGISTRY_KIND_LABEL[kind];

  return (
    <div className="relative flex min-h-[420px] flex-col gap-3">
      <GlassPanel className="flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[220px] flex-1">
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
            placeholder={`Search ${label.many.toLowerCase()} by name, licence, plate, phone`}
            className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-2 pl-8 pr-2 text-xs"
            data-testid="registry-search"
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-[var(--hos-ink-2)]">
          <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} />
          Verified only
        </label>
        <span className="text-[11px] tabular-nums text-[var(--hos-ink-3)]">{total} in registry</span>
        <Button size="sm" onClick={() => setAdding(true)} data-testid="registry-add-open">
          <Plus className="size-4" aria-hidden />
          Add {label.one.toLowerCase()}
        </Button>
      </GlassPanel>

      {error ? (
        <GlassPanel className="flex items-center justify-between gap-2 p-3 text-xs text-[var(--hos-ruby)]">
          {error}
          <Button size="sm" variant="secondary" onClick={() => setReloadTick((n) => n + 1)}>
            Retry
          </Button>
        </GlassPanel>
      ) : null}

      {loading && rows.length === 0 ? (
        <div className="grid gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-[var(--hos-canvas-2)]" />
          ))}
        </div>
      ) : rows.length === 0 && !error ? (
        <EmptyState
          title={`No ${label.many.toLowerCase()} found`}
          description={debounced ? "Try another spelling, licence or phone — or add them to the registry." : "Add the first one for every Innora hotel."}
          action={
            <Button size="sm" onClick={() => setAdding(true)}>
              Add {label.one.toLowerCase()}
            </Button>
          }
        />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="registry-list">
          {rows.map((p) => {
            const atHotel = Boolean(p.hotelRowId);
            const mine = p.submittedByPropertyId === propertyId;
            const open = expanded === p.id;
            return (
              <li key={p.id} className="hos-cell rounded-2xl p-3" data-testid="registry-row">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 border-0 bg-transparent p-0 text-left"
                    onClick={() => setExpanded(open ? null : p.id)}
                    aria-expanded={open}
                  >
                    <RegistryAvatar name={p.displayName} fileId={p.photoFileId} token={token} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="truncate text-sm text-[var(--hos-ink)]">{p.displayName}</strong>
                        <RegistryBadge badge={p.badge} />
                        {mine && p.status !== "verified" ? <Badge tone="teal">Added by this hotel</Badge> : null}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--hos-ink-2)]">{keyLine(p) || "—"}</div>
                      <div className="truncate text-[11px] text-[var(--hos-ink-3)]">
                        {[p.contactPerson, p.phone, p.email].filter(Boolean).join(" · ") || "No contact on file"}
                      </div>
                    </div>
                  </button>
                  {kind === "driver" ? null : atHotel ? (
                    <Badge tone="success">
                      <Check className="size-3.5" aria-hidden />
                      At this hotel
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={adoptingId === p.id || !p.bookable}
                      onClick={() => void adopt(p)}
                      data-testid="registry-adopt"
                    >
                      {adoptingId === p.id ? "Adding…" : "Use at this hotel"}
                    </Button>
                  )}
                </div>
                {open ? (
                  <>
                    {p.bio ? <p className="m-0 mt-2 text-xs text-[var(--hos-ink-2)]">{p.bio}</p> : null}
                    <ProfileDocuments
                      profile={p}
                      canUpload={atHotel || mine}
                      onUploaded={() => setReloadTick((n) => n + 1)}
                    />
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {rows.length > 0 && rows.length < total ? (
        <Button size="sm" variant="secondary" className="w-fit self-center" disabled={loading} onClick={loadMore}>
          {loading ? "Loading…" : `Load more (${total - rows.length} left)`}
        </Button>
      ) : null}

      {adding ? (
        <AddPanel
          kind={kind}
          onClose={() => setAdding(false)}
          onDone={(profile) => {
            setAdding(false);
            setQ(profile.displayName);
            setDebounced(profile.displayName);
            setExpanded(profile.id);
            setReloadTick((n) => n + 1);
            void hydratePartnersRemote();
          }}
        />
      ) : null}
    </div>
  );
}
