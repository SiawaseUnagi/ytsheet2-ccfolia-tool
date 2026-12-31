import { CORE_STATUS_LABELS as BASE_STATUS_LABELS } from "../resources/labels";
import { DEFAULT_CONSUMABLES } from "../items/consumables";
import type { ParameterRow, StatusRow } from "./rows";
const DEFAULT_CONSUMABLE_LABELS = DEFAULT_CONSUMABLES.map((item) => item.label);
function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
export function buildVariableText(
  status: StatusRow[],
  params: ParameterRow[],
  flagNames: string[],
  isCurrentConsumableLabel: (label: string) => boolean,
): string {
  const statusLabels = unique(status.map((row) => row.label.trim())),
    paramLabels = unique(params.map((row) => row.label.trim()));
  // A skill name is not a flag. Only a bound correction with a real, uncapped
  // status may offer ON/OFF commands. Counters remain available below.
  const bound = new Set(flagNames);
  const allSkillFlags = unique(
    status
      .filter(
        ({ label, max }) =>
          bound.has(label) &&
          Number(max) === 0 &&
          !BASE_STATUS_LABELS.includes(label) &&
          !isCurrentConsumableLabel(label),
      )
      .map((row) => row.label),
  );
  const consumableLabels = statusLabels.filter(isCurrentConsumableLabel),
    optionalConsumableLabels = consumableLabels.filter(
      (label) => !DEFAULT_CONSUMABLE_LABELS.includes(label),
    );
  // A resumed pre-update sheet may not have the fixed check bonus yet.
  const checkBonus = statusLabels.includes("判定バフ") ? "+{判定バフ}" : "";
  const lines = [
    "### ■よく使う補正",
    "{判定BD}D",
    ...(checkBonus ? ["{判定バフ}"] : []),
    "{命中BD}D",
    "{回避BD}D",
    "{ダメBD}D",
    "{ダメバフ}",
    "{強心丹D}",
    ":強心丹D=1",
    ":強心丹D=0",
    "",
    "### ■ダメージ属性",
    "{ダメージ属性}",
  ];
  if (allSkillFlags.length) {
    lines.push("", "### ■スキル・フラグ候補");
    for (const label of allSkillFlags)
      lines.push(`{${label}}`, `{${label}}D`, `:${label}=1`, `:${label}=0`);
  }
  if (optionalConsumableLabels.length) {
    lines.push("", "### ■消耗品コマンド");
    for (const label of optionalConsumableLabels) lines.push(`:${label}-1`);
  }
  lines.push("", "### ■基本ステータス");
  for (const label of statusLabels) lines.push(`{${label}}`);
  lines.push("", "### ■判定・能力値");
  for (const label of paramLabels) lines.push(`{${label}}`);
  lines.push(
    "",
    "### ■式の部品",
    "({命中ダイス}+{判定BD}+{命中BD})D+{命中}" + checkBonus,
    "({回避ダイス}+{判定BD}+{回避BD})D+{回避}" + checkBonus,
    "({魔術判定ダイス}+{判定BD}+{命中BD})D+{魔術判定}" + checkBonus,
    "({攻撃ダイス}+{ダメBD})D+{攻撃力}+{ダメバフ}",
    "c(-{物理防御力})",
    "c(-{魔法防御力})",
  );
  return lines.join("\n");
}
