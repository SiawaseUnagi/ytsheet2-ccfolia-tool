import { normalizeEffect } from "../calculation/expression";
import type { YtSkill } from "../ytsheet/types";

type Rule = {
  modifier: string;
  target: string;
  scope: "シーン" | "シナリオ";
  original: number;
  maximum: number | "SL+1";
  removeDuel?: boolean;
};

// The changing skill's SL, not the changed skill's SL, sets a variable maximum.
// The two guild supports apply only when the support itself exists on this sheet.
const rules: Rule[] = [
  { modifier: "プリペアード", target: "パリペイティア", scope: "シーン", original: 1, maximum: 2 },
  {
    modifier: "フェイタルバスター",
    target: "グランドバスター",
    scope: "シーン",
    original: 1,
    maximum: "SL+1",
  },
  {
    modifier: "チェンジデスティニー",
    target: "運命の手",
    scope: "シナリオ",
    original: 1,
    maximum: 2,
  },
  { modifier: "ムーブオーダー", target: "陣形", scope: "シナリオ", original: 3, maximum: 4 },
  {
    modifier: "アーツ：クラン",
    target: "スタイル：クラン",
    scope: "シーン",
    original: 1,
    maximum: "SL+1",
    removeDuel: true,
  },
];
const key = (name: string) => normalizeEffect(name).replace(/\s/g, "");

const modifierNames = new Set(rules.map((r) => key(r.modifier)));

export function isUsageModifier(skill: YtSkill): boolean {
  return !skill.strategy && modifierNames.has(key(skill.name));
}

/** Resolve once, before both the token and palette are built. Do not edit the raw sheet. */
export function applyUsageOverrides(skills: YtSkill[], warnings: string[]): YtSkill[] {
  const byName = new Map<string, YtSkill[]>();
  for (const skill of skills) {
    if (skill.strategy || skill.level <= 0) continue;
    const name = key(skill.name);
    const list = byName.get(name) ?? [];
    list.push(skill);
    byName.set(name, list);
  }
  const changes = new Map<YtSkill, YtSkill>();
  for (const rule of rules) {
    const modifiers = byName.get(key(rule.modifier));
    if (!modifiers) continue;
    const targets = byName.get(key(rule.target));
    const label = `《${rule.modifier}》による《${rule.target}》の使用回数変更`;
    if (!targets) {
      warnings.push(`${label}は、対象がスキル欄にないため宣言文にのみ残します。`);
      continue;
    }
    const modifier = modifiers[0],
      target = targets[0];
    if (modifiers.length !== 1 || targets.length !== 1 || !Number.isSafeInteger(modifier.level)) {
      warnings.push(`${label}は、対象やSLが一意に定まらないため手動で確認してください。`);
      continue;
    }
    const count = rule.maximum === "SL+1" ? modifier.level + 1 : rule.maximum;
    const usage = `${rule.scope}${count}回`;
    const base = `${rule.scope}${rule.original}回`;
    const old = key(target.usage);
    // Preserve hand-written exceptions. Arts: Clan explicitly replaces the
    // complete original condition, including its duel-only requirement.
    if (
      old &&
      old !== "―" &&
      old !== "-" &&
      old !== base &&
      old !== usage &&
      !(rule.removeDuel && old === "決戦、" + base)
    ) {
      warnings.push(
        `${label}は、キャラシの使用条件「${target.usage}」を優先しました。変更後の条件は「${usage}」です。`,
      );
      continue;
    }
    let effect = target.effect;
    if (rule.modifier === "フェイタルバスター") {
      effect = effect.replace(
        /このスキルの使用後に(《エンハンスブレス[：:][~～]+》)は解除される。/u,
        "《フェイタルバスター》により、$1は解除されない。",
      );
    }
    changes.set(target, { ...target, usage, effect, usageChangedBy:modifier.name });
  }
  return skills.map((s) => changes.get(s) ?? s);
}
