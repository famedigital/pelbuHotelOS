import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agencyDirectoryKey,
  cleanAgentDisplayName,
  formatAgentPickerLabel,
  isJunkAgentName,
  properAgentDirectory,
} from "./agent-directory.js";

describe("agent-directory", () => {
  it("strips Agent prefixes and AGENT NAME tags", () => {
    assert.equal(
      cleanAgentDisplayName("Agent: Bhutan Yeegaa Tours & Treks"),
      "Bhutan Yeegaa Tours & Treks",
    );
    assert.equal(
      cleanAgentDisplayName("ALIEN TOURS (AGENT NAME:ALIEN TOURS)"),
      "ALIEN TOURS",
    );
  });

  it("drops pax group rows from the picker", () => {
    assert.equal(isJunkAgentName("Anna lena 2 pax"), true);
    assert.equal(isJunkAgentName("AD Tours & Travels"), false);
  });

  it("collapses Amazing Dragon spelling variants onto the real code", () => {
    assert.equal(
      agencyDirectoryKey("Amazing Dragon Holiday"),
      agencyDirectoryKey("AMAZING DRAGON HOLIDAYS"),
    );
    const rows = properAgentDirectory([
      {
        id: "dup-1",
        name: "Amazing Dragon Holiday",
        code: "A-1ef3c1bb",
        creditLimit: 0,
      },
      {
        id: "canon",
        name: "Amazing Dragon Holidays",
        code: "ADH",
        creditLimit: 100000,
      },
      {
        id: "dup-2",
        name: "AMAZING DRAGON HOLIDAYS",
        code: "AMAZING DRAGON HOLIDAYS",
        creditLimit: 0,
      },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.id, "canon");
    assert.equal(formatAgentPickerLabel(rows[0]!), "Amazing Dragon Holidays (ADH)");
  });

  it("keeps AD Tours distinct from AD-Atlas", () => {
    const rows = properAgentDirectory([
      { id: "ad", name: "AD Tours & Travels", code: "AD" },
      { id: "atlas", name: "AD-Atlas Discovery Gateways", code: "ATLAS" },
    ]);
    assert.deepEqual(
      rows.map((r) => r.id),
      ["ad", "atlas"],
    );
  });
});
