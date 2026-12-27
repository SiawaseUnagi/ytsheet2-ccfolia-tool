import { singleLineText } from "../utils/normalizeText";

type Identity = { id: string; name: string; aliases?: string[] };
export type SkillRecord = Identity & {
  source: string;
  category: string;
  timing: string;
  roll: string;
  target: string;
  range: string;
  cost: number;
  reqd: string;
  effect: string;
  slMax: number;
};
export type ItemRecord = Identity & { type: string; effect: string };
export type EquipmentRecord = Identity & {
  slots: string[];
  atk: number;
  weight: number;
  type: string;
  effectMemo: string;
  link: { tag: string; threshold: number; effect: string };
};
export type GeisRecord = Identity & {
  benefit: string;
  restriction: string;
  grants: { kind: string; name: string; refId: string; level?: number; quantity?: number }[];
};
export type CatalogData = {
  skills: SkillRecord[];
  equipment: EquipmentRecord[];
  items: ItemRecord[];
  geises: GeisRecord[];
};
export const kinds = ["skills", "equipment", "items", "geises"] as const;
export type Kind = (typeof kinds)[number];
export const kindLabel = { skills: "スキル", equipment: "装備", items: "アイテム", geises: "誓約" };
export const key = (value: unknown) =>
  singleLineText(value).normalize("NFKC").replace(/\s/g, "").toLowerCase();
export const tableText = (s: string) =>
  s
    .replace(/\r?\n+/g, " / ")
    .replace(/\|/g, "｜")
    .trim();
const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const str = (s: unknown): s is string => typeof s === "string" && s.length <= 24000;
const int = (s: unknown) => Number.isSafeInteger(s) && Math.abs(s as number) <= 1000000;
function valid(kind: Kind, x: unknown): boolean {
  if (
    !object(x) ||
    !str(x.id) ||
    !x.id.trim() ||
    !str(x.name) ||
    !key(x.name) ||
    x.name.length > 240 ||
    x.id.length > 500 ||
    /[\r\n\u0000]/.test(x.name)
  )
    return false;
  if (
    x.aliases !== undefined &&
    (!Array.isArray(x.aliases) || x.aliases.length > 40 || !x.aliases.every(str))
  )
    return false;
  switch (kind) {
    case "skills":
      return (
        ["effect", "source", "timing", "roll", "target", "range", "reqd"].every((k) => str(x[k])) &&
        int(x.cost) &&
        int(x.slMax) &&
        (x.category === undefined || str(x.category))
      );
    case "items":
      return str(x.type) && str(x.effect);
    case "equipment":
      return (
        Array.isArray(x.slots) &&
        x.slots.every(str) &&
        int(x.atk) &&
        int(x.weight) &&
        str(x.type) &&
        str(x.effectMemo) &&
        object(x.link) &&
        str(x.link.tag) &&
        str(x.link.effect) &&
        int(x.link.threshold)
      );
    case "geises":
      return (
        str(x.benefit) &&
        str(x.restriction) &&
        Array.isArray(x.grants) &&
        x.grants.length <= 100 &&
        x.grants.every(
          (g) =>
            object(g) &&
            str(g.name) &&
            str(g.refId) &&
            str(g.kind) &&
            (g.quantity === undefined || int(g.quantity)) &&
            (g.level === undefined || int(g.level)),
        )
      );
  }
}
class Lookup<T extends Identity> {
  readonly byId = new Map<string, T>();
  private names = new Map<string, T[]>();
  private aliases = new Map<string, T[]>();
  constructor(entries: T[]) {
    for (const row of entries) {
      if (this.byId.has(row.id)) throw new Error("同じ種類の中でIDが重複しています。" + row.name);
      this.byId.set(row.id, row);
      const add = (m: Map<string, T[]>, s: string) => {
        const label = key(s),
          values = m.get(label) ?? [];
        if (!values.includes(row)) values.push(row);
        m.set(label, values);
      };
      add(this.names, row.name);
      for (const alias of row.aliases ?? []) add(this.aliases, alias);
    }
  }
  get(label: string): readonly T[] {
    const n = key(label);
    return this.names.get(n) ?? this.aliases.get(n) ?? [];
  }
}

function index(data: CatalogData) {
  return {
    skills: new Lookup(data.skills),
    equipment: new Lookup(data.equipment),
    items: new Lookup(data.items),
    geises: new Lookup(data.geises),
  };
}
export type Catalog = ReturnType<typeof index>;
let active: Catalog | undefined;
let current: Partial<CatalogData> = {};
export const activeCatalog = () => active;
export const catalogDocuments = () => current;
export function installCatalog(docs: readonly unknown[], merge = false) {
  const next: Partial<CatalogData> = merge ? { ...current } : {};
  const seen = new Set<Kind>();
  for (const doc of docs) {
    if (!object(doc)) throw new Error("辞書のJSON形式を確認してください。");
    let found = false;
    for (const k of kinds) {
      if (!Object.hasOwnProperty.call(doc, k)) continue;
      const values = doc[k];
      if (seen.has(k))
        throw new Error(
          kindLabel[k] + "のファイルが重複しています。同じ種類は1つずつ選んでください。",
        );
      if (!Array.isArray(values) || values.length > 20000 || values.length === 0)
        throw new Error(kindLabel[k] + "の件数を確認してください。");
      const invalid = values.findIndex((x) => !valid(k, x));
      if (invalid >= 0)
        throw new Error(
          `${kindLabel[k]}の${invalid + 1}件目の形式を確認してください。辞書は変更していません。`,
        );
      Object.assign(next, { [k]: values });
      seen.add(k);
      found = true;
    }
    if (!found)
      throw new Error(
        "通常版のデータパレット用JSONを選択してください。キャラシはURL欄か手入力欄に入れます。",
      );
  }
  const built = index({ skills: [], equipment: [], items: [], geises: [], ...next });
  current = next;
  active = Object.keys(next).length ? built : undefined;
  return next;
}
// Match metadata belongs to one parsed copy, never to the user's JSON or an exported token.
const tables = new WeakMap<Record<string, unknown>, Map<number, ItemRecord>>();
export function attachRows(raw: Record<string, unknown>, rows: Map<number, ItemRecord>) {
  tables.set(raw, rows);
}
export function usesCatalog(raw: Record<string, unknown>) {
  return tables.has(raw);
}
export function catalogItem(raw: Record<string, unknown>, line: number) {
  return tables.get(raw)?.get(line);
}
