import { isOwnedGear } from "./ownedGear";
import { RESERVED_FLAG_LABELS } from "../resources/labels";
import { ABILITIES } from "../palette/checks";
import { itemLines, inventoryRows } from "./tableRows";
import { catalogItem, usesCatalog } from "../catalog/context";
import {
  catalogRecovery,
  itemCosts,
  itemFaces,
  itemLimit,
  itemRolls,
  type ItemLimit,
} from "./catalogCommands";
import { singleLineText } from "../utils/normalizeText";
export { itemLines } from "./tableRows";
import { leadingAmount, normalizeEffect } from "../calculation/expression";
import {
  DEFAULT_CONSUMABLES,
  ALL_CONSUMABLES,
  isKnownConsumableLabel,
  type ConsumableDef,
} from "./consumables";

export type TableConsumable = {
  label: string;
  count: number;
  effect: string;
  timings: string[];
  rolls: string[];
  limit?: ItemLimit;
  costs?: string[];
  reusable?: boolean;
  display?: "note" | "automatic";
  catalog?: boolean;
};
export type ConsumableTable = {
  items: TableConsumable[];
  references: TableConsumable[];
  limits: ItemLimit[];
  needsMoney: boolean;
  warnings: string[];
};
const TIMINGS: Record<string, [string, string]> = {
  マイナー: ["マイナー", "マイナーアクションで"],
  メジャー: ["メジャー", "メジャーアクションで"],
  ムーブ: ["ムーブ", "ムーブアクションで"],
  レガシー: ["レガシー", "レガシーアクションで"],
  フリー: ["フリー", "フリーアクションで"],
  セットアップ: ["セットアップ", "セットアッププロセスで"],
  イニシアチブ: ["イニシアチブ", "イニシアチブプロセスで"],
  クリンナップ: ["クリンナップ", "クリンナッププロセスで"],
  リアクション: ["リアクション", "リアクションで"],
  戦闘前: ["戦闘前", "戦闘前に"],
  DR直前: ["DR直前", "ダメージロールの直前に"],
  DR直後: ["DR直後", "ダメージロールの直後に"],
  効果参照: ["効果参照", ""],
  判定の直前: ["判定の直前", "判定の直前に"],
  判定の直後: ["判定の直後", "判定の直後に"],
};
/** Shorthand is quantity-only; never scan table prose or flavour for item names. */
export function plainItemRaw(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    items: itemLines(raw)
      .filter((line) => !line.includes("|"))
      .join("\n"),
  };
}
const nameKey = (s: string) => s.normalize("NFKC").trim();
export function matchesConsumable(item: TableConsumable, def: ConsumableDef): boolean {
  return def.aliases.some((alias) => nameKey(alias) === nameKey(item.label));
}
/** Only complete timing declarations count. References to expiry, cancelling an effect,
 * prerequisites, examples and quoted text are not additional usage timings. */
function timingSentence(sentence: string, catalog: boolean): string[] | null {
  const text = normalizeEffect(sentence)
    .trim()
    .replace(/^タイミング[:：]\s*/, "")
    .replace(/(?:で|に)(?:も)?使用(?:することができる|可能となる|可能|できる|する)$/, "")
    .trim();
  if (!catalog && /判定の直[前後]/.test(text)) return null;
  const tokens = (catalog ? text.replace(/アクションか/g, "アクション、") : text)
    .split(/[、,／/・]/)
    .map((t) =>
      t
        .trim()
        .replace(/(?:アクション|プロセス)$/, "")
        .replace(/ダメージロール/g, "DR")
        .replace(/DRの直/g, "DR直"),
    );
  if (!tokens.length || tokens.some((t) => !Object.prototype.hasOwnProperty.call(TIMINGS, t)))
    return null;
  return [...new Set(tokens.map((t) => TIMINGS[t][0]))];
}
function effectParts(effect: string, catalog = false): { text: string; timing: string[] | null }[] {
  // Preserve original characters in the displayed body, including brackets and numerals.
  const clean = effect.replace(/\s+/g, " ").trim();
  return (clean.match(/[^。]+。?/g) ?? []).map((text) => ({
    text,
    timing: timingSentence(text.replace(/。$/, ""), catalog),
  }));
}
function readTimings(effect: string, catalog: boolean, reusable = false): string[] {
  const timings = [...new Set(effectParts(effect, catalog).flatMap((part) => part.timing ?? []))];
  if (timings.length || !catalog)
    return catalog && timings.length > 1 ? timings.filter((t) => t !== "効果参照") : timings;
  // Preserve contextual triggers verbatim in the use line. The heading alone
  // is not a substitute for the weapon/target/status condition.
  if (/命中判定の直前。|判定を行なう直前に使用/.test(effect)) return ["判定の直前"];
  if (/判定の[(（][^。]*[)）]直後。|判定でファンブルを振った直後に使用/.test(effect))
    return ["判定の直後"];
  if (/ダメージロールの直前に使用/.test(effect)) return ["DR直前"];
  if (/^パッシブ。プリプレイに/.test(effect)) return ["プリプレイ"];
  return [reusable && !/に使用(?:する)?。/.test(effect) ? "アイテム効果" : "効果参照"];
}
export function consumableEffectText(effect: string, catalog = false): string {
  return effectParts(effect, catalog)
    .filter((part) => !part.timing)
    .map((part) => part.text)
    .join("")
    .trim();
}
function readRecoveryRolls(effect: string, label: string, warnings: string[]): string[] {
  const text = normalizeEffect(effect),
    values: { resource: string; formula: string }[] = [];
  for (const m of text.matchAll(/(?:【)?(HP|MP)(?:】)?を\s*/g)) {
    const tail = text.slice(m.index! + m[0].length);
    // Consumables have no skill level. Never turn an unknown SL into zero.
    if (/^\s*[\[（(]?\s*SL/.test(tail)) continue;
    const value = leadingAmount(tail, 0);
    if (
      !value ||
      /SL/.test(tail.slice(0, tail.length - value.rest.length)) ||
      !/^点?回復(?:する|$|[。、])/.test(value.rest)
    )
      continue;
    const { dice, fixed } = value.amount;
    if (/^-/.test(dice) || /^-/.test(fixed)) continue;
    const formula =
      dice === "0"
        ? `C(${fixed})`
        : `${/^\d+$/.test(dice) ? dice : `(${dice})`}D${fixed === "0" ? "" : `+${fixed}`}`;
    values.push({ resource: m[1], formula });
  }
  if (
    values.length > 1 ||
    (/(?:または|いずれか|最大|上限|最低|まで|割合|半分|倍)/.test(text) && values.length)
  ) {
    warnings.push(
      `${label}：回復量に複数の候補・上限などがあるため、ロールは手動で追加してください。`,
    );
    return [];
  }
  if (!values.length && /(?:HP|MP).*回復/.test(text))
    warnings.push(`${label}：回復量を確定できなかったため、ロールは手動で追加してください。`);
  return values.map((v) => `${v.formula} ${label}`);
}

function catalogDetails(item: TableConsumable, warnings: string[]) {
  const { effect, label } = item;
  item.catalog = true;
  item.limit = itemLimit(label, effect);
  item.costs = itemCosts(effect);
  if (
    item.timings.includes("アイテム効果") ||
    /パッシブ。プリプレイに|所持者が戦闘不能でクリンナップ/.test(effect)
  )
    item.display = "note";
  else if (/自動的に使用される/.test(effect)) item.display = "automatic";
  if (item.display !== "note") {
    // A separate possession cap must not suppress a simple healing formula.
    const recovery = effect
      .replace(/「刀魂・[^」]*」のアイテムは[^。]*。/g, "")
      .replace(/使用者のCL/g, "CL")
      .replace(/をそれぞれ(\d+)点回復/g, "を$1点回復")
      .replace(/点回復し、さらに/g, "点回復する。さらに")
      .replace(/。この効果を受けた場合、[^。]*効果を受けることができない。/g, "。");
    const rolls = catalogRecovery(label, recovery) ?? readRecoveryRolls(recovery, label, warnings);
    item.rolls = [...rolls, ...itemRolls(label, effect)];
  }
}

/** Inventory rows carry the character's quantities. Only matched records can
 * introduce new actions or interpret contextual triggers without exact timings. */
export function readConsumableTable(raw: Record<string, unknown>): ConsumableTable {
  const items = new Map<string, TableConsumable>(),
    references = new Map<string, TableConsumable>(),
    rejected = new Set<string>(),
    warnings: string[] = [];
  const skillNames = new Set(
    Object.keys(raw)
      .filter((key) => /^skill\d+Name$/.test(key))
      .map((key) => String(raw[key])),
  );
  if (Array.isArray(raw.skill))
    for (const skill of raw.skill)
      if (skill && typeof skill === "object")
        skillNames.add(String((skill as Record<string, unknown>).name ?? ""));
  const ordinary = usesCatalog(raw);
  const equipped = new Set(
    ["HandR", "HandL", "Head", "Body", "Sub", "Other"]
      .filter((slot) => singleLineText(raw["armament" + slot + "Note"]))
      .map((slot) => nameKey(singleLineText(raw["armament" + slot + "Name"]))),
  );
  for (const { line: lineNumber, cells } of inventoryRows(raw)) {
    const [name = "", countText = "", effect = ""] = cells;
    const label = name.replace(/^[\s└┗├┣│┃─━┬┼]+/, "").trim();
    if (isOwnedGear(raw, lineNumber) || (ordinary && label === "リンクアイテム効果")) continue;
    const record = catalogItem(raw, lineNumber);
    if (!record && !cells.some((c) => /消耗品/.test(c))) continue;
    const count = countText.normalize("NFKC");
    const valid =
      cells.length === 5 &&
      !!label &&
      /^\d+$/.test(count) &&
      Number.isSafeInteger(Number(count)) &&
      Number(count) <= 1000000;
    const consuming = record ? /(?:^|[。、])\s*消耗品(?:。|$)/.test(effect) : /消耗品/.test(effect);
    if (record && !consuming) {
      if (!valid) {
        warnings.push("アイテム欄" + lineNumber + "行目：個数を確認してください。");
        continue;
      }
      if (!effect || !Number(count) || equipped.has(nameKey(label))) continue;
      // Two different items can have the same name, weight and price. Keep
      // the matched ID and split upright/reversed card effects before timing.
      for (const [i, face] of itemFaces(label, effect).entries()) {
        const key = JSON.stringify([record.id, i]);
        if (references.has(key)) continue;
        const ref: TableConsumable = {
          label: face.name,
          count: Number(count),
          effect: face.effect,
          timings: readTimings(face.effect, true, true),
          rolls: [],
          reusable: true,
        };
        catalogDetails(ref, warnings);
        references.set(key, ref);
      }
      continue;
    }
    const timings = readTimings(effect, !!record);
    if (
      !valid ||
      /[\s{}｛｝\\=＝,+\-/|<>:*\u0000-\u001f\u007f]/.test(label) ||
      RESERVED_FLAG_LABELS.has(label) ||
      ABILITIES.some((ability) => ability === label) ||
      skillNames.has(label) ||
      !consuming ||
      !timings.length
    ) {
      warnings.push(
        `アイテム欄${lineNumber}行目：名前・個数・使用タイミングを確定できないため、自動出力していません。`,
      );
      continue;
    }
    if (rejected.has(label)) continue;
    const prior = items.get(label);
    if (prior && normalizeEffect(prior.effect) !== normalizeEffect(effect)) {
      items.delete(label);
      rejected.add(label);
      warnings.push(`${label}：同名の行で効果が異なるため、自動出力していません。`);
      continue;
    }
    if (prior) {
      prior.count += Number(count);
      if (prior.count > 1000000) {
        items.delete(label);
        rejected.add(label);
        warnings.push(`${label}：合計個数が大きすぎるため、自動出力していません。`);
      }
      continue;
    }
    const item: TableConsumable = {
      label,
      count: Number(count),
      effect,
      timings,
      rolls: [],
    };
    if (record) catalogDetails(item, warnings);
    else item.rolls = readRecoveryRolls(effect, label, warnings);
    items.set(label, item);
  }

  const limits: ItemLimit[] = [];
  const occupied = new Set([...skillNames, ...items.keys()]);
  for (const key of Object.keys(raw))
    if (/^unitStatus\d+Label$/.test(key)) occupied.add(singleLineText(raw[key]));
  const all = [...items.values(), ...references.values()];
  for (const item of all) {
    if (!item.limit) continue;
    const { label } = item.limit;
    if (occupied.has(label) || /[\s{}｛｝\\=＝,+\-/|<>:*\u0000-\u001f\u007f]/.test(label)) {
      warnings.push(
        item.label + "：回数用ラベルが重複するか使用できないため、回数は手動で確認してください。",
      );
      delete item.limit;
    } else {
      occupied.add(label);
      limits.push(item.limit);
    }
  }
  return {
    items: [...items.values()],
    references: [...references.values()],
    warnings,
    limits,
    needsMoney: all.some((item) => item.costs?.some((line) => line.startsWith(":所持金-"))),
  };
}
export function consumableCommands(item: TableConsumable, timing: string): string[] {
  if (!item.timings.includes(timing)) return [];
  const prefix = TIMINGS[timing]?.[1] ?? "";
  const declaration =
    item.display === "note"
      ? "所持品：" + item.label + "。"
      : item.display === "automatic"
        ? item.label + "が発動。"
        : prefix + item.label + "を使用。";
  const lines = [
    declaration + consumableEffectText(item.effect, item.catalog),
    ...(item.reusable ? [] : [`:${item.label}-1`]),
    ...(item.limit ? [`:${item.limit.label}-1`] : []),
    ...(item.costs ?? []),
    ...item.rolls,
  ];
  if (nameKey(item.label) === "強心丹") lines.push(":強心丹D=1");
  return lines;
}
export function tableReplacesDefault(items: TableConsumable[], def: ConsumableDef): boolean {
  return items.some((item) => matchesConsumable(item, def));
}
export function isSheetConsumableLabel(raw: Record<string, unknown>, label: string): boolean {
  return (
    isKnownConsumableLabel(label) ||
    ALL_CONSUMABLES.some((def) => def.aliases.includes(label)) ||
    readConsumableTable(raw).items.some((item) => item.label === label)
  );
}
export function unusedDefaultConsumables(items: TableConsumable[]): ConsumableDef[] {
  return DEFAULT_CONSUMABLES.filter((def) => !tableReplacesDefault(items, def));
}
