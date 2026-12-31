import type { SpecInput } from "./types";

// Declarations (including simultaneous use) and headings stay the same when
// modifiers or their on/off commands change. Absolute line numbers do not.
function visitRows(text: string, visit: (scope: string, start: number, line: string) => void) {
  let section = "",
    scope = "",
    start = 0;
  for (const row of text.split("\n")) {
    const line = row.trim();
    if (line.startsWith("### ")) section = scope = line;
    else if (!line) scope = section;
    else if (line.includes("を使用。") || line === "メジャーアクションで武器攻撃を行う。")
      scope = section + "\n" + line;
    else visit(scope, start, line);
    start += row.length + 1;
  }
}

/** Keep only one-to-one matches for editing the expression before a caption.
 * Renamed, removed or ambiguous lines need review. Never rewrite the palette. */
export function editedFormulas(input: SpecInput): Map<string, string> {
  const result = new Map<string, string>();
  if (!input.edited.size) return result;
  const { text, ranges } = input.generator.prepared;
  const originals = new Map(ranges.map((r) => [r.start, r.id]));
  const scopes = new Map<string, Map<string, string | undefined>>();
  visitRows(text, (scope, start, line) => {
    const id = originals.get(start);
    if (!id) return;
    const caption = /^(?:\{[^{}]+\}|[^{}\s])+\s+(.+)$/.exec(line)?.[1];
    if (!caption) return;
    const labels = scopes.get(scope) ?? new Map<string, string | undefined>();
    labels.set(caption, labels.has(caption) || !input.edited.has(id) ? undefined : id);
    scopes.set(scope, labels);
  });

  const seen = new Set<string>();
  visitRows(input.palette, (scope, _start, line) => {
    const labels = scopes.get(scope);
    if (!labels) return;
    for (const [caption, id] of labels) {
      if (!id || !line.endsWith(caption)) continue;
      const prefix = line.slice(0, -caption.length);
      if (!/\s$/.test(prefix)) continue;
      // Only identify a roll here. The roll resolver checks its syntax and references.
      const formula = prefix
        .trim()
        .normalize("NFKC")
        .replace(/\{[^{}]+\}/g, "0");
      if (!/^[+−-]?(?:[0-9(]|c\()[\d.()d+\-*×÷/−\s]*(?:>=\s*(?:\?|[-+]?\d+))?$/i.test(formula))
        continue;
      if (seen.has(id)) result.delete(id);
      else result.set(id, line);
      seen.add(id);
    }
  });
  return result;
}
