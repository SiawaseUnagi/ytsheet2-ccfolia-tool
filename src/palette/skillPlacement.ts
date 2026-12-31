import type { YtSkill } from "../ytsheet/types";
import { compact, samePartner, sentences, timingReferences } from "./timingReferences";

function clean(value: string): string {
  return value
    .replace(/&lt;br\s*\/?&gt;|<br\s*\/?>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}
/** Match simultaneous use, not prerequisites, effect replacements, or prohibitions. */
export function simultaneousSkillNames(skill: YtSkill): string[] {
  const names = new Set<string>();
  const timing = clean(skill.timing).match(/^《([^》]+)》$/);
  if (timing) names.add(timing[1].trim());
  const effect = clean(skill.effect);
  for (const m of effect.matchAll(
    /《([^》]+)》\s*(?:(?:の使用)?と|を)同時に\s*使用(?:する|できる|可能)/g,
  )) {
    const tail = effect.slice(m.index! + m[0].length);
    if (/^(?:こと(?:は|が)できない|必要はない|ことを禁止|ではない)/.test(tail)) continue;
    names.add(m[1].trim());
  }
  return [...names];
}
export type AlternateUse = { name: string; timing: string };

type Alternate = { index: number; timing: string; together?: boolean; selfOnly?: boolean };
type TimingChange = { uses: AlternateUse[]; together: boolean; selfOnly: boolean };
const timingName = (value: string) =>
  compact(value)
    .replace(/(?:アクション|プロセス)$/, "")
    .replace(/ダメージロール/g, "DR")
    .replace(/^DRの直/, "DR直")
    .replace(/^判定直/, "判定の直");
const timings =
  /^(?:セットアップ|イニシアチブ|クリンナップ|ムーブ|マイナー|メジャー|フリー|レガシー|リアクション|戦闘前|DR直[前後]|判定の直[前後])$/;
const namesIn = (value: string) => [...value.matchAll(/《([^《》]+)》/g)].map((m) => m[1]);
function sameList(a: string[], b: string[]) {
  const names = new Set(a.map(compact));
  return (
    a.length === b.length &&
    names.size === a.length &&
    new Set(b.map(compact)).size === b.length &&
    b.every((x) => names.has(compact(x)))
  );
}

// undefined = an ordinary skill. null = a possible timing change that must
// stay at its original timing. Do not silently treat the final name of a
// choice, a quotation or a prohibition as an ordinary parent-child use.
function timingChange(skill: YtSkill): TimingChange | null | undefined {
  if (!skill.effect.includes("《") || !skill.effect.includes("使用")) return;
  const original = sentences(clean(skill.effect));
  const parts = original.map(compact);
  const instructions = parts.filter((s) => /》(?:(?:の使用)?と|を)同時に使用/.test(s));
  const clauses = parts.filter((part) =>
    /(?:《[^《》]+》|それらのスキル|そのスキル)(?:が|を)[^。]*で(?:も)?使用(?:可能|でき|することができ)/.test(
      part,
    ),
  );
  if (!clauses.length || (!instructions.length && !clauses.some((s) => s.includes("《")))) return;
  if (clauses.length !== 1) return null;
  const change =
    /^(?:この効果により[、,]?|これにより[、,]?|この効果で[、,]?)?((?:《[^《》]+》(?:(?:や|か|または|もしくは|、)?《[^《》]+》)*)|それらのスキル|そのスキル)(?:が|を)(「(?:タイミング:)?[^「」]+」|[^「」《》]+?)で(?:も)?使用(?:可能となる|可能になる|することができる|できる|可能)[。.!?]?$/.exec(
      clauses[0],
    );
  if (!change) return null;
  const timing = timingName(change[2].replace(/^「(?:タイミング:)?([^」]+)」$/, "$1"));
  if (!timings.test(timing)) return null;

  // The partner must be named by a separate sentence. Optional permission
  // can offer a copy but must not spend two sets of resources as one cast.
  if (instructions.length !== 1) return null;
  const instruction = instructions[0];
  const required = timingReferences(original[parts.indexOf(instruction)]);
  const together = required.length > 0;
  const names = together
    ? required
    : timingReferences(
        instruction.replace(/同時に使用(?:できる|可能|することができる)。?$/, "同時に使用する。"),
      );
  if (!names.length || names.length > 3 || names.some((name) => !compact(name))) return null;
  const pronoun = !change[1].startsWith("《");
  if (
    pronoun &&
    (parts.indexOf(clauses[0]) !== parts.indexOf(instruction) + 1 ||
      (change[1] === "そのスキル") !== (names.length === 1))
  )
    return null;
  if (!sameList(names, pronoun ? names : namesIn(change[1]))) return null;
  const self = parts.filter((s) => s.includes("「対象:自身」"));
  if (
    self.length &&
    (self.length !== 1 ||
      !/^(?:ただし[、,]?)?(?:この|その)?《[^《》]+》(?:(?:や|か|または|もしくは|、)?《[^《》]+》)*(?:(?:は|の対象は)「対象:自身」となる|を「対象:自身」に変更する)。?$/.test(
        self[0],
      ) ||
      !sameList(names, namesIn(self[0])))
  )
    return null;
  return { uses: names.map((name) => ({ name, timing })), together, selfOnly: self.length === 1 };
}

export function alternateTimingUses(skill: YtSkill): AlternateUse[] {
  return timingChange(skill)?.uses ?? [];
}

function learnedAlternates(
  change: TimingChange,
  skills: YtSkill[],
  owner: number,
  lookup: Map<string, number[]>,
): Alternate[] {
  const result: Alternate[] = [];
  for (const use of change.uses) {
    const pattern = compact(use.name);
    const names = pattern.endsWith(":~~")
      ? [...lookup.keys()].filter((name) => samePartner(pattern, name))
      : [pattern];
    for (const name of names) {
      const matches = lookup.get(name);
      if (!matches) continue; // Only one of the alternatives needs to have been learned.
      const i = matches[0],
        skill = skills[i];
      if (
        matches.length !== 1 ||
        i === owner ||
        /:(?:~~)?$/.test(name) ||
        skill.rewrite ||
        /パッシブ|アイテム/.test(skill.timing) ||
        result.some((x) => x.index === i)
      )
        return [];
      result.push({
        index: i,
        timing: use.timing,
        ...(change.together && !skills[owner].strategy ? { together: true } : {}),
        ...(change.selfOnly ? { selfOnly: true } : {}),
      });
    }
  }
  return result;
}
export type SkillPlacement = {
  roots: number[];
  children: Map<number, number[]>;
  alternates: Map<number, Alternate[]>;
  warnings: string[];
};
export function planSkillPlacement(skills: YtSkill[]): SkillPlacement {
  const parents = new Map<number, number>(),
    warnings: string[] = [];
  const proposed: SkillPlacement["alternates"] = new Map();
  const learned = new Map<string, number[]>();
  const byName = new Map<string, number[]>();
  skills.forEach((s, i) => {
    if (s.variant) return;
    byName.set(s.name, [...(byName.get(s.name) ?? []), i]);
    if (s.level <= 0) return;
    const key = compact(s.name);
    learned.set(key, [...(learned.get(key) ?? []), i]);
  });
  skills.forEach((s, i) => {
    // Simultaneous rewrites are emitted immediately below the normal cast.
    if (s.variant) {
      parents.set(i, s.variant.parent);
      return;
    }
    if (s.rewrite) return;

    const change = timingChange(s);
    if (change !== undefined) {
      const copies = change ? learnedAlternates(change, skills, i, learned) : [];
      if (!copies.length) {
        warnings.push(
          `《${s.name}》：使用タイミングを変える対象を一意に確認できないため、追加配置せず元のタイミングに残しました。`,
        );
      } else if (timingName(s.timing) !== copies[0].timing) {
        warnings.push(
          `《${s.name}》：自身のタイミングと変更先が異なるため、追加配置は手動で確認してください。`,
        );
      } else proposed.set(i, copies);
      return;
    }
    const names = simultaneousSkillNames(s);
    if (!names.length) return;
    if (names.length !== 1) {
      warnings.push(`《${s.name}》：同時使用先が複数あるため、元のタイミングに残しました。`);
      return;
    }
    const matches = byName.get(names[0]) ?? [];
    if (matches.length !== 1 || matches[0] === i) {
      warnings.push(
        `《${s.name}》：同時使用先の《${names[0]}》を一意に確認できないため、元のタイミングに残しました。`,
      );
      return;
    }
    parents.set(i, matches[0]);
  });
  const cycles = new Set<number>();
  for (const start of parents.keys()) {
    const path: number[] = [],
      seen = new Map<number, number>();
    let cursor: number | undefined = start;
    while (cursor !== undefined && !seen.has(cursor)) {
      seen.set(cursor, path.length);
      path.push(cursor);
      cursor = parents.get(cursor);
    }
    if (cursor !== undefined) for (const i of path.slice(seen.get(cursor)!)) cycles.add(i);
  }
  for (const i of cycles) {
    parents.delete(i);
    warnings.push(
      `《${skills[i].name}》：同時使用の参照が循環しているため、元のタイミングに残しました。`,
    );
  }
  const children = new Map<number, number[]>(),
    roots: number[] = [];
  skills.forEach((skill, i) => {
    if (skill.rewrite?.handled && !/パッシブ/.test(skill.timing)) return;
    const parent = parents.get(i);
    if (parent === undefined) roots.push(i);
    else children.set(parent, [...(children.get(parent) ?? []), i]);
  });
  const alternates: SkillPlacement["alternates"] = new Map();
  const reaches = (from: number, target: number): boolean => {
    const stack = [from],
      visited = new Set<number>();
    while (stack.length) {
      const node = stack.pop()!;
      if (node === target) return true;
      if (visited.has(node)) continue;
      visited.add(node);
      stack.push(
        ...(children.get(node) ?? []),
        ...(alternates.get(node) ?? []).map((x) => x.index),
      );
    }
    return false;
  };
  for (const [owner, copies] of proposed) {
    if (copies.some((copy) => reaches(copy.index, owner)))
      warnings.push(
        `《${skills[owner].name}》：追加配置が循環するため、元の配置だけを残しました。`,
      );
    else alternates.set(owner, copies);
  }
  return { roots, children, alternates, warnings };
}
