import assert from "node:assert/strict";
import test from "node:test";
import { agentCardCode, exactAgentMatch, fastBookProfileFor, filterPickerAgents } from "./agent-picker";

const agents = [
  { id: "1", name: "Druk Asia Tours", code: "DAT", rateCardId: "c1" },
  { id: "2", name: "Yangphel Adventure Travel", code: "YAT", rateCardId: "c2" },
  { id: "3", name: "Bhutan Asia Holidays Pvt Ltd", code: "A-1f2e3d", rateCardId: "c1" },
];

test("FastBook defaults to agent unless the prefill says walk-in or direct", () => {
  assert.equal(fastBookProfileFor(undefined), "agent");
  assert.equal(fastBookProfileFor("agent"), "agent");
  assert.equal(fastBookProfileFor("walk_in"), "walk_in");
  assert.equal(fastBookProfileFor("direct"), "corporate");
  assert.equal(fastBookProfileFor("ota"), "corporate");
});

test("empty query lists agents; prefix beats substring", () => {
  assert.equal(filterPickerAgents(agents, "").length, 3);
  assert.deepEqual(filterPickerAgents(agents, "asia").map((a) => a.id), ["3", "1"]);
  assert.deepEqual(filterPickerAgents(agents, "dr").map((a) => a.id), ["1"]);
  assert.deepEqual(filterPickerAgents(agents, "venture").map((a) => a.id), ["2"]);
  assert.deepEqual(filterPickerAgents(agents, "yat").map((a) => a.id), ["2"]);
  assert.deepEqual(filterPickerAgents(agents, "zzz"), []);
});

test("exact agency match ignores Pvt Ltd / holidays noise", () => {
  assert.equal(exactAgentMatch(agents, "bhutan asia holiday")?.id, "3");
  assert.equal(exactAgentMatch(agents, "Druk Asia"), null);
  assert.equal(exactAgentMatch(agents, "  "), null);
});

test("agent card code is short, clean and unique", () => {
  assert.equal(agentCardCode("Druk Asia Tours Pvt Ltd", []), "DRUKASIA");
  assert.equal(agentCardCode("Druk Asia Tours", ["drukasia"]), "DRUKASIA2");
  assert.equal(agentCardCode("!!!", []), "AGENT");
});
