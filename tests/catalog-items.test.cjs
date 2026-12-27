const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const load = (p) => require(path.join(out, p + ".js"));
const { installCatalog } = load("catalog/context");
const { SheetGenerator } = load("output/generator");
const { readConsumableTable } = load("items/tableConsumables");
const { readInventoryEffects } = load("items/inventoryEffects");
const ordinary = "https://yutorize.work/ytsheet/ar2e/?id=items";
const strategy = "https://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/?id=items";
const entry = (name, effect, id = name) => ({ name, id, type: "道具", effect });
const row = (x, n = 1, mark = "", effect = x.effect) =>
  "|" + mark + x.name + "|" + n + "|" + effect + "|フレーバーは対象外。消耗品。|@[0]|";
function build(items, url = ordinary, extra = {}) {
  const raw = {
    id: "items",
    characterName: "試験",
    hpTotal: 20,
    mpTotal: 30,
    fateTotal: 5,
    level: 5,
    skillsNum: 0,
    items: items.join("\n"),
    ...extra,
  };
  const gen = new SheetGenerator(raw, url);
  return {
    rows: readConsumableTable(gen.sheet.raw),
    effects: readInventoryEffects(gen.sheet.raw),
    plan: gen.resourcePlan,
    text: gen.newOutput(true).fields.palette,
  };
}
const qty = (gen, label) => gen.plan.find((x) => x.label === label);
const times = (text, line) => text.split("\n").filter((s) => s === line).length;
const part = (text, name) => text.split("### ■" + name + "\n")[1]?.split("### ■")[0] ?? "";
afterEach(() => installCatalog([]));

test("ordinary matched contextual consumable shares stored and loose stock without resetting inventory", () => {
  const x = entry("試験の矢", "対象決定時に使用。消耗品。1シーンに1個使用可能。");
  installCatalog([{ items: [x] }]);
  const g = build([row(x), row(x, 2, "┗")]);
  assert.equal(qty(g, x.name).value, "3");
  assert.equal(qty(g, x.name + "_シーン").max, "1");
  assert.ok(part(g.text, "効果参照").includes("対象決定時に使用。"));
  assert.equal(times(g.text, ":試験の矢-1"), 1);
  assert.equal(times(g.text, ":試験の矢_シーン-1"), 1);
  assert.equal(times(part(g.text, "シーン終了時リセット"), ":試験の矢_シーン=max"), 1);
  assert.equal(times(g.text, ":試験の矢=max"), 0);
  assert.equal(times(part(g.text, "シナリオ終了時リセット"), ":試験の矢_シーン=max"), 0);
});
test("unmatched rows, edited triggers, invalid quantities and Strategy keep the strict parser", () => {
  const x = entry("試験符", "被弾時に使用。消耗品。");
  installCatalog([{ items: [x] }]);
  assert.equal(build([row(x)], strategy).rows.items.length, 0);
  assert.equal(build([row(x, 1, "", "不明な時に使用。消耗品。")]).rows.items.length, 0);
  assert.equal(build([row(x, -2)]).rows.items.length, 0);
  assert.equal(build([row(x, 1, "", "")]).rows.items.length, 1);
  installCatalog([]);
  assert.equal(build([row(x)]).rows.items.length, 0);
});
test("a reusable tool only spends its own scenario limit and fixed cost", () => {
  const x = entry("試験用具", "判定の直前。所持金を100G消費。1シナリオに1回まで使用可能。");
  installCatalog([{ items: [x] }]);
  const g = build([row(x), row(x, 3, "┗")], ordinary, { moneyTotal: 300 });
  assert.equal(g.rows.references.length, 1);
  assert.equal(g.rows.items.length, 0);
  assert.equal(qty(g, x.name), undefined);
  assert.equal(qty(g, "所持金").value, "300");
  assert.equal(qty(g, x.name + "_シナリオ").value, "1");
  assert.equal(times(g.text, ":試験用具-1"), 0);
  assert.equal(times(part(g.text, "判定の直前"), ":所持金-100"), 1);
  assert.equal(times(part(g.text, "シナリオ終了時リセット"), ":試験用具_シナリオ=max"), 1);
  assert.equal(build([row(x, 0)]).rows.references.length, 0);
});
test("round, process and stack clauses remain prose, two timings use one stock", () => {
  const x = entry(
    "試験薬",
    "マイナーアクションかメジャーアクション。HPを3点回復する。1ラウンドに1回使用可能。1回のメインプロセスに1個使用可能。シーン終了まで3回まで重複する。消耗品。",
  );
  installCatalog([{ items: [x] }]);
  const g = build([row(x, 2)]);
  assert.deepEqual(g.rows.limits, []);
  assert.equal(g.plan.filter((r) => r.label === x.name).length, 1);
  for (const s of ["マイナー", "メジャー"]) {
    assert.equal(times(part(g.text, s), ":試験薬-1"), 1);
    assert.ok(part(g.text, s).includes("1ラウンドに1回使用可能。"));
  }
});
test("the two sides of a card don't share timing or apply both effects at once", () => {
  const x = entry(
    "試験札",
    "レガシーアクション。攻撃のダメージに+2する。\n逆位置効果：判定の直後。命中判定の達成値に+3する。",
  );
  installCatalog([{ items: [x] }]);
  const g = build([row(x, 1, "", x.effect.replace("\n", " / "))]);
  assert.equal(g.rows.references.length, 2);
  assert.match(part(g.text, "レガシー"), /試験札（正位置）.*ダメージに\+2/);
  assert.doesNotMatch(part(g.text, "レガシー"), /命中判定の達成値/);
  assert.match(part(g.text, "判定の直後"), /試験札（逆位置）.*命中判定/);
  assert.equal(g.effects.items.length, 2);
  assert.equal(times(g.text, ":試験札-1"), 0);
});
test("independently rolled damage and link summaries don't become additional attack modifiers", () => {
  const x = entry(
    "試験の支援",
    "ダメージロールの直前。ダメージ増加を行なう。その攻撃のダメージに+3Dする。1シーンに1回使用可能。",
  );
  const y = entry("リンクアイテム効果", "使用者の与えるダメージに+9する。");
  installCatalog([{ items: [x] }]);
  const g = build([row(x), row(y)]);
  assert.equal(times(g.text, "3D 試験の支援 ダメージ増加"), 1);
  assert.equal(g.effects.items.length, 0);
});
test("matching reusable items with the same name preserve different effects and suppress equipped duplicates", () => {
  const a = entry("実験灯", "フリーアクション。周囲を明るくする。", "a");
  const b = entry("実験灯", "フリーアクション。灯りを消す。", "b");
  installCatalog([{ items: [a, b] }]);
  const g = build([row(a), row(b), row(a, 3)]);
  assert.equal(g.rows.references.length, 2);
  assert.ok(g.text.includes("周囲を明るくする"));
  assert.ok(g.text.includes("灯りを消す"));
  const eq = build([row(a)], ordinary, { armamentHeadName: a.name, armamentHeadNote: a.effect });
  assert.equal(eq.rows.references.length, 0);
});
test("a custom status with the same name is never reset or spent", () => {
  const x = entry("試験符", "命中時に使用。1シーンに1個使用可能。消耗品。");
  installCatalog([{ items: [x] }]);
  const g = build([row(x)], ordinary, {
    unitStatusNum: 1,
    unitStatus1Label: "試験符_シーン",
    unitStatus1Value: 7,
  });
  assert.equal(qty(g, "試験符_シーン").value, "7");
  assert.equal(times(g.text, ":試験符_シーン-1"), 0);
  assert.equal(times(g.text, ":試験符_シーン=max"), 0);
});
test("inventory-only equipment from a grant never creates equipped effects", () => {
  const item = entry("試験指輪", "パッシブ。装備者が行なう武器攻撃のダメージに+5する。");
  installCatalog([
    {
      items: [entry("別のアイテム", "")],
      equipment: [
        {
          id: item.id,
          name: item.name,
          type: "装身具",
          slots: ["Other"],
          weight: 1,
          atk: 0,
          effectMemo: item.effect,
          link: { tag: "", threshold: 0, effect: "" },
        },
      ],
    },
  ]);
  const g = build([row(item)]);
  assert.equal(g.effects.items.length, 0);
  assert.equal(g.rows.references.length, 0);
  assert.equal(g.rows.items.length, 0);
});
test("conditional recovery alternatives are labelled without extra stock costs or round counters", () => {
  const food = entry(
    "試験食",
    "メジャーアクション。使用者の【HP】を[6D]、ラウンド進行中の場合、[3D]回復する。消耗品。",
  );
  const medicine = entry(
    "試験蘇生薬",
    "メジャーアクション。対象の戦闘不能を回復し、【HP】を[2D]点にする。消耗品。",
  );
  installCatalog([{ items: [food, medicine] }]);
  const g = build([row(food), row(medicine)]);
  assert.equal(times(g.text, ":試験食-1"), 1);
  assert.match(g.text, /6D 試験食 HP回復量（ラウンド進行外）/);
  assert.match(g.text, /3D 試験食 HP回復量（ラウンド進行中）/);
  assert.match(g.text, /2D 試験蘇生薬 回復後のHP/);
  assert.equal(g.rows.limits.length, 0);
});
