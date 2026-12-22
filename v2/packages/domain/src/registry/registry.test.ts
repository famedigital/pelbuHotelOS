import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findRegistryDuplicates,
  normalizeRegistryCode,
  normalizeRegistryName,
  normalizeRegistryPhone,
  registryBadge,
  registryBookable,
  registryTransition,
  registryVerifyReadiness,
  validateRegistrySubmission,
  type RegistryExisting,
} from "./index.js";

describe("registry normalisers", () => {
  it("collapses company suffixes and punctuation", () => {
    assert.equal(normalizeRegistryName("Druk Asia Tours & Treks Pvt. Ltd."), "drukasia");
    assert.equal(normalizeRegistryName("DRUK ASIA"), "drukasia");
    assert.equal(normalizeRegistryName("All Ways Tours and Travels (reservations)"), "allways");
  });

  it("keeps short names intact instead of stripping to nothing", () => {
    assert.equal(normalizeRegistryName("Tours"), "tours");
  });

  it("matches phones across country prefixes", () => {
    assert.equal(normalizeRegistryPhone("+975 17731135"), "17731135");
    assert.equal(normalizeRegistryPhone("17731135"), "17731135");
    assert.equal(normalizeRegistryPhone("+91 90021 05450 / +91 99337 12575"), "02105450");
    assert.equal(normalizeRegistryPhone("123"), "");
  });

  it("normalises plates and licences", () => {
    assert.equal(normalizeRegistryCode("BP-1-A 1234"), "BP1A1234");
    assert.equal(normalizeRegistryCode(null), "");
  });
});

const rows: RegistryExisting[] = [
  { id: "g1", kind: "guide", status: "verified", displayName: "Karma Dorji", licenseNo: "TCB-0042", phone: "+975 17111111" },
  { id: "g2", kind: "guide", status: "submitted", displayName: "Pema Wangmo", licenseNo: "TCB-0099" },
  { id: "g3", kind: "guide", status: "merged", displayName: "Karma Dorji", licenseNo: "TCB 0042" },
  { id: "v1", kind: "vehicle", status: "listed", displayName: "HiAce", plate: "BP-1-A1234" },
  { id: "a1", kind: "agent", status: "listed", displayName: "Bhutan Travel Guide", email: "Info@BTG.bt" },
];

describe("findRegistryDuplicates", () => {
  it("strong-matches the same licence regardless of formatting and skips merged rows", () => {
    const hits = findRegistryDuplicates(
      { kind: "guide", displayName: "K. Dorji", licenseNo: "tcb 0042" },
      rows,
    );
    assert.deepEqual(hits.map((h) => [h.id, h.reason, h.strength]), [["g1", "licence", "strong"]]);
  });

  it("matches vehicles by plate and agents by email", () => {
    assert.equal(
      findRegistryDuplicates({ kind: "vehicle", displayName: "Van", plate: "bp1a1234" }, rows)[0]?.id,
      "v1",
    );
    assert.equal(
      findRegistryDuplicates({ kind: "agent", displayName: "BTG", email: "info@btg.bt" }, rows)[0]?.reason,
      "email",
    );
  });

  it("only weak-matches on phone or name and never crosses kinds", () => {
    const hits = findRegistryDuplicates(
      { kind: "guide", displayName: "Someone", licenseNo: "NEW-1", phone: "17111111" },
      rows,
    );
    assert.deepEqual(hits.map((h) => [h.id, h.strength]), [["g1", "weak"]]);
    assert.equal(
      findRegistryDuplicates({ kind: "driver", displayName: "Karma Dorji", licenseNo: "TCB-0042" }, rows).length,
      0,
    );
  });

  it("ranks strong verified matches first", () => {
    const hits = findRegistryDuplicates(
      { kind: "guide", displayName: "Pema Wangmo", licenseNo: "TCB-0042" },
      rows,
    );
    assert.equal(hits[0]?.id, "g1");
    assert.equal(hits[1]?.id, "g2");
  });
});

describe("registry status machine", () => {
  it("verifies submitted and listed profiles", () => {
    assert.deepEqual(registryTransition("submitted", "verify"), { ok: true, to: "verified" });
    assert.deepEqual(registryTransition("listed", "verify"), { ok: true, to: "verified" });
  });

  it("refuses invalid moves", () => {
    assert.equal(registryTransition("merged", "verify").ok, false);
    assert.equal(registryTransition("verified", "reject").ok, false);
    assert.equal(registryTransition("verified", "reinstate").ok, false);
  });

  it("reinstating returns to the review queue", () => {
    assert.deepEqual(registryTransition("suspended", "reinstate"), { ok: true, to: "submitted" });
  });

  it("only verified earns the badge; blocked profiles are not bookable", () => {
    assert.equal(registryBadge("verified").tone, "verified");
    assert.equal(registryBadge("submitted").label, "Unverified");
    assert.equal(registryBookable("submitted"), true);
    assert.equal(registryBookable("suspended"), false);
    assert.equal(registryBookable("merged"), false);
  });
});

describe("verify readiness", () => {
  it("requires photo + licence doc for guides", () => {
    const r = registryVerifyReadiness({
      kind: "guide",
      displayName: "Karma",
      licenseNo: "TCB-1",
      phone: "17111111",
      hasPhoto: false,
      hasLicenseDoc: false,
    });
    assert.deepEqual(r, { ok: false, missing: ["photo", "licence document"] });
  });

  it("accepts a complete vehicle profile without a photo", () => {
    assert.deepEqual(
      registryVerifyReadiness({
        kind: "vehicle",
        displayName: "HiAce",
        plate: "BP-1-A1234",
        phone: "17111111",
        hasPhoto: false,
        hasLicenseDoc: true,
      }),
      { ok: true },
    );
  });

  it("needs a contact channel", () => {
    const r = registryVerifyReadiness({
      kind: "agent",
      displayName: "Agency",
      licenseNo: "TL-1",
      hasPhoto: false,
      hasLicenseDoc: true,
    });
    assert.deepEqual(r, { ok: false, missing: ["phone or email"] });
  });
});

describe("submission validation", () => {
  it("requires licence for people and plate for vehicles", () => {
    assert.deepEqual(
      validateRegistrySubmission({ kind: "guide", displayName: "Karma" }).map((e) => e.field),
      ["licenseNo"],
    );
    assert.deepEqual(
      validateRegistrySubmission({ kind: "vehicle", displayName: "Van" }).map((e) => e.field),
      ["plate"],
    );
    assert.deepEqual(validateRegistrySubmission({ kind: "agent", displayName: "Agency" }), []);
  });

  it("rejects malformed emails", () => {
    assert.deepEqual(
      validateRegistrySubmission({ kind: "agent", displayName: "Agency", email: "nope" }).map((e) => e.field),
      ["email"],
    );
  });
});
