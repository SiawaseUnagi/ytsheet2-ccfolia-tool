// Bound to the parsed snapshot, not persisted with the original sheet.
// An inventory row for a piece of gear is not evidence that it is equipped.
const ownedGear = new WeakMap<Record<string, unknown>, Set<number>>();

export function markOwnedGear(raw: Record<string, unknown>, line: number) {
  let lines = ownedGear.get(raw);
  if (!lines) {
    lines = new Set<number>();
    ownedGear.set(raw, lines);
  }
  lines.add(line);
}

export function isOwnedGear(raw: Record<string, unknown>, line: number) {
  return ownedGear.get(raw)?.has(line) ?? false;
}
