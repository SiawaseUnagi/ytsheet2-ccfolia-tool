const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const load = (name) => require(path.join(out, name + ".js"));
const { installCatalog, activeCatalog } = load("catalog/context");
const { setMatchChoice } = load("catalog/resolve");
const { SheetGenerator } = load("output/generator");
const { characterJson } = load("ccfolia/serialization");
const normal = "https://yutorize.work/ytsheet/ar2e/?id=local";
const strategy = "https://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/?id=local";
const base = {
  id: "local",
  characterName: "照合試験",
  level: 6,
  hpTotal: 20,
  mpTotal: 30,
  fateTotal: 5,
  skillsNum: 0,
};
const record = {
  id: "id-1",
  name: "試験魔法",
  source: "試験職",
  category: "魔術",
  timing: "メジャーアクション",
  roll: "魔術判定",
  target: "自身",
  range: "―",
  cost: 3,
  reqd: "ラウンド1回、シーンSL回",
  effect: "試験用の効果。",
  slMax: 5,
};
const item = { id: "item1", name: "試験消耗品", type: "道具", effect: "特殊な時に使用。消耗品。" };
const gear = {
  id: "gear",
  name: "試験用の帽子",
  type: "防具",
  weight: 1,
  atk: 0,
  slots: ["Head"],
  effectMemo: "マイナーアクション。試験の効果。1シーンに2回使用可能。",
  link: { tag: "", threshold: 0, effect: "" },
};
const vow = {
  id: "geis1",
  name: "試験の約束",
  benefit: "テスト。",
  restriction: "解除の条件。",
  grants: [],
};
const docs = [{ skills: [record] }, { equipment: [gear] }, { items: [item] }, { geises: [vow] }];
const raw = {
  ...base,
  skillsNum: 1,
  skill1Name: record.name,
  skill1Type: record.source,
  skill1Lv: 2,
  armamentHeadName: gear.name,
  items: "|┗試験消耗品|3|||@[0]|",
  geis1Name: vow.name,
};
afterEach(() => installCatalog([]));
test("4 file resolution precedes output, original snapshot and raw contents remain intact", () => {
  installCatalog(docs);
  const orig = structuredClone(raw);
  const gen = new SheetGenerator(raw, normal);
  const report = gen.sheet.catalog;
  assert.deepEqual(
    report.rows.map((x) => x.id),
    [record.id, gear.id, item.id, vow.id],
  );
  assert.deepEqual(gen.raw, orig);
  assert.deepEqual(raw, orig);
  const f = gen.newOutput(true).fields;
  assert.match(f.statusEdit, /試験魔法\t2\t2/);
  assert.match(f.statusEdit, /試験消耗品\t3\t0/);
  assert.match(f.palette, /:試験消耗品-1/);
  assert.match(f.palette, /:試験魔法=max/);
  assert.match(f.palette, /:試験用の帽子_シーン=max/);
  assert.equal(f.palette.split("試験の効果。").length, 2);
  assert.match(f.palette, /誓約「試験の約束」.*束縛/);
  assert(!characterJson(f).includes(record.id));
});
test("strategy skips all dictionary enrichment on both pasted and linked input", () => {
  installCatalog(docs);
  const gen = new SheetGenerator(raw, strategy);
  assert.equal(gen.sheet.catalog, undefined);
  assert.equal(gen.sheet.skills[0].effect, "");
  assert(!gen.newOutput(false).fields.palette.includes(item.effect));
});
test("manual edits, including numeric zero cost, take priority", () => {
  installCatalog(docs);
  const gen = new SheetGenerator(
    {
      ...raw,
      skill1Cost: 0,
      skill1Note: "手編集",
      skill1Reqd: "シナリオ2回",
      armamentHeadNote: "手動装備",
    },
    normal,
  );
  const f = gen.newOutput(false).fields;
  assert(!f.palette.includes(":MP-3"));
  assert(f.palette.includes("手編集"));
  assert(!f.palette.includes("試験用の帽子_シーン"));
  assert(gen.sheet.catalog.rows[0].review);
});
test("same name uses source and never shares the independent counters or custom status", () => {
  installCatalog([{ skills: [record, { ...record, id: "2", source: "別系統", cost: 6 }] }]);
  const gen = new SheetGenerator(
    {
      ...base,
      unitStatusNum: 1,
      unitStatus1Label: record.name,
      unitStatus1Value: 88,
      skill: [
        { name: record.name, type: record.source, lv: 2 },
        { name: record.name, type: "別系統", lv: 3 },
      ],
    },
    normal,
  );
  const f = gen.newOutput(false).fields;
  for (const [suffix, n] of [
    ["試験職", 2],
    ["別系統", 3],
  ]) {
    const label = "試験魔法_" + suffix;
    assert(f.statusEdit.includes(label + "\t" + n + "\t" + n));
    assert(f.palette.includes(":" + label + "-1"));
    assert(f.palette.includes(":" + label + "=max"));
  }
  assert(f.statusEdit.includes("試験魔法\t88\t0"));
  assert(!f.palette.includes(":試験魔法-1"));
  assert(f.palette.includes(":MP-3") && f.palette.includes(":MP-6"));
});
test("same-name candidates require a choice and do not change other characters", () => {
  installCatalog([{ skills: [record, { ...record, id: "2", source: "別系統", cost: 6 }] }]);
  const input = { ...base, skill: [{ name: record.name, lv: 2 }] };
  const gen = new SheetGenerator(input, normal),
    row = gen.sheet.catalog.rows[0];
  assert.equal(row.id, undefined);
  assert.equal(gen.sheet.skills[0].cost, "");
  setMatchChoice(row.choice, "2");
  assert.equal(new SheetGenerator(input, normal).sheet.skills[0].cost, "6");
  assert.equal(
    new SheetGenerator({ ...input, id: "other" }, normal.replace("local", "other")).sheet.skills[0]
      .cost,
    "",
  );
  setMatchChoice(row.choice, "");
});
test("unique old spelling aliases and exact colon name take precedence", () => {
  installCatalog([
    {
      skills: [
        { ...record, aliases: ["旧名称"] },
        { ...record, id: "2", name: "試験魔法：補助", cost: 6 },
      ],
    },
  ]);
  const gen = new SheetGenerator(
    {
      ...base,
      skill: [
        { name: "旧名称", lv: 2 },
        { name: "試験魔法:補助", lv: 1 },
      ],
    },
    normal,
  );
  assert.deepEqual(
    gen.sheet.skills.map((x) => x.catalogId),
    [record.id, "2"],
  );
  assert.equal(gen.sheet.skills[0].name, "旧名称");
});
test("discard an invalid or duplicate import as one transaction", () => {
  installCatalog(docs);
  const c = activeCatalog();
  for (const invalid of [
    { skills: [record, record] },
    { equipment: [{ name: "invalid" }] },
    raw,
    { items: [] },
  ]) {
    assert.throws(() => installCatalog([docs[3], invalid], true));
    assert.equal(activeCatalog(), c);
  }
  installCatalog([{ skills: [{ ...record, cost: 7 }] }], true);
  assert(activeCatalog().items.get(item.name).length === 1);
  assert.equal(new SheetGenerator(raw, normal).sheet.skills[0].cost, "7");
});
