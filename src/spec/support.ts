import type { ParsedSheet, YtSkill } from "../ytsheet/types";
import { singleLineText } from "../utils/normalizeText";
import { leadingAmount, normalizeEffect, type Amount } from "../calculation/expression";
import { checkModifierNames } from "../calculation/checkNames";
import { directAttackKind } from "../calculation/attack";
import { supportRolls } from "../calculation/supportRolls";
import { readConsumableTable } from "../items/tableConsumables";

export type ExtraSupport = {
  kind: "support" | "heal" | "reduce" | "boost";
  name: string;
  level?: number;
  description: string;
  self?: boolean;
  optional?: boolean;
};
type Roll = (expr: string) => string | undefined;

// Never treat examples, flavour text, rewrite quotes or critical results as a normal action.
function body(text: string) {
  const normalized = normalizeEffect(text).split(/(?:解説|クリティカル|ファンブル):/)[0];
  if (/たとえば|例えば|一例|効果を「|「効果」の/.test(normalized)) return "";
  return normalized.replace(/「[^」]*」/g, "＿");
}

function checkLabel(prefix: string, preceding: string) {
  preceding = preceding.replace(/(^|。)[^。]*消費(?:する)?。$/, "$1");
  const scope = prefix.endsWith("その判定") ? preceding : prefix;
  if (/リアクションの判定/.test(scope)) return "リアクション判定";
  if (/選択した能力値/.test(scope)) return "選択した能力値の判定";
  const names = checkModifierNames(prefix, preceding);
  return names.join("・") + "判定";
}

function amountFormula({ dice, fixed }: Amount) {
  return dice === "0" ? fixed : `(${dice})D${fixed === "0" ? "" : "+" + fixed}`;
}

// A modifier changes a roll by e.g. one die. Its own expected value would not
// describe the check the player is supporting.
function adjustment(text: string, level: number, roll: Roll) {
  if (/対決の判定|この(?:魔術|呪歌|錬金術)判定|につき|ごとに|あたり/.test(text)) return;
  const matches = [
    ...text.matchAll(
      /(判定(?:の達成値)?|【物理防御力】と【魔法防御力】|【行動値】と【移動力】|【?(?:行動値|移動力|物理防御力|魔法防御力)】?|選択した防御力|スキルのコスト)に\s*([+-])\s*/g,
    ),
  ];
  if (matches.length !== 1) return;
  const m = matches[0];
  const start = m.index!;
  const value = leadingAmount(text.slice(start + m[0].length), level);
  if (!value || !/^点?(?:する|し、|、|。|\(最低(?:で)?\d+\)する|$)/.test(value.rest)) return;
  const { fixed, dice } = value.amount;
  if (fixed !== "0" && dice !== "0") return;
  const magnitude = roll(fixed === "0" ? dice : fixed);
  if (!magnitude || !/^\d+$/.test(magnitude) || magnitude === "0") return;
  const sentence = text.lastIndexOf("。", start) + 1;
  const label = m[1].startsWith("判定")
    ? checkLabel(text.slice(sentence, start) + "判定", text.slice(0, sentence))
    : m[1].replace(/】と【/g, "・").replace(/[【】]/g, "");
  return label + m[2] + magnitude + (dice === "0" ? "" : "D");
}

function description(text: string, level: number, roll: Roll) {
  if (/スキルは効果を発揮せず/.test(text)) return "スキルの打ち消し";
  if (/クリティカルを打ち消/.test(text)) return "クリティカルの打ち消し";
  if (/奇襲攻撃\]?(?:を打ち消|を無効)/.test(text))
    return /ギルドメンバーによる場合、[^。]*\[スリップ\]を与え/.test(text)
      ? "敵の奇襲を無効化／自分・ギルドの奇襲時にスリップ付与"
      : "奇襲を無効化";
  if (/対象を未行動にする/.test(text)) return "未行動に戻す";
  if (/対象はイニシアチブプロセスにメインプロセスを行な?う/.test(text)) return "イニシアチブに行動";
  if (/戦闘不能と、?バッドステータス(?:すべて)?を回復/.test(text))
    return "戦闘不能・バッドステータス回復";
  if (/戦闘不能を回復/.test(text)) return "戦闘不能回復";
  const status = /バッドステータスを?(すべて|全て|ひとつ|1つ)?を?回復/.exec(text);
  if (status) {
    if (/バッドステータスを受けた直後/.test(text)) return "受けた直後にバッドステータス回復";
    return /ひとつ|1つ/.test(status[0]) ? "バッドステータスを1つ回復" : "バッドステータス回復";
  }
  const retry = /(判定|ダイスロール|ダイス)を振り直す/.exec(text);
  if (retry) {
    const before = text.slice(0, retry.index);
    const label =
      retry[1] === "判定"
        ? checkLabel(before.slice(before.lastIndexOf("。") + 1) + "判定", before)
        : retry[1];
    return label + "振り直し";
  }
  const element = /ダメージを、?(〈[^〉]{1,5}〉|選択した)属性の魔法ダメージに変更/.exec(text);
  if (element) return element[1] === "選択した" ? "選択属性を付与" : element[1] + "属性付与";
  return adjustment(text, level, roll);
}

function condition(text: string): string {
  if (/カバー(?:を行な?った場合|と同時)/.test(text)) return "（カバー時）";
  if (/騎乗者/.test(text)) return "（騎乗時）";
  if (/落下によ/.test(text)) return "（落下時）";
  if (/ギルドメンバーによる場合、[^。]*\[スリップ\]を与え/.test(text)) return "";
  if (/行動済のキャラクターに有効。対象を未行動にする/.test(text)) return "";
  if (/未行動のキャラクターに使用可能/.test(text)) return "（未行動時）";
  if (
    /時に(?:使用可能|有効)|場合[、の]|に有効|から受ける|限り有効|効果中|のみ有効|に成功した時|戦闘の終了時|を受けている間|装備している間|受ける、?選択した属性|に対する/.test(
      text,
    )
  )
    return "（条件あり）";
  return "";
}

function prevention(text: string) {
  if (!/(?:その|受ける(?:予定の)?)(?:HP)?ダメージを0に(?:変更)?する/.test(text)) return;
  const type = /(物理|魔法|HP)ダメージ(?:を受ける|を0に)/.exec(text)?.[1] ?? "";
  return type + "ダメージを0に" + condition(text);
}

// Use only the actual wearing slots and the same inventory rows accepted by the
// palette. A spare piece in the bag and a zero-quantity row confer no ability.
export function extraSupport(
  sheet: ParsedSheet,
  handled: ReadonlySet<string>,
  roll: Roll,
): ExtraSupport[] {
  const rows: ExtraSupport[] = [];
  for (const skill of sheet.skills) {
    const { name, level, timing } = skill;
    if (
      handled.has(name) ||
      skill.variant ||
      skill.rewrite ||
      level <= 0 ||
      /^(カバーリング|カバームーブ)$/.test(name) ||
      /パッシブ|アイテム/.test(timing) ||
      directAttackKind(skill)
    )
      continue;
    const text = body(skill.effect);
    if (!text || /特殊攻撃を行な?う|プリプレイに/.test(text)) continue;
    const self = /^自身/.test(skill.target);
    // A change of target is useful context but does not itself roll anything.
    // The recipient of the original action is not limited to the caster.
    const expansion =
      /「対象:(単体|範囲)」(?:「射程:[^」]+」)?を「対象:(範囲|場面)([^」]*)」(?:「射程:[^」]+」)?に変更/.exec(
        normalizeEffect(skill.effect),
      );
    if (expansion) {
      const selected = expansion[3] === "(選択)" ? "（選択）" : "";
      rows.push({
        kind: "support",
        name,
        level,
        optional: true,
        description: expansion[1] + "→" + expansion[2] + selected,
      });
      continue;
    }
    const zero = prevention(text);
    if (zero) {
      rows.push({ kind: "reduce", name, level, description: zero, self });
      continue;
    }
    const summary = description(text, level, roll);
    if (summary)
      rows.push({
        kind: "support",
        name,
        level,
        description: summary + condition(text),
        self,
        optional: self,
      });
    else if (
      /対象に\[[^\]]+\]を与え|対象の属性を|対象の移動力|対象に戦闘移動|対象にメインプロセス/.test(
        text,
      )
    )
      rows.push({ kind: "support", name, level, description: "", self, optional: true });
  }

  const included = new Set<string>();
  function item(name: string, effect: string, optional: boolean, healing?: string[]) {
    const text = body(effect);
    if (!name || !text || included.has(name) || /(?:につき|ごとに|あたり|SL)/.test(text)) return;
    included.add(name);
    const self =
      /(?:装備者|使用者|所持者|騎乗者|あなた)(?:の【?[HM]P|が(?:行な?う[^。]*攻撃のダメージに\+|[^。]*受ける))/.test(
        text,
      );
    const add = (kind: ExtraSupport["kind"], description: string) =>
      rows.push({ kind, description, name, self, optional });
    const zero = prevention(text);
    if (zero) return add("reduce", zero);
    const support: YtSkill = {
      name,
      timing: "効果参照",
      level: 0,
      effect: text,
      target: "",
      range: "",
      judge: "",
      cost: "",
      usage: "",
    };
    const hit = supportRolls(support, [])[0];
    if (hit) {
      const amount = roll(amountFormula(hit.amount));
      const type = /(物理|魔法|HP)ダメージ(?:[にを][+-]|に有効)/.exec(text)?.[1] ?? "";
      const attributes = /((?:〈[^〉]{1,6}〉(?:属性と)?)+)属性の魔法ダメージ(?:に有効|に-)/.exec(
        text,
      );
      const scope = (attributes?.[1]?.replace(/属性と/g, "") ?? "") + type;
      if (amount)
        add(
          hit.role === "reduction" ? "reduce" : "boost",
          amount + (scope ? "（" + scope + "）" : "") + condition(text),
        );
      return;
    }
    const recovery = /【?(HP|MP)】?(?:と【?(MP)】?)?を/.exec(text);
    if (recovery && !/場合|半分|上限|または|いずれか|戦闘不能/.test(text)) {
      const value = leadingAmount(text.slice(recovery.index + recovery[0].length), 0);
      if (value && /^点?回復する/.test(value.rest) && (!healing || healing.length === 1)) {
        const amount = roll(amountFormula(value.amount));
        if (amount)
          add("heal", (recovery[2] ? "HP・MP" : recovery[1]) + " " + amount + condition(text));
        return;
      }
    }
    if (/対象[がのは]|単体|範囲/.test(text) && !/パッシブ|この武器|その攻撃の/.test(text)) {
      const summary = description(text, 0, roll);
      if (summary) add("support", summary + condition(text));
    }
  }

  for (const slot of ["HandR", "HandL", "Head", "Body", "Sub", "Other"]) {
    const field = "armament" + slot;
    item(
      singleLineText(sheet.raw[field + "Name"]),
      singleLineText(sheet.raw[field + "Note"]),
      false,
    );
  }
  const table = readConsumableTable(sheet.raw);
  for (const entry of [...table.items, ...table.references]) {
    if (!entry.count) continue;
    const central = sheet.skills.some(
      (s) =>
        s.level > 0 &&
        !s.variant &&
        !s.rewrite &&
        (s.effect.includes("「" + entry.label + "」") ||
          s.effect.includes("携帯している" + entry.label) ||
          s.effect.includes("使用する" + entry.label)),
    );
    item(entry.label, entry.effect, !central, entry.rolls);
  }
  return rows;
}
