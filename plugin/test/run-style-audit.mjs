#!/usr/bin/env node
/**
 * Layout-only regression audit for the workbench.
 *
 * Boots the real built client in the same fake-DSH harness as run-ui-test.mjs, seeds
 * representative long Chinese copy, then scans the home and seven pipeline modules in all
 * three skins across desktop and narrow workbench widths.
 *
 * It audits both a full-viewport workbench and a workbench pane embedded in a wider
 * host window (container-query path), so a narrow DSH main panel is covered too.
 *
 * Fails on:
 *   - horizontal overflow in the workbench, a module card, the script table, or a sound row
 *   - a button whose text spills outside its own box
 *   - interactive controls that extend outside their row/card/viewport
 *   - script/sound textareas that do not stretch to use most of the row height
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
const shotDir = path.join(workspace, '.impeccable', 'review');
fs.mkdirSync(shotDir, { recursive: true });

const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-vs-style-'));
process.env.DSH_PROFILE_DIR = tmpProfile;

const hostModule = await import(pathToFileURL(path.join(pluginDir, 'lib', 'host.js')).href);
const { createHandler } = hostModule;
const clientJs = fs.readFileSync(path.join(pluginDir, 'lib', 'client.js'), 'utf8');
const harnessHtml = fs.readFileSync(path.join(pluginDir, 'test', 'harness.html'), 'utf8');


const missingRoot = 'Z:\\__dsh-video-workbench-style-audit_no_such_folder__';
const apiHandler = createHandler({
  getLlm: () => null,
  getModelController: () => ({ async catalog() { return { default: null, routableProviders: [], groups: [], failures: [] }; } }),
  getModelSelection: () => null,
  flow7RootResolver: () => missingRoot
});
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(harnessHtml); }
  if (url.pathname === '/client.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(clientJs); }
  if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (url.pathname.startsWith('/video-workbench')) return apiHandler(req, res);
  res.writeHead(404); res.end('not found');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;

const longCue = '0—4秒全程铺垫连续但柔和的夏虫鸣叫与轻风穿叶声，音量稳定不抢音乐。随踮脚和转圈：凉鞋踏过湿润草叶的细碎沙声、裙摆转动轻擦声，在每次转身和落脚时触发；玻璃罐随奔跑轻碰手腕，发出细小小清亮但绝不盖过主旋律的叮当声。';
const storyboardRows = [
  {
    label: '1', dur: '5',
    combined: '景别与运镜：全景缓慢推近，镜头跟随主角从门槛走入院子。\n画面与角色动作：角色A穿浅色凉鞋跨过湿润石阶，裙摆随转身轻轻扬起。\n转场：被前景的纱帘自然遮挡。',
    sound: '夏虫与轻风铺底，脚步落在带水汽的青石上，玻璃罐轻碰手腕。'
  },
  {
    label: '2', dur: '7',
    combined: '景别与运镜：中近景侧移，焦点在人物眼睛与萤火虫之间缓慢切换。\n画面与角色动作：角色B踮脚转圈，玻璃罐里的萤火虫映亮侧脸；镜头末端停在微微晃动的树影上。\n转场：萤火光点叠化。',
    sound: '蝉鸣持续，玻璃碰撞声和远处的犬吠被压低，保留呼吸声。'
  },
  {
    label: '3', dur: '12',
    combined: '景别与运镜：特写拉到全景，缓慢后撤并抬高机位。\n画面与角色动作：四个角色一起在院中追逐，树叶间漏下的光斑在地上移动；一只玻璃罐被举起，萤火虫飞散。\n转场：升起的萤火虫遮住镜头。',
    sound: '轻风增强，脚步与衣料细响在每次落脚时出现，远处传来风铃。'
  }
];
const state = {
  version: 1,
  skin: 'paper',
  projectId: 'xmas',
  // A real (external) local project is required now: built-in demo snapshots are never loaded by default.
  projects: {
    xmas: {
      id: 'xmas', name: '夏夜追萤', external: true, dir: tmpProfile, dreamRoot: tmpProfile,
      scriptText: '', styleTags: [], chars: [], shots: [], outputs: [],
      sceneAsset: { name: '场景参考', desc: '', img: '' }
    }
  },
  flow7ByProject: {
    xmas: {
      rootDir: 'X:\\style-audit',
      idea: '夏夜院子里，四位朋友捧着玻璃罐寻找萤火虫，真实自然声铺底，暖黄电影质感。',
      scriptText: '夏夜的风穿过院子，四个朋友从屋内走出来，手里捧着玻璃罐。萤火虫在树丛与石阶之间起落。'.repeat(10),
      globalStyle: '暖黄逆光、自然胶片颗粒、夏夜植物清透质感，画幅 16:9。',
      aspect: '16:9',
      characters: ['A', 'B', 'C', 'D'].map((k) => ({ key: k, name: '角色' + k, desc: '夏夜短袖造型' })),
      charPrompts: ['A', 'B', 'C', 'D'].map((k) => ({
        key: k, name: '角色' + k,
        prompt: '角色' + k + ' 的全身定妆照，浅色夏夜服装、自然质感皮肤、柔和暖黄侧逆光，站在干净的米白背景前，完整保留手部和鞋履。'
      })),
      storyboard: storyboardRows,
      keyframes: storyboardRows.map((r) => ({
        label: r.label,
        prompt: '镜头 ' + r.label + ' 首帧：夏夜院子暖黄逆光，人物' + r.label + '与玻璃罐处于画面中心，青石、湿润草叶与远处树影层次清晰，16:9 画幅。',
        lastPrompt: '镜头 ' + r.label + ' 尾帧：玻璃罐已被举到胸前，萤火虫光点映照人物指尖与下颌，人物身体微转向院门方向停稳，机位与首帧一致，夏夜暖黄逆光与湿润青石反光保持连续。'
      })),
      shotPrompts: storyboardRows.map((r) => ({
        label: r.label,
        prompt: '镜头 ' + r.label + ' 分镜提示词：夏夜低机位缓慢移动，人物动作连贯，玻璃罐中的萤火虫带来细小亮点，环境声与画面对位。'
      })),
      shotDone: {},
      soundBgm: '整体 BGM：轻缓的尼龙吉他分解和弦与极轻的钢琴高音，92BPM；前半段留白，镜头3追逐时加入柔和弦乐，结尾渐弱。',
      soundCues: storyboardRows.map((r) => ({ label: r.label, sfx: r.label === '1' ? longCue : '镜头 ' + r.label + '：' + longCue })),
      // A retained pre-regeneration version for each text module: the audit must check the
      // real 对比/恢复/全部版本 bar, not just an empty status bar.
      history: {
        script: [{ id: 'h1', stage: 'script', itemKey: '', label: '剧本', at: Date.now() - 60000, source: 'generate',
          text: '夏夜的风穿过院子，四个朋友从屋内走出来，手里捧着玻璃罐。'.repeat(6) }],
        char: [{ id: 'h2', stage: 'char', itemKey: 'A', label: '角色A', at: Date.now() - 60000, source: 'generate', itemText: '角色 A 的旧版全身定妆照提示词。' }],
        keyframe: [{ id: 'h3', stage: 'keyframe', itemKey: '1', label: '镜头 1', at: Date.now() - 60000, source: 'generate', itemText: '镜头 1 旧版首帧提示词。' }],
        shot: [{ id: 'h4', stage: 'shot', itemKey: '1', label: '镜头 1', at: Date.now() - 60000, source: 'generate', itemText: '镜头 1 旧版分镜提示词。' }]
      },
      done: { script: true, char: true, storyboard: false, keyframe: true, shot: false, sound: false, final: false },
      ver: { script: 2, char: 2, storyboard: 2, keyframe: 2 },
      builtVer: { char: 2, storyboard: 2, keyframe: 2, shot: 2 }
    }
  }
};

const saved = await fetch(base + '/video-workbench/api/state', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(state)
});
if (!saved.ok) throw new Error('unable to seed audit state: HTTP ' + saved.status);

const browser = await launchChromium({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/404 \(Not Found\)/.test(m.text())) consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(String(e)));

await page.goto(base + '/', { waitUntil: 'load' });
await page.waitForSelector('.f7-page', { timeout: 20000 });
await page.waitForTimeout(350);

const viewportWidths = [1440, 1280, 1100, 1081, 1000, 938, 860, 800, 761, 740, 680, 641, 600, 520, 440, 380, 360, 320, 280];
const paneWidths = [1280, 1100, 1081, 938, 800, 680, 641, 520, 380, 320, 280];
const skins = ['paper', 'handmade', 'studio'];
const views = ['fs-home', 'fs-script', 'fs-char', 'fs-storyboard', 'fs-keyframe', 'fs-shot', 'fs-sound', 'fs-final'];
const screenshotAllViewsAt = new Set([938, 520]);
const screenshotViews = new Set(['fs-home', 'fs-storyboard', 'fs-sound']);
const findings = [];
const stats = { checks: 0, rows: 0, screenshots: 0 };

const setSkin = async (skin) => {
  await page.evaluate((s) => window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: s } })), skin);
  await page.waitForSelector('.vs-root[data-skin="' + skin + '"]');
};
const setView = async (view) => {
  await page.evaluate((v) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const btn = sr.querySelector('#pipeline-bar [data-view="' + v + '"]');
    if (btn) btn.click();
  }, view);
  await page.waitForFunction((v) => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    return sr.querySelector('.vs-root') && sr.querySelector('.vs-root').getAttribute('data-view') === v && !!sr.querySelector('#content .f7-page');
  }, view);
  await page.waitForTimeout(80);
};

const measure = () => page.evaluate(() => {
  const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
  const root = sr.querySelector('.vs-root');
  const content = sr.querySelector('#content');
  const cr = content.getBoundingClientRect();
  const rr = root.getBoundingClientRect();
  const visible = (el) => {
    if (!el) return false;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && r.left > -1000;
  };
  const scrollableX = (el) => {
    for (let n = el; n && n !== root; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && n.scrollWidth > n.clientWidth + 1) return n;
    }
    return null;
  };
  const name = (el) => {
    const cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const act = el.getAttribute && el.getAttribute('data-act');
    return el.tagName.toLowerCase() + cls + (act ? '[data-act="' + act + '"]' : '');
  };
  const rect = (r) => ({ left: +r.left.toFixed(1), right: +r.right.toFixed(1), top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), width: +r.width.toFixed(1), height: +r.height.toFixed(1) });
  const rectOverflow = [];
  const textOverflow = [];
  const textNowrapOverflow = [];
  const controlOverlaps = [];
  const rowHeights = [];
  const contentHoriz = content.scrollWidth - content.clientWidth;
  const rootHoriz = root.scrollWidth - root.clientWidth;
  const contentVert = content.scrollHeight - content.clientHeight;
  const rootVert = root.scrollHeight - root.clientHeight;

  const interactive = Array.from(sr.querySelectorAll('button, input, textarea, select')).filter(visible);
  for (const el of interactive) {
    const r = el.getBoundingClientRect();
    const inContent = content.contains(el);
    const owner = el.closest('.f7-script-row, .f7-sound-row, .f7-card, .view-head, .f7-statusbar, .project-bar, .pipeline-bar, .dsh-titlebar, .vs-journal-notes') || (inContent ? content : root);
    const or = owner.getBoundingClientRect();
    const scrollOwner = scrollableX(el);
    if (!scrollOwner && (r.right > or.right + 1.5 || r.left < or.left - 1.5)) {
      rectOverflow.push({ el: name(el), rect: rect(r), owner: name(owner), ownerRect: rect(or), text: (el.textContent || '').trim().slice(0, 40) });
    }
    if (inContent && (r.right > cr.right + 1.5 || r.left < cr.left - 1.5)) {
      rectOverflow.push({ el: name(el), rect: rect(r), owner: '#content', ownerRect: rect(cr), text: (el.textContent || '').trim().slice(0, 40) });
    }
    if (el.tagName === 'BUTTON' || el.tagName === 'SELECT') {
      const cs = getComputedStyle(el);
      if (cs.whiteSpace === 'nowrap' && el.scrollWidth > el.clientWidth + 1) {
        textOverflow.push({ el: name(el), text: (el.textContent || '').trim().slice(0, 40), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
      }
    }
  }
  const textCandidates = Array.from(sr.querySelectorAll('#content *, .dsh-titlebar *, .project-bar *, .vs-journal-notes *'))
    .filter((el) => {
      if (el.closest('.sr-only, .f7-sr-only, .f7-hidden-file-input')) return false;
      if (!visible(el)) return false;
      const cs = getComputedStyle(el);
      if (cs.whiteSpace !== 'nowrap' || cs.display === 'inline') return false;
      if (cs.overflow !== 'visible' && cs.textOverflow === 'ellipsis') return false;
      if (scrollableX(el)) return false;
      return Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    });
  for (const el of textCandidates) {
    if (el.scrollWidth > el.clientWidth + 1) {
      textNowrapOverflow.push({ el: name(el), text: (el.textContent || '').trim().slice(0, 60), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
    }
  }

  const rows = Array.from(sr.querySelectorAll('#content .f7-script-row:not(.f7-script-thead), #content .f7-sound-row')).filter(visible);
  for (const el of rows) {
    const r = el.getBoundingClientRect();
    const cols = getComputedStyle(el).gridTemplateColumns.split(' ').length;
    if (el.scrollWidth > el.clientWidth + 1) rectOverflow.push({ el: name(el), overflow: el.scrollWidth - el.clientWidth });
    const tas = Array.from(el.querySelectorAll('textarea')).map((ta) => {
      const tr = ta.getBoundingClientRect();
      return { height: +tr.height.toFixed(1), width: +tr.width.toFixed(1), ratio: +(tr.height / r.height).toFixed(2), widthRatio: +(tr.width / r.width).toFixed(2), value: (ta.value || '').slice(0, 24) };
    });
    const rowControls = Array.from(el.querySelectorAll('textarea, button')).filter(visible);
    for (let i = 0; i < rowControls.length; i++) {
      for (let j = i + 1; j < rowControls.length; j++) {
        const a = rowControls[i].getBoundingClientRect(), b = rowControls[j].getBoundingClientRect();
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 1 && h > 1) controlOverlaps.push({ a: name(rowControls[i]), b: name(rowControls[j]), overlap: { width: +w.toFixed(1), height: +h.toFixed(1) } });
      }
    }
    rowHeights.push({
      el: name(el), label: el.getAttribute('data-f7-label') || '',
      height: +r.height.toFixed(1), cols, textareas: tas,
      buttons: Array.from(el.querySelectorAll('button')).filter(visible).map((b) => ({ text: b.textContent.trim(), h: +b.getBoundingClientRect().height.toFixed(1), sw: b.scrollWidth, cw: b.clientWidth }))
    });
  }
  const cards = Array.from(sr.querySelectorAll('#content .f7-card, #content .f7-view-head, #content .f7-statusbar, #content .f7-tip')).filter(visible);
  for (const el of cards) {
    if (el.scrollWidth > el.clientWidth + 1) rectOverflow.push({ el: name(el), overflow: el.scrollWidth - el.clientWidth });
  }
  return {
    root: rect(rr), content: rect(cr), contentHoriz, rootHoriz,
    contentScroll: { overflowY: getComputedStyle(content).overflowY, scrollHeight: content.scrollHeight, clientHeight: content.clientHeight },
    rootScroll: { overflowY: getComputedStyle(root).overflowY, scrollHeight: root.scrollHeight, clientHeight: root.clientHeight },
    contentVert, rootVert,
    contentScrollWidth: content.scrollWidth, contentClientWidth: content.clientWidth,
    rectOverflow, textOverflow, textNowrapOverflow, controlOverlaps, rowHeights,
    viewport: { width: innerWidth, height: innerHeight },
    horizontalScrollbar: innerWidth - document.documentElement.clientWidth
  };
});

const resetWidthMode = async (mode, width) => {
  await page.evaluate(({ embedded, w }) => {
    const r = document.getElementById('root');
    if (embedded) {
      r.style.width = w + 'px';
      r.style.flex = '0 0 auto';
    } else {
      r.style.width = '';
      r.style.flex = '';
    }
  }, { embedded: mode === 'pane', w: width });
  await page.setViewportSize({ width: mode === 'pane' ? 1440 : width, height: 900 });
  await page.waitForTimeout(70);
};

const widthModes = [];
for (const width of viewportWidths) widthModes.push({ mode: 'viewport', width });
for (const width of paneWidths) widthModes.push({ mode: 'pane', width });

for (const skin of skins) {
  await setSkin(skin);
  for (const item of widthModes) {
    const { mode, width } = item;
    await resetWidthMode(mode, width);
    for (const view of views) {
      await setView(view);
      const m = await measure();
      stats.checks++;
      stats.rows += m.rowHeights.length;
      const tag = skin + ' ' + mode + '@' + width + ' ' + view;
      if (m.contentHoriz > 1 || m.rootHoriz > 1) {
        findings.push({ tag, kind: 'page-horizontal-overflow', detail: { content: m.contentHoriz, root: m.rootHoriz, contentScrollWidth: m.contentScrollWidth, contentClientWidth: m.contentClientWidth } });
      }
      if (m.contentVert > 1 && !/^(auto|scroll)$/.test(m.contentScroll.overflowY)) {
        findings.push({ tag, kind: 'content-not-scrollable', detail: m.contentScroll });
      }
      if (m.rootVert > 1) {
        findings.push({ tag, kind: 'root-vertical-overflow', detail: m.rootScroll });
      }
      if (m.rectOverflow.length) findings.push({ tag, kind: 'control-or-card-overflow', detail: m.rectOverflow.slice(0, 12) });
      if (m.textOverflow.length) findings.push({ tag, kind: 'button-text-overflow', detail: m.textOverflow.slice(0, 12) });
      if (m.textNowrapOverflow.length) findings.push({ tag, kind: 'nowrap-text-overflow', detail: m.textNowrapOverflow.slice(0, 12) });
      if (m.controlOverlaps.length) findings.push({ tag, kind: 'control-overlap', detail: m.controlOverlaps.slice(0, 12) });
      for (const row of m.rowHeights) {
        const stackedSound = row.el.indexOf('f7-sound-row') >= 0 && row.cols < 3;
        const stackedScript = row.el.indexOf('f7-script-row') >= 0 && row.cols < 3;
        if (row.el.indexOf('f7-script-row') >= 0 && row.cols < 4) {
          if (stackedScript && row.textareas.some((t) => t.widthRatio < 0.88)) {
            findings.push({ tag, kind: 'stacked-textarea-not-full-width', detail: row });
          }
          continue;
        }
        if (stackedSound) {
          if (row.textareas.some((t) => t.widthRatio < 0.88 || t.height < 96)) {
            findings.push({ tag, kind: 'stacked-textarea-not-full-width', detail: row });
          }
          continue;
        }
        if (row.textareas.some((t) => t.ratio < 0.70)) {
          findings.push({ tag, kind: 'textarea-not-filled-row', detail: row });
        }
      }
      if (mode === 'pane' && width === 280 && view === 'fs-home') {
        await page.screenshot({ path: path.join(shotDir, 'style-audit-' + skin + '-pane-' + width + '-home.png') });
        stats.screenshots++;
      }
      if (mode === 'viewport' && ((width === 1440 && screenshotViews.has(view)) || screenshotAllViewsAt.has(width))) {
        const file = path.join(shotDir, 'style-audit-' + skin + '-' + width + '-' + view.replace('fs-', '') + '.png');
        await page.screenshot({ path: file });
        stats.screenshots++;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Interactive overlays: dialogs, toast/status feedback, tooltip, inbox drawer
// ---------------------------------------------------------------------------
const check = (tag, kind, bad, detail) => {
  stats.checks++;
  if (bad) findings.push({ tag, kind, detail });
};

for (const skin of skins) {
  await setSkin(skin);
  for (const size of [{ w: 1440, h: 900 }, { w: 520, h: 520 }, { w: 360, h: 640 }, { w: 320, h: 520 }, { w: 280, h: 480 }, { w: 1440, h: 280 }]) {
    await page.evaluate(() => { const r = document.getElementById('root'); r.style.width = ''; r.style.flex = ''; });
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.waitForTimeout(70);
    for (const id of ['dlg-flow7-reset', 'dlg-dream', 'dlg-f7-revise']) {
      const res = await page.evaluate((dialogId) => {
        const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
        const dlg = sr.querySelector('#' + dialogId);
        if (dlg.open) dlg.close();
        if (dialogId === 'dlg-dream') {
          sr.querySelector('#dream-root-preview').textContent = 'D:\\DemoProjects\\一个很长很长的外层工作区目录名称\\长项目文件夹名称验证';
          sr.querySelector('#dream-name-input').value = '';
        }
        if (dialogId === 'dlg-f7-revise') {
          sr.querySelector('#f7-revise-title').textContent = '镜头 1 分镜提示词';
          sr.querySelector('#f7-revise-basis').textContent = '上游依据：当前脚本与关键帧提示词';
          sr.querySelector('#f7-revise-existing').value = '中景固定镜头，角色A在夏夜院中缓缓抬起手，玻璃罐里的萤火虫映照侧脸；保留现有台词，只改动作与运镜。'.repeat(8);
          sr.querySelector('#f7-revise-lock').textContent = '只替换这一条；改写前版本自动存入历史，可对比或恢复。';
        }
        dlg.showModal();
        const dr = dlg.getBoundingClientRect();
        const footer = dlg.querySelector(dialogId === 'dlg-dream' ? '.vd-dream-foot' : (dialogId === 'dlg-f7-revise' ? '.f7-revise-foot' : '.f7-reset-foot'));
        const body = dlg.querySelector(dialogId === 'dlg-dream' ? '.vd-dream-body' : (dialogId === 'dlg-f7-revise' ? '.f7-revise-body' : '.f7-reset-body'));
        const bodyCs = getComputedStyle(body);
        const buttons = Array.from(footer.querySelectorAll('button')).filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden';
        });
        const buttonRects = buttons.map((b) => b.getBoundingClientRect());
        const visibleClipped = buttonRects.filter((r) => r.left < dr.left - 1 || r.right > dr.right + 1 || r.top < dr.top - 1 || r.bottom > dr.bottom + 1).length;
        const bodyClipped = body.scrollHeight > body.clientHeight + 1 && !/^(auto|scroll)$/.test(bodyCs.overflowY);
        return {
          dialog: { left: +dr.left.toFixed(1), right: +dr.right.toFixed(1), top: +dr.top.toFixed(1), bottom: +dr.bottom.toFixed(1) },
          viewport: { width: innerWidth, height: innerHeight },
          visibleButtons: buttons.length,
          visibleClipped,
          dialogOverflow: dlg.scrollWidth > dlg.clientWidth + 1 || dlg.scrollHeight > dlg.clientHeight + 1,
          bodyClipped,
          bodyOverflowY: bodyCs.overflowY,
          footerOverflow: footer.scrollWidth > footer.clientWidth + 1
        };
      }, id);
      check('dialog ' + id + ' ' + skin + ' ' + size.w + 'x' + size.h, 'dialog-clipped',
        !(res.visibleButtons > 0 && res.visibleClipped === 0 && !res.dialogOverflow && !res.bodyClipped && !res.footerOverflow &&
          res.dialog.left >= 0 && res.dialog.right <= res.viewport.width + 1 && res.dialog.top >= 0 && res.dialog.bottom <= res.viewport.height + 1),
        res);
      if (skin === 'paper' && ((size.w === 320 && size.h === 520) || (size.w === 360 && size.h === 640))) {
        await page.screenshot({ path: path.join(shotDir, 'style-audit-' + id + '-' + size.w + 'x' + size.h + '.png') });
        stats.screenshots++;
      }
      await page.evaluate((dialogId) => { const d = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#' + dialogId); if (d.open) d.close(); }, id);
      await page.waitForTimeout(40);
    }
  }
}

// Module history bar: the 对比/恢复/全部版本 buttons must fit their row without overflow.
for (const skin of skins) {
  await setSkin(skin);
  await setView('fs-script');
  for (const size of [{ w: 1440, h: 900 }, { w: 520, h: 520 }, { w: 360, h: 640 }, { w: 320, h: 520 }]) {
    await page.evaluate(() => { const r = document.getElementById('root'); r.style.width = ''; r.style.flex = ''; });
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.waitForTimeout(60);
    const res = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const bars = Array.from(sr.querySelectorAll('.f7-hist-bar'));
      const btnTextOverflow = [];
      for (const bar of bars) {
        const br = bar.getBoundingClientRect();
        for (const b of bar.querySelectorAll('button')) {
          const r = b.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.right > br.right + 1.5 || r.left < br.left - 1.5) btnTextOverflow.push((b.textContent || '').trim().slice(0, 20));
        }
      }
      const scriptBar = sr.querySelector('.f7-page-script .f7-hist-bar');
      return {
        bars: bars.length,
        scriptBar: !!scriptBar,
        scriptCompare: !!(scriptBar && scriptBar.querySelector('[data-act="f7-diff-history"]')),
        scriptRestore: !!(scriptBar && scriptBar.querySelector('[data-act="f7-restore-history"]')),
        barOverflow: bars.filter((b) => b.scrollWidth > b.clientWidth + 1).length,
        btnTextOverflow
      };
    });
    check('module history bar ' + skin + ' ' + size.w + 'x' + size.h, 'hist-bar-clipped',
      !(res.scriptBar && res.scriptCompare && res.scriptRestore && res.barOverflow === 0 && res.btnTextOverflow.length === 0), res);
  }
}

// P0 experience dialogs: continuous shot review (incl. A/B) and the history diff panel.
// Seeded with real content so layout assertions exercise the actual markup, not an empty shell.
for (const skin of skins) {
  await setSkin(skin);
  await setView('fs-shot');
  for (const size of [{ w: 1440, h: 900 }, { w: 520, h: 520 }, { w: 360, h: 640 }, { w: 320, h: 520 }]) {
    await page.evaluate(() => { const r = document.getElementById('root'); r.style.width = ''; r.style.flex = ''; });
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.waitForTimeout(70);
    const res = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const dlg = sr.querySelector('#dlg-review');
      if (!dlg) return { missing: true };
      if (dlg.open) dlg.close();
      // Give the review dialog real content: prompt text, nav bar, tools, A/B cells.
      sr.querySelector('#dlg-review-title').textContent = '连续审片 · 镜头 1（1/3）';
      sr.querySelector('#dlg-review-progress').textContent = '已定稿 0/3 镜';
      sr.querySelector('#dlg-review-stage').innerHTML =
        '<div class="f7-rev-player"><video class="dlg-video" controls playsinline preload="none"></video></div>' +
        '<div class="f7-rev-ab">' +
          ['版本 A', '版本 B'].map((n) => '<div class="f7-rev-ab-cell"><div class="f7-rev-ab-head"><b>' + n + '</b><span>镜头1-v2.mp4</span>' +
            '<button type="button" class="btn btn-sm" data-act="f7-select-video">选用这版</button></div>' +
            '<video class="f7-rev-ab-video" controls playsinline preload="none"></video></div>').join('') +
        '</div>';
      sr.querySelector('#dlg-review-meta').innerHTML =
        '<div class="f7-rev-metas"><div class="f7-rev-kv"><span>建议秒数</span><b>5</b></div>' +
        '<div class="f7-rev-kv"><span>当前版本</span><b>镜头1-v2.mp4</b></div>' +
        '<div class="f7-rev-kv"><span>定稿状态</span><b>待审片</b></div></div>' +
        '<div class="f7-rev-prompt-head">分镜提示词</div>' +
        '<pre class="f7-rev-prompt">' + '镜头 1 分镜提示词：夏夜低机位缓慢移动，人物动作连贯，玻璃罐中的萤火虫带来细小亮点，环境声与画面对位。'.repeat(3) + '</pre>';
      sr.querySelector('#dlg-review-bar').innerHTML =
        '<div class="f7-rev-nav"><button type="button" class="btn btn-sm" data-act="f7-review-prev">上一镜</button>' +
        '<button type="button" class="btn btn-sm" data-act="f7-review-next">下一镜</button></div>' +
        '<div class="f7-rev-tools"><button type="button" class="btn btn-sm" data-act="f7-review-ab">A/B 并排对比</button>' +
        '<button type="button" class="btn btn-sm" data-act="f7-review-autonext">播完自动下一镜</button></div>' +
        '<div class="f7-rev-acts"><button type="button" class="btn btn-sm btn-primary" data-act="f7-review-confirm">分镜定稿</button></div>';
      dlg.showModal();
      const dr = dlg.getBoundingClientRect();
      const bar = sr.querySelector('#dlg-review-bar');
      const meta = sr.querySelector('#dlg-review-meta');
      const stage = sr.querySelector('#dlg-review-stage');
      const prompt = sr.querySelector('.f7-rev-prompt');
      const abCells = Array.from(sr.querySelectorAll('.f7-rev-ab-cell'));
      const abOverflow = abCells.filter((c) => c.scrollWidth > c.clientWidth + 1).length;
      // Only the fixed bottom bar must always sit inside the dialog; A/B cells live in the
      // scrollable stage and may legitimately be below the fold.
      const visibleClipped = Array.from(sr.querySelectorAll('#dlg-review-bar button')).filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.left < dr.left - 1 || r.right > dr.right + 1 || r.top < dr.top - 1 || r.bottom > dr.bottom + 1);
      }).length;
      return {
        dialog: { left: +dr.left.toFixed(1), right: +dr.right.toFixed(1), top: +dr.top.toFixed(1), bottom: +dr.bottom.toFixed(1) },
        viewport: { width: innerWidth, height: innerHeight },
        stageScrollY: getComputedStyle(stage).overflowY,
        dialogOverflow: dlg.scrollWidth > dlg.clientWidth + 1 || dlg.scrollHeight > dlg.clientHeight + 1,
        barOverflow: bar.scrollWidth > bar.clientWidth + 1,
        metaOverflow: meta.scrollWidth > meta.clientWidth + 1,
        stageOverflow: stage.scrollWidth > stage.clientWidth + 1,
        promptWraps: prompt ? getComputedStyle(prompt).whiteSpace !== 'nowrap' : false,
        promptOverflow: prompt ? prompt.scrollWidth > prompt.clientWidth + 1 : false,
        abCells: abCells.length,
        abOverflow,
        visibleClipped
      };
    });
    // Readability guard: the review dialog is a dark screening room in every skin, so its
    // prompt panel must keep dark surface + light text (a light page token would render
    // white text on a near-white panel, invisible even though nothing overflows).
    const contrast = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const p = sr.querySelector('.f7-rev-prompt');
      const kv = sr.querySelector('.f7-rev-kv span');
      const lum = (rgb) => {
        const m = /rgba?\(([^)]+)\)/.exec(rgb);
        if (!m) return 0;
        const c = m[1].split(',').slice(0, 3).map((v) => {
          const x = parseFloat(v.trim()) / 255;
          return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const ratio = (a, b) => {
        const la = lum(a), lb = lum(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
      };
      const pcs = getComputedStyle(p);
      const dlgCs = getComputedStyle(sr.querySelector('#dlg-review'));
      const vcs = getComputedStyle(kv);
      // Composite the prompt text color over the dialog surface if the panel is transparent.
      const bg = pcs.backgroundColor === 'rgba(0, 0, 0, 0)' || pcs.backgroundColor === 'transparent' ? dlgCs.backgroundColor : pcs.backgroundColor;
      return {
        promptColor: pcs.color,
        promptBg: bg,
        promptContrast: +ratio(pcs.color, bg).toFixed(2),
        labelColor: vcs.color,
        dialogBg: dlgCs.backgroundColor,
        labelVsDialog: +ratio(vcs.color, dlgCs.backgroundColor).toFixed(2)
      };
    });
    check('review dialog contrast ' + skin + ' ' + size.w + 'x' + size.h, 'review-dialog-unreadable',
      !(contrast.promptContrast >= 4.5 && contrast.labelVsDialog >= 3), contrast);
    check('review dialog ' + skin + ' ' + size.w + 'x' + size.h, 'review-dialog-clipped',
      !(res.missing !== true && res.abCells === 2 && res.abOverflow === 0 && res.visibleClipped === 0 && !res.dialogOverflow && !res.barOverflow &&
        !res.metaOverflow && !res.stageOverflow && /^(auto|scroll)$/.test(res.stageScrollY) && res.promptWraps && !res.promptOverflow &&
        res.dialog.left >= 0 && res.dialog.right <= res.viewport.width + 1 && res.dialog.top >= 0 && res.dialog.bottom <= res.viewport.height + 1),
      res);
    if (skin === 'paper' && (size.w === 1440 || size.w === 360)) {
      await page.screenshot({ path: path.join(shotDir, 'style-audit-dlg-review-' + skin + '-' + size.w + 'x' + size.h + '.png') });
      stats.screenshots++;
    }
    await page.evaluate(() => { const d = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-review'); if (d.open) d.close(); });
    await page.waitForTimeout(40);
  }
}

// History diff dialog with long lines (the diff view must scroll, never clip).
for (const skin of skins) {
  await setSkin(skin);
  for (const size of [{ w: 1440, h: 900 }, { w: 520, h: 520 }, { w: 360, h: 640 }]) {
    await page.evaluate(() => { const r = document.getElementById('root'); r.style.width = ''; r.style.flex = ''; });
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.waitForTimeout(60);
    const res = await page.evaluate(() => {
      const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
      const dlg = sr.querySelector('#dlg-diff');
      if (!dlg) return { missing: true };
      if (dlg.open) dlg.close();
      sr.querySelector('#dlg-diff-title').textContent = '对比：分镜（上一版 → 当前）';
      sr.querySelector('#dlg-diff-summary').textContent = '+2 行 / −1 行';
      const rows = [];
      for (let i = 0; i < 40; i++) rows.push('<div class="f7-diff-row is-' + (i % 3 === 0 ? 'add' : (i % 3 === 1 ? 'del' : 'same')) + '"><span class="f7-diff-mark">' + (i % 3 === 0 ? '+' : (i % 3 === 1 ? '−' : ' ')) + '</span><span class="f7-diff-text">镜头 1 分镜提示词：夏夜低机位缓慢移动，人物动作连贯，玻璃罐中的萤火虫带来细小亮点，环境声与画面对位，第 ' + (i + 1) + ' 行。</span></div>');
      sr.querySelector('#dlg-diff-body').innerHTML = rows.join('');
      sr.querySelector('#dlg-diff-actions').innerHTML = '<button type="button" class="btn btn-sm" data-act="f7-restore-history">恢复这一版</button><button type="button" class="btn btn-sm" data-close-dlg="dlg-diff">关闭 Esc</button>';
      dlg.showModal();
      const dr = dlg.getBoundingClientRect();
      const body = sr.querySelector('#dlg-diff-body');
      const actions = sr.querySelector('#dlg-diff-actions');
      const bodyCs = getComputedStyle(body);
      return {
        dialog: { left: +dr.left.toFixed(1), right: +dr.right.toFixed(1), top: +dr.top.toFixed(1), bottom: +dr.bottom.toFixed(1) },
        viewport: { width: innerWidth, height: innerHeight },
        rows: sr.querySelectorAll('.f7-diff-row').length,
        bodyScrollable: /^(auto|scroll)$/.test(bodyCs.overflowY),
        bodyOverflow: body.scrollWidth > body.clientWidth + 1,
        rowOverflow: Array.from(sr.querySelectorAll('.f7-diff-row')).filter((r) => r.scrollWidth > r.clientWidth + 1).length,
        actionsOverflow: actions.scrollWidth > actions.clientWidth + 1,
        dialogOverflow: dlg.scrollWidth > dlg.clientWidth + 1
      };
    });
    check('diff dialog ' + skin + ' ' + size.w + 'x' + size.h, 'diff-dialog-clipped',
      !(res.missing !== true && res.rows === 40 && res.bodyScrollable && !res.bodyOverflow && res.rowOverflow === 0 && !res.actionsOverflow && !res.dialogOverflow &&
        res.dialog.left >= 0 && res.dialog.right <= res.viewport.width + 1 && res.dialog.top >= 0 && res.dialog.bottom <= res.viewport.height + 1),
      res);
    if (skin === 'paper' && size.w === 1440) {
      await page.screenshot({ path: path.join(shotDir, 'style-audit-dlg-diff-' + skin + '-' + size.w + 'x' + size.h + '.png') });
      stats.screenshots++;
    }
    await page.evaluate(() => { const d = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#dlg-diff'); if (d.open) d.close(); });
    await page.waitForTimeout(40);
  }
}

// Toast and status pill must be anchored to the workbench root, not the browser window.
for (const width of [938, 520, 360, 280]) {
  await resetWidthMode('pane', width);
  await setSkin('paper');
  await setView('fs-script');
  const res = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const root = sr.querySelector('.vs-root');
    const wrap = sr.querySelector('#toast-wrap');
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = '已复制到剪贴板，可直接粘贴到外部平台';
    wrap.appendChild(toast);
    const pill = document.createElement('div');
    pill.className = 'f7-status-pill';
    pill.textContent = '正在复制素材到项目目录（1/1）… 源文件不会被改动';
    root.appendChild(pill);
    const rr = root.getBoundingClientRect(), tr = toast.getBoundingClientRect(), pr = pill.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    const snap = {
      root: { left: +rr.left.toFixed(1), right: +rr.right.toFixed(1), top: +rr.top.toFixed(1), bottom: +rr.bottom.toFixed(1) },
      toast: { left: +tr.left.toFixed(1), right: +tr.right.toFixed(1), top: +tr.top.toFixed(1), bottom: +tr.bottom.toFixed(1), wrapLeft: +wr.left.toFixed(1), wrapRight: +wr.right.toFixed(1) },
      pill: { left: +pr.left.toFixed(1), right: +pr.right.toFixed(1), top: +pr.top.toFixed(1), bottom: +pr.bottom.toFixed(1) }
    };
    toast.remove(); pill.remove();
    return snap;
  });
  check('root-anchored feedback pane@' + width, 'feedback-outside-workbench',
    !(res.toast.left >= res.root.left - 1 && res.toast.right <= res.root.right + 1 && res.toast.top >= res.root.top - 1 && res.toast.bottom <= res.root.bottom + 1 &&
      res.pill.left >= res.root.left - 1 && res.pill.right <= res.root.right + 1 && res.pill.top >= res.root.top - 1 && res.pill.bottom <= res.root.bottom + 1),
    res);
}

// Open inbox + toast at a narrow pane: the toast must stay clear of the drawer.
await resetWidthMode('pane', 938);
await setSkin('paper');
await setView('fs-script');
await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-pills .f7-inbox-top-btn').click());
await page.waitForSelector('.vs-root .f7-inbox-drawer', { timeout: 5000 });
await page.waitForTimeout(350);
const inboxToastRes = await page.evaluate(() => {
  const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
  const root = sr.querySelector('.vs-root');
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = '已复制到剪贴板，可直接粘贴到外部平台';
  sr.querySelector('#toast-wrap').appendChild(toast);
  const rr = root.getBoundingClientRect(), tr = toast.getBoundingClientRect(), dr = sr.querySelector('.f7-inbox-drawer').getBoundingClientRect();
  const snap = {
    root: { left: +rr.left.toFixed(1), right: +rr.right.toFixed(1) },
    toast: { left: +tr.left.toFixed(1), right: +tr.right.toFixed(1), top: +tr.top.toFixed(1), bottom: +tr.bottom.toFixed(1) },
    drawer: { left: +dr.left.toFixed(1), top: +dr.top.toFixed(1), bottom: +dr.bottom.toFixed(1) }
  };
  toast.remove();
  return snap;
});
check('inbox-open toast avoids drawer pane@938', 'inbox-toast-overlap',
  !(inboxToastRes.toast.right <= inboxToastRes.drawer.left + 2 && inboxToastRes.toast.left >= inboxToastRes.root.left - 1 && inboxToastRes.toast.right <= inboxToastRes.root.right + 1),
  inboxToastRes);
await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-pills .f7-inbox-top-btn').click());
await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'), null, { timeout: 5000 });

// Folder structure tooltip must stay inside a narrow pane and wrap long tree descriptions.
for (const width of [520, 380, 320, 280]) {
  await resetWidthMode('pane', width);
  await setSkin('paper');
  await setView('fs-script');
  await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#btn-folder-pick-help').click());
  await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#folder-pick-tip').hidden, null, { timeout: 3000 });
  const res = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const root = sr.querySelector('.vs-root');
    const tip = sr.querySelector('#folder-pick-tip');
    const rr = root.getBoundingClientRect(), tr = tip.getBoundingClientRect();
    const whats = Array.from(tip.querySelectorAll('.fpt-what')).map((el) => ({ text: el.textContent, sw: el.scrollWidth, cw: el.clientWidth, rectW: +el.getBoundingClientRect().width.toFixed(1) }));
    return {
      root: { left: +rr.left.toFixed(1), right: +rr.right.toFixed(1), top: +rr.top.toFixed(1), bottom: +rr.bottom.toFixed(1) },
      tip: { left: +tr.left.toFixed(1), right: +tr.right.toFixed(1), top: +tr.top.toFixed(1), bottom: +tr.bottom.toFixed(1) },
      tipOverflow: tip.scrollWidth > tip.clientWidth + 1,
      whats
    };
  });
  check('folder tip pane@' + width, 'folder-tip-clipped',
    !(res.tip.left >= res.root.left - 1 && res.tip.right <= res.root.right + 1 && res.tip.top >= res.root.top - 1 && res.tip.bottom <= res.root.bottom + 1 &&
      !res.tipOverflow && res.whats.every((w) => w.sw <= w.cw + 1)),
    res);
  await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#btn-folder-pick-help').click());
  await page.waitForTimeout(40);
}

// Inbox item layout at narrow drawer widths: body/selector must retain usable width and never cover ×.
for (const width of [380, 320, 280]) {
  await resetWidthMode('pane', width);
  await setSkin('paper');
  await setView('fs-script');
  await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-pills .f7-inbox-top-btn').click());
  await page.waitForSelector('.f7-inbox-drawer', { timeout: 5000 });
  await page.waitForTimeout(350);
  const res = await page.evaluate(() => {
    const sr = document.querySelector('[data-dsh-video-workbench]').shadowRoot;
    const drawer = sr.querySelector('.f7-inbox-drawer');
    const list = drawer.querySelector('.f7-inbox-list');
    list.innerHTML = '<article class="f7-inbox-item" data-audit-item="1">' +
      '<button type="button" class="f7-inbox-thumb is-video"><span>▶</span></button>' +
      '<div class="f7-inbox-body">' +
        '<div class="f7-inbox-name">jimeng-20261223-a-very-long-unmatched-audio-or-video-name.mp4</div>' +
        '<div class="f7-inbox-meta">2.4 MB · 4.20s · 1280×720 · <span class="f7-inbox-loc">已存于 素材收件箱/</span></div>' +
        '<div class="f7-inbox-reason"><span class="f7-inbox-conf is-low">待认领（仍在 素材收件箱/）</span></div>' +
        '<select class="f7-input f7-inbox-select"><option>待认领（选择归属…）</option><option>镜头 1 · 分镜视频</option></select>' +
        '<div class="f7-inbox-warns"><span>画幅 9:16 与全局设定 16:9 不一致</span></div>' +
      '</div><button type="button" class="f7-inbox-remove" aria-label="移除">×</button></article>';
    const item = list.querySelector('.f7-inbox-item');
    const body = item.querySelector('.f7-inbox-body');
    const sel = item.querySelector('select');
    const rem = item.querySelector('.f7-inbox-remove');
    const ir = item.getBoundingClientRect(), br = body.getBoundingClientRect(), srSel = sel.getBoundingClientRect(), rr = rem.getBoundingClientRect(), dr = drawer.getBoundingClientRect();
    const loc = item.querySelector('.f7-inbox-loc');
    return {
      drawer: { left: +dr.left.toFixed(1), right: +dr.right.toFixed(1), width: +dr.width.toFixed(1) },
      item: { left: +ir.left.toFixed(1), right: +ir.right.toFixed(1), width: +ir.width.toFixed(1), overflowX: item.scrollWidth - item.clientWidth },
      body: { left: +br.left.toFixed(1), right: +br.right.toFixed(1), top: +br.top.toFixed(1), bottom: +br.bottom.toFixed(1), width: +br.width.toFixed(1) },
      select: { left: +srSel.left.toFixed(1), right: +srSel.right.toFixed(1), width: +srSel.width.toFixed(1) },
      remove: { left: +rr.left.toFixed(1), right: +rr.right.toFixed(1), top: +rr.top.toFixed(1), bottom: +rr.bottom.toFixed(1) },
      loc: { sw: loc.scrollWidth, cw: loc.clientWidth, rectW: +loc.getBoundingClientRect().width.toFixed(1) },
      drawerOverflow: drawer.scrollWidth - drawer.clientWidth,
      listOverflow: list.scrollWidth - list.clientWidth
    };
  });
  check('inbox narrow pane@' + width, 'inbox-item-squeezed',
    !(res.item.overflowX <= 1 && res.drawerOverflow <= 1 && res.listOverflow <= 1 &&
      res.body.width >= 150 && res.select.right <= res.body.right + 1 &&
      (res.body.right <= res.remove.left + 1 || res.body.top >= res.remove.bottom - 1) &&
      res.loc.rectW <= res.body.width + 1),
    res);
  await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#project-pills .f7-inbox-top-btn').click());
  await page.waitForFunction(() => !document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.f7-inbox-drawer'), null, { timeout: 5000 });
  await page.waitForTimeout(60);
}

await browser.close();
await new Promise((resolve) => server.close(resolve));

const report = { generatedAt: new Date().toISOString(), stats, consoleErrors, pageErrors, findings };
const reportFile = path.join(shotDir, 'style-audit-report.json');
fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));

console.log('style audit: ' + stats.checks + ' skin/width/view states, ' + stats.rows + ' table/sound rows, ' + stats.screenshots + ' screenshots');
console.log('console errors: ' + consoleErrors.length + ', page errors: ' + pageErrors.length + ', findings: ' + findings.length);
const byKind = {};
for (const f of findings) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
console.log('by kind:', JSON.stringify(byKind));
for (const f of findings.slice(0, 18)) {
  console.log('\n' + f.kind + ' :: ' + f.tag);
  console.log(JSON.stringify(f.detail).slice(0, 1200));
}
console.log('\nreport: ' + reportFile);
if (consoleErrors.length) console.log('console:', consoleErrors.slice(0, 5));
if (pageErrors.length) console.log('page:', pageErrors.slice(0, 5));
process.exitCode = findings.length || consoleErrors.length || pageErrors.length ? 1 : 0;
