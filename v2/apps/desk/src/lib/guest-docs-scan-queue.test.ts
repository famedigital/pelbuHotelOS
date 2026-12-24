import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextScanTargetStayId } from "./guest-docs-scan-queue";
import type { GuestDocsRowDraft } from "./guest-docs-drafts";

function row(stayId: string, passportOrCid: string, guestName = "Guest"): GuestDocsRowDraft {
  return {
    stayId,
    guestName,
    passportOrCid,
    nationality: "",
    companionName: "",
    companionPassportOrCid: "",
    companionNationality: "",
  };
}

describe("scan queue assignment", () => {
  it("sends the next photo to the first room still missing an ID", () => {
    const drafts = [row("a", "B1234567"), row("b", ""), row("c", "pending")];
    const deferred = (id: string) => /^pending$/i.test(id);
    assert.equal(nextScanTargetStayId(drafts, new Set(), deferred), "b");
    assert.equal(nextScanTargetStayId(drafts, new Set(["b"]), deferred), "c");
  });
});
