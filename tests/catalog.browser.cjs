const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const address = "http://127.0.0.1:4192/ytsheet2-ccfolia-tool/";
const sample = {
  id: "abc",
  characterName: "画面確認",
  level: 6,
  hpTotal: 60,
  mpTotal: 50,
  fateTotal: 5,
  skillsNum: 3,
  skill1Name: "テスト特技",
  skill1Type: "テスト職",
  skill1Lv: 3,
  skill2Name: "パリペイティア",
  skill2Lv: 1,
  skill3Name: "プリペアード",
  skill3Lv: 1,
  items: "|テスト薬|2|||@[2]|",
  geis1Name: "テスト誓約",
  armamentHeadName: "テスト兜",
};
const skill = {
  id: "test-skilled",
  source: "テスト職",
  name: "テスト特技",
  timing: "メジャーアクション",
  category: "―",
  roll: "自動成功",
  target: "自身",
  range: "―",
  cost: 5,
  slMax: 5,
  reqd: "ラウンド1回、シーンSL回",
  effect: "テスト用。",
};
const file = (name, data) => ({
  name: name + ".json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(data)),
});
const files = [
  file("s", {
    skills: [
      skill,
      { ...skill, id: "another", source: "未使用の職", effect: "持ち出さないテスト" },
    ],
  }),
  file("i", {
    items: [{ id: "i", type: "道具", name: "テスト薬", effect: "特定の状況で使用。消耗品。" }],
  }),
  file("e", {
    equipment: [
      {
        id: "e",
        name: "テスト兜",
        type: "防具",
        weight: 2,
        slots: ["Head"],
        atk: 0,
        effectMemo: "フリーアクション。テストに使用。1シーンに1回使用可能。",
        link: { tag: "", threshold: 0, effect: "" },
      },
    ],
  }),
  file("g", {
    geises: [
      {
        id: "g",
        name: "テスト誓約",
        benefit: "テストの恩恵。",
        restriction: "テストの束縛。",
        grants: [],
      },
    ],
  }),
];
(async () => {
  const server = spawn(
    process.execPath,
    [
      require.resolve("vite/package.json").replace(/package\.json$/, "bin/vite.js"),
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      "4192",
      "--strictPort",
    ],
    { stdio: "ignore" },
  );
  let b;
  try {
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(address)).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: 390, height: 824 } });
    p.setDefaultTimeout(10000);
    const errors = [],
      outside = [];
    p.on("pageerror", (error) => errors.push(error.message));
    p.on("request", (req) => {
      if (new URL(req.url()).origin !== new URL(address).origin) outside.push(req.url());
    });
    p.on("dialog", (d) => d.accept());
    await p.goto(address);
    await p.click("#catalogTitle");
    await p.waitForFunction(() => !document.querySelector("#loadCatalog").disabled);
    await p.setInputFiles("#catalogFiles", files);
    await p.waitForFunction(() =>
      document.querySelector("#catalogFileMessage").textContent.includes("保存しました"),
    );
    await p.reload();
    await p.waitForFunction(() =>
      document.querySelector("#catalogTitle").textContent.includes("5 件"),
    );
    await p.click("#catalogTitle");
    await p.setInputFiles("#catalogFiles", file("invalid", { skills: [{}] }));
    await p.waitForFunction(() =>
      document.querySelector("#catalogFileMessage").textContent.includes("失敗"),
    );
    assert.ok((await p.textContent("#catalogTitle")).includes("5 件"));
    await p.fill("#url", "https://yutorize.work/ytsheet/ar2e/?id=abc");
    const enter = async (raw) => {
      await p.locator("#json").evaluate((e, s) => (e.value = s), JSON.stringify(raw));
      await p.click("#gen");
    };
    await enter(sample);
    const data = JSON.parse(await p.inputValue("#outjson")).data;
    assert.ok(
      data.commands.includes(":テスト特技=max") &&
        data.commands.includes("ラウンド1回、シーンSL回"),
    );
    assert.ok(
      data.commands.includes(":テスト薬-1") && data.commands.includes(":テスト兜_シーン=max"),
    );
    assert.ok(
      data.commands.includes("テストの束縛") && !data.commands.includes("持ち出さないテスト"),
    );
    assert.equal(data.status.find((x) => x.label === "パリペイティア").max, "2");
    assert(!data.status.some((x) => x.label === "プリペアード" || x.label.includes("ラウンド")));
    await enter({ ...sample, skill1Type: "" });
    await p.click("#catalogSummary summary");
    await p.getByRole("combobox", { name: "テスト特技の候補" }).selectOption({ index: 1 });
    await p.click("#gen");
    assert((await p.inputValue("#palette")).includes(":テスト特技=max"));
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const before = await p.inputValue("#palette");
    await p.click("#saveSession");
    assert.deepEqual(outside, []);
    await p.route("https://yutorize.work/**", (route) => route.fulfill({ json: sample }));
    await p.click("#updateSession");
    await p.waitForSelector("#applySessionUpdate");
    await p.click("#resetCatalog");
    await p.waitForFunction(() =>
      document.querySelector("#catalogFileMessage").textContent.includes("初期状態"),
    );
    await p.click("#applySessionUpdate");
    assert.match(await p.textContent("#sessionNotice"), /確認中に辞書/);
    assert.equal(await p.inputValue("#palette"), before);
    await p.reload();
    await p.waitForFunction(() => !document.querySelector("#loadCatalog").disabled);
    assert((await p.textContent("#catalogTitle")).includes("読み込む"));
    assert.deepEqual(errors, []);
    assert.deepEqual(outside, ["https://yutorize.work/ytsheet/ar2e/?id=abc&mode=json"]);
    console.log(
      "PASS catalog import/reload, bad-file rollback, scoped counters, ambiguity, no external requests, reset",
    );
  } finally {
    await b?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
