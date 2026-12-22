#!/usr/bin/env node
/**
 * dsh-video-workbench — build verification harness for the 7-module pipeline
 * (剧本 → 角色 → 脚本 → 关键帧 → 分镜 → 声音 → 成品).
 *
 * Loads the EXACT built plugin client (lib/client.js) through a fake DSH
 * __ModuleLoader__ and a minimal React-compatible renderer, registers its slots
 * through a fake ctx.slots, and points it at a local HTTP server that uses the
 * plugin's real host.js handler (state API + assets + flow7 routes).
 *
 * The real DSH LLM service is replaced ONLY at the `ctx.llm.stream` boundary by a
 * deterministic mock that records every call (provider/model/prompt). Everything
 * else — HTTP routes, JSON validation, disk read/write, markdown serialization,
 * legacy import — is the real production code.
 *
 * Tests run against a hard-linked temp copy of the 7-folder structure so the
 * real user project folder is never written to.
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

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-vs-test-'));
process.env.DSH_PROFILE_DIR = tmpProfile; // never touch the real profile state during tests
const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
const { createHandler } = hostModule;
const hostTest = hostModule.__test;
const flow7 = await import(pathToFileURL(path.join(pluginDir, 'lib', 'flow7.js')).href);
const { scanProjectFolder } = await import(pathToFileURL(path.join(pluginDir, 'lib', 'folder-scan.js')).href);

const clientJs = fs.readFileSync(path.join(pluginDir, 'lib', 'client.js'), 'utf8');

// ---------------------------------------------------------------------------
// Temp fixture: hard-link the real 7-folder project (same D: volume, zero copy)
// ---------------------------------------------------------------------------
const REAL_XMAS_DIR = 'D:\\Study\\AI视频\\今晚，把快乐拆开！';
const fixtureParent = fs.mkdtempSync(path.join(workspace, '.impeccable', 'flow7-fixture-'));
const fixtureRoot = path.join(fixtureParent, '今晚，把快乐拆开');
const dreamWorkspace = path.join(fixtureParent, '外层工作区 A');
fs.mkdirSync(dreamWorkspace, { recursive: true });
for (const sub of ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品']) {
  fs.mkdirSync(path.join(fixtureRoot, sub), { recursive: true });
}
function linkOrCopy(src, dst) { try { fs.linkSync(src, dst); } catch { fs.copyFileSync(src, dst); } }
const legacyMdName = '圣诞短剧_剧本与分镜脚本.md';
const legacyMdFixturePath = path.join(fixtureRoot, '01.剧本', legacyMdName);
linkOrCopy(path.join(REAL_XMAS_DIR, '01.剧本', legacyMdName), legacyMdFixturePath);
const legacyMdOriginal = fs.readFileSync(legacyMdFixturePath, 'utf8');
for (const f of fs.readdirSync(path.join(REAL_XMAS_DIR, '02.角色'))) linkOrCopy(path.join(REAL_XMAS_DIR, '02.角色', f), path.join(fixtureRoot, '02.角色', f));
for (const f of fs.readdirSync(path.join(REAL_XMAS_DIR, '05.分镜'))) linkOrCopy(path.join(REAL_XMAS_DIR, '05.分镜', f), path.join(fixtureRoot, '05.分镜', f));
for (const f of fs.readdirSync(path.join(REAL_XMAS_DIR, '07.成品'))) linkOrCopy(path.join(REAL_XMAS_DIR, '07.成品', f), path.join(fixtureRoot, '07.成品', f));

// Snapshot real folder state to prove tests never touch it.
const PLUGIN_MANAGED_FIXED = new Set(['01.剧本/剧本.md', '02.角色/角色提示词.md', '03.脚本/分镜脚本.md', '04.关键帧/关键帧提示词.md', '05.分镜/分镜提示词.md', '06.声音/声音方案.md']);
function dirSnapshot(root) {
  const out = {};
  function visit(dir, rel) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name); const r = (rel ? rel + '/' : '') + e.name;
      if (e.isDirectory()) visit(full, r);
      // The live DSH workbench may legitimately write the plugin-managed fixed text files while tests run
      // (concurrent user activity); those are excluded. Tests must never touch user media or the legacy md.
      else if (!PLUGIN_MANAGED_FIXED.has(r)) { const st = fs.statSync(full); out[r] = st.size + ':' + Math.round(st.mtimeMs); }
    }
  }
  visit(root, '');
  return out;
}
const realFolderBefore = JSON.stringify(dirSnapshot(REAL_XMAS_DIR));

// ---------------------------------------------------------------------------
// Deterministic mock LLM (only the ctx.llm.stream boundary is mocked)
// ---------------------------------------------------------------------------
const mock = { calls: [], delayMs: 0, failStages: new Set() };
function mockPayload(stage, callNo) {
  const v = 'v' + callNo;
  if (stage === 'script') {
    return {
      scriptText: '【MOCK-' + v + '】四位少女在奶油色老公寓里开启圣诞送礼派对。' + '镜头推进，彩带飞舞，暖黄逆光与青灰阴影交织，全片无对白。'.repeat(12),
      globalStyle: 'MOCK-' + v + ' 日系二维手绘，暖黄高光青灰阴影，Kodak 胶片颗粒，16:9',
      aspect: '16:9',
      characters: [
        { key: 'A', name: 'A', desc: '高马尾，外向有行动力' },
        { key: 'B', name: 'B', desc: '利落短发，俏皮' },
        { key: 'C', name: 'C', desc: '长卷发，温柔爱恶作剧' },
        { key: 'D', name: 'D', desc: '低马尾，松弛呆萌' }
      ]
    };
  }
  if (stage === 'char') {
    return {
      globalStyle: 'MOCK-' + v + ' 全局风格：日系二维手绘，暖黄胶片质感，16:9',
      aspect: '16:9',
      items: ['A', 'B', 'C', 'D'].map((k) => ({ key: k, name: k, prompt: 'MOCK-' + v + ' 角色' + k + ' 全身定妆照，纯色背景，圣诞造型，日系手绘' }))
    };
  }
  if (stage === 'storyboard') {
    return {
      shots: [1, 2, 3].map((i) => ({
        label: String(i), dur: String(i === 3 ? 4 : 5),
        combined: '景别与运镜：MOCK-' + v + ' 镜头' + i + ' 中景缓慢前推\n画面与角色动作：角色A抱着红色礼盒冲进奶油色客厅（镜' + i + '）\n转场：遮挡转场',
        sound: 'MOCK-' + v + ' 镜' + i + ' 电钢琴与脚步拟音'
      }))
    };
  }
  if (stage === 'keyframe') {
    return { items: [1, 2, 3].map((i) => ({ label: String(i), prompt: 'MOCK-' + v + ' 关键帧' + i + ' 首帧：奶油色客厅暖黄逆光，角色A抱着红色礼盒，中景' })) };
  }
  if (stage === 'shot') {
    return { items: [1, 2, 3].map((i) => ({ label: String(i), prompt: 'MOCK-' + v + ' 分镜' + i + ' 视频提示词：镜头缓慢前推，角色A抱礼盒冲进画面，5秒，结尾彩带遮挡转场' })) };
  }
  if (stage === 'sound') {
    return { bgm: 'MOCK-' + v + ' BGM：electro swing 124BPM，弹跳贝斯与电钢琴，结尾钟琴', cues: [1, 2, 3].map((i) => ({ label: String(i), sfx: 'MOCK-' + v + ' 镜' + i + ' 音效：礼盒弹开啵声、彩纸飞散、脚步' })) };
  }
  return {};
}
const mockLlm = {
  stream(opts) {
    const stage = ['script', 'char', 'storyboard', 'keyframe', 'shot', 'sound'].find((s) => String(opts.system || '').includes('[flow7-stage:' + s + ']'));
    const userText = (opts.messages && opts.messages[0] && opts.messages[0].content && opts.messages[0].content[0] && opts.messages[0].content[0].text) || '';
    const rec = { stage, provider: opts.provider, model: opts.model, maxTokens: opts.maxTokens, sessionId: opts.sessionId, system: opts.system || '', user: userText, hasSignal: !!opts.signal };
    mock.calls.push(rec);
    const callNo = mock.calls.length;
    const fail = mock.failStages.has(stage);
    const delay = mock.delayMs;
    return (async function* () {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (fail) {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'mock 模型服务不可用', code: 'MOCK_FAIL' } } };
        return;
      }
      const text = '```json\n' + JSON.stringify(mockPayload(stage, callNo)) + '\n```';
      const step = Math.max(40, Math.ceil(text.length / 3));
      for (let i = 0; i < text.length; i += step) yield { type: 'text-delta', text: text.slice(i, i + step) };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  }
};
function mockCallsOf(stage) { return mock.calls.filter((c) => c.stage === stage); }

const apiHandler = createHandler({
  getLlm: () => mockLlm,
  getModelSelection: () => ({ provider: 'mock-provider', model: 'mock-model' }),
  flow7RootResolver: (root) => (root === REAL_XMAS_DIR ? fixtureRoot : root)
});

const HARNESS_HTML = fs.readFileSync(path.join(pluginDir, 'test', 'harness.html'), 'utf8');
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(HARNESS_HTML); }
  if (url.pathname === '/client.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(clientJs); }
  if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (url.pathname.startsWith('/video-workbench')) return apiHandler(req, res);
  res.writeHead(404); res.end('not found');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;

const requireCjs = createRequire(import.meta.url);
const { chromium } = requireCjs('C:/Users/11518/AppData/Local/Programs/dreamina-desktop/resources/agent/bundle/bin/node_modules/@playwright/cli/node_modules/playwright/index.js');

const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail === undefined ? '' : String(detail) });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail !== undefined && detail !== '' ? '  — ' + String(detail).slice(0, 500) : ''));
}
const shot = (name) => path.join(shotDir, 'plugin-' + name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const normEol = (s) => (s == null ? s : String(s).replace(/\r\n/g, '\n'));
// Substitute ONLY the PowerShell child-process boundary of native folder picking:
// POST /video-workbench/api/folder/pick, parseFolderPickStdout and openFolderAndRegister
// all run real code without popping an OS window over the user's desktop.
const nativePickMock = { mode: 'cancel', path: '', calls: [] };
hostTest.setExecFileImpl((file, args, opts, cb) => {
  nativePickMock.calls.push({ file, initialDir: opts && opts.env ? opts.env.VS_FOLDER_INITIAL : '' });
  if (nativePickMock.mode === 'select') {
    const b64 = Buffer.from(nativePickMock.path, 'utf8').toString('base64');
    setTimeout(() => cb(null, 'VW_DIR_B64:' + b64, ''), 30);
  } else if (nativePickMock.mode === 'error') {
    setTimeout(() => cb(Object.assign(new Error('mock native dialog failure'), { killed: false }), '', ''), 20);
  } else {
    setTimeout(() => cb(null, '', ''), 20);
  }
});
const rgbNums = (s) => (String(s).match(/[\d.]+/g) || []).map(Number);
const isGreenish = (s) => { const c = rgbNums(s); return c.length >= 3 && c[1] > c[0] && c[1] > c[2]; };
const isReddish = (s) => { const c = rgbNums(s); return c.length >= 3 && c[0] > c[1] && c[0] > c[2]; };
async function getState() { const r = await fetch(base + '/video-workbench/api/state'); const j = await r.json(); return j.state; }
async function waitForState(pred, timeout = 8000) {
  const until = Date.now() + timeout; let last = null;
  while (Date.now() < until) { try { last = await getState(); if (last && pred(last)) return last; } catch {} await sleep(150); }
  throw new Error('state condition not reached; last=' + JSON.stringify(last));
}
async function waitForF7(pred, timeout = 12000) {
  const until = Date.now() + timeout; let last = null;
  while (Date.now() < until) {
    last = await getState();
    const f = last && last.flow7ByProject && last.flow7ByProject.xmas;
    if (f && pred(f, last)) return f;
    await sleep(150);
  }
  throw new Error('flow7 state condition not reached: ' + JSON.stringify(last && last.flow7ByProject && last.flow7ByProject.xmas && { done: last.flow7ByProject.xmas.done, ver: last.flow7ByProject.xmas.ver, builtVer: last.flow7ByProject.xmas.builtVer, shotDone: last.flow7ByProject.xmas.shotDone }));
}
const readFixture = (rel) => fs.readFileSync(path.join(fixtureRoot, rel), 'utf8');
const existsFixture = (rel) => fs.existsSync(path.join(fixtureRoot, rel));

// ---------------------------------------------------------------------------
// Node-level unit checks (pure flow7 module + real HTTP handler)
// ---------------------------------------------------------------------------
console.log('\n[0] Node-level flow7 unit & API checks');
{
  const legacy = flow7.parseLegacyScriptMd(legacyMdOriginal, legacyMdName);
  check('legacy combined md parses into script body + 10 storyboard shots', legacy.scriptText.includes('四位卡通少女') && legacy.scriptText.length > 800 && legacy.storyboardShots.length === 10 && legacy.storyboardShots[0].label === '1' && legacy.storyboardShots[0].combined.includes('景别与运镜：'), 'script=' + legacy.scriptText.length + ' shots=' + legacy.storyboardShots.length);
  const rt = flow7.parseStageContent('storyboard', flow7.serializeStageContent('storyboard', { shots: legacy.storyboardShots })).storyboardShots;
  check('storyboard serialize/parse round-trip is lossless (10 shots)', rt.length === 10 && rt.every((r, i) => r.label === legacy.storyboardShots[i].label && r.combined === legacy.storyboardShots[i].combined && r.sound === legacy.storyboardShots[i].sound));
  const charRt = flow7.parseStageContent('char', flow7.serializeStageContent('char', { aspect: '9:16', globalStyle: '胶片风', items: [{ key: 'A', name: '角色A', prompt: '红裙' }] }));
  check('char prompt file round-trips aspect/globalStyle/items', charRt.aspect === '9:16' && charRt.globalStyle === '胶片风' && charRt.items[0].key === 'A' && charRt.items[0].prompt === '红裙', JSON.stringify(charRt));
  check('extractJsonObject accepts ```json fenced output', flow7.extractJsonObject('```json\n{"a":1}\n```').a === 1);
  let threw = null; try { flow7.extractJsonObject('no json here'); } catch (e) { threw = e; }
  check('extractJsonObject rejects non-JSON output', !!threw);
  // real HTTP handler API checks
  const diskRes = await fetch(base + '/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent(REAL_XMAS_DIR));
  const diskJson = await diskRes.json();
  check('GET /api/flow7/disk (mapped to fixture) returns ok, 10 shot videos, 4 char images, 1 final', diskJson.ok === true && diskJson.media.shotVideos.length === 10 && diskJson.media.charImages.length === 4 && diskJson.media.finalVideos.length === 1 && diskJson.text.storyboardShots.length === 10, JSON.stringify({ ok: diskJson.ok, sv: diskJson.media && diskJson.media.shotVideos && diskJson.media.shotVideos.length }));
  const badStage = await fetch(base + '/video-workbench/api/flow7/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stage: 'evil' }) });
  check('POST /api/flow7/generate rejects unknown stage with 400 JSON', badStage.status === 400 && (await badStage.json()).ok === false);
  const badKey = await fetch(base + '/video-workbench/api/flow7/write', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rootDir: fixtureRoot, fileKey: '../evil', content: 'x' }) });
  check('POST /api/flow7/write rejects non-whitelisted fileKey (../evil) with 400', badKey.status === 400 && (await badKey.json()).ok === false);
  const noFile = await fetch(base + '/video-workbench/api/flow7/write', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rootDir: fixtureRoot, fileKey: 'final', content: 'x' }) });
  check('POST /api/flow7/write refuses to write to read-only final stage', noFile.status === 400);
  const missing = await fetch(base + '/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent('Z:\\no\\such\\flow7-folder'));
  check('GET /api/flow7/disk on missing folder returns clean 404 JSON', missing.status === 404 && (await missing.json()).ok === false);
  // runFlow7Generate error paths
  let noLlmErr = null; try { await flow7.runFlow7Generate({ llm: null, selection: { provider: 'p', model: 'm' }, stage: 'script', data: { idea: 'x' } }); } catch (e) { noLlmErr = e; }
  check('runFlow7Generate without ctx.llm fails cleanly with 503 (no fake template fallback)', noLlmErr && noLlmErr.status === 503 && /llm/i.test(noLlmErr.message), noLlmErr && noLlmErr.message);
  let badJsonCalls = 0;
  const badJsonLlm = { async *stream() { badJsonCalls++; yield { type: 'text-delta', text: '这不是 JSON' }; yield { type: 'finish', reason: { kind: 'stop' } }; } };
  let badJsonErr = null; try { await flow7.runFlow7Generate({ llm: badJsonLlm, selection: { provider: 'p', model: 'm' }, stage: 'script', data: { idea: 'x' } }); } catch (e) { badJsonErr = e; }
  check('malformed model JSON is retried once then fails with 502 (never saves garbage)', badJsonCalls === 2 && badJsonErr && badJsonErr.status === 502 && /格式校验/.test(badJsonErr.message), 'calls=' + badJsonCalls + ' msg=' + (badJsonErr && badJsonErr.message));
  const scanned = scanProjectFolder(fixtureRoot);
  check('existing folder scanner still recognizes the 7-folder layout (10 shots / 4 chars / 1 output)', scanned.shots.length === 10 && scanned.chars.length === 4 && scanned.outputs.length === 1, JSON.stringify({ s: scanned.shots.length, c: scanned.chars.length, o: scanned.outputs.length }));
}

console.log('\n[0b] 开始造梦：创建接口、目录校验与空工作区');
{
  const moduleDirs = ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品'];
  const postJson = async (pathname, body) => {
    const r = await fetch(base + pathname, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => null);
    return { status: r.status, json: j };
  };
  const apiWorkspace = path.join(fixtureParent, 'api-外层工作区');
  fs.mkdirSync(apiWorkspace);
  const apiWorkspaceReal = fs.realpathSync(apiWorkspace);

  const emptyOpen = await postJson('/video-workbench/api/folder/open', { path: apiWorkspace });
  check('选择文件夹 accepts an empty outer folder as a future dream workspace', emptyOpen.status === 200 && emptyOpen.json && emptyOpen.json.ok === true && emptyOpen.json.project.dreamRoot === apiWorkspaceReal && emptyOpen.json.project.shots.length === 0, JSON.stringify({ status: emptyOpen.status, err: emptyOpen.json && emptyOpen.json.error }));

  const created = await postJson('/video-workbench/api/dream/create', { rootDir: apiWorkspace, name: '夜航测试' });
  const projectDir = path.join(apiWorkspace, '夜航测试');
  const childNames = fs.existsSync(projectDir) ? fs.readdirSync(projectDir).sort() : [];
  check('POST /api/dream/create creates a new child folder with exactly the seven reference module folders', created.status === 201 && created.json && created.json.ok === true && childNames.join('|') === moduleDirs.slice().sort().join('|') && childNames.every((n) => fs.statSync(path.join(projectDir, n)).isDirectory() && fs.readdirSync(path.join(projectDir, n)).length === 0), JSON.stringify({ status: created.status, dirs: childNames }));
  check('created project is returned empty/editable and remembers the outer workspace A', created.json && created.json.project && created.json.project.dir === fs.realpathSync(projectDir) && created.json.project.dreamRoot === apiWorkspaceReal && created.json.project.createdByDream === true && created.json.project.flow7Structured === true && created.json.project.scriptText === '' && created.json.project.shots.length === 0 && created.json.workspaceRoot === apiWorkspaceReal && Array.isArray(created.json.folders) && created.json.folders.length === 7, JSON.stringify(created.json && { workspaceRoot: created.json.workspaceRoot, scriptText: created.json.project && created.json.project.scriptText, shots: created.json.project && created.json.project.shots && created.json.project.shots.length }));

  fs.writeFileSync(path.join(projectDir, '01.剧本', 'keep.txt'), 'keep', 'utf8');
  const dup = await postJson('/video-workbench/api/dream/create', { rootDir: apiWorkspace, name: '夜航测试' });
  check('a duplicate project name is rejected with 409 (field=name) and leaves the existing project untouched', dup.status === 409 && dup.json && dup.json.ok === false && dup.json.field === 'name' && /同名文件夹已存在/.test(dup.json.error || '') && fs.readFileSync(path.join(projectDir, '01.剧本', 'keep.txt'), 'utf8') === 'keep' && fs.readdirSync(projectDir).length === 7, JSON.stringify(dup));

  const badNames = ['../越界项目', 'a/b', 'A:B', 'CON', '   '];
  const badResults = [];
  for (const badName of badNames) badResults.push(await postJson('/video-workbench/api/dream/create', { rootDir: apiWorkspace, name: badName }));
  const outsideEscape = path.join(fixtureParent, '越界项目');
  check('invalid, empty, reserved and traversal names are rejected with 400 (field=name) and never create anything', badResults.every((r) => r.status === 400 && r.json && r.json.ok === false && r.json.error && r.json.field === 'name') && !fs.existsSync(outsideEscape) && fs.readdirSync(apiWorkspace).sort().join('|') === ['夜航测试'].sort().join('|'), JSON.stringify(badResults.map((r) => ({ s: r.status, e: r.json && r.json.error, f: r.json && r.json.field }))));

  const missingName = await postJson('/video-workbench/api/dream/create', { rootDir: apiWorkspace });
  const missingRoot = await postJson('/video-workbench/api/dream/create', { rootDir: path.join(apiWorkspace, 'does-not-exist'), name: '不会创建' });
  check('missing name → 400 field=name and missing outer folder → 404 (not a name error), both with clean JSON errors', missingName.status === 400 && missingName.json && missingName.json.field === 'name' && missingRoot.status === 404 && missingName.json.ok === false && missingRoot.json && missingRoot.json.ok === false && missingRoot.json.field === undefined && /不存在或不可访问/.test(missingRoot.json.error || ''), JSON.stringify({ missingName: missingName.status, missingRoot: missingRoot.status, rootField: missingRoot.json && missingRoot.json.field }));

  const regRes = await fetch(base + '/video-workbench/api/folders');
  const regJson = await regRes.json();
  check('the newly created project is registered in the recent folders list', regJson.ok === true && (regJson.recent || []).some((r) => r.path === fs.realpathSync(projectDir) && r.name === '夜航测试'), JSON.stringify((regJson.recent || []).slice(0, 3).map((r) => r.name)));
}

const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:/Users/11518/AppData/Local/ms-playwright/chromium-1259/chrome-win64/chrome.exe'
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
const requestFailures = [];
const fontRequests = [];
const fontResponses = [];
const dialogs = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept().catch(() => {}); });
page.on('request', (r) => { if (r.url().indexOf('/video-workbench/assets/fonts/lxgw-wenkai-screen/') >= 0) fontRequests.push(r.url()); });
page.on('response', (r) => { if (r.url().indexOf('/video-workbench/assets/fonts/lxgw-wenkai-screen/') >= 0) fontResponses.push(r.status()); });
page.on('requestfailed', (r) => {
  const errorText = r.failure() && r.failure().errorText;
  if (errorText === 'net::ERR_ABORTED' && /\/video-workbench\/(assets|folder-media|original-video)\//i.test(r.url())) return;
  requestFailures.push(r.url() + ' :: ' + errorText);
});

const WB_SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
const nav = async (view) => {
  await page.locator('#pipeline-bar [data-view="' + view + '"]').click();
  await page.waitForFunction((v) => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('.vs-root').getAttribute('data-view') === v && !!sr.querySelector('#content .f7-page'); }, view);
  await page.waitForTimeout(120);
};
const setSkinLive = async (skin) => {
  await page.evaluate((s) => window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: s } })), skin);
  await page.waitForSelector('.vs-root[data-skin="' + skin + '"]');
  await page.waitForTimeout(180);
};
const clipboardText = () => page.evaluate(() => navigator.clipboard.readText().catch(() => null));
async function copyAndCheck(selector, expected, label) {
  await page.locator(selector).first().click();
  await page.waitForTimeout(220);
  const clip = await clipboardText();
  const lastToast = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const ts = sr.querySelectorAll('#toast-wrap .toast'); return ts.length ? ts[ts.length - 1].textContent : ''; });
  check(label + ' copies to clipboard', normEol(clip) === normEol(expected) || (clip === null && lastToast.indexOf('已复制到剪贴板') !== -1), JSON.stringify({ clip: clip === null ? null : clip.slice(0, 60), toast: lastToast.slice(0, 40) }));
  return clip;
}
async function bundlePickSkin(skin) {
  const bp = await context.newPage();
  const errs = [];
  bp.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  bp.on('pageerror', (e) => errs.push(String(e)));
  await bp.goto(base + '/?bundle=1', { waitUntil: 'load' });
  await bp.waitForSelector('.vs-bskin .vs-bskin-card', { timeout: 15000 });
  await bp.locator('.vs-bskin-card[data-vs-skin="' + skin + '"]').click();
  await bp.waitForFunction((id) => {
    const a = document.querySelector('.vs-bskin-card.is-active');
    const msg = document.querySelector('.vs-bskin-msg');
    return !!(a && a.getAttribute('data-vs-skin') === id && msg && msg.textContent.indexOf('已切换') !== -1);
  }, skin);
  const saved = await waitForState((s) => s.skin === skin);
  await bp.close();
  return { skin: saved.skin, errors: errs };
}

try {
  // =========================================================================
  console.log('\n[1] boot & initial 7-module UI (paper skin, legacy import)');
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForSelector('.f7-page', { timeout: 20000 }).catch(async (e) => {
    console.log('boot error in page:', await page.evaluate(() => window.__vsError || 'none'));
    throw e;
  });
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const ta = sr.querySelector('#f7-script-text'); return ta && ta.value.length > 500; }, null, { timeout: 10000 });
  await page.waitForTimeout(300);
  check('no harness boot error', !(await page.evaluate(() => window.__vsError || '')));
  const reg = await page.evaluate(() => window.__vsRegistrations.map((r) => ({ name: r.opts.name, key: r.opts.key, id: r.opts.id, order: r.opts.order, label: r.opts.label })));
  check('registers main keyed slot video-workbench', reg.some((r) => r.name === 'main' && r.key === 'video-workbench'));
  check('registers sidebar.panellist entry 造梦工厂 order 24', reg.some((r) => r.name === 'sidebar.panellist' && r.id === 'video-workbench' && r.label === '造梦工厂' && r.order === 24));
  check('exports inject=[slots]', (await page.evaluate(() => window.__vsExports.inject.join(','))) === 'slots');
  check('uses open shadow root for style isolation', await page.evaluate(() => { const h = document.querySelector('[data-dsh-video-workbench]'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('.vs-root')); }));
  const dreamBtnInitial = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const pick = sr.querySelector('#btn-folder-pick');
    const wrap = sr.querySelector('#folder-pick-wrap');
    const btn = sr.querySelector('#btn-start-dream');
    return { exists: !!btn, label: btn ? btn.textContent.trim() : '', immediatelyAfterPick: !!(pick && wrap && wrap.contains(pick) && wrap.nextElementSibling === btn), ariaDisabled: btn ? btn.getAttribute('aria-disabled') : null, nativeDisabled: btn ? btn.disabled : null, tabIndex: btn ? btn.tabIndex : null };
  });
  check('「开始造梦」 sits immediately to the right of 「选择文件夹」 and is announced unavailable (focusable aria-disabled) without a local folder', dreamBtnInitial.exists && dreamBtnInitial.label === '开始造梦' && dreamBtnInitial.immediatelyAfterPick && dreamBtnInitial.ariaDisabled === 'true' && dreamBtnInitial.nativeDisabled === false && dreamBtnInitial.tabIndex === 0, JSON.stringify(dreamBtnInitial));
  await page.locator('#btn-start-dream').click({ force: true });
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return !sr.querySelector('#dlg-dream').open && /请先点击「选择文件夹」选择一个本地文件夹，再开始造梦/.test(sr.querySelector('#toast-wrap').textContent);
  }, null, { timeout: 3000 });
  check('clicking the focusable unavailable button explains why and does not open the dialog', await page.evaluate(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-dream').open));
  const initInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const steps = Array.from(sr.querySelectorAll('#pipeline-bar .pipe-step')).map((b) => ({ name: b.querySelector('.pipe-name').textContent.trim(), sub: b.querySelector('.pipe-sub') ? b.querySelector('.pipe-sub').textContent.trim() : '', view: b.getAttribute('data-view'), todo: b.classList.contains('f7-step-todo'), done: b.classList.contains('f7-step-done'), partial: b.classList.contains('f7-step-partial'), icon: !!b.querySelector('.pipe-num .ic'), numText: (b.querySelector('.pipe-num') || {}).textContent.trim() }));
    const status = sr.querySelector('.f7-statusbar[data-f7-stage="script"]');
    const ta = sr.querySelector('#f7-script-text');
    const cs = getComputedStyle(sr.querySelector('.f7-textarea'));
    const rootCs = getComputedStyle(sr.querySelector('.vs-root'));
    return {
      steps,
      sidebarNodes: sr.querySelectorAll('.subnav, #subnav, aside.subnav').length,
      contentRect: (() => { const c = sr.querySelector('#content'); const r = c.getBoundingClientRect(); return { left: Math.round(r.left), width: Math.round(r.width), scrollWidth: c.scrollWidth, clientWidth: c.clientWidth }; })(),
      rootRect: (() => { const r = sr.querySelector('.vs-root').getBoundingClientRect(); return { left: Math.round(r.left), width: Math.round(r.width) }; })(),
      statusTodo: status && status.classList.contains('f7-state-todo'), statusText: status ? status.textContent : '',
      scriptLen: ta.value.length, scriptIncludes: ta.value.includes('四位卡通少女'), scriptReadOnly: ta.readOnly,
      layoutTag: (sr.querySelector('#layout-tag') || {}).textContent || '',
      hasOldSkinBtn: !!sr.querySelector('#btn-skin'), hasSettingsView: !!sr.querySelector('[data-view="settings"]'),
      title: sr.querySelector('#vs-st-title') ? sr.querySelector('#vs-st-title').textContent : '',
      rootFs: rootCs.fontSize, textareaFs: cs.fontSize, fontFamily: rootCs.fontFamily
    };
  });
  check('workbench sidebar is gone (no .subnav / #subnav in the DOM) and content fills the freed width', initInfo.sidebarNodes === 0 && initInfo.contentRect.left - initInfo.rootRect.left <= 2 && initInfo.contentRect.width >= initInfo.rootRect.width * 0.95, JSON.stringify({ sidebar: initInfo.sidebarNodes, content: initInfo.contentRect, root: initInfo.rootRect }));
  check('top pipeline bar is the single module nav: 7 steps in order 剧本/角色/脚本/关键帧/分镜/声音/成品', initInfo.steps.length === 7 && initInfo.steps.map((s) => s.view).join(',') === 'fs-script,fs-char,fs-storyboard,fs-keyframe,fs-shot,fs-sound,fs-final' && initInfo.steps.map((s) => s.name).join('') === '剧本角色脚本关键帧分镜声音成品', JSON.stringify(initInfo.steps.map((s) => s.name)));
  check('each pipeline step shows its module icon instead of a number (7 svg icons, no digits left)', initInfo.steps.every((s) => s.icon && s.numText === ''), JSON.stringify(initInfo.steps.map((s) => s.numText)));
  const initialStyle = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const root = sr.querySelector('.vs-root');
    const probe = document.createElement('div'); probe.style.background = 'var(--panel)'; root.appendChild(probe);
    const panelBg = getComputedStyle(probe).backgroundColor; probe.remove();
    const bg = (sel) => getComputedStyle(sr.querySelector(sel)).backgroundColor;
    const col = (sel) => getComputedStyle(sr.querySelector(sel)).color;
    return { panelBg, stepBg: bg('#pipeline-bar .pipe-step'), stepIcon: bg('#pipeline-bar .pipe-step .pipe-num'), statusbarBg: bg('.f7-statusbar[data-f7-stage="script"]'), badgeBg: bg('.f7-state-badge'), badgeIcon: col('.f7-state-badge .ic'), badgeText: col('.f7-state-badge'), draftTagBg: bg('.f7-draft-tag') };
  });
  check('paper initial: pipeline step / status bar / draft tag stay neutral (no full red tint), only the small state icon is red', initialStyle.stepBg === 'rgba(0, 0, 0, 0)' && initialStyle.statusbarBg === initialStyle.panelBg && initialStyle.badgeBg === 'rgba(0, 0, 0, 0)' && initialStyle.badgeText !== initialStyle.badgeIcon && isReddish(initialStyle.stepIcon) && isReddish(initialStyle.badgeIcon), JSON.stringify(initialStyle));
  check('pipeline bar starts all red: 6×未定稿 + 成品 1 个成片 (07.成品 already has a video)', initInfo.steps.every((s) => s.todo && !s.done) && initInfo.steps.slice(0, 6).every((s) => s.sub === '未定稿') && initInfo.steps[6].sub === '1 个成片', JSON.stringify(initInfo.steps.map((s) => s.sub)));
  check('script module status bar is red todo with 未定稿 + 解锁 hint', initInfo.statusTodo && initInfo.statusText.includes('未定稿') && initInfo.statusText.includes('剧本定稿') && !initInfo.statusText.includes('已定稿 · 只读'));
  check('legacy combined md is imported read-only into editable script textarea', initInfo.scriptLen > 800 && initInfo.scriptIncludes && initInfo.scriptReadOnly === false, 'len=' + initInfo.scriptLen);
  check('workbench hides old skin button & settings view (no #btn-skin / data-view=settings)', !initInfo.hasOldSkinBtn && !initInfo.hasSettingsView);
  check('topbar title shows module name 剧本', initInfo.title === '剧本', initInfo.title);
  check('layout tag reflects 01–07 seven-folder layout', initInfo.layoutTag === '01–07 七目录结构', initInfo.layoutTag);
  check('fonts bumped +2px (root 15px, f7 textarea 15px)', initInfo.rootFs === '15px' && initInfo.textareaFs === '15px', JSON.stringify({ r: initInfo.rootFs, t: initInfo.textareaFs }));
  await page.screenshot({ path: shot('20-flow7-script-initial-paper.png') });

  // legacy storyboard imported in the 脚本 module
  await nav('fs-storyboard');
  const sbInit = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const rows = Array.from(sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)'));
    const r1 = rows[0];
    return { count: rows.length, label: r1.getAttribute('data-f7-label'), combined: r1.querySelector('[data-f7="sbCombined"]').value, dur: r1.querySelector('[data-f7="sbDur"]').value, sound: r1.querySelector('[data-f7="sbSound"]').value, readonly: r1.querySelector('[data-f7="sbCombined"]').readOnly };
  });
  check('legacy storyboard imports 10 editable rows with 景别与运镜/画面与角色动作/转场', sbInit.count === 10 && sbInit.label === '1' && sbInit.combined.includes('景别与运镜') && sbInit.combined.includes('画面与角色动作') && sbInit.combined.includes('转场') && sbInit.sound.length > 5 && sbInit.readonly === false, JSON.stringify({ count: sbInit.count, dur: sbInit.dur }));
  check('storyboard module is still red todo before any confirm', await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-statusbar[data-f7-stage="storyboard"]').classList.contains('f7-state-todo')));
  await nav('fs-script');

  // =========================================================================
  console.log('\n[2] skin settings still live only in DSH plugin settings');
  let picked = await bundlePickSkin('handmade');
  check('bundle settings switches skin to 手作手帐', picked.skin === 'handmade' && picked.errors.length === 0, JSON.stringify(picked));
  await setSkinLive('handmade');
  check('workbench applies same-window skin event (handmade)', (await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-skin'))) === 'handmade');
  const hwFont = await page.evaluate(async () => {
    const family = 'LXGW WenKai Screen';
    await document.fonts.load('400 16px "' + family + '"', '手作手帐剧本角色脚本关键帧分镜声音成品');
    await document.fonts.ready;
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const fontOf = (sel) => { const el = sr.querySelector(sel); return el ? getComputedStyle(el).fontFamily : ''; };
    return { available: document.fonts.check('400 16px "' + family + '"', '手作手帐'), root: fontOf('.vs-root'), heading: fontOf('.f7-view-head h2'), nav: fontOf('#pipeline-bar .pipe-name'), textarea: fontOf('.f7-textarea') };
  });
  check('handmade skin uses self-hosted LXGW WenKai Screen for headings/nav/textareas', hwFont.available && /LXGW WenKai Screen/.test(hwFont.root) && /LXGW WenKai Screen/.test(hwFont.heading) && /LXGW WenKai Screen/.test(hwFont.nav) && /LXGW WenKai Screen/.test(hwFont.textarea) && fontRequests.length > 0 && fontResponses.length > 0 && fontResponses.every((s) => s === 200), JSON.stringify({ available: hwFont.available, req: fontRequests.length }));
  const hwNotes = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { notes: sr.querySelectorAll('.vs-journal-notes .hw-note').length, sign: !!sr.querySelector('.vs-journal-sign') }; });
  check('handmade skin keeps journal side notes on the 7-module pages', hwNotes.notes >= 2, JSON.stringify(hwNotes));
  await page.screenshot({ path: shot('28-flow7-script-initial-handmade.png') });
  await setSkinLive('paper');
  check('switching back to paper skin works', (await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-skin'))) === 'paper');
  await waitForState((s) => s.skin === 'paper');

  // =========================================================================
  console.log('\n[3] 剧本：generate via DSH model → edit → confirm → auto-generate char prompts');
  mock.delayMs = 350;
  await page.locator('#f7-idea').fill('圣诞节四姐妹在奶油色公寓拆礼物，日系手绘暖黄胶片，52秒无对白');
  await page.locator('[data-act="f7-generate"][data-f7-stage="script"]').click();
  await page.waitForSelector('.f7-busybar', { timeout: 4000 });
  const busyInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const b = sr.querySelector('[data-act="f7-generate"][data-f7-stage="script"]');
    return { text: sr.querySelector('.f7-busybar').textContent, disabled: b.disabled, spinner: !!sr.querySelector('.f7-busybar .f7-spinner') };
  });
  check('generating shows busy bar with spinner and disables buttons', busyInfo.text.includes('DSH') && busyInfo.disabled && busyInfo.spinner, JSON.stringify(busyInfo));
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const ta = sr.querySelector('#f7-script-text'); return ta && ta.value.includes('【MOCK-') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 15000 });
  mock.delayMs = 0;
  const gen1 = mock.calls[0];
  check('script generation calls real LLM service boundary with default provider/model + flow7 system prompt', gen1 && gen1.stage === 'script' && gen1.provider === 'mock-provider' && gen1.model === 'mock-model' && gen1.sessionId === 'dsh-video-workbench-flow7' && gen1.system.includes('[flow7-stage:script]') && gen1.user.includes('圣诞节四姐妹') && gen1.hasSignal === true, JSON.stringify({ stage: gen1 && gen1.stage, provider: gen1 && gen1.provider, model: gen1 && gen1.model }));
  check('generated draft replaces script text but stays red 未定稿 and editable', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="script"]'); const ta = sr.querySelector('#f7-script-text'); return st.classList.contains('f7-state-todo') && ta.value.includes('【MOCK-') && ta.readOnly === false; }));
  check('dialog confirmed overwriting the imported legacy draft before calling the model', dialogs.length >= 1 && dialogs[0].includes('重新生成'), JSON.stringify(dialogs.slice(-1)));
  await page.screenshot({ path: shot('21-flow7-script-generated-paper.png') });

  const scriptEdited = await page.locator('#f7-script-text').inputValue() + '\n【手改剧本】结尾补一句：彩带飘向镜头。';
  await page.locator('#f7-script-text').fill(scriptEdited);
  await page.waitForTimeout(900);
  check('editing script autosaves draft to 01.剧本/剧本.md (debounced write)', existsFixture('01.剧本/剧本.md') && readFixture('01.剧本/剧本.md').includes('【手改剧本】'));
  await page.locator('[data-act="f7-confirm"][data-f7-stage="script"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="script"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 20000 });
  await page.waitForTimeout(250);
  const afterScriptConfirm = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="script"]');
    return {
      done: st.classList.contains('f7-state-done'), text: st.textContent,
      scriptReadOnly: sr.querySelector('#f7-script-text').readOnly,
      unlock: !!st.querySelector('[data-act="f7-unlock"][data-f7-stage="script"]'),
      pipeDone: sr.querySelector('#pipeline-bar [data-view="fs-script"]').classList.contains('f7-step-done'),
      pipeSub: sr.querySelector('#pipeline-bar [data-view="fs-script"] .pipe-sub').textContent,
      title: sr.querySelector('#vs-st-sub') ? sr.querySelector('#vs-st-sub').textContent : ''
    };
  });
  check('剧本定稿 turns module status green 已定稿, locks textarea readonly and offers 解锁修改', afterScriptConfirm.done && afterScriptConfirm.text.includes('已定稿') && afterScriptConfirm.scriptReadOnly === true && afterScriptConfirm.unlock, JSON.stringify({ done: afterScriptConfirm.done, ro: afterScriptConfirm.scriptReadOnly, unlock: afterScriptConfirm.unlock }));
  check('pipeline step + topbar status show green 已定稿 for 剧本', afterScriptConfirm.pipeDone && afterScriptConfirm.pipeSub.includes('已定稿') && afterScriptConfirm.title === '已定稿', JSON.stringify({ pipeDone: afterScriptConfirm.pipeDone, sub: afterScriptConfirm.pipeSub }));
  check('剧本定稿 saves edited text to 01.剧本/剧本.md without touching legacy md', readFixture('01.剧本/剧本.md').trim() === scriptEdited.trim() && fs.readFileSync(legacyMdFixturePath, 'utf8') === legacyMdOriginal);
  const charCalls = mockCallsOf('char');
  check('剧本定稿 automatically calls DSH model to generate 角色提示词 (char stage)', charCalls.length === 1 && charCalls[0].user.includes('【手改剧本】') && charCalls[0].system.includes('[flow7-stage:char]'), 'char calls=' + charCalls.length);
  check('自动生成的 02.角色/角色提示词.md 已写入（全局风格+4角色）', existsFixture('02.角色/角色提示词.md') && readFixture('02.角色/角色提示词.md').includes('## 全局风格与画幅') && readFixture('02.角色/角色提示词.md').includes('MOCK-') && (readFixture('02.角色/角色提示词.md').match(/^## 角色 /gm) || []).length === 4);
  await page.screenshot({ path: shot('22-flow7-script-done-paper.png') });

  // =========================================================================
  console.log('\n[4] 角色：prompts + images, copy button, edit, confirm → auto storyboard');
  await nav('fs-char');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('.f7-char-card').length === 4; }, null, { timeout: 8000 });
  await page.waitForTimeout(600);
  const charInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const cards = Array.from(sr.querySelectorAll('.f7-char-card'));
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="char"]');
    return {
      count: cards.length,
      keys: cards.map((c) => c.getAttribute('data-f7-char')),
      prompts: cards.map((c) => c.querySelector('textarea').value),
      imgs: cards.map((c) => { const im = c.querySelector('img.f7-thumb'); return im ? { src: im.getAttribute('src'), w: im.naturalWidth } : null; }),
      thumbs: sr.querySelectorAll('.f7-thumb-btn').length,
      todo: st.classList.contains('f7-state-todo'), stText: st.textContent,
      globalStyle: (sr.querySelector('[data-f7="globalStyle"]') || {}).value || '',
      aspect: (sr.querySelector('[data-f7="aspect"]') || {}).value || '',
      readOnly: cards[0].querySelector('textarea').readOnly
    };
  });
  check('角色 page renders 4 character cards with model-generated prompts (still 未定稿 editable)', charInfo.count === 4 && charInfo.keys.join('') === 'ABCD' && charInfo.prompts.every((p) => p.includes('MOCK-') && p.includes('全身定妆照')) && charInfo.todo && charInfo.readOnly === false, JSON.stringify({ count: charInfo.count, keys: charInfo.keys }));
  check('角色 page shows 全局风格与画幅定调 from model + 16:9 aspect', charInfo.globalStyle.includes('MOCK-') && charInfo.globalStyle.includes('全局风格') && charInfo.aspect === '16:9');
  check('角色 page displays real 02.角色 images as clickable thumbnails (4 loaded from folder-media)', charInfo.thumbs === 4 && charInfo.imgs.every((i) => i && /\/folder-media\/[^/]+\/02\.%E8%A7%92%E8%89%B2\//.test(i.src)) && charInfo.imgs.every((i) => i.w > 0), JSON.stringify(charInfo.imgs.map((i) => i && i.src.slice(-30))));
  const charLayout = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const grid = sr.querySelector('.f7-char-grid');
    const card = sr.querySelector('.f7-char-card[data-f7-char="A"]');
    const im = card.querySelector('.f7-char-img-btn img.f7-thumb');
    const r = card.getBoundingClientRect(), ir = im.getBoundingClientRect();
    return { cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length, cardW: Math.round(r.width), imgW: Math.round(ir.width), imgH: Math.round(ir.height), natW: im.naturalWidth, natH: im.naturalHeight, objFit: getComputedStyle(im).objectFit, taH: Math.round(card.querySelector('textarea').getBoundingClientRect().height), cardOverflow: card.scrollWidth - card.clientWidth };
  });
  const ratioDiff = Math.abs(charLayout.imgW / charLayout.imgH - charLayout.natW / charLayout.natH);
  check('角色 cards are enlarged: 2-column grid, card width ≥ 600px at 1440 viewport, taller prompt box (≥ 190px)', charLayout.cols === 2 && charLayout.cardW >= 600 && charLayout.taH >= 190, JSON.stringify({ cols: charLayout.cols, cardW: charLayout.cardW, taH: charLayout.taH }));
  check('角色 image below is displayed complete (object-fit contain, natural aspect kept, bigger than old 132×96 cropped thumb)', charLayout.objFit === 'contain' && ratioDiff < 0.02 && charLayout.imgW >= 300 && charLayout.imgH >= 400 && charLayout.imgH <= 621 && charLayout.cardOverflow <= 1, JSON.stringify(charLayout));
  await page.locator('.f7-char-card[data-f7-char="A"] .f7-char-img-btn').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot('23b-flow7-char-paper-image.png') });
  await page.evaluate(() => { document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#content').scrollTop = 0; });
  await page.waitForTimeout(150);
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="char:A"]', charInfo.prompts[0], '角色A 复制提示词 button');
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="global"]', '画幅：16:9\n' + charInfo.globalStyle, '全局风格 复制 button');
  await page.screenshot({ path: shot('23-flow7-char-paper.png') });

  // image lightbox on character portrait
  await page.locator('.f7-char-card[data-f7-char="A"] .f7-thumb-btn').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const d = sr.querySelector('#dlg-image'); const im = sr.querySelector('#dlg-image-el'); return d && d.open && im && im.complete && im.naturalWidth > 0; }, null, { timeout: 6000 });
  const lb = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const d = sr.querySelector('#dlg-image'); const vd = sr.querySelector('#dlg-video'); const im = sr.querySelector('#dlg-image-el');
    const st = sr.querySelector('#dlg-image-stage'); const r = im.getBoundingClientRect(), sR = st.getBoundingClientRect();
    return { open: d.open, videoOpen: vd.open, title: sr.querySelector('#dlg-image-title').textContent, w: Math.round(r.width), h: Math.round(r.height), fits: r.top >= sR.top - 2 && r.bottom <= sR.bottom + 2 && r.left >= sR.left - 2 && r.right <= sR.right + 2 };
  });
  check('角色 thumbnail click opens pure image lightbox fitted to stage', lb.open && !lb.videoOpen && lb.title.includes('角色A') && lb.w > 100 && lb.h > 100 && lb.fits, JSON.stringify(lb));
  await page.locator('[data-img-zoom="in"]').click(); await page.waitForTimeout(90);
  const zoomedW = await page.evaluate(() => Math.round(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-image-el').getBoundingClientRect().width));
  check('lightbox 放大 button enlarges image', zoomedW > lb.w + 10, lb.w + ' -> ' + zoomedW);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check('Escape closes image lightbox', !(await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-image').open)));

  // edit + confirm char
  await page.locator('.f7-char-card[data-f7-char="A"] textarea').fill('【手改角色】MOCK-角色A 定妆：樱桃红露肩圣诞短裙，红色贝雷帽，白色过膝袜');
  await page.locator('[data-act="f7-confirm"][data-f7-stage="char"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="char"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 20000 });
  await page.waitForTimeout(250);
  const sbCalls = mockCallsOf('storyboard');
  check('角色定稿 writes edited prompt to 02.角色/角色提示词.md', readFixture('02.角色/角色提示词.md').includes('【手改角色】MOCK-角色A 定妆'));
  check('角色定稿 automatically calls DSH model for 脚本 (storyboard stage) with edited prompt', sbCalls.length === 1 && sbCalls[0].user.includes('【手改角色】') && sbCalls[0].system.includes('[flow7-stage:storyboard]'), 'calls=' + sbCalls.length);
  check('自动生成的 03.脚本/分镜脚本.md 已写入 3 镜表格', existsFixture('03.脚本/分镜脚本.md') && readFixture('03.脚本/分镜脚本.md').includes('| 镜号 | 建议秒数 |') && (readFixture('03.脚本/分镜脚本.md').match(/^\| \d+ \|/gm) || []).length === 3);
  check('角色定稿后 textarea readonly + 解锁按钮 + 角色 pipeline 步骤绿色', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('.f7-char-card textarea').readOnly && !!sr.querySelector('[data-act="f7-unlock"][data-f7-stage="char"]') && sr.querySelector('#pipeline-bar [data-view="fs-char"]').classList.contains('f7-step-done'); }));

  // =========================================================================
  console.log('\n[5] 脚本：table edit, copy-all shortcut, confirm → auto keyframe prompts');
  await nav('fs-storyboard');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)').length === 3; }, null, { timeout: 6000 });
  const sbInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const rows = Array.from(sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)'));
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="storyboard"]');
    return {
      rows: rows.map((r) => ({ label: r.getAttribute('data-f7-label'), combined: r.querySelector('[data-f7="sbCombined"]').value, dur: r.querySelector('[data-f7="sbDur"]').value, sound: r.querySelector('[data-f7="sbSound"]').value })),
      todo: st.classList.contains('f7-state-todo'),
      headActions: Array.from(sr.querySelectorAll('.f7-view-head .f7-head-actions [data-act]')).map((b) => b.getAttribute('data-act') + ':' + (b.getAttribute('data-f7-copy') || b.getAttribute('data-f7-stage') || '')),
      copyAllTopRight: !!sr.querySelector('.f7-view-head .f7-head-actions [data-act="f7-copy"][data-f7-copy="storyboard-all"]')
    };
  });
  check('脚本 page shows 3 model-generated storyboard rows (未定稿 red, editable)', sbInfo.rows.length === 3 && sbInfo.rows.map((r) => r.label).join('') === '123' && sbInfo.rows.every((r) => r.combined.includes('景别与运镜：MOCK-') && r.combined.includes('画面与角色动作：') && r.combined.includes('转场：') && r.sound.includes('MOCK-')) && sbInfo.todo, JSON.stringify(sbInfo.rows.map((r) => r.dur)));
  check('右上角有「复制整份脚本（综合提示词）」快捷复制按钮', sbInfo.copyAllTopRight, JSON.stringify(sbInfo.headActions));
  const expectedAll = sbInfo.rows.map((r) => '镜头' + r.label + '（建议 ' + r.dur + 's）\n' + r.combined.trim()).join('\n\n');
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="storyboard-all"]', expectedAll, '脚本页右上角 复制整份脚本');
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="storyboard:2"]', sbInfo.rows[1].combined, '脚本第2行 复制本镜');
  await page.screenshot({ path: shot('24-flow7-storyboard-paper.png') });

  const row2Edited = '景别与运镜：特写，镜头缓缓推近\n画面与角色动作：【手改脚本】角色B甩红围巾擦镜，四人镜前亮相\n转场：围巾遮挡转场';
  await page.locator('.f7-script-row[data-f7-label="2"] [data-f7="sbCombined"]').fill(row2Edited);
  await page.locator('[data-act="f7-confirm"][data-f7-stage="storyboard"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="storyboard"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 20000 });
  await page.waitForTimeout(250);
  const kfCalls = mockCallsOf('keyframe');
  check('脚本定稿 saves edited row to 03.脚本/分镜脚本.md', readFixture('03.脚本/分镜脚本.md').includes('【手改脚本】角色B甩红围巾擦镜'));
  check('脚本定稿 automatically calls DSH model for 关键帧提示词 with edited shots', kfCalls.length === 1 && kfCalls[0].user.includes('【手改脚本】') && kfCalls[0].system.includes('[flow7-stage:keyframe]'));
  check('自动生成的 04.关键帧/关键帧提示词.md 已写入 3 镜', existsFixture('04.关键帧/关键帧提示词.md') && (readFixture('04.关键帧/关键帧提示词.md').match(/^## 镜头 /gm) || []).length === 3 && readFixture('04.关键帧/关键帧提示词.md').includes('MOCK-'));
  check('脚本定稿后 readonly + 解锁按钮 + 脚本 pipeline 步骤绿色', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('.f7-script-row[data-f7-label="1"] [data-f7="sbCombined"]').readOnly && !!sr.querySelector('[data-act="f7-unlock"][data-f7-stage="storyboard"]') && sr.querySelector('#pipeline-bar [data-view="fs-storyboard"]').classList.contains('f7-step-done'); }));

  // =========================================================================
  console.log('\n[6] 关键帧：prompt copy, media refresh picks up new 04.关键帧 image, confirm → auto shot prompts');
  await nav('fs-keyframe');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('.f7-kf-card').length === 3; }, null, { timeout: 6000 });
  const kfInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const cards = Array.from(sr.querySelectorAll('.f7-kf-card'));
    return { count: cards.length, labels: cards.map((c) => c.getAttribute('data-f7-label')), prompts: cards.map((c) => c.querySelector('textarea').value), copies: cards.map((c) => !!c.querySelector('[data-act="f7-copy"][data-f7-copy^="keyframe:"]')), empty: sr.querySelectorAll('.f7-kf-card .f7-empty-media').length, firstImg: (cards[0].querySelector('img.f7-thumb') || { getAttribute: function () { return ''; } }).getAttribute('src'), todo: sr.querySelector('.f7-statusbar[data-f7-stage="keyframe"]').classList.contains('f7-state-todo') };
  });
  check('关键帧 page shows 3 prompt cards, each with top-right copy button (04.关键帧 has no disk image yet)', kfInfo.count === 3 && kfInfo.labels.join('') === '123' && kfInfo.prompts.every((p) => p.includes('MOCK-') && p.includes('关键帧')) && kfInfo.copies.every(Boolean) && kfInfo.todo && kfInfo.firstImg.indexOf('/04.%E5%85%B3%E9%94%AE%E5%B8%A7/') === -1, JSON.stringify({ count: kfInfo.count, empty: kfInfo.empty, firstImg: kfInfo.firstImg }));
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="keyframe:1"]', kfInfo.prompts[0], '关键帧 镜头1 复制提示词');
  // drop a new keyframe image into the temp 04.关键帧 folder, then 刷新项目素材
  linkOrCopy(path.join(fixtureRoot, '02.角色', '角色A.png'), path.join(fixtureRoot, '04.关键帧', '镜头1.png'));
  await page.locator('[data-act="f7-refresh-disk"]').first().click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const im = sr.querySelector('.f7-kf-card[data-f7-label="1"] img.f7-thumb'); return im && im.getAttribute('src').indexOf('/04.') !== -1 && im.complete && im.naturalWidth > 0; }, null, { timeout: 8000 });
  const kfImg = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const im = sr.querySelector('.f7-kf-card[data-f7-label="1"] img.f7-thumb'); return { src: im.getAttribute('src'), w: im.naturalWidth, promptKept: sr.querySelector('.f7-kf-card[data-f7-label="1"] textarea').value.includes('MOCK-') }; });
  check('刷新项目素材 picks up new 04.关键帧/镜头1.png into 镜头1 card without clobbering prompts', /\/folder-media\/.+\/04\.%E5%85%B3%E9%94%AE%E5%B8%A7\/%E9%95%9C%E5%A4%B41\.png/.test(kfImg.src) && kfImg.src !== kfInfo.firstImg && kfImg.w > 0 && kfImg.promptKept, JSON.stringify(kfImg));
  await page.screenshot({ path: shot('25-flow7-keyframe-paper.png') });

  await page.locator('[data-act="f7-confirm"][data-f7-stage="keyframe"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="keyframe"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 20000 });
  await page.waitForTimeout(250);
  const shotCalls = mockCallsOf('shot');
  check('关键帧定稿 writes 04.关键帧/关键帧提示词.md and auto-calls DSH model for 分镜提示词', existsFixture('04.关键帧/关键帧提示词.md') && shotCalls.length === 1 && shotCalls[0].user.includes('关键帧1') && shotCalls[0].system.includes('[flow7-stage:shot]'), 'shot calls=' + shotCalls.length);
  check('自动生成的 05.分镜/分镜提示词.md 已写入 3 镜', existsFixture('05.分镜/分镜提示词.md') && (readFixture('05.分镜/分镜提示词.md').match(/^## 镜头 /gm) || []).length === 3 && readFixture('05.分镜/分镜提示词.md').includes('MOCK-'));
  check('关键帧定稿后 readonly + 解锁按钮 + 关键帧 pipeline 步骤绿色', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('.f7-kf-card textarea').readOnly && !!sr.querySelector('[data-act="f7-unlock"][data-f7-stage="keyframe"]') && sr.querySelector('#pipeline-bar [data-view="fs-keyframe"]').classList.contains('f7-step-done'); }));

  // =========================================================================
  console.log('\n[7] 分镜：per-shot 定稿 (partial → all green), copy, sound-on video modal');
  await nav('fs-shot');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('.f7-shot-card').length === 3; }, null, { timeout: 6000 });
  await page.waitForTimeout(400);
  const shotInit = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const cards = Array.from(sr.querySelectorAll('.f7-shot-card'));
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"]');
    return {
      count: cards.length,
      labels: cards.map((c) => c.getAttribute('data-f7-label')),
      states: cards.map((c) => c.getAttribute('data-f7-state')),
      todoCls: cards.every((c) => c.classList.contains('f7-shot-todo')),
      prompts: cards.map((c) => c.querySelector('[data-f7="shotPrompt"]').value),
      videos: cards.map((c) => { const m = c.querySelector('.f7-shot-media'); return { url: m.getAttribute('data-f7-url'), hasVideo: !!m.getAttribute('data-f7-url'), badge: (m.querySelector('.f7-video-badge') || {}).textContent || '' }; }),
      statusTodo: st.classList.contains('f7-state-todo'), statusText: st.textContent,
      pipePartial: sr.querySelector('#pipeline-bar [data-view="fs-shot"]').classList.contains('f7-step-todo'),
      bg: getComputedStyle(cards[0]).backgroundColor,
      pillIconColor: getComputedStyle(cards[0].querySelector('.f7-shot-pill .ic')).color,
      confirmBtns: cards.map((c) => !!c.querySelector('[data-act="f7-confirm-shot"]'))
    };
  });
  check('分镜 page shows 3 shot cards, all red 未定稿 with per-shot 分镜定稿 buttons', shotInit.count === 3 && shotInit.labels.join('') === '123' && shotInit.states.every((s) => s === 'todo') && shotInit.todoCls && shotInit.confirmBtns.every(Boolean) && shotInit.prompts.every((p) => p.includes('MOCK-') && p.includes('视频提示词')), JSON.stringify({ count: shotInit.count, states: shotInit.states }));
  check('分镜 module status text shows 未定稿 · 已定稿 0/3 and pipeline step is red', shotInit.statusTodo && /未定稿.*0\/3/.test(shotInit.statusText) && shotInit.pipePartial, shotInit.statusText.replace(/\s+/g, ' ').slice(0, 120));
  check('each shot card finds its real 05.分镜/镜头N.mp4 from disk (3 playable video entries)', shotInit.videos.every((v) => v.hasVideo && /\/folder-media\/.+\/05\.%E5%88%86%E9%95%9C\/%E9%95%9C%E5%A4%B4[123]\.mp4/.test(v.url)) && shotInit.videos.every((v) => v.badge.includes('点击播放')), JSON.stringify(shotInit.videos.map((v) => v.url && v.url.slice(-22))));
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="shot:1"]', shotInit.prompts[0], '分镜 镜头1 复制提示词');
  await page.screenshot({ path: shot('26-flow7-shot-todo-paper.png') });

  // Video modal: click shot 1 media → unmuted real clip, playing; close pauses
  await page.locator('.f7-shot-card[data-f7-label="1"] .f7-shot-media').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const d = sr.querySelector('#dlg-video'), v = sr.querySelector('#dlg-video-el'); return d && d.open && v && v.readyState >= 2; }, null, { timeout: 12000 });
  const v1 = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const d = sr.querySelector('#dlg-video'), v = sr.querySelector('#dlg-video-el'); const r = v.getBoundingClientRect(); return { src: v.getAttribute('src'), muted: v.muted, vol: v.volume, paused: v.paused, t: v.currentTime, h: Math.round(r.height), title: sr.querySelector('#dlg-video-title').textContent, meta: sr.querySelector('#dlg-video-meta').textContent, imgOpen: sr.querySelector('#dlg-image').open }; });
  await page.waitForTimeout(700);
  const v2 = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const v = sr.querySelector('#dlg-video-el'); return { t: v.currentTime, paused: v.paused, muted: v.muted, vol: v.volume }; });
  check('clicking 分镜 media opens enlarged video dialog, unmuted with volume 1 and plays the real 05.分镜 clip', /\/folder-media\/.+\/05\.%E5%88%86%E9%95%9C\/%E9%95%9C%E5%A4%B41\.mp4/.test(v1.src) && v1.muted === false && v1.vol === 1 && v2.paused === false && v2.muted === false && v2.t > v1.t && v1.h >= 300 && v1.title.includes('镜头 1') && !v1.imgOpen, JSON.stringify({ v1: { src: v1.src.slice(-30), muted: v1.muted, vol: v1.vol, t: v1.t, h: v1.h }, v2 }));
  await page.screenshot({ path: shot('27-flow7-video-modal-paper.png') });
  await page.locator('#dlg-video [data-close-dlg="dlg-video"]').click();
  await page.waitForTimeout(180);
  check('closing video dialog pauses playback', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return !sr.querySelector('#dlg-video').open && sr.querySelector('#dlg-video-el').paused; }));
  // keyboard Enter on media triggers play
  await page.locator('.f7-shot-card[data-f7-label="2"] .f7-shot-media').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('#dlg-video').open; }, null, { timeout: 4000 });
  check('keyboard Enter on focused 分镜 media opens the video dialog', await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-video-el').getAttribute('src').includes('%E9%95%9C%E5%A4%B42.mp4')));
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);

  // per-shot confirm: only shot 1
  await page.locator('[data-act="f7-confirm-shot"][data-f7-label="1"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const c = sr.querySelector('.f7-shot-card[data-f7-label="1"]'); return c && c.getAttribute('data-f7-state') === 'done' && !sr.querySelector('.f7-busybar'); }, null, { timeout: 8000 });
  await page.waitForTimeout(200);
  const partial = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const cards = Array.from(sr.querySelectorAll('.f7-shot-card'));
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"]');
    const pipe = sr.querySelector('#pipeline-bar [data-view="fs-shot"]');
    return {
      states: cards.map((c) => c.getAttribute('data-f7-state')),
      card1ReadOnly: cards[0].querySelector('textarea').readOnly, card2ReadOnly: cards[1].querySelector('textarea').readOnly,
      card1DoneClass: cards[0].classList.contains('f7-shot-done'), card1Bg: getComputedStyle(cards[0]).backgroundColor,
      card1PillIcon: getComputedStyle(cards[0].querySelector('.f7-shot-pill .ic')).color, card2PillIcon: getComputedStyle(cards[1].querySelector('.f7-shot-pill .ic')).color,
      statusText: st.textContent, statusTodo: st.classList.contains('f7-state-todo'),
      pipePartial: pipe.classList.contains('f7-step-partial'), pipeSub: pipe.querySelector('.pipe-sub').textContent
    };
  });
  check('逐镜定稿: after confirming shot 1 only → shot1 done icon green, shot2&3 stay todo icon red; card surfaces stay neutral (reference style)', partial.states.join(',') === 'done,todo,todo' && partial.card1DoneClass && partial.card1ReadOnly === true && partial.card2ReadOnly === false && partial.card1Bg === shotInit.bg && isGreenish(partial.card1PillIcon) && isReddish(partial.card2PillIcon) && partial.card2PillIcon === shotInit.pillIconColor, JSON.stringify({ states: partial.states, bg: partial.card1Bg, old: shotInit.bg, icon1: partial.card1PillIcon, icon2: partial.card2PillIcon }));
  check('分镜 module stays red 未定稿 · 已定稿 1/3 (not green) until all shots done; pipeline step partial shows 1/3', partial.statusTodo && /未定稿.*1\/3/.test(partial.statusText) && partial.pipePartial && partial.pipeSub.includes('1/3'), JSON.stringify({ pipe: partial.pipeSub }));
  await page.screenshot({ path: shot('28-flow7-shot-partial-paper.png') });

  await page.locator('[data-act="f7-confirm-shot"][data-f7-label="2"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('.f7-shot-card[data-f7-label="2"]').getAttribute('data-f7-state') === 'done' && !sr.querySelector('.f7-busybar'); }, null, { timeout: 8000 });
  check('after confirming 2/3 shots module is still red 未定稿 (2/3)', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"]'); return st.classList.contains('f7-state-todo') && /2\/3/.test(st.textContent) && sr.querySelector('#pipeline-bar [data-view="fs-shot"]').classList.contains('f7-step-partial'); }));
  await page.locator('[data-act="f7-confirm-shot"][data-f7-label="3"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 8000 });
  await page.waitForTimeout(250);
  const shotDone = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"]');
    const pipe = sr.querySelector('#pipeline-bar [data-view="fs-shot"]');
    return { done: st.classList.contains('f7-state-done'), text: st.textContent, allReadOnly: Array.from(sr.querySelectorAll('.f7-shot-card textarea')).every((t) => t.readOnly), pipeDone: pipe.classList.contains('f7-step-done'), pipeSub: pipe.querySelector('.pipe-sub').textContent, unlockAll: !!sr.querySelector('[data-act="f7-unlock-all-shot"]') };
  });
  check('全部镜头定稿后分镜模块整体变绿 已定稿 + pipeline step done 已定稿', shotDone.done && shotDone.text.includes('已定稿') && shotDone.allReadOnly && shotDone.pipeDone && shotDone.pipeSub.trim() === '已定稿' && shotDone.unlockAll, JSON.stringify({ pipe: shotDone.pipeSub }));
  await page.screenshot({ path: shot('29-flow7-shot-done-paper.png') });

  // =========================================================================
  console.log('\n[8] 声音 & 成品：generate, edit, copy, confirm');
  await nav('fs-sound');
  check('声音 page starts with empty state (no fake content) and a 生成声音建议 button', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="sound"]'); return st.classList.contains('f7-state-todo') && !!sr.querySelector('.f7-empty') && !!sr.querySelector('.f7-empty [data-act="f7-regen"][data-f7-stage="sound"]'); }));
  await page.locator('[data-act="f7-regen"][data-f7-stage="sound"]').first().click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const ta = sr.querySelector('[data-f7="soundBgm"]'); return ta && ta.value.includes('MOCK-') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 12000 });
  await page.waitForTimeout(200);
  const soundInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="sound"]');
    return { bgm: sr.querySelector('[data-f7="soundBgm"]').value, cues: Array.from(sr.querySelectorAll('.f7-sound-row')).map((r) => ({ label: r.getAttribute('data-f7-label'), text: r.querySelector('textarea').value })), todo: st.classList.contains('f7-state-todo'), editable: !sr.querySelector('[data-f7="soundBgm"]').readOnly };
  });
  check('声音建议生成：BGM + 3 条对应位置特效音来自 DSH 模型，仍为未定稿可编辑', soundInfo.bgm.includes('BGM') && soundInfo.cues.length === 3 && soundInfo.cues.every((c, i) => c.label === String(i + 1) && c.text.includes('音效')) && soundInfo.todo && soundInfo.editable, JSON.stringify({ bgm: soundInfo.bgm.slice(0, 30), cues: soundInfo.cues.length }));
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="sound-bgm"]', soundInfo.bgm, '声音 BGM 复制 button');
  const soundEditedBgm = soundInfo.bgm + ' 【手改BGM：结尾加钟琴渐弱】';
  await page.locator('[data-f7="soundBgm"]').fill(soundEditedBgm);
  await page.locator('[data-act="f7-confirm"][data-f7-stage="sound"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="sound"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 8000 });
  check('声音定稿 saves 06.声音/声音方案.md with edited BGM and cues, locks textarea', existsFixture('06.声音/声音方案.md') && readFixture('06.声音/声音方案.md').includes('【手改BGM：结尾加钟琴渐弱】') && readFixture('06.声音/声音方案.md').includes('## 镜头 3') && await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('[data-f7="soundBgm"]').readOnly && sr.querySelector('#pipeline-bar [data-view="fs-sound"]').classList.contains('f7-step-done'); }));
  await page.screenshot({ path: shot('30-flow7-sound-done-paper.png') });

  await nav('fs-final');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('.f7-final-card').length === 1; }, null, { timeout: 8000 });
  const finalInfo = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="final"]'); const card = sr.querySelector('.f7-final-card'); return { name: (card.querySelector('.f7-final-name') || {}).textContent || '', hasPlay: !!card.querySelector('[data-act="play-output"]'), statusText: st.textContent, todo: st.classList.contains('f7-state-todo') }; });
  check('成品 page shows 07.成品/12月21日.mp4 read-only card with 带声音播放成片 button, status 待确认成片', finalInfo.name.includes('12月21日.mp4') && finalInfo.hasPlay && finalInfo.todo && finalInfo.statusText.includes('待确认成片'), JSON.stringify(finalInfo));
  await page.locator('.f7-final-card [data-act="play-output"]').first().click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const d = sr.querySelector('#dlg-video'), v = sr.querySelector('#dlg-video-el'); return d && d.open && v && v.readyState >= 1; }, null, { timeout: 12000 });
  const fv = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const v = sr.querySelector('#dlg-video-el'); return { src: v.getAttribute('src'), muted: v.muted, vol: v.volume, controls: v.controls }; });
  check('成品 带声播放 opens video dialog on real 07.成品 file, unmuted controls on', /\/folder-media\/.+\/07\.%E6%88%90%E5%93%81\/12%E6%9C%8821%E6%97%A5\.mp4/.test(fv.src) && fv.muted === false && fv.vol === 1 && fv.controls === true, JSON.stringify(fv));
  await page.locator('#dlg-video [data-close-dlg="dlg-video"]').click(); await page.waitForTimeout(150);
  await page.locator('[data-act="f7-confirm"][data-f7-stage="final"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="final"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 6000 });
  await page.waitForTimeout(250);
  check('确认成片定稿 turns 成品 green and completes all 7 pipeline steps', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('#pipeline-bar .pipe-step.f7-step-done').length === 7; }));
  await page.screenshot({ path: shot('31-flow7-final-paper.png') });
  const f7AllDone = await waitForF7((f) => f.done && f.done.final && f.done.sound && f.shotDone && f.shotDone['1'] && f.shotDone['3']);
  check('persisted state stores all done flags, per-shot shotDone, edits and prompts', f7AllDone.done.script && f7AllDone.done.char && f7AllDone.done.storyboard && f7AllDone.done.keyframe && f7AllDone.done.sound && f7AllDone.done.final && Object.keys(f7AllDone.shotDone).length === 3 && f7AllDone.scriptText.includes('【手改剧本】') && f7AllDone.charPrompts[0].prompt.includes('【手改角色】'));

  // =========================================================================
  console.log('\n[9] all-done three skins: red/green status contrast & screenshots');
  for (const skin of ['paper', 'handmade', 'studio']) {
    await setSkinLive(skin);
    await nav('fs-shot');
    await page.waitForTimeout(250);
    const contrast = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      function rgb(str) { const m = String(str).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return p.length === 4 ? p.slice(0, 3).concat([p[3]]) : p.slice(0, 3).concat([1]); }
      function lum(c) { const a = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }
      function ratio(fg, bg) { const l1 = lum(fg), l2 = lum(bg); const hi = Math.max(l1, l2), lo = Math.min(l1, l2); return (hi + 0.05) / (lo + 0.05); }
      function effBg(el) { const chain = []; for (let n = el; n && n.nodeType === 1; n = n.parentElement) chain.push(n); let bg = [0, 0, 0, 0]; for (let i = chain.length - 1; i >= 0; i--) { const c = rgb(getComputedStyle(chain[i]).backgroundColor); if (!c || c[3] === 0) continue; const a = c[3]; bg = [c[0] * a + bg[0] * (1 - a), c[1] * a + bg[1] * (1 - a), c[2] * a + bg[2] * (1 - a), a + bg[3] * (1 - a)]; } return bg.slice(0, 3).concat([1]); }
      function fgOf(el) { const c = rgb(getComputedStyle(el).color); const bg = effBg(el); const a = c[3]; return [c[0] * a + bg[0] * (1 - a), c[1] * a + bg[1] * (1 - a), c[2] * a + bg[2] * (1 - a)]; }
      const el = (sel) => sr.querySelector(sel);
      const st = el('.f7-statusbar[data-f7-stage="shot"]'); const badge = st.querySelector('.f7-state-badge'); const hint = st.querySelector('.f7-state-hint');
      const card = el('.f7-shot-card[data-f7-state="done"]'); const pill = card.querySelector('.f7-shot-pill');
      const pipeStep = el('#pipeline-bar [data-view="fs-keyframe"]'); const pipeSub = pipeStep.querySelector('.pipe-sub');
      const doneBg = effBg(st);
      return { skin: sr.querySelector('.vs-root').getAttribute('data-skin'), doneBgLum: lum(doneBg), hintRatio: ratio(fgOf(hint), effBg(hint)), badgeRatio: ratio(fgOf(badge), effBg(badge)), pillRatio: ratio(fgOf(pill), effBg(pill)), pipeSubRatio: ratio(fgOf(pipeSub), effBg(pipeSub)), text: st.textContent.includes('已定稿') };
    });
    check(skin + ': green done status has readable contrast (badge ≥ 4.5, hint ≥ 3.0, shot pill ≥ 4.5, pipeline sub ≥ 3.0) and text label 已定稿', contrast.text && contrast.badgeRatio >= 4.5 && contrast.hintRatio >= 3.0 && contrast.pillRatio >= 4.5 && contrast.pipeSubRatio >= 3.0, JSON.stringify({ badge: +contrast.badgeRatio.toFixed(2), hint: +contrast.hintRatio.toFixed(2), pill: +contrast.pillRatio.toFixed(2), pipe: +contrast.pipeSubRatio.toFixed(2), lum: +contrast.doneBgLum.toFixed(3) }));
    if (skin === 'studio') check('studio skin uses dark translucent green/red surfaces (not bright paper tints)', contrast.doneBgLum < 0.25, 'lum=' + contrast.doneBgLum.toFixed(3));
    const neutral = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const root = sr.querySelector('.vs-root');
      const probe = document.createElement('div'); probe.style.background = 'var(--panel)'; root.appendChild(probe);
      const panelBg = getComputedStyle(probe).backgroundColor; probe.remove();
      const bg = (sel) => getComputedStyle(sr.querySelector(sel)).backgroundColor;
      const col = (sel) => getComputedStyle(sr.querySelector(sel)).color;
      return { panelBg, statusbarBg: bg('.f7-statusbar[data-f7-stage="shot"]'), shotCardBg: bg('.f7-shot-card[data-f7-state="done"]'), badgeBg: bg('.f7-state-badge'), badgeText: col('.f7-state-badge'), badgeIcon: col('.f7-state-badge .ic'), doneStepBg: bg('#pipeline-bar [data-view="fs-keyframe"]'), doneStepIcon: bg('#pipeline-bar [data-view="fs-keyframe"] .pipe-num'), pillBg: bg('.f7-shot-pill'), pillText: col('.f7-shot-pill'), pillIcon: col('.f7-shot-pill .ic') };
    });
    const stepRgb = rgbNums(neutral.doneStepBg); const stepNeutral = neutral.doneStepBg === 'rgba(0, 0, 0, 0)' || (stepRgb.length >= 3 && Math.max(stepRgb[0], stepRgb[1], stepRgb[2]) - Math.min(stepRgb[0], stepRgb[1], stepRgb[2]) <= 20);
    check(skin + ': reference-style neutral surfaces — status bar & shot card use --panel, badge/pill backgrounds are transparent or panel-2, only the small done icons are green', neutral.statusbarBg === neutral.panelBg && neutral.shotCardBg === neutral.panelBg && neutral.badgeBg === 'rgba(0, 0, 0, 0)' && stepNeutral && isGreenish(neutral.doneStepIcon) && isGreenish(neutral.badgeIcon) && isGreenish(neutral.pillIcon) && neutral.badgeText !== neutral.badgeIcon && neutral.pillText !== neutral.pillIcon, JSON.stringify(neutral));
    const layout = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const studio = sr.querySelector('.studio').getBoundingClientRect(); const c = sr.querySelector('#content').getBoundingClientRect(); const notes = sr.querySelector('.vs-journal-notes'); return { subnav: sr.querySelectorAll('.subnav, #subnav').length, contentLeft: Math.round(c.left - studio.left), contentWidth: Math.round(c.width), studioWidth: Math.round(studio.width), notesVisible: !!notes && getComputedStyle(notes).display !== 'none', overflow: sr.querySelector('#content').scrollWidth - sr.querySelector('#content').clientWidth }; });
    check(skin + ': no sidebar in DOM, content starts at left edge (no blank column) and uses the freed width', layout.subnav === 0 && layout.contentLeft <= (skin === 'handmade' ? 40 : 3) && layout.contentWidth >= layout.studioWidth * (skin === 'handmade' ? 0.7 : 0.94) && layout.overflow <= 4, JSON.stringify(layout));
    await page.screenshot({ path: shot('32-flow7-all-done-' + skin + '.png') });
    await nav('fs-storyboard');
    await page.waitForTimeout(200);
    await page.screenshot({ path: shot('33-flow7-storyboard-done-' + skin + '.png') });
  }
  await setSkinLive('paper');
  await nav('fs-shot');

  // =========================================================================
  console.log('\n[10] upstream-changed rule: never auto-overwrite; manual regenerate; downstream stale badge');
  await nav('fs-storyboard');
  await page.locator('[data-act="f7-unlock"][data-f7-stage="storyboard"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('.f7-statusbar[data-f7-stage="storyboard"]').classList.contains('f7-state-todo') && !sr.querySelector('.f7-script-row[data-f7-label="1"] [data-f7="sbCombined"]').readOnly; }, null, { timeout: 5000 });
  const afterUnlock = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { kfDone: sr.querySelector('#pipeline-bar [data-view="fs-keyframe"]').classList.contains('f7-step-done'), shotDone: sr.querySelector('#pipeline-bar [data-view="fs-shot"]').classList.contains('f7-step-done'), kfChip: (sr.querySelector('#pipeline-bar [data-view="fs-keyframe"] .pipe-sub') || {}).textContent || '', kfHasStaleBar: !!sr.querySelector('.f7-stalebar') }; });
  check('解锁修改 only turns that module red; downstream stays green with no false 上游已更新 badge', afterUnlock.kfDone && afterUnlock.shotDone && !afterUnlock.kfChip.includes('上游已更新') && !afterUnlock.kfHasStaleBar, JSON.stringify(afterUnlock));
  await page.locator('.f7-script-row[data-f7-label="1"] [data-f7="sbCombined"]').fill('景别与运镜：中景，镜头缓慢前推\n画面与角色动作：【上游变更】角色A推门而入，彩带飞舞\n转场：彩带遮挡转场');
  await page.waitForTimeout(550);
  const staleNav = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { kfDone: sr.querySelector('#pipeline-bar [data-view="fs-keyframe"]').classList.contains('f7-step-done'), shotDone: sr.querySelector('#pipeline-bar [data-view="fs-shot"]').classList.contains('f7-step-done'), kfChip: (sr.querySelector('#pipeline-bar [data-view="fs-keyframe"] .pipe-sub') || {}).textContent || '', shotChip: (sr.querySelector('#pipeline-bar [data-view="fs-shot"] .pipe-sub') || {}).textContent || '' }; });
  check('after editing upstream, direct downstream 关键帧 pipeline step shows 上游已更新 amber chip while staying green 已定稿 (not overwritten); 分镜 waits because 关键帧 content is unchanged', staleNav.kfDone && staleNav.shotDone && staleNav.kfChip.includes('上游已更新') && !staleNav.shotChip.includes('上游已更新'), JSON.stringify(staleNav));
  await nav('fs-keyframe');
  const kfStaleView = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="keyframe"]'); const bar = sr.querySelector('.f7-stalebar'); return { done: st.classList.contains('f7-state-done'), staleText: bar ? bar.textContent : '', staleBtn: !!(bar && bar.querySelector('[data-act="f7-regen"][data-f7-stage="keyframe"]')), prompt: sr.querySelector('.f7-kf-card[data-f7-label="1"] textarea').value, readOnly: sr.querySelector('.f7-kf-card[data-f7-label="1"] textarea').readOnly }; });
  check('关键帧 page still shows old keyframe prompt + green 已定稿 + amber bar with 按最新上游重新生成 button', kfStaleView.done && kfStaleView.staleText.includes('上游内容已更新') && kfStaleView.staleText.includes('不自动覆盖') && kfStaleView.staleBtn && kfStaleView.prompt.includes('关键帧1') && kfStaleView.readOnly === true, JSON.stringify({ done: kfStaleView.done, staleBtn: kfStaleView.staleBtn }));
  const oldKfPrompt = kfStaleView.prompt;
  await page.screenshot({ path: shot('34-flow7-stale-keyframe-paper.png') });
  const kfCallsBefore = mockCallsOf('keyframe').length;
  await page.locator('.f7-stalebar [data-act="f7-regen"][data-f7-stage="keyframe"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="keyframe"]'); return st && st.classList.contains('f7-state-todo') && !sr.querySelector('.f7-busybar') && !sr.querySelector('.f7-stalebar'); }, null, { timeout: 15000 });
  await page.waitForTimeout(250);
  const afterRegen = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { prompt: sr.querySelector('.f7-kf-card[data-f7-label="1"] textarea').value, ro: sr.querySelector('.f7-kf-card[data-f7-label="1"] textarea').readOnly, shotDone: sr.querySelector('#pipeline-bar [data-view="fs-shot"]').classList.contains('f7-step-done'), shotChip: sr.querySelector('#pipeline-bar [data-view="fs-shot"] .pipe-sub').textContent }; });
  check('manual 按最新上游重新生成 overwrites keyframe prompts (new model version), makes 关键帧 red editable again; 分镜 stays green but becomes 上游已更新', mockCallsOf('keyframe').length === kfCallsBefore + 1 && afterRegen.prompt !== oldKfPrompt && afterRegen.prompt.includes('MOCK-') && afterRegen.ro === false && afterRegen.shotDone && afterRegen.shotChip.includes('上游已更新'), JSON.stringify({ same: afterRegen.prompt === oldKfPrompt, shotDone: afterRegen.shotDone }));
  const oldShotPrompt = shotInit.prompts[0];
  // re-confirm keyframe → auto-regenerate shot prompts (clears per-shot done)
  await page.locator('[data-act="f7-confirm"][data-f7-stage="keyframe"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="keyframe"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 15000 });
  await page.waitForTimeout(300);
  await nav('fs-shot');
  const shotAfterKf = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const cards = Array.from(sr.querySelectorAll('.f7-shot-card')); const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"]'); return { states: cards.map((c) => c.getAttribute('data-f7-state')), prompt: cards[0].querySelector('textarea').value, statusText: st.textContent, todo: st.classList.contains('f7-state-todo'), pipeTodo: sr.querySelector('#pipeline-bar [data-view="fs-shot"]').classList.contains('f7-step-todo'), pill: sr.querySelector('#pipeline-bar [data-view="fs-shot"] .pipe-sub').textContent }; });
  check('关键帧重新定稿 auto-regenerates 分镜提示词; 分镜 resets to 未定稿 0/3 with new prompts (old confirmed shots cleared)', shotAfterKf.states.join(',') === 'todo,todo,todo' && shotAfterKf.prompt !== oldShotPrompt && shotAfterKf.prompt.includes('MOCK-') && shotAfterKf.todo && /0\/3/.test(shotAfterKf.statusText) && shotAfterKf.pipeTodo && shotAfterKf.pill.includes('0/3'), JSON.stringify({ states: shotAfterKf.states, pill: shotAfterKf.pill }));
  check('upstream 脚本 was NOT overwritten by downstream regeneration', readFixture('03.脚本/分镜脚本.md').includes('【上游变更】角色A推门而入') && await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#pipeline-bar [data-view="fs-storyboard"] .pipe-sub').textContent.includes('未定稿')));

  // mixed-state screenshots across skins (script todo, char done, storyboard todo, keyframe done, shot todo, sound done, final done)
  console.log('\n[11] mixed red/green/amber screenshots across skins');
  for (const skin of ['paper', 'handmade', 'studio']) {
    await setSkinLive(skin);
    await nav('fs-shot');
    await page.waitForTimeout(220);
    await page.screenshot({ path: shot('35-flow7-mixed-shot-' + skin + '.png') });
    await nav('fs-char');
    await page.waitForTimeout(200);
    await page.screenshot({ path: shot('36-flow7-char-done-' + skin + '.png') });
  }
  await setSkinLive('paper');
  await nav('fs-char');

  // =========================================================================
  console.log('\n[12] persistence across reload');
  await page.waitForTimeout(900);
  const persisted = await getState();
  const pf = persisted.flow7ByProject && persisted.flow7ByProject.xmas;
  check('host state persists flow7ByProject (texts, edits, done flags, versions, shotDone)', !!pf && pf.done.script === true && pf.done.char === true && pf.done.storyboard === false && pf.done.keyframe === true && pf.done.sound === true && pf.done.final === true && pf.charPrompts[0].prompt.includes('【手改角色】') && pf.storyboard[0].combined.includes('【上游变更】') && Object.keys(pf.shotDone || {}).length === 0 && pf.ver && pf.builtVer, JSON.stringify(pf && { done: pf.done, ver: pf.ver, builtVer: pf.builtVer }));
  check('persisted snapshot strips transient/media fields (no busy/loadingDisk/charImages bloat)', !!pf && !('busy' in pf) && !('charImages' in pf) && !('shotVideos' in pf) && !('hydrated' in pf), JSON.stringify(pf && Object.keys(pf)));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.f7-page', { timeout: 20000 });
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return !!sr.querySelector('#pipeline-bar [data-view="fs-char"].f7-step-done'); }, null, { timeout: 10000 });
  await page.waitForTimeout(500);
  const reloaded = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const state = {};
    ['fs-script', 'fs-char', 'fs-storyboard', 'fs-keyframe', 'fs-shot', 'fs-sound', 'fs-final'].forEach((v) => { const n = sr.querySelector('#pipeline-bar [data-view="' + v + '"]'); state[v] = (n.classList.contains('f7-step-done') ? 'done' : 'todo') + ':' + ((n.querySelector('.pipe-sub') || {}).textContent || '').trim(); });
    return { view: sr.querySelector('.vs-root').getAttribute('data-view'), states: state, charPrompt: sr.querySelector('.f7-char-card[data-f7-char="A"] textarea') ? sr.querySelector('.f7-char-card[data-f7-char="A"] textarea').value : '' };
  });
  check('reload restores view (角色) and exact per-module red/green statuses + edited prompt', reloaded.view === 'fs-char' && reloaded.states['fs-script'].startsWith('done') && reloaded.states['fs-char'].startsWith('done') && reloaded.states['fs-storyboard'].startsWith('todo') && reloaded.states['fs-keyframe'].startsWith('done') && reloaded.states['fs-shot'].startsWith('todo') && reloaded.states['fs-sound'].startsWith('done') && reloaded.states['fs-final'].startsWith('done') && reloaded.charPrompt.includes('【手改角色】'), JSON.stringify(reloaded.states));
  await nav('fs-keyframe');
  check('after reload keyframe prompts come from persisted latest generation & images re-scanned from disk', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const im = sr.querySelector('.f7-kf-card[data-f7-label="1"] img.f7-thumb'); return sr.querySelector('.f7-kf-card[data-f7-label="1"] textarea').value.includes('MOCK-') && !!im; }));

  // =========================================================================
  console.log('\n[13] model failure surfaces cleanly (no fake fallback text)');
  const consoleErrorsBeforeErrorTest = consoleErrors.length;
  await nav('fs-script');
  await page.locator('[data-act="f7-unlock"][data-f7-stage="script"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const ta = sr.querySelector('#f7-script-text'); return !ta.readOnly; }, null, { timeout: 5000 });
  const scriptBeforeFail = await page.locator('#f7-script-text').inputValue();
  mock.failStages.add('script');
  await page.locator('[data-act="f7-generate"][data-f7-stage="script"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const eb = sr.querySelector('.f7-errorbar'); return !!eb && eb.textContent.includes('mock 模型服务不可用') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 10000 });
  const failedView = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { error: sr.querySelector('.f7-errorbar').textContent, value: sr.querySelector('#f7-script-text').value, todo: sr.querySelector('.f7-statusbar[data-f7-stage="script"]').classList.contains('f7-state-todo'), readonly: sr.querySelector('#f7-script-text').readOnly }; });
  check('model error shows clean red error bar (mock 模型服务不可用) and keeps old script text unchanged / editable / not done', failedView.error.includes('模型生成失败') && failedView.error.includes('mock 模型服务不可用') && failedView.value === scriptBeforeFail && failedView.todo && failedView.readonly === false, JSON.stringify({ err: failedView.error.slice(0, 80), same: failedView.value === scriptBeforeFail }));
  mock.failStages.delete('script');
  await page.locator('[data-act="f7-dismiss-error"]').click();
  await page.waitForTimeout(150);
  check('error bar can be dismissed', await page.evaluate(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-errorbar')));
  check('no console/page errors during the main flow', consoleErrorsBeforeErrorTest === 0 && pageErrors.length === 0, JSON.stringify({ console: consoleErrors.slice(0, 3), page: pageErrors.slice(0, 2) }));

  // =========================================================================
  console.log('\n[14] reset project progress → re-import from fixed files on disk (legacy md untouched)');
  await page.locator('[data-act="f7-reset"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('#pipeline-bar .pipe-step.f7-step-todo').length === 7 && sr.querySelector('#f7-script-text') && sr.querySelector('#f7-script-text').value.length > 100; }, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  const afterReset = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { todos: sr.querySelectorAll('#pipeline-bar .pipe-step.f7-step-todo').length, script: sr.querySelector('#f7-script-text').value, subs: Array.from(sr.querySelectorAll('#pipeline-bar .pipe-step')).map((n) => ((n.querySelector('.pipe-sub') || {}).textContent || '').trim()), toast: sr.querySelector('#toast-wrap').textContent }; });
  check('重置当前项目进度 clears all 7 statuses back to red (no green left; shot 0/3, final 1 个成片)', afterReset.todos === 7 && afterReset.subs.every((p, i) => (i === 4 ? p.includes('0/3') : i === 6 ? p === '1 个成片' : p === '未定稿')), JSON.stringify(afterReset.subs));
  check('after reset, texts re-hydrate from plugin fixed files on disk (剧本.md / 角色提示词.md / 关键帧提示词.md), not legacy md', afterReset.script.includes('【手改剧本】') && afterReset.script.length > 300, 'len=' + afterReset.script.length);
  await nav('fs-char');
  const afterResetChar = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { count: sr.querySelectorAll('.f7-char-card').length, prompt: (sr.querySelector('.f7-char-card textarea') || {}).value || '' }; });
  check('after reset 角色 prompts re-hydrate from 02.角色/角色提示词.md', afterResetChar.count === 4 && afterResetChar.prompt.includes('【手改角色】'));
  await nav('fs-shot');
  const afterResetShot = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { count: sr.querySelectorAll('.f7-shot-card').length, prompt: (sr.querySelector('.f7-shot-card textarea') || {}).value || '' }; });
  check('after reset 分镜 prompts re-hydrate from 05.分镜/分镜提示词.md (3 shots, latest model version)', afterResetShot.count === 3 && afterResetShot.prompt.includes('MOCK-'));

  // final hygiene checks
  check('legacy combined md in fixture untouched by all writes (byte-identical)', fs.readFileSync(legacyMdFixturePath, 'utf8') === legacyMdOriginal);
  check('fixed plugin filenames only: no stray files written to 01.剧本 beyond legacy md + 剧本.md', fs.readdirSync(path.join(fixtureRoot, '01.剧本')).sort().join('|') === [legacyMdName, '剧本.md'].sort().join('|'), fs.readdirSync(path.join(fixtureRoot, '01.剧本')).join(','));
  check('real user folder untouched: user media & legacy md sizes/mtimes identical before vs after tests (plugin-managed fixed files excluded)', JSON.stringify(dirSnapshot(REAL_XMAS_DIR)) === realFolderBefore);
  check('no unexpected console errors, page errors or failed requests across the run', pageErrors.length === 0 && requestFailures.length === 0 && consoleErrors.slice(consoleErrorsBeforeErrorTest).every((t) => /Failed to load resource/.test(t)), JSON.stringify({ pageErrors: pageErrors.slice(0, 3), requestFailures: requestFailures.slice(0, 3), consoleErrors: consoleErrors.slice(consoleErrorsBeforeErrorTest, consoleErrorsBeforeErrorTest + 4) }));

  // switch to su built-in (missing 7-folder structure) must not crash
  await nav('fs-script');
  await page.locator('#project-select').selectOption('su');
  await page.waitForTimeout(900);
  const suInfo = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { hasPage: !!sr.querySelector('#content .f7-page'), title: (sr.querySelector('.f7-view-head h2') || {}).textContent || '', cards: sr.querySelectorAll('.f7-shot-card, .f7-char-card').length, err: window.__vsError || '' }; });
  check('switching to 算力之巅 (no 7-folder layout) still renders the 7-module UI without crashing', suInfo.hasPage && suInfo.title.includes('剧本') && !suInfo.err, JSON.stringify(suInfo));
  await page.locator('#project-select').selectOption('xmas');
  await page.waitForTimeout(600);

  // =========================================================================
  console.log('\n[14b] 「选择文件夹」两段按钮：直接弹系统选择框（不经弹窗）+ 问号悬浮说明文件夹结构');
  await setSkinLive('paper');
  await page.mouse.move(4, 4);
  await page.waitForTimeout(260);
  const segInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const pick = sr.querySelector('#btn-folder-pick');
    const help = sr.querySelector('#btn-folder-pick-help');
    const sep = pick && pick.nextElementSibling;
    const group = sr.querySelector('.folder-pick-group');
    const wrap = sr.querySelector('#folder-pick-wrap');
    const dream = sr.querySelector('#btn-start-dream');
    const chip = sr.querySelector('#btn-folder-path');
    const tip = sr.querySelector('#folder-pick-tip');
    const helpSvg = help && help.querySelector('svg.ic');
    const sepRect = sep ? sep.getBoundingClientRect() : null;
    const helpRect = help && pick ? help.getBoundingClientRect() : null;
    const pickRect = pick ? pick.getBoundingClientRect() : null;
    const groupRect = group ? group.getBoundingClientRect() : null;
    const dreamRect = dream ? dream.getBoundingClientRect() : null;
    return {
      pickExists: !!pick, helpExists: !!help, dlgExists: !!sr.querySelector('#dlg-folder'),
      pickAct: pick ? pick.getAttribute('data-act') : '', pathAct: chip ? chip.getAttribute('data-act') : '',
      pickLabel: pick ? pick.textContent.trim() : '', hasPlusIcon: !!(pick && pick.querySelectorAll('svg.ic path').length >= 2),
      sepIsDiv: !!(sep && sep.classList.contains('folder-pick-divider') && sep.nextElementSibling === help),
      sepWidth: sepRect ? sepRect.width : 0, sepHeight: sepRect ? sepRect.height : 0,
      helpCircle: !!(helpSvg && helpSvg.querySelector('circle') && helpSvg.querySelector('path')),
      helpExpanded: help ? help.getAttribute('aria-expanded') : '', helpCtrl: help ? help.getAttribute('aria-controls') : '',
      tipHiddenInit: tip ? tip.hidden : false, tipDisplay: tip ? getComputedStyle(tip).display : '', role: tip ? tip.getAttribute('role') : '',
      wrapBeforeDream: !!(wrap && wrap.nextElementSibling === dream), groupInsideWrap: !!(wrap && wrap.contains(group)),
      helpAfterPick: !!(helpRect && pickRect && helpRect.left >= pickRect.right - 0.5 && sepRect && sepRect.left >= pickRect.right - 0.5 && sepRect.right <= helpRect.left + 0.5),
      dreamAfterGroup: !!(groupRect && dreamRect && dreamRect.left >= groupRect.right - 0.5)
    };
  });
  check('选择文件夹 is a two-part control: original left segment + vertical divider + circled-? right segment, 开始造梦 to its right, old dialog removed',
    segInfo.pickExists && segInfo.helpExists && !segInfo.dlgExists && segInfo.pickAct === 'folder-native-pick' && segInfo.pathAct === 'folder-native-pick' &&
    segInfo.pickLabel === '选择文件夹' && segInfo.hasPlusIcon && segInfo.sepIsDiv && segInfo.sepWidth === 1 && segInfo.sepHeight >= 24 && segInfo.helpCircle &&
    segInfo.helpExpanded === 'false' && segInfo.helpCtrl === 'folder-pick-tip' && segInfo.tipHiddenInit && segInfo.tipDisplay === 'none' && segInfo.role === 'tooltip' &&
    segInfo.wrapBeforeDream && segInfo.groupInsideWrap && segInfo.helpAfterPick && segInfo.dreamAfterGroup, JSON.stringify(segInfo));

  // Hover on the left segment must not show the structure tooltip — only the ? does.
  await page.locator('#btn-folder-pick').hover();
  await page.waitForTimeout(320);
  check('hovering the left 「选择文件夹」 segment does not pop the structure tooltip', await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return sr.querySelector('#folder-pick-tip').hidden && sr.querySelector('#btn-folder-pick-help').getAttribute('aria-expanded') === 'false';
  }));

  await page.locator('#btn-folder-pick-help').hover();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const tip = sr.querySelector('#folder-pick-tip');
    return !tip.hidden && getComputedStyle(tip).display !== 'none' && sr.querySelector('#btn-folder-pick-help').getAttribute('aria-expanded') === 'true';
  }, null, { timeout: 3000 });
  await page.waitForTimeout(80);
  const tipInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const tip = sr.querySelector('#folder-pick-tip');
    const r = tip.getBoundingClientRect();
    const h = sr.querySelector('#btn-folder-pick-help').getBoundingClientRect();
    return {
      text: tip.textContent, dirs: sr.querySelectorAll('#folder-pick-tip .fpt-tree-row').length,
      left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight,
      nearAnchor: (r.top >= h.bottom - 2 && r.top <= h.bottom + 20) || (r.bottom <= h.top + 2 && r.bottom >= h.top - 20)
    };
  });
  check('hovering the circled-? shows a tooltip explaining folder levels, all 7 module folders and compatible layouts, anchored and inside viewport',
    tipInfo.dirs === 7 && tipInfo.text.includes('外层文件夹 A') && tipInfo.text.includes('具体项目文件夹') &&
    ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品'].every((d) => tipInfo.text.includes(d)) &&
    tipInfo.text.includes('角色资产') && tipInfo.text.includes('只读') &&
    tipInfo.left >= 0 && tipInfo.right <= tipInfo.vw && tipInfo.bottom <= tipInfo.vh && tipInfo.nearAnchor, JSON.stringify(tipInfo));

  const saveTipShots = async (tag) => {
    await page.screenshot({ path: shot('41-folder-split-tip-' + tag + '.png') });
    const clip = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const a = sr.querySelector('.project-bar').getBoundingClientRect();
      const b = sr.querySelector('#folder-pick-tip').getBoundingClientRect();
      const left = Math.max(0, Math.min(a.left, b.left) - 8);
      const top = Math.max(0, a.top - 8);
      const right = Math.min(window.innerWidth, Math.max(a.right, b.right) + 8);
      const bottom = Math.min(window.innerHeight, Math.max(a.bottom, b.bottom) + 12);
      return { x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top) };
    });
    await page.screenshot({ path: shot('44-folder-split-closeup-' + tag + '.png'), clip });
  };
  await saveTipShots('paper');

  // WCAG 1.4.13: hoverable onto the tooltip itself; Escape dismisses without moving pointer/focus.
  await page.locator('#folder-pick-tip').hover();
  await page.waitForTimeout(320);
  check('tooltip stays open when pointer moves onto it (hoverable / persistent)', await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return !sr.querySelector('#folder-pick-tip').hidden;
  }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  check('Escape dismisses tooltip and resets aria-expanded', await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const tip = sr.querySelector('#folder-pick-tip');
    const help = sr.querySelector('#btn-folder-pick-help');
    return tip.hidden && help.getAttribute('aria-expanded') === 'false';
  }));

  for (const sk of ['handmade', 'studio']) {
    await setSkinLive(sk);
    await page.mouse.move(4, 4);
    await page.locator('#btn-folder-pick-help').hover();
    await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#folder-pick-tip').hidden);
    await page.waitForTimeout(120);
    const tFit = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const tip = sr.querySelector('#folder-pick-tip');
      const r = tip.getBoundingClientRect();
      return { left: r.left, right: r.right, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight, bg: getComputedStyle(tip).backgroundColor };
    });
    check('structure tooltip fits viewport and adapts surface in ' + sk + ' skin', tFit.left >= 0 && tFit.right <= tFit.vw && tFit.bottom <= tFit.vh, JSON.stringify(tFit));
    await saveTipShots(sk);
    await page.keyboard.press('Escape');
    await page.mouse.move(4, 4);
    await page.waitForTimeout(260);
  }
  await setSkinLive('paper');
  await page.mouse.move(4, 4);

  await page.locator('#btn-folder-pick-help').focus();
  await page.waitForTimeout(80);
  check('keyboard focus on ? also reveals structure tooltip', await page.evaluate(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#folder-pick-tip').hidden));
  await page.locator('#content').click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(120);
  check('clicking outside help and tooltip dismisses it', await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#folder-pick-tip').hidden));

  // Direct native folder pick: cancel, error toast feedback, and path-chip direct pick (no dialog ever).
  nativePickMock.mode = 'cancel';
  const callsBeforeCancel = nativePickMock.calls.length;
  const pathBeforeCancel = await page.locator('#project-path').textContent();
  await page.locator('#btn-folder-pick').click();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#btn-folder-pick');
    return b && !b.disabled && b.getAttribute('aria-busy') === 'false';
  }, null, { timeout: 5000 });
  await page.waitForTimeout(120);
  const cancelInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const ts = sr.querySelectorAll('#toast-wrap .toast');
    return { path: sr.querySelector('#project-path').textContent, status: sr.querySelector('#folder-pick-status').textContent, dlg: !!sr.querySelector('#dlg-folder'), toast: ts.length ? ts[ts.length - 1].textContent : '' };
  });
  check('clicking 选择文件夹 calls the native system picker directly (no modal), and OS cancel leaves folder unchanged without error toast',
    nativePickMock.calls.length === callsBeforeCancel + 1 && cancelInfo.path === pathBeforeCancel && cancelInfo.status.includes('已取消') && !cancelInfo.dlg && !/未能|无法/.test(cancelInfo.toast), JSON.stringify({ calls: nativePickMock.calls.length - callsBeforeCancel, cancelInfo }));

  nativePickMock.mode = 'error';
  await page.locator('#btn-folder-pick').click();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const b = sr.querySelector('#btn-folder-pick');
    return b && !b.disabled && b.getAttribute('aria-busy') === 'false' && /系统文件夹选择框未能完成/.test(sr.querySelector('#toast-wrap').textContent);
  }, null, { timeout: 5000 });
  check('native picker failure is surfaced as a visible toast without any modal dialog', await page.evaluate(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-folder')));

  nativePickMock.mode = 'cancel';
  const callsBeforeChip = nativePickMock.calls.length;
  await page.locator('#btn-folder-path').click();
  for (let i = 0; i < 50 && nativePickMock.calls.length < callsBeforeChip + 1; i++) await sleep(50);
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#btn-folder-path');
    return b && !b.disabled;
  }, null, { timeout: 5000 });
  check('clicking the path chip also opens native system picker directly (no modal)', nativePickMock.calls.length >= callsBeforeChip + 1 && await page.evaluate(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-folder')));

  // =========================================================================
  console.log('\n[15] 选择外层文件夹 A → 开始造梦 → 新建项目与 7 个模块目录 → 刷新保留');
  const dreamWorkspaceReal = fs.realpathSync(dreamWorkspace);
  nativePickMock.mode = 'select';
  nativePickMock.path = dreamWorkspaceReal;
  const callsBeforeSelect = nativePickMock.calls.length;
  await page.locator('#btn-folder-pick').click();
  await page.waitForFunction((dir) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const p = sr.querySelector('#project-path');
    const b = sr.querySelector('#btn-start-dream');
    const pickBtn = sr.querySelector('#btn-folder-pick');
    return !sr.querySelector('#dlg-folder') && p && p.textContent === dir && b && b.getAttribute('aria-disabled') === 'false' && pickBtn && !pickBtn.disabled && !!sr.querySelector('#content .f7-page');
  }, dreamWorkspaceReal, { timeout: 12000 });
  await page.waitForTimeout(350);
  const emptyWorkspaceBtn = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const b = sr.querySelector('#btn-start-dream');
    const pick = sr.querySelector('#btn-folder-pick');
    const wrap = sr.querySelector('#folder-pick-wrap');
    return { label: b.textContent.trim(), ariaDisabled: b.getAttribute('aria-disabled'), disabled: b.disabled, title: b.title, immediatelyAfterPick: !!(wrap && pick && wrap.contains(pick) && wrap.nextElementSibling === b), dlgOpen: sr.querySelector('#dlg-dream').open, pickDlgOpen: !!(sr.querySelector('#dlg-folder') && sr.querySelector('#dlg-folder').open) };
  });
  check('selecting outer folder A via native picker succeeds directly and enables 「开始造梦」 right after 「选择文件夹」, targeting A', nativePickMock.calls.length === callsBeforeSelect + 1 && emptyWorkspaceBtn.label === '开始造梦' && emptyWorkspaceBtn.ariaDisabled === 'false' && emptyWorkspaceBtn.disabled === false && emptyWorkspaceBtn.immediatelyAfterPick && !emptyWorkspaceBtn.dlgOpen && !emptyWorkspaceBtn.pickDlgOpen && emptyWorkspaceBtn.title.includes(dreamWorkspaceReal), JSON.stringify(emptyWorkspaceBtn));

  await page.locator('#btn-start-dream').click();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const d = sr.querySelector('#dlg-dream');
    return !!(d && d.open);
  }, null, { timeout: 5000 });
  const dreamDialog = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const d = sr.querySelector('#dlg-dream');
    const r = d.getBoundingClientRect();
    const root = sr.querySelector('#dream-root-preview');
    const modules = Array.from(sr.querySelectorAll('#dlg-dream .vd-dream-modules li')).map((li) => li.textContent.replace(/\s+/g, '').trim());
    const input = sr.querySelector('#dream-name-input');
    const label = sr.querySelector('label[for="dream-name-input"]');
    return {
      open: d.open, root: root ? root.textContent : '', modules,
      submitLabel: (sr.querySelector('#dream-create-submit') || {}).textContent.replace(/\s+/g, ' ').trim(),
      labelled: !!(label && input && input.getAttribute('aria-describedby') && input.getAttribute('aria-describedby').includes('dream-destination-hint')),
      fits: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight,
      moduleColumns: getComputedStyle(sr.querySelector('#dlg-dream .vd-dream-modules')).gridTemplateColumns.split(' ').length
    };
  });
  check('opening the dialog names the project and previews exactly the seven reference module folders', dreamDialog.open && dreamDialog.root === dreamWorkspaceReal && dreamDialog.modules.join('|') === '01剧本|02角色|03脚本|04关键帧|05分镜|06声音|07成品' && dreamDialog.submitLabel.includes('创建并开始造梦') && dreamDialog.labelled && dreamDialog.fits && dreamDialog.moduleColumns >= 2, JSON.stringify(dreamDialog));

  await page.locator('#dream-create-submit').click();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const st = sr.querySelector('#dream-create-status');
    const input = sr.querySelector('#dream-name-input');
    return !!(st && st.getAttribute('data-kind') === 'error' && st.textContent.includes('请输入新项目的名称') && input && input.getAttribute('aria-invalid') === 'true');
  }, null, { timeout: 4000 });
  const emptyNameUi = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return { open: sr.querySelector('#dlg-dream').open, status: sr.querySelector('#dream-create-status').textContent, invalid: sr.querySelector('#dream-name-input').getAttribute('aria-invalid'), submitDisabled: sr.querySelector('#dream-create-submit').disabled };
  });
  check('submitting an empty name shows an inline accessible error and keeps the dialog open', emptyNameUi.open && /请输入新项目的名称/.test(emptyNameUi.status) && emptyNameUi.invalid === 'true' && emptyNameUi.submitDisabled === false, JSON.stringify(emptyNameUi));

  await page.locator('#dream-name-input').fill('../越界项目');
  await page.locator('#dream-create-submit').click();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const st = sr.querySelector('#dream-create-status');
    const input = sr.querySelector('#dream-name-input');
    return !!(st && st.getAttribute('data-kind') === 'error' && st.textContent.includes('不能包含') && input && input.getAttribute('aria-invalid') === 'true');
  }, null, { timeout: 6000 });
  const badNameUi = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return { open: sr.querySelector('#dlg-dream').open, status: sr.querySelector('#dream-create-status').textContent, submitDisabled: sr.querySelector('#dream-create-submit').disabled, cancelDisabled: sr.querySelector('#dlg-dream [data-close-dlg][data-dream-lock]').disabled };
  });
  check('server rejects path traversal in the name; the dialog stays open with recovery enabled and creates nothing', badNameUi.open && /不能包含/.test(badNameUi.status) && badNameUi.submitDisabled === false && badNameUi.cancelDisabled === false && !fs.existsSync(path.join(fixtureParent, '越界项目')) && fs.readdirSync(dreamWorkspace).length === 0, JSON.stringify({ ui: badNameUi, workspace: fs.readdirSync(dreamWorkspace) }));

  const dreamName = '造梦测试 A';
  const dreamProjectDir = path.join(dreamWorkspace, dreamName);
  await page.locator('#dream-name-input').fill(dreamName);
  const afterTyping = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return { invalid: sr.querySelector('#dream-name-input').getAttribute('aria-invalid'), kind: sr.querySelector('#dream-create-status').getAttribute('data-kind'), text: sr.querySelector('#dream-create-status').textContent };
  });
  check('editing the name clears the previous error state before retry', afterTyping.invalid === null && afterTyping.kind === '' && afterTyping.text === '', JSON.stringify(afterTyping));

  let releaseDreamRoute = () => {};
  let resolveDreamRouteHit;
  const dreamRouteHit = new Promise((resolve) => { resolveDreamRouteHit = resolve; });
  const holdDreamRoute = async (route) => {
    await new Promise((resolve) => { releaseDreamRoute = resolve; resolveDreamRouteHit(); });
    await route.fulfill({ status: 404, contentType: 'application/json; charset=utf-8', body: JSON.stringify({ ok: false, error: '项目文件夹不存在或不可访问：已移走的外层文件夹（测试模拟）' }) });
  };
  await page.route('**/video-workbench/api/dream/create', holdDreamRoute);
  let inFlightUi = null;
  let nonNameErrorUi = null;
  try {
    await page.locator('#dream-create-submit').click();
    await dreamRouteHit;
    inFlightUi = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const inp = sr.querySelector('#dream-name-input');
      const submit = sr.querySelector('#dream-create-submit');
      const cancel = sr.querySelector('#dlg-dream [data-close-dlg][data-dream-lock]');
      const form = sr.querySelector('#dream-create-form');
      const btn = sr.querySelector('#btn-start-dream');
      return { inputDisabled: inp.disabled, submitDisabled: submit.disabled, cancelDisabled: cancel.disabled, formBusy: form.getAttribute('aria-busy'), btnBusy: btn.getAttribute('aria-busy'), btnLabel: btn.textContent.trim(), statusKind: sr.querySelector('#dream-create-status').getAttribute('data-kind') };
    });
    releaseDreamRoute();
    await page.waitForFunction(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const st = sr.querySelector('#dream-create-status');
      const inp = sr.querySelector('#dream-name-input');
      return !!(st && st.getAttribute('data-kind') === 'error' && st.textContent.includes('项目文件夹不存在或不可访问') && inp && !inp.disabled && !sr.querySelector('#dream-create-submit').disabled);
    }, null, { timeout: 5000 });
    nonNameErrorUi = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const st = sr.querySelector('#dream-create-status');
      const inp = sr.querySelector('#dream-name-input');
      return { open: sr.querySelector('#dlg-dream').open, status: st.textContent, invalid: inp.getAttribute('aria-invalid'), activeId: sr.activeElement ? sr.activeElement.id : '', formBusy: sr.querySelector('#dream-create-form').getAttribute('aria-busy'), submitDisabled: sr.querySelector('#dream-create-submit').disabled, nameValue: inp.value };
    });
  } finally {
    releaseDreamRoute();
    await page.unroute('**/video-workbench/api/dream/create', holdDreamRoute);
  }
  check('while the create request is in flight, name input, submit, cancel and the main button are locked and announced busy', inFlightUi && inFlightUi.inputDisabled && inFlightUi.submitDisabled && inFlightUi.cancelDisabled && inFlightUi.formBusy === 'true' && inFlightUi.btnBusy === 'true' && inFlightUi.btnLabel.includes('正在创建') && inFlightUi.statusKind === 'busy', JSON.stringify(inFlightUi));
  check('a structured 404 is shown as folder-unavailable (not “restart DSH”), does not mark the name invalid and focuses the retry button', nonNameErrorUi && nonNameErrorUi.open && /项目文件夹不存在或不可访问/.test(nonNameErrorUi.status) && !/重启|插件后端/.test(nonNameErrorUi.status) && nonNameErrorUi.invalid === null && nonNameErrorUi.activeId === 'dream-create-submit' && nonNameErrorUi.formBusy === 'false' && nonNameErrorUi.submitDisabled === false && nonNameErrorUi.nameValue === dreamName, JSON.stringify(nonNameErrorUi));

  await page.locator('#dream-create-submit').click();
  await page.waitForFunction((args) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const sel = sr.querySelector('#project-select');
    const dlg = sr.querySelector('#dlg-dream');
    const p = sr.querySelector('#project-path');
    return !!(dlg && !dlg.open && sel && sel.selectedOptions[0] && sel.selectedOptions[0].textContent.trim() === args.name && p && p.textContent === args.dir && sr.querySelector('.vs-root').getAttribute('data-view') === 'fs-script' && sr.querySelector('#f7-script-text'));
  }, { name: dreamName, dir: dreamProjectDir }, { timeout: 15000 });
  await page.waitForTimeout(500);
  const newProjectId = await page.locator('#project-select').inputValue();

  const firstChildren = fs.readdirSync(dreamProjectDir).sort();
  const firstModuleDirs = ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品'].slice().sort();
  const firstDirsClean = firstChildren.join('|') === firstModuleDirs.join('|') && firstChildren.every((n) => fs.statSync(path.join(dreamProjectDir, n)).isDirectory() && fs.readdirSync(path.join(dreamProjectDir, n)).length === 0);
  check('UI creation produces A/造梦测试 A with exactly the seven empty module folders and no stray files', fs.existsSync(dreamProjectDir) && firstDirsClean, JSON.stringify({ exists: fs.existsSync(dreamProjectDir), children: firstChildren, clean: firstDirsClean }));

  const createdUi = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const btn = sr.querySelector('#btn-start-dream');
    const ta = sr.querySelector('#f7-script-text');
    const steps = Array.from(sr.querySelectorAll('#pipeline-bar .pipe-step')).map((n) => ((n.querySelector('.pipe-sub') || {}).textContent || '').trim());
    return {
      view: sr.querySelector('.vs-root').getAttribute('data-view'),
      projectPath: sr.querySelector('#project-path').textContent,
      script: ta ? ta.value : null, readonly: ta ? ta.readOnly : null, placeholder: ta ? ta.placeholder : '',
      steps, layoutTag: sr.querySelector('#layout-tag').textContent,
      btnDisabled: btn.disabled, btnAriaDisabled: btn.getAttribute('aria-disabled'), btnTitle: btn.title,
      toast: Array.from(sr.querySelectorAll('#toast-wrap .toast')).map((n) => n.textContent).join(' | '),
      selectText: sr.querySelector('#project-select').selectedOptions[0].textContent.trim()
    };
  });
  check('after creation the app enters the new project at 剧本 with a blank editable script and all seven modules ready', createdUi.view === 'fs-script' && createdUi.projectPath === dreamProjectDir && createdUi.selectText === dreamName && createdUi.script === '' && createdUi.readonly === false && createdUi.placeholder.length > 20 && createdUi.steps.join('|') === '未定稿|未定稿|未定稿|未定稿|未定稿|未定稿|待放入成片' && createdUi.layoutTag === '01–07 七目录结构', JSON.stringify(createdUi));
  check('the dream button stays enabled and its target is still outer folder A, not the new child project', createdUi.btnDisabled === false && createdUi.btnAriaDisabled === 'false' && createdUi.btnTitle.includes(dreamWorkspaceReal) && !createdUi.btnTitle.includes(dreamProjectDir), JSON.stringify({ title: createdUi.btnTitle }));
  check('creation feedback confirms the new project and seven module folders', /已创建/.test(createdUi.toast) && /7 个模块文件夹/.test(createdUi.toast), createdUi.toast);

  const newState = await waitForState((s) => s.projectId === newProjectId && s.projects[newProjectId] && s.projects[newProjectId].dreamRoot === dreamWorkspaceReal && Array.isArray(s.projects[newProjectId].shots) && s.projects[newProjectId].shots.length === 0 && s.flow7ByProject && s.flow7ByProject[newProjectId] && Array.isArray(s.flow7ByProject[newProjectId].storyboard) && s.flow7ByProject[newProjectId].storyboard.length === 0, 8000);
  check('persisted state keeps the new empty project, its outer workspace A and an empty flow7 storyboard', newState.projects[newProjectId].createdByDream === true && newState.projects[newProjectId].flow7Structured === true && newState.projects[newProjectId].dir === dreamProjectDir, JSON.stringify({ id: newProjectId, dreamRoot: newState.projects[newProjectId].dreamRoot, shots: newState.projects[newProjectId].shots.length }));

  // Dialog appearance across the three skins.
  await setSkinLive('paper');
  await waitForState((s) => s.skin === 'paper');
  await page.locator('#btn-start-dream').click();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-dream').open);
  const reopenedRoot = await page.locator('#dream-root-preview').textContent();
  check('reopening 「开始造梦」 from the newly created child still previews the original outer folder A', reopenedRoot === dreamWorkspaceReal, reopenedRoot);
  await page.screenshot({ path: shot('37-dream-dialog-paper.png') });
  await page.locator('#dlg-dream .vd-dream-foot [data-close-dlg="dlg-dream"]').click();
  await page.waitForTimeout(150);
  await setSkinLive('handmade');
  await waitForState((s) => s.skin === 'handmade');
  await page.locator('#btn-start-dream').click();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-dream').open);
  await page.screenshot({ path: shot('38-dream-dialog-handmade.png') });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-dream').open);
  await setSkinLive('studio');
  await waitForState((s) => s.skin === 'studio');
  await page.locator('#btn-start-dream').click();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-dream').open);
  await page.screenshot({ path: shot('39-dream-dialog-studio.png') });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-dream').open);
  await setSkinLive('paper');
  await waitForState((s) => s.skin === 'paper');
  await page.screenshot({ path: shot('40-dream-created-empty-project.png') });

  // Reload must restore the empty project and its target workspace.
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.f7-page', { timeout: 20000 });
  await page.waitForFunction((args) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const sel = sr.querySelector('#project-select');
    const ta = sr.querySelector('#f7-script-text');
    const b = sr.querySelector('#btn-start-dream');
    return !!(sel && sel.value === args.id && ta && ta.value === '' && b && b.getAttribute('aria-disabled') === 'false' && b.title.includes(args.root) && sr.querySelector('#project-path').textContent === args.dir);
  }, { id: newProjectId, root: dreamWorkspaceReal, dir: dreamProjectDir }, { timeout: 12000 });
  await page.waitForTimeout(400);
  const afterDreamReload = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const ta = sr.querySelector('#f7-script-text');
    const b = sr.querySelector('#btn-start-dream');
    return { view: sr.querySelector('.vs-root').getAttribute('data-view'), value: ta.value, readonly: ta.readOnly, title: b.title, disabled: b.disabled, ariaDisabled: b.getAttribute('aria-disabled'), steps: Array.from(sr.querySelectorAll('#pipeline-bar .pipe-step')).map((n) => ((n.querySelector('.pipe-sub') || {}).textContent || '').trim()) };
  });
  check('after reload the empty dream project is still selected with a blank script and its sibling-creation target A preserved', afterDreamReload.view === 'fs-script' && afterDreamReload.value === '' && afterDreamReload.readonly === false && afterDreamReload.disabled === false && afterDreamReload.ariaDisabled === 'false' && afterDreamReload.title.includes(dreamWorkspaceReal) && afterDreamReload.steps.join('|') === '未定稿|未定稿|未定稿|未定稿|未定稿|未定稿|待放入成片', JSON.stringify(afterDreamReload));

  // A second click on the same button must create a sibling, not a nested folder.
  const secondName = '造梦测试 B';
  const secondProjectDir = path.join(dreamWorkspace, secondName);
  await page.locator('#btn-start-dream').click();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-dream').open);
  await page.locator('#dream-name-input').fill(secondName);
  await page.locator('#dream-create-submit').click();
  await page.waitForFunction((args) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const sel = sr.querySelector('#project-select');
    return !!(sel && sel.selectedOptions[0].textContent.trim() === args.name && sr.querySelector('#project-path').textContent === args.dir && !sr.querySelector('#dlg-dream').open);
  }, { name: secondName, dir: secondProjectDir }, { timeout: 15000 });
  await page.waitForTimeout(500);
  const secondProjectId = await page.locator('#project-select').inputValue();
  const secondChildren = fs.existsSync(secondProjectDir) ? fs.readdirSync(secondProjectDir).sort() : [];
  const siblingsOk = secondChildren.join('|') === firstModuleDirs.join('|') && fs.existsSync(path.join(dreamWorkspace, dreamName)) && fs.readdirSync(dreamProjectDir).sort().join('|') === firstModuleDirs.join('|') && !fs.existsSync(path.join(dreamProjectDir, secondName));
  check('clicking 「开始造梦」 again from the first new project creates a sibling under A, never a nested project', secondProjectId !== newProjectId && siblingsOk, JSON.stringify({ first: fs.readdirSync(dreamProjectDir).sort(), workspace: fs.readdirSync(dreamWorkspace).sort() }));
  const siblingState = await waitForState((s) => s.projectId === secondProjectId && s.projects[secondProjectId] && s.projects[secondProjectId].dreamRoot === dreamWorkspaceReal && s.projects[newProjectId] && s.projects[newProjectId].dreamRoot === dreamWorkspaceReal, 8000);
  check('both sibling projects persist with the same outer workspace A', siblingState.projects[newProjectId].dir === dreamProjectDir && siblingState.projects[secondProjectId].dir === secondProjectDir, JSON.stringify({ first: siblingState.projects[newProjectId].dir, second: siblingState.projects[secondProjectId].dir }));

  // Built-in samples have no local workspace, so the button must disable again.
  await page.locator('#project-select').selectOption('xmas');
  await page.waitForTimeout(350);
  const disabledOnBuiltin = await page.evaluate(() => {
    const b = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#btn-start-dream');
    return { ariaDisabled: b.getAttribute('aria-disabled'), nativeDisabled: b.disabled };
  });
  await page.locator('#project-select').selectOption(secondProjectId);
  await page.waitForTimeout(350);
  const enabledOnLocalAgain = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const b = sr.querySelector('#btn-start-dream');
    return { ariaDisabled: b.getAttribute('aria-disabled'), disabled: b.disabled, title: b.title };
  });
  check('the button is marked unavailable for a built-in sample and re-enables with the saved A target for a local project', disabledOnBuiltin.ariaDisabled === 'true' && disabledOnBuiltin.nativeDisabled === false && enabledOnLocalAgain.ariaDisabled === 'false' && enabledOnLocalAgain.disabled === false && enabledOnLocalAgain.title.includes(dreamWorkspaceReal), JSON.stringify({ disabledOnBuiltin, enabledOnLocalAgain }));
} catch (err) {
  console.error('\nTEST RUN ABORTED:', err);
  results.push({ name: 'test runner completed without abort', pass: false, detail: String(err && err.stack || err) });
  try { await page.screenshot({ path: shot('99-failure.png') }); console.log('failure screenshot saved; page text:', (await page.locator('body').innerText()).slice(0, 400)); } catch {}
} finally {
  hostTest.setExecFileImpl(null);
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
  await new Promise((r) => server.close(r));
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(fixtureParent, { recursive: true, force: true }); } catch {}
}

const failed = results.filter((r) => !r.pass);
const summary = { at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results };
fs.writeFileSync(path.join(shotDir, 'plugin-test-results.json'), JSON.stringify(summary, null, 2));
console.log('\nSUMMARY: ' + summary.passed + ' passed, ' + summary.failed + ' failed :: ' + path.join(shotDir, 'plugin-test-results.json'));
if (failed.length) process.exitCode = 1;
