const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { gearCommands } = require(path.join(out, "catalog/gearCommands.js"));

const use = "セットアッププロセス。行動値に+2する。1シーンに1回使用可能。";
function invoke(
  note = use,
  { slots = ["HandR"], occupied = new Set(), name = "試作剣", memo = note } = {},
) {
  const raw = {};
  const equipment = slots.map((slot) => {
    raw["armament" + slot + "Name"] = name;
    raw["armament" + slot + "Note"] = note;
    return { slot, record: { name, slots, effectMemo: memo } };
  });
  return gearCommands(raw, equipment, occupied);
}
test("matched active equipment retains the complete note and tracks the allowed scope", () => {
  const { actions, warnings } = invoke();
  assert.deepEqual(warnings, []);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].timing, "セットアップ");
  assert.ok(actions[0].lines[0].endsWith(use));
  assert.deepEqual(actions[0].limit, { label: "試作剣_シーン", scope: "scene", max: 1 });
  assert.equal(actions[0].lines[1], ":試作剣_シーン-1");
});
test("each equipped copy has a distinct safe counter even if an existing status has its label", () => {
  const occupied = new Set(["試作剣_右手_シーン"]);
  const { actions } = invoke(use, { slots: ["HandR", "HandL"], occupied });
  assert.equal(actions.length, 2);
  assert.equal(occupied.size, 3);
  for (const a of actions) {
    assert.ok(occupied.has(a.limit.label));
    assert.notEqual(a.limit.label, "試作剣_右手_シーン");
    assert.equal(a.lines.at(-1), ":" + a.limit.label + "-1");
  }
  assert.notEqual(actions[0].limit.label, actions[1].limit.label);
  assert.equal(invoke(use, { slots: ["HandR", "HandR"] }).actions.length, 1);
});
test("use only the cost and timing of the numbered effect with the fixed limit", () => {
  const note =
    "効果1：ダメージロールの直後。【MP】を3点消費。ダメージを軽減する。\n効果2：判定の直前。フェイトを2点消費。達成値を増加する。1シナリオに3回使用可能。";
  const [a] = invoke(note).actions;
  assert.equal(a.timing, "判定の直前");
  assert.match(a.lines[0], /効果2を使用/);
  assert.ok(a.lines[0].includes("効果1"));
  assert.doesNotMatch(a.lines[0], /\n/);
  assert.deepEqual(a.lines.slice(1), [":フェイト-2", ":試作剣_シナリオ-1"]);
  assert.deepEqual(a.limit, { label: "試作剣_シナリオ", scope: "scenario", max: 3 });
  const another = invoke(
    "効果1：判定の直後。【MP】を3点消費。効果2：ダメージロールの直後。軽減する。1シナリオに1回使用可能。",
  ).actions[0];
  assert.equal(another.timing, "DR直後");
  assert.equal(another.lines.length, 2);
});
test("no invented actions for shorter periods, quoted limits, edited sheets or incomplete rules", () => {
  for (const note of [
    "命中判定の直前。1ラウンドに1回使用可能。",
    "パッシブ。シーン終了時に8点回復する。",
    "「使用条件：シーン1回」のスキルを選択する。",
    "《技》を1シーンに1回使用できる。",
    "マイナーアクション。1シナリオに回使用可能。",
    "1シーンに1回使用可能。",
    "効果1：判定の直前。1シーンに1回使用可能。効果2：判定の直後。1シナリオに1回使用可能。",
  ])
    assert.equal(invoke(note).actions.length, 0, note);
  assert.equal(invoke(use, { name: "試作=剣" }).actions.length, 0);
  assert.equal(invoke(use, { memo: "変更前" }).actions.length, 0);
});
test("conditional resource conversion is not treated as a fixed charge", () => {
  const result = invoke(
    "スキルと同時に使用。フェイト1点につき[MP]5点を消費することができる。1シナリオに1回使用可能。",
  );
  assert.equal(result.actions[0].timing, "効果参照");
  assert.deepEqual(result.actions[0].lines.slice(1), [":試作剣_シナリオ-1"]);
  assert.ok(result.warnings.length);
});
