import { gearCommands } from "./gearCommands";
import { readConsumableTable } from "../items/tableConsumables";
import { markOwnedGear } from "../items/ownedGear";
import {
  activeCatalog,
  attachRows,
  key,
  kindLabel,
  tableText,
  type Kind,
  type ItemRecord,
} from "./context";
import { buildBenefits, type BenefitInput } from "./benefits";
import { inventoryRows, itemLines } from "../items/tableRows";
import { singleLineText, normalizeText } from "../utils/normalizeText";
import type { ParsedSheet, YtSkill } from "../ytsheet/types";

export type MatchRow = {
  kind: Kind;
  name: string;
  detail: string;
  id?: string;
  review: boolean;
  choice?: string;
  options?: { label: string; id: string }[];
};
export type CatalogReport = {
  actions: ReturnType<typeof gearCommands>["actions"];
  rows: MatchRow[];
  lines: string[];
  extras: { name: string; effect: string }[];
};
// A manual tie-break applies only to this character and the same row evidence.
const overrides = new Map<string, string>();
export function setMatchChoice(signature: string, id: string) {
  if (id) overrides.set(signature, id);
  else overrides.delete(signature);
}
const aliases: Record<string, string> = {
  一般: "general",
  種族: "race",
  流派: "style",
  天恵: "faith",
  誓約: "geis",
  他スキル: "add",
  異才: "another",
  "パワー(共通)": "power",
};
const sourceKey = (s: string) => aliases[key(s)] ?? key(s);
const cleanName = (s: string) => s.replace(/^[\s└┗├┣│┃─━┬┼]+/, "").trim();
const ok = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
function geisRows(raw: Record<string, unknown>) {
  const array = raw.geis ?? raw.geises;
  if (Array.isArray(array))
    return array
      .slice(0, 3000)
      .flatMap((g) =>
        g && typeof g === "object"
          ? [{ name: singleLineText(g.name), note: singleLineText(g.note) }]
          : [],
      );
  const ids = new Set<number>();
  for (const field of Object.keys(raw)) {
    const m = /^geis(\d+)(?:Name|Note)$/.exec(field);
    if (m) ids.add(Number(m[1]));
  }
  return [...ids]
    .sort((a, b) => a - b)
    .slice(0, 3000)
    .map((i) => ({
      name: singleLineText(raw[`geis${i}Name`]),
      note: singleLineText(raw[`geis${i}Note`]),
    }));
}
export function resolveCatalog(sheet: ParsedSheet) {
  const data = activeCatalog(),
    orig = sheet.raw;
  const geis = geisRows(orig).filter((x) => x.name || x.note);
  if (!data && !geis.length) return;
  const raw = { ...orig };
  sheet.raw = raw;
  const rows: MatchRow[] = [],
    inventory: string[] = [],
    equipment: BenefitInput["equipment"] = [],
    geises: BenefitInput["geises"] = [];
  const names = new Map<number, ItemRecord>();
  if (data) attachRows(raw, names);
  function match<T extends { name: string; id: string }>(
    kind: Kind,
    name: string,
    all: readonly T[],
    params: {
      test?: (x: T) => boolean;
      label: (x: T) => string;
      location: string;
      signature?: unknown;
    },
  ) {
    const possible = all.length > 1 && params.test ? all.filter(params.test) : all;
    const row: MatchRow = { kind, name, review: false, detail: params.location };
    rows.push(row);
    let record = possible.length === 1 ? possible[0] : undefined;
    if (!record && all.length > 1) {
      const signature = JSON.stringify([
        sheet.baseUrl.split("#")[0],
        kind,
        params.location,
        name,
        params.signature,
        all.map((x) => x.id),
      ]);
      row.choice = signature;
      row.options = all.map((x) => ({ label: params.label(x), id: x.id }));
      record = all.find((x) => x.id === overrides.get(signature));
    }
    if (record) {
      row.id = record.id;
      row.detail += "　" + params.label(record);
      if (key(name) !== key(record.name)) {
        row.detail += "　旧表記 → " + record.name;
        row.review = true;
      }
    } else {
      row.review = true;
      row.detail += all.length
        ? "　同名候補あり。選択するまで元の記載を使用"
        : "　未登録。元の記載を使用";
    }
    return { record, row };
  }
  function info(row: MatchRow, message: string, review = true) {
    row.detail += "　" + message;
    if (review) row.review = true;
  }
  if (data?.skills.byId.size)
    sheet.skills = sheet.skills.map((skill, i) => {
      const exact = data.skills.get(skill.name);
      const full =
        exact.length === 0 && skill.name === "エフィシェント"
          ? data.skills.get("エフィシエント")
          : exact;
      // Never split a colon until the official full name has failed to match.
      const m = /^(.+?)[：:]([^：:]+)$/.exec(skill.name);
      const candidates =
        !full.length && m
          ? data.skills.get(m[1]).filter((r) => /取得する際[^。]*選択/.test(r.effect))
          : full;
      const { record: r, row } = match("skills", skill.name, candidates, {
        location: `スキル ${i + 1}`,
        signature: [skill.source, skill.effect],
        test: (x) =>
          skill.source
            ? sourceKey(x.source) === sourceKey(skill.source)
            : !!skill.effect && key(x.effect) === key(skill.effect),
        label: (x) => x.source + " ／ " + x.timing,
      });
      if (!r) return skill;
      if (skill.source && sourceKey(skill.source) !== sourceKey(r.source))
        info(row, "取得元が辞書と異なるためキャラシを優先");
      const result: YtSkill = {
        ...skill,
        catalogId: r.id,
        source: skill.source || r.source,
        category: skill.category && !/^[―ー-]+$/.test(skill.category) ? skill.category : r.category,
      };
      let filled = 0,
        edited = 0;
      const content = {
        timing: r.timing,
        judge: r.roll,
        target: r.target,
        range: r.range,
        cost: String(r.cost),
        usage: r.reqd,
        effect: r.effect,
      };
      for (const prop of Object.keys(content) as (keyof typeof content)[]) {
        const v = normalizeText(content[prop]);
        if (!ok(result[prop]) && v && v !== "―") {
          result[prop] = v;
          filled++;
        } else if (result[prop] && v && key(result[prop]) !== key(v)) edited++;
      }
      if (filled) info(row, `空欄${filled}個を補完`, false);
      if (edited) info(row, "辞書との差あり。キャラシを優先");
      if (!Number.isInteger(skill.level) || skill.level < 1 || skill.level > r.slMax)
        info(row, "取得SLを確認");
      if (/取得する際[^。]*選択/.test(result.effect) && (!m || full.length))
        info(row, "取得時の選択を確認");
      if (/使用する際[^。]*選択/.test(result.effect)) info(row, "使用時に選択");
      if (
        /(?:以下の、?(?:任意の)?|任意の)フェイトを消費|フェイトを(?:任意|[^\d。]{0,15}以下|[^\d。]{0,10}点まで)/.test(
          result.effect,
        )
      )
        info(row, "消費量を選択");
      return result;
    });
  for (const slot of ["HandR", "HandL", "Head", "Body", "Sub", "Other"]) {
    const field = "armament" + slot,
      name = singleLineText(raw[field + "Name"]);
    if (!name || !data?.equipment.byId.size) continue;
    const atk = raw[field + "Atk"],
      weight = raw[field + "Weight"],
      note = singleLineText(raw[field + "Note"]);
    const { record: r, row } = match("equipment", name, data.equipment.get(name), {
      location: (
        {
          HandR: "右手",
          HandL: "左手",
          Head: "頭部",
          Body: "胴部",
          Sub: "補助防具",
          Other: "装身具",
        } as Record<string, string>
      )[slot],
      signature: [atk, weight, note],
      test: (x) =>
        (!ok(atk) || Number(key(atk)) === x.atk) &&
        (!ok(weight) || Number(key(weight)) === x.weight),
      label: (x) => `${x.type}　攻撃力 ${x.atk} ／ 重量 ${x.weight}`,
    });
    if (!r) continue;
    equipment.push({ slot, record: r });
    if (!note && r.effectMemo) {
      raw[field + "Note"] = r.effectMemo;
      info(row, "効果メモを補完", false);
    } else if (note && key(note) !== key(r.effectMemo)) info(row, "効果メモはキャラシを優先");
    if (r.link.tag) info(row, "リンク " + r.link.tag, false);
  }
  const lines = itemLines(raw);
  let edited = false;
  for (const { line, cells } of inventoryRows(raw)) {
    const name = cleanName(cells[0] ?? "");
    if (
      cells.length !== 5 ||
      !name ||
      name === "リンクアイテム効果" ||
      !/^\d+$/.test(key(cells[1]))
    )
      continue;
    if (Number(key(cells[1])) > 0) inventory.push(name);
    if (!data) continue;
    const effect = cells[2];
    const records = data.items.get(name);
    if (!records.length && data.equipment.get(name).length) {
      const { row, record: gear } = match("equipment", name, data.equipment.get(name), {
        location: `所持品 ${line}行目`,
        label: (x) => x.type + " ／ 重量 " + x.weight,
      });
      if (gear && !gear.slots.length) {
        if (effect && key(tableText(gear.effectMemo)) === key(effect))
          names.set(line, {
            id: gear.id,
            type: gear.type,
            name: gear.name,
            effect: gear.effectMemo,
          });
        info(row, "部位指定なし。所持効果や騎乗条件を確認");
        continue;
      }
      markOwnedGear(raw, line);
      info(row, "装備の取得。所持品行から装備効果を加算しません", false);
      continue;
    }
    if (!data.items.byId.size) continue;
    const { record: r, row } = match("items", name, records, {
      location: `所持品 ${line}行目`,
      signature: effect,
      test: (x) => key(tableText(x.effect)) === key(effect),
      label: (x) =>
        records.length > 1 ? x.type + " ／ " + singleLineText(x.effect).slice(0, 65) : x.type,
    });
    if (!r) continue;
    if (effect && key(tableText(r.effect)) !== key(effect)) {
      info(row, "効果欄はキャラシを優先");
      continue;
    }
    if (!effect && r.effect) {
      const parts = lines[line - 1].split("|");
      parts[3] = tableText(r.effect);
      lines[line - 1] = parts.join("|");
      edited = true;
      info(row, "効果欄を補完", false);
    }
    names.set(line, r);
  }
  if (edited) raw.items = lines.join("\n");
  for (const [i, item] of geis.entries()) {
    const { record } = match("geises", item.name, data?.geises.get(item.name) ?? [], {
      location: `誓約 ${i + 1}`,
      signature: item.note,
      label: (x) => x.grants.map((g) => "取得 " + g.name).join("、") || "恩恵・束縛",
    });
    geises.push({ ...item, record });
  }
  const benefits = buildBenefits({
    raw,
    equipment,
    geises,
    inventory,
    skills: sheet.skills.map((x) => x.name),
    findGrant: (id, name) => {
      if (!id || !data) return;
      for (const [kind, lookup] of [
        ["skill", data.skills],
        ["equipment", data.equipment],
        ["item", data.items],
      ] as const) {
        const target = lookup.byId.get(id);
        if (target && key(target.name) === key(name)) return kind;
      }
    },
  });
  const occupied = new Set([...inventory, ...sheet.skills.map((x) => x.name)]);
  for (const field of Object.keys(raw))
    if (/^unitStatus\d+Label$/.test(field)) occupied.add(singleLineText(raw[field]));
  if (equipment.length) for (const l of readConsumableTable(raw).limits) occupied.add(l.label);
  const gear = gearCommands(raw, equipment, occupied);
  sheet.warnings.push(...gear.warnings);
  sheet.catalog = { rows, actions: gear.actions, lines: benefits.lines, extras: benefits.extras };
  sheet.warnings.push(...benefits.warnings);
  const needs = rows.filter((row) => row.review && !row.id);
  if (needs.length)
    sheet.warnings.push(
      "辞書で確定できない行があります。キャラシの記載を残しました。" +
        needs
          .slice(0, 8)
          .map((r) => kindLabel[r.kind] + "「" + r.name + "」")
          .join("、") +
        (needs.length > 8 ? " ほか" : ""),
    );
}
