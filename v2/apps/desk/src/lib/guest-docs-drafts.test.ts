import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  guestDocsDraftFromStay,
  mergeGuestDocsDrafts,
  type GuestDocsStayFields,
} from "./guest-docs-drafts";

function stay(
  partial: Partial<GuestDocsStayFields> & Pick<GuestDocsStayFields, "id" | "guestName">,
): GuestDocsStayFields {
  return {
    nationality: "Bhutan",
    passportOrCid: "PARTY:LEAD",
    companions: [],
    ...partial,
  };
}

describe("mergeGuestDocsDrafts", () => {
  it("keeps a typed passport when hydrate rewrites the stay", () => {
    const liveStay = stay({
      id: "s1",
      guestName: "Tashi",
      passportOrCid: "PARTY:LEAD",
    });
    const live = guestDocsDraftFromStay(liveStay);
    const typed = { ...live, passportOrCid: "P-BT-448291" };
    const hydrated = stay({
      id: "s1",
      guestName: "Tashi Wangmo",
      passportOrCid: "PARTY:LEAD",
    });
    const next = mergeGuestDocsDrafts([typed], [hydrated], [live]);
    assert.equal(next[0]?.passportOrCid, "P-BT-448291");
    assert.equal(next[0]?.guestName, "Tashi");
  });

  it("takes live values when the draft still matches the last hydrate", () => {
    const first = stay({ id: "s1", guestName: "Tashi", passportOrCid: "" });
    const live = guestDocsDraftFromStay(first);
    const hydrated = stay({
      id: "s1",
      guestName: "Tashi",
      passportOrCid: "11504001234",
    });
    const next = mergeGuestDocsDrafts([live], [hydrated], [live]);
    assert.equal(next[0]?.passportOrCid, "11504001234");
  });
});
