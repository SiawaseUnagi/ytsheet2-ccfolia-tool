import type { RollTarget } from "../calculation/analysis";
import { renderRoll, type Selection } from "../calculation/palette";
import { selectionsFor, targetKey } from "../calculation/sessionState";
import { parseStatusText } from "../editor/rows";
import { readConsumableTable } from "../items/tableConsumables";
import { detectUsageLimit } from "../palette/detectUsageLimit";
import { singleLineText as clean } from "../utils/normalizeText";
import { numericValue } from "../utils/safeNumber";
import type { YtSkill } from "../ytsheet/types";
import { editedFormulas } from "./edited";
import { formatRoll, makeRollResolver, type RollStyle } from "./rolls";
import { extraSupport } from "./support";
import {
  enabled,
  headings,
  profileFields,
  sectionOrder,
  type Bonus,
  type Section,
  type SpecInput,
  type SpecPrefs,
  type Specification,
} from "./types";

const compact = (parts: (string | false | undefined)[], sep = "　") =>
  parts.filter(Boolean).join(sep);
const keyOf = (t: RollTarget) => targetKey(t);
const indexOf = (t: RollTarget) => Number(/^skill-(\d+)-/.exec(t.id)?.[1]);
const kindNames = { weapon: "武器攻撃", melee: "白兵攻撃", ranged: "射撃攻撃", magic: "魔法攻撃" };

function skillLabel(prefs: SpecPrefs, name: string, level: number, max?: number) {
  const suffix =
    prefs.sl === "name"
      ? ""
      : prefs.sl === "uses" && max
        ? max + "回"
        : level === 1 && !enabled(prefs, "slOne")
          ? ""
          : prefs.sl === "explicit"
            ? "SL" + level
            : String(level);
  return "《" + name + "》" + suffix;
}

export function buildSpec(input: SpecInput, prefs: SpecPrefs = {}): Specification {
  const { generator, state, edited, statusEdit, paramsEdit, palette } = input;
  const { sheet, prepared, raw } = generator;
  const on = (key: string, initial = true) => enabled(prefs, key, initial);
  const sections: Section[] = sectionOrder(prefs).map((id) => ({
    id,
    label: headings[id] || "自由記述",
    title: prefs["title:" + id]?.trim() || headings[id] || "自由記述",
    selected: on("section:" + id, id !== "explore"),
    rows: [],
  }));
  const byId = new Map(sections.map((s) => [s.id, s]));
  const warnings = new Set<string>(),
    seen = new Set<string>();
  function row(
    section: string,
    key: string,
    label: string,
    text: string,
    initial = true,
    bonuses: Bonus[] = [],
  ) {
    const id = section + ":" + key;
    if (seen.has(id)) return;
    seen.add(id);
    const selected = on("row:" + id, initial);
    const override = prefs["edit:" + id]?.trim();
    const value = override || text;
    const note = prefs["note:" + id]?.trim();
    byId.get(section)!.rows.push({
      id,
      label,
      selected,
      bonuses,
      text: compact([value, note && "※" + note], "\n"),
    });
    if (selected && byId.get(section)!.selected && value.includes("要確認")) warnings.add(label);
  }
  const resolve = makeRollResolver(statusEdit, paramsEdit);
  const roll = (expr: string) => {
    const value = resolve(expr);
    return value ? formatRoll(value, prefs.numbers as RollStyle | undefined) : undefined;
  };
  const manual = editedFormulas(input);
  const readRoll = (target: RollTarget, bonuses: Bonus[]) => {
    if (edited.has(target.id)) {
      const line = manual.get(target.id);
      return (line && roll(line)) || "要確認";
    }
    const chosen = selectionsFor(prepared, target, state);
    const occurrences = new Map<string, number>();
    const active = chosen.flatMap<Selection>(({ modifier, flag }) => {
      const source = modifier.source + (modifier.variantName ? "＋" + modifier.variantName : "");
      const name = JSON.stringify([keyOf(target), modifier.origin, source]);
      const count = occurrences.get(name) ?? 0;
      occurrences.set(name, count + 1);
      const key = name + "#" + count;
      const normal = flag ? resolve("{" + flag + "}")?.fixed : 1;
      const use = on("use:" + key, normal !== undefined && normal !== 0);
      const note = on("mention:" + key, !!flag || modifier.conditional);
      bonuses.push({ key, source, on: use, note, flag: !!flag });
      if (flag && prefs["use:" + key] === undefined) return [{ modifier, flag }];
      return use ? [{ modifier, flag: undefined }] : [];
    });
    return roll(renderRoll(target, active)) ?? "要確認";
  };
  const include = (text: string, bonuses: Bonus[]) => {
    const sources = [...new Set(bonuses.filter((b) => b.on && b.note).map((b) => b.source))];
    return sources.length ? text + "\n※" + sources.join("、") + "込み" : text;
  };
  const targets = prepared.targets.filter(
    (t) => (!t.skillName || sheet.skills[indexOf(t)]?.level > 0) && !/-copy-\d+/.test(t.id),
  );
  const findCheck = (name: string, common = true) =>
    targets.find(
      (t) => !t.skillName && t.judge === name + "判定" && (t.checkThreshold === "?") === common,
    );
  const stats = new Map(parseStatusText(statusEdit).map((s) => [s.label, s]));
  const maximum = (name: string) => numericValue(stats.get(name)?.max);
  const current = (name: string) => numericValue(stats.get(name)?.value);
  const hp = maximum("HP"),
    move = current("移動力");
  const ability = genericBaseValue(raw, ["battleTotalIni", "initiative", "行動値"]);
  const classes = compact(
    [clean(raw.classMain), clean(raw.classSupport), clean(raw.classTitle || raw.classTitleClass)],
    "／",
  );
  const cl = resolve("{CL}")?.fixed;
  const extra = compact([cl !== undefined && "CL" + cl, classes]);
  row(
    "profile",
    "pc",
    "PC名",
    "PC名：" + sheet.name + (on("classes", false) && extra ? "（" + extra + "）" : ""),
  );
  const guild = prefs.guild ?? clean(raw.guildName);
  row("profile", "guild", "所属ギルド", guild || on("empty", false) ? "所属ギルド：" + guild : "");
  for (const [key, label] of Object.entries(profileFields)) {
    if (key === "notes") continue;
    const value = prefs[key]?.trim() || "";
    row("profile", key, label, value || on("empty", false) ? label + "：" + value : "");
  }
  const limit = numericValue(raw.fateLimit);
  row(
    "stats",
    "resources",
    "HP・MP・フェイト",
    compact([
      "HP：" + (hp === undefined ? "要確認" : hp + (on("hpPlus", false) ? 10 : 0)),
      on("mp") && "MP：" + (maximum("MP") ?? "要確認"),
      on("fate") &&
        "フェイト：" +
          (maximum("フェイト") ?? "要確認") +
          (on("limit") && limit !== undefined ? "（使用上限" + limit + "）" : ""),
    ]),
  );
  const generalEvade = findCheck("回避"),
    reaction = findCheck("回避", false);
  const evade = reaction && edited.has(reaction.id) ? reaction : (generalEvade ?? reaction);
  const evadeBonuses: Bonus[] = [];
  let evadeText = evade ? readRoll(evade, evadeBonuses) : "要確認";
  if (
    generalEvade &&
    reaction &&
    edited.has(generalEvade.id) &&
    edited.has(reaction.id) &&
    readRoll(generalEvade, []) !== evadeText
  )
    evadeText = "要確認";
  row(
    "stats",
    "def",
    "防御力・回避",
    include(
      "防御力：" +
        (current("物理防御力") ?? "要確認") +
        "/" +
        (current("魔法防御力") ?? "要確認") +
        "　回避：" +
        evadeText,
      evadeBonuses,
    ),
    true,
    evadeBonuses,
  );
  row(
    "stats",
    "move",
    "行動値・移動力",
    "行動値：" +
      (ability ?? "―") +
      "　移動力：" +
      (move === undefined
        ? "要確認"
        : move + "m" + (on("sq", false) ? "（" + Math.ceil(move / 5) + "Sq）" : "")),
  );
  const handled = new Set<string>();
  const learned = sheet.skills.filter((s) => !s.variant && s.level > 0);
  for (const s of learned) {
    const usage = detectUsageLimit(s);
    const label = skillLabel(prefs, s.name, s.level, usage?.max);
    if (usage) row(usage.scope, s.usesLabel ?? s.name, s.name, label);
    if (/^(カバーリング|カバームーブ|アラウンドカバー)$/.test(s.name)) {
      row("cover", s.name, s.name, label);
      handled.add(s.name);
    }
  }
  const actions = [
    ...(sheet.catalog?.actions ?? []).flatMap((a) => (a.limit ? [a.limit] : [])),
    ...readConsumableTable(raw).limits,
  ];
  for (const a of actions) {
    const name = a.label.replace(/_(シーン|シナリオ)(?:_\d+)?$/, "");
    row(
      a.scope,
      "gear:" + a.label,
      name,
      "「" + name + "」" + (prefs.sl === "uses" ? a.max + "回" : ""),
      false,
    );
  }
  const location = (s?: YtSkill) => {
    if (!s || !on("ranges")) return "";
    const data = [s.target, s.range]
      .map(clean)
      .filter(
        (v) => v && (on("self") || !v.startsWith("自身")) && !/^(?:[-―ー–－]+|効果参照)$/.test(v),
      );
    return [...new Set(data)].join("/");
  };
  const self = (v?: string) => (on("self") && v?.startsWith("自身") ? "・自身" : "");
  const lore = targets.filter((t) => t.skillName && t.judge === "エネミー識別判定");
  const namedDamage = targets.some((t) => t.skillName && t.kind === "damage");
  // A healer carrying a staff is not necessarily acting as an attacker.
  const supportRole = targets.some(
    (t) => t.skillName && ["hpHeal", "mpHeal", "effect"].includes(t.kind),
  );
  const martial = learned.some((s) => /武器攻撃|白兵攻撃|射撃攻撃/.test(s.effect));
  const basicAttack =
    !namedDamage &&
    (!supportRole || martial) &&
    (sheet.weapons.length > 0 || Number(raw.battleTotalAtk) > 0);
  const attacks = targets.filter((t) => t.kind === "damage");
  const attrs = Array.from(palette.matchAll(/^\/\/ダメージ属性=([^\r\n]+)/gm), (m) =>
    clean(m[1]),
  ).filter((v) => !v.includes("〈〉"));
  const attribute = attrs.length === 1 ? attrs[0] + "ダメージ" : "";
  const labelOf = (s?: YtSkill) =>
    s ? "《" + s.name + "》" + (s.variant ? "＋《" + s.variant.via.name + "》" : "") : "";
  for (const t of attacks) {
    const index = indexOf(t),
      s = sheet.skills[index],
      bonuses: Bonus[] = [];
    if (s) handled.add(s.name);
    const hit = s
      ? targets.find(
          (c) => indexOf(c) === index && c.kind === "check" && c.judge !== "エネミー識別判定",
        )
      : (findCheck("命中", false) ?? findCheck("命中"));
    const caption = labelOf(s) || "通常の武器攻撃";
    const check = hit ? readRoll(hit, bonuses) : s?.judge === "自動成功" ? "自動成功" : "要確認";
    const damage = readRoll(t, bonuses);
    const attr = t.suffix === "{ダメージ属性}ダメージ" ? attribute : t.suffix;
    const title = compact([caption, s && t.attack && kindNames[t.attack], location(s)]);
    const value = title + "\n命中：" + check + "　ダメージ：" + damage + (attr ? "　" + attr : "");
    row(
      "attack",
      keyOf(t),
      caption,
      include(value, bonuses),
      s ? !s.variant : basicAttack,
      bonuses,
    );
  }
  for (const t of targets) {
    const s = sheet.skills[indexOf(t)],
      caption = labelOf(s);
    if (!s || t.kind === "damage") continue;
    const bonuses: Bonus[] = [];
    let group: string,
      kind = "";
    if (t.judge === "エネミー識別判定") {
      group = "lore";
      kind = t.suffix.replace(/^エネミー識別判定/, "");
    } else if (t.kind === "check") continue;
    else if (t.kind === "effect") group = t.supportRole === "reduction" ? "reduce" : "boost";
    else {
      group = "heal";
      kind = t.kind === "hpSet" ? "HP設定値" : t.kind === "mpHeal" ? "MP" : "HP";
      if (t.suffix.includes("消費フェイト")) kind += "（消費フェイト1点あたり）";
    }
    handled.add(s.name);
    const amount = readRoll(t, bonuses);
    const details = group === "lore" ? "" : location(s);
    const value =
      caption +
      "　" +
      (kind ? kind + " " : "") +
      amount +
      (t.kind === "effect" && /^-?\d+$/.test(amount) ? "点" : "");
    const text = compact([value + (details || group === "lore" ? "" : self(s.target)), details]);
    row(
      group,
      keyOf(t),
      caption + (kind ? " " + kind : ""),
      include(text, bonuses),
      !s.variant,
      bonuses,
    );
  }
  for (const name of ["エネミー識別", "トラップ探知", "トラップ解除", "危険感知", "アイテム鑑定"]) {
    const t = findCheck(name);
    if (!t) continue;
    const bonuses: Bonus[] = [],
      text = name + "：" + readRoll(t, bonuses);
    const identify = name === "エネミー識別";
    row(
      identify ? "lore" : "explore",
      name,
      name,
      include(text, bonuses),
      !identify ||
        (!lore.length &&
          learned.some((s) => /エネミー識別/.test(s.effect) && /パッシブ/.test(s.timing))),
      bonuses,
    );
  }
  for (const x of extraSupport(sheet, handled, roll)) {
    const name = x.level === undefined ? "「" + x.name + "」" : skillLabel(prefs, x.name, x.level);
    const desc =
      x.kind === "support"
        ? on("brief") && x.description
          ? "\n┗" + x.description
          : ""
        : "　" + x.description + (/^\d+$/.test(x.description) ? "点" : "");
    row(
      x.kind,
      "extra:" + x.name + ":" + (x.level === undefined ? "gear" : "skill"),
      x.name,
      name + desc + (x.self ? self("自身") : ""),
      !x.optional,
    );
  }
  row("url", "sheet", "キャラシURL", generator.key);
  const parts: string[] = [];
  let previous = "";
  for (const s of sections) {
    if (!s.selected) continue;
    const more = prefs["extra:" + s.id]?.trim();
    const lines = s.rows.filter((r) => r.selected && r.text).map((r) => r.text);
    const list = ["scene", "scenario", "cover"].includes(s.id);
    if (s.id === "notes" && prefs.notes?.trim()) lines.push(prefs.notes.trim());
    if (!lines.length && !more && !on("empty", false)) continue;
    const body = compact([lines.join(list && !on("breaks", false) ? "　" : "\n"), more], "\n");
    const plain = ["profile", "stats", "url"].includes(s.id);
    const inline = list || s.id === "notes";
    const block =
      plain && !prefs["title:" + s.id]
        ? body
        : inline
          ? s.title + "：" + body
          : s.title +
            (body
              ? "\n" +
                body
                  .split("\n")
                  .map((l) => "　" + l)
                  .join("\n")
              : "");
    if (block) {
      const compact =
        (s.id === "stats" && previous === "profile") ||
        (s.id === "scenario" && previous === "scene");
      parts.push((compact ? "\n" : "\n\n") + block);
      previous = s.id;
    }
  }
  return { sections, text: parts.join("").trim(), warnings: [...warnings] };
}
function genericBaseValue(raw: Record<string, unknown>, keys: string[]) {
  for (const k of keys) if (k in raw) return numericValue(raw[k]);
}
