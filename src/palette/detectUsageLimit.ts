import { normalizeEffect } from "../calculation/expression";
import type { YtSkill } from "../ytsheet/types";
import { isUsageModifier } from "./usageOverrides";

export type UsageLimit = { scope: "scene" | "scenario"; max: number; sourceText: string } | null;

const limit = /(シーン|シナリオ)\s*\[?\s*(?:SL(?:\s*\+\s*(\d+))?|(\d+))\s*\]?\s*回/g;

export function detectUsageLimit(skill: YtSkill): UsageLimit {
  if (isUsageModifier(skill)) return null;
  // Keep short restrictions in the declaration. If several periods apply,
  // only the scene limit is tracked. A passive may quote another skill's limit.
  const usage = normalizeEffect(skill.usage);
  const explicit = [...usage.matchAll(limit)];
  let match: RegExpMatchArray | undefined = explicit[0];
  if (!skill.strategy && explicit.length > 1)
    match = explicit.find((m) => m[1] === "シーン") ?? match;
  if (
    !match &&
    (skill.strategy ||
      (!/パッシブ/.test(skill.timing) && !/(ラウンド|プロセス|防御中)[^。]*回/.test(usage)))
  )
    match = normalizeEffect(skill.rewrite?.own ?? skill.effect).matchAll(limit).next().value;
  if (!match) return null;
  const scope = match[1] === "シーン" ? "scene" : "scenario";
  const max = match[3] ? Number(match[3]) : skill.level + Number(match[2] ?? 0);
  if (!Number.isSafeInteger(max) || max <= 0) return null;
  return { scope, max, sourceText: match[0] };
}
