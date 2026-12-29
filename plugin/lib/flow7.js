/**
 * dsh-video-workbench — 7-module pipeline (剧本 → 角色 → 脚本 → 关键帧 → 分镜 → 声音 → 成品).
 *
 * Responsibilities:
 *  - Text writes ONLY fixed plugin-managed filenames inside the 7 fixed subfolders of a project root.
 *  - Media files are never modified or overwritten. User-initiated media imports (media-import.js)
 *    copy NEW files into module folders and keep slot bindings in .video-workbench-media.json.
 *  - Import initial script & storyboard from an existing merged markdown in 01.剧本.
 *  - Scan media files in 02.角色 / 04.关键帧 / 05.分镜 / 06.声音 / 07.成品 (read-only, served via folder-media).
 *  - Call the real DSH LLM service (ctx.llm.stream) to generate structured JSON for each stage,
 *    validate it, and retry once on malformed JSON. Never silently falls back to local fake text.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto, { randomUUID } from 'node:crypto';
import { parseShotInfo, readMp4Info } from './folder-scan.js';
import { readMediaManifest, listInboxFiles, ensureInboxDir } from './media-import.js';
import { buildStagePromptPack } from './prompt-packs.js';
import { FLOW7_CONFIG, FLOW7_STAGES, FLOW7_UPSTREAM } from './flow7-config.js';

export { FLOW7_CONFIG, FLOW7_STAGES, FLOW7_UPSTREAM };

export function getFlow7Spec(keyOrView) {
  return FLOW7_STAGES.find((s) => s.key === keyOrView || s.view === keyOrView) || null;
}

function normKey(p) { return process.platform === 'win32' ? String(p).toLowerCase() : String(p); }

function folderIdFor(realDir) {
  return 'fl' + crypto.createHash('sha1').update(normKey(realDir)).digest('hex').slice(0, 12);
}

function folderMediaUrl(folderId, relPosix) {
  return '/video-workbench/folder-media/' + encodeURIComponent(folderId) + '/' +
    relPosix.split('/').map(encodeURIComponent).join('/');
}

export function resolveFlow7Root(rootInput, rootResolver) {
  if (typeof rootInput !== 'string' || !rootInput.trim()) {
    throw Object.assign(new Error('缺少项目根目录'), { status: 400 });
  }
  const mapped = typeof rootResolver === 'function' ? rootResolver(rootInput.trim()) : rootInput.trim();
  let real;
  try { real = fs.realpathSync(path.resolve(mapped)); }
  catch { throw Object.assign(new Error('项目文件夹不存在或不可访问：' + rootInput), { status: 404 }); }
  if (!fs.statSync(real).isDirectory()) {
    throw Object.assign(new Error('项目路径不是文件夹：' + rootInput), { status: 400 });
  }
  return real;
}

export const FLOW7_SUBDIRS = FLOW7_STAGES.map((stage) => stage.subdir);
export const FLOW7_INBOX_SUBDIR = '素材收件箱';
export const FLOW7_PROJECT_DIRS = FLOW7_SUBDIRS.concat([FLOW7_INBOX_SUBDIR]);

/**
 * A new project is a direct child folder of the selected outer folder.
 * Reject path syntax, Windows-reserved names and names that would resolve elsewhere.
 */
export function normalizeFlow7ProjectName(input) {
  if (typeof input !== 'string') {
    throw Object.assign(new Error('请输入新项目的名称'), { status: 400, field: 'name' });
  }
  const name = input.trim();
  if (!name) throw Object.assign(new Error('请输入新项目的名称'), { status: 400, field: 'name' });
  if (name.length > 80) throw Object.assign(new Error('项目名称最多 80 个字符'), { status: 400, field: 'name' });
  if (name === '.' || name === '..') {
    throw Object.assign(new Error('项目名称不能是 . 或 ..'), { status: 400, field: 'name' });
  }
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(name)) {
    throw Object.assign(new Error('项目名称不能包含 \\ / : * ? " < > | 等字符'), { status: 400, field: 'name' });
  }
  if (/[. ]$/.test(name)) {
    throw Object.assign(new Error('项目名称不能以空格或句点结尾'), { status: 400, field: 'name' });
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(name)) {
    throw Object.assign(new Error('该名称是系统保留名称，请换一个'), { status: 400, field: 'name' });
  }
  return name;
}

/**
 * Create a direct child project folder with the seven fixed module folders plus 素材收件箱.
 * Never reuses an existing path, and removes only newly-created empty folders on failure.
 */
export function createFlow7Project(rootInput, projectName, rootResolver) {
  const rootReal = resolveFlow7Root(rootInput, rootResolver);
  const name = normalizeFlow7ProjectName(projectName);
  const target = path.resolve(rootReal, name);
  if (normKey(path.dirname(target)) !== normKey(rootReal)) {
    throw Object.assign(new Error('项目文件夹必须直接创建在所选文件夹内'), { status: 400 });
  }
  const made = [];
  try {
    fs.mkdirSync(target);
    made.push(target);
    for (const subdir of FLOW7_PROJECT_DIRS) {
      const dir = path.join(target, subdir);
      fs.mkdirSync(dir);
      made.push(dir);
    }
  } catch (err) {
    for (let i = made.length - 1; i >= 0; i--) {
      try { fs.rmdirSync(made[i]); } catch { /* only empty folders created by this call are removed */ }
    }
    if (err && err.code === 'EEXIST') {
      throw Object.assign(new Error('同名文件夹已存在：' + name + '，请换一个名称'), { status: 409, field: 'name' });
    }
    throw Object.assign(new Error('创建项目文件夹失败：' + (err && err.message ? err.message : String(err))), { status: 500 });
  }
  return {
    ok: true,
    name,
    rootDir: rootReal,
    path: fs.realpathSync(target),
    subdirs: FLOW7_PROJECT_DIRS.slice(),
    inboxSubdir: FLOW7_INBOX_SUBDIR
  };
}

/** Safe absolute path for a fixed stage file inside root. Never creates folders on read. */
function stageFileAbs(rootReal, key, createParent) {
  const spec = getFlow7Spec(key);
  if (!spec || !spec.file) throw Object.assign(new Error('该模块不支持文本保存到文件：' + key), { status: 400 });
  const dirAbs = path.resolve(rootReal, spec.subdir);
  const fileAbs = path.resolve(dirAbs, spec.file);
  if (!normKey(fileAbs).startsWith(normKey(dirAbs + path.sep))) {
    throw Object.assign(new Error('非法文件路径'), { status: 400 });
  }
  if (createParent) fs.mkdirSync(dirAbs, { recursive: true });
  // Symlink guard on parent directory
  if (fs.existsSync(dirAbs)) {
    const realDir = fs.realpathSync(dirAbs);
    if (normKey(realDir) !== normKey(rootReal) && !normKey(realDir).startsWith(normKey(rootReal + path.sep))) {
      throw Object.assign(new Error('子目录是指向项目外的符号链接，拒绝写入'), { status: 403 });
    }
  }
  return { fileAbs, rel: spec.subdir + '/' + spec.file, dirAbs };
}

export function atomicWriteText(fileAbs, text) {
  const tmp = fileAbs + '.tmp-' + process.pid + '-' + Date.now().toString(36) + '-' + randomUUID().slice(0, 8);
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    renameWithRetrySync(tmp, fileAbs);
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

// Windows antivirus / indexer briefly holds handles after a rename; retry EPERM/EBUSY
// with short backoff (max ~105ms total) instead of failing a legitimate save.
export function renameWithRetrySync(src, dst) {
  const backoff = [0, 15, 30, 60];
  let lastErr = null;
  const sab = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; i < backoff.length; i++) {
    if (backoff[i] > 0) Atomics.wait(sab, 0, 0, backoff[i]);
    try { fs.renameSync(src, dst); return; } catch (err) {
      lastErr = err;
      if (!err || (err.code !== 'EPERM' && err.code !== 'EBUSY' && err.code !== 'EACCES')) throw err;
    }
  }
  throw lastErr;
}

// ---------------- Markdown serializers & parsers (round-trip safe) ----------------

function cleanCell(s) {
  return String(s == null ? '' : s)
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function parseTableRows(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const tables = [];
  let cur = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (t.startsWith('|') && t.endsWith('|')) cur.push(t);
    else { if (cur.length) tables.push(cur); cur = []; }
  }
  if (cur.length) tables.push(cur);
  const shots = [];
  for (const rows of tables) {
    const cellsOf = (line) => line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.replace(/\\\|/g, '|').replace(/\*\*/g, '').trim());
    const headCells = cellsOf(rows[0]);
    const header = headCells.join(' ');
    if (!/镜号|镜头/.test(header) || !/景别|画面/.test(header)) continue;
    const jyIdx = headCells.findIndex((h) => /剪映/.test(h));
    for (let i = 1; i < rows.length; i++) {
      const c = cellsOf(rows[i]);
      if (!c.length || /^[-:\s]+$/.test(c.join(''))) continue;
      const label = (c[0] || '').replace(/\s+/g, '').trim();
      if (!label) continue;
      const dur = (c[1] || '').replace(/秒/g, '').trim();
      const combined = c[2] || '';
      const sound = c[3] || '';
      const shot = { label, dur: dur || '5', combined, sound };
      const jy = jyIdx >= 0 ? String(c[jyIdx] || '').trim() : '';
      if (jy) shot.jianyingTransition = jy;
      shots.push(shot);
    }
  }
  return shots;
}

export function serializeStoryboard(shots, globalStyle, aspect) {
  const rows = (shots || []).map((s) => '| ' + cleanCell(s.label) + ' | ' + cleanCell(String(s.dur || '').replace(/秒/g, '')) +
    ' | ' + cleanCell(s.combined) + ' | ' + cleanCell(s.sound) + ' | ' + cleanCell(s.jianyingTransition || '') + ' |');
  const head = ['# 分镜脚本', ''];
  if (String(globalStyle || '').trim()) {
    head.push('## 全局风格与画幅', '画幅：' + (String(aspect || '').trim() || '16:9'), String(globalStyle).trim(), '');
  }
  return head.concat([
    '| 镜号 | 建议秒数 | 景别与运镜：画面与角色动作：转场 | 音乐与音效 | 剪映切镜建议 |',
    '|---|---|---|---|---|'
  ]).concat(rows).join('\n') + '\n';
}

export function parseStoryboard(text) {
  return parseTableRows(text);
}

export function serializeStageContent(key, payload) {
  switch (key) {
    case 'script':
      return String(payload.scriptText || '').trim() + '\n';
    case 'char': {
      const lines = ['# 角色提示词', ''];
      (payload.items || []).forEach((it) => {
        lines.push('## 角色 ' + String(it.key || it.name || '').trim(), '', String(it.prompt || '').trim(), '');
      });
      return lines.join('\n').replace(/\n{4,}/g, '\n\n\n') + '\n';
    }
    case 'storyboard':
      return serializeStoryboard(payload.shots || payload.storyboard || [], payload.globalStyle, payload.aspect);
    case 'keyframe': {
      const lines = ['# 关键帧提示词', ''];
      (payload.items || []).forEach((it) => {
        const lp = String(it.lastPrompt || '').trim();
        lines.push('## 镜头 ' + String(it.label).trim(), '');
        if (lp) {
          lines.push('### 首帧提示词', '', String(it.prompt || '').trim(), '', '### 尾帧提示词', '', lp, '');
        } else {
          lines.push(String(it.prompt || '').trim(), '');
        }
      });
      return lines.join('\n') + '\n';
    }
    case 'shot': {
      const lines = ['# 分镜提示词', ''];
      (payload.items || []).forEach((it) => {
        lines.push('## 镜头 ' + String(it.label).trim(), '', String(it.prompt || '').trim(), '');
      });
      return lines.join('\n') + '\n';
    }
    case 'sound': {
      const lines = ['# 声音方案', '', '## 整体背景音乐', '', String(payload.bgm || '').trim(), ''];
      (payload.cues || []).forEach((c) => {
        lines.push('## 镜头 ' + String(c.label).trim(), '', String(c.sfx || '').trim(), '');
      });
      return lines.join('\n') + '\n';
    }
    default:
      throw Object.assign(new Error('未知的保存文件类型：' + key), { status: 400 });
  }
}

export function parseStageContent(key, text) {
  const clean = String(text || '').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (key === 'script') return { scriptText: clean.trim() };
  if (key === 'storyboard') {
    const lines = clean.split('\n');
    let globalStyle = '', aspect = '';
    for (let i = 0; i < lines.length; i++) {
      const hm = lines[i].match(/^##\s+(.+?)\s*$/);
      if (!hm || !/^全局风格/.test(hm[1])) continue;
      const bodyLines = [];
      for (let j = i + 1; j < lines.length; j++) {
        const t = lines[j].trim();
        if (t.startsWith('|') || /^#{1,6}\s+/.test(t)) break;
        bodyLines.push(lines[j]);
      }
      let body = bodyLines.join('\n').trim();
      const m = body.match(/^画幅[：:]\s*([^\n]+)\n?/);
      if (m) { aspect = m[1].trim(); body = body.slice(m[0].length).trim(); }
      globalStyle = body;
      break;
    }
    return { globalStyle, aspect, storyboardShots: parseStoryboard(clean) };
  }
  if (key === 'keyframe') {
    const items = [];
    const parts = clean.split(/^##\s+/m);
    for (let i = 1; i < parts.length; i++) {
      const nl = parts[i].indexOf('\n');
      const head = (nl >= 0 ? parts[i].slice(0, nl) : parts[i]).trim();
      const body = nl >= 0 ? parts[i].slice(nl + 1).trim() : '';
      const m = head.match(/^镜头\s*(.+)$/);
      const label = (m ? m[1] : head).trim();
      if (!label) continue;
      if (/^###\s+/m.test(body)) {
        let first = '', last = '';
        const subs = body.split(/^###\s+/m);
        for (let j = 1; j < subs.length; j++) {
          const snl = subs[j].indexOf('\n');
          const sh = (snl >= 0 ? subs[j].slice(0, snl) : subs[j]).trim();
          const sb = (snl >= 0 ? subs[j].slice(snl + 1) : '').trim();
          if (/^首帧/.test(sh)) first = sb;
          else if (/^尾帧/.test(sh)) last = sb;
        }
        items.push({ label, prompt: first, lastPrompt: last });
      } else {
        items.push({ label, prompt: body, lastPrompt: '' });
      }
    }
    return { items };
  }
  if (key === 'shot') {
    const items = [];
    const parts = clean.split(/^##\s+/m);
    for (let i = 1; i < parts.length; i++) {
      const nl = parts[i].indexOf('\n');
      const head = (nl >= 0 ? parts[i].slice(0, nl) : parts[i]).trim();
      const body = nl >= 0 ? parts[i].slice(nl + 1).trim() : '';
      const m = head.match(/^镜头\s*(.+)$/);
      const label = (m ? m[1] : head).trim();
      if (label) items.push({ label, prompt: body });
    }
    return { items };
  }
  if (key === 'char') {
    const parts = clean.split(/^##\s+/m);
    let globalStyle = '', aspect = '';
    const items = [];
    for (let i = 1; i < parts.length; i++) {
      const nl = parts[i].indexOf('\n');
      const head = (nl >= 0 ? parts[i].slice(0, nl) : parts[i]).trim();
      let body = nl >= 0 ? parts[i].slice(nl + 1).trim() : '';
      if (/^全局风格/.test(head)) {
        const m = body.match(/^画幅[：:]\s*([^\n]+)\n?/);
        if (m) { aspect = m[1].trim(); body = body.slice(m[0].length).trim(); }
        globalStyle = body;
      } else {
        const m = head.match(/^角色[：:\s]+(.+)$/);
        const key = (m ? m[1] : head).replace(/^\|\s*|\s*\|$/g, '').trim();
        if (key) items.push({ key, name: key.indexOf('角色') === 0 ? key : '角色' + key, prompt: body });
      }
    }
    return { globalStyle, aspect, items };
  }
  if (key === 'sound') {
    const parts = clean.split(/^##\s+/m);
    let bgm = '';
    const cues = [];
    for (let i = 1; i < parts.length; i++) {
      const nl = parts[i].indexOf('\n');
      const head = (nl >= 0 ? parts[i].slice(0, nl) : parts[i]).trim();
      const body = nl >= 0 ? parts[i].slice(nl + 1).trim() : '';
      if (/^整体背景音乐/.test(head)) bgm = body;
      else {
        const m = head.match(/^镜头\s*(.+)$/);
        const label = (m ? m[1] : head).trim();
        if (label) cues.push({ label, sfx: body });
      }
    }
    return { bgm, cues };
  }
  throw Object.assign(new Error('未知解析类型：' + key), { status: 400 });
}

/** Extract script body + storyboard table from an existing combined script .md */
export function parseLegacyScriptMd(text, sourceName) {
  const s = String(text || '').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  let scriptText = '';
  const m = s.match(/^#{2,4}\s*[^\n]*完整剧本[^\n]*$/m) || s.match(/^#{2,4}\s*[^\n]*剧本正文[^\n]*$/m);
  if (m && m.index !== undefined) {
    const after = s.slice(m.index + m[0].length);
    const nextH = after.search(/^##\s+/m);
    scriptText = (nextH >= 0 ? after.slice(0, nextH) : after).replace(/\*\*/g, '').trim();
  }
  if (!scriptText) {
    // Fallback: non-table prose paragraphs before the storyboard table
    const nonTable = s.split('\n').filter((l) => !l.trim().startsWith('|') && !/^#{1,4}\s/.test(l.trim()) && !l.trim().startsWith('>')).join('\n');
    scriptText = nonTable.replace(/\*\*/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 8000);
  }
  return { scriptText, storyboardShots: parseStoryboard(s), legacyFileName: sourceName || '' };
}

// ---------------- Disk read / write / media scan ----------------

const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const VID_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);
const AUD_EXTS = new Set(['.wav', '.mp3', '.m4a', '.aac', '.ogg', '.flac']);

const mp4ProbeCache = new Map();

function cachedMp4Info(abs, size, mtimeMs) {
  const key = abs;
  const hit = mp4ProbeCache.get(key);
  if (hit && hit.size === size && hit.mtimeMs === mtimeMs) return hit.info;
  const info = readMp4Info(abs);
  mp4ProbeCache.set(key, { size, mtimeMs, info });
  return info;
}

function listMediaFiles(rootReal, subdir, exts, folderId, withShotNum, isVideo) {
  const base = path.resolve(rootReal, subdir);
  const out = [];
  function visit(dir, relDir, depth) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      const rel = (relDir ? relDir + '/' : '') + e.name;
      if (e.isDirectory()) {
        if (depth < 2) visit(full, rel, depth + 1);
      } else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        if (!exts.has(ext)) continue;
        let size = 0, mtimeMs = 0;
        try { const st = fs.statSync(full); size = st.size; mtimeMs = Math.round(st.mtimeMs); } catch { continue; }
        const relPosix = rel.split(path.sep).join('/');
        const item = { name: e.name, rel: relPosix, url: folderMediaUrl(folderId, relPosix), size, ext, mtimeMs };
        const stem = e.name.replace(/\.[^.]+$/, '');
        const info = parseShotInfo(stem, relDir);
        const label = info && info.num ? (info.sub ? info.num + '-' + info.sub : String(info.num)) : null;
        item.label = label;
        if (withShotNum) item.shotNum = label ? Number(info.num) : null;
        item.kindHint = /尾帧|末帧/.test(stem) ? 'last' : (/首帧|起始帧/.test(stem) ? 'first' : null);
        if (isVideo) {
          const vi = ext === '.mp4' ? cachedMp4Info(full, size, mtimeMs) : null;
          if (vi) {
            if (typeof vi.duration === 'number') item.duration = vi.duration;
            if (vi.width) item.width = vi.width;
            if (vi.height) item.height = vi.height;
          }
        }
        out.push(item);
      }
    }
  }
  if (fs.existsSync(base) && fs.statSync(base).isDirectory()) visit(base, subdir, 1);
  out.sort((a, b) => naturalCompare(a.name, b.name));
  return out;
}

export function listFlow7Media(rootReal) {
  const folderId = folderIdFor(rootReal);
  return {
    charImages: listMediaFiles(rootReal, getFlow7Spec('char').subdir, IMG_EXTS, folderId, false, false),
    keyframeImages: listMediaFiles(rootReal, getFlow7Spec('keyframe').subdir, IMG_EXTS, folderId, true, false),
    shotVideos: listMediaFiles(rootReal, getFlow7Spec('shot').subdir, VID_EXTS, folderId, true, true),
    soundFiles: listMediaFiles(rootReal, getFlow7Spec('sound').subdir, AUD_EXTS, folderId, false, false),
    finalVideos: listMediaFiles(rootReal, getFlow7Spec('final').subdir, VID_EXTS, folderId, false, true)
  };
}

export function extractShotNum(fileName) {
  const m = String(fileName).match(/(?:镜头|镜)\s*(\d{1,3})/) || String(fileName).match(/(?:^|[^\d])(\d{1,3})(?!\d)/);
  return m ? Number(m[1]) : null;
}

function naturalCompare(a, b) {
  const ax = parseInt(String(a).match(/\d+/)?.[0] || '0', 10);
  const bx = parseInt(String(b).match(/\d+/)?.[0] || '0', 10);
  return ax - bx || String(a).localeCompare(String(b), 'zh-CN');
}

export function writeFlow7File(rootInput, key, content, rootResolver) {
  const rootReal = resolveFlow7Root(rootInput, rootResolver);
  const { fileAbs, rel } = stageFileAbs(rootReal, key, true);
  atomicWriteText(fileAbs, String(content ?? ''));
  return { ok: true, rootDir: rootReal, rel, bytes: Buffer.byteLength(String(content ?? ''), 'utf8') };
}

export function writeFlow7Payload(rootInput, key, payload, rootResolver) {
  return writeFlow7File(rootInput, key, serializeStageContent(key, payload || {}), rootResolver);
}

export function scanFlow7Disk(rootInput, opts = {}) {
  const rootReal = resolveFlow7Root(rootInput, opts.rootResolver);
  if (typeof opts.onAllowedRoot === 'function') opts.onAllowedRoot(rootReal);
  const folderId = folderIdFor(rootReal);

  const readStage = (key) => {
    const spec = getFlow7Spec(key);
    if (!spec || !spec.file) return { exists: false, content: '' };
    const { fileAbs } = stageFileAbs(rootReal, key, false);
    if (!fs.existsSync(fileAbs)) return { exists: false, content: '' };
    try { return { exists: true, content: fs.readFileSync(fileAbs, 'utf8').replace(/^﻿/, '') }; } catch { return { exists: false, content: '' }; }
  };

  const sFile = readStage('script');
  const cFile = readStage('char');
  const sbFile = readStage('storyboard');
  const kfFile = readStage('keyframe');
  const shFile = readStage('shot');
  const soFile = readStage('sound');

  let legacy = { scriptText: '', storyboardShots: [], legacyFileName: '' };
  if (!sFile.exists || !sbFile.exists) {
    const scriptSpec = getFlow7Spec('script');
    const scriptDir = path.resolve(rootReal, scriptSpec.subdir);
    try {
      const mds = fs.readdirSync(scriptDir).filter((f) => f.toLowerCase().endsWith('.md') && f !== scriptSpec.file).sort(naturalCompare);
      if (mds.length) {
        legacy = parseLegacyScriptMd(fs.readFileSync(path.join(scriptDir, mds[0]), 'utf8'), mds[0]);
      }
    } catch { /* optional legacy import */ }
  }

  const text = {};
  if (sFile.exists) text.scriptText = parseStageContent('script', sFile.content).scriptText;
  else text.scriptText = legacy.scriptText || '';

  if (cFile.exists) {
    const c = parseStageContent('char', cFile.content);
    text.charItems = c.items;
    if (c.globalStyle) { text.globalStyle = c.globalStyle; if (c.aspect) text.aspect = c.aspect; }
  }
  if (sbFile.exists) {
    const sb = parseStageContent('storyboard', sbFile.content);
    text.storyboardShots = sb.storyboardShots;
    if (sb.globalStyle) { text.globalStyle = sb.globalStyle; if (sb.aspect) text.aspect = sb.aspect; }
  } else if (legacy.storyboardShots.length) text.storyboardShots = legacy.storyboardShots;

  if (kfFile.exists) text.keyframes = parseStageContent('keyframe', kfFile.content).items;
  if (shFile.exists) text.shotPrompts = parseStageContent('shot', shFile.content).items;
  if (soFile.exists) {
    const s = parseStageContent('sound', soFile.content);
    text.soundBgm = s.bgm; text.soundCues = s.cues;
  }

  return {
    ok: true,
    rootDir: rootReal,
    folderId,
    files: {
      scriptExists: sFile.exists, charExists: cFile.exists, storyboardExists: sbFile.exists,
      keyframeExists: kfFile.exists, shotExists: shFile.exists, soundExists: soFile.exists,
      legacyFileName: legacy.legacyFileName || ''
    },
    text,
    media: listFlow7Media(rootReal),
    mediaBindings: readMediaManifest(rootReal, { recover: false, allowCorrupt: true }),
    inboxFiles: listInboxFiles(rootReal)
  };
}

// ---------------- LLM generation via DSH ctx.llm.stream ----------------

const STAGE_MARKERS = {
  script: '[flow7-stage:script]',
  char: '[flow7-stage:char]',
  storyboard: '[flow7-stage:storyboard]',
  keyframe: '[flow7-stage:keyframe]',
  shot: '[flow7-stage:shot]',
  sound: '[flow7-stage:sound]'
};

// Auto-detected reference image availability per shot slot (computed by frontend from real disk/bound media,
// excluding prototype placeholder fallbacks). No user mode selection needed.
function formatShotRefsForPrompt(shotRefs, onlyLabel) {
  const list = Array.isArray(shotRefs) ? shotRefs : [];
  const filtered = onlyLabel != null
    ? list.filter((x) => x && String(x.label) === String(onlyLabel))
    : list;
  if (!filtered.length) {
    return '（未检测到该镜槽位图片信息：若有首帧图请按情况 A 首帧图生撰写，否则按文生写全静态锚点。）';
  }
  const lines = filtered.map((it) => {
    const lbl = String(it.label);
    const hf = !!it.hasFirst, hl = !!it.hasLast;
    const rc = Math.max(0, Number(it.refCount) || 0);
    if (hf && hl) {
      return '镜头 ' + lbl + '：已导入首帧图与尾帧图，另有 ' + rc + ' 张参考候选图 → 按情况 B（首尾帧）写，首帧 @图片1、尾帧 @图片2' + (rc ? '，参考候选图从 @图片3 续编' : '');
    }
    if (hf && rc > 0) return '镜头 ' + lbl + '：已导入首帧图，另有 ' + rc + ' 张参考候选图 → 按情况 A（首帧图生）写，首帧 @图片1，参考候选图从 @图片2 起按需写用途';
    if (hf) return '镜头 ' + lbl + '：已导入首帧图，无其他参考图 → 按情况 A（首帧图生）写，只引用 @图片1 作为首帧';
    if (rc > 0) return '镜头 ' + lbl + '：未导入首帧图，但有 ' + rc + ' 张参考候选图 → 按情况 C（多参考）写，参考图从 @图片1 起连续编号并写足开场静态状态';
    return '镜头 ' + lbl + '：未导入任何参考图 → 按情况 D（文生视频）写，正文不出现 @图片 或参考帧字样';
  });
  return '各镜头槽位参考图实况（插件自动检测，据此为每镜自动选择对应情况的写法，正文里不要复述这份说明）：\n' + lines.join('\n');
}

function flow7TargetDuration(d) {
  const n = Math.round(Number(d && d.duration));
  if (!Number.isFinite(n)) return 30;
  return Math.min(60, Math.max(5, n));
}

function normalizeShotDur(value) {
  const n = Number(String(value == null ? '' : value).replace(/秒/g, '').trim());
  return String(Number.isFinite(n) && n > 0 ? Math.min(60, Math.max(1, Math.round(n))) : 5);
}

const CHAR_REF_ONLY_RULE = '角色写法硬约束：正文里凡是要指代角色，只能写成【角色A】【角色B】这种格式（直接写【角色A】，方括号内紧跟代号字母、不留空格，必须与输入「角色代号对照表」里的 tag 完全一致）。严禁出现角色的本名、外号或昵称（例如剧本里的“红铃铛小羊”这类名字必须改写成对应的【角色A】，原名一个字都不能留在正文里），严禁写不加括号的“角色A”，也严禁写发型发色、毛色、五官脸型、配饰、服装款式颜色材质、体型等任何外貌特征（只写姿态、朝向、位置、动作与道具状态，角色外貌由角色参考图提供）';

// Shot prompts go directly to external text-to-video tools. Only shots WITH reference images
// can rely on 【角色A】 + @图片N; pure text-to-video shots (case D) must carry appearance anchors.
const CHAR_SHOT_REF_RULE = '角色写法按该镜参考图实况区分：情况 A/B/C（有参考图）只写【角色A】【角色B】这种格式指代角色（直接写【角色A】，括号内紧跟字母不留空格，与对照表 tag 完全一致），不写本名外号或外貌（外貌由随附参考图锁定）；情况 D（未导入任何参考图的文生视频镜头）严禁只写【角色A】代号、严禁只写本名外号——必须直接用简短具体的外貌锚点（发型、年龄段、标志性服装等，提炼自输入的「角色外观资料」）描写人物指代角色，情况 D 正文里不出现【角色A】字样';

function formatCharAppearanceForPrompt(data) {
  const list = (data && data.charPrompts) || [];
  if (!Array.isArray(list) || !list.length) return '角色外观资料：（未提供角色外观文本；情况 D 请依据剧本给出简短外貌特征锚点）';
  const lines = [];
  list.slice(0, 12).forEach(function (c, i) {
    if (!c) return;
    const key = String(c.key || String.fromCharCode(65 + i)).trim();
    const raw = String(c.prompt || c.desc || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    if (raw) lines.push('- 角色' + key + '（内部代号【角色' + key + '】，仅供识别身份）外观资料：' + raw);
  });
  if (!lines.length) return '角色外观资料：（未提供角色外观文本；情况 D 请依据剧本给出简短外貌特征锚点）';
  return '角色外观资料（仅供无参考图的情况 D 提炼外貌锚点使用；有参考图的情况 A/B/C 不要把这些外貌写进正文）：\n' + lines.join('\n');
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildCharRoster(data) {
  const list = (data && (data.charPrompts || data.charItems)) || [];
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const roster = [];
  list.forEach((c, i) => {
    if (!c || typeof c !== 'object') return;
    let key = String(c.key == null ? '' : c.key).trim().replace(/^[【「\[]+|[】」\]]+$/g, '').replace(/^角色\s*/, '').trim();
    if (!key) key = String.fromCharCode(65 + (i % 26));
    const tag = '【角色' + key + '】';
    if (seen.has(tag)) return;
    seen.add(tag);
    roster.push({ key, tag, name: String(c.name || '').trim() });
  });
  return roster;
}

function formatCharRosterForPrompt(data) {
  const roster = buildCharRoster(data);
  if (!roster.length) return '（未提供角色表：请按出场顺序为每个角色分配【角色A】【角色B】…代号，严禁写名字或外貌）';
  return '角色代号对照表（tag 是正文里唯一允许的角色写法；name 仅供对照剧本里指的是谁，严禁把 name 写进正文）：\n' +
    JSON.stringify(roster.map((r) => ({ key: r.key, tag: r.tag, name: r.name })));
}

function enforceCharTags(text, roster) {
  const s = String(text || '');
  if (!s || !Array.isArray(roster) || !roster.length) return s;
  const entries = roster.slice().sort((a, b) => b.name.length - a.name.length);
  // 引号“…”内是逐字台词，保持原样不改；只清洗叙述/提示词正文
  return s.split(/(“[^”]*”)/g).map((seg, idx) => {
    if (idx % 2 === 1) return seg;
    let out = seg;
    for (const r of entries) {
      out = out.replace(new RegExp('「(角色' + escapeRegExp(r.key) + ')」', 'g'), r.tag);
      out = out.replace(new RegExp('(?<![【\\[])角色' + escapeRegExp(r.key) + '(?![】\\]])', 'g'), r.tag);
      if (r.name.length >= 2 && r.name !== '角色' + r.key) {
        out = out.replace(new RegExp('[【「]?\\s*' + escapeRegExp(r.name) + '\\s*[】」]?', 'g'), r.tag);
      }
    }
    return out;
  }).join('');
}

function buildLlmPrompt(stage, d) {
  const pack = buildStagePromptPack(stage);
  const common = '你是资深 AI 短剧导演与提示词工程师。请用中文输出专业、具体、可直接落地的文本。\n' +
    '硬性输出要求：只输出一个严格的 JSON 对象，不要 Markdown 代码围栏，不要前后解释文字，不要注释。所有字段均为字符串或数组。JSON 内字符串换行请用 \\n 转义。\n' +
    '项目信息：项目名=' + String(d.projectName || '未命名') + '。';
  const withPack = (sys) => sys + pack.text;
  let out;
  switch (stage) {
    case 'script': {
      const dur = flow7TargetDuration(d);
      out = {
        system: common + '\n' + STAGE_MARKERS.script + '\n任务：根据用户输入的视频描述创作一份完整的故事剧本，产出形式是纯叙事的连贯故事正文（像短篇小说正文那样把整部剧从头到尾讲完），不是拍摄脚本或分镜。\n' +
          '目标成片总时长严格为 ' + dur + ' 秒（规则包中关于其他时长区间的参考以本目标时长为准）：故事容量、情节密度与台词体量必须能在该时长内按自然语速与正常表演节奏演完（规则包语速估算后仍须留出动作与停顿时间），台词总字数尽量控制在 ' + Math.max(10, Math.round(dur * 3.5)) + ' 字以内；' +
          '短时长（如 5–10 秒）只写一个核心动作/冲突瞬间与直接结果的微叙事闭环，不要铺陈多场景复杂剧情，否则后续分镜无法装进目标时长。不要在正文里标注时长或时间分段。\n' +
          'JSON 结构：{"scriptText":"剧本正文（一整段或连续几段连贯的叙事长文，完整写完起因、发展、冲突转折与结局；关键台词用引号自然融入叙述；严禁【第X场】等分场标题、严禁 0:00-0:30 时间码或时间段落、严禁数字序号分条、严禁特写/中景/拉出等景别与运镜镜头语言）","globalStyle":"全局美术风格与色调质感建议","aspect":"建议画幅如 16:9 或 9:16","characters":[{"key":"A","name":"角色名或代号","desc":"年龄段/外形识别特征/默认造型一句话"}]}\n' +
          '分场脚本和镜头拆分由后续「脚本」模块负责，本阶段绝不输出脚本格式。若原项目已有参考风格，请保持一致，除非用户描述要求改变。',
        user: '目标成片总时长：' + dur + ' 秒\n\n用户想生成的视频描述：\n' + String(d.idea || '').trim() +
          (d.styleHint ? '\n\n现有风格参考：\n' + String(d.styleHint) : '') +
          (d.existingScript ? '\n\n上一版剧本（仅参考故事情节，不沿用其格式；即使上一版是分场/脚本格式，本次也必须改写为连贯叙事故事正文）：\n' + String(d.existingScript).slice(0, 4000) : ''),
        maxTokens: 16384
      };
      break;
    }
    case 'char':
      out = {
        system: common + '\n' + STAGE_MARKERS.char + '\n任务：根据已定稿剧本，产出每个角色的生图提示词（用户会拿提示词去外部平台生成角色参考图，供后续图生视频锁定人物一致性）。\n' +
          '「全局风格与画幅定调」由后续「脚本」模块统一产出，本阶段只输出角色 items，不要输出 globalStyle 或 aspect。\n' +
          'JSON 结构：{"items":[{"key":"A","name":"角色名","prompt":"完整角色生图提示词：默认单人单视图全身定妆照、双手自然空置、均匀纯色背景、含身份锚点+单一自洽造型+服装材质细节+贴合剧本画风的美术风格"}]}\n' +
          '每个出场主要角色都要有独立 item，key 简短（A/B/C 或 1/2），提示词要具体到可直接复制粘贴去生图，不要写“同上”。',
        user: '已定稿剧本：\n' + String(d.scriptText || '').slice(0, 10000) +
          '\n\n参考画幅：' + String(d.aspect || '16:9') +
          ((d.styleHint || d.globalStyle) ? '\n画风参考：' + String(d.styleHint || d.globalStyle) : '') +
          (Array.isArray(d.charactersHint) && d.charactersHint.length ? '\n已有角色线索：' + JSON.stringify(d.charactersHint.slice(0, 10)) : ''),
        maxTokens: 16384
      };
      break;
    case 'storyboard': {
      const dur = flow7TargetDuration(d);
      out = {
        system: common + '\n' + STAGE_MARKERS.storyboard + '\n任务：根据已定稿剧本与已定稿角色提示词，先产出「全局风格与画幅定调」，再先在 cutPlan 中做切镜判断，最后按判断结果拆分完整分镜脚本表。\n' +
          '切镜判断硬顺序（必须先识别是否需要切镜，再生成脚本）：先在 JSON 的 cutPlan 数组按剧情连续节拍逐条输出场景（scene）、本节拍前是否需要切镜（needCut 布尔值）、切或不切的具体理由（reason）与预计秒数（estDur），再据此生成 shots。凡 cutPlan 中 needCut=false 的连续节拍，在 shots 里必须合并进同一个镜头，不得另拆新镜。\n' +
          '三条切镜铁律：① 换场景必须切镜（地点空间改变、时间跳跃、现实与回忆/梦境切换一律切镜，严禁跨场景一镜到底）；② 场景不变且动作/视线/情绪/对话连贯就不切，用镜内运镜与走位承接，合并成 5–15 秒一镜到底，严禁每到 5 秒就切镜、严禁把连贯表演拆成多个 4–5 秒碎片（目标总时长 ≤15 秒且同场景连贯时通常 1 镜到底；单段确需超 15 秒才在连续动作闭合点衔接切分）；③ 确需切镜时要适当切，切后景别/机位/信息要有有效变化（如远景切近景看表情细节、近景拉回全景交代空间、说话者切关键听者反应），避免相邻同景别同角度原地硬切，也不为景别花样切碎连贯表演。\n' +
          '时长与镜数原则：不固定分镜数量，也不按每镜约 5 秒等分——先按上述切镜判断决定镜头边界，再随每个镜头应该的长短给 dur（常规叙事 5–12 秒、一镜到底 5–15 秒，仅短促反应插入可 1–4 秒；关键台词逐字保留、按自然语速给足时间，不为凑秒数删词或让人物加速说话）。\n' +
          '参考总时长约 ' + dur + ' 秒，不用严格固定秒数：各镜 dur 之和贴近该参考值即可，允许在参考值基础上适当增加 0–5 秒（即总和落在 ' + dur + '–' + (dur + 5) + ' 秒之间）。剧情完整、同场景连贯一镜到底与自然语速优先于卡秒数。完成判断后直接输出 JSON。\n' +
          '剪映切镜特效建议（jianyingTransition，每镜必填字符串）：写本镜结束 → 下一镜开始在剪映里怎么接。默认硬切不加特效（包括远景切近景等常规景别切换与普通换场景），写「硬切（剪映直接拼接，不加转场特效）」；只有时间流逝、回忆/梦境进出、情绪冲击、运动模糊衔接等确有必要时，才给剪映「转场」面板里真实常见的特效名（如叠化/闪白/闪黑/模糊/光效/推近/拉远/色散等），格式固定为：剪映「特效名」· 0.4秒 — 一句理由（例如值直接写：剪映「叠化」· 0.4秒 — 跨场景过渡；字符串最外层不加引号，特效名保留一层中文直角引号「」，建议时长 0.2–0.6 秒、不超 0.8 秒）。最后一镜后面无镜头，jianyingTransition 写空字符串 ""。须与 combined 的「转场：」段一致。\n' +
          'JSON 结构（cutPlan 必须在 shots 前面）：{"globalStyle":"全局风格与画幅定调（含画幅、美术风格、色彩色调、材质/胶片质感、跨镜头一致性锁）","aspect":"如 16:9 或 9:16","cutPlan":[{"beat":"剧情连续节拍简述","scene":"地点·时间/空间状态","needCut":true,"reason":"首镜开场/换场景必切/同场景连贯不切合并入上镜/景别切换理由等","estDur":"8"}],"shots":[{"label":"1","dur":"8","combined":"景别与运镜：...\\n画面与角色动作：...\\n转场：...","sound":"该镜对白/拟音/环境声设计","jianyingTransition":"硬切（剪映直接拼接，不加转场特效）"}]}\n' +
          '画幅写法硬性要求：globalStyle 里画幅只写成「X:Y 画幅」（如「9:16 画幅」），绝不写「竖画幅/横画幅/竖屏/横屏」等方向词，也不写「1080×1920 / 1920×1080」等像素分辨率。\n' +
          '要求：cutPlan 为非空数组且逐条给出 needCut 与 reason；globalStyle 必填且具体可直接指导生图与视频风格统一；aspect 与 globalStyle 里声明的画幅一致；label 用 1、2、3… 顺序镜号（数量由切镜判断决定）；dur 为不小于 1 的整数秒纯数字字符串（优先 5–15 秒，单镜不超 15 秒除非剧情极短或用户手调）；combined 必须同时含「景别与运镜：」「画面与角色动作：」「转场：」三段内容（冒号用中文全角：），且 combined 内不写 0-3秒 之类数字时间段（用起势/随后/最后自然节拍）；' + CHAR_REF_ONLY_RULE + '；sound 写清该镜实际可听见的声音（逐字台词、拟音与环境底声写清），非画内 BGM 留给声音模块统一设计。',
        user: '参考总时长：约 ' + dur + ' 秒（非严格固定，各镜 dur 之和可在 ' + dur + '–' + (dur + 5) + ' 秒之间，允许比参考值多 0–5 秒）\n分镜数量与单镜长短：不设固定镜数、不按 5 秒等分；先输出 cutPlan 判断哪里必须切、哪里同场景连贯合并为 5–15 秒一镜到底，再生成 shots\n\n已定稿剧本：\n' + String(d.scriptText || '').slice(0, 8000) +
          '\n\n参考画幅：' + String(d.aspect || '16:9') +
          (String(d.globalStyle || '').trim() ? '\n现有全局风格参考（可沿用或优化定调）：\n' + String(d.globalStyle) : '') +
          '\n\n' + formatCharRosterForPrompt(d),
        maxTokens: 32768
      };
      break;
    }
    case 'keyframe':
      out = {
        system: common + '\n' + STAGE_MARKERS.keyframe + '\n任务：根据已定稿脚本（景别与运镜/画面与角色动作/转场），为每一个镜头按“首尾成对”规则生成「关键帧首帧生图提示词」（prompt）与配套的「尾帧生图提示词」（lastPrompt）。\n' +
          'JSON 结构：{"items":[{"label":"1","prompt":"完整首帧生图提示词","lastPrompt":"完整尾帧生图提示词"}]}\n' +
          '要求：items 数量与输入脚本镜头数完全一致，label 与镜头号一一对应；prompt 只投影首帧起点静止画面（删掉终点才有的道具状态/文字/姿态），lastPrompt 只投影终点静止画面，二者同一空间、同一组角色与画幅、构图轴线可连续过渡；均可直接拿去生图，不写“同上”。' + CHAR_REF_ONLY_RULE + '。上游脚本里若已出现角色本名外号（如“红铃铛小羊”）或外貌词，只提取动作与站位，角色一律改写为【角色A】格式（生图时外貌由随附的角色参考图提供）。',
        user: '全局风格：' + String(d.globalStyle || '') + '；画幅：' + String(d.aspect || '') +
          '\n' + formatCharRosterForPrompt(d) +
          '\n已定稿分镜脚本：\n' + JSON.stringify(d.shots || d.storyboardShots || []),
        maxTokens: 32768
      };
      break;
    case 'shot':
      out = {
        system: common + '\n' + STAGE_MARKERS.shot + '\n任务：根据已定稿脚本、关键帧提示词与 user 里给出的各镜头槽位参考图实况，为每一个镜头生成可直接复制去即梦/Seedance 的「视频生成提示词 / 视频描述」。\n' +
          'JSON 结构：{"items":[{"label":"1","prompt":"完整视频生成提示词"}]}\n' +
          '要求：items 数量与输入脚本镜头数完全一致，label 一一对应；每个镜头严格根据它的参考图实况选择规则包中的情况 A/B/C/D 写法，写清有序动作变化与可验证落点、一个主导运镜、该镜同期声（对白逐字且只出现一次）及该情况要求的锚点句；单条 prompt 对应一段一镜到底视频（动作密度匹配该镜脚本 dur，支持 5–15 秒长镜连续递进，正文内不写切镜/切换机位指令）；不把画幅、时长设置参数、分辨率写进正文，不用数字时间戳（即使脚本残留数字时间段也改为自然节拍），不堆画质词。' + CHAR_SHOT_REF_RULE + '。',
        user: '全局风格：' + String(d.globalStyle || '') + '；画幅：' + String(d.aspect || '') +
          '\n' + formatCharRosterForPrompt(d) +
          '\n' + formatCharAppearanceForPrompt(d) +
          '\n已定稿脚本：\n' + JSON.stringify(d.shots || []) +
          '\n已定稿关键帧提示词：\n' + JSON.stringify(d.keyframes || []) +
          '\n\n' + formatShotRefsForPrompt(d.shotRefs, null),
        maxTokens: 32768
      };
      break;
    case 'sound':
      out = {
        system: common + '\n' + STAGE_MARKERS.sound + '\n任务：综合剧本与脚本（含各镜声音设计），按内置声音提示词规则输出可直接复制去 AI 音乐/音效工具生成音频的整体 BGM 提示词和逐镜音效提示词。\n' +
          'JSON 结构：{"bgm":"可直接复制的整体背景音乐生成提示词（全局曲风与速度区间、纯音乐声明与主奏乐器、按剧情分段的乐器进出与能量编排、不压人声、收尾方式）；剧本无配乐时固定写：无需配乐（保留现场同期声与环境声）","cues":[{"label":"1","sfx":"该镜核心声音提示词（1个核心动作音效+必要底声，15-40字一句话）；无需音效时固定写：无需额外音效"}]}\n' +
          '要求：bgm 无配乐需求时只写「无需配乐（保留现场同期声与环境声）」，不写“纯音乐：0”或留白理由；每镜 sfx 围绕 1 个核心动作音效并在有持续环境底声时句首简短带出底声内容，15-40 字一句话（最长 50 字），直接写底声声源本身、不写“延续本场底声”等跨镜说明；无关键音效时 sfx 固定只写「无需额外音效」，不写“保持安静留白”；不堆砌次要拟音，不复述对白台词，不写“约X秒”“底声不压人声”“无对白”等附加说明；单镜不塞非画内 BGM（画内音乐声源单独标注），cues 覆盖主要镜头。',
        user: '剧本：\n' + String(d.scriptText || '').slice(0, 5000) +
          '\n\n分镜脚本（含音乐与音效列）：\n' + JSON.stringify(d.shots || []),
        maxTokens: 16384
      };
      break;
    default:
      throw Object.assign(new Error('该模块不支持模型生成：' + stage), { status: 400 });
  }
  out.system = withPack(out.system);
  out.promptMeta = pack.meta;
  return out;
}

// Single-item prompt regeneration: keeps the EXACT same upstream basis as the batch
// prompt for that stage, plus a narrow instruction to produce ONLY the requested item.
const SINGLE_KIND_STAGE = {
  char: 'char',
  charGlobal: 'storyboard',
  storyboard: 'storyboard',
  keyframe: 'keyframe',
  keyframeLast: 'keyframe',
  shot: 'shot',
  soundBgm: 'sound',
  soundCue: 'sound'
};

function buildSingleLlmPrompt(stage, d) {
  const t = (d && d.target) || {};
  const kind = String(t.kind || '');
  if (!kind || SINGLE_KIND_STAGE[kind] !== stage) {
    throw Object.assign(new Error('单条重生成的目标类型与阶段不匹配：' + kind + ' / ' + stage), { status: 400 });
  }
  const pack = buildStagePromptPack(stage);
  const common = '你是资深 AI 短剧导演与提示词工程师。请用中文输出专业、具体、可直接落地的文本。\n' +
    '硬性输出要求：只输出一个严格的 JSON 对象，不要 Markdown 代码围栏，不要前后解释文字，不要注释。所有字段均为字符串。JSON 内字符串换行请用 \\n 转义。\n' +
    '项目信息：项目名=' + String(d.projectName || '未命名') + '。\n' +
    STAGE_MARKERS[stage] + '\n[flow7-single:' + kind + ']\n';
  const key = String(t.key == null ? '' : t.key).trim();
  const label = labelKey(t.label == null ? '' : t.label);
  if ((kind === 'char') && !key) throw Object.assign(new Error('缺少要重新生成的角色 key'), { status: 400 });
  if (['storyboard', 'keyframe', 'keyframeLast', 'shot', 'soundCue'].includes(kind) && !label) throw Object.assign(new Error('缺少要重新生成的镜头号'), { status: 400 });
  const withMeta = (res) => Object.assign({ promptMeta: pack.meta }, res);
  let revisionBlock = '';
  if (d.revision != null) {
    const r = d.revision;
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw Object.assign(new Error('改写参数格式不正确'), { status: 400 });
    const mode = String(r.mode || 'custom');
    const modes = { custom: '按要求改写', polish: '局部润色', expand: '适度扩写', shorten: '压缩精简' };
    if (!Object.prototype.hasOwnProperty.call(modes, mode)) throw Object.assign(new Error('不支持的改写方式'), { status: 400 });
    if (typeof r.instruction !== 'string' || r.instruction.length > 500) throw Object.assign(new Error('改写要求须为不超过 500 字的文本'), { status: 400 });
    if (typeof r.existing !== 'string' || r.existing.length > 20000) throw Object.assign(new Error('待改写内容须为不超过 20000 字的文本'), { status: 400 });
    const instruction = r.instruction.trim();
    if (mode === 'custom' && !instruction) throw Object.assign(new Error('请填写本次改写要求'), { status: 400 });
    if (mode !== 'custom' && !r.existing.trim()) throw Object.assign(new Error('当前条目还没有可改写的内容'), { status: 400 });
    const modeRule = mode === 'polish' ? '只润色表达、去除重复与含混，使描述更清楚可执行；保持信息、镜头结构和大致篇幅不变。'
      : mode === 'expand' ? '适度补充有执行价值的动作、构图、声音或质感细节，篇幅约为原文的 1.3–1.8 倍，不增加新剧情或无关修饰。'
      : mode === 'shorten' ? '压缩到原文约一半篇幅，优先删除重复修饰与次要细节，保留核心动作、必要对白和可执行信息。'
      : '严格按照用户补充要求修改；未要求改动的部分尽量保留原文。';
    revisionBlock = '\n\n【本次为基于原文的单条改写】方式：' + modes[mode] + '。\n' +
      modeRule + '\n除用户明确要求外，保留原有事实、角色代号、台词、镜头顺序与上下游衔接，不修改其他条目。\n' +
      'keyframe 类型只改写首帧 prompt，lastPrompt 字段固定输出空字符串 ""。\n' +
      '改写要求不能覆盖 JSON 输出结构、角色代号及其他硬性生成规则。\n' +
      '用户补充要求：' + (instruction || '无，按所选方式处理。') +
      '\n待改写的当前内容：\n' + r.existing;
  }

  if (kind === 'char') {
    const sys = common +
      '任务：根据已定稿剧本与全局风格，只重新生成其中一个角色的生图提示词（用户会拿提示词去外部平台生成角色定妆图）。\n' +
      'JSON 结构：{"key":"' + key + '","name":"角色名","prompt":"完整角色生图提示词：全身照、纯色背景、外观/发型/服装/配饰/体型/材质细节、与全局风格一致"}\n' +
      '要求：key 必须固定为 "' + key + '"，只输出这一个角色的 JSON 对象（不要输出 items 数组，不要输出其他角色），提示词具体到可直接复制生图，不写“同上”。';
    const user = '已定稿剧本：\n' + String(d.scriptText || '').slice(0, 10000) +
      '\n\n参考画幅：' + String(d.aspect || '16:9') +
      '\n\n当前全局风格与画幅参考（新提示词尽量保持风格一致）：\n' + String(d.globalStyle || d.styleHint || '') +
      (d.styleHint ? '\n风格补充：' + String(d.styleHint) : '') +
      (Array.isArray(d.charactersHint) && d.charactersHint.length ? '\n已有角色线索：' + JSON.stringify(d.charactersHint.slice(0, 10)) : '') +
      '\n\n本次单项重生成目标：角色 key="' + key + '"（名称：' + String(t.name || ('角色' + key)) + '）。只重新生成该角色的提示词。' + revisionBlock;
    return withMeta({ system: sys + pack.text, user, maxTokens: 8192 });
  }
  if (kind === 'charGlobal') {
    const sys = common +
      '任务：根据已定稿剧本与各角色设定，只重新生成「全局风格与画幅定调」globalStyle 文本（含画幅、美术风格、色彩色调、胶片/光影质感、一致性约束）。\n' +
      '画幅写法硬性要求：画幅只写成「X:Y 画幅」（如「9:16 画幅」），绝不写「竖画幅/横画幅/竖屏/横屏」等方向词，也不写「1080×1920 / 1920×1080」等像素分辨率。\n' +
      'JSON 结构：{"globalStyle":"全局风格与画幅定调完整文本"}';
    const user = '已定稿剧本：\n' + String(d.scriptText || '').slice(0, 10000) +
      '\n\n当前画幅设定（保持画幅不变）：' + String(d.aspect || '16:9') +
      '\n\n现有角色提示词（全局风格需与各角色协调）：\n' + JSON.stringify(d.charPrompts || []) +
      '\n\n本次单项重生成目标：只重新生成全局风格 globalStyle。' + revisionBlock;
    return withMeta({ system: sys + pack.text, user, maxTokens: 8192 });
  }
  if (kind === 'storyboard') {
    const allShots = d.existingShots || d.shots || [];
    const targetRow = allShots.find(function (r) { return labelKey(r.label) === label; }) || {};
    const isLast = allShots.length > 0 && String(allShots[allShots.length - 1].label) === label;
    const sys = common +
      '任务：根据已定稿剧本、全局风格与已定稿角色提示词，只重新生成分镜脚本表中的一个镜头行。\n' +
      'JSON 结构：{"dur":"8","combined":"景别与运镜：...\\n画面与角色动作：...\\n转场：...","sound":"雨声底声持续，脚步踩水声由远及近","jianyingTransition":"剪映「叠化」· 0.4秒 — 跨场景过渡"}\n' +
      '要求：dur 为建议秒数纯数字字符串（常规 5–15 秒一镜到底，按对白发声+停顿估时与动作负载确定；不要默认 5 秒）；combined 必须同时含「景别与运镜：」「画面与角色动作：」「转场：」三段内容（冒号用中文全角：）；combined 内不写数字时间段（用起势/随后/最后自然节拍）；sound 只写该镜实际可听见的同期声/音效，不写非画内背景音乐曲风；jianyingTransition 值按上面 JSON 示例直接写干净字符串（默认硬切时写 硬切（剪映直接拼接，不加转场特效），最外层不加引号，须与转场段一致' + (isLast ? '；本镜是最后一镜，固定写 ""' : '') + '）；' + CHAR_REF_ONLY_RULE + '；与前后镜头起止边界自然相接。';
    const user = '已定稿剧本：\n' + String(d.scriptText || '').slice(0, 8000) +
      '\n\n全局风格与画幅：\n' + String(d.globalStyle || '') + ' (' + String(d.aspect || '') + ')' +
      '\n\n' + formatCharRosterForPrompt(d) +
      '\n\n完整镜头顺序参考（保持镜头位置与前后衔接，不要改镜号；其中旧称呼或外貌词不要照抄，统一改成【角色A】代号）：\n' + JSON.stringify(allShots) +
      '\n\n本次单项重生成目标：镜头 label="' + label + '"（当前完整行：' + JSON.stringify(targetRow) + '）。只输出该镜行的 JSON 对象。' + revisionBlock;
    return withMeta({ system: sys + pack.text, user, maxTokens: 8192 });
  }
  if (kind === 'keyframe' || kind === 'keyframeLast') {
    const targetRow = (d.shots || d.storyboardShots || []).find(function (r) { return labelKey(r.label) === label; }) || {};
    const kfRow = (d.keyframes || []).find(function (r) { return labelKey(r.label) === label; }) || {};
    if (kind === 'keyframeLast') {
      const sysLast = common +
        '任务：根据已定稿脚本、首帧提示词与全局风格，只重新生成一个镜头的「尾帧关键帧生图提示词」（本镜动作终点静止画面）。\n' +
        'JSON 结构：{"lastPrompt":"完整尾帧生图提示词"}\n' +
        '要求：lastPrompt 写本镜终点静止状态（人物最终位置/姿态/目光、双手与道具新落点、表情结果），与现有首帧同一空间结构、同一组角色与画幅、构图轴线可连续过渡；只输出 lastPrompt 字段。' + CHAR_REF_ONLY_RULE + '。';
      const userLast = '全局风格：' + String(d.globalStyle || '') + '；画幅：' + String(d.aspect || '') +
        '\n' + formatCharRosterForPrompt(d) +
        '\n该镜现有首帧提示词（尾帧动作与构图与它衔接，但不要照抄其中角色名字或外貌词，角色一律写【角色A】代号）：\n' + String(kfRow.prompt || '') +
        '\n已定稿分镜脚本：\n' + JSON.stringify(d.shots || d.storyboardShots || []) +
        '\n\n本次单项重生成目标：镜头 label="' + label + '" 的尾帧关键帧提示词 lastPrompt。该镜脚本行：' + JSON.stringify(targetRow) + revisionBlock;
      return withMeta({ system: sysLast + pack.text, user: userLast, maxTokens: 8192 });
    }
    const sys = common +
      '任务：根据已定稿脚本、角色提示词与全局风格，只重新生成一个镜头的「关键帧首帧生图提示词」。\n' +
      'JSON 结构：{"prompt":"完整首帧生图提示词","lastPrompt":""}\n' +
      '要求：prompt 只投影首帧起点静止画面（构图、机位景别、出场角色身份、姿态与空间位置、光影与画风，删掉终点才有的状态），可直接生图不写“同上”；lastPrompt 字段固定输出空字符串 ""，不要生成尾帧内容。' + CHAR_REF_ONLY_RULE + '（生图时角色外貌由随附的角色参考图提供）。';
    const user = '全局风格：' + String(d.globalStyle || '') + '；画幅：' + String(d.aspect || '') +
      '\n' + formatCharRosterForPrompt(d) +
      '\n已定稿分镜脚本：\n' + JSON.stringify(d.shots || d.storyboardShots || []) +
      '\n\n本次单项重生成目标：镜头 label="' + label + '" 的首帧关键帧提示词 prompt（只改首帧，不改动尾帧；lastPrompt 固定返回 ""）。该镜脚本行：' + JSON.stringify(targetRow) + revisionBlock;
    return withMeta({ system: sys + pack.text, user, maxTokens: 8192 });
  }
  if (kind === 'shot') {
    const targetRow = (d.shots || []).find(function (r) { return labelKey(r.label) === label; }) || {};
    const sys = common +
      '任务：根据已定稿脚本、关键帧提示词与该镜槽位参考图实况，只生成一个镜头可直接去即梦/Seedance 的「视频生成提示词 / 视频描述」。\n' +
      'JSON 结构：{"prompt":"完整分镜视频提示词"}\n' +
      '要求：严格按该镜参考图实况在规则包的情况 A/B/C/D 中选一种写法，写清有序动作变化与可验证落点、一个主导运镜、该镜同期声（对白逐字只出现一次）及对应锚点句；不写画幅/时长设置参数/分辨率/数字时间戳（脚本残留数字时间段改为自然节拍），不堆画质词。' + CHAR_SHOT_REF_RULE + '。';
    const user = '全局风格：' + String(d.globalStyle || '') + '；画幅：' + String(d.aspect || '') +
      '\n' + formatCharRosterForPrompt(d) +
      '\n已定稿脚本：\n' + JSON.stringify(d.shots || []) +
      '\n已定稿关键帧提示词：\n' + JSON.stringify(d.keyframes || []) +
      '\n' + formatCharAppearanceForPrompt(d) +
      '\n\n' + formatShotRefsForPrompt(d.shotRefs, label) +
      '\n\n本次单项重生成目标：镜头 label="' + label + '" 的分镜视频提示词。该镜脚本行：' + JSON.stringify(targetRow) + revisionBlock;
    return withMeta({ system: sys + pack.text, user, maxTokens: 8192 });
  }
  if (kind === 'soundBgm') {
    const sys = common +
      '任务：综合剧本与脚本，按内置声音提示词规则只重新生成整体背景音乐 BGM 的可复制 AI 音乐生成提示词（不改各镜音效提示词）。\n' +
      'JSON 结构：{"bgm":"可直接复制的整体 BGM 生成提示词（曲风与 BPM 区间、纯音乐声明与主奏乐器、分段乐器进出与能量曲线、不压人声、收尾方式）"}\n' +
      '要求：只输出可直接粘贴去音乐工具的完整提示词或固定结论（剧本明确无配乐时只写：无需配乐（保留现场同期声与环境声），不写“纯音乐：0”或留白理由），不输出建议列表或解释，与各镜音效协调。';
    const user = '剧本：\n' + String(d.scriptText || '').slice(0, 5000) +
      '\n\n分镜脚本（含音乐与音效列）：\n' + JSON.stringify(d.shots || []) +
      '\n\n现有各镜音效建议（供 BGM 协调参考，不要重新生成它们）：\n' + JSON.stringify(d.soundCues || []) +
      '\n\n本次单项重生成目标：只重新生成整体背景音乐 bgm。' + revisionBlock;
    return withMeta({ system: sys + pack.text, user, maxTokens: 8192 });
  }
  // soundCue
  const cueRow = (d.shots || []).find(function (r) { return labelKey(r.label) === label; }) || {};
  const sys = common +
    '任务：综合剧本与脚本，按内置声音提示词规则只重新生成某一个镜头可直接复制去 AI 音效工具的音效提示词（不改其他镜头）。\n' +
    'JSON 结构：{"sfx":"该镜核心声音提示词（1个核心动作音效+必要底声，15-40字一句话）；无需音效时固定写：无需额外音效"}\n' +
    '要求：围绕该镜 1 个核心动作音效并在该场景有持续环境底声时句首简短带出底声声源，15-40 字一句话（最长 50 字），直接写底声内容不写“延续前镜/延续本场”等跨镜说明（这条会单独复制去生成音频）；无需额外音效时只写「无需额外音效」，不写“保持安静留白”；不堆砌次要拟音，不复述对白台词，不写“约X秒”“底声不压人声”等附加说明，不写抽象情绪词，不塞非画内 BGM。';
  const user = '剧本：\n' + String(d.scriptText || '').slice(0, 5000) +
    '\n\n分镜脚本（含音乐与音效列）：\n' + JSON.stringify(d.shots || []) +
    '\n\n当前整体背景音乐建议（配合参考，不要改动）：\n' + String(d.bgm || '') +
    '\n\n本次单项重生成目标：镜头 label="' + label + '" 的特效音 sfx。该镜脚本行：' + JSON.stringify(cueRow) + revisionBlock;
  return withMeta({ system: sys + pack.text, user, maxTokens: 8192 });
}

export function normalizeSingleStageResult(stage, obj, target, data) {
  const t = target || {};
  const kind = String(t.kind || '');
  const roster = buildCharRoster(data);
  if (!obj || typeof obj !== 'object' || SINGLE_KIND_STAGE[kind] !== stage) throw new Error('单条重生成结果与目标类型不匹配');
  if (kind === 'char') {
    const src = (obj.item && typeof obj.item === 'object') ? obj.item : obj;
    const prompt = String(src.prompt || '').trim();
    if (!prompt) throw new Error('角色提示词为空');
    return { item: { key: String(t.key), name: String(src.name || t.name || ('角色' + t.key)).trim() || String(t.key), prompt } };
  }
  if (kind === 'charGlobal') {
    const globalStyle = cleanGlobalStyleAspect(obj.globalStyle);
    if (globalStyle.length < 4) throw new Error('全局风格内容为空或过短');
    return { globalStyle };
  }
  if (kind === 'storyboard') {
    const src = (obj.shot && typeof obj.shot === 'object') ? obj.shot : obj;
    const combined = enforceCharTags(ensureCombined(src), roster);
    if (combined.length <= 4) throw new Error('分镜综合提示词为空');
    const dur = String(src.dur || '5').replace(/秒/g, '').trim() || '5';
    const sound = enforceCharTags(String(src.sound || src.sfx || '').trim(), roster);
    const jianyingTransition = cleanJianyingTransition(src.jianyingTransition || src.jianying || '', roster);
    return { shot: { label: String(t.label), dur, combined, sound, jianyingTransition } };
  }
      if (kind === 'keyframe') {
    const src = (obj.item && typeof obj.item === 'object') ? obj.item : obj;
    const prompt = enforceCharTags(String(src.prompt || '').trim(), roster);
    if (!prompt) throw new Error('首帧提示词文本为空');
    const lastPrompt = enforceCharTags(String(src.lastPrompt || '').trim(), roster);
    return { item: { label: String(t.label), prompt, lastPrompt } };
  }
  if (kind === 'keyframeLast') {
    const src = (obj.item && typeof obj.item === 'object') ? obj.item : obj;
    const lastPrompt = enforceCharTags(String(src.lastPrompt || src.prompt || '').trim(), roster);
    if (!lastPrompt) throw new Error('尾帧提示词文本为空');
    return { item: { label: String(t.label), lastPrompt } };
  }
  if (kind === 'shot') {
    const src = (obj.item && typeof obj.item === 'object') ? obj.item : obj;
    const prompt = enforceCharTags(String(src.prompt || '').trim(), roster);
    if (!prompt) throw new Error('提示词文本为空');
    return { item: { label: String(t.label), prompt } };
  }
  if (kind === 'soundBgm') {
    const bgm = String(obj.bgm || '').trim();
    if (!bgm) throw new Error('整体背景音乐建议为空');
    return { bgm };
  }
  if (kind === 'soundCue') {
    const sfx = String(obj.sfx || '').trim();
    if (!sfx) throw new Error('特效音建议为空');
    return { sfx };
  }
  throw new Error('未知的单条重生成类型：' + kind);
}

export function extractJsonObject(text) {
  const s = String(text || '').replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  const start = s.indexOf('{');
  if (start < 0) throw new Error('模型输出中未找到 JSON 对象');
  let depth = 0, inStr = false, escNext = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (escNext) escNext = false;
      else if (ch === '\\') escNext = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) return JSON.parse(s.slice(start, i + 1));
      }
    }
  }
  throw new Error('模型输出的 JSON 未闭合（可能被截断）');
}

export function labelKey(label) {
  return String(label == null ? '' : label).replace(/^镜头\s*/, '').replace(/^镜\s*/, '').trim();
}

function ensureCombined(s) {
  if (typeof s.combined === 'string' && s.combined.trim()) return s.combined.trim();
  const a = s.shotSizeCamera || s.camera || s['景别与运镜'] || '';
  const b = s.action || s.desc || s['画面与角色动作'] || '';
  const c = s.transition || s['转场'] || '';
  return '景别与运镜：' + a + '\n画面与角色动作：' + b + '\n转场：' + c;
}

function cleanJianyingTransition(value, roster) {
  const t = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return enforceCharTags(t, roster);
}

export function cleanGlobalStyleAspect(text) {
  return String(text || '')
    .replace(/[（(][^（）()]*\d{3,4}\s*[×xX]\s*\d{3,4}[^（）()]*[）)]/g, '')
    .replace(/\d{3,4}\s*[×xX]\s*\d{3,4}\s*(?:像素|px)?/gi, '')
    .replace(/(?:竖屏|横屏)?(?:竖画幅|横画幅)/g, '画幅')
    .replace(/[（(]\s*[）)]/g, '')
    .replace(/竖屏|横屏/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([，。；、])/g, '$1')
    .trim();
}

export function normalizeStageResult(stage, obj, data) {
  if (!obj || typeof obj !== 'object') throw new Error('返回结果不是 JSON 对象');
  const roster = buildCharRoster(data);
  if (stage === 'script') {
    if (typeof obj.scriptText !== 'string' || obj.scriptText.trim().length < 10) throw new Error('scriptText 为空或过短');
    return {
      scriptText: obj.scriptText.trim(),
      globalStyle: typeof obj.globalStyle === 'string' ? obj.globalStyle.trim() : '',
      aspect: typeof obj.aspect === 'string' && obj.aspect.trim() ? obj.aspect.trim() : '16:9',
      characters: Array.isArray(obj.characters) ? obj.characters.slice(0, 20).map((c, i) => ({
        key: String(c.key || String.fromCharCode(65 + i)), name: String(c.name || c.key || '角色' + (i + 1)), desc: String(c.desc || '')
      })) : []
    };
  }
  if (stage === 'char') {
    if (!Array.isArray(obj.items) || !obj.items.length) throw new Error('角色提示词 items 为空');
    const items = obj.items.map((it, i) => {
      const key = String(it.key || it.name || (i + 1)).trim();
      return { key, name: String(it.name || (key.indexOf('角色') === 0 ? key : '角色' + key)), prompt: String(it.prompt || '').trim() };
    }).filter((it) => it.prompt);
    if (!items.length) throw new Error('角色提示词内容为空');
    return { globalStyle: String(obj.globalStyle || '').trim(), aspect: String(obj.aspect || '16:9').trim(), items };
  }
  if (stage === 'storyboard') {
    const globalStyle = cleanGlobalStyleAspect(obj.globalStyle);
    if (globalStyle.length < 4) throw new Error('全局风格与画幅定调 globalStyle 为空或过短');
    if (!Array.isArray(obj.cutPlan) || !obj.cutPlan.some((c) => (c && typeof c === 'object') || (typeof c === 'string' && c.trim()))) {
      throw new Error('缺少切镜判断 cutPlan（须为非空数组，每项含 scene、needCut、reason）：必须先按剧情节拍逐条判断场景与是否需要切镜，再生成 shots');
    }
    if (!Array.isArray(obj.shots) || !obj.shots.length) throw new Error('分镜 shots 为空');
    const shots = obj.shots.map((s, i) => {
      const row = {
        label: String(i + 1),
        dur: normalizeShotDur(s.dur),
        combined: enforceCharTags(ensureCombined(s), roster),
        sound: enforceCharTags(String(s.sound || s.sfx || '').trim(), roster)
      };
      const jy = cleanJianyingTransition(s.jianyingTransition || s.jianying || '', roster);
      if (jy) row.jianyingTransition = jy;
      return row;
    }).filter((s) => s.combined.length > 4);
    if (!shots.length) throw new Error('分镜综合提示词为空');
    return { globalStyle, aspect: String(obj.aspect || '').trim() || '16:9', shots };
  }
  if (stage === 'keyframe') {
    if (!Array.isArray(obj.items) || !obj.items.length) throw new Error('关键帧提示词 items 为空');
    const items = obj.items.map((it, i) => ({
      label: labelKey(it.label || it.num || (i + 1)) || String(i + 1),
      prompt: enforceCharTags(String(it.prompt || '').trim(), roster),
      lastPrompt: enforceCharTags(String(it.lastPrompt || '').trim(), roster)
    })).filter((it) => it.prompt);
    if (!items.length) throw new Error('关键帧提示词文本为空');
    return { items };
  }
  if (stage === 'shot') {
    if (!Array.isArray(obj.items) || !obj.items.length) throw new Error('提示词 items 为空');
    const items = obj.items.map((it, i) => ({
      label: labelKey(it.label || it.num || (i + 1)) || String(i + 1),
      prompt: enforceCharTags(String(it.prompt || '').trim(), roster)
    })).filter((it) => it.prompt);
    if (!items.length) throw new Error('提示词文本为空');
    return { items };
  }
  if (stage === 'sound') {
    const bgm = String(obj.bgm || '').trim();
    const cues = Array.isArray(obj.cues) ? obj.cues.map((c, i) => ({
      label: labelKey(c.label || c.shot || (i + 1)) || String(i + 1),
      sfx: String(c.sfx || c.sound || c.text || '').trim()
    })).filter((c) => c.sfx) : [];
    if (!bgm && !cues.length) throw new Error('声音建议为空');
    return { bgm, cues };
  }
  throw new Error('未知生成阶段：' + stage);
}

export async function runFlow7Generate(opts) {
  const { llm, selection, stage, data, timeoutMs = 180000, signal = null } = opts;
  if (!llm || typeof llm.stream !== 'function') {
    throw Object.assign(new Error('模型服务暂不可用，请确认已在 DSH 中配置可用模型。'), { status: 503 });
  }
  if (!selection || !selection.provider || !selection.model) {
    throw Object.assign(new Error('未找到 DSH 默认模型选择，请先在 DSH 设置里选择默认模型。'), { status: 503 });
  }
  if (stage !== 'script' && stage !== 'char' && !String(data.scriptText || (Array.isArray(data.shots) && data.shots.length)).trim()) {
    throw Object.assign(new Error('上游剧本/脚本内容为空，请先完成上游模块。'), { status: 400 });
  }
  if (stage === 'script' && !String(data.idea || '').trim()) {
    throw Object.assign(new Error('请先输入想生成的视频描述。'), { status: 400 });
  }
  const target = data && data.target && data.target.kind ? data.target : null;
  if (target && (target.kind === 'char' || target.kind === 'charGlobal') && !String(data.scriptText || '').trim()) {
    throw Object.assign(new Error('上游剧本内容为空，请先完成剧本。'), { status: 400 });
  }
  const built = target ? buildSingleLlmPrompt(stage, data) : buildLlmPrompt(stage, data);
  const { system, user, maxTokens, promptMeta } = built;
  const explicitEffort = selection.reasoningEffort ? String(selection.reasoningEffort) : '';
  let effortUnsupported = false;
  let lastFailureKind = '';

  function isUnsupportedEffortError(err) {
    return !!err && (err.code === 'UNSUPPORTED_REASONING_EFFORT' || /does not support reasoning effort/i.test(String(err.message || '')));
  }
  function isReasoningBudgetError(err) {
    if (!err) return false;
    if (err.truncated || err.code === 'EMPTY_RESPONSE' || err.code === 'MAX_TOKENS') return true;
    if (!err.isLlmApiError) return false;
    return /empty reply|spent on reasoning|raise max_tokens|cut at its length/i.test(String(err.message || ''));
  }

  async function callModel(messages, tokenLimit, effort) {
    let text = '', finish = null, usage = null;
    const stream = llm.stream({
      provider: selection.provider,
      model: selection.model,
      ...(!effortUnsupported && effort ? { reasoningEffort: effort } : {}),
      sessionId: 'dsh-video-workbench-flow7',
      system,
      messages,
      maxTokens: tokenLimit,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
    });
    for await (const chunk of stream) {
      if (!chunk) continue;
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
      else if (chunk.type === 'usage') usage = chunk.usage || null;
      else if (chunk.type === 'finish') finish = chunk.reason || null;
    }
    if (finish && (finish.kind === 'error' || finish.kind === 'aborted')) {
      const failure = finish.failure || {};
      const msg = failure.message ? failure.message : ('模型调用中断：' + finish.kind);
      throw Object.assign(new Error(msg), { isLlmApiError: true, code: failure.code || '', status: 502 });
    }
    return { text, finish, usage };
  }

  let lastFormatFeedback = '';
  // RequestUserInput: identity-free user input documented for one-shot auxiliary calls in DSH 0.3/0.4.
  const baseMessages = () => [Object.freeze({
    role: 'user', content: [{ type: 'text', text: user + (lastFormatFeedback ? '\n\n【上次输出未通过硬性校验，本次必须修正】' + lastFormatFeedback : '') }]
  })];

  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const tokenLimit = attempt === 0 ? maxTokens : Math.min(maxTokens * 2, 65536);
    // User chose "模型默认推理强度" (explicitEffort === '') -> omit reasoningEffort so the
    // model's true default applies (not an implicit forced 'low'). Budget retry still drops to low.
    const effort = (attempt > 0 && lastFailureKind === 'budget') ? 'low' : explicitEffort;
    try {
      let out;
      try {
        out = await callModel(baseMessages(), tokenLimit, effort);
      } catch (callErr) {
        if (effort && isUnsupportedEffortError(callErr)) {
          effortUnsupported = true;
          out = await callModel(baseMessages(), tokenLimit, '');
        } else {
          throw callErr;
        }
      }
      const { text, finish, usage } = out;
      let obj;
      try {
        obj = extractJsonObject(text);
      } catch (parseErr) {
        if (finish && finish.kind === 'max-tokens') parseErr.truncated = true;
        throw parseErr;
      }
      const result = target ? normalizeSingleStageResult(stage, obj, target, data) : normalizeStageResult(stage, obj, data);
      return { result, model: { provider: selection.provider, model: selection.model }, usage, promptMeta, truncated: !!(finish && finish.kind === 'max-tokens') };
    } catch (err) {
      lastErr = err;
      lastFormatFeedback = err && err.message ? String(err.message) : '';
      lastFailureKind = isReasoningBudgetError(err) ? 'budget' : 'format';
      if (err && err.isLlmApiError && !isReasoningBudgetError(err)) throw err;
      if (err && err.name === 'TimeoutError') throw Object.assign(new Error('模型生成超时，请稍后重试或精简输入。'), { status: 504 });
    }
  }
  if (lastErr && lastErr.isLlmApiError) {
    throw Object.assign(new Error(lastErr.message || '模型调用失败'), { status: lastErr.status || 502 });
  }
  // Technical format feedback (cutPlan / scriptText field names) stays in logs for debugging,
  // never surfaces raw to creators.
  try { console.warn('[video-workbench] LLM output failed format validation twice:', lastErr ? lastErr.message : 'unknown'); } catch {}
  throw Object.assign(
    new Error('模型连续两次生成的格式都不符合要求，原有内容已保留。请直接重试一次，或在插件设置中更换模型。'),
    { status: 502, code: 'LLM_FORMAT_INVALID' }
  );
}

export function normalizeModelSelection(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const provider = typeof value.provider === 'string' ? value.provider.trim() : '';
  const model = typeof value.model === 'string' ? value.model.trim() : '';
  if (!provider || !model || provider.length > 200 || model.length > 300) return null;
  const out = { provider, model };
  if (typeof value.reasoningEffort === 'string' && value.reasoningEffort.trim()) out.reasoningEffort = value.reasoningEffort.trim();
  return out;
}

export function resolveDefaultModelSelection(deps, ctx) {
  if (deps && typeof deps.getModelSelection === 'function') {
    try { const n = normalizeModelSelection(deps.getModelSelection()); if (n) return n; } catch { /* fall through */ }
  }
  try {
    const c = ctx || (deps && deps.ctx);
    const svc = c && typeof c.get === 'function' ? c.get('agentDefaultModel') : null;
    const sel = svc && typeof svc.currentSelection === 'function' ? svc.currentSelection() : null;
    const n = normalizeModelSelection(sel);
    if (n) return n;
  } catch { /* ignore */ }
  return null;
}
