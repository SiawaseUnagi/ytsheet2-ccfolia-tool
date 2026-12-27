const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const load = (name) => require(path.join(out, name + ".js"));
const { toJsonUrl, fetchYtsheetJson } = load("ytsheet/fetchYtsheet");
const { parseYtsheet } = load("ytsheet/parseYtsheet");
const { SheetGenerator, validateSheet } = load("output/generator");
const { planSessionUpdate } = load("session/generation");
const { GENERATOR_VERSION } = load("session/baseline");
const { fileFor, parseSaveFile, serializeSaveFile, sheetKey } = load("session/model");
const { characterJson } = load("ccfolia/serialization");
const raw = require("./strategy-fixture.cjs");
const url = raw.sheetURL;

test("both supported sites use their own JSON export endpoint", () => {
  for (const source of [
    url,
    "https://yutorize.work/ytsheet/ar2e/?id=normal-test",
    "https://www.yutorize.work/ytsheet/ar2e/?id=normal-test",
  ]) {
    const json = new URL(toJsonUrl(source + "&mode=palette#section"));
    assert.equal(json.origin, new URL(source).origin);
    assert.equal(json.pathname, new URL(source).pathname);
    assert.equal(json.searchParams.get("id"), new URL(source).searchParams.get("id"));
    assert.equal(json.searchParams.get("mode"), "json");
    assert.equal(json.hash, "");
  }
  assert.equal(
    new URL(toJsonUrl(url + "&callback=oldCallback")).searchParams.has("callback"),
    false,
  );
});

test("only supported sources and individual character URLs are fetched", () => {
  for (const source of [
    "https://example.com/ytsheet2/ar2e/?id=test",
    "https://ar2ekapibarara.sakura.ne.jp.example.com/ytsheet2/ar2e/?id=test",
    "https://ar2ekapibarara.sakura.ne.jp/another-site/?id=test",
    "https://name:password@ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/?id=test",
    "ftp://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/?id=test",
    "not a URL",
  ])
    assert.throws(() => toJsonUrl(source));
  assert.throws(() => toJsonUrl("https://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/"), /個別/);
  assert.throws(() => toJsonUrl("https://yutorize.work/ytsheet/ar2e/?id="), /個別/);
});

test("Strategy URL fetch returns JSON and reports server failure", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (source) => {
    calls.push(source);
    return new Response(JSON.stringify(raw), { headers: { "content-type": "application/json" } });
  });
  assert.deepEqual(await fetchYtsheetJson(url), raw);
  assert.deepEqual(calls, [url + "&mode=json"]);
  await assert.rejects(fetchYtsheetJson("https://example.com/?id=test"));
  assert.equal(calls.length, 1, "unsupported sources must not reach fetch");
  t.mock.method(globalThis, "fetch", async () => new Response("unavailable", { status: 503 }));
  await assert.rejects(fetchYtsheetJson(url), /503/);
});

test("plural skillsNum parses flat skill fields without losing existing forms", () => {
  validateSheet(raw);
  const sheet = parseYtsheet(raw, url);
  assert.equal(sheet.skills.length, 3);
  assert.deepEqual(sheet.skills[0], {
    name: "試験用パッシブ",
    strategy: true,
    level: 2,
    timing: "パッシブ",
    judge: "―",
    target: "自身",
    range: "―",
    cost: "",
    usage: "―",
    effect: "武器攻撃のダメージに+[SL×2]する。",
  });
  const singular = { ...raw, skillNum: raw.skillsNum };
  delete singular.skillsNum;
  validateSheet(singular);
  assert.deepEqual(parseYtsheet(singular, url).skills, sheet.skills);
  const array = { ...raw, skill: sheet.skills.map(({ level, ...s }) => ({ ...s, lv: level })) };
  delete array.skillsNum;
  validateSheet(array);
  assert.deepEqual(parseYtsheet(array, url).skills, sheet.skills);
});

test("plural skill count has the same limits as existing count input", () => {
  for (const count of [-1, 1.5, "3D", "", null, 3001]) {
    assert.throws(() => validateSheet({ ...raw, skillsNum: count }), /skillsNum/);
  }
  assert.doesNotThrow(() => validateSheet({ ...raw, skillsNum: "0" }));
  const missing = { ...raw };
  delete missing.skillsNum;
  assert.throws(() => validateSheet(missing), /スキル一覧/);
});

for (const useFormula of [true, false]) {
  test(`Strategy output includes skills, equipment, resources and source link (${useFormula})`, () => {
    const generator = new SheetGenerator(raw, url);
    const result = generator.newOutput(useFormula);
    const data = JSON.parse(characterJson(result.fields)).data;
    assert.equal(data.name, raw.characterName);
    assert.equal(data.externalUrl, url);
    assert.equal(data.initiative, 8.1);
    for (const [label, value, max] of [
      ["HP", 55, 55],
      ["MP", 42, 42],
      ["フェイト", 5, 5],
      ["試験用攻撃", 2, 2],
      ["独自値", 2, 0],
    ]) {
      assert.deepEqual(
        data.status.find((s) => s.label === label),
        { label, value: String(value), max: String(max) },
      );
    }
    assert.equal(generator.sheet.weapons[0].weaponAtk, 10);
    assert.match(data.commands, /《試験用パッシブ》2/);
    assert.match(data.commands, /《試験用攻撃》2/);
    assert.match(data.commands, /《試験用回復》1/);
    assert.match(data.commands, /:試験用攻撃-1/);
    assert.match(data.commands, /:HP=max\n:MP=max\n:フェイト=max/);
    assert.match(data.commands, /試験用装備/);
    assert.match(data.commands, /:試験用ポーション-1/);
  });
}

test("Strategy saves resume unchanged and update from the same source", () => {
  const initial = new SheetGenerator(raw, url).newOutput(true);
  const snapshot = {
    key: initial.key,
    name: raw.characterName,
    url,
    savedAt: "2026-12-03T00:00:00.000Z",
    generatorVersion: GENERATOR_VERSION,
    useFormula: true,
    raw: structuredClone(raw),
    calculation: initial.calculation,
    base: initial.fields,
    working: { ...initial.fields, palette: initial.fields.palette + "\n手編集した宣言" },
  };
  const reopened = parseSaveFile(serializeSaveFile(fileFor(snapshot))).current;
  assert.deepEqual(reopened, snapshot);
  const updated = planSessionUpdate(reopened, { ...raw, hpTotal: "60", skill1Lv: "3" });
  assert.equal(updated.conflicts.length, 0);
  assert.match(updated.next.working.statusEdit, /^HP\t60\t60$/m);
  assert.match(updated.next.working.palette, /《試験用パッシブ》3/);
  assert.ok(updated.next.working.palette.endsWith("手編集した宣言"));
  assert.equal(updated.next.url, url);
  assert.notEqual(sheetKey(url), sheetKey("https://yutorize.work/ytsheet/ar2e/?id=strategy-test"));
});
