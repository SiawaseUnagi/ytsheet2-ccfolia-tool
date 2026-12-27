const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { supportRolls } = require(path.join(out, "calculation/supportRolls.js"));

const support = (effect, extra = {}, reviews = []) =>
  supportRolls(
    { name: "試験支援", level: 3, timing: "DR直後", target: "単体", effect, ...extra },
    reviews,
  );
const reduction = (dice, fixed) => [{ role: "reduction", amount: { dice, fixed } }];
const increase = (dice, fixed) => [{ role: "increase", amount: { dice, fixed } }];

test("軽減量を正の値として取得し、SLだけを解決する", () => {
  assert.deepEqual(
    support("対象にダメージ軽減を行なう。そのダメージに－［（ＳＬ×２）Ｄ＋【精神】］する。"),
    reduction("6", "{精神}"),
  );
  assert.deepEqual(
    support("ダメージ軽減を行う。その物理ダメージに−[SL×4]する。", { target: "自身" }),
    reduction("0", "12"),
  );
  assert.deepEqual(
    support("ダメージ軽減を行なう。そのダメージに-[CL×2]点する。"),
    reduction("0", "{CL}*2"),
  );
  assert.deepEqual(support("対象の受ける魔法ダメージに-1Dする。"), reduction("1", "0"));
});

test("支援の増加量と自身の持続的な攻撃補正を区別する", () => {
  const bonus = "対象にダメージ増加を行う。対象が行う攻撃のダメージに+[SL×3]する。";
  assert.deepEqual(support(bonus, { timing: "メジャー" }), increase("0", "9"));
  const instant = "ダメージ増加を行なう。その攻撃のダメージに+[(SL)D]する。";
  assert.deepEqual(support(instant, { timing: "DR直前" }), increase("3", "0"));
  assert.deepEqual(
    support(instant, { timing: "ダメージロールの直前", target: "自身" }),
    increase("3", "0"),
  );
  assert.deepEqual(
    support(
      "ダメージ増加を行う。武器攻撃のダメージに+2Dする。この効果はラウンド終了まで持続する。",
      { timing: "マイナー", target: "自身" },
    ),
    [],
  );
});

test("他の効果を強化するだけの記述、例文、攻撃力低下を軽減・増加の式にしない", () => {
  assert.deepEqual(
    support("ダメージ軽減を行う。そのダメージに-2Dする。", { timing: "パッシブ" }),
    [],
  );
  for (const effect of [
    "ダメージ軽減を行なうスキルの効果に+1Dする。",
    "ダメージ増加を行なうスキルと同時に使用する。攻撃のダメージに+1Dする。",
    "例えば、ダメージ軽減を行なう。対象が受けるダメージに-1Dする。",
    "《別の技》の効果を「ダメージ軽減を行う。そのダメージに-1Dする。」に変更する。",
    "味方に「ダメージ増加を行う。攻撃のダメージに+2Dする。」を付与する。",
    "対象の行なう攻撃のダメージに-1Dする。",
  ])
    assert.deepEqual(support(effect), []);
});

test("従量制、武器依存、複数候補、式の途中までしか読めない場合は手動確認に回す", () => {
  for (const change of [
    "消費したMP1点につき、そのダメージを-2Dする。",
    "そのダメージに-[武器の攻撃力÷2]する。",
    "そのダメージに-3Dする。条件を満たせばさらにダメージに-1Dする。",
    "そのダメージに-2Dする。追加分はダメージに-[選択した数]する。",
    "そのダメージに-2D÷2する。",
    "そのダメージに-2Dするか、対象の防御力を増加させる。",
    "そのダメージに-「武器の重量」+2Dする。",
  ]) {
    const reviews = [];
    const effect = "ダメージ軽減を行う。" + change;
    assert.deepEqual(support(effect, {}, reviews), []);
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0].effect, effect);
  }
});
