import {
  effectModifier,
  matchesEffect,
  relevantBonus,
  skillCategory,
  type SupportRole,
  type EffectScope,
} from "./effectModifiers";
import { supportRolls } from "./supportRolls";
import { isRewriteText } from "../palette/effectRewrites";
import { skillFlagName } from "../palette/skillResources";
import { singleLineText } from "../utils/normalizeText";
import { checkModifierNames, matchesCheckNames } from "./checkNames";
import type { ParsedSheet, YtSkill } from "../ytsheet/types";
import { leadingAmount, normalizeEffect, type Amount } from "./expression";
import { directAttackKind, equipmentToggle, isBearUp } from "./attack";
import { readInventoryEffects } from "../items/inventoryEffects";

export type RollKind = "check" | "damage" | "hpHeal" | "mpHeal" | "hpSet" | "effect";
export type AttackKind = "weapon" | "melee" | "ranged" | "magic";
export type RollTarget = {
  id: string;
  title: string;
  kind: RollKind;
  base: Amount;
  suffix: string;
  skillName?: string;
  supportRole?: SupportRole;
  variantName?: string;
  category?: string;
  skillSource?: string;
  skillTiming?: string;
  skillJudge?: string;
  recipient?: string;
  attack?: AttackKind;
  magic?: boolean;
  judge?: string;
  attribute?: string;
  checkThreshold?: "?";
};
export type Modifier = {
  id: string;
  source: string;
  level?: number;
  effect: string;
  amount: Amount;
  kinds: RollKind[];
  effectScope?: EffectScope;
  variantName?: string;
  attack?: AttackKind;
  judge?: string;
  hitOnly?: boolean;
  magicOnly?: boolean;
  penetrationOnly?: boolean;
  diceOnly?: boolean;
  onlySkill?: string;
  attribute?: string;
  flag: string;
  conditional: boolean;
  condition: string;
  manualOnly?: boolean;
  origin?: "equipment" | "inventory";
};
export type Review = { source: string; reason: string; effect: string };
export type Analysis = { modifiers: Modifier[]; reviews: Review[] };

export function attackKind(skill: YtSkill): AttackKind | undefined {
  return skill.rewrite ? undefined : directAttackKind(skill);
}

export function skillRolls(skill: YtSkill, index: number, reviews: Review[]): RollTarget[] {
  const effect = normalizeEffect(skill.effect);
  if (skill.rewrite || /パッシブ|アイテム/.test(skill.timing)) return [];
  const targets: RollTarget[] = [];
  const attack = attackKind(skill);
  const category = skillCategory(skill);
  const add = (kind: RollKind, base: Amount, suffix: string, supportRole?: SupportRole) => {
    targets.push({
      id: `skill-${index}-${kind}-${targets.length}`,
      title: supportRole
        ? `《${skill.name}》 ダメージ${supportRole === "reduction" ? "軽減" : "増加"}`
        : suffix === skill.name
          ? `《${skill.name}》`
          : `《${skill.name}》 ${suffix}`,
      kind,
      base,
      suffix,
      skillName: skill.name,
      attack,
      supportRole,
      variantName: skill.variant?.via.name,
      category,
      skillSource: skill.source,
      skillJudge: skill.judge,
      skillTiming: skill.timing,
      recipient: skill.target,
      magic: /魔術/.test(category) || /魔術/.test(skill.judge) || (attack === "magic" && !category),
      attribute: /[〈<]([^〉>]+)[〉>]属性/.exec(suffix)?.[1],
    });
  };
  // HP restoration and setting HP after revival intentionally have separate kinds.
  const sharedResources = /(?:【)?(?:HP|MP)(?:】)?(?:と|、|および)(?:【)?(?:HP|MP)(?:】)?を/.test(
    effect,
  );
  if (sharedResources)
    reviews.push({
      source: skill.name,
      reason: "HPとMPを同時に回復する記載は、現時点では手動で式を確認してください。",
      effect: skill.effect,
    });
  for (const m of effect.matchAll(/(?:【)?(HP|MP)(?:】)?を\s*/g)) {
    if (sharedResources) continue;
    const value = leadingAmount(effect.slice(m.index! + m[0].length), skill.level);
    if (!value) continue;
    if (/^点?回復/.test(value.rest))
      add(
        m[1] === "HP" ? "hpHeal" : "mpHeal",
        value.amount,
        !skill.strategy && /消費したフェイト1点ごとに$/.test(effect.slice(0, m.index))
          ? `${m[1]}回復量（消費フェイト1点あたり）`
          : `${m[1]}回復量`,
      );
    else if (m[1] === "HP" && /^点?に(?:する|変更)/.test(value.rest))
      add("hpSet", value.amount, skill.name);
  }
  if (attack === "magic") {
    const m = /ダメージは\s*/.exec(effect);
    const value = m ? leadingAmount(effect.slice(m.index + m[0].length), skill.level) : null;
    if (value && /^(?:[（(]|となる|点|$)/.test(value.rest)) {
      const info = value.rest.split("。")[0];
      const attribute = /[〈<]([^〉>]+)[〉>]/.exec(info)?.[1];
      const suffix = /貫通/.test(info)
        ? "貫通ダメージ"
        : attribute
          ? `〈${attribute}〉属性魔法ダメージ`
          : "魔法ダメージ（属性要確認）";
      add("damage", value.amount, suffix);
    } else
      reviews.push({
        source: skill.name,
        reason: "魔法攻撃の基本ダメージを確定できません。式を手動で追加してください。",
        effect: skill.effect,
      });
  } else if (attack) {
    add("damage", { dice: "{攻撃ダイス}", fixed: "{攻撃力}" }, "{ダメージ属性}ダメージ");
  }
  if (!attack && targets.length === 0)
    for (const support of supportRolls(skill, reviews))
      add("effect", support.amount, skill.name, support.role);
  if (
    /(?:HP|MP).*回復|回復.*(?:HP|MP)/.test(effect) &&
    targets.every((t) => t.kind !== "hpHeal" && t.kind !== "mpHeal" && t.kind !== "hpSet")
  ) {
    if (!/回復[^。]*に\s*[+\-]/.test(effect))
      reviews.push({
        source: skill.name,
        reason: "回復量の式を確定できません。消費数・割合・上限などを確認してください。",
        effect: skill.effect,
      });
  }
  return targets;
}
function attackScope(text: string): AttackKind | undefined {
  if (/白兵攻撃/.test(text)) return "melee";
  if (/射撃攻撃/.test(text)) return "ranged";
  if (/魔法攻撃/.test(text)) return "magic";
  if (/武器(?:攻撃|を使用)/.test(text)) return "weapon";
  return undefined;
}
function classify(prefix: string, full: string, preceding: string): Partial<Modifier> | null {
  if (/(?:あらゆる|すべての|全ての)ダイスロール/.test(prefix)) {
    return { kinds: ["check", "damage", "hpHeal", "mpHeal", "hpSet", "effect"], diceOnly: true };
  }
  if (/(?:あらゆる|すべての|全ての|すべて|全て|全)判定/.test(prefix)) return { kinds: ["check"] };
  const effect = effectModifier(prefix, full, preceding);
  if (effect !== undefined) return effect;
  if (/回復/.test(prefix) && /効果|回復量|回復/.test(prefix)) {
    if (/受ける|受けた|受けて/.test(prefix)) return null;
    const hp = /HP/.test(prefix),
      mp = /MP/.test(prefix);
    return {
      kinds: hp && !mp ? ["hpHeal"] : mp && !hp ? ["mpHeal"] : ["hpHeal", "mpHeal"],
      magicOnly: /分類[:：]魔術/.test(full),
      diceOnly: /効果をダイスで求める/.test(full),
    };
  }
  if (/ダメージ/.test(prefix)) {
    // A damage trigger or damage type may precede a defence bonus or an
    // enemy debuff. Only attach the number to damage itself or an explicit
    // shared list such as 「ダメージと【物理防御力】に+2」.
    const subject = prefix.replace(/[\s「」『』]/g, "");
    if (!/ダメージ(?:ロール|の値|量)?(?:(?:と|や|、|,|および|及び)【[^】]+】)*$/.test(subject))
      return null;
    if (/受ける|軽減|HPロス/.test(prefix) || /ダメージ軽減/.test(full)) return null;
    return {
      kinds: ["damage"],
      attack: attackScope(prefix) ?? attackScope(full),
      penetrationOnly: /貫通ダメージ.*有効/.test(full),
    };
  }
  if (/判定|エネミー識別/.test(prefix)) {
    const names = checkModifierNames(prefix, preceding);
    if (!names.length) return null;
    const hitOnly = names.length === 1 && names[0] === "命中";
    return {
      kinds: ["check"],
      judge: hitOnly ? undefined : names.join("|"),
      hitOnly,
      attack: attackScope(prefix),
    };
  }
  return null;
}
type EffectSource = {
  name: string;
  level: number;
  timing: string;
  effect: string;
  usage: string;
  id: string;
  ownAttack?: AttackKind;
  skill?: YtSkill;
  origin?: "equipment" | "inventory";
  counted?: boolean;
};
export function analyzeModifiers(sheet: ParsedSheet): Analysis {
  const modifiers: Modifier[] = [],
    reviews: Review[] = [];
  const sources: EffectSource[] = sheet.skills.map((skill, index) => ({
    name: skill.name,
    level: skill.level,
    timing: skill.timing,
    effect: skill.effect,
    usage: skill.usage,
    ownAttack: attackKind(skill),
    skill,
    id: `skill-${index}`,
  }));
  for (const slot of ["HandR", "HandL", "Head", "Body", "Sub", "Other"]) {
    const name = singleLineText(sheet.raw[`armament${slot}Name`]);
    const effect = singleLineText(sheet.raw[`armament${slot}Note`]);
    if (name && effect)
      sources.push({
        name,
        level: 0,
        timing: "装備",
        effect,
        usage: "",
        id: `item-${slot}`,
        origin: "equipment",
      });
  }
  const inventory = readInventoryEffects(sheet.raw);
  reviews.push(...inventory.warnings);
  for (const item of inventory.items)
    sources.push({
      name: item.name,
      level: 0,
      timing: "所持品",
      effect: item.effect,
      usage: "",
      id: `inventory-${encodeURIComponent(item.name)}`,
      origin: "inventory",
      counted: item.counted,
    });
  for (const [index, extra] of (sheet.catalog?.extras ?? []).entries()) {
    sources.push({
      name: extra.name,
      level: 0,
      timing: "効果参照",
      effect: extra.effect,
      usage: "",
      id: "catalog-" + index,
      origin: "inventory",
    });
  }
  for (const source of sources) {
    if (source.skill && isBearUp(source.name)) continue;
    if (source.skill?.rewrite) {
      if (!source.skill.rewrite.handled)
        reviews.push({
          source: source.name,
          reason:
            "効果の変更先・適用条件を確認してください。変更文の中の数値は補正に含めていません。",
          effect: source.effect,
        });
      continue;
    }
    if (!source.skill?.strategy && isRewriteText(source.effect, source.timing)) continue;
    if (
      source.skill &&
      /あなたを対象に選択できない/.test(source.effect) &&
      /その判定に/.test(source.effect)
    )
      continue;
    const full = normalizeEffect(`${source.effect} ${source.usage}`);
    if (!relevantBonus(full)) continue;
    const hasEffectRoll =
      source.skill && skillRolls(source.skill, 0, []).some((t) => t.kind === "effect");
    if (/[{}\r\n]/.test(source.name)) {
      reviews.push({
        source: source.name,
        reason: "変数名として使えない文字を含むため手動で調整してください。",
        effect: source.effect,
      });
      continue;
    }
    if (
      /「効果」[をに]「.*」(?:に変更|を追加)/.test(full) ||
      /(?:《[^》]+》の(?:「?効果|ダメージ)|「効果」)[^。]*(?:変更|追加)|効果を[^。]*変更/.test(full)
    ) {
      reviews.push({
        source: source.name,
        reason: "別スキルの効果を書き換えるため、自動では加算しません。",
        effect: source.effect,
      });
      continue;
    }
    let found = false,
      offset = 0;
    const normalized = normalizeEffect(source.effect)
      .replace(/\[(筋力|器用|敏捷|知力|感知|精神|幸運)\]/g, "[【$1】]")
      .replace(
        /(?:装備者|所持者|使用者|あなた)の(?=【(?:筋力|器用|敏捷|知力|感知|精神|幸運)】[\])点。し、,])/g,
        "",
      );
    for (const sentence of normalized.split("。")) {
      let clauseStart = 0;
      for (const m of sentence.matchAll(/に\s*([+\-])\s*/g)) {
        const prefix = sentence.slice(clauseStart, m.index);
        if (/(?:1点|1個)につき|ごとに/.test(prefix) && !source.skill?.strategy) {
          reviews.push({
            source: source.name,
            reason: "消費量などで変わるため、実際の数を選んで加算してください。",
            effect: source.effect,
          });
          found = true;
          continue;
        }
        const parsed = leadingAmount(sentence.slice(m.index! + m[0].length), source.level, true);
        if (!parsed || !/^(?:点|する|し[、,]|させ|$|[、,」])/.test(parsed.rest)) continue;
        // Do not inherit "damage" or "check" from an earlier +1 clause into a defence/initiative clause.
        clauseStart = sentence.length - parsed.rest.length;
        const type = classify(prefix, full, normalized.slice(0, offset));
        if (!type?.kinds) continue;
        // The amount rolled by the support caster is not a second, automatic attack bonus.
        if (
          hasEffectRoll &&
          type.kinds.includes("damage") &&
          !type.effectScope &&
          /ダメージ(?:ロール)?$/.test(prefix)
        )
          continue;
        if (
          type.kinds.some((kind) => kind === "hpHeal" || kind === "mpHeal") &&
          /ポーション|食料/.test(full) &&
          !/スキル[^。]*アイテム|アイテム[^。]*スキル/.test(full)
        ) {
          reviews.push({
            source: source.name,
            reason:
              "特定のアイテムの回復量だけに効く補正です。スキルの回復量には自動加算せず、対象のアイテム式を手入力で調整してください。",
            effect: source.effect,
          });
          found = true;
          continue;
        }
        const amount =
          m[1] === "-"
            ? {
                dice: parsed.amount.dice === "0" ? "0" : `-(${parsed.amount.dice})`,
                fixed: parsed.amount.fixed === "0" ? "0" : `-(${parsed.amount.fixed})`,
                ...(parsed.amount.fixedExpression
                  ? { fixedExpression: `-(${parsed.amount.fixedExpression})` }
                  : {}),
              }
            : parsed.amount;
        if (source.origin && /SL/.test(sentence.slice(m.index))) continue;
        // Strong-heart medicine already has a dedicated, shared +1D spirit flag.
        if (
          source.origin === "inventory" &&
          source.name.normalize("NFKC") === "強心丹" &&
          type.judge === "精神" &&
          amount.dice === "1" &&
          amount.fixed === "0"
        ) {
          found = true;
          continue;
        }
        const active = !/パッシブ|装備|所持品/.test(source.timing) && !source.ownAttack;
        const conditionText = full.replace(/クリティカル[:：][^。]*/g, "");
        const conditionInText =
          active ||
          /時|場合|いる間|効果中|クリティカル|場所|受けている|終了まで|暗闇|狂戦士化/.test(
            conditionText,
          ) ||
          /装備|使用/.test(source.usage);
        const beforeBonus = normalized.slice(0, offset + m.index!);
        let conditional =
          source.timing === "装備"
            ? equipmentToggle(beforeBonus, conditionInText)
            : conditionInText;
        if (source.origin === "inventory") {
          const holderPassive =
            /所持者|携帯者|携帯している|所持している/.test(full) && !/装備者/.test(full);
          conditional =
            !!source.counted ||
            !holderPassive ||
            equipmentToggle(beforeBonus, true) ||
            conditionInText ||
            /ただし|以外|種別|専用の武器/.test(full);
        }
        if (
          type.effectScope &&
          /直前|直後|同時に使用|消費する|場合|効果中|受けている|時に有効|選択した|ギルドメンバーを対象|対象にした|適用しない|使用可能|シーンに\d+回|シナリオに\d+回/.test(
            full,
          )
        )
          conditional = true;
        const limited = /(?:シーン|シナリオ|ラウンド).{0,12}回/.test(source.usage);
        const sameSkillName =
          source.origin === "inventory" && sheet.skills.some((skill) => skill.name === source.name);
        const flag = source.skill
          ? skillFlagName(source.skill)
          : source.counted ||
              sameSkillName ||
              limited ||
              /^(?:HP|MP|CL|フェイト|攻撃力|移動力)$/.test(source.name)
            ? `${source.name}_補正`
            : source.name;
        const variant = source.skill?.variant;
        const variantName = variant?.via.name;
        // The ordinary and combined cast may grant the very same bonus.
        // Offer it once under the cast's name, and isolate combination-only additions.
        const attribute = /[〈<]([^〉>]+)[〉>]属性/.exec(prefix)?.[1];
        if (variant) {
          const signature = (x: Partial<Modifier>) =>
            JSON.stringify([
              x.kinds,
              x.judge,
              x.hitOnly,
              x.attack,
              x.magicOnly,
              x.effectScope,
              x.attribute,
              x.amount,
            ]);
          const shared = signature({ ...type, attribute, amount });
          if (
            modifiers.some(
              (m) => m.id.startsWith(`skill-${variant.parent}-`) && signature(m) === shared,
            )
          ) {
            found = true;
            continue;
          }
        }
        modifiers.push({
          id: `${source.id}-${modifiers.length}`,
          source: source.name,
          ...(source.id.startsWith("catalog-") ? { manualOnly: true } : {}),
          level: source.origin ? undefined : source.level,
          ...(source.origin ? { origin: source.origin } : {}),
          effect: `${source.effect}${source.usage && source.usage !== "―" ? ` 使用条件：${source.usage}` : ""}`,
          amount,
          kinds: type.kinds,
          ...type,
          attribute,
          flag: variant
            ? `${flag}_併用${sheet.skills.filter((v) => v.variant?.parent === variant.parent).length > 1 ? sheet.skills.indexOf(source.skill!) + 1 : ""}`
            : flag,
          ...(variantName ? { variantName, manualOnly: true } : {}),
          conditional: !!variant || conditional,
          condition:
            conditionInText || conditional
              ? "条件・持続時間・適用対象を原文で確認してください。"
              : "ゆとシートに反映済みなら選ばないでください。",
          onlySkill: source.ownAttack ? source.name : undefined,
        });
        found = true;
      }
      offset += sentence.length + 1;
    }

    if (!found && !hasEffectRoll && !source.skill?.variant)
      reviews.push({
        source: source.name,
        reason: "補正の対象または数式を確定できません。手動で調整してください。",
        effect: source.effect,
      });
  }
  return { modifiers, reviews };
}
export function compatible(modifier: Modifier, target: RollTarget): boolean {
  const targetAttack =
    target.attack ??
    (target.kind === "check" && /命中/.test(target.judge ?? "") ? "weapon" : undefined);
  if (!modifier.kinds.includes(target.kind)) return false;
  if (modifier.effectScope && !matchesEffect(modifier.effectScope, target)) return false;
  if (modifier.attribute && modifier.attribute !== target.attribute) return false;
  if (modifier.onlySkill && modifier.onlySkill !== target.skillName) return false;
  if (modifier.onlySkill && modifier.variantName && modifier.variantName !== target.variantName)
    return false;
  if (modifier.magicOnly && !target.magic) return false;
  if (modifier.penetrationOnly && !/貫通/.test(target.suffix)) return false;
  if (modifier.diceOnly && target.base.dice === "0") return false;
  if (modifier.judge && !matchesCheckNames(modifier.judge, target.judge ?? "", !!targetAttack))
    return false;
  if (modifier.hitOnly && !targetAttack) return false;
  if (modifier.attack === "magic" && targetAttack !== "magic") return false;
  if (modifier.attack && modifier.attack !== "magic") {
    if (!targetAttack || targetAttack === "magic") return false;
    if (
      modifier.attack !== "weapon" &&
      targetAttack !== "weapon" &&
      modifier.attack !== targetAttack
    )
      return false;
  }
  return true;
}
