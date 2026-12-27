import type { YtSkill } from "../ytsheet/types";
import { normalizeEffect } from "../calculation/expression";
import { singleLineText } from "../utils/normalizeText";

type Edit = {
  targets: string[];
  mode: "replace" | "whole" | "append";
  before?: string;
  after: string;
  properties?: Partial<Pick<YtSkill, "target" | "range">>;
};
type Directive = { edits: Edit[]; own: string; conditional: boolean };
type Source = {
  name: string;
  level: number;
  index?: number;
  directive: Directive;
  optional: boolean;
  error?: string;
};
const key = (s: string) => normalizeEffect(s).replace(/\s/g, "");
const nameList = (s: string) => [...s.matchAll(/《([^》]+)》/g)].map((m) => m[1]);
const quoteToken = "\\uE000(\\d+)\\uE001";
const refs = String.raw`(?:《[^》]+》(?:[（(][^()（）]*[）)])?(?:と|や|か|、|または|もしくは)?)+`;

// Tokenize outer quotes only. Replacements can contain periods, inner quotes,
// other skill names and their own costs, none of which belong to the author.
function quotations(effect: string) {
  const quotes: string[] = [];
  let depth = 0,
    start = 0,
    text = "";
  for (let i = 0; i < effect.length; i++) {
    const ch = effect[i];
    if (ch === "「") {
      if (depth++ === 0) start = i + 1;
    } else if (ch === "」" && depth) {
      if (--depth === 0) {
        const q = effect.slice(start, i);
        text += q === "効果" ? "効果" : `\uE000${quotes.push(q) - 1}\uE001`;
      }
    } else if (!depth) text += ch;
  }
  return { text: text.replace(/\s/g, ""), quotes, malformed: !!depth };
}

function readDirective(effect: string, timing: string): Directive | undefined {
  if (
    !/《/.test(effect + timing) ||
    !/変更|追加|書き換|置き換/.test(effect) ||
    !effect.includes("「")
  )
    return;
  if (/[\uE000\uE001]/.test(effect)) return;
  const { text, quotes, malformed } = quotations(effect);
  const prefix = `(${refs}|そのスキル|同時に使用したスキル)の`;
  const phrase = `(?:変更|書き換え|置き換え)`;
  const edits: Edit[] = [];
  const simultaneous = new RegExp(`(${refs})と同時に使用`).exec(text)?.[1] ?? timing;
  const targets = (label: string) => nameList(label.includes("《") ? label : simultaneous);
  const partial = new RegExp(
    `${prefix}(効果の)?${quoteToken}を[、,]?${quoteToken}に${phrase}`,
    "g",
  );
  for (const m of text.matchAll(partial)) {
    const before = quotes[+m[3]],
      after = quotes[+m[4]];
    if (
      !m[2] &&
      /^(?:射程|判定|コスト|対象|タイミング|使用条件|SL上限|分類|種別)[:：]/.test(before)
    )
      continue;
    if (before && after) edits.push({ targets: targets(m[1]), mode: "replace", before, after });
  }
  const whole = new RegExp(`${prefix}効果([をに])[、,]?${quoteToken}(に${phrase}|を追加)`, "g");
  for (const m of text.matchAll(whole)) {
    const after = quotes[+m[3]];
    if (after)
      edits.push({ targets: targets(m[1]), mode: m[4] === "を追加" ? "append" : "whole", after });
  }
  // Two named old clauses may share one replacement, as in Instant Recipe.
  const joint = new RegExp(
    `${prefix}効果の${quoteToken}と、?${prefix}効果の${quoteToken}を、?${quoteToken}に変更`,
  ).exec(text);
  if (joint && edits.length === 1)
    edits.unshift({
      targets: targets(joint[1]),
      mode: "replace",
      before: quotes[+joint[2]],
      after: quotes[+joint[5]],
    });
  // An additional "効果" clause after a target/range change refers to the
  // simultaneous cast. Apply the fields and the text together or leave both.
  const paired = new RegExp(`(?:に、|さらに)効果の${quoteToken}を、?${quoteToken}に変更`).exec(
    text,
  );
  if (!edits.length && paired && simultaneous.includes("《")) {
    const properties: Edit["properties"] = {};
    for (const label of quotes) {
      const field = /^(対象|射程)[:：](.+)$/.exec(label);
      if (field) properties[field[1] === "対象" ? "target" : "range"] = field[2];
    }
    if (properties.target || properties.range)
      edits.push({
        targets: nameList(simultaneous),
        mode: "replace",
        before: quotes[+paired[1]],
        after: quotes[+paired[2]],
        properties,
      });
  }
  if (!edits.length && !/(?:》|スキル)の効果[のをに]、?\uE000/.test(text)) return;
  const own = text.replace(/\uE000\d+\uE001/g, "");
  const conditional =
    malformed ||
    /(?:時|場合|効果中)に(?:有効|使用可能)|選択せよ|選択する|にすることで|いずれか|どちらか|を選ぶ/.test(
      own,
    );
  return { edits, own, conditional };
}

// Map normalized text back to the original characters, keeping full-width
// punctuation, unrelated notes and the original spelling in the palette.
function mapped(s: string) {
  let text = "";
  const start: number[] = [],
    end: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const part = s[i]
      .normalize("NFKC")
      .replace(/[×✕]/g, "*")
      .replace(/[−–]/g, "-")
      .replace(/\s/g, "");
    for (let k = 0; k < part.length; k++) {
      start.push(i);
      end.push(i + 1);
    }
    text += part;
  }
  return { text, start, end };
}
const tag = (name: string) => `（《${name}》適用済）`;
const mark = (body: string, name: string) =>
  body.includes(tag(name)) ? body : body.replace(/。?$/, (tail) => tag(name) + tail);
function change(t: YtSkill, edit: Edit, source: Source): YtSkill | undefined {
  const display = t.displayEffect ?? t.effect;
  const attribution = tag(source.name);
  if (display.includes(attribution)) return source.optional ? undefined : t;
  // Optional changes have their own explicit declaration in the paired command.
  const note = source.optional ? "" : attribution;
  // An appended effect uses the SL of the adding skill. In a replacement
  // the target's own formula and SL are retained.
  const incoming =
    edit.mode === "append" ? edit.after.replace(/[ＳS][ＬL]/g, String(source.level)) : edit.after;
  const after = incoming.replace(/。$/, "");
  if (!after || !t.effect.trim() || /^[―ー-]$/.test(t.effect)) return;
  let body = t.effect,
    shown = display;
  if (edit.mode === "replace") {
    let old = key(edit.before ?? "");
    // A shortened note may drop the introductory その before 判定.
    if (
      old.startsWith("その判定に") &&
      !key(body).includes(old) &&
      key(body).startsWith(old.slice(2))
    )
      old = old.slice(2);
    if (!old) return;
    const replace = (s: string, label: boolean) => {
      const a = mapped(s);
      const i = a.text.indexOf(old);
      if (i < 0 || i !== a.text.lastIndexOf(old)) return;
      const tail = a.end[i + old.length - 1];
      const last = old.endsWith("。") ? "。" : "";
      const head = s.slice(0, a.start[i]) + after + last;
      const rest = s.slice(tail);
      if (!label) return head + rest;
      // Annotate the changed clause, not an unrelated final restriction.
      if (last || /^(?:[。、,]|$)/.test(rest)) return mark(head, source.name) + rest;
      const boundary = rest.search(/[。]/);
      if (boundary < 0) return mark(head + rest, source.name);
      return mark(head + rest.slice(0, boundary), source.name) + rest.slice(boundary);
    };
    const newBody = replace(body, false),
      newDisplay = replace(display, !source.optional);
    if (!newBody || !newDisplay) {
      // Respect sheets that already include the full replacement.
      if (!key(body).includes(old) && key(body).includes(key(after))) {
        const i = mapped(display),
          pos = i.text.indexOf(key(after));
        if (pos < 0 || pos !== i.text.lastIndexOf(key(after))) return;
        const tail = i.end[pos + key(after).length - 1];
        return { ...t, displayEffect: display.slice(0, tail) + note + display.slice(tail) };
      }
      return;
    }
    body = newBody;
    shown = newDisplay;
  } else {
    const split = (s: string) => {
      const i = s.search(/(?:クリティカル|ファンブル)[:：]/);
      const head = (i < 0 ? s : s.slice(0, i)).trim();
      return [head ? head.replace(/。?$/, "。") : "", i < 0 ? "" : s.slice(i)];
    };
    const [current, critical] = split(body),
      [visible, visibleCritical] = split(shown);
    const append = edit.mode === "append";
    if (append && key(current).includes(key(after))) {
      if (source.optional) return;
      const mappedText = mapped(visible),
        old = key(after),
        at = mappedText.text.indexOf(old);
      if (at < 0 || at !== mappedText.text.lastIndexOf(old)) return;
      const tail = mappedText.end[at + old.length - 1];
      return {
        ...t,
        displayEffect: visible.slice(0, tail) + note + visible.slice(tail) + visibleCritical,
      };
    }
    // Keep intrinsic critical/fumble information outside a whole-effect rewrite.
    const keep = !/(?:クリティカル|ファンブル)[:：]/.test(after);
    body = (append ? current : "") + after + "。" + (keep ? critical : "");
    shown = (append ? visible : "") + after + note + "。" + (keep ? visibleCritical : "");
  }
  return { ...t, ...edit.properties, effect: body, displayEffect: shown };
}

export function isRewriteText(effect: string, timing = ""): boolean {
  return !!readDirective(effect, timing);
}
export function applyEffectRewrites(
  skills: YtSkill[],
  raw: Record<string, unknown>,
  warnings: string[],
): YtSkill[] {
  const result = skills.slice(),
    sources: Source[] = [];
  const byName = new Map<string, number[]>();
  skills.forEach((s, index) => {
    if (s.strategy || s.level <= 0) return;
    const name = key(s.name);
    byName.set(name, [...(byName.get(name) ?? []), index]);
    const directive = readDirective(s.effect, s.timing);
    if (!directive) return;
    result[index] = { ...s, rewrite: { own: directive.own, handled: false } };
    sources.push({
      index,
      name: s.name,
      level: s.level,
      optional: !/パッシブ/.test(s.timing),
      directive,
    });
  });
  for (const slot of ["HandR", "HandL", "Head", "Body", "Sub", "Other"]) {
    const name = singleLineText(raw[`armament${slot}Name`]),
      effect = singleLineText(raw[`armament${slot}Note`]);
    if (!name || !effect) continue;
    const directive = readDirective(effect, "");
    if (directive && /パッシブ/.test(effect))
      sources.push({ name, level: 0, directive, optional: false });
  }
  const plans: { source: Source; edit: Edit; index: number }[] = [];
  for (const source of sources) {
    const { edits, conditional } = source.directive;
    const owner = source.index === undefined ? undefined : skills[source.index];
    if (owner && (!Number.isSafeInteger(owner.level) || owner.level < 1))
      source.error = "変更するスキルのレベルを確認してください。";
    else if (conditional || !edits.length || edits.some((e) => !e.targets.length))
      source.error = "条件・選択内容または変更箇所を確認してください。";
    else if (owner && byName.get(key(owner.name))?.length !== 1)
      source.error = "同名の変更スキルが複数あります。";
    else if (
      owner &&
      source.optional &&
      !/^《.*》$/.test(owner.timing) &&
      !/同時に使用/.test(source.directive.own)
    )
      source.error = "タイミングと適用条件を確認してください。";
    else if (!source.level && edits.some((e) => /SL/.test(e.after)))
      source.error = "装備の参照先のSLを確認してください。";
    if (source.error) continue;
    const seen = new Set<number>();
    for (const edit of edits)
      for (const name of edit.targets) {
        const k = key(name),
          wild = k.endsWith(":~~");
        const matches = wild
          ? [...byName]
              .filter(([n]) => n.startsWith(k.slice(0, -2)) && !n.endsWith("~~"))
              .map(([, ids]) => ids)
          : [byName.get(k) ?? []];
        if (wild && !matches.length && source.optional)
          matches.push(byName.get(k.slice(0, -3)) ?? []);
        for (const ids of matches) {
          if (!ids.length) continue;
          const index = ids[0],
            target = skills[index];
          if (
            ids.length !== 1 ||
            seen.has(index) ||
            result[index].rewrite ||
            /アイテム/.test(target.timing)
          ) {
            source.error = `《${name}》の対象や変更箇所が一意に決まりません。`;
            continue;
          }
          if (source.optional && /パッシブ/.test(target.timing)) {
            source.error = "同時使用の対象がパッシブです。";
            continue;
          }
          seen.add(index);
          plans.push({ source, edit, index });
        }
      }
    if (!seen.size && !source.error)
      source.error = `変更先の${edits
        .flatMap((e) => e.targets)
        .map((n) => "《" + n + "》")
        .join("・")}がスキル欄にありません。`;
  }
  // Never pick a winner based on sheet order when two rules replace the same text.
  const claimed = new Map<number, typeof plans>();
  for (const p of plans) {
    if (p.source.optional || p.source.error || p.edit.mode === "append") continue;
    const others = claimed.get(p.index) ?? [];
    for (const prev of others) {
      if (
        prev.edit.mode === "whole" ||
        p.edit.mode === "whole" ||
        key(prev.edit.before!) === key(p.edit.before!)
      ) {
        p.source.error = prev.source.error = "同じ効果に複数の書き換えがあります。";
      }
    }
    others.push(p);
    claimed.set(p.index, others);
  }
  const order = (s: Source) => (s.optional ? 2 : s.directive.edits[0]?.mode === "append" ? 1 : 0);
  for (const source of sources.sort((a, b) => order(a) - order(b))) {
    const updates = new Map<number, YtSkill>();
    if (!source.error) {
      for (const p of plans.filter((p) => p.source === source)) {
        const target = result[p.index];
        const updated = change(target, p.edit, source);
        if (!updated) {
          source.error = `《${target.name}》の元の文と一致しないか、すでに追記されています。`;
          break;
        }
        updates.set(p.index, updated);
      }
    }
    if (source.error) {
      warnings.push(`《${source.name}》の効果変更は要確認。${source.error}`);
      continue;
    }
    if (source.index !== undefined) result[source.index].rewrite!.handled = true;
    for (const [index, updated] of updates) {
      if (!source.optional) result[index] = updated;
      else {
        const via = result[source.index!];
        result.push({ ...updated, variant: { parent: index, original: result[index], via } });
      }
    }
  }
  return result;
}
