#!/usr/bin/env node
/**
 * Regression test: a fresh workbench must not default to the bundled xmas/su demo
 * snapshots. It shows an honest empty workspace until the user selects a real folder.
 *
 * Boots the real built client through test/harness.html and the real host.js handler
 * in a temp DSH_PROFILE_DIR with a temp local project fixture, then drives Playwright.
 *
 * Run: node plugin/test/run-empty-default-test.mjs
 * Playwright resolution: env PLAYWRIGHT_PACKAGE_DIR (directory containing playwright's
 * package.json) or a normal `import('playwright')`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..');

async function loadPlaywright() {
  const dir = process.env.PLAYWRIGHT_PACKAGE_DIR;
  if (dir) return createRequire(path.join(path.resolve(dir), 'package.json'))('playwright');
  try { return await import('playwright'); } catch {}
  throw new Error('未找到 Playwright：请安装它，或设置 PLAYWRIGHT_PACKAGE_DIR 指向含 package.json 的 playwright 目录');
}

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-vs-nofolder-'));
process.env.DSH_PROFILE_DIR = tmpProfile;
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-vs-project-'));

let browser;
let server;
const results = [];
let checks = 0;
function check(name, cond, detail) {
  checks++;
  results.push({ name, pass: !!cond });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail === undefined || detail === '' ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)));
}

try {
  const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
  const { createHandler } = hostModule;
  const hostTest = hostModule.__test;

  for (const d of ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品']) {
    fs.mkdirSync(path.join(fixtureRoot, d), { recursive: true });
  }
  fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), '# 测试项目剧本\n\n这是用于验证空状态与本地项目选择的测试剧本。', 'utf8');
  const fixtureName = path.basename(fixtureRoot);

  const handler = createHandler({
    getLlm: () => null,
    getModelController: () => ({ async catalog() { return { default: null, groups: [], failures: [] }; } }),
    getModelSelection: () => null,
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

  const { chromium } = await loadPlaywright();
  browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

  const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
  const readUi = () => page.evaluate(`(() => {
    const sr = ${SR};
    const sel = sr.querySelector('#project-select');
    const root = sr.querySelector('.vs-root');
    const opts = sel ? Array.from(sel.options).map((o) => ({ value: o.value, text: o.textContent.trim(), disabled: o.disabled, selected: o.selected, placeholder: o.getAttribute('data-placeholder') === '1' })) : [];
    return {
      selectValue: sel ? sel.value : null,
      options: opts,
      hasEmpty: !!sr.querySelector('#content [data-f7-noprj]'),
      contentText: sr.querySelector('#content') ? sr.querySelector('#content').textContent.slice(0, 400) : '',
      pipelineHtml: sr.querySelector('#pipeline-bar') ? sr.querySelector('#pipeline-bar').innerHTML.trim().slice(0, 120) : '(missing)',
      pillsText: sr.querySelector('#project-pills') ? sr.querySelector('#project-pills').textContent.trim().slice(0, 120) : '',
      dataNoProject: root ? root.getAttribute('data-no-project') : null,
      dataExternal: root ? root.getAttribute('data-external') : null,
      pickLabel: sr.querySelector('#btn-folder-pick span:last-child') ? sr.querySelector('#btn-folder-pick span:last-child').textContent : '',
      dreamAria: sr.querySelector('#btn-start-dream') ? sr.querySelector('#btn-start-dream').getAttribute('aria-disabled') : null,
      scripts: sr.querySelectorAll('#f7-script-text').length
    };
  })()`);
  const getState = async () => (await (await fetch(base + '/video-workbench/api/state')).json()).state;
  const postState = async (s) => { const r = await fetch(base + '/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(s) }); return r.status; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitState(pred, ms = 8000) {
    const end = Date.now() + ms; let last = null;
    while (Date.now() < end) { last = await getState(); if (last && pred(last)) return last; await sleep(150); }
    throw new Error('state condition not reached: ' + JSON.stringify(last && { projectId: last.projectId, keys: Object.keys(last.projects || {}), flowKeys: Object.keys(last.flow7ByProject || {}) }));
  }
  const demoOptionTexts = ['今晚，把快乐拆开！', '算力之巅（第 1 集）'];
  const includesDemo = (u) => demoOptionTexts.some((t) => JSON.stringify(u).includes(t));

  // 1. Fresh profile: no built-in demo projects, honest empty state.
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#content [data-f7-noprj]')`, null, { timeout: 15000 });
  const fresh = await readUi();
  check('fresh boot shows the empty workspace, not a demo project page', fresh.hasEmpty && fresh.scripts === 0, { hasEmpty: fresh.hasEmpty, scripts: fresh.scripts });
  check('fresh dropdown has exactly one disabled placeholder "未选择文件夹" and no demo options',
    fresh.options.length === 1 && fresh.options[0].text === '未选择文件夹' && fresh.options[0].disabled && fresh.options[0].placeholder && fresh.selectValue === '',
    fresh.options);
  check('fresh boot contains no demo project names in dropdown or content', !includesDemo(fresh), fresh.contentText.slice(0, 120));
  check('fresh boot leaves pipeline & pills empty; folder controls are usable',
    fresh.pipelineHtml === '' && fresh.pillsText === '' && fresh.pickLabel === '选择文件夹' && fresh.dreamAria === 'true' && fresh.dataNoProject === '1' && fresh.dataExternal === '0',
    { pipeline: fresh.pipelineHtml, pills: fresh.pillsText, pickLabel: fresh.pickLabel, dreamAria: fresh.dreamAria, noProject: fresh.dataNoProject });
  const freshState = await waitState((s) => s && s.projectId === '' && s.projects && Object.keys(s.projects).length === 0);
  check('fresh saved state is cleaned: projectId empty, projects {} and flow7ByProject {}',
    Object.keys(freshState.projects).length === 0 && Object.keys(freshState.flow7ByProject || {}).length === 0,
    { id: freshState.projectId, keys: Object.keys(freshState.projects), fk: Object.keys(freshState.flow7ByProject || {}) });

  // 2. Picking a folder from the empty-state CTA loads only the real local project.
  hostTest.setExecFileImpl((file, args, opts, cb) => {
    const b64 = Buffer.from(fixtureRoot, 'utf8').toString('base64');
    setTimeout(() => cb(null, 'VW_DIR_B64:' + b64, ''), 15);
  });
  await page.evaluate(`(${SR}.querySelector('#content [data-act="folder-native-pick"]')).click()`);
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#content .f7-page:not([data-f7-noprj])')`, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  const chosen = await readUi();
  check('empty-state CTA picks the folder and opens the real local project',
    !chosen.hasEmpty && chosen.dataNoProject === null && chosen.dataExternal === '1' && chosen.options.length >= 1,
    { noProject: chosen.dataNoProject, external: chosen.dataExternal, options: chosen.options });
  check('after picking, dropdown lists only the real local project (no xmas/su demo options)',
    chosen.options.length === 1 && chosen.options[0].disabled !== true && chosen.options[0].text === fixtureName && chosen.selectValue === chosen.options[0].value && !includesDemo(chosen),
    chosen.options);
  const liveLocalId = chosen.selectValue;
  const st = await waitState((s) => s && s.projectId === liveLocalId && s.projects && s.projects[liveLocalId] && s.projects[liveLocalId].external === true && !s.projects.xmas && !s.projects.su);
  check('saved state now contains only the external local project and remembers it',
    Object.keys(st.projects).length === 1 && st.lastLocalProjectId === liveLocalId,
    { keys: Object.keys(st.projects), last: st.lastLocalProjectId });

  // 3. Reload restores the real local project (not a demo).
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#content .f7-page:not([data-f7-noprj])')`, null, { timeout: 15000 });
  await page.waitForTimeout(300);
  const restored = await readUi();
  check('reload restores the real local project and its single dropdown option',
    restored.selectValue === liveLocalId && restored.options.length === 1 && restored.options[0].text === fixtureName && !restored.hasEmpty,
    { value: restored.selectValue, options: restored.options, empty: restored.hasEmpty });

  // 4. Legacy state that still points at built-in demo snapshots migrates to the empty workspace.
  await postState({ version: 1, skin: 'paper', projectId: 'su', lastLocalProjectId: '', view: 'fs-script', studioTab: 'video', selectedShotIdx: 0,
    projects: { xmas: { id: 'xmas', name: '今晚，把快乐拆开！', dir: 'X:\\fake\\xmas', shots: [], chars: [] }, su: { id: 'su', name: '算力之巅（第 1 集）', dir: 'Y:\\fake\\su', shots: [], chars: [] } },
    flow7ByProject: { xmas: { scriptText: 'OLD DEMO XMAS TEXT', done: {} }, su: { scriptText: 'OLD DEMO SU TEXT', done: {} } } });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#content [data-f7-noprj]')`, null, { timeout: 15000 });
  const migrated = await readUi();
  check('old state pointing at built-in snapshots no longer surfaces demo projects',
    migrated.hasEmpty && migrated.options.length === 1 && migrated.options[0].text === '未选择文件夹' && migrated.selectValue === '' && !includesDemo(migrated) && !JSON.stringify(migrated).includes('OLD DEMO'),
    migrated.options);
  const migratedState = await waitState((s) => s && s.projectId === '' && Object.keys(s.projects || {}).length === 0 && Object.keys(s.flow7ByProject || {}).length === 0);
  check('migrated saved state drops stale demo snapshots & flow sections',
    Object.keys(migratedState.projects).length === 0 && Object.keys(migratedState.flow7ByProject || {}).length === 0,
    { keys: Object.keys(migratedState.projects), fk: Object.keys(migratedState.flow7ByProject || {}) });

  // 5. Local projects + leftover built-in snapshots → restore the last real local project only.
  const openRes = await (await fetch(base + '/video-workbench/api/folder/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: fixtureRoot }) })).json();
  const proj = openRes.project;
  proj.external = true; proj.dreamRoot = proj.dir;
  await postState({ version: 1, skin: 'paper', projectId: 'su', lastLocalProjectId: proj.id, view: 'fs-script', studioTab: 'video', selectedShotIdx: 0,
    projects: { [proj.id]: proj, xmas: { id: 'xmas', name: '今晚，把快乐拆开！', dir: 'X:\\fake\\xmas', shots: [], chars: [] }, su: { id: 'su', name: '算力之巅（第 1 集）', dir: 'Y:\\fake\\su', shots: [], chars: [] } },
    flow7ByProject: { xmas: { scriptText: 'OLD DEMO XMAS' }, su: { scriptText: 'OLD DEMO SU' } } });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(`!!(${SR}) && !!${SR}.querySelector('#content .f7-page:not([data-f7-noprj])')`, null, { timeout: 15000 });
  await page.waitForTimeout(500);
  const mixed = await readUi();
  check('with local projects present, boot restores the real local project and never lists built-in snapshots',
    mixed.selectValue === proj.id && mixed.options.length === 1 && mixed.options[0].text === fixtureName && !mixed.hasEmpty,
    { value: mixed.selectValue, options: mixed.options });

  check('no page errors and no console errors during the entire run', pageErrors.length === 0 && consoleErrors.length === 0, { pageErrors, consoleErrors });
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(fixtureRoot, { recursive: true, force: true }); } catch {}
}
const failed = results.filter((r) => !r.pass);
console.log('\n' + (failed.length ? `FAILED ${failed.length}/${checks}` : `ALL ${checks} CHECKS PASSED`));
process.exit(failed.length ? 1 : 0);
