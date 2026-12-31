import { mountModifierSettings } from "./modifierSettings";
import { mountBulkCheckControls, setAllCheckChoices, setAllCheckModes, type CheckChoiceControl } from "./bulkChecks";
import { groupCalculationTargets } from "./groups";
import { compatible, type Modifier, type RollTarget } from "./analysis";
import { renderRoll, TrackedPalette, type PreparedPalette, type Selection } from "./palette";
import { validateFlagName } from "./flagNames";
import { ensureFlagCommands, removeFlagCommands } from "./flagCommands";
import { emptyCalculationState, locateSavedRanges, modifierKey, targetKey, type CalculationState, type CalculationEditor } from "./sessionState";

type Hooks = { ensureFlag: (label: string, reuse: boolean, exact?: boolean) => string; renameFlag: (previous: string, requested: string) => string; removeFlag: (label: string, palette: string) => boolean; changed: () => void };
type FlagBinding = { name: string; actual?: string; retired?: boolean };
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag); node.textContent = text; return node;
}
function describe(modifier: Modifier): string {
  const p: string[] = [];
  if (modifier.amount.dice !== "0") p.push(`ダイス ${modifier.amount.dice}`);
  if (modifier.amount.fixed !== "0" || modifier.amount.fixedExpression) p.push(`固定値 ${modifier.amount.fixedExpression ?? modifier.amount.fixed}`);
  const origin = modifier.origin === "inventory" ? "（アイテム）" : modifier.level === undefined ? "（装備）" : `（スキルレベル${modifier.level}）`;
  return `${modifier.source}${origin}${modifier.variantName?`（《${modifier.variantName}》併用時のみ）`:""}：${p.join(" / ")}`;
}

/** Save/restore uses semantic keys, not the source sheet's shifting row numbers. */
export function mountCalculationEditor(host: HTMLElement, prepared: PreparedPalette, palette: HTMLTextAreaElement, hooks: Hooks, initial = emptyCalculationState()): CalculationEditor {
  host.replaceChildren();
  const located = locateSavedRanges(prepared, palette.value);
  const tracker = new TrackedPalette(located.text, located.ranges);
  const onInput = () => tracker.observe(palette.value); palette.addEventListener("input", onInput);
  const bindings = new Map<string, FlagBinding>();
  for (const m of prepared.modifiers) if (!bindings.has(m.flag)) {
    const saved = initial.flags.find(f => f.key === m.flag);
    bindings.set(m.flag, saved ? { name: saved.name, actual: saved.actual, retired: saved.retired } : { name: m.flag });
  }
  const snapshots: CalculationState["choices"] = [];
  const defaultToggles = new Map(prepared.modifiers.map(m => [modifierKey(m, prepared.modifiers), m.conditional]));
  const views: { key: string; refresh: (force?: boolean) => void; rebuild: () => void; active: () => boolean }[] = [];
  const pendingRetirement = new Set<string>();
  const retireUnusedFlags = (): number => {
    let retained = 0;
    tracker.observe(palette.value);
    for (const key of pendingRetirement) {
      const binding = bindings.get(key)!;
      if (!binding.actual) { pendingRetirement.delete(key); continue; }
      const name = binding.actual;
      if (tracker.text.includes(`{${name}}`) && views.some(view => view.key === key && view.active())) {
        pendingRetirement.delete(key);
        continue;
      }
      const candidate = new TrackedPalette(tracker.text, tracker.ranges);
      removeFlagCommands(candidate, prepared.modifiers.filter(m => m.flag === key).map(modifier => ({ modifier, flag: name })));
      if (!hooks.removeFlag(name, candidate.text)) { retained++; continue; }
      tracker.text = candidate.text;
      tracker.ranges = candidate.ranges;
      binding.name = name;
      delete binding.actual;
      binding.retired = true;
      pendingRetirement.delete(key);
    }
    palette.value = tracker.text;
    return retained;
  };
  const finishChange = (): number => {
    const retained = retireUnusedFlags();
    hooks.changed();
    return retained;
  };
  host.append(el("h3", "式に加える補正"));
  const checkControls: (CheckChoiceControl & {target: RollTarget})[] = [];
  // Only explicit edits in a common check propagate to the corresponding skill
  // rows. Keep each row's original threshold, attack scope, base and save key.
  const checkName = (t: RollTarget) => (t.judge || t.suffix).replace(/[【】\s]/g,"").replace(/[（(].*$/, "").replace(/(?:の)?判定$/, "");
  let refreshBulkControls: (force?: boolean) => void = () => {};
  const renameBinding = (modifier: Modifier, requested: string): string => {
    const binding = bindings.get(modifier.flag)!;
    const next = validateFlagName(requested), previous = binding.actual ?? binding.name;
    for (const [key, other] of bindings)
      if (key !== modifier.flag && (other.actual ?? other.name) === next)
        throw new Error(`「${next}」は別の補正で使われています。別の名前にしてください。`);
    tracker.observe(palette.value);
    const actual = hooks.renameFlag(previous, next);
    tracker.renameFlag(previous, actual);
    binding.name = actual;
    if (binding.actual) binding.actual = actual;
    const affected = views.filter(view => view.key === modifier.flag);
    for (const rebuild of new Set(affected.filter(view => view.active()).map(view => view.rebuild))) rebuild();
    for (const view of affected) view.refresh(true);
    refreshBulkControls(true);
    hooks.changed();
    return actual;
  };
  const groups: { name: string; matches: (t: RollTarget) => boolean }[] = [
    { name: "回復量", matches: t => ["hpHeal", "mpHeal"].includes(t.kind) },
    { name: "スキルの効果", matches: t => ["hpSet", "effect"].includes(t.kind) },
    { name: "ダメージ", matches: t => t.kind === "damage" },
    { name: "判定", matches: t => t.kind === "check" },
  ];
  for (const group of groups) {
    const targets = prepared.targets.filter(group.matches).filter(t => t.kind !== "check" || prepared.modifiers.some(m => compatible(m, t)));
    if (!targets.length) continue;
    const linkedGroups = groupCalculationTargets(targets, prepared.modifiers);
    const outer = el("details"); outer.open = false; outer.append(el("summary", `${group.name}（${linkedGroups.length}項目）`));
    if (group.name === "判定" && targets.some(t=>t.skillName))
      outer.append(el("p", "共通の判定で補正を変更すると、スキルの下にある同じ判定にも反映します。《スキル名》の欄では、そのスキルだけ調整できます。"));
    for (const linkedGroup of linkedGroups) {
      const linked = linkedGroup.targets, target = linked[0];
      const title = linkedGroup.title + (linked.length > 1 ? `（${linked.length}か所）` : "");
      const card = el("details"); card.dataset.targetId = target.id;
      card.style.cssText = "margin:8px 0;padding:8px;border:1px solid #ddd;border-radius:6px;overflow-wrap:anywhere";
      const summary = el("summary", title); card.append(summary);
      const candidates = prepared.modifiers.filter(m => compatible(m, target));
      const states = new Map<string, CalculationState["choices"]>();
      const preview = el("textarea"); preview.readOnly = true; preview.rows = 3;
      preview.setAttribute("aria-label", `${title}の候補式`); preview.style.cssText = "width:100%;box-sizing:border-box;margin-top:8px";
      const message = el("p"); message.setAttribute("aria-live", "polite");
      const selections = (ensure: boolean, member = 0): Selection[] => candidates.flatMap(modifier => {
        const state = states.get(modifier.id)?.[member]; if (!state?.checked) return [];
        const binding = bindings.get(modifier.flag)!;
        if (state.toggle && ensure) {
          binding.actual = hooks.ensureFlag(binding.actual ?? binding.name, !!binding.actual);
          delete binding.retired;
          pendingRetirement.delete(modifier.flag);
        }
        return [{ modifier, flag: state.toggle ? binding.actual ?? binding.name : undefined }];
      });
      const refreshPreview = () => {
        const formulas = linked.map((member, index) => renderRoll(member, selections(false, index)));
        preview.value = [...new Set(formulas)].join("\n");
        const count = [...states.values()].filter(values => values.some(value => value.checked)).length;
        summary.textContent = `${title}（選択 ${count}件）`;
      };
      const rebuild = () => {
        tracker.observe(palette.value);
        let protectedCount = 0;
        const applied: Selection[] = [];
        linked.forEach((member, index) => {
          // A preview for a hand-edited line is not a use of a status.
          const range = tracker.ranges.find(row => row.id === member.id);
          if (!range || range.edited || tracker.text.slice(range.start, range.end) !== range.expected) {
            protectedCount++;
            return;
          }
          const selected = selections(true, index);
          const formula = renderRoll(member, selected);
          tracker.replace(member.id, formula);
          applied.push(...selected.filter(s => s.flag && formula.includes(`{${s.flag}}`)));
        });
        ensureFlagCommands(tracker, applied);
        for (const m of candidates) if (bindings.get(m.flag)?.actual) pendingRetirement.add(m.flag);
        palette.value = tracker.text;
        const retained = retireUnusedFlags();
        refreshPreview();
        message.textContent = protectedCount
          ? `手編集した${protectedCount}行は上書きしていません。必要な部分だけ候補式から反映してください。`
          : "補正を反映しました。";
        if (retained) message.textContent += " ほかの式や手編集した項目で使われているフラグは残しています。";
        for (const view of views) view.refresh(); refreshBulkControls(); hooks.changed();
      };
      if (!candidates.length) card.append(el("p", "読み取れた補正候補はありません。必要な補正はチャットパレットで追加できます。"));
      for (const modifier of candidates) {
        const mk = modifierKey(modifier, prepared.modifiers);
        const memberStates = linked.map(member => {
          const tk = targetKey(member);
          const saved = initial.choices.find(c => c.target === tk && c.modifier === mk);
          return { target: tk, modifier: mk, checked: saved?.checked ?? false, toggle: saved?.toggle ?? modifier.conditional };
        });
        snapshots.push(...memberStates); states.set(modifier.id, memberStates);
        const binding = bindings.get(modifier.flag)!;
        const box = el("div"); box.style.cssText = "margin:12px 0";
        const label = el("label"); label.style.cssText = "display:flex;gap:8px;align-items:flex-start;padding:6px 0";
        const checkbox = el("input"); checkbox.type = "checkbox"; checkbox.checked = memberStates.every(s => s.checked);
        checkbox.indeterminate = memberStates.some(s => s.checked) && !checkbox.checked;
        checkbox.dataset.modifierId = modifier.id; checkbox.setAttribute("aria-label", `${title}：${modifier.source}`);
        label.append(checkbox, el("span", describe(modifier))); box.append(label);
        const setChecked = (checked: boolean) => {
          memberStates.forEach(s => { s.checked = checked; });
          if (!checked) pendingRetirement.add(modifier.flag);
          refreshControl();
        };
        const setToggle = (toggle: boolean) => {
          memberStates.forEach(s => { s.toggle = toggle; });
          if (!toggle) pendingRetirement.add(modifier.flag);
          refreshControl();
        };
        const getFlagName = () => binding.actual ?? binding.name;
        const renameFlag = (requested: string) => renameBinding(modifier, requested);
        const linkedChecks = () => checkControls.filter(c =>
          c.modifier === modifier && (c.target === target ||
            (!!c.target.skillName && checkName(c.target) === checkName(target))));
        const common = target.kind === "check" && !target.skillName;
        const refreshSettings = mountModifierSettings(box, modifier, {
          states: memberStates,
          getFlagName,
          renameFlag,
          setToggle: toggle => {
            if (common) {
              setAllCheckModes(linkedChecks(), toggle);
              refreshBulkControls();
              return;
            }
            setToggle(toggle);
            if (memberStates.some(s => s.checked)) rebuild();
            else { refreshBulkControls(); finishChange(); }
          },
        });
        const refreshControl = (force = false) => {
          checkbox.checked = memberStates.every(s => s.checked);
          checkbox.indeterminate = memberStates.some(s => s.checked) && !checkbox.checked;
          refreshSettings(force);
          refreshPreview();
        };
        views.push({ key: modifier.flag, refresh: refreshControl, rebuild, active: () => memberStates.some(s => s.checked && s.toggle) });
        if (target.attack === "weapon" && (modifier.attack === "melee" || modifier.attack === "ranged"))
          box.append(el("p", `${modifier.attack === "melee" ? "白兵" : "射撃"}攻撃専用です。この式を使う武器に適用できるか確認してください。`));
        if (target.kind === "check") checkControls.push({
          target, modifier, states: memberStates, rebuild, setChecked, setToggle, getFlagName, renameFlag, changed: finishChange,
        });
        checkbox.onchange = () => {
          if (common) {
            const controls = linkedChecks(), checked=checkbox.checked;
            if (checked && memberStates.every(s=>s.toggle===memberStates[0].toggle))
              controls.forEach(c=>c.setToggle(memberStates[0].toggle));
            setAllCheckChoices(controls, checked);
            return;
          }
          setChecked(checkbox.checked);
          rebuild();
        };
        card.append(box);
      }
      refreshPreview();
      const copy = el("button", "候補式をコピー"); copy.type = "button";
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(preview.value); message.textContent = "候補式をコピーしました。"; }
        catch { message.textContent = "コピーできませんでした。候補式の欄を選択してコピーしてください。"; }
      };
      card.append(preview, copy, message); outer.append(card);
    }
    if (group.name === "判定") refreshBulkControls = mountBulkCheckControls(outer, checkControls);
    host.append(outer);
  }
  if (prepared.reviews.length) {
    const review = el("details"); review.append(el("summary", `要確認：自動で式にしなかった効果（${prepared.reviews.length}件）`));
    for (const item of prepared.reviews) review.append(el("p", `《${item.source}》：${item.reason}`), el("p", item.effect));
    host.append(review);
  }
  // Wait for the end of a manual edit, so we never move the text cursor while typing.
  const onPaletteChange = () => {
    tracker.observe(palette.value);
    const pasted: Selection[] = [];
    for (const [key, binding] of bindings) {
      if (binding.actual) {
        if (!palette.value.includes(`{${binding.actual}}`)) pendingRetirement.add(key);
      } else if (palette.value.includes(`{${binding.name}}`) && views.some(v => v.key === key && v.active())) {
        // The user may have pasted the preview into a protected roll.
        // Never allocate a different name for an already written reference.
        if (!hooks.ensureFlag(binding.name, false, true)) continue;
        binding.actual = binding.name;
        delete binding.retired;
        for (const modifier of prepared.modifiers.filter(m => m.flag === key))
          pasted.push({ modifier, flag: binding.actual });
      }
    }
    if (pasted.length) {
      ensureFlagCommands(tracker, pasted);
      palette.value = tracker.text;
    }
    if (pendingRetirement.size || pasted.length) finishChange();
  };
  palette.addEventListener("change", onPaletteChange);
  return Object.assign(() => {
    palette.removeEventListener("input", onInput);
    palette.removeEventListener("change", onPaletteChange);
  }, {
    // These ids belong to this rendering only. A restored palette is matched
    // against the new generated ranges again, just like the correction editor.
    getEditedIds: (): ReadonlySet<string> => {
      tracker.observe(palette.value);
      const edited = new Set<string>();
      for (const range of tracker.ranges) {
        if (range.edited || tracker.text.slice(range.start, range.end) !== range.expected)
          edited.add(range.id);
      }
      return edited;
    },
    getState: (): CalculationState => ({ version: 1, flags: [...bindings].filter(([key, value]) => value.actual !== undefined || value.name !== key || value.retired).map(([key, value]) => ({ key, ...value })), choices: snapshots.filter(s => s.checked || s.toggle !== defaultToggles.get(s.modifier)).map(s => ({ ...s })) }),
  });
}
