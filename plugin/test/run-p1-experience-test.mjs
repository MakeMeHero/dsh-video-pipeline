#!/usr/bin/env node
/** P1 regression: resumable project home and real single-item revision requests. */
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
process.env.DSH_PROFILE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-p1-profile-'));
const fixtureParent = fs.mkdtempSync(path.join(workspace, '.impeccable', 'flow7-p1-'));
const fixtureRoot = path.join(fixtureParent, 'P1体验验证');
for (const d of ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱']) fs.mkdirSync(path.join(fixtureRoot, d), { recursive: true });
const results = [], llmCalls = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail == null ? '' : String(detail) });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail == null ? '' : ' — ' + String(detail).slice(0, 260)));
}
const storyboard = [1, 2].map((n) => ({ label: String(n), dur: '5', combined: '景别与运镜：中景固定\n画面与角色动作：角色A抬手接住光斑\n转场：硬切', sound: '衣料摩擦声' }));
const seed = {
  rootDir: fs.realpathSync(fixtureRoot), idea: '窗边的一缕阳光', duration: 30, scriptText: '女孩推开窗，阳光落在她的手心。',
  globalStyle: '二维手绘，暖色胶片', aspect: '16:9', characters: [],
  charPrompts: [{ key: 'A', name: '女孩', prompt: '短发女孩，白衬衫，全身定妆照' }], storyboard,
  keyframes: [{ label: '1', prompt: '首帧：女孩站在窗边', lastPrompt: '尾帧：光斑停在手心' }, { label: '2', prompt: '首帧：女孩低头微笑', lastPrompt: '尾帧：她抬头' }],
  shotPrompts: [{ label: '1', prompt: '中景固定，女孩抬手接住光斑；她说：“我接住了。”' }, { label: '2', prompt: '近景固定，女孩低头微笑' }],
  shotDone: { 2: true }, soundBgm: '轻柔钢琴，80–90 BPM', soundCues: [{ label: '1', sfx: '手掌轻擦衣袖声' }],
  done: { script: true, char: true, storyboard: true, keyframe: true, shot: false, sound: false, final: false },
  ver: { script: 2, char: 1, storyboard: 1, keyframe: 1 }, builtVer: { char: 1, storyboard: 1, keyframe: 1, shot: 1 }
};
function blankFlow() {
  return { rootDir: fs.realpathSync(fixtureRoot), idea: '', duration: 30, scriptText: '', globalStyle: '', aspect: '16:9', characters: [], charPrompts: [], storyboard: [], keyframes: [], shotPrompts: [], shotDone: {}, soundBgm: '', soundCues: [], finalVideos: [], done: { script: false, char: false, storyboard: false, keyframe: false, shot: false, sound: false, final: false }, ver: { script: 1, char: 1, storyboard: 1, keyframe: 1 }, builtVer: { char: 1, storyboard: 1, keyframe: 1, shot: 1 } };
}
let browser, server;
try {
  const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
  const mockLlm = { stream(opts) {
    const rec = { system: String(opts.system || ''), user: (opts.messages || []).map((m) => (m.content || []).map((c) => c.text || '').join('')).join('\n') };
    llmCalls.push(rec);
    const kind = (/\[flow7-single:(\w+)\]/.exec(rec.system) || [])[1] || '';
    const label = (/\[flow7-single[^\]]*\][\s\S]*?本次单项重生成目标：镜头 label="(\d+)"/.exec(rec.user) || [])[1] || '1';
    let payload = { item: { label, prompt: '镜头' + label + '改写版：固定机位，保留原台词，女孩缓缓张开手心。' } };
    if (kind === 'keyframe') payload.item.lastPrompt = '';
    return (async function* () { yield { type: 'text-delta', text: JSON.stringify(payload) }; yield { type: 'finish', reason: { kind: 'stop' } }; })();
  } };
  const handler = hostModule.createHandler({ getLlm: () => mockLlm, getModelSelection: () => ({ provider: 'mock', model: 'mock' }),
    getModelController: () => ({ async catalog() { return { defaultSelection: { provider: 'mock', model: 'mock' }, groups: [], failures: [] }; } }), flow7RootResolver: (root) => root });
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
  const opened = await (await fetch(base + '/video-workbench/api/folder/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: fixtureRoot }) })).json();
  const proj = opened.project;
  Object.assign(proj, { external: true, dreamRoot: proj.dir, flow7Structured: true, chars: proj.chars || [], targetAspect: '16:9', styleTags: [] });
  await fetch(base + '/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: 1, skin: 'paper', projectId: proj.id, lastLocalProjectId: proj.id, view: 'fs-script', projects: { [proj.id]: proj }, flow7ByProject: { [proj.id]: seed } }) });
  browser = await launchChromium({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
  const nav = async (view) => {
    await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="${view}"]').click(); })()`);
    await page.waitForFunction(`(() => { const sr=${SR}; return sr.querySelector('.vs-root').getAttribute('data-view')==='${view}' && !!sr.querySelector('#content .f7-page'); })()`, null, { timeout: 15000 });
    await page.waitForTimeout(100);
  };
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForSelector('.f7-page-script', { timeout: 15000 });
  await nav('fs-home');
  const home = await page.evaluate(`(() => { const sr=${SR}; const q=(s)=>sr.querySelector(s); return { title:q('#f7-home-title').textContent, cards:sr.querySelectorAll('.f7-home-stage').length, progress:q('[role="progressbar"]').getAttribute('aria-valuenow'), next:q('.f7-home-next-note').textContent, updates:sr.querySelectorAll('.f7-home-update-row').length, stale:sr.querySelector('.f7-home-stage.is-stale').textContent, text:q('#content').textContent }; })()`);
  check('继续创作首页显示七步进度（已定稿计数不含受上游更新影响模块）、首个待办和上游更新优先项', home.cards === 7 && home.progress === '3' && home.updates === 1 && /角色/.test(home.next) && /角色/.test(home.stale), JSON.stringify(home));
  check('首页三类状态统计互斥且与卡片徽章一致（3 未定稿 + 3 已定稿 + 1 上游已更新），继续按钮不直接触发生成', /3 个未定稿/.test(home.text) && /1 个上游已更新/.test(home.text) && !/待定稿|待开始|项待处理/.test(home.text) && llmCalls.length === 0, JSON.stringify({ calls: llmCalls.length, text: home.text.replace(/\s+/g, ' ').slice(0, 600) }));
  await page.locator('[data-act="f7-home-next"]').click();
  await page.waitForSelector('.f7-page-char', { timeout: 8000 });
  check('继续下一步进入有上游更新的角色模块', await page.evaluate(`(() => ${SR}.querySelector('.vs-root').getAttribute('data-view')==='fs-char')()`));
  let savedView;
  for (let i = 0; i < 40; i++) {
    savedView = await (await fetch(base + '/video-workbench/api/state')).json();
    if (savedView.state && savedView.state.view === 'fs-char') break;
    await page.waitForTimeout(100);
  }
  check('当前模块视图可随项目状态保存', !!savedView.state && savedView.state.view === 'fs-char', savedView.state && savedView.state.view);
  await nav('fs-home');
  await page.waitForTimeout(900);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#content .f7-page', { timeout: 15000 });
  await page.waitForSelector('.f7-page-home', { timeout: 15000 });
  check('刷新后恢复继续创作首页', await page.evaluate(`(() => ${SR}.querySelector('.vs-root').getAttribute('data-view')==='fs-home')()`));
  await page.selectOption('#project-select', proj.id);
  await page.waitForSelector('.f7-page-home', { timeout: 15000 });
  check('通过项目下拉重新打开项目时回到首页', true);

  const baselineState = await (await fetch(base + '/video-workbench/api/state')).json();
  fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), '', 'utf8');
  await fetch(base + '/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({}, baselineState.state, { view: 'fs-home', flow7ByProject: { [proj.id]: blankFlow() } })) });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.f7-page-home', { timeout: 15000 });
  const emptyHome = await page.evaluate(`(() => { const sr=${SR}; return { progress:sr.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'), next:sr.querySelector('.f7-home-next-note').textContent, cards:sr.querySelectorAll('.f7-home-stage').length }; })()`);
  check('空白项目首页从剧本开始且没有虚假进度', emptyHome.progress === '0' && emptyHome.next.includes('第 1 步 · 剧本') && emptyHome.cards === 7, JSON.stringify(emptyHome));
  await fetch(base + '/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({}, baselineState.state, { flow7ByProject: { [proj.id]: seed } })) });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.f7-page-home', { timeout: 15000 });
  fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), seed.scriptText, 'utf8');

  await nav('fs-shot');
  await page.locator('.f7-shot-card[data-f7-label="1"] [data-f7-kind="shot"]').click();
  await page.waitForFunction(`(() => { const d=${SR}.querySelector('#dlg-f7-revise'); return d && d.open; })()`);
  const dialog = await page.evaluate(`(() => { const sr=${SR}; return { modes:sr.querySelectorAll('input[name="f7-revise-mode"]').length, existing:sr.querySelector('#f7-revise-existing').value, title:sr.querySelector('#f7-revise-title').textContent }; })()`);
  check('改写弹窗提供四种方式与目标原文', dialog.modes === 4 && dialog.existing.includes('我接住了') && dialog.title.includes('镜头 1'), JSON.stringify(dialog));
  await page.locator('#dlg-f7-revise button[value="cancel"]').first().click();
  await page.waitForFunction(`(() => !${SR}.querySelector('#dlg-f7-revise').open)()`);
  check('取消改写弹窗不调用模型', llmCalls.length === 0, JSON.stringify({ calls: llmCalls.length }));
  await page.locator('.f7-shot-card[data-f7-label="1"] [data-f7-kind="shot"]').click();
  await page.waitForFunction(`(() => ${SR}.querySelector('#dlg-f7-revise').open)()`);
  await page.locator('#f7-revise-submit').click();
  await page.waitForTimeout(180);
  const validation = await page.evaluate(`(() => { const sr=${SR}; return { open:sr.querySelector('#dlg-f7-revise').open, error:sr.querySelector('#f7-revise-error').textContent, invalid:sr.querySelector('#f7-revise-instruction').getAttribute('aria-invalid') }; })()`);
  check('按要求改写未填要求时内联拦截，不发模型请求', validation.open && validation.invalid === 'true' && validation.error.includes('请填写') && llmCalls.length === 0, JSON.stringify(validation));
  await page.locator('#f7-revise-instruction').fill('保留台词，只改动作；减少运镜，镜头保持固定');
  await page.locator('#f7-revise-submit').click();
  await page.waitForFunction(`(() => { const sr=${SR}; const t=sr.querySelector('.f7-shot-card[data-f7-label="1"] textarea'); return t && t.value.includes('改写版') && !sr.querySelector('#f7-jobbar-host .f7-jobbar'); })()`, null, { timeout: 15000 });
  const revised = await page.evaluate(`(() => { const sr=${SR}; return Array.from(sr.querySelectorAll('.f7-shot-card')).map(c=>({label:c.getAttribute('data-f7-label'),text:c.querySelector('textarea').value,done:c.textContent.includes('已定稿'),history:!!c.querySelector('.f7-hist-chip')})); })()`);
  check('自定义要求真实进入模型 user prompt', llmCalls.length === 1 && llmCalls[0].user.includes('保留台词，只改动作；减少运镜，镜头保持固定') && llmCalls[0].user.includes('待改写的当前内容'), JSON.stringify(llmCalls[0]));
  check('只改写目标镜头，另一镜内容和定稿不变，旧版可恢复', revised[0].text.includes('改写版') && revised[1].text === seed.shotPrompts[1].prompt && revised[1].done && revised[0].history, JSON.stringify(revised));
  const persisted = await page.evaluate(`fetch('/video-workbench/api/state').then(r=>r.json()).then(j=>j.state.flow7ByProject[${JSON.stringify(proj.id)}])`);
  check('改写结果与另一镜定稿元数据已保存', persisted.shotDone['2'] === true && persisted.shotDone['1'] !== true, JSON.stringify(persisted.shotDone));
  for (const mode of ['polish', 'expand', 'shorten']) {
    const before = llmCalls.length;
    await page.waitForFunction(`(() => !${SR}.querySelector('#f7-jobbar-host .f7-jobbar'))()`, null, { timeout: 10000 });
    await page.locator('.f7-shot-card[data-f7-label="2"] [data-f7-kind="shot"]').click();
    await page.waitForFunction(`(() => ${SR}.querySelector('#dlg-f7-revise').open)()`);
    await page.locator('input[name="f7-revise-mode"][value="' + mode + '"]').check();
    await page.locator('#f7-revise-submit').click();
    await page.waitForTimeout(500);
    const revisionUi = await page.evaluate(`(() => { const sr=${SR}; return { open:sr.querySelector('#dlg-f7-revise').open, value:sr.querySelector('input[name="f7-revise-mode"]:checked').value, toast:sr.querySelector('#toast-wrap').textContent, errors:Array.from(sr.querySelectorAll('.f7-errorbar')).map(e=>e.textContent), submitDisabled:sr.querySelector('#f7-revise-submit').disabled }; })()`);
    check('改写方式 ' + mode + ' 弹窗已提交', !revisionUi.open, JSON.stringify(revisionUi));
    await page.waitForFunction(`(() => !${SR}.querySelector('#f7-jobbar-host .f7-jobbar'))()`, null, { timeout: 15000 });
    await page.waitForFunction(`(() => { const b=${SR}.querySelector('.f7-shot-card[data-f7-label="2"] [data-f7-kind="shot"]'); return b && !b.disabled; })()`, null, { timeout: 15000 });
    const call = llmCalls[before];
    check('改写方式 ' + mode + ' 实际发起一次模型请求', llmCalls.length === before + 1 && !!call, JSON.stringify({ before, after: llmCalls.length }));
    check('改写方式 ' + mode + ' 传递对应规则与原文', call.user.includes('方式：' + ({ polish: '局部润色', expand: '适度扩写', shorten: '压缩精简' })[mode]) && call.user.includes('待改写的当前内容'), call.user.slice(-500));
  }
  await page.locator('[data-act="f7-restore-history"][data-f7-stage="shot"][data-f7-item="1"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForFunction(`(() => ${SR}.querySelector('.f7-shot-card[data-f7-label="1"] textarea').value === ${JSON.stringify(seed.shotPrompts[0].prompt)})()`, null, { timeout: 10000 });
  check('改写后仍可恢复本条旧版', true);
  await nav('fs-keyframe');
  await page.locator('.f7-kf-card[data-f7-label="1"] [data-f7-kind="keyframe"]').click();
  await page.waitForFunction(`(() => ${SR}.querySelector('#dlg-f7-revise').open)()`);
  await page.locator('input[name="f7-revise-mode"][value="polish"]').check();
  await page.locator('#f7-revise-submit').click();
  await page.waitForFunction(`(() => !${SR}.querySelector('#f7-jobbar-host .f7-jobbar') && !${SR}.querySelector('#dlg-f7-revise').open)()`, null, { timeout: 15000 });
  const kf = await page.evaluate(`(() => { const sr=${SR}; const c=sr.querySelector('.f7-kf-card[data-f7-label="1"]'); return Array.from(c.querySelectorAll('textarea')).map(t=>t.value); })()`);
  check('首帧润色返回空尾帧时保留已有尾帧，不误清空', kf.some(v=>v.includes('尾帧：光斑停在手心')), JSON.stringify(kf));
  check('P1 真实浏览器链路无 pageerror', errors.length === 0, JSON.stringify(errors));
  await nav('fs-home');
  await page.screenshot({ path: path.join(shotDir, 'p1-home.png'), fullPage: true });
} catch (err) {
  console.error('P1 TEST RUN ABORTED:', err);
  results.push({ name: 'P1 runner completed', pass: false, detail: String(err && err.stack || err) });
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  try { fs.rmSync(process.env.DSH_PROFILE_DIR, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(fixtureParent, { recursive: true, force: true }); } catch {}
}
const failed = results.filter((r) => !r.pass);
fs.writeFileSync(path.join(shotDir, 'p1-test-results.json'), JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log('\n' + (failed.length ? `FAILED ${failed.length}/${results.length}` : `ALL ${results.length} CHECKS PASSED`));
process.exit(failed.length ? 1 : 0);
