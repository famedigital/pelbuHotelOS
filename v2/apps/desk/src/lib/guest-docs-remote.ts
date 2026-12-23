import { newIdempotencyKey, runCommand } from "./api";

export type GuestDocPhoto = {
  id: string;
  stayId: string;
  kind: "passport" | "sdf";
  bytes: number;
  originalBytes: number | null;
  width: number | null;
  height: number | null;
  sdfRef: string | null;
  createdBy: string;
  createdAt: string;
  url: string;
  thumbUrl: string;
};

export function attachGuestDocPhoto(input: {
  stayId: string;
  kind: "passport" | "sdf";
  mime: string;
  dataBase64: string;
  originalBytes?: number;
  sdfRef?: string;
  idempotencyKey?: string;
}) {
  return runCommand<{ photo: GuestDocPhoto; idempotent: boolean }>("guestDocs.attachPhoto", {
    stayId: input.stayId,
    kind: input.kind,
    mime: input.mime,
    dataBase64: input.dataBase64,
    originalBytes: input.originalBytes,
    sdfRef: input.sdfRef || undefined,
    idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
  });
}

export function listGuestDocPhotos(stayIds: string[]) {
  return runCommand<{ photos: GuestDocPhoto[] }>("guestDocs.listPhotos", { stayIds });
}
