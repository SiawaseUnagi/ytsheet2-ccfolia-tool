const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const load = (name) => require(path.join(out, name + ".js"));
const { SheetGenerator } = load("output/generator");
const { skillToLines } = load("palette/buildSkillCommands");
const { applyUsageOverrides } = load("palette/usageOverrides");
const { detectUsageLimit } = load("palette/detectUsageLimit");
const { resourceCommands } = load("palette/skillResources");
const { skillRolls } = load("calculation/analysis");
const url = "https://yutorize.work/ytsheet/ar2e/?id=usage";
const strategy = "https://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/?id=usage";
const skill = (name, usage, lv, extra = {}) => ({
  name,
  lv,
  usage,
  effect: "",
  timing: "メジャーアクション",
  judge: "自動成功",
  cost: "0",
  target: "自身",
  range: "―",
  ...extra,
});
const input = (skills) => ({
  characterName: "試験",
  id: "usage",
  level: 5,
  hpTotal: 40,
  mpTotal: 50,
  fateTotal: 5,
  skill: skills,
});
const sorted = (rows) => rows.map((r) => [r.label, r.value, r.max]);
const uses = (gen) => sorted(gen.resourcePlan.filter((r) => r.kind === "uses"));

for (const [name, short] of [
  ["ディバインコール", "ラウンド"],
  ["マインドマスター", "セットアッププロセス"],
  ["ダークコート", "メインプロセス"],
  ["スタイル：ムゲン", "メインプロセス"],
]) {
  test(name + " only spends scene uses and retains the shorter restriction", () => {
    const usage = short + "1回、シーンSL回";
    const gen = new SheetGenerator(input([skill(name, usage, 3)]), url);
    const text = gen.newOutput(true).fields.palette;
    assert.deepEqual(uses(gen), [[name, "3", "3"]]);
    assert.ok(text.includes("使用条件：" + usage));
    const lines = text.split("\n").filter((x) => x.startsWith(":" + name));
    assert.deepEqual(lines, [":" + name + "-1", ":" + name + "=max"]);
    assert.ok(
      text
        .split("### ■シーン終了時リセット\n")[1]
        .split("### ■")[0]
        .includes(":" + name + "=max"),
    );
    assert.ok(!gen.resourcePlan.some((row) => row.label.includes(short)));
  });
}

for (const [changer, target, original, modified, level] of [
  ["プリペアード", "パリペイティア", "シーン1回", "シーン2回", 1],
  ["アーツ：クラン", "スタイル：クラン", "決戦、シーン1回", "シーン3回", 2],
  ["フェイタルバスター", "グランドバスター", "シーン1回", "シーン4回", 3],
  ["チェンジデスティニー", "運命の手", "シナリオ1回", "シナリオ2回", 1],
  ["ムーブオーダー", "陣形", "シナリオ3回", "シナリオ4回", 1],
]) {
  const passive = skill(changer, "―", level, {
    timing: "パッシブ",
    effect: "《" + target + "》の「使用条件：" + original + "」を変更する。",
  });
  test(changer + " changes the other entry's count irrespective of row order", () => {
    const active = skill(target, original, level === 1 ? 1 : 5);
    for (const list of [
      [active, passive],
      [passive, active],
    ]) {
      const raw = input(list);
      const before = structuredClone(raw);
      const gen = new SheetGenerator(raw, url);
      const text = gen.newOutput(false).fields.palette;
      const n = modified.match(/\d+/)[0];
      assert.deepEqual(uses(gen), [[target, n, n]]);
      assert.equal(gen.sheet.skills.find((s) => s.name === target).usage, modified);
      assert.ok(
        text
          .split("\n")
          .some(
            (x) =>
              x.includes("《" + target + "》") &&
              x.includes("を使用。") &&
              x.includes("使用条件：" + modified),
          ),
      );
      assert.ok(text.includes(":" + target + "-1"));
      assert.ok(text.includes(":" + target + "=max"));
      assert.ok(!text.includes(":" + changer + "-1"));
      assert.ok(!text.includes(":" + changer + "=max"));
      assert.deepEqual(raw, before);
    }
  });
  test(changer + " cannot create a phantom counter when the target is absent", () => {
    const gen = new SheetGenerator(input([passive]), url);
    assert.deepEqual(uses(gen), []);
    assert.ok(gen.warnings.some((x) => x.includes(target)));
  });
}

test("short limits stay in the declaration without counters", () => {
  for (const usage of [
    "ラウンド１回",
    "防御中1回",
    "メインプロセス1回",
    "セットアッププロセス1回",
  ]) {
    const gen = new SheetGenerator(input([skill("試験", usage, 2)]), url);
    assert.deepEqual(uses(gen), []);
    const text = gen.newOutput(true).fields.palette;
    assert.ok(text.includes("使用条件：" + usage));
    assert.ok(!text.includes(":試験-1"));
  }
});

test("an explicit passive use limit can be spent, unlike a quotation in its effect", () => {
  const s = { ...skill("試験", "シーン1回", 1, { timing: "パッシブ" }), level: 1 };
  const result = skillToLines(s, {});
  assert.ok(result.lines.includes(":試験-1"));
  assert.deepEqual(result.resets, [{ scope: "scene", line: ":試験=max" }]);
  assert.equal(detectUsageLimit({ ...s, usage: "―", effect: "他の能力のシーン1回を参照" }), null);
});

test("user exceptions and ambiguous rows survive; inactive modifiers do nothing", () => {
  const a = { ...skill("パリペイティア", "シーン1回", 1), level: 1 };
  const b = { ...skill("プリペアード", "―", 1, { timing: "パッシブ" }), level: 1 };
  const warnings = [];
  const edited = { ...a, usage: "シーン4回" };
  assert.equal(applyUsageOverrides([edited, b], warnings)[0].usage, edited.usage);
  assert.equal(applyUsageOverrides([a, b, { ...a }], warnings)[0].usage, a.usage);
  assert.equal(applyUsageOverrides([a, { ...b, level: 0 }], warnings)[0].usage, a.usage);
  assert.equal(warnings.length, 2);
});

test("Strategy keeps the original count and numeric reset", () => {
  const gen = new SheetGenerator(
    input([
      skill("パリペイティア", "シーン1回", 1),
      skill("プリペアード", "―", 1, { timing: "パッシブ" }),
    ]),
    strategy,
  );
  assert.equal(gen.sheet.skills[0].usage, "シーン1回");
  assert.ok(gen.newOutput(true).fields.palette.includes(":パリペイティア=1"));
});

test("variable fate restores one unit per point and one-point costs remain explicit", () => {
  for (const res of ["HP", "MP"]) {
    const s = {
      ...skill("回復試験", "―", 1),
      level: 1,
      effect:
        "上限以下のフェイトを消費。消費したフェイト1点ごとに【" + res + "】を[CL]点回復する。",
    };
    assert.deepEqual(resourceCommands(s), [":フェイト-"]);
    assert.deepEqual(
      skillRolls(s, 0, []).map((t) => t.suffix),
      [res + "回復量（消費フェイト1点あたり）"],
    );
    assert.deepEqual(resourceCommands({ ...s, effect: "フェイトを1点消費。" }), [":フェイト-1"]);
    assert.deepEqual(
      resourceCommands({ ...s, effect: "フェイトを消費した場合は追加効果を得る。" }),
      [],
    );
  }
});

test("no fabricated 2D roll when the actual method requires the effect", () => {
  const s = { ...skill("判定試験", "―", 1, { judge: "効果参照" }), level: 1, catalogId: "id" };
  const output = skillToLines(s, {});
  assert.ok(output.lines[0].includes("判定：効果参照"));
  assert.ok(!output.lines.some((x) => x.startsWith("2D>=0")));
});

test("the scene counter wins when several periods coexist; effect quotes do not replace short limits", () => {
  const both = { ...skill("複合試験", "シナリオ３回、シーン２回", 1), level: 1 };
  assert.equal(detectUsageLimit(both).scope, "scene");
  assert.equal(detectUsageLimit(both).max, 2);
  assert.equal(
    detectUsageLimit({ ...both, usage: "ラウンド1回", effect: "シーン1回の能力を選ぶ。" }),
    null,
  );
});
