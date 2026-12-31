const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { editedFormulas } = require(path.join(out, "spec/edited.js"));
const { SheetGenerator } = require(path.join(out, "output/generator.js"));
const fixture = require("./calculation-fixture.cjs");
const generator = new SheetGenerator(fixture, "https://yutorize.work/ytsheet/ar2e/?id=example");
const { prepared, fields, calculation: state } = generator.newOutput(true);
const find = (match) => prepared.ranges.find((r) => r.id === prepared.targets.find(match).id);
const heal = find((t) => t.skillName === "ヒール" && t.kind === "hpHeal");
const magic = find((t) => t.skillName === "ヒール" && t.kind === "check");
const block = find((t) => t.skillName === "単体固定回復" && t.kind === "hpHeal");
const read = (palette, ...ranges) =>
  editedFormulas({
    generator,
    state,
    ...fields,
    palette,
    edited: new Set(ranges.map((r) => r.id)),
  });

test("a manual formula follows its skill and caption, not line numbers or other identical checks", () => {
  const custom = "4d + 20 HP回復量";
  const fixed = "C({CL}*12) HP回復量";
  const check = "(3)D+12>=0 魔術判定";
  const palette = ("メモ\n" + fields.palette)
    .replace(heal.expected, custom)
    .replace(magic.expected, check)
    .replace(block.expected, fixed);
  assert.equal(read(palette).size, 0);
  assert.deepEqual(
    read(palette, heal, block, magic),
    new Map([
      [heal.id, custom],
      [block.id, fixed],
      [magic.id, check],
    ]),
  );
  assert.deepEqual(read(palette, block), new Map([[block.id, fixed]]));
});

test("missing, unrecognizable, reassigned and ambiguous rows stay unresolved", () => {
  for (const replacement of [
    "",
    "不明 HP回復量",
    "4D MP回復量",
    "4D HP回復量\n2D HP回復量",
    "### ■別の見出し\n4D HP回復量",
    "《別スキル》1を使用。\n4D HP回復量",
    "\n4D HP回復量",
  ]) {
    assert.equal(
      read(fields.palette.replace(heal.expected, replacement), heal).size,
      0,
      replacement,
    );
  }
});

test("same caption in reaction and general checks resolves independently", () => {
  const evades = prepared.ranges.filter((r) => r.expected.endsWith(" 回避判定"));
  assert.equal(evades.length, 2);
  const palette = fields.palette
    .replace(evades[0].expected, "2D-1>=0 回避判定")
    .replace(evades[1].expected, "3D+2>=? 回避判定");
  assert.deepEqual(
    read(palette, ...evades),
    new Map([
      [evades[0].id, "2D-1>=0 回避判定"],
      [evades[1].id, "3D+2>=? 回避判定"],
    ]),
  );
});

test("deleting the regular weapon damage never takes the skill's weapon damage instead", () => {
  const damage = find((t) => t.id === "weapon-damage");
  const own = "4D+11 {ダメージ属性}ダメージ";
  assert.equal(read(fields.palette.replace(damage.expected, own), damage).get(damage.id), own);
  assert.equal(read(fields.palette.replace(damage.expected, ""), damage).size, 0);
});

test("ordinary and combined uses with identical checks cannot borrow one another's rolls", () => {
  const base = { ...fixture.skill[0], name: "支度", effect: "元の効果。" };
  const via = {
    ...base,
    name: "氷",
    judge: "自動成功",
    timing: "《支度》",
    effect: "《支度》と同時に使用する。《支度》の効果に「攻撃のダメージに+2Dする」を追加する。",
  };
  const g = new SheetGenerator({ ...fixture, skill: [base, via] }, generator.url);
  const { fields, prepared } = g.newOutput(true);
  const checks = prepared.ranges.filter((r) => r.id.startsWith("skill-"));
  assert.equal(checks.length, 2);
  const custom = "5D+16>=0 魔術判定";
  const palette =
    fields.palette.slice(0, checks[0].start) +
    custom +
    fields.palette.slice(checks[0].end, checks[1].start) +
    fields.palette.slice(checks[1].end);
  const result = editedFormulas({
    generator: g,
    palette,
    edited: new Set(checks.map((r) => r.id)),
  });
  assert.deepEqual(result, new Map([[checks[0].id, custom]]));
});
