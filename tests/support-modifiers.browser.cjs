const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const address = "http://127.0.0.1:4196/ytsheet2-ccfolia-tool/";
const skill = (name, effect, timing = "パッシブ", lv = 1, judge = "自動成功", category = "―") => ({
  name,
  effect,
  timing,
  lv,
  judge,
  category,
  cost: 0,
  usage: "―",
  target: "単体",
  range: "20m",
});
const raw = {
  id: "modifier-test",
  characterName: "補正の結合試験",
  level: 3,
  hpTotal: 50,
  mpTotal: 50,
  fateTotal: 5,
  skill: [
    skill(
      "防壁",
      "ダメージ軽減を行う。そのダメージに-[SLD]する。",
      "DR直後",
      5,
      "自動成功",
      "魔術",
    ),
    skill(
      "効果上昇",
      "ダメージ増加、ダメージ軽減を行う「分類：魔術」の効果に+[SL×2]する。",
      "パッシブ",
      3,
    ),
    skill("識別術", "対象にエネミー識別を行う。", "セットアップ"),
    skill("識別強化", "エネミー識別の判定に+1Dする。"),
    skill("集中", "魔術判定に+3する。この効果はシーン終了まで持続する。", "マイナー"),
    skill("試験魔術", "対象のHPを2D点回復する。", "メジャー", 1, "魔術判定", "魔術"),
    skill("識別術その二", "エネミー識別を行なう。", "メジャー"),
  ],
  armamentHeadName: "試験装備",
  armamentHeadNote: "パッシブ。ダメージ軽減を行うスキルの効果に+2する。",
};
(async () => {
  const server = spawn(
    process.execPath,
    [
      require.resolve("vite/package.json").replace(/package\.json$/, "bin/vite.js"),
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      "4196",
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
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("dialog", (dialog) => dialog.accept());
    await p.goto(address);
    await p.fill("#url", "https://yutorize.work/ytsheet/ar2e/?id=modifier-test");
    await p.locator("#json").evaluate((e, s) => (e.value = s), JSON.stringify(raw));
    await p.click("#gen");
    const palette = () => p.inputValue("#palette");
    const status = () => p.inputValue("#statusEdit");
    const box = (id, name) =>
      p
        .locator(
          `#calculationEditor [data-target-id^="${id}"] input[data-modifier-id][aria-label$="：${name}"]`,
        )
        .first();
    const mode = (ctrl) => ctrl.locator("../..").locator("select").first();
    const show = async (c) =>
      c.evaluate((n) => {
        for (; n; n = n.parentElement) if (n.tagName === "DETAILS") n.open = true;
      });
    const lines = async (check) =>
      (await palette()).split("\n").filter((l) => l.endsWith(" " + check));
    assert.match(await palette(), /5D\+\(2\*3\)\+2 防壁/);
    assert.doesNotMatch(await status(), /試験装備|効果上昇|集中|識別強化/);
    const gear = box("skill-0-effect", "試験装備");
    await show(gear);
    await gear.uncheck();
    assert.match(await palette(), /5D\+\(2\*3\) 防壁/);
    await gear.check();
    await mode(gear).selectOption("toggle");
    assert.match(await palette(), /5D\+\(2\*3\)\+\{試験装備\}\*\(2\) 防壁/);
    await gear.uncheck();
    assert.doesNotMatch(await status(), /試験装備/);
    assert.doesNotMatch(await palette(), /:試験装備=/);

    const lore = box("general-", "識別強化");
    await show(lore);
    await lore.check();
    const ids = await lines("エネミー識別判定");
    assert.equal(ids.length, 3);
    assert.ok(
      ids.every((l) => l.includes("+1)D")),
      ids,
    );
    assert.equal(ids.filter((l) => l.includes(">=0")).length, 2);
    assert.equal(ids.filter((l) => l.includes(">=?")).length, 1);
    assert.ok(await box("skill-2-check", "識別強化").isChecked());
    await mode(lore).selectOption("toggle");
    assert.ok((await lines("エネミー識別判定")).every((l) => l.includes("{識別強化}")));
    assert.equal((await status()).split("\n").filter((l) => l.startsWith("識別強化\t")).length, 1);
    const magic = box("general-", "集中");
    await show(magic);
    await magic.check();
    assert.ok((await lines("魔術判定")).every((l) => l.includes("{集中}")));
    assert.match(await status(), /集中\t/);
    await magic.uncheck();
    assert.doesNotMatch(await status(), /集中\t/);
    assert.doesNotMatch(await palette(), /:集中=|\{集中\}/);
    const saved = await palette();
    await p.click("#saveSession");
    await p.reload();
    await p.click("#resumeSession");
    await lore.waitFor({ state: "attached" });
    assert.equal(await palette(), saved);
    await show(lore);
    await lore.uncheck();
    assert.doesNotMatch(await palette(), /:識別強化=|\{識別強化\}/);
    assert.doesNotMatch(await status(), /識別強化/);
    const original = (await lines("エネミー識別判定")).find((l) => l.includes(">=0"));
    await p.fill("#palette", (await palette()).replace(original, "手編集した識別判定"));
    await lore.check();
    assert.match(await palette(), /手編集した識別判定/);
    assert.equal(
      (await lines("エネミー識別判定")).filter((l) => l.includes("{識別強化}")).length,
      2,
    );
    const data = JSON.parse(await p.inputValue("#outjson")).data;
    assert.equal(data.commands, await palette());
    assert.deepEqual(errors, []);
    console.log("Support modifiers and all linked skill checks passed.");
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
