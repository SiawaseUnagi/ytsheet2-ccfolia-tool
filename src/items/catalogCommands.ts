import { normalizeEffect, parseAmount } from "../calculation/expression";
import { checkFormula, renderCheck } from "../palette/checks";

export type ItemLimit = { label: string; scope: "scene" | "scenario"; max: number };

// Never infer a counter from a duration, a stacking cap or a round/process restriction.
export function itemLimit(label: string, effect: string): ItemLimit | undefined {
  const match =
    /(?:^|。)\s*(?:この効果は)?1(シーン|シナリオ)に([1-9]\d{0,3})(?:回|個)(?:まで)?使用(?:可能|できる)(?:。|$)/.exec(
      normalizeEffect(effect),
    );
  if (!match) return;
  return {
    label: label + "_" + match[1],
    scope: match[1] === "シーン" ? "scene" : "scenario",
    max: Number(match[2]),
  };
}

// Only complete declarations establish a cost; e.g. a reference to a target's
// spell cost or a conditional exemption never charges the holder.
export function itemCosts(effect: string): string[] {
  const costs: string[] = [];
  for (const part of normalizeEffect(effect).split("。")) {
    const cost = /^(?:フェイトを([1-9]\d{0,5})点|所持金を([1-9]\d{0,5})G)消費(?:する)?$/.exec(
      part.trim(),
    );
    if (cost) costs.push(cost[1] ? ":フェイト-" + cost[1] : ":所持金-" + cost[2]);
  }
  return costs;
}

// Keep both traditions of Data Palette line breaks (raw and table-escaped).
// Splitting before timing detection avoids conflating two independent choices.
export function itemFaces(name: string, effect: string): { name: string; effect: string }[] {
  const sides = effect.split(/逆位置効果[:：]/).map((s) => s.trim().replace(/\/$/, "").trim());
  if (sides.length !== 2 || !sides[0] || !sides[1]) return [{ name, effect }];
  return sides.map((text, index) => ({
    name: name + (index ? "（逆位置）" : "（正位置）"),
    effect: text,
  }));
}

function roll(expression: string): string | null {
  if (/SL/.test(expression)) return null;
  const value = parseAmount(expression, 0);
  if (!value || value.dice.startsWith("-") || value.fixed.startsWith("-")) return null;
  const { dice, fixed } = value;
  if (dice === "0") return "C(" + fixed + ")";
  return (/^\d+$/.test(dice) ? dice : "(" + dice + ")") + "D" + (fixed === "0" ? "" : "+" + fixed);
}

// Handle independent HP/MP recovery and setting HP after incapacitation.
// A target's final HP and an amount added to it are different operations.
export function catalogRecovery(label: string, effect: string): string[] | undefined {
  const text = normalizeEffect(effect);
  if (!/【?(?:HP|MP)】?を/.test(text)) return [];
  const revival = /戦闘不能を回復し、【?HP】?を(\[?\d{1,3}D?\]?)点にする。/.exec(text);
  if (revival) {
    const amount = roll(revival[1]);
    if (amount) return [amount + " " + label + " 回復後のHP"];
  }
  if (/使用者の【HP】を\[最大HP\]まで回復する。/.test(text)) return [":HP=max"];
  // A selector never consumes a second unit. Keep the alternatives on
  // individual roll lines; the chosen branch belongs to the player.
  const byRound =
    /使用者の【HP】を\[(\d{1,3}D)\]、ラウンド進行中の場合、\[(\d{1,3}D)\]回復する。/.exec(text);
  if (byRound)
    return [
      byRound[1] + " " + label + " HP回復量（ラウンド進行外）",
      byRound[2] + " " + label + " HP回復量（ラウンド進行中）",
    ];
  const byParity =
    /使用する際に1Dを振ること。出目が偶数だった場合、HP回復を行なう。使用者の【HP】を\[(\d{1,3}D)\]点回復する。出目が奇数だった場合、MP回復を行なう。使用者の【MP】を\[(\d{1,3}D)\]点回復する。/.exec(
      text,
    );
  if (byParity)
    return [
      "1D " + label + " 回復対象（偶数でHP、奇数でMP）",
      byParity[1] + " " + label + " 偶数時のHP回復量",
      byParity[2] + " " + label + " 奇数時のMP回復量",
    ];
  if (/(?:場合|または|いずれか|上限|割合|半分|倍)/.test(text)) return;
  const independent = /【HP】を(\[?\d{1,3}D?\]?)点回復、【MP】を(\[?\d{1,3}D?\]?)点回復する。/.exec(
    text,
  );
  if (independent) {
    const hp = roll(independent[1]),
      mp = roll(independent[2]);
    if (hp && mp) return [hp + " " + label + " HP回復量", mp + " " + label + " MP回復量"];
  }
  return;
}

// A support roll is distinct from an attack modifier. Only add an independent
// roll for an explicit damage increase/reduction with its own dice.
export function itemRolls(label: string, effect: string): string[] {
  const text = normalizeEffect(effect);
  const change = /ダメージ(軽減|増加)を行なう。[^。]*?ダメージに([+-])(\d{1,3}D)する。/.exec(text);
  if (change && (change[1] === "軽減") === (change[2] === "-"))
    return [change[3] + " " + label + " ダメージ" + change[1]];
  const attack =
    /特殊攻撃を行なう。命中判定は\s*\[([^\]]+)\]、ダメージは\s*\[([^\]]+)\]点の(〈[^〉]+〉属性魔法|貫通|物理)ダメージ/.exec(
      text,
    );
  if (attack) {
    const check = roll(attack[1]),
      damage = roll(attack[2]);
    if (check && damage)
      return [
        check + ">=0 " + label + " 命中判定",
        damage + " " + label + " " + attack[3] + "ダメージ",
      ];
  }
  const direct = /場合、\[(\d{1,3}D)\]の〈([^〉]+)〉の魔法ダメージを与える。/.exec(text);
  if (direct) return [direct[1] + " " + label + " 〈" + direct[2] + "〉魔法ダメージ（条件成立時）"];
  const check = /使用者(?:が|は)(?:難易度(\d{1,3})の)?【([^】]+)】判定を行なう/.exec(text);
  if (check) {
    const formula = checkFormula(check[2]);
    if (formula)
      return [renderCheck(formula).replace(">=0", ">=" + (check[1] ?? "?")) + " " + label];
  }
  return [];
}
