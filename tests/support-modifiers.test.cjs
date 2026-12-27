const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const load = (name) => require(path.join(out, name + ".js"));
const { SheetGenerator } = load("output/generator");
const { compatible } = load("calculation/analysis");
const { modifierKey } = load("calculation/sessionState");
const url = "https://yutorize.work/ytsheet/ar2e/?id=support";
const active = (name, effect, category = "魔術", extra = {}) => ({
  name,
  effect,
  category,
  lv: 5,
  timing: "DR直後",
  judge: "自動成功",
  target: "単体",
  range: "20m",
  cost: 0,
  usage: "―",
  ...extra,
});
const bonus = (name, effect, extra = {}) =>
  active(name, effect, "―", { lv: 3, timing: "パッシブ", ...extra });
const shield = active("プロテクション", "ダメージ軽減を行う。そのダメージに-[SLD]する。");
const boost = active("強化", "ダメージ増加を行う。その攻撃のダメージに+2Dする。", "魔術", {
  timing: "DR直前",
});
const mixed = bonus(
  "試験強化",
  "効果をダイスで求める魔術に有効。HP回復、MP回復、魔法攻撃、ダメージ軽減、ダメージ増加を行う「分類：魔術」の効果に+[SL×2]する。",
);
function build(skill, extra = {}) {
  const g = new SheetGenerator(
    {
      id: "support",
      characterName: "検証",
      level: 5,
      hpTotal: 60,
      mpTotal: 50,
      fateTotal: 5,
      skill,
      ...extra,
    },
    url,
  );
  const r = g.newOutput(true),
    p = r.prepared;
  const target = (name) => p.targets.find((t) => t.skillName === name && t.kind !== "check");
  const candidates = (name) =>
    p.modifiers.filter((m) => compatible(m, target(name))).map((m) => m.source);
  return { g, p, text: r.fields.palette, status: r.fields.statusEdit, target, candidates };
}
test("魔術分類とロールの種類で振り分ける。効果を振るスキルそのものを攻撃に二重加算しない", () => {
  const { p, candidates, text } = build([
    shield,
    boost,
    mixed,
    { ...boost, name: "歌曲", category: "呪歌" },
    active("回復", "対象のHPを2D点回復する。"),
    active("補給", "対象のMPを1D点回復する。"),
    active("攻撃", "対象に魔法攻撃を行う。ダメージは2D点。", "魔術", { judge: "魔術判定" }),
    active("固定", "ダメージ軽減を行う。そのダメージに-4する。"),
    bonus("受け手", "あなたが受けるダメージ軽減の効果に+4する。"),
    bonus("攻撃のみ", "魔法攻撃のダメージに+1する。"),
    bonus("道具のみ", "ダメージ軽減を行う「種別：呪符」のアイテムの効果に+2する。"),
  ]);
  for (const n of ["プロテクション", "強化", "回復", "補給"])
    assert.deepEqual(candidates(n), ["試験強化"]);
  assert.deepEqual(candidates("歌曲"), []);
  assert.deepEqual(candidates("固定"), []);
  assert.deepEqual(candidates("攻撃"), ["試験強化", "攻撃のみ"]);
  assert.match(text, /5D\+\(2\*3\) プロテクション/);
  assert.match(text, /C\(4\) 固定/);
  assert.match(text, /2D 歌曲/);
  assert.doesNotMatch(text, /\{強化\}/);
  const m = p.modifiers.find((m) => m.source === mixed.name);
  const old = { ...m, kinds: ["hpHeal", "mpHeal"], effectScope: undefined };
  assert.equal(modifierKey(m, p.modifiers), modifierKey(old, [old]));
});
test("装備・所持品・名指しを加算。別のスキル、判定直前、受け手に限定された補正は除く", () => {
  const { candidates, text, status } = build(
    [
      { ...shield, category: undefined },
      boost,
      mixed,
      bonus("個別", "《プロテクション》の効果に+[5+SL×3]する。"),
      bonus("判定前", "魔術判定の直前に使用する。ダメージ軽減を行う魔術の効果に+1Dする。"),
      bonus(
        "受け手",
        "あなたがダメージ軽減の対象になった直後に使用。そのダメージ軽減の効果に+1する。",
      ),
      bonus(
        "差替",
        "《別技》の「効果」を「効果をダイスで求める。ダメージ軽減を行うスキルの効果に+50する」に変更する。",
      ),
    ],
    {
      armamentHandLName: "盾",
      armamentHandLNote: "パッシブ。魔法攻撃、ダメージ軽減を行う魔術の効果に+2する。",
      armamentBodyName: "鎧",
      armamentBodyNote:
        "パッシブ。装備者が使用する《プロテクション》(資料1)と《強化》(資料2)の効果に+2する。",
      items: "|護符|1|パッシブ。所持者が使用する《プロテクション》(資料)の効果に+2する。||@[1]|",
    },
  );
  assert.deepEqual(candidates("プロテクション"), ["試験強化", "個別", "盾", "鎧", "護符"]);
  assert.deepEqual(candidates("強化"), ["試験強化", "鎧"]);
  assert.match(text, /5D\+\(2\*3\)\+\(5\+3\*3\)\+2\+2\+2 プロテクション/);
  assert.doesNotMatch(status, /個別|盾|鎧|護符/);
});
test("取得元、分類、同時使用、装備者の能力値を区別し、起動が必要な効果は選択式", () => {
  const { candidates, p, status, text } = build(
    [
      shield,
      { ...shield, name: "召喚", type: "サモナー" },
      { ...shield, name: "錬成", category: "錬金術" },
      bonus("召喚強化", "ダメージ軽減を行うサモナーのスキルの効果に+2する。"),
      bonus(
        "錬成強化",
        "効果をダイスで求める「分類：錬金術」に有効。ダメージ軽減を行うスキルの効果に+3する。",
      ),
      bonus("消費", "ダメージ軽減を行うスキルと同時に使用する。その効果に+1Dする。", {
        timing: "効果参照",
      }),
    ],
    {
      armamentHandRName: "杖",
      armamentHandRNote: "魔術の使用直前。ダメージ軽減を行う魔術の効果に+[装備者の【精神】]する。",
    },
  );
  assert.deepEqual(candidates("プロテクション"), ["消費", "杖"]);
  assert.deepEqual(candidates("召喚"), ["召喚強化", "消費", "杖"]);
  assert.deepEqual(candidates("錬成"), ["錬成強化", "消費"]);
  assert.equal(p.modifiers.find((m) => m.source === "杖").amount.fixed, "{精神}");
  assert.doesNotMatch(status, /消費|杖/);
  assert.match(text, /5D プロテクション/);
});

test("範囲・射程・持続時間だけでは補正を出さず、使用回数と実際のダメージ加算は残す", () => {
  const { status, text, p } = build([
    active(
      "範囲変更",
      "「対象：単体」を「対象：範囲（SL×2体）」に変更する。この効果はメインプロセス終了まで持続する。",
    ),
    active(
      "範囲選択",
      "対象を範囲（選択）に変更する。この効果はメインプロセス終了まで持続する。",
      "―",
      { lv: 3, usage: "シーンSL回" },
    ),
    active("射程変更", "射程を視界に変更する。この効果はシーン終了まで持続する。"),
    active(
      "範囲と威力",
      "対象を範囲に変更する。武器攻撃のダメージに+2Dする。この効果はメインプロセス終了まで持続する。",
    ),
  ]);
  assert.deepEqual([...p.flagNames], ["範囲と威力"]);
  assert.doesNotMatch(status, /範囲変更|範囲選択_補正|射程変更/);
  assert.doesNotMatch(text, /:(?:範囲変更|範囲選択_補正|射程変更)=/);
  assert.match(status, /^範囲選択\t3\t3$/m);
  assert.match(text, /:範囲選択-1/);
  assert.match(text, /:範囲選択=max/);
  assert.match(text, /\{範囲と威力\}/);
});

test("ダメージに対する防御力や命中後の弱体化は攻撃者のダメージに入れない", () => {
  const { status, text, p } = build(
    [
      active("耐性", "武器攻撃の物理ダメージに対する【物理防御力】に+10する。"),
      active("足止め", "HPダメージを与えた場合、対象の【行動値】【移動力】に-3する。"),
      active(
        "妨害",
        "対象に武器攻撃を行う。HPダメージを与えた場合、対象が行なう回避判定に-1Dする。",
      ),
      active(
        "追撃",
        "攻撃のダメージに+3する。HPダメージを与えた場合、対象が行なうリアクションの判定に-2Dする。",
      ),
      active("攻防", "攻撃のダメージと【物理防御力】に+2する。"),
    ],
    {
      armamentBodyName: "耐火服",
      armamentBodyNote: "パッシブ。火の魔法ダメージに対する【魔法防御力】に+5する。",
    },
  );
  assert.deepEqual(
    p.modifiers.map((m) => [m.source, m.amount.fixed]),
    [
      ["追撃", "3"],
      ["攻防", "2"],
    ],
  );
  assert.doesNotMatch(status, /耐性|足止め|妨害|耐火服/);
  assert.doesNotMatch(text, /\{(?:耐性|足止め|妨害|耐火服)\}/);
  assert.match(text, /《妨害》5を使用。対象に武器攻撃を行う。/);
  assert.ok(p.targets.some((t) => t.skillName === "妨害" && t.kind === "damage"));
});
