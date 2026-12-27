import { singleLineText } from "../utils/normalizeText";
import type { BenefitInput } from "./benefits";
import { key } from "./context";

type GearAction = {
  slot: string;
  timing: string;
  lines: string[];
  limit?: { label: string; scope: "scene" | "scenario"; max: number };
};
const parts: Record<string, string> = {
  HandR: "右手",
  HandL: "左手",
  Head: "頭部",
  Body: "胴部",
  Sub: "補助防具",
  Other: "装身具",
};

function actionTiming(effect: string): string {
  for (const s of effect.split("。")) {
    const named =
      /(?:^|\s)(マイナー|フリー|メジャー|ムーブ|レガシー)アクション$|(?:^|\s)(イニシアチブ|セットアップ|クリンナップ)プロセス$/.exec(
        s,
      );
    if (named) return named[1] || named[2];
    if (/^(?:戦闘前|戦闘不能|リアクション)$/.test(s)) return s;
    const immediate =
      /(判定|ダメージロール|DR)(?:の)?(?:\([^)]*\))?(直前|直後)(?:\([^)]*\))?(?:に使用(?:する)?)?$/.exec(
        s,
      );
    if (immediate) return (immediate[1] === "判定" ? "判定の" : "DR") + immediate[2];
    if (/(?:同時に使用|時に使用|際に使用|直前|直後)(?:する)?$/.test(s)) break;
  }
  return "効果参照";
}

export function gearCommands(
  raw: Record<string, unknown>,
  equipment: BenefitInput["equipment"],
  occupied: Set<string>,
): { actions: GearAction[]; warnings: string[] } {
  const actions: GearAction[] = [],
    warnings: string[] = [],
    seen = new Set<string>();
  const used = new Set([...occupied].map(key));
  for (const { slot, record } of equipment) {
    const caption = parts[slot];
    if (!caption || !record.slots.includes(slot) || seen.has(slot)) continue;
    const note = singleLineText(raw[`armament${slot}Note`]),
      name = singleLineText(raw[`armament${slot}Name`] ?? record.name);
    if (!name || !note || singleLineText(record.effectMemo) !== note) continue;
    seen.add(slot);
    // A quoted usage condition can refer to an acquired skill, not the item.
    const body = note.normalize("NFKC").replace(/「[^」]*」|『[^』]*』|《[^》]*》/g, "＿");
    if (!/(?:シーン|シナリオ)に?\d*回(?!復)/.test(body)) continue;
    const review = () =>
      warnings.push(
        `${caption}の「${name}」は対象の効果または使用回数を確定できません。備考を確認してください。`,
      );
    const limits = [...body.matchAll(/(?:シーン|シナリオ)に?\d*回(?!復)/g)];
    const chunks = body.split(/(?=効果\d+:)/);
    const selected = chunks.find((t) => /(?:シーン|シナリオ)に?\d*回(?!復)/.test(t)) ?? "";
    const part = /^効果(\d+):/.exec(selected);
    const effect = selected.slice(part?.[0].length ?? 0).trim();
    const match =
      /(?:^|。)\s*(?:この効果は)?1?(シーン|シナリオ)に?(\d+)回(?:まで)?(?:使用可能|使用できる)?(?:。|$)/.exec(
        effect,
      );
    const max = Number(match?.[2]);
    if (
      limits.length !== 1 ||
      !match ||
      !Number.isSafeInteger(max) ||
      max < 1 ||
      max > 1000000 ||
      !match.index ||
      (chunks.length > 1 && !part) ||
      /[{}｛｝=＝,，/\\:+*<>\-\s\u0000-\u001f\u007f]/.test(name) ||
      name.length > 60
    ) {
      review();
      continue;
    }
    const before = effect.slice(0, match.index).trim();
    const timing = actionTiming(before);
    if (/パッシブ/.test(before) && timing === "効果参照") {
      review();
      continue;
    }
    const duplicate = equipment.some(
      (other) => other.slot !== slot && key(other.record.name) === key(record.name),
    );
    let base = name + (duplicate ? "_" + caption : "") + "_" + match[1];
    if (used.has(key(base))) base = name + "_" + caption + "_" + match[1];
    let label = base;
    for (let i = 2; used.has(key(label)); i++) label = base + "_" + i;
    occupied.add(label);
    used.add(key(label));
    const lines = [`${caption}「${name}」の効果${part?.[1] ?? ""}を使用。${note}`];
    // Only charge an explicit fixed cost in this effect, never a price in a
    // different numbered effect, an example or a skill-cost replacement.
    const costs = [
      ...before.matchAll(
        /(?:^|。)\s*(?:この効果を使用すると)?(?:【(HP|MP)】|(フェイト))を(\d{1,6})点消費(?:する)?(?=。|$)/g,
      ),
    ];
    if (costs.length === 1 && +costs[0][3] > 0)
      lines.push(`:${costs[0][1] || costs[0][2]}-${+costs[0][3]}`);
    else if (/消費/.test(before) && !/消費する必要もない/.test(before))
      warnings.push(`「${name}」の消費は効果文を確認し、必要に応じて手動で調整してください。`);
    lines.push(`:${label}-1`);
    actions.push({
      slot,
      timing,
      lines,
      limit: { label, scope: match[1] === "シーン" ? "scene" : "scenario", max },
    });
  }
  return { actions, warnings };
}
