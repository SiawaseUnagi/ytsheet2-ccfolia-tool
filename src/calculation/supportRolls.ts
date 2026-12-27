import type { YtSkill } from "../ytsheet/types";
import type { Review } from "./analysis";
import { leadingAmount, normalizeEffect, type Amount } from "./expression";

type SupportRoll = { role: "reduction" | "increase"; amount: Amount };

/** A reduction is rolled as a positive amount. Only the recipient subtracts it. */
export function supportRolls(skill: YtSkill, reviews: Review[]): SupportRoll[] {
  if (/パッシブ|アイテム/.test(skill.timing)) return [];
  // A quoted action may be an example, or granted to a different skill.
  const effect = normalizeEffect(skill.effect).replace(/「[^「」]*」/g, "「」");
  if (
    /《[^》]+》の(?:効果(?!中|を受け)|ダメージ)|効果を[^。]*変更|たとえば|例えば|一例/.test(effect)
  )
    return [];

  // An action declaration ends here. "ダメージ軽減を行なうスキルの効果に…" describes a modifier.
  const reduce = /ダメージ軽減(?:を行な?う)?(?=\s*(?:。|$))/.test(effect);
  const increase = /ダメージ増加(?:を行な?う)?(?=\s*(?:。|$))/.test(effect);
  const beforeRoll = /(?:DR|ダメージロール)の?直前/.test(skill.timing);
  const ownAttack = /^自身/.test(skill.target) || /あなたが行な?う[^。]*攻撃/.test(effect);
  // Ongoing bonuses to the user's attacks already belong to those attack formulas.
  const boost = increase && (!ownAttack || (beforeRoll && !/持続|終了まで/.test(effect)));
  if (!reduce && !boost && !effect.includes("受ける")) return [];

  const rolls: SupportRoll[] = [];
  let unresolved = false;
  for (const sentence of effect.split("。")) {
    for (const match of sentence.matchAll(/ダメージ[にを]\s*([+-])\s*/g)) {
      const role = match[1] === "-" ? "reduction" : "increase";
      const prefix = sentence.slice(0, match.index);
      if (role === "increase") {
        if (!boost) continue;
      } else if (
        !reduce &&
        !/受ける/.test(prefix) &&
        !/ダメージを受ける(?:DR|ダメージロール)/.test(effect)
      ) {
        continue;
      }

      const value = leadingAmount(sentence.slice(match.index! + match[0].length), skill.level);
      if (
        !value ||
        !/^点?(?:(?:する|させる)(?=$|[、,(\s])|し[、,]|$)/.test(value.rest) ||
        /につき|ごとに|あたり/.test(prefix) ||
        /^-/.test(value.amount.dice) ||
        /^-/.test(value.amount.fixed) ||
        (value.amount.dice === "0" && value.amount.fixed === "0")
      ) {
        unresolved = true;
        continue;
      }
      rolls.push({ role, amount: value.amount });
    }
  }
  if (unresolved || rolls.length > 1) {
    reviews.push({
      source: skill.name,
      reason: unresolved
        ? "軽減量・増加量を確定できません。消費数や参照する値を確認してください。"
        : "軽減量・増加量の式が複数あるため、どれを使うか確認してください。",
      effect: skill.effect,
    });
    return [];
  }
  return rolls;
}
