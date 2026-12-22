/** Room type photo categories — order is the order guests see them on rate sheets and the site. */
export const ROOM_PHOTO_CATEGORIES = ["room", "bed", "amenities", "wash_basin", "toilet", "shower", "view"] as const;
export type RoomPhotoCategory = (typeof ROOM_PHOTO_CATEGORIES)[number];

export const ROOM_PHOTO_CATEGORY_LABEL: Record<RoomPhotoCategory, string> = {
  room: "Room",
  bed: "Bed",
  amenities: "Amenities",
  wash_basin: "Wash basin",
  toilet: "Toilet",
  shower: "Shower",
  view: "View",
};

/** Per category per room type — keeps the Postgres image store bounded. */
export const ROOM_PHOTO_MAX_PER_CATEGORY = 12;

export type RoomPhotoLike = {
  id: string;
  category: RoomPhotoCategory;
  isCover: boolean;
  createdAt: string;
};

/** Cover first, then category order (room → bed → … → view), oldest first inside a category. */
export function orderRoomPhotos<T extends RoomPhotoLike>(photos: readonly T[]): T[] {
  const rank = (c: RoomPhotoCategory) => ROOM_PHOTO_CATEGORIES.indexOf(c);
  return [...photos].sort((a, b) => {
    if (a.isCover !== b.isCover) return a.isCover ? -1 : 1;
    const byCat = rank(a.category) - rank(b.category);
    if (byCat !== 0) return byCat;
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id);
  });
}

/**
 * Rate sheet strip: cover, then one photo from each different category before repeating,
 * so a 3-photo strip shows e.g. room · bed · shower rather than three bed shots.
 */
export function rateSheetPhotoPick<T extends RoomPhotoLike>(photos: readonly T[], limit = 3): T[] {
  const ordered = orderRoomPhotos(photos);
  const picked: T[] = [];
  const usedCats = new Set<RoomPhotoCategory>();
  for (const p of ordered) {
    if (picked.length >= limit) break;
    if (usedCats.has(p.category)) continue;
    picked.push(p);
    usedCats.add(p.category);
  }
  for (const p of ordered) {
    if (picked.length >= limit) break;
    if (!picked.includes(p)) picked.push(p);
  }
  return picked;
}

export function isRoomPhotoCategory(v: string): v is RoomPhotoCategory {
  return (ROOM_PHOTO_CATEGORIES as readonly string[]).includes(v);
}
