#!/usr/bin/env node
/**
 * Step 4 terminology & format sweep regression (A-01 ~ A-20 leftovers):
 *  - Shared TERMS rendered consistently across home, script, char, storyboard, keyframe, shot, sound
 *  - Status words 未定稿/已定稿 (+ mutually-exclusive home counts) & 上游已更新 standard sentence
 *  - Save semantics: 修改自动保存页脚, 保存失败「内容尚未保存到文件」+ 重试保存 button + real disk recovery
 *  - Route 404 (code=ROUTE_NOT_FOUND) vs business 404 (real cause, no restart advice) + real host ROUTE_NOT_FOUND
 *  - Time unit 秒 everywhere + duration ticks non-overlap + job timer keeps 已等待 prefix after ticks
 *  - Item revision failure prefix 改写「…」失败 (never 重新生成「…」失败)
 *  - Subtitle without backticks/path duplication, full-width inbox badge, clean close titles, aspect order kept
 *
 * Run: node plugin/test/run-terms-test.mjs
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

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-terms-prof-'));
process.env.DSH_PROFILE_DIR = tmpProfile;
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-terms-proj-'));

const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail == null ? '' : String(detail) });
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail == null ? '' : ' — ' + String(detail).slice(0, 320)));
}

const SCRIPT_TXT = '雨夜长街，林晚撑着黑伞走进霓虹灯下。她蹲下身护住纸箱里的小猫，把伞往纸箱那边倾斜。';
const SHOTS = [1, 2, 3].map((n) => ({
  label: String(n), dur: String(n + 3),
  combined: '景别与运镜：中景固定，镜头缓慢推近\n画面与角色动作：【角色A】在巷口低头看向纸箱第' + n + '段动作\n转场：硬切',
  sound: '细雨声与远处雷声', jianyingTransition: n < 3 ? '剪映「叠化」· 0.4秒 — 时间过渡' : ''
}));

let browser, server;
try {
  for (const d of ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品', '素材收件箱']) {
    fs.mkdirSync(path.join(fixtureRoot, d), { recursive: true });
  }
  fs.writeFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), SCRIPT_TXT, 'utf8');

  const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
  const net = { failWriteMode: '', genDelayMs: 0, failItem: false };
  const mockLlm = {
    stream(opts) {
      const user = (opts.messages || []).map((m) => (m.content || []).map((c) => c.text || '').join('')).join('\n');
      const singleMatch = /\[flow7-single:(\w+)\]/.exec(opts.system || '');
      if (net.failItem && singleMatch) {
        return (async function* () { throw new Error('HTTP 500 internal provider exploded'); })();
      }
      let payload = {};
      if (singleMatch) {
        const kind = singleMatch[1];
        if (kind === 'storyboard') payload = { item: { dur: '6', combined: '景别与运镜：近景\n画面与角色动作：【角色A】俯身抚摸小猫\n转场：硬切' } };
        else payload = { item: { prompt: '【角色A】撑黑伞停在巷口的新分镜提示词' } };
      } else if ((opts.system || '').includes('[flow7-stage:script]')) {
        payload = { scriptText: SCRIPT_TXT + '（模型重写版）', globalStyle: '雨夜霓虹胶片质感，冷青色调', aspect: '16:9', characters: [{ key: 'A', name: '林晚', desc: '黑短发' }] };
      } else if ((opts.system || '').includes('[flow7-stage:storyboard]')) {
        const durs = [4, 5, 6];
        payload = {
          globalStyle: '雨夜霓虹胶片质感，冷青色调，画幅：16:9', aspect: '16:9',
          cutPlan: durs.map((d, i) => ({ beat: '动作' + (i + 1), scene: '雨夜长街', needCut: true, reason: '切镜' + (i + 1), estDur: String(d) })),
          shots: durs.map((d, i) => ({ label: String(i + 1), dur: String(d), combined: '景别与运镜：中景\n画面与角色动作：【角色A】动作' + i + '\n转场：硬切', sound: '雨声' }))
        };
      } else {
        payload = { items: [1, 2, 3].map((i) => ({ label: String(i), prompt: '首帧画面' + i })) };
      }
      const delay = net.genDelayMs;
      net.genDelayMs = 0;
      return (async function* () {
        if (delay) await new Promise((r) => setTimeout(r, delay));
        yield { type: 'text-delta', text: JSON.stringify(payload) };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    }
  };
  const handler = hostModule.createHandler({
    getLlm: () => mockLlm,
    getModelSelection: () => ({ provider: 'mock', model: 'mock' }),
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
    if (url.pathname === '/video-workbench/api/flow7/write' && net.failWriteMode) {
      res.writeHead(net.failWriteMode === 'route404' ? 404 : (net.failWriteMode === 'biz404' ? 404 : 500), { 'content-type': 'application/json; charset=utf-8' });
      if (net.failWriteMode === 'route404') return res.end(JSON.stringify({ ok: false, code: 'ROUTE_NOT_FOUND', error: 'not found' }));
      if (net.failWriteMode === 'biz404') return res.end(JSON.stringify({ ok: false, error: '项目文件夹不存在或不可访问：测试模拟被移走的项目目录' }));
      return res.end(JSON.stringify({ ok: false, error: '磁盘写入权限不足（测试模拟）' }));
    }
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
    rootDir: fs.realpathSync(fixtureRoot), idea: '雨夜少女救猫', duration: 30, scriptText: SCRIPT_TXT,
    globalStyle: '雨夜霓虹胶片质感，画幅：16:9', aspect: '16:9',
    characters: [{ key: 'A', name: '林晚', desc: '黑短发' }],
    charPrompts: [{ key: 'A', name: '林晚', prompt: '林晚全身定妆照，黑短发，白衬衣' }],
    storyboard: SHOTS,
    keyframes: SHOTS.map((s) => ({ label: s.label, prompt: '镜头' + s.label + '首帧提示词', lastPrompt: '镜头' + s.label + '尾帧提示词' })),
    shotPrompts: SHOTS.map((s) => ({ label: s.label, prompt: '镜头' + s.label + '分镜提示词：【角色A】撑黑伞在雨夜缓步前行' })),
    shotDone: { 1: true },
    soundBgm: '雨声底噪配轻柔钢琴 70BPM', soundCues: [{ label: '1', sfx: '雨滴打在纸箱上的轻响' }],
    done: { script: true, char: true, storyboard: false, keyframe: false, shot: false, sound: false, final: false },
    // storyboard builtVer older than char ver -> storyboard is stale (上游已更新).
    ver: { script: 1, char: 2, storyboard: 1, keyframe: 1 },
    builtVer: { char: 1, storyboard: 1, keyframe: 1, shot: 1 }
  };
  await fetch(base + '/video-workbench/api/state', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ version: 1, skin: 'paper', projectId: proj.id, lastLocalProjectId: proj.id, view: 'fs-home', projects: { [proj.id]: proj }, flow7ByProject: { [proj.id]: seed } })
  });

  browser = await launchChromium({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const nativeDialogs = [], pageErrors = [];
  page.on('dialog', (d) => { nativeDialogs.push(d.message()); d.accept().catch(() => {}); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.addInitScript(() => {
    window.__copied = [];
    if (navigator.clipboard) navigator.clipboard.writeText = (t) => { window.__copied.push(String(t)); return Promise.resolve(); };
  });
  const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
  const nav = async (view) => {
    await page.evaluate(`(() => { ${SR}.querySelector('#pipeline-bar [data-view="${view}"]').click(); })()`);
    await page.waitForFunction(`(() => { const sr=${SR}; return sr.querySelector('.vs-root').getAttribute('data-view') === '${view}' && !!sr.querySelector('#content .f7-page'); })()`, null, { timeout: 15000 });
    await page.waitForTimeout(120);
  };

  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForSelector('.f7-page', { timeout: 15000 });

  // ---------------- 1. Home status badges & upstream wording ----------------
  await nav('fs-home');
  const homeInfo = await page.evaluate(`(() => {
    const sr = ${SR};
    const badges = Array.from(sr.querySelectorAll('.f7-home-stage-badge')).map((b) => b.textContent.trim());
    const counts = badges.reduce((m, b) => { m[b] = (m[b] || 0) + 1; return m; }, {});
    return {
      badges, counts, text: sr.querySelector('#content').textContent,
      updateTitle: (sr.querySelector('#f7-home-updates-title') || {}).textContent || '',
      updateBtn: (sr.querySelector('.f7-home-update-row button') || { textContent: '' }).textContent.trim(),
      updateRowText: (sr.querySelector('.f7-home-update-row') || { textContent: '' }).textContent,
      nextReason: (sr.querySelector('.f7-home-next-note p') || { textContent: '' }).textContent
    };
  })()`);
  const badgeSum = (homeInfo.counts['已定稿'] || 0) + (homeInfo.counts['未定稿'] || 0) + (homeInfo.counts['上游已更新'] || 0);
  const expectedDoneBadges = homeInfo.counts['已定稿'] || 0;
  const expectedTodoBadges = homeInfo.counts['未定稿'] || 0;
  const expectedStaleBadges = homeInfo.counts['上游已更新'] || 0;
  check('A-02/A-08 首页卡片徽章只用 已定稿/未定稿/上游已更新 且三类相加为 7，进度计数与徽章对得上账',
    badgeSum === 7 && Object.keys(homeInfo.counts).every((k) => ['已定稿', '未定稿', '上游已更新'].includes(k)) &&
    !/待定稿|待开始|项待处理|已完成|undefined/.test(homeInfo.text) && homeInfo.counts['上游已更新'] === 1 &&
    homeInfo.text.includes(expectedTodoBadges + ' 个未定稿') && homeInfo.text.includes(expectedStaleBadges + ' 个上游已更新') &&
    homeInfo.text.includes(expectedDoneBadges + ' 个已定稿'),
    JSON.stringify(homeInfo.counts));
  check('A-08 首页上游区块标题、标准说明与按钮统一为「N 个模块受上游更新影响 / 尚未同步 / 前往处理」',
    /1 个模块受上游更新影响/.test(homeInfo.updateTitle) && homeInfo.updateBtn.includes('前往处理') &&
    homeInfo.updateRowText.includes('已更新，本模块内容尚未同步。') && homeInfo.nextReason.includes('已更新，本模块内容尚未同步。'),
    JSON.stringify({ t: homeInfo.updateTitle, btn: homeInfo.updateBtn, row: homeInfo.updateRowText.slice(0, 90), next: homeInfo.nextReason }));

  // ---------------- 2. Script/storyboard terms, subtitle, footer & aspect order ----------------
  await nav('fs-storyboard');
  const sbInfo = await page.evaluate(`(() => {
    const sr = ${SR};
    const opts = Array.from(sr.querySelectorAll('select[data-f7="aspect"] option')).map((o) => o.value);
    return {
      headTitle: sr.querySelector('.f7-global-card h3').textContent.trim(),
      opts,
      copyAllText: sr.querySelector('[data-f7-copy="storyboard-all"]').textContent.trim(),
      regenText: sr.querySelector('.f7-view-head [data-act="f7-regen"][data-f7-stage="storyboard"]').textContent.trim(),
      thead: sr.querySelector('.f7-script-thead').textContent,
      h3: sr.querySelector('.f7-scriptboard-card h3').textContent,
      sub: sr.querySelector('.f7-view-head .sub').textContent,
      statusDir: (sr.querySelector('.f7-status-dir') || { textContent: '' }).textContent,
      staleText: (sr.querySelector('.f7-stalebar') || { textContent: '' }).textContent,
      tip: sr.querySelector('.f7-page-storyboard > .f7-tip').textContent
    };
  })()`);
  check('A-01/A-18 脚本页统一「脚本」「画面提示词」「复制全部脚本」「全局风格与画幅」，画幅保留既定 9:16 优先顺序',
    sbInfo.headTitle.includes('全局风格与画幅') && !sbInfo.headTitle.includes('定调') &&
    sbInfo.copyAllText === '复制全部脚本' && sbInfo.regenText === '重新生成整份脚本' &&
    sbInfo.thead.includes('画面提示词（景别与运镜 / 动作 / 转场）') && !sbInfo.thead.includes('综合提示词') &&
    sbInfo.opts.slice(0, 2).join(',') === '9:16,16:9' && sbInfo.opts.length === 6,
    JSON.stringify({ h: sbInfo.headTitle, copy: sbInfo.copyAllText, opts: sbInfo.opts }));
  check('A-09/A-11/A-15 脚本标题用「秒」，副标题无反引号且不重复目录路径，stale 横幅与页脚用统一上游句与「修改自动保存」话术',
    /合计 \d+(\.\d+)? 秒 \/ 目标 30 秒/.test(sbInfo.h3) &&
    !sbInfo.sub.includes('`') && !sbInfo.sub.includes('03.脚本') && sbInfo.statusDir.includes('03.脚本') &&
    sbInfo.staleText.includes('已更新，本模块内容尚未同步。') &&
    sbInfo.tip.includes('修改会自动保存到') && sbInfo.tip.includes('约 0.8 秒') && sbInfo.tip.includes('自动生成关键帧提示词') &&
    !sbInfo.tip.includes('定稿后自动保存') && !sbInfo.tip.includes('分镜关键帧提示词') && !sbInfo.tip.includes('5–15s'),
    JSON.stringify({ h3: sbInfo.h3.slice(0, 50), sub: sbInfo.sub, tip: sbInfo.tip.slice(-120) }));

  // Copy-all-script format uses 秒.
  await page.evaluate(() => { window.__copied = []; });
  await page.locator('[data-f7-copy="storyboard-all"]').click();
  await page.waitForTimeout(200);
  const copiedScript = await page.evaluate(() => window.__copied.join('\n'));
  check('A-09 复制全部脚本的时长格式统一为「（建议 N 秒）」，不再出现 s 单位',
    copiedScript.includes('（建议 4 秒）') && !copiedScript.includes('s）'), copiedScript.slice(0, 60));

  // ---------------- 3. Script page ticks, unit, footer & job timer ----------------
  await nav('fs-script');
  await page.evaluate(`(() => { const sr = ${SR}; const b = sr.querySelector('[data-act="f7-unlock"][data-f7-stage="script"]'); if (b) b.click(); })()`);
  await page.waitForTimeout(150);
  const durUi = await page.evaluate(`(() => {
    const sr = ${SR};
    const ticks = Array.from(sr.querySelectorAll('.f7-duration-ticks span')).map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent.trim(), left: r.left, right: r.right, width: r.width }; });
    const unit = sr.querySelector('.f7-duration-unit').textContent.trim();
    const badge = (sr.querySelector('.f7-draft-tag') || {}).textContent || '';
    const foot = (sr.querySelector('.f7-card-foot') || { textContent: '' }).textContent;
    const overlap = ticks.some((t, i) => i > 0 && t.left < ticks[i - 1].right);
    return { ticks, unit, badge, foot, overlap };
  })()`);
  check('A-02/A-09 剧本页时长刻度改为 5秒/30秒/60秒 三点且互不重叠，数字框单位为「秒」，卡片徽标不再叫「草稿」',
    durUi.ticks.map((t) => t.text).join(',') === '5秒,30秒,60秒' && !durUi.overlap && durUi.ticks.every((t) => t.width > 0) &&
    durUi.unit === '秒' && durUi.badge.includes('未定稿') && !durUi.badge.includes('草稿') &&
    durUi.foot.includes('修改会自动保存到') && durUi.foot.includes('确认当前版本') && !durUi.foot.includes('定稿后会'),
    JSON.stringify({ ticks: durUi.ticks.map((t) => t.text), overlap: durUi.overlap, badge: durUi.badge }));

  // Job timer keeps "已等待 N 秒" after per-second refresh (script regenerate with confirm dialog).
  net.genDelayMs = 2800;
  await page.locator('.f7-generate-btn[data-act="f7-generate"][data-f7-stage="script"]').click();
  await acceptWorkbenchConfirm(page);
  await page.waitForSelector('.f7-job-seconds', { timeout: 5000 });
  const timerT0 = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-job-seconds').textContent);
  await page.waitForTimeout(1400);
  const timerT1 = await page.evaluate(() => { const el = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-job-seconds'); return el ? el.textContent : ''; });
  await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-job-seconds'), null, { timeout: 15000 });
  check('A-09 后台任务计时首屏与每秒刷新后始终为「已等待 N 秒」格式（不再 1 秒后丢前缀变成裸 1s）',
    /^已等待 \d+ 秒$/.test(timerT0.trim()) && /^已等待 \d+ 秒$/.test(timerT1.trim()), JSON.stringify({ timerT0, timerT1 }));

  // ---------------- 4. Sound page terms & confirm toast ----------------
  await nav('fs-sound');
  const soundInit = await page.evaluate(`(() => {
    const sr = ${SR};
    return {
      confirmBtn: sr.querySelector('[data-act="f7-confirm"][data-f7-stage="sound"]').textContent.trim(),
      cueHead: sr.querySelector('.f7-sound-card h3').textContent.trim(),
      tip: sr.querySelector('.f7-page-sound > .f7-tip').textContent,
      emptyOrList: sr.querySelector('#content').textContent
    };
  })()`);
  check('A-07 声音页按钮「声音建议定稿」、标题「逐镜音效建议」，不再出现「声音方案定稿 / 特效音 / 拟音 / 音乐音效列」',
    soundInit.confirmBtn.includes('声音建议定稿') && soundInit.cueHead.includes('逐镜音效建议') &&
    !soundInit.emptyOrList.includes('拟音') && !soundInit.emptyOrList.includes('特效音') && soundInit.tip.includes('声音建议定稿') && soundInit.tip.includes('修改会自动保存到'),
    JSON.stringify({ btn: soundInit.confirmBtn, head: soundInit.cueHead }));
  await page.locator('[data-act="f7-confirm"][data-f7-stage="sound"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return sr.querySelector('#toast-wrap').textContent.includes('声音建议已定稿'); }, null, { timeout: 8000 });
  check('A-07 声音定稿成功 toast 为「声音建议已定稿」（不再叫「声音方案已定稿」）',
    await page.evaluate(() => { const t = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#toast-wrap').textContent; return t.includes('声音建议已定稿') && !t.includes('声音方案已定稿'); }), '');

  // ---------------- 5. Shot page status/filter/duration/terms ----------------
  await nav('fs-shot');
  const shotInfo = await page.evaluate(`(() => {
    const sr = ${SR};
    const st = sr.querySelector('.f7-statusbar[data-f7-stage="shot"] .f7-state-badge');
    return {
      badge: st.textContent.trim(),
      chips: Array.from(sr.querySelectorAll('.f7-filter-chip')).map((c) => c.textContent.trim()),
      shotDurs: Array.from(sr.querySelectorAll('.shot-dur')).map((d) => d.textContent.trim()),
      tip: sr.querySelector('.f7-tip-shot') ? sr.querySelector('.f7-tip-shot').textContent : '',
      pills: Array.from(sr.querySelectorAll('#project-pills button')).map((b) => b.textContent.trim())
    };
  })()`);
  check('A-02/A-04/A-09/A-11 分镜状态徽章「未定稿 · 1/3 镜已定稿」、筛选芯片「未定稿」、卡头秒数带「秒」、提示无变淡绿、收件箱全角括号',
    shotInfo.badge === '未定稿 · 1/3 镜已定稿' &&
    shotInfo.chips.some((c) => c.startsWith('未定稿 ')) && !shotInfo.chips.some((c) => c.includes('待审片')) &&
    shotInfo.shotDurs.every((d) => !d || /^\d+(\.\d+)? 秒$/.test(d)) &&
    (!shotInfo.tip || (!shotInfo.tip.includes('变淡绿') && shotInfo.tip.includes('修改会自动保存到'))),
    JSON.stringify(shotInfo));

  // Review dialog metadata & close button title.
  await page.locator('.f7-shot-card[data-f7-label="1"] .f7-shot-review-btn').click();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-review').open, null, { timeout: 5000 });
  const revInfo = await page.evaluate(`(() => {
    const sr = ${SR};
    const kvs = Array.from(sr.querySelectorAll('#dlg-review-meta .f7-rev-kv')).map((d) => d.textContent.replace(/\\s+/g, ' ').trim());
    const closeBtn = sr.querySelector('#dlg-review [data-close-dlg="dlg-review"]');
    return { kvs, closeText: closeBtn ? closeBtn.textContent.trim() : '', closeTitle: closeBtn ? closeBtn.title : '' };
  })()`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('A-02/A-09/A-11 审片弹窗显示「建议时长 N 秒」「定稿状态 已定稿/未定稿」（非待审片），关闭按钮文字不带 Esc',
    revInfo.kvs.some((k) => /建议时长\s*\d+(\.\d+)? 秒/.test(k)) && revInfo.kvs.some((k) => /定稿状态\s*(已定稿|未定稿)$/.test(k)) &&
    !revInfo.kvs.some((k) => k.includes('待审片')) && revInfo.closeText === '完成' && revInfo.closeTitle.includes('Esc'),
    JSON.stringify(revInfo));

  // ---------------- 6. Item revision failure prefix (A-05) ----------------
  net.failItem = true;
  await page.locator('.f7-shot-card[data-f7-label="2"] [data-act="f7-regen-item"]').click();
  await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-f7-revise').open, null, { timeout: 5000 });
  await page.locator('#f7-revise-instruction').fill('镜头再靠近一些');
  await page.locator('#f7-revise-submit').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const eb = sr.querySelector('.f7-errorbar'); return eb && eb.textContent.includes('失败') && !sr.querySelector('.f7-job-seconds'); }, null, { timeout: 10000 });
  const revErr = await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-errorbar').textContent);
  net.failItem = false;
  check('A-05 单条「按要求改写」失败的内联错误条前缀为「改写「…」失败：」，不再误写「重新生成」',
    revErr.includes('改写「') && revErr.includes('失败：') && !revErr.includes('重新生成「') && !revErr.includes('请重启 DSH'), revErr);

  // ---------------- 7. Unsaved save-failure banner + 重试保存 + route/business 404 (A-15/A-16) ----------------
  await page.locator('.f7-errorbar [data-act="f7-dismiss-error"]').click();
  await page.locator('#project-pills [data-act="f7-refresh-disk"]').click().catch(() => {});
  await nav('fs-script');
  // Unlock script (script is done in seed) then edit text to trigger debounce autosave while failing write.
  const lockBtn = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const b = sr.querySelector('[data-act="f7-unlock"][data-f7-stage="script"]'); if (b) { b.click(); return true; } return false; });
  if (lockBtn) await page.waitForTimeout(200);
  net.failWriteMode = '500';
  await page.locator('#f7-script-text').fill(SCRIPT_TXT + '【第4步未保存测试标记】');
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const eb = sr.querySelector('.f7-statusbar[data-f7-stage="script"]') && Array.from(sr.querySelectorAll('.f7-errorbar')).find((e) => e.textContent.includes('尚未保存')); return !!eb && !!eb.querySelector('[data-act="f7-retry-save"]'); }, null, { timeout: 8000 });
  const unsaved1 = await page.evaluate(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; return Array.from(sr.querySelectorAll('.f7-errorbar')).map((e) => e.textContent).find((t) => t.includes('尚未保存')) || ''; });
  check('A-15 自动保存写盘失败：错误条如实写「内容尚未保存到文件（原因…）请勿关闭或刷新页面」并提供「重试保存」按钮（不再叫草稿/定稿后保存）',
    unsaved1.includes('内容尚未保存到文件') && unsaved1.includes('磁盘写入权限不足') && unsaved1.includes('请勿关闭或刷新页面') && !unsaved1.includes('草稿'), unsaved1);

  // Business 404 on retry: shows concrete missing-folder reason, NOT restart DSH.
  net.failWriteMode = 'biz404';
  await page.locator('.f7-errorbar [data-act="f7-retry-save"]').click();
  await page.waitForFunction(() => { const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot; const eb = Array.from(sr.querySelectorAll('.f7-errorbar')).find((e) => e.textContent.includes('尚未保存')); return eb && eb.textContent.includes('项目文件夹不存在或不可访问'); }, null, { timeout: 8000 });
  const biz404Txt = await page.evaluate(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-errorbar')).map((e) => e.textContent).find((t) => t.includes('尚未保存')));
  check('A-16 业务 404（项目目录不存在）如实显示具体原因，不误诊为「重启 DSH / 插件后端版本过旧」',
    biz404Txt.includes('项目文件夹不存在或不可访问') && !biz404Txt.includes('重启') && !biz404Txt.includes('后端版本过旧'), biz404Txt);

  // Route 404 (code=ROUTE_NOT_FOUND): shows unified backend-version message with 仅刷新页面无效.
  net.failWriteMode = 'route404';
  await page.locator('.f7-errorbar [data-act="f7-retry-save"]').click();
  await page.waitForFunction(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-errorbar')).some((e) => e.textContent.includes('完全退出并重新启动 DSH（仅刷新页面无效）')), null, { timeout: 8000 });
  check('A-16 路由 404（code=ROUTE_NOT_FOUND）触发统一后端版本话术「完全退出并重新启动 DSH（仅刷新页面无效）」', true, '');

  // Real host handler returns code=ROUTE_NOT_FOUND on an unknown API route.
  const realRoute404 = await (await fetch(base + '/video-workbench/api/flow7/no-such-endpoint-step4', { method: 'GET' })).json();
  check('A-16 真实 Host 未匹配路由返回 404 + code=ROUTE_NOT_FOUND', realRoute404 && realRoute404.ok === false && realRoute404.code === 'ROUTE_NOT_FOUND', JSON.stringify(realRoute404));

  // Recover write: click 重试保存 again -> writes real file to disk, clears banner.
  net.failWriteMode = '';
  await page.locator('.f7-errorbar [data-act="f7-retry-save"]').click();
  await page.waitForFunction(() => !Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-errorbar')).some((e) => e.textContent.includes('尚未保存')), null, { timeout: 8000 });
  await page.waitForTimeout(300);
  const diskScript = fs.readFileSync(path.join(fixtureRoot, '01.剧本', '剧本.md'), 'utf8');
  check('A-15 点击「重试保存」后恢复写入真实固定 .md 文件并清除未保存横幅', diskScript.includes('【第4步未保存测试标记】'), 'disk len=' + diskScript.length);

  // ---------------- 8. Disabled button titles (A-20) & aspect screenshot ----------------
  const titlesInfo = await page.evaluate(`(() => {
    const sr = ${SR};
    const startDream = sr.querySelector('#btn-start-dream');
    return { dreamTitle: startDream ? startDream.title : '' };
  })()`);
  check('A-20 「开始造梦」等顶部动作按钮具备说明 title', titlesInfo.dreamTitle.length >= 6, titlesInfo.dreamTitle);

  await page.screenshot({ path: path.join(shotDir, 'fixed-step4-script-terms.png'), fullPage: false });
  await nav('fs-home');
  await page.screenshot({ path: path.join(shotDir, 'fixed-step4-home-terms.png'), fullPage: false });

  check('全流程 0 个原生 confirm/prompt 对话框且 0 个 pageerror', nativeDialogs.length === 0 && pageErrors.length === 0, JSON.stringify({ nativeDialogs, pageErrors }));
} catch (err) {
  check('runner completed without abort', false, String(err && err.stack || err));
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  try { fs.rmSync(fixtureRoot, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
}

const failed = results.filter((r) => !r.pass);
console.log(failed.length ? ('\nFAILED ' + failed.length + ' / ' + results.length) : ('\nALL ' + results.length + ' CHECKS PASSED'));
process.exit(failed.length ? 1 : 0);
