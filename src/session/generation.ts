import { sheetPortrait } from "../ytsheet/portrait";
import { withTokenIcon } from "../ccfolia/portrait";
import { hasFlagReferences } from "../calculation/flagCleanup";
import { splitRow } from "../editor/rows";
import { GENERATOR_VERSION } from "./baseline";
import { generateSessionBase } from "../output/generator";
export { generateSessionBase } from "../output/generator";
export { characterJson, metadataOnly } from "../ccfolia/serialization";
import { parseYtsheet } from "../ytsheet/parseYtsheet";
import { assertSheetIdentity, type Snapshot } from "./model";
import { mergeText, mergeRows, mergeMetadata, type Choices, type Conflict } from "./merge";

export function planSessionUpdate(
  old: Snapshot,
  raw: Record<string, unknown>,
  choices: Choices = {},
) {
  if (assertSheetIdentity(raw, old.url) !== old.key)
    throw new Error("別のキャラクターへの上書きは行いません。");
  const fresh = generateSessionBase(raw, old.url, old.useFormula, old.calculation);
  const status = mergeRows(
    old.base.statusEdit,
    old.working.statusEdit,
    fresh.fields.statusEdit,
    "ステータス",
    3,
    fresh.reset,
    choices,
  );
  const params = mergeRows(
    old.base.paramsEdit,
    old.working.paramsEdit,
    fresh.fields.paramsEdit,
    "パラメータ",
    2,
    new Map(),
    choices,
  );
  const palette = mergeText(
    old.base.palette,
    old.working.palette,
    fresh.fields.palette,
    "チャットパレット",
    choices,
  );
  // Earlier saves could keep a deselected flag in their generated baseline.
  // If the merged text still uses it by hand, preserve the original row.
  const aliases = new Set(old.calculation.flags.map((f) => f.actual).filter(Boolean));
  // Old duration switches predate saved flag bindings. Protect them only if
  // the merged document still references one, never merely because it existed.
  if (old.generatorVersion !== GENERATOR_VERSION) {
    const commands = new Set(old.base.palette.split(/\r?\n/).map((line) => line.trim()));
    for (const row of old.base.statusEdit.split(/\r?\n/)) {
      const [label, value, max] = splitRow(row);
      if (label && value === "0" && max === "0" && commands.has(":" + label + "=1") && commands.has(":" + label + "=0"))
        aliases.add(label);
    }
  }
  const labels = new Set([status.text, params.text].join("\n").split("\n").map((line) => splitRow(line)[0]));
  for (const row of old.working.statusEdit.split(/\r?\n/)) {
    const label = splitRow(row)[0];
    if (!aliases.has(label) || labels.has(label) || choices[`ステータス:${label}`] === "incoming") continue;
    if (!hasFlagReferences(palette.text, label) && !params.text.includes(`{${label}}`)) continue;
    status.text += (status.text ? "\n" : "") + row;
    labels.add(label);
  }
  const meta = mergeMetadata(
    old.base.metadata,
    old.working.metadata,
    fresh.fields.metadata,
    choices,
  );
  const conflicts: Conflict[] = [
    ...status.conflicts,
    ...params.conflicts,
    ...palette.conflicts,
    ...meta.conflicts,
  ];
  const previous = parseYtsheet(old.raw, old.url),
    current = fresh.sheet;
  const changes: string[] = [];
  const previousImage = sheetPortrait(old.raw, old.url);
  const nextImage = sheetPortrait(raw, old.url);
  if (previousImage?.url !== nextImage?.url || previousImage?.hidden !== nextImage?.hidden) {
    changes.push(nextImage ? "キャラシの立ち絵が変わりました。" : "キャラシの立ち絵がなくなりました。");
    if (JSON.parse(meta.text).data.iconUrl) {
      const id = "コマ情報:立ち絵";
      conflicts.push({
        id,
        field: "コマの立ち絵",
        before: "ココフォリアで登録した画像を使用中",
        local: "今の立ち絵を残す",
        incoming: "コマの画像設定を外す。新しい画像はココフォリアで登録してください。",
      });
      if (choices[id] === "incoming") meta.text = withTokenIcon(meta.text);
    }
  }
  if (old.generatorVersion !== GENERATOR_VERSION)
    changes.push("ツールの生成形式を更新します。手編集と重なる部分は、残す内容を選んでください。");
  for (const [label, a, b] of [
    ["CL", old.raw.level, raw.level],
    ...Object.keys(current.abilities).map((k) => [k, previous.abilities[k], current.abilities[k]]),
  ]) {
    if (String(a ?? "") !== String(b ?? "")) changes.push(`${label}：${a ?? "―"} → ${b ?? "―"}`);
  }
  // Alternate declarations are output for one learned skill, not extra acquisitions.
  const priorSkills = new Map(previous.skills.filter(s=>!s.variant).map((s) => [s.name, s]));
  for (const skill of current.skills) {
    if (skill.variant) continue;
    const prior = priorSkills.get(skill.name);
    if (!prior) changes.push(`スキル追加：《${skill.name}》${skill.level}`);
    else if (skill.level !== prior.level)
      changes.push(`《${skill.name}》：SL ${prior.level} → ${skill.level}`);
    else if (JSON.stringify(skill) !== JSON.stringify(prior))
      changes.push(`《${skill.name}》：効果・コストなどの記載が変更されています。`);
  }
  for (const skill of previous.skills)
    if (!skill.variant && !current.skills.some((s) => !s.variant && s.name === skill.name))
      changes.push(`スキル削除・改名：《${skill.name}》（手編集と重なる部分は確認してください）`);
  for (const [name, cells] of fresh.reset)
    changes.push(`${name}：更新後 ${cells[1]} / ${cells[2]}`);
  const next: Snapshot = {
    ...old,
    generatorVersion: GENERATOR_VERSION,
    name: current.name,
    raw,
    savedAt: new Date().toISOString(),
    calculation: fresh.calculation,
    base: fresh.fields,
    working: {
      statusEdit: status.text,
      paramsEdit: params.text,
      palette: palette.text,
      metadata: meta.text,
    },
  };
  return { next, fresh, conflicts, changes, warnings: fresh.warnings };
}
