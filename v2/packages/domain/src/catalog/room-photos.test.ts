import assert from "node:assert/strict";
import { test } from "node:test";
import { isRoomPhotoCategory, orderRoomPhotos, rateSheetPhotoPick, type RoomPhotoLike } from "./room-photos.js";

const p = (id: string, category: RoomPhotoLike["category"], createdAt: string, isCover = false): RoomPhotoLike => ({
  id,
  category,
  createdAt,
  isCover,
});

test("orderRoomPhotos puts the cover first, then category order, then oldest", () => {
  const out = orderRoomPhotos([
    p("s1", "shower", "2026-01-01"),
    p("b2", "bed", "2026-01-03"),
    p("b1", "bed", "2026-01-02"),
    p("v1", "view", "2026-01-01", true),
    p("r1", "room", "2026-01-05"),
  ]);
  assert.deepEqual(out.map((x) => x.id), ["v1", "r1", "b1", "b2", "s1"]);
});

test("rateSheetPhotoPick prefers one photo per category before repeating", () => {
  const out = rateSheetPhotoPick([
    p("b1", "bed", "2026-01-01"),
    p("b2", "bed", "2026-01-02"),
    p("b3", "bed", "2026-01-03"),
    p("s1", "shower", "2026-01-01"),
  ]);
  assert.deepEqual(out.map((x) => x.id), ["b1", "s1", "b2"]);
});

test("rateSheetPhotoPick handles empty and short lists", () => {
  assert.deepEqual(rateSheetPhotoPick([]), []);
  assert.deepEqual(rateSheetPhotoPick([p("t1", "toilet", "2026-01-01")]).map((x) => x.id), ["t1"]);
});

test("isRoomPhotoCategory accepts only known categories", () => {
  assert.equal(isRoomPhotoCategory("wash_basin"), true);
  assert.equal(isRoomPhotoCategory("kitchen"), false);
});
