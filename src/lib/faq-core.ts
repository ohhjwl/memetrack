/** Pure helpers for the Help page (tests import this file directly). */

export type Faq = { id: string; q: string; a: string[] };
export type FaqSection = { id: string; title: string; items: Faq[] };

/** Case-insensitive match on question and answer text. */
export function searchFaq(sections: FaqSection[], query: string): FaqSection[] {
  const q = query.trim().toLowerCase();
  if (!q) return sections;
  const words = q.split(/\s+/);
  return sections
    .map((s) => ({ ...s, items: s.items.filter((item) => words.every((w) => `${item.q} ${item.a.join(" ")}`.toLowerCase().includes(w))) }))
    .filter((s) => s.items.length > 0);
}

/** schema.org FAQPage for search engines. */
export function faqJsonLd(sections: FaqSection[]): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: sections.flatMap((s) =>
      s.items.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a.join(" ") } })),
    ),
  }).replace(/</g, "\\u003c");
}
