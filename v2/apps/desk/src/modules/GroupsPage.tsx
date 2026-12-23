import { useEffect, useMemo, useState, useTransition } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Check, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import {
  BHUTAN_TRAVEL_AGENTS_CATALOG,
  PERSONAL_CHECKOUT_GATE_BTN,
} from "@hos-v2/domain";
import {
  Badge,
  Button,
  GlassElevated,
  GlassPanel,
  KpiCard,
  ModuleFrame,
  StatusLegend,
  MorphTabsRoot,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@hos-v2/ui";
import {
  BILLING_MODE_LABEL,
  addDays,
  formatNu,
  folioBalance,
  listTourGroups,
  nightsBetween,
  stayBillingMode,
  useFrontOfficeStore,
  type FastBookRoomLine,
  type GroupMeta,
  type MealPlan,
  type Room,
  type Stay,
} from "../lib/front-office-store";
import {
  displayHotelDocNo,
  peekNextFolioNo,
  peekNextInvoiceNo,
} from "../lib/doc-numbers";
import { GroupInvoiceModal } from "./GroupInvoiceModal";
import { AgentSettlementSheet } from "./AgentSettlementSheet";
import { departurePackFromStays, openDeparturePackPrint } from "../lib/departure-pack-print";
import { useSettingsStore } from "../lib/settings-store";
import { groupMainName } from "../lib/group-display-name";

const MEALS: MealPlan[] = ["EP", "CP", "MAP", "AP"];

/** Inline rename — server ACK first, then the label changes (no optimistic rename). */
function GroupNameEditor({ groupId, name }: { groupId: string; name: string }) {
  const renameGroup = useFrontOfficeStore((s) => s.renameGroup);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!editing) setDraft(name);
  }, [name, editing]);

  const save = () => {
    const next = draft.trim();
    if (!next) {
      toast.error("Group name cannot be empty");
      return;
    }
    if (next === name) {
      setEditing(false);
      return;
    }
    startTransition(async () => {
      const res = await renameGroup(groupId, next);
      if (!res.ok) {
        toast.error("Rename failed", { description: res.error });
        return;
      }
      toast.success("Group renamed", { description: next });
      setEditing(false);
    });
  };

  if (!editing) {
    return (
      <div className="flex min-w-0 items-center gap-1.5">
        <h2 className="m-0 truncate text-[17px] font-medium text-[var(--hos-ink)]">{name}</h2>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-[var(--hos-ink-3)] hover:bg-[var(--hos-cell)] hover:text-[var(--hos-ink)]"
          aria-label="Rename group"
          title="Rename group"
          data-testid="group-rename"
        >
          <Pencil className="size-3.5" strokeWidth={2} />
        </button>
      </div>
    );
  }

  return (
    <form
      className="flex min-w-0 items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <input
        autoFocus
        value={draft}
        maxLength={160}
        disabled={pending}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setDraft(name);
            setEditing(false);
          }
        }}
        className="min-w-0 flex-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-1 text-[16px] font-medium text-[var(--hos-ink)] sm:w-80 sm:flex-none"
        aria-label="Group name"
        data-testid="group-rename-input"
      />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex size-8 items-center justify-center rounded-lg bg-[var(--hos-primary)] text-white disabled:opacity-60"
        aria-label="Save group name"
      >
        <Check className="size-4" strokeWidth={2.2} />
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setDraft(name);
          setEditing(false);
        }}
        className="inline-flex size-8 items-center justify-center rounded-lg text-[var(--hos-ink-3)] hover:bg-[var(--hos-cell)]"
        aria-label="Cancel rename"
      >
        <X className="size-4" strokeWidth={2.2} />
      </button>
    </form>
  );
}

function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function datesOverlap(aIn: string, aOut: string, bIn: string, bOut: string): boolean {
  return aIn < bOut && bIn < aOut;
}

function pickAvailableRoom(
  rooms: Room[],
  stays: Stay[],
  typeCode: string,
  checkIn: string,
  checkOut: string,
  claimedIds: Set<string>,
  ignoreStayId?: string,
): Room | null {
  const hkRank = (hk: Room["hkStatus"]) =>
    hk === "inspected" ? 0 : hk === "clean" ? 1 : hk === "dirty" ? 2 : 3;
  const free = rooms.filter((r) => {
    if (claimedIds.has(r.id)) return false;
    if (r.hkStatus === "ooo") return false;
    return !stays.some(
      (s) =>
        s.id !== ignoreStayId &&
        s.roomId === r.id &&
        !["cancelled", "no_show", "checked_out"].includes(s.status) &&
        datesOverlap(checkIn, checkOut, s.checkIn, s.checkOut),
    );
  });
  /* Same type only — a cross-type pick is an unbilled upgrade; leave it for the desk. */
  const exact = free
    .filter((r) => r.typeCode === typeCode)
    .sort((a, b) => hkRank(a.hkStatus) - hkRank(b.hkStatus) || a.number.localeCompare(b.number));
  return exact[0] ?? null;
}

function groupDocLabels(members: Stay[]): {
  folioLabel: string;
  invoiceLabel: string;
  invoiceIssued: boolean;
} {
  const folios = [
    ...new Set(
      members
        .map((m) => displayHotelDocNo(m.folioNo))
        .filter((n) => Boolean(n?.trim())),
    ),
  ];
  const invoices = [
    ...new Set(
      members
        .map((m) => displayHotelDocNo(m.taxInvoiceNo))
        .filter((n) => Boolean(n?.trim())),
    ),
  ];
  const folioLabel =
    folios.length === 0
      ? `${displayHotelDocNo(peekNextFolioNo())} · draft`
      : folios.length === 1
        ? folios[0]!
        : `${folios[0]} (+${folios.length - 1})`;
  if (invoices.length > 0) {
    return {
      folioLabel,
      invoiceLabel:
        invoices.length === 1
          ? invoices[0]!
          : `${invoices[0]} (+${invoices.length - 1})`,
      invoiceIssued: true,
    };
  }
  return {
    folioLabel,
    invoiceLabel: `${displayHotelDocNo(peekNextInvoiceNo())} · draft`,
    invoiceIssued: false,
  };
}

export function GroupsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const stays = useFrontOfficeStore((s) => s.stays);
  const groupMeta = useFrontOfficeStore((s) => s.groupMeta);
  const hotelName = useSettingsStore((s) => s.hotelName);
  const openStay = useFrontOfficeStore((s) => s.openStay);
  const checkInGroup = useFrontOfficeStore((s) => s.checkInGroup);
  const applyGroupMealPlan = useFrontOfficeStore((s) => s.applyGroupMealPlan);
  const upsertGroupMeta = useFrontOfficeStore((s) => s.upsertGroupMeta);
  const ensureFolioNo = useFrontOfficeStore((s) => s.ensureFolioNo);
  const createBooking = useFrontOfficeStore((s) => s.createBooking);
  const assignRoom = useFrontOfficeStore((s) => s.assignRoom);

  const groups = useMemo(
    () =>
      listTourGroups(stays, groupMeta).map((g) => ({ ...g, name: groupMainName(g) })),
    [stays, groupMeta],
  );

  const [selectedGroupId, setSelectedGroupId] = useState(
    () => searchParams.get("id") ?? groups[0]?.id ?? "grp-001",
  );
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"rooming" | "logistics" | "billing">(
    "rooming",
  );
  const [isNewGroupOpen, setIsNewGroupOpen] = useState(false);
  const [groupBillOpen, setGroupBillOpen] = useState(false);
  const [settlementOpen, setSettlementOpen] = useState(false);
  const [, startTransition] = useTransition();

  const [newGroupName, setNewGroupName] = useState("");
  const [newAgency, setNewAgency] = useState("");
  const [newMealPlan, setNewMealPlan] = useState<MealPlan>("MAP");
  const [newGuide, setNewGuide] = useState("");
  const [newGuideTcr, setNewGuideTcr] = useState("");
  const [newCheckIn, setNewCheckIn] = useState(() => businessDate || new Date().toISOString().slice(0, 10));
  const [newCheckOut, setNewCheckOut] = useState(() =>
    shiftYmd(businessDate || new Date().toISOString().slice(0, 10), 2),
  );
  const [newNightlyRate, setNewNightlyRate] = useState("");
  const [typeCounts, setTypeCounts] = useState<Record<string, number>>({});
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [assigningBulk, setAssigningBulk] = useState(false);

  const availableRoomTypes = useMemo(() => {
    const map = new Map<string, { code: string; name: string; count: number }>();
    for (const r of rooms) {
      const prev = map.get(r.typeCode);
      if (prev) prev.count += 1;
      else map.set(r.typeCode, { code: r.typeCode, name: r.typeName || r.typeCode, count: 1 });
    }
    return [...map.values()];
  }, [rooms]);

  const totalQuickRooms = useMemo(
    () => Object.values(typeCounts).reduce((sum, n) => sum + Math.max(0, n || 0), 0),
    [typeCounts],
  );

  useEffect(() => {
    const q = searchParams.get("id");
    if (q) setSelectedGroupId(q);
  }, [searchParams]);

  useEffect(() => {
    if (!groups.some((g) => g.id === selectedGroupId) && groups[0]) {
      setSelectedGroupId(groups[0].id);
    }
  }, [groups, selectedGroupId]);

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? groups[0];

  const memberFolioKey = (selectedGroup?.members ?? [])
    .map((m) => `${m.id}:${m.folioNo ?? ""}:${m.taxInvoiceNo ?? ""}`)
    .join("|");

  useEffect(() => {
    if (!selectedGroup?.members.length) return;
    for (const m of selectedGroup.members) {
      if (!m.folioNo && !["cancelled", "no_show"].includes(m.status)) {
        ensureFolioNo(m.id);
      }
    }
  }, [selectedGroup, memberFolioKey, ensureFolioNo]);

  const selectedDocs = useMemo(
    () => groupDocLabels(selectedGroup?.members ?? []),
    [selectedGroup, memberFolioKey],
  );

  const filteredGroups = groups.filter((g) => {
    if (statusFilter !== "all" && g.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        g.name.toLowerCase().includes(q) ||
        g.agencyName.toLowerCase().includes(q) ||
        g.guideName.toLowerCase().includes(q) ||
        g.code.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const totalActiveGroups = groups.filter(
    (g) => g.status === "in_house" || g.status === "confirmed",
  ).length;
  const totalGroupPax = groups.reduce(
    (acc, g) => acc + (g.status !== "departed" ? g.totalPax : 0),
    0,
  );
  const totalRoomsSold = groups.reduce(
    (acc, g) => acc + (g.status !== "departed" ? g.roomsBooked : 0),
    0,
  );
  const totalReceivables = groups.reduce((acc, g) => acc + g.masterBalance, 0);

  const handleGroupCheckIn = () => {
    if (!selectedGroup) return;
    startTransition(() => {
      void checkInGroup(selectedGroup.id).then((res) => {
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Checked in ${res.checkedIn} rooms`, {
          description:
            res.blocked.length > 0
              ? res.blocked.slice(0, 2).join(" · ")
              : `Guide ${selectedGroup.guideName} · master folio open`,
        });
      });
    });
  };

  const unassignedMembers = useMemo(
    () =>
      (selectedGroup?.members ?? []).filter(
        (m) => !m.roomId && !["cancelled", "no_show", "checked_out"].includes(m.status),
      ),
    [selectedGroup],
  );

  const handleBulkAutoAssign = async () => {
    if (!selectedGroup || unassignedMembers.length === 0) return;
    setAssigningBulk(true);
    try {
      const claimed = new Set<string>();
      let assigned = 0;
      const failed: string[] = [];
      for (const m of unassignedMembers) {
        const pick = pickAvailableRoom(
          rooms,
          stays,
          m.typeCode,
          m.checkIn,
          m.checkOut,
          claimed,
          m.id,
        );
        if (!pick) {
          failed.push(`${m.guestName} (${m.typeCode})`);
          continue;
        }
        claimed.add(pick.id);
        const res = await assignRoom(m.id, pick.id);
        if (res.ok) assigned += 1;
        else failed.push(`${m.guestName}: ${res.error}`);
      }
      if (assigned > 0) {
        toast.success(`Assigned ${assigned} room${assigned === 1 ? "" : "s"}`, {
          description:
            failed.length > 0
              ? `${failed.length} left unassigned (${failed.slice(0, 2).join("; ")})`
              : "All unassigned group rooms are now placed.",
        });
      } else {
        toast.error("No rooms could be auto-assigned", {
          description: failed.slice(0, 2).join(" · ") || "All rooms occupied or OOO.",
        });
      }
    } finally {
      setAssigningBulk(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) {
      toast.error("Please enter a group name");
      return;
    }
    if (totalQuickRooms > 0 && newCheckOut <= newCheckIn) {
      toast.error("Check-out must be after check-in");
      return;
    }
    setCreatingGroup(true);
    try {
      const matchedAgent = BHUTAN_TRAVEL_AGENTS_CATALOG.find(
        (a) => a.name.toLowerCase() === newAgency.trim().toLowerCase(),
      );
      const id = `grp-${crypto.randomUUID().slice(0, 8)}`;
      const agencyContactParts = [matchedAgent?.phone, matchedAgent?.email]
        .filter(Boolean)
        .join(" · ");
      const meta: GroupMeta = {
        id,
        code: `TG-${Date.now().toString().slice(-4)}`,
        name: newGroupName.trim(),
        agencyName: newAgency.trim() || "Direct / FIT Group",
        agencyContact: agencyContactParts,
        guideName: newGuide.trim(),
        guideLicense: newGuideTcr.trim(),
        guidePhone: "",
        driverName: "",
        vehicleNo: "",
        driverDormBed: "",
        mealPlan: newMealPlan,
        depositPaid: 0,
        billingRule: "agency_room_meals",
        color: "#669df6",
      };
      upsertGroupMeta(meta);

      let createdRooms = 0;
      let autoAssignedRooms = 0;
      if (totalQuickRooms > 0) {
        const claimed = new Set<string>();
        const roomLines: FastBookRoomLine[] = [];
        for (const rt of availableRoomTypes) {
          const cnt = Math.max(0, Math.floor(typeCounts[rt.code] || 0));
          for (let i = 0; i < cnt; i += 1) {
            const pick = pickAvailableRoom(
              rooms,
              stays,
              rt.code,
              newCheckIn,
              newCheckOut,
              claimed,
            );
            if (pick) {
              claimed.add(pick.id);
              autoAssignedRooms += 1;
            }
            roomLines.push({ typeCode: rt.code, roomId: pick?.id ?? null });
          }
        }
        const parsedRate = Number(newNightlyRate);
        const booked = await createBooking({
          guestName: meta.name,
          typeCode: roomLines[0]?.typeCode ?? availableRoomTypes[0]?.code ?? "deluxe_king",
          checkIn: newCheckIn,
          checkOut: newCheckOut,
          mealPlan: newMealPlan,
          source: "agent",
          groupId: id,
          groupName: meta.name,
          agencyName: meta.agencyName,
          roomLines,
          uniformNightlyNet: Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : null,
        });
        if (!booked.ok) {
          toast.error(`Group saved, but room block failed: ${booked.error}`);
        } else {
          createdRooms = booked.stays.length;
        }
      }

      setSelectedGroupId(id);
      setIsNewGroupOpen(false);
      setNewGroupName("");
      setNewNightlyRate("");
      setTypeCounts({});
      toast.success(
        createdRooms > 0
          ? `Group created with ${createdRooms} room${createdRooms === 1 ? "" : "s"}`
          : `Group created: ${meta.name}`,
        {
          description:
            createdRooms > 0
              ? `${autoAssignedRooms} auto-assigned · ${createdRooms - autoAssignedRooms} unassigned · ${newCheckIn} → ${newCheckOut}`
              : "Add rooms via Fast Book with this group, or assign from StayView.",
        },
      );
      navigate(`/groups?id=${id}`);
    } finally {
      setCreatingGroup(false);
    }
  };

  return (
    <ModuleFrame
      title="Tour Groups & Delegations"
      description="Live rooming from StayHub · guide logistics · party check-in · master folios"
      actions={
        <>
          <StatusLegend
            dense
            className="hidden lg:flex"
            items={[
              { id: "active", label: "Active", swatch: "var(--hos-emerald)" },
              { id: "arriving", label: "Arriving", swatch: "var(--hos-primary)" },
              { id: "due", label: "Agency due", swatch: "var(--hos-brass)" },
            ]}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const date = addDays(businessDate, 1);
              const pack = departurePackFromStays(date, stays, groupMeta);
              if (!openDeparturePackPrint(pack, hotelName)) {
                toast.error("Allow pop-ups to print the departures pack");
                return;
              }
              toast.success(`Departures ${date}`, {
                description: `${pack.sheets.length} sheet${pack.sheets.length === 1 ? "" : "s"} · ${pack.totals.rooms} rooms · ${pack.totals.pax} pax`,
              });
            }}
            className="text-xs"
          >
            Tomorrow&apos;s departures
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              toast.info("DRC tourist manifest", {
                description: "Export uses in-house group passports from FO stays.",
              })
            }
            className="text-xs"
          >
            Print Tourist Manifest
          </Button>
          <Button
            size="sm"
            onClick={() => setIsNewGroupOpen(true)}
            className="text-xs font-medium"
          >
            + New Tour Group
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <KpiCard label="Active Groups" value={totalActiveGroups} delta="In-house & confirmed" />
          <KpiCard label="Group Pax" value={totalGroupPax} delta="Approx. 2 / room" />
          <KpiCard label="Group Rooms" value={totalRoomsSold} delta="Live FO stays" />
          <KpiCard
            label="Agency due"
            value={formatNu(totalReceivables)}
            delta="Master balances"
          />
        </div>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[320px_1fr]">
          <GlassPanel className="flex flex-col gap-2.5 p-3">
            <input
              type="search"
              placeholder="Search group, agency, guide…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="hos-input !min-h-10 !rounded-xl !text-[13px]"
            />
            <div className="flex gap-1 overflow-x-auto pb-0.5">
              {(["all", "in_house", "confirmed", "quote", "departed"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`shrink-0 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                    statusFilter === st
                      ? "bg-[var(--hos-primary)] text-white"
                      : "border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
                  }`}
                >
                  {st === "all"
                    ? "All"
                    : st === "in_house"
                      ? "In-house"
                      : st.charAt(0).toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>

            <div className="hos-scrollbar-slim flex max-h-[min(60vh,520px)] flex-col gap-1.5 overflow-y-auto pr-0.5">
              {filteredGroups.length === 0 ? (
                <p className="py-6 text-center text-[12px] text-[var(--hos-ink-3)]">
                  No groups match.
                </p>
              ) : (
                filteredGroups.map((grp) => {
                  const selected = grp.id === selectedGroup?.id;
                  return (
                    <button
                      key={grp.id}
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(grp.id);
                        navigate(`/groups?id=${grp.id}`, { replace: true });
                      }}
                      className={`rounded-2xl border p-3 text-left transition-colors ${
                        selected
                          ? "border-[var(--hos-primary)] bg-[var(--hos-primary-container)] text-[var(--hos-primary-on-container)]"
                          : "border-[var(--hos-line)] bg-[var(--hos-cell)] hover:bg-[color-mix(in_srgb,var(--hos-primary)_6%,var(--hos-cell))]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ background: grp.color }}
                              aria-hidden
                            />
                            <strong className="truncate text-[13px] font-medium text-[var(--hos-ink)]">
                              {grp.name}
                            </strong>
                          </div>
                          <p className="m-0 mt-0.5 truncate text-[11px] text-[var(--hos-ink-3)]">
                            {grp.agencyName}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--hos-ink)_6%,transparent)] px-2 py-0.5 text-[10px] font-medium capitalize text-[var(--hos-ink-2)]">
                          {grp.status.replace("_", " ")}
                        </span>
                      </div>
                      <div className="mt-2 flex justify-between text-[11px] text-[var(--hos-ink-3)]">
                        <span className="font-mono">
                          {grp.checkIn.slice(5)}→{grp.checkOut.slice(5)}
                        </span>
                        <span className="font-mono font-medium text-[var(--hos-ink)]">
                          {formatNu(grp.masterBalance)}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </GlassPanel>

          {selectedGroup ? (
            <GlassPanel className="flex flex-col gap-3 p-3 sm:p-4">
              <div className="flex flex-col gap-2 border-b border-[var(--hos-line)] pb-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ background: selectedGroup.color }}
                    />
                    <span className="font-mono text-[11px] font-medium text-[var(--hos-primary)]">
                      {selectedGroup.code}
                    </span>
                    <GroupNameEditor groupId={selectedGroup.id} name={selectedGroup.name} />
                  </div>
                  <p className="m-0 mt-1 text-[12px] text-[var(--hos-ink-3)]">
                    {selectedGroup.agencyName} · {selectedGroup.checkIn} →{" "}
                    {selectedGroup.checkOut} ({nightsBetween(selectedGroup.checkIn, selectedGroup.checkOut)}N) ·{" "}
                    <span className="font-medium text-[var(--hos-brass)]">
                      {selectedGroup.mealPlan}
                    </span>
                  </p>
                  <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
                        Agency due
                      </span>
                      <p className="m-0 font-mono text-[20px] font-semibold tabular-nums text-[var(--hos-ink)]">
                        {formatNu(selectedGroup.masterBalance)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
                        {selectedDocs.invoiceIssued ? "Invoice" : "Invoice (draft)"}
                      </span>
                      <p className="m-0 font-mono text-[15px] font-semibold tracking-tight text-[var(--hos-primary)]">
                        {selectedDocs.invoiceLabel}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
                        Folio
                      </span>
                      <p className="m-0 font-mono text-[13px] font-medium text-[var(--hos-ink-2)]">
                        {selectedDocs.folioLabel}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <div className="flex rounded-full border border-[var(--hos-line)] bg-[var(--hos-cell)] p-0.5">
                    {MEALS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          void applyGroupMealPlan(selectedGroup.id, m).then((res) => {
                            if (!res.ok) toast.error(res.error);
                            else
                              toast.success(`Meal → ${m} on ${res.updated} rooms`);
                          });
                        }}
                        className={`rounded-full px-2.5 py-1.5 text-[11px] font-medium ${
                          selectedGroup.mealPlan === m
                            ? "bg-[var(--hos-primary)] text-white"
                            : "text-[var(--hos-ink-2)]"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="!h-9 !rounded-full !px-3 text-[12px]"
                    onClick={() => setGroupBillOpen(true)}
                  >
                    Print bill
                  </Button>
                  {unassignedMembers.length > 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={assigningBulk}
                      className="!h-9 !rounded-full !px-3 text-[12px]"
                      onClick={() => void handleBulkAutoAssign()}
                    >
                      {assigningBulk
                        ? "Assigning..."
                        : `Auto-assign (${unassignedMembers.length})`}
                    </Button>
                  ) : null}
                  {selectedGroup.status !== "in_house" &&
                  selectedGroup.status !== "departed" ? (
                    <Button
                      size="sm"
                      className="!h-9 !rounded-full !px-3 text-[12px]"
                      onClick={handleGroupCheckIn}
                    >
                      Check in group
                    </Button>
                  ) : null}
                </div>
              </div>

              <MorphTabsRoot
                value={activeTab}
                onValueChange={(v) => setActiveTab(v as typeof activeTab)}
                glowId="groupsTabGlow"
              >
                <TabsList className="border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                  <TabsTrigger value="rooming" className="text-xs">
                    Rooming ({selectedGroup.members.length})
                  </TabsTrigger>
                  <TabsTrigger value="logistics" className="text-xs">
                    Guide & driver
                  </TabsTrigger>
                  <TabsTrigger value="billing" className="text-xs">
                    Bills
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="rooming" className="mt-3">
                  <div className="overflow-x-auto rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                    <table className="w-full text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-[var(--hos-line)] text-[11px] text-[var(--hos-ink-3)]">
                          <th className="px-3 py-2 font-medium">Room</th>
                          <th className="px-3 py-2 font-medium">Guest</th>
                          <th className="px-3 py-2 font-medium">Meal</th>
                          <th className="px-3 py-2 text-right font-medium">Guest due</th>
                          <th className="px-3 py-2 text-right font-medium">Agency</th>
                          <th className="px-3 py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--hos-line)]">
                        {selectedGroup.members.length === 0 ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-3 py-8 text-center text-[var(--hos-ink-3)]"
                            >
                              No stays linked yet. Fast Book with this group or assign from StayView.
                            </td>
                          </tr>
                        ) : (
                          selectedGroup.members.map((m) => {
                            const personal = folioBalance(m, "personal");
                            const master = folioBalance(m, "master");
                            return (
                              <tr
                                key={m.id}
                                className="cursor-pointer hover:bg-[color-mix(in_srgb,var(--hos-primary)_6%,transparent)]"
                                onClick={() => openStay(m.id)}
                              >
                                <td className="px-3 py-2">
                                  <span className="rounded-md bg-[var(--hos-primary-container)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--hos-primary-on-container)]">
                                    {m.roomNumber ?? "—"}
                                  </span>
                                </td>
                                <td className="px-3 py-2">
                                  <strong className="font-medium text-[var(--hos-ink)]">
                                    {m.guestName}
                                  </strong>
                                  <span className="mt-0.5 block font-mono text-[10px] text-[var(--hos-ink-3)]">
                                    {m.confirmationNo} · {m.typeCode}
                                  </span>
                                </td>
                                <td className="px-3 py-2">
                                  <span className="rounded-full bg-[color-mix(in_srgb,var(--hos-brass)_16%,transparent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--hos-brass-ink)]">
                                    {m.mealPlan}
                                  </span>
                                </td>
                                <td
                                  className={`px-3 py-2 text-right font-mono tabular-nums ${
                                    personal > PERSONAL_CHECKOUT_GATE_BTN
                                      ? "text-[var(--hos-ruby)]"
                                      : "text-[var(--hos-emerald)]"
                                  }`}
                                >
                                  {formatNu(personal)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--hos-ink)]">
                                  {formatNu(master)}
                                </td>
                                <td className="px-3 py-2 text-[var(--hos-ink-2)]">
                                  {stayBillingMode(m) === "complementary" ? (
                                    <span className="rounded-md bg-[color-mix(in_srgb,var(--hos-brass)_18%,transparent)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--hos-brass-ink)]">
                                      {BILLING_MODE_LABEL.complementary}
                                    </span>
                                  ) : (
                                    <span className="capitalize">
                                      {m.status.replace("_", " ")}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                      {selectedGroup.members.length > 0 ? (
                        <tfoot>
                          <tr className="border-t border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-brass)_8%,var(--hos-cell))]">
                            <td
                              colSpan={3}
                              className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]"
                            >
                              Group total · {selectedDocs.invoiceLabel}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[12px] tabular-nums text-[var(--hos-emerald)]">
                              {formatNu(selectedGroup.personalBalance)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[13px] font-semibold tabular-nums text-[var(--hos-ink)]">
                              {formatNu(selectedGroup.masterBalance)}
                            </td>
                            <td className="px-3 py-2 text-[11px] text-[var(--hos-ink-3)]">
                              {selectedGroup.members.length} rooms
                            </td>
                          </tr>
                        </tfoot>
                      ) : null}
                    </table>
                  </div>
                  <p className="m-0 mt-2 text-[11px] text-[var(--hos-ink-3)]">
                    Tap a row to open StayHub.
                  </p>
                </TabsContent>

                <TabsContent value="logistics" className="mt-3">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <GlassElevated className="flex flex-col gap-2 p-3.5">
                      <div className="flex items-center justify-between">
                        <h3 className="m-0 text-[13px] font-medium text-[var(--hos-ink)]">
                          Tour guide
                        </h3>
                        <Badge tone="success" className="text-[10px]">
                          Verified
                        </Badge>
                      </div>
                      <dl className="m-0 space-y-1.5 text-[12px]">
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--hos-ink-3)]">Name</dt>
                          <dd className="m-0 font-medium text-[var(--hos-ink)]">
                            {selectedGroup.guideName}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--hos-ink-3)]">License</dt>
                          <dd className="m-0 font-mono text-[var(--hos-primary)]">
                            {selectedGroup.guideLicense}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--hos-ink-3)]">Phone</dt>
                          <dd className="m-0 text-[var(--hos-ink)]">
                            {selectedGroup.guidePhone}
                          </dd>
                        </div>
                      </dl>
                    </GlassElevated>
                    <GlassElevated className="flex flex-col gap-2 p-3.5">
                      <h3 className="m-0 text-[13px] font-medium text-[var(--hos-ink)]">
                        Driver & vehicle
                      </h3>
                      <dl className="m-0 space-y-1.5 text-[12px]">
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--hos-ink-3)]">Driver</dt>
                          <dd className="m-0 font-medium text-[var(--hos-ink)]">
                            {selectedGroup.driverName}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--hos-ink-3)]">Vehicle</dt>
                          <dd className="m-0 font-mono text-[var(--hos-ink)]">
                            {selectedGroup.vehicleNo}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--hos-ink-3)]">Dorm</dt>
                          <dd className="m-0 text-[var(--hos-brass)]">
                            {selectedGroup.driverDormBed}
                          </dd>
                        </div>
                      </dl>
                    </GlassElevated>
                  </div>
                </TabsContent>

                <TabsContent value="billing" className="mt-3">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <GlassElevated className="space-y-2 p-3.5">
                      <h3 className="m-0 text-[13px] font-medium text-[var(--hos-ink)]">
                        Agency master
                      </h3>
                      <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
                        Rule: agency pays room + meal plan; guests pay extras.
                      </p>
                      <div className="flex justify-between text-[12px]">
                        <span className="text-[var(--hos-ink-3)]">Invoice</span>
                        <span className="font-mono font-semibold text-[var(--hos-primary)]">
                          {selectedDocs.invoiceLabel}
                        </span>
                      </div>
                      <div className="flex justify-between text-[12px]">
                        <span className="text-[var(--hos-ink-3)]">Folio</span>
                        <span className="font-mono text-[var(--hos-ink)]">
                          {selectedDocs.folioLabel}
                        </span>
                      </div>
                      <div className="flex justify-between text-[12px]">
                        <span className="text-[var(--hos-ink-3)]">Charges posted</span>
                        <span className="font-mono text-[var(--hos-ink)]">
                          {formatNu(selectedGroup.masterFolioCharges)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[12px]">
                        <span className="text-[var(--hos-ink-3)]">Meta deposit</span>
                        <span className="font-mono text-[var(--hos-emerald)]">
                          − {formatNu(selectedGroup.depositPaid)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-[var(--hos-line)] pt-2 text-[13px] font-medium">
                        <span className="text-[var(--hos-ink)]">Open master due</span>
                        <span className="font-mono text-[var(--hos-primary)]">
                          {formatNu(selectedGroup.masterBalance)}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        className="mt-1 w-full !rounded-full text-[12px]"
                        onClick={() => setGroupBillOpen(true)}
                      >
                        Open / print agency bill
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="w-full !rounded-full text-[12px]"
                        disabled={!selectedGroup.agencyName}
                        onClick={() => setSettlementOpen(true)}
                      >
                        Record agent payment (bulk)
                      </Button>
                    </GlassElevated>
                    <GlassElevated className="space-y-2 p-3.5">
                      <h3 className="m-0 text-[13px] font-medium text-[var(--hos-ink)]">
                        Guest incidentals
                      </h3>
                      <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
                        Personal streams across all rooms — settle in StayHub before checkout.
                      </p>
                      <div className="flex justify-between border-t border-[var(--hos-line)] pt-2 text-[13px] font-medium">
                        <span>Open guest due</span>
                        <span
                          className={`font-mono ${
                            selectedGroup.personalBalance > PERSONAL_CHECKOUT_GATE_BTN
                              ? "text-[var(--hos-ruby)]"
                              : "text-[var(--hos-emerald)]"
                          }`}
                        >
                          {formatNu(selectedGroup.personalBalance)}
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-1 w-full !rounded-full text-[12px]"
                        onClick={() => {
                          const first = selectedGroup.members[0];
                          if (first) openStay(first.id);
                          else toast.message("No member stays yet");
                        }}
                      >
                        Open first stay in StayHub
                      </Button>
                    </GlassElevated>
                  </div>
                </TabsContent>
              </MorphTabsRoot>
            </GlassPanel>
          ) : null}
        </div>

        {isNewGroupOpen ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[color-mix(in_srgb,var(--hos-ink)_45%,transparent)] p-4">
            <GlassElevated className="flex max-h-[90vh] w-full max-w-xl flex-col gap-3 overflow-y-auto border border-[var(--hos-line)] p-4 shadow-[var(--hos-elevated-shadow)]">
              <div className="flex items-center justify-between border-b border-[var(--hos-line)] pb-2">
                <h3 className="m-0 text-[15px] font-medium text-[var(--hos-ink)]">
                  New tour group · quick room block
                </h3>
                <button
                  type="button"
                  onClick={() => setIsNewGroupOpen(false)}
                  className="text-[var(--hos-ink-3)]"
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
              <form
                onSubmit={(e) => void handleCreateGroup(e)}
                className="flex flex-col gap-2.5 text-[12px]"
              >
                <label className="space-y-1">
                  <span className="font-medium text-[var(--hos-ink-2)]">Group name</span>
                  <input
                    required
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    className="hos-input !min-h-10"
                    placeholder="e.g. Spring birding · 12 pax"
                  />
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="font-medium text-[var(--hos-ink-2)]">
                      Travel agent ({BHUTAN_TRAVEL_AGENTS_CATALOG.length} catalog)
                    </span>
                    <input
                      list="hos-bt-agents-list"
                      value={newAgency}
                      onChange={(e) => setNewAgency(e.target.value)}
                      className="hos-input !min-h-10"
                      placeholder="Pick or type agency"
                    />
                    <datalist id="hos-bt-agents-list">
                      {BHUTAN_TRAVEL_AGENTS_CATALOG.map((a) => (
                        <option key={`${a.code}-${a.name}`} value={a.name}>
                          {a.country}
                        </option>
                      ))}
                    </datalist>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[var(--hos-ink-2)]">Meal plan</span>
                    <select
                      value={newMealPlan}
                      onChange={(e) => setNewMealPlan(e.target.value as MealPlan)}
                      className="hos-input !min-h-10"
                    >
                      {MEALS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="font-medium text-[var(--hos-ink-2)]">Check-in</span>
                    <input
                      type="date"
                      value={newCheckIn}
                      onChange={(e) => setNewCheckIn(e.target.value)}
                      className="hos-input !min-h-10"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[var(--hos-ink-2)]">Check-out</span>
                    <input
                      type="date"
                      value={newCheckOut}
                      onChange={(e) => setNewCheckOut(e.target.value)}
                      className="hos-input !min-h-10"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[var(--hos-ink-2)]">
                      Rate / night (Nu.)
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={newNightlyRate}
                      onChange={(e) =>
                        setNewNightlyRate(e.target.value.replace(/[^\d.]/g, ""))
                      }
                      className="hos-input !min-h-10"
                      placeholder="Rack rate"
                    />
                  </label>
                </div>
                <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2.5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
                      Quick room block (optional)
                    </span>
                    <span className="font-mono text-[11px] font-medium text-[var(--hos-primary)]">
                      {totalQuickRooms} room{totalQuickRooms === 1 ? "" : "s"}
                      {totalQuickRooms > 0 && newCheckOut > newCheckIn
                        ? ` × ${nightsBetween(newCheckIn, newCheckOut)}N`
                        : ""}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {availableRoomTypes.length === 0 ? (
                      <p className="m-0 rounded-lg border border-dashed border-[var(--hos-line)] px-2.5 py-3 text-center text-[11px] text-[var(--hos-ink-3)]">
                        No rooms loaded for this property yet — create the group, then add rooms from Fast Book.
                      </p>
                    ) : null}
                    {availableRoomTypes.map((rt) => {
                      const val = typeCounts[rt.code] || 0;
                      return (
                        <div
                          key={rt.code}
                          className="flex items-center justify-between rounded-lg border border-[var(--hos-line)] px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-[var(--hos-ink)]">
                              {rt.name}
                            </span>
                            {rt.count > 0 ? (
                              <span className="ml-2 text-[10px] text-[var(--hos-ink-3)]">
                                {rt.count} total
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setTypeCounts((prev) => ({
                                  ...prev,
                                  [rt.code]: Math.max(0, (prev[rt.code] || 0) - 1),
                                }))
                              }
                              className="flex size-7 items-center justify-center rounded-md border border-[var(--hos-line)] text-[14px] text-[var(--hos-ink)]"
                            >
                              −
                            </button>
                            <span className="w-6 text-center font-mono text-[12px] font-semibold tabular-nums">
                              {val}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setTypeCounts((prev) => ({
                                  ...prev,
                                  [rt.code]: (prev[rt.code] || 0) + 1,
                                }))
                              }
                              className="flex size-7 items-center justify-center rounded-md border border-[var(--hos-line)] text-[14px] text-[var(--hos-ink)]"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="m-0 mt-1.5 text-[10px] text-[var(--hos-ink-3)]">
                    Auto-assigns available clean rooms for these dates; any overflow stays unassigned for one-click bulk assign later.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="font-medium text-[var(--hos-ink-2)]">Guide</span>
                    <input
                      value={newGuide}
                      onChange={(e) => setNewGuide(e.target.value)}
                      className="hos-input !min-h-10"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[var(--hos-ink-2)]">TCR #</span>
                    <input
                      value={newGuideTcr}
                      onChange={(e) => setNewGuideTcr(e.target.value)}
                      className="hos-input !min-h-10"
                    />
                  </label>
                </div>
                <div className="flex justify-end gap-2 border-t border-[var(--hos-line)] pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsNewGroupOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={creatingGroup}>
                    {creatingGroup
                      ? "Creating..."
                      : totalQuickRooms > 0
                        ? `Create group (${totalQuickRooms} room${totalQuickRooms === 1 ? "" : "s"})`
                        : "Create group"}
                  </Button>
                </div>
              </form>
            </GlassElevated>
          </div>
        ) : null}

        {selectedGroup ? (
          <GroupInvoiceModal
            open={groupBillOpen}
            stays={selectedGroup.members}
            groupName={selectedGroup.name}
            agencyName={selectedGroup.agencyName}
            onClose={() => setGroupBillOpen(false)}
          />
        ) : null}
        <AgentSettlementSheet
          open={settlementOpen}
          agencyName={selectedGroup?.agencyName ?? null}
          onClose={() => setSettlementOpen(false)}
        />
      </div>
    </ModuleFrame>
  );
}
