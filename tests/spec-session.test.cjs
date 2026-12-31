const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const out = require("./compile.cjs")();
const { fileFor, fingerprint, parseSaveFile, serializeSaveFile } = require(
  path.join(out, "session/model.js"),
);
const { characterJson, generateSessionBase, planSessionUpdate } = require(
  path.join(out, "session/generation.js"),
);
const { mountCalculationEditor } = require(path.join(out, "calculation/ui.js"));

function session() {
  const raw = { ...require("./calculation-fixture.cjs"), id: "SpecTest" };
  const url = "https://example.test/ar2e/?id=SpecTest";
  const { key, fields, calculation } = generateSessionBase(raw, url, true);
  return {
    key,
    url,
    raw,
    name: raw.characterName,
    useFormula: true,
    savedAt: new Date().toISOString(),
    calculation,
    base: fields,
    working: { ...fields },
  };
}

test("legacy saves open without summary data and are clean until a preference changes", () => {
  const saved = session();
  const current = parseSaveFile(serializeSaveFile(fileFor(saved))).current;
  assert.deepEqual(current, saved);
  assert.equal(fingerprint(current), fingerprint({ ...current, spec: {} }));
  const changed = { ...current, spec: { rp: "初対面にも話しかけたい", damage: "1" } };
  assert.notEqual(fingerprint(current), fingerprint(changed));
  assert.equal(
    fingerprint(changed),
    fingerprint({ ...current, spec: { damage: "1", rp: changed.spec.rp } }),
  );
  assert.notEqual(
    fingerprint(changed),
    fingerprint({ ...current, spec: { ...changed.spec, rp: "" } }),
  );
});

test("summary choices and private notes survive updates and stay out of token JSON", () => {
  const original = session();
  original.spec = { rp: "わたしだけのメモ\n2行目", primary: "ヒール", comment: "" };
  const updated = planSessionUpdate(original, { ...original.raw, level: "7" }).next;
  assert.deepEqual(updated.spec, original.spec);
  updated.spec = { ...updated.spec, primary: "バッシュ" };
  const file = parseSaveFile(serializeSaveFile(fileFor(updated, original)));
  assert.deepEqual(file.current.spec, updated.spec);
  assert.equal(file.previous.spec.primary, "ヒール");
  assert.doesNotMatch(characterJson(file.current.working), /わたしだけのメモ/);
});

test("invalid summary data in either snapshot is rejected", () => {
  const valid = session();
  for (const spec of [null, [], 1, "text", { rp: false }, { nested: { x: "abc" } }]) {
    const bad = { ...valid, spec };
    assert.throws(() => parseSaveFile(JSON.stringify(fileFor(bad))));
    assert.throws(() => parseSaveFile(JSON.stringify(fileFor(valid, bad))));
  }
});

test("the summary sees protected rolls during typing and after reopening an edited palette", (t) => {
  const original = global.document;
  t.after(() => {
    global.document = original;
  });
  global.document = { createElement: () => ({}) };
  const host = { append() {}, replaceChildren() {} };
  const palette = new EventTarget();
  const lines = ["2D+4 回避判定", "3D+7 エネミー識別判定"];
  const text = lines.join("\n");
  const ranges = lines.map((expected, i) => {
    const start = text.indexOf(expected);
    return { id: "test-" + i, start, end: start + expected.length, expected, edited: false };
  });
  const prepared = {
    text,
    ranges,
    targets: ranges.map(({ id }) => ({ id, kind: "check" })),
    modifiers: [],
    reviews: [],
  };
  palette.value = text;
  const editor = mountCalculationEditor(host, prepared, palette, {});
  assert.equal(editor.getEditedIds().size, 0);
  palette.value = text.replace("3D+7", "3D+9");
  palette.dispatchEvent(new Event("input"));
  assert.deepEqual([...editor.getEditedIds()], ["test-1"]);
  editor();
  const restored = mountCalculationEditor(host, prepared, palette, {});
  assert.deepEqual([...restored.getEditedIds()], ["test-1"]);
  restored();
});
