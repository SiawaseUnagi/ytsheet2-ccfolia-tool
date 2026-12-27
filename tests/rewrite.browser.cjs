const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const address = "http://127.0.0.1:4197/ytsheet2-ccfolia-tool/";

const skill = (name, timing, effect, options = {}) => ({
  name,
  timing,
  effect,
  lv: 1,
  judge: "自動成功",
  target: "単体",
  range: "至近",
  cost: 0,
  usage: "―",
  ...options,
});
// Short synthetic effects. Put one modifier before its target to exercise both orders.
const sample = {
  id: "rewrite-test",
  characterName: "書き換え試験",
  level: 10,
  hpTotal: 50,
  mpTotal: 60,
  fateTotal: 5,
  moneyTotal: 900,
  skill: [
    skill(
      "プレディクション",
      "パッシブ",
      "《アドバイス》5で取得可能。《アドバイス》の「効果」の「その判定に+1Dする」を「その判定に+2Dする」に変更する。",
    ),
    skill("アドバイス", "判定の直前", "開始の合図。その判定に+1Dする。終了の合図。", {
      lv: 5,
      usage: "シナリオ[SL+1]回",
    }),
    skill("オイントメント", "メジャーアクション", "所持金を100G消費。あらゆる判定に+1Dする。", {
      judge: "知力",
    }),
    skill(
      "スティミュラント",
      "《オイントメント》",
      "《オイントメント》と同時に使用する。《オイントメント》の効果を「所持金を200G消費。あらゆる判定に+1D、攻撃のダメージに+1Dする」に変更する。",
    ),
  ],
};

async function verify(page) {
  const palette = await page.inputValue("#palette");
  const data = JSON.parse(await page.inputValue("#outjson")).data;
  assert.equal(data.commands, palette);
  const lines = palette.split("\n");
  const advice = lines.filter((line) => line.includes("《アドバイス》5を使用。"));
  assert.equal(advice.length, 1);
  assert.ok(
    advice[0].includes("開始の合図。その判定に+2Dする（《プレディクション》適用済）。終了の合図。"),
    advice[0],
  );
  assert.doesNotMatch(advice[0], /\+1D/);
  assert.equal(lines.filter((s) => s === ":アドバイス-1").length, 1);
  assert.equal(lines.filter((s) => s === ":アドバイス=max").length, 1);
  const counters = data.status.filter((r) => r.label === "アドバイス");
  assert.equal(counters.length, 1);
  assert.equal(Number(counters[0].value), 6);
  assert.equal(Number(counters[0].max), 6);

  // A cast must charge exactly one price. Never charge the quoted effect as a separate use.
  const casts = lines.flatMap((line, i) => {
    if (!/《オイントメント》[^。]*を使用。/.test(line)) return [];
    let end = i + 1;
    while (lines[end] && !/を使用。|^### /.test(lines[end])) end++;
    return [lines.slice(i, end).join("\n")];
  });
  assert.equal(casts.length, 2, casts.join("\n\n"));
  const normal = casts.find((b) => !b.includes("\\n"));
  const enhanced = casts.find((b) => b.includes("200G"));
  assert.ok(normal && enhanced && normal !== enhanced);
  assert.doesNotMatch(normal, /ダメージに\+1D|《スティミュラント》適用済/);
  const parts = enhanced.split("\n")[0].split("\\n");
  assert.equal(parts.length, 2);
  assert.equal(parts[0], normal.split("\n")[0]);
  assert.match(parts[0], /^メジャーアクションで《オイントメント》1を使用。所持金を100G消費。/);
  assert.match(
    parts[1],
    /^《オイントメント》と同時に《スティミュラント》1を使用。《オイントメント》の効果を「所持金を200G消費。/,
  );
  assert.doesNotMatch(enhanced, /【《スティミュラント》|《オイントメント》と同時に使用する。/);
  assert.match(enhanced, /ダメージに\+1D/);
  assert.doesNotMatch(palette, /《スティミュラント》適用済/);
  assert.match(parts[1], /」に変更する。/);
  const charges = (s) => s.split("\n").filter((line) => /^:所持金-\d+$/.test(line));
  assert.deepEqual(charges(normal), [":所持金-100"]);
  assert.deepEqual(charges(enhanced), [":所持金-200"]);
  assert.deepEqual(charges(palette).sort(), [":所持金-100", ":所持金-200"]);

  const modifier = /^(?:スティミュラント|プレディクション)(?:$|[_＿])/;
  assert.ok(![...data.status, ...data.params].some((r) => modifier.test(r.label)));
  for (const text of [palette, await page.inputValue("#vars")])
    assert.doesNotMatch(text, /(?:\{|^:)(?:スティミュラント|プレディクション)(?:[}_＿=+\-])/m);
  const candidates = await page
    .locator("#calculationEditor input[data-modifier-id]")
    .evaluateAll((inputs) => inputs.map((input) => input.getAttribute("aria-label") || ""));
  assert.ok(
    !candidates.some((name) => /：(?:スティミュラント|プレディクション)(?:$|[_＿])/.test(name)),
  );
  return palette;
}

(async () => {
  const server = spawn(
    process.execPath,
    [
      require.resolve("vite/package.json").replace(/package\.json$/, "bin/vite.js"),
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      "4197",
      "--strictPort",
    ],
    { stdio: "ignore" },
  );
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(address)).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto(address);
    await page.fill("#url", "https://yutorize.work/ytsheet/ar2e/?id=rewrite-test");
    await page.locator("#json").evaluate((e, text) => (e.value = text), JSON.stringify(sample));
    await page.click("#gen");
    const before = await verify(page);
    await page.click("#saveSession");
    await page.locator("#sessionNotice").filter({ hasText: "保存しました" }).waitFor();
    await page.reload();
    await page.click("#resumeSession");
    await page.waitForFunction(() =>
      document.querySelector("#palette").value.includes("開始の合図"),
    );
    assert.equal(await verify(page), before);
    assert.deepEqual(errors, []);
    console.log("PASS passive and optional rewrites, prices, counters, variables and save/resume");
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
