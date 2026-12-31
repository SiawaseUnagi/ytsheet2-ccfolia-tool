import type { YtSkill } from "../ytsheet/types";
import { checkFormula, type CheckFormula } from "./checks";

const lore = "エネミー識別";

/** Recognise an action, not a prerequisite, a bonus, or a reaction to someone else's roll. */
export function enemyLoreCheck(skill: YtSkill): CheckFormula | undefined {
  if (skill.strategy || /パッシブ|アイテム/.test(skill.timing)) return;
  const text = skill.effect
    .normalize("NFKC")
    .replace(/&lt;br\s*\/?&gt;|<br\s*\/?>/gi, "。")
    .replace(/[「」\s]/g, "");
  const direct = text.split(/[。！？!?]/).some((line) => {
    if (
      /たとえば|例えば|一例|効果を.*変更|(?:対象|敵|他のキャラクター)(?:が|は)[^、]*エネミー識別/.test(
        line,
      )
    )
      return false;
    return /エネミー識別】?(?:の?判定)?を(?:\d+回(?:だけ)?)?(?:行な?う(?:ことができる)?|行な?える|する|行な?い(?=[、,]))(?=$|[、,])/.test(
      line,
    );
  });
  // Quick Search explicitly uses Encyclopedia. A bare mention alone is not a use.
  const invokes = /《エンサイクロペディア》(?:と[^。]*?)?を使用する(?:。|$)/.test(text);
  const abbreviated =
    /^(?:エンサイクロペディア|狩猟の瞳|ディテクトアタック|ボディブレイン|ヘルズサーチ|クイックサーチ)$/.test(
      skill.name,
    ) && /^(?:[-―ー]?|エネミー識別(?:判定)?。?)$/.test(text);
  if (!direct && !invokes && !abbreviated && checkFormula(skill.judge)?.judge !== lore + "判定")
    return;

  // Preserve the sheet's identification dice and the adjustment over its base check.
  const ability =
    /エネミー識別(?:の?判定)?に使用する能力値を【(筋力|器用|敏捷|知力|感知|精神|幸運)】に変更/.exec(
      text,
    )?.[1] ?? (skill.name === "ボディブレイン" ? "筋力" : undefined);
  const adjustment = ability && ability !== "知力" ? `-{知力判定}+{${ability}判定}` : "";
  const check = checkFormula(lore, 0, adjustment)!;
  if (adjustment) check.suffix += `（【${ability}】）`;
  if (skill.name === "ヘルズサーチ") check.suffix += "（魔族は自動成功、それ以外は自動失敗）";
  return check;
}
