#!/usr/bin/env node
/**
 * Step 5 regression (narrow pipeline, handmade notes, version badges, undo toast, sound none-copy guard):
 *  - S-04 version chips match filename -vN (not array index); switching selects the right file
 *  - S-07 undo direct-import toast states newly copied copy removed (original untouched), not "退回收件箱"
 *  - S-15 all 3 skins at 1600px and 1100px keep 8 pipeline entries on ONE row, scrollable horizontally,
 *    never cut off 成品, and .pipe-sub never truncated to "…"
 *  - B-72 handmade notes visible at 1600px window width, single-source status rows, parent-only dir text,
 *    no fake "当前模块" button, unique sidebar tip
 *  - C-17 无需配乐 / 无需额外音效 conclusions disable individual copy buttons and are skipped by 复制全部声音建议
 *
 * Run: node plugin/test/run-step5-test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChromium } from './browser-runtime.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..');
const workspace = path.resolve(pluginDir, '..');
const shotDir = path.join(workspace, '.copy-audit-evidence');
fs.mkdirSync(shotDir, { recursive: true });

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-step5-prof-'));
process.env.DSH_PROFILE_DIR = tmpProfile;
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-step5-proj-'));
const externalSrcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-step5-src-'));
const externalImg = path.join(externalSrcDir, '外部源图-林晚.png');
fs.writeFileSync(externalImg, Buffer.from('EXTERNAL-SOURCE-IMAGE-BYTES-' + 'x'.repeat(600)));

const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail == null ? '' : String(detail) });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail == null ? '' : ' — ' + (cond ? String(detail).slice(0, 300) : String(detail))));
}

let browser, server;
try {
  for (const d of ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱']) {
    fs.mkdirSync(path.join(fixtureRoot, d), { recursive: true });
  }
  const assets = path.join(workspace, 'prototype-assets');
  fs.copyFileSync(path.join(assets, 'xmas-preview-1.mp4'), path.join(fixtureRoot, '05.分镜', '镜头1.mp4'));
  fs.copyFileSync(path.join(assets, 'xmas-preview-2.mp4'), path.join(fixtureRoot, '05.分镜', '镜头1-v2.mp4'));
  fs.copyFileSync(path.join(assets, 'xmas-role-a.jpg'), path.join(fixtureRoot, '02.角色', '角色A.png'));

  const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
  const mockLlm = { stream() { return (async function* () { yield { type: 'text-delta', text: '{}' }; yield { type: 'finish', reason: { kind: 'stop' } }; })(); } };
  const handler = hostModule.createHandler({
    getLlm: () => mockLlm, getModelSelection: () => ({ provider: 'mock', model: 'mock' }),
    getModelController: () => ({ async catalog() { return { defaultSelection: { provider: 'mock', model: 'mock' }, groups: [], failures: [] }; } }),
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
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  const opened = await (await fetch(base + '/video-workbench/api/folder/open', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: fixtureRoot })
  })).json();
  const proj = opened.project;
  Object.assign(proj, { external: true, dreamRoot: proj.dir, flow7Structured: true, chars: proj.chars || [], targetAspect: '16:9', styleTags: [] });

  const seed = {
    rootDir: fs.realpathSync(fixtureRoot), idea: '雨巷微光', duration: 30, scriptText: '林晚在雨巷撑伞前行，忽然听见纸箱里有小猫的叫声。',
    globalStyle: '雨夜霓虹胶片质感，16:9 画幅', aspect: '16:9',
    characters: [{ key: 'A', name: '林晚', desc: '黑短发女孩' }],
    charPrompts: [{ key: 'A', name: '林晚', prompt: '二十多岁黑短发年轻女孩，白衬衫配深色风衣，纯色背景全身定妆照' }],
    storyboard: [1, 2, 3].map((n) => ({ label: String(n), dur: String(n + 4), combined: '景别与运镜：中景固定\n画面与角色动作：【角色A】俯身看向纸箱第' + n + '步\n转场：硬切', sound: '雨声持续' })),
    keyframes: [1, 2, 3].map((n) => ({ label: String(n), prompt: '镜头' + n + '首帧提示词', lastPrompt: '' })),
    shotPrompts: [1, 2, 3].map((n) => ({ label: String(n), prompt: '镜头' + n + '起势撑伞前行，随后俯身护住纸箱。全镜不出现叠加字幕或标题文字。' })),
    shotDone: { 1: true },
    soundBgm: '无需配乐（保留现场同期声与环境声）',
    soundCues: [{ label: '1', sfx: '无需额外音效' }, { label: '2', sfx: '雨声持续中，小猫细微叫声从纸箱传出' }],
    done: { script: true, char: false, storyboard: false, keyframe: false, shot: false, sound: false, final: false },
    ver: { script: 2, char: 2, storyboard: 1, keyframe: 1 }, builtVer: { char: 1, storyboard: 1, keyframe: 1, shot: 1 }
  };
  await fetch(base + '/video-workbench/api/state', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ version: 1, skin: 'paper', projectId: proj.id, lastLocalProjectId: proj.id, view: 'fs-shot', projects: { [proj.id]: proj }, flow7ByProject: { [proj.id]: seed } })
  });

  browser = await launchChromium({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 940 } });
  const pageErrors = [], nativeDialogs = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', (d) => { nativeDialogs.push(d.message()); d.accept().catch(() => {}); });
  await page.addInitScript(() => {
    window.__copied = [];
    if (navigator.clipboard) navigator.clipboard.writeText = (t) => { window.__copied.push(String(t)); return Promise.resolve(); };
  });
  const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
  const nav = async (view) => {
    await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="${view}"]').click(); })()`);
    await page.waitForFunction(`(() => { const sr=${SR}; return sr.querySelector('.vs-root').getAttribute('data-view') === '${view}' && !!sr.querySelector('#content .f7-page'); })()`, null, { timeout: 15000 });
    await page.waitForTimeout(150);
  };
  const setSkinLive = async (skin) => {
    await page.evaluate((s) => window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: s, skinUpdatedAt: Date.now() } })), skin);
    await page.waitForSelector('.vs-root[data-skin="' + skin + '"]');
    await page.waitForTimeout(180);
  };

  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForSelector('.f7-page', { timeout: 15000 });
  await nav('fs-shot');
  await page.waitForFunction(() => document.querySelectorAll('[data-dsh-video-workbench]')[0].shadowRoot.querySelectorAll('.f7-shot-card[data-f7-label="1"] .f7-ver-chip').length === 2, null, { timeout: 8000 });

  // ---------------- S-04 version chips ----------------
  const chipInfo = await page.evaluate(`(() => {
    const sr = ${SR};
    const chips = Array.from(sr.querySelectorAll('.f7-shot-card[data-f7-label="1"] .f7-ver-chip')).map((b) => ({ text: b.textContent.trim(), title: b.getAttribute('title'), active: b.classList.contains('active') }));
    return { chips };
  })()`);
  const chipV2 = chipInfo.chips.find((c) => c.title.includes('镜头1-v2.mp4'));
  const chipV1 = chipInfo.chips.find((c) => c.title.includes('选用 镜头1.mp4'));
  check('S-04 版本胶囊按文件名 -vN 编号：镜头1-v2.mp4 显示 v2，镜头1.mp4 显示 v1（不被排序下标颠倒）',
    !!chipV2 && !!chipV1 && chipV2.text.startsWith('v2') && chipV1.text.startsWith('v1'), JSON.stringify(chipInfo.chips));

  // Click v2 chip (non-active or active, verify selected file name follows)
  await page.locator('.f7-shot-card[data-f7-label="1"] .f7-ver-chip[title*="镜头1-v2.mp4"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return (sr.querySelector('.f7-shot-card[data-f7-label="1"] .f7-ver-meta') || { textContent: '' }).textContent.includes('当前选用：镜头1-v2.mp4'); }, null, { timeout: 8000 });
  check('S-04 点击 v2 胶囊后当前选用确实切换为 镜头1-v2.mp4（不是 v1 原文件）', true, '');

  // ---------------- S-07 undo direct import toast ----------------
  await nav('fs-char');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 8000 }),
    page.locator('.f7-char-card[data-f7-char="A"] [data-act="f7-pick-media"][data-slot="main"]').first().click()
  ]);
  await chooser.setFiles(externalImg);
  await page.waitForSelector('.f7-undo-toast .f7-toast-undo-btn', { timeout: 10000 });
  const filesBeforeUndo = fs.readdirSync(path.join(fixtureRoot, '02.角色'));
  await page.locator('.f7-undo-toast .f7-toast-undo-btn').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('#toast-wrap').textContent.includes('新副本已移除'); }, null, { timeout: 10000 });
  const undoToastText = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent);
  const inboxFilesAfterUndo = fs.readdirSync(path.join(fixtureRoot, '素材收件箱'));
  check('S-07 直接导入的新副本撤销后如实提示「新副本已移除（原始源文件未受影响）」而非谎称退回收件箱，且外部源文件仍在、收件箱无此文件',
    undoToastText.includes('原始源文件未受影响') && !undoToastText.includes('退回') && fs.existsSync(externalImg) && !inboxFilesAfterUndo.some((n) => n.includes('外部源图')) && filesBeforeUndo.length >= 2,
    undoToastText.slice(-160));

  // ---------------- S-15 narrow pipeline across 3 skins ----------------
  const skinPipelineResults = [];
  for (const skin of ['paper', 'handmade', 'studio']) {
    await setSkinLive(skin);
    for (const width of [1600, 1100]) {
      await page.setViewportSize({ width, height: 940 });
      await page.waitForTimeout(180);
      await nav('fs-script');
      const r = await page.evaluate(`(() => {
        const sr = ${SR};
        const bar = sr.querySelector('#pipeline-bar');
        const steps = Array.from(bar.querySelectorAll('.pipe-step.f7-step'));
        const rects = steps.map((b) => { const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, name: (b.querySelector('.pipe-name') || {}).textContent || '' }; });
        const tops = rects.map((x) => x.top);
        const sameRow = (Math.max(...tops) - Math.min(...tops)) < 5;
        const subs = steps.map((b) => { const s = b.querySelector('.pipe-sub'); return s ? { text: s.textContent.trim(), clipped: s.scrollWidth > s.clientWidth + 2 } : { text: '', clipped: true }; });
        const cs = getComputedStyle(bar);
        const last = steps[steps.length - 1];
        const lastRect = last.getBoundingClientRect(), barRect = bar.getBoundingClientRect();
        return { count: steps.length, sameRow, subs, overflowX: cs.overflowX, scrollableOrFits: bar.scrollWidth >= bar.clientWidth - 1, lastInsideHoriz: lastRect.left >= barRect.left && lastRect.right <= barRect.right + 1, staleSub: (sr.querySelector('#pipeline-bar [data-view="fs-storyboard"] .pipe-sub') || { textContent: '' }).textContent.trim() };
      })()`);
      skinPipelineResults.push({ skin, width, ...r });
    }
  }
  const allPipeOk = skinPipelineResults.every((r) => r.count === 8 && r.sameRow && r.overflowX === 'auto' && r.subs.every((s) => !s.clipped));
  check('S-15 三款皮肤在 1600px 与 1100px 窗口下 7 个模块+首页始终同一行不折行、流水线横向可滚动、副标题无省略号截断',
    allPipeOk, JSON.stringify(skinPipelineResults.map((r) => ({ skin: r.skin, w: r.width, count: r.count, sameRow: r.sameRow, overflowX: r.overflowX, clipped: r.subs.filter((s) => s.clipped).map((s) => s.text) }))));
  check('S-15 上游更新步骤副标题只显示短标签「上游已更新」（不再拼长句截成「未定稿 · …」）',
    skinPipelineResults.every((r) => r.staleSub.includes('上游已更新') && !r.staleSub.includes('·')), JSON.stringify(skinPipelineResults.map((r) => r.staleSub)));

  // Narrow 1100px: scroll to far right -> 成品 entry is reachable & can be clicked.
  await setSkinLive('handmade');
  await page.setViewportSize({ width: 1100, height: 940 });
  await nav('fs-script');
  const finalReach = await page.evaluate(`(() => {
    const sr = ${SR};
    const bar = sr.querySelector('#pipeline-bar');
    const btn = sr.querySelector('#pipeline-bar [data-view="fs-final"]');
    bar.scrollLeft = bar.scrollWidth;
    const br = bar.getBoundingClientRect(), r = btn.getBoundingClientRect();
    const visible = r.left >= br.left - 1 && r.right <= br.right + 1;
    btn.click();
    return { visible, barScrollW: bar.scrollWidth, barClientW: bar.clientWidth };
  })()`);
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-view') === 'fs-final', null, { timeout: 8000 });
  check('S-15 1100px 窄屏下横向滚动流水线后「成品」入口完全可见且点击可正常进入成品页', finalReach.visible && finalReach.barScrollW >= finalReach.barClientW, JSON.stringify(finalReach));

  // ---------------- B-72 handmade notes at 1600px ----------------
  await page.setViewportSize({ width: 1600, height: 940 });
  await nav('fs-storyboard');
  await page.waitForTimeout(200);
  const notesInfo = await page.evaluate(`(() => {
    const sr = ${SR};
    const col = sr.querySelector('.vs-journal-notes');
    const cs = getComputedStyle(col);
    const items = Array.from(col.querySelectorAll('.hw-check-list li')).map((li) => ({ left: (li.querySelector('span') || {}).textContent || '', right: (li.querySelector('b') || {}).textContent || '', raw: li.textContent }));
    const dirEl = col.querySelector('.hw-dir');
    const fakeBtns = Array.from(col.querySelectorAll('button')).filter((b) => b.textContent.trim() === '当前模块').length;
    const curTag = (col.querySelector('.hw-current-tag') || {}).textContent || '';
    const tip = (col.querySelector('.hw-note-art p') || {}).textContent || '';
    return { display: cs.display, notesCount: col.querySelectorAll('.hw-note').length, items, dirText: dirEl ? dirEl.textContent : '', dirTitle: dirEl ? dirEl.title : '', fakeBtns, curTag, tip };
  })()`);
  check('B-72 手帐便签在 1600px 视口正常显示（不再被 1320 断点藏掉），有完整便签卡片', notesInfo.display !== 'none' && notesInfo.notesCount >= 3, JSON.stringify({ display: notesInfo.display, count: notesInfo.notesCount }));
  check('B-72 便签去重与真实信息：stale 行右侧只写「上游已更新」且不带 ✓，左侧不重复，目录不铺 C:\\ 完整路径，无「当前模块」假按钮，小提示不复读状态条',
    notesInfo.fakeBtns === 0 && !notesInfo.dirText.includes(':\\') && notesInfo.dirTitle.length > 5 && notesInfo.curTag.includes('当前查看：脚本') &&
    notesInfo.items.some((it) => it.right === '上游已更新' && it.left.includes('△') && !it.left.includes('上游已更新') && !it.raw.includes('✓')) &&
    !notesInfo.tip.includes('修改会自动保存到') && notesInfo.tip.length > 10,
    JSON.stringify(notesInfo.items.map((i) => i.raw).slice(0, 4)));

  // ---------------- C-17 sound none-copy guard ----------------
  await nav('fs-sound');
  await page.evaluate(() => { window.__copied = []; });
  const soundGuardBefore = await page.evaluate(`(() => {
    const sr = ${SR};
    return {
      bgmCopyDisabled: sr.querySelector('[data-f7-copy="sound-bgm"]').disabled,
      bgmNote: (sr.querySelector('.f7-sound-none-note') || { textContent: '' }).textContent,
      cue1CopyDisabled: sr.querySelector('[data-f7-copy="sound:1"]').disabled,
      cue2CopyDisabled: sr.querySelector('[data-f7-copy="sound:2"]').disabled,
      allCopyDisabled: sr.querySelector('[data-f7-copy="sound-all"]').disabled
    };
  })()`);
  await page.locator('[data-f7-copy="sound-all"]').click();
  await page.waitForTimeout(200);
  const copiedAll = await page.evaluate(() => window.__copied.join('\n'));
  check('C-17 无需配乐时禁用「复制 BGM 建议」并给出说明；无需额外音效镜禁用该行「复制本镜」，正常音效镜仍可复制',
    soundGuardBefore.bgmCopyDisabled && soundGuardBefore.bgmNote.includes('无需生成 BGM') && soundGuardBefore.cue1CopyDisabled && !soundGuardBefore.cue2CopyDisabled && !soundGuardBefore.allCopyDisabled,
    JSON.stringify(soundGuardBefore));
  check('C-17 「复制全部声音建议」自动跳过无需配乐/无需音效条目，只复制真正可去音频工具生成的音效提示词',
    copiedAll.includes('小猫细微叫声') && !copiedAll.includes('无需配乐') && !copiedAll.includes('无需额外音效'), JSON.stringify(copiedAll));

  await page.screenshot({ path: path.join(shotDir, 'fixed-step5-sound-none-guard.png'), fullPage: false });
  check('全流程 0 个原生对话框且 0 个 pageerror', nativeDialogs.length === 0 && pageErrors.length === 0, JSON.stringify({ nativeDialogs, pageErrors }));
} catch (err) {
  check('runner completed without abort', false, String(err && err.stack || err));
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  for (const d of [fixtureRoot, tmpProfile, externalSrcDir]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
}

const failed = results.filter((r) => !r.pass);
console.log(failed.length ? ('\nFAILED ' + failed.length + ' / ' + results.length) : ('\nALL ' + results.length + ' CHECKS PASSED'));
process.exit(failed.length ? 1 : 0);
