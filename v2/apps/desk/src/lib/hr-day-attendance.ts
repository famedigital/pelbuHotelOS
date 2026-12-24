export type DayAttendanceStatus =
  | "present"
  | "late"
  | "leave"
  | "off"
  | "absent";

export type DayAttendanceStaff = {
  id: string;
  name: string;
  employeeCode: string;
  dept: string;
  active: boolean;
};

export type DayAttendancePunch = {
  employeeCode: string;
  punchedAtIso: string;
  lateMinutes: number;
};

export type DayAttendanceLeave = {
  staffName?: string | null;
  startDate: string;
  endDate: string;
  status: string;
};

export type DayAttendanceRota = {
  staffId: string;
  date: string;
  shiftCode: string;
};

export type DayAttendanceRow = {
  staffId: string;
  name: string;
  employeeCode: string;
  dept: string;
  inTime: string | null;
  outTime: string | null;
  hours: number | null;
  status: DayAttendanceStatus;
  lateMinutes: number;
};

function punchDayYmd(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", {
    timeZone: "Asia/Thimphu",
  });
}

function punchClock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Thimphu",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function leaveCoversDay(
  leave: DayAttendanceLeave,
  staffName: string,
  date: string,
): boolean {
  const status = leave.status.trim().toLowerCase();
  if (status !== "approved" && status !== "supervisor_approved") return false;
  const name = (leave.staffName ?? "").trim().toLowerCase();
  if (!name || name !== staffName.trim().toLowerCase()) return false;
  const start = leave.startDate.slice(0, 10);
  const end = leave.endDate.slice(0, 10);
  return date >= start && date <= end;
}

/** All staff for one desk day — MagikHR-style attendance roster. */
export function buildDayAttendanceRoster(input: {
  staff: DayAttendanceStaff[];
  punches: DayAttendancePunch[];
  date: string;
  leave: DayAttendanceLeave[];
  rota: DayAttendanceRota[];
}): DayAttendanceRow[] {
  return input.staff
    .filter((s) => s.active)
    .map((s) => {
      const hits = input.punches
        .filter(
          (p) =>
            p.employeeCode === s.employeeCode &&
            punchDayYmd(p.punchedAtIso) === input.date,
        )
        .sort((a, b) => a.punchedAtIso.localeCompare(b.punchedAtIso));
      const lateMinutes = hits.reduce((n, p) => n + p.lateMinutes, 0);
      const first = hits[0];
      const last = hits.length > 1 ? hits[hits.length - 1] : null;
      const hours =
        first && last
          ? Math.round(
              ((Date.parse(last.punchedAtIso) -
                Date.parse(first.punchedAtIso)) /
                3_600_000) *
                10,
            ) / 10
          : null;
      const onLeave = input.leave.some((row) =>
        leaveCoversDay(row, s.name, input.date),
      );
      const rota = input.rota.find(
        (slot) => slot.staffId === s.id && slot.date === input.date,
      );
      let status: DayAttendanceStatus = "absent";
      if (hits.length > 0) status = lateMinutes > 0 ? "late" : "present";
      else if (onLeave) status = "leave";
      else if (rota?.shiftCode === "off") status = "off";
      return {
        staffId: s.id,
        name: s.name,
        employeeCode: s.employeeCode,
        dept: s.dept,
        inTime: first ? punchClock(first.punchedAtIso) : null,
        outTime: last ? punchClock(last.punchedAtIso) : null,
        hours,
        status,
        lateMinutes,
      };
    })
    .sort(
      (a, b) => a.dept.localeCompare(b.dept) || a.name.localeCompare(b.name),
    );
}
