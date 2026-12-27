const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const out = require('./compile.cjs')();
const load = name => require(path.join(out, name + '.js'));
const { TrackedPalette } = load('calculation/palette');
const { removeFlagCommands } = load('calculation/flagCommands');
const { canRemoveFlag, removeUnusedFlagStatus } = load('calculation/flagCleanup');
const { targetKey, modifierKey, emptyCalculationState } = load('calculation/sessionState');
const { generateSessionBase, planSessionUpdate } = load('session/generation');
const { advanceCalculationBaseline } = load('session/baseline');
const { fileFor, parseSaveFile } = load('session/model');
const modifier = { source: '試験', level: 1, flag: '試験' };
const selection = [{ modifier, flag: 'F' }];

test('removing source switches keeps counters, notes, reset commands and formula tracking', () => {
  const formula = '2D+4>=? 判定';
  const text = `《試験》1 /パッシブ/自身/ 効果。\n:F=1\n:F=0\n:試験-1\n独自の説明\n${formula}\n\n### ■シーン終了時リセット\n:F=0\n:試験=1`;
  const start = text.indexOf(formula);
  const tracker = new TrackedPalette(text, [{ id: 'roll', start, end: start + formula.length, expected: formula, edited: false }]);
  removeFlagCommands(tracker, selection);
  assert.ok(tracker.text.startsWith('《試験》1 /パッシブ/自身/ 効果。\n:試験-1\n独自の説明\n'));
  assert.ok(tracker.text.endsWith('### ■シーン終了時リセット\n:F=0\n:試験=1'));
  assert.equal(tracker.replace('roll', '3D+4>=? 判定'), true);
});

test('supplemental section cleanup leaves other switches and manual notes untouched', () => {
  const tracker = new TrackedPalette('### ■補正フラグ\n:F=1\n:F=0\n:G=1\n:G=0\nメモ\n\n### ■判定\n2D>=? 判定', []);
  removeFlagCommands(tracker, selection);
  assert.equal(tracker.text, '### ■補正フラグ\n:G=1\n:G=0\nメモ\n\n### ■判定\n2D>=? 判定');
});

test('status deletion preserves unrelated formatting and protects manual uses and numeric rows', () => {
  const status = 'HP 12 40\nF\t1\t0\n\n独自,7,0';
  assert.equal(removeUnusedFlagStatus(status, '能力=4', '', 'F', () => false), 'HP 12 40\n\n独自,7,0');
  for (const palette of ['2D+{F}', ':F=1 手動', '//F=1', ':F-1'])
    assert.equal(removeUnusedFlagStatus(status, '', palette, 'F', () => false), undefined);
  assert.equal(removeUnusedFlagStatus(status, '別\t{F}+1', '', 'F', () => false), undefined);
  assert.equal(removeUnusedFlagStatus(status, 'F\t2', '', 'F', () => false), undefined);
  assert.equal(removeUnusedFlagStatus(status.replace('F\t1\t0', 'F\t2\t0'), '', '', 'F', () => false), undefined);
  assert.equal(removeUnusedFlagStatus(status + '\nF\t0\t0', '', '', 'F', () => false), undefined);
  assert.equal(removeUnusedFlagStatus(status, '', '', 'F', name => name === 'F'), undefined);
});

const url = 'https://yutorize.work/ytsheet/ar2e/?id=cleanup';
const raw = {
  id: 'cleanup', sheetURL: url, characterName: '旗の整理', level: '3', hpTotal: '40', mpTotal: '50', fateTotal: '5',
  skill: [{ name: '環境パッシブ', lv: 1, timing: 'パッシブ', judge: '自動成功', cost: '0', usage: '―', target: '自身', range: '―', effect: '影響がある場所にいる間、あらゆる判定に+1Dする。' }],
};
function selectedState(source = raw) {
  const initial = generateSessionBase(source, url, true), prepared = initial.prepared;
  const modifier = prepared.modifiers.find(row => row.source === '環境パッシブ');
  const state = emptyCalculationState();
  state.flags.push({ key: modifier.flag, name: 'ENV', actual: 'ENV' });
  for (const target of prepared.targets.filter(row => row.kind === 'check'))
    state.choices.push({ target: targetKey(target), modifier: modifierKey(modifier, prepared.modifiers), checked: true, toggle: true });
  return state;
}
function retiredState(state) {
  return { ...state, flags: state.flags.map(({ actual, ...flag }) => ({ ...flag, retired: true })), choices: state.choices.map(choice => ({ ...choice, toggle: false })) };
}

test('retiring a source-generated passive removes both native and aliased flag output', () => {
  const state = selectedState();
  const before = generateSessionBase(raw, url, true, state);
  assert.match(before.fields.statusEdit, /ENV\t0\t0/);
  assert.match(before.fields.palette, /:ENV=1\n:ENV=0/);
  const after = generateSessionBase(raw, url, true, retiredState(state));
  assert.doesNotMatch(after.fields.statusEdit, /(?:ENV|環境パッシブ)\t/);
  assert.doesNotMatch(after.fields.palette, /:(?:ENV|環境パッシブ)=|\{ENV\}/);
  assert.ok(after.fields.palette.includes('《環境パッシブ》1'));
  assert.ok(after.prepared.ranges.every(range => !range.edited && after.prepared.text.slice(range.start, range.end) === range.expected));
  assert.ok(!after.reset.has('ENV'));
});

test('retired output and its real baseline survive v1 save/resume/update without resurrection', () => {
  const state = selectedState(), before = generateSessionBase(raw, url, true, state);
  const retired = retiredState(state), after = generateSessionBase(raw, url, true, retired);
  const base = advanceCalculationBaseline(before.fields, before.fields, after.fields);
  assert.deepEqual(base, after.fields);
  const snapshot = {
    key: before.key, name: raw.characterName, url, raw, useFormula: true, savedAt: '2026-12-03T00:00:00Z',
    generatorVersion: 'test', calculation: retired, base,
    working: { ...after.fields, palette: after.fields.palette + '\n手編集の説明', statusEdit: after.fields.statusEdit + '\n独自 7 0' },
  };
  const reopened = parseSaveFile(JSON.stringify(fileFor(snapshot))).current;
  assert.deepEqual(reopened, snapshot);
  const plan = planSessionUpdate(reopened, { ...raw, level: '4', hpTotal: '45' });
  assert.deepEqual(plan.conflicts, []);
  assert.doesNotMatch(plan.next.working.statusEdit, /(?:ENV|環境パッシブ)\t/);
  assert.doesNotMatch(plan.next.working.palette, /:(?:ENV|環境パッシブ)=/);
  assert.ok(plan.next.working.palette.endsWith('手編集の説明'));
  assert.ok(plan.next.working.statusEdit.includes('独自 7 0'));
});

test('an active selected toggle wins over a stale retired marker', () => {
  const state = selectedState(); state.flags[0].retired = true;
  const generated = generateSessionBase(raw, url, true, state);
  assert.match(generated.fields.statusEdit, /ENV\t0\t0/);
  assert.match(generated.fields.palette, /:ENV=1\n:ENV=0/);
});

test('an inactive retired binding does not claim or remove a source-defined custom status', () => {
  const custom = { ...raw, unitStatusNum: '1', unitStatus1Label: '環境パッシブ', unitStatus1Value: '0' };
  const state = selectedState(custom), generated = generateSessionBase(custom, url, true, retiredState(state));
  assert.match(generated.fields.statusEdit, /環境パッシブ\t0\t0/);
  assert.doesNotMatch(generated.fields.palette, /:環境パッシブ=/);
  assert.doesNotMatch(generated.fields.statusEdit, /ENV\t/);
  assert.equal(canRemoveFlag('ENV', [{ label: 'ENV', value: '0', max: '0' }], [], '', name => name === 'ENV'), false);
});

test('a retired alias does not block an update that introduces a new same-name resource', () => {
  const state = retiredState(selectedState());
  const updated = { ...raw, unitStatusNum: '1', unitStatus1Label: 'ENV', unitStatus1Value: '7' };
  const generated = generateSessionBase(updated, url, true, state);
  assert.match(generated.fields.statusEdit, /ENV\t7\t0/);
  assert.doesNotMatch(generated.fields.statusEdit, /環境パッシブ\t/);
  assert.doesNotMatch(generated.fields.palette, /:(?:ENV|環境パッシブ)=/);
  assert.ok(!generated.reset.has('ENV'));
});

test('nonboolean retirement markers are rejected by the v1 parser', () => {
  const state = retiredState(selectedState()), generated = generateSessionBase(raw, url, true, state);
  const snapshot = { key: generated.key, name: raw.characterName, url, raw, useFormula: true, savedAt: '2026-12-03T00:00:00Z', calculation: state, base: generated.fields, working: generated.fields };
  const file = fileFor(snapshot); file.current.calculation.flags[0].retired = 'yes';
  assert.throws(() => parseSaveFile(JSON.stringify(file)));
});

test('unused legacy aliases and duration phrases cannot create controls on their own', () => {
  const initial = generateSessionBase(raw, url, true);
  const old = selectedState();
  old.choices = [];
  const stale = generateSessionBase(raw, url, true, old);
  assert.deepEqual(stale.fields, initial.fields);
  assert.doesNotMatch(stale.fields.statusEdit, /(?:ENV|環境パッシブ)\t/);
  assert.doesNotMatch(stale.fields.palette, /:(?:ENV|環境パッシブ)=/);
  assert.ok(!stale.reset.has('ENV'));
  const plain = generateSessionBase({...raw, skill:[{ ...raw.skill[0], timing:'メジャー', effect:'飛行状態になる。シーン終了まで持続する。' }]}, url, true);
  assert.doesNotMatch(plain.fields.statusEdit, /環境パッシブ\t/);
  assert.doesNotMatch(plain.fields.palette, /:環境パッシブ=/);
});

test('updating a protected roll does not recreate the unapplied candidate flag', () => {
  const state = selectedState(), generated = generateSessionBase(raw, url, true, state);
  const plain = generateSessionBase(raw, url, true);
  const snapshot = {
    key: generated.key, name: raw.characterName, url, raw, useFormula: true, savedAt: '2026-12-03T00:00:00Z',
    generatorVersion: 'test', calculation: state, base: generated.fields,
    working: { ...plain.fields, palette: plain.fields.palette + '\n2D+555 手編集' },
  };
  const plan = planSessionUpdate(snapshot, { ...raw, level: '4', hpTotal: '45' });
  assert.doesNotMatch(plan.next.working.statusEdit, /(?:ENV|環境パッシブ)\t/);
  assert.doesNotMatch(plan.next.working.palette, /:(?:ENV|環境パッシブ)=/);
  assert.ok(plan.next.working.palette.endsWith('2D+555 手編集'));
});

test('updating a legacy alias needed by a manual formula preserves its source status', () => {
  const state = selectedState(), generated = generateSessionBase(raw, url, true, state);
  state.choices = [];
  const plain = generateSessionBase(raw, url, true);
  const before = { ...plain.fields, statusEdit: generated.fields.statusEdit };
  const snapshot = {
    key: generated.key, name: raw.characterName, url, raw, useFormula: true, savedAt: '2026-12-03T00:00:00Z',
    generatorVersion: 'test', calculation: state, base: before,
    working: { ...before, palette: before.palette + '\n2D+{ENV} 手編集' },
  };
  const plan = planSessionUpdate(snapshot, { ...raw, level: '4', hpTotal: '45' });
  assert.match(plan.next.working.statusEdit, /ENV\t0\t0/);
  assert.ok(plan.next.working.palette.endsWith('2D+{ENV} 手編集'));
});
