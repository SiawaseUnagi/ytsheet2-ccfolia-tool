const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { SheetGenerator } = require(path.join(out, "output/generator.js"));
const { buildSpec } = require(path.join(out, "spec/buildSpec.js"));
const { locateSavedRanges, modifierKey, targetKey } = require(
  path.join(out, "calculation/sessionState.js"),
);
const fixture = require("./calculation-fixture.cjs");

const url = "https://yutorize.work/ytsheet/ar2e/?id=SpecTest";
const skill = (name, effect, extra = {}) => ({
  name,
  effect,
  lv: 1,
  timing: "メジャー",
  judge: "自動成功",
  target: "単体",
  range: "20m",
  ...extra,
});
const character = (skill = [], extra = {}) => ({
  characterName: "表示試験",
  classMain: "メイン",
  classSupport: "サポート",
  guildName: "試験隊",
  level: 5,
  hpTotal: 36,
  mpTotal: 21,
  fateTotal: 5,
  fateLimit: 3,
  battleTotalIni: 11,
  battleTotalMove: 14,
  battleTotalDef: 13,
  battleTotalMDef: 9,
  battleTotalEva: 8,
  battleDiceEva: 3,
  battleTotalAcc: 9,
  battleDiceAcc: 3,
  battleDiceAtk: 2,
  rollEnemyLore: 8,
  rollEnemyLoreDice: 3,
  skill,
  ...extra,
});
function input(raw = character(), useFormula = true) {
  const generator = new SheetGenerator(raw, url + "&mode=json#fragment");
  const { calculation: state, fields } = generator.newOutput(useFormula);
  return { generator, state, edited: new Set(), ...fields };
}
const rows = (spec, section) => spec.sections.find((s) => s.id === section).rows;
const selected = (spec, section) => rows(spec, section).filter((row) => row.selected);
function selectBonus(input, target, source) {
  const { modifiers } = input.generator.prepared;
  const key = modifierKey(
    modifiers.find((m) => m.source === source),
    modifiers,
  );
  const choice = input.state.choices.find(
    (c) => c.target === targetKey(target) && c.modifier === key,
  );
  assert.ok(choice, source);
  choice.checked = true;
}

test("基本性能は現在の最大値とキャラシの行動値を使い、コマ用の加算やURLの余分な情報を除く", () => {
  const i = input();
  i.statusEdit = i.statusEdit
    .replace("HP\t36\t36", "HP 8 38")
    .replace("MP\t21\t21", "MP 0 21")
    .replace("物理防御力\t13", "物理防御力\t15");
  const { text, warnings } = buildSpec(i);
  assert.deepEqual(warnings, []);
  assert.match(text, /PC名：表示試験\n所属ギルド：試験隊/);
  assert.match(text, /HP：38　MP：21　フェイト：5（使用上限3）/);
  assert.match(text, /防御力：15\/9　回避：8\+3D≒18\.5/);
  assert.match(text, /行動値：11　移動力：14m/);
  assert.ok(text.endsWith(url));
  assert.doesNotMatch(text, /やりたいRP方向|攻撃性能|識別能力|探索性能|切り札|要確認/);
});

test("HP加算・移動力Sq・クラス・役割メモの表示設定は共有文にだけ反映する", () => {
  const i = input();
  const before = buildSpec(i).text;
  const { text } = buildSpec(i, {
    classes: "1",
    hpPlus: "1",
    sq: "1",
    mp: "0",
    fate: "0",
    guild: "別の隊",
    rp: "様子をうかがう",
    numbers: "formula",
  });
  assert.match(text, /CL5.*メイン／サポート/);
  assert.match(text, /所属ギルド：別の隊/);
  assert.match(text, /やりたいRP方向：様子をうかがう/);
  assert.match(text, /HP：46/);
  assert.match(text, /14m（3Sq）/);
  assert.doesNotMatch(text, /MP：|フェイト：|≒/);
  assert.equal(buildSpec(i).text, before);
});

test("シーン札とシナリオ札ではSLと使用回数を区別し、短い制限や変更元を除く", () => {
  const i = input(
    character([
      skill("複数制限", "", { lv: 3, usage: "ラウンド1回、シーン[SL+1]回" }),
      skill("回数固定", "", { lv: 4, usage: "シナリオ2回" }),
      skill("短い制限", "", { usage: "ラウンド1回" }),
      skill("未習得", "", { lv: 0, usage: "シーン2回" }),
      skill("パリペイティア", "", { usage: "シーン1回" }),
      skill("プリペアード", "", { timing: "パッシブ" }),
    ]),
  );
  const normal = buildSpec(i);
  assert.deepEqual(
    selected(normal, "scene").map((r) => r.text),
    ["《複数制限》3", "《パリペイティア》1"],
  );
  assert.deepEqual(
    selected(normal, "scenario").map((r) => r.text),
    ["《回数固定》4"],
  );
  const counts = buildSpec(i, { sl: "uses", breaks: "1" }).text;
  assert.match(counts, /シーン札：《複数制限》4回\n《パリペイティア》2回/);
  assert.match(counts, /シナリオ札：《回数固定》2回/);
  assert.doesNotMatch(counts, /短い制限|未習得|プリペアード/);
  assert.match(
    buildSpec(i, { sl: "explicit", slOne: "0" }).text,
    /《複数制限》SL3　《パリペイティア》\n/,
  );
  assert.match(buildSpec(i, { sl: "name" }).text, /《複数制限》　《パリペイティア》\n/);
});

test("カバー欄でカバーリングの有無とカバームーブの回数を確認できる", () => {
  const i = input(
    character([
      skill("カバーリング", "", { timing: "DR直後", usage: "防御中1回" }),
      skill("カバームーブ", "", { lv: 2, timing: "《カバーリング》", usage: "シーンSL回" }),
    ]),
  );
  const spec = buildSpec(i, { sl: "uses" });
  assert.match(spec.text, /シーン札：《カバームーブ》2回/);
  assert.match(spec.text, /カバー性能：.*《カバーリング》.*《カバームーブ》2回/);
  assert.doesNotMatch(buildSpec(input()).text, /カバー性能/);
});

test("同じ効果の追加配置をまとめ、任意の併用版は独立した候補として残す", () => {
  const i = input(
    character([
      skill("再生の術", "対象の【HP】を[2D]点回復する。", { usage: "シーン1回" }),
      skill(
        "即時再生",
        "《再生の術》と同時に使用する。《再生の術》をセットアップでも使用できる。",
        { timing: "セットアップ" },
      ),
      skill(
        "治癒強化",
        "《再生の術》と同時に使用する。《再生の術》の効果の「2D」を「3D」に変更する。",
        { timing: "《再生の術》", usage: "シナリオ1回" },
      ),
    ]),
  );
  assert.equal(i.generator.prepared.targets.filter((t) => t.kind === "hpHeal").length, 4);
  const s = buildSpec(i);
  assert.equal(rows(s, "heal").length, 2);
  assert.equal(rows(s, "scene").length, 1);
  assert.equal(rows(s, "scenario").length, 1);
  const [normal, combo] = rows(s, "heal");
  assert.ok(normal.selected && !combo.selected);
  assert.match(normal.text, /0\+2D≒7/);
  assert.match(combo.text, /《再生の術》＋《治癒強化》.*0\+3D≒10\.5/);
  const only = buildSpec(i, { ["row:" + normal.id]: "0", ["row:" + combo.id]: "1" });
  assert.deepEqual(
    selected(only, "heal").map((r) => r.id),
    [combo.id],
  );
});

test("識別では発動判定と識別判定を区別し、能力値置換と個別の補正を反映する", () => {
  const i = input(
    character(
      [
        skill("見通し", "エネミー識別を行なう。", { judge: "知力判定" }),
        skill("ボディブレイン", "エネミー識別を行なう。"),
        skill("晴れた空", "エネミー識別の判定に+1Dする。", { timing: "パッシブ" }),
      ],
      { rollStr: 10, rollInt: 6 },
    ),
  );
  const lore = i.generator.prepared.targets.find(
    (t) => t.skillName === "見通し" && t.judge === "エネミー識別判定",
  );
  selectBonus(i, lore, "晴れた空");
  const s = buildSpec(i);
  assert.equal(selected(s, "lore").length, 2);
  assert.match(s.text, /《見通し》.*8\+4D≒22/);
  assert.match(s.text, /《ボディブレイン》.*筋力.*12\+3D≒22\.5/);
  assert.doesNotMatch(s.text, /エネミー識別：/);
});

test("武器と魔法の命中・ダメージ・属性はそれぞれの式で表示し、変数方式で変わらない", () => {
  const s = buildSpec(input(fixture));
  assert.equal(s.text, buildSpec(input(fixture, false)).text);
  assert.equal(selected(s, "attack").length, 3);
  assert.match(
    s.text,
    /《水の魔法》.*単体\/20m\n\s*命中：9\+3D≒19\.5　ダメージ：5\+7D≒29\.5　〈水〉属性魔法ダメージ/,
  );
  assert.match(s.text, /ダメージ：12\+7D≒36\.5　貫通ダメージ/);
  assert.match(s.text, /《バッシュ》.*\n\s*命中：4\+2D≒11　ダメージ：2\+5D≒19\.5　物理ダメージ/);
  assert.doesNotMatch(s.text, /通常の武器攻撃|要確認/);
  const weapon = input(character([], { battleTotalAtk: 13 }));
  assert.match(
    buildSpec(weapon).text,
    /通常の武器攻撃.*\n\s*命中：9\+3D≒19\.5　ダメージ：13\+2D≒20/,
  );
});

test("判定バフは判定BDと独立し、命中・回避・識別に一度だけ加算する", () => {
  for (const useFormula of [true, false]) {
    const i = input(
      character(
        [skill("ボディブレイン", "エネミー識別を行なう。")],
        { battleTotalAtk: 13, rollStr: 10, rollInt: 6 },
      ),
      useFormula,
    );
    i.statusEdit = i.statusEdit
      .replace("判定BD\t0\t0", "判定BD 1 0")
      .replace("判定バフ\t0\t0", "判定バフ 4 0");
    const { text, warnings } = buildSpec(i);
    assert.deepEqual(warnings, []);
    assert.match(text, /回避：12\+4D≒26/);
    assert.match(text, /命中：13\+4D≒27　ダメージ：13\+2D≒20/);
    assert.match(text, /《ボディブレイン》.*筋力.*16\+4D≒30/);

    const mage = input(fixture, useFormula);
    mage.statusEdit = mage.statusEdit.replace("判定バフ\t0\t0", "判定バフ -5 0");
    const debuffed = buildSpec(mage).text;
    assert.match(debuffed, /回避：-2\+2D≒5/);
    assert.match(debuffed, /《水の魔法》.*\n\s*命中：4\+3D≒14\.5　ダメージ：5\+7D≒29\.5/);
    assert.match(debuffed, /《ヒール》　HP 18\+3D≒28\.5/);
  }
});

test("旧保存の判定バフなしの式は元の値で表示し、現行の未定義変数とは区別する", () => {
  const i = input(character([], { battleTotalAtk: 13 }));
  const baseline = buildSpec(i).text;
  i.statusEdit = i.statusEdit.replace(/^判定バフ\t0\t0\n/m, "");
  assert.match(buildSpec(i).text, /回避：要確認/);
  i.palette = i.palette.replaceAll("+{判定バフ}", "");
  const saved = locateSavedRanges(i.generator.prepared, i.palette);
  i.edited = new Set(saved.ranges.filter((r) => r.edited).map((r) => r.id));
  assert.equal(buildSpec(i).text, baseline);
});

test("チャパレで選んだ回復補正は対象のHP回復だけに加え、MP回復と蘇生を区別する", () => {
  const i = input(fixture);
  const heal = i.generator.prepared.targets.find(
    (t) => t.skillName === "ヒール" && t.kind === "hpHeal",
  );
  assert.match(buildSpec(i).text, /《ヒール》　HP 18\+3D≒28\.5/);
  for (const name of ["HP回復強化", "回復の聖印"]) selectBonus(i, heal, name);
  const { text } = buildSpec(i);
  assert.match(text, /《ヒール》　HP 27\+5D≒44\.5/);
  assert.match(text, /《MP回復テスト》　MP 6\+2D≒13/);
  assert.match(text, /《レイズ》　HP設定値 0\+2D≒7/);
  assert.match(text, /《単体固定回復》　HP 60/);
});

test("軽減はパッシブと装備の固定値を合算し、ダメージバフへの混入を防ぐ", () => {
  const i = input(
    character(
      [
        skill("守り灯", "ダメージ軽減を行なう。対象が受けるダメージに-[(SL)D]する。", {
          lv: 3,
          timing: "DR直後",
        }),
        skill("加護", "ダメージ軽減を行なうスキルの効果に+[SL×2]する。", {
          lv: 2,
          timing: "パッシブ",
        }),
        skill("追い風", "ダメージ増加を行なう。その攻撃のダメージに+[(SL)D]する。", {
          lv: 2,
          timing: "DR直前",
        }),
      ],
      {
        armamentOtherName: "守り札",
        armamentOtherNote: "パッシブ。ダメージ軽減を行なうスキルの効果に+3する。",
      },
    ),
  );
  const s = buildSpec(i);
  const [reduce] = selected(s, "reduce");
  assert.match(reduce.text, /《守り灯》　7\+3D≒17\.5/);
  assert.match(selected(s, "boost")[0].text, /《追い風》　0\+2D≒7/);
  const passive = reduce.bonuses.find((b) => b.source === "加護");
  assert.ok(passive.on && !passive.flag);
  assert.match(buildSpec(i, { ["use:" + passive.key]: "0" }).text, /《守り灯》　3\+3D≒13\.5/);
});

test("フラグの現在値と共有用の加算指定・注釈はそれぞれ独立する", () => {
  const i = input(fixture);
  const bash = (s) => selected(s, "attack").find((r) => r.label === "《バッシュ》");
  const smash = bash(buildSpec(i)).bonuses.find((b) => b.source === "スマッシュ");
  assert.ok(smash.flag && !smash.on);
  const key = "use:" + smash.key;
  const before = JSON.stringify(i.state);
  const on = buildSpec(i, { [key]: "1" });
  assert.match(bash(on).text, /ダメージ：4\+5D≒21\.5/);
  assert.match(bash(on).text, /※スマッシュ込み/);
  assert.doesNotMatch(bash(buildSpec(i, { [key]: "1", ["mention:" + smash.key]: "0" })).text, /※/);
  assert.equal(JSON.stringify(i.state), before);
  i.statusEdit = i.statusEdit.replace("スマッシュ\t0\t0", "スマッシュ 1 0");
  assert.equal(bash(buildSpec(i)).text, bash(on).text);
  assert.match(bash(buildSpec(i, { [key]: "0" })).text, /ダメージ：2\+5D≒19\.5/);
});

test("SL0の攻撃・回復・識別は役割の自動判定にも含めない", () => {
  const i = input(
    character([
      skill("未習得の回復", "対象の【HP】を[2D]点回復する。", { lv: 0 }),
      skill("未習得の識別", "エネミー識別を行う。", { lv: 0 }),
      skill("未習得の攻撃", "対象に武器攻撃を行なう。", { lv: 0 }),
    ]),
  );
  assert.doesNotMatch(buildSpec(i).text, /未習得|攻撃性能|回復性能|識別能力/);
});

test("判定の固定値とダイスは編集中の変数、ステータス、手書きの式に追従する", () => {
  const i = input(fixture);
  i.paramsEdit = i.paramsEdit.replace("敏捷\t3", "敏捷 9");
  i.statusEdit = i.statusEdit.replace("回避BD\t0\t0", "回避BD 1 0");
  const t = i.generator.prepared.targets.find(
    (t) => t.skillName === "ヒール" && t.kind === "hpHeal",
  );
  const { expected } = i.generator.prepared.ranges.find((r) => r.id === t.id);
  i.edited.add(t.id);
  const custom = "4D+{CL} HP回復量";
  i.palette = i.palette.replace(expected, custom);
  const s = buildSpec(i);
  assert.match(s.text, /回避：9\+3D≒19\.5/);
  assert.match(s.text, /《ヒール》　HP 6\+4D≒20/);
  i.palette = i.palette.replace(custom, "");
  const missing = buildSpec(i);
  assert.match(missing.text, /《ヒール》.*要確認/);
  assert.ok(missing.warnings.some((label) => label.includes("ヒール")));
  const hidden = buildSpec(i, { "section:heal": "0" });
  assert.doesNotMatch(hidden.text, /回復性能|ヒール/);
  assert.deepEqual(hidden.warnings, []);
});

test("節と行を個別に非表示にし、見出し・並び順・説明・書式を変更できる", () => {
  const i = input(fixture);
  const hide = rows(buildSpec(i), "heal").find((r) => r.label.includes("レイズ"));
  const { text } = buildSpec(i, {
    order: "custom-1,heal,profile",
    "title:custom-1": "卓用メモ",
    "extra:custom-1": "先に共有",
    "title:heal": "回復役",
    "section:attack": "0",
    ["row:" + hide.id]: "0",
    "section:url": "0",
    "section:explore": "1",
    ranges: "0",
    numbers: "mean",
  });
  assert.match(text, /^卓用メモ\n\s*先に共有\n\n回復役\n\s*《ヒール》　HP 28\.5/);
  assert.ok(text.indexOf("回復役") < text.indexOf("PC名"));
  assert.match(text, /探索性能/);
  assert.doesNotMatch(text, /攻撃性能|命中：|レイズ|https:|20m|≒/);
});

test("レベルアップとスキル順の変更後も、個別の選択と注記を保ち数値を再計算する", () => {
  const base = buildSpec(input(fixture));
  const water = selected(base, "attack").find((r) => r.label === "《水の魔法》");
  const magic = water.bonuses.find((b) => b.source === "魔法ダイス強化");
  const hide = selected(base, "attack").find((r) => r.label === "《バッシュ》");
  const prefs = {
    ["note:" + water.id]: "主力",
    ["use:" + magic.key]: "0",
    ["row:" + hide.id]: "0",
    rp: "変わらない目標",
  };
  const updated = input({
    ...fixture,
    level: 7,
    skill: [skill("追加スキル", ""), ...fixture.skill],
  });
  const { text } = buildSpec(updated, prefs);
  assert.match(text, /《ヒール》　HP 21\+3D≒31\.5/);
  assert.match(text, /《水の魔法》.*\n.*ダメージ：5\+2D≒12.*\n\s*※主力/);
  assert.match(text, /《貫通魔法》.*\n.*ダメージ：12\+7D≒36\.5/);
  assert.match(text, /やりたいRP方向：変わらない目標/);
  assert.doesNotMatch(text, /バッシュ/);
});
