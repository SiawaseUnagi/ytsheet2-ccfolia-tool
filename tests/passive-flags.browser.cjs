const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1', '--port', '4189'], { stdio: 'ignore' });
const url = 'http://127.0.0.1:4189/ytsheet2-ccfolia-tool/';
const skill = (name, effect) => ({ name, effect, timing: 'パッシブ', lv: 1, judge: '自動成功', cost: '0', usage: '―', target: '自身', range: '―' });
const raw = {
  id: 'passive-cleanup', sheetURL: 'https://yutorize.work/ytsheet/ar2e/?id=passive-cleanup', characterName: 'パッシブ切替テスト',
  level: '3', hpTotal: '40', mpTotal: '50', fateTotal: '5', battleTotalAtk: '10', battleDiceAtk: '2',
  unitStatusNum: '1', unitStatus1Label: '独自と同名', unitStatus1Value: '0',
  skill: [skill('威力パッシブ', '攻撃のダメージに+[SL*3]する。'), skill('環境パッシブ', '影響がある場所にいる間、あらゆる判定に+1Dする。'), skill('独自と同名', '攻撃のダメージに+2する。')],
};
const count = (text, token) => text.split(token).length - 1;
(async () => {
  let browser;
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise(resolve => setTimeout(resolve, 250)); }
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    await page.route('https://yutorize.work/**', route => route.fulfill({ json: raw }));
    const palette = () => page.locator('#palette').inputValue();
    const statuses = () => page.locator('#statusEdit').inputValue();
    const reveal = async locator => locator.evaluate(node => { for (let parent = node; parent; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true; });
    const rename = async (scope, source, name, prefix = '') => {
      const input = scope.getByRole('textbox', { name: `${prefix}${source}の補正用変数名`, exact: true, includeHidden: true });
      await reveal(input);
      await input.fill(name);
      await input.locator('..').locator('..').getByRole('button', { name: '名前を適用', exact: true }).click();
    };
    const expectAbsent = async name => {
      assert.ok(!(await palette()).includes(`{${name}}`));
      assert.ok(!(await palette()).split('\n').some(line => line.trim() === `:${name}=1` || line.trim() === `:${name}=0`));
      assert.ok(!(await statuses()).split('\n').some(line => line.split(/\s|,/)[0] === name));
    };
    await page.goto(url);
    await page.locator('#url').fill(raw.sheetURL);
    await page.locator('#gen').click();
    await page.waitForFunction(() => !document.querySelector('#gen').disabled);
    assert.ok(!(await page.locator('#warn').innerText()).includes('失敗'));
    await expectAbsent('環境パッシブ');
    const card = page.locator('[data-target-id="weapon-damage"]');
    await reveal(card);
    const mode = card.getByRole('combobox', { name: '威力パッシブの加算方法', exact: true });
    await mode.selectOption('toggle');
    await rename(card, '威力パッシブ', 'WB');
    assert.equal(count(await palette(), ':WB=1'), 1);
    await page.locator('#palette').fill((await palette()) + '\n手編集の説明');
    await page.locator('#statusEdit').fill((await statuses()).replace('WB\t0\t0', 'WB\t1\t0') + '\n独立,7,0');
    await mode.selectOption('constant');
    await expectAbsent('WB');
    assert.ok((await palette()).endsWith('手編集の説明'));
    assert.ok((await statuses()).endsWith('独立,7,0'));
    // Repeated mode changes keep tracking the same generated formula and alias.
    await mode.selectOption('toggle');
    assert.equal(count(await palette(), ':WB=1'), 1);
    assert.ok((await palette()).includes('{WB}'));
    const toggleBox = card.getByRole('checkbox', { name: /：威力パッシブ$/ });
    await toggleBox.uncheck();
    await expectAbsent('WB');
    await toggleBox.check();
    assert.equal(count(await palette(), ':WB=1'), 1);
    assert.match(await statuses(), /WB\t0\t0/);
    await mode.selectOption('constant');
    await expectAbsent('WB');

    // All-check mode is shared by many cards. The final card must complete cleanup.
    const bulk = page.locator('[data-bulk-modifier]').filter({ has: page.getByRole('combobox', { name: '全判定：環境パッシブの加算方法', exact: true, includeHidden: true }) });
    await reveal(bulk);
    await bulk.locator('input[type="checkbox"]').check();
    await rename(bulk, '環境パッシブ', 'ENV', '全判定：');
    const oneMode = page.locator('[data-target-id]').getByRole('combobox', { name: '環境パッシブの加算方法', exact: true, includeHidden: true }).first();
    await reveal(oneMode);
    await oneMode.selectOption('constant');
    assert.match(await statuses(), /ENV\t0\t0/);
    assert.ok((await palette()).includes('{ENV}'));
    await bulk.getByRole('combobox', { name: '全判定：環境パッシブの加算方法', exact: true }).selectOption('constant');
    await expectAbsent('ENV');
    assert.ok(!(await statuses()).includes('環境パッシブ\t'));

    // Never reuse or rename an imported custom status as a correction flag.
    const customMode = card.getByRole('combobox', { name: '独自と同名の加算方法', exact: true });
    await customMode.selectOption('toggle');
    assert.match(await statuses(), /独自と同名_補正\t0\t0/);
    await rename(card, '独自と同名', 'CUSTOM');
    await customMode.selectOption('constant');
    await expectAbsent('CUSTOM');
    assert.match(await statuses(), /独自と同名\t0\t0/);

    await page.locator('#saveSession').click();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(key => key.startsWith('ytsheet2-ccfolia:session:')))));
    for (const name of ['WB', 'ENV']) {
      const flag = saved.current.calculation.flags.find(row => row.name === name);
      assert.equal(flag.retired, true);
      assert.equal(flag.actual, undefined);
      assert.ok(!saved.current.base.statusEdit.includes(name + '\t'));
      assert.ok(!saved.current.base.palette.includes(':' + name + '='));
    }
    const finalPalette = await palette(), finalStatuses = await statuses();
    await page.reload();
    await page.locator('#resumeSession').click();
    assert.equal(await palette(), finalPalette);
    assert.equal(await statuses(), finalStatuses);
    raw.hpTotal = '45'; raw.level = '4';
    raw.unitStatusNum = '2'; raw.unitStatus2Label = 'ENV'; raw.unitStatus2Value = '0';
    await page.locator('#updateSession').click();
    await page.locator('#applySessionUpdate').waitFor();
    await page.locator('#applySessionUpdate').click();
    await page.waitForFunction(() => document.querySelector('#sessionNotice').textContent.includes('更新を反映して保存'));
    await expectAbsent('WB');
    assert.match(await statuses(), /ENV\t0\t0/);
    assert.ok(!(await palette()).includes(':ENV='));
    assert.match(await statuses(), /HP\t45\t45/);
    assert.ok((await palette()).endsWith('手編集の説明'));
    await expectAbsent('CUSTOM');
    assert.match(await statuses(), /独自と同名\t0\t0/);

    // The remembered alias became a source-owned boolean while it was unused.
    // Reactivation must allocate its own row without consuming that new resource.
    await reveal(bulk);
    const bulkMode = bulk.getByRole('combobox', { name: '全判定：環境パッシブの加算方法', exact: true });
    await bulkMode.selectOption('toggle');
    assert.match(await statuses(), /ENV\t0\t0/);
    assert.match(await statuses(), /ENV_補正\t0\t0/);
    assert.ok((await palette()).includes('{ENV_補正}'));
    assert.ok(!(await palette()).includes('{ENV}'));
    await bulkMode.selectOption('constant');
    await expectAbsent('ENV_補正');
    assert.match(await statuses(), /ENV\t0\t0/);

    // A hand-edited formula that still uses WB keeps its supporting controls/status.
    await reveal(card);
    await mode.selectOption('toggle');
    const beforeEdit = await palette();
    const edited = beforeEdit.replace('{WB}', '{WB}*11');
    assert.notEqual(edited, beforeEdit);
    await page.locator('#palette').fill(edited);
    await mode.selectOption('constant');
    assert.equal(await palette(), edited);
    assert.match(await statuses(), /WB\t0\t0/);
    assert.ok((await card.innerText()).includes('フラグは残しています'));
    await page.locator('#copyBottom').click();
    const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    assert.equal(copied.data.commands, edited);
    assert.ok(copied.data.status.some(row => row.label === 'WB'));
    assert.deepEqual(errors, []);
    console.log('PASS: passive flag removal, aliases, shared/bulk modes, imported custom status, hand-edited references, saved baseline, reload and update');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
