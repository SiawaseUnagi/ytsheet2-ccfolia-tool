const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { buildBenefits } = require(path.join(out, "catalog/benefits.js"));

const empty = {
  raw: {},
  equipment: [],
  geises: [],
  skills: [],
  inventory: [],
  findGrant: () => undefined,
};
const slots = ["HandR", "HandL", "Body", "Head", "Sub", "Other"];
const tier = "パッシブ。装備者の武器攻撃のダメージに以下の修正を得る。3~4個装備：+2D　5個装備：+5D";
const pieces = (n, effect = tier, tag = "試験", threshold = 3) =>
  slots.slice(0, n).map((slot, index) => ({
    slot,
    record: {
      name: "部品" + index,
      slots: [slot],
      link: { tag, threshold, effect },
    },
  }));
const geis = {
  name: "試験の誓い",
  benefit: "パッシブ。回避判定に+1Dする。",
  restriction: "攻撃のダメージに-3する。",
  cost: 12,
  grants: [],
};
const geises = (record = geis, note = "") => [{ name: record.name, note, record }];

test("active link tiers are exclusive and depend only on equipped slots", () => {
  const weak = pieces(2);
  const below = buildBenefits({ ...empty, equipment: [...weak, weak[0]], inventory: ["部品2"] });
  assert.deepEqual(below.lines, []);
  assert.deepEqual(below.extras, []);
  for (const n of [3, 4, 5]) {
    const result = buildBenefits({ ...empty, equipment: pieces(n) });
    assert.equal(result.lines.length, 1);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.extras.length, 1);
    assert.match(result.extras[0].effect, n === 5 ? /\+5D/ : /\+2D/);
    assert.doesNotMatch(result.lines[0], n === 5 ? /\+2D/ : /\+5D/);
  }
});

test("numbered and cumulative links never include an inactive later tier", () => {
  for (const effect of [
    "3個以上装備している時に有効。攻撃のダメージに+5する。\n5個以上装備している時に有効。命中判定に+1Dする。",
    "リンク効果1：パッシブ。3~5個装備している場合、攻撃のダメージに+5する。リンク効果2：5個装備している時に有効。命中判定に+1Dする。",
  ]) {
    const first = buildBenefits({ ...empty, equipment: pieces(3, effect) });
    assert.match(first.lines[0], /ダメージに\+5/);
    assert.doesNotMatch(first.lines[0], /命中/);
    const both = buildBenefits({ ...empty, equipment: pieces(5, effect) });
    assert.match(both.lines[0], /ダメージに\+5.*命中判定に\+1D/);
    assert.equal(both.extras.length, 1);
  }
});

test("Data Palette summaries, duplicate transcriptions and edited notes never grant a second link bonus", () => {
  const line =
    "|リンクアイテム効果|1|リンクアイテム: 試験（3/3） / 効果: " +
    tier +
    " / 構成: 部品0、部品1、部品2||@[0]|";
  const raw = { items: line + "\n" + line };
  const current = buildBenefits({ ...empty, raw, equipment: pieces(3) });
  assert.deepEqual(current.warnings, []);
  assert.equal(current.extras.length, 1);
  assert.equal(current.lines.length, 1);
  const stale = buildBenefits({ ...empty, raw, equipment: pieces(1) });
  assert.equal(stale.extras.length, 0);
  assert.match(stale.lines[0], /要確認/);
  const notes = buildBenefits({ ...empty, raw: { armamentHandRNote: tier }, equipment: pieces(3) });
  assert.equal(notes.extras.length, 0);
  assert.match(notes.warnings[0], /装備の備考/);
});

test("mixed link texts, incompatible slots and unassigned equipment are review-only", () => {
  const gear = pieces(3, tier, "ミリタント");
  gear[2].record.link.effect = "別の効果。";
  const mixed = buildBenefits({ ...empty, equipment: gear });
  assert.equal(mixed.extras.length, 0);
  assert.match(mixed.warnings[0], /組み合わせ/);
  gear[2].record.slots = [];
  gear[0].record.slots = ["Other"];
  const slot = buildBenefits({ ...empty, equipment: gear });
  assert.equal(slot.lines.length, 0);
  assert.equal(slot.warnings.length, 2);
});

test("geis benefit and restriction are separate; penalty, flavour and geis cost cannot enter formulas", () => {
  const note = "●恩恵\n" + geis.benefit + "<br>●束縛\n" + geis.restriction + "\n●解説\n:MP-12";
  const result = buildBenefits({
    ...empty,
    geises: [...geises(geis, note), ...geises(geis, note)],
  });
  assert.equal(result.lines.length, 2);
  assert.match(result.lines[0], /恩恵.*回避/);
  assert.match(result.lines[1], /束縛.*-3/);
  assert.doesNotMatch(result.lines.join(""), /[\r\n]|:MP/);
  assert.deepEqual(result.extras, [{ name: "誓約_試験の誓い", effect: geis.benefit }]);
  assert.deepEqual(result.warnings, []);
});

test("preserve handwritten, modified, or unresolved benefits as single-line references", () => {
  for (const note of ["●恩恵\n手書き。\n●束縛\n制限。", "手書き。\n:MP-7"]) {
    const result = buildBenefits({ ...empty, geises: geises(geis, note) });
    assert.equal(result.extras.length, 0);
    assert.match(result.lines[0], /手書き/);
    assert.ok(result.warnings.length);
    assert.doesNotMatch(result.lines.join(""), /[\n\r]/);
  }
  const unknown = buildBenefits({
    ...empty,
    geises: [{ name: "未知", note: "●恩恵\n独自の恩恵\n●束縛\n独自の制限" }],
  });
  assert.match(unknown.lines[1], /独自の制限/);
  assert.equal(unknown.extras.length, 0);
});

test("fixed grants are checked across kinds without adding a second skill, item, or equipment", () => {
  const item = { name: "試験装備", kind: "item", refId: "gear01" };
  const skill = { name: "試験技", kind: "skill", refId: "skill01" };
  const record = { ...geis, benefit: "所定の装備とスキルを取得する。", grants: [item, skill] };
  const input = {
    ...empty,
    geises: geises(record),
    findGrant: (id) => (id === "gear01" ? "equipment" : "skill"),
  };
  const missing = buildBenefits(input);
  assert.equal(missing.warnings.length, 2);
  const stored = buildBenefits({ ...input, skills: ["試験技"], inventory: ["┗試験装備"] });
  assert.equal(stored.warnings.length, 1);
  assert.match(stored.warnings[0], /所持品欄にあります/);
  assert.equal(stored.extras.length, 0);
  const gear = pieces(1);
  gear[0].record.name = item.name;
  const worn = buildBenefits({
    ...input,
    skills: ["試験技"],
    equipment: gear,
    inventory: ["試験装備"],
  });
  assert.deepEqual(worn.warnings, []);
  assert.equal(worn.lines.length, 2);
  const unresolved = buildBenefits({ ...empty, geises: geises(record) });
  assert.equal(unresolved.warnings.length, 2);
  assert.ok(unresolved.warnings.every((w) => w.includes("特定できません")));
});
