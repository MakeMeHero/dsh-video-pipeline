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
 * Tests run against self-generated fixtures in temporary folders so real user
 * project folders are never read or written.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChromium } from './browser-runtime.mjs';
import { acceptWorkbenchConfirm, acceptIfWorkbenchConfirm } from './ui-confirm.mjs';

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
// Temp fixture: self-contained 7-folder project, hard-linked into a working copy
// ---------------------------------------------------------------------------
const fixtureSourceParent = fs.mkdtempSync(path.join(workspace, '.impeccable', 'flow7-source-'));
const fixtureParent = fs.mkdtempSync(path.join(workspace, '.impeccable', 'flow7-fixture-'));
const REAL_XMAS_DIR = path.join(fixtureSourceParent, '今晚，把快乐拆开！');
const fixtureRoot = path.join(fixtureParent, '今晚，把快乐拆开！');
const dreamWorkspace = path.join(fixtureParent, '外层工作区 A');
fs.mkdirSync(dreamWorkspace, { recursive: true });
const moduleSubdirs = ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品'];
for (const root of [REAL_XMAS_DIR, fixtureRoot]) {
  for (const sub of moduleSubdirs) fs.mkdirSync(path.join(root, sub), { recursive: true });
}
function linkOrCopy(src, dst) { try { fs.linkSync(src, dst); } catch { fs.copyFileSync(src, dst); } }
function makeSolidPng(w, h, rgb) {
  const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
  const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const legacyMdName = '圣诞短剧_剧本与分镜脚本.md';
const legacyProse = '四位卡通少女在奶油色老公寓里准备圣诞派对，她们一起拆礼物、交换祝福，也在误会和解中重新理解彼此。' + '窗外的雪慢慢落下，屋内的灯光温暖明亮，每一次笑声都推动新的故事。'.repeat(25);
const legacyRows = Array.from({ length: 10 }, (_, i) => `| ${i + 1} | 5 | 景别与运镜：中景缓慢推进\\n画面与角色动作：角色${'ABCD'[i % 4]}准备礼物并抬头微笑\\n转场：硬切 | 轻铃声音效 |`);
const legacyMarkdown = `# 圣诞短剧\n\n## 完整剧本\n\n${legacyProse}\n\n## 分镜脚本\n\n| 镜号 | 建议秒数 | 景别与运镜：画面与角色动作：转场 | 音乐与音效 |\n|---|---|---|---|\n${legacyRows.join('\n')}\n`;
fs.writeFileSync(path.join(REAL_XMAS_DIR, '01.剧本', legacyMdName), legacyMarkdown);
['A', 'B', 'C', 'D'].forEach((key, i) => fs.writeFileSync(path.join(REAL_XMAS_DIR, '02.角色', `角色${key}.png`), makeSolidPng(480, 640, [[214, 95, 72], [73, 132, 164], [108, 151, 98], [150, 105, 168]][i])));
for (let i = 1; i <= 10; i++) fs.copyFileSync(path.join(workspace, 'prototype-assets', `xmas-preview-${i}.mp4`), path.join(REAL_XMAS_DIR, '05.分镜', `镜头${i}.mp4`));
fs.copyFileSync(path.join(workspace, 'prototype-assets', 'xmas-preview-1.mp4'), path.join(REAL_XMAS_DIR, '07.成品', '12月21日.mp4'));
const legacyMdFixturePath = path.join(fixtureRoot, '01.剧本', legacyMdName);
linkOrCopy(path.join(REAL_XMAS_DIR, '01.剧本', legacyMdName), legacyMdFixturePath);
const legacyMdOriginal = fs.readFileSync(legacyMdFixturePath, 'utf8');
for (const f of fs.readdirSync(path.join(REAL_XMAS_DIR, '02.角色'))) { if (!/\.md$/i.test(f)) linkOrCopy(path.join(REAL_XMAS_DIR, '02.角色', f), path.join(fixtureRoot, '02.角色', f)); }
for (const f of fs.readdirSync(path.join(REAL_XMAS_DIR, '05.分镜'))) { if (!/\.md$/i.test(f)) linkOrCopy(path.join(REAL_XMAS_DIR, '05.分镜', f), path.join(fixtureRoot, '05.分镜', f)); }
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
const mock = { calls: [], delayMs: 0, failStages: new Set(), badJsonCount: 0 };
function mockPayload(stage, callNo, singleKind, userText) {
  const v = 'v' + callNo;
  if (singleKind) {
    const keyMatch = /角色 key="([^"]+)"/.exec(userText || '');
    const labelMatch = /镜头 label="([^"]+)"/.exec(userText || '');
    const sKey = keyMatch ? keyMatch[1] : 'A';
    const sLabel = labelMatch ? labelMatch[1] : '1';
    if (singleKind === 'char') return { key: sKey, name: '角色' + sKey, prompt: 'MOCK-' + v + ' 单条角色重生成：角色' + sKey + ' 银白发饰限定造型，全身纯色背景（依据当前剧本）' };
    if (singleKind === 'charGlobal') return { globalStyle: 'MOCK-' + v + ' 单条重生成全局风格：清透暖调胶片质感，画幅保持一致' };
    if (singleKind === 'storyboard') return { dur: '7', combined: '景别与运镜：MOCK-' + v + ' 单镜重生成近景横移\n画面与角色动作：角色C单条重生成转身抛礼盒（镜头' + sLabel + '）\n转场：光影叠化', sound: 'MOCK-' + v + ' 单镜重生成八音盒音效', jianyingTransition: '剪映「模糊」· 0.3秒 — 单镜重生成运动衔接' };
    if (singleKind === 'keyframe') return { prompt: 'MOCK-' + v + ' 单条关键帧重生成：镜头' + sLabel + ' 首帧逆光特写，角色C转身，胶片颗粒', lastPrompt: 'MOCK-' + v + ' 单条配套尾帧：镜头' + sLabel + ' 角色C转身完成面向镜头停稳，同机位逆光' };
    if (singleKind === 'keyframeLast') return { lastPrompt: 'MOCK-' + v + ' 单条尾帧重生成：镜头' + sLabel + ' 礼盒落桌停稳、角色C双手收回身侧，构图与首帧连续' };
    if (singleKind === 'shot') return { prompt: 'MOCK-' + v + ' 单条分镜重生成：镜头' + sLabel + ' 镜头横移6秒，角色C抛礼盒慢动作，首尾帧衔接' };
    if (singleKind === 'soundBgm') return { bgm: 'MOCK-' + v + ' 单条重生成整体BGM：温暖弦乐与钢琴 96BPM，结尾渐弱' };
    if (singleKind === 'soundCue') return { sfx: 'MOCK-' + v + ' 镜头' + sLabel + ' 单条重生成音效：丝带撕裂与铜铃轻响' };
  }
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
      items: ['A', 'B', 'C', 'D'].map((k) => ({ key: k, name: k, prompt: 'MOCK-' + v + ' 角色' + k + ' 全身定妆照，纯色背景，圣诞造型，日系手绘' }))
    };
  }
  if (stage === 'storyboard') {
    return {
      globalStyle: 'MOCK-' + v + ' 脚本全局风格定调：日系清透暖调胶片质感，柔和高光，画幅 16:9',
      aspect: '16:9',
      cutPlan: [1, 2, 3].map((i) => ({ beat: '节拍' + i, scene: '奶油色客厅', needCut: i !== 2, reason: i === 1 ? '开场首镜' : (i === 2 ? '同场景连贯延续' : '换景别切反应'), estDur: String(i === 3 ? 4 : 5) })),
      shots: [1, 2, 3].map((i) => ({
        label: String(i), dur: String(i === 3 ? 4 : 5),
        combined: '景别与运镜：MOCK-' + v + ' 镜头' + i + ' 中景缓慢前推\n画面与角色动作：角色A抱着红色礼盒冲进奶油色客厅（镜' + i + '）\n转场：遮挡转场',
        sound: 'MOCK-' + v + ' 镜' + i + ' 电钢琴与脚步拟音',
        jianyingTransition: i === 1 ? '剪映「叠化」· 0.4秒 — MOCK时间过渡' : (i === 2 ? '硬切（剪映直接拼接，不加转场特效）' : '')
      }))
    };
  }
  if (stage === 'keyframe') {
    return { items: [1, 2, 3].map((i) => ({ label: String(i), prompt: 'MOCK-' + v + ' 关键帧' + i + ' 首帧：奶油色客厅暖黄逆光，角色A抱着红色礼盒，中景', lastPrompt: 'MOCK-' + v + ' 关键帧' + i + ' 尾帧：红色礼盒落桌停稳，角色A双手收回身侧，同机位中景暖黄逆光' })) };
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
    const singleMatch = /\[flow7-single:([a-zA-Z]+)\]/.exec(String(opts.system || ''));
    const singleKind = singleMatch ? singleMatch[1] : '';
    const rec = { stage, singleKind, provider: opts.provider, model: opts.model, reasoningEffort: opts.reasoningEffort || '', maxTokens: opts.maxTokens, sessionId: opts.sessionId, system: opts.system || '', user: userText, hasSignal: !!opts.signal };
    mock.calls.push(rec);
    const callNo = mock.calls.length;
    const fail = mock.failStages.has(stage);
    const badJson = mock.badJsonCount > 0;
    if (badJson) mock.badJsonCount--;
    const delay = mock.delayMs;
    return (async function* () {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (fail) {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'mock 模型服务不可用', code: 'MOCK_FAIL' } } };
        return;
      }
      const payload = badJson ? (stage === 'char' ? { prompt: '' } : { prompt: '' }) : mockPayload(stage, callNo, singleKind, userText);
      const text = badJson ? '这不是 JSON 输出' : ('```json\n' + JSON.stringify(payload) + '\n```');
      const step = Math.max(40, Math.ceil(text.length / 3));
      for (let i = 0; i < text.length; i += step) yield { type: 'text-delta', text: text.slice(i, i + step) };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  }
};
function mockCallsOf(stage) { return mock.calls.filter((c) => c.stage === stage); }

// Mirror DSH modelController.catalog() shape (provider groups + default selection).
const mockModelCatalog = {
  default: { provider: 'mock-provider', model: 'mock-model' },
  routableProviders: ['mock-provider', 'other-provider'],
  groups: [
    {
      id: 'mock-provider', name: 'Mock 默认提供方',
      models: [
        { id: 'mock-model', name: 'Mock 默认模型' },
        { id: 'mock-alt', name: 'Mock 备选模型', description: '备选', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'high' } }
      ]
    },
    { id: 'other-provider', name: '另一家提供方', models: [{ id: 'm2-flash', name: 'M2 Flash' }] }
  ],
  failures: []
};
const mockModelController = { async catalog() { return JSON.parse(JSON.stringify(mockModelCatalog)); } };

const apiHandler = createHandler({
  getLlm: () => mockLlm,
  getModelController: () => mockModelController,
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
let currentProjectId = '';
async function waitForF7(pred, timeout = 12000) {
  const until = Date.now() + timeout; let last = null;
  while (Date.now() < until) {
    last = await getState();
    const f = last && last.flow7ByProject && last.flow7ByProject[currentProjectId];
    if (f && pred(f, last)) return f;
    await sleep(150);
  }
  const lastFlow = last && last.flow7ByProject && last.flow7ByProject[currentProjectId];
  throw new Error('flow7 state condition not reached for ' + currentProjectId + ': ' + JSON.stringify(lastFlow && { done: lastFlow.done, ver: lastFlow.ver, builtVer: lastFlow.builtVer, shotDone: lastFlow.shotDone }));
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
  const charSerOnly = flow7.serializeStageContent('char', { aspect: '9:16', globalStyle: '胶片风', items: [{ key: 'A', name: '角色A', prompt: '红裙' }] });
  const charRt = flow7.parseStageContent('char', charSerOnly);
  const charLegacyRt = flow7.parseStageContent('char', '# 角色提示词\n\n## 全局风格与画幅\n画幅：9:16\n胶片风\n\n## 角色 A\n红裙\n');
  const sbFullRt = flow7.parseStageContent('storyboard', flow7.serializeStageContent('storyboard', { aspect: '9:16', globalStyle: '胶片风', shots: legacy.storyboardShots }));
  check('char prompt file stores ONLY role items while legacy 全局风格 section still parses for fallback', !charSerOnly.includes('## 全局风格') && charRt.items[0].prompt === '红裙' && charLegacyRt.globalStyle === '胶片风' && charLegacyRt.aspect === '9:16' && charLegacyRt.items[0].prompt === '红裙', JSON.stringify(charRt));
  check('storyboard file round-trips globalStyle + aspect + 10 shots (全局风格归属脚本模块落盘)', sbFullRt.globalStyle === '胶片风' && sbFullRt.aspect === '9:16' && sbFullRt.storyboardShots.length === 10, JSON.stringify({ g: sbFullRt.globalStyle, a: sbFullRt.aspect }));
  check('extractJsonObject accepts ```json fenced output', flow7.extractJsonObject('```json\n{"a":1}\n```').a === 1);
  let threw = null; try { flow7.extractJsonObject('no json here'); } catch (e) { threw = e; }
  check('extractJsonObject rejects non-JSON output', !!threw);
  // Storyboard duration: flexible shot count & per-shot length, reference total + 0..5s slack
  {
    const makeShots = (n, durList) => ({
      globalStyle: '日系二维手绘暖色胶片风', aspect: '16:9',
      cutPlan: Array.from({ length: n }, (_, i) => ({ beat: '节拍' + (i + 1), scene: '室内', needCut: true, reason: '测试切镜' + (i + 1), estDur: String(durList ? durList[i] : 3) })),
      shots: Array.from({ length: n }, (_, i) => ({ label: String(i + 1), dur: String(durList ? durList[i] : 3), combined: '景别与运镜：固定中景\n画面与角色动作：角色A完成动作节拍' + (i + 1) + '\n转场：硬切', sound: '角色A拟音' + (i + 1) }))
    });
    const makeLlm = (payloads) => {
      const calls = [];
      let idx = 0;
      return {
        calls,
        stream(opts) {
          calls.push({ system: opts.system || '', user: (opts.messages && opts.messages[0] && opts.messages[0].content && opts.messages[0].content[0] && opts.messages[0].content[0].text) || '' });
          const payload = payloads[Math.min(idx++, payloads.length - 1)];
          return (async function* () {
            yield { type: 'text-delta', text: JSON.stringify(payload) };
            yield { type: 'finish', reason: { kind: 'stop' } };
          })();
        }
      };
    };
    const sel = { provider: 'mock', model: 'mock-model' };
    const baseData = { scriptText: '角色A在客厅追逐飘落的红色丝带并接住它。', duration: 15 };
    const llm15 = makeLlm([makeShots(4, [6, 4, 3, 5])]);
    const r15 = await flow7.runFlow7Generate({ llm: llm15, selection: sel, stage: 'storyboard', data: baseData });
    check('15秒参考：模型按镜头长短返回4镜[6,4,3,5]（合计18=15+3），不重试、不改镜数、不改单镜秒数',
      llm15.calls.length === 1 && r15.result.shots.length === 4 &&
      r15.result.shots.map((s) => s.dur).join(',') === '6,4,3,5' &&
      r15.result.shots.map((s) => s.label).join(',') === '1,2,3,4' &&
      llm15.calls[0].user.includes('15–20 秒') && llm15.calls[0].system.includes('不按每镜约 5 秒等分') && !llm15.calls[0].system.includes('必须正好拆成'),
      JSON.stringify({ durs: r15.result.shots.map((s) => s.dur), calls: llm15.calls.length }));
    const llm5 = makeLlm([makeShots(7, [3, 3, 3, 3, 3, 3, '4秒'])]);
    const r5 = await flow7.runFlow7Generate({ llm: llm5, selection: sel, stage: 'storyboard', data: { scriptText: baseData.scriptText, duration: 5 } });
    check('5秒参考：模型返回7镜也不强制合并成1镜，仅清洗秒数格式并原样保留各镜长短',
      llm5.calls.length === 1 && r5.result.shots.length === 7 && r5.result.shots[6].dur === '4' &&
      r5.result.shots.every((s, i) => s.dur === (i < 6 ? '3' : '4')),
      JSON.stringify(r5.result.shots.map((s) => s.dur)));
    const llm30 = makeLlm([makeShots(6, [3, 4, 6, 5, 4, 6])]);
    const r30 = await flow7.runFlow7Generate({ llm: llm30, selection: sel, stage: 'storyboard', data: { scriptText: baseData.scriptText, duration: 30 } });
    check('30秒参考：模型返回6镜合计28秒时保持模型原秒数，不机械拉伸到30秒',
      llm30.calls.length === 1 && r30.result.shots.length === 6 && r30.result.shots.reduce((a, b) => a + Number(b.dur), 0) === 28,
      JSON.stringify(r30.result.shots.map((s) => s.dur)));
    let scriptSys = '';
    const sLlm = { stream(o) { scriptSys = o.system; return (async function* () { yield { type: 'text-delta', text: JSON.stringify({ scriptText: '角色A推门看见礼盒，惊喜地笑了起来。', globalStyle: '暖色胶片手绘' }) }; yield { type: 'finish', reason: { kind: 'stop' } }; })(); } };
    await flow7.runFlow7Generate({ llm: sLlm, selection: sel, stage: 'script', data: { idea: '圣诞礼盒惊喜', duration: 5 } });
    check('5秒剧本提示词：明确总时长硬约束与短篇幅台词字数上限', scriptSys.includes('目标成片总时长严格为 5 秒') && scriptSys.includes('18 字以内'));
  }
  // real HTTP handler API checks
  const diskRes = await fetch(base + '/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent(REAL_XMAS_DIR));
  const diskJson = await diskRes.json();
  check('GET /api/flow7/disk (mapped to fixture) returns ok, 10 shot videos, 4 char images, 1 final', diskJson.ok === true && diskJson.media.shotVideos.length === 10 && diskJson.media.charImages.length === 4 && diskJson.media.finalVideos.length === 1 && diskJson.text.storyboardShots.length === 10, JSON.stringify({ ok: diskJson.ok, sv: diskJson.media && diskJson.media.shotVideos && diskJson.media.shotVideos.length }));
  const badStage = await fetch(base + '/video-workbench/api/flow7/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stage: 'evil' }) });
  check('POST /api/flow7/generate rejects unknown stage with 400 JSON', badStage.status === 400 && (await badStage.json()).ok === false);
  // Single-item prompt normalization & generation boundary checks
  const nsChar = flow7.normalizeSingleStageResult('char', { key: 'WRONG', name: '模型乱写的名字', prompt: '红裙全身照' }, { kind: 'char', key: 'A', name: '角色A' });
  let nsThrew = false; try { flow7.normalizeSingleStageResult('keyframe', { prompt: '' }, { kind: 'keyframe', label: '2' }); } catch (e) { nsThrew = true; }
  let nsMismatch = false; try { flow7.normalizeSingleStageResult('char', { prompt: 'x' }, { kind: 'shot', label: '1' }); } catch (e) { nsMismatch = true; }
  check('normalizeSingleStageResult forces target key/label, rejects empty prompt & mismatched target kind', nsChar.item.key === 'A' && nsChar.item.prompt === '红裙全身照' && nsThrew && nsMismatch, JSON.stringify(nsChar));
  mock.calls.length = 0; mock.badJsonCount = 1;
  const singleHttp = await fetch(base + '/video-workbench/api/flow7/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ stage: 'char', data: { scriptText: '已定稿剧本正文：少女拆礼盒', aspect: '16:9', globalStyle: '日系手绘', target: { kind: 'char', key: 'B', name: '角色B' } } })
  });
  const singleHttpJson = await singleHttp.json();
  check('POST /api/flow7/generate with data.target retries bad output once and returns ONLY the single target item from real upstream basis',
    singleHttp.status === 200 && singleHttpJson.ok === true && singleHttpJson.result.item && singleHttpJson.result.item.key === 'B' && !singleHttpJson.result.items &&
    mock.calls.length === 2 && mock.calls.every((c) => c.singleKind === 'char' && c.user.includes('已定稿剧本正文：少女拆礼盒')) && /本次单项重生成目标/.test(mock.calls[0].user),
    JSON.stringify({ status: singleHttp.status, result: singleHttpJson.result, calls: mock.calls.length }));
  mock.badJsonCount = 2;
  const singleBad = await fetch(base + '/video-workbench/api/flow7/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ stage: 'shot', data: { scriptText: '剧本', shots: [{ label: '3', dur: '5', combined: '中景' }], keyframes: [{ label: '3', prompt: '首帧' }], target: { kind: 'shot', label: '3' } } })
  });
  const singleBadJson = await singleBad.json();
  mock.badJsonCount = 0;
  check('POST /api/flow7/generate single-item malformed outputs twice → friendly LLM_FORMAT_INVALID 502 without partial result', singleBad.status === 502 && singleBadJson.ok === false && singleBadJson.code === 'LLM_FORMAT_INVALID' && /格式都不符合要求/.test(singleBadJson.error || '') && !/cutPlan|scriptText/.test(singleBadJson.error), JSON.stringify({ status: singleBad.status, code: singleBadJson.code, error: singleBadJson.error }));
  mock.calls.length = 0;
  // Curated stage prompt packs + keyframe first/last + auto shot reference hints
  {
    const kfPayload = { items: [{ label: '1', prompt: '首帧静态画面A', lastPrompt: '尾帧静态画面B' }, { label: '2', prompt: '只有首帧C' }] };
    const kfSer = flow7.serializeStageContent('keyframe', kfPayload);
    const kfPar = flow7.parseStageContent('keyframe', kfSer);
    const kfLegacySer = flow7.serializeStageContent('keyframe', { items: [{ label: '3', prompt: '旧版无小标题首帧' }] });
    const kfLegacyPar = flow7.parseStageContent('keyframe', kfLegacySer);
    check('keyframe markdown round-trips 首/尾帧 prompts via ### subsections and stays compatible with legacy format',
      kfPar.items[0].prompt === '首帧静态画面A' && kfPar.items[0].lastPrompt === '尾帧静态画面B' && kfPar.items[1].lastPrompt === '' &&
      kfSer.includes('### 首帧提示词') && kfSer.includes('### 尾帧提示词') && !kfLegacySer.includes('###') &&
      kfLegacyPar.items[0].prompt === '旧版无小标题首帧' && kfLegacyPar.items[0].lastPrompt === '', JSON.stringify(kfPar.items[0]));
    let lastThrew = false;
    try { flow7.normalizeSingleStageResult('keyframeLast', { lastPrompt: '' }, { kind: 'keyframeLast', label: '2' }); } catch (e) { lastThrew = true; }
    const okKf = flow7.normalizeStageResult('keyframe', { items: [{ label: '1', prompt: '首帧' }] });
    check('normalizeStageResult keeps first prompt required and tail optional; keyframeLast requires non-empty lastPrompt', lastThrew && okKf.items[0].prompt === '首帧' && okKf.items[0].lastPrompt === '');

    mock.calls.length = 0;
    const flHttp = await fetch(base + '/video-workbench/api/flow7/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        stage: 'keyframe',
        data: {
          scriptText: '剧本：少女拆礼物', aspect: '16:9', globalStyle: '暖黄胶片',
          charPrompts: [{ key: 'A', name: '角色A', prompt: '高马尾少女' }], shots: [{ label: '1', dur: '5', combined: '景别与运镜：中景固定\n画面与角色动作：角色A拆礼盒\n转场：硬切' }]
        }
      })
    });
    const flJson = await flHttp.json();
    check('POST generate keyframe injects keyframe-image pack (首尾成对) without any model/mode selector requirement',
      flHttp.status === 200 && flJson.ok === true && flJson.promptMeta && Array.isArray(flJson.promptMeta.files) && flJson.promptMeta.files.join(',') === 'keyframe-image.md' &&
      flJson.result.items[0].prompt && flJson.result.items[0].lastPrompt && mock.calls.length === 1 &&
      mock.calls[0].system.includes('内置专业技能规则') && mock.calls[0].system.includes('首尾成对') && !mock.calls[0].system.includes('[flow7-prefs:'),
      JSON.stringify({ status: flHttp.status, calls: mock.calls.length, meta: flJson.promptMeta }));

    mock.calls.length = 0;
    const autoShotHttp = await fetch(base + '/video-workbench/api/flow7/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        stage: 'shot',
        data: {
          scriptText: '剧本', shots: [{ label: '1', dur: '5', combined: '景别与运镜：中景' }, { label: '2', dur: '5', combined: '景别与运镜：近景' }, { label: '3', dur: '5', combined: '景别与运镜：全景' }, { label: '4', dur: '5', combined: '景别与运镜：特写' }],
          keyframes: [{ label: '1', prompt: '首帧1' }],
          shotRefs: [
            { label: '1', hasFirst: true, hasLast: true, refCount: 0 },
            { label: '2', hasFirst: true, hasLast: false, refCount: 0 },
            { label: '3', hasFirst: false, hasLast: false, refCount: 2 },
            { label: '4', hasFirst: false, hasLast: false, refCount: 0 }
          ]
        }
      })
    });
    const autoShotJson = await autoShotHttp.json();
    check('shot generation auto-adapts per-shot writing case from slot shotRefs (no manual mode selector)',
      autoShotJson.ok === true && mock.calls.length === 1 &&
      mock.calls[0].system.includes('@图片1作为首帧') && mock.calls[0].system.includes('不响应') &&
      mock.calls[0].user.includes('各镜头槽位参考图实况') &&
      mock.calls[0].user.includes('镜头 1：已导入首帧图与尾帧图') && mock.calls[0].user.includes('镜头 2：已导入首帧图，无其他参考图') &&
      mock.calls[0].user.includes('镜头 3：未导入首帧图，但有 2 张参考候选图') && mock.calls[0].user.includes('镜头 4：未导入任何参考图'),
      JSON.stringify({ calls: mock.calls.length, userTail: mock.calls[0] && mock.calls[0].user.slice(-420) }));

    // Sound pack injection check
    mock.calls.length = 0;
    const sndHttp = await fetch(base + '/video-workbench/api/flow7/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stage: 'sound', data: { scriptText: '剧本：无对白温馨短片', shots: [{ label: '1', dur: '5', combined: '景别与运镜：中景', sound: '环境声' }] } })
    });
    const sndJson = await sndHttp.json();
    check('sound generation injects sound-prompt pack (MiniMax 编配 + voice-gen 音效五要素 + BGM 时间线分离)',
      sndHttp.status === 200 && sndJson.ok === true && sndJson.promptMeta.files.join(',') === 'sound-prompt.md' &&
      mock.calls[0].system.includes('music-caption-rewriter') && mock.calls[0].system.includes('音效五要素') && mock.calls[0].system.includes('Global Metadata'));
    mock.calls.length = 0;
  }
  const badKey = await fetch(base + '/video-workbench/api/flow7/write', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rootDir: fixtureRoot, fileKey: '../evil', content: 'x' }) });
  check('POST /api/flow7/write rejects non-whitelisted fileKey (../evil) with 400', badKey.status === 400 && (await badKey.json()).ok === false);
  const noFile = await fetch(base + '/video-workbench/api/flow7/write', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rootDir: fixtureRoot, fileKey: 'final', content: 'x' }) });
  check('POST /api/flow7/write refuses to write to read-only final stage', noFile.status === 400);
  const missing = await fetch(base + '/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent('Z:\\no\\such\\flow7-folder'));
  check('GET /api/flow7/disk on missing folder returns clean 404 JSON', missing.status === 404 && (await missing.json()).ok === false);
  // Model settings API: catalog from modelController, override validation, snapshot protection, restore default.
  const getModelSettings = async () => (await fetch(base + '/video-workbench/api/model-settings')).json();
  const postModelSettings = async (body) => {
    const r = await fetch(base + '/video-workbench/api/model-settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  const ms0 = await getModelSettings();
  check('GET /api/model-settings returns DSH model catalog groups + default with null override initially',
    ms0.ok === true && ms0.selected === null && ms0.groups.length === 2 && ms0.groups[0].models.length === 2 && ms0.defaultSelection.model === 'mock-model' && ms0.effectiveSelection.model === 'mock-model',
    JSON.stringify({ groups: ms0.groups && ms0.groups.length, def: ms0.defaultSelection }));
  const msMissingField = await postModelSettings({});
  const msBadModel = await postModelSettings({ selection: { provider: 'mock-provider', model: 'not-in-catalog' } });
  const stAfterBadMs = await getState();
  check('POST /api/model-settings rejects missing field (400) and model outside DSH catalog (400) without saving',
    msMissingField.status === 400 && msBadModel.status === 400 && !(stAfterBadMs && stAfterBadMs.modelSelection), 's=' + msMissingField.status + '/' + msBadModel.status);
  const msCustom = await postModelSettings({ selection: { provider: 'mock-provider', model: 'mock-alt', reasoningEffort: 'low' } });
  check('POST /api/model-settings saves a valid catalog model + reasoningEffort override',
    msCustom.status === 200 && msCustom.json.selected && msCustom.json.selected.model === 'mock-alt' && msCustom.json.selected.reasoningEffort === 'low' && msCustom.json.effectiveSelection.model === 'mock-alt',
    JSON.stringify(msCustom.json.selected));
  mock.calls.length = 0;
  const genCustom = await (await fetch(base + '/video-workbench/api/flow7/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stage: 'script', data: { idea: '插件指定模型测试' } })
  })).json();
  check('flow7 generate uses plugin-selected model and reasoningEffort (modelSource=plugin)',
    genCustom.ok === true && genCustom.modelSource === 'plugin' && genCustom.model.provider === 'mock-provider' && genCustom.model.model === 'mock-alt' && mock.calls[0] && mock.calls[0].reasoningEffort === 'low',
    JSON.stringify({ model: genCustom.model, src: genCustom.modelSource, eff: mock.calls[0] && mock.calls[0].reasoningEffort }));
  // Workbench snapshot POST (omits modelSelection, or tries to spoof it) must not clobber server-managed override.
  await fetch(base + '/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: 1, skin: 'paper', projects: {}, modelSelection: { provider: 'evil', model: 'evil' } }) });
  const stAfterSnap = await getState();
  check('POST /api/state snapshot preserves server-managed modelSelection and ignores spoofed client modelSelection',
    stAfterSnap && stAfterSnap.skin === 'paper' && stAfterSnap.modelSelection && stAfterSnap.modelSelection.model === 'mock-alt', JSON.stringify(stAfterSnap && stAfterSnap.modelSelection));
  const msBadEff = await postModelSettings({ selection: { provider: 'mock-provider', model: 'mock-alt', reasoningEffort: 'turbo' } });
  const stAfterBadEff = await getState();
  check('POST /api/model-settings rejects unsupported reasoningEffort with 400', msBadEff.status === 400 && stAfterBadEff.modelSelection.reasoningEffort === 'low');
  const msClear = await postModelSettings({ selection: null });
  const stAfterClearMs = await getState();
  mock.calls.length = 0;
  const genDefault = await (await fetch(base + '/video-workbench/api/flow7/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stage: 'script', data: { idea: '恢复默认模型测试' } })
  })).json();
  check('POST selection:null restores DSH default model for generation (modelSource=default)',
    msClear.status === 200 && msClear.json.selected === null && !(stAfterClearMs && stAfterClearMs.modelSelection) && genDefault.ok === true && genDefault.modelSource === 'default' && mock.calls[0] && mock.calls[0].model === 'mock-model' && mock.calls[0].provider === 'mock-provider',
    JSON.stringify({ selected: msClear.json.selected, model: genDefault.model, src: genDefault.modelSource }));
  mock.calls.length = 0;
  // runFlow7Generate error paths
  let noLlmErr = null; try { await flow7.runFlow7Generate({ llm: null, selection: { provider: 'p', model: 'm' }, stage: 'script', data: { idea: 'x' } }); } catch (e) { noLlmErr = e; }
  check('runFlow7Generate without llm fails cleanly with 503 (no fake template fallback, no ctx.llm leak)', noLlmErr && noLlmErr.status === 503 && /模型服务/.test(noLlmErr.message) && !noLlmErr.message.includes('ctx.llm'), noLlmErr && noLlmErr.message);
  let badJsonCalls = 0;
  const badJsonLlm = { async *stream() { badJsonCalls++; yield { type: 'text-delta', text: '这不是 JSON' }; yield { type: 'finish', reason: { kind: 'stop' } }; } };
  let badJsonErr = null; try { await flow7.runFlow7Generate({ llm: badJsonLlm, selection: { provider: 'p', model: 'm' }, stage: 'script', data: { idea: 'x' } }); } catch (e) { badJsonErr = e; }
  check('malformed model JSON is retried once then fails with friendly 502 LLM_FORMAT_INVALID (never leaks cutPlan/scriptText or saves garbage)', badJsonCalls === 2 && badJsonErr && badJsonErr.status === 502 && badJsonErr.code === 'LLM_FORMAT_INVALID' && /格式都不符合要求/.test(badJsonErr.message) && !/cutPlan|scriptText/.test(badJsonErr.message), 'calls=' + badJsonCalls + ' msg=' + (badJsonErr && badJsonErr.message));
  const scanned = scanProjectFolder(fixtureRoot);
  check('existing folder scanner still recognizes the 7-folder layout (10 shots / 4 chars / 1 output)', scanned.shots.length === 10 && scanned.chars.length === 4 && scanned.outputs.length === 1, JSON.stringify({ s: scanned.shots.length, c: scanned.chars.length, o: scanned.outputs.length }));
}

console.log('\n[0c] 第一期媒体导入 API：非覆盖复制、去重、白名单流、绑定与撤销安全');
{
  const mRoot = path.join(fixtureParent, 'media-api-project');
  fs.mkdirSync(path.join(mRoot, '04.关键帧'), { recursive: true });
  fs.mkdirSync(path.join(mRoot, '05.分镜'), { recursive: true });
  const preexisting = Buffer.from('PRE-EXISTING-USER-KEYFRAME-BYTES');
  fs.writeFileSync(path.join(mRoot, '04.关键帧', '镜头5-1-首帧.png'), preexisting);
  const bufA = Buffer.from('IMPORTED-A-' + 'x'.repeat(200));
  const bufB = Buffer.from('IMPORTED-B-' + 'y'.repeat(350));
  const uploadRaw = async (buf, target, name) => {
    const qs = new URLSearchParams(Object.assign({ rootDir: mRoot, name: name || 'random-export.png' }, target));
    const r = await fetch(base + '/video-workbench/api/flow7/media/upload?' + qs.toString(), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf });
    return { status: r.status, json: await r.json() };
  };
  const postMediaJson = async (p, body) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  const tKf = { targetType: 'keyframe', targetKey: '5-1', slot: 'first' };
  const r1 = await uploadRaw(bufA, tKf);
  const r2 = await uploadRaw(bufB, tKf, 'jimeng-other.png');
  const rDup = await uploadRaw(bufA, tKf, 'duplicate-of-a.png');
  const kfFiles = fs.readdirSync(path.join(mRoot, '04.关键帧')).filter((n) => !n.endsWith('.json')).sort();
  check('upload copies new bytes without overwriting pre-existing canonical file; collisions get -v2/-v3 suffixes',
    r1.status === 200 && r1.json.ok && r2.json.ok && r1.json.item.rel !== r2.json.item.rel && r1.json.item.targetKey === '5-1' && r1.json.item.slot === 'first' &&
      /-v2\.png$/.test(r1.json.item.rel) && /-v3\.png$/.test(r2.json.item.rel) &&
      fs.readFileSync(path.join(mRoot, '04.关键帧', '镜头5-1-首帧.png')).equals(preexisting) && fs.readFileSync(path.join(mRoot, r1.json.item.rel)).equals(bufA),
    JSON.stringify({ rel1: r1.json.item && r1.json.item.rel, rel2: r2.json.item && r2.json.item.rel, files: kfFiles }));
  check('byte-identical duplicate upload in same slot is deduplicated (no extra file or binding)',
    rDup.json.ok === true && rDup.json.duplicate === true && rDup.json.item.id === r1.json.item.id && rDup.json.manifest.items.length === 2 && kfFiles.length === 3 && fs.readFileSync(path.join(mRoot, '04.关键帧', '镜头5-1-首帧.png')).equals(preexisting),
    JSON.stringify({ dup: rDup.json.duplicate, items: rDup.json.manifest && rDup.json.manifest.items.length, files: kfFiles }));
  const served = await fetch(base + r1.json.url, { headers: { range: 'bytes=0-7' } });
  const servedBuf = Buffer.from(await served.arrayBuffer());
  check('imported file is immediately playable via /folder-media Range stream', served.status === 206 && servedBuf.equals(bufA.subarray(0, 8)), JSON.stringify({ status: served.status, len: servedBuf.length }));

  const outsideDir = path.join(fixtureParent, 'media-api-external-source');
  fs.mkdirSync(outsideDir, { recursive: true });
  const srcV1 = path.join(outsideDir, 'external-clip-a.mp4');
  const srcV2 = path.join(outsideDir, 'external-clip-b.mp4');
  const vA = Buffer.from('VIDEO-A-CONTENT-0123456789');
  const vB = Buffer.from('VIDEO-B-CONTENT-9876543210-MORE');
  fs.writeFileSync(srcV1, vA); fs.writeFileSync(srcV2, vB);
  const srcStatBefore = fs.statSync(srcV1);
  const imp = await postMediaJson('/video-workbench/api/flow7/media/import', {
    rootDir: mRoot, items: [
      { sourcePath: srcV1, targetType: 'shot', targetKey: '2', slot: 'video' },
      { sourcePath: srcV2, targetType: 'shot', targetKey: '2', slot: 'video' },
      { sourcePath: path.join(outsideDir, 'missing.mp4'), targetType: 'shot', targetKey: '2', slot: 'video' }
    ]
  });
  const impManifest = imp.json.manifest || { items: [], selected: {} };
  const shot2Items = impManifest.items.filter((i) => i.targetType === 'shot' && i.targetKey === '2');
  check('import by local path copies source (source file & mtime untouched), first video auto-selected, second stays candidate, missing reported per item',
    imp.status === 200 && imp.json.imported === 2 && imp.json.failed === 1 && shot2Items.length === 2 && impManifest.selected['shot:2:video'] === shot2Items[0].id &&
    fs.existsSync(srcV1) && fs.readFileSync(srcV1).equals(vA) && fs.statSync(srcV1).mtimeMs === srcStatBefore.mtimeMs,
    JSON.stringify({ imported: imp.json.imported, failed: imp.json.failed, selected: impManifest.selected['shot:2:video'], first: shot2Items[0] && shot2Items[0].id }));

  const badType = await uploadRaw(Buffer.from('x'), { targetType: 'keyframe', targetKey: '5', slot: 'first' }, 'evil.mp4');
  const badKey = await uploadRaw(Buffer.from('x'), { targetType: 'shot', targetKey: '../evil', slot: 'video' }, 'ok.mp4');
  const badBind = await postMediaJson('/video-workbench/api/flow7/media/update', { rootDir: mRoot, action: 'bind', rel: '../outside.mp4', targetType: 'shot', targetKey: '2', slot: 'video' });
  check('media endpoints reject wrong extension, path-traversal targetKey and traversal rel with clean 4xx JSON and no outside write',
    badType.status === 400 && badKey.status === 400 && badBind.status >= 400 && badBind.status < 500 && !fs.existsSync(path.join(path.dirname(mRoot), 'evil.mp4')),
    JSON.stringify({ t: badType.status, k: badKey.status, b: badBind.status }));

  const unbindRes = await postMediaJson('/video-workbench/api/flow7/media/update', { rootDir: mRoot, action: 'unbind', itemId: r2.json.item.id });
  const r2DiskPath = path.join(mRoot, r2.json.item.rel);
  const unbindInboxRel = unbindRes.json.inboxRel || '';
  const unbindMovesToInbox = unbindRes.json.ok && unbindRes.json.movedToInbox === true &&
    !fs.existsSync(r2DiskPath) && unbindInboxRel.startsWith('素材收件箱/') && fs.existsSync(path.join(mRoot, unbindInboxRel)) &&
    (unbindRes.json.inboxFiles || []).some((sf) => sf.rel === unbindInboxRel);
  const moved = await postMediaJson('/video-workbench/api/flow7/media/update', { rootDir: mRoot, action: 'bind', rel: unbindInboxRel, targetType: 'keyframe', targetKey: '5-1', slot: 'ref', select: true });
  const moveBack = await postMediaJson('/video-workbench/api/flow7/media/update', { rootDir: mRoot, action: 'move', itemId: moved.json.item && moved.json.item.id, targetType: 'keyframe', targetKey: '5-1', slot: 'last', select: true });
  check('unbind moves file to 素材收件箱 without deleting it; bind existing inbox file and move between slots work',
    unbindMovesToInbox && moved.json.ok && moveBack.json.ok && moveBack.json.item.slot === 'last' && !moveBack.json.manifest.selected['keyframe:5-1:ref'] && moveBack.json.manifest.selected['keyframe:5-1:last'] === moved.json.item.id,
    JSON.stringify({ unbindInboxRel, unbindMovesToInbox }));

  const rMod = await uploadRaw(Buffer.from('FRESH-UNMODIFIED-TO-MODIFY'), tKf);
  const rClean = await uploadRaw(Buffer.from('FRESH-UNMODIFIED-TO-CLEAN'), tKf);
  const modPath = path.join(mRoot, rMod.json.item.rel);
  fs.writeFileSync(modPath, Buffer.from('EXTERNALLY-MODIFIED-AFTER-IMPORT'));
  const undoModified = await postMediaJson('/video-workbench/api/flow7/media/update', { rootDir: mRoot, action: 'undoImport', itemId: rMod.json.item.id });
  const undoClean = await postMediaJson('/video-workbench/api/flow7/media/update', { rootDir: mRoot, action: 'undoImport', itemId: rClean.json.item.id });
  const leftoverTmp = [];
  for (const d of fs.readdirSync(mRoot)) {
    try { fs.readdirSync(path.join(mRoot, d)).forEach((n) => { if (n.endsWith('.tmp')) leftoverTmp.push(d + '/' + n); }); } catch {}
  }
  check('undoImport deletes unmodified new copy but NEVER deletes a file modified externally; no temp files left behind',
    undoModified.json.ok && undoModified.json.deletedCopy === false && fs.existsSync(modPath) && undoClean.json.ok && undoClean.json.deletedCopy === true && !fs.existsSync(path.join(mRoot, rClean.json.item.rel)) && leftoverTmp.length === 0,
    JSON.stringify({ modifiedDeleted: undoModified.json.deletedCopy, cleanDeleted: undoClean.json.deletedCopy, leftoverTmp }));

  const preExistingCopyBuf = Buffer.from('ALREADY-IN-FOLDER-IDENTICAL-BYTES');
  fs.writeFileSync(path.join(mRoot, '04.关键帧', '镜头6-首帧.png'), preExistingCopyBuf);
  const reuseUp = await uploadRaw(preExistingCopyBuf, { targetType: 'keyframe', targetKey: '6', slot: 'first' }, 'same-as-existing.png');
  const undoReused = await postMediaJson('/video-workbench/api/flow7/media/update', { rootDir: mRoot, action: 'undoImport', itemId: reuseUp.json.item && reuseUp.json.item.id });
  check('import matching pre-existing disk bytes reuses the file, and undoing that import removes only binding and NEVER deletes the pre-existing file',
    reuseUp.json.ok && reuseUp.json.item.copiedNew !== true && undoReused.json.ok && undoReused.json.deletedCopy === false &&
    fs.existsSync(path.join(mRoot, '04.关键帧', '镜头6-首帧.png')) && fs.readFileSync(path.join(mRoot, '04.关键帧', '镜头6-首帧.png')).equals(preExistingCopyBuf));

  // Disk-backed 素材收件箱: stage to folder first -> assign moves file -> undo returns file to inbox
  {
    const { listFlow7Media } = await import(pathToFileURL(path.join(pluginDir, 'lib', 'flow7.js')).href);
    const { scanProjectFolder } = await import(pathToFileURL(path.join(pluginDir, 'lib', 'folder-scan.js')).href);
    const inboxUp = async (name, buf) => {
      const qs = new URLSearchParams({ rootDir: mRoot, name });
      const r = await fetch(base + '/video-workbench/api/flow7/media/inbox/upload?' + qs.toString(), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf });
      return { status: r.status, json: await r.json() };
    };
    const inboxDir = path.join(mRoot, '素材收件箱');
    const b1 = Buffer.from('DISK-INBOX-IMAGE-A-' + 'a'.repeat(300));
    const b2 = Buffer.from('DISK-INBOX-IMAGE-B-' + 'b'.repeat(200));
    const up1 = await inboxUp('外部随手存图.png', b1);
    const up1Dup = await inboxUp('同名不同字节也行.png', b1);
    const up2 = await inboxUp('冲突名测试.png', b2);
    const up3 = await inboxUp('冲突名测试.png', Buffer.from('CONFLICT-DIFFERENT-' + 'c'.repeat(210)));
    check('收件箱上传立即把外部图片字节复制写入项目「素材收件箱」文件夹（保留原名、同字节去重、不同字节 -v2 不覆盖），且未动模块目录',
      up1.status === 200 && up1.json.ok && up1.json.rel === '素材收件箱/外部随手存图.png' &&
      up1Dup.json.duplicate === true && up1Dup.json.name === '外部随手存图.png' &&
      up2.json.name === '冲突名测试.png' && up3.json.name === '冲突名测试-v2.png' &&
      fs.readFileSync(path.join(inboxDir, '外部随手存图.png')).equals(b1) &&
      !fs.existsSync(path.join(mRoot, '04.关键帧', '外部随手存图.png')),
      JSON.stringify({ n1: up1.json.name, dup: up1Dup.json.duplicate, n2: up2.json.name, n3: up3.json.name }));

    const explorerName = '角色B-手动放进收件箱.png';
    fs.writeFileSync(path.join(inboxDir, explorerName), Buffer.from('EXPLORER-DROP-IN-INBOX-' + 'd'.repeat(180)));
    const flowMedia = listFlow7Media(mRoot);
    const scanned = scanProjectFolder(mRoot);
    const leakedIntoModuleMedia = flowMedia.charImages.concat(flowMedia.keyframeImages).some((x) => x.rel.indexOf('素材收件箱/') === 0) ||
      JSON.stringify(scanned.chars || []).indexOf(explorerName) !== -1;
    const diskGet = await (await fetch(base + '/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent(mRoot))).json();
    check('收件箱上传落盘时自动创建「素材收件箱」目录；里面的未归属图片（哪怕名叫角色B…）不会出现在角色/关键帧卡片媒体池，只出现在 inboxFiles',
      Array.isArray(diskGet.inboxFiles) && diskGet.inboxFiles.some((x) => x.name === explorerName) && !leakedIntoModuleMedia &&
      !diskGet.media.charImages.some((x) => x.name === explorerName), JSON.stringify({ inboxCount: (diskGet.inboxFiles || []).length, leaked: leakedIntoModuleMedia }));

    const tSave = await postMediaJson('/video-workbench/api/flow7/media/inbox', { rootDir: mRoot, action: 'targets', targets: { '外部随手存图.png': { targetType: 'keyframe', targetKey: '9', slot: 'first' } } });
    const decoyOutside = path.join(fixtureParent, 'outside-decoy-keep.png');
    fs.writeFileSync(decoyOutside, 'DECOY-OUTSIDE-PROJECT');
    const assignRes = await postMediaJson('/video-workbench/api/flow7/media/inbox', {
      rootDir: mRoot, action: 'assign',
      items: [
        { name: '外部随手存图.png', targetType: 'keyframe', targetKey: '9', slot: 'first' },
        { name: explorerName, targetType: 'shot', targetKey: '2', slot: 'video' },
        { name: '../outside-decoy-keep.png', targetType: 'keyframe', targetKey: '1', slot: 'first' },
        { name: '不存在的文件.png', targetType: 'keyframe', targetKey: '9', slot: 'first' }
      ]
    });
    const movedItem = (assignRes.json.results || []).find((r) => r.ok) || {};
    const movedRec = movedItem.item || {};
    const badRemove = await postMediaJson('/video-workbench/api/flow7/media/inbox', { rootDir: mRoot, action: 'remove', name: '../outside-decoy-keep.png' });
    check('确认归档/归属移动：文件从 素材收件箱/ 物理移动到 04.关键帧（源位置不再存在），记录 fromInbox 并绑定；类型不符/路径穿越/不存在项失败且留在收件箱',
      tSave.json.ok && tSave.json.manifest.inboxTargets['外部随手存图.png'] && tSave.json.manifest.inboxTargets['外部随手存图.png'].targetKey === '9' &&
      assignRes.json.imported === 1 && assignRes.json.failed === 3 &&
      !fs.existsSync(path.join(inboxDir, '外部随手存图.png')) && movedRec.rel && movedRec.rel.indexOf('04.关键帧/') === 0 && fs.readFileSync(path.join(mRoot, movedRec.rel)).equals(b1) &&
      movedRec.fromInbox === true && assignRes.json.manifest.inboxTargets['外部随手存图.png'] === undefined &&
      fs.existsSync(path.join(inboxDir, explorerName)) &&
      badRemove.status >= 400 && badRemove.status < 500 && fs.existsSync(decoyOutside),
      JSON.stringify({ imported: assignRes.json.imported, failed: assignRes.json.failed, movedRel: movedRec.rel, badRemove: badRemove.status }));

    const undoMove = await postMediaJson('/video-workbench/api/flow7/media/update', { rootDir: mRoot, action: 'undoImport', itemId: movedRec.id });
    const filesNowInInbox = fs.readdirSync(inboxDir);
    check('撤销从收件箱移入的素材：解除槽位绑定，并把文件移回「素材收件箱」文件夹而不是删除',
      undoMove.json.ok && undoMove.json.movedBackToInbox === true && !fs.existsSync(path.join(mRoot, movedRec.rel)) &&
      filesNowInInbox.some((n) => fs.readFileSync(path.join(inboxDir, n)).equals(b1)),
      JSON.stringify({ movedBackToInbox: undoMove.json.movedBackToInbox, stillInModule: fs.existsSync(path.join(mRoot, movedRec.rel || 'none')) }));

    const rmRes = await postMediaJson('/video-workbench/api/flow7/media/inbox', { rootDir: mRoot, action: 'remove', name: explorerName });
    check('收件箱 × 移除会删除 素材收件箱/ 中的暂存副本并移出列表（不影响外部原文件），路径含子目录的移除被拒绝',
      rmRes.json.ok && rmRes.json.removed === 1 && !fs.existsSync(path.join(inboxDir, explorerName)) && !rmRes.json.inboxFiles.some((x) => x.name === explorerName));
  }
}

console.log('\n[0b] 开始造梦：创建接口、目录校验与空工作区');
{
  const moduleDirs = ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱'];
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
  await (await fetch(base + '/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent(apiWorkspaceReal))).json();
  await postJson('/video-workbench/api/flow7/media/inbox', { rootDir: apiWorkspaceReal, action: 'list' });
  check('纯扫描空文件夹 / 查询收件箱列表保持只读，不会在磁盘乱建「素材收件箱」目录', fs.readdirSync(apiWorkspace).length === 0, JSON.stringify(fs.readdirSync(apiWorkspace)));

  const created = await postJson('/video-workbench/api/dream/create', { rootDir: apiWorkspace, name: '夜航测试' });
  const projectDir = path.join(apiWorkspace, '夜航测试');
  const childNames = fs.existsSync(projectDir) ? fs.readdirSync(projectDir).sort() : [];
  check('POST /api/dream/create creates a new child folder with the seven module folders plus 素材收件箱', created.status === 201 && created.json && created.json.ok === true && childNames.join('|') === moduleDirs.slice().sort().join('|') && childNames.every((n) => fs.statSync(path.join(projectDir, n)).isDirectory() && fs.readdirSync(path.join(projectDir, n)).length === 0), JSON.stringify({ status: created.status, dirs: childNames }));
  check('created project is returned empty/editable and remembers the outer workspace A (folders list includes 素材收件箱)', created.json && created.json.project && created.json.project.dir === fs.realpathSync(projectDir) && created.json.project.dreamRoot === apiWorkspaceReal && created.json.project.createdByDream === true && created.json.project.flow7Structured === true && created.json.project.scriptText === '' && created.json.project.shots.length === 0 && created.json.workspaceRoot === apiWorkspaceReal && Array.isArray(created.json.folders) && created.json.folders.length === 8 && created.json.folders.includes('素材收件箱'), JSON.stringify(created.json && { workspaceRoot: created.json.workspaceRoot, scriptText: created.json.project && created.json.project.scriptText, shots: created.json.project && created.json.project.shots && created.json.project.shots.length }));

  fs.writeFileSync(path.join(projectDir, '01.剧本', 'keep.txt'), 'keep', 'utf8');
  const dup = await postJson('/video-workbench/api/dream/create', { rootDir: apiWorkspace, name: '夜航测试' });
  check('a duplicate project name is rejected with 409 (field=name) and leaves the existing project untouched', dup.status === 409 && dup.json && dup.json.ok === false && dup.json.field === 'name' && /同名文件夹已存在/.test(dup.json.error || '') && fs.readFileSync(path.join(projectDir, '01.剧本', 'keep.txt'), 'utf8') === 'keep' && fs.readdirSync(projectDir).length === 8, JSON.stringify(dup));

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

const browser = await launchChromium({ headless: true });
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
  if (errorText === 'net::ERR_ABORTED' && (/^blob:/i.test(r.url()) || /\/video-workbench\/(assets|folder-media|original-video)\//i.test(r.url()) || r.url().includes('/video-workbench/api/state'))) return;
  requestFailures.push(r.url() + ' :: ' + errorText);
});

const WB_SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
const nav = async (view) => {
  await page.locator('#pipeline-bar [data-view="' + view + '"]').click();
  await page.waitForFunction((v) => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('.vs-root').getAttribute('data-view') === v && !!sr.querySelector('#content .f7-page'); }, view);
  await page.waitForTimeout(120);
};
const setSkinLive = async (skin) => {
  await page.evaluate((s) => window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: s, skinUpdatedAt: Date.now() } })), skin);
  await page.waitForSelector('.vs-root[data-skin="' + skin + '"]');
  await page.waitForTimeout(180);
};
const clipboardText = () => page.evaluate(() => navigator.clipboard.readText().catch(() => null));
const confirmRevision = async () => {
  await page.waitForFunction(() => { const d = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-f7-revise'); return d && d.open; });
  await page.locator('input[name="f7-revise-mode"][value="polish"]').check();
  await page.locator('#f7-revise-submit').click();
  await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-f7-revise').open);
};
const revisionNotice = () => page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-f7-revise').textContent);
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
  await page.waitForSelector('[data-f7-noprj]', { timeout: 20000 }).catch(async (e) => {
    console.log('boot error in page:', await page.evaluate(() => window.__vsError || 'none'));
    throw e;
  });
  await page.waitForTimeout(300);
  check('fresh profile boots into the explicit empty workspace without auto-opening demo projects', await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const sel = sr.querySelector('#project-select');
    return !!sr.querySelector('#content [data-f7-noprj]') && !sr.querySelector('#f7-script-text') && sel.options.length === 1 && sel.options[0].value === '' && !sel.querySelector('option[value="xmas"], option[value="su"]');
  }));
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
    return !sr.querySelector('#dlg-dream').open && /请先点「选择文件夹」选定项目位置，再开始造梦/.test(sr.querySelector('#toast-wrap').textContent);
  }, null, { timeout: 3000 });
  check('clicking the focusable unavailable button explains why and does not open the dialog', await page.evaluate(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-dream').open));
  nativePickMock.mode = 'select';
  nativePickMock.path = REAL_XMAS_DIR;
  await page.locator('#btn-folder-pick').click();
  await page.waitForFunction((dir) => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').getAttribute('data-project-dir') === dir, REAL_XMAS_DIR, { timeout: 15000 });
  nativePickMock.mode = 'cancel';
  currentProjectId = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').value);
  await nav('fs-script');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const ta = sr.querySelector('#f7-script-text'); return ta && ta.value.length > 500; }, null, { timeout: 10000 });
  check('selecting a real folder through the native picker flow opens that project and loads its legacy script', !!currentProjectId && currentProjectId !== 'xmas');
  await page.waitForTimeout(300);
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
      layoutTag: !!sr.querySelector('#layout-tag'),
      hasPathChip: !!sr.querySelector('#btn-folder-path'),
      hasProjectPath: !!sr.querySelector('#project-path'),
      pillActs: Array.from(sr.querySelectorAll('#project-pills [data-act]')).map((n) => n.getAttribute('data-act')),
      pillTags: Array.from(sr.querySelectorAll('#project-pills .tag')).map((n) => n.textContent.trim()),
      legacyRefreshBtns: sr.querySelectorAll('#btn-folder-refresh, .folder-refresh-btn, [data-act="folder-refresh"]').length,
      refreshDiskBtns: sr.querySelectorAll('[data-act="f7-refresh-disk"]').length,
      headInboxBtns: sr.querySelectorAll('.f7-view-head .f7-head-actions [data-act="f7-inbox-open"]').length,
      headRefreshBtns: sr.querySelectorAll('.f7-view-head .f7-head-actions [data-act="f7-refresh-disk"]').length,
      hasOldSkinBtn: !!sr.querySelector('#btn-skin'), hasSettingsView: !!sr.querySelector('[data-view="settings"]'),
      titlebarText: Array.from(sr.querySelector('.dsh-titlebar').querySelectorAll('*')).filter((el) => {
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 &&
          Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
      }).map((el) => el.textContent.trim()).join('|'),
      titlebarExtras: sr.querySelectorAll('.dsh-titlebar .tb-crumb, .dsh-titlebar .proto-pill, .dsh-titlebar .vs-studio-brand, .dsh-titlebar .vs-studio-title, .dsh-titlebar #vs-st-title, .dsh-titlebar #vs-st-sub').length,
      rootFs: rootCs.fontSize, textareaFs: cs.fontSize, fontFamily: rootCs.fontFamily
    };
  });
  check('workbench sidebar is gone (no .subnav / #subnav in the DOM) and content fills the freed width', initInfo.sidebarNodes === 0 && initInfo.contentRect.left - initInfo.rootRect.left <= 2 && initInfo.contentRect.width >= initInfo.rootRect.width * 0.95, JSON.stringify({ sidebar: initInfo.sidebarNodes, content: initInfo.contentRect, root: initInfo.rootRect }));
  check('top pipeline bar has a home entry plus 7 steps in order 剧本/角色/脚本/关键帧/分镜/声音/成品', initInfo.steps.length === 8 && initInfo.steps.map((s) => s.view).join(',') === 'fs-home,fs-script,fs-char,fs-storyboard,fs-keyframe,fs-shot,fs-sound,fs-final' && initInfo.steps.map((s) => s.name).join('') === '继续创作剧本角色脚本关键帧分镜声音成品', JSON.stringify(initInfo.steps.map((s) => s.name)));
  check('each pipeline step shows its module icon instead of a number (7 svg icons, no digits left)', initInfo.steps.every((s) => s.icon && s.numText === ''), JSON.stringify(initInfo.steps.map((s) => s.numText)));
  const initialStyle = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const root = sr.querySelector('.vs-root');
    const probe = document.createElement('div'); probe.style.background = 'var(--panel)'; root.appendChild(probe);
    const panelBg = getComputedStyle(probe).backgroundColor; probe.remove();
    const bg = (sel) => getComputedStyle(sr.querySelector(sel)).backgroundColor;
    const col = (sel) => getComputedStyle(sr.querySelector(sel)).color;
    return { panelBg, stepBg: bg('#pipeline-bar [data-view="fs-script"]'), stepIcon: bg('#pipeline-bar [data-view="fs-script"] .pipe-num'), statusbarBg: bg('.f7-statusbar[data-f7-stage="script"]'), badgeBg: bg('.f7-state-badge'), badgeIcon: col('.f7-state-badge .ic'), badgeText: col('.f7-state-badge'), draftTagBg: bg('.f7-draft-tag') };
  });
  check('paper initial: pipeline step / status bar / draft tag stay neutral (no full red tint), only the small state icon is red', initialStyle.stepBg === 'rgba(0, 0, 0, 0)' && initialStyle.statusbarBg === initialStyle.panelBg && initialStyle.badgeBg === 'rgba(0, 0, 0, 0)' && initialStyle.badgeText !== initialStyle.badgeIcon && isReddish(initialStyle.stepIcon) && isReddish(initialStyle.badgeIcon), JSON.stringify(initialStyle));
  check('pipeline bar starts all seven modules red: 6×未定稿 + 成品 1 个成片', initInfo.steps.slice(1).every((s) => s.todo && !s.done) && initInfo.steps.slice(1, 7).every((s) => s.sub === '未定稿') && initInfo.steps[7].sub === '1 个成片', JSON.stringify(initInfo.steps.map((s) => s.sub)));
  check('script module status bar is red todo with 未定稿 + 解锁 hint', initInfo.statusTodo && initInfo.statusText.includes('未定稿') && initInfo.statusText.includes('剧本定稿') && !initInfo.statusText.includes('已定稿 · 只读'));
  check('legacy combined md is imported read-only into editable script textarea', initInfo.scriptLen > 800 && initInfo.scriptIncludes && initInfo.scriptReadOnly === false, 'len=' + initInfo.scriptLen);
  check('workbench hides old skin button & settings view (no #btn-skin / data-view=settings)', !initInfo.hasOldSkinBtn && !initInfo.hasSettingsView);
  check('顶栏仅保留「造梦工厂」品牌文字，副标题、提示胶囊和模块标题均已移除', initInfo.titlebarText === '造梦工厂' && initInfo.titlebarExtras === 0, JSON.stringify({ text: initInfo.titlebarText, extras: initInfo.titlebarExtras }));
  check('顶部路径标签、项目路径文字与 01–07 目录结构标签都已移除', !initInfo.layoutTag && !initInfo.hasPathChip && !initInfo.hasProjectPath, JSON.stringify({ layoutTag: initInfo.layoutTag, hasPathChip: initInfo.hasPathChip, hasProjectPath: initInfo.hasProjectPath }));
  check('项目栏去掉重复的定稿进度标签，刷新项目素材紧跟在素材收件箱右侧', initInfo.pillActs.join(',') === 'f7-inbox-open,f7-refresh-disk,f7-reset' && initInfo.pillTags.length === 0 && initInfo.steps[0].sub === '0/7 已定稿', JSON.stringify({ acts: initInfo.pillActs, tags: initInfo.pillTags, homeProgress: initInfo.steps[0].sub }));
  check('顶部只保留一个「刷新项目素材」入口，旧的项目目录重扫按钮已移除', initInfo.legacyRefreshBtns === 0 && initInfo.refreshDiskBtns === 1, JSON.stringify({ legacy: initInfo.legacyRefreshBtns, refresh: initInfo.refreshDiskBtns }));
  check('模块页头不再有批量导入 / 刷新项目素材按钮', initInfo.headInboxBtns === 0 && initInfo.headRefreshBtns === 0, JSON.stringify({ inbox: initInfo.headInboxBtns, refresh: initInfo.headRefreshBtns }));
  check('fonts bumped +2px (root 15px, f7 textarea 15px)', initInfo.rootFs === '15px' && initInfo.textareaFs === '15px', JSON.stringify({ r: initInfo.rootFs, t: initInfo.textareaFs }));
  await page.screenshot({ path: shot('20-flow7-script-initial-paper.png') });

  // Every module keeps the same clean header: no per-module 批量导入 / 刷新项目素材;
  // the single refresh action lives in the top pill row right after 素材收件箱.
  const headerAudit = [];
  for (const view of ['fs-script', 'fs-char', 'fs-storyboard', 'fs-keyframe', 'fs-shot', 'fs-sound', 'fs-final']) {
    await nav(view);
    headerAudit.push(await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const acts = Array.from(sr.querySelectorAll('#content .f7-view-head .f7-head-actions [data-act]')).map((b) => b.getAttribute('data-act'));
      const topActs = Array.from(sr.querySelectorAll('#project-pills [data-act]')).map((b) => b.getAttribute('data-act'));
      return { view: sr.querySelector('.vs-root').getAttribute('data-view'), headInbox: acts.filter((a) => a === 'f7-inbox-open').length, headRefresh: acts.filter((a) => a === 'f7-refresh-disk').length, topOrderOk: topActs.join(',') === 'f7-inbox-open,f7-refresh-disk,f7-reset', batchImportText: sr.querySelector('#content .f7-view-head').textContent.includes('批量导入') };
    }));
  }
  check('7 个模块页头都没有批量导入 / 刷新项目素材，顶部刷新按钮始终紧跟素材收件箱',
    headerAudit.length === 7 && headerAudit.every((x) => x.headInbox === 0 && x.headRefresh === 0 && x.topOrderOk && !x.batchImportText),
    JSON.stringify(headerAudit));
  await nav('fs-script');

  // legacy storyboard imported in the 脚本 module
  await nav('fs-storyboard');
  const sbInit = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const rows = Array.from(sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)'));
    const r1 = rows[0];
    return { count: rows.length, label: r1.getAttribute('data-f7-label'), combined: r1.querySelector('[data-f7="sbCombined"]').value, dur: r1.querySelector('[data-f7="sbDur"]').value, cellCount: r1.children.length, hasSoundCol: !!r1.querySelector('[data-f7="sbSound"]'), headText: (sr.querySelector('.f7-script-thead') || {}).textContent || '', readonly: r1.querySelector('[data-f7="sbCombined"]').readOnly };
  });
  check('legacy storyboard imports 10 editable rows with 景别与运镜/画面与角色动作/转场（脚本表无音乐与音效列）', sbInit.count === 10 && sbInit.label === '1' && sbInit.combined.includes('景别与运镜') && sbInit.combined.includes('画面与角色动作') && sbInit.combined.includes('转场') && sbInit.cellCount === 4 && !sbInit.hasSoundCol && !sbInit.headText.includes('音乐与音效') && sbInit.readonly === false, JSON.stringify({ count: sbInit.count, dur: sbInit.dur }));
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

  console.log('\n[2b] model selector in DSH plugin settings (models from modelController.catalog)');
  {
    const mp = await context.newPage();
    const merrs = [];
    mp.on('pageerror', (e) => merrs.push(String(e)));
    mp.on('console', (m) => { if (m.type() === 'error') merrs.push(m.text()); });
    await mp.goto(base + '/?bundle=1', { waitUntil: 'load' });
    await mp.waitForSelector('.vs-bmodel [data-vs-model-select]', { timeout: 15000 });
    await mp.waitForFunction(() => {
      const s = document.querySelector('[data-vs-model-select]');
      return s && s.querySelectorAll('option').length === 4 && document.querySelectorAll('.vs-bskin .vs-bskin-card').length === 3;
    }, null, { timeout: 10000 });
    const initModelUi = await mp.evaluate(() => {
      const sel = document.querySelector('[data-vs-model-select]');
      return {
        value: sel.value,
        optgroups: sel.querySelectorAll('optgroup').length,
        firstLabel: sel.querySelector('option').textContent,
        badge: document.querySelector('.vs-bmodel-badge').textContent,
        effective: document.querySelector('.vs-bmodel-effective code').textContent,
        skinMsgCount: document.querySelectorAll('.vs-bskin-msg').length
      };
    });
    check('settings page renders grouped DSH model dropdown + default-follow option alongside skin cards',
      initModelUi.value === '' && initModelUi.optgroups === 2 && initModelUi.firstLabel.includes('跟随 DSH 默认模型') && initModelUi.badge === '跟随 DSH 默认' && initModelUi.effective === 'mock-provider/mock-model' && initModelUi.skinMsgCount === 1,
      JSON.stringify(initModelUi));
    await mp.selectOption('[data-vs-model-select]', JSON.stringify(['other-provider', 'm2-flash']));
    await mp.waitForFunction(() => { const m = document.querySelector('.vs-bmodel-msg'); return m && m.getAttribute('data-kind') === 'ok' && m.textContent.includes('m2-flash'); }, null, { timeout: 8000 });
    await waitForState((s) => s.modelSelection && s.modelSelection.provider === 'other-provider' && s.modelSelection.model === 'm2-flash');
    const customUi = await mp.evaluate(() => ({
      badge: document.querySelector('.vs-bmodel-badge').textContent,
      effective: document.querySelector('.vs-bmodel-effective code').textContent
    }));
    const stCustomUi = await getState();
    check('selecting a DSH model in settings saves immediately and updates badge + effective model line',
      customUi.badge === '插件指定模型' && customUi.effective === 'other-provider/m2-flash' && stCustomUi.skin === 'paper' && stCustomUi.modelSelection.model === 'm2-flash',
      JSON.stringify(customUi));
    // Switch to a model with reasoning efforts → effort dropdown appears, can select effort.
    await mp.selectOption('[data-vs-model-select]', JSON.stringify(['mock-provider', 'mock-alt']));
    await mp.waitForSelector('[data-vs-effort-select]', { timeout: 8000 });
    await mp.selectOption('[data-vs-effort-select]', 'low');
    await mp.waitForFunction(() => { const m = document.querySelector('.vs-bmodel-msg'); return m && m.getAttribute('data-kind') === 'ok' && m.textContent.includes('mock-alt'); }, null, { timeout: 8000 });
    await waitForState((s) => s.modelSelection && s.modelSelection.model === 'mock-alt' && s.modelSelection.reasoningEffort === 'low');
    check('reasoning effort dropdown appears for capable model and saves chosen effort', true);
    await mp.screenshot({ path: shot('model-settings-selected.png'), fullPage: true });
    // Back to follow default.
    await mp.selectOption('[data-vs-model-select]', '');
    await mp.waitForFunction(() => { const m = document.querySelector('.vs-bmodel-msg'); return m && m.getAttribute('data-kind') === 'ok' && m.textContent.includes('已恢复跟随 DSH 默认模型'); }, null, { timeout: 8000 });
    await waitForState((s) => !s.modelSelection);
    check('switching back to empty option restores DSH default and clears saved override without errors',
      merrs.length === 0 && !(await getState()).modelSelection && (await mp.evaluate(() => document.querySelector('[data-vs-model-select]').value)) === '',
      JSON.stringify(merrs));
    await mp.close();
  }

  // =========================================================================
  console.log('\n[3] 剧本：generate via DSH model → edit → confirm → auto-generate char prompts');
  mock.delayMs = 350;
  await page.locator('#f7-idea').fill('圣诞节四姐妹在奶油色公寓拆礼物，日系手绘暖黄胶片，52秒无对白');
  const nativeDialogsBeforeScriptGen = dialogs.length;
  await page.locator('[data-act="f7-generate"][data-f7-stage="script"]').click();
  const scriptOverwriteDlg = await acceptWorkbenchConfirm(page);
  await page.waitForSelector('.f7-busybar', { timeout: 4000 });
  const busyInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const b = sr.querySelector('[data-act="f7-generate"][data-f7-stage="script"]');
    return { text: sr.querySelector('.f7-busybar').textContent, disabled: b.disabled, spinner: !!sr.querySelector('.f7-busybar .f7-spinner') };
  });
  check('generating shows busy bar with spinner and disables buttons', busyInfo.text.includes('正在调用模型生成剧本') && busyInfo.disabled && busyInfo.spinner, JSON.stringify(busyInfo));
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const ta = sr.querySelector('#f7-script-text'); return ta && ta.value.includes('【MOCK-') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 15000 });
  mock.delayMs = 0;
  const gen1 = mock.calls[0];
  check('script generation calls real LLM service boundary with default provider/model + flow7 system prompt', gen1 && gen1.stage === 'script' && gen1.provider === 'mock-provider' && gen1.model === 'mock-model' && gen1.sessionId === 'dsh-video-workbench-flow7' && gen1.system.includes('[flow7-stage:script]') && gen1.user.includes('圣诞节四姐妹') && gen1.hasSignal === true, JSON.stringify({ stage: gen1 && gen1.stage, provider: gen1 && gen1.provider, model: gen1 && gen1.model }));
  check('generated draft replaces script text but stays red 未定稿 and editable', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="script"]'); const ta = sr.querySelector('#f7-script-text'); return st.classList.contains('f7-state-todo') && ta.value.includes('【MOCK-') && ta.readOnly === false; }));
  check('in-workbench dialog confirmed overwriting the imported legacy draft before calling the model (no native confirm)', dialogs.length === nativeDialogsBeforeScriptGen && scriptOverwriteDlg.body.includes('重新生成') && scriptOverwriteDlg.ok === '重新生成', JSON.stringify({ native: dialogs.length, custom: scriptOverwriteDlg }));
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
      pipeSub: sr.querySelector('#pipeline-bar [data-view="fs-script"] .pipe-sub').textContent
    };
  });
  check('剧本定稿 turns module status green 已定稿, locks textarea readonly and offers 解锁修改', afterScriptConfirm.done && afterScriptConfirm.text.includes('已定稿') && afterScriptConfirm.scriptReadOnly === true && afterScriptConfirm.unlock, JSON.stringify({ done: afterScriptConfirm.done, ro: afterScriptConfirm.scriptReadOnly, unlock: afterScriptConfirm.unlock }));
  check('pipeline step + module status show green 已定稿 for 剧本', afterScriptConfirm.pipeDone && afterScriptConfirm.pipeSub.includes('已定稿'), JSON.stringify({ pipeDone: afterScriptConfirm.pipeDone, sub: afterScriptConfirm.pipeSub }));
  check('剧本定稿 saves edited text to 01.剧本/剧本.md without touching legacy md', readFixture('01.剧本/剧本.md').trim() === scriptEdited.trim() && fs.readFileSync(legacyMdFixturePath, 'utf8') === legacyMdOriginal);
  const charCalls = mockCallsOf('char');
  check('剧本定稿 automatically calls DSH model to generate 角色提示词 (char stage)', charCalls.length === 1 && charCalls[0].user.includes('【手改剧本】') && charCalls[0].system.includes('[flow7-stage:char]'), 'char calls=' + charCalls.length);
  check('自动生成的 02.角色/角色提示词.md 已写入（4角色，不含全局风格段；全局风格改由脚本模块产出）', existsFixture('02.角色/角色提示词.md') && !readFixture('02.角色/角色提示词.md').includes('## 全局风格与画幅') && readFixture('02.角色/角色提示词.md').includes('MOCK-') && (readFixture('02.角色/角色提示词.md').match(/^## 角色 /gm) || []).length === 4);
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
      hasGlobalCard: !!sr.querySelector('.f7-global-card'),
      readOnly: cards[0].querySelector('textarea').readOnly
    };
  });
  check('角色 page renders 4 character cards with model-generated prompts (still 未定稿 editable)', charInfo.count === 4 && charInfo.keys.join('') === 'ABCD' && charInfo.prompts.every((p) => p.includes('MOCK-') && p.includes('全身定妆照')) && charInfo.todo && charInfo.readOnly === false, JSON.stringify({ count: charInfo.count, keys: charInfo.keys }));
  check('角色 page 不再显示「全局风格与画幅」卡片（已移到脚本模块）', charInfo.hasGlobalCard === false);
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
  check('角色定稿 writes edited prompt to 02.角色/角色提示词.md', readFixture('02.角色/角色提示词.md').includes('【手改角色】MOCK-角色A 定妆'));
  check('角色定稿后 textarea readonly + 解锁按钮 + 角色 pipeline 步骤绿色', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('.f7-char-card textarea').readOnly && !!sr.querySelector('[data-act="f7-unlock"][data-f7-stage="char"]') && sr.querySelector('#pipeline-bar [data-view="fs-char"]').classList.contains('f7-step-done'); }));
  // NEW RULE: script already has 10 imported rows → 角色定稿 must NOT auto-overwrite them.
  const skipSbToast = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent);
  const sbAutoCalls = mockCallsOf('storyboard');
  await nav('fs-storyboard');
  const sbPreserved = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const rows = Array.from(sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)'));
    return { count: rows.length, first: rows[0].querySelector('[data-f7="sbCombined"]').value, todo: sr.querySelector('.f7-statusbar[data-f7-stage="storyboard"]').classList.contains('f7-state-todo'), headRegen: !!sr.querySelector('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]') };
  });
  check('NEW RULE 角色定稿: 剧本与角色已定稿但脚本已有 10 行内容 → 不调用模型、不覆盖旧脚本（保留内容与未定稿状态）并提示未自动覆盖',
    sbAutoCalls.length === 0 && sbPreserved.count === 10 && sbPreserved.first.indexOf('MOCK-') === -1 && sbPreserved.todo && !existsFixture('03.脚本/分镜脚本.md') && /未自动覆盖/.test(skipSbToast) && sbPreserved.headRegen,
    JSON.stringify({ sbCalls: sbAutoCalls.length, preservedCount: sbPreserved.count, toast: skipSbToast.slice(-90) }));
  // Manual whole-script regenerate button DOES overwrite on explicit user click.
  // Set reference target duration to 15s for the deterministic mock's 3 shots.
  await nav('fs-script');
  await page.locator('[data-f7="durationInput"]').fill('15');
  await page.locator('[data-f7="durationInput"]').dispatchEvent('change');
  await nav('fs-storyboard');
  await page.locator('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)').length === 3 && !sr.querySelector('.f7-busybar'); }, null, { timeout: 20000 });
  await page.waitForTimeout(250);
  const sbManualCalls = mockCallsOf('storyboard');
  check('手动点击「重新生成整份脚本」才调用模型覆盖全部脚本行并写入 03.脚本/分镜脚本.md（依据含已定稿剧本与角色代号表）',
    sbManualCalls.length === 1 && sbManualCalls[0].user.includes('角色代号对照表') && sbManualCalls[0].user.includes('【角色A】') && sbManualCalls[0].user.includes(scriptEdited.slice(0, 20)) && sbManualCalls[0].system.includes('[flow7-stage:storyboard]') && existsFixture('03.脚本/分镜脚本.md') && (readFixture('03.脚本/分镜脚本.md').match(/^\| \d+ \|/gm) || []).length === 3,
    'manual storyboard calls=' + sbManualCalls.length);

  // =========================================================================
  console.log('\n[5] 脚本：table edit, copy-all shortcut, confirm → auto keyframe prompts');
  await nav('fs-storyboard');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)').length === 3; }, null, { timeout: 6000 });
  const sbInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const rows = Array.from(sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)'));
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="storyboard"]');
    return {
      rows: rows.map((r) => ({ label: r.getAttribute('data-f7-label'), combined: r.querySelector('[data-f7="sbCombined"]').value, dur: r.querySelector('[data-f7="sbDur"]').value, cells: r.children.length, hasSoundCol: !!r.querySelector('[data-f7="sbSound"]') })),
      todo: st.classList.contains('f7-state-todo'),
      globalStyle: (sr.querySelector('[data-f7="globalStyle"]') || {}).value || '',
      aspect: (sr.querySelector('[data-f7="aspect"]') || {}).value || '',
      headActions: Array.from(sr.querySelectorAll('.f7-view-head .f7-head-actions [data-act]')).map((b) => b.getAttribute('data-act') + ':' + (b.getAttribute('data-f7-copy') || b.getAttribute('data-f7-stage') || '')),
      copyAllTopRight: !!sr.querySelector('.f7-view-head .f7-head-actions [data-act="f7-copy"][data-f7-copy="storyboard-all"]')
    };
  });
  const sbSavedParsed = flow7.parseStageContent('storyboard', readFixture('03.脚本/分镜脚本.md'));
  const sbSavedShots = sbSavedParsed.storyboardShots;
  check('脚本 page shows 3 model-generated storyboard rows without 音乐与音效 column (未定稿 red, editable; 音效仍落盘供声音模块使用)', sbInfo.rows.length === 3 && sbInfo.rows.map((r) => r.label).join('') === '123' && sbInfo.rows.every((r) => r.cells === 4 && !r.hasSoundCol && r.combined.includes('景别与运镜：MOCK-') && r.combined.includes('画面与角色动作：') && r.combined.includes('转场：')) && sbInfo.todo && sbSavedShots.length === 3 && sbSavedShots.every((r) => r.sound.includes('MOCK-')), JSON.stringify(sbInfo.rows.map((r) => r.dur)));
  check('脚本模块生成并展示「全局风格与画幅」+ 画幅，且随脚本落盘到 03.脚本/分镜脚本.md',
    sbInfo.globalStyle.includes('MOCK-') && sbInfo.globalStyle.includes('脚本全局风格定调') && sbInfo.aspect === '16:9' && sbSavedParsed.globalStyle === sbInfo.globalStyle && sbSavedParsed.aspect === '16:9', JSON.stringify({ g: sbInfo.globalStyle, a: sbInfo.aspect }));
  check('剪映切镜建议 jianyingTransition 随分镜脚本.md 第五列落盘并可无损解析，旧四列格式兼容',
    sbSavedShots[0].jianyingTransition === '剪映「叠化」· 0.4秒 — MOCK时间过渡' && sbSavedShots[1].jianyingTransition.includes('硬切') &&
    readFixture('03.脚本/分镜脚本.md').includes('剪映切镜建议'), JSON.stringify(sbSavedShots.map((r) => r.jianyingTransition)));
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="global"]', '画幅：16:9\n' + sbInfo.globalStyle, '脚本页 全局风格 复制 button');
  check('右上角有「复制全部脚本」快捷复制按钮（不再叫综合提示词）', sbInfo.copyAllTopRight && await page.evaluate(() => { const b = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7-copy="storyboard-all"]'); return b && b.textContent.trim() === '复制全部脚本'; }), JSON.stringify(sbInfo.headActions));
  const aspOptions = await page.evaluate(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('select[data-f7="aspect"] option')).map((o) => o.value));
  check('画幅改为下拉框：9:16、16:9 排前两位，且包含 21:9 / 4:3 / 1:1 / 3:4 全部六种比例', aspOptions.slice(0, 2).join(',') === '9:16,16:9' && ['21:9', '4:3', '1:1', '3:4'].every((x) => aspOptions.includes(x)) && aspOptions.length === 6, JSON.stringify(aspOptions));
  await page.locator('.f7-script-row[data-f7-label="1"] [data-f7="sbCombined"]').fill(sbInfo.rows[0].combined + '\n画幅：16:9');
  await page.waitForTimeout(100);
  await page.locator('select[data-f7="aspect"]').selectOption('9:16');
  await page.waitForTimeout(1100);
  const aspSync = await page.evaluate(() => ({
    sel: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('select[data-f7="aspect"]').value,
    text: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="globalStyle"]').value,
    row1: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-script-row[data-f7-label="1"] [data-f7="sbCombined"]').value,
    row2: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-script-row[data-f7-label="2"] [data-f7="sbCombined"]').value
  }));
  const aspDisk = flow7.parseStageContent('storyboard', readFixture('03.脚本/分镜脚本.md'));
  const compactAspect = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  check('选择画幅下拉框后，全局风格正文与分镜脚本表输入框里的比例同步改为 9:16 并写入分镜脚本.md',
    aspSync.sel === '9:16' && aspSync.text.includes('9:16') && !/比例\s*16:9/.test(aspSync.text) && aspSync.row1.includes('画幅：9:16') && aspSync.row2 === sbInfo.rows[1].combined &&
    aspDisk.aspect === '9:16' && aspDisk.globalStyle === aspSync.text && compactAspect(aspDisk.storyboardShots[0].combined) === compactAspect(aspSync.row1),
    JSON.stringify({ sel: aspSync.sel, r1: aspSync.row1.slice(-20), da: aspDisk.aspect }));
  await page.locator('select[data-f7="aspect"]').selectOption('16:9');
  await page.waitForTimeout(1100);
  const aspBackDisk = flow7.parseStageContent('storyboard', readFixture('03.脚本/分镜脚本.md'));
  check('画幅下拉框切回 16:9 后全局风格与分镜行比例同步恢复 16:9', aspBackDisk.aspect === '16:9' && aspBackDisk.globalStyle.includes('16:9') && aspBackDisk.storyboardShots[0].combined.includes('画幅：16:9'), JSON.stringify({ g: aspBackDisk.globalStyle.slice(0, 80) }));
  await page.locator('.f7-script-row[data-f7-label="1"] [data-f7="sbCombined"]').fill(sbInfo.rows[0].combined);
  await page.waitForTimeout(900);
  const sbTotalDur = sbInfo.rows.reduce((a, r) => a + Number(r.dur), 0);
  check('脚本表保留模型给出的单镜秒数[5,5,4]合计14s（不被强制缩放），页面标题显示合计14s/目标15s',
    sbTotalDur === 14 && await page.evaluate(() => {
      const h = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-scriptboard-card h3');
      return h && h.textContent.includes('3 镜') && h.textContent.includes('合计 14 秒 / 目标 15 秒');
    }), JSON.stringify(sbInfo.rows.map((r) => r.dur)));
  const expectedAll = sbInfo.rows.map((r) => '镜头' + r.label + '（建议 ' + r.dur + ' 秒）\n' + r.combined.trim()).join('\n\n');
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
  check('脚本定稿后 readonly + 解锁按钮 + 脚本 pipeline 步骤绿色（全局风格与画幅下拉框同步锁定）', await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const asp = sr.querySelector('[data-f7="aspect"]'); return sr.querySelector('.f7-script-row[data-f7-label="1"] [data-f7="sbCombined"]').readOnly && sr.querySelector('[data-f7="globalStyle"]').readOnly && asp.tagName === 'SELECT' && asp.disabled === true && !!sr.querySelector('[data-act="f7-unlock"][data-f7-stage="storyboard"]') && sr.querySelector('#pipeline-bar [data-view="fs-storyboard"]').classList.contains('f7-step-done'); }));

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
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const vs = Array.from(sr.querySelectorAll('.f7-shot-card .f7-shot-media video.f7-first-frame-video'));
    return vs.length === 3 && vs.every((v) => v.readyState >= 2 && v.videoWidth > 0 && v.paused);
  }, null, { timeout: 12000 });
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
      videos: cards.map((c) => {
        const m = c.querySelector('.f7-shot-media');
        const v = m.querySelector('video.f7-first-frame-video');
        const pc = m.querySelector('.play-center');
        const pcs = pc ? getComputedStyle(pc) : null;
        return {
          url: m.getAttribute('data-f7-url'),
          hasVideo: !!m.getAttribute('data-f7-url'),
          videoSrc: v ? v.getAttribute('src') : '',
          frameReady: !!(v && v.readyState >= 2 && v.videoWidth > 0 && v.paused),
          playIconVisible: !!(pcs && pcs.display !== 'none' && Number(pcs.opacity) > 0.5)
        };
      }),
      statusTodo: st.classList.contains('f7-state-todo'), statusText: st.textContent,
      pipePartial: sr.querySelector('#pipeline-bar [data-view="fs-shot"]').classList.contains('f7-step-todo'),
      bg: getComputedStyle(cards[0]).backgroundColor,
      pillIconColor: getComputedStyle(cards[0].querySelector('.f7-shot-pill .ic')).color,
      confirmBtns: cards.map((c) => !!c.querySelector('[data-act="f7-confirm-shot"]')),
      layout: cards.map((c) => {
        const head = c.querySelector('.shot-card-head');
        const review = c.querySelector('.f7-shot-review-btn');
        const confirm = c.querySelector('[data-act="f7-confirm-shot"], [data-act="f7-unlock-shot"]');
        const media = c.querySelector('.f7-shot-media');
        const ta = c.querySelector('[data-f7="shotPrompt"]');
        const tip = c.querySelector('[data-f7-jianying]');
        const cr = confirm.getBoundingClientRect(), rr = review.getBoundingClientRect(), hr = head.getBoundingClientRect();
        return {
          confirmSameRowAsReview: !!confirm.closest('.f7-shot-head-tools') && head.contains(confirm) && Math.abs((cr.top + cr.bottom) / 2 - (rr.top + rr.bottom) / 2) <= 2 &&
            hr.bottom <= media.getBoundingClientRect().top + 1 && !c.querySelector('.f7-shot-actions') && head.nextElementSibling === media,
          tipRightBelowPrompt: ta.nextElementSibling === tip,
          tipText: tip ? tip.textContent.replace(/\s+/g, ' ').trim() : ''
        };
      })
    };
  });
  check('分镜卡布局：「分镜定稿」与「审片」同一行（位于视频上方、不另起一行），剪映切镜建议紧贴分镜提示词输入框下一行',
    shotInit.layout.every((l) => l.confirmSameRowAsReview && l.tipRightBelowPrompt) &&
    shotInit.layout[0].tipText.includes('镜头 1 → 镜头 2') && shotInit.layout[0].tipText.includes('剪映「叠化」· 0.4秒') &&
    shotInit.layout[1].tipText.includes('硬切') && shotInit.layout[2].tipText.includes('无后续切镜'),
    JSON.stringify(shotInit.layout));
  check('分镜 page shows 3 shot cards, all red 未定稿 with per-shot 分镜定稿 buttons', shotInit.count === 3 && shotInit.labels.join('') === '123' && shotInit.states.every((s) => s === 'todo') && shotInit.todoCls && shotInit.confirmBtns.every(Boolean) && shotInit.prompts.every((p) => p.includes('MOCK-') && p.includes('视频提示词')), JSON.stringify({ count: shotInit.count, states: shotInit.states }));
  check('分镜 module status text shows 未定稿 · 0/3 镜已定稿 and pipeline step is red', shotInit.statusTodo && /未定稿\s*·\s*0\/3\s*镜已定稿/.test(shotInit.statusText) && shotInit.pipePartial, shotInit.statusText.replace(/\s+/g, ' ').slice(0, 120));
  check('each shot card shows its real 05.分镜 video first frame with a visible centered play icon', shotInit.videos.every((v) => v.hasVideo && /\/folder-media\/.+\/05\.%E5%88%86%E9%95%9C\/%E9%95%9C%E5%A4%B4[123]\.mp4/.test(v.url)) && shotInit.videos.every((v) => v.videoSrc === v.url && v.frameReady && v.playIconVisible), JSON.stringify(shotInit.videos.map((v) => ({ src: v.videoSrc && v.videoSrc.slice(-22), ready: v.frameReady, icon: v.playIconVisible }))));
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="shot:1"]', shotInit.prompts[0], '分镜 镜头1 复制提示词');
  await copyAndCheck('[data-act="f7-copy"][data-f7-copy="jianying:1"]', '叠化', '分镜 镜头1 剪映切镜建议复制特效名');
  const hardCutCopyBtn = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const c2 = sr.querySelector('.f7-shot-card[data-f7-label="2"]'); return c2 ? c2.querySelectorAll('.f7-jianying-copy').length : -1; });
  check('剪映硬切建议不显示「复制特效名」按钮，只有可搜索特效名才提供复制', hardCutCopyBtn === 0, 'hardCutCopyBtn=' + hardCutCopyBtn);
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
      pipePartial: pipe.classList.contains('f7-step-partial'), pipeSub: pipe.querySelector('.pipe-sub').textContent,
      noSavedNoteOrRow: cards.every((c) => !c.querySelector('.f7-shot-saved') && !c.querySelector('.f7-shot-actions') && !c.textContent.includes('本镜已定稿')),
      unlockSameRowAsReview: (() => {
        const u = cards[0].querySelector('[data-act="f7-unlock-shot"]'), r = cards[0].querySelector('.f7-shot-review-btn');
        const ur = u.getBoundingClientRect(), rr = r.getBoundingClientRect();
        return !!u && u.textContent.includes('解锁本镜') && Math.abs((ur.top + ur.bottom) / 2 - (rr.top + rr.bottom) / 2) <= 2;
      })()
    };
  });
  check('分镜定稿后去除「本镜已定稿」文字与独立按钮行，「解锁本镜」仍与「审片」同一行', partial.noSavedNoteOrRow && partial.unlockSameRowAsReview);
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
  check('done flags and per-shot shotDone persist in global state; edited texts persist in module .md files', f7AllDone.done.script && f7AllDone.done.char && f7AllDone.done.storyboard && f7AllDone.done.keyframe && f7AllDone.done.sound && f7AllDone.done.final && Object.keys(f7AllDone.shotDone).length === 3 && readFixture('01.剧本/剧本.md').includes('【手改剧本】') && readFixture('02.角色/角色提示词.md').includes('【手改角色】'));

  // =========================================================================
  console.log('\n[9] all-done three skins: red/green status contrast & screenshots');
  for (const skin of ['paper', 'handmade', 'studio']) {
    await setSkinLive(skin);
    await nav('fs-shot');
    await page.waitForTimeout(250);
    const header = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const bar = sr.querySelector('.dsh-titlebar');
      return {
        text: Array.from(bar.querySelectorAll('*')).filter((el) => {
          const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
          return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 &&
            Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
        }).map((el) => el.textContent.trim()).join('|'),
        extras: bar.querySelectorAll('.tb-crumb, .proto-pill, .vs-studio-brand, .vs-studio-logo, .vs-studio-title, #vs-st-title, #vs-st-sub').length,
        brandVisible: getComputedStyle(bar.querySelector('.tb-brand')).display !== 'none'
      };
    });
    check(skin + ': first row shows only the「造梦工厂」brand text, with no subtitle, pill, logo or module caption', header.text === '造梦工厂' && header.extras === 0 && header.brandVisible, JSON.stringify(header));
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
    const chromeOrder = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const pipeEl = sr.querySelector('#pipeline-bar'); const projEl = sr.querySelector('.project-bar');
      const pipe = pipeEl.getBoundingClientRect(); const proj = projEl.getBoundingClientRect();
      return { pipeTop: Math.round(pipe.top), pipeBottom: Math.round(pipe.bottom), projTop: Math.round(proj.top), projBottom: Math.round(proj.bottom), domPipelineFirst: !!(pipeEl.compareDocumentPosition(projEl) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    check(skin + ': chrome order unified — 7-step pipeline sits above the project bar and comes first in DOM/tab order', chromeOrder.pipeTop < chromeOrder.projTop && chromeOrder.pipeBottom <= chromeOrder.projTop + 1 && chromeOrder.domPipelineFirst, JSON.stringify(chromeOrder));
    const toolbar = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const bar = sr.querySelector('.project-bar');
      const dream = sr.querySelector('#btn-start-dream');
      const controls = Array.from(bar.querySelectorAll('.project-title-select, .folder-pick-group, #btn-start-dream, #project-pills button'));
      const textControls = Array.from(bar.querySelectorAll('.project-title-select, .folder-pick-main, #btn-start-dream, #project-pills button'));
      const icons = Array.from(bar.querySelectorAll('.ic'));
      return {
        skin: sr.querySelector('.vs-root').getAttribute('data-skin'),
        dreamHeight: +dream.getBoundingClientRect().height.toFixed(2),
        dreamFont: getComputedStyle(dream).fontSize,
        heights: controls.map((el) => +el.getBoundingClientRect().height.toFixed(2)),
        fonts: textControls.map((el) => getComputedStyle(el).fontSize),
        iconSizes: icons.map((el) => { const r = el.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); })
      };
    });
    check(skin + ': 项目栏下拉、文件夹、开始造梦与右侧操作全部等高 30px，下拉字号 13px、其余 14px，图标 14px',
      toolbar.dreamHeight === 30 && toolbar.dreamFont === '14px' && toolbar.heights.length === 6 && toolbar.heights.every((h) => h === 30) &&
        toolbar.fonts.length === 6 && toolbar.fonts[0] === '13px' && toolbar.fonts.slice(1).every((f) => f === '14px') && toolbar.iconSizes.length === 5 && toolbar.iconSizes.every((s) => s === '14x14'),
      JSON.stringify(toolbar));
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
  check('关键帧 page still shows old keyframe prompt + green 已定稿 + amber bar with 按最新上游重新生成 button', kfStaleView.done && kfStaleView.staleText.includes('已更新，本模块内容尚未同步。') && kfStaleView.staleText.includes('不自动覆盖') && kfStaleView.staleBtn && kfStaleView.prompt.includes('关键帧1') && kfStaleView.readOnly === true, JSON.stringify({ done: kfStaleView.done, staleBtn: kfStaleView.staleBtn }));
  const oldKfPrompt = kfStaleView.prompt;
  await page.screenshot({ path: shot('34-flow7-stale-keyframe-paper.png') });
  const kfCallsBefore = mockCallsOf('keyframe').length;
  await page.locator('.f7-stalebar [data-act="f7-regen"][data-f7-stage="keyframe"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="keyframe"]'); return st && st.classList.contains('f7-state-todo') && !sr.querySelector('.f7-busybar') && !sr.querySelector('.f7-stalebar'); }, null, { timeout: 15000 });
  await page.waitForTimeout(250);
  const afterRegen = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { prompt: sr.querySelector('.f7-kf-card[data-f7-label="1"] textarea').value, ro: sr.querySelector('.f7-kf-card[data-f7-label="1"] textarea').readOnly, shotDone: sr.querySelector('#pipeline-bar [data-view="fs-shot"]').classList.contains('f7-step-done'), shotChip: sr.querySelector('#pipeline-bar [data-view="fs-shot"] .pipe-sub').textContent }; });
  check('manual 按最新上游重新生成 overwrites keyframe prompts (new model version), makes 关键帧 red editable again; 分镜 stays green but becomes 上游已更新', mockCallsOf('keyframe').length === kfCallsBefore + 1 && afterRegen.prompt !== oldKfPrompt && afterRegen.prompt.includes('MOCK-') && afterRegen.ro === false && afterRegen.shotDone && afterRegen.shotChip.includes('上游已更新'), JSON.stringify({ same: afterRegen.prompt === oldKfPrompt, shotDone: afterRegen.shotDone }));
  const oldShotPrompt = shotInit.prompts[0];
  // re-confirm keyframe → shot prompts ALREADY have content, so auto-chain must NOT overwrite or clear shotDone
  const shotCallsBeforeRe = mockCallsOf('shot').length;
  await page.locator('[data-act="f7-confirm"][data-f7-stage="keyframe"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="keyframe"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 15000 });
  await page.waitForTimeout(300);
  const skipShotToast = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent);
  await nav('fs-shot');
  const shotAfterKf = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const cards = Array.from(sr.querySelectorAll('.f7-shot-card')); const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"]'); return { states: cards.map((c) => c.getAttribute('data-f7-state')), prompt: cards[0].querySelector('textarea').value, statusText: st.textContent, doneAll: st.classList.contains('f7-state-done'), pill: sr.querySelector('#pipeline-bar [data-view="fs-shot"] .pipe-sub').textContent }; });
  check('NEW RULE 关键帧重新定稿: 分镜已有内容 → 不自动重生成覆盖分镜提示词、不清空已定稿镜头，并提示保留未覆盖',
    mockCallsOf('shot').length === shotCallsBeforeRe && shotAfterKf.states.join(',') === 'done,done,done' && shotAfterKf.prompt === oldShotPrompt && shotAfterKf.doneAll && shotAfterKf.statusText.includes('已定稿') && shotAfterKf.pill.includes('上游已更新') && /未自动覆盖/.test(skipShotToast),
    JSON.stringify({ shotCalls: mockCallsOf('shot').length - shotCallsBeforeRe, states: shotAfterKf.states }));
  await page.locator('.f7-view-head [data-act="f7-regen"][data-f7-stage="shot"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction((oldP) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const c = sr.querySelector('.f7-shot-card textarea');
    return c && c.value !== oldP && c.value.includes('MOCK-') && !sr.querySelector('.f7-busybar');
  }, oldShotPrompt, { timeout: 15000 });
  await page.waitForTimeout(250);
  const shotAfterManual = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"]'); return { todo: st.classList.contains('f7-state-todo'), text: st.textContent }; });
  check('手动点击「重新生成分镜提示词」才覆盖全部分镜提示词并恢复为未定稿 0/3', shotAfterManual.todo && /0\/3/.test(shotAfterManual.text), JSON.stringify(shotAfterManual));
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
  const pf = persisted.flow7ByProject && persisted.flow7ByProject[currentProjectId];
  check('host state persists workflow metadata only (done flags, versions, shotDone); text bodies live in .md', !!pf && pf.done.script === true && pf.done.char === true && pf.done.storyboard === false && pf.done.keyframe === true && pf.done.sound === true && pf.done.final === true && !('scriptText' in pf) && !('charPrompts' in pf) && !('storyboard' in pf) && !('history' in pf) && readFixture('02.角色/角色提示词.md').includes('【手改角色】') && readFixture('03.脚本/分镜脚本.md').includes('【上游变更】') && Object.keys(pf.shotDone || {}).length === 0 && pf.ver && pf.builtVer, JSON.stringify(pf && { done: pf.done, ver: pf.ver, builtVer: pf.builtVer, keys: Object.keys(pf) }));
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
  await acceptWorkbenchConfirm(page);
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
  await setSkinLive('paper');
  const progressBeforeResetDialog = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return { done: sr.querySelectorAll('#pipeline-bar .pipe-step.f7-step-done').length, script: sr.querySelector('#f7-script-text').value };
  });
  const resetDialogSkins = {};
  for (const skin of ['paper', 'handmade', 'studio']) {
    const nativeDialogsBefore = dialogs.length;
    await setSkinLive(skin);
    await page.locator('[data-act="f7-reset"]').click();
    await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-flow7-reset').open);
    await page.waitForTimeout(80);
    const info = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const dlg = sr.querySelector('#dlg-flow7-reset');
      const root = sr.querySelector('.vs-root');
      const cs = getComputedStyle(dlg);
      const confirmBtn = dlg.querySelector('.f7-reset-confirm');
      const cancelBtn = dlg.querySelector('.f7-reset-cancel');
      function rgb(str) { const m = String(str).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return p.slice(0, 3); }
      function lum(color) { const a = color.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }
      const l1 = lum(rgb(getComputedStyle(confirmBtn).backgroundColor));
      const l2 = lum(rgb(getComputedStyle(confirmBtn).color));
      return {
        open: dlg.open, skin: root.getAttribute('data-skin'), bg: cs.backgroundColor, radius: parseFloat(cs.borderRadius),
        width: Math.round(dlg.getBoundingClientRect().width), vw: window.innerWidth,
        overflow: dlg.scrollWidth - dlg.clientWidth,
        title: dlg.querySelector('#f7-reset-title').textContent,
        desc: dlg.querySelector('#f7-reset-desc').textContent,
        safe: dlg.querySelector('#f7-reset-safe').textContent,
        project: dlg.querySelector('#f7-reset-project-name').textContent,
        cancel: cancelBtn.textContent.trim(), confirm: confirmBtn.textContent.trim(),
        focusIsCancel: sr.activeElement === cancelBtn,
        labelledby: dlg.getAttribute('aria-labelledby'), describedby: dlg.getAttribute('aria-describedby'),
        confirmContrast: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
      };
    });
    resetDialogSkins[skin] = info;
    check(skin + ': 重置进度 uses the in-workbench skin dialog with full context instead of native window.confirm',
      dialogs.length === nativeDialogsBefore && info.open && info.skin === skin && info.title.includes('重置当前项目') &&
      info.desc.includes('定稿状态') && info.desc.includes('想生成的视频描述') && !info.desc.includes('未定稿的改动会丢失') &&
      info.safe.includes('不会删除项目文件夹里的任何文件') && info.project === '今晚，把快乐拆开！' &&
      info.cancel === '取消' && info.confirm === '确认重置' && info.width <= info.vw - 32 && info.overflow <= 1 &&
      info.labelledby === 'f7-reset-title' && info.describedby.includes('f7-reset-desc') && info.describedby.includes('f7-reset-safe'),
      JSON.stringify(info));
    check(skin + ': reset dialog uses that skin’s surface + corners, safe default focus, and readable danger action',
      info.focusIsCancel && info.confirmContrast >= 4.5 &&
      (skin === 'paper' ? info.bg === 'rgb(255, 255, 255)' && info.radius >= 14 : skin === 'handmade' ? info.bg === 'rgb(244, 236, 216)' && info.radius <= 6 : info.bg === 'rgb(29, 31, 36)' && info.radius <= 10),
      JSON.stringify({ bg: info.bg, radius: info.radius, focusIsCancel: info.focusIsCancel, confirmContrast: +info.confirmContrast.toFixed(2) }));
    await page.screenshot({ path: shot('51-reset-dialog-' + skin + '.png') });
    if (skin === 'studio') await page.keyboard.press('Escape');
    else await page.locator('#dlg-flow7-reset .f7-reset-cancel').click();
    await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-flow7-reset').open);
    await page.waitForTimeout(120);
    if (skin !== 'handmade') {
      const dismissed = await page.evaluate(() => {
        const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
        const active = sr.activeElement;
        return { open: sr.querySelector('#dlg-flow7-reset').open, openDialogs: sr.querySelectorAll('dialog[open]').length, activeAct: active && active.getAttribute('data-act'), done: sr.querySelectorAll('#pipeline-bar .pipe-step.f7-step-done').length, script: sr.querySelector('#f7-script-text').value };
      });
      check(skin + ': ' + (skin === 'studio' ? 'Escape' : '取消') + ' closes the reset dialog, restores focus to the reset trigger, and changes nothing',
        !dismissed.open && dismissed.openDialogs === 0 && dismissed.activeAct === 'f7-reset' && dismissed.done === progressBeforeResetDialog.done && dismissed.script === progressBeforeResetDialog.script,
        JSON.stringify({ open: dismissed.open, activeAct: dismissed.activeAct, done: dismissed.done }));
    }
  }

  await setSkinLive('paper');
  const nativeDialogsBeforeConfirmReset = dialogs.length;
  await page.locator('[data-act="f7-reset"]').click();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-flow7-reset').open);
  await page.locator('#dlg-flow7-reset .f7-reset-confirm').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelectorAll('#pipeline-bar .pipe-step.f7-step-todo').length === 7 && sr.querySelector('#f7-script-text') && sr.querySelector('#f7-script-text').value.length > 100; }, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  check('确认重置 closes the custom dialog and performs the reset without opening a native confirm', dialogs.length === nativeDialogsBeforeConfirmReset && await page.evaluate(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-flow7-reset').open), JSON.stringify(dialogs.slice(nativeDialogsBeforeConfirmReset)));
  const afterReset = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { todos: sr.querySelectorAll('#pipeline-bar .pipe-step.f7-step-todo').length, script: sr.querySelector('#f7-script-text').value, subs: Array.from(sr.querySelectorAll('#pipeline-bar .pipe-step:not(.f7-home-step)')).map((n) => ((n.querySelector('.pipe-sub') || {}).textContent || '').trim()), toast: sr.querySelector('#toast-wrap').textContent }; });
  check('重置当前项目进度 clears all 7 statuses back to red (no green left; shot 0/3, final 1 个成片)', afterReset.todos === 7 && afterReset.subs.every((p, i) => (i === 4 ? p.includes('0/3') : i === 6 ? p === '1 个成片' : p === '未定稿')), JSON.stringify(afterReset.subs));
  check('after reset, texts re-hydrate from plugin fixed files on disk (剧本.md / 角色提示词.md / 关键帧提示词.md), not legacy md', afterReset.script.includes('【手改剧本】') && afterReset.script.length > 300, 'len=' + afterReset.script.length);
  await nav('fs-char');
  const afterResetChar = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return { count: sr.querySelectorAll('.f7-char-card').length, prompt: (sr.querySelector('.f7-char-card textarea') || {}).value || '' }; });
  check('after reset 角色 prompts re-hydrate from 02.角色/角色提示词.md', afterResetChar.count === 4 && afterResetChar.prompt.includes('【手改角色】'));
  await nav('fs-shot');
  const afterResetShot = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const c1 = sr.querySelector('.f7-shot-card'); return { count: sr.querySelectorAll('.f7-shot-card').length, prompt: (sr.querySelector('.f7-shot-card textarea') || {}).value || '', jy: (c1.querySelector('[data-f7-jianying]') || {}).textContent || '' }; });
  check('after reset 分镜 prompts re-hydrate from 05.分镜/分镜提示词.md (3 shots, latest model version)', afterResetShot.count === 3 && afterResetShot.prompt.includes('MOCK-'));
  check('after reset 剪映切镜建议从 03.脚本/分镜脚本.md 重新加载并显示在提示词下方', afterResetShot.jy.includes('剪映「叠化」· 0.4秒 — MOCK时间过渡'), afterResetShot.jy);

  // final hygiene checks
  check('legacy combined md in fixture untouched by all writes (byte-identical)', fs.readFileSync(legacyMdFixturePath, 'utf8') === legacyMdOriginal);
  check('fixed plugin filenames only: no stray files written to 01.剧本 beyond legacy md + 剧本.md', fs.readdirSync(path.join(fixtureRoot, '01.剧本')).sort().join('|') === [legacyMdName, '剧本.md'].sort().join('|'), fs.readdirSync(path.join(fixtureRoot, '01.剧本')).join(','));
  check('real user folder untouched: user media & legacy md sizes/mtimes identical before vs after tests (plugin-managed fixed files excluded)', JSON.stringify(dirSnapshot(REAL_XMAS_DIR)) === realFolderBefore);
  check('no unexpected console errors, page errors or failed requests across the run', pageErrors.length === 0 && requestFailures.length === 0 && consoleErrors.slice(consoleErrorsBeforeErrorTest).every((t) => /Failed to load resource/.test(t)), JSON.stringify({ pageErrors: pageErrors.slice(0, 3), requestFailures: requestFailures.slice(0, 3), consoleErrors: consoleErrors.slice(consoleErrorsBeforeErrorTest, consoleErrorsBeforeErrorTest + 4) }));

  check('builtin demo projects are not offered as switchable options once real local projects exist', await page.evaluate(() => {
    const sel = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select');
    return !sel.querySelector('option[value="xmas"], option[value="su"]') && sel.options.length > 0;
  }));

  // =========================================================================
  console.log('\n[14c] 各模块单条提示词/文本重生成（同一上游依据、只替换本条）+ 全链定稿不自动覆盖已有内容');
  await setSkinLive('paper');
  // Ensure sound text exists from disk (声音方案.md saved in [8]); regenerate batch only if absent.
  await nav('fs-sound');
  await page.waitForTimeout(350);
  if (!(await page.evaluate(() => !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="soundBgm"]')))) {
    await page.locator('[data-act="f7-regen"][data-f7-stage="sound"]').first().click();
    await acceptIfWorkbenchConfirm(page);
    await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar') && !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="soundBgm"]'), null, { timeout: 12000 });
  }

  // 1. 剧本定稿 → 角色已有提示词：不自动覆盖角色（全链保护）
  await nav('fs-char');
  const charBeforeScriptConfirm = await page.evaluate(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-char-card textarea')).map((t) => t.value));
  await nav('fs-script');
  const scriptBasisText = await page.locator('#f7-script-text').inputValue();
  const charCallsBeforeScriptConfirm = mockCallsOf('char').length;
  await page.locator('[data-act="f7-confirm"][data-f7-stage="script"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="script"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 8000 });
  await page.waitForTimeout(200);
  const scriptSkipToast = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent);
  await nav('fs-char');
  const charAfterScriptConfirm = await page.evaluate(() => ({
    vals: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-char-card textarea')).map((t) => t.value),
    todo: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-statusbar[data-f7-stage="char"]').classList.contains('f7-state-todo')
  }));
  check('全链保护 剧本定稿: 角色已有 4 条提示词 → 剧本与角色都定稿，但不自动重生成覆盖角色提示词',
    mockCallsOf('char').length === charCallsBeforeScriptConfirm && charAfterScriptConfirm.vals.join('\n---\n') === charBeforeScriptConfirm.join('\n---\n') && charAfterScriptConfirm.todo && /角色/.test(scriptSkipToast) && /未自动覆盖/.test(scriptSkipToast),
    JSON.stringify({ newCharCalls: mockCallsOf('char').length - charCallsBeforeScriptConfirm }));

  // 2. 未定稿角色B 单独重新生成：只改 B，其他角色不动，依据包含当前剧本
  await page.locator('[data-f7-kind="char"][data-f7-key="B"]').click();
  const charBRevisionNotice = await revisionNotice();
  await confirmRevision();
  await page.waitForFunction(() => { const t = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-char-card[data-f7-char="B"] textarea'); return t && t.value.includes('单条角色重生成') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'); }, null, { timeout: 12000 });
  const charBOnly = await page.evaluate(() => ({
    vals: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-char-card textarea')).map((t) => t.value),
    todo: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-statusbar[data-f7-stage="char"]').classList.contains('f7-state-todo')
  }));
  const lastCharCall = mockCallsOf('char')[mockCallsOf('char').length - 1];
  const basisSnippet = scriptBasisText.trim().slice(0, 24);
  check('角色B 单条重生成：只替换角色B提示词，其他角色与全局风格不变，上游依据包含当前剧本（弹确认文案说明只替换本条）',
    charBOnly.vals[1].includes('单条角色重生成') && charBOnly.vals[0] === charAfterScriptConfirm.vals[0] && charBOnly.vals[2] === charAfterScriptConfirm.vals[2] && charBOnly.vals[3] === charAfterScriptConfirm.vals[3] && charBOnly.todo &&
    lastCharCall.singleKind === 'char' && lastCharCall.user.includes(basisSnippet) && /只替换这一条/.test(charBRevisionNotice),
    JSON.stringify({ singleKind: lastCharCall.singleKind, hasBasis: lastCharCall.user.includes(basisSnippet) }));

  // 3. 角色定稿后角色A 直接点「重新生成」→ 弹确认后自动解锁本模块，只改 A，磁盘同步更新
  await page.locator('[data-act="f7-confirm"][data-f7-stage="char"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const st = sr.querySelector('.f7-statusbar[data-f7-stage="char"]'); return st && st.classList.contains('f7-state-done') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 8000 });
  const charDoneState = await page.evaluate(() => ({
    readonly: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-char-card[data-f7-char="A"] textarea').readOnly,
    btnDisabled: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7-kind="char"][data-f7-key="A"]').disabled,
    vals: Array.from(document.querySelectorAll('[data-dsh-video-workbench]')[0].shadowRoot.querySelectorAll('.f7-char-card textarea')).map((t) => t.value)
  }));
  check('角色已定稿时：文本只读但角色A的「重新生成」按钮仍可直接点击（无需先手动解锁）', charDoneState.readonly === true && charDoneState.btnDisabled === false);
  let charARevisionNotice = '';
  const sbMdBeforeCharRegen = readFixture('03.脚本/分镜脚本.md');
  await page.locator('[data-f7-kind="char"][data-f7-key="A"]').click();
  charARevisionNotice = await revisionNotice();
  await confirmRevision();
  await page.waitForFunction(() => { const t = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-char-card[data-f7-char="A"] textarea'); return t && t.value.includes('单条角色重生成') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'); }, null, { timeout: 12000 });
  await page.waitForTimeout(300);
  const charAAfter = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return {
      vals: Array.from(sr.querySelectorAll('.f7-char-card textarea')).map((t) => t.value),
      todo: sr.querySelector('.f7-statusbar[data-f7-stage="char"]').classList.contains('f7-state-todo'),
      editable: !sr.querySelector('.f7-char-card[data-f7-char="A"] textarea').readOnly
    };
  });
  const charDiskParsed = flow7.parseStageContent('char', readFixture('02.角色/角色提示词.md'));
  check('角色A 定稿态直接重生成：确认文案说明恢复未定稿；确认后只改 A、其他角色与脚本模块全局风格不变，模块自动恢复未定稿并写入角色提示词.md',
    /已定稿/.test(charARevisionNotice) && /恢复为未定稿/.test(charARevisionNotice) && /角色A/.test(charARevisionNotice) &&
    charAAfter.vals[0] !== charDoneState.vals[0] && charAAfter.vals[1] === charDoneState.vals[1] && charAAfter.vals[2] === charDoneState.vals[2] && charAAfter.vals[3] === charDoneState.vals[3] &&
    readFixture('03.脚本/分镜脚本.md') === sbMdBeforeCharRegen && charAAfter.todo && charAAfter.editable &&
    charDiskParsed.items.length === 4 && charDiskParsed.items[0].prompt === charAAfter.vals[0] && charDiskParsed.items[1].prompt === charDoneState.vals[1],
    JSON.stringify({ diskCount: charDiskParsed.items.length, todo: charAAfter.todo }));
  await page.screenshot({ path: shot('45-item-regen-char.png') });

  // 全局风格单条重生成（在脚本模块，只改全局风格，不动角色文件与脚本行）
  await nav('fs-storyboard');
  const sbBeforeGlobalRegen = await page.evaluate(() => ({
    global: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="globalStyle"]').value,
    rows: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('[data-f7="sbCombined"]')).map((t) => t.value)
  }));
  const charMdBeforeGlobal = readFixture('02.角色/角色提示词.md');
  await page.locator('[data-f7-kind="charGlobal"]').click();
  await confirmRevision();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="globalStyle"]').value.includes('单条重生成全局风格') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'), null, { timeout: 12000 });
  const afterGlobalOnly = await page.evaluate(() => ({
    global: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="globalStyle"]').value,
    rows: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('[data-f7="sbCombined"]')).map((t) => t.value),
    diskGlobal: null
  }));
  const sbDiskAfterGlobal = flow7.parseStageContent('storyboard', readFixture('03.脚本/分镜脚本.md'));
  check('脚本页全局风格单条重生成：只更新全局风格并写入分镜脚本.md，不改动角色文件与各镜脚本行',
    afterGlobalOnly.global !== sbBeforeGlobalRegen.global && sbDiskAfterGlobal.globalStyle === afterGlobalOnly.global &&
    readFixture('02.角色/角色提示词.md') === charMdBeforeGlobal && afterGlobalOnly.rows.join('|') === sbBeforeGlobalRegen.rows.join('|'));

  // 4. 脚本单镜重生成 + 顶部整份重生成入口可见
  await nav('fs-storyboard');
  const sbRowsBeforeSingle = await page.evaluate(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)')).map((r) => ({ label: r.getAttribute('data-f7-label'), dur: r.querySelector('[data-f7="sbDur"]').value, combined: r.querySelector('[data-f7="sbCombined"]').value })));
  await page.locator('[data-f7-kind="storyboard"][data-f7-key="2"]').click();
  await confirmRevision();
  await page.waitForFunction(() => { const el = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-script-row[data-f7-label="2"] [data-f7="sbCombined"]'); return el && el.value.includes('单镜重生成') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'); }, null, { timeout: 12000 });
  await page.waitForTimeout(300);
  const sbAfterSingle = await page.evaluate(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)')).map((r) => ({ label: r.getAttribute('data-f7-label'), dur: r.querySelector('[data-f7="sbDur"]').value, combined: r.querySelector('[data-f7="sbCombined"]').value })));
  const sbDiskSingle = flow7.parseStageContent('storyboard', readFixture('03.脚本/分镜脚本.md')).storyboardShots;
  const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  check('脚本镜头2 单独重生成：只替换镜头2的综合提示词/秒数/音效，镜头1、3完全不动，并同步写入分镜脚本.md',
    sbRowsBeforeSingle.length >= 3 && sbAfterSingle.length >= 3 && sbAfterSingle[1].combined.includes('单镜重生成') && sbAfterSingle[1].combined.includes('镜头2') && sbAfterSingle[1].dur === '7' &&
    sbAfterSingle[0].combined === sbRowsBeforeSingle[0].combined && sbAfterSingle[2].combined === sbRowsBeforeSingle[2].combined &&
    sbDiskSingle.length === sbAfterSingle.length && flat(sbDiskSingle[1].combined) === flat(sbAfterSingle[1].combined) && flat(sbDiskSingle[0].combined) === flat(sbAfterSingle[0].combined) &&
    readFixture('03.脚本/分镜脚本.md').includes('【角色C】单条重生成转身抛礼盒') && readFixture('03.脚本/分镜脚本.md').includes('| 2 | 7 |'),
    JSON.stringify({ dur: sbAfterSingle[1].dur, diskRows: sbDiskSingle.length }));
  check('脚本页顶部提供「重新生成整份脚本」按钮且每行有独立「重新生成」按钮',
    await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const top = sr.querySelector('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]'); return !!top && /重新生成整份脚本/.test(top.textContent) && sr.querySelectorAll('[data-f7-kind="storyboard"][data-act="f7-regen-item"]').length === sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead)').length; }));
  await page.screenshot({ path: shot('46-item-regen-storyboard.png') });
  await page.locator('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(() => { const rows = Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('#content .f7-script-row:not(.f7-script-thead) [data-f7="sbCombined"]')); return rows.length > 0 && rows.every((t) => !t.value.includes('单镜重生成')) && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'); }, null, { timeout: 12000 });
  check('脚本顶部「重新生成整份脚本」手动确认后覆盖整份脚本（回到模型整批草稿）', await page.evaluate(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('[data-f7="sbCombined"]')).every((t) => t.value.includes('景别与运镜：MOCK-'))));

  // 5. 关键帧单条重生成
  await nav('fs-keyframe');
  const kfBeforeSingle = await page.evaluate(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('[data-f7="keyframePrompt"]')).map((t) => t.value));
  await page.locator('[data-f7-kind="keyframe"][data-f7-key="2"]').click();
  await confirmRevision();
  await page.waitForFunction(() => { const t = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7-key="2"][data-f7="keyframePrompt"]'); return t && t.value.includes('单条关键帧重生成') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'); }, null, { timeout: 12000 });
  await page.waitForTimeout(250);
  const kfAfterSingle = await page.evaluate(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('[data-f7="keyframePrompt"]')).map((t) => t.value));
  const kfDiskParsed = flow7.parseStageContent('keyframe', readFixture('04.关键帧/关键帧提示词.md')).items;
  check('关键帧镜头2 单条重生成：只改镜头2关键帧提示词，镜头1、3不变，落盘关键帧提示词.md同步更新',
    kfAfterSingle.length >= 3 && kfDiskParsed.length >= 3 && kfAfterSingle[1].includes('单条关键帧重生成') && kfAfterSingle[0] === kfBeforeSingle[0] && kfAfterSingle[2] === kfBeforeSingle[2] && kfDiskParsed[1].prompt === kfAfterSingle[1] && kfDiskParsed[0].prompt === kfBeforeSingle[0]);

  // 6. 分镜单镜重生成：已定稿镜头1直接重生成 → 只把镜头1恢复未定稿，镜头3的定稿状态与文本完全不动
  await nav('fs-shot');
  await page.locator('[data-act="f7-confirm-shot"][data-f7-label="1"]').click();
  await page.waitForFunction(() => { const c = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="1"]'); return c && c.getAttribute('data-f7-state') === 'done'; }, null, { timeout: 8000 });
  await page.locator('[data-act="f7-confirm-shot"][data-f7-label="3"]').click();
  await page.waitForFunction(() => { const c = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="3"]'); return c && c.getAttribute('data-f7-state') === 'done' && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'); }, null, { timeout: 8000 });
  const shotBeforeSingle = await page.evaluate(() => {
    const cards = Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-shot-card'));
    return { prompts: cards.map((c) => c.querySelector('textarea').value), states: cards.map((c) => c.getAttribute('data-f7-state')), btn1Disabled: cards[0].querySelector('[data-f7-kind="shot"][data-f7-key="1"]').disabled };
  });
  let shotRevisionNotice = '';
  await page.locator('[data-f7-kind="shot"][data-f7-key="1"]').click();
  shotRevisionNotice = await revisionNotice();
  await confirmRevision();
  await page.waitForFunction(() => { const c = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="1"]'); return c && c.getAttribute('data-f7-state') === 'todo' && c.querySelector('textarea').value.includes('单条分镜重生成') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'); }, null, { timeout: 12000 });
  await page.waitForTimeout(250);
  const shotAfterSingle = await page.evaluate(() => {
    const cards = Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-shot-card'));
    return { prompts: cards.map((c) => c.querySelector('textarea').value), states: cards.map((c) => c.getAttribute('data-f7-state')), pill: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#pipeline-bar [data-view="fs-shot"] .pipe-sub').textContent };
  });
  const shotDiskParsed = flow7.parseStageContent('shot', readFixture('05.分镜/分镜提示词.md')).items;
  check('分镜逐镜隔离：已定稿的镜头1可直接点重生成，确认后仅镜头1恢复未定稿并换新提示词，镜头3保持已定稿且内容不变、镜头2不变',
    shotBeforeSingle.states.length >= 3 && shotDiskParsed.length >= 3 && shotBeforeSingle.states.join(',') === 'done,todo,done' && shotBeforeSingle.btn1Disabled === false &&
    /仅本镜恢复为未定稿/.test(shotRevisionNotice) &&
    shotAfterSingle.states.join(',') === 'todo,todo,done' && shotAfterSingle.prompts[0].includes('单条分镜重生成') && shotAfterSingle.prompts[1] === shotBeforeSingle.prompts[1] && shotAfterSingle.prompts[2] === shotBeforeSingle.prompts[2] &&
    shotAfterSingle.pill.includes('1/3') && shotDiskParsed[0].prompt === shotAfterSingle.prompts[0] && shotDiskParsed[2].prompt === shotBeforeSingle.prompts[2],
    JSON.stringify({ states: shotAfterSingle.states, pill: shotAfterSingle.pill }));

  // 7. 声音 BGM 与单镜音效分别重生成
  await nav('fs-sound');
  const soundBeforeSingle = await page.evaluate(() => ({ bgm: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="soundBgm"]').value, cues: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-sound-row textarea')).map((t) => t.value) }));
  await page.locator('[data-f7-kind="soundBgm"]').click();
  await confirmRevision();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="soundBgm"]').value.includes('单条重生成整体BGM') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'), null, { timeout: 12000 });
  const bgmOnlyAfter = await page.evaluate(() => ({ bgm: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="soundBgm"]').value, cues: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-sound-row textarea')).map((t) => t.value) }));
  check('声音 BGM 单条重生成：只替换整体背景音乐建议，不改各镜音效建议', bgmOnlyAfter.bgm.includes('单条重生成整体BGM') && bgmOnlyAfter.cues.join('|') === soundBeforeSingle.cues.join('|'));
  const firstCueLabel = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-sound-row').getAttribute('data-f7-label'));
  await page.locator('[data-f7-kind="soundCue"][data-f7-key="' + firstCueLabel + '"]').click();
  await confirmRevision();
  await page.waitForFunction((lbl) => {
    const r = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-sound-row[data-f7-label="' + lbl + '"] textarea');
    return r && r.value.includes('单条重生成音效') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar');
  }, firstCueLabel, { timeout: 12000 });
  await page.waitForTimeout(250);
  const cueAfterSingle = await page.evaluate(() => ({ bgm: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-f7="soundBgm"]').value, cues: Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-sound-row textarea')).map((t) => t.value) }));
  check('声音单镜音效建议重生成：只替换目标镜头音效，新 BGM 与其他镜头音效均保持不变',
    cueAfterSingle.cues[0].includes('单条重生成音效') && cueAfterSingle.bgm === bgmOnlyAfter.bgm && cueAfterSingle.cues.slice(1).join('|') === bgmOnlyAfter.cues.slice(1).join('|') && readFixture('06.声音/声音方案.md').includes('单条重生成音效'));

  // 8. 单条重生成失败不破坏原文；模型偶发坏输出自动重试一次后成功
  await nav('fs-char');
  const cPromptBeforeFail = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-char-card[data-f7-char="C"] textarea').value);
  mock.failStages.add('char');
  await page.locator('[data-f7-kind="char"][data-f7-key="C"]').click();
  await confirmRevision();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return !!sr.querySelector('.f7-errorbar') && !sr.querySelector('.f7-busybar'); }, null, { timeout: 10000 });
  const charCFailState = await page.evaluate(() => ({ val: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-char-card[data-f7-char="C"] textarea').value, err: document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-errorbar').textContent }));
  check('单条重生成模型失败：显示错误条且原角色C提示词与其他角色内容完全不被破坏',
    charCFailState.val === cPromptBeforeFail && charCFailState.err.includes('角色C') && charCFailState.err.includes('mock 模型服务不可用'));
  mock.failStages.delete('char');
  await page.locator('[data-act="f7-dismiss-error"]').click();
  mock.badJsonCount = 1;
  const charCallsBeforeRetry = mockCallsOf('char').length;
  await page.locator('[data-f7-kind="char"][data-f7-key="C"]').click();
  await confirmRevision();
  await page.waitForFunction(() => { const t = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-char-card[data-f7-char="C"] textarea'); return t && t.value.includes('单条角色重生成') && !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-busybar'); }, null, { timeout: 12000 });
  const retryCalls = mockCallsOf('char').slice(charCallsBeforeRetry);
  check('单条重生成遇到一次坏输出自动重试：第 1 次坏 JSON 后第 2 次成功写入新提示词', retryCalls.length === 2 && retryCalls.every((c) => c.singleKind === 'char'));

  // =========================================================================
  // =========================================================================
  console.log('\n[14a] 内置高分技能规则包自动生效（无模型/模式选择条）+ 首/尾帧提示词 + 槽位参考图自动检测');
  for (const v of ['fs-storyboard', 'fs-keyframe', 'fs-shot']) {
    await nav(v);
    const clean = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      return {
        specBars: sr.querySelectorAll('.f7-specbar').length,
        prefSelects: sr.querySelectorAll('[data-f7-pref], .f7-model-select, .f7-mode-select').length,
        labels: Array.from(sr.querySelectorAll('label, span')).some((el) => el.textContent && el.textContent.trim() === '目标视频模型')
      };
    });
    check(v + ': 页面上不再有「目标视频模型 / 生成方式」选择器区域（选择器已彻底移除）', clean.specBars === 0 && clean.prefSelects === 0 && !clean.labels, JSON.stringify(clean));
  }

  await nav('fs-keyframe');
  const kfUiInit = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return {
      lastBoxes: sr.querySelectorAll('[data-f7="lastKeyframePrompt"]').length,
      firstBoxes: sr.querySelectorAll('[data-f7="keyframePrompt"]').length,
      tailRegenBtns: sr.querySelectorAll('[data-f7-kind="keyframeLast"]').length,
      firstRegenBtns: sr.querySelectorAll('[data-f7-kind="keyframe"]').length
    };
  });
  check('关键帧页保留成对的首/尾帧提示词编辑块与各自独立重生成按钮（无需选模式）',
    kfUiInit.lastBoxes === kfUiInit.firstBoxes && kfUiInit.firstBoxes >= 3 && kfUiInit.tailRegenBtns === kfUiInit.firstBoxes && kfUiInit.firstRegenBtns === kfUiInit.firstBoxes,
    JSON.stringify(kfUiInit));

  const kfBatchBeforeCalls = mockCallsOf('keyframe').length;
  await page.locator('.f7-view-head [data-act="f7-regen"][data-f7-stage="keyframe"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const tails = Array.from(sr.querySelectorAll('[data-f7="lastKeyframePrompt"]'));
    return tails.length >= 3 && tails.every((t) => t.value.trim().length > 4 && t.value.includes('尾帧')) && !sr.querySelector('.f7-busybar');
  }, null, { timeout: 15000 });
  const kfBatchLastCall = mockCallsOf('keyframe')[mockCallsOf('keyframe').length - 1];
  check('直接整批生成关键帧自动产出首帧+尾帧成对提示词，并注入 keyframe-image 规则包（system 无模式选择参数）',
    mockCallsOf('keyframe').length === kfBatchBeforeCalls + 1 && kfBatchLastCall.system.includes('内置专业技能规则') && kfBatchLastCall.system.includes('首尾成对') && !kfBatchLastCall.system.includes('[flow7-prefs:'),
    JSON.stringify({ delta: mockCallsOf('keyframe').length - kfBatchBeforeCalls, singleKinds: mockCallsOf('keyframe').slice(kfBatchBeforeCalls).map((c) => c.singleKind), hasRulePack: kfBatchLastCall.system.includes('内置专业技能规则'), hasPairWord: kfBatchLastCall.system.includes('首尾成对'), toast: await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent) }));

  // Single tail-prompt regen isolation
  const tailSnapBefore = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return {
      firsts: Array.from(sr.querySelectorAll('[data-f7="keyframePrompt"]')).map((t) => t.value),
      lasts: Array.from(sr.querySelectorAll('[data-f7="lastKeyframePrompt"]')).map((t) => t.value)
    };
  });
  await page.locator('[data-f7-kind="keyframeLast"][data-f7-key="2"]').click();
  await confirmRevision();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const t = sr.querySelector('[data-f7="lastKeyframePrompt"][data-f7-key="2"]');
    return t && t.value.includes('单条尾帧重生成') && !sr.querySelector('.f7-busybar');
  }, null, { timeout: 12000 });
  await page.waitForTimeout(250);
  const tailSnapAfter = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return {
      firsts: Array.from(sr.querySelectorAll('[data-f7="keyframePrompt"]')).map((t) => t.value),
      lasts: Array.from(sr.querySelectorAll('[data-f7="lastKeyframePrompt"]')).map((t) => t.value)
    };
  });
  const tailDiskText = readFixture('04.关键帧/关键帧提示词.md');
  const tailDiskItems = flow7.parseStageContent('keyframe', tailDiskText).items;
  check('尾帧提示词单条重生成只改镜头2尾帧（首帧与其他镜头完全不动），落盘可无损读回',
    tailSnapAfter.firsts.join('|') === tailSnapBefore.firsts.join('|') &&
    tailSnapAfter.lasts[0] === tailSnapBefore.lasts[0] && tailSnapAfter.lasts[2] === tailSnapBefore.lasts[2] &&
    tailSnapAfter.lasts[1] !== tailSnapBefore.lasts[1] && tailSnapAfter.lasts[1].includes('单条尾帧重生成') &&
    tailDiskItems.length === tailSnapAfter.lasts.length && tailDiskItems.every((it, i) => it.prompt === tailSnapAfter.firsts[i] && it.lastPrompt === tailSnapAfter.lasts[i]),
    JSON.stringify({ beforeLasts: tailSnapBefore.lasts, afterLasts: tailSnapAfter.lasts, firstsSame: tailSnapAfter.firsts.join('|') === tailSnapBefore.firsts.join('|'), diskCount: tailDiskItems.length, afterCount: tailSnapAfter.lasts.length }));

  // End-to-end auto reference detection: give shot 2 BOTH first and last image files on disk, shot 3 stays empty
  const kfDirReal = path.join(fixtureRoot, '04.关键帧');
  const sampleImg = path.join(fixtureRoot, '04.关键帧', '镜头1.png');
  const autoFirstFile = path.join(kfDirReal, '镜头2-首帧.png');
  const autoLastFile = path.join(kfDirReal, '镜头2-尾帧.png');
  fs.copyFileSync(sampleImg, autoFirstFile);
  fs.copyFileSync(sampleImg, autoLastFile);
  await nav('fs-keyframe');
  await page.locator('[data-act="f7-refresh-disk"]').first().click();
  await page.waitForTimeout(600);
  await nav('fs-shot');
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('[data-f7-kind="shot"]').length >= 3, null, { timeout: 6000 });

  await page.locator('[data-f7-kind="shot"][data-f7-key="2"]').click();
  await confirmRevision();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const t = sr.querySelector('[data-f7="shotPrompt"][data-f7-key="2"]');
    return t && t.value.includes('单条分镜重生成') && !sr.querySelector('.f7-busybar');
  }, null, { timeout: 12000 });
  const autoShot2Call = mockCallsOf('shot')[mockCallsOf('shot').length - 1];
  check('前端自动读取镜头2槽位已导入首帧+尾帧图片，Host 自动按首尾帧写法提示模型（无需手选生成方式）',
    autoShot2Call && autoShot2Call.user.includes('镜头 2：已导入首帧图与尾帧图') && autoShot2Call.user.includes('情况 B') && !autoShot2Call.user.includes('镜头 1：已导入'), autoShot2Call && autoShot2Call.user.slice(-300));

  await page.locator('[data-f7-kind="shot"][data-f7-key="3"]').click();
  await confirmRevision();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const t = sr.querySelector('[data-f7="shotPrompt"][data-f7-key="3"]');
    return t && t.value.includes('单条分镜重生成') && !sr.querySelector('.f7-busybar');
  }, null, { timeout: 12000 });
  const autoShot3Call = mockCallsOf('shot')[mockCallsOf('shot').length - 1];
  check('镜头3未导入参考图时自动按文生视频写法提示（不写 @图片 引用），不同镜头互不干扰',
    autoShot3Call && (autoShot3Call.user.includes('镜头 3：未导入任何参考图') || autoShot3Call.user.includes('镜头 3：未导入首帧图，但有')) && !autoShot3Call.user.includes('镜头 2：已导入首帧图与尾帧图'), autoShot3Call && autoShot3Call.user.slice(-300));
  try { fs.unlinkSync(autoFirstFile); fs.unlinkSync(autoLastFile); } catch (e) {}

  await page.waitForTimeout(4300);
  for (const skin of ['paper', 'handmade', 'studio']) {
    await setSkinLive(skin);
    await nav('fs-keyframe');
    await page.waitForTimeout(150);
    const lay = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const root = sr.querySelector('.vs-root');
      const card1 = sr.querySelector('.f7-kf-card[data-f7-label="1"]');
      const cr = card1.getBoundingClientRect();
      const ta = card1.querySelector('[data-f7="lastKeyframePrompt"]');
      const r = ta.getBoundingClientRect();
      return {
        skin: root.getAttribute('data-skin'),
        noSpecBar: !sr.querySelector('.f7-specbar') && !sr.querySelector('[data-f7-pref]'),
        cardOverflow: card1.scrollWidth - card1.clientWidth,
        tailOk: r.width > 150 && r.height > 40 && r.right <= cr.right + 1
      };
    });
    check(skin + ': 无选择器干扰的关键帧首/尾提示词块正常渲染且无溢出', lay.skin === skin && lay.noSpecBar && lay.cardOverflow <= 1 && lay.tailOk, JSON.stringify(lay));
    // Background 4s media polling may legitimately re-render cards; re-locate on detach.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await page.locator('.f7-kf-card[data-f7-label="1"]').screenshot({ path: shot('49b-prompt-packs-kfcard-' + skin + '.png'), timeout: 6000 });
        break;
      } catch (err) {
        if (attempt === 2) throw err;
        await page.waitForTimeout(250);
      }
    }
  }
  await setSkinLive('paper');

  // =========================================================================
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
    const removed = { pathChip: !!sr.querySelector('#btn-folder-path'), projectPath: !!sr.querySelector('#project-path'), layoutTag: !!sr.querySelector('#layout-tag') };
    const tip = sr.querySelector('#folder-pick-tip');
    const helpSvg = help && help.querySelector('svg.ic');
    const sepRect = sep ? sep.getBoundingClientRect() : null;
    const helpRect = help && pick ? help.getBoundingClientRect() : null;
    const pickRect = pick ? pick.getBoundingClientRect() : null;
    const groupRect = group ? group.getBoundingClientRect() : null;
    const dreamRect = dream ? dream.getBoundingClientRect() : null;
    return {
      pickExists: !!pick, helpExists: !!help, dlgExists: !!sr.querySelector('#dlg-folder'),
      pickAct: pick ? pick.getAttribute('data-act') : '', removed,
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
    segInfo.pickExists && segInfo.helpExists && !segInfo.dlgExists && segInfo.pickAct === 'folder-native-pick' && !segInfo.removed.pathChip && !segInfo.removed.projectPath && !segInfo.removed.layoutTag &&
    segInfo.pickLabel === '今晚，把快…' && segInfo.hasPlusIcon && segInfo.sepIsDiv && segInfo.sepWidth === 1 && segInfo.sepHeight >= 24 && segInfo.helpCircle &&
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
  check('hovering the circled-? shows a tooltip explaining folder levels, all 7 module folders plus 素材收件箱, anchored and inside viewport',
    tipInfo.dirs === 8 && tipInfo.text.includes('外层文件夹 A') && tipInfo.text.includes('具体项目文件夹') &&
    ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱'].every((d) => tipInfo.text.includes(d)) &&
    tipInfo.text.includes('只读') &&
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
  const pathBeforeCancel = await page.locator('#project-select').getAttribute('data-project-dir');
  await page.locator('#btn-folder-pick').click();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#btn-folder-pick');
    return b && !b.disabled && b.getAttribute('aria-busy') === 'false';
  }, null, { timeout: 5000 });
  await page.waitForTimeout(120);
  const cancelInfo = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const ts = sr.querySelectorAll('#toast-wrap .toast');
    return { path: sr.querySelector('#project-select').getAttribute('data-project-dir'), status: sr.querySelector('#folder-pick-status').textContent, dlg: !!sr.querySelector('#dlg-folder'), toast: ts.length ? ts[ts.length - 1].textContent : '' };
  });
  check('clicking 选择文件夹 calls the native system picker directly (no modal), and OS cancel leaves folder unchanged without error toast',
    nativePickMock.calls.length === callsBeforeCancel + 1 && cancelInfo.path === pathBeforeCancel && cancelInfo.status.includes('已取消') && !cancelInfo.dlg && !/未能|无法/.test(cancelInfo.toast), JSON.stringify({ calls: nativePickMock.calls.length - callsBeforeCancel, cancelInfo }));

  nativePickMock.mode = 'error';
  await page.locator('#btn-folder-pick').click();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const b = sr.querySelector('#btn-folder-pick');
    return b && !b.disabled && b.getAttribute('aria-busy') === 'false' && /系统文件夹选择框未能正常打开/.test(sr.querySelector('#toast-wrap').textContent);
  }, null, { timeout: 5000 });
  check('native picker failure is surfaced as a clean visible toast (no raw stderr / no paste-path hint) without any modal dialog', await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const t = sr.querySelector('#toast-wrap').textContent;
    return !sr.querySelector('#dlg-folder') && !t.includes('粘贴路径') && !t.includes('粘贴文件夹路径');
  }));

  const afterCleanup = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return { pathChip: !!sr.querySelector('#btn-folder-path'), projectPath: !!sr.querySelector('#project-path'), layoutTag: !!sr.querySelector('#layout-tag') };
  });
  check('顶部路径标签 / 项目路径文字 / 目录结构标签在真实页面中不存在（已彻底移除）', !afterCleanup.pathChip && !afterCleanup.projectPath && !afterCleanup.layoutTag, JSON.stringify(afterCleanup));

  // =========================================================================
  console.log('\n[15] 选择外层文件夹 A → 开始造梦 → 新建项目与 7 个模块目录 → 刷新保留');
  const dreamWorkspaceReal = fs.realpathSync(dreamWorkspace);
  nativePickMock.mode = 'select';
  nativePickMock.path = dreamWorkspaceReal;
  const callsBeforeSelect = nativePickMock.calls.length;
  await page.locator('#btn-folder-pick').click();
  await page.waitForFunction((dir) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const p = sr.querySelector('#project-select');
    const b = sr.querySelector('#btn-start-dream');
    const pickBtn = sr.querySelector('#btn-folder-pick');
    return !sr.querySelector('#dlg-folder') && p && p.getAttribute('data-project-dir') === dir && b && b.getAttribute('aria-disabled') === 'false' && pickBtn && !pickBtn.disabled && !!sr.querySelector('#content .f7-page');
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
  check('opening the dialog names the project and previews seven module folders plus 素材收件箱', dreamDialog.open && dreamDialog.root === dreamWorkspaceReal && dreamDialog.modules.join('|') === '01剧本|02角色|03脚本|04关键帧|05分镜|06声音|07成品|素材收件箱' && dreamDialog.submitLabel.includes('创建并开始造梦') && dreamDialog.labelled && dreamDialog.fits && dreamDialog.moduleColumns >= 2, JSON.stringify(dreamDialog));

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
    return !!(dlg && !dlg.open && sel && sel.selectedOptions[0] && sel.selectedOptions[0].textContent.trim() === args.name && sel.getAttribute('data-project-dir') === args.dir && sr.querySelector('.vs-root').getAttribute('data-view') === 'fs-script' && sr.querySelector('#f7-script-text'));
  }, { name: dreamName, dir: dreamProjectDir }, { timeout: 15000 });
  await page.waitForTimeout(500);
  const newProjectId = await page.locator('#project-select').inputValue();

  const firstChildren = fs.readdirSync(dreamProjectDir).sort();
  const firstModuleDirs = ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱'].slice().sort();
  const firstDirsClean = firstChildren.join('|') === firstModuleDirs.join('|') && firstChildren.every((n) => fs.statSync(path.join(dreamProjectDir, n)).isDirectory() && fs.readdirSync(path.join(dreamProjectDir, n)).length === 0);
  check('UI creation produces A/造梦测试 A with seven module folders plus 素材收件箱 and no stray files', fs.existsSync(dreamProjectDir) && firstDirsClean, JSON.stringify({ exists: fs.existsSync(dreamProjectDir), children: firstChildren, clean: firstDirsClean }));

  const createdUi = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const btn = sr.querySelector('#btn-start-dream');
    const ta = sr.querySelector('#f7-script-text');
    const steps = Array.from(sr.querySelectorAll('#pipeline-bar .pipe-step')).map((n) => ((n.querySelector('.pipe-sub') || {}).textContent || '').trim());
    return {
      view: sr.querySelector('.vs-root').getAttribute('data-view'),
      projectPath: sr.querySelector('#project-select').getAttribute('data-project-dir'),
      script: ta ? ta.value : null, readonly: ta ? ta.readOnly : null, placeholder: ta ? ta.placeholder : '',
      steps: steps.slice(1), layoutTag: !!sr.querySelector('#layout-tag'),
      btnDisabled: btn.disabled, btnAriaDisabled: btn.getAttribute('aria-disabled'), btnTitle: btn.title,
      toast: Array.from(sr.querySelectorAll('#toast-wrap .toast')).map((n) => n.textContent).join(' | '),
      selectText: sr.querySelector('#project-select').selectedOptions[0].textContent.trim()
    };
  });
  check('after creation the app enters the new project at 剧本 with a blank editable script and all seven modules ready', createdUi.view === 'fs-script' && createdUi.projectPath === dreamProjectDir && createdUi.selectText === dreamName && createdUi.script === '' && createdUi.readonly === false && createdUi.placeholder.length > 20 && createdUi.steps.join('|') === '未定稿|未定稿|未定稿|未定稿|未定稿|未定稿|待放入成片' && !createdUi.layoutTag, JSON.stringify(createdUi));
  check('the dream button stays enabled and its target is still outer folder A, not the new child project', createdUi.btnDisabled === false && createdUi.btnAriaDisabled === 'false' && createdUi.btnTitle.includes(dreamWorkspaceReal) && !createdUi.btnTitle.includes(dreamProjectDir), JSON.stringify({ title: createdUi.btnTitle }));
  check('creation feedback confirms the new project module folders and 素材收件箱', /已创建/.test(createdUi.toast) && /7 个模块文件夹/.test(createdUi.toast) && /素材收件箱/.test(createdUi.toast), createdUi.toast);

  const dropdownLayout1 = await page.evaluate(() => {
    const sel = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select');
    const suOpt = sel.querySelector('option[value="su"]');
    const xmasOpt = sel.querySelector('option[value="xmas"]');
    const pick = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#btn-folder-pick');
    return {
      optgroups: sel.querySelectorAll('optgroup').length,
      firstValue: sel.options[0] && sel.options[0].value,
      optionLabels: Array.prototype.map.call(sel.options, (o) => o.textContent.trim()),
      optionValues: Array.prototype.map.call(sel.options, (o) => o.value),
      firstTopLevel: sel.options[0] && sel.options[0].parentElement === sel,
      builtinOptionCount: sel.querySelectorAll('option[value="xmas"], option[value="su"]').length,
      builtinsInDom: !!(suOpt || xmasOpt),
      pickLabel: pick ? pick.textContent.trim() : '',
      pickTitle: pick ? pick.title : '',
      pickAria: pick ? pick.getAttribute('aria-label') : ''
    };
  });
  check('有真实本地项目后下拉只列本地项目：新项目在首位且为顶层选项（无 optgroup），保留最近本地项目但不含内置样例',
    dropdownLayout1.optgroups === 0 && dropdownLayout1.firstValue === newProjectId && dropdownLayout1.firstTopLevel && dropdownLayout1.builtinOptionCount === 0 && !dropdownLayout1.builtinsInDom && dropdownLayout1.optionLabels.length === 2 && dropdownLayout1.optionLabels[0] === dreamName && dropdownLayout1.optionLabels.includes('今晚，把快乐拆开！'),
    JSON.stringify(dropdownLayout1));
  check('dropdown omits the current outer folder itself and the right folder button shows its name truncated to 5 chars + ellipsis with full hover title',
    dropdownLayout1.optionLabels.indexOf('外层工作区 A') === -1 && !dropdownLayout1.optionValues.includes('local-' + 'outer') && dropdownLayout1.pickLabel === '外层工作区…' && dropdownLayout1.pickTitle.includes('当前已选择文件夹：外层工作区 A') && dropdownLayout1.pickTitle.includes(dreamWorkspaceReal) && dropdownLayout1.pickAria.includes('外层工作区 A'), JSON.stringify(dropdownLayout1));

  const shortWorkspaceDir = path.join(fixtureParent, '短目录');
  fs.mkdirSync(shortWorkspaceDir, { recursive: true });
  nativePickMock.path = fs.realpathSync(shortWorkspaceDir);
  await page.locator('#btn-folder-pick').click();
  await page.waitForFunction((dir) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return sr.querySelector('#project-select').getAttribute('data-project-dir') === dir && sr.querySelector('#btn-folder-pick').textContent.trim() === '短目录';
  }, shortWorkspaceDir, { timeout: 8000 });
  check('folder name of 5 chars or fewer is shown in full without ellipsis on the right button', await page.evaluate((fullDir) => {
    const b = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#btn-folder-pick');
    return b.textContent.trim() === '短目录' && b.title.includes(fullDir);
  }, fs.realpathSync(shortWorkspaceDir)));
  // Switch back to the first created project before continuing sibling creation checks.
  await page.locator('#project-select').selectOption(newProjectId);
  await page.waitForFunction((dir) => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').getAttribute('data-project-dir') === dir, dreamProjectDir, { timeout: 8000 });

  const newState = await waitForState((s) => s.projectId === newProjectId && s.projects[newProjectId] && s.projects[newProjectId].dreamRoot === dreamWorkspaceReal && Array.isArray(s.projects[newProjectId].shots) && s.projects[newProjectId].shots.length === 0 && s.flow7ByProject && s.flow7ByProject[newProjectId] && s.flow7ByProject[newProjectId].rootDir === dreamProjectDir && s.flow7ByProject[newProjectId].done && s.flow7ByProject[newProjectId].storyboard === undefined, 8000);
  check('persisted state keeps the new empty project, its outer workspace A and flow7 workflow metadata (no body text)', newState.projects[newProjectId].createdByDream === true && newState.projects[newProjectId].flow7Structured === true && newState.projects[newProjectId].dir === dreamProjectDir, JSON.stringify({ id: newProjectId, dreamRoot: newState.projects[newProjectId].dreamRoot, shots: newState.projects[newProjectId].shots.length }));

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
  await nav('fs-script');
  await waitForState((s) => s.view === 'fs-script', 8000);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.f7-page', { timeout: 20000 });
  await page.waitForFunction((args) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const sel = sr.querySelector('#project-select');
    const ta = sr.querySelector('#f7-script-text');
    const b = sr.querySelector('#btn-start-dream');
    return !!(sel && sel.value === args.id && ta && ta.value === '' && b && b.getAttribute('aria-disabled') === 'false' && b.title.includes(args.root) && sr.querySelector('#project-select').getAttribute('data-project-dir') === args.dir);
  }, { id: newProjectId, root: dreamWorkspaceReal, dir: dreamProjectDir }, { timeout: 12000 });
  await page.waitForTimeout(400);
  const afterDreamReload = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const ta = sr.querySelector('#f7-script-text');
    const b = sr.querySelector('#btn-start-dream');
    return { view: sr.querySelector('.vs-root').getAttribute('data-view'), value: ta.value, readonly: ta.readOnly, title: b.title, disabled: b.disabled, ariaDisabled: b.getAttribute('aria-disabled'), steps: Array.from(sr.querySelectorAll('#pipeline-bar .pipe-step:not(.f7-home-step)')).map((n) => ((n.querySelector('.pipe-sub') || {}).textContent || '').trim()) };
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
    return !!(sel && sel.selectedOptions[0].textContent.trim() === args.name && sr.querySelector('#project-select').getAttribute('data-project-dir') === args.dir && !sr.querySelector('#dlg-dream').open);
  }, { name: secondName, dir: secondProjectDir }, { timeout: 15000 });
  await page.waitForTimeout(500);
  const secondProjectId = await page.locator('#project-select').inputValue();
  const secondChildren = fs.existsSync(secondProjectDir) ? fs.readdirSync(secondProjectDir).sort() : [];
  const siblingsOk = secondChildren.join('|') === firstModuleDirs.join('|') && fs.existsSync(path.join(dreamWorkspace, dreamName)) && fs.readdirSync(dreamProjectDir).sort().join('|') === firstModuleDirs.join('|') && !fs.existsSync(path.join(dreamProjectDir, secondName));
  check('clicking 「开始造梦」 again from the first new project creates a sibling under A, never a nested project', secondProjectId !== newProjectId && siblingsOk, JSON.stringify({ first: fs.readdirSync(dreamProjectDir).sort(), workspace: fs.readdirSync(dreamWorkspace).sort() }));
  const siblingState = await waitForState((s) => s.projectId === secondProjectId && s.projects[secondProjectId] && s.projects[secondProjectId].dreamRoot === dreamWorkspaceReal && s.projects[newProjectId] && s.projects[newProjectId].dreamRoot === dreamWorkspaceReal, 8000);
  check('both sibling projects persist with the same outer workspace A', siblingState.projects[newProjectId].dir === dreamProjectDir && siblingState.projects[secondProjectId].dir === secondProjectDir, JSON.stringify({ first: siblingState.projects[newProjectId].dir, second: siblingState.projects[secondProjectId].dir }));
  const dropdownSiblings = await page.evaluate((ids) => {
    const sel = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select');
    const values = Array.prototype.map.call(sel.options, (o) => o.value);
    const firstIdx = values.indexOf(ids.first);
    const secondIdx = values.indexOf(ids.second);
    return {
      optgroups: sel.querySelectorAll('optgroup').length,
      topValue: values[0],
      firstIdx,
      secondIdx,
      bothTopLevel: firstIdx >= 0 && secondIdx >= 0 && sel.options[firstIdx].parentElement === sel && sel.options[secondIdx].parentElement === sel
    };
  }, { first: newProjectId, second: secondProjectId });
  check('both sibling local projects appear as top-level options at the top of the dropdown (current sibling first, no optgroup)',
    dropdownSiblings.optgroups === 0 && dropdownSiblings.topValue === secondProjectId && dropdownSiblings.secondIdx === 0 && dropdownSiblings.firstIdx > 0 && dropdownSiblings.bothTopLevel, JSON.stringify(dropdownSiblings));

  // Switching between real sibling projects must update the name + folder path together and
  // remember the choice (the dropdown never offers the built-in samples while local projects exist).
  await page.locator('#project-select').selectOption(newProjectId);
  await page.waitForFunction((dir) => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').getAttribute('data-project-dir') === dir, dreamProjectDir, { timeout: 8000 });
  await page.waitForTimeout(350);
  const switchedToFirst = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const sel = sr.querySelector('#project-select');
    const b = sr.querySelector('#btn-start-dream');
    return { value: sel.value, label: sel.selectedOptions[0].textContent.trim(), path: sr.querySelector('#project-select').getAttribute('data-project-dir'), labels: Array.from(sel.options).map((o) => o.textContent.trim()), ariaDisabled: b.getAttribute('aria-disabled'), disabled: b.disabled, title: b.title };
  });
  const firstChoicePersisted = await waitForState((s) => s.projectId === newProjectId && s.lastLocalProjectId === newProjectId, 8000).then(() => true, () => false);
  check('切回另一个本地项目后：下拉选中项、路径标签与文件夹按钮指向同一个真实项目文件夹，且选择已持久化（lastLocalProjectId）',
    switchedToFirst.value === newProjectId && switchedToFirst.label === dreamName && switchedToFirst.path === dreamProjectDir && switchedToFirst.labels.length === 4 && switchedToFirst.labels.includes(dreamName) && switchedToFirst.labels.includes(secondName) && switchedToFirst.labels.includes('短目录') && switchedToFirst.labels.includes('今晚，把快乐拆开！') && !switchedToFirst.labels.includes('算力之巅（第 1 集）') && switchedToFirst.ariaDisabled === 'false' && switchedToFirst.disabled === false && switchedToFirst.title.includes(dreamWorkspaceReal) && firstChoicePersisted,
    JSON.stringify({ switchedToFirst, firstChoicePersisted }));
  await page.locator('#project-select').selectOption(secondProjectId);
  await page.waitForFunction((dir) => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').getAttribute('data-project-dir') === dir, secondProjectDir, { timeout: 8000 });
  await page.waitForTimeout(350);

  // [15c] Turn the rich sample snapshot into a real local project backed by the fixture folder.
  // (In production a built-in snapshot is never listed once local projects exist; this is how the
  //  media-import section keeps exercising the real flow7/media routes against fixtureRoot.)
  await sleep(700);
  {
    const beforeLocalXmas = await getState();
    const localXmas = JSON.parse(JSON.stringify(beforeLocalXmas));
    localXmas.projects[currentProjectId].external = true;
    localXmas.projects[currentProjectId].dir = REAL_XMAS_DIR;
    localXmas.projects[currentProjectId].dreamRoot = REAL_XMAS_DIR;
    localXmas.projectId = currentProjectId;
    localXmas.lastLocalProjectId = currentProjectId;
    const convertRes = await fetch(base + '/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(localXmas) });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.f7-page', { timeout: 20000 });
    await page.waitForFunction((dir) => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      return !!(sel && sel.value && sel.selectedOptions[0] && sel.selectedOptions[0].getAttribute('data-local') === '1' && sr.querySelector('#project-select').getAttribute('data-project-dir') === dir);
    }, REAL_XMAS_DIR, { timeout: 15000 });
    await page.waitForTimeout(400);
    const localXmasUi = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      return {
        value: sel.value, label: sel.selectedOptions[0].textContent.trim(), path: sr.querySelector('#project-select').getAttribute('data-project-dir'),
        options: Array.from(sel.options).map((o) => ({ value: o.value, label: o.textContent.trim(), local: o.getAttribute('data-local') })),
        hasBuiltinSu: !!sel.querySelector('option[value="su"]'), external: sr.querySelector('.vs-root').getAttribute('data-external')
      };
    });
    check('本地项目存在时下拉只列真实本地项目：打开「今晚，把快乐拆开！」本地文件夹后选中项/路径都指向该真实目录，内置 su 不在 DOM 里',
      convertRes.ok && localXmasUi.value === currentProjectId && localXmasUi.label === '今晚，把快乐拆开！' && localXmasUi.path === REAL_XMAS_DIR && localXmasUi.options.length === 4 && localXmasUi.options[0].value === currentProjectId && localXmasUi.options.every((o) => o.local === '1') && !localXmasUi.hasBuiltinSu && localXmasUi.external === '1',
      JSON.stringify(localXmasUi));
  }
  console.log('\n[16] 第一期媒体免手动归档：槽位/粘贴/拖拽/版本/收件箱/自动刷新');
  {
    const startPageErr = pageErrors.length, startConsoleErr = consoleErrors.length, startReqFail = requestFailures.length;
    const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
    const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
    const solidPng = (w, h, rgb) => {
      const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
      const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; }
      const raw = Buffer.concat(Array.from({ length: h }, () => row));
      return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    };
    const extMediaDir = path.join(fixtureParent, 'phase1-external-files');
    fs.mkdirSync(extMediaDir, { recursive: true });
    const srcPng1 = path.join(extMediaDir, 'jimeng-图A.png');
    fs.writeFileSync(srcPng1, solidPng(120, 68, [210, 70, 40]));
    const srcPngStat = fs.statSync(srcPng1);
    const manifestPath = path.join(fixtureRoot, '.video-workbench-media.json');
    const readDiskManifest = () => { try { return JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { return { items: [], selected: {} }; } };
    const listKfNames = () => fs.readdirSync(path.join(fixtureRoot, '04.关键帧')).filter((n) => !n.endsWith('.md')).sort();
    const listShotNames = () => fs.readdirSync(path.join(fixtureRoot, '05.分镜')).filter((n) => !n.endsWith('.md')).sort();
    const dropFilesInPage = async (selector, specs) => page.evaluate(async ({ selector, specs }) => {
      const dt = new DataTransfer();
      for (const s of specs) {
        let blob;
        if (s.fromUrl) blob = await (await fetch(s.fromUrl)).blob();
        else {
          const cv = document.createElement('canvas'); cv.width = s.w || 96; cv.height = s.h || 54;
          const ctx = cv.getContext('2d'); ctx.fillStyle = s.color || '#3366aa'; ctx.fillRect(0, 0, cv.width, cv.height);
          blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
        }
        dt.items.add(new File([blob], s.name, { type: blob.type || (s.name.endsWith('.mp4') ? 'video/mp4' : 'image/png') }));
      }
      const root = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const el = selector === ':content' ? root.querySelector('#content') : root.querySelector(selector);
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
    }, { selector, specs });

    await setSkinLive('paper');
    await page.locator('#project-select').selectOption(currentProjectId);
    await page.waitForFunction((dir) => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').getAttribute('data-project-dir') === dir, REAL_XMAS_DIR, { timeout: 8000 });
    await page.locator('#pipeline-bar [data-view="fs-keyframe"]').click();
    await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-kf-card').length === 3);
    const slotCounts = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      return { first: sr.querySelectorAll('.f7-kf-slot[data-f7-slot="first"]').length, last: sr.querySelectorAll('.f7-kf-slot[data-f7-slot="last"]').length, inboxTop: !!sr.querySelector('#project-pills .f7-inbox-top-btn') };
    });
    check('关键帧每张卡渲染首帧/尾帧两个明确槽位，顶部有全局素材收件箱入口', slotCounts.first === 3 && slotCounts.last === 3 && slotCounts.inboxTop, JSON.stringify(slotCounts));

    const fcPromise = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
    await page.locator('.f7-kf-card[data-f7-label="2"] .f7-kf-slot[data-f7-slot="first"] [data-act="f7-pick-media"]').click();
    const fc = await fcPromise;
    if (fc) await fc.setFiles(srcPng1); else await page.locator('input.f7-hidden-file-input').setInputFiles(srcPng1);
    await page.waitForFunction(() => {
      const im = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-kf-card[data-f7-label="2"] .f7-kf-slot[data-f7-slot="first"] img.f7-thumb');
      return im && decodeURIComponent(im.src).indexOf('04.关键帧/镜头2-首帧') >= 0;
    }, null, { timeout: 10000 });
    const firstSlotSrcA = await page.evaluate(() => decodeURIComponent(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-kf-card[data-f7-label="2"] .f7-kf-slot[data-f7-slot="first"] img.f7-thumb').src));
    const manAfterFirst = readDiskManifest();
    const undoBtnCount = await page.locator('.f7-undo-toast .f7-toast-undo-btn').count();
    check('点槽位「导入」选本地图片后自动复制进 04.关键帧、绑定到镜头2首帧、源文件大小与 mtime 不变、出现撤销按钮',
      manAfterFirst.items.some((i) => i.targetType === 'keyframe' && i.targetKey === '2' && i.slot === 'first' && i.rel.startsWith('04.关键帧/')) &&
      fs.statSync(srcPng1).size === srcPngStat.size && fs.statSync(srcPng1).mtimeMs === srcPngStat.mtimeMs && undoBtnCount >= 1,
      JSON.stringify({ items: manAfterFirst.items.length, src: firstSlotSrcA.slice(-40), undoBtnCount }));

    await dropFilesInPage('.f7-kf-card[data-f7-label="2"]', [{ name: 'new-idea-candidate.png', color: '#2244cc', w: 100, h: 56 }]);
    await page.waitForFunction(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      return sr.querySelectorAll('.f7-kf-card[data-f7-label="2"] .f7-ref-grid .f7-ref-item').length >= 1;
    }, null, { timeout: 10000 });
    const afterGenericDrop = await page.evaluate(() => decodeURIComponent(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-kf-card[data-f7-label="2"] .f7-kf-slot[data-f7-slot="first"] img.f7-thumb').src));
    check('拖到已有首帧的镜头卡空白处时图片进参考候选，不静默替换现有首帧', afterGenericDrop === firstSlotSrcA, JSON.stringify({ before: firstSlotSrcA.slice(-35), after: afterGenericDrop.slice(-35) }));
    await page.locator('.f7-kf-card[data-f7-label="2"] .f7-ref-acts [data-slot="first"]').first().click();
    await page.waitForFunction((prevSrc) => {
      const im = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-kf-card[data-f7-label="2"] .f7-kf-slot[data-f7-slot="first"] img.f7-thumb');
      return im && decodeURIComponent(im.src) !== prevSrc;
    }, afterGenericDrop, { timeout: 8000 });
    const afterPromote = readDiskManifest();
    const promotedId = afterPromote.selected['keyframe:2:first'];
    check('参考候选点「设首帧」后移动槽位绑定并成为当前首帧', afterPromote.items.some((i) => i.id === promotedId && i.slot === 'first' && i.targetKey === '2'), JSON.stringify({ promotedId }));

    const kfBeforeUndoDrop = listKfNames();
    await dropFilesInPage('.f7-kf-card[data-f7-label="1"] .f7-kf-slot[data-f7-slot="first"]', [{ name: 'drop-exact.png', color: '#7a3ec8', w: 128, h: 72 }]);
    await page.waitForFunction(() => {
      const im = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-kf-card[data-f7-label="1"] .f7-kf-slot[data-f7-slot="first"] img.f7-thumb');
      return im && decodeURIComponent(im.src).indexOf('04.关键帧/镜头1-首帧') >= 0;
    }, null, { timeout: 10000 });
    const kfDuringUndoDrop = listKfNames();
    const newFileAdded = kfDuringUndoDrop.filter((n) => kfBeforeUndoDrop.indexOf(n) === -1);
    await page.locator('.f7-undo-toast .f7-toast-undo-btn').first().click();
    let undoneGone = false;
    for (let i = 0; i < 40; i++) {
      const nowFiles = listKfNames();
      if (newFileAdded.length === 1 && nowFiles.indexOf(newFileAdded[0]) === -1) { undoneGone = true; break; }
      await sleep(150);
    }
    check('槽位拖拽导入后立即点「撤销」会删除本次新复制的文件，目录恢复原状', undoneGone && newFileAdded.length === 1, JSON.stringify({ added: newFileAdded, files: listKfNames() }));

    await page.locator('.f7-kf-card[data-f7-label="3"] .f7-kf-slot[data-f7-slot="first"]').click({ position: { x: 8, y: 8 } });
    await page.evaluate(() => {
      const cv = document.createElement('canvas'); cv.width = 110; cv.height = 62;
      const c = cv.getContext('2d'); c.fillStyle = '#18a06b'; c.fillRect(0, 0, 110, 62);
      cv.toBlob((blob) => {
        const dt = new DataTransfer();
        dt.items.add(new File([blob], 'pasted-shot.png', { type: 'image/png' }));
        document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true }));
      }, 'image/png');
    });
    await page.waitForFunction(() => {
      const im = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-kf-card[data-f7-label="3"] .f7-kf-slot[data-f7-slot="first"] img.f7-thumb');
      return im && decodeURIComponent(im.src).indexOf('04.关键帧/镜头3-首帧') >= 0;
    }, null, { timeout: 10000 });
    const textPastePrevented = await page.evaluate(() => {
      const dt = new DataTransfer(); dt.setData('text/plain', '普通提示词文本');
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
      return !document.dispatchEvent(ev);
    });
    check('点选首帧槽位后 Ctrl+V 剪贴板图片自动导入首帧；纯文本 paste 事件不被拦截', !textPastePrevented && readDiskManifest().items.some((i) => i.targetType === 'keyframe' && i.targetKey === '3' && i.slot === 'first'), 'textPastePrevented=' + textPastePrevented);
    check('界面不再渲染「粘贴」按钮', (await page.locator('[data-act="f7-paste-media"], .f7-paste-btn').count()) === 0);

    await page.locator('.f7-kf-card[data-f7-label="3"] .f7-kf-slot[data-f7-slot="last"]').click({ position: { x: 12, y: 12 } });
    await page.evaluate(() => {
      const cv = document.createElement('canvas'); cv.width = 110; cv.height = 62;
      const c = cv.getContext('2d'); c.fillStyle = '#2b6cb0'; c.fillRect(0, 0, 110, 62);
      cv.toBlob((blob) => {
        const dt = new DataTransfer();
        dt.items.add(new File([blob], 'clicked-slot-paste.png', { type: 'image/png' }));
        document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true }));
      }, 'image/png');
    });
    let clickedSlotLastBound = false;
    for (let i = 0; i < 50; i++) {
      if (readDiskManifest().items.some((it) => it.targetType === 'keyframe' && it.targetKey === '3' && it.slot === 'last')) { clickedSlotLastBound = true; break; }
      await sleep(150);
    }
    check('不点粘贴按钮、直接点击尾帧槽位内部后 Ctrl+V 图片进入该尾帧槽位', clickedSlotLastBound, JSON.stringify(readDiskManifest().items.filter((it) => it.targetKey === '3')));
    await page.screenshot({ path: shot('48-phase1-keyframe-slots.png') });

    await page.locator('#pipeline-bar [data-view="fs-shot"]').click();
    await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-shot-card').length === 3);
    const st2 = await page.locator('.f7-shot-card[data-f7-label="2"]').getAttribute('data-f7-state');
    if (st2 !== 'done') {
      await page.locator('.f7-shot-card[data-f7-label="2"] [data-act="f7-confirm-shot"]').click();
      await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="2"]').getAttribute('data-f7-state') === 'done');
    }
    const beforeVidDropUrl = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="2"] .f7-shot-media').getAttribute('data-f7-url'));
    await dropFilesInPage('.f7-shot-card[data-f7-label="2"]', [{ name: 'jimeng-new-v.mp4', fromUrl: '/video-workbench/assets/su-preview-2.mp4' }]);
    await page.waitForFunction(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      return sr.querySelectorAll('.f7-shot-card[data-f7-label="2"] .f7-ver-chip').length >= 2 && !!sr.querySelector('.f7-shot-card[data-f7-label="2"] .f7-new-ver-note');
    }, null, { timeout: 12000 });
    const duringCandUrl = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="2"] .f7-shot-media').getAttribute('data-f7-url'));
    check('镜头2已有视频时拖入新视频：作为候选保留、不顶掉当前选用，已定稿镜头提示有新版本待审', duringCandUrl === beforeVidDropUrl, JSON.stringify({ beforeVidDropUrl: beforeVidDropUrl && beforeVidDropUrl.slice(-25), duringCandUrl: duringCandUrl && duringCandUrl.slice(-25) }));
    await page.locator('.f7-shot-card[data-f7-label="2"] .f7-ver-chip:not(.active)').first().click();
    await page.waitForFunction((oldUrl) => {
      const m = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="2"] .f7-shot-media');
      return m && m.getAttribute('data-f7-url') !== oldUrl;
    }, beforeVidDropUrl, { timeout: 8000 });
    const selectedAfterClick = readDiskManifest().selected['shot:2:video'];
    const noticeStillThere = await page.evaluate(() => !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-shot-card[data-f7-label="2"] .f7-new-ver-note'));
    check('点击版本胶囊可手动切换当前选用视频，并持久化到绑定清单（镜头定稿状态不被静默清空）',
      !!selectedAfterClick && !noticeStillThere, 'selected=' + selectedAfterClick);

    const diskInboxDir = path.join(fixtureRoot, '素材收件箱');
    const listDiskInboxNames = () => fs.existsSync(diskInboxDir) ? fs.readdirSync(diskInboxDir).filter((n) => !n.startsWith('.')).sort() : [];
    const listCharImgs = () => fs.readdirSync(path.join(fixtureRoot, '02.角色')).filter((n) => /\.(png|jpe?g|webp|gif)$/i.test(n)).sort();
    const kfBeforeInbox = listKfNames(), shotBeforeInbox = listShotNames(), charBeforeInbox = listCharImgs();
    await dropFilesInPage(':content', [
      { name: '镜头1-尾帧.png', color: '#c43b2b', w: 112, h: 63 },
      { name: '角色B-补充定妆.png', color: '#2d7bc4', w: 90, h: 120 },
      { name: 'jimeng-20261223-a91f.mp4', fromUrl: '/video-workbench/assets/su-preview-4.mp4' }
    ]);
    await page.waitForFunction(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      return sr.querySelectorAll('.f7-inbox-item').length === 3 && sr.querySelectorAll('.f7-inbox-item progress').length === 0 &&
        Array.from(sr.querySelectorAll('.f7-inbox-item')).every((el) => el.textContent.includes('已存于 素材收件箱/'));
    }, null, { timeout: 15000 });
    await page.waitForFunction(() => {
      const items = Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-inbox-item'));
      const v = items.find((el) => el.textContent.includes('jimeng-20261223'));
      return v && /×/.test(v.querySelector('.f7-inbox-meta').textContent);
    }, null, { timeout: 8000 });
    await sleep(350);
    const inboxInfo = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const drawer = sr.querySelector('.f7-inbox-drawer');
      const items = Array.from(sr.querySelectorAll('.f7-inbox-item')).map((el) => ({ text: el.textContent, val: el.querySelector('select').value, name: el.querySelector('.f7-inbox-name').textContent }));
      return {
        modal: drawer.getAttribute('aria-modal'), role: drawer.getAttribute('role'),
        imgSrc: (sr.querySelector('.f7-inbox-item img') || {}).src || '',
        tabs: Array.from(sr.querySelectorAll('.f7-inbox-tab')).map((b) => b.textContent.trim()),
        items
      };
    });
    const itTail = inboxInfo.items.find((i) => i.name === '镜头1-尾帧.png') || { val: '', text: '' };
    const itCharB = inboxInfo.items.find((i) => i.name.indexOf('角色B-补充定妆') >= 0) || { val: '', text: '' };
    const itJimeng = inboxInfo.items.find((i) => i.name.indexOf('jimeng-20261223') >= 0) || { val: '', text: '' };
    const stagedOnDiskNames = listDiskInboxNames();
    check('未匹配/未确认素材先写入项目「素材收件箱」文件夹（磁盘上确有文件、缩略图从该目录读取），确认前 02/04/05 模块目录文件名完全不变',
      stagedOnDiskNames.length === 3 && stagedOnDiskNames.includes('镜头1-尾帧.png') && stagedOnDiskNames.includes('角色B-补充定妆.png') &&
      decodeURIComponent(inboxInfo.imgSrc).indexOf('素材收件箱/') >= 0 &&
      JSON.stringify(listKfNames()) === JSON.stringify(kfBeforeInbox) && JSON.stringify(listShotNames()) === JSON.stringify(shotBeforeInbox) &&
      JSON.stringify(listCharImgs()) === JSON.stringify(charBeforeInbox), JSON.stringify({ stagedOnDiskNames, imgSrc: inboxInfo.imgSrc }));
    check('收件箱预匹配：镜头1尾帧 → keyframe|1|last，角色B → char|B|main；jimeng 乱名视频保持待选归属不瞎猜，并识别 9:16 与全局 16:9 画幅冲突',
      inboxInfo.role === 'dialog' && inboxInfo.modal === 'false' &&
      itTail.val === 'keyframe|1|last' && itCharB.val === 'char|B|main' && itJimeng.val === '' &&
      inboxInfo.tabs.join('|').includes('已匹配 2') && inboxInfo.tabs.join('|').includes('待选归属 1') &&
      itJimeng.text.includes('画幅 9:16 与全局设定 16:9'), JSON.stringify({ tabs: inboxInfo.tabs, vals: [itTail.val, itCharB.val, itJimeng.val], warn: itJimeng.text.slice(-120) }));
    await page.screenshot({ path: shot('49-phase1-inbox-paper.png') });
    const drawerFit = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const foot = sr.querySelector('.f7-inbox-foot').getBoundingClientRect();
      const toast = sr.querySelector('#toast-wrap').getBoundingClientRect();
      const dr = sr.querySelector('.f7-inbox-drawer').getBoundingClientRect();
      const br = sr.querySelector('.app-body').getBoundingClientRect();
      return {
        footBottom: foot.bottom, vh: window.innerHeight, footVisible: foot.height > 0 && foot.bottom <= window.innerHeight + 1,
        toastRight: toast.right, drawerLeft: dr.left, drawerTop: dr.top, drawerBottom: dr.bottom, bodyTop: br.top, bodyBottom: br.bottom,
        closeBtns: sr.querySelectorAll('.f7-inbox-close').length
      };
    });
    check('收件箱底部确认按钮完整落在视口内，且 toast 自动避让不遮挡抽屉底部操作区', drawerFit.footVisible && (!drawerFit.toastRight || drawerFit.toastRight <= drawerFit.drawerLeft + 2), JSON.stringify(drawerFit));
    check('收件箱高度对齐工作台（顶部与底部精确贴合 .app-body，不越界盖住造梦工厂标题栏），且无右上角关闭 X',
      Math.abs(drawerFit.drawerTop - drawerFit.bodyTop) <= 2 && Math.abs(drawerFit.drawerBottom - drawerFit.bodyBottom) <= 2 && drawerFit.closeBtns === 0,
      JSON.stringify(drawerFit));

    await page.locator('#pipeline-bar [data-view="fs-keyframe"]').click();
    await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-view') === 'fs-keyframe');
    await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'));
    await page.locator('#project-pills .f7-inbox-top-btn').click();
    await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-inbox-item').length === 3);
    check('非模态抽屉：点抽屉外部（如切换左侧模块）即收起抽屉，重新打开后 3 个暂存素材完整保留', await page.evaluate(() => !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer')));

    const insidePt = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const r = sr.querySelector('.f7-inbox-item .f7-inbox-name').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.move(insidePt.x, insidePt.y);
    await page.mouse.down();
    await page.mouse.move(320, 440, { steps: 6 });
    await page.mouse.up();
    await sleep(120);
    check('从抽屉内部按住拖到抽屉外再松开（外拖缩略图/框选文字路径）不会误触发外部关闭',
      await page.evaluate(() => !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer')));

    const vidSel = page.locator('.f7-inbox-item').filter({ hasText: 'jimeng-20261223' }).locator('select.f7-inbox-select');
    await vidSel.selectOption('shot|3|video');
    await page.waitForFunction(() => {
      const b = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-archive');
      return b && b.textContent.includes('确认归档（3）') && !b.disabled;
    }, null, { timeout: 5000 });
    await setSkinLive('studio');
    await page.screenshot({ path: shot('50-phase1-inbox-studio.png') });
    await setSkinLive('paper');

    await page.locator('.f7-inbox-archive').click();
    await page.waitForFunction(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const n = sr.querySelector('.f7-inbox-notice');
      return n && n.textContent.includes('本次归档成功 3 个') && sr.querySelectorAll('.f7-inbox-item').length === 0;
    }, null, { timeout: 20000 });
    const afterInboxManifest = readDiskManifest();
    const archivedOk = afterInboxManifest.items.some((i) => i.targetType === 'keyframe' && i.targetKey === '1' && i.slot === 'last' && i.rel.indexOf('04.关键帧/') === 0) &&
      afterInboxManifest.items.some((i) => i.targetType === 'char' && i.targetKey === 'B' && i.slot === 'main' && i.rel.indexOf('02.角色/') === 0) &&
      afterInboxManifest.items.some((i) => i.targetType === 'shot' && i.targetKey === '3' && i.slot === 'video' && i.rel.indexOf('05.分镜/') === 0);
    const inboxClearedOnDisk = listDiskInboxNames().length === 0;
    check('确认归档（3）后文件被物理「移动」到 02/04/05 对应模块目录并写入绑定清单（不是只复制），磁盘「素材收件箱」文件夹清空',
      archivedOk && inboxClearedOnDisk && (listKfNames().length - kfBeforeInbox.length) >= 1 && (listShotNames().length - shotBeforeInbox.length) >= 1,
      JSON.stringify({ items: afterInboxManifest.items.length, inboxLeft: listDiskInboxNames() }));

    // Undo must move the files back into 素材收件箱 instead of deleting them.
    await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const toasts = sr.querySelectorAll('#toast-wrap .f7-undo-toast');
      const lastBtn = toasts.length ? toasts[toasts.length - 1].querySelector('.f7-toast-undo-btn') : null;
      if (lastBtn) lastBtn.click();
    });
    await page.waitForFunction(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      return sr.querySelectorAll('.f7-inbox-item').length === 3;
    }, null, { timeout: 15000 });
    await page.waitForFunction(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      return !sr.querySelector('.f7-undo-toast');
    }, null, { timeout: 1000 }).catch(() => {});
    const inboxBackNames = listDiskInboxNames();
    check('撤销刚才的归档：文件从模块目录移回磁盘「素材收件箱」文件夹并在收件箱重新显示（不删文件、不丢数据）',
      inboxBackNames.length === 3 && inboxBackNames.some((n) => n.indexOf('镜头1-尾帧') === 0) &&
      fs.readdirSync(path.join(fixtureRoot, '04.关键帧')).filter((n) => /\.(png|jpe?g|webp)$/i.test(n)).length === kfBeforeInbox.filter((n) => /\.(png|jpe?g|webp)$/i.test(n)).length,
      JSON.stringify({ inboxBackNames }));

    // Esc closes when focus is inside the drawer (drawer itself has programmatic focus after opening)
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'));
    check('Esc 关闭收件箱并同步顶部按钮 aria-expanded=false', await page.locator('#project-pills .f7-inbox-top-btn').getAttribute('aria-expanded') === 'false');

    // Reopen via trigger button, verify outside-click light dismiss + non-close-on-inside-click + toggle not double-fired
    await page.locator('#project-pills .f7-inbox-top-btn').click();
    await page.waitForFunction(() => !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'));
    await page.locator('.f7-inbox-head h3').click();
    const staysAfterInsideClick = await page.evaluate(() => !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'));
    await page.locator('#content .f7-view-head').first().click({ position: { x: 8, y: 8 } });
    await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'), null, { timeout: 4000 }).catch(() => {});
    const closedByOutside = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      return !sr.querySelector('.f7-inbox-drawer') && sr.querySelector('#project-pills .f7-inbox-top-btn').getAttribute('aria-expanded') === 'false';
    });
    check('点抽屉内部不关闭；点抽屉外部空白/卡片处关闭收件箱，且顶部按钮 aria-expanded=false', staysAfterInsideClick && closedByOutside);

    await page.locator('#project-pills .f7-inbox-top-btn').click();
    await sleep(150);
    const reopenedCleanly = await page.evaluate(() => !!document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'));
    await page.locator('#project-pills .f7-inbox-top-btn').click();
    await sleep(150);
    const toggledClosedCleanly = await page.evaluate(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'));
    check('顶部「素材收件箱」开关按钮点击打开/再点关闭，不会被外部关闭监听干扰而立即重开', reopenedCleanly && toggledClosedCleanly);

    if (await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-view')) !== 'fs-keyframe') {
      await page.locator('#pipeline-bar [data-view="fs-keyframe"]').click();
    }
    await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-kf-card').length === 3);
    fs.writeFileSync(path.join(fixtureRoot, '04.关键帧', '镜头3-自动监听新图.png'), solidPng(88, 50, [230, 180, 30]));
    const autoPicked = await page.waitForFunction(() => {
      const card = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-kf-card[data-f7-label="3"]');
      return !!Array.from(card.querySelectorAll('img')).find((im) => decodeURIComponent(im.src).indexOf('镜头3-自动监听新图.png') >= 0);
    }, null, { timeout: 9000 }).then(() => true, () => false);
    check('外部程序直接往 04.关键帧 放新图后无需点击刷新，定时自动扫描在数秒内静默更新卡片', autoPicked);

    check('第一期全部浏览器导入交互产生 0 个新 pageerror / 网络失败 / console error',
      pageErrors.length === startPageErr && consoleErrors.length === startConsoleErr && requestFailures.length === startReqFail,
      JSON.stringify({ page: pageErrors.slice(startPageErr), console: consoleErrors.slice(startConsoleErr), reqFail: requestFailures.slice(startReqFail) }));
  }

  // =========================================================================
  console.log('\n[17] 左上角项目下拉修复回归：旧状态停在内置样例时自动恢复真实本地项目（重启/刷新不回退）');
  {
    await page.close();
    await sleep(600);
    const currentState = await getState();
    const legacy = JSON.parse(JSON.stringify(currentState));
    // Reproduce the saved state from the user's machine: projectId points at the built-in xmas
    // demo snapshot (whose name/placeholder path differ from the local folder), real local projects
    // exist, and older saves have no lastLocalProjectId / localTouchedAt.
    legacy.projectId = 'xmas';
    delete legacy.lastLocalProjectId;
    if (legacy.projects && legacy.projects[currentProjectId]) {
      legacy.projects.xmas = Object.assign({}, legacy.projects[currentProjectId], { id: 'xmas', dir: REAL_XMAS_DIR });
      delete legacy.projects[currentProjectId];
      delete legacy.projects.xmas.external;
      delete legacy.projects.xmas.dreamRoot;
    }
    if (legacy.flow7ByProject && legacy.flow7ByProject[currentProjectId]) {
      legacy.flow7ByProject.xmas = legacy.flow7ByProject[currentProjectId];
      delete legacy.flow7ByProject[currentProjectId];
    }
    Object.keys(legacy.projects || {}).forEach((k) => {
      if (legacy.projects[k] && legacy.projects[k].external) delete legacy.projects[k].localTouchedAt;
    });
    const putLegacy = await fetch(base + '/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(legacy) });
    check('旧版 state.json（projectId 停在内置 xmas、没有 lastLocalProjectId）已写入测试宿主', putLegacy.ok);

    const p3 = await context.newPage();
    const p3errors = [];
    p3.on('pageerror', (e) => p3errors.push(String(e)));
    p3.on('console', (m) => { if (m.type() === 'error') p3errors.push(m.text()); });
    await p3.goto(base + '/', { waitUntil: 'load' });
    await p3.waitForSelector('.f7-page', { timeout: 20000 });
    await p3.waitForFunction(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      return !!(sel && sel.value && sel.options.length && sel.getAttribute('data-project-dir'));
    }, null, { timeout: 12000 });
    await p3.waitForTimeout(700);
    const restored = await p3.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      const pick = sr.querySelector('#btn-folder-pick');
      return {
        value: sel.value,
        selectedLabel: sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : '',
        options: Array.from(sel.options).map((o) => ({ value: o.value, label: o.textContent.trim(), local: o.getAttribute('data-local'), disabled: o.disabled })),
        path: sr.querySelector('#project-select').getAttribute('data-project-dir'),
        pickLabel: pick ? pick.textContent.trim() : '',
        skin: sr.querySelector('.vs-root').getAttribute('data-skin')
      };
    });
    const restoredLabels = restored.options.map((o) => o.label);
    check('旧状态选中内置样例时启动自动恢复真实本地项目：选中项/项目名/文件夹路径一致（最新真实项目，不再显示内置样例的假数据）',
      restored.value === secondProjectId && restored.selectedLabel === secondName && restored.path === secondProjectDir && restored.path !== REAL_XMAS_DIR &&
      restoredLabels.includes(secondName) && restoredLabels.includes(dreamName) && !restoredLabels.includes('今晚，把快乐拆开！') && !restoredLabels.includes('算力之巅（第 1 集）'),
      JSON.stringify(restored));
    check('下拉只保留当前工作区的真实项目（当前项目在首位、全部带 data-local），外层工作区与内置样例都不在 DOM 选项里',
      restored.options.length === 3 && restored.options[0].value === secondProjectId && restored.options.some((o) => o.value === newProjectId) && restored.options.some((o) => o.label === '短目录') &&
      restored.options.every((o) => o.local === '1' && !o.disabled) && restored.options.every((o) => o.value !== 'xmas' && o.value !== 'su') &&
      restoredLabels.every((l) => l !== '外层工作区 A') && restoredLabels.indexOf(secondName) === 0 && restoredLabels.includes(dreamName),
      JSON.stringify(restored.options));
    const healed = await waitForState((s) => s.projectId === secondProjectId && s.lastLocalProjectId === secondProjectId, 8000).then(() => true, () => false);
    check('启动恢复后自动保存的 state.json 已自愈：projectId 与 lastLocalProjectId 都指向真实本地项目', healed, JSON.stringify(await getState().then((s) => ({ projectId: s.projectId, lastLocalProjectId: s.lastLocalProjectId }))));

    await p3.locator('#project-select').selectOption(newProjectId);
    await p3.waitForFunction((dir) => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').getAttribute('data-project-dir') === dir, dreamProjectDir, { timeout: 8000 });
    const pickedFirst = await waitForState((s) => s.projectId === newProjectId && s.lastLocalProjectId === newProjectId, 8000).then(() => true, () => false);
    await p3.reload({ waitUntil: 'load' });
    await p3.waitForSelector('.f7-page', { timeout: 20000 });
    await p3.waitForFunction((args) => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      return !!(sel && sel.value === args.id && sr.querySelector('#project-select').getAttribute('data-project-dir') === args.dir);
    }, { id: newProjectId, dir: dreamProjectDir }, { timeout: 12000 });
    await p3.waitForTimeout(400);
    const afterReloadFirst = await p3.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      return { value: sel.value, path: sr.querySelector('#project-select').getAttribute('data-project-dir'), labels: Array.from(sel.options).map((o) => o.textContent.trim()), selected: sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : '' };
    });
    check('切换过的真实本地项目在刷新（等同重启）后仍保持选中，项目名/文件夹路径一致，下拉仍只列真实本地项目',
      pickedFirst && afterReloadFirst.value === newProjectId && afterReloadFirst.selected === dreamName && afterReloadFirst.path === dreamProjectDir &&
      afterReloadFirst.labels.length === 3 && afterReloadFirst.labels.includes(dreamName) && afterReloadFirst.labels.includes(secondName) && afterReloadFirst.labels.includes('短目录') && afterReloadFirst.labels.every((l) => l !== '今晚，把快乐拆开！' && l !== '算力之巅（第 1 集）' && l !== '外层工作区 A'),
      JSON.stringify({ pickedFirst, afterReloadFirst }));

    // Opening the outer workspace itself again: the dropdown must not list the workspace as a project.
    nativePickMock.mode = 'select';
    nativePickMock.path = dreamWorkspaceReal;
    await p3.locator('#btn-folder-pick').click();
    await p3.waitForFunction((dir) => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      const ph = sel && sel.options[0];
      return !!(sel && sr.querySelector('#project-select').getAttribute('data-project-dir') === dir && sel.value === '' && sel.options.length === 4 && ph && ph.getAttribute('data-placeholder') === '1' && ph.disabled);
    }, dreamWorkspaceReal, { timeout: 12000 }).catch(() => {});
    const wsMenu = await p3.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      const ph = sel.options[0];
      return {
        value: sel.value,
        placeholder: ph ? ph.textContent.trim() : '',
        placeholderDisabled: !!(ph && ph.disabled),
        labels: Array.from(sel.options).map((o) => o.textContent.trim()),
        childLabels: Array.from(sel.options).slice(1).map((o) => o.textContent.trim()),
        path: sr.querySelector('#project-select').getAttribute('data-project-dir')
      };
    });
    check('打开外层工作区本身时下拉显示「请选择项目…」占位、不把工作区当项目选项，旁边/下面只列真实子项目',
      wsMenu.value === '' && wsMenu.placeholder === '请选择项目…' && wsMenu.placeholderDisabled && wsMenu.path === dreamWorkspaceReal &&
      wsMenu.labels.length === 4 && wsMenu.childLabels.length === 3 && [dreamName, secondName, '短目录'].every((l) => wsMenu.childLabels.includes(l)) &&
      !wsMenu.labels.includes('外层工作区 A') && !wsMenu.labels.includes('今晚，把快乐拆开！') && !wsMenu.labels.includes('算力之巅（第 1 集）'),
      JSON.stringify(wsMenu));
    await p3.locator('#project-select').selectOption(secondProjectId);
    await p3.waitForFunction((dir) => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').getAttribute('data-project-dir') === dir, secondProjectDir, { timeout: 8000 }).catch(() => {});
    const afterWorkspacePick = await p3.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      return { value: sel.value, label: sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : '', path: sr.querySelector('#project-select').getAttribute('data-project-dir') };
    });
    check('从占位状态仍可正常切回真实子项目（选中项与路径一致）',
      afterWorkspacePick.value === secondProjectId && afterWorkspacePick.label === secondName && afterWorkspacePick.path === secondProjectDir,
      JSON.stringify(afterWorkspacePick));

    // [18] A workspace with multiple child folders must list all of them, including
    // projects that were never opened individually (and again after a reload).
    const discoveryWorkspace = path.join(fixtureParent, '自动发现工作区');
    const discoveryADir = path.join(discoveryWorkspace, '甲项目');
    const discoveryBDir = path.join(discoveryWorkspace, '乙项目');
    for (const d of [discoveryADir, discoveryBDir]) {
      for (const m of firstModuleDirs) fs.mkdirSync(path.join(d, m), { recursive: true });
    }
    const discoveryWorkspaceReal = fs.realpathSync(discoveryWorkspace);
    const discoveryADirReal = fs.realpathSync(discoveryADir);
    const discoveryBDirReal = fs.realpathSync(discoveryBDir);
    const wsApiRes = await fetch(base + '/video-workbench/api/workspace/projects?rootDir=' + encodeURIComponent(discoveryWorkspaceReal));
    const wsApiJson = await wsApiRes.json();
    const wsApiNames = (wsApiJson.projects || []).map((p) => p.name).sort();
    check('workspace scan API discovers every direct child project folder',
      wsApiRes.ok && wsApiJson.ok && wsApiJson.projects.length === 2 && wsApiNames.includes('甲项目') && wsApiNames.includes('乙项目'),
      JSON.stringify({ status: wsApiRes.status, names: wsApiNames }));

    nativePickMock.mode = 'select';
    nativePickMock.path = discoveryWorkspaceReal;
    await p3.locator('#btn-folder-pick').click();
    const autoDiscovered = await p3.waitForFunction((ws) => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      if (!sel || sel.getAttribute('data-project-dir') !== ws) return false;
      const labels = Array.from(sel.options).map((o) => o.textContent.trim());
      return labels.includes('甲项目') && labels.includes('乙项目') && !labels.includes('自动发现工作区');
    }, discoveryWorkspaceReal, { timeout: 12000 }).then(() => true, () => false);
    check('opening a workspace immediately lists all its child projects (no individual opening required)', autoDiscovered,
      JSON.stringify(await p3.evaluate(() => {
        const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
        const sel = sr.querySelector('#project-select');
        return { value: sel.value, labels: Array.from(sel.options).map((o) => o.textContent.trim()) };
      })));

    const autoState = await waitForState((s) => Object.keys(s.projects || {}).some((k) => s.projects[k].dir === discoveryADirReal)
      && Object.keys(s.projects || {}).some((k) => s.projects[k].dir === discoveryBDirReal), 8000);
    const autoIdA = Object.keys(autoState.projects).find((k) => autoState.projects[k].dir === discoveryADirReal);
    const autoIdB = Object.keys(autoState.projects).find((k) => autoState.projects[k].dir === discoveryBDirReal);
    const slimAutoState = JSON.parse(JSON.stringify(autoState));
    delete slimAutoState.projects[autoIdB];
    if (slimAutoState.flow7ByProject) delete slimAutoState.flow7ByProject[autoIdB];
    slimAutoState.projectId = autoIdA;
    slimAutoState.lastLocalProjectId = autoIdA;
    const putSlim = await fetch(base + '/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(slimAutoState) });
    check('saved state can represent a workspace with only one of its child projects loaded', putSlim.ok);
    await p3.reload({ waitUntil: 'load' });
    await p3.waitForSelector('.f7-page', { timeout: 20000 });
    const bootDiscovered = await p3.waitForFunction((args) => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      if (!sel || sel.value !== args.idA) return false;
      const labels = Array.from(sel.options).map((o) => o.textContent.trim());
      return labels.includes('甲项目') && labels.includes('乙项目') && !labels.includes('自动发现工作区');
    }, { idA: autoIdA }, { timeout: 12000 }).then(() => true, () => false);
    check('after reload the existing workspace auto-discovers its missing sibling project',
      bootDiscovered && autoIdA !== autoIdB && fs.existsSync(path.join(discoveryWorkspace, '甲项目')) && fs.existsSync(path.join(discoveryWorkspace, '乙项目')),
      JSON.stringify(await p3.evaluate(() => {
        const sel = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select');
        return { value: sel.value, labels: Array.from(sel.options).map((o) => o.textContent.trim()) };
      })));
    check('[17] 恢复与切换过程中 0 个 pageerror / console error', p3errors.length === 0, JSON.stringify(p3errors.slice(0, 6)));
    await p3.close();
  }

  // =========================================================================
  console.log('\n[18] 项目下拉弹层随三款皮肤换肤（非系统蓝菜单）');
  {
    const p4 = await context.newPage();
    const p4errors = [];
    p4.on('console', (m) => { if (m.type() === 'error') p4errors.push(m.text()); });
    p4.on('pageerror', (e) => p4errors.push(String(e)));
    await p4.goto(base + '/', { waitUntil: 'load' });
    await p4.waitForSelector('.f7-page', { timeout: 20000 });
    await p4.waitForTimeout(250);
    const setP4Skin = async (skin) => {
      await p4.evaluate((s) => window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: s } })), skin);
      await p4.waitForSelector('.vs-root[data-skin="' + skin + '"]');
      await p4.waitForTimeout(120);
    };
    const expected = {
      paper: { bg: 'rgb(255, 255, 255)', color: 'rgb(28, 27, 24)', border: 'rgb(217, 212, 202)', radius: '12px', selectedBg: 'rgb(253, 236, 229)', selectedColor: 'rgb(184, 52, 15)', optionRadius: '8px' },
      handmade: { bg: 'rgb(251, 246, 234)', color: 'rgb(47, 40, 32)', border: 'rgba(120, 90, 50, 0.55)', radius: '3px', selectedBg: 'rgb(237, 209, 200)', selectedColor: 'rgb(140, 42, 24)', optionRadius: '2px' },
      studio: { bg: 'rgb(29, 31, 36)', color: 'rgb(236, 238, 242)', border: 'rgb(58, 63, 75)', radius: '6px', selectedBg: 'rgba(245, 138, 31, 0.16)', selectedColor: 'rgb(255, 160, 64)', optionRadius: '4px' }
    };
    for (const skin of ['paper', 'handmade', 'studio']) {
      await setP4Skin(skin);
      const st = await p4.evaluate(() => {
        const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
        const sel = sr.querySelector('#project-select');
        const trigger = sel.querySelector(':scope > .vs-select-trigger');
        const chevron = trigger && trigger.querySelector('.vs-select-chevron');
        const pk = getComputedStyle(sel, '::picker(select)');
        const selected = sel.options[sel.selectedIndex] || sel.options[0];
        const os = getComputedStyle(selected);
        const srBox = sel.getBoundingClientRect();
        const trBox = trigger ? trigger.getBoundingClientRect() : null;
        const icBox = chevron ? chevron.getBoundingClientRect() : null;
        return {
          appearance: getComputedStyle(sel).appearance,
          pickerAppearance: pk.appearance,
          bg: pk.backgroundColor, color: pk.color, border: pk.borderTopColor, radius: pk.borderRadius,
          selectedBg: os.backgroundColor, selectedColor: os.color, optionRadius: os.borderTopLeftRadius,
          triggerText: trigger ? trigger.textContent.trim() : '', selectedLabel: selected.textContent.trim(),
          hasSelectedContent: !!(trigger && trigger.querySelector('selectedcontent')),
          triggerBorderStyle: getComputedStyle(sel).borderTopStyle,
          triggerInside: !!(trBox && trBox.left >= srBox.left && trBox.right <= srBox.right + 0.5 && trBox.height >= srBox.height - 2.5),
          chevronAtRight: !!(icBox && trBox && icBox.left > trBox.left + trBox.width * 0.5)
        };
      });
      const ex = expected[skin];
      check('[' + skin + '] 项目下拉使用可定制原生 picker 与当前皮肤配色/圆角',
        st.appearance === 'base-select' && st.pickerAppearance === 'base-select'
        && st.bg === ex.bg && st.color === ex.color && st.border === ex.border && st.radius === ex.radius
        && st.selectedBg === ex.selectedBg && st.selectedColor === ex.selectedColor && st.optionRadius === ex.optionRadius,
        JSON.stringify(st));
      check('[' + skin + '] 自定义触发按钮保持原生选中文字同步、在框内且箭头靠右',
        st.hasSelectedContent && st.triggerText === st.selectedLabel && st.triggerInside && st.chevronAtRight,
        JSON.stringify(st));
    }
    // 打开后从浮层里真实点选另一个项目，验证不仅样式换了，原生选择/切换仍工作。
    await setP4Skin('paper');
    const target = await p4.evaluate(() => {
      const sel = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select');
      const idx = Array.from(sel.options).findIndex((o) => !o.disabled && o.value !== sel.value);
      return idx < 0 ? null : { idx, value: sel.options[idx].value, label: sel.options[idx].textContent.trim() };
    });
    await p4.locator('#project-select').click();
    await p4.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-select').matches(':open'), null, { timeout: 3000 });
    const openedStyle = await p4.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const sel = sr.querySelector('#project-select');
      const pk = getComputedStyle(sel, '::picker(select)');
      return { open: sel.matches(':open'), bg: pk.backgroundColor, radius: pk.borderRadius };
    });
    check('展开后的项目浮层由页面样式接管（纸白表面/圆角）', openedStyle.open && openedStyle.bg === expected.paper.bg && openedStyle.radius === expected.paper.radius, JSON.stringify(openedStyle));
    check('测试页面上存在可切换的第二个项目选项', !!target, JSON.stringify(target));
    if (target) {
      await p4.locator('#project-select option').nth(target.idx).click();
      await p4.waitForFunction((args) => {
        const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
        const sel = sr.querySelector('#project-select');
        const tr = sel.querySelector('.vs-select-trigger');
        return sel.value === args.value && !sel.matches(':open') && tr && tr.textContent.trim() === args.label;
      }, target, { timeout: 8000 });
      check('在定制浮层中点选项目会关闭浮层、更新选择值并同步触发按钮文字', true, JSON.stringify(target));
    }
    check('[18] 三款皮肤下拉验证过程中 0 个 pageerror / console error', p4errors.length === 0, JSON.stringify(p4errors.slice(0, 6)));
    await p4.close();
  }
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
  try { fs.rmSync(fixtureSourceParent, { recursive: true, force: true }); } catch {}
}

const failed = results.filter((r) => !r.pass);
const summary = { at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results };
fs.writeFileSync(path.join(shotDir, 'plugin-test-results.json'), JSON.stringify(summary, null, 2));
console.log('\nSUMMARY: ' + summary.passed + ' passed, ' + summary.failed + ' failed :: ' + path.join(shotDir, 'plugin-test-results.json'));
if (failed.length) process.exitCode = 1;
