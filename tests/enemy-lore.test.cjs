const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const load = (name) => require(path.join(out, name + ".js"));
const { parseYtsheet } = load("ytsheet/parseYtsheet");
const { buildPalette } = load("palette/buildPalette");
const { prepareCalculationPalette } = load("calculation/palette");
const { compatible } = load("calculation/analysis");
const { targetKey, modifierKey, applyCalculationState } = load("calculation/sessionState");
const url = "https://yutorize.work/ytsheet/ar2e/?id=lore";
const skill = (name, effect, changes = {}) => ({
  name,
  effect,
  lv: 1,
  timing: "セットアップ",
  target: "自身",
  judge: "自動成功",
  ...changes,
});
const make = (...skills) => parseYtsheet({ characterName: "識別テスト", skill: skills }, url);
const lore = "({エネミー識別ダイス}+{判定BD})D+{エネミー識別}+{判定バフ}>=0 エネミー識別判定";
const inline = (prepared) =>
  prepared.targets.filter((t) => t.skillName && t.judge === "エネミー識別判定");

test("automatic-success skills can perform enemy lore; preserve costs, targets and the general check", () => {
  const sheet = make(
    skill("エンサイクロペディア", "エネミー識別を行なう。"),
    skill("狩猟の瞳", "【エネミー識別】を行う。"),
    skill("ディテクトアタック", "終了後に対象にエネミー識別を行なう。", {
      timing: "効果参照",
      cost: "6",
      target: "単体",
    }),
    skill("クイックサーチ", "《エンサイクロペディア》と別のスキルを使用する。"),
    skill("宣言済み", "エネミー識別を行う。", { judge: "エネミー識別の判定" }),
    skill("名前なしの追加効果", "エネミー識別の判定を１回だけ行ない、結果を比較する。"),
  );
  const palette = buildPalette(sheet, {});
  for (const raw of [palette, palette.text]) {
    const prepared = prepareCalculationPalette(sheet, raw);
    assert.equal(inline(prepared).length, 6);
    assert.equal(prepared.text.split(lore).length - 1, 6);
    assert.ok(
      prepared.text.includes("《エンサイクロペディア》1を使用。エネミー識別を行なう。\n" + lore),
    );
    assert.ok(prepared.text.includes(":MP-6\n対象：\n" + lore));
    assert.ok(prepared.text.includes(lore.replace(">=0", ">=?")));
    assert.ok(inline(prepared).every((t) => t.title.includes("エネミー識別判定")));
  }
});

test("abbreviated sheets and the inline skill fields work without a dictionary", () => {
  const sheet = parseYtsheet(
    {
      skillsNum: 2,
      skill1Name: "エンサイクロペディア",
      skill1Roll: "自動成功",
      skill2Name: "鑑識",
      skill2Note: "対象にエネミー識別を行う。",
      skill2Timing: "メジャー",
    },
    url,
  );
  const p = prepareCalculationPalette(sheet, buildPalette(sheet, {}));
  assert.deepEqual(
    inline(p)
      .map((t) => t.skillName)
      .sort(),
    ["エンサイクロペディア", "鑑識"],
  );
});

test("bonuses, simultaneous use, restrictions, prior success and passive notes never imply a new roll", () => {
  const sheet = make(
    skill("識別補正", "エネミー識別の判定に+1Dする。"),
    skill("直前", "対象がエネミー識別を行なう直前に使用する。"),
    skill("同時", "エネミー識別と同時に使用する。"),
    skill("条件のみ", "エネミー識別に成功したエネミーに有効。"),
    skill("禁止", "エネミー識別を行なうことはできない。"),
    skill("例", "例えば、エネミー識別を行う。"),
    skill("パッシブ", "対象にエネミー識別を行なえる。", { timing: "パッシブ" }),
    skill("前提", "《エンサイクロペディア》1で取得可能。"),
  );
  assert.equal(inline(prepareCalculationPalette(sheet, buildPalette(sheet, {}))).length, 0);
});

test("changing the ability for this roll retains the identification modifier and counter", () => {
  const sheet = make(
    skill(
      "ボディブレイン",
      "エネミー識別を行う。このエネミー識別の判定に使用する能力値を【筋力】に変更する。",
      { timing: "効果参照", usage: "シーンSL回", lv: 2 },
    ),
    skill("ヘルズサーチ", "エネミー識別を行う。"),
    skill("補正", "エネミー識別の判定に+1Dする。", { timing: "パッシブ" }),
  );
  const palette = buildPalette(sheet, {});
  for (const raw of [palette, palette.text]) {
    const p = prepareCalculationPalette(sheet, raw);
    const t = inline(p).find((t) => t.skillName === "ボディブレイン");
    assert.equal(t.base.fixed, "{エネミー識別}-{知力判定}+{筋力判定}+{判定バフ}");
    assert.ok(p.text.includes("魔族は自動成功、それ以外は自動失敗"));
    assert.ok(p.text.includes(":ボディブレイン-1"));
    const m = p.modifiers.find((m) => m.source === "補正");
    assert.ok(compatible(m, t));
    const updated = applyCalculationState(p, {
      version: 1,
      flags: [],
      choices: [
        {
          checked: true,
          toggle: false,
          target: targetKey(t),
          modifier: modifierKey(m, p.modifiers),
        },
      ],
    });
    assert.ok(
      updated.text.includes(
        "({エネミー識別ダイス}+{判定BD}+1)D+{エネミー識別}-{知力判定}+{筋力判定}+{判定バフ}>=0 エネミー識別判定",
      ),
    );
  }
});

test("a separate activation check stays independent from the identification check", () => {
  const sheet = make(
    skill("二つの判定", "成功したらエネミー識別を行う。", { judge: "【知力】判定" }),
  );
  const palette = buildPalette(sheet, {});
  for (const raw of [palette, palette.text]) {
    const checks = prepareCalculationPalette(sheet, raw).targets.filter((t) => t.skillName);
    assert.deepEqual(
      checks.map((t) => t.judge),
      ["【知力】判定", "エネミー識別判定"],
    );
    assert.notEqual(checks[0].id, checks[1].id);
  }
});
