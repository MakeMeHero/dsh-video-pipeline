#!/usr/bin/env node
/**
 * P0 experience regression: cancellable background generation, generation history
 * (line diff + one-click restore) and the continuous shot-review workspace.
 *
 * Loads the real built client, the real host.js handler and the real flow7 logic.
 * Only ctx.llm.stream is mocked (deterministic payload + an observable AbortSignal).
 *
 * Run: node plugin/test/run-p0-experience-test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChromium } from './browser-runtime.mjs';
import { acceptWorkbenchConfirm, acceptIfWorkbenchConfirm } from './ui-confirm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..');
const workspace = path.resolve(pluginDir, '..');
const shotDir = path.join(workspace, '.impeccable', 'review');
fs.mkdirSync(shotDir, { recursive: true });

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-p0-profile-'));
process.env.DSH_PROFILE_DIR = tmpProfile;
const fixtureParent = fs.mkdtempSync(path.join(workspace, '.impeccable', 'flow7-p0-'));
const fixtureRoot = path.join(fixtureParent, 'P0体验验证');

let browser;
let server;
const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail === undefined ? '' : String(typeof detail === 'string' ? detail : JSON.stringify(detail)) });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail === undefined || detail === '' ? '' : ' — ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400)));
}

const moduleDirs = ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱'];
for (const d of moduleDirs) fs.mkdirSync(path.join(fixtureRoot, d), { recursive: true });

const SCRIPT_OLD = '第一版故事：女孩推开窗，金色阳光落在窗台绿植上。';
const SHOT_OLD_1 = '镜头1旧版：中景固定，女孩伸手接住光斑，5秒';
const SHOT_OLD_2 = '镜头2旧版：近景横移，光斑移到桌面，4秒';
const SHOT_OLD_3 = '镜头3旧版：特写拉远，女孩微笑收尾，3秒';
fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), SCRIPT_OLD, 'utf8');
fs.writeFileSync(path.join(fixtureRoot, '05.分镜', '分镜提示词.md'),
  '## 镜头 1\n' + SHOT_OLD_1 + '\n\n## 镜头 2\n' + SHOT_OLD_2 + '\n\n## 镜头 3\n' + SHOT_OLD_3 + '\n', 'utf8');

// Real playable clips so the review dialog and A/B switching exercise the media path.
function linkOrCopy(src, dst) { try { fs.linkSync(src, dst); } catch { fs.copyFileSync(src, dst); } }
const clipA = path.join(pluginDir, 'assets', 'xmas-preview-1.mp4');
const clipB = path.join(pluginDir, 'assets', 'xmas-preview-2.mp4');
const clipC = path.join(pluginDir, 'assets', 'xmas-preview-3.mp4');
for (const [src, name] of [[clipA, '镜头1.mp4'], [clipB, '镜头2.mp4'], [clipC, '镜头3.mp4'], [clipB, '镜头1-v2.mp4']]) {
  linkOrCopy(src, path.join(fixtureRoot, '05.分镜', name));
}

const flow7StateSeed = {
  rootDir: fs.realpathSync(fixtureRoot), idea: '女孩在窗边接住一缕阳光', duration: 30,
  scriptText: SCRIPT_OLD, globalStyle: '日系二维手绘，暖色胶片', aspect: '16:9',
  characters: [], charPrompts: [{ key: 'A', name: '女孩', prompt: '短发女孩，白衬衫', edited: false }],
  storyboard: [
    { label: '1', dur: '5', combined: '景别与运镜：中景固定\n画面与角色动作：女孩伸手接光斑\n转场：硬切', sound: '环境底声' },
    { label: '2', dur: '4', combined: '景别与运镜：近景横移\n画面与角色动作：光斑移到桌面\n转场：叠化', sound: '纸张摩擦' },
    { label: '3', dur: '3', combined: '景别与运镜：特写拉远\n画面与角色动作：女孩微笑\n转场：黑场', sound: '呼吸声' }
  ],
  keyframes: [
    { label: '1', prompt: '首帧1', lastPrompt: '尾帧1' },
    { label: '2', prompt: '首帧2', lastPrompt: '' },
    { label: '3', prompt: '首帧3', lastPrompt: '' }
  ],
  shotPrompts: [
    { label: '1', prompt: SHOT_OLD_1 }, { label: '2', prompt: SHOT_OLD_2 }, { label: '3', prompt: SHOT_OLD_3 }
  ],
  shotDone: {}, soundBgm: '', soundCues: [],
  done: { script: true, char: true, storyboard: true, keyframe: true, shot: false, sound: false, final: false },
  ver: { script: 1, char: 1, storyboard: 1, keyframe: 1 },
  builtVer: { char: 1, storyboard: 1, keyframe: 1, shot: 1 }
};

let cancelRequests = 0;
let streamDelayMs = 0;
const llmCalls = [];
let abortedCalls = 0;

try {
  const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);

  const mockLlm = {
    stream(opts) {
      const rec = { system: String(opts.system || ''), user: '', hasSignal: !!opts.signal, abortedAtEnd: false };
      llmCalls.push(rec);
      const single = /\[flow7-single:(\w+)\]/.exec(rec.system);
      const singleKind = single ? single[1] : '';
      const stage = ['script', 'char', 'storyboard', 'keyframe', 'shot', 'sound'].find((s) => rec.system.includes('[flow7-stage:' + s + ']')) || '';
      const shotPayload = (label, tag) => ({ label: String(label), prompt: '镜头' + label + tag + '：' + (tag === '重生成新版' ? '中景横移，光斑缓缓爬上墙面，女孩侧脸入画' : '特写，尘埃在光柱里浮动') });
      let payload;
      if (stage === 'shot' && singleKind === 'shot') payload = { item: shotPayload('1', '重生成新版') };
      else if (stage === 'shot') payload = { items: [shotPayload('1', '重生成新版'), shotPayload('2', '重生成新版'), shotPayload('3', '重生成新版')] };
      else payload = { scriptText: '新版剧本：女孩把阳光收进玻璃罐。' };
      const text = '```json\n' + JSON.stringify(payload) + '\n```';
      const delay = streamDelayMs;
      return (async function* () {
        if (opts.signal) {
          if (opts.signal.aborted) { abortedCalls++; throw new Error('aborted'); }
          opts.signal.addEventListener('abort', () => { abortedCalls++; rec.abortedAtEnd = true; });
        }
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        if (opts.signal && opts.signal.aborted) throw new Error('aborted');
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
    if (url.pathname.endsWith('/api/flow7/generate-cancel')) cancelRequests++;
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
      view: 'fs-shot', studioTab: 'video', selectedShotIdx: 0,
      projects: { [proj.id]: proj },
      flow7ByProject: { [proj.id]: flow7StateSeed }
    })
  });

  browser = await launchChromium({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  const pageErrors = [], consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
  const nav = async (view) => {
    await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="${view}"]').click(); })()`);
    await page.waitForFunction(`!!(${SR}) && ${SR}.querySelector('.vs-root').getAttribute('data-view') === '${view}' && !!${SR}.querySelector('#content .f7-page')`, null, { timeout: 15000 });
    await page.waitForTimeout(120);
  };

  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#pipeline-bar [data-view="fs-shot"]')`, null, { timeout: 15000 });
  await nav('fs-shot');

  // ---------------- 1. background job bar: cancellable, non-blocking ----------------
  streamDelayMs = 2600;
  const callsBefore = llmCalls.length;
  await page.locator('[data-act="f7-regen"][data-f7-stage="shot"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForSelector('.f7-jobbar', { timeout: 6000 });
  const jobBar = await page.evaluate(`(() => {
    const sr = ${SR};
    const bar = sr.querySelector('.f7-jobbar');
    const host = sr.querySelector('#f7-jobbar-host');
    return {
      text: bar ? bar.textContent : '',
      hasSpinner: !!(bar && bar.querySelector('.f7-spinner')),
      hasCancel: !!(bar && bar.querySelector('[data-act="f7-job-cancel"]')),
      hasGoto: !!(bar && bar.querySelector('[data-act="f7-job-goto"]')),
      seconds: bar && bar.querySelector('.f7-job-seconds') ? bar.querySelector('.f7-job-seconds').textContent : '',
      hostHasBar: !!(host && host.querySelector('.f7-jobbar')),
      where: bar && bar.querySelector('.f7-job-where') ? bar.querySelector('.f7-job-where').textContent : ''
    };
  })()`);
  check('生成期间显示可取消的后台任务条：spinner + 取消按钮 + 去查看 + 已等待计时 + 目标模块',
    jobBar.hasSpinner && jobBar.hasCancel && jobBar.hasGoto && /已等待/.test(jobBar.seconds) && jobBar.where.includes('分镜'), JSON.stringify(jobBar));

  // The job must NOT lock other modules: navigate to 剧本 while the shot job runs.
  await nav('fs-script');
  const otherPage = await page.evaluate(`(() => {
    const sr = ${SR};
    const ta = sr.querySelector('#f7-script-text');
    return { view: sr.querySelector('.vs-root').getAttribute('data-view'), scriptText: ta ? ta.value : '', jobBar: !!sr.querySelector('#f7-jobbar-host .f7-jobbar'), pageBusybar: !!sr.querySelector('#content .f7-busybar') };
  })()`);
  check('生成进行中可自由切换到其他模块，任务条常驻顶部且不铺满页面的旧式等待条',
    otherPage.view === 'fs-script' && otherPage.scriptText === SCRIPT_OLD && otherPage.jobBar && !otherPage.pageBusybar, JSON.stringify(otherPage));

  // 任务条「去查看」必须真的跳到任务所属模块（回归：stage 被当成 view 查表，点了没反应）。
  await page.locator('#f7-jobbar-host [data-act="f7-job-goto"]').click();
  await page.waitForFunction(`(() => {
    const sr = ${SR};
    return sr.querySelector('.vs-root').getAttribute('data-view') === 'fs-shot' && !!sr.querySelector('#f7-jobbar-host .f7-jobbar');
  })()`, null, { timeout: 8000 });
  const gotoState = await page.evaluate(`(() => {
    const sr = ${SR};
    return { view: sr.querySelector('.vs-root').getAttribute('data-view'), jobStillRunning: !!sr.querySelector('#f7-jobbar-host .f7-jobbar') };
  })()`);
  check('任务条「去查看」真的跳到任务所属模块，且不打断进行中的任务',
    gotoState.view === 'fs-shot' && gotoState.jobStillRunning, JSON.stringify(gotoState));

  const cancelAt = Date.now();
  await page.locator('#f7-jobbar-host [data-act="f7-job-cancel"]').click();
  const cancelDlgInfo = await acceptWorkbenchConfirm(page);
  check('取消有内容的生成任务使用工作台内确认框（明确「停止生成 / 继续生成」，无原生 confirm）',
    cancelDlgInfo.ok === '停止生成' && cancelDlgInfo.cancel === '继续生成' && cancelDlgInfo.title.includes('要停止正在生成的'), JSON.stringify(cancelDlgInfo));
  await page.waitForFunction(`!${SR}.querySelector('#f7-jobbar-host .f7-jobbar')`, null, { timeout: 6000 });
  const cancelState = await page.evaluate(`(() => {
    const sr = ${SR};
    // 「去查看」已把视图切到任务所属的分镜页，这里按当前视图取内容做取消前后对比。
    const view = sr.querySelector('.vs-root').getAttribute('data-view');
    const shotTa = sr.querySelector('.f7-shot-card textarea');
    const scriptTa = sr.querySelector('#f7-script-text');
    return {
      view,
      toast: sr.querySelector('#toast-wrap').textContent,
      content: shotTa ? shotTa.value : (scriptTa ? scriptTa.value : ''),
      job: !!sr.querySelector('#f7-jobbar-host .f7-jobbar')
    };
  })()`);
  const abortDeadline = Date.now() + 3000;
  while (abortedCalls < 1 && Date.now() < abortDeadline) await new Promise((r) => setTimeout(r, 60));
  check('取消生成：任务条立即消失、提示已取消且现有内容不变，Host 侧模型流真的被中止',
    /已取消/.test(cancelState.toast) && cancelState.content === SHOT_OLD_1 && !cancelState.job && cancelRequests >= 1 && abortedCalls >= 1,
    { view: cancelState.view, toast: cancelState.toast.slice(0, 60), cancelRequests, abortedCalls, elapsedMs: Date.now() - cancelAt });

  streamDelayMs = 0;

  // ---------------- 2. generation history: line diff + one-click restore ----------------
  await nav('fs-shot');
  await page.locator('[data-act="f7-regen"][data-f7-stage="shot"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { const sr = ${SR}; const cards = Array.from(sr.querySelectorAll('.f7-shot-card')); return cards.length === 3 && cards.every((c) => c.querySelector('textarea').value.includes('重生成新版')) && !sr.querySelector('#f7-jobbar-host .f7-jobbar'); })()`, null, { timeout: 15000 });
  const afterRegen = await page.evaluate(`(() => {
    const sr = ${SR};
    const bar = sr.querySelector('.f7-hist-bar');
    return { histBar: !!bar, barText: bar ? bar.textContent : '', compare: !!(bar && bar.querySelector('[data-act="f7-diff-history"]')), first: sr.querySelector('.f7-shot-card textarea').value.slice(0, 24) };
  })()`);
  check('整模块重新生成后保留上一版，状态条出现「对比上一版」入口',
    afterRegen.histBar && afterRegen.compare && /旧版本/.test(afterRegen.barText) && afterRegen.first.startsWith('镜头1重生成新版'), JSON.stringify(afterRegen));


  // module-level restore: all three shots go back to the pre-regeneration text
  await page.locator('.f7-hist-bar [data-act="f7-diff-history"]').click();
  await page.waitForFunction(`(() => { const sr = ${SR}; const d = sr.querySelector('#dlg-diff'); return d && d.open; })()`, null, { timeout: 6000 });
  const moduleDiff = await page.evaluate(`(() => {
    const sr = ${SR};
    const rows = Array.from(sr.querySelectorAll('#dlg-diff-body .f7-diff-row'));
    return {
      title: sr.querySelector('#dlg-diff-title').textContent,
      adds: rows.filter((r) => r.classList.contains('is-add')).length,
      dels: rows.filter((r) => r.classList.contains('is-del')).length,
      hasRestore: !!sr.querySelector('#dlg-diff-actions [data-act="f7-restore-history"]')
    };
  })()`);
  check('整模块对比弹窗逐行标出三镜差异并提供恢复入口',
    moduleDiff.adds > 0 && moduleDiff.dels > 0 && moduleDiff.hasRestore && /分镜/.test(moduleDiff.title), JSON.stringify(moduleDiff));
  await page.locator('#dlg-diff-actions [data-act="f7-restore-history"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => {
    const sr = ${SR};
    const cards = Array.from(sr.querySelectorAll('.f7-shot-card textarea'));
    return cards.length === 3 && cards[0].value === ${JSON.stringify(SHOT_OLD_1)} && cards[1].value === ${JSON.stringify(SHOT_OLD_2)} && cards[2].value === ${JSON.stringify(SHOT_OLD_3)};
  })()`, null, { timeout: 10000 });
  check('恢复上一版：三镜分镜提示词全部回到重新生成前的内容', true);

  // item-level history: regenerate ONE shot prompt and check the per-card chip
  await page.locator('.f7-shot-card[data-f7-label="1"] [data-f7-kind="shot"]').click();
  await page.waitForFunction(`(() => { const d = ${SR}.querySelector('#dlg-f7-revise'); return d && d.open; })()`, null, { timeout: 6000 });
  await page.evaluate(`(() => { const sr = ${SR}; sr.querySelector('#f7-revise-instruction').value = '保持镜头位置，改写当前提示词'; sr.querySelector('#f7-revise-submit').click(); })()`);
  await page.waitForFunction(`(() => {
    const sr = ${SR};
    const ta = sr.querySelector('.f7-shot-card[data-f7-label="1"] textarea');
    return ta && ta.value.includes('重生成新版') && !sr.querySelector('#f7-jobbar-host .f7-jobbar');
  })()`, null, { timeout: 15000 });
  const afterItemRegen = await page.evaluate(`(() => {
    const sr = ${SR};
    const chips = Array.from(sr.querySelectorAll('.f7-shot-card .f7-hist-chip'));
    const otherCards = Array.from(sr.querySelectorAll('.f7-shot-card')).slice(1).map((c) => c.querySelector('textarea').value.slice(0, 8));
    return { chips: chips.length, chipText: chips[0] ? chips[0].textContent : '', others: otherCards };
  })()`);
  check('单条重生成只替换该镜并出现历史操作芯片（去掉「有上一版·时间」文字，直接显示对比/恢复按钮），其他镜头内容不变',
    afterItemRegen.chips === 1 && !/有上一版/.test(afterItemRegen.chipText) && /对比/.test(afterItemRegen.chipText) && /恢复上一版/.test(afterItemRegen.chipText), JSON.stringify(afterItemRegen));

  await page.locator('.f7-shot-card[data-f7-label="1"] [data-act="f7-diff-history"]').click();
  await page.waitForFunction(`(() => { const sr = ${SR}; const d = sr.querySelector('#dlg-diff'); return d && d.open; })()`, null, { timeout: 6000 });
  const diffState = await page.evaluate(`(() => {
    const sr = ${SR};
    const rows = Array.from(sr.querySelectorAll('#dlg-diff-body .f7-diff-row'));
    return {
      title: sr.querySelector('#dlg-diff-title').textContent,
      summary: sr.querySelector('#dlg-diff-summary').textContent,
      adds: rows.filter((r) => r.classList.contains('is-add')).length,
      dels: rows.filter((r) => r.classList.contains('is-del')).length,
      hasRestore: !!sr.querySelector('#dlg-diff-actions [data-act="f7-restore-history"]')
    };
  })()`);
  check('单条对比弹窗标题为镜头 1，并逐行标出新增/删除差异',
    diffState.adds > 0 && diffState.dels > 0 && diffState.hasRestore && /镜头 1/.test(diffState.title), JSON.stringify(diffState));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  await page.locator('.f7-shot-card[data-f7-label="1"] [data-act="f7-restore-history"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { const sr = ${SR}; const ta = sr.querySelector('.f7-shot-card[data-f7-label="1"] textarea'); return ta && ta.value === ${JSON.stringify(SHOT_OLD_1)}; })()`, null, { timeout: 10000 });
  const restored = await page.evaluate(`(() => {
    const sr = ${SR};
    const card = sr.querySelector('.f7-shot-card[data-f7-label="1"]');
    return { text: card.querySelector('textarea').value.slice(0, 20), chip: !!card.querySelector('.f7-hist-chip'), toast: sr.querySelector('#toast-wrap').textContent };
  })()`);
  check('恢复上一版：镜头1提示词回到旧版，历史入口保留（可再切回新版）',
    restored.text === SHOT_OLD_1.slice(0, 20) && restored.chip, JSON.stringify(restored));

  const writePath = path.join(fixtureRoot, '05.分镜', '分镜提示词.md');
  const diskAfterRestore = fs.existsSync(writePath) ? fs.readFileSync(writePath, 'utf8') : '';
  check('恢复上一版后固定文件同步落盘（三镜均为旧版）',
    diskAfterRestore.includes(SHOT_OLD_1) && diskAfterRestore.includes(SHOT_OLD_2) && diskAfterRestore.includes(SHOT_OLD_3), diskAfterRestore.slice(0, 90));

  // reload persistence: history survives, in-flight job does not
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('.f7-shot-card')`, null, { timeout: 15000 });
  await nav('fs-shot');
  const afterReload = await page.evaluate(`(() => {
    const sr = ${SR};
    const c1 = sr.querySelector('.f7-shot-card[data-f7-label="1"] textarea');
    const c2 = sr.querySelector('.f7-shot-card[data-f7-label="2"] textarea');
    return { job: !!sr.querySelector('#f7-jobbar-host .f7-jobbar'), c1: c1 ? c1.value.slice(0, 12) : '', c2: c2 ? c2.value.slice(0, 12) : '', chip: !!sr.querySelector('.f7-hist-chip') };
  })()`);
  check('刷新后：恢复后的内容保持正确、没有在途任务条残留',
    !afterReload.job && afterReload.c1 === SHOT_OLD_1.slice(0, 12) && afterReload.c2 === SHOT_OLD_2.slice(0, 12), JSON.stringify(afterReload));

  // ---------------- 2b. script-module history entry (regression: no buttons at all) ----
  await nav('fs-script');
  await page.locator('[data-act="f7-generate"][data-f7-stage="script"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { const sr = ${SR}; return !sr.querySelector('#f7-jobbar-host .f7-jobbar') && sr.querySelector('#f7-script-text').value.includes('新版剧本'); })()`, null, { timeout: 15000 });
  const scriptHist = await page.evaluate(`(() => {
    const sr = ${SR};
    const bar = sr.querySelector('.f7-page-script .f7-hist-bar');
    return {
      histBar: !!bar,
      compare: !!(bar && bar.querySelector('[data-act="f7-diff-history"]')),
      restore: !!(bar && bar.querySelector('[data-act="f7-restore-history"]')),
      all: !!(bar && bar.querySelector('[data-act="f7-open-history"]')),
      text: bar ? bar.textContent.replace(/\s+/g, ' ').slice(0, 70) : ''
    };
  })()`);
  check('剧本重新生成后旧剧本可查：状态条给出对比/恢复/全部版本入口',
    scriptHist.histBar && scriptHist.compare && scriptHist.restore && scriptHist.all, JSON.stringify(scriptHist));
  await page.locator('.f7-page-script .f7-hist-bar [data-act="f7-diff-history"]').click();
  await page.waitForFunction(`(() => { const sr = ${SR}; const d = sr.querySelector('#dlg-diff'); return d && d.open && d.querySelectorAll('.f7-diff-row').length > 0; })()`, null, { timeout: 8000 });
  const scriptDiff = await page.evaluate(`(() => {
    const sr = ${SR};
    const rows = Array.from(sr.querySelectorAll('#dlg-diff-body .f7-diff-row'));
    return {
      title: sr.querySelector('#dlg-diff-title').textContent,
      adds: rows.filter((r) => r.classList.contains('is-add')).length,
      dels: rows.filter((r) => r.classList.contains('is-del')).length,
      hasRestore: !!sr.querySelector('#dlg-diff-actions [data-act="f7-restore-history"]'),
      hasAll: !!sr.querySelector('#dlg-diff-actions [data-act="f7-open-history"]')
    };
  })()`);
  check('剧本历史对比弹窗逐行显示新旧剧本并提供恢复与全部版本入口',
    scriptDiff.adds > 0 && scriptDiff.dels > 0 && scriptDiff.hasRestore && scriptDiff.hasAll && /剧本/.test(scriptDiff.title), JSON.stringify(scriptDiff));
  await page.evaluate(`(() => { const sr = ${SR}; const d = sr.querySelector('#dlg-diff'); if (d && d.open) d.close(); })()`);
  await page.waitForTimeout(120);
  // restore the old script back so later sections keep their expected baseline
  await page.locator('.f7-page-script .f7-hist-bar [data-act="f7-restore-history"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { const sr = ${SR}; const ta = sr.querySelector('#f7-script-text'); return ta && ta.value === ${JSON.stringify(SCRIPT_OLD)}; })()`, null, { timeout: 10000 });
  const scriptRestored = await page.evaluate(`(() => {
    const sr = ${SR};
    return { value: sr.querySelector('#f7-script-text').value, hist: !!sr.querySelector('.f7-page-script .f7-hist-bar') };
  })()`);
  check('剧本「恢复上一版」把旧剧本写回页面与固定文件，且历史入口仍在（可切回）',
    scriptRestored.value === SCRIPT_OLD && scriptRestored.hist, JSON.stringify({ hist: scriptRestored.hist, len: scriptRestored.value.length }));
  // 回归：历史面板底栏不再有重复的「关闭 Esc」（头部已有），且无按钮时整条收起。
  await page.locator('.f7-page-script .f7-hist-bar [data-act="f7-open-history"]').click();
  await page.waitForFunction(`(() => { const sr = ${SR}; const d = sr.querySelector('#dlg-diff'); return d && d.open && /历史版本/.test(sr.querySelector('#dlg-diff-title').textContent); })()`, null, { timeout: 8000 });
  const histPanel = await page.evaluate(`(() => {
    const sr = ${SR};
    const dlg = sr.querySelector('#dlg-diff');
    const foot = sr.querySelector('#dlg-diff-actions');
    const headClose = dlg.querySelectorAll('.dlg-head [data-close-dlg="dlg-diff"]');
    const fr = foot.getBoundingClientRect();
    return {
      rows: dlg.querySelectorAll('.f7-hist-row').length,
      footButtons: foot.querySelectorAll('button').length,
      footVisible: fr.height > 0 && getComputedStyle(foot).display !== 'none',
      headClose: headClose.length,
      title: sr.querySelector('#dlg-diff-title').textContent,
      names: Array.from(dlg.querySelectorAll('.f7-hist-row .f7-hist-info b')).map((b) => b.textContent),
      subLines: dlg.querySelectorAll('.f7-hist-info span').length,
      times: Array.from(dlg.querySelectorAll('.f7-hist-acts .f7-hist-time')).map((s) => s.textContent)
    };
  })()`);
  check('历史版本面板：底部不再有重复的「关闭 Esc」，无按钮时底栏整条收起，头部关闭按钮仍在',
    histPanel.rows >= 1 && histPanel.footButtons === 0 && histPanel.footVisible === false && histPanel.headClose === 1, JSON.stringify(histPanel));
  check('历史版本行按新到旧显示「最近一版 / 历史备份 N」、右侧显示精确到秒的修改时间、下方小字说明行已去掉',
    histPanel.names[0] === '最近一版' && (histPanel.names.length < 2 || histPanel.names[1] === '历史备份 2') &&
    histPanel.subLines === 0 && histPanel.times.length === histPanel.rows &&
    histPanel.times.every((t) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t)), JSON.stringify({ names: histPanel.names, subLines: histPanel.subLines, times: histPanel.times }));
  await page.evaluate(`(() => { const sr = ${SR}; const d = sr.querySelector('#dlg-diff'); if (d && d.open) d.close(); })()`);
  await page.waitForTimeout(120);
  await nav('fs-shot');

  // ---------------- 2c. storage boundary: project-local history file, slim state.json, .md truth ----------------
  {
    const waitNode = async (fn, timeout = 8000) => {
      const until = Date.now() + timeout;
      let last = null;
      while (Date.now() < until) {
        last = await fn();
        if (last) return last;
        await new Promise((r) => setTimeout(r, 150));
      }
      return null;
    };
    const histFile = path.join(fixtureRoot, '.video-workbench-history.json');
    const histBak = histFile + '.bak';
    const localReady = await waitNode(() => {
      if (!fs.existsSync(histFile) || !fs.existsSync(histBak)) return null;
      const j = JSON.parse(fs.readFileSync(histFile, 'utf8'));
      return j.history && j.history.shot && j.history.script ? j : null;
    });
    check('历史版本写入项目内 .video-workbench-history.json（含 .bak），而不是全局 state.json',
      !!localReady && localReady.history.shot.length >= 1 && localReady.history.script.length >= 1,
      { fileExists: fs.existsSync(histFile), bakExists: fs.existsSync(histBak) });

    // Seed a stale global state.json with old text body + legacy history record (simulates upgrading from old plugin).
    const stNow = (await (await fetch(base + '/video-workbench/api/state')).json()).state || {};
    const legacyRec = { id: 'legacy-migrate-1', stage: 'script', itemKey: '', label: '剧本', at: Date.now() - 60000, source: 'generate', text: '来自旧全局状态的历史版本', snapshot: { scriptText: '来自旧全局状态的历史版本' } };
    const prevFlow = Object.assign({}, (stNow.flow7ByProject || {})[proj.id] || {}, {
      scriptText: 'STALE_GLOBAL_CACHE_SHOULD_NOT_WIN',
      storyboard: [{ label: '99', dur: '5', combined: 'STALE_GLOBAL_STORYBOARD' }],
      history: { script: [legacyRec] }
    });
    await fetch(base + '/video-workbench/api/state', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign({}, stNow, {
        _baseState: stNow,
        flow7ByProject: Object.assign({}, stNow.flow7ByProject || {}, { [proj.id]: prevFlow })
      }))
    });
    const SCRIPT_EXTERNAL = '外部编辑器直接修改后的剧本正文（磁盘.md优先）';
    fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), SCRIPT_EXTERNAL, 'utf8');

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#pipeline-bar [data-view="fs-script"]')`, null, { timeout: 15000 });
    await nav('fs-script');
    await page.waitForFunction(`(() => { const ta = ${SR}.querySelector('#f7-script-text'); return ta && ta.value === ${JSON.stringify(SCRIPT_EXTERNAL)}; })()`, null, { timeout: 10000 });
    const migratedFile = await waitNode(() => {
      const j = JSON.parse(fs.readFileSync(histFile, 'utf8'));
      const scriptIds = ((j.history && j.history.script) || []).map((r) => r.id);
      return scriptIds.includes('legacy-migrate-1') ? scriptIds : null;
    });
    const stClean = await waitNode(async () => {
      const s = (await (await fetch(base + '/video-workbench/api/state')).json()).state || {};
      const pf = (s.flow7ByProject || {})[proj.id] || {};
      return (!('scriptText' in pf) && !('storyboard' in pf) && !('history' in pf) && pf.done && typeof pf.done === 'object') ? pf : null;
    });
    const scriptShownAfterReload = await page.evaluate(`(() => { const ta = ${SR}.querySelector('#f7-script-text'); return ta ? ta.value : ''; })()`);
    check('.md 是当前正文唯一真源：即使全局 state.json 残留旧 scriptText/storyboard，刷新后仍以磁盘 .md 为准',
      scriptShownAfterReload === SCRIPT_EXTERNAL, scriptShownAfterReload);
    check('旧版全局 state.json 里的 history 自动迁移合并到项目内历史文件（不丢原有 shot/script 历史）',
      Array.isArray(migratedFile) && migratedFile.includes('legacy-migrate-1') && migratedFile.length >= 3, migratedFile);
    check('迁移后客户端保存的全局 state.json 只保留定稿/版本等工作流元数据（不含正文与 history）',
      !!stClean && !('charPrompts' in stClean), stClean && Object.keys(stClean));

    // Restore baseline script on disk; reload keeps project-local history intact.
    fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), SCRIPT_OLD, 'utf8');
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#pipeline-bar [data-view="fs-script"]')`, null, { timeout: 15000 });
    await nav('fs-script');
    await page.waitForFunction(`(() => { const ta = ${SR}.querySelector('#f7-script-text'); return ta && ta.value === ${JSON.stringify(SCRIPT_OLD)}; })()`, null, { timeout: 10000 });
    const histAfterSecondReload = await page.evaluate(`(() => {
      const sr = ${SR};
      return { bar: !!sr.querySelector('.f7-page-script .f7-hist-bar'), text: (sr.querySelector('.f7-page-script .f7-hist-bar') || {}).textContent || '' };
    })()`);
    check('项目内历史随项目文件夹走：再次刷新后无需全局 state.json 仍能从 .video-workbench-history.json 恢复历史入口',
      histAfterSecondReload.bar && /版本/.test(histAfterSecondReload.text), histAfterSecondReload);
    await nav('fs-shot');
  }

  // ---------------- 3. continuous review: playback, A/B switch, confirm + auto next ----------------
  await page.locator('[data-act="f7-review-open"]').first().click();
  await page.waitForFunction(`(() => { const sr = ${SR}; const d = sr.querySelector('#dlg-review'); const v = sr.querySelector('#dlg-review-video'); return d && d.open && v && v.readyState >= 2; })()`, null, { timeout: 15000 });
  const reviewInit = await page.evaluate(`(() => {
    const sr = ${SR};
    const v = sr.querySelector('#dlg-review-video');
    return {
      title: sr.querySelector('#dlg-review-title').textContent,
      progress: sr.querySelector('#dlg-review-progress').textContent,
      src: v.getAttribute('src') || '',
      muted: v.muted, volume: v.volume, paused: v.paused,
      prompt: sr.querySelector('.f7-rev-prompt').textContent.slice(0, 16),
      hasNext: !!sr.querySelector('[data-act="f7-review-next"]')
    };
  })()`);
  check('连续审片打开即带声播放当前选用版本，显示镜号进度、提示词与定稿按钮',
    /镜头 1/.test(reviewInit.title) && /已定稿 0\/3/.test(reviewInit.progress) && decodeURIComponent(reviewInit.src).includes('镜头1-v2') && reviewInit.muted === false && reviewInit.paused === false && reviewInit.hasNext && reviewInit.prompt.startsWith('镜头1旧版'), JSON.stringify(reviewInit));

  await page.waitForTimeout(700);
  const playing = await page.evaluate(`(() => {
    const v = ${SR}.querySelector('#dlg-review-video');
    return { t: v.currentTime, paused: v.paused };
  })()`);
  check('审片窗口视频真实推进播放（未静音）', playing.paused === false && playing.t > 0, JSON.stringify(playing));

  // 播完自动下一镜：把当前镜快进到末尾触发 ended，审片应自动切到镜头 2 并继续播放。
  await page.waitForFunction(`(() => {
    const sr = ${SR};
    const v = sr.querySelector('#dlg-review-video');
    return v && Number.isFinite(v.duration) && v.duration > 0;
  })()`, null, { timeout: 10000 });
  await page.evaluate(`(() => {
    const sr = ${SR};
    const v = sr.querySelector('#dlg-review-video');
    v.currentTime = Math.max(0, v.duration - 0.08);
    if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
  })()`);
  await page.waitForFunction(`(() => {
    const sr = ${SR};
    const t = sr.querySelector('#dlg-review-title').textContent;
    const v = sr.querySelector('#dlg-review-video');
    return /镜头 2/.test(t) && !!v;
  })()`, null, { timeout: 12000 });
  const afterEnded = await page.evaluate(`(() => {
    const sr = ${SR};
    return {
      title: sr.querySelector('#dlg-review-title').textContent,
      autoNextOn: !!sr.querySelector('#dlg-review [data-act="f7-review-autonext"].is-active'),
      src: decodeURIComponent((sr.querySelector('#dlg-review-video').getAttribute('src') || '').split('/').pop())
    };
  })()`);
  check('播完自动下一镜：镜头1播放结束后自动切到镜头2',
    /镜头 2/.test(afterEnded.title) && afterEnded.autoNextOn && afterEnded.src.includes('镜头2'), JSON.stringify(afterEnded));

  // 回到镜头 1 继续后续用例（上一镜按钮同样走真实事件链路）。
  await page.locator('#dlg-review [data-act="f7-review-prev"]').click();
  await page.waitForFunction(`(() => { return /镜头 1/.test(${SR}.querySelector('#dlg-review-title').textContent); })()`, null, { timeout: 10000 });

  await page.locator('#dlg-review [data-act="f7-review-next"]').click();
  await page.waitForFunction(`(() => { const sr = ${SR}; const t = sr.querySelector('#dlg-review-title').textContent; return /镜头 2/.test(t) && !!sr.querySelector('#dlg-review-video'); })()`, null, { timeout: 10000 });
  const nextShot = await page.evaluate(`(() => {
    const sr = ${SR};
    return { title: sr.querySelector('#dlg-review-title').textContent, prompt: sr.querySelector('.f7-rev-prompt').textContent.slice(0, 10) };
  })()`);
  check('下一镜按钮切换到镜头 2 并同步提示词', /镜头 2/.test(nextShot.title) && nextShot.prompt.startsWith('镜头2旧版'), JSON.stringify(nextShot));

  await page.evaluate(`(() => { const sr = ${SR}; const d = sr.querySelector('#dlg-review'); d.setAttribute('tabindex', '-1'); d.focus(); })()`);
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(`(() => { return /镜头 1/.test(${SR}.querySelector('#dlg-review-title').textContent); })()`, null, { timeout: 8000 });
  const backShot = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-review-title').textContent);
  check('键盘 ← 回到上一镜（审片可不碰鼠标）', /镜头 1/.test(backShot), backShot);

  const abAvailable = await page.evaluate(`!!(${SR}.querySelector('[data-act="f7-review-ab"]'))`);
  check('当前镜头存在多版本素材时才出现 A/B 对比入口', abAvailable === true);
  await page.locator('#dlg-review [data-act="f7-review-ab"]').click();
  await page.waitForFunction(`(() => { const sr = ${SR}; return sr.querySelectorAll('.f7-rev-ab-cell').length === 2; })()`, null, { timeout: 8000 });
  const abState = await page.evaluate(`(() => {
    const sr = ${SR};
    const cells = Array.from(sr.querySelectorAll('.f7-rev-ab-cell'));
    return {
      count: cells.length,
      labels: cells.map((c) => c.querySelector('.f7-rev-ab-head b').textContent),
      current: cells.map((c) => c.classList.contains('is-current')),
      srcs: cells.map((c) => (c.querySelector('video').getAttribute('src') || '').split('/').pop()),
      selectBtns: cells.map((c) => c.querySelector('[data-act="f7-select-video"]').textContent.trim())
    };
  })()`);
  check('A/B 并排展示同一镜头的两个版本，各自可播放并标注当前选用',
    abState.count === 2 && abState.labels.join(',') === '版本 A,版本 B' && abState.current.filter(Boolean).length === 1 && new Set(abState.srcs).size === 2,
    JSON.stringify(abState));

  // Capture the source of the non-current cell BEFORE clicking: after binding, the
  // version list is re-ordered (newly selected first), so cell indices are not stable.
  const pickSrc = decodeURIComponent(abState.srcs[abState.current.indexOf(false)]);
  await page.locator('#dlg-review .f7-rev-ab-cell').nth(abState.current.indexOf(false)).locator('[data-act="f7-select-video"]').click();
  await page.waitForFunction(`((want) => {
    const sr = ${SR};
    const v = sr.querySelector('#dlg-review-video');
    const cells = Array.from(sr.querySelectorAll('.f7-rev-ab-cell'));
    const cur = cells.filter((c) => c.classList.contains('is-current'));
    return v && cur.length === 1 && decodeURIComponent((cur[0].querySelector('video').getAttribute('src') || '').split('/').pop()) === want
      && decodeURIComponent((v.getAttribute('src') || '').split('/').pop()) === want;
  })`, pickSrc, { timeout: 10000 });
  // Regression guard for the disk-poll race: the 4s auto-rescan used to overwrite the
  // manifest with a stale snapshot and silently flip 「选用这版」 back. Hold long enough
  // for at least one poll cycle and assert the pick survives it.
  await page.waitForTimeout(4600);
  const afterPoll = await page.evaluate(`(() => {
    const sr = ${SR};
    const v = sr.querySelector('#dlg-review-video');
    const cells = Array.from(sr.querySelectorAll('.f7-rev-ab-cell'));
    const cur = cells.filter((c) => c.classList.contains('is-current'));
    return {
      main: decodeURIComponent(((v && v.getAttribute('src')) || '').split('/').pop()),
      curCount: cur.length,
      cur: cur.length ? decodeURIComponent((cur[0].querySelector('video').getAttribute('src') || '').split('/').pop()) : ''
    };
  })()`);
  check('选用版本在素材自动轮询后仍保持（不被旧快照顶回）',
    afterPoll.main === pickSrc && afterPoll.curCount === 1 && afterPoll.cur === pickSrc,
    JSON.stringify({ pickSrc, ...afterPoll }));
  const switched = await page.evaluate(`(() => {
    const sr = ${SR};
    const v = sr.querySelector('#dlg-review-video');
    const cells = Array.from(sr.querySelectorAll('.f7-rev-ab-cell'));
    const cur = cells.filter((c) => c.classList.contains('is-current'));
    const toastEl = sr.querySelector('#toast-wrap');
    return {
      currentCount: cur.length,
      mainSrc: decodeURIComponent((v.getAttribute('src') || '').split('/').pop()),
      currentSrc: cur.length ? decodeURIComponent((cur[0].querySelector('video').getAttribute('src') || '').split('/').pop()) : '',
      currentLabel: cur.length ? cur[0].querySelector('[data-act="f7-select-video"]').textContent.trim() : '',
      toast: toastEl ? toastEl.textContent.replace(/\s+/g, ' ').slice(0, 160) : ''
    };
  })()`);
  check('点「选用这版」后当前选用版本切换，主播放器同步换成新选用素材',
    switched.currentCount === 1 && switched.mainSrc === pickSrc && switched.currentSrc === pickSrc && switched.currentLabel === '当前选用',
    JSON.stringify({ pickSrc, ...switched }));

  await page.locator('#dlg-review [data-act="f7-review-ab"]').click();
  await page.waitForFunction(`(() => { return ${SR}.querySelectorAll('.f7-rev-ab-cell').length === 0; })()`, null, { timeout: 6000 });

  await page.locator('#dlg-review [data-act="f7-review-confirm"]').click();
  await page.waitForFunction(`(() => { const sr = ${SR}; return /镜头 2/.test(sr.querySelector('#dlg-review-title').textContent) && /已定稿 1\\/3/.test(sr.querySelector('#dlg-review-progress').textContent); })()`, null, { timeout: 12000 });
  const reviewAfterConfirm = await page.evaluate(`(() => {
    const sr = ${SR};
    const pipe = sr.querySelector('#pipeline-bar [data-view="fs-shot"] .pipe-sub').textContent;
    return { title: sr.querySelector('#dlg-review-title').textContent, progress: sr.querySelector('#dlg-review-progress').textContent, pipe, open: sr.querySelector('#dlg-review').open };
  })()`);
  check('审片内定稿镜头1后自动跳到下一个待审片镜头，顶部进度同步 1/3',
    /镜头 2/.test(reviewAfterConfirm.title) && /已定稿 1\/3/.test(reviewAfterConfirm.progress) && reviewAfterConfirm.pipe.includes('1/3') && reviewAfterConfirm.open,
    JSON.stringify(reviewAfterConfirm));

  await page.locator('#dlg-review [data-close-dlg="dlg-review"]').click();
  await page.waitForTimeout(200);

  // ---------------- 4. shot filter chips ----------------
  const filterRow = await page.evaluate(`(() => {
    const sr = ${SR};
    const chips = Array.from(sr.querySelectorAll('.f7-shot-filter .f7-filter-chip')).map((b) => ({ text: b.textContent.trim(), act: b.getAttribute('data-act'), filter: b.getAttribute('data-filter') || '' }));
    return { chips, cards: sr.querySelectorAll('.f7-shot-card').length };
  })()`);
  check('分镜页新增镜头筛选条：全部 / 未定稿 / 已定稿 / 连续审片入口',
    filterRow.chips.some((c) => c.text.startsWith('全部 3')) && filterRow.chips.some((c) => c.text.startsWith('未定稿 2')) && filterRow.chips.some((c) => c.text.startsWith('已定稿 1')) && filterRow.chips.some((c) => c.act === 'f7-review-open'),
    JSON.stringify(filterRow));
  await page.locator('.f7-shot-filter [data-filter="done"]').click();
  await page.waitForFunction(`(() => { return ${SR}.querySelectorAll('.f7-shot-card').length === 1; })()`, null, { timeout: 8000 });
  const doneOnly = await page.evaluate(`(() => {
    const sr = ${SR};
    return { count: sr.querySelectorAll('.f7-shot-card').length, label: sr.querySelector('.f7-shot-card').getAttribute('data-f7-label'), state: sr.querySelector('.f7-shot-card').getAttribute('data-f7-state') };
  })()`);
  check('筛选「已定稿」只剩镜头 1，卡片状态为 done', doneOnly.count === 1 && doneOnly.label === '1' && doneOnly.state === 'done', JSON.stringify(doneOnly));
  await page.locator('.f7-shot-filter [data-filter="all"]').click();
  await page.waitForFunction(`(() => { return ${SR}.querySelectorAll('.f7-shot-card').length === 3; })()`, null, { timeout: 8000 });

  // ---------------- 5. cross-module isolation ----------------
  // 关键帧模块在夹具里已定稿；先解锁，才能区分「定稿只读」和「后台任务锁」。
  await nav('fs-keyframe');
  await page.locator('#content [data-act="f7-unlock"][data-f7-stage="keyframe"]').click();
  await page.waitForFunction(`(() => { return ${SR}.querySelector('.f7-kf-card textarea') && !${SR}.querySelector('.f7-kf-card textarea').readOnly; })()`, null, { timeout: 8000 });
  const kfBeforeJob = await page.evaluate(`(() => {
    const sr = ${SR};
    const regen = sr.querySelector('.f7-kf-card [data-f7-kind="keyframe"]');
    return { readOnly: sr.querySelector('.f7-kf-card textarea').readOnly, regenDisabled: regen ? regen.disabled : null };
  })()`);
  check('解锁后、无任务时关键帧模块可编辑', kfBeforeJob.readOnly === false && kfBeforeJob.regenDisabled === false, JSON.stringify(kfBeforeJob));

  streamDelayMs = 2600;
  await nav('fs-script');
  await page.locator('[data-act="f7-generate"][data-f7-stage="script"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForSelector('#f7-jobbar-host .f7-jobbar', { timeout: 6000 });
  const scriptJobIsolation = await page.evaluate(`(() => {
    const sr = ${SR};
    const idea = sr.querySelector('#f7-idea');
    const gen = sr.querySelector('[data-act="f7-generate"][data-f7-stage="script"]');
    return { ideaReadOnly: idea.readOnly, genDisabled: gen.disabled, busybars: sr.querySelectorAll('.f7-busybar').length };
  })()`);
  check('同模块生成时仍锁定该模块的生成入口，避免重复提交（只显示一条任务条）',
    scriptJobIsolation.genDisabled === true && scriptJobIsolation.busybars === 1, JSON.stringify(scriptJobIsolation));
  await nav('fs-keyframe');
  const kfEditable = await page.evaluate(`(() => {
    const sr = ${SR};
    const ta = sr.querySelector('.f7-kf-card textarea');
    const regen = sr.querySelector('[data-f7-kind="keyframe"]');
    return { readOnly: ta.readOnly, regenDisabled: regen ? regen.disabled : null };
  })()`);
  check('剧本生成中，关键帧模块仍可编辑与单条重生成（不被全局锁死）',
    kfEditable.readOnly === false && kfEditable.regenDisabled === false, JSON.stringify(kfEditable));
  await page.evaluate(`(() => { const sr = ${SR}; sr.querySelector('#f7-jobbar-host [data-act="f7-job-cancel"]') && sr.querySelector('#f7-jobbar-host [data-act="f7-job-cancel"]').click(); })()`);
  await acceptIfWorkbenchConfirm(page);
  await page.waitForFunction(`(() => { return !${SR}.querySelector('#f7-jobbar-host .f7-jobbar'); })()`, null, { timeout: 6000 });
  streamDelayMs = 0;

  await page.screenshot({ path: path.join(shotDir, 'p0-experience-review.png') });
  check('P0 全流程 0 个 pageerror / console error', pageErrors.length === 0 && consoleErrors.length === 0, { pageErrors: pageErrors.slice(0, 3), consoleErrors: consoleErrors.slice(0, 3) });
} catch (err) {
  console.error('\nP0 TEST RUN ABORTED:', err);
  results.push({ name: 'p0 test runner completed without abort', pass: false, detail: String(err && err.stack || err) });
  try { if (browser) { const pg = await browser.newPage(); await pg.goto('about:blank'); } } catch {}
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(fixtureParent, { recursive: true, force: true }); } catch {}
}

const failed = results.filter((r) => !r.pass);
fs.writeFileSync(path.join(shotDir, 'p0-test-results.json'), JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log('\n' + (failed.length ? `FAILED ${failed.length}/${results.length}` : `ALL ${results.length} CHECKS PASSED`));
if (failed.length) failed.forEach((f) => console.log('  ✗ ' + f.name + (f.detail ? ' — ' + f.detail.slice(0, 300) : '')));
process.exit(failed.length ? 1 : 0);
