import type { Modifier, RollKind, RollTarget } from "./analysis";
import { normalizeEffect } from "./expression";
import type { YtSkill } from "../ytsheet/types";

export type SupportRole = "reduction" | "increase";
export type EffectScope = {
  roles?: SupportRole[];
  names?: string[];
  magicAttackOnly?: boolean;
  categories?: string[];
  summoner?: boolean;
  needsMagicCheck?: boolean;
  selfOnly?: boolean;
  timing?: string;
};

export function relevantBonus(text: string): boolean {
  return /(?:ダメージ|回復|判定|ダイスロール|エネミー識別|効果[」』]?|軽減量|増加量)[^。]*に\s*[+\-]/.test(
    normalizeEffect(text),
  );
}

// Older sheets can omit the classification even when the skill always succeeds.
export function skillCategory(skill: YtSkill): string {
  const category = normalizeEffect(skill.category || "").trim();
  if (category && !/^[―ー\-]+$/.test(category)) return category;
  const check = /魔術|錬金術|呪歌/.exec(skill.judge)?.[0];
  if (check) return check;
  if (skill.strategy) return "";
  if (/^(プロテクション|サモン[:：]アラクネ|チェックメイト)$/.test(skill.name)) return "魔術";
  return skill.name === "ディスコード" ? "呪歌" : "";
}

const targetKinds = /ダメージ(?:軽減|増加)|軽減量|増加量|[HM]P回復|魔法攻撃/;
const restrictedToRecipient =
  /受け(?:る|た|ている)(?:[HM]P回復|ダメージ(?:軽減|増加))|(?:あなた|所持者|装備者)への(?:[HM]P回復|ダメージ)|(?:軽減|増加|回復)の対象[にと]な|(?:軽減|増加|回復)[^。]*効果を受け|あなた以外が使用/;

// undefined leaves ordinary attack and check modifiers to their existing parsers.
// null identifies effects which should not be applied to the caster's rolls.
export function effectModifier(
  prefix: string,
  full: string,
  preceding: string,
): Partial<Modifier> | null | undefined {
  const end = prefix.trim().replace(/[「」『』]/g, "");
  if (!/(?:効果|軽減量|増加量|回復量|ダメージ軽減|ダメージ増加|回復する【?[HM]P】?の値)$/.test(end))
    return;
  const context = preceding.split("。").slice(-4).join("。") + prefix;
  const direct = end.replace(/\([^()]*\)/g, "");
  const named =
    /((?:《[^》]+》(?:と|や|、|および|及び)?)+)(?:の効果|で回復する【?[HM]P】?の値)$/.exec(direct);
  const names = named ? [...named[1].matchAll(/《([^》]+)》/g)].map((m) => m[1]) : [];
  const scope =
    /その(?:スキル|パワー|アイテム|効果)|選択したスキル/.test(end) && !targetKinds.test(end)
      ? context
      : end;
  if (!names.length && !targetKinds.test(scope)) return;
  if (restrictedToRecipient.test(context) || /受ける|受けた|受けて/.test(end)) return null;
  if (/アイテム/.test(scope) && !/スキル|パワー|魔術|錬金術|呪歌/.test(scope) && !names.length)
    return null;
  const kinds: RollKind[] = [];
  const roles: SupportRole[] = [];
  if (/ダメージ軽減|軽減量/.test(scope)) roles.push("reduction");
  if (/ダメージ増加|ダメージの増加量/.test(scope)) roles.push("increase");
  if (names.length) {
    if (/回復する/.test(end)) kinds.push(/HP/.test(end) ? "hpHeal" : "mpHeal");
    else kinds.push("hpHeal", "mpHeal", "effect", "damage");
  } else {
    if (/HP回復/.test(scope)) kinds.push("hpHeal");
    if (/MP回復/.test(scope)) kinds.push("mpHeal");
    if (roles.length) kinds.push("effect");
    if (/魔法攻撃|攻撃、/.test(scope)) kinds.push("damage");
  }
  if (!kinds.length) return;
  const categories = [
    ...new Set(
      [...context.matchAll(/分類:\s*([魔術錬金呪歌、]+)/g)].flatMap((m) =>
        m[1].split("、").filter(Boolean),
      ),
    ),
  ];
  if (!categories.length && /行な?う魔術|魔術に有効|魔術の効果/.test(context))
    categories.push("魔術");
  const summoner = /サモナーのスキル/.test(scope);
  const timing = /タイミング:([^」』、。]+)/.exec(context)?.[1]?.replace(/アクション$/, "");
  return {
    kinds,
    effectScope: {
      roles: roles.length ? roles : undefined,
      magicAttackOnly: /魔法攻撃/.test(scope),
      names: names.length ? names : undefined,
      categories: categories.length ? categories : undefined,
      summoner,
      timing,
      needsMagicCheck: /魔術判定の?直前|判定:自動成功[」』]?以外/.test(context),
      selfOnly: /対象:自身/.test(context),
    },
    magicOnly: !summoner && categories.length === 1 && categories[0] === "魔術",
    diceOnly: /効果をダイスで求め|ダイスで効果を求め|ダイスで求める効果/.test(context),
    ...(/選択した|選択する|いずれか/.test(full) ? { manualOnly: true } : {}),
  };
}

export function matchesEffect(scope: EffectScope, t: RollTarget): boolean {
  if (!t.skillName) return false;
  if (t.kind === "damage" && scope.magicAttackOnly && t.attack !== "magic") return false;
  if (scope.names && !scope.names.some((n) => normalizeEffect(n) === normalizeEffect(t.skillName!)))
    return false;
  if (
    t.kind === "effect" &&
    scope.roles &&
    (!t.supportRole || !scope.roles.includes(t.supportRole))
  )
    return false;
  if (scope.needsMagicCheck && !/魔術/.test(t.skillJudge || "")) return false;
  if (scope.selfOnly && t.recipient !== "自身") return false;
  if (scope.timing && !t.skillTiming?.includes(scope.timing)) return false;
  if (scope.summoner && t.skillSource?.includes("サモナー")) return true;
  if (scope.categories)
    return scope.categories.some((c) => (c === "魔術" ? t.magic : t.category?.includes(c)));
  return !scope.summoner;
}
