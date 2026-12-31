import type { CalculationState } from "../calculation/sessionState";
import type { SheetGenerator } from "../output/generator";

// Store choices and player text, never a stale copy of the rendered statistics.
export type SpecPrefs = Record<string, string>;
export type SpecInput = {
  generator: SheetGenerator;
  state: CalculationState;
  edited: ReadonlySet<string>;
  statusEdit: string;
  paramsEdit: string;
  palette: string;
};
export type Bonus = { key: string; source: string; on: boolean; note: boolean; flag: boolean };
export type Entry = {
  id: string;
  label: string;
  text: string;
  selected: boolean;
  bonuses: Bonus[];
};
export type Section = {
  id: string;
  label: string;
  title: string;
  rows: Entry[];
  selected: boolean;
};
export type Specification = { sections: Section[]; text: string; warnings: string[] };
export const enabled = (prefs: SpecPrefs, key: string, initial = true) =>
  prefs[key] === undefined ? initial : prefs[key] === "1";
export const formatKeys = [
  "numbers",
  "sl",
  "hpPlus",
  "sq",
  "breaks",
  "ranges",
  "brief",
  "self",
  "classes",
  "fate",
  "mp",
  "limit",
  "empty",
  "slOne",
] as const;
export const headings: Record<string, string> = {
  profile: "プロフィール",
  stats: "基本性能",
  scene: "シーン札",
  scenario: "シナリオ札",
  attack: "攻撃性能",
  cover: "カバー性能",
  reduce: "軽減性能",
  heal: "回復性能",
  lore: "識別能力",
  boost: "ダメージバフ",
  support: "その他支援性能",
  explore: "探索性能",
  notes: "備考",
  url: "キャラシURL",
};
export const profileFields = {
  summary: "性能概要",
  concept: "コンセプト",
  rp: "やりたいRP方向",
  notes: "備考",
};
export function sectionOrder(prefs: SpecPrefs) {
  const order = (prefs.order ?? "")
    .split(",")
    .filter((k) => Object.hasOwnProperty.call(headings, k) || /^custom-\d+$/.test(k));
  return [...new Set([...order, ...Object.keys(headings)])];
}
