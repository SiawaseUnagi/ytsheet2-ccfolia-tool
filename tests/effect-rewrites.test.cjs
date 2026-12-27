const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const load = (k) => require(path.join(out, k + ".js"));
const { SheetGenerator } = load("output/generator");
const { planSessionUpdate } = load("session/generation");
const { parseYtsheet } = load("ytsheet/parseYtsheet");
const url = "https://yutorize.work/ytsheet/ar2e/?id=rw";
const entity = (name, effect, more = {}) => ({
  name,
  effect,
  lv: 1,
  timing: "メジャー",
  judge: "自動成功",
  target: "単体",
  range: "20m",
  usage: "―",
  cost: 0,
  ...more,
});
const passive = (name, effect, more = {}) => entity(name, effect, { timing: "パッシブ", ...more });
const combo = (name, target, effect, more = {}) =>
  entity(name, "《" + target + "》と同時に使用する。" + effect, {
    timing: "《" + target + "》",
    ...more,
  });
function input(skill, extra = {}) {
  return {
    id: "rw",
    characterName: "試験",
    level: 5,
    hpTotal: 30,
    mpTotal: 60,
    fateTotal: 5,
    skill,
    ...extra,
  };
}
function make(skills, extra = {}) {
  const raw = input(skills, extra),
    copy = structuredClone(raw);
  const g = new SheetGenerator(raw, url),
    r = g.newOutput(true);
  assert.deepEqual(raw, copy);
  return {
    g,
    raw,
    r,
    skills: g.sheet.skills,
    text: r.fields.palette,
    mods: r.prepared.modifiers,
    status: r.fields.statusEdit,
  };
}
const source = entity("支援", "前置き。その判定に＋１Ｄする。あなたを対象に選択できない。", {
  lv: 5,
  usage: "シナリオ[SL+1]回",
});
const change = passive(
  "増強",
  "《他の技》2で取得可能。《支援》の「効果」の「その判定に+1Dする」を「その判定に+2Dする」に変更する。",
);
test("部分置換は取得条件に書かれた名前に引きずられず、対象の前後・回数・スキル順を維持する", () => {
  for (const list of [
    [change, source],
    [source, change],
  ]) {
    const { text, mods, status, r } = make(list);
    assert.match(
      text,
      /前置き。その判定に\+2Dする（《増強》適用済）。あなたを対象に選択できない。/,
    );
    assert.equal(mods.length, 0);
    assert.match(status, /支援\t6\t6/);
    assert.doesNotMatch(status, /増強/);
    assert.equal(text.split(":支援=max").length, 2);
    assert.ok(!r.prepared.reviews.some((r) => r.source === "増強"));
  }
});
test("連携は二つの独立した宣言。コスト、発動回数、元のロールを混ぜない", () => {
  const cast = entity("術", "フェイトを3点消費。対象のHPを1D点回復する。クリティカル：消費なし", {
    usage: "シーン2回",
    cost: 4,
  });
  const via = combo(
    "連携",
    "術",
    "《術》の効果を「フェイトを1点消費。対象のHPを3D点回復する」に変更する。",
    { usage: "シナリオ1回", cost: 2 },
  );
  const { text, status, r } = make([cast, via]);
  const blocks = text.split("\n\n").filter((b) => b.includes("《術》1を使用。"));
  assert.equal(blocks.length, 2);
  const [normal, paired] = blocks.map((b) => b.split("\n")[0]);
  assert.equal(paired.split("\\n").length, 2);
  assert.equal(paired.split("\\n")[0], normal);
  assert.equal(
    paired.split("\\n")[1],
    "《術》と同時に《連携》1を使用。《術》の効果を「フェイトを1点消費。対象のHPを3D点回復する」に変更する。 対象：単体 射程：20m 使用条件：シナリオ1回",
  );
  assert.doesNotMatch(paired, /【《連携》|と同時に使用する。/);
  assert.match(blocks[0], /:MP-4\n:フェイト-3/);
  assert.match(blocks[0], /\(1\)D HP回復量/);
  assert.match(blocks[1], /:MP-6\n:フェイト-1\n:連携-1/);
  assert.match(blocks[1], /\(3\)D HP回復量/);
  assert.equal(blocks.filter((b) => b.includes("クリティカル：消費なし")).length, 2);
  assert.match(status, /術\t2\t2/);
  assert.match(status, /連携\t1\t1/);
  for (const reset of [":術=max", ":連携=max"]) assert.equal(text.split(reset).length, 2);
  assert.equal(r.prepared.targets.filter((t) => t.skillName === "術").length, 2);
});
test("引用の句点・入れ子を保護。併用の追加補正は元の技に帰属し、自動でフラグを作らない", () => {
  const cast = entity("手当", "所持金を100G消費。あらゆる判定に+1Dする。");
  const via = combo(
    "強化剤",
    "手当",
    "《手当》の効果を「所持金を200G消費。「部位：頭」の印。あらゆる判定に+1D、攻撃のダメージに+1Dする」に変更する。",
  );
  const { text, mods, status } = make([cast, via]);
  assert.equal(mods.length, 2);
  assert.ok(mods.every((m) => m.source === "手当"));
  assert.equal(mods.filter((m) => m.kinds.includes("check")).length, 1);
  assert.ok(
    mods.some((m) => m.kinds.includes("damage") && m.manualOnly && m.variantName === "強化剤"),
  );
  assert.doesNotMatch(status, /強化剤|手当/);
  assert.match(text, /「部位：頭」の印。/);
  assert.deepEqual(text.match(/:所持金-\d+/g), [":所持金-100", ":所持金-200"]);
});
test("パッシブ置換と追記を重ね、追記側のSLを用いる。表示用注記を計算に混ぜない", () => {
  const cast = entity("戦技", "武器攻撃のダメージに+[SL×3]する。クリティカル：追加あり", { lv: 5 });
  const replace = passive("広域", "《戦技》の「武器攻撃」を「攻撃」に変更する。");
  const add = passive("拡張", "《戦技》の効果に「命中判定に+[SL×2]する」を追加する。", { lv: 2 });
  const { text, mods, skills } = make([add, cast, replace]);
  assert.match(
    text,
    /攻撃のダメージに\+\[SL×3\]する（《広域》適用済）。命中判定に\+\[2×2\]する（《拡張》適用済）。クリティカル/,
  );
  assert.deepEqual(
    mods.map((m) => m.amount.fixed),
    ["15", "4"],
  );
  assert.ok(mods.every((m) => m.source === "戦技" && !m.effect.includes("適用済")));
  assert.doesNotMatch(skills[1].effect, /適用済/);
});
test("条件付き・変更箇所不明・対象なし・競合・同名複数は保留し、引用中の費用や補正を作らない", () => {
  const altered = { ...source, effect: "キャラシ独自の文。" };
  const conditional = { ...change, effect: "条件を満たしている時に有効。" + change.effect };
  const conflict = { ...change, name: "別の増強", effect: change.effect.replace("+2D", "+3D") };
  for (const rows of [
    [change, altered],
    [conditional, source],
    [change],
    [change, source, { ...source }],
    [change, conflict, source],
  ]) {
    const { text, g, mods } = make(rows);
    assert.ok(!text.includes("適用済"));
    assert.ok(g.sheet.warnings.some((w) => w.includes("要確認")));
    assert.ok(!mods.some((m) => m.source.includes("増強")));
  }
  const missing = make([
    combo(
      "調整",
      "異なる技",
      "《異なる技》の効果を「所持金を400G消費。あらゆる判定に+1Dする」に変更する。",
    ),
  ]);
  assert.doesNotMatch(missing.text, /:所持金-400/);
  assert.equal(missing.mods.length, 0);
});
test("装備のスキル指定にも対応。書き換えを適用した後の消費額だけを出す", () => {
  const { text } = make([entity("作成", "所持金を100G消費。")], {
    armamentHandRName: "試験の道具",
    armamentHandRNote: "パッシブ。《作成》(資料)の「効果」を「所持金を500G消費する」に変更する。",
  });
  assert.match(text, /所持金を500G消費する（《試験の道具》適用済）。/);
  assert.deepEqual(text.match(/:所持金-\d+/g), [":所持金-500"]);
});
test("使用制限の変更を表示し、ストラテジーには通常版の変更を持ち込まない", () => {
  const { text } = make([
    passive("プリペアード", "使用回数を変更する。"),
    entity("パリペイティア", "振り直す。", { usage: "シーン1回" }),
  ]);
  assert.match(text, /使用条件：シーン2回（《プリペアード》適用済）/);
  const strategy = parseYtsheet(
    input([source, change]),
    "https://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/?id=rw",
  );
  assert.equal(strategy.skills[0].effect, source.effect);
  assert.equal(strategy.skills[0].displayEffect, undefined);
});
test("シート更新で付け外ししても原文は不変、手編集は維持する", () => {
  const { g, r } = make([source]);
  const old = {
    key: g.key,
    url,
    useFormula: true,
    raw: g.raw,
    base: r.fields,
    working: { ...r.fields, palette: r.fields.palette + "\n自分の控え" },
    calculation: r.calculation,
  };
  const add = planSessionUpdate(old, input([source, change]));
  assert.equal(add.conflicts.length, 0);
  assert.equal(add.next.working.palette.split("（《増強》適用済）").length, 2);
  assert.match(add.next.working.palette, /自分の控え/);
  const remove = planSessionUpdate(add.next, input([source]));
  assert.doesNotMatch(remove.next.working.palette, /適用済/);
  assert.match(remove.next.working.palette, /自分の控え/);
});

test("同時使用の消費は引用の外だけを合算し、複数の同系スキルに別々に適用する", () => {
  const rows = ["火", "水"].map((v) => entity("魔法：" + v, "フェイトを1点消費。印をつける。"));
  const via = combo(
    "連続",
    "魔法：～～",
    "フェイトを1点消費。そのスキルの「効果」に「魔術判定に+[SL×2]する」を追加する。",
    { lv: 3 },
  );
  const { text, mods, g, raw, r } = make([...rows, via]);
  assert.equal(text.split("と同時に《連続》3を使用。").length - 1, 2);
  assert.doesNotMatch(text, /《連続》適用済/);
  assert.deepEqual(text.match(/:フェイト-\d+/g), [
    ":フェイト-1",
    ":フェイト-2",
    ":フェイト-1",
    ":フェイト-2",
  ]);
  assert.equal(mods.filter((m) => m.amount.fixed === "6").length, 2);
  const old = {
    key: g.key,
    url,
    useFormula: true,
    raw,
    base: r.fields,
    working: r.fields,
    calculation: r.calculation,
  };
  const same = planSessionUpdate(old, raw);
  assert.ok(!same.changes.some((t) => t.includes("記載が変更") || t.includes("スキル追加")));
});
test("本文の対象変更に連動する射程や対象欄は併用時だけ変更する", () => {
  const cast = entity("射撃", "近くの対象に射撃攻撃を行う。", { judge: "命中判定" });
  const via = combo(
    "広範囲",
    "射撃",
    "《射撃》を「対象：場面」「射程：視界」に変更し、さらに「効果」の「近くの対象」を「対象」に変更する。",
  );
  const { skills, text } = make([cast, via]);
  assert.equal(skills[0].range, "20m");
  assert.equal(skills[2].range, "視界");
  assert.equal(skills[2].effect, "対象に射撃攻撃を行う。");
  const [normal, paired] = text.split("\n").filter((l) => l.includes("《射撃》1を使用。"));
  assert.match(normal, /近くの対象に射撃攻撃を行う。 判定：命中判定 対象：単体 射程：20m$/);
  assert.equal(paired.split("\\n")[0], normal);
  assert.match(
    paired.split("\\n")[1],
    /^《射撃》と同時に《広範囲》1を使用。《射撃》を「対象：場面」「射程：視界」に変更し、/,
  );
  assert.match(paired, /判定：命中判定 対象：場面 射程：視界$/);
});

test("同時使用の宣言と重複する一文だけを除き、条件・引用・禁止・別の技は残す", () => {
  const start = "《基本》2で取得可能。使用時に属性をひとつ選択せよ。";
  const tail =
    "フェイトを1点消費。《基本》と同時に使用している《別技》を選ぶ。「例。《基本》と同時に使用する。」を参照。《基本》と同時に使用することはできない。《他》と同時に使用する。";
  const helper = entity("切替", start + "《基本：～～》と同時に使用する。" + tail, {
    timing: "《基本》",
  });
  const { text, skills } = make([helper]);
  assert.ok(text.includes("《基本》と同時に《切替》1を使用。" + start + tail));
  assert.match(text, /:フェイト-1/);
  assert.equal(skills[0].effect, helper.effect);
});

test("同時使用の短い表記と効果参照を整え、独自の使用タイミングでは説明を保つ", () => {
  const { text } = make([
    entity("基本", "元の効果。"),
    entity("切替", "《基本》 と同時に 使用。後半。", { timing: "《基本》" }),
    entity("併用", "前半。《基本》と同時に使用する。後半。", { timing: "効果参照" }),
    entity("準備", "《基本》と同時に使用する。説明。", { timing: "セットアップ" }),
  ]);
  assert.match(text, /《基本》と同時に《切替》1を使用。後半。/);
  assert.match(text, /《基本》と同時に《併用》1を使用。前半。後半。/);
  assert.match(text, /セットアッププロセスで《準備》1を使用。《基本》と同時に使用する。説明。/);
});

test("二つの併用先を実名で出し分けて、注記を加えず補足を残す", () => {
  const { text } = make([
    entity("花", "効果A。"),
    entity("月", "効果B。"),
    entity(
      "追加",
      "《花》か《月》と同時に使用する。同時に使用したスキルの「効果」に「付随効果」を追加する。補足。",
      { timing: "効果参照", lv: 2 },
    ),
  ]);
  for (const [parent, body] of [
    ["花", "効果A。"],
    ["月", "効果B。"],
  ]) {
    const lines = text.split("\n").filter((l) => l.includes("《" + parent + "》1を使用。"));
    assert.equal(lines.length, 2);
    assert.ok(lines[0].includes(body));
    assert.ok(
      lines[1].startsWith(
        lines[0] +
          "\\n《" +
          parent +
          "》と同時に《追加》2を使用。同時に使用したスキルの「効果」に「付随効果」を追加する。補足。",
      ),
    );
  }
});

test("併用専用のフラグを対応する宣言の下だけに置き、解除時も他の行は変えない", () => {
  const { TrackedPalette } = load("calculation/palette");
  const { ensureFlagCommands, removeFlagCommands } = load("calculation/flagCommands");
  const { locateSavedRanges } = load("calculation/sessionState");
  const cast = entity("支度", "元の効果。", { judge: "魔術判定" });
  const { text, mods, r } = make([
    cast,
    combo("炎", "支度", "《支度》の効果に「攻撃のダメージに+1Dする」を追加する。"),
    combo("氷", "支度", "《支度》の効果に「攻撃のダメージに+2Dする」を追加する。"),
  ]);
  const modifier = mods.find((m) => m.variantName === "氷");
  const selected = [{ modifier, flag: "氷用" }];
  const t = new TrackedPalette(text, []);
  ensureFlagCommands(t, selected);
  assert.equal(t.text.split(":氷用=1").length - 1, 1);
  assert.match(t.text, /\\n《支度》と同時に《氷》1を使用。.*\n:氷用=1\n:氷用=0/);
  removeFlagCommands(t, selected);
  assert.equal(t.text, text);
  const restored = locateSavedRanges(r.prepared, text + "\n手書き");
  assert.ok(restored.ranges.filter((f) => f.id.startsWith("skill-")).every((f) => !f.edited));
  const legacy = new TrackedPalette(
    "【《氷》1併用】メジャーアクションで《支度》1を使用。旧版。",
    [],
  );
  ensureFlagCommands(legacy, selected);
  assert.ok(legacy.text.endsWith("旧版。\n:氷用=1\n:氷用=0"));
});

test("旧版の持続フラグは更新で消し、手書きの式が使う欄と回数だけを保持する", () => {
  const { g, raw, r } = make([
    entity("範囲", "対象を範囲に変更する。メインプロセス終了まで持続する。"),
    entity("範囲選択", "対象を範囲（選択）に変更する。メインプロセス終了まで持続する。", {
      usage: "シーン2回",
    }),
  ]);
  const base = {
    ...r.fields,
    statusEdit: r.fields.statusEdit + "\n範囲\t0\t0\n範囲選択_補正\t0\t0",
    palette: r.fields.palette + "\n:範囲=1\n:範囲=0\n:範囲選択_補正=1\n:範囲選択_補正=0",
  };
  const old = {
    key: g.key,
    url,
    raw,
    useFormula: true,
    base,
    working: base,
    calculation: r.calculation,
  };
  const updated = planSessionUpdate(old, raw);
  assert.deepEqual(updated.conflicts, []);
  assert.equal(updated.next.working.palette, r.fields.palette);
  assert.equal(updated.next.working.statusEdit, r.fields.statusEdit);
  const edited = { ...old, working: { ...base, palette: "2D+{範囲} 自分用\n" + base.palette } };
  const retained = planSessionUpdate(edited, raw).next.working;
  assert.match(retained.statusEdit, /^範囲\t0\t0$/m);
  assert.match(retained.statusEdit, /^範囲選択\t2\t2$/m);
  assert.doesNotMatch(retained.statusEdit, /範囲選択_補正/);
  assert.ok(retained.palette.startsWith("2D+{範囲} 自分用\n"));
  assert.doesNotMatch(retained.palette, /:範囲=|:範囲選択_補正=/);
});

test("パッシブと任意の併用が重なっても自動変更の注記だけが残る", () => {
  const via = combo("連携", "支援", "《支援》の効果の「前置き」を「特別な前置き」に変更する。");
  const { text, skills } = make([via, source, change]);
  const [normal, paired] = text.split("\n").filter((l) => l.includes("《支援》5を使用。"));
  assert.match(normal, /その判定に\+2Dする（《増強》適用済）。/);
  assert.equal(paired.split("\\n")[0], normal);
  assert.match(
    paired,
    /\\n《支援》と同時に《連携》1を使用。《支援》の効果の「前置き」を「特別な前置き」に変更する。/,
  );
  assert.doesNotMatch(text, /《連携》適用済/);
  const resolved = skills.find((s) => s.variant);
  assert.match(resolved.displayEffect, /特別な前置き。その判定に\+2Dする（《増強》適用済）。/);
  assert.doesNotMatch(resolved.displayEffect, /《連携》適用済/);
});
