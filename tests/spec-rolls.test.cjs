const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { makeRollResolver, formatRoll } = require(path.join(out, "spec/rolls.js"));
const { SheetGenerator } = require(path.join(out, "output/generator.js"));

test("the same rolls resolve in both parameter modes, including checks, magic and support", () => {
  const generator = new SheetGenerator(
    require("./calculation-fixture.cjs"),
    "https://yutorize.work/ytsheet/ar2e/?id=example",
  );
  function values(useFormula) {
    const { fields, prepared } = generator.newOutput(useFormula);
    const resolve = makeRollResolver(fields.statusEdit, fields.paramsEdit);
    return prepared.ranges.map(({ expected }) => {
      const value = resolve(expected);
      assert.ok(value, expected);
      return formatRoll(value);
    });
  }
  const rolls = values(true);
  assert.deepEqual(rolls, values(false));
  assert.ok(rolls.includes("9+3D≒19.5"));
  assert.ok(rolls.includes("18+3D≒28.5"));
  assert.ok(rolls.includes("60"));
});

test("edited values, nested parameters, flag names, thresholds and captions", () => {
  const resolve = makeRollResolver(
    "判定BD 0 0\n回避BD -1 0\n追加Ⅰ 1 2\n追加I 0 0",
    "回避={敏捷判定}-4\n敏捷判定={敏捷}+1\n敏捷=2\n回避ダイス=3\nCL=9\n追加量\t{CL} * (4/2)",
  );
  assert.deepEqual(resolve("({回避ダイス}+{判定BD}+{回避BD})D+{回避}>=? 回避判定"), {
    fixed: -1,
    dice: 2,
  });
  assert.deepEqual(resolve("C({追加Ⅰ}*({追加量}+4)) ダメージ増加"), { fixed: 22, dice: 0 });
  assert.deepEqual(resolve("({追加Ⅰ}+{追加I})D-1>=0 命中判定"), { fixed: -1, dice: 1 });
  assert.deepEqual(resolve("2d6 + 3 - 5 + ２Ｄ >= 10 【筋力】判定"), { fixed: -2, dice: 4 });
  assert.deepEqual(resolve("2D+{CL}×3 {ダメージ属性}ダメージ"), { fixed: 27, dice: 2 });
  assert.deepEqual(resolve("(3+1)D + 2 / (2+2)"), { fixed: 0.5, dice: 4 });
});

test("unresolved and malformed inputs never turn into a misleading result", () => {
  const resolve = makeRollResolver(
    "重複 1 0",
    "重複=3\n循環={循環2}\n循環2={循環}\n未入力\n不正\t3 説明",
  );
  for (const input of [
    "",
    "{不明}",
    "{重複}",
    "{循環}",
    "{未入力}",
    "{不正}",
    "{toString}",
    "{__proto__}",
    "2D+3D*2",
    "(2D)D",
    "-2D",
    "2.5D",
    "2D8",
    "2D/2",
    "2D+3/0",
    "2D+3 >",
    "2D+3>=10+2",
    "2D+3.4.5",
    "2D +",
    "2D+3\n1D",
    "1e10",
    "C(3",
    "C(3D)",
    "(1+2",
    "3*4)",
    "3+2;",
    "globalThis.test()",
    "2D + globalThis.alert(1)",
    "2D ; alert(1)",
    "2D+{x}()",
    "(".repeat(48) + "1" + ")".repeat(48),
    "1+".repeat(4096) + "1",
  ])
    assert.equal(resolve(input), undefined, input);
  assert.deepEqual(resolve("1D"), { fixed: 0, dice: 1 });
});

test("display styles use a simple mean, with no redundant mean for a constant", () => {
  const roll = { fixed: 28, dice: 5 };
  assert.equal(formatRoll(roll), "28+5D≒45.5");
  assert.equal(formatRoll(roll, "dice"), "5D+28≒45.5");
  assert.equal(formatRoll(roll, "brackets"), "28+5D（45.5）");
  assert.equal(formatRoll(roll, "mean"), "45.5");
  assert.equal(formatRoll(roll, "formula"), "28+5D");
  assert.equal(formatRoll({ fixed: 0, dice: 2 }), "0+2D≒7");
  assert.equal(formatRoll({ fixed: -1, dice: 2 }, "dice"), "2D-1≒6");
  assert.equal(formatRoll({ fixed: 70, dice: 0 }), "70");
});
