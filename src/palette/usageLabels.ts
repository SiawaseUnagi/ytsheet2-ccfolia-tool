import type { YtSkill } from "../ytsheet/types";
import { detectUsageLimit } from "./detectUsageLimit";
import { RESERVED_FLAG_LABELS } from "../resources/labels";
import { singleLineText } from "../utils/normalizeText";

// Keep existing status names stable unless they would spend another resource.
export function assignUsageLabels(
  skills: YtSkill[],
  raw: Record<string, unknown>,
  warnings: string[],
) {
  const used = new Set(RESERVED_FLAG_LABELS);
  for (const field of Object.keys(raw))
    if (/^unitStatus\d+Label$/.test(field)) used.add(singleLineText(raw[field]));
  const names = new Map<string, number>();
  for (const s of skills) names.set(s.name, (names.get(s.name) ?? 0) + 1);
  for (const s of skills) {
    if (!detectUsageLimit(s)) continue;
    const caption = singleLineText(s.source ?? "").replace(
      /[\s{}｛｝\\=＝,+\-/|<>:*\u0000-\u001f\u007f]/g,
      "",
    );
    const distinct = (names.get(s.name) ?? 0) > 1;
    if (!distinct && !used.has(s.name)) {
      used.add(s.name);
      continue;
    }
    const base = s.name + "_" + (distinct && caption ? caption : "回数");
    let label = base;
    for (let i = 2; used.has(label) || names.has(label); i++) label = base + "_" + i;
    used.add(label);
    s.usesLabel = label;
    warnings.push(`《${s.name}》の回数は他の項目と区別して「${label}」で管理します。`);
  }
}
