#!/usr/bin/env node
/**
 * Build the DSH Client bundle for dsh-video-workbench.
 *
 * Inputs (workspace root):
 *   prototype.js   – the verified workbench prototype runtime (all data included)
 *   prototype.css  – its styles
 * Inputs (plugin/src):
 *   shell.html     – in-panel DOM skeleton (dialogs, topbar, content seat)
 *   extra.css      – shadow-DOM integration + three skins + settings styles
 *
 * Output:
 *   lib/client.js  – window.__ModuleLoader__.load({ id: 'dsh-video-workbench', factory })
 *
 * The transform is asserted: if the upstream prototype changes shape, the build fails
 * loudly instead of silently shipping a broken client.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..');
const workspace = path.resolve(pluginDir, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package.json'), 'utf8'));

function read(p) { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); }
function ok(cond, msg) { if (!cond) throw new Error('[build] ' + msg); }
function replaceOnce(src, from, to, label) {
  const i = src.indexOf(from);
  ok(i >= 0, 'replaceOnce not found: ' + (label || from.slice(0, 80)));
  ok(src.indexOf(from, i + from.length) === -1, 'replaceOnce not unique: ' + (label || from.slice(0, 80)));
  return src.slice(0, i) + to + src.slice(i + from.length);
}
function replaceCount(src, from, to, expected, label) {
  const count = src.split(from).length - 1;
  ok(count === expected, 'replaceCount ' + (label || from.slice(0, 60)) + ': got ' + count + ', expected ' + expected);
  return src.split(from).join(to);
}

// Workbench-wide font size +2px: bump every px font-size (and fixed px line-height) in CSS & inline styles.
function bumpPxSizes(src, delta) {
  return src
    .replace(/font-size(\s*:\s*)(\d+(?:\.\d+)?)px/gi, function (m, sep, n) {
      return 'font-size' + sep + (Math.round((parseFloat(n) + delta) * 10) / 10) + 'px';
    })
    .replace(/line-height(\s*:\s*)(\d+(?:\.\d+)?)px/gi, function (m, sep, n) {
      return 'line-height' + sep + (Math.round((parseFloat(n) + delta) * 10) / 10) + 'px';
    });
}

// ---------------------------------------------------------------------------
// 1. CSS: scope the prototype stylesheet to .vs-root (Shadow DOM)
// ---------------------------------------------------------------------------
const protoCss = read(path.join(workspace, 'prototype.css'));
const extraCss = read(path.join(pluginDir, 'src', 'extra.css'));
const flow7Css = read(path.join(pluginDir, 'src', 'flow7.css'));
const fontCss = read(path.join(pluginDir, 'src', 'lxgw-wenkai-screen.css'));
let css = protoCss;
css = replaceOnce(css,
  'html, body { margin: 0; padding: 0; }\nbody {',
  '.vs-root { margin: 0; padding: 0; }\n.vs-root {',
  'css body/html rules');
ok((css.match(/:root\s*\{/g) || []).length === 1, 'expected exactly one :root block in prototype.css');
css = css.replace(/(^|\n):root\s*\{/, '$1.vs-root {');
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
ok(!/(^|\n)\s*(html|body)[\s.{:]/.test(cssNoComments), 'prototype.css still contains an unscoped body/html selector');
css = css + '\n' + extraCss;
css = css + '\n' + flow7Css;
css = bumpPxSizes(css, 2);
// Fixed-height transition capsule gets matching vertical breathing room after +2px font bump
css += '\n.vs-root .tl-trans { height: 22px; line-height: 20px; }\n';

// ---------------------------------------------------------------------------
// 2. Runtime: turn prototype.js IIFE into bootWorkbench(root, bridge, initial)
// ---------------------------------------------------------------------------
const protoJs = read(path.join(workspace, 'prototype.js'));
const startToken = "(function () {\n  'use strict';";
const startIdx = protoJs.indexOf(startToken);
ok(startIdx >= 0, 'prototype.js IIFE start not found');
const bodyStart = startIdx + startToken.length;
const endIdx = protoJs.lastIndexOf('})();');
ok(endIdx > bodyStart, 'prototype.js IIFE end not found');
let body = protoJs.slice(bodyStart, endIdx);

// --- DOM global -> scoped root ---
body = replaceCount(body, 'document.getElementById(', 'byId(', 22, 'getElementById');
body = replaceCount(body, 'document.querySelectorAll(', 'root.querySelectorAll(', 5, 'querySelectorAll');
body = replaceCount(body, 'document.querySelector(', 'root.querySelector(', 2, 'querySelector');
body = replaceCount(body, 'document.addEventListener(', 'root.addEventListener(', 3, 'addEventListener');
// Keep document.createElement (download helper) as-is.
body = replaceOnce(body, "    document.documentElement.setAttribute('data-theme', state.theme);\n", '', 'remove documentElement data-theme');
body = body.replace(/[ \t]*byId\('btn-theme'\)\.textContent = [^\n]*\n/, '');
ok(!body.includes("byId('btn-theme').textContent"), 'btn-theme textContent line should be removed');
const themeClickRe = /[ \t]*byId\('btn-theme'\)\.addEventListener\('click', function \(\) \{[\s\S]*?\n  \}\);\n/;
ok(themeClickRe.test(body), 'btn-theme click listener block not found');
body = body.replace(themeClickRe, '');
ok(!body.includes('btn-theme'), 'btn-theme references should be gone (theme is replaced by 3 skins)');

// --- state.skin ---
body = replaceOnce(body,
  "    theme: 'light',\n    showMetaphorDemo: false,",
  "    theme: 'light',\n    skin: 'paper',\n    showMetaphorDemo: false,",
  'state.skin literal');

// --- ASSETS base becomes our Host route ---
body = replaceOnce(body,
  "const ASSETS = './prototype-assets/';",
  "const ASSETS = '/video-workbench/assets/';",
  'ASSETS base path');

// Route every asset concatenation through mediaUrl() so local-folder URLs (starting with /) pass through unchanged.
const asRe = /ASSETS \+ ([a-zA-Z0-9_.]+|\([^)]*\))/g;
const asMatches = body.match(asRe) || [];
ok(asMatches.length === 19, 'expected 19 ASSETS + occurrences, got ' + asMatches.length);
body = body.replace(asRe, 'mediaUrl($1)');
ok(!body.includes('ASSETS +'), 'leftover ASSETS + concatenation');

// --- External (local folder) project support in prototype renderers ---
body = replaceOnce(body,
  '  function findRole(pid, roleId) {\n    const p = state.projects[pid];',
  '  function findRole(pid, roleId) {\n    const p = state.projects[pid];\n    if (!p) return { name: roleId, short: roleId, img: \'\', id: roleId };',
  'findRole guard missing project');

body = replaceOnce(body,
  '  function buildImagePrompt(p, s) {\n',
  '  function buildImagePrompt(p, s) {\n' +
  '    if (p.external) {\n' +
  '      const roleTxt = (s.roles || []).map(function (r) { return findRole(p.id, r).name; }).join(\'、\');\n' +
  '      return (s.shotSize || \'\') + (roleTxt ? \'，\' + roleTxt : \'\') + \'，\' + s.desc + \'，\' + (p.styleTags || []).slice(0, 4).join(\'，\') + (p.targetAspect ? \'，\' + p.targetAspect + \' 画幅\' : \'\');\n' +
  '    }\n',
  'buildImagePrompt external branch');

body = replaceOnce(body,
  "  function initMapSlots(pid) {\n    const p = state.projects[pid];",
  "  function initMapSlots(pid) {\n    const p = state.projects[pid];\n" +
  "    if (p && p.external) {\n" +
  "      state.mapSlots = [];\n" +
  "      (p.chars || []).slice(0, 2).forEach(function (c, i) { if (c.img) state.mapSlots.push({ key: 'c' + i, roleId: c.id, kind: 'role', label: '角色 · ' + c.name, short: '角色', img: c.img }); });\n" +
  "      if (p.sceneAsset && p.sceneAsset.img) state.mapSlots.push({ key: 'sc', kind: 'scene', label: p.sceneAsset.name, short: '场景', img: p.sceneAsset.img });\n" +
  "      return;\n" +
  "    }",
  'initMapSlots external branch');

body = replaceOnce(body,
  "  function candidateDataFor(shot) {\n    const p = curP();",
  "  function candidateDataFor(shot) {\n    const p = curP();\n" +
  "    if (p.external) {\n" +
  "      const kfCands = []; const seenImg = {};\n" +
  "      const pushC = function (img, tag, note) { if (img && !seenImg[img]) { seenImg[img] = true; kfCands.push({ id: 'kf-' + kfCands.length, img: img, tag: tag, note: note }); } };\n" +
  "      (shot.extraKfs || []).forEach(function (k) { pushC(k.img, '关键帧 · ' + k.label, '来自项目文件夹的真实关键帧'); });\n" +
  "      pushC(shot.poster || shot.kfFirst, '当前镜头封面帧', '本镜选用封面 / 首帧图片');\n" +
  "      if (!kfCands.length && p.sceneAsset && p.sceneAsset.img) pushC(p.sceneAsset.img, '项目场景参考图', '文件夹内的参考图（非本镜专属关键帧）');\n" +
  "      if (p.chars && p.chars[0]) pushC(p.chars[0].img, '角色参考底图', '定妆照：负责人物外貌锚点');\n" +
  "      return { kfCands: kfCands };\n" +
  "    }",
  'candidateDataFor external branch');

body = replaceCount(body,
  'shot.kfFirst || shot.poster || p.chars[0].img',
  "shot.kfFirst || shot.poster || (p.chars[0] && p.chars[0].img) || (p.sceneAsset && p.sceneAsset.img) || ''",
  2, 'guard p.chars[0] in renderStudio');

body = replaceOnce(body,
  "const lastImg = shot.kfLast || (p.id === 'xmas' ? 'xmas-kf-1-2.jpg' : 'su-kf-5-2.jpg');",
  "const lastImg = shot.kfLast || (p.external ? firstImg : (p.id === 'xmas' ? 'xmas-kf-1-2.jpg' : 'su-kf-5-2.jpg'));",
  'lastImg fallback for external');

body = replaceOnce(body,
  "        p.shots = clone(p.initialShots);\n        p.shotPrompts = {};\n        f.charPrompts = 'draft';\n        f.storyboard = 'draft';\n        f.shotPrompts = 'todo';",
  "        if (!p.external) p.shots = clone(p.initialShots);\n        p.shotPrompts = p.external ? buildShotPrompts(p) : {};\n        f.charPrompts = 'draft';\n        if (!p.external) f.storyboard = 'draft';\n        f.shotPrompts = p.external ? 'draft' : 'todo';",
  'step2 keeps external storyboard intact');

body = replaceOnce(body,
  '      state.selectedShotIdx = 3;',
  '      state.selectedShotIdx = Math.min(3, Math.max(0, (curP().shots || []).length - 1));',
  'selectedShotIdx on project switch');

body = replaceOnce(body,
  "byId('project-select').value = state.projectId;",
  "syncProjectSelectOptions();\n    const __vsProjSel = byId('project-select');\n    __vsProjSel.value = state.projects[state.projectId] ? state.projectId : '';\n    // Outer workspace active (not a project option): show its explicit placeholder.\n    if (__vsProjSel.value !== state.projectId) __vsProjSel.value = '';",
  'sync external options in project-select');

// The top path chip / layout tag were removed from the shell; drop the prototype's writes to them.
body = replaceOnce(body,
  "    if (__vsProjSel.value !== state.projectId) __vsProjSel.value = '';\n    byId('project-path').textContent = p.dir;\n    byId('layout-tag').textContent = p.layoutTag;\n    byId('layout-tag').title = p.folderHint;",
  "    if (__vsProjSel.value !== state.projectId) __vsProjSel.value = '';",
  'drop removed path chip / layout tag writes');

// Remember the last real local project so a restart never falls back to a built-in demo snapshot.
body = replaceOnce(body,
  "    if (t.id === 'project-select') {\n      state.projectId = t.value;",
  "    if (t.id === 'project-select') {\n      if (!t.value) return;\n      state.projectId = t.value;\n      if (vsIsLocalProject(t.value) && !vsIsWorkspaceContainer(t.value)) state.lastLocalProjectId = t.value;",
  'remember last local project on dropdown switch');

body = replaceOnce(body,
  "      case 'export-md': exportMarkdown(); break;\n      default: break;",
  "      case 'export-md': exportMarkdown(); break;\n" +
  "      case 'set-filter': {\n" +
  "        state.boardFilter = btn.getAttribute('data-filter') || 'all';\n" +
  "        state.view = 'board';\n" +
  "        renderAll();\n" +
  "        break;\n" +
  "      }\n" +
  "      case 'folder-native-pick': runNativeFolderPick(btn); break;\n" +
  "      case 'start-dream': openDreamDialog(); break;\n" +
  "      case 'play-output': playOutputVideo(btn.getAttribute('data-src') || '', btn.getAttribute('data-title') || '成片预览'); break;\n" +
  "      default: break;",
  'folder + set-filter click cases');

// --- Never boot into the bundled demo snapshots; wait for a real folder selection ---
body = replaceOnce(body,
  "  const state = {\n    projectId: 'xmas',\n",
  "  const state = {\n    projectId: '',\n",
  'empty default projectId');
body = replaceOnce(body,
  "  function BASE_PROJECTS_KEYS() {\n    Object.keys(BASE_PROJECTS).forEach(function (k) {\n      const p = clone(BASE_PROJECTS[k]);\n      p.initialShots = clone(p.shots);\n      p.initialScriptText = p.scriptText;\n      state.projects[k] = p;\n      resetFlow(p);\n    });\n    initMapSlots('xmas');\n  }",
  "  function BASE_PROJECTS_KEYS() {\n    // Deliberately empty: the bundled demo snapshots (xmas / su) are NOT loaded into state.projects.\n    // A fresh launch waits for the user to select a real local folder and never offers fake projects.\n  }",
  'built-in demo snapshots not loaded by default');

// --- renderChrome sets data-skin ---
body = replaceOnce(body,
  'function renderChrome() {\n',
  "function renderChrome() {\n    root.setAttribute('data-skin', state.skin || 'paper');\n",
  'renderChrome data-skin');

// --- renderAll guard + bridge.onChange hook ---
body = replaceOnce(body,
  'function renderAll(opts) {\n',
  'function renderAll(opts) {\n    if (root.__vsDestroyed) return;\n',
  'renderAll destroyed guard');
const renderAllTail = "    } else {\n      el.scrollTop = prevTop;\n    }\n  }";
ok(body.split(renderAllTail).length - 1 === 1, 'renderAll tail should be unique');
body = replaceOnce(body, renderAllTail,
  "    } else {\n      el.scrollTop = prevTop;\n    }\n    renderSkinExtras();\n    if (bridge && typeof bridge.onChange === 'function') bridge.onChange();\n  }",
  'renderAll bridge.onChange');

// --- cut the browser-only hash bootstrap at the bottom ---
const initMarker = '// 初始化（支持 #view=assets&project=su&theme=light 直达指定演示视图）';
const initIdx = body.indexOf(initMarker);
ok(initIdx > 0, 'prototype init marker not found');
body = body.slice(0, initIdx).trimEnd();

// --- append SKINS (the chooser lives in the DSH plugin settings panel) ---
const runtimePrelude = `
  // ---------- DSH plugin: three skins (chooser is in DSH plugin settings) ----------
  const SKINS = [
    { id: 'paper', name: '晨光纸白', en: 'Luminous Light', tone: '浅色 · 暖白纸感', desc: '暖白纸感底、纯白大圆角卡片与橙红点缀——干净克制的日常工作台，长时间整理剧本与分镜最耐看。' },
    { id: 'handmade', name: '手作手帐', en: 'Handmade Journal', tone: '暖纸 · 手帐拼贴', desc: '旧纸肌理、楷体墨字与砖红批注——像把分镜贴进一本导演的手作剪贴本，适合找灵感时翻看。' },
    { id: 'studio', name: '暗场剪辑台', en: 'Dark Studio', tone: '深色 · 专业剪辑台', desc: '石墨黑放映室底、琥珀橙播放头与等宽时间码——深夜审片不刺眼，专业剪辑台的利落气质。' }
  ];

  // ---------- DSH plugin: handmade journal / dark studio skins (structure + extras) ----------
  function vsTc(sec) {
    const fr = Math.round((Number(sec) || 0) * 24);
    const f = fr % 24, s = Math.floor(fr / 24) % 60, m = Math.floor(fr / 1440) % 60, h = Math.floor(fr / 86400);
    return [h, m, s, f].map(function (n) { return String(n).padStart(2, '0'); }).join(':');
  }

  function skinCounts(p) {
    const c = { approved: 0, review: 0, trim: 0, missing: 0 };
    p.shots.forEach(function (s) { c[s.status] = (c[s.status] || 0) + 1; });
    return c;
  }

  function skinFilterHtml(p) {
    const defs = [
      { key: 'all', label: '全部' },
      { key: 'approved', label: '已通过' },
      { key: 'review', label: '待审片' },
      { key: 'trim', label: '需裁剪对轴' },
      { key: 'missing', label: '待生成' }
    ];
    const c = skinCounts(p); c.all = p.shots.length;
    const cur = state.boardFilter || 'all';
    return '<div class="vs-sk-filter" role="group" aria-label="按镜头状态筛选">' + defs.filter(function (d) { return d.key === 'all' || c[d.key]; }).map(function (d) {
      return '<button type="button" class="vs-sk-chip' + (cur === d.key ? ' active' : '') + '" data-act="set-filter" data-filter="' + d.key + '" aria-pressed="' + (cur === d.key ? 'true' : 'false') + '">' +
        (d.key === 'all' ? '' : '<i class="vs-sk-dot"></i>') + d.label + '<b>' + (c[d.key] || 0) + '</b></button>';
    }).join('') + '</div>';
  }

  function buildHandmadeNotes(p) {
    const c0 = p.chars[0] || null;
    const tags = (p.styleTags || []).slice(0, 3).join(' / ');
    const c = skinCounts(p);
    let h = '<div class="hw-note"><span class="hw-tape"></span><div class="hw-note-k">主题</div>' +
      '<div class="hw-theme">《' + esc(p.name) + '》</div>' +
      '<div class="hw-kw">关键词：' + esc(tags) + '</div>' +
      '<div class="hw-dir">' + esc(p.dir) + '</div>' +
      '<button type="button" class="hw-mood-btn" data-act="nav-view" data-view="assets">moodboard</button></div>';
    h += '<div class="hw-note"><span class="hw-tape"></span><div class="hw-note-k">镜头概览</div>' +
      '<ul class="hw-check-list">' +
      '<li><span>✓ 已通过</span><b>' + c.approved + '</b></li>' +
      '<li><span>○ 待审片</span><b>' + c.review + '</b></li>' +
      '<li><span>△ 需裁剪对轴</span><b>' + c.trim + '</b></li>' +
      '<li><span>· 待生成</span><b>' + c.missing + '</b></li>' +
      '</ul></div>';
    h += '<div class="hw-note hw-note-art"><span class="hw-tape"></span><div class="hw-note-k">画风备注</div><p>' + esc(p.styleTextMismatch || '文字风格词与真实参考图并列核对。') + '</p></div>';
    if (c0 && c0.img) h += '<div class="hw-polaroid"><span class="hw-tape"></span><img src="' + esc(mediaUrl(c0.img)) + '" alt="' + esc(c0.name) + ' 定妆参考"><div class="hw-pola-cap">' + esc(c0.name) + ' · 定妆参考</div></div>';
    return h;
  }

  function buildHandmadeDock(p) {
    const clips = p.shots.map(function (s, i) {
      const dur = s.actualDur || s.dur || 4;
      const sm = statusMeta(s.status);
      return '<button type="button" class="hd-clip' + (i === state.selectedShotIdx ? ' is-current' : '') + '" data-act="select-shot" data-idx="' + i + '" style="flex-grow:' + dur + '" title="镜头 ' + esc(s.label) + ' · ' + dur + 's">' +
        (s.poster ? '<img src="' + esc(mediaUrl(s.poster)) + '" alt="">' : '') +
        '<span class="hd-clip-label">' + esc(s.label) + ' · ' + (s.actualDur ? Number(s.actualDur).toFixed(2) : s.dur) + 's</span>' +
        '<i class="hd-clip-dot ' + sm.dot + '"></i></button>';
    }).join('');
    return '<div class="vs-hdock"><div class="hd-film"><div class="hd-clips">' + clips + '</div></div>' +
      '<div class="hd-acts"><span class="hd-act hd-act-left">开场（场景建立）</span><span class="hd-act hd-act-right">结尾（情感释放）</span></div></div>';
  }

  function buildStudioDock(p) {
    const total = Math.max(0.01, p.shots.reduce(function (a, s) { return a + (s.actualDur || s.dur || 4); }, 0));
    let acc = 0, ruler = '', clips = '';
    for (let t = 0; t < total; t += 5) {
      ruler += '<span class="sd-tick" style="left:' + ((t / total) * 100).toFixed(2) + '%">' + vsTc(t) + '</span>';
    }
    p.shots.forEach(function (s, i) {
      const dur = s.actualDur || s.dur || 4;
      acc += dur;
      clips += '<button type="button" class="sd-clip' + (i === state.selectedShotIdx ? ' is-current' : '') + '" data-act="select-shot" data-idx="' + i + '" style="flex-grow:' + dur + '" title="镜头 ' + esc(s.label) + ' · ' + vsTc(acc) + '">' +
        (s.poster ? '<img src="' + esc(mediaUrl(s.poster)) + '" alt="">' : '') +
        '<span class="sd-clip-label">镜头 ' + esc(s.label) + '</span>' +
        '<span class="sd-clip-tc">' + vsTc(acc) + '</span></button>';
    });
    let selStart = 0;
    for (let i = 0; i < state.selectedShotIdx && i < p.shots.length; i++) selStart += p.shots[i].actualDur || p.shots[i].dur || 4;
    const sel = p.shots[state.selectedShotIdx] || p.shots[0] || {};
    const c = skinCounts(p);
    const pending = (c.review || 0) + (c.trim || 0);
    const warnText = pending ? '有 ' + c.review + ' 个待审片、' + c.trim + ' 个需裁剪对轴，请在发布前确认所有镜头状态。' : '当前没有待处理的镜头。';
    const nextFilter = c.review ? 'review' : 'trim';
    return '<div class="vs-sdock">' +
      '<div class="sd-tlm"><div class="sd-ruler">' + ruler + '</div>' +
      '<div class="sd-clips">' + clips + '<span class="sd-playhead" style="left:' + ((selStart / total) * 100).toFixed(2) + '%"></span></div></div>' +
      '<div class="sd-transport">' +
        '<div class="sd-tp-left">' +
          '<button type="button" class="sd-tp-btn" data-act="prev-shot" aria-label="上一镜" title="上一镜">⏮</button>' +
          '<button type="button" class="sd-tp-btn" data-act="play-shot-media" data-idx="' + state.selectedShotIdx + '" aria-label="预览当前镜头" title="预览当前镜头">' + ic('play') + '</button>' +
          '<button type="button" class="sd-tp-btn" data-act="next-shot" aria-label="下一镜" title="下一镜">⏭</button>' +
        '</div>' +
        '<div class="sd-tp-mid"><span class="sd-warn">' + ic('warn') + '<span>' + warnText + '</span>' + (pending ? '<button type="button" data-act="set-filter" data-filter="' + nextFilter + '">只看待处理</button>' : '') + '</span></div>' +
        '<div class="sd-tp-right"><span class="sd-res">' + esc(sel.res || p.actualAspect || '') + '</span><span class="sd-ro">只读预览</span></div>' +
      '</div></div>';
  }

  function renderSkinExtras() {
    const contentEl = byId('content');
    if (!contentEl) return;
    const skin = state.skin || 'paper';
    const p = curP();
    contentEl.classList.toggle('is-board-view', state.view === 'board');
    root.setAttribute('data-view', state.view);
    const jn = byId('vs-journal-notes');
    if (jn) {
      if (skin !== 'handmade') jn.innerHTML = '';
      else if (String(state.view).indexOf('fs-') === 0 && typeof buildFlow7HandmadeNotes === 'function') jn.innerHTML = buildFlow7HandmadeNotes();
      else jn.innerHTML = buildHandmadeNotes(p);
    }
    const dock = byId('vs-skin-dock');
    if (dock) {
      if (state.view !== 'board' || skin === 'paper') dock.innerHTML = '';
      else dock.innerHTML = skin === 'handmade' ? buildHandmadeDock(p) : buildStudioDock(p);
    }
    if (state.view === 'board' && skin !== 'paper') {
      const pill = contentEl.querySelector('.filter-pill');
      if (pill) pill.outerHTML = skinFilterHtml(p);
      const title = contentEl.querySelector('.shots-title');
      if (title && skin === 'studio') title.textContent = p.shots.length + ' 个镜头 · 计划 ' + totalPlanSec(p.shots) + 's · 实测 ' + totalActualSec(p.shots).toFixed(2) + 's';
      if (skin === 'handmade') contentEl.insertAdjacentHTML('afterbegin', '<div class="vs-journal-sign-wrap"><div class="vs-journal-sign">分镜看板</div></div><div class="vs-journal-hint">点击镜头卡片或胶片缩略图，回看真实片段</div>');
    }
    syncFolderChrome();
  }

  // ---------- Local AI video project folder selection (top-left folder picker) ----------
  function mediaUrl(u) {
    if (!u) return '';
    const s = String(u);
    if (/^(\\/|https?:|blob:|data:)/.test(s)) return s;
    return ASSETS + s;
  }

  function syncFolderChrome() {
    const p = curP() || {};
    root.setAttribute('data-external', p.external ? '1' : '0');
    if (p.id) root.removeAttribute('data-no-project');
    else root.setAttribute('data-no-project', '1');
    const projectSelect = byId('project-select');
    if (projectSelect) projectSelect.setAttribute('data-project-dir', p.dir || '');
    const pickBtn = byId('btn-folder-pick');
    if (pickBtn) {
      const folderRoot = p.external ? String(p.dreamRoot || p.dir || '').trim() : '';
      let folderName = '';
      if (folderRoot) {
        const parts = folderRoot.split('\\\\').join('/').split('/');
        for (let i = parts.length - 1; i >= 0; i--) { if (parts[i]) { folderName = parts[i]; break; } }
      }
      const span = pickBtn.querySelector('span');
      if (span) span.textContent = folderName ? (folderName.length > 5 ? folderName.slice(0, 5) + '…' : folderName) : '选择文件夹';
      pickBtn.title = folderName
        ? '当前已选择文件夹：' + folderName + '（完整路径：' + folderRoot + '）。点击重新选择本地文件夹'
        : '打开系统文件夹选择框，直接选择本机 AI 视频文件夹';
      if (folderName) pickBtn.setAttribute('aria-label', '当前已选择文件夹：' + folderName + '，点击重新选择本地文件夹');
      else pickBtn.removeAttribute('aria-label');
    }
    const dreamBtn = byId('btn-start-dream');
    if (dreamBtn) {
      const workspaceDir = p.external ? String(p.dreamRoot || p.dir || '').trim() : '';
      const label = dreamBtn.querySelector('.dream-btn-label');
      dreamBtn.disabled = dreamCreateBusy;
      dreamBtn.setAttribute('aria-disabled', (dreamCreateBusy || !workspaceDir) ? 'true' : 'false');
      dreamBtn.setAttribute('aria-busy', dreamCreateBusy ? 'true' : 'false');
      dreamBtn.title = dreamCreateBusy
        ? '正在创建新项目和 7 个模块文件夹及「素材收件箱」…'
        : (workspaceDir
          ? '在「' + workspaceDir + '」中新建一个项目文件夹，并在其中创建 7 个模块文件夹和「素材收件箱」'
          : '请先点击「选择文件夹」选择一个本地文件夹，再开始造梦（点击可查看提示）');
      if (label) label.textContent = dreamCreateBusy ? '正在创建…' : '开始造梦';
    }
    if (p.external) {
      const pills = root.querySelectorAll('#project-pills .tag');
      for (let i = 0; i < pills.length; i++) {
        if (pills[i].textContent.indexOf('积分') >= 0) pills[i].textContent = '本地原片 · 只读索引';
      }
    }
  }

  // ---------- Project dropdown: only real local project folders ----------
  // The bundled xmas/su snapshots are never loaded into state.projects and never become options.
  // A fresh launch shows a single disabled "未选择文件夹" placeholder until the user picks a folder.

  function vsNormDir(d) {
    let s = String(d || '').split('\\\\').join('/').toLowerCase();
    while (s.length > 1 && s.charAt(s.length - 1) === '/') s = s.slice(0, -1);
    return s;
  }

  function vsIsLocalProject(id) {
    const p = id ? state.projects[id] : null;
    return !!(p && p.external && p.dir);
  }

  // A local entry is an outer workspace (not a project) when another local project lives inside it,
  // i.e. a child's dreamRoot points at this folder. The workspace stays on the folder controls on
  // the right and is never offered as a project option.
  function vsIsWorkspaceContainer(id) {
    const p = id ? state.projects[id] : null;
    if (!p || !p.external || !p.dir) return false;
    const d = vsNormDir(p.dir);
    return Object.keys(state.projects).some(function (k) {
      if (k === id) return false;
      const c = state.projects[k];
      if (!c || !c.external || !c.dir) return false;
      if (vsNormDir(c.dir) === d) return false;
      return vsNormDir(c.dreamRoot || c.dir) === d;
    });
  }

  function vsProjectRecency(id) {
    const p = id ? state.projects[id] : null;
    if (!p) return 0;
    const touched = Number(p.localTouchedAt || 0);
    if (touched) return touched;
    const scanned = Date.parse(p.scannedAt || '');
    return Number.isFinite(scanned) ? scanned : 0;
  }

  function vsRealLocalIds() {
    return Object.keys(state.projects).filter(function (k) { return vsIsLocalProject(k); });
  }

  function vsProjectOptions(currentId) {
    const all = vsRealLocalIds();
    const cur = currentId ? state.projects[currentId] : null;
    if (!cur || !cur.external) return { locals: [], localTotal: all.length };
    const locals = all.filter(function (k) {
      if (vsIsWorkspaceContainer(k)) return false;
      return true;
    });
    locals.sort(function (a, b) {
      if (a === currentId) return -1;
      if (b === currentId) return 1;
      return vsProjectRecency(b) - vsProjectRecency(a);
    });
    return { locals: locals, localTotal: all.length };
  }

  // On boot: a saved selection may still point at a built-in demo snapshot (older state files
  // did exactly that). Whenever real local projects exist, restore the last real local project
  // (newest real project folder as a fallback for old state without lastLocalProjectId).
  function vsRestoreProjectId(savedId) {
    const validSaved = !!(savedId && state.projects[savedId]);
    const all = vsRealLocalIds();
    if (all.length && (!validSaved || !vsIsLocalProject(savedId))) {
      if (vsIsLocalProject(state.lastLocalProjectId) && !vsIsWorkspaceContainer(state.lastLocalProjectId)) return state.lastLocalProjectId;
      const visible = all.filter(function (k) { return !vsIsWorkspaceContainer(k); });
      visible.sort(function (a, b) { return vsProjectRecency(b) - vsProjectRecency(a); });
      if (visible.length) return visible[0];
      if (vsIsLocalProject(state.lastLocalProjectId)) return state.lastLocalProjectId;
      all.sort(function (a, b) { return vsProjectRecency(b) - vsProjectRecency(a); });
      return all[0];
    }
    return validSaved ? savedId : '';
  }

  function vsSupportsCustomProjectSelect() {
    const cssApi = typeof CSS !== 'undefined' ? CSS : null;
    return !!(cssApi && typeof cssApi.supports === 'function'
      && cssApi.supports('appearance', 'base-select')
      && cssApi.supports('selector(select::picker(select))'));
  }

  function vsEnsureProjectSelectTrigger(sel) {
    if (!vsSupportsCustomProjectSelect()) return null;
    const existing = sel.querySelector(':scope > .vs-select-trigger');
    if (existing) return existing;
    const btn = sel.ownerDocument.createElement('button');
    btn.type = 'button';
    btn.className = 'vs-select-trigger';
    btn.tabIndex = -1;
    btn.innerHTML = '<span class="vs-select-value"><selectedcontent></selectedcontent></span>' +
      '<span class="vs-select-chevron" aria-hidden="true"></span>';
    return btn;
  }

  function syncProjectSelectOptions() {
    const sel = byId('project-select');
    if (!sel) return;
    const doc = sel.ownerDocument;
    const trigger = vsEnsureProjectSelectTrigger(sel);
    // Rebuild from scratch: legacy optgroups and stale options must not survive a rebuild.
    while (sel.firstChild) sel.removeChild(sel.firstChild);
    if (trigger) sel.appendChild(trigger);

    const curId = state.projectId;
    const cur = state.projects[curId];
    const info = vsProjectOptions(curId);
    const frag = doc.createDocumentFragment();

    if (info.localTotal > 0) {
      // Real data exists: only real project folders of the current workspace are listed.
      if (cur && cur.external && info.locals.indexOf(curId) === -1) {
        // The outer workspace folder itself is open (not a project): show an explicit prompt
        // instead of pretending the workspace is a project option.
        const ph = doc.createElement('option');
        ph.value = '';
        ph.textContent = '请选择项目…';
        ph.disabled = true;
        ph.setAttribute('data-placeholder', '1');
        frag.appendChild(ph);
      }
      info.locals.forEach(function (k) {
        const opt = doc.createElement('option');
        opt.value = k;
        opt.setAttribute('data-local', '1');
        opt.textContent = state.projects[k].name;
        frag.appendChild(opt);
      });
    } else {
      // No real local folder chosen yet: never fall back to built-in demo snapshots.
      // One disabled placeholder keeps the control readable without inventing choices.
      const ph = doc.createElement('option');
      ph.value = '';
      ph.textContent = '未选择文件夹';
      ph.disabled = true;
      ph.selected = true;
      ph.setAttribute('data-placeholder', '1');
      frag.appendChild(ph);
    }
    sel.appendChild(frag);
  }

  // Fresh state: no local folder has been chosen yet. Render an honest empty workspace
  // instead of borrowing any built-in demo project data.
  function renderWorkspaceEmpty() {
    root.setAttribute('data-skin', state.skin || 'paper');
    root.setAttribute('data-external', '0');
    root.setAttribute('data-no-project', '1');
    syncProjectSelectOptions();
    const sel = byId('project-select');
    if (sel) sel.value = '';
    const pillsEl = byId('project-pills');
    if (pillsEl) pillsEl.innerHTML = '';
    const barEl = byId('pipeline-bar');
    if (barEl) barEl.innerHTML = '';
    const notesEl = byId('vs-journal-notes');
    if (notesEl) notesEl.innerHTML = '';
    const dockEl = byId('vs-skin-dock');
    if (dockEl) dockEl.innerHTML = '';
    const contentEl = byId('content');
    if (contentEl) {
      contentEl.classList.remove('is-board-view');
      contentEl.innerHTML = '<div class="f7-page f7-noprj-page" data-f7-noprj="1">' +
        '<div class="panel f7-empty f7-noprj-card">' +
          '<div class="f7-empty-icon" aria-hidden="true">' + ic('folder') + '</div>' +
          '<div class="f7-empty-title">还没有选择项目文件夹</div>' +
          '<div class="f7-empty-desc">选择一个本地 AI 视频项目文件夹，或包含多个项目的外层文件夹，就可以开始整理剧本、角色与分镜。插件只读取你选择的文件夹，不会改动其中的素材。</div>' +
          '<div class="f7-empty-actions"><button type="button" class="btn btn-primary" data-act="folder-native-pick">' + ic('folder') + '选择文件夹</button></div>' +
          '<div class="f7-noprj-hint">不会默认载入任何示例项目</div>' +
        '</div>' +
      '</div>';
    }
    syncFolderChrome();
    if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
  }

  // Auto-discover direct child projects of an outer workspace, e.g. AI视频/ can hold
  // several projects. New children are merged without disturbing the selected project
  // or any in-memory edits of projects already present in state.
  const workspaceSyncInFlight = {};
  function vsDirname(p) {
    const s = String(p || '').split('\\\\').join('/').replace(/\\/+$/, '');
    const i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(0, i) : '';
  }
  function mergeWorkspaceProjects(rootDir, projects) {
    let changed = false;
    (projects || []).forEach(function (proj) {
      if (!proj || !proj.id) return;
      proj.external = true;
      proj.dreamRoot = rootDir;
      const existing = state.projects[proj.id];
      if (existing && existing.external) {
        if (!existing.dreamRoot) existing.dreamRoot = rootDir;
        return;
      }
      proj.initialShots = clone(proj.shots || []);
      proj.initialScriptText = proj.scriptText || '';
      if (!proj.flow) resetFlow(proj);
      state.projects[proj.id] = proj;
      changed = true;
    });
    return changed;
  }

  // Fallback for an already-running Host from before the workspace endpoint existed:
  // reuse the public candidate scan + folder/open APIs to load missing direct children.
  function fetchMissingWorkspaceProjects(rootPath) {
    return fetch('/video-workbench/api/folders/roots', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: rootPath })
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ok || !Array.isArray(j.candidates)) return [];
        const rootKey = vsNormDir(rootPath);
        const known = {};
        Object.keys(state.projects).forEach(function (k) {
          const p = state.projects[k];
          if (p && p.external && p.dir) known[vsNormDir(p.dir)] = true;
        });
        const paths = [];
        j.candidates.forEach(function (c) {
          const cp = c && c.path;
          if (!cp || vsNormDir(vsDirname(cp)) !== rootKey) return;
          const ck = vsNormDir(cp);
          if (known[ck] || paths.indexOf(cp) !== -1) return;
          paths.push(cp);
        });
        return Promise.all(paths.slice(0, 20).map(function (cp) {
          return fetch('/video-workbench/api/folder/open', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: cp })
          })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (res) {
              if (!res || !res.ok || !res.project) return null;
              res.project.dreamRoot = rootPath;
              return res.project;
            })
            .catch(function () { return null; });
        })).then(function (list) { return list.filter(Boolean); });
      })
      .catch(function () { return []; });
  }

  function syncWorkspaceProjects(rootDir) {
    const rootPath = String(rootDir || '').trim();
    const key = vsNormDir(rootPath);
    if (!key || workspaceSyncInFlight[key]) return;
    workspaceSyncInFlight[key] = true;
    fetch('/video-workbench/api/workspace/projects?rootDir=' + encodeURIComponent(rootPath))
      .then(function (r) { return r.status === 404 ? { fallback: true } : (r.ok ? r.json() : null); })
      .then(function (j) {
        if (root.__vsDestroyed) return null;
        if (j && j.fallback) {
          return fetchMissingWorkspaceProjects(rootPath).then(function (projects) {
            return { ok: true, rootDir: rootPath, projects: projects };
          });
        }
        return j;
      })
      .then(function (j) {
        if (root.__vsDestroyed || !j || !j.ok || !Array.isArray(j.projects)) return;
        if (mergeWorkspaceProjects(j.rootDir || rootPath, j.projects)) {
          syncProjectSelectOptions();
          if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
        }
      })
      .catch(function () {})
      .then(function () { delete workspaceSyncInFlight[key]; });
  }

  function syncKnownWorkspaceProjects() {
    const roots = {};
    Object.keys(state.projects).forEach(function (k) {
      const p = state.projects[k];
      if (!p || !p.external || !p.dir) return;
      const root = String(p.dreamRoot || p.dir).trim();
      if (root) roots[vsNormDir(root)] = root;
    });
    Object.keys(roots).forEach(function (k) { syncWorkspaceProjects(roots[k]); });
  }

  let folderReqSeq = 0;
  let dreamCreateBusy = false;
  let dreamRequestSeq = 0;
  let dreamDialogRoot = '';

  function setFolderStatus(text, kind) {
    const el = byId('folder-pick-status');
    if (!el) return;
    el.textContent = text || '';
    el.setAttribute('data-kind', kind || '');
  }

  function setDreamStatus(text, kind) {
    const el = byId('dream-create-status');
    if (!el) return;
    el.textContent = text || '';
    el.setAttribute('data-kind', kind || '');
  }

  function setDreamBusy(busy) {
    dreamCreateBusy = !!busy;
    const dlg = byId('dlg-dream');
    if (dlg) {
      Array.prototype.forEach.call(dlg.querySelectorAll('[data-dream-lock]'), function (el) { el.disabled = dreamCreateBusy; });
    }
    const form = byId('dream-create-form');
    if (form) form.setAttribute('aria-busy', dreamCreateBusy ? 'true' : 'false');
    const submit = byId('dream-create-submit');
    if (submit) {
      submit.disabled = dreamCreateBusy;
      const sl = submit.querySelector('.dream-submit-label');
      if (sl) sl.textContent = dreamCreateBusy ? '正在创建…' : '创建并开始造梦';
    }
    syncFolderChrome();
  }

  function openDreamDialog() {
    const p = curP() || {};
    const workspace = p.external ? String(p.dreamRoot || p.dir || '').trim() : '';
    if (!workspace) {
      toast('请先点击「选择文件夹」选择一个本地文件夹，再开始造梦', 'info');
      return;
    }
    dreamDialogRoot = workspace;
    const rootEl = byId('dream-root-preview');
    const hintEl = byId('dream-destination-hint');
    if (rootEl) rootEl.textContent = workspace;
    if (hintEl) hintEl.textContent = '将在所选文件夹中新建 1 个项目文件夹，并在其中创建 7 个模块文件夹和「素材收件箱」。';
    const input = byId('dream-name-input');
    if (input) { input.value = ''; input.removeAttribute('aria-invalid'); }
    setDreamStatus('', '');
    setDreamBusy(false);
    openDialog('dlg-dream');
    if (input) setTimeout(function () { try { input.focus(); } catch (e) {} }, 30);
  }

  function submitDreamProject(e) {
    if (e) e.preventDefault();
    if (dreamCreateBusy) return;
    const input = byId('dream-name-input');
    const name = input ? String(input.value || '').trim() : '';
    if (!dreamDialogRoot) {
      setDreamStatus('当前没有可用的外层文件夹，请先选择文件夹。', 'error');
      return;
    }
    if (!name) {
      setDreamStatus('请输入新项目的名称。', 'error');
      if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
      return;
    }
    if (input) input.removeAttribute('aria-invalid');
    const seq = ++dreamRequestSeq;
    setDreamStatus('正在创建项目文件夹、7 个模块文件夹和「素材收件箱」…', 'busy');
    setDreamBusy(true);
    fetch('/video-workbench/api/dream/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rootDir: dreamDialogRoot, name: name })
    })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, data: j }; });
      })
      .then(function (res) {
        if (seq !== dreamRequestSeq || root.__vsDestroyed) return;
        const j = res && res.data;
        if (!j || !j.ok || !j.project) {
          let msg;
          if (res.status === 404 && (!j || j.error === 'not found')) {
            msg = '开始造梦接口尚未在宿主生效（404）：请完全退出并重新打开 DSH 加载新的插件后端。';
          } else {
            msg = (j && j.error) ? j.error : '未能创建项目文件夹（HTTP ' + res.status + '）';
          }
          const nameError = !!(j && j.field === 'name');
          setDreamBusy(false);
          setDreamStatus(msg, 'error');
          if (nameError && input) {
            input.setAttribute('aria-invalid', 'true');
            input.focus();
          } else {
            if (input) input.removeAttribute('aria-invalid');
            const submitBtn = byId('dream-create-submit');
            if (submitBtn) submitBtn.focus();
          }
          return;
        }
        setDreamBusy(false);
        closeDialog('dlg-dream');
        setDreamStatus('', '');
        if (input) { input.value = ''; input.removeAttribute('aria-invalid'); }
        const workspace = j.workspaceRoot || dreamDialogRoot;
        applyScannedProject(j.project, { dreamRoot: workspace, view: 'fs-script', created: true });
      })
      .catch(function (err) {
        if (seq !== dreamRequestSeq || root.__vsDestroyed) return;
        setDreamBusy(false);
        setDreamStatus('创建失败：网络异常（' + String(err && err.message || err) + '）。请检查 DSH 服务后重试。', 'error');
        if (input) input.removeAttribute('aria-invalid');
        const submitBtn = byId('dream-create-submit');
        if (submitBtn) submitBtn.focus();
      });
  }

  function applyScannedProject(proj, opts) {
    opts = opts || {};
    if (!proj || !proj.id) return false;
    proj.external = true;
    proj.localTouchedAt = Date.now();
    const existing = state.projects[proj.id];
    if (opts.dreamRoot) proj.dreamRoot = opts.dreamRoot;
    else if (opts.refresh && existing && existing.dreamRoot) proj.dreamRoot = existing.dreamRoot;
    else if (!proj.dreamRoot) proj.dreamRoot = proj.dir;
    proj.initialShots = clone(proj.shots);
    proj.initialScriptText = proj.scriptText;
    state.projects[proj.id] = proj;
    if (!proj.flow || opts.refresh) {
      resetFlow(proj);
      // Real storyboard & script come from disk already; prompts are prebuilt local drafts ready to edit/confirm.
      proj.flow = { script: 'confirmed', charPrompts: 'draft', storyboard: 'confirmed', shotPrompts: 'draft' };
    }
    state.projectId = proj.id;
    if (!vsIsWorkspaceContainer(proj.id)) state.lastLocalProjectId = proj.id;
    const firstVidIdx = proj.shots.findIndex(function (s) { return !!s.video; });
    state.selectedShotIdx = opts.refresh ? Math.min(state.selectedShotIdx || 0, Math.max(0, proj.shots.length - 1)) : Math.max(0, firstVidIdx);
    state.boardFilter = 'all';
    state.expandPromptIdx = null;
    state.editShotLabel = null;
    state.showMetaphorDemo = false;
    state.mapSlots = [];
    state.scriptColsOverride = null;
    if (opts.view) state.view = flow7NormalizeView(opts.view);
    initMapSlots(proj.id);
    renderAll({ resetScroll: true });
    if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
    const st = proj.stats || {};
    if (opts.created) {
      toast('已创建《' + proj.name + '》的 7 个模块文件夹和「素材收件箱」。从「剧本」输入想法，开始造梦吧', 'spark');
    } else {
      toast('已打开本地项目《' + proj.name + '》：' + (st.shots || proj.shots.length) + ' 个镜头 · ' + (st.chars || 0) + ' 个角色 · ' + (st.videos || 0) + ' 段素材视频（只读）', 'folder');
    }
    syncWorkspaceProjects(proj.dreamRoot || proj.dir);
    return true;
  }

  function openLocalFolder(pathStr, opts) {
    opts = opts || {};
    const pth = String(pathStr || '').trim();
    if (!pth) { setFolderStatus('请先选择或输入文件夹路径。', 'error'); return; }
    const seq = ++folderReqSeq;
    setFolderStatus((opts.refresh ? '正在重新扫描文件夹：' : '正在读取并扫描文件夹：') + pth, 'busy');
    fetch('/video-workbench/api/folder/open', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: pth })
    })
      .then(function (r) {
        if (r.status === 404) return { ok: false, error: '文件夹扫描接口尚未在宿主生效（404）：DSH 的 Host 端更新需要完全退出并重新打开 DSH 才能加载。重启后再点一次即可。' };
        return r.json().catch(function () { return { ok: false, error: '服务返回异常（HTTP ' + r.status + '）' }; });
      })
      .then(function (j) {
        if (seq !== folderReqSeq || root.__vsDestroyed) return;
        if (!j || !j.ok || !j.project) {
          const msg = (j && j.error) ? j.error : '无法打开该文件夹';
          setFolderStatus(msg, 'error');
          if (opts.refresh) toast('重新扫描失败：' + msg, 'warn');
          else toast(msg, 'warn');
          return;
        }
        applyScannedProject(j.project, opts);
      })
      .catch(function (err) {
        if (seq !== folderReqSeq || root.__vsDestroyed) return;
        const msg = '请求失败：' + (err && err.message ? err.message : String(err));
        setFolderStatus(msg, 'error');
        toast(msg, 'warn');
      });
  }

  function runNativeFolderPick(btn) {
    if (btn && btn.disabled) return;
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    setFolderStatus('正在打开系统文件夹选择框…（请在系统窗口中选择文件夹，取消即可关闭）', 'busy');
    const initialDir = curP() && curP().dir ? curP().dir : '';
    fetch('/video-workbench/api/folder/pick', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ initialDir: initialDir })
    })
      .then(function (r) {
        if (r.status === 404) return { ok: false, error: '文件夹选择接口尚未在宿主生效（404）：请完全退出并重新打开 DSH 加载新的插件宿主端。' };
        return r.json().catch(function () { return { ok: false, error: '系统文件夹选择服务返回异常（HTTP ' + r.status + '）' }; });
      })
      .then(function (j) {
        if (btn) { btn.disabled = false; btn.setAttribute('aria-busy', 'false'); }
        if (root.__vsDestroyed) return;
        if (j && j.ok && j.project) { setFolderStatus('', ''); applyScannedProject(j.project, {}); return; }
        if (j && j.cancelled) { setFolderStatus('已取消系统文件夹选择。', ''); return; }
        const msg = (j && j.error) ? j.error : '未能选择文件夹，请重试。';
        setFolderStatus(msg, 'error');
        toast(msg, 'warn');
      })
      .catch(function (err) {
        if (btn) { btn.disabled = false; btn.setAttribute('aria-busy', 'false'); }
        if (root.__vsDestroyed) return;
        const msg = '无法打开系统文件夹选择框：' + (err && err.message ? err.message : String(err));
        setFolderStatus(msg, 'error');
        toast(msg, 'warn');
      });
  }

  function playOutputVideo(src, title) {
    if (!src) return;
    openVideoUrl(src, title || '成片原片预览', '直接播放项目文件夹里的原始成片文件（只读 · 已开启声音）', '', '');
  }

  // Folder structure tooltip on the right segment of 「选择文件夹」:
  // hover / keyboard focus opens it, moving onto the card keeps it open, click pins it,
  // Escape / outside click / pointer-leave dismisses without moving focus (WCAG 1.4.13).
  (function initFolderStructureTip() {
    const helpBtn = byId('btn-folder-pick-help');
    const tipEl = byId('folder-pick-tip');
    if (!helpBtn || !tipEl || helpBtn.__vsFolderTipBound) return;
    helpBtn.__vsFolderTipBound = true;
    let tipOpen = false;
    let tipPinned = false;
    let hideTimer = null;

    function clearHideTimer() {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    }

    function positionFolderTip() {
      tipEl.style.left = '0px';
      tipEl.setAttribute('data-placement', 'bottom');
      const wrap = byId('folder-pick-wrap') || helpBtn.parentNode;
      const wrapRect = wrap.getBoundingClientRect();
      const rootRect = root.getBoundingClientRect();
      const tipRect = tipEl.getBoundingClientRect();
      const leftLimit = rootRect.left + 10;
      const rightLimit = rootRect.right - 10;
      const topLimit = rootRect.top + 8;
      const bottomLimit = rootRect.bottom - 8;
      let leftPx = 0;
      if (wrapRect.left + tipRect.width > rightLimit) leftPx = Math.min(0, rightLimit - wrapRect.left - tipRect.width);
      if (wrapRect.left + leftPx < leftLimit) leftPx = leftLimit - wrapRect.left;
      tipEl.style.left = leftPx + 'px';
      const helpRect = helpBtn.getBoundingClientRect();
      const maxArrow = Math.max(14, tipRect.width - 24);
      const arrowX = Math.max(14, Math.min(maxArrow, helpRect.left + helpRect.width / 2 - wrapRect.left - leftPx - 4.5));
      tipEl.style.setProperty('--tip-arrow-x', arrowX + 'px');
      if (wrapRect.bottom + 10 + tipRect.height > bottomLimit && wrapRect.top - 10 - tipRect.height > topLimit) {
        tipEl.setAttribute('data-placement', 'top');
      }
    }

    function openFolderTip(pin) {
      if (root.__vsDestroyed) return;
      clearHideTimer();
      tipOpen = true;
      if (pin) tipPinned = true;
      tipEl.hidden = false;
      helpBtn.setAttribute('aria-expanded', 'true');
      positionFolderTip();
    }

    function closeFolderTip() {
      clearHideTimer();
      if (!tipOpen) return;
      tipOpen = false;
      tipPinned = false;
      tipEl.hidden = true;
      helpBtn.setAttribute('aria-expanded', 'false');
    }

    function scheduleFolderTipClose() {
      if (tipPinned) return;
      clearHideTimer();
      hideTimer = setTimeout(function () {
        hideTimer = null;
        closeFolderTip();
      }, 220);
    }

    helpBtn.addEventListener('mouseenter', function () { openFolderTip(false); });
    helpBtn.addEventListener('mouseleave', scheduleFolderTipClose);
    helpBtn.addEventListener('focus', function () { openFolderTip(false); });
    helpBtn.addEventListener('blur', function (e) {
      if (e.relatedTarget && tipEl.contains(e.relatedTarget)) return;
      scheduleFolderTipClose();
    });
    helpBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (tipOpen && tipPinned) closeFolderTip();
      else openFolderTip(true);
    });
    tipEl.addEventListener('mouseenter', clearHideTimer);
    tipEl.addEventListener('mouseleave', scheduleFolderTipClose);

    const onRootClick = function (e) {
      if (!tipOpen) return;
      if (e.target && tipEl.contains(e.target)) return;
      closeFolderTip();
    };
    root.addEventListener('click', onRootClick);

    const doc = root.ownerDocument || document;
    const onDocPointerDown = function (e) {
      if (!tipOpen) return;
      const hostNode = root.getRootNode && root.getRootNode().host;
      if (hostNode && e.target && hostNode.contains(e.target)) return; // inside workbench: handled by root click
      closeFolderTip();
    };
    doc.addEventListener('pointerdown', onDocPointerDown, true);

    const onKeyDownCapture = function (e) {
      if (e.key === 'Escape' && tipOpen) {
        closeFolderTip();
        e.stopPropagation();
      }
    };
    doc.addEventListener('keydown', onKeyDownCapture, true);

    const onWinResize = function () { if (tipOpen) positionFolderTip(); };
    window.addEventListener('resize', onWinResize);

    root.__vsCleanups = root.__vsCleanups || [];
    root.__vsCleanups.push(function () {
      clearHideTimer();
      root.removeEventListener('click', onRootClick);
      doc.removeEventListener('pointerdown', onDocPointerDown, true);
      doc.removeEventListener('keydown', onKeyDownCapture, true);
      window.removeEventListener('resize', onWinResize);
    });
  })();

  // Dream creation dialog: custom name submission, inline errors and busy lock.
  const dreamForm = byId('dream-create-form');
  if (dreamForm && !dreamForm.__vsDreamBound) {
    dreamForm.__vsDreamBound = true;
    dreamForm.addEventListener('submit', submitDreamProject);
  }
  const dreamNameInput = byId('dream-name-input');
  if (dreamNameInput && !dreamNameInput.__vsDreamBound) {
    dreamNameInput.__vsDreamBound = true;
    dreamNameInput.addEventListener('input', function () {
      if (dreamCreateBusy) return;
      dreamNameInput.removeAttribute('aria-invalid');
      const st = byId('dream-create-status');
      if (st && st.getAttribute('data-kind') === 'error') setDreamStatus('', '');
    });
  }
  const dreamDlg = byId('dlg-dream');
  if (dreamDlg && !dreamDlg.__vsDreamBound) {
    dreamDlg.__vsDreamBound = true;
    dreamDlg.addEventListener('cancel', function (e) {
      if (dreamCreateBusy) { e.preventDefault(); return; }
      setDreamStatus('', '');
      const input = byId('dream-name-input');
      if (input) input.removeAttribute('aria-invalid');
    });
    // While the request is in flight, an outside click must not hide its feedback.
    dreamDlg.addEventListener('click', function (e) {
      if (dreamCreateBusy && e.target === dreamDlg) e.stopImmediatePropagation();
    }, true);
  }
`;
body = body + '\n' + runtimePrelude;

// --- honest copy: this real plugin uses local template drafts, not a model call ---
const copyFixes = [
  ["'已用 DSH 当前模型生成草稿：<b>角色提示词</b>", "'已用本地模板生成草稿：<b>角色提示词</b>"],
  ["'已用 DSH 当前模型生成草稿：<b>分镜提示词</b>", "'已用本地模板生成草稿：<b>分镜提示词</b>"],
  ['（原型不再继续往下拆）', '（不再继续往下拆）'],
  ['在下方左栏「故事剧本」编辑或让 DSH 模型润色，确认定稿后解锁第 2 步。', '在下方左栏「故事剧本」编辑，或用「润色」整理段落与标点（本地模板），确认定稿后解锁第 2 步。'],
  ['正在用 DSH 模型生成…', '正在生成草稿…'],
  ['基于已定稿的剧本生成两份草稿（原型用现有数据模拟结果）。', '基于已定稿的剧本生成两份草稿（本地模板生成，不调用模型）。'],
  ['门禁：每一步确认定稿后锁定只读并解锁下一步；已定稿项可点「解锁修改」。原型用短暂延迟模拟 DSH 当前模型生成，正式版走 ctx.llm 流式输出。', '门禁：每一步确认定稿后锁定只读并解锁下一步；已定稿项可点「解锁修改」。文本生成由插件内置的本地模板完成（约 1 秒延迟反馈），不调用模型 API，也不会生成图片或视频。'],
  ['让 DSH 模型润色（模拟）', '本地润色：整理段落与标点'],
  ['DSH 模型润色（模拟）：已整理段落与标点，草稿已更新——正式版会流式改写', '本地润色（模板）：已整理段落与标点，草稿已更新'],
  ['重置当前项目演示', '重置当前项目文本'],
  ['当前项目的演示数据已恢复到初始状态（不影响你的真实文件）', '当前项目已恢复到初始文本（不改动你的真实文件）'],
  ["已切换到《' + curP().name + '》——这是真实从 ' + curP().dir + ' 扫描导入的项目结构演示", "已切换到《' + curP().name + '》——内置自真实项目目录的只读快照"],
  ['全部来自项目目录里的真实图片。', '内置样片使用打包快照图片；本地文件夹项目直接显示所选目录里的图片。'],
  ['展示的都是你磁盘里的真实图片', '展示的都是真实项目文件夹里的图片'],
  ['全部来自项目目录已有素材', '全部来自当前项目的已有素材'],
  ['由 AI 视频制作看板（原型）导出。', '由「造梦工厂 · AI 视频制作看板」DSH 插件导出。'],
  ["（原型播放的是本地预览转码版；点原项目 <code>03.视频/镜头' + esc(shot.label) + '.mp4</code> 可看完整原片）", "（播放的是随插件内置的轻量预览版；完整原片仍在你的项目目录里）"],
  ['while (toastWrap.children.length >= 3) toastWrap.firstElementChild.remove();', 'while (toastWrap.children.length >= 2) toastWrap.firstElementChild.remove();']
];
for (const [from, to] of copyFixes) {
  ok(body.includes(from), 'copy fix source missing: ' + from.slice(0, 50));
  body = body.split(from).join(to);
}

// External folder wording & original-video playback affordances (applied after copyFixes)
body = replaceOnce(body,
  "'已切换到《' + curP().name + '》——内置自真实项目目录的只读快照'",
  "(curP().external ? '已切换到本地项目《' + curP().name + '》（素材来自 ' + curP().dir + '，只读）' : '已切换到《' + curP().name + '》——内置自真实项目目录的只读快照')",
  'project switch toast for local folders');

body = replaceOnce(body,
  "'<br><span class=\"muted\">声音设计参考：' + esc(shot.sound) + '</span><br><span class=\"small\">（播放的是随插件内置的轻量预览版；完整原片仍在你的项目目录里）</span>'",
  "'<br><span class=\"muted\">声音设计参考：' + esc(shot.sound) + '</span><br><span class=\"small\">' + (String(shot.video || '').indexOf('/video-workbench/folder-media/') === 0 ? '正在播放项目文件夹内的原始视频文件（只读' + (shot.videoPath ? ' · ' + esc(shot.videoPath) : '') + '）' : '播放的是随插件内置的轻量预览版；完整原片仍在你的项目目录里') + '</span>'",
  'openVideoModal meta for local original video');

body = replaceOnce(body,
  "'</span><div class=\"small muted mt8\" style=\"font-size:11px;\">声线克隆 · 模板 4.5s 已降噪</div></td>'",
  "'</span><div class=\"small muted mt8\" style=\"font-size:11px;\">' + (p.external ? '音色与时长待配音确认' : '声线克隆 · 模板 4.5s 已降噪') + '</div></td>'",
  'voiceRows fake denoise label for external');

body = replaceOnce(body,
  "'<td><span class=\"tag tag-amber\">待配音</span><div class=\"small muted mt8\" style=\"font-size:11px;\">04.音乐 暂无对应 wav</div></td></tr>'",
  "'<td><span class=\"tag tag-amber\">待配音</span><div class=\"small muted mt8\" style=\"font-size:11px;\">' + esc(p.external ? '未在文件夹匹配到该镜配音文件' : '04.音乐 暂无对应 wav') + '</div></td></tr>'",
  'voiceRows wav status for external');

body = replaceOnce(body,
  "esc(o.note) + '</div></div></div>'",
  "esc(o.note) + '</div></div>' + (o.video ? '<button type=\"button\" class=\"btn btn-sm btn-soft\" data-act=\"play-output\" data-src=\"' + esc(o.video) + '\" data-title=\"' + esc(o.name) + '\">播放原片</button>' : '') + '</div>'",
  'play button on exported outputs');

// --- Media preview overhaul: separate image lightbox & sound-on video dialog, no inline autoplay ---
body = replaceOnce(body,
  "    bindContentHoverPlay();\n",
  "    pauseInlineVideos();\n    enhanceClickableMedia();\n",
  'disable hover autoplay in renderAll');

const hoverStart = body.indexOf('  // ---------- 悬停播放绑定 ----------');
const hoverEnd = body.indexOf('  // ---------- 全局事件委托 ----------');
ok(hoverStart >= 0 && hoverEnd > hoverStart, 'hover play binding block not found');
body = body.slice(0, hoverStart) + '  function bindContentHoverPlay() {}\n\n' + body.slice(hoverEnd);

body = replaceOnce(body,
  [
    "      case 'play-shot-media': {",
    "        const idx = Number(btn.getAttribute('data-idx'));",
    "        const s = p.shots[idx];",
    "        if (s && s.video) openVideoModal(s);",
    "        else toast('这一镜磁盘上还没有落盘的视频片段，暂无原速预览。', 'info');",
    "        break;",
    "      }"
  ].join('\n'),
  [
    "      case 'play-shot-media': {",
    "        const idx = Number(btn.getAttribute('data-idx'));",
    "        const s = p.shots[idx];",
    "        if (s && s.video) openVideoModal(s);",
    "        else if (s && (s.poster || s.kfFirst || s.kfLast)) openImagePreview(mediaUrl(s.poster || s.kfFirst || s.kfLast), '镜头' + s.label + ' · 封面图');",
    "        else toast('这一镜暂无图片或视频素材。', 'info');",
    "        break;",
    "      }"
  ].join('\n'),
  'play-shot-media falls back to image lightbox when no video');

body = replaceOnce(body,
  "      case 'open-shot-modal':\n      case 'play-shot-video': {\n        const s = p.shots[Number(btn.getAttribute('data-idx'))];\n        if (s) openVideoModal(s);\n        break;\n      }",
  "      case 'open-shot-modal':\n      case 'play-shot-video': {\n        const s = p.shots[Number(btn.getAttribute('data-idx'))];\n        if (s && s.video) openVideoModal(s);\n        else if (s && (s.poster || s.kfFirst || s.kfLast)) openImagePreview(mediaUrl(s.poster || s.kfFirst || s.kfLast), '镜头' + s.label + ' · 封面图');\n        break;\n      }",
  'play-shot-video poster fallback');

const mediaFnStart = body.indexOf('  function openVideoModal(shot) {');
const mediaFnEnd = body.indexOf('  function exportMarkdown() {');
ok(mediaFnStart >= 0 && mediaFnEnd > mediaFnStart, 'openVideoModal/openImagePreview block not found');
const mediaRuntimeLines = [
  "  function pauseInlineVideos() {",
  "    Array.prototype.forEach.call(root.querySelectorAll('video.media-video, .cand-media video'), function (v) {",
  "      if (!v.paused) v.pause();",
  "    });",
  "    Array.prototype.forEach.call(root.querySelectorAll('.playing'), function (el) { el.classList.remove('playing'); });",
  "  }",
  "",
  "  function openVideoUrl(src, title, metaHtml, posterSrc, fallbackSrc) {",
  "    if (!src) return;",
  "    pauseInlineVideos();",
  "    const imgDlg = byId('dlg-image');",
  "    if (imgDlg && imgDlg.open) imgDlg.close();",
  "    const dlg = byId('dlg-video');",
  "    const v = byId('dlg-video-el');",
  "    if (!dlg || !v) return;",
  "    v.pause();",
  "    v.onerror = null;",
  "    v.controls = true;",
  "    if (!dlg.__vsFsGuard) {",
  "      dlg.__vsFsGuard = true;",
  "      dlg.addEventListener('close', function () {",
  "        try { const fsEl = (root.getRootNode && root.getRootNode().fullscreenElement) || document.fullscreenElement; if (fsEl && typeof document.exitFullscreen === 'function') document.exitFullscreen().catch(function () {}); } catch (e) {}",
  "        try { v.pause(); } catch (e) {}",
  "      });",
  "    }",
  "    v.muted = false;",
  "    v.defaultMuted = false;",
  "    v.removeAttribute('muted');",
  "    try { v.volume = 1; } catch (e) {}",
  "    if (posterSrc) v.poster = posterSrc; else v.removeAttribute('poster');",
  "    byId('dlg-video-title').textContent = title || '视频预览';",
  "    byId('dlg-video-meta').innerHTML = metaHtml || '';",
  "    const playNow = function () {",
  "      if (root.__vsDestroyed) return;",
  "      try { v.muted = false; v.volume = 1; } catch (e) {}",
  "      const p = v.play();",
  "      if (p && typeof p.catch === 'function') p.catch(function () {});",
  "    };",
  "    if (fallbackSrc && fallbackSrc !== src) {",
  "      v.onerror = function () {",
  "        v.onerror = null;",
  "        byId('dlg-video-meta').innerHTML = '<span>项目目录里的原片暂不可读，已回退到内置预览片段（内置预览片段本身无音轨）。</span>';",
  "        v.poster = '';",
  "        v.src = fallbackSrc;",
  "        playNow();",
  "      };",
  "    }",
  "    v.src = src;",
  "    if (!dlg.open) openDialog('dlg-video');",
  "    playNow();",
  "  }",
  "",
  "  function openVideoModal(shot) {",
  "    if (!shot || !shot.video) {",
  "      if (shot && shot.poster) openImagePreview(mediaUrl(shot.poster), '镜头' + shot.label + ' · 封面图');",
  "      return;",
  "    }",
  "    const p = curP();",
  "    const num = Number(shot.num || shot.label);",
  "    const fallback = mediaUrl(shot.video);",
  "    const isExternal = !!(p && p.external) || String(shot.video).indexOf('/folder-media/') !== -1;",
  "    let src = fallback;",
  "    let isOrig = false;",
  "    if (!isExternal && Number.isInteger(num) && num > 0) {",
  "      src = '/video-workbench/original-video/' + encodeURIComponent(p.id) + '/' + num;",
  "      isOrig = true;",
  "    }",
  "    const meta = '实测时长 <b>' + (shot.actualDur ? shot.actualDur.toFixed(2) + 's' : '—') + '</b> · 分辨率 <b>' + esc(shot.res || '—') + '</b>' +",
  "      '<br><span>播放器已开启声音（非静音）· 用播放器控制栏暂停 / 调音量，双击画面可全屏</span>';",
  "    openVideoUrl(src, '镜头 ' + shot.label + ' · 原速预览', meta, shot.poster ? mediaUrl(shot.poster) : '', isOrig ? fallback : '');",
  "  }",
  "",
  "  function bindImageLightbox(dlg, stage, img) {",
  "    let mode = 'fit', zoom = 1, baseScale = 1, drag = null;",
  "    function computeFit() {",
  "      const availW = Math.max(80, stage.clientWidth - 28);",
  "      const availH = Math.max(80, stage.clientHeight - 28);",
  "      if (!img.naturalWidth || !img.naturalHeight) return 1;",
  "      return Math.min(availW / img.naturalWidth, availH / img.naturalHeight, 1);",
  "    }",
  "    function apply() {",
  "      if (!img.naturalWidth || !stage.clientWidth || !stage.clientHeight) return;",
  "      if (mode === 'fit') { baseScale = computeFit(); zoom = 1; }",
  "      img.style.width = Math.max(24, Math.round(img.naturalWidth * baseScale * zoom)) + 'px';",
  "      img.style.height = 'auto';",
  "      const pct = byId('dlg-image-zoom-pct');",
  "      if (pct) pct.textContent = Math.round(baseScale * zoom * 100) + '%';",
  "    }",
  "    function reset() { mode = 'fit'; zoom = 1; stage.scrollLeft = 0; stage.scrollTop = 0; apply(); }",
  "    function setZoom(next) {",
  "      const clamped = Math.min(12, Math.max(0.1, next));",
  "      if (mode === 'custom') { zoom = clamped; } else { baseScale = computeFit(); zoom = clamped; }",
  "      mode = 'custom';",
  "      apply();",
  "    }",
  "    function zoomIn() { setZoom(zoom * 1.25); }",
  "    function zoomOut() { setZoom(zoom / 1.25); }",
  "    dlg.__lbApply = apply;",
  "    dlg.__lbReset = reset;",
  "    img.addEventListener('load', apply);",
  "    Array.prototype.forEach.call(dlg.querySelectorAll('[data-img-zoom]'), function (b) {",
  "      b.addEventListener('click', function () {",
  "        const k = b.getAttribute('data-img-zoom');",
  "        if (k === 'in') zoomIn();",
  "        else if (k === 'out') zoomOut();",
  "        else if (k === 'orig') { const fs = computeFit(); baseScale = fs; mode = 'custom'; zoom = 1 / (fs || 1); apply(); }",
  "        else reset();",
  "      });",
  "    });",
  "    stage.addEventListener('wheel', function (e) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });",
  "    dlg.addEventListener('keydown', function (e) {",
  "      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomIn(); }",
  "      else if (e.key === '-') { e.preventDefault(); zoomOut(); }",
  "      else if (e.key === '0') { e.preventDefault(); reset(); }",
  "    });",
  "    img.addEventListener('pointerdown', function (e) {",
  "      if (e.button !== 0) return;",
  "      e.preventDefault();",
  "      drag = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop };",
  "      try { img.setPointerCapture(e.pointerId); } catch (err) {}",
  "    });",
  "    img.addEventListener('pointermove', function (e) {",
  "      if (!drag) return;",
  "      stage.scrollLeft = drag.left - (e.clientX - drag.x);",
  "      stage.scrollTop = drag.top - (e.clientY - drag.y);",
  "    });",
  "    const endDrag = function () { drag = null; };",
  "    img.addEventListener('pointerup', endDrag);",
  "    img.addEventListener('pointercancel', endDrag);",
  "    const onWinResize = function () { if (dlg.open && mode === 'fit') apply(); };",
  "    window.addEventListener('resize', onWinResize);",
  "    root.__vsCleanups = root.__vsCleanups || [];",
  "    root.__vsCleanups.push(function () { window.removeEventListener('resize', onWinResize); });",
  "    dlg.__lbBound = true;",
  "  }",
  "",
  "  function openImagePreview(src, title) {",
  "    const url = mediaUrl(src);",
  "    if (!url) return;",
  "    pauseInlineVideos();",
  "    const vd = byId('dlg-video');",
  "    const vv = byId('dlg-video-el');",
  "    if (vv) { vv.pause(); vv.onerror = null; vv.removeAttribute('src'); try { vv.load(); } catch (e) {} }",
  "    if (vd && vd.open) vd.close();",
  "    const dlg = byId('dlg-image');",
  "    const img = byId('dlg-image-el');",
  "    const stage = byId('dlg-image-stage');",
  "    if (!dlg || !img || !stage) return;",
  "    if (!dlg.__lbBound) bindImageLightbox(dlg, stage, img);",
  "    byId('dlg-image-title').textContent = title || '图片预览';",
  "    img.style.width = '';",
  "    img.src = url;",
  "    if (!dlg.open) openDialog('dlg-image');",
  "    dlg.__lbReset();",
  "    requestAnimationFrame(function () { if (dlg.open) dlg.__lbApply(); });",
  "  }",
  "",
  "  function markZoomable(el, src, title) {",
  "    if (!el || !src) return;",
  "    el.setAttribute('data-act', 'preview-img');",
  "    el.setAttribute('data-src', src);",
  "    el.setAttribute('data-title', title || '图片预览');",
  "    el.setAttribute('title', '点击放大查看图片');",
  "    el.setAttribute('role', 'button');",
  "    el.setAttribute('tabindex', '0');",
  "    el.classList.add('is-zoomable');",
  "  }",
  "  function enhanceClickableMedia() {",
  "    const scope = byId('content');",
  "    if (scope) {",
  "      Array.prototype.forEach.call(scope.querySelectorAll('img'), function (img) {",
  "        if (img.classList.contains('media-blur')) return;",
  "        if (img.closest('.cand-media, .shot-media, .hero-media, .hw-polaroid')) return;",
  "        const src = img.getAttribute('src');",
  "        if (!src) return;",
  "        const box = img.closest('.char-img-wrap, .ff-frame');",
  "        if (box) { markZoomable(box, src, img.getAttribute('alt')); return; }",
  "        const actEl = img.closest('[data-act]');",
  "        if (actEl && actEl !== img) return;",
  "        if (img.getAttribute('data-act') !== 'preview-img') markZoomable(img, src, img.getAttribute('alt'));",
  "      });",
  "    }",
  "    Array.prototype.forEach.call(root.querySelectorAll('.vs-journal-notes .hw-polaroid'), function (pol) {",
  "      const im = pol.querySelector('img');",
  "      if (im) markZoomable(pol, im.getAttribute('src'), im.getAttribute('alt') || '定妆参考');",
  "    });",
  "  }",
  ""
].join('\n');
body = body.slice(0, mediaFnStart) + mediaRuntimeLines + body.slice(mediaFnEnd);

// Video card click target: put data-act on the whole .cand-media container so play icon / tags never intercept
body = replaceOnce(body,
  '\'<div class="cand-media" title="鼠标移入悬停播放，点击打开带声大播放器">\'',
  '\'<div class="cand-media" role="button" tabindex="0" aria-label="播放本镜视频（点击打开带声播放器）" data-act="play-shot-video" data-idx="\' + state.selectedShotIdx + \'" title="点击打开大播放器（默认不自动播放，带声音）">\'',
  'video cand-media carries data-act');
body = replaceOnce(body,
  '\'<div style="position:absolute;inset:0;" data-act="play-shot-video" data-idx="\' + state.selectedShotIdx + \'" aria-label="播放本镜视频"></div>\'',
  '',
  'remove separate play-shot-video overlay');

body = body.split('鼠标悬停卡片画面静音预览，点击打开带声播放器').join('点击画面打开带声大播放器（页面内默认不自动播放）');
ok(!body.includes('鼠标悬停卡片画面静音预览'), 'studio video hover hint should be replaced');

const actKeyboardHandler = [
  "  root.addEventListener('keydown', function (e) {",
  "    if (e.key === 'Enter' || e.key === ' ') {",
  "      const zt = e.target && e.target.closest ? e.target.closest('[data-act][tabindex=\"0\"]') : null;",
  "      if (zt && zt.tagName !== 'BUTTON') { e.preventDefault(); zt.click(); }",
  "    }",
  "  });",
  "",
  "  // ---------- 顶部按钮事件 ----------"
].join('\n');
body = replaceOnce(body, "  // ---------- 顶部按钮事件 ----------", actKeyboardHandler, 'data-act keyboard activation');

// --- 7-module pipeline (剧本 → 角色 → 脚本 → 关键帧 → 分镜 → 声音 → 成品) ---
body = replaceOnce(body,
  [
    '  const VIEWS = [',
    "    { id: 'board', name: '分镜总看板', desc: '一屏看进度、卡点与版本', icon: 'board' },",
    "    { id: 'script', name: '剧本与分镜', desc: '已落盘的剧本与镜头表', icon: 'script' },",
    "    { id: 'assets', name: '角色与资产库', desc: '定妆照、风格词与画幅核对', icon: 'users' },",
    "    { id: 'studio', name: '关键帧与片段', desc: '按镜浏览已有图片与视频', icon: 'clapper' },",
    "    { id: 'compose', name: '声音与成片', desc: '已有声音资产、成片与时间线', icon: 'audio' }",
    '  ];'
  ].join('\n'),
  [
    '  const VIEWS = [',
    "    { id: 'fs-script', name: '剧本', desc: '输入描述生成剧本，定稿后自动生成角色提示词', icon: 'script' },",
    "    { id: 'fs-char', name: '角色', desc: '角色生图提示词与角色图，定稿后自动生成脚本', icon: 'users' },",
    "    { id: 'fs-storyboard', name: '脚本', desc: '景别运镜 / 画面动作 / 转场综合脚本，定稿后自动生成关键帧提示词', icon: 'board' },",
    "    { id: 'fs-keyframe', name: '关键帧', desc: '每镜关键帧提示词与关键帧图，定稿后自动生成分镜提示词', icon: 'image' },",
    "    { id: 'fs-shot', name: '分镜', desc: '每镜分镜提示词与镜视频，逐镜分镜定稿', icon: 'film' },",
    "    { id: 'fs-sound', name: '声音', desc: '对应位置特效音与整体背景音乐建议', icon: 'audio' },",
    "    { id: 'fs-final', name: '成品', desc: '最终成片视频，点击带声播放验收', icon: 'clapper' }",
    '  ];'
  ].join('\n'),
  'flow7 VIEWS');
body = replaceOnce(body, "    view: 'board',\n", "    view: 'fs-script',\n", 'flow7 default view');
// The workbench has no module sidebar (all skins): navigation lives in the top 7-step pipeline bar.
// Guard the prototype's subnav HTML injection so renderChrome works without #subnav in the shell.
body = replaceOnce(body,
  "    byId('subnav').innerHTML = VIEWS.map(function (v) {",
  "    const __subnavEl = byId('subnav');\n    if (__subnavEl) __subnavEl.innerHTML = VIEWS.map(function (v) {",
  'flow7 no-sidebar subnav guard');
body = replaceOnce(body,
  "    renderChrome();\n    if (state.view === 'board') el.innerHTML = renderBoard();",
  "    state.view = flow7NormalizeView(state.view);\n    renderChrome();\n    if (state.view === 'board') el.innerHTML = renderBoard();",
  'flow7 normalize view before renderChrome');
body = replaceOnce(body,
  "    state.view = flow7NormalizeView(state.view);\n    renderChrome();",
  "    state.view = flow7NormalizeView(state.view);\n    if (!curP()) { renderWorkspaceEmpty(); return; }\n    renderChrome();",
  'empty workspace when no project is selected');
body = replaceOnce(body,
  "    else if (state.view === 'compose') el.innerHTML = renderCompose();\n",
  "    else if (state.view === 'compose') el.innerHTML = renderCompose();\n    else el.innerHTML = renderFlow7View(state.view);\n",
  'flow7 renderAll fallback view');
body = replaceOnce(body,
  "      if (skin === 'handmade') contentEl.insertAdjacentHTML('afterbegin', '<div class=\"vs-journal-sign-wrap\"><div class=\"vs-journal-sign\">分镜看板</div></div><div class=\"vs-journal-hint\">点击镜头卡片或胶片缩略图，回看真实片段</div>');\n    }\n    syncFolderChrome();\n  }",
  "      if (skin === 'handmade') contentEl.insertAdjacentHTML('afterbegin', '<div class=\"vs-journal-sign-wrap\"><div class=\"vs-journal-sign\">分镜看板</div></div><div class=\"vs-journal-hint\">点击镜头卡片或胶片缩略图，回看真实片段</div>');\n    }\n    syncFolderChrome();\n    renderFlow7Chrome();\n  }",
  'flow7 chrome in renderSkinExtras');
// --- boot + snapshot + destroy ---
const runtimeTail = `
  if (!initial || typeof initial !== 'object') initial = {};
  if (initial.projects && typeof initial.projects === 'object') {
    Object.keys(initial.projects).forEach(function (k) {
      if (!initial.projects[k] || typeof initial.projects[k] !== 'object') return;
      const saved = initial.projects[k];
      if (state.projects[k]) {
        const base = state.projects[k];
        state.projects[k] = Object.assign({}, base, saved, { initialShots: base.initialShots, initialScriptText: base.initialScriptText });
      } else if (saved.external || k.indexOf('local-') === 0) {
        const p = Object.assign({}, saved, {
          external: true,
          chars: Array.isArray(saved.chars) ? saved.chars : [],
          shots: Array.isArray(saved.shots) ? saved.shots : [],
          outputs: Array.isArray(saved.outputs) ? saved.outputs : [],
          styleTags: Array.isArray(saved.styleTags) ? saved.styleTags : ['本地项目素材'],
          sceneAsset: saved.sceneAsset || { name: '场景参考', desc: '', img: '' },
          initialShots: Array.isArray(saved.initialShots) ? saved.initialShots : clone(saved.shots || []),
          initialScriptText: typeof saved.initialScriptText === 'string' ? saved.initialScriptText : (saved.scriptText || '')
        });
        // A freshly scaffolded "开始造梦" project legitimately has zero shots until
        // script generation; keep it restorable instead of silently dropping it.
        if (!Array.isArray(p.shots)) return;
        state.projects[k] = p;
      } else {
        return;
      }
      if (!state.projects[k].flow) resetFlow(state.projects[k]);
    });
  }
  // flow7ByProject is restored from the saved snapshot before this boot runs; drop sections
  // that belong to projects no longer loaded (e.g. retired built-in demo snapshots).
  Object.keys(flow7ByProject).forEach(function (pid) {
    if (!state.projects[pid]) delete flow7ByProject[pid];
  });
  state.lastLocalProjectId = '';
  if (typeof initial.lastLocalProjectId === 'string' && vsIsLocalProject(initial.lastLocalProjectId)) state.lastLocalProjectId = initial.lastLocalProjectId;
  const __vsRestoredId = vsRestoreProjectId(initial.projectId);
  if (__vsRestoredId && state.projects[__vsRestoredId]) { state.projectId = __vsRestoredId; initMapSlots(state.projectId); }
  if (!state.projects[state.projectId]) state.projectId = '';
  if (vsIsLocalProject(state.projectId) && !vsIsWorkspaceContainer(state.projectId)) state.lastLocalProjectId = state.projectId;
  if (initial.view && VIEWS.some(function (v) { return v.id === initial.view; })) state.view = initial.view;
  if (initial.studioTab === 'video' || initial.studioTab === 'keyframe') state.studioTab = initial.studioTab;
  if (Number.isFinite(initial.selectedShotIdx)) state.selectedShotIdx = initial.selectedShotIdx;
  if (initial.scriptColsOverride) state.scriptColsOverride = initial.scriptColsOverride;
  if (initial.skin && SKINS.some(function (sk) { return sk.id === initial.skin; })) state.skin = initial.skin;
  state.skinUpdatedAt = Number(initial.skinUpdatedAt) || 0;
  let saveErrorNotified = false;
  bridge.onSaveError = function (info) {
    if (saveErrorNotified || root.__vsDestroyed) return;
    saveErrorNotified = true;
    toast('自动保存暂未成功（' + String(info) + '）：本次修改仍在当前页面内存里，请检查磁盘状态或稍后重试', 'warn');
    setTimeout(function () { saveErrorNotified = false; }, 20000);
  };
  root.setAttribute('data-skin', state.skin || 'paper');
  renderAll({ resetScroll: true });
  setTimeout(syncKnownWorkspaceProjects, 0);

  function exportSnapshot() {
    const projectsOut = {};
    Object.keys(state.projects).forEach(function (k) {
      const copy = clone(state.projects[k]);
      if (!copy.external) { delete copy.initialShots; delete copy.initialScriptText; }
      projectsOut[k] = copy;
    });
    return {
      version: 1,
      skin: state.skin || 'paper',
      skinUpdatedAt: state.skinUpdatedAt || 0,
      projectId: state.projectId,
      lastLocalProjectId: (function () {
        const pick = function (id) { return vsIsLocalProject(id) && !vsIsWorkspaceContainer(id) ? id : ''; };
        return pick(state.projectId) || pick(state.lastLocalProjectId);
      })(),
      view: state.view,
      studioTab: state.studioTab,
      selectedShotIdx: state.selectedShotIdx,
      scriptColsOverride: state.scriptColsOverride || null,
      projects: projectsOut,
      flow7ByProject: exportFlow7Snapshot()
    };
  }

  function setSkin(skin, skinUpdatedAt) {
    if (!SKINS.some(function (sk) { return sk.id === skin; })) return false;
    state.skin = skin;
    state.skinUpdatedAt = Number(skinUpdatedAt) || Date.now();
    root.setAttribute('data-skin', skin);
    renderAll();
    return true;
  }

  function destroy() {
    root.__vsDestroyed = true;
    if (state.generating) state.generating = null;
    if (Array.isArray(root.__vsCleanups)) { root.__vsCleanups.forEach(function (fn) { try { fn(); } catch (e) {} }); root.__vsCleanups = []; }
  }

  return { exportSnapshot: exportSnapshot, setSkin: setSkin, destroy: destroy, getState: function () { return state; } };
}
`;
body = body + '\n' + read(path.join(pluginDir, 'src', 'flow7-ui.js')) + '\n';
body = bumpPxSizes(body, 2);
const runtime = [
  'function bootWorkbench(root, bridge, initial) {',
  "  const byId = function (id) { return root.querySelector('#' + id); };",
  '  root.__vsDestroyed = false;',
  body,
  runtimeTail
].join('\n');

// ---------------------------------------------------------------------------
// 3. Plugin wrapper: React component, shadow root mount, slot registration
// ---------------------------------------------------------------------------
const shell = read(path.join(pluginDir, 'src', 'shell.html'));
const bundleCss = read(path.join(pluginDir, 'src', 'bundle.css'));

const wrapper = `
function VideoWorkbenchIcon(props) {
  const size = props && typeof props.size === 'number' ? props.size : 18;
  return React.createElement('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true
  },
    React.createElement('rect', { x: 2, y: 2, width: 20, height: 20, rx: 3 }),
    React.createElement('path', { d: 'M7 2v20M17 2v20M2 12h20M2 7h5M17 7h5M2 17h5M17 17h5' })
  );
}

function WorkbenchPage() {
  const hostRef = React.useRef(null);
  React.useEffect(function () {
    const hostEl = hostRef.current;
    if (!hostEl) return undefined;
    let disposed = false;
    let saveTimer = null;
    let runtime = null;
    const shadow = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
    // Chromium ignores @font-face declared inside a Shadow DOM style, so the
    // self-hosted WenKai faces must live on the document, not in the shadow tree.
    let fontStyle = document.querySelector('style[data-dsh-video-workbench-fonts]');
    if (!fontStyle) {
      fontStyle = document.createElement('style');
      fontStyle.setAttribute('data-dsh-video-workbench-fonts', '');
      fontStyle.textContent = __VS_FONT_CSS__;
      document.head.appendChild(fontStyle);
    }
    shadow.innerHTML = '<style>' + __VS_CSS__ + '</style><div class="vs-root" data-skin="paper" data-theme="light">' + __VS_SHELL__ + '</div>';
    const root = shadow.querySelector('.vs-root');
    let stateWriteBlocked = false;
    let syncedState = null;
    let saveChain = Promise.resolve();
    const cloneState = function (value) { return JSON.parse(JSON.stringify(value || {})); };
    const saveNow = function () {
      if (!runtime || disposed || stateWriteBlocked) return;
      saveChain = saveChain.catch(function () {}).then(function () {
        if (!runtime || disposed || stateWriteBlocked) return;
        const snapshot = runtime.exportSnapshot();
        snapshot._baseState = cloneState(syncedState);
        return fetch('/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(snapshot) })
          .then(function (r) {
            return r.json().catch(function () { return null; }).then(function (j) {
              if (!r.ok || !j || !j.ok) throw new Error('HTTP ' + r.status);
              if (j.state && typeof j.state === 'object') {
                syncedState = cloneState(j.state);
                if (runtime && j.state.skin && runtime.getState().skin !== j.state.skin && Number(j.state.skinUpdatedAt || 0) >= Number(runtime.getState().skinUpdatedAt || 0) && typeof runtime.setSkin === 'function') runtime.setSkin(j.state.skin, j.state.skinUpdatedAt);
              }
            });
          })
          .catch(function (err) { if (!disposed && runtime && typeof bridge.onSaveError === 'function') bridge.onSaveError((err && err.message) || 'network'); });
      });
    };
    const bridge = {
      onChange: function () {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(function () { saveTimer = null; saveNow(); }, 500);
      }
    };
    const onSkinEvent = function (ev) {
      if (!disposed && runtime && ev && ev.detail && ev.detail.skin) runtime.setSkin(ev.detail.skin, ev.detail.skinUpdatedAt);
    };
    window.addEventListener('dsh-video-workbench:skin', onSkinEvent);
    fetch('/video-workbench/api/state', { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then(function (res) {
        return res.text().then(function (text) {
          let body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) {}
          return { status: res.status, body: body };
        });
      })
      .catch(function (err) { return { status: 0, body: null, error: (err && err.message) || '网络连接失败' }; })
      .then(function (info) {
        if (disposed) return;
        const payload = info.body;
        const saved = payload && payload.ok && payload.state && typeof payload.state === 'object' ? payload.state : {};
        if (!payload || !payload.ok) stateWriteBlocked = true;
        syncedState = cloneState(saved);
        runtime = bootWorkbench(root, bridge, saved);
        root.setAttribute('data-skin', runtime.getState().skin || 'paper');
        root.setAttribute('data-state-write-blocked', stateWriteBlocked ? '1' : '0');
        if (payload && payload.recovered || stateWriteBlocked) {
          const notice = document.createElement('div');
          notice.className = stateWriteBlocked ? 'f7-errorbar' : 'f7-new-ver-note';
          notice.setAttribute('role', stateWriteBlocked ? 'alert' : 'status');
          const detail = payload && payload.error ? payload.error : (info.error || ('HTTP ' + info.status));
          notice.textContent = stateWriteBlocked
            ? ('状态读取失败：' + detail + '。已暂停自动保存，原文件不会被覆盖。')
            : '检测到原状态文件损坏，已从最近的备份恢复。';
          if (stateWriteBlocked) {
            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.className = 'btn btn-sm';
            retryBtn.textContent = '重新加载';
            retryBtn.addEventListener('click', function () { window.location.reload(); });
            notice.appendChild(document.createTextNode(' '));
            notice.appendChild(retryBtn);
          }
          if (stateWriteBlocked && payload && payload.code === 'STATE_CORRUPT') {
            const resetBtn = document.createElement('button');
            resetBtn.type = 'button';
            resetBtn.className = 'btn btn-sm';
            resetBtn.setAttribute('data-state-reset', '1');
            resetBtn.textContent = '重置损坏状态';
            resetBtn.addEventListener('click', function () {
              if (!window.confirm('将把损坏原件另存为 .corrupt 副本并清除当前状态与备份，确定继续？')) return;
              resetBtn.disabled = true;
              fetch('/video-workbench/api/reset', { method: 'POST' })
                .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                .then(function () { window.location.reload(); })
                .catch(function (err) { resetBtn.disabled = false; window.alert('状态重置失败：' + (err && err.message || err)); });
            });
            notice.appendChild(document.createTextNode(' '));
            notice.appendChild(resetBtn);
          }
          root.insertBefore(notice, root.firstChild);
        }
      });
    return function () {
      disposed = true;
      window.removeEventListener('dsh-video-workbench:skin', onSkinEvent);
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      if (runtime) {
        if (!stateWriteBlocked) {
          try {
            const snapshot = runtime.exportSnapshot();
            snapshot._baseState = cloneState(syncedState);
            const body = JSON.stringify(snapshot);
            // Chromium caps keepalive bodies at 64 KiB — only use keepalive when it fits.
            const opts = { method: 'POST', headers: { 'content-type': 'application/json' }, body: body };
            if (body.length < 60000) opts.keepalive = true;
            fetch('/video-workbench/api/state', opts).catch(function () {});
          } catch (e) {}
        }
        try { runtime.destroy(); } catch (e) {}
        runtime = null;
      }
      try { shadow.innerHTML = ''; } catch (e) {}
    };
  }, []);
  return React.createElement('div', {
    ref: hostRef,
    'data-dsh-video-workbench': '',
    style: { flex: '1 1 auto', minHeight: 0, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }
  });
}

// DSH plugin detail → Settings tab → bundle config slot.
const __VS_BUNDLE_SKINS__ = [
  { id: 'paper', name: '晨光纸白', en: 'Luminous Light', tone: '浅色 · 暖白纸感', desc: '暖白纸感底、纯白圆角卡片与橙红点缀。' },
  { id: 'handmade', name: '手作手帐', en: 'Handmade Journal', tone: '暖纸 · 手帐拼贴', desc: '旧纸肌理、楷体墨字与砖红批注。' },
  { id: 'studio', name: '暗场剪辑台', en: 'Dark Studio', tone: '深色 · 专业剪辑台', desc: '石墨黑底、琥珀橙播放头与等宽时间码。' }
];

function BundleSkinSettings() {
  const rootRef = React.useRef(null);
  React.useEffect(function () {
    const el = rootRef.current;
    if (!el) return undefined;
    let disposed = false;
    let skin = 'paper';
    let busy = false;
    let msg = '';
    let msgKind = '';
    let focusAfterPaint = null;
    let modelLoading = true;
    let modelSaving = false;
    let modelData = null;
    let modelMsg = '';
    let modelMsgKind = '';
    let focusModelControl = null;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-vs-bskin', '');
    styleEl.textContent = __VS_BUNDLE_CSS__;
    document.head.appendChild(styleEl);
    const metaOf = function (id) { return __VS_BUNDLE_SKINS__.filter(function (s) { return s.id === id; })[0]; };
    const escHtml = function (v) {
      return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
      });
    };
    const encodeModelVal = function (provider, model) { return JSON.stringify([provider, model]); };
    const decodeModelVal = function (v) {
      try {
        const arr = JSON.parse(v);
        if (Array.isArray(arr) && arr.length === 2 && typeof arr[0] === 'string' && typeof arr[1] === 'string') return arr;
      } catch (e) {}
      return null;
    };
    const findCatalogModel = function (groups, provider, model) {
      for (const g of (groups || [])) {
        if (g.id !== provider) continue;
        const hit = (g.models || []).filter(function (m) { return m.id === model; })[0];
        if (hit) return hit;
      }
      return null;
    };
    const modelOptionText = function (m) {
      if (!m) return '';
      return m.name && m.name !== m.id ? (m.name + '（' + m.id + '）') : m.id;
    };
    const selectionText = function (sel, groups) {
      if (!sel || !sel.provider || !sel.model) return '未配置';
      const m = findCatalogModel(groups, sel.provider, sel.model);
      const base = sel.provider + '/' + sel.model;
      return m && m.name && m.name !== m.id ? (base + ' · ' + m.name) : base;
    };
    function applyModelPayload(j) {
      modelData = {
        selected: j.selected || null,
        defaultSelection: j.defaultSelection || null,
        effectiveSelection: j.effectiveSelection || null,
        groups: Array.isArray(j.groups) ? j.groups : [],
        failures: Array.isArray(j.failures) ? j.failures : [],
        catalogError: j.catalogError || ''
      };
    }
    function renderModelHtml() {
      const groups = modelData ? modelData.groups : [];
      const sel = modelData ? modelData.selected : null;
      const def = modelData ? modelData.defaultSelection : null;
      const totalModels = groups.reduce(function (n, g) { return n + (g.models ? g.models.length : 0); }, 0);
      let inner = '';
      if (modelLoading) {
        inner = '<div class="vs-bmodel-loading" role="status">正在读取 DSH 可选模型列表…</div>';
      } else {
        const curVal = sel ? encodeModelVal(sel.provider, sel.model) : '';
        const defText = def ? selectionText(def, groups) : '未配置';
        let opts = '<option value="">' + escHtml('跟随 DSH 默认模型（' + defText + '）') + '</option>';
        let foundCur = !sel;
        groups.forEach(function (g) {
          opts += '<optgroup label="' + escHtml(g.name + (g.name !== g.id ? ' · ' + g.id : '')) + '">';
          (g.models || []).forEach(function (m) {
            const v = encodeModelVal(g.id, m.id);
            if (v === curVal) foundCur = true;
            opts += '<option value="' + escHtml(v) + '">' + escHtml(modelOptionText(m)) + '</option>';
          });
          opts += '</optgroup>';
        });
        if (!foundCur && sel) {
          opts += '<option value="' + escHtml(curVal) + '">' + escHtml('已保存但当前不在可选列表：' + sel.provider + '/' + sel.model) + '</option>';
        }
        const curModel = sel ? findCatalogModel(groups, sel.provider, sel.model) : null;
        let effortField = '';
        if (curModel && curModel.reasoning && curModel.reasoning.efforts && curModel.reasoning.efforts.length) {
          const curEffort = (sel && sel.reasoningEffort) || '';
          let eOpts = '<option value="">' + escHtml('模型默认推理强度' + (curModel.reasoning.defaultEffort ? '（' + curModel.reasoning.defaultEffort + '）' : '')) + '</option>';
          curModel.reasoning.efforts.forEach(function (ef) {
            eOpts += '<option value="' + escHtml(ef.id) + '">' + escHtml(ef.name + (ef.name !== ef.id ? '（' + ef.id + '）' : '')) + '</option>';
          });
          effortField = '<div class="vs-bmodel-field"><label class="vs-bmodel-label" for="vs-bmodel-effort">推理强度（可选）</label>' +
            '<select id="vs-bmodel-effort" class="vs-bmodel-select" data-vs-effort-select' + (modelSaving ? ' disabled' : '') + '>' + eOpts + '</select></div>';
        }
        const eff = modelData.effectiveSelection;
        inner = '<div class="vs-bmodel-card">' +
          '<div class="vs-bmodel-row"><div class="vs-bmodel-field"><label class="vs-bmodel-label" for="vs-bmodel-select">生成模型（可选模型与 DSH 同步）</label>' +
          '<select id="vs-bmodel-select" class="vs-bmodel-select" data-vs-model-select aria-label="生成模型"' + (modelSaving ? ' disabled' : '') + '>' + opts + '</select></div>' +
          effortField +
          '<button type="button" class="vs-bmodel-btn" data-vs-model-refresh' + (modelSaving ? ' disabled' : '') + '>刷新模型列表</button></div>' +
          (eff ? '<div class="vs-bmodel-effective">当前生效模型：<code>' + escHtml(eff.provider + '/' + eff.model) + '</code>' + (eff.reasoningEffort ? ' · 推理强度 ' + escHtml(eff.reasoningEffort) : '') + '</div>' : '') +
          '<div class="vs-bmodel-meta">共 ' + totalModels + ' 个可选模型，来自 DSH ' + groups.length + ' 个提供方分组。用于剧本、角色提示词、脚本、关键帧、分镜提示词与声音建议的生成 / 重新生成；点选立即生效并自动保存。</div>' +
          (modelData.catalogError ? '<div class="vs-bmodel-warn">模型目录读取异常：' + escHtml(modelData.catalogError) + '</div>' : '') +
          (modelData.failures.length ? '<div class="vs-bmodel-warn">部分提供方读取失败：' + escHtml(modelData.failures.slice(0, 3).map(function (f) { return (f.name || f.id) + '（' + f.message + '）'; }).join('；')) + '</div>' : '') +
          '<div class="vs-bmodel-foot"><span>保存在插件状态文件 video-workbench/state.json 的 modelSelection，不影响 DSH 全局默认模型。</span>' +
          '<span class="vs-bmodel-msg" data-kind="' + escHtml(modelMsgKind) + '" role="status" aria-live="polite">' + escHtml(modelMsg) + '</span></div>' +
          '</div>';
      }
      const badgeText = !modelLoading && modelData && modelData.selected ? '插件指定模型' : '跟随 DSH 默认';
      const badgeCls = !modelLoading && modelData && modelData.selected ? ' is-custom' : '';
      return '<div class="vs-bmodel" aria-busy="' + ((modelLoading || modelSaving) ? 'true' : 'false') + '">' +
        '<div class="vs-bmodel-head"><div><div class="vs-bmodel-kicker">模型</div><h3 class="vs-bmodel-title">提示词生成模型</h3>' +
        '<p class="vs-bmodel-lede">默认跟随 DSH 的当前默认模型；也可以在这里指定一个 DSH 可选模型，仅用于造梦工厂的文本与提示词生成，不影响全局默认模型。</p></div>' +
        '<span class="vs-bmodel-badge' + badgeCls + '">' + escHtml(badgeText) + '</span></div>' + inner + '</div>';
    }
    function paint() {
      if (disposed) return;
      const cur = metaOf(skin) || __VS_BUNDLE_SKINS__[0];
      let cards = '';
      __VS_BUNDLE_SKINS__.forEach(function (s) {
        const on = s.id === cur.id;
        cards += '<button type="button" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" tabindex="' + (on ? '0' : '-1') + '" class="vs-bskin-card' + (on ? ' is-active' : '') + '" data-vs-skin="' + s.id + '">' +
          '<span class="vs-bskin-pv vs-bskin-pv-' + s.id + '" aria-hidden="true"><span class="pv-top"><i></i><i></i><i></i></span><span class="pv-hero"><i class="pv-thumb"></i><span class="pv-lines"><i></i><i></i><i></i></span></span><span class="pv-cards"><i></i><i></i><i></i></span></span>' +
          '<span class="vs-bskin-meta"><span class="vs-bskin-name">' + s.name + ' <em>' + s.en + '</em></span><span class="vs-bskin-tone">' + s.tone + '</span><span class="vs-bskin-desc">' + s.desc + '</span></span>' +
          '<span class="vs-bskin-state">' + (on ? '✓ 使用中' : '选择这款皮肤') + '</span></button>';
      });
      el.innerHTML = '<div class="vs-bskin-settings">' + renderModelHtml() +
        '<div class="vs-bskin" aria-busy="' + (busy ? 'true' : 'false') + '"><div class="vs-bskin-head"><div><div class="vs-bskin-kicker">外观</div><h3 class="vs-bskin-title">皮肤</h3><p class="vs-bskin-lede">给「造梦工厂」选一套界面气质。三款皮肤共用同一份数据与全部功能，点选立即生效并自动保存。</p></div><span class="vs-bskin-current">当前 · ' + cur.name + '</span></div>' +
        '<div class="vs-bskin-grid" role="radiogroup" aria-label="皮肤">' + cards + '</div>' +
        '<div class="vs-bskin-foot"><span>皮肤偏好保存在 DSH 配置目录的 video-workbench/state.json，不写入原项目文件。</span><span class="vs-bskin-msg" data-kind="' + msgKind + '" role="status" aria-live="polite">' + msg + '</span></div></div></div>';
      if (modelData) {
        const mSel = el.querySelector('[data-vs-model-select]');
        if (mSel) mSel.value = modelData.selected ? encodeModelVal(modelData.selected.provider, modelData.selected.model) : '';
        const eSel = el.querySelector('[data-vs-effort-select]');
        if (eSel) eSel.value = (modelData.selected && modelData.selected.reasoningEffort) || '';
      }
      if (focusAfterPaint) {
        const fb = el.querySelector('[data-vs-skin="' + focusAfterPaint + '"]');
        if (fb) fb.focus();
        focusAfterPaint = null;
      }
      if (focusModelControl) {
        const selMap = { select: '[data-vs-model-select]', effort: '[data-vs-effort-select]', refresh: '[data-vs-model-refresh]' };
        const target = el.querySelector(selMap[focusModelControl] || '[data-vs-model-select]');
        focusModelControl = null;
        if (target && !target.disabled) target.focus();
      }
    }
    function loadModels(manual) {
      if (modelSaving) return;
      modelLoading = true;
      if (!manual) { modelMsg = ''; modelMsgKind = ''; }
      paint();
      fetch('/video-workbench/api/model-settings', { cache: 'no-store', headers: { accept: 'application/json' } })
        .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (!r.ok || !j || !j.ok) throw new Error((j && j.error) || ('HTTP ' + r.status)); return j; }); })
        .then(function (j) {
          if (disposed) return;
          applyModelPayload(j);
          modelLoading = false;
          if (manual) {
            const total = modelData.groups.reduce(function (n, g) { return n + (g.models ? g.models.length : 0); }, 0);
            modelMsg = '模型列表已刷新（共 ' + total + ' 个可选模型）'; modelMsgKind = 'ok'; focusModelControl = 'refresh';
          }
          paint();
        })
        .catch(function (err) {
          if (disposed) return;
          modelLoading = false;
          if (!modelData) modelData = { selected: null, defaultSelection: null, effectiveSelection: null, groups: [], failures: [], catalogError: '' };
          modelMsg = '读取模型列表失败：' + (err && err.message ? err.message : String(err)); modelMsgKind = 'error';
          paint();
        });
    }
    function saveModelSelection(nextSel, focusKind) {
      if (modelSaving || modelLoading) return;
      modelSaving = true; modelMsg = '保存中…'; modelMsgKind = ''; focusModelControl = focusKind || 'select';
      paint();
      fetch('/video-workbench/api/model-settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selection: nextSel }) })
        .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (!r.ok || !j || !j.ok) throw new Error((j && j.error) || ('HTTP ' + r.status)); return j; }); })
        .then(function (j) {
          if (disposed) return;
          applyModelPayload(j);
          modelSaving = false;
          modelMsg = nextSel
            ? '已设置生成模型：' + selectionText(modelData.selected, modelData.groups) + '，立即生效。'
            : '已恢复跟随 DSH 默认模型（当前：' + selectionText(modelData.defaultSelection, modelData.groups) + '）。';
          modelMsgKind = 'ok';
          try { window.dispatchEvent(new CustomEvent('dsh-video-workbench:model', { detail: { selection: modelData.selected } })); } catch (e) {}
          paint();
        })
        .catch(function (err) {
          if (disposed) return;
          modelSaving = false;
          modelMsg = '保存失败：' + (err && err.message ? err.message : String(err)); modelMsgKind = 'error';
          paint();
        });
    }
    function choose(next) {
      if (busy || !metaOf(next) || next === skin) return;
      focusAfterPaint = next;
      busy = true; msg = '保存中…'; msgKind = ''; paint();
      let skinUpdatedAt = 0;
      fetch('/video-workbench/api/state', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : { ok: false }; })
        .then(function (j) {
          const saved = j && j.ok && j.state && typeof j.state === 'object' ? j.state : {};
          const baseSaved = JSON.parse(JSON.stringify(saved));
          saved.skin = next;
          saved.skinUpdatedAt = Date.now();
          skinUpdatedAt = saved.skinUpdatedAt;
          saved._baseState = baseSaved;
          return fetch('/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(saved) })
            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
        })
        .then(function (savedResult) {
          if (disposed) return;
          if (savedResult && savedResult.state && savedResult.state.skinUpdatedAt) skinUpdatedAt = savedResult.state.skinUpdatedAt;
          skin = next; busy = false; msg = '已切换到「' + metaOf(next).name + '」，立即生效。'; msgKind = 'ok';
          focusAfterPaint = next; paint();
          try { window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: next, skinUpdatedAt: skinUpdatedAt } })); } catch (e) {}
        })
        .catch(function (err) {
          if (disposed) return;
          busy = false; msg = '保存失败：' + (err && err.message ? err.message : String(err)); msgKind = 'error';
          focusAfterPaint = next; paint();
        });
    }
    function onClick(e) {
      const refreshBtn = e.target && e.target.closest ? e.target.closest('[data-vs-model-refresh]') : null;
      if (refreshBtn) { loadModels(true); return; }
      const btn = e.target && e.target.closest ? e.target.closest('[data-vs-skin]') : null;
      if (btn) choose(btn.getAttribute('data-vs-skin'));
    }
    function onChange(e) {
      const t = e.target;
      if (!t || !t.getAttribute) return;
      if (t.getAttribute('data-vs-model-select') !== null) {
        const pair = t.value ? decodeModelVal(t.value) : null;
        saveModelSelection(pair ? { provider: pair[0], model: pair[1] } : null, 'select');
      } else if (t.getAttribute('data-vs-effort-select') !== null) {
        const s = modelData && modelData.selected;
        if (!s) return;
        const next = { provider: s.provider, model: s.model };
        if (t.value) next.reasoningEffort = t.value;
        saveModelSelection(next, 'effort');
      }
    }
    function onKeyDown(e) {
      if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].indexOf(e.key) === -1) return;
      const btn = e.target && e.target.closest ? e.target.closest('[data-vs-skin]') : null;
      if (!btn) return;
      e.preventDefault();
      const ids = __VS_BUNDLE_SKINS__.map(function (s) { return s.id; });
      let i = ids.indexOf(btn.getAttribute('data-vs-skin'));
      if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = ids.length - 1;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') i = (i + 1) % ids.length;
      else i = (i - 1 + ids.length) % ids.length;
      if (ids[i] !== skin) choose(ids[i]);
    }
    function onSkinEvent(e) {
      const next = e && e.detail && e.detail.skin;
      if (next && metaOf(next) && next !== skin) { skin = next; paint(); }
    }
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    el.addEventListener('keydown', onKeyDown);
    window.addEventListener('dsh-video-workbench:skin', onSkinEvent);
    el.innerHTML = '<div class="vs-bskin-loading">正在读取皮肤设置…</div>';
    loadModels(false);
    fetch('/video-workbench/api/state', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (disposed) return; if (j && j.ok && j.state && metaOf(j.state.skin)) skin = j.state.skin; paint(); })
      .catch(function () { if (!disposed) paint(); });
    return function () {
      disposed = true;
      el.removeEventListener('click', onClick);
      el.removeEventListener('change', onChange);
      el.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('dsh-video-workbench:skin', onSkinEvent);
      try { styleEl.remove(); } catch (e) {}
    };
  }, []);
  return React.createElement('div', { ref: rootRef, 'data-dsh-video-workbench-settings': '' });
}

const inject = ['slots'];
function apply(ctx) {
  ctx.slots.inject('main', function () {
    return ctx.slots.register({ name: 'main', key: 'video-workbench' }, WorkbenchPage);
  });
  ctx.slots.inject('sidebar.panellist', function () {
    return ctx.slots.register({ name: 'sidebar.panellist', id: 'video-workbench', order: 24, label: '造梦工厂' }, VideoWorkbenchIcon);
  });
  ctx.slots.inject('plugins.bundle.config', function () {
    return ctx.slots.register({ name: 'plugins.bundle.config', key: 'dsh-video-workbench' }, BundleSkinSettings);
  });
}

if (typeof window !== 'undefined' && window.__DSH_VS_TEST__) {
  window.__dshVideoWorkbenchTest = { bootWorkbench: bootWorkbench, css: __VS_CSS__, shell: __VS_SHELL__, WorkbenchPage: WorkbenchPage, BundleSkinSettings: BundleSkinSettings };
}

module.exports = { inject: inject, apply: apply };
`;

const out = [
  '/* GENERATED by plugin/scripts/build.mjs — do not edit by hand. */',
  'window.__ModuleLoader__.load({',
  '  id: ' + JSON.stringify(pkg.name) + ',',
  '  factory: function (require) {',
  '    var module = { exports: {} }; var exports = module.exports;',
  "    const React = require('react');",
  '    const __VS_CSS__ = ' + JSON.stringify(css) + ';',
  '    const __VS_FONT_CSS__ = ' + JSON.stringify(fontCss) + ';',
  '    const __VS_SHELL__ = ' + JSON.stringify(shell) + ';',
  '    const __VS_BUNDLE_CSS__ = ' + JSON.stringify(bundleCss) + ';',
  runtime,
  wrapper,
  '    return module.exports;',
  '  }',
  '});',
  ''
].join('\n');

const outFile = path.join(pluginDir, 'lib', 'client.js');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, out, 'utf8');

// quick syntax check of generated file (as a classic script)
new Function(out.replace(/^\/\*.*\*\/\n/, '')); // eslint-disable-line no-new-func

console.log('[build] wrote ' + path.relative(workspace, outFile) + ' (' + (out.length / 1024).toFixed(1) + ' KiB)');
console.log('[build] skins: paper / handmade / studio · data snapshot included · assets served at /video-workbench/assets/');
