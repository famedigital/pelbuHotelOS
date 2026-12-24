import { motion, useReducedMotion } from "motion/react";
import { useRef, useState, useTransition } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  FieldInput,
  FieldSelect,
  GlassPanel,
  InsetList,
  KpiCard,
  ModuleFrame,
  StatusLegend,
  MorphTabs,
} from "@hos-v2/ui";
import {
  missingPrintProfileFields,
  useSettingsStore,
  type Dzongkhag,
} from "../lib/settings-store";
import {
  addRoomRemote,
  addRoomTypeRemote,
  savePropertySettings,
  updateRoomRemote,
  updateRoomTypeRemote,
} from "../lib/property-profile-remote";
import {
  canonicalHotelInitial,
  hotelInitialFromName,
  peekNextFolioNo,
  peekNextInvoiceNo,
  peekNextPsbnNo,
  resolveHotelInitial,
} from "../lib/doc-numbers";
import { rewriteDeskDocInitials } from "../lib/hotel-identity";
import { loadDeptSop, saveDeptSop, type DeptSop } from "../lib/dept-sop";
import { deskCan } from "../lib/desk-auth";
import { RoomPhotosPanel } from "./RoomPhotosPanel";
import { StaffPinPanel } from "./StaffPinPanel";
import {
  removePropertyBankQr,
  removePropertyLogo,
  resolveLogoSrc,
  uploadPropertyBankQr,
  uploadPropertyLogo,
} from "../lib/rate-share-remote";
import { resolveHotelLogoSrc } from "../lib/hotel-letterhead";
import { readDeskProperty } from "../lib/desk-session";
type Tab = "property" | "rooms" | "fiscal" | "payments" | "pins" | "sop";

const DZONGKHAGS: Dzongkhag[] = [
  "Paro",
  "Thimphu",
  "Punakha",
  "Bumthang",
  "Wangdue",
  "Haa",
  "Trashigang",
];

function logoInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length >= 2 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "H").slice(0, 2)).toUpperCase();
}

/** One category in Settings; Edit changes code, name and max occupancy by id. */
function CategoryEditRow({
  category,
  canEdit,
}: {
  category: { id: string; code: string; name: string; maxOcc: number };
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState(category.code);
  const [name, setName] = useState(category.name);
  const [maxOcc, setMaxOcc] = useState(String(category.maxOcc));
  const [pending, startTransition] = useTransition();

  const open = () => {
    setCode(category.code);
    setName(category.name);
    setMaxOcc(String(category.maxOcc));
    setEditing(true);
  };
  const occ = Number(maxOcc);
  const dirty =
    code.trim() !== category.code || name.trim() !== category.name || occ !== category.maxOcc;
  const save = () => {
    if (!dirty || pending) {
      setEditing(false);
      return;
    }
    startTransition(async () => {
      const res = await updateRoomTypeRemote({
        roomTypeId: category.id,
        code,
        name,
        baseOccupancy: occ,
      });
      if (!res.ok) {
        toast.error(`Category ${category.code} not changed`, { description: res.error });
        return;
      }
      toast.success(`Category ${name.trim()} saved`);
      setEditing(false);
    });
  };

  if (!editing) {
    return (
      <tr>
        <td className="font-mono text-[var(--hos-primary)]">{category.code}</td>
        <td className="font-semibold">{category.name}</td>
        <td className="tabular-nums">{category.maxOcc}</td>
        <td className="px-2 py-1 text-right">
          {canEdit ? (
            <button
              type="button"
              onClick={open}
              aria-label={`Edit category ${category.code}`}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-[var(--hos-ink-2)] hover:bg-[var(--hos-cell)] hover:text-[var(--hos-ink)]"
            >
              Edit
            </button>
          ) : null}
        </td>
      </tr>
    );
  }

  return (
    <tr className="bg-[var(--hos-canvas)]">
      <td className="px-2 py-1.5">
        <input
          autoFocus
          value={code}
          maxLength={32}
          disabled={pending}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          aria-label="Category code"
          className="w-20 rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 font-mono text-xs"
        />
      </td>
      <td className="px-2 py-1.5">
        <input
          value={name}
          maxLength={80}
          disabled={pending}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          aria-label="Category name"
          className="w-full rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs"
        />
      </td>
      <td className="px-2 py-1.5">
        <input
          value={maxOcc}
          inputMode="numeric"
          disabled={pending}
          onChange={(e) => setMaxOcc(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          aria-label="Max occupancy"
          className="w-12 rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs tabular-nums"
        />
      </td>
      <td className="px-2 py-1.5">
        <div className="flex justify-end gap-1">
          <Button size="sm" disabled={pending || !code.trim() || !name.trim() || !maxOcc} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      </td>
    </tr>
  );
}

/** One room in the numbering table; Edit renames it, moves floor, or changes category. */
function RoomNumberRow({
  room,
  floors,
  categories,
  canEdit,
}: {
  room: { id: string; number: string; floorId: string; categoryId: string };
  floors: { id: string; label: string }[];
  categories: { id: string; code: string }[];
  canEdit: boolean;
}) {
  const floorLabel = floors.find((f) => f.id === room.floorId)?.label ?? "";
  const categoryCode = categories.find((c) => c.id === room.categoryId)?.code ?? "";
  const [editing, setEditing] = useState(false);
  const [number, setNumber] = useState(room.number);
  const [floor, setFloor] = useState(floorLabel);
  const [categoryId, setCategoryId] = useState(room.categoryId);
  const [pending, startTransition] = useTransition();

  const open = () => {
    setNumber(room.number);
    setFloor(floorLabel);
    setCategoryId(room.categoryId);
    setEditing(true);
  };
  const dirty = number.trim() !== room.number || floor !== floorLabel || categoryId !== room.categoryId;
  const save = () => {
    if (!dirty || pending) {
      setEditing(false);
      return;
    }
    startTransition(async () => {
      const res = await updateRoomRemote({
        roomId: room.id,
        number,
        floorLabel: floor,
        roomTypeId: categoryId,
      });
      if (!res.ok) {
        toast.error(`Room ${room.number} not changed`, { description: res.error });
        return;
      }
      const nextCode = categories.find((c) => c.id === categoryId)?.code ?? categoryCode;
      toast.success(
        categoryId !== room.categoryId
          ? `Room ${number.trim()} is now ${nextCode}`
          : number.trim() === room.number
            ? `Room ${room.number} moved to ${floor}`
            : `Room ${room.number} is now ${number.trim()}`,
        { description: "Bookings and folios stay linked to this room" },
      );
      setEditing(false);
    });
  };

  if (!editing) {
    return (
      <tr>
        <td className="px-2 py-2 font-mono font-bold">{room.number}</td>
        <td className="px-2 py-2">{floorLabel}</td>
        <td className="px-2 py-2">{categoryCode}</td>
        <td className="px-2 py-1 text-right">
          {canEdit ? (
            <button
              type="button"
              onClick={open}
              aria-label={`Edit room ${room.number}`}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-[var(--hos-ink-2)] hover:bg-[var(--hos-cell)] hover:text-[var(--hos-ink)]"
            >
              Edit
            </button>
          ) : null}
        </td>
      </tr>
    );
  }

  return (
    <tr className="bg-[var(--hos-canvas)]">
      <td className="px-2 py-1.5">
        <input
          autoFocus
          value={number}
          maxLength={20}
          disabled={pending}
          onChange={(e) => setNumber(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          aria-label="Room number"
          className="w-24 rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 font-mono text-xs font-bold"
        />
      </td>
      <td className="px-2 py-1.5">
        <select
          value={floor}
          disabled={pending}
          onChange={(e) => setFloor(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
          }}
          aria-label="Floor"
          className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs"
        >
          {floors.map((f) => (
            <option key={f.id} value={f.label}>
              {f.label}
            </option>
          ))}
        </select>
      </td>
      <td className="px-2 py-1.5">
        <select
          value={categoryId}
          disabled={pending}
          onChange={(e) => setCategoryId(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
          }}
          aria-label="Room category"
          className="rounded-md border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs"
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code}
            </option>
          ))}
        </select>
      </td>
      <td className="px-2 py-1.5">
        <div className="flex justify-end gap-1">
          <Button size="sm" disabled={pending || !number.trim() || !categoryId} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      </td>
    </tr>
  );
}

/** Logo on bills, rate sheets and shared-link previews. Upload saves immediately; a pasted https link saves with the profile. */
function BankQrField({
  bankQrUrl,
  onChange,
}: {
  bankQrUrl: string;
  onChange: (bankQrUrl: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const src = resolveLogoSrc(bankQrUrl);

  const pick = (file: File | undefined) => {
    if (!file) return;
    startTransition(async () => {
      const res = await uploadPropertyBankQr(file);
      if (fileRef.current) fileRef.current.value = "";
      if (!res.ok) {
        toast.error("Bank QR not uploaded", { description: res.error });
        return;
      }
      onChange(res.bankQrUrl);
      toast.success("Bank QR saved", { description: "Prints on invoices next to the account number" });
    });
  };

  const remove = () => {
    startTransition(async () => {
      const res = await removePropertyBankQr();
      if (!res.ok) {
        toast.error("Bank QR not removed", { description: res.error });
        return;
      }
      onChange("");
      toast.success("Bank QR removed");
    });
  };

  return (
    <div className="grid gap-2">
      <span className="text-xs font-medium">Bank QR</span>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
        {src ? (
          <img src={src} alt="Bank QR" className="size-16 shrink-0 rounded-lg border border-[var(--hos-line)] bg-white object-contain p-1" />
        ) : (
          <span className="inline-flex size-16 items-center justify-center rounded-lg border border-dashed border-[var(--hos-line)] text-[10px] text-[var(--hos-ink-3)]">
            No QR
          </span>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0])}
        />
        <Button size="sm" disabled={pending} onClick={() => fileRef.current?.click()}>
          {pending ? "Saving…" : src ? "Replace QR" : "Upload QR"}
        </Button>
        {bankQrUrl.startsWith("/v1/brand/bank-qr/") ? (
          <Button size="sm" variant="secondary" disabled={pending} onClick={remove}>
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function PropertyLogoField({
  hotelName,
  logoUrl,
  onChange,
}: {
  hotelName: string;
  logoUrl: string;
  onChange: (logoUrl: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [showLink, setShowLink] = useState(() => /^https?:\/\//i.test(logoUrl));
  const [broken, setBroken] = useState(false);
  const desk = readDeskProperty();
  const src = resolveHotelLogoSrc({
    logoUrl,
    slug: desk?.slug,
    name: hotelName || desk?.name,
  });
  const stationeryFallback = !logoUrl.trim() && Boolean(src);

  const pick = (file: File | undefined) => {
    if (!file) return;
    startTransition(async () => {
      const res = await uploadPropertyLogo(file);
      if (fileRef.current) fileRef.current.value = "";
      if (!res.ok) {
        toast.error("Logo not uploaded", { description: res.error });
        return;
      }
      setBroken(false);
      onChange(res.logoUrl);
      toast.success("Logo saved", { description: "Shows on bills, rate sheets and shared links" });
    });
  };

  const remove = () => {
    startTransition(async () => {
      const res = await removePropertyLogo();
      if (!res.ok) {
        toast.error("Logo not removed", { description: res.error });
        return;
      }
      onChange("");
      toast.success("Logo removed");
    });
  };

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <span className="text-[11px] font-medium text-[var(--hos-ink-3)]">Hotel logo</span>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
        {src && !broken ? (
          <img
            src={src}
            alt={`${hotelName} logo`}
            onError={() => setBroken(true)}
            className="size-16 shrink-0 rounded-xl border border-[var(--hos-line)] bg-white object-contain p-1"
          />
        ) : (
          <span
            aria-hidden
            className="inline-flex size-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-[var(--hos-line)] bg-[#0f3d2e] text-lg font-extrabold tracking-wide text-[#e8b86d]"
          >
            {logoInitials(hotelName)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[12px] text-[var(--hos-ink)]">
            {src && !broken
              ? stationeryFallback
                ? "Stationery logo on bills, rate sheets and WhatsApp previews"
                : "Logo on bills, rate sheets and WhatsApp previews"
              : "No logo yet — initials are shown instead"}
          </p>
          <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">PNG, JPEG or WebP · square works best · under 1 MB</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => pick(e.target.files?.[0])}
          />
          <Button size="sm" disabled={pending} onClick={() => fileRef.current?.click()}>
            {pending ? "Saving…" : logoUrl.trim() ? "Replace" : "Upload logo"}
          </Button>
          {logoUrl.startsWith("/v1/brand/logo/") ? (
            <Button size="sm" variant="secondary" disabled={pending} onClick={remove}>
              Remove
            </Button>
          ) : null}
        </div>
      </div>
      {showLink ? (
        <FieldInput
          label="Or logo image link (https://…) — saves with the profile"
          value={logoUrl.startsWith("/v1/") ? "" : logoUrl}
          onChange={(e) => {
            setBroken(false);
            onChange(e.target.value);
          }}
        />
      ) : (
        <button
          type="button"
          className="w-fit text-[11px] text-[var(--hos-ink-3)] underline underline-offset-2"
          onClick={() => setShowLink(true)}
        >
          Use an image link instead
        </button>
      )}
    </div>
  );
}

export function SettingsPage() {
  const reduce = useReducedMotion();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const t = searchParams.get("tab");
    return t === "rooms" || t === "fiscal" || t === "payments" || t === "pins" || t === "sop"
      ? t
      : "property";
  });
  const s = useSettingsStore();
  const [floorLabel, setFloorLabel] = useState("");
  const [catCode, setCatCode] = useState("");
  const [catName, setCatName] = useState("");
  const [catOcc, setCatOcc] = useState("2");
  const [roomNo, setRoomNo] = useState("");
  const [floorId, setFloorId] = useState(s.floors[0]?.id ?? "");
  const [catId, setCatId] = useState(s.categories[0]?.id ?? "");
  const [sop, setSop] = useState<DeptSop>(() => loadDeptSop());
  const [saving, setSaving] = useState(false);
  const [busyRooms, setBusyRooms] = useState(false);
  const missingPrint = missingPrintProfileFields();

  const saveAll = async (okMessage: string) => {
    if (saving) return;
    setSaving(true);
    const res = await savePropertySettings();
    setSaving(false);
    if (!res.ok) {
      toast.error("Not saved", { description: res.error });
      return;
    }
    toast.success(okMessage);
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "property", label: "Property" },
    { id: "rooms", label: "Rooms & Photos" },
    { id: "fiscal", label: "DRC Fiscal" },
    { id: "payments", label: "Payments & RMA" },
    { id: "pins", label: "Staff PIN" },
    { id: "sop", label: "Dept SOP" },
  ];

  return (
    <ModuleFrame
      title="Settings"
      description="Licensing · rooms · DRC tax · payments · staff PIN · department SOP"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <StatusLegend
            dense
            className="hidden md:flex"
            items={[
              { id: "prop", label: "Property", swatch: "var(--hos-primary)" },
              { id: "fiscal", label: "Fiscal", swatch: "var(--hos-brass)" },
              { id: "pay", label: "Payments", swatch: "var(--hos-emerald)" },
            ]}
          />
          <Badge tone="default" className="border border-[var(--hos-primary)]">
            Property Blueprint
          </Badge>
        </div>
      }
    >
    <div className="flex flex-col gap-4">

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Property" value={s.hotelName.split(" ")[0] ?? "—"} delta={s.dzongkhag} />
        <KpiCard label="Rooms" value={s.rooms.length} delta={`${s.floors.length} floors`} />
        <KpiCard label="SC / GST" value={`${s.scEnabled ? s.scRate * 100 : 0}% / ${s.bstEnabled ? s.bstRate * 100 : 0}%`} />
        <KpiCard label="DOT stars" value={s.dotStars} delta="Category" />
      </div>

      <MorphTabs
        glowId="activeTabGlow"
        value={tab}
        onChange={setTab}
        items={tabs}
        size="md"
        className="w-fit"
      />

      {tab === "property" ? (
        <GlassPanel className="grid max-w-3xl gap-3 p-4 sm:grid-cols-2">
          <FieldInput
            className="sm:col-span-2"
            label="Hotel name"
            value={s.hotelName}
            onChange={(e) => s.updateProfile({ hotelName: e.target.value })}
          />
          <div className="sm:col-span-2">
            <button
              type="button"
              className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-slate-200 hover:bg-white/5"
              onClick={() => s.openHotelOnboarding()}
            >
              Open setup wizard (new property only)
            </button>
            <p className="mt-1 text-xs text-slate-500">
              Does not auto-open for existing hotels. Use only when commissioning a brand-new property.
            </p>
          </div>
          <FieldSelect
            label="Dzongkhag"
            value={s.dzongkhag}
            onChange={(e) => s.updateProfile({ dzongkhag: e.target.value as Dzongkhag })}
          >
            {DZONGKHAGS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </FieldSelect>
          <FieldInput
            label="DOT star category"
            type="number"
            min={1}
            max={5}
            value={s.dotStars}
            onChange={(e) => s.updateProfile({ dotStars: Number(e.target.value) || 1 })}
          />
          <FieldInput
            label="Tax Payer Number (TPN)"
            value={s.tpn}
            onChange={(e) => s.updateProfile({ tpn: e.target.value })}
            inputClassName="font-mono"
          />
          <FieldInput
            label="GST TPN"
            value={s.gstTpn}
            onChange={(e) => s.updateProfile({ gstTpn: e.target.value })}
            inputClassName="font-mono"
          />
          <FieldInput
            label="Trade license #"
            value={s.tradeLicense}
            onChange={(e) => s.updateProfile({ tradeLicense: e.target.value })}
            inputClassName="font-mono"
          />
          <FieldInput
            label="Check-in time"
            type="time"
            value={s.checkInTime}
            onChange={(e) => s.updateProfile({ checkInTime: e.target.value })}
          />
          <FieldInput
            label="Check-out time"
            type="time"
            value={s.checkOutTime}
            onChange={(e) => s.updateProfile({ checkOutTime: e.target.value })}
          />
          <FieldInput
            className="sm:col-span-2"
            label="Address (prints on bills)"
            value={s.address}
            onChange={(e) => s.updateProfile({ address: e.target.value })}
          />
          <FieldInput
            label="Phone"
            value={s.phone}
            onChange={(e) => s.updateProfile({ phone: e.target.value })}
          />
          <FieldInput
            label="Email"
            type="email"
            value={s.email}
            onChange={(e) => s.updateProfile({ email: e.target.value })}
          />
          <PropertyLogoField
            hotelName={s.hotelName}
            logoUrl={s.logoUrl}
            onChange={(logoUrl) => s.updateProfile({ logoUrl })}
          />
          <FieldInput
            className="sm:col-span-2"
            label="Invoice footer note"
            value={s.invoiceFooter}
            onChange={(e) => s.updateProfile({ invoiceFooter: e.target.value })}
          />
          {missingPrint.length > 0 ? (
            <p className="m-0 text-xs text-[var(--hos-brass-ink,#b45309)] sm:col-span-2">
              Bills and Print Studio need: {missingPrint.join(", ")}.
            </p>
          ) : null}
          <motion.div className="sm:col-span-2" whileTap={reduce ? undefined : { scale: 0.97 }}>
            <Button disabled={saving} onClick={() => void saveAll("Property profile saved")}>
              {saving ? "Saving…" : "Save property profile"}
            </Button>
          </motion.div>
        </GlassPanel>
      ) : null}

      {tab === "rooms" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <GlassPanel className="flex flex-col gap-3 p-4">
            <strong className="text-sm">Floor builder</strong>
            <InsetList>
              {s.floors.map((f) => (
                <div key={f.id} className="hos-cell-row text-xs font-semibold">
                  {f.label}
                </div>
              ))}
            </InsetList>
            <div className="flex gap-2">
              <input value={floorLabel} onChange={(e) => setFloorLabel(e.target.value)} placeholder="Floor label (e.g. 4)" className="flex-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" />
              <Button
                size="sm"
                disabled={!floorLabel.trim()}
                onClick={() => {
                  const label = floorLabel.trim();
                  s.addFloor(label);
                  setFloorId(`fl:${label}`);
                  toast.success(`Floor ${label} ready — add its rooms on the right`);
                }}
              >
                Add
              </Button>
            </div>
            <strong className="mt-2 text-sm">Categories</strong>
            <div className="hos-table-shell hos-scrollbar-slim">
              <table className="hos-data text-xs">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Name</th>
                    <th>Max occ</th>
                    <th className="w-0" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {s.categories.map((c) => (
                    <CategoryEditRow key={c.id} category={c} canEdit={deskCan("settings", "write")} />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input value={catCode} onChange={(e) => setCatCode(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" placeholder="Code" />
              <input value={catName} onChange={(e) => setCatName(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" placeholder="Name" />
              <input
                value={catOcc}
                inputMode="numeric"
                onChange={(e) => setCatOcc(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
                className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs tabular-nums"
                placeholder="Max occ"
                aria-label="Max occupancy"
              />
              <Button
                size="sm"
                disabled={busyRooms || !catCode.trim() || !catName.trim() || !catOcc}
                onClick={() => {
                  setBusyRooms(true);
                  const occ = Math.max(1, Math.min(20, Number(catOcc) || 2));
                  void addRoomTypeRemote({ code: catCode, name: catName, baseOccupancy: occ }).then((res) => {
                    setBusyRooms(false);
                    if (!res.ok) {
                      toast.error("Category not saved", { description: res.error });
                      return;
                    }
                    toast.success(`Category ${catName.trim()} saved`);
                    setCatCode("");
                    setCatName("");
                    setCatOcc("2");
                  });
                }}
              >
                Add cat
              </Button>
            </div>
          </GlassPanel>

          <GlassPanel className="flex flex-col gap-3 p-4">
            <strong className="text-sm">Room numbering table</strong>
            <div className="hos-table-shell hos-scrollbar-slim">
              <table className="hos-data text-xs">
                <thead>
                  <tr>
                    <th>Room</th>
                    <th>Floor</th>
                    <th>Category</th>
                    <th className="w-0" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hos-line)]">
                  {s.rooms.map((r) => (
                    <RoomNumberRow
                      key={r.id}
                      room={r}
                      floors={s.floors}
                      categories={s.categories}
                      canEdit={deskCan("settings", "write")}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input value={roomNo} onChange={(e) => setRoomNo(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs" placeholder="Room #" />
              <select value={floorId} onChange={(e) => setFloorId(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs">
                {s.floors.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
              <select value={catId} onChange={(e) => setCatId(e.target.value)} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs">
                {s.categories.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
              </select>
              <Button
                size="sm"
                disabled={busyRooms || !roomNo.trim() || !(catId || s.categories[0]?.id)}
                onClick={() => {
                  const floorLabel = s.floors.find((f) => f.id === (floorId || s.floors[0]?.id))?.label ?? "";
                  setBusyRooms(true);
                  void addRoomRemote({
                    number: roomNo,
                    floorLabel,
                    roomTypeId: catId || s.categories[0]?.id || "",
                  }).then((res) => {
                    setBusyRooms(false);
                    if (!res.ok) {
                      toast.error("Room not saved", { description: res.error });
                      return;
                    }
                    toast.success(`Room ${roomNo.trim()} saved`);
                    setRoomNo("");
                  });
                }}
              >
                Add room
              </Button>
            </div>
          </GlassPanel>
          <div className="lg:col-span-2">
            <RoomPhotosPanel canEdit={deskCan("settings", "write")} />
          </div>
        </div>
      ) : null}

      {tab === "fiscal" ? (
        <GlassPanel className="grid max-w-2xl gap-3 p-4">
          <label className="flex items-center justify-between text-xs font-medium">
            10% Service Charge enabled
            <input type="checkbox" checked={s.scEnabled} onChange={(e) => s.updateFiscal({ scEnabled: e.target.checked })} />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            SC rate
            <input type="number" step="0.01" value={s.scRate} onChange={(e) => s.updateFiscal({ scRate: Number(e.target.value) || 0 })} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm" />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Staff tip pool share of SC (%)
            <input type="number" value={s.tipPoolSharePct} onChange={(e) => s.updateFiscal({ tipPoolSharePct: Number(e.target.value) || 0 })} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm" />
          </label>
          <label className="flex items-center justify-between text-xs font-medium">
            GST (5%) enabled
            <input type="checkbox" checked={s.bstEnabled} onChange={(e) => s.updateFiscal({ bstEnabled: e.target.checked })} />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Hotel initial (2–4 letters)
            <input
              value={s.hotelInitial}
              maxLength={4}
              onChange={(e) => {
                const hotelInitial = e.target.value
                  .replace(/[^A-Za-z]/g, "")
                  .toUpperCase()
                  .slice(0, 4);
                const prev = resolveHotelInitial();
                const initial =
                  hotelInitial.length >= 2
                    ? hotelInitial
                    : canonicalHotelInitial(s.hotelName);
                s.updateFiscal({
                  hotelInitial,
                  psbnPrefix: `${initial}PSBN`,
                  invPrefix: `${initial}INV`,
                });
                if (hotelInitial.length >= 2 && hotelInitial !== prev) {
                  void rewriteDeskDocInitials(prev, hotelInitial).then((n) => {
                    if (n > 0) {
                      toast.message(`Rewrote ${n} doc no(s) ${prev} → ${hotelInitial}`);
                    }
                  });
                }
              }}
              placeholder={canonicalHotelInitial(s.hotelName)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 font-mono text-sm uppercase tracking-widest"
            />
            <span className="font-normal text-[var(--hos-ink-3)]">
              Empty or short → derive from hotel name ({canonicalHotelInitial(s.hotelName)}).
              Numbers: {resolveHotelInitial()}FN##### · {resolveHotelInitial()}INV##### ·{" "}
              {resolveHotelInitial()}PSBN#####
            </span>
          </label>
          <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2.5 font-mono text-[11px] text-[var(--hos-ink-2)]">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--hos-ink-3)]">
              Next gapless numbers
            </p>
            <p className="m-0 mt-1">{peekNextFolioNo()}</p>
            <p className="m-0">{peekNextInvoiceNo()}</p>
            <p className="m-0">{peekNextPsbnNo()}</p>
          </div>
          <Button
            disabled={saving}
            onClick={() =>
              void saveAll(
                `DRC fiscal saved · SC ${s.scEnabled ? s.scRate * 100 : 0}% · GST ${s.bstEnabled ? s.bstRate * 100 : 0}%`,
              )
            }
          >
            {saving ? "Saving…" : "Save fiscal config"}
          </Button>
        </GlassPanel>
      ) : null}

      {tab === "payments" ? (
        <GlassPanel className="grid max-w-2xl gap-3 p-4">
          <p className="m-0 text-xs text-[var(--hos-ink-3)]">
            Printed on invoices, group bills and agent statements as &quot;Pay to&quot;.
          </p>
          <label className="grid gap-1 text-xs font-medium">
            Bank name
            <input value={s.bankName} placeholder="e.g. Bank of Bhutan" onChange={(e) => s.updatePayments({ bankName: e.target.value })} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm" />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Bank account number
            <input value={s.bnbAccountNo} onChange={(e) => s.updatePayments({ bnbAccountNo: e.target.value })} className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 font-mono text-sm" />
          </label>
          <BankQrField bankQrUrl={s.bankQrUrl} onChange={(bankQrUrl) => s.updatePayments({ bankQrUrl })} />
          <label className="grid gap-1 text-xs font-medium">
            mBoB / RMA account or merchant ID
            <input
              value={s.mbobMerchantId}
              onChange={(e) => s.updatePayments({ mbobMerchantId: e.target.value, mbobAccount: e.target.value })}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 font-mono text-sm"
            />
          </label>
          <Button disabled={saving} onClick={() => void saveAll("Payment details saved")}>
            {saving ? "Saving…" : "Save payments"}
          </Button>
        </GlassPanel>
      ) : null}

      {tab === "pins" ? <StaffPinPanel /> : null}

      {tab === "sop" ? (
        <GlassPanel className="grid max-w-3xl gap-4 p-4">
          <p className="m-0 text-[12px] text-[var(--hos-ink-2)]">
            Flexible department clocks seeded from standard guidelines — edit times per property;
            handover checklists drive End of shift print/file.
          </p>
          <FieldInput
            label="Handover buffer (minutes)"
            type="number"
            min={0}
            max={180}
            value={sop.bufferMinutes}
            onChange={(e) =>
              setSop((prev) => ({
                ...prev,
                bufferMinutes: Number(e.target.value) || 0,
              }))
            }
          />
          <strong className="text-sm text-[var(--hos-ink)]">FO shifts</strong>
          {sop.foShifts.map((shift, idx) => (
            <div key={shift.id} className="grid gap-2 sm:grid-cols-3">
              <FieldInput
                label={`${shift.label} start`}
                type="time"
                value={shift.start}
                onChange={(e) => {
                  const foShifts = sop.foShifts.map((s, i) =>
                    i === idx ? { ...s, start: e.target.value } : s,
                  );
                  setSop((prev) => ({ ...prev, foShifts }));
                }}
              />
              <FieldInput
                label={`${shift.label} end`}
                type="time"
                value={shift.end}
                onChange={(e) => {
                  const foShifts = sop.foShifts.map((s, i) =>
                    i === idx ? { ...s, end: e.target.value } : s,
                  );
                  setSop((prev) => ({ ...prev, foShifts }));
                }}
              />
              <div className="flex items-end text-[11px] text-[var(--hos-ink-3)]">
                {shift.id}
              </div>
            </div>
          ))}
          <strong className="text-sm text-[var(--hos-ink)]">Reservations hours</strong>
          <div className="grid gap-2 sm:grid-cols-2">
            <FieldInput
              label="Open"
              type="time"
              value={sop.reservationsHours.start}
              onChange={(e) =>
                setSop((prev) => ({
                  ...prev,
                  reservationsHours: {
                    ...prev.reservationsHours,
                    start: e.target.value,
                  },
                }))
              }
            />
            <FieldInput
              label="Close"
              type="time"
              value={sop.reservationsHours.end}
              onChange={(e) =>
                setSop((prev) => ({
                  ...prev,
                  reservationsHours: {
                    ...prev.reservationsHours,
                    end: e.target.value,
                  },
                }))
              }
            />
          </div>
          <strong className="text-sm text-[var(--hos-ink)]">Kitchen windows</strong>
          {sop.kitchenWindows.map((w, idx) => (
            <div key={w.id} className="grid gap-2 sm:grid-cols-2">
              <FieldInput
                label={`${w.label} start`}
                type="time"
                value={w.start}
                onChange={(e) => {
                  const kitchenWindows = sop.kitchenWindows.map((row, i) =>
                    i === idx ? { ...row, start: e.target.value } : row,
                  );
                  setSop((prev) => ({ ...prev, kitchenWindows }));
                }}
              />
              <FieldInput
                label={`${w.label} end`}
                type="time"
                value={w.end}
                onChange={(e) => {
                  const kitchenWindows = sop.kitchenWindows.map((row, i) =>
                    i === idx ? { ...row, end: e.target.value } : row,
                  );
                  setSop((prev) => ({ ...prev, kitchenWindows }));
                }}
              />
            </div>
          ))}
          <Button
            onClick={() => {
              try {
                const next = saveDeptSop(sop);
                setSop(next);
                toast.success("Department SOP saved", {
                  description: `Buffer ${next.bufferMinutes}m · ${next.foShifts.length} FO shifts`,
                });
              } catch (err) {
                console.error("[settings] sop save", err);
                toast.error(
                  err instanceof Error ? err.message : "Invalid SOP times",
                );
              }
            }}
          >
            Save department SOP
          </Button>
        </GlassPanel>
      ) : null}
    </div>
    </ModuleFrame>
  );
}
