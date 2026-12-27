import { relevantBonus } from "../calculation/effectModifiers";
import { singleLineText } from "../utils/normalizeText";
import { inventoryRows } from "../items/tableRows";
import { key, type EquipmentRecord, type GeisRecord } from "./context";

export type BenefitInput = {
  raw: Record<string, unknown>;
  equipment: { slot: string; record: EquipmentRecord }[];
  geises: { name: string; note: string; record?: GeisRecord }[];
  skills: string[];
  inventory: string[];
  findGrant: (id: string, name: string) => "skill" | "equipment" | "item" | undefined;
};

type Benefits = {
  lines: string[];
  warnings: string[];
  extras: { name: string; effect: string }[];
};

const text = (s: unknown) => singleLineText(s).replace(/[\u0000-\u001f\u007f]/g, "");

// These are review candidates, never unconditional additions to the sheet totals.
function offer(out: Benefits, name: string, effect: string) {
  if (!relevantBonus(effect)) return;
  if (/あなたへのHP回復|あなたへのMP回復/.test(effect)) return;
  if (name.length > 80 || /[{}｛｝=＝,，/\\:+*<>\-]/.test(name)) {
    out.warnings.push(`「${name}」は変数に使えない文字を含むため、補正は手動で確認してください。`);
    return;
  }
  out.extras.push({ name: name.replace(/\s+/g, "＿"), effect });
}

function addGeises(input: BenefitInput, out: Benefits) {
  const seen = new Map<string, string>();
  const conflicted = new Set<string>();
  for (const { name, note } of input.geises) {
    if (seen.has(key(name)) && seen.get(key(name)) !== text(note)) conflicted.add(key(name));
    seen.set(key(name), text(note));
  }
  seen.clear();
  const skills = new Set(input.skills.map(key));
  const owned = new Set(input.inventory.map((s) => key(s.replace(/^[\s┗└├┣│┃─━┬┼]+/, ""))));
  const equipped = new Set(input.equipment.map(({ record }) => key(record.name)));
  for (const entry of input.geises) {
    const { record } = entry;
    const name = text(entry.name),
      note = text(entry.note);
    if (!name && !note) continue;
    const label = `誓約「${name || "名称未入力"}」`;
    if (name && seen.has(key(name))) {
      if (seen.get(key(name)) !== note) {
        out.warnings.push(`${label}は同名の行で内容が異なります。元の記載を確認してください。`);
        if (note) out.lines.push(`${label}（別記） ${note}`);
      }
      continue;
    }
    seen.set(key(name), note);
    // Data Palette puts optional flavour after ●解説. Only the benefit is a
    // source of modifiers. Never scan the penalty, commentary or dedication cost.
    const parts = /^●恩恵\s*(.*?)\s*●束縛\s*(.*?)(?:\s*●解説.*)?$/.exec(note);
    if (note && !parts) {
      out.lines.push(`${label}　${note}`);
      out.warnings.push(`${label}の恩恵と束縛を分けられないため、キャラシの記載を残しました。`);
      continue;
    }
    const benefit = parts ? parts[1] : text(record?.benefit);
    const restriction = parts ? parts[2] : text(record?.restriction);
    out.lines.push(`${label}　恩恵　${benefit || "内容を確認してください。"}`);
    if (restriction) out.lines.push(`${label}　束縛　${restriction}`);
    if (conflicted.has(key(name))) continue;
    if (!record || !benefit || key(benefit) !== key(record.benefit)) {
      out.warnings.push(`${label}の恩恵を辞書と照合できません。取得先や補正を確認してください。`);
      continue;
    }
    if (/選択|いずれかを選|取得時に.*決定/.test(benefit))
      out.warnings.push(`${label}の選択内容を確認してください。`);
    offer(out, `誓約_${name}`, benefit);
    for (const grant of record.grants ?? []) {
      const target = text(grant.name);
      const kind = input.findGrant(grant.refId, grant.name);
      if (!kind) {
        out.warnings.push(
          `${label}の取得先「${target}」を特定できません。恩恵の記載を確認してください。`,
        );
      } else if (kind === "skill") {
        if (!skills.has(key(target)))
          out.warnings.push(
            `${label}で取得する《${target}》をスキル欄で確認できません。取得状況を確認してください。`,
          );
      } else if (!equipped.has(key(target))) {
        if (!owned.has(key(target)))
          out.warnings.push(`${label}で取得する「${target}」を所持品・装備欄で確認できません。`);
        else if (kind === "equipment")
          out.warnings.push(
            `${label}の「${target}」は所持品欄にあります。装備中の効果は装備欄で確認してください。`,
          );
      }
    }
  }
}

// A 3–4/5 table replaces a value. Separate numbered effects can instead
// coexist: a five-piece set may retain its three-piece benefit.
function activeEffect(effect: string, count: number): string | undefined {
  const tier = /3[~〜～]4個装備[：:]\s*(\S+)\s+5個(以上)?装備[：:]\s*(\S+)$/.exec(effect);
  if (tier) {
    if (count < 3 || (count > 5 && !tier[2])) return;
    const amount = count >= 5 ? tier[3] : tier[1];
    const statement = effect.slice(0, tier.index).trim();
    if (/に以下の修正を(?:得る|与える)。$/.test(statement) && /^[+-]\d+D?$/.test(amount))
      return statement.replace(/に以下の修正を(?:得る|与える)。$/, `に${amount}する。`);
    return `${statement}（${count}個装備時　${amount}）`;
  }
  const clauses = effect.split(/(?=リンク効果\d+[：:]|\d+個以上装備している時に有効)/);
  const active: string[] = [];
  for (const clause of clauses) {
    const range = /(\d+)(?:[~〜～](\d+))?個(以上)?装備している/.exec(clause);
    if (!range) {
      if (clauses.length > 1 || /\d+個(?:以上)?装備/.test(clause)) return;
      return effect;
    }
    if (count >= +range[1] && (range[3] || count <= +(range[2] || range[1])))
      active.push(clause.trim());
  }
  return active.join(" ") || undefined;
}

function addLinks(input: BenefitInput, out: Benefits) {
  const groups = new Map<
    string,
    { tag: string; threshold: number; effect: string; slots: Set<string>; mixed: boolean }
  >();
  for (const { slot, record } of input.equipment) {
    if (!record.slots?.length) {
      out.warnings.push(
        `「${text(record.name)}」は辞書に装備部位の指定がありません。所持・装備・騎乗の条件を確認してください。`,
      );
      continue;
    }
    const tag = text(record.link?.tag);
    if (!tag) continue;
    if (!record.slots.includes(slot)) {
      out.warnings.push(
        `「${text(record.name)}」は装備部位が一致しないためリンクの個数に含めていません。`,
      );
      continue;
    }
    const effect = text(record.link.effect),
      threshold = record.link.threshold;
    const group = groups.get(key(tag)) ?? {
      tag,
      threshold,
      effect,
      slots: new Set<string>(),
      mixed: false,
    };
    if (group.threshold !== threshold || key(group.effect) !== key(effect)) group.mixed = true;
    group.slots.add(slot);
    groups.set(key(tag), group);
  }

  // A table summary can include several sets and every tier. It is evidence
  // about the old loadout, never an additional item or an additional modifier.
  const summary = new Set<string>();
  for (const { cells } of inventoryRows(input.raw)) {
    if (key((cells[0] ?? "").replace(/^[\s┗└├┣│┃─━┬┼]+/, "")) !== "リンクアイテム効果") continue;
    const body = text(cells[2]);
    if (!body || summary.has(body)) continue;
    summary.add(body);
    for (const block of body.split(/\s+\/\s+(?=リンクアイテム[：:])/)) {
      const m =
        /^リンクアイテム[：:]\s*(.+?)[（(](\d+)\/(\d+)[）)]\s*\/\s*効果[：:]\s*(.*?)(?:\s*\/\s*構成[：:].*)?$/.exec(
          block,
        );
      const group = m && groups.get(key(m[1]));
      if (
        m &&
        group &&
        !group.mixed &&
        group.slots.size === +m[2] &&
        group.slots.size >= group.threshold &&
        group.threshold === +m[3] &&
        key(m[4].replace(/\s+\/\s+/g, " ")) === key(group.effect)
      )
        continue;
      out.lines.push(`リンク効果（転記内容・要確認）　${block}`);
      out.warnings.push(
        "所持品欄のリンク効果を現在の装備と照合できません。転記内容を追加で加算しないようにしてください。",
      );
    }
  }
  for (const { tag, effect, threshold, slots, mixed } of groups.values()) {
    const label = `リンク「${tag}」`,
      count = slots.size;
    if (mixed || !Number.isSafeInteger(threshold) || threshold < 1 || !effect) {
      out.warnings.push(
        `${label}は効果または必要装備数を特定できません。組み合わせを確認してください。`,
      );
      continue;
    }
    if (count < threshold) continue;
    const chosen = activeEffect(effect, count);
    if (!chosen) {
      out.lines.push(`${label}（${count}個装備・要確認）　${effect}`);
      out.warnings.push(`${label}の装備数に対応する段階を確認してください。`);
      continue;
    }
    // Edited notes may already include the link effect. They are rendered
    // and analysed separately as ordinary equipment.
    if (
      [...slots].some((slot) => {
        const note = key(text(input.raw[`armament${slot}Note`]));
        return note.includes(key(chosen)) || note.includes(key(effect));
      })
    ) {
      out.warnings.push(`${label}の効果が装備の備考にもあるため、装備欄の記載だけを使います。`);
      continue;
    }
    out.lines.push(`${label}（${count}個装備）　${chosen}`);
    offer(out, `リンク_${tag}`, chosen);
  }
}

export function buildBenefits(input: BenefitInput): Benefits {
  const out: Benefits = { lines: [], warnings: [], extras: [] };
  addGeises(input, out);
  addLinks(input, out);
  out.warnings = [...new Set(out.warnings)];
  return out;
}
