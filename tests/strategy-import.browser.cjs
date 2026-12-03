const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const raw = require("./strategy-fixture.cjs");
const url = "http://127.0.0.1:4188/ytsheet2-ccfolia-tool/";
const server = spawn("npm", ["run", "preview", "--", "--host", "127.0.0.1", "--port", "4188"], {
  stdio: "ignore",
});

(async () => {
  let browser;
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(url)).ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.ok(ready, "Preview server must be reachable");
    browser = await chromium.launch();
    const context = await browser.newContext({
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await context.newPage();
    const errors = [],
      requests = [];
    let source = structuredClone(raw);
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("dialog", (dialog) => dialog.accept());
    await page.route("https://ar2ekapibarara.sakura.ne.jp/**", (route) => {
      requests.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(source),
      });
    });
    await page.goto(url);
    assert.match(await page.locator("#sheetSources").innerText(), /アリアンストラテジー/);
    await page.locator("#url").fill("https://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/");
    await page.locator("#gen").click();
    await page.waitForFunction(() => !document.querySelector("#gen").disabled);
    assert.match(await page.locator("#warn").innerText(), /個別/);
    assert.equal(requests.length, 0);

    await page.locator("#url").fill(raw.sheetURL);
    await page.locator("#gen").click();
    await page.waitForFunction(() => !document.querySelector("#gen").disabled);
    assert.deepEqual(requests, [raw.sheetURL + "&mode=json"]);
    assert.match(await page.locator("#palette").inputValue(), /《試験用パッシブ》2/);
    await page.locator("#copyBottom").click();
    const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).data;
    assert.equal(copied.name, raw.characterName);
    assert.equal(copied.externalUrl, raw.sheetURL);
    assert.match(copied.commands, /《試験用回復》1/);
    const edited = (await page.locator("#palette").inputValue()) + "\n手編集した宣言";
    await page.locator("#palette").fill(edited);
    await page.locator("#saveSession").click();
    await page.reload();
    await page.locator("#resumeSession").click();
    assert.equal(await page.locator("#palette").inputValue(), edited);
    assert.equal(await page.locator("#url").inputValue(), raw.sheetURL);
    assert.equal(requests.length, 1, "resume must not refetch or regenerate the character");

    source = { ...raw, hpTotal: "60", skill1Lv: "3" };
    await page.locator("#updateSession").click();
    await page.locator("#applySessionUpdate").waitFor();
    assert.equal(await page.locator("#sessionUpdatePreview select").count(), 0);
    await page.locator("#applySessionUpdate").click();
    assert.deepEqual(requests, [raw.sheetURL + "&mode=json", raw.sheetURL + "&mode=json"]);
    assert.match(await page.locator("#statusEdit").inputValue(), /^HP\t60\t60$/m);
    assert.match(await page.locator("#palette").inputValue(), /《試験用パッシブ》3/);
    assert.ok((await page.locator("#palette").inputValue()).endsWith("手編集した宣言"));
    assert.deepEqual(errors, []);
    console.log("PASS Strategy URL import, clipboard, save/resume, and source update");
    await context.close();
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
