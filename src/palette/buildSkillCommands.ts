import { checkFormula, renderCheck, type CheckFormula } from "./checks";
import { enemyLoreCheck } from "./enemyLore";
import { resourceCommands } from "./skillResources";
import type { CustomCommandMap, YtSkill } from "../ytsheet/types";
import { detectUsageLimit } from "./detectUsageLimit";

function hasText(value: string | undefined): boolean {
  return !!value && value !== "―" && value !== "-";
}

function displayCost(skill: YtSkill): string {
  if (!hasText(skill.cost) || skill.cost === "0") return "―";
  return skill.cost;
}

function timingPhrase(timing: string): string {
  const t = timing.trim();
  if (/^《.+》$/.test(t)) return `${t}と同時に`;
  if (/セットアップ/.test(t)) return "セットアッププロセスで";
  if (/イニシアチブ/.test(t)) return "イニシアチブプロセスで";
  if (/ムーブ/.test(t)) return "ムーブアクションで";
  if (/マイナー/.test(t)) return "マイナーアクションで";
  if (/メジャー/.test(t)) return "メジャーアクションで";
  if (/クリンナップ/.test(t)) return "クリンナッププロセスで";
  if (/フリー/.test(t)) return "フリーアクションで";
  if (/戦闘不能/.test(t)) return "戦闘不能と同時に";
  if (/アイテム/.test(t)) return "プリプレイで";
  if (/リアクション/.test(t)) return "リアクションで";
  if (/レガシー/.test(t)) return "レガシーアクションで";
  if (/効果参照/.test(t)) return "";
  if (/判定.*直前|判定.*直後|DR.*直前|DR.*直後|ダメージロール.*直前|ダメージロール.*直後/.test(t))
    return `${t}に`;
  return t ? `${t}に` : "";
}

function extraInfo(skill: YtSkill): string {
  const parts: string[] = [];
  if (hasText(skill.judge) && !/自動成功|なし/.test(skill.judge))
    parts.push(`判定：${skill.judge}`);
  if (shouldShowTargetInput(skill)) parts.push(`対象：${skill.target}`);
  if (hasText(skill.range)) parts.push(`射程：${skill.range}`);
  if (hasText(skill.usage))
    parts.push(
      `使用条件：${skill.usage}${skill.usageChangedBy ? `（《${skill.usageChangedBy}》適用済）` : ""}`,
    );
  return parts.length ? ` ${parts.join(" ")}` : "";
}

function displayedEffect(skill: YtSkill): string {
  return skill.displayEffect ?? (hasText(skill.effect) ? skill.effect : "");
}

const compact = (s: string) => s.normalize("NFKC").replace(/\s/g, "").replace(/〜/g, "~");
function samePartner(reference: string, name: string): boolean {
  const ref = compact(reference),
    actual = compact(name);
  if (ref === actual) return true;
  if (!ref.endsWith(":~~")) return false;
  return actual === ref.slice(0, -3) || actual.startsWith(ref.slice(0, -2));
}

// Keep quoted effects and parenthetical examples whole, even when they contain periods.
function sentences(effect: string): string[] {
  const parts: string[] = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i < effect.length; i++) {
    const ch = effect[i];
    if ("「『（(".includes(ch)) depth++;
    else if (depth && "」』）)".includes(ch)) depth--;
    if (depth === 0 && ch === "。") {
      parts.push(effect.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < effect.length) parts.push(effect.slice(start));
  return parts;
}

// Only a complete affirmative sentence can repeat the declaration. A qualifier,
// another skill, a prohibition or an instruction inside a quote must survive.
function timingReferences(sentence: string): string[] {
  const match =
    /^(《[^《》]+》(?:(?:や|か|または|もしくは)《[^《》]+》)*)(?:(?:の使用)?と|を)同時に使用(?:する)?。?$/.exec(
      compact(sentence),
    );
  return match ? [...sentence.matchAll(/《([^》]+)》/g)].map((m) => m[1].trim()) : [];
}

function declaration(skill: YtSkill, pairedWith?: string): string {
  let timing = pairedWith ? "《" + pairedWith + "》" : skill.timing.trim();
  const effect = displayedEffect(skill);
  const parts = sentences(effect);
  const refs = parts.map(timingReferences);
  if (!timing || timing === "効果参照") {
    const names = new Set(refs.flat());
    if (names.size === 1) timing = "《" + [...names][0] + "》";
  }
  const partner = /^《([^《》]+)》$/.exec(timing)?.[1];
  const body = parts.filter((_, i) => {
    if (!partner || (!pairedWith && refs[i].length !== 1)) return true;
    return !refs[i].some((name) => samePartner(name, partner));
  });
  if (pairedWith && body.length) {
    const mark = "（《" + skill.name + "》適用済）";
    // Keep any closing notes after the attribution, e.g. a separate GM instruction.
    const change = body.findIndex((s) =>
      /(?:変更|追加|書き換え|置き換え)(?:する|る)?。?$/.test(s.trim()),
    );
    const i = change < 0 ? body.length - 1 : change;
    if (!effect.includes(mark)) body[i] = body[i].trimEnd().replace(/。?$/, (tail) => mark + tail);
  }
  const prefix = timingPhrase(timing);
  return `${prefix}《${skill.name}》${skill.level}を使用。${body.join("").trim()}${extraInfo(skill)}`
    .replace(/\s+/g, " ")
    .trim();
}

function castDeclaration(skill: YtSkill): string {
  if (!skill.variant) return declaration(skill);
  const { original, via } = skill.variant;
  // One palette command, two chat lines. Only the resolved variant generates
  // costs, checks and effect rolls. The original here is display-only.
  const fields =
    original.target !== skill.target || original.range !== skill.range ? extraInfo(skill) : "";
  return [declaration(original), declaration(via, original.name) + fields].join("\\n");
}

function passiveLine(skill: YtSkill): string {
  return `《${skill.name}》${skill.level} /${skill.timing || "―"}/${skill.judge || "―"}/${skill.target || "―"}/${skill.range || "―"}/${displayCost(skill)}/ ${displayedEffect(skill)}${extraInfo(skill)}`
    .replace(/\s+/g, " ")
    .trim();
}

function shouldShowTargetInput(skill: YtSkill): boolean {
  const target = skill.target.trim();
  if (!hasText(target)) return false;
  return !/^(自身|なし|無し|無|―|-)$/.test(target);
}

function judgementCommand(skill: YtSkill): string | null {
  const judge = skill.judge.trim();
  if (!hasText(judge) || /^(?:自動成功|なし|―|-)$/u.test(judge)) return null;
  const check = checkFormula(judge);
  if (check) return renderCheck(check);
  // For a catalogued check such as 効果参照 the declaration already names
  // the method. An invented 2D roll would be misleading.
  if (!skill.strategy && (skill.catalogId || /^(?:効果参照|対象)$/.test(judge))) return null;
  return `2D>=0 ${judge}`;
}

export function skillToLines(skill: YtSkill, custom: CustomCommandMap) {
  const lines: string[] = [];
  const resets: { scope: "scene" | "scenario"; line: string }[] = [];
  const c = custom[skill.name];
  const checks = new Map<number, CheckFormula>();
  let effectsAfter = -1;
  const isPassive = /パッシブ/.test(skill.timing);

  if (isPassive) {
    lines.push(passiveLine(skill));
  } else {
    const via = skill.variant?.via;
    lines.push(castDeclaration(skill));
    if (c?.use?.length) lines.push(...c.use);
    else lines.push(...resourceCommands(skill));
    if (via) {
      const costs = custom[via.name]?.use ?? resourceCommands(via);
      for (const command of costs) {
        const debit = /^:(MP|フェイト|HP|所持金|EP)-(\d+)$/.exec(command);
        const i = debit
          ? lines.findIndex((l) => new RegExp("^:" + debit[1] + "-[0-9]+$").test(l))
          : -1;
        if (debit && i >= 0)
          lines[i] = `:${debit[1]}-${Number(lines[i].split("-")[1]) + Number(debit[2])}`;
        else lines.push(command);
      }
      const uses = detectUsageLimit(via);
      if (uses && !custom[via.name]?.use) {
        const label = via.usesLabel ?? via.name;
        lines.push(`:${label}-1`);
        resets.push({ scope: uses.scope, line: `:${label}=max` });
      }
    }
    if (shouldShowTargetInput(skill)) lines.push("対象：");
    const judge = judgementCommand(skill),
      primary = checkFormula(skill.judge);
    const identification = skill.rewrite ? undefined : enemyLoreCheck(skill);
    if (judge && (!identification || primary?.judge !== identification.judge)) {
      if (primary) checks.set(lines.length, primary);
      lines.push(judge);
    }
    if (identification) {
      checks.set(lines.length, identification);
      lines.push(renderCheck(identification));
    }
    effectsAfter = lines.length - 1;
  }

  const lim = detectUsageLimit(skill);
  if ((!isPassive || !skill.strategy) && !c?.use && lim) {
    const counter = skill.usesLabel ?? skill.name;
    lines.push(`:${counter}-1`);
    resets.push({ scope: lim.scope, line: `:${counter}=${skill.strategy ? lim.max : "max"}` });
  }
  if (c?.reset?.length) resets.push(...c.reset.map((line) => ({ scope: "scene" as const, line })));
  return { lines, resets, usageLimit: lim, checks, effectsAfter };
}
