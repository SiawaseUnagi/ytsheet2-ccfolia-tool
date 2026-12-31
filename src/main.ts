import { existingIcon, showPortrait } from "./editor/portrait";
import { withTokenIcon } from "./ccfolia/portrait";
import { catalogReady, showMatches } from "./catalog/ui";
import { SheetGenerator } from "./output/generator";
import { mountMainView } from "./editor/view";
import { buildVariableText } from "./editor/variables";
import { ensureFlag } from "./resources/flags";
import { CORE_STATUS_LABELS } from "./resources/labels";
import { parseStatusText, parseParamsText, paramsToText } from "./editor/rows";
import {
  advanceCalculationBaseline,
  baselineNotice,
  GENERATOR_VERSION,
  combineCalculation,
  unmappedCalculation,
} from "./session/baseline";
import {
  checkFlagRename,
  replaceFlagReferences,
  replaceStatusLabel,
} from "./calculation/flagNames";
import { mountCalculationEditor } from "./calculation/ui";
import { removeUnusedFlagStatus } from "./calculation/flagCleanup";
import {
  emptyCalculationState,
  type CalculationEditor,
  type CalculationState,
} from "./calculation/sessionState";
import { fetchYtsheetJson } from "./ytsheet/fetchYtsheet";
import { characterJson, metadataOnly } from "./ccfolia/serialization";
import { fingerprint, type Fields, type Snapshot } from "./session/model";
import { switchParameterMode } from "./editor/parameterMode";
import { specEditor } from "./spec/ui";

mountMainView();

let latest = "",
  latestVars = "";
let disposeCalculationEditor: CalculationEditor | undefined;
let activeSource:
  | {
      raw: Record<string, unknown>;
      url: string;
      useFormula: boolean;
      metadata: string;
      generator: SheetGenerator;
      parameterBase: string;
      urlKey: string;
      name: string;
      base: Fields;
      canonical: Fields;
      calculationKey: string;
      unmapped: CalculationState;
      generatorVersion?: string;
    }
  | undefined;
const BASE_STATUS_LABELS = CORE_STATUS_LABELS;
const area = (id: string) => document.getElementById(id) as HTMLTextAreaElement;
function isCurrentConsumableLabel(label: string): boolean {
  return activeSource?.generator.isConsumable(label) ?? false;
}
function ensureCorrectionFlag(requested: string, reuse: boolean, exact = false): string {
  const input = area("statusEdit"),
    statuses = parseStatusText(input.value);
  const existing = new Set(statuses.map((s) => s.label));
  const name = ensureFlag(
    statuses,
    parseParamsText(area("paramsEdit").value),
    requested,
    (label) =>
      (existing.has(label) && (!reuse || label !== requested)) ||
      (activeSource?.generator.resourcePlan.some((row) => row.label === label) ?? false),
  );
  if (exact && name !== requested) return "";
  if (!existing.has(name)) input.value += `${input.value.trim() ? "\n" : ""}${name}\t0\t0`;
  return name;
}
function removeCorrectionFlag(label: string, palette: string): boolean {
  const input = area("statusEdit");
  const next = removeUnusedFlagStatus(
    input.value,
    area("paramsEdit").value,
    palette,
    label,
    (name) =>
      BASE_STATUS_LABELS.includes(name) ||
      name === "initiative" ||
      (activeSource?.generator.resourcePlan.some((row) => row.label === name) ?? false),
  );
  if (next === undefined) return false;
  input.value = next;
  return true;
}
function renameCorrectionFlag(previous: string, requested: string): string {
  const s = area("statusEdit"),
    p = area("paramsEdit"),
    palette = area("palette");
  const name = checkFlagRename(
    previous,
    requested,
    parseStatusText(s.value),
    parseParamsText(p.value),
    palette.value,
    (label) =>
      BASE_STATUS_LABELS.includes(label) ||
      label === "initiative" ||
      (activeSource?.generator.resourcePlan.some((row) => row.label === label) ?? false),
  );
  s.value = replaceStatusLabel(s.value, previous, name);
  p.value = replaceFlagReferences(p.value, previous, name);
  palette.value = replaceFlagReferences(palette.value, previous, name);
  return name;
}
function refreshVariableHelpers(): void {
  latestVars = buildVariableText(
    parseStatusText(area("statusEdit").value),
    parseParamsText(area("paramsEdit").value),
    currentCalculation().flags.flatMap((f) => (f.actual && !f.retired ? [f.actual] : [])),
    isCurrentConsumableLabel,
  );
  area("vars").value = latestVars;
}
let specTimer: ReturnType<typeof setTimeout> | undefined;
function refreshSpec(state = currentCalculation()): void {
  clearTimeout(specTimer);
  if (activeSource && disposeCalculationEditor)
    specEditor.update(state, disposeCalculationEditor.getEditedIds());
}
for (const id of ["statusEdit", "paramsEdit", "palette"]) {
  area(id).addEventListener("input", () => {
    clearTimeout(specTimer);
    specTimer = setTimeout(refreshSpec, 120);
  });
  area(id).addEventListener("change", () => refreshSpec());
}
function calculationChanged(): void {
  if (activeSource && disposeCalculationEditor) {
    const state = currentCalculation(),
      key = JSON.stringify(state);
    if (key !== activeSource.calculationKey) {
      const next = activeSource.generator.render(activeSource.useFormula, state);
      activeSource.base = advanceCalculationBaseline(
        activeSource.base,
        activeSource.canonical,
        next.fields,
      );
      activeSource.canonical = next.fields;
      activeSource.calculationKey = key;
    }
    refreshSpec(state);
  }
  // Keep the generated preview in sync. A manually edited JSON field remains
  // untouched until the user explicitly requests the normal copy operation.
  if (latest && area("outjson").value === latest) {
    latest = characterJson(workingFields());
    area("outjson").value = latest;
  }
  refreshVariableHelpers();
}
async function loadRawSheet(): Promise<Record<string, unknown>> {
  const manual = area("json").value.trim();
  if (manual) return JSON.parse(manual) as Record<string, unknown>;
  const url = (document.getElementById("url") as HTMLInputElement).value.trim();
  if (!url) throw new Error("ゆとシートURLを入力してください。");
  return (await fetchYtsheetJson(url)) as Record<string, unknown>;
}
function refreshOutputJsonFromEditedFields(): string {
  const out = area("outjson").value.trim() || latest;
  if (!out) throw new Error("先に出力してください。");
  latest = characterJson({
    statusEdit: area("statusEdit").value,
    paramsEdit: area("paramsEdit").value,
    palette: area("palette").value,
    metadata: metadataOnly(out),
  });
  area("outjson").value = latest;
  refreshVariableHelpers();
  document.getElementById("warn")!.textContent = "編集内容をココフォリアJSONに反映しました。";
  return latest;
}

function currentCalculation(): CalculationState {
  return combineCalculation(
    disposeCalculationEditor?.getState() ?? emptyCalculationState(),
    activeSource?.unmapped ?? emptyCalculationState(),
  );
}
function workingFields(): Fields {
  return {
    statusEdit: area("statusEdit").value,
    paramsEdit: area("paramsEdit").value,
    palette: area("palette").value,
    metadata: metadataOnly(area("outjson").value || latest),
  };
}
function updatePortrait(icon?: string): void {
  const fields = workingFields();
  latest = characterJson({ ...fields, metadata: withTokenIcon(fields.metadata, icon) });
  area("outjson").value = latest;
  area("outjson").dispatchEvent(new Event("input", { bubbles: true }));
}

export const sessionBridge = {
  currentFingerprint(): string | null {
    if (!activeSource || !latest) return null;
    return fingerprint({
      key: activeSource.urlKey,
      useFormula: activeSource.useFormula,
      working: workingFields(),
      calculation: currentCalculation(),
      spec: specEditor.snapshot(),
    });
  },
  capture(): Snapshot {
    if (!activeSource || !latest) throw new Error("先にキャラシを出力してください。");
    const calculation = currentCalculation();
    const base = activeSource.base;
    const working = workingFields();
    return {
      key: activeSource.urlKey,
      name: activeSource.name,
      raw: structuredClone(activeSource.raw),
      url: activeSource.url,
      useFormula: activeSource.useFormula,
      savedAt: new Date().toISOString(),
      generatorVersion: activeSource.generatorVersion,
      calculation: structuredClone(calculation),
      spec: structuredClone(specEditor.snapshot()),
      base: structuredClone(base),
      working,
    };
  },
  restore(snapshot: Snapshot): void {
    // Prepare everything before changing the editor. Loading alone never refills resources.
    const generator = new SheetGenerator(snapshot.raw, snapshot.url);
    const base = generator.render(snapshot.useFormula, snapshot.calculation);
    const json = characterJson(snapshot.working);
    disposeCalculationEditor?.();
    activeSource = {
      generator,
      raw: structuredClone(snapshot.raw),
      url: snapshot.url,
      useFormula: snapshot.useFormula,
      metadata: snapshot.base.metadata,
      parameterBase: snapshot.base.paramsEdit,
      urlKey: snapshot.key,
      name: snapshot.name,
      base: structuredClone(snapshot.base),
      canonical: base.fields,
      calculationKey: JSON.stringify(snapshot.calculation),
      unmapped: unmappedCalculation(snapshot.calculation, base.calculation),
      generatorVersion: snapshot.generatorVersion,
    };
    showMatches(base.sheet);
    showPortrait(generator, !!JSON.parse(json).data.iconUrl, updatePortrait);
    latest = json;
    (document.getElementById("url") as HTMLInputElement).value = snapshot.url;
    area("json").value = "";
    (document.getElementById("useYtsheetStyleParams") as HTMLInputElement).checked =
      snapshot.useFormula;
    area("statusEdit").value = snapshot.working.statusEdit;
    area("paramsEdit").value = snapshot.working.paramsEdit;
    area("palette").value = snapshot.working.palette;
    area("outjson").value = json;
    disposeCalculationEditor = mountCalculationEditor(
      document.getElementById("calculationEditor")!,
      base.prepared,
      area("palette"),
      {
        ensureFlag: ensureCorrectionFlag,
        renameFlag: renameCorrectionFlag,
        removeFlag: removeCorrectionFlag,
        changed: calculationChanged,
      },
      snapshot.calculation,
    );
    specEditor.open(generator, structuredClone(snapshot.spec ?? {}));
    refreshSpec();
    refreshVariableHelpers();
    document.getElementById("warn")!.textContent =
      [...base.warnings, ...baselineNotice(snapshot.generatorVersion)].join("\n") ||
      "保存内容を復元しました。";
  },
};

(document.getElementById("useYtsheetStyleParams") as HTMLInputElement).onchange = () => {
  const option = document.getElementById("useYtsheetStyleParams") as HTMLInputElement;
  if (!activeSource || option.checked === activeSource.useFormula) return;
  const previous = activeSource.useFormula,
    warn = document.getElementById("warn")!;
  if ((document.getElementById("gen") as HTMLButtonElement).disabled) {
    option.checked = previous;
    warn.textContent = "読み込み中です。完了後に変数の設定を切り替えてください。";
    return;
  }
  try {
    const plan = switchParameterMode(
      area("paramsEdit").value,
      activeSource.parameterBase,
      activeSource.generator.formula,
      activeSource.generator.fixed,
      option.checked,
    );
    // Validate and serialize before committing any changes to the visible editor.
    const json = characterJson({
      statusEdit: area("statusEdit").value,
      paramsEdit: plan.text,
      palette: area("palette").value,
      metadata: metadataOnly(area("outjson").value || latest),
    });
    area("paramsEdit").value = plan.text;
    area("outjson").value = json;
    latest = json;
    activeSource.useFormula = option.checked;
    activeSource.parameterBase = plan.baseline;
    activeSource.base.paramsEdit = plan.baseline;
    activeSource.canonical.paramsEdit = paramsToText(
      option.checked ? activeSource.generator.formula : activeSource.generator.fixed,
    );
    refreshVariableHelpers();
    area("paramsEdit").dispatchEvent(new Event("input", { bubbles: true }));
    warn.textContent = `パラメータを${option.checked ? "参照式" : "固定値"}に切り替えました。チャットパレットと補正の選択は保持しています。`;
    if (plan.retained.length)
      warn.textContent += `\n手編集した項目や数値を確定できない項目は、そのまま残しました：${plan.retained.join("、")}`;
  } catch (error) {
    option.checked = previous;
    warn.textContent = `切り替えを中止しました：${error instanceof Error ? error.message : String(error)}`;
  }
};

(document.getElementById("gen") as HTMLButtonElement).onclick = async () => {
  const warn = document.getElementById("warn")!;
  if (
    latest &&
    !window.confirm(
      "再出力すると、コマ・チャパレの手編集と補正の選択をリセットします。同じPCならスペックの設定と追記は残ります。別のPCを開く前に必要な編集を保存してください。再出力しますか？",
    )
  )
    return;
  const button = document.getElementById("gen") as HTMLButtonElement;
  button.disabled = true;
  warn.textContent = "出力中...";
  try {
    const edits = () =>
      JSON.stringify([
        area("statusEdit").value,
        area("paramsEdit").value,
        area("palette").value,
        area("outjson").value,
        currentCalculation(),
        specEditor.snapshot(),
      ]);
    const before = edits();
    await catalogReady();
    const raw = await loadRawSheet();
    if (before !== edits()) {
      throw new Error("読み込み中に編集が変わったため、内容を保護して再出力を中止しました。");
    }
    const url =
      (document.getElementById("url") as HTMLInputElement).value.trim() ||
      String(raw.sheetURL ?? "");
    const useFormula = (document.getElementById("useYtsheetStyleParams") as HTMLInputElement)
      .checked;
    const generator = new SheetGenerator(raw, url),
      generated = generator.newOutput(useFormula);
    const { sheet, fields, prepared, calculation } = generated;
    const icon = existingIcon(generator, activeSource, area("outjson").value);
    const json = characterJson(
      icon ? { ...fields, metadata: withTokenIcon(fields.metadata, icon) } : fields,
    );
    // Build and validate the complete result before replacing the existing editor.
    disposeCalculationEditor?.();
    latest = json;
    activeSource = {
      generator,
      raw: generator.raw,
      url,
      useFormula,
      metadata: fields.metadata,
      parameterBase: fields.paramsEdit,
      urlKey: generated.key,
      name: sheet.name,
      base: structuredClone(fields),
      canonical: fields,
      calculationKey: JSON.stringify(calculation),
      unmapped: emptyCalculationState(),
      generatorVersion: GENERATOR_VERSION,
    };
    area("outjson").value = json;
    area("statusEdit").value = fields.statusEdit;
    area("paramsEdit").value = fields.paramsEdit;
    area("palette").value = fields.palette;
    disposeCalculationEditor = mountCalculationEditor(
      document.getElementById("calculationEditor")!,
      prepared,
      area("palette"),
      {
        ensureFlag: ensureCorrectionFlag,
        renameFlag: renameCorrectionFlag,
        removeFlag: removeCorrectionFlag,
        changed: calculationChanged,
      },
      calculation,
    );
    activeSource.calculationKey = JSON.stringify(disposeCalculationEditor.getState());
    specEditor.open(generator);
    refreshSpec();
    refreshVariableHelpers();
    const warnings = [...generated.warnings];
    if (prepared.reviews.length)
      warnings.push(
        `自動で式にできない効果が${prepared.reviews.length}件あります。「式に加える補正」の要確認欄を確認してください。`,
      );
    warn.textContent = warnings.join("\n") || "OK";
    showMatches(sheet);
    showPortrait(generator, !!icon, updatePortrait);
    document.dispatchEvent(new Event("ytsheet:generated"));
  } catch (error) {
    warn.textContent = `出力失敗: ${String(error)}`;
  } finally {
    button.disabled = false;
  }
};
(document.getElementById("copy") as HTMLButtonElement).onclick = async () => {
  try {
    await navigator.clipboard.writeText(refreshOutputJsonFromEditedFields());
  } catch (error) {
    document.getElementById("warn")!.textContent = `コピー失敗: ${String(error)}`;
  }
};
(document.getElementById("copyVars") as HTMLButtonElement).onclick = async () => {
  refreshVariableHelpers();
  await navigator.clipboard.writeText(latestVars);
};
