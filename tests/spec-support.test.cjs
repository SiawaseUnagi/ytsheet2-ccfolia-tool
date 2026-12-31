const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { extraSupport } = require(path.join(out, "spec/support.js"));
const { formatRoll, makeRollResolver } = require(path.join(out, "spec/rolls.js"));
const { parseYtsheet } = require(path.join(out, "ytsheet/parseYtsheet.js"));

function rows(skills, raw = {}, skip = []) {
  const resolve = makeRollResolver("", "CL 6\n筋力 7");
  const sheet = parseYtsheet(
    {
      skill: skills.map(([name, effect, extra]) => ({
        name,
        effect,
        lv: 3,
        timing: "効果参照",
        target: "単体",
        ...extra,
      })),
      ...raw,
    },
    "https://yutorize.work/ytsheet/ar2e/?id=test",
  );
  return extraSupport(sheet, new Set(skip), (s) => {
    const result = resolve(s);
    return result && formatRoll(result);
  });
}

test("共有用の判定支援は判定の種類と補正量を示し、常時の変更を元のスキルにだけ反映する", () => {
  const result = rows([
    ["試験支援", "その判定に+1Dする。"],
    ["試験強化", "《試験支援》の効果の「+1D」を「+2D」に変更する。", { timing: "パッシブ" }],
    ["試験併用", "《試験支援》と同時に使用する。《試験支援》の効果の「+2D」を「+3D」に変更する。"],
    ["試験妨害", "命中判定に割り込む。その判定に－［（ＳＬ）Ｄ］する。"],
    ["試験防具", "【物理防御力】と【魔法防御力】に+[SL×4]する。"],
    ["試験行動", "【行動値】に+[CL+1]する。"],
  ]);
  assert.deepEqual(
    result.map(({ name, level, description }) => [name, level, description]),
    [
      ["試験支援", 3, "判定+2D"],
      ["試験妨害", 3, "命中判定-3D"],
      ["試験防具", 3, "物理防御力・魔法防御力+12"],
      ["試験行動", 3, "行動値+7"],
    ],
  );
});

test("重複・パッシブ・自分の攻撃補正・他スキルの引用・不確かな補正は支援として掲載しない", () => {
  assert.deepEqual(
    rows(
      [
        ["掲載済み", "対象の判定に+1Dする。"],
        ["試験A", "対象に白兵攻撃を行なう。命中判定に+1Dする。"],
        ["試験B", "特殊攻撃を行う。その判定に+1Dする。"],
        ["試験C", "対象に「判定に+1Dする。」を与える。"],
        ["試験D", "判定に+1Dする。", { timing: "パッシブ" }],
        ["試験E", "その判定に+[消費したMP]する。"],
        ["試験F", "対象の判定に+[SL]÷2する。"],
        ["試験G", "対象の判定に+1Dする。", { lv: 0 }],
        ["試験H", "この対決の判定に+1Dする。"],
        ["試験I", "消費したMP1点につき判定に+1する。"],
        ["試験J", "対象の判定に+1Dする。回避判定に-2Dする。"],
      ],
      {},
      ["掲載済み"],
    ),
    [],
  );
});
test("数値以外の妨害・支援を短くまとめ、自己支援は控えめにする", () => {
  const result = rows([
    ["試験回復", "バッドステータスをひとつ回復する。"],
    ["試験再挑戦", "回避判定を振り直す。"],
    ["試験阻害", "敵のクリティカルを打ち消す。"],
    ["試験行動", "対象を未行動にする。"],
    ["試験軽減", "そのダメージを0にする。", { target: "自身" }],
    ["試験自己強化", "判定に+1Dする。", { target: "自身" }],
    ["試験注記", "対象に[テスト]を与える。"],
  ]);
  assert.deepEqual(
    result.map((x) => x.description),
    [
      "バッドステータスを1つ回復",
      "回避判定振り直し",
      "クリティカルの打ち消し",
      "未行動に戻す",
      "ダメージを0に",
      "判定+1D",
      "",
    ],
  );
  assert.equal(result[4].kind, "reduce");
  assert.equal(result[4].self, true);
  assert.equal(result[5].optional, true);
  assert.equal(result[6].optional, true);
});
test("装備の自己軽減は条件を保ち、所持個数のあるアイテムだけを候補にする", () => {
  const row = (name, n) =>
    `|${name}|${n}|メジャー。使用者の【HP】を[2D+4]点回復する。消耗品。|説明|0|`;
  const result = rows([["試験併用", "携帯している試験料理を使用する。"]], {
    armamentHandRName: "試験盾",
    armamentHandRNote: "装備者がカバーを行なった場合、装備者が受けるダメージに-5する。",
    armamentHandLName: "試験盾",
    armamentHandLNote: "装備者がカバーを行なった場合、装備者が受けるダメージに-5する。",
    armamentOtherName: "試験指輪",
    armamentOtherNote: "装備者が受ける〈地〉属性の魔法ダメージに-3する。",
    armamentHeadName: "試験兜",
    armamentHeadNote: "ダメージ軽減を行なうスキルの効果に+3する。",
    items: [
      row("試験料理", 1),
      row("試験薬", 5),
      row("試験薬", 2),
      row("空の瓶", 0),
      "|予備盾|1|装備者が受けるダメージに-5する。|説明|0|",
    ].join("\n"),
  });
  assert.deepEqual(
    result.map((r) => [r.name, r.kind, r.description, r.self, r.optional]),
    [
      ["試験盾", "reduce", "5（カバー時）", true, false],
      ["試験指輪", "reduce", "3（〈地〉魔法）", true, false],
      ["試験料理", "heal", "HP 4+2D≒11", true, false],
      ["試験薬", "heal", "HP 4+2D≒11", true, true],
    ],
  );
});
test("範囲変更を任意の支援候補にとどめ、元の効果を自身限定と誤認しない", () => {
  const result = rows([
    [
      "試験拡張",
      "《試験対象》の「対象：単体」「射程：5m」を「対象：範囲（選択）」「射程：10m」に変更する。",
      { target: "自身" },
    ],
    ["試験無効", "対象が受けるダメージを0に変更する。"],
    [
      "試験限定",
      "未行動のキャラクターに使用可能。対象はイニシアチブプロセスにメインプロセスを行う。",
    ],
  ]);
  assert.deepEqual(
    result.map((x) => x.description),
    ["単体→範囲（選択）", "ダメージを0に", "イニシアチブに行動（未行動時）"],
  );
  assert.equal(result[0].optional, true);
  assert.ok(!result[0].self);
});
