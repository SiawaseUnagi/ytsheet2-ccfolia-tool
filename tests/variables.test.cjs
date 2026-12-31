const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { buildVariableText } = require(path.join(out, "editor/variables.js"));
const { parseStatusText, parseParamsText } = require(path.join(out, "editor/rows.js"));

const variables = (rows, flags) =>
  buildVariableText(
    parseStatusText(rows.join("\n")),
    parseParamsText("知力判定\t{知力}"),
    flags,
    (label) => label === "試験薬",
  ).split("\n");

test("変数一覧は実在する補正フラグだけを表示し、引用元や独自ステータスをフラグ化しない", () => {
  const lines = variables(
    ["独自の値 0 0", "試験薬 2 0", "アドバイス 6 6"],
    ["スティミュラント", "プレディクション", "アドバイス", "試験薬"],
  );
  assert.ok(!lines.includes("### ■スキル・フラグ候補"));
  assert.ok(!lines.some((line) => /スティミュラント|プレディクション/.test(line)));
  for (const label of ["アドバイス", "独自の値", "試験薬"]) {
    assert.ok(lines.includes(`{${label}}`));
    assert.ok(!lines.includes(`{${label}}D`));
    assert.ok(!lines.some((line) => line.startsWith(`:${label}=`)));
  }
  for (const line of [":試験薬-1", "{知力判定}", "{強心丹D}", ":強心丹D=1", ":強心丹D=0"])
    assert.ok(lines.includes(line), line);
});

test("補正の短縮名を使い、同名スキルの回数や解除済みの補正に切り替えコマンドを付けない", () => {
  const rows = ["支援 1 1", "WB 1 0"];
  const lines = variables(rows, ["WB", "WB"]);
  assert.equal(lines.filter((line) => line === ":WB=1").length, 1);
  assert.ok(lines.includes(":WB=0"));
  assert.ok(lines.includes("{WB}D"));
  assert.ok(lines.includes("{支援}"));
  assert.ok(!lines.includes(":支援=1"));
  assert.ok(!variables(rows, []).includes(":WB=1"));
  assert.ok(!variables(["支援 1 1"], ["WB"]).includes("{WB}"));
});

test("判定バフは固定値として表示し、旧保存の式の部品には未定義の参照を足さない", () => {
  const list = variables(["判定BD 1 0", "判定バフ -3 0"], ["判定バフ"]);
  assert.equal(list[list.indexOf("{判定BD}D") + 1], "{判定バフ}");
  assert.ok(!list.some((row) => /:判定バフ=|\{判定バフ\}D/.test(row)));
  const checks = list.filter((row) => row.startsWith("(") && row.includes("{判定BD}"));
  assert.equal(checks.length, 3);
  assert.ok(checks.every((row) => row.endsWith("+{判定バフ}")));
  assert.ok(variables(["判定BD 1 0"], []).every((row) => !row.includes("判定バフ")));
});
