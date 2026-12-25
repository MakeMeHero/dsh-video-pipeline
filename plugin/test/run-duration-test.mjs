#!/usr/bin/env node
/**
 * Regression test: storyboard shot count and per-shot durations follow shot
 * content rather than strict 5s slicing. Target duration is a reference with an
 * allowed 0-5s overshoot; the plugin must not merge shots or rescale durations.
 *
 * Uses the real built client, real host.js handler and real flow7.js logic; only
 * ctx.llm.stream is replaced with a deterministic model returning non-uniform shots.
 *
 * Run: node plugin/test/run-duration-test.mjs
 * Optional env: PLAYWRIGHT_PACKAGE_DIR, CHROMIUM_EXECUTABLE_PATH
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..');
const workspace = path.resolve(pluginDir, '..');
const shotDir = path.join(workspace, '.impeccable', 'review');
fs.mkdirSync(shotDir, { recursive: true });

function loadChromium() {
  const require = createRequire(import.meta.url);
  const candidates = [
    process.env.PLAYWRIGHT_PACKAGE_DIR,
    'C:/Users/xingchen.li/Documents/Codex/2026-12-17/html/work/node_modules/playwright-core',
    'playwright-core',
    'playwright'
  ].filter(Boolean);
  for (const c of candidates) {
    try { return require(c).chromium; } catch {}
  }
  throw new Error('未找到 Playwright：请设置 PLAYWRIGHT_PACKAGE_DIR');
}

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-dur-profile-'));
process.env.DSH_PROFILE_DIR = tmpProfile;
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-dur-project-'));

let browser;
let server;
const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail === undefined || detail === '' ? '' : ' — ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400)));
}

try {
  const flow7 = await import(pathToFileURL(path.join(pluginDir, 'lib', 'flow7.js')).href);
  const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
  for (const d of ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品']) {
    fs.mkdirSync(path.join(fixtureRoot, d), { recursive: true });
  }

  check('归一化不再按 5 秒推算合并镜头或缩放秒数',
    (() => {
      const r = flow7.normalizeStageResult('storyboard', {
        globalStyle: '日系二维手绘暖色胶片风',
        shots: [4, 7, 3, '6秒'].map((dur, i) => ({ label: String(i + 1), dur, combined: '景别与运镜：固定中景\n画面与角色动作：动作' + i + '\n转场：硬切', sound: '声' + i }))
      }, { duration: 5 });
      return r.shots.length === 4 && r.shots.map((s) => s.dur).join(',') === '4,7,3,6';
    })());

  let mockDurs = [4, 7, 3];
  const llmCalls = [];
  const mockLlm = {
    stream(opts) {
      const user = (opts.messages && opts.messages[0] && opts.messages[0].content && opts.messages[0].content[0] && opts.messages[0].content[0].text) || '';
      llmCalls.push({ system: opts.system || '', user });
      const payload = {
        globalStyle: '日系二维手绘，暖色胶片质感，16:9', aspect: '16:9',
        shots: mockDurs.map((d, i) => ({
          label: String(i + 1), dur: String(d),
          combined: '景别与运镜：固定中景\n画面与角色动作：角色A执行动作' + (i + 1) + '\n转场：硬切',
          sound: '角色A脚步声' + (i + 1)
        }))
      };
      if (opts.system.includes('[flow7-stage:keyframe]')) {
        payload.items = payload.shots.map((s) => ({ label: s.label, prompt: '首帧：' + s.combined, lastPrompt: '尾帧：' + s.combined }));
      } else if (opts.system.includes('[flow7-stage:shot]')) {
        payload.items = payload.shots.map((s) => ({ label: s.label, prompt: '视频提示词镜头' + s.label }));
      }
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
  proj.flow = { script: 'confirmed', charPrompts: 'confirmed', storyboard: 'draft', shotPrompts: 'draft' };
  proj.chars = proj.chars || []; proj.targetAspect = proj.targetAspect || '16:9'; proj.styleTags = proj.styleTags || [];
  await fetch(base + '/video-workbench/api/state', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      version: 1, skin: 'paper', projectId: proj.id, lastLocalProjectId: proj.id, view: 'fs-storyboard', studioTab: 'video', selectedShotIdx: 0,
      projects: { [proj.id]: proj },
      flow7ByProject: {
        [proj.id]: {
          rootDir: proj.dir, idea: '女孩在窗边接住一缕阳光', duration: 30,
          scriptText: '女孩推开窗，看见金色阳光洒在窗台上的绿植上，她伸手接住落在叶片上的光斑，微笑起来。',
          globalStyle: '日系二维手绘，暖色胶片', aspect: '16:9',
          charPrompts: [{ key: 'A', name: '女孩', prompt: '短发女孩，白衬衫' }], characters: [],
          storyboard: [], keyframes: [], shotPrompts: [], shotDone: {}, soundBgm: '', soundCues: [],
          ver: { script: 1, char: 1, storyboard: 1, keyframe: 1 }, builtVer: { char: 0, storyboard: 0, keyframe: 0, shot: 0 },
          done: { script: true, char: true, storyboard: false, keyframe: false, shot: false, sound: false, final: false }
        }
      }
    })
  });

  const chromium = loadChromium();
  const exe = process.env.CHROMIUM_EXECUTABLE_PATH || (fs.existsSync('C:/Users/xingchen.li/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe') ? 'C:/Users/xingchen.li/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe' : undefined);
  browser = await chromium.launch({ headless: true, executablePath: exe });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  const pageErrors = [], consoleErrors = [], writeResponses = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', (r) => {
    if (r.url().includes('/api/flow7/write')) r.text().then((t) => writeResponses.push(t)).catch(() => {});
  });

  const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
  const readBoard = () => page.evaluate(`(() => {
    const sr = ${SR};
    const rows = Array.from(sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)'));
    const h = sr.querySelector('.f7-scriptboard-card h3');
    return {
      count: rows.length,
      durs: rows.map((r) => r.querySelector('[data-f7="sbDur"]').value),
      labels: rows.map((r) => r.getAttribute('data-f7-label')),
      head: h ? h.textContent.trim() : '',
      busy: !!sr.querySelector('.f7-busybar'),
      errorText: (sr.querySelector('.f7-error') || {}).textContent || ''
    };
  })()`);

  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#pipeline-bar [data-view="fs-script"]')`, null, { timeout: 15000 });
  await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="fs-script"]').click(); })()`);
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('[data-f7="durationInput"]')`, null, { timeout: 15000 });

  // Set 5s via real UI input on script page
  await page.locator('[data-f7="durationInput"]').fill('5');
  await page.locator('[data-f7="durationInput"]').dispatchEvent('change');
  await page.evaluate(`(() => {
    const btn = ${SR}.querySelector('#pipeline-bar [data-view="fs-storyboard"]');
    btn.click();
  })()`);
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('[data-act="f7-regen"][data-f7-stage="storyboard"]')`);
  await page.locator('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]').click();
  await page.waitForFunction(`!!(${SR}) && ${SR}.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)').length === 3 && !${SR}.querySelector('.f7-busybar')`, null, { timeout: 20000 });
  await page.waitForTimeout(500);
  const b5 = await readBoard();
  await page.locator('[data-act="f7-confirm"][data-f7-stage="storyboard"]').click();
  await page.waitForTimeout(1500);
  const diskPath5 = path.join(fixtureRoot, '03.脚本', '分镜脚本.md');
  const disk5 = fs.existsSync(diskPath5) ? flow7.parseStageContent('storyboard', fs.readFileSync(diskPath5, 'utf8')).storyboardShots : [];
  check('UI 设置 5 秒后生成脚本：模型按镜头长短返回 3 镜 [4,7,3]，页面保留 3 镜原秒数不合并、标题合计一致',
    b5.count === 3 && b5.durs.join() === '4,7,3' && b5.head.includes('3 镜') && b5.head.includes('合计 14s / 目标 5s'),
    b5);
  check('5 秒参考分镜落盘 03.脚本/分镜脚本.md 保留 3 行与原秒数',
    disk5.length === 3 && disk5.map((r) => String(r.dur)).join(',') === '4,7,3', JSON.stringify({ disk: disk5.map((r) => ({ label: r.label, dur: r.dur })), writeResponses }));
  const sbCalls5 = llmCalls.filter((c) => c.system.includes('[flow7-stage:storyboard]'));
  check('5 秒生成请求把 5 秒作为参考值并说明 0–5 秒浮动与不固定镜数（非硬约束、非每镜 5 秒等分）',
    sbCalls5.length > 0 && sbCalls5.every((c) => c.system.includes('参考总时长约 5 秒') && c.system.includes('0–5 秒') && c.user.includes('参考总时长：约 5 秒') && !c.system.includes('必须正好拆成') && !c.system.includes('按每镜约 5 秒由总时长推算')));

  // Change duration to 10s and regenerate
  mockDurs = [7, 4, 3];
  await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="fs-script"]').click(); })()`);
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('[data-f7="durationInput"]')`);
  await page.locator('[data-f7="durationInput"]').fill('10');
  await page.locator('[data-f7="durationInput"]').dispatchEvent('change');
  await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="fs-storyboard"]').click(); })()`);
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]')`);
  const callsBefore10 = llmCalls.length;
  await page.locator('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]').click();
  await page.waitForFunction(`(() => { const sr = ${SR}; return sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)').length === 3 && !sr.querySelector('.f7-busybar') && sr.querySelector('[data-f7="sbDur"]').value === '7'; })()`, null, { timeout: 20000 });
  await page.waitForTimeout(500);
  const b10 = await readBoard();
  const sum10 = b10.durs.reduce((a, d) => a + Number(d), 0);
  check('改为 10 秒后重新生成：保留模型给的 3 镜与秒数 [7,4,3]（总和 14 落在 10–15 区间），不被改写成 2 镜',
    b10.count === 3 && b10.durs.join() === '7,4,3' && sum10 === 14 && b10.head.includes('3 镜') && b10.head.includes('合计 14s / 目标 10s'), b10);
  check('10 秒模型请求包含参考总时长 10 秒与 10–15 秒区间、不限制固定镜数',
    llmCalls.slice(callsBefore10).some((c) => c.user.includes('参考总时长：约 10 秒') && c.user.includes('10–15 秒') && !c.user.includes('正好') && c.system.includes('不固定分镜数量')));

await page.screenshot({ path: path.join(shotDir, 'duration-consistency-storyboard.png') });
  const bodyText = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.textContent);
  check('全程无页面错误、控制台错误及应用内模型报错提示',
    pageErrors.length === 0 && consoleErrors.length === 0 && !bodyText.includes('模型请求失败') && !bodyText.includes('定稿未完成'),
    { pageErrors, consoleErrors, snippets: (bodyText.match(/.{0,60}(模型请求失败|定稿未完成).{0,80}/g)||[]) });
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(fixtureRoot, { recursive: true, force: true }); } catch {}
}
const failed = results.filter((r) => !r.pass);
console.log('\n' + (failed.length ? `FAILED ${failed.length}/${results.length}` : `ALL ${results.length} CHECKS PASSED`));
process.exit(failed.length ? 1 : 0);
