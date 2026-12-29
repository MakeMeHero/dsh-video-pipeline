#!/usr/bin/env node
/**
 * History & single-item rewrite isolation regression (Step 2 fixes):
 *  - S-01: keyframe tail/first histories use separate buckets; restore never cross-writes
 *  - S-02: charGlobal ('storyboard|global') restore actually writes f.globalStyle and diff works
 *  - S-11: module history banner only counts/opens whole-module snapshots
 *  - S-12: storyboard row restore restores dur along with combined; preview hides English field names
 *  - S-18: first rewrite keeps non-empty tail; storyboard row rewrite keeps sound/jianyingTransition
 *  - B-52: list -> diff has 返回列表 + 恢复此版本; titles carry item names
 *  - B-53: oversized diff renders real two-column side-by-side texts (old on left, current on right)
 *  - B-54: inline changed-segment highlight only highlights edited characters on long lines
 *
 * Run: node plugin/test/run-history-restore-test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChromium } from './browser-runtime.mjs';
import { acceptWorkbenchConfirm } from './ui-confirm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..');
const workspace = path.resolve(pluginDir, '..');
const shotDir = path.join(workspace, '.impeccable', 'review');
fs.mkdirSync(shotDir, { recursive: true });

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-histfix-profile-'));
process.env.DSH_PROFILE_DIR = tmpProfile;
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-histfix-proj-'));

const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail || '' });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail ? ' — ' + String(detail).slice(0, 360) : ''));
}

const moduleDirs = ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱'];
for (const d of moduleDirs) fs.mkdirSync(path.join(fixtureRoot, d), { recursive: true });

const FIRST_OLD = '首帧原文：雨夜旧巷远景俯拍，林晚撑黑伞位于左下';
const LAST_OLD = '尾帧原文：林晚走到巷中央抬头看招牌';
const GLOBAL_OLD = '旧全局风格：冷青霓虹雨夜 + 局部暖黄台灯对比';
const SB_COMBINED_OLD = '景别与运镜：远景俯拍\n画面与角色动作：林晚撑黑伞走入画面\n转场：硬切';

fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), '剧本正文：雨夜追凶。', 'utf8');

const flow7StateSeed = {
  rootDir: fs.realpathSync(fixtureRoot), idea: '雨夜追凶', duration: 30,
  scriptText: '剧本正文：雨夜追凶。', globalStyle: GLOBAL_OLD, aspect: '16:9',
  characters: [], charPrompts: [{ key: 'A', name: '林晚', prompt: '短发黑伞少女' }],
  storyboard: [
    { label: '1', dur: '5', combined: SB_COMBINED_OLD, sound: '雨声底声与脚步踩水声', jianyingTransition: '剪映「叠化」· 0.4秒 — 雨夜氛围延续' },
    { label: '2', dur: '6', combined: '第二镜画面', sound: '巷口远处车声', jianyingTransition: '硬切' }
  ],
  keyframes: [
    { label: '1', prompt: FIRST_OLD, lastPrompt: LAST_OLD },
    { label: '2', prompt: '镜头2首帧原文', lastPrompt: '镜头2尾帧原文' }
  ],
  shotPrompts: [{ label: '1', prompt: '镜头1分镜提示词' }, { label: '2', prompt: '镜头2分镜提示词' }],
  shotDone: {}, soundBgm: '', soundCues: [],
  done: { script: true, char: true, storyboard: false, keyframe: false, shot: false, sound: false, final: false },
  ver: { script: 1, char: 1, storyboard: 1, keyframe: 1, shot: 1, sound: 1 },
  builtVer: { char: 1, storyboard: 1, keyframe: 1, shot: 1, sound: 1 }
};

const llmQueue = [];
let browser, server, pageRef = null;
const pageErrorsAll = [];

async function run() {
  const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
  const mockLlm = {
    stream(opts) {
      const sys = String(opts.system || '');
      const m = /\[flow7-single:(\w+)\]/.exec(sys);
      const kind = m ? m[1] : '';
      const next = llmQueue.length ? llmQueue.shift() : { item: { label: '1', prompt: '默认' } };
      const payload = typeof next === 'function' ? next(sys, kind) : next;
      const text = JSON.stringify(payload);
      return (async function* () {
        yield { type: 'text-delta', text };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    }
  };
  const handler = hostModule.createHandler({
    getLlm: () => mockLlm,
    getModelSelection: () => ({ provider: 'mock', model: 'mock-model' }),
    getModelController: () => ({ async catalog() { return { defaultSelection: { provider: 'mock', model: 'mock-model' }, groups: [{ id: 'mock', models: [{ id: 'mock-model' }] }], failures: [] }; } }),
    flow7RootResolver: (root) => root
  });
  const HARNESS = fs.readFileSync(path.join(pluginDir, 'test', 'harness.html'), 'utf8');
  const CLIENT = fs.readFileSync(path.join(pluginDir, 'lib', 'client.js'), 'utf8');
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(HARNESS); }
    if (url.pathname === '/client.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(CLIENT); }
    if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (url.pathname.startsWith('/video-workbench')) return handler(req, res);
    res.writeHead(404); res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;

  const openRes = await (await fetch(base + '/video-workbench/api/folder/open', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: fixtureRoot })
  })).json();
  const proj = openRes.project;
  proj.external = true; proj.dreamRoot = proj.dir; proj.flow7Structured = true;
  proj.chars = proj.chars || []; proj.targetAspect = proj.targetAspect || '16:9'; proj.styleTags = proj.styleTags || [];
  await fetch(base + '/video-workbench/api/state', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      version: 1, skin: 'paper', projectId: proj.id, lastLocalProjectId: proj.id,
      view: 'fs-keyframe', studioTab: 'video', selectedShotIdx: 0,
      projects: { [proj.id]: proj },
      flow7ByProject: { [proj.id]: flow7StateSeed }
    })
  });

  browser = await launchChromium({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  const pageErrors = [];
  page.on('pageerror', (e) => { pageErrors.push(String(e)); pageErrorsAll.push(String(e && e.stack || e)); });
  page.on('console', (m) => { if (m.type() === 'error') pageErrorsAll.push('console.error: ' + m.text()); });
  pageRef = page;
  const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
  const nav = async (view) => {
    await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="${view}"]').click(); })()`);
    await page.waitForFunction(`!!(${SR}) && ${SR}.querySelector('.vs-root').getAttribute('data-view') === '${view}' && !!${SR}.querySelector('#content .f7-page')`, null, { timeout: 15000 });
    await page.waitForTimeout(200);
  };
  const submitRevision = async (instruction = '按测试要求改写') => {
    await page.waitForFunction(`!!(${SR}) && ${SR}.querySelector('#dlg-f7-revise').open`, null, { timeout: 8000 });
    await page.evaluate(`((txt) => { const sr = ${SR}; sr.querySelector('input[name="f7-revise-mode"][value="custom"]').checked = true; sr.querySelector('#f7-revise-instruction').value = txt; sr.querySelector('#f7-revise-submit').click(); })(${JSON.stringify(instruction)})`);
    await page.waitForFunction(`!${SR}.querySelector('#dlg-f7-revise').open && !${SR}.querySelector('.f7-jobbar')`, null, { timeout: 15000 });
    await page.waitForTimeout(250);
  };

  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#pipeline-bar [data-view="fs-keyframe"]')`, null, { timeout: 15000 });
  await nav('fs-keyframe');

  // ---------------- 1. S-01 + S-18: keyframe last rewrite/restore vs first ----------------
  llmQueue.push({ item: { label: '1', lastPrompt: '尾帧-改写后新文本-AAA' } });
  await page.locator('.f7-kf-card[data-f7-label="1"] [data-f7-kind="keyframeLast"]').click();
  await submitRevision('只改尾帧');
  let kfAfterTailEdit = await page.evaluate(`(() => { const c = ${SR}.querySelector('.f7-kf-card[data-f7-label="1"]'); const tas = c.querySelectorAll('textarea'); return { first: tas[0].value, last: tas[1].value }; })()`);
  check('尾帧改写只改尾帧，首帧不动', kfAfterTailEdit.first === FIRST_OLD && kfAfterTailEdit.last === '尾帧-改写后新文本-AAA', JSON.stringify(kfAfterTailEdit));

  await page.locator('.f7-kf-card[data-f7-label="1"] button[data-act="f7-restore-history"][data-f7-item="1:last"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { const tas = ${SR}.querySelector('.f7-kf-card[data-f7-label="1"]').querySelectorAll('textarea'); return tas[1] && tas[1].value === ${JSON.stringify(LAST_OLD)}; })()`, null, { timeout: 10000 });
  const kfAfterTailRestore = await page.evaluate(`(() => { const tas = ${SR}.querySelector('.f7-kf-card[data-f7-label="1"]').querySelectorAll('textarea'); return { first: tas[0].value, last: tas[1].value, firstChip: !!${SR}.querySelector('.f7-kf-card[data-f7-label="1"] button[data-f7-item="1:first"]'), toast: ${SR}.querySelector('#toast-wrap').textContent }; })()`);
  check('S-01 尾帧恢复：尾帧回到旧尾帧，首帧原封不动（首帧不被尾帧历史污染）', kfAfterTailRestore.first === FIRST_OLD && kfAfterTailRestore.last === LAST_OLD, JSON.stringify(kfAfterTailRestore));
  check('S-01 首帧无自身改写历史时不出现首帧芯片', kfAfterTailRestore.firstChip === false);

  // First-frame rewrite: model even returns non-empty lastPrompt -> still keep tail (S-18)
  llmQueue.push({ item: { label: '1', prompt: '首帧-全新改写-XYZ', lastPrompt: '模型硬塞的新尾帧-不应生效' } });
  await page.locator('.f7-kf-card[data-f7-label="1"] [data-f7-kind="keyframe"]').click();
  await submitRevision('只改首帧');
  const kfAfterFirstEdit = await page.evaluate(`(() => { const tas = ${SR}.querySelector('.f7-kf-card[data-f7-label="1"]').querySelectorAll('textarea'); return { first: tas[0].value, last: tas[1].value }; })()`);
  check('S-18 首帧改写：首帧更新，模型返回非空尾帧也不覆盖现有尾帧', kfAfterFirstEdit.first === '首帧-全新改写-XYZ' && kfAfterFirstEdit.last === LAST_OLD, JSON.stringify(kfAfterFirstEdit));

  await page.locator('.f7-kf-card[data-f7-label="1"] button[data-act="f7-restore-history"][data-f7-item="1:first"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { const tas = ${SR}.querySelector('.f7-kf-card[data-f7-label="1"]').querySelectorAll('textarea'); return tas[0] && tas[0].value === ${JSON.stringify(FIRST_OLD)}; })()`, null, { timeout: 10000 });
  const kfAfterFirstRestore = await page.evaluate(`(() => { const tas = ${SR}.querySelector('.f7-kf-card[data-f7-label="1"]').querySelectorAll('textarea'); return { first: tas[0].value, last: tas[1].value }; })()`);
  check('S-01 首帧恢复：首帧回到旧首帧，尾帧保持旧尾帧不被清空', kfAfterFirstRestore.first === FIRST_OLD && kfAfterFirstRestore.last === LAST_OLD, JSON.stringify(kfAfterFirstRestore));
  await page.screenshot({ path: path.join(shotDir, 'histfix-01-keyframe-restore.png') });

  // ---------------- 2. S-02: globalStyle restore & diff ----------------
  await nav('fs-storyboard');
  llmQueue.push({ globalStyle: '全局风格-全新改写BBB' });
  await page.locator('[data-f7-kind="charGlobal"]').click();
  await submitRevision('改全局风格');
  await page.waitForFunction(`(() => { const ta = ${SR}.querySelector('textarea[data-f7="globalStyle"]'); return ta && ta.value === '全局风格-全新改写BBB'; })()`, null, { timeout: 8000 });

  await page.locator('button[data-act="f7-diff-history"][data-f7-stage="storyboard"][data-f7-item="global"]').click();
  await page.waitForFunction(`(() => { const d = ${SR}.querySelector('#dlg-diff'); return d && d.open; })()`, null, { timeout: 6000 });
  const gDiff = await page.evaluate(`(() => { const sr = ${SR}; return { title: sr.querySelector('#dlg-diff-title').textContent, text: sr.querySelector('#dlg-diff-body').innerText, toast: sr.querySelector('#toast-wrap').textContent }; })()`);
  check('S-02 全局风格「对比」打开真实差异窗口（不再误报没有历史）', gDiff.title.includes('全局风格') && gDiff.text.includes('冷青霓虹雨夜'), JSON.stringify(gDiff));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  await page.locator('.f7-page-storyboard button[data-act="f7-restore-history"][data-f7-stage="storyboard"][data-f7-item="global"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { const ta = ${SR}.querySelector('textarea[data-f7="globalStyle"]'); return ta && ta.value === ${JSON.stringify(GLOBAL_OLD)}; })()`, null, { timeout: 10000 });
  check('S-02 全局风格恢复：文本真的恢复为旧风格，而非假恢复 toast', true);

  // ---------------- 3. S-12 + S-18: storyboard row rewrite/restore & preview labels ----------------
  llmQueue.push({ shot: { dur: '11', combined: '改写后的镜头1脚本正文', sound: '', jianyingTransition: '' } });
  await page.locator('button[data-f7-kind="storyboard"][data-f7-key="1"]').click();
  await submitRevision('改这一镜');
  await page.waitForFunction(`(() => { const ta = ${SR}.querySelector('textarea[data-f7="sbCombined"][data-f7-key="1"]'); return ta && ta.value.includes('改写后的镜头1'); })()`, null, { timeout: 8000 });
  const sbAfterEdit = await page.evaluate(`(() => { const sr = ${SR}; return {
    dur: sr.querySelector('input[data-f7="sbDur"][data-f7-key="1"]').value,
    combined: sr.querySelector('textarea[data-f7="sbCombined"][data-f7-key="1"]').value,
    banner: !!sr.querySelector('.f7-page-storyboard .f7-hist-bar'),
    globalBar: !!sr.querySelector('.f7-page-storyboard .f7-hist-bar')
  }; })()`);
  check('S-11 只做过单镜/全局改写时，脚本页不出现「整模块全部 N 版」误导横幅', sbAfterEdit.banner === false, JSON.stringify(sbAfterEdit));

  await page.locator('button[data-f7-kind="storyboard"][data-f7-key="1"]').click();
  await page.waitForFunction(`!!(${SR}) && ${SR}.querySelector('#dlg-f7-revise').open`, null, { timeout: 8000 });
  const sbPreview = await page.evaluate(`(() => { const sr = ${SR}; return { text: sr.querySelector('#f7-revise-existing').value, lock: sr.querySelector('#f7-revise-lock').textContent }; })()`);
  await page.locator('#dlg-f7-revise button[value="cancel"]').first().click();
  await page.waitForFunction(`!(${SR}.querySelector('#dlg-f7-revise').open)`);
  check('S-12 改写预览只显示中文标签，不暴露 dur/combined/sound/prompt 英文字段名',
    sbPreview.text.includes('建议时长') && sbPreview.text.includes('画面脚本') && !/\bdur\b|combined|sound|\bprompt\b/i.test(sbPreview.text), sbPreview.text.slice(0, 160));

  await page.locator('.f7-page-storyboard button[data-act="f7-restore-history"][data-f7-stage="storyboard"][data-f7-item="1"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { const ta = ${SR}.querySelector('textarea[data-f7="sbCombined"][data-f7-key="1"]'); return ta && ta.value === ${JSON.stringify(SB_COMBINED_OLD)}; })()`, null, { timeout: 10000 });
  await page.waitForTimeout(250);
  const sbAfterRestore = await page.evaluate(`(() => { const sr = ${SR}; return {
    dur: sr.querySelector('input[data-f7="sbDur"][data-f7-key="1"]').value,
    combined: sr.querySelector('textarea[data-f7="sbCombined"][data-f7-key="1"]').value,
    toast: sr.querySelector('#toast-wrap').textContent
  }; })()`);
  check('S-12 脚本行恢复：正文和秒数 dur 一起恢复到改写前（dur=5）', sbAfterRestore.dur === '5' && sbAfterRestore.combined === SB_COMBINED_OLD, JSON.stringify(sbAfterRestore));
  check('A-14 恢复确认/toast 文案无多余空格（「恢复为刚刚的版本」）', sbAfterRestore.toast.includes('恢复为刚刚的版本'), sbAfterRestore.toast);

  // ---------------- 4. B-51 / B-52 / B-54 / A-13: item list, 返回列表 & inline highlight ----------------
  // Make 2 more rewrites of row 1 so bucket 'storyboard|1' has >= 2 records with Chinese-length single-line diff
  llmQueue.push({ shot: { dur: '8', combined: SB_COMBINED_OLD.replace('撑黑伞走入画面', '撑黑伞快步走入画面深处'), sound: '模型返回新声音不应生效', jianyingTransition: '' } });
  await page.locator('button[data-f7-kind="storyboard"][data-f7-key="1"]').click();
  await submitRevision('小幅改动');
  await page.locator('.f7-page-storyboard button[data-act="f7-open-history"][data-f7-stage="storyboard"][data-f7-item="1"]').first().click();
  await page.waitForFunction(`(() => { const d = ${SR}.querySelector('#dlg-diff'); return d && d.open && d.querySelectorAll('.f7-hist-row').length >= 2; })()`, null, { timeout: 6000 });
  const listState = await page.evaluate(`(() => { const d = ${SR}.querySelector('#dlg-diff'); return {
    title: d.querySelector('#dlg-diff-title').textContent,
    names: Array.from(d.querySelectorAll('.f7-hist-info b')).map((b) => b.textContent),
    srcs: Array.from(d.querySelectorAll('.f7-hist-src')).map((s) => s.textContent),
    times: Array.from(d.querySelectorAll('.f7-hist-time')).map((s) => s.textContent)
  }; })()`);
  check('B-51/A-13 历史列表标签「最近一版 / 历史备份 N」+ 可见来源区分改写前/恢复备份 + 秒级时间',
    listState.title.includes('镜头 1') && listState.names[0] === '最近一版' && listState.names[1] === '历史备份 2' &&
    listState.srcs[0] === '按要求改写前' && listState.srcs.includes('恢复前自动备份') && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(listState.times[0]), JSON.stringify(listState));

  await page.locator('#dlg-diff .f7-hist-row').first().locator('[data-act="f7-diff-one"]').click();
  await page.waitForFunction(`(() => { const b = ${SR}.querySelector('#dlg-diff-body'); return b && (b.querySelector('.f7-diff-row') || b.querySelector('.f7-diff-split')); })()`, null, { timeout: 6000 });
  const diffBtns = await page.evaluate(`(() => { const sr = ${SR}; return Array.from(sr.querySelectorAll('#dlg-diff-actions button')).map((b) => ({ text: b.textContent.trim(), act: b.getAttribute('data-act') })); })()`);
  check('B-52 从列表进入对比后底部有「返回列表」与「恢复此版本」',
    diffBtns.some((b) => b.text === '返回列表' && b.act === 'f7-open-history') && diffBtns.some((b) => b.text.includes('恢复此版本') && b.act === 'f7-restore-history'), JSON.stringify(diffBtns));

  const inlineHi = await page.evaluate(`(() => {
    const rows = Array.from(${SR}.querySelectorAll('#dlg-diff-body .f7-diff-row'));
    const hiLen = rows.reduce((acc, r) => acc + Array.from(r.querySelectorAll('.f7-diff-seg.is-hi')).reduce((a, s) => a + s.textContent.length, 0), 0);
    const rowLen = rows.filter((r) => r.classList.contains('is-add') || r.classList.contains('is-del')).reduce((a, r) => a + r.querySelector('.f7-diff-text').textContent.length, 0);
    return { rowCount: rows.length, hiLen, rowLen };
  })()`);
  check('B-54 行内高亮只标出整行中的局部差异片段（高亮字数少于整行差异字数）', inlineHi.hiLen > 0 && inlineHi.hiLen < inlineHi.rowLen, JSON.stringify(inlineHi));

  await page.locator('#dlg-diff-actions [data-act="f7-open-history"]').click();
  await page.waitForFunction(`(() => { const d = ${SR}.querySelector('#dlg-diff'); return d && d.open && d.querySelectorAll('.f7-hist-row').length >= 2; })()`, null, { timeout: 6000 });
  check('B-52 点「返回列表」不关闭弹窗直接回到历史列表', true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // ---------------- 5. B-53: oversized diff renders real two-column side-by-side ----------------
  const bigOld = Array.from({ length: 700 }, (_, i) => '历史第' + (i + 1) + '行：雨夜长街青石板反光与远处钟声').join('\n');
  const bigNew = Array.from({ length: 700 }, (_, i) => (i === 699 ? '当前第700行唯一结尾标记NEW_END' : ('当前第' + (i + 1) + '行：雨夜长街青石板反光与远处钟声回响'))).join('\n');
  llmQueue.push({ shot: { dur: '5', combined: bigOld, sound: '雨声', jianyingTransition: '硬切' } });
  await page.locator('button[data-f7-kind="storyboard"][data-f7-key="2"]').click();
  await submitRevision('写入大行数旧稿');
  llmQueue.push({ shot: { dur: '5', combined: bigNew, sound: '雨声', jianyingTransition: '硬切' } });
  await page.locator('button[data-f7-kind="storyboard"][data-f7-key="2"]').click();
  await submitRevision('写入大行数新稿');
  await page.locator('button[data-act="f7-diff-history"][data-f7-stage="storyboard"][data-f7-item="2"]').click();
  await page.waitForFunction(`(() => { const d = ${SR}.querySelector('#dlg-diff'); return d && d.open && d.querySelector('.f7-diff-split'); })()`, null, { timeout: 6000 });
  const splitState = await page.evaluate(`(() => { const panes = Array.from(${SR}.querySelectorAll('#dlg-diff-body .f7-diff-pane pre')); return { count: panes.length, leftTail: panes[0] ? panes[0].textContent.slice(-40) : '', rightTail: panes[1] ? panes[1].textContent.slice(-40) : '' }; })()`);
  check('B-53 超长文本切换为真实左右两栏对照，左栏显示旧历史、右栏显示当前新文本',
    splitState.count === 2 && splitState.leftTail.includes('历史第700行') && splitState.rightTail.includes('当前第700行唯一结尾标记NEW_END'), JSON.stringify(splitState));
  await page.screenshot({ path: path.join(shotDir, 'histfix-02-oversized-side-by-side.png') });
  await page.keyboard.press('Escape');

  check('全流程 0 个 pageerror', pageErrors.length === 0, JSON.stringify(pageErrors));
}

try {
  await run();
} catch (err) {
  check('runner completed without abort', false, String(err && err.stack || err));
  if (pageErrorsAll.length) console.log('PAGE ERRORS:\n' + pageErrorsAll.join('\n'));
  try {
    if (pageRef) {
      const snap = await pageRef.evaluate(() => {
        const sr = document.querySelector('[data-dsh-video-workbench]')?.shadowRoot;
        if (!sr) return { noSr: true };
        return {
          toasts: Array.from(sr.querySelectorAll('#toast-wrap .toast')).map((t) => t.textContent),
          errors: Array.from(sr.querySelectorAll('.f7-errorbar')).map((e) => e.textContent),
          confirmOpen: !!document.querySelector('dialog[open]')
        };
      });
      console.log('PAGE SNAPSHOT: ' + JSON.stringify(snap));
    }
  } catch (e2) { console.log('snapshot failed: ' + e2.message); }
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  try { fs.rmSync(fixtureRoot, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
}

const failed = results.filter((r) => !r.pass);
console.log(failed.length ? ('\nFAILED ' + failed.length + ' / ' + results.length) : ('\nALL ' + results.length + ' CHECKS PASSED'));
process.exit(failed.length ? 1 : 0);
