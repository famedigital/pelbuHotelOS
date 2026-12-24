import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDayAttendanceRoster,
  type DayAttendanceStaff,
} from "./hr-day-attendance";

const staff: DayAttendanceStaff[] = [
  {
    id: "s1",
    name: "Pema",
    dept: "FO",
    employeeCode: "101",
    active: true,
  },
  {
    id: "s2",
    name: "Karma",
    dept: "HK",
    employeeCode: "102",
    active: true,
  },
];

describe("buildDayAttendanceRoster", () => {
  it("marks late from punches and leave from approved dates", () => {
    const rows = buildDayAttendanceRoster({
      staff,
      punches: [
        {
          employeeCode: "101",
          punchedAtIso: "2026-12-24T02:20:00.000Z",
          lateMinutes: 20,
        },
        {
          employeeCode: "101",
          punchedAtIso: "2026-12-24T10:05:00.000Z",
          lateMinutes: 0,
        },
      ],
      date: "2026-12-24",
      leave: [
        {
          staffName: "Karma",
          startDate: "2026-12-24",
          endDate: "2026-12-25",
          status: "approved",
        },
      ],
      rota: [],
    });
    const pema = rows.find((r) => r.staffId === "s1");
    const karma = rows.find((r) => r.staffId === "s2");
    assert.equal(pema?.status, "late");
    assert.equal(pema?.inTime, "08:20");
    assert.equal(pema?.outTime, "16:05");
    assert.equal(karma?.status, "leave");
  });

  it("marks rota off when there are no punches", () => {
    const rows = buildDayAttendanceRoster({
      staff,
      punches: [],
      date: "2026-12-24",
      leave: [],
      rota: [
        {
          staffId: "s1",
          date: "2026-12-24",
          shiftCode: "off",
        },
      ],
    });
    assert.equal(rows.find((r) => r.staffId === "s1")?.status, "off");
    assert.equal(rows.find((r) => r.staffId === "s2")?.status, "absent");
  });
});
