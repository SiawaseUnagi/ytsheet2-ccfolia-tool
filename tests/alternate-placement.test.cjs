const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { planSkillPlacement, alternateTimingUses } = require(
  path.join(out, "palette/skillPlacement.js"),
);
const skill = (name, effect = "", timing = "メジャー") => ({
  name,
  effect,
  timing,
  level: 1,
  target: "単体",
});
const trigger = (effect, timing = "ムーブ") => skill("試験短縮", effect, timing);
const copy = (index, timing = "ムーブ") => ({ index, timing, together: true });
function placed(owner, others) {
  const skills = [owner, ...others];
  const before = JSON.stringify(skills);
  const p = planSkillPlacement(skills);
  assert.deepEqual(p.warnings, []);
  assert.equal(JSON.stringify(skills), before);
  return p.alternates.get(0);
}
const mandatory = "《花》を同時に使用する。";
const permission = "《花》がムーブで使用できる。";
test("必要な相手の宣言と変更時点の宣言が分かれ、間にコストなどが入っても結合する", () => {
  const owner = trigger("《森》で取得可能。" + mandatory + "所持金を10G消費。" + permission);
  assert.deepEqual(placed(owner, [skill("森"), skill("花")]), [copy(2)]);
  assert.deepEqual(
    placed(
      trigger("《花》と同時に使用。《花》が「タイミング：判定の直後」でも使用可能。", "判定の直後"),
      [skill("花", "", "判定の直前")],
    ),
    [copy(1, "判定の直後")],
  );
});
test("任意の同時使用は追加配置のみで一括宣言に含めない", () => {
  assert.deepEqual(placed(trigger("《花》と同時に使用できる。" + permission), [skill("花")]), [
    { index: 1, timing: "ムーブ" },
  ]);
});
test("二択は片方だけ取得した場合にも対応し、対象の限定は追加分にだけ付く", () => {
  const owner = trigger(
    "《雨》か《風》を同時に使用する。《雨》や《風》がムーブアクションで使用できる。ただし、この《雨》《風》は「対象：自身」となる。",
  );
  const expected = (i) => ({ ...copy(i), selfOnly: true });
  assert.deepEqual(placed(owner, [skill("雨")]), [expected(1)]);
  assert.deepEqual(placed(owner, [skill("風")]), [expected(1)]);
  assert.deepEqual(placed(owner, [skill("風"), skill("雨")]), [expected(2), expected(1)]);
});
test("三択の直後の指示語は全候補を参照し、取得条件や無関係な技能は参照しない", () => {
  const owner = trigger(
    "《空》で取得可能。《雨》か《風》か《雪》と同時に使用する。それらのスキルがムーブで使用可能。",
  );
  assert.deepEqual(placed(owner, [skill("雪"), skill("雨"), skill("空"), skill("風")]), [
    copy(2),
    copy(4),
    copy(1),
  ]);
});
test("可変名は基底名と選択済みの派生名に限る。見出しの類似や併用分で候補が増えない", () => {
  const owner = trigger("《星：～～》を同時に使用する。《星:〜〜》がムーブで使用できる。");
  assert.deepEqual(alternateTimingUses(owner), [{ name: "星：～～", timing: "ムーブ" }]);
  assert.deepEqual(
    placed(owner, [
      skill("星"),
      skill("星：東"),
      skill("星座"),
      skill("星:西"),
      { ...skill("星:西"), variant: { parent: 4 } },
    ]),
    [copy(1), copy(2), copy(4)],
  );
});
test("同名重複・対象違い・引用・条件・非取得・禁止などは結合せず元の場所を維持する", () => {
  for (const [effect, others = [skill("花")]] of [
    [mandatory + permission, []],
    [mandatory + permission, [skill("花"), skill("花")]],
    [mandatory + permission, [{ ...skill("花"), level: 0 }]],
    [mandatory + permission, [skill("花", "", "パッシブ")]],
    [mandatory + permission, [skill("花", "", "アイテム")]],
    [mandatory + "《花》がフリーで使用可能。"],
    [mandatory + "《花》がムーブで使用できない。"],
    [mandatory + "《水》がムーブで使用可能。", [skill("水")]],
    [mandatory + "《花》と同時に使用する。" + permission],
    ["《雨》か《花》を同時に使用する。" + permission],
    ["《花》と同時に使用することはできない。" + permission],
    ["「" + mandatory + "」の部分を削除する。" + permission],
    ["条件を満たせば" + mandatory + permission],
    [mandatory + "「" + permission + "」と書き換える。"],
    [mandatory + permission + "《風》は「対象：自身」となる。"],
    [
      "《花：～～》を同時に使用する。《花：～～》がムーブで使用可能。",
      [skill("花:A"), skill("花：Ａ")],
    ],
  ]) {
    const p = planSkillPlacement([trigger(effect), ...others]);
    assert.equal(p.alternates.size, 0, effect);
    assert.ok(p.roots.includes(0), effect);
    assert.ok(p.warnings.length, effect);
  }
});
