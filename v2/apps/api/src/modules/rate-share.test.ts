import assert from "node:assert/strict";
import { test } from "node:test";
import { maskContact, mouContactMatches, previewHtml } from "./rate-share.js";

test("MoU contact: email must match exactly, phone by 6+ trailing digits", () => {
  const onFile = "+975 17 123 456 bookings@soultrip.bt";
  assert.equal(mouContactMatches("bookings@soultrip.bt", onFile), true);
  assert.equal(mouContactMatches("BOOKINGS@soultrip.bt ", onFile), true);
  assert.equal(mouContactMatches("bookings@soultrip", onFile), false);
  assert.equal(mouContactMatches("17123456", onFile), true);
  assert.equal(mouContactMatches("123", onFile), false);
  assert.equal(mouContactMatches("17999999", onFile), false);
  assert.equal(mouContactMatches("anything", ""), false);
});

test("contact hint never reveals the full email or phone", () => {
  assert.equal(maskContact("bookings@soultrip.bt"), "bo***@soultrip.bt");
  assert.equal(maskContact("+975 17 123 456"), "•••3456");
  assert.equal(maskContact(""), "on file with the hotel");
});

test("link preview escapes tenant text and carries og tags", () => {
  const html = previewHtml({
    title: `Lobesa <Resort> · Rate sheet`,
    description: `Peak "EP"`,
    image: "https://desk.example.com/v1/brand/logo/x?v=1",
    url: "https://desk.example.com/r/AbCdEf1234",
    target: "/rates/s/AbCdEf1234",
  });
  assert.match(html, /<meta property="og:title" content="Lobesa &lt;Resort&gt; · Rate sheet">/);
  assert.match(html, /<meta property="og:description" content="Peak &quot;EP&quot;">/);
  assert.match(html, /og:image" content="https:\/\/desk\.example\.com\/v1\/brand\/logo\/x\?v=1"/);
  assert.match(html, /url=\/rates\/s\/AbCdEf1234/);
  assert.doesNotMatch(html, /<Resort>/);
});
