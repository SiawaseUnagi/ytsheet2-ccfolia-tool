const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const url = "http://127.0.0.1:4215/ytsheet2-ccfolia-tool/";
const sheetUrl = (id) => "https://yutorize.work/ytsheet/ar2e/?id=" + id;
const base = {
  level: "6",
  hpTotal: "54",
  mpTotal: "69",
  fateTotal: "5",
  skill: [],
};
const first = {
  ...base,
  id: "portraitA",
  characterName: "画像のあるキャラ",
  image: "png",
  imageUpdate: "101",
};
const iconUrl = "https://storage.ccfolia.com/img/x.png";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

(async () => {
  const server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      "4215",
      "--strictPort",
    ],
    { stdio: "ignore" },
  );
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(url)).ok) break;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(8000);
    const errors = [],
      images = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    let source;
    await page.route("**/*", (route) => {
      const request = route.request();
      const u = new URL(request.url());
      if (u.origin === new URL(url).origin || ["blob:", "data:"].includes(u.protocol))
        return route.continue();
      if (u.hostname !== "yutorize.work") return route.abort();
      const headers = { "access-control-allow-origin": "*" };
      if (u.searchParams.get("mode") === "json") return route.fulfill({ json: source, headers });
      if (u.searchParams.get("mode") !== "image") return route.abort();
      images.push({
        id: u.searchParams.get("id"),
        method: request.method(),
        type: request.resourceType(),
      });
      return route.fulfill({ contentType: "image/png", body: png, headers });
    });
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (s) => {
            window.copied = s;
          },
        },
      }),
    );
    await page.goto(url);
    const output = async () => JSON.parse(await page.inputValue("#outjson")).data;
    const generate = async (raw) => {
      source = raw;
      await page.fill("#url", sheetUrl(raw.id));
      await page.click("#gen");
      await page.waitForFunction((name) => {
        const text = document.querySelector("#outjson").value;
        return text && JSON.parse(text).data.name === name;
      }, raw.characterName);
    };
    const preview = "#portraitPreview";
    const waitForImage = async (id) => {
      await page.locator(preview).waitFor({ state: "visible" });
      await page.waitForFunction(
        ({ selector, id }) => {
          const image = document.querySelector(selector);
          return image?.naturalWidth > 0 && new URL(image.src).searchParams.get("id") === id;
        },
        { selector: preview, id },
      );
    };
    const openDetails = async () => {
      if (!(await page.locator("#portraitDetails").evaluate((el) => el.open)))
        await page.click("#portraitDetails > summary");
    };
    const apply = async () => {
      await openDetails();
      await page.fill(
        "#portraitInput",
        JSON.stringify({
          kind: "character",
          data: {
            name: first.characterName,
            externalUrl: sheetUrl(first.id),
            iconUrl,
            commands: "取り込まない",
            memo: "このメモも取り込まない",
          },
        }),
      );
      await page.click("#portraitApply");
    };

    await generate(first);
    const original = await output();
    assert.ok(!original.iconUrl);
    await waitForImage(first.id);
    assert.ok(images.some((v) => v.id === first.id && v.type === "image"));
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#portraitDownload"),
    ]);
    assert.ok(images.some((v) => v.id === first.id && v.method === "GET" && v.type === "fetch"));
    assert.deepEqual(await readFile(await file.path()), png);

    await openDetails();
    await page.fill(
      "#portraitInput",
      JSON.stringify({
        kind: "character",
        data: { name: first.characterName, externalUrl: sheetUrl("another"), iconUrl },
      }),
    );
    await page.click("#portraitApply");
    assert.match(await page.innerText("#portraitInfo"), /違います/);
    assert.deepEqual(await output(), original);
    await apply();
    const expected = { ...original, iconUrl };
    assert.deepEqual(await output(), expected);
    await page.click("#copy");
    await page.waitForFunction(() => !!window.copied);
    assert.deepEqual(JSON.parse(await page.evaluate(() => window.copied)).data, expected);
    await page.click("#saveSession");
    await page.waitForFunction(() =>
      document.querySelector("#sessionNotice").textContent.includes("保存しました"),
    );
    await page.reload();
    await page.click("#resumeSession");
    await page.waitForFunction(
      (s) => document.querySelector("#outjson").value.includes(s),
      iconUrl,
    );
    assert.deepEqual(await output(), expected);
    await openDetails();
    await page.click("#portraitClear");
    assert.deepEqual(await output(), original);

    await apply();
    assert.equal((await output()).iconUrl, iconUrl);
    await generate({ ...base, id: "portraitB", characterName: "画像のないキャラ" });
    assert.ok(!(await output()).iconUrl);
    assert.equal(await page.isVisible(preview), false);
    assert.ok(!images.some((v) => v.id === "portraitB"));

    const hidden = {
      ...first,
      id: "portraitC",
      characterName: "伏せ画像のキャラ",
      imageSpoiler: "1",
    };
    await generate(hidden);
    await page.locator("#portraitReveal").waitFor({ state: "visible" });
    assert.ok(!images.some((v) => v.id === hidden.id));
    await page.click("#portraitReveal");
    await waitForImage(hidden.id);
    // A fresh output can use the saved image again, without carrying over
    // the rest of an old token or silently reusing a changed sheet image.
    await generate(first);
    assert.deepEqual(await output(), expected);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    source = { ...first, imageUpdate: "102" };
    await page.click("#updateSession");
    const pick = page.getByLabel("コマの立ち絵の更新方法");
    await pick.selectOption("incoming");
    await page.click("#applySessionUpdate");
    await page.waitForFunction(
      () => !JSON.parse(document.querySelector("#outjson").value).data.iconUrl,
    );
    assert.deepEqual(await output(), original);
    assert.deepEqual(errors, []);
    console.log(
      "Portrait preview, download, icon-only import, save/resume, clear, isolation and spoilers passed.",
    );
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
