export const compact = (s: string) => s.normalize("NFKC").replace(/\s/g, "").replace(/〜/g, "~");
export function samePartner(reference: string, name: string): boolean {
  const ref = compact(reference),
    actual = compact(name);
  if (ref === actual) return true;
  if (!ref.endsWith(":~~")) return false;
  return actual === ref.slice(0, -3) || actual.startsWith(ref.slice(0, -2));
}

// Keep quoted effects and parenthetical examples whole, even when they contain periods.
export function sentences(effect: string): string[] {
  const parts: string[] = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i < effect.length; i++) {
    const ch = effect[i];
    if ("「『（(".includes(ch)) depth++;
    else if (depth && "」』）)".includes(ch)) depth--;
    if (depth === 0 && ch === "。") {
      parts.push(effect.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < effect.length) parts.push(effect.slice(start));
  return parts;
}

// Only a complete affirmative sentence can repeat the declaration. A qualifier,
// another skill, a prohibition or an instruction inside a quote must survive.
export function timingReferences(sentence: string): string[] {
  const match =
    /^(《[^《》]+》(?:(?:や|か|または|もしくは)《[^《》]+》)*)(?:(?:の使用)?と|を)同時に使用(?:する)?。?$/.exec(
      compact(sentence),
    );
  return match ? [...sentence.matchAll(/《([^》]+)》/g)].map((m) => m[1].trim()) : [];
}
