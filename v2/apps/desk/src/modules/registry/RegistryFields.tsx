import {
  AGENT_MARKETS,
  VEHICLE_TYPES,
  type AgentMarket,
  type RegistryKind,
  type VehicleType,
} from "@hos-v2/domain";
import type { RegistryProfile, RegistrySubmitInput } from "../../lib/registry-remote";

/** Raw text while typing; converted once on submit. */
export type RegistryDraft = {
  displayName: string;
  legalName: string;
  licenseNo: string;
  licenseExpiry: string;
  plate: string;
  vehicleType: VehicleType | "";
  seats: string;
  model: string;
  rstaExpiry: string;
  insuranceExpiry: string;
  linkedDriverId: string;
  phone: string;
  email: string;
  website: string;
  address: string;
  contactPerson: string;
  market: AgentMarket | "";
  dzongkhag: string;
  languages: string;
  gender: string;
  bio: string;
  internalNotes: string;
};

export function emptyDraft(): RegistryDraft {
  return {
    displayName: "",
    legalName: "",
    licenseNo: "",
    licenseExpiry: "",
    plate: "",
    vehicleType: "",
    seats: "",
    model: "",
    rstaExpiry: "",
    insuranceExpiry: "",
    linkedDriverId: "",
    phone: "",
    email: "",
    website: "",
    address: "",
    contactPerson: "",
    market: "",
    dzongkhag: "",
    languages: "",
    gender: "",
    bio: "",
    internalNotes: "",
  };
}

export function draftFromProfile(p: RegistryProfile): RegistryDraft {
  return {
    displayName: p.displayName,
    legalName: p.legalName ?? "",
    licenseNo: p.licenseNo ?? "",
    licenseExpiry: p.licenseExpiry?.slice(0, 10) ?? "",
    plate: p.plate ?? "",
    vehicleType: p.vehicleType ?? "",
    seats: p.seats != null ? String(p.seats) : "",
    model: p.model ?? "",
    rstaExpiry: p.rstaExpiry?.slice(0, 10) ?? "",
    insuranceExpiry: p.insuranceExpiry?.slice(0, 10) ?? "",
    linkedDriverId: p.linkedDriverId ?? "",
    phone: p.phone ?? "",
    email: p.email ?? "",
    website: p.website ?? "",
    address: p.address ?? "",
    contactPerson: p.contactPerson ?? "",
    market: p.market ?? "",
    dzongkhag: p.dzongkhag ?? "",
    languages: p.languages.join(", "),
    gender: p.gender ?? "",
    bio: p.bio ?? "",
    internalNotes: p.internalNotes ?? "",
  };
}

const t = (v: string): string | null => (v.trim() ? v.trim() : null);

export function draftToInput(kind: RegistryKind, d: RegistryDraft): RegistrySubmitInput {
  const seats = d.seats.trim() ? Number.parseInt(d.seats, 10) : null;
  return {
    kind,
    displayName: d.displayName.trim(),
    legalName: kind === "agent" ? t(d.legalName) : null,
    licenseNo: kind === "vehicle" ? null : t(d.licenseNo),
    licenseExpiry: kind === "vehicle" ? null : t(d.licenseExpiry),
    plate: kind === "vehicle" ? t(d.plate) : null,
    vehicleType: kind === "vehicle" && d.vehicleType ? d.vehicleType : null,
    seats: kind === "vehicle" && seats != null && Number.isFinite(seats) ? seats : null,
    model: kind === "vehicle" ? t(d.model) : null,
    rstaExpiry: kind === "vehicle" ? t(d.rstaExpiry) : null,
    insuranceExpiry: kind === "vehicle" ? t(d.insuranceExpiry) : null,
    linkedDriverId: kind === "vehicle" ? t(d.linkedDriverId) : null,
    phone: t(d.phone),
    email: t(d.email),
    website: kind === "agent" ? t(d.website) : null,
    address: t(d.address),
    contactPerson: kind === "agent" || kind === "vehicle" ? t(d.contactPerson) : null,
    market: kind === "agent" && d.market ? d.market : null,
    dzongkhag: t(d.dzongkhag),
    languages:
      kind === "guide" || kind === "driver"
        ? d.languages
            .split(/[,·]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
    gender: kind === "guide" || kind === "driver" ? t(d.gender) : null,
    bio: t(d.bio),
  };
}

/** Kind-specific required-field check mirrored from domain validateRegistrySubmission. */
export function draftErrors(kind: RegistryKind, d: RegistryDraft): string[] {
  const errs: string[] = [];
  if (d.displayName.trim().length < 2) errs.push("Name is required");
  if (kind === "vehicle" && !d.plate.trim()) errs.push("Plate number is required");
  if ((kind === "guide" || kind === "driver") && !d.licenseNo.trim()) {
    errs.push(kind === "guide" ? "TCB guide licence number is required" : "Driving licence number is required");
  }
  if (d.seats.trim() && !/^\d{1,2}$/.test(d.seats.trim())) errs.push("Seats must be a whole number");
  if (d.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) errs.push("Email looks invalid");
  return errs;
}

const inputCls =
  "w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs text-[var(--hos-ink)]";

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`flex flex-col gap-1 text-[10px] font-semibold uppercase text-[var(--hos-ink-3)] ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      {children}
    </label>
  );
}

export function RegistryFields({
  kind,
  draft,
  onChange,
  showInternal,
  drivers,
}: {
  kind: RegistryKind;
  draft: RegistryDraft;
  onChange: (next: RegistryDraft) => void;
  showInternal?: boolean;
  drivers?: Array<{ id: string; displayName: string }>;
}) {
  const set = <K extends keyof RegistryDraft>(k: K, v: RegistryDraft[K]) => onChange({ ...draft, [k]: v });
  const nameLabel = kind === "agent" ? "Agency name" : kind === "vehicle" ? "Vehicle name (e.g. Prado BP-1-A1234)" : "Full name";

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label={nameLabel} wide>
        <input
          value={draft.displayName}
          onChange={(e) => set("displayName", e.target.value)}
          className={inputCls}
          data-testid="registry-field-name"
        />
      </Field>

      {kind === "agent" ? (
        <>
          <Field label="Legal / registered name">
            <input value={draft.legalName} onChange={(e) => set("legalName", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Market">
            <select value={draft.market} onChange={(e) => set("market", e.target.value as AgentMarket | "")} className={inputCls}>
              <option value="">—</option>
              {AGENT_MARKETS.map((m) => (
                <option key={m} value={m}>
                  {m === "bhutan" ? "Bhutan (TCB)" : m === "jaigaon" ? "Jaigaon" : "India"}
                </option>
              ))}
            </select>
          </Field>
          <Field label="TCB / trade licence no.">
            <input value={draft.licenseNo} onChange={(e) => set("licenseNo", e.target.value)} className={`${inputCls} font-mono`} />
          </Field>
          <Field label="Contact person">
            <input value={draft.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Website">
            <input value={draft.website} onChange={(e) => set("website", e.target.value)} className={inputCls} />
          </Field>
        </>
      ) : null}

      {kind === "guide" || kind === "driver" ? (
        <>
          <Field label={kind === "guide" ? "TCB guide licence no." : "Driving licence no."}>
            <input
              value={draft.licenseNo}
              onChange={(e) => set("licenseNo", e.target.value)}
              className={`${inputCls} font-mono`}
              data-testid="registry-field-license"
            />
          </Field>
          <Field label="Licence expiry">
            <input type="date" value={draft.licenseExpiry} onChange={(e) => set("licenseExpiry", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Languages (comma separated)">
            <input value={draft.languages} onChange={(e) => set("languages", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Gender">
            <select value={draft.gender} onChange={(e) => set("gender", e.target.value)} className={inputCls}>
              <option value="">—</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </Field>
        </>
      ) : null}

      {kind === "vehicle" ? (
        <>
          <Field label="Plate">
            <input
              value={draft.plate}
              onChange={(e) => set("plate", e.target.value.toUpperCase())}
              className={`${inputCls} font-mono`}
              data-testid="registry-field-plate"
            />
          </Field>
          <Field label="Type">
            <select value={draft.vehicleType} onChange={(e) => set("vehicleType", e.target.value as VehicleType | "")} className={inputCls}>
              <option value="">—</option>
              {VEHICLE_TYPES.map((v) => (
                <option key={v} value={v}>
                  {v === "suv" ? "SUV" : v === "hiace" ? "HiAce" : v.charAt(0).toUpperCase() + v.slice(1)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Seats">
            <input
              inputMode="numeric"
              value={draft.seats}
              onChange={(e) => set("seats", e.target.value.replace(/\D/g, "").slice(0, 2))}
              className={inputCls}
            />
          </Field>
          <Field label="Model">
            <input value={draft.model} onChange={(e) => set("model", e.target.value)} className={inputCls} />
          </Field>
          <Field label="RSTA expiry">
            <input type="date" value={draft.rstaExpiry} onChange={(e) => set("rstaExpiry", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Insurance expiry">
            <input type="date" value={draft.insuranceExpiry} onChange={(e) => set("insuranceExpiry", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Owner / operator">
            <input value={draft.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} className={inputCls} />
          </Field>
          {drivers ? (
            <Field label="Linked driver">
              <select value={draft.linkedDriverId} onChange={(e) => set("linkedDriverId", e.target.value)} className={inputCls}>
                <option value="">— none —</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.displayName}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </>
      ) : null}

      <Field label="Phone">
        <input
          inputMode="tel"
          value={draft.phone}
          onChange={(e) => set("phone", e.target.value)}
          className={inputCls}
          data-testid="registry-field-phone"
        />
      </Field>
      <Field label="Email">
        <input type="email" value={draft.email} onChange={(e) => set("email", e.target.value)} className={inputCls} />
      </Field>
      <Field label="Dzongkhag / city">
        <input value={draft.dzongkhag} onChange={(e) => set("dzongkhag", e.target.value)} className={inputCls} />
      </Field>
      <Field label="Address">
        <input value={draft.address} onChange={(e) => set("address", e.target.value)} className={inputCls} />
      </Field>
      <Field label="Short profile" wide>
        <textarea value={draft.bio} onChange={(e) => set("bio", e.target.value)} rows={2} className={inputCls} />
      </Field>
      {showInternal ? (
        <Field label="Innora internal notes (never shown to hotels)" wide>
          <textarea
            value={draft.internalNotes}
            onChange={(e) => set("internalNotes", e.target.value)}
            rows={2}
            className={inputCls}
          />
        </Field>
      ) : null}
    </div>
  );
}
