#!/usr/bin/env node
/**
 * Step 3 + 3b feedback & safety regression:
 *  - Toast XSS safety (textContent rendering of untrusted model/provider errors)
 *  - A-10 / S-13 content-specific copy toast & clean Jianying effect name copy (hard cut has no copy button)
 *  - S-17 background job failure while on another module shows module-named toast + 去查看 + inline error bar
 *  - S-06 upstream confirm succeeded + downstream auto-generate failed: honest toast, no "定稿未完成"/"下一模块",
 *    action button jumps to downstream with inline retry hint and accurate empty-state guidance
 *  - S-03 continuous review 定稿 afterFn: updates dialog progress/status/button; autoNext on jumps next undone, off stays
 *  - Unified workbench confirm dialog (#dlg-f7-confirm) instead of native confirm
 *  - S-14 unbind asks first (explains move to inbox), cancel keeps binding/file, confirm moves without double toast
 *
 * Run: node plugin/test/run-step3-feedback-test.mjs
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
const shotDir = path.join(workspace, '.copy-audit-evidence');
fs.mkdirSync(shotDir, { recursive: true });

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-step3-prof-'));
process.env.DSH_PROFILE_DIR = tmpProfile;
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-step3-proj-'));
let fixtureRootB = null;

const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail === undefined ? '' : String(typeof detail === 'string' ? detail : JSON.stringify(detail)) });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail === undefined || detail === '' ? '' : ' — ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 420)));
}

const SCRIPT_TXT = '雨夜霓虹小巷，林晚撑黑伞走进画面深处，听见远处隐约钟声。';
const SHOT_1 = '【角色A】撑黑伞站在巷口，霓虹倒映积水';
const SHOT_2 = '镜头2：近景推进，雨水顺着伞沿滴落';
const SHOT_3 = '镜头3：远景拉远，街灯渐暗';
const SB_COMBINED = '景别与运镜：中景固定\n画面与角色动作：林晚撑黑伞走入巷口\n转场：硬切';

for (const d of ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱']) {
  fs.mkdirSync(path.join(fixtureRoot, d), { recursive: true });
}
fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), SCRIPT_TXT, 'utf8');
fs.writeFileSync(path.join(fixtureRoot, '05.分镜', '分镜提示词.md'), `## 镜头 1\n${SHOT_1}\n\n## 镜头 2\n${SHOT_2}\n\n## 镜头 3\n${SHOT_3}\n`, 'utf8');

const flow7 = await import(pathToFileURL(path.join(pluginDir, 'lib', 'flow7.js')).href);
const flow7StateSeed = {
  rootDir: fs.realpathSync(fixtureRoot), idea: '雨夜霓虹短巷悬疑氛围', duration: 15,
  scriptText: SCRIPT_TXT, globalStyle: '冷青霓虹与暖黄路灯对比', aspect: '16:9',
  characters: [], charPrompts: [{ key: 'A', name: '林晚', prompt: '林晚全身定妆照，黑色短发，纯色背景', edited: false }],
  storyboard: [{ label: '1', dur: '5', combined: SB_COMBINED, sound: '雨声', jianyingTransition: '剪映「叠化」· 0.4秒 — 氛围延续' },
    { label: '2', dur: '4', combined: SB_COMBINED, sound: '脚步', jianyingTransition: '硬切（剪映直接拼接，不加转场特效）' },
    { label: '3', dur: '5', combined: SB_COMBINED, sound: '钟声', jianyingTransition: '硬切' }],
  keyframes: [{ label: '1', prompt: '首帧1', lastPrompt: '' }, { label: '2', prompt: '首帧2', lastPrompt: '' }, { label: '3', prompt: '首帧3', lastPrompt: '' }],
  shotPrompts: [{ label: '1', prompt: SHOT_1 }, { label: '2', prompt: SHOT_2 }, { label: '3', prompt: SHOT_3 }],
  shotDone: { '2': true, '3': true }, soundBgm: '', soundCues: [],
  done: { script: false, char: false, storyboard: false, keyframe: false, shot: false, sound: false, final: false },
  ver: { script: 1, char: 1, storyboard: 1, keyframe: 1 }, builtVer: { char: 1, storyboard: 1, keyframe: 1, shot: 1 }
};
// Persist storyboard markdown with the official serializer so disk hydrate keeps 3 rows.
if (typeof flow7.serializeStageContent === 'function') {
  fs.writeFileSync(path.join(fixtureRoot, '03.脚本', '分镜脚本.md'), flow7.serializeStageContent('storyboard', { globalStyle: flow7StateSeed.globalStyle, aspect: '16:9', storyboard: flow7StateSeed.storyboard, shots: flow7StateSeed.storyboard }), 'utf8');
} else {
  fs.writeFileSync(path.join(fixtureRoot, '03.脚本', '分镜脚本.md'), flow7.serializeFlow7Stage('storyboard', flow7StateSeed), 'utf8');
}

// Mock LLM: behavior map keyed by stage ('script'|'storyboard'|...).
const behavior = {};
const llmCalls = [];
const mockLlm = {
  stream(opts) {
    const stage = ['script', 'char', 'storyboard', 'keyframe', 'shot', 'sound'].find((s) => String(opts.system || '').includes('[flow7-stage:' + s + ']')) || '';
    llmCalls.push({ stage, sys: String(opts.system || '') });
    const b = behavior[stage] || { kind: 'ok' };
    const callOpts = opts;
    return (async function* () {
      if (b.delayMs) await new Promise((r) => setTimeout(r, b.delayMs));
      if (callOpts.signal && callOpts.signal.aborted) throw new Error('aborted');
      if (b.kind === 'streamError') {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: b.message || '远端模型错误', code: b.code || 'UPSTREAM_ERR' } } };
        return;
      }
      let payload;
      if (b.kind === 'customJson') payload = b.json;
      else if (stage === 'char') payload = { items: [{ key: 'A', name: '林晚', prompt: '林晚全身定妆，黑色短发，白色雨衣，纯色背景' }] };
      else if (stage === 'storyboard') payload = { globalStyle: '冷青霓虹', shots: [{ dur: '5', shotSize: '中景', camera: '固定', desc: '女孩走入巷口', transition: '硬切', sound: '雨声' }] };
      else if (stage === 'keyframe') payload = { items: flow7StateSeed.keyframes.map((k) => ({ label: k.label, prompt: k.prompt + '-新', lastPrompt: '尾帧' })) };
      else if (stage === 'shot') payload = { items: flow7StateSeed.shotPrompts.map((s) => ({ label: s.label, prompt: s.prompt + '-新' })) };
      else payload = { scriptText: '新剧本：林晚收起黑伞走进光亮处。' };
      yield { type: 'text-delta', text: '```json\n' + JSON.stringify(payload) + '\n```' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  }
};

let browser, server, page;
const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
const pageErrors = [];
const consoleErrors = [];
const nativeDialogs = [];

async function nav(view) {
  await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="${view}"]').click(); })()`);
  await page.waitForFunction(`!!(${SR}) && ${SR}.querySelector('.vs-root').getAttribute('data-view') === '${view}'`, null, { timeout: 12000 });
  await page.waitForTimeout(120);
}

try {
  const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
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
      view: 'fs-shot', studioTab: 'video', selectedShotIdx: 0,
      projects: { [proj.id]: proj }, flow7ByProject: { [proj.id]: flow7StateSeed }
    })
  });

  browser = await launchChromium({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 940 }, permissions: ['clipboard-read', 'clipboard-write'] });
  page = await context.newPage();
  page.on('dialog', (d) => { nativeDialogs.push(d.type() + ':' + d.message()); d.accept().catch(() => {}); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('status of 502') && !m.text().includes('Failed to load resource')) consoleErrors.push(m.text()); });

  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#pipeline-bar [data-view="fs-shot"]')`, null, { timeout: 15000 });
  await nav('fs-shot');
  await page.waitForFunction(`!!(${SR}.querySelector('.f7-shot-card textarea') && ${SR}.querySelector('.f7-shot-card textarea').value.length > 3)`, null, { timeout: 10000 });
  // Deterministic clipboard capture (navigator.clipboard still records, and toast verified).
  await page.evaluate(() => { window.__copiedTexts = []; navigator.clipboard.writeText = (t) => { window.__copiedTexts.push(String(t)); return Promise.resolve(); }; });

  // ---------------- A-10 / S-13 copy specificity ----------------
  await page.locator('[data-act="f7-copy"][data-f7-copy="jianying:1"]').click();
  await page.waitForFunction(`(() => { const t=${SR}.querySelector('#toast-wrap').textContent; return t.includes('已复制转场特效名'); })()`, null, { timeout: 5000 });
  const jyCopy = await page.evaluate(() => ({ copied: window.__copiedTexts[window.__copiedTexts.length - 1], toast: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent, hardCutBtns: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-shot-card[data-f7-label="2"] .f7-jianying-copy').length, btnLabel: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7-copy="jianying:1"]').textContent.trim() }));
  check('S-13/A-10 剪映「复制特效名」只复制「叠化」并给专用剪映搜索 toast；硬切无复制按钮',
    jyCopy.copied === '叠化' && jyCopy.toast.includes('已复制转场特效名「叠化」，可在剪映「转场」面板粘贴搜索') && jyCopy.hardCutBtns === 0 && jyCopy.btnLabel === '复制特效名', JSON.stringify(jyCopy));

  await page.locator('.f7-shot-card[data-f7-label="1"] [data-f7-copy="shot:1"]').first().click();
  await page.waitForFunction(`(() => { const ts=${SR}.querySelectorAll('#toast-wrap .toast'); return Array.from(ts).some(t=>t.textContent.includes('已复制镜头 1 分镜提示词')); })()`, null, { timeout: 5000 });
  const shotCopy = await page.evaluate(() => ({ copied: window.__copiedTexts[window.__copiedTexts.length - 1], toast: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent }));
  check('A-10 复制分镜提示词 toast 写明镜头与角色代号参考图提醒（不再统一说「粘贴到外部平台」）',
    shotCopy.copied === SHOT_1 && shotCopy.toast.includes('已复制镜头 1 分镜提示词') && shotCopy.toast.includes('【角色代号】') && !shotCopy.toast.includes('粘贴到外部平台'), JSON.stringify(shotCopy));

  // ---------------- Toast XSS safety via real failing model error ----------------
  const xssPayload = '<img src=x onerror="window.__pwned=1">模型服务异常';
  behavior.storyboard = { kind: 'streamError', message: xssPayload, code: 'UPSTREAM_XSS' };
  await nav('fs-storyboard');
  await page.locator('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]').click();
  const regenDlg = await acceptWorkbenchConfirm(page);
  check('重新生成覆盖确认使用工作台内 <dialog>（标题/动作按钮明确，不弹原生 window.confirm）',
    nativeDialogs.length === 0 && regenDlg.title.includes('重新生成') && regenDlg.ok === '重新生成', JSON.stringify(regenDlg));
  await page.waitForFunction(`(() => { const ts = Array.from(${SR}.querySelectorAll('#toast-wrap .toast')); return ts.some(t => t.textContent.includes('<img src=x')); })()`, null, { timeout: 10000 });
  const xssCheck = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const t = Array.from(sr.querySelectorAll('#toast-wrap .toast')).find((el) => el.textContent.includes('<img src=x'));
    return { htmlCount: t.querySelectorAll('.toast-msg img, .toast-msg svg, .toast-msg script').length, pwned: window.__pwned || 0, text: t.textContent, role: t.getAttribute('role'), hasClose: !!t.querySelector('.f7-toast-close'), errBarImgs: sr.querySelectorAll('.f7-errorbar img, .f7-errorbar svg').length };
  });
  check('S-09/toast 防注入：含 <img onerror> 的报错以纯文本展示、绝不生成 HTML 节点或执行脚本，且警告 toast 带关闭按钮',
    xssCheck.htmlCount === 0 && xssCheck.pwned === 0 && xssCheck.role === 'alert' && xssCheck.hasClose, JSON.stringify(xssCheck));

  // ---------------- S-17 background job failure while on another module ----------------
  behavior.storyboard = { kind: 'streamError', message: 'HTTP 502 Bad Gateway from provider', delayMs: 1400, code: 'BAD_GATEWAY' };
  const callsBeforeBg = llmCalls.length;
  await page.locator('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForSelector('.f7-jobbar', { timeout: 6000 });
  await nav('fs-script'); // leave while job running
  await page.waitForFunction(`(() => { const t=${SR}.querySelector('#toast-wrap').textContent; return t.includes('「脚本」生成失败'); })()`, null, { timeout: 12000 });
  const bgFail = await page.evaluate(() => ({ toast: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent, hasGoto: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('#toast-wrap button')).some((b) => b.textContent === '去查看'), view: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-view') }));
  check('S-17 切到其他模块后后台任务失败：弹带模块名的失败 toast（HTTP 502 已翻译为中文说明）并附「去查看」',
    bgFail.view === 'fs-script' && bgFail.toast.includes('「脚本」生成失败') && bgFail.toast.includes('模型服务网关异常') && !bgFail.toast.includes('HTTP 502') && bgFail.hasGoto && llmCalls.length > callsBeforeBg, JSON.stringify(bgFail));
  await page.evaluate(`(() => { const btns = Array.from(${SR}.querySelectorAll('#toast-wrap button')); const b = btns.find(x => x.textContent === '去查看'); if (b) b.click(); })()`);
  await page.waitForFunction(`(() => ${SR}.querySelector('.vs-root').getAttribute('data-view') === 'fs-storyboard' && !!${SR}.querySelector('.f7-errorbar'))()`, null, { timeout: 5000 });
  const bgErrBar = await page.evaluate(() => ({ text: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-errorbar').textContent, rows: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-script-row:not(.f7-script-thead)').length }));
  check('S-17 点失败 toast「去查看」直达原任务模块，看到内联错误条且原有脚本内容未被破坏',
    bgErrBar.text.includes('模型服务网关异常') && bgErrBar.rows === 3, JSON.stringify(bgErrBar));

  // ---------------- S-06 upstream done, downstream auto-gen failed ----------------
  // Use an independent clean project B whose char module is genuinely empty.
  behavior.storyboard = { kind: 'ok' };
  behavior.char = { kind: 'streamError', message: 'HTTP 500 Internal Server Error', code: 'CHAR_FAIL' };
  fixtureRootB = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-step3-projB-'));
  for (const d of ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱']) fs.mkdirSync(path.join(fixtureRootB, d), { recursive: true });
  fs.writeFileSync(path.join(fixtureRootB, '01.剧本', '剧本.md'), SCRIPT_TXT, 'utf8');
  const openB = await (await fetch(base + '/video-workbench/api/folder/open', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: fixtureRootB })
  })).json();
  const projB = openB.project;
  projB.external = true; projB.dreamRoot = projB.dir; projB.flow7Structured = true;
  projB.chars = projB.chars || []; projB.targetAspect = projB.targetAspect || '16:9'; projB.styleTags = projB.styleTags || [];
  await page.evaluate(async ({ idA, pB, curProj }) => {
    // Write both projects into bridge state via host API and reload so B opens cleanly.
    await fetch('/video-workbench/api/state', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, projectId: pB.id, lastLocalProjectId: pB.id, view: 'fs-script', projects: { [idA]: curProj, [pB.id]: pB } })
    });
  }, { idA: proj.id, pB: projB, curProj: proj });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#pipeline-bar [data-view="fs-script"]')`, null, { timeout: 15000 });
  await nav('fs-script');
  await page.waitForFunction(`(() => { const ta=${SR}.querySelector('#f7-script-text'); return ta && ta.value.includes('林晚'); })()`, null, { timeout: 10000 });
  await page.evaluate(() => { navigator.clipboard.writeText = (t) => { (window.__copiedTexts = window.__copiedTexts || []).push(String(t)); return Promise.resolve(); }; });
  await page.locator('[data-act="f7-confirm"][data-f7-stage="script"]').click();
  await page.waitForFunction(`(() => { const t=${SR}.querySelector('#toast-wrap').textContent; return t.includes('剧本已定稿并保存，但自动生成「角色」失败'); })()`, null, { timeout: 12000 });
  const s06 = await page.evaluate(() => ({
    toastText: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent,
    scriptDone: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-statusbar[data-f7-stage="script"]').classList.contains('f7-state-done'),
    scriptReadonly: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#f7-script-text').readOnly,
    hasAction: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('#toast-wrap button')).some((b) => b.textContent.includes('前往「角色」'))
  }));
  check('S-06 上游已定稿但自动下游失败：剧本保持「已定稿 · 只读」，toast 如实写「已定稿并保存，但自动生成角色失败」而非「定稿未完成」',
    s06.scriptDone && s06.scriptReadonly && s06.toastText.includes('剧本已定稿并保存，但自动生成「角色」失败') && !s06.toastText.includes('定稿未完成') && !s06.toastText.includes('下一模块') && s06.hasAction, JSON.stringify(s06));
  await page.screenshot({ path: path.join(shotDir, 'fixed-step3-s06-upstream-done-downstream-fail.png') });
  await page.evaluate(`(() => { const b = Array.from(${SR}.querySelectorAll('#toast-wrap button')).find(x => x.textContent.includes('前往「角色」')); b && b.click(); })()`);
  await page.waitForFunction(`(() => ${SR}.querySelector('.vs-root').getAttribute('data-view') === 'fs-char' && !!${SR}.querySelector('.f7-errorbar'))()`, null, { timeout: 5000 });
  const s06CharPage = await page.evaluate(() => ({
    err: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-errorbar').textContent,
    emptyText: (document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-empty') || { textContent: '' }).textContent,
    pageHasNextMod: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#content').textContent.includes('下一模块')
  }));
  check('S-06 跳到角色页后错误条指引写本页真实按钮「生成角色提示词」，空状态不再让人点不存在的「剧本定稿」',
    s06CharPage.err.includes('生成角色提示词') && !s06CharPage.pageHasNextMod && !s06CharPage.emptyText.includes('点「剧本定稿」'), JSON.stringify(s06CharPage));

  behavior.char = { kind: 'ok' };
  await page.locator('.f7-empty [data-act="f7-regen"][data-f7-stage="char"], .f7-view-head [data-act="f7-regen"][data-f7-stage="char"]').first().click();
  await acceptIfWorkbenchConfirm(page);
  await page.waitForFunction(`(() => ${SR}.querySelectorAll('.f7-char-card textarea').length >= 1 && !${SR}.querySelector('.f7-busybar') && !${SR}.querySelector('#f7-jobbar-host .f7-jobbar'))()`, null, { timeout: 10000 });
  check('S-06 失败后按指引在角色页重生成角色成功（恢复链路通畅）', true);

  // ---------------- B-56 chained auto-generation: job bar, input lock, cancel ----------------
  await nav('fs-storyboard');
  await page.waitForFunction(`(() => !!${SR}.querySelector('[data-f7="globalStyle"]'))()`, null, { timeout: 8000 });
  const gsPh = await page.evaluate(`(() => ${SR}.querySelector('[data-f7="globalStyle"]').getAttribute('placeholder') || '')()`);
  check('B-32 全局风格 placeholder 指引单条「按要求改写」，不再笼统指引「重新生成」',
    gsPh.includes('按要求改写') && !gsPh.includes('单独点「重新生成」'), gsPh);

  // Ensure downstream 脚本 module has NO combined text so chain auto-generation triggers
  // (flow7HasStageContent checks non-empty combined rows), while globalStyle box stays visible.
  await page.evaluate(`(() => {
    const tas = Array.from(${SR}.querySelectorAll('[data-f7="sbCombined"]'));
    tas.forEach((ta) => { ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); });
  })()`);
  await page.waitForTimeout(200);
  behavior.storyboard = { kind: 'ok', delayMs: 1800 };
  await nav('fs-char');
  await page.waitForFunction(`(() => { const b = ${SR}.querySelector('[data-act="f7-confirm"][data-f7-stage="char"]'); return b && !b.disabled; })()`, null, { timeout: 8000 });
  await page.locator('[data-act="f7-confirm"][data-f7-stage="char"]').click();
  await page.waitForSelector('#f7-jobbar-host .f7-jobbar[data-f7-job="storyboard"]', { timeout: 8000 });
  const chainJobInfo = await page.evaluate(`(() => {
    const bar = ${SR}.querySelector('#f7-jobbar-host .f7-jobbar');
    return { text: bar.textContent, hasCancel: !!bar.querySelector('[data-act="f7-job-cancel"]') };
  })()`);
  // Visit downstream module while chain generation is still running: globalStyle must be locked.
  await nav('fs-storyboard');
  const chainLock = await page.evaluate(`(() => {
    const ta = ${SR}.querySelector('[data-f7="globalStyle"]');
    const bar = ${SR}.querySelector('#f7-jobbar-host .f7-jobbar');
    return { exists: !!ta, readonly: !!(ta && ta.readOnly), jobStillRunning: !!bar };
  })()`);
  check('B-56 定稿链式自动生成显示带「取消生成」的任务条，生成期间目标模块输入框锁定为只读',
    chainJobInfo.hasCancel && chainJobInfo.text.includes('正在调用模型生成脚本') && chainLock.exists && chainLock.readonly && chainLock.jobStillRunning,
    JSON.stringify({ chainJobInfo, chainLock }));

  await page.evaluate(`(() => { ${SR}.querySelector('#toast-wrap').innerHTML = ''; })()`);
  await page.locator('#f7-jobbar-host .f7-job-cancel').click();
  await page.waitForFunction(`(() => !${SR}.querySelector('#f7-jobbar-host .f7-jobbar'))()`, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  const afterChainCancel = await page.evaluate(`(() => {
    const sr = ${SR};
    const ta = sr.querySelector('[data-f7="globalStyle"]');
    return {
      toasts: sr.querySelector('#toast-wrap').textContent,
      combinedNonEmpty: Array.from(sr.querySelectorAll('[data-f7="sbCombined"]')).filter((t) => String(t.value || '').trim()).length,
      taReadonly: ta ? ta.readOnly : null
    };
  })()`);
  check('B-56 链式生成可点「取消生成」中止：不误报「已自动生成脚本」，下游脚本行保持空且输入框恢复可编辑',
    afterChainCancel.combinedNonEmpty === 0 && afterChainCancel.taReadonly === false && !afterChainCancel.toasts.includes('已自动生成脚本') && afterChainCancel.toasts.includes('已取消'),
    JSON.stringify(afterChainCancel));
  behavior.storyboard = { kind: 'ok' };

  // ---------------- S-03 continuous review 定稿 afterFn ----------------
  // Switch back to project A via the project selector.
  await page.selectOption('#project-select', proj.id);
  await page.waitForFunction((id) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const sel = sr.querySelector('#project-select');
    return sel && sel.value === id && sr.querySelectorAll('.f7-shot-card').length >= 0;
  }, proj.id, { timeout: 10000 });
  await nav('fs-shot');
  await page.waitForFunction(`(() => ${SR}.querySelectorAll('.f7-shot-card').length === 3)`, null, { timeout: 8000 });
  await nav('fs-keyframe');
  await page.waitForFunction(`(() => !!${SR}.querySelector('[data-f7="lastKeyframePrompt"]'))()`, null, { timeout: 8000 });
  const kfPh = await page.evaluate(`(() => Array.from(${SR}.querySelectorAll('[data-f7="lastKeyframePrompt"]'))[0].getAttribute('placeholder') || '')()`);
  check('B-32 尾帧空框 placeholder 不再误导点上方整批「重新生成」，改为指引右侧「按要求改写」单独补写',
    kfPh.includes('右侧「按要求改写」单独补写') && !kfPh.includes('点上方') && !kfPh.includes('「重新生成」'), kfPh);
  await nav('fs-shot');
  for (const lbl of ['2', '3']) {
    const needConfirm = await page.evaluate((l) => {
      const card = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="' + l + '"]');
      return !!card.querySelector('[data-act="f7-confirm-shot"]');
    }, lbl);
    if (needConfirm) {
      await page.locator(`.f7-shot-card[data-f7-label="${lbl}"] [data-act="f7-confirm-shot"]`).click();
      await page.waitForFunction((l) => {
        const card = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="' + l + '"]');
        return !!card.querySelector('[data-act="f7-unlock-shot"]');
      }, lbl, { timeout: 8000 });
    }
  }
  await page.locator('.f7-shot-card[data-f7-label="1"] .f7-shot-review-btn').click();
  await page.waitForFunction(`(() => ${SR}.querySelector('#dlg-review').open)`, null, { timeout: 5000 });
  // Turn OFF autoNext (starts true).
  await page.locator('#dlg-review [data-act="f7-review-autonext"]').click();
  const autoNextOff = await page.evaluate(`(() => ${SR}.querySelector('#dlg-review [data-act="f7-review-autonext"]').getAttribute('aria-pressed'))()`);
  await page.locator('#dlg-review [data-act="f7-review-confirm"]').click();
  await page.waitForFunction(`(() => { const t=${SR}.querySelector('#dlg-review-progress'); return t && t.textContent.includes('3/3') && !!${SR}.querySelector('#dlg-review [data-act="f7-unlock-shot"]'); })()`, null, { timeout: 10000 });
  const revOff = await page.evaluate(() => ({
    title: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-review-title').textContent,
    progress: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-review-progress').textContent,
    meta: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-review-meta').textContent,
    hasConfirm: !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-review [data-act="f7-review-confirm"]'),
    hasUnlock: !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-review [data-act="f7-unlock-shot"]')
  }));
  check('S-03 关闭「播完自动下一镜」时在弹窗内定稿最后一镜：立即显示 3/3、「已定稿」与「解锁本镜」，不再停留过期「待审片」',
    autoNextOff === 'false' && revOff.title.includes('镜头 1') && revOff.progress.includes('3/3') && revOff.meta.includes('已定稿') && !revOff.meta.includes('待审片') && !revOff.hasConfirm && revOff.hasUnlock, JSON.stringify(revOff));
  await page.screenshot({ path: path.join(shotDir, 'fixed-step3-s03-review-confirmed.png') });

  // Turn autoNext back ON and verify jump to next undone shot after unlocking shots 1 & 2.
  await page.locator('#dlg-review [data-close-dlg="dlg-review"]').click();
  await page.waitForTimeout(200);
  await page.locator('.f7-shot-card[data-f7-label="1"] [data-act="f7-unlock-shot"]').click();
  await page.locator('.f7-shot-card[data-f7-label="2"] [data-act="f7-unlock-shot"]').click();
  await page.locator('.f7-shot-card[data-f7-label="1"] .f7-shot-review-btn').click();
  await page.waitForFunction(`(() => ${SR}.querySelector('#dlg-review').open)`, null, { timeout: 5000 });
  await page.locator('#dlg-review [data-act="f7-review-autonext"]').click(); // toggle back ON
  await page.locator('#dlg-review [data-act="f7-review-confirm"]').click();
  await page.waitForFunction(`(() => { const t=${SR}.querySelector('#dlg-review-title'); return t && t.textContent.includes('镜头 2'); })()`, null, { timeout: 10000 });
  const revOn = await page.evaluate(`(() => ({ title: ${SR}.querySelector('#dlg-review-title').textContent, progress: ${SR}.querySelector('#dlg-review-progress').textContent }))()`);
  check('S-03 开启「播完自动下一镜」时定稿镜头 1 后自动跳到下一未定稿镜头（镜头 2）且进度同步',
    revOn.title.includes('镜头 2') && revOn.progress.includes('2/3'), JSON.stringify(revOn));
  await page.locator('#dlg-review [data-close-dlg="dlg-review"]').click();
  await page.waitForTimeout(200);

  // ---------------- S-14 unbind confirm before moving file ----------------
  const upBuf = fs.readFileSync(path.join(pluginDir, 'assets', 'xmas-preview-1.mp4'));
  const upRes = await (await fetch(base + '/video-workbench/api/flow7/media/upload?' + new URLSearchParams({ rootDir: fixtureRoot, targetType: 'shot', targetKey: '1', slot: 'video', name: '外部导入镜头1.mp4' }).toString(), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: upBuf })).json();
  await page.locator('[data-act="f7-refresh-disk"]').first().click();
  await page.waitForFunction(`(() => !!${SR}.querySelector('.f7-shot-card[data-f7-label="1"] [data-act="f7-unbind-media"]'))()`, null, { timeout: 8000 });
  const unbindId = await page.evaluate(`(() => ${SR}.querySelector('.f7-shot-card[data-f7-label="1"] [data-act="f7-unbind-media"]').getAttribute('data-media-id'))()`);
  const relOfUploaded = (upRes.item && upRes.item.rel) || (upRes.manifest && upRes.manifest.items.find((it) => it.id === unbindId) && upRes.manifest.items.find((it) => it.id === unbindId).rel);
  const diskTargetAbs = path.join(fixtureRoot, relOfUploaded);

  // ---------------- B-69 review keyboard & toggle state ----------------
  await nav('fs-shot');
  await page.waitForFunction(`(() => !!${SR}.querySelector('.f7-shot-card[data-f7-label="1"] [data-act="f7-unbind-media"]'))()`, null, { timeout: 8000 });
  await page.locator('.f7-shot-card[data-f7-label="1"] .f7-shot-review-btn').click();
  await page.waitForFunction(`(() => { const sr=${SR}; const v=sr.querySelector('#dlg-review-video'); return sr.querySelector('#dlg-review').open && v && v.readyState >= 1; })()`, null, { timeout: 12000 });
  await page.evaluate(`(() => { const v = ${SR}.querySelector('#dlg-review-video'); if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); } })()`);
  await page.waitForFunction(`(() => { const v=${SR}.querySelector('#dlg-review-video'); return v && !v.paused; })()`, null, { timeout: 5000 });
  const revSwitchInit = await page.evaluate(`(() => {
    const b = ${SR}.querySelector('#dlg-review [data-act="f7-review-autonext"]');
    return { text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), hint: (${SR}.querySelector('.f7-rev-kbd-hint') || { textContent: '' }).textContent };
  })()`);
  await page.evaluate(`(() => { ${SR}.querySelector('#dlg-review [data-act="f7-unlock-shot"]').focus(); })()`);
  await page.keyboard.press(' ');
  await page.waitForFunction(`(() => { const v=${SR}.querySelector('#dlg-review-video'); return v && v.paused; })()`, null, { timeout: 3000 });
  const afterSpace1 = await page.evaluate(`(() => ({ stillDoneBtn: !!${SR}.querySelector('#dlg-review [data-act="f7-unlock-shot"]'), paused: ${SR}.querySelector('#dlg-review-video').paused }))()`);
  await page.keyboard.press(' ');
  await page.waitForFunction(`(() => { const v=${SR}.querySelector('#dlg-review-video'); return v && !v.paused; })()`, null, { timeout: 3000 });
  const afterSpace2Paused = await page.evaluate(`(() => ${SR}.querySelector('#dlg-review-video').paused)()`);
  check('B-69 空格可双向切换播放/暂停，且焦点在弹窗按钮上时按空格不会误触解锁/定稿',
    afterSpace1.paused && afterSpace1.stillDoneBtn && !afterSpace2Paused, JSON.stringify({ afterSpace1, afterSpace2Paused }));

  await page.locator('#dlg-review [data-act="f7-review-autonext"]').click();
  const autoNextOffText = await page.evaluate(`(() => { const b=${SR}.querySelector('#dlg-review [data-act="f7-review-autonext"]'); return { text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') }; })()`);
  await page.locator('#dlg-review [data-act="f7-review-autonext"]').click();
  check('B-69 「播完自动下一镜」开关可见文字与快捷键提示如实反映开/关状态',
    revSwitchInit.text.includes('播完自动下一镜：') && revSwitchInit.pressed === 'true' && autoNextOffText.text.includes('：关') && autoNextOffText.pressed === 'false' && revSwitchInit.hint.includes('空格') && revSwitchInit.hint.includes('←'),
    JSON.stringify({ revSwitchInit, autoNextOffText }));

  await page.evaluate(`(() => { const d = ${SR}.querySelector('#dlg-review'); d.setAttribute('tabindex', '-1'); d.focus(); })()`);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(`(() => ${SR}.querySelector('#dlg-review-title').textContent.includes('镜头 2'))()`, null, { timeout: 3000 });
  const inputArrowGuard = await page.evaluate(`(() => {
    const sr = ${SR};
    const inp = document.createElement('input');
    sr.querySelector('#dlg-review-meta').appendChild(inp);
    inp.focus();
    const before = sr.querySelector('#dlg-review-title').textContent;
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const after = sr.querySelector('#dlg-review-title').textContent;
    inp.remove();
    return { before, after };
  })()`);
  check('B-69 方向键在非输入控件上切镜，但在 INPUT 内不劫持方向键',
    inputArrowGuard.before.includes('镜头 2') && inputArrowGuard.after === inputArrowGuard.before, JSON.stringify(inputArrowGuard));
  await page.locator('#dlg-review [data-close-dlg="dlg-review"]').click();
  await page.waitForTimeout(250);

  await page.locator(`.f7-shot-card[data-f7-label="1"] [data-act="f7-unbind-media"][data-media-id="${unbindId}"]`).click();
  const unbindDlgInfo = await page.evaluate(() => ({ open: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-f7-confirm').open, body: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#f7-confirm-body').textContent, ok: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#f7-confirm-ok').textContent }));
  const fileStillThereBeforeChoice = fs.existsSync(diskTargetAbs);
  await acceptWorkbenchConfirm(page, { cancel: true });
  await page.waitForTimeout(400);
  const stillBoundAfterCancel = await page.evaluate((id) => !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-act="f7-unbind-media"][data-media-id="' + id + '"]'), unbindId);
  check('S-14 点「解绑」先弹工作台确认框说明移动规则；点「取消」时文件不动、绑定保留',
    unbindDlgInfo.open && unbindDlgInfo.body.includes('素材收件箱') && unbindDlgInfo.ok === '解绑' && fileStillThereBeforeChoice && stillBoundAfterCancel && fs.existsSync(diskTargetAbs), JSON.stringify(unbindDlgInfo));

  await page.evaluate(() => { document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').innerHTML = ''; });
  await page.locator(`.f7-shot-card[data-f7-label="1"] [data-act="f7-unbind-media"][data-media-id="${unbindId}"]`).click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction((id) => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-act="f7-unbind-media"][data-media-id="' + id + '"]'), unbindId, { timeout: 8000 });
  await page.waitForTimeout(800);
  const inboxRel = path.relative(path.join(fixtureRoot, '素材收件箱'), path.join(fixtureRoot, path.basename(diskTargetAbs)));
  const inboxHasMoved = fs.existsSync(path.join(fixtureRoot, '素材收件箱', path.basename(diskTargetAbs))) || fs.readdirSync(path.join(fixtureRoot, '素材收件箱')).some((n) => n.endsWith('.mp4'));
  const postToast = await page.evaluate(`(() => ${SR}.querySelector('#toast-wrap').textContent)()`);
  check('S-14 确认「解绑」后文件移入素材收件箱且只弹一条如实结果 toast（不夹杂「素材已更新」矛盾提示）',
    !fs.existsSync(diskTargetAbs) && inboxHasMoved && postToast.includes('已解除绑定并移入') && !postToast.includes('已重新扫描项目文件夹'), JSON.stringify({ inboxHasMoved, postToast: postToast.slice(0, 120) }));

  check('全流程 0 个原生 confirm/prompt 对话框（nativeDialogs 为空）', nativeDialogs.length === 0, JSON.stringify(nativeDialogs));
  check('全流程 0 个 pageerror', pageErrors.length === 0, JSON.stringify(pageErrors));
} catch (err) {
  check('runner completed without abort', false, String(err && err.stack || err));
  try {
    if (page) {
      const snap = await page.evaluate(() => {
        const sr = document.querySelector('[data-dsh-video-workbench]')?.shadowRoot;
        if (!sr) return { noSr: true };
        return {
          view: sr.querySelector('.vs-root')?.getAttribute('data-view'),
          selVal: sr.querySelector('#project-select')?.value,
          selOpts: Array.from(sr.querySelectorAll('#project-select option')).map((o) => o.value + ':' + o.textContent.trim()),
          cards: sr.querySelectorAll('.f7-shot-card').length,
          contentHead: (sr.querySelector('#content') || { textContent: '' }).textContent.slice(0, 300),
          toasts: sr.querySelector('#toast-wrap')?.textContent,
          openDlgs: Array.from(sr.querySelectorAll('dialog[open]')).map((d) => d.id)
        };
      });
      console.log('SNAPSHOT ON ABORT:', JSON.stringify(snap));
    }
  } catch (e2) { console.log('diag failed:', e2.message); }
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  try { fs.rmSync(fixtureRoot, { recursive: true, force: true }); } catch {}
  try { if (fixtureRootB) fs.rmSync(fixtureRootB, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
}

const failed = results.filter((r) => !r.pass);
console.log(failed.length ? ('\nFAILED ' + failed.length + ' / ' + results.length) : ('\nALL ' + results.length + ' CHECKS PASSED'));
process.exit(failed.length ? 1 : 0);
