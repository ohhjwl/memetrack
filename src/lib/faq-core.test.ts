import { test } from "node:test";
import assert from "node:assert/strict";
import { faqJsonLd, searchFaq, type FaqSection } from "./faq-core.ts";

const sections: FaqSection[] = [
  { id: "a", title: "A", items: [{ id: "fee", q: "What is the fee?", a: ["0.5% on wallet swaps."] }, { id: "keys", q: "Do you hold keys?", a: ["No."] }] },
  { id: "b", title: "B", items: [{ id: "paper", q: "Is paper free?", a: ["Yes, $10,000 to start."] }] },
];

test("empty query returns everything", () => {
  assert.equal(searchFaq(sections, "  ").length, 2);
});

test("every word must match question or answer, any case", () => {
  const r = searchFaq(sections, "WALLET fee");
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].items.map((i) => i.id), ["fee"]);
  assert.equal(searchFaq(sections, "fee paper").length, 0);
});

test("sections with no hits drop out", () => {
  const r = searchFaq(sections, "10,000");
  assert.deepEqual(r.map((s) => s.id), ["b"]);
});

test("json-ld is a FAQPage and escapes <", () => {
  const ld = faqJsonLd([{ id: "x", title: "X", items: [{ id: "s", q: "</script>?", a: ["a", "b"] }] }]);
  assert.ok(!ld.includes("</script>"));
  const parsed = JSON.parse(ld);
  assert.equal(parsed["@type"], "FAQPage");
  assert.equal(parsed.mainEntity[0].acceptedAnswer.text, "a b");
});
