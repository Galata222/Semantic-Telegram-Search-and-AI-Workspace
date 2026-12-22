/**
 * Split `text` into alternating plain / match segments for UI highlighting.
 * Matching is case-insensitive; longer terms are preferred to avoid
 * fragmenting overlapping hits.
 */
export function highlightTerms(
  text: string,
  terms: string[],
): Array<{ text: string; match: boolean }> {
  const unique = [...new Set(terms.map((t) => t.trim()).filter((t) => t.length > 0))]
    .sort((a, b) => b.length - a.length);
  if (unique.length === 0 || !text) return [{ text, match: false }];

  const escaped = unique.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "giu");
  const parts = text.split(re);
  if (parts.length === 1) return [{ text, match: false }];

  const lowerTerms = new Set(unique.map((t) => t.toLowerCase()));
  return parts
    .filter((p) => p.length > 0)
    .map((p) => ({ text: p, match: lowerTerms.has(p.toLowerCase()) }));
}
