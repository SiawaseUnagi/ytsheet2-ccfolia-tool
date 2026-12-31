import { declaredVariant } from "../palette/document";
import type { Modifier } from "./analysis";
import type { Selection, TrackedPalette } from "./palette";

type Line = { text: string; start: number; end: number };
function linesOf(text: string): Line[] {
  let start = 0;
  return text.split("\n").map(line => {
    const row = { text: line, start, end: start + line.length };
    start += line.length + 1;
    return row;
  });
}
function declaredSkill(line: string): string | undefined {
  const used = line.indexOf("を使用。");
  if (used >= 0) return /《([^》]+)》\d+$/.exec(line.slice(0, used))?.[1];
  return /^《([^》]+)》\d+\s*\//.exec(line)?.[1];
}
function declarationMatches(line: string, modifier: Modifier): boolean {
  if (modifier.level !== undefined) {
    const first = declaredSkill(line);
    if (!first) return false;
    const second = declaredVariant(line, first);
    if (modifier.variantName) return first === modifier.source && second === modifier.variantName;
    return first === modifier.source || second === modifier.source;
  }
  const used = line.indexOf("を使用。");
  if (used >= 0 && line.slice(0,used).includes("「"+modifier.source+"」の効果")) return true;
  if (used >= 0 && line.slice(0, used).endsWith(`で${modifier.source}`)) return true;
  return ["右手", "左手", "頭部", "胴部", "補助防具", "装身具"].some(slot => line.startsWith(`${slot}：${modifier.source}。`));
}
function isDeclaration(line: string): boolean {
  return declaredSkill(line) !== undefined || /を使用。/.test(line)
    || /^(?:右手|左手|頭部|胴部|補助防具|装身具)：/.test(line);
}
/** Add generated controls without marking unrelated formula ranges as hand edits. */
function insert(tracker: TrackedPalette, at: number, value: string): void {
  for (const range of tracker.ranges) {
    if (range.edited) continue;
    if (range.start >= at) { range.start += value.length; range.end += value.length; }
    else if (range.end > at) range.edited = true;
  }
  tracker.text = tracker.text.slice(0, at) + value + tracker.text.slice(at);
}
function addAtLineEnd(tracker: TrackedPalette, line: Line, commands: string[]): void {
  if (commands.length) insert(tracker, line.end, `\n${commands.join("\n")}`);
}
const sceneHeading = "### ■シーン終了時リセット";
function resetsWithScene(modifier: Modifier): boolean {
  return modifier.level !== undefined && /シーン終了まで持続/.test(modifier.effect);
}
/** Add local on/off commands only for selected flag-mode modifiers. Additions are
 * idempotent; deselection never deletes the user's text or resource counters. */
export function ensureFlagCommands(tracker: TrackedPalette, selections: Selection[]): void {
  const unique = new Map<string, { modifier: Modifier; flag: string }>();
  for (const selection of selections) {
    if (!selection.flag || /[\r\n{}]/.test(selection.flag)) continue;
    const key = JSON.stringify([selection.modifier.level === undefined ? "item" : "skill", selection.modifier.source, selection.flag]);
    unique.set(key, { modifier: selection.modifier, flag: selection.flag });
  }
  for (const { modifier, flag } of unique.values()) {
    const commands = [`:${flag}=1`, `:${flag}=0`];
    // Match the lifecycle of the local controls, including aliases. A separate
    // use counter always keeps its own reset (e.g. :skill=max).
    if (resetsWithScene(modifier)) {
      const rows = linesOf(tracker.text), start = rows.findIndex(r => r.text === sceneHeading);
      if (start >= 0) {
        let end = start + 1;
        while (end < rows.length && !rows[end].text.startsWith("### ")) end++;
        const block = rows.slice(start + 1, end).filter(r => r.text.trim());
        if (!block.some(r => r.text.trim() === commands[1]))
          addAtLineEnd(tracker, block[block.length - 1] ?? rows[start], [commands[1]]);
      }
    }
    const rows = linesOf(tracker.text);
    const anchors = rows.map((row, index) => ({ row, index })).filter(({ row }) => declarationMatches(row.text, modifier));
    if (anchors.length) {
      // Work backwards so earlier declaration positions do not shift.
      for (const { row, index } of anchors.reverse()) {
        let end = index + 1;
        while (end < rows.length && rows[end].text !== "" && !rows[end].text.startsWith("### ") && !isDeclaration(rows[end].text)) end++;
        const block = rows.slice(index + 1, end);
        const missing = commands.filter(command => !block.some(r => r.text.trim() === command));
        if (!missing.length) continue;
        const existing = block.filter(r => commands.includes(r.text.trim()));
        if (existing.length) { addAtLineEnd(tracker, existing[existing.length - 1], missing); continue; }
        let after = row;
        for (const next of block) {
          // Costs precede switches; target input and rolls remain afterwards.
          if (!/^:[^\n]+-[0-9]+$/.test(next.text.trim())) break;
          after = next;
        }
        addAtLineEnd(tracker, after, missing);
      }
      continue;
    }
    // A carried passive item might not have a declaration. Keep its controls
    // together before resets, rather than inventing a use timing for the item.
    const heading = "### ■補正フラグ";
    const current = linesOf(tracker.text), start = current.findIndex(r => r.text === heading);
    if (start >= 0) {
      let end = start + 1;
      while (end < current.length && !current[end].text.startsWith("### ")) end++;
      const block = current.slice(start + 1, end);
      const missing = commands.filter(command => !block.some(r => r.text.trim() === command));
      const filled = block.filter(r => r.text.trim());
      addAtLineEnd(tracker, filled[filled.length - 1] ?? current[start], missing);
    } else {
      const boundary = current.find(r => /^### ■(?:シーン|シナリオ).*リセット/.test(r.text));
      if (boundary) insert(tracker, boundary.start, `${heading}\n${commands.join("\n")}\n\n`);
      else insert(tracker, tracker.text.length, `${tracker.text.endsWith("\n\n") ? "" : tracker.text.endsWith("\n") ? "\n" : "\n\n"}${heading}\n${commands.join("\n")}`);
    }
  }
}

/** Remove only exact generated switches in their source blocks. A user's other
 * commands remain visible, so callers can retain a flag that is still in use. */
export function removeFlagCommands(tracker: TrackedPalette, selections: Selection[]): void {
  const rows = linesOf(tracker.text), removed = new Set<number>();
  for (const { modifier, flag } of selections) {
    if (!flag) continue;
    const commands = new Set([`:${flag}=1`, `:${flag}=0`]);
    for (let index = 0; index < rows.length; index++) {
      if (declarationMatches(rows[index].text, modifier)) {
        let end = index + 1;
        while (end < rows.length && rows[end].text !== "" && !rows[end].text.startsWith("### ") && !isDeclaration(rows[end].text)) end++;
        for (let next = index + 1; next < end; next++)
          if (commands.has(rows[next].text.trim())) removed.add(next);
      }
      if (rows[index].text === sceneHeading && resetsWithScene(modifier)) {
        for (let next = index + 1; next < rows.length && !rows[next].text.startsWith("### "); next++)
          if (rows[next].text.trim() === `:${flag}=0`) removed.add(next);
      }
      if (rows[index].text === "### ■補正フラグ") {
        for (let next = index + 1; next < rows.length && !rows[next].text.startsWith("### "); next++)
          if (commands.has(rows[next].text.trim())) removed.add(next);
      }
    }
  }
  // Do not leave an empty generated controls section, or remove a section with notes.
  for (let index = 0; index < rows.length; index++) if (rows[index].text === "### ■補正フラグ") {
    let end = index + 1;
    while (end < rows.length && !rows[end].text.startsWith("### ")) end++;
    if (rows.slice(index + 1, end).every((row, offset) => removed.has(index + 1 + offset) || !row.text.trim()))
      for (let next = index; next < end; next++) removed.add(next);
  }
  for (const index of [...removed].sort((a, b) => b - a)) {
    const start = rows[index].start, end = Math.min(rows[index].end + 1, tracker.text.length), shift = end - start;
    for (const range of tracker.ranges) {
      if (range.edited) continue;
      if (range.start >= end) { range.start -= shift; range.end -= shift; }
      else if (range.end > start) range.edited = true;
    }
    tracker.text = tracker.text.slice(0, start) + tracker.text.slice(end);
  }
}
