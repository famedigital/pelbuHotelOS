import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterAndSortGroups, groupCreatedAt, type GroupListLike } from "./groups-list";

function group(partial: Partial<GroupListLike> & Pick<GroupListLike, "id" | "name">): GroupListLike {
  return {
    agencyName: "Agency",
    guideName: "",
    code: "GRP-1",
    status: "confirmed",
    checkIn: "2026-12-20",
    checkOut: "2026-12-22",
    masterBalance: 0,
    masterFolioCharges: 0,
    members: [],
    ...partial,
  };
}

describe("groups-list", () => {
  it("uses the earliest member created stamp", () => {
    assert.equal(
      groupCreatedAt(
        group({
          id: "g1",
          name: "Club",
          members: [
            { createdAt: "2026-12-10T10:00:00.000Z" },
            { createdAt: "2026-12-08T10:00:00.000Z" },
          ],
        }),
      ),
      "2026-12-08T10:00:00.000Z",
    );
  });

  it("sorts by created, name, stay date, and amount", () => {
    const groups = [
      group({
        id: "old",
        name: "Zed party",
        checkIn: "2026-12-10",
        masterFolioCharges: 100,
        members: [{ createdAt: "2026-11-01T00:00:00.000Z" }],
      }),
      group({
        id: "new",
        name: "Ann party",
        checkIn: "2026-12-24",
        masterFolioCharges: 900,
        members: [{ createdAt: "2026-12-20T00:00:00.000Z" }],
      }),
    ];
    assert.deepEqual(
      filterAndSortGroups({ groups, status: "all", query: "", sort: "created" }).map((g) => g.id),
      ["new", "old"],
    );
    assert.deepEqual(
      filterAndSortGroups({ groups, status: "all", query: "", sort: "name" }).map((g) => g.id),
      ["new", "old"],
    );
    assert.deepEqual(
      filterAndSortGroups({ groups, status: "all", query: "", sort: "date" }).map((g) => g.id),
      ["old", "new"],
    );
    assert.deepEqual(
      filterAndSortGroups({ groups, status: "all", query: "", sort: "amount" }).map((g) => g.id),
      ["new", "old"],
    );
  });

  it("filters by status and search", () => {
    const groups = [
      group({ id: "a", name: "Soul Search", status: "in_house", agencyName: "Soul-Search Adventure Tours" }),
      group({ id: "b", name: "Other", status: "departed" }),
    ];
    assert.deepEqual(
      filterAndSortGroups({
        groups,
        status: "in_house",
        query: "soul",
        sort: "name",
      }).map((g) => g.id),
      ["a"],
    );
  });
});
