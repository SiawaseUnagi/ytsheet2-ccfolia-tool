const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const url = "http://127.0.0.1:4207/ytsheet2-ccfolia-tool/";
const charURL = "https://yutorize.work/ytsheet/ar2e/?id=specBrowser";
const raw = {
  ...require("./calculation-fixture.cjs"),
  id: "specBrowser",
  guildName: "朝の会",
  skill: [
    {
      name: "治療",
      lv: 3,
      timing: "メジャー",
      judge: "魔術判定",
      target: "単体",
      effect: "対象の【HP】を[3D+CL×3]点回復する。",
      usage: "シーン1回",
    },
    {
      name: "治療強化",
      lv: 3,
      timing: "パッシブ",
      effect: "HP回復を行なうスキルの効果に+[SL×3]する。",
    },
    {
      name: "見極め",
      lv: 1,
      timing: "セットアップ",
      judge: "自動成功",
      effect: "エネミー識別を行なう。",
    },
  ],
  armamentOtherName: "",
  armamentOtherNote: "",
  rollEnemyLore: 9,
  rollEnemyLoreDice: 3,
};
(async () => {
  const server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      "4207",
      "--strictPort",
    ],
    { stdio: "ignore" },
  );
  let b;
  try {
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(url)).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (e) => e.accept());
    let source = raw;
    await p.route("https://yutorize.work/**", (r) => r.fulfill({ json: source }));
    await p.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (value) => {
            window.copied = value;
          },
        },
      }),
    );
    await p.goto(url);
    const spec = () => p.inputValue("#specPreview");
    const waitFor = async (text) =>
      p.waitForFunction((t) => document.querySelector("#specPreview").value.includes(t), text);
    const open = async (name) => p.locator('[data-group="' + name + '"] > summary').click();
    await p.fill("#url", charURL);
    await p.click("#gen");
    await waitFor("《治療》3");
    assert.match(await spec(), /HP 18\+3D≒28\.5/);
    assert.doesNotMatch(await spec(), /1回|要確認/);
    const json = await p.inputValue("#outjson");
    await p.click("#jumpSpec");
    assert.equal(await p.isVisible("#palette"), false);
    await open("profile");
    await p.fill('[data-pref="rp"]', "ゆっくり話したい");
    await p.fill('[data-pref="notes"]', "1行目\n2行目");
    await open("sections");
    await p.locator('.specList [data-pref="section:lore"]').click();
    assert.doesNotMatch(await spec(), /識別能力/);
    await open("details");
    await open("sec:heal");
    await p.locator('[data-pref="extra:heal"]').fill("回復は相談してね");
    assert.equal(await p.inputValue("#outjson"), json);
    await p.click("#tokenTab");
    const mod = p
      .locator('#calculationEditor input[data-modifier-id][aria-label$="：治療強化"]')
      .first();
    await mod.evaluate((n) => {
      for (; n; n = n.parentElement) if (n.tagName === "DETAILS") n.open = true;
    });
    await mod.check();
    await waitFor("HP 27+3D≒37.5");
    const changed = await p.inputValue("#palette");
    await p.click("#specTab");
    await open("bonuses");
    await p.locator('[data-pref^="mention:"]').first().click();
    assert.match(await spec(), /※治療強化込み/);
    await p.locator('[data-pref^="use:"]').first().click();
    assert.match(await spec(), /HP 18\+3D/);
    assert.equal(await p.inputValue("#palette"), changed);
    await p.getByRole("button", { name: "連動に戻す" }).first().click();
    await waitFor("HP 27+3D");
    await p.click("#copySpec");
    assert.equal(await p.evaluate(() => window.copied), await spec());
    await p.click("#copySpecCode");
    assert.equal(await p.evaluate(() => window.copied), "```\n" + (await spec()) + "\n```");
    assert.equal(
      await p.locator("#specPanel").evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
      true,
    );
    await p.getByRole("button", { name: "このPCの編集を保存" }).click();
    const original = await spec();
    await p.reload();
    await p.click("#resumeSession");
    await waitFor("回復は相談してね");
    assert.equal(await spec(), original);
    source = {
      ...raw,
      level: 7,
      hpTotal: 62,
      skill: [{ ...raw.skill[0], lv: 4 }, ...raw.skill.slice(1)],
    };
    await p.click("#updateSession");
    await p.click("#applySessionUpdate");
    await waitFor("《治療》4");
    assert.match(await spec(), /HP：62/);
    assert.match(await spec(), /HP 30\+3D≒40\.5/);
    assert.match(await spec(), /※治療強化込み/);
    assert.match(await spec(), /ゆっくり話したい/);
    assert.match(await spec(), /回復は相談してね/);
    assert.doesNotMatch(await spec(), /識別能力/);
    assert.doesNotMatch(await p.inputValue("#outjson"), /ゆっくり話したい/);
    await p.getByText("保存ファイル・更新前に戻す", { exact: true }).click();
    await p.click("#undoSession");
    await waitFor("《治療》3");
    assert.equal(await spec(), original);
    await p.fill("#palette", changed.replace(/^.+ HP回復量$/m, "4D+9 HP回復量"));
    await waitFor("9+4D≒23");
    await p.fill(
      "#paramsEdit",
      (await p.inputValue("#paramsEdit")).replace(/^回避\t.+$/m, "回避\t12"),
    );
    await waitFor("回避：12+2D≒19");
    await p.fill(
      "#statusEdit",
      (await p.inputValue("#statusEdit")).replace(/^判定バフ\t0\t0$/m, "判定バフ\t-3\t0"),
    );
    await waitFor("回避：9+2D≒16");
    assert.match(await spec(), /9\+4D≒23/);
    source = { ...raw, id: "other", characterName: "別の人" };
    await p.fill("#url", charURL.replace("specBrowser", "other"));
    await p.click("#gen");
    await waitFor("別の人");
    assert.doesNotMatch(await spec(), /ゆっくり話したい|回復は相談してね|※治療強化込み/);
    assert.match(await spec(), /識別能力/);
    assert.deepEqual(errors, []);
    console.log("Spec generation, copy, corrections, save/update/undo and isolation passed.");
  } finally {
    await b?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
