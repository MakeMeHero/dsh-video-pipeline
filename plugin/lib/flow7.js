/**
 * dsh-video-workbench — 7-module pipeline (剧本 → 角色 → 脚本 → 关键帧 → 分镜 → 声音 → 成品).
 *
 * Responsibilities:
 *  - Read/write ONLY fixed plugin-managed filenames inside the 7 fixed subfolders of a project root.
 *    Never touches existing user files (e.g. 01.剧本/圣诞短剧_剧本与分镜脚本.md) or media files.
 *  - Import initial script & storyboard from an existing merged markdown in 01.剧本.
 *  - Scan media files in 02.角色 / 04.关键帧 / 05.分镜 / 06.声音 / 07.成品 (read-only, served via folder-media).
 *  - Call the real DSH LLM service (ctx.llm.stream) to generate structured JSON for each stage,
 *    validate it, and retry once on malformed JSON. Never silently falls back to local fake text.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto, { randomUUID } from 'node:crypto';

export const FLOW7_STAGES = [
  { key: 'script', view: 'fs-script', name: '剧本', subdir: '01.剧本', file: '剧本.md', icon: 'script', desc: '输入描述生成剧本 · 定稿出角色提示词' },
  { key: 'char', view: 'fs-char', name: '角色', subdir: '02.角色', file: '角色提示词.md', icon: 'users', desc: '提示词调试与复制 · 定稿自动生成脚本' },
  { key: 'storyboard', view: 'fs-storyboard', name: '脚本', subdir: '03.脚本', file: '分镜脚本.md', icon: 'board', desc: '景别运镜/画面动作/转场综合脚本 · 定稿出关键帧提示词' },
  { key: 'keyframe', view: 'fs-keyframe', name: '关键帧', subdir: '04.关键帧', file: '关键帧提示词.md', icon: 'image', desc: '关键帧提示词与图片 · 定稿自动生成镜头提示词' },
  { key: 'shot', view: 'fs-shot', name: '分镜', subdir: '05.分镜', file: '分镜提示词.md', icon: 'film', desc: '分镜提示词与镜头视频 · 逐镜分镜定稿' },
  { key: 'sound', view: 'fs-sound', name: '声音', subdir: '06.声音', file: '声音方案.md', icon: 'audio', desc: '对应位置特效音与整体 BGM 建议' },
  { key: 'final', view: 'fs-final', name: '成品', subdir: '07.成品', file: null, icon: 'clapper', desc: '最终合成成片 · 只读带声播放' }
];

export const FLOW7_UPSTREAM = { char: 'script', storyboard: 'char', keyframe: 'storyboard', shot: 'keyframe' };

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
 * Create a direct child project folder and the seven fixed module folders.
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
    for (const subdir of FLOW7_SUBDIRS) {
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
    subdirs: FLOW7_SUBDIRS.slice()
  };
}

/** Safe absolute path for a fixed stage file inside root. Never creates folders on read. */
function stageFileAbs(rootReal, key, createParent) {
  const spec = getFlow7Spec(key);
  if (!spec || !spec.file) throw Object.assign(new Error('该模块不支持文本落盘：' + key), { status: 400 });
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
    fs.renameSync(tmp, fileAbs);
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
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
    const header = cellsOf(rows[0]).join(' ');
    if (!/镜号|镜头/.test(header) || !/景别|画面/.test(header)) continue;
    for (let i = 1; i < rows.length; i++) {
      const c = cellsOf(rows[i]);
      if (!c.length || /^[-:\s]+$/.test(c.join(''))) continue;
      const label = (c[0] || '').replace(/\s+/g, '').trim();
      if (!label) continue;
      const dur = (c[1] || '').replace(/秒/g, '').trim();
      const combined = c[2] || '';
      const sound = c[3] || '';
      shots.push({ label, dur: dur || '5', combined, sound });
    }
  }
  return shots;
}

export function serializeStoryboard(shots) {
  const rows = (shots || []).map((s) => '| ' + cleanCell(s.label) + ' | ' + cleanCell(String(s.dur || '').replace(/秒/g, '')) +
    ' | ' + cleanCell(s.combined) + ' | ' + cleanCell(s.sound) + ' |');
  return [
    '# 分镜脚本',
    '',
    '| 镜号 | 建议秒数 | 景别与运镜：画面与角色动作：转场 | 音乐与音效 |',
    '|---|---|---|---|'
  ].concat(rows).join('\n') + '\n';
}

export function parseStoryboard(text) {
  return parseTableRows(text);
}

export function serializeStageContent(key, payload) {
  switch (key) {
    case 'script':
      return String(payload.scriptText || '').trim() + '\n';
    case 'char': {
      const lines = ['# 角色提示词', '', '## 全局风格与画幅', '画幅：' + (payload.aspect || '16:9').trim(), String(payload.globalStyle || '').trim(), ''];
      (payload.items || []).forEach((it) => {
        lines.push('## 角色 ' + String(it.key || it.name || '').trim(), '', String(it.prompt || '').trim(), '');
      });
      return lines.join('\n').replace(/\n{4,}/g, '\n\n\n') + '\n';
    }
    case 'storyboard':
      return serializeStoryboard(payload.shots || payload.storyboard || []);
    case 'keyframe':
    case 'shot': {
      const title = key === 'keyframe' ? '# 关键帧提示词' : '# 分镜提示词';
      const lines = [title, ''];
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
      throw Object.assign(new Error('未知落盘类型：' + key), { status: 400 });
  }
}

export function parseStageContent(key, text) {
  const clean = String(text || '').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (key === 'script') return { scriptText: clean.trim() };
  if (key === 'storyboard') return { storyboardShots: parseStoryboard(clean) };
  if (key === 'keyframe' || key === 'shot') {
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
    let globalStyle = '', aspect = '16:9';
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

function listMediaFiles(rootReal, subdir, exts, folderId, withShotNum) {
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
        let size = 0;
        try { size = fs.statSync(full).size; } catch { continue; }
        const item = { name: e.name, rel: rel.split(path.sep).join('/'), url: folderMediaUrl(folderId, rel.split(path.sep).join('/')), size, ext };
        if (withShotNum) item.shotNum = extractShotNum(e.name);
        out.push(item);
      }
    }
  }
  if (fs.existsSync(base) && fs.statSync(base).isDirectory()) visit(base, subdir, 1);
  out.sort((a, b) => naturalCompare(a.name, b.name));
  return out;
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
    const scriptDir = path.resolve(rootReal, '01.剧本');
    try {
      const mds = fs.readdirSync(scriptDir).filter((f) => f.toLowerCase().endsWith('.md') && f !== '剧本.md').sort(naturalCompare);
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
    text.globalStyle = c.globalStyle; text.aspect = c.aspect; text.charItems = c.items;
  }
  if (sbFile.exists) text.storyboardShots = parseStageContent('storyboard', sbFile.content).storyboardShots;
  else if (legacy.storyboardShots.length) text.storyboardShots = legacy.storyboardShots;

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
    media: {
      charImages: listMediaFiles(rootReal, '02.角色', IMG_EXTS, folderId, false),
      keyframeImages: listMediaFiles(rootReal, '04.关键帧', IMG_EXTS, folderId, true),
      shotVideos: listMediaFiles(rootReal, '05.分镜', VID_EXTS, folderId, true),
      soundFiles: listMediaFiles(rootReal, '06.声音', AUD_EXTS, folderId, false),
      finalVideos: listMediaFiles(rootReal, '07.成品', VID_EXTS, folderId, false)
    }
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

function buildLlmPrompt(stage, d) {
  const common = '你是资深 AI 短剧导演与提示词工程师。请用中文输出专业、具体、可直接落地的文本。\n' +
    '硬性输出要求：只输出一个严格的 JSON 对象，不要 Markdown 代码围栏，不要前后解释文字，不要注释。所有字段均为字符串或数组。JSON 内字符串换行请用 \\n 转义。\n' +
    '项目信息：项目名=' + String(d.projectName || '未命名') + '，根目录=' + String(d.rootDir || '') + '。';
  switch (stage) {
    case 'script':
      return {
        system: common + '\n' + STAGE_MARKERS.script + '\n任务：根据用户输入的视频描述创作一份完整可拍的故事剧本。\n' +
          'JSON 结构：{"scriptText":"剧本正文（含分场或时间段落，动作与画面具体，可直接拍摄）","globalStyle":"全局美术风格与色调质感建议","aspect":"建议画幅如 16:9 或 9:16","characters":[{"key":"A","name":"角色名或代号","desc":"年龄/外形/服装/性格一句话"}]}\n' +
          '若原项目已有参考风格，请保持一致，除非用户描述要求改变。',
        user: '用户想生成的视频描述：\n' + String(d.idea || '').trim() +
          (d.styleHint ? '\n\n现有风格参考：\n' + String(d.styleHint) : '') +
          (d.existingScript ? '\n\n上一版剧本（可参考优化）：\n' + String(d.existingScript).slice(0, 4000) : ''),
        maxTokens: 6000
      };
    case 'char':
      return {
        system: common + '\n' + STAGE_MARKERS.char + '\n任务：根据已定稿剧本，产出「全局风格与画幅定调」和每个角色的生图提示词（用户会拿提示词去外部平台生成角色定妆图）。\n' +
          'JSON 结构：{"globalStyle":"全局风格与画幅定调（含画幅比例、美术风格、色彩色调、胶片/光影质感、一致性约束）","aspect":"如 16:9","items":[{"key":"A","name":"角色代号或名","prompt":"完整角色生图提示词：全身照、纯色背景、外观/发型/服装/配饰/体型/材质细节、与全局风格一致"}]}\n' +
          '每个出场主要角色都要有独立 item，key 简短（A/B/C 或 1/2），提示词要具体到可直接复制粘贴去生图，不要写“同上”。',
        user: '已定稿剧本：\n' + String(d.scriptText || '').slice(0, 10000) +
          '\n\n参考画幅：' + String(d.aspect || '16:9') +
          (d.styleHint ? '\n风格补充：' + String(d.styleHint) : '') +
          (Array.isArray(d.charactersHint) && d.charactersHint.length ? '\n已有角色线索：' + JSON.stringify(d.charactersHint.slice(0, 10)) : ''),
        maxTokens: 7000
      };
    case 'storyboard':
      return {
        system: common + '\n' + STAGE_MARKERS.storyboard + '\n任务：根据已定稿剧本与已定稿角色提示词，拆分完整分镜脚本表。\n' +
          'JSON 结构：{"shots":[{"label":"1","dur":"5","combined":"景别与运镜：...\\n画面与角色动作：...\\n转场：...","sound":"该镜音乐与音效设计"}]}\n' +
          '要求：label 用 1、2、3… 顺序镜号；dur 为建议秒数纯数字字符串（3~10 秒）；combined 必须同时含「景别与运镜：」「画面与角色动作：」「转场：」三段内容（冒号用中文全角：）；角色外观服装引用角色提示词里的特征以保持全片一致；sound 写清 BGM 走向与具体拟音。',
        user: '已定稿剧本：\n' + String(d.scriptText || '').slice(0, 8000) +
          '\n\n全局风格与画幅：\n' + String(d.globalStyle || '') + ' (' + String(d.aspect || '') + ')' +
          '\n\n已定稿角色提示词：\n' + JSON.stringify(d.charPrompts || d.charItems || []) +
          (d.existingShots ? '\n\n现有分镜行数参考：' + d.existingShots.length + ' 镜' : ''),
        maxTokens: 11000
      };
    case 'keyframe':
      return {
        system: common + '\n' + STAGE_MARKERS.keyframe + '\n任务：根据已定稿脚本（景别与运镜/画面与角色动作/转场），为每一个镜头生成「关键帧生图提示词」（首帧画面）。\n' +
          'JSON 结构：{"items":[{"label":"1","prompt":"完整关键帧生图提示词"}]}\n' +
          '要求：items 数量与输入脚本镜头数完全一致，label 与镜头号一一对应；每条 prompt 都包含该镜首帧的构图、机位景别、角色外观服装特征、动作瞬间、环境光影、全局美术风格与画幅比例，可直接拿去生图，不写“同上”。',
        user: '全局风格：' + String(d.globalStyle || '') + '；画幅：' + String(d.aspect || '') +
          '\n角色参考：' + JSON.stringify(d.charPrompts || []) +
          '\n已定稿分镜脚本：\n' + JSON.stringify(d.shots || d.storyboardShots || []),
        maxTokens: 9000
      };
    case 'shot':
      return {
        system: common + '\n' + STAGE_MARKERS.shot + '\n任务：根据已定稿脚本与已定稿关键帧提示词，为每一个镜头生成「分镜视频生成提示词」（图生视频/视频模型用）。\n' +
          'JSON 结构：{"items":[{"label":"1","prompt":"完整分镜视频提示词"}]}\n' +
          '要求：items 数量与输入镜头数完全一致，label 一一对应；每条 prompt 写清时长节奏、镜头运动轨迹（推/拉/摇/移/跟/固定）、角色动作与表情变化、首尾帧衔接与转场触发点、风格与角色一致性约束，可直接复制去视频生成平台。',
        user: '全局风格：' + String(d.globalStyle || '') + '；画幅：' + String(d.aspect || '') +
          '\n已定稿脚本：\n' + JSON.stringify(d.shots || []) +
          '\n已定稿关键帧提示词：\n' + JSON.stringify(d.keyframes || []),
        maxTokens: 9000
      };
    case 'sound':
      return {
        system: common + '\n' + STAGE_MARKERS.sound + '\n任务：综合剧本与脚本（含各镜音乐与音效设计），给出整体背景音乐建议和对应位置的特效音/拟音建议。\n' +
          'JSON 结构：{"bgm":"整体背景音乐建议（曲风、BPM、主要乐器、情绪起伏曲线、起止与高潮位置、混音注意点）","cues":[{"label":"1","sfx":"该镜对应位置的特效音/拟音具体建议，标出触发时机"}]}\n' +
          '要求：尽量贴合剧本声音原则（如注明无对白则不要建议人声对白），cues 覆盖主要镜头或关键声音时间点。',
        user: '剧本：\n' + String(d.scriptText || '').slice(0, 5000) +
          '\n\n分镜脚本（含音乐与音效列）：\n' + JSON.stringify(d.shots || []),
        maxTokens: 5000
      };
    default:
      throw Object.assign(new Error('该模块不支持模型生成：' + stage), { status: 400 });
  }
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

export function normalizeStageResult(stage, obj) {
  if (!obj || typeof obj !== 'object') throw new Error('返回结果不是 JSON 对象');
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
    if (!Array.isArray(obj.shots) || !obj.shots.length) throw new Error('分镜 shots 为空');
    const shots = obj.shots.map((s, i) => ({
      label: labelKey(s.label || s.num || (i + 1)) || String(i + 1),
      dur: String(s.dur || '5').replace(/秒/g, '').trim() || '5',
      combined: ensureCombined(s),
      sound: String(s.sound || s.sfx || '').trim()
    })).filter((s) => s.combined.length > 4);
    if (!shots.length) throw new Error('分镜综合提示词为空');
    return { shots };
  }
  if (stage === 'keyframe' || stage === 'shot') {
    if (!Array.isArray(obj.items) || !obj.items.length) throw new Error('提示词 items 为空');
    const items = obj.items.map((it, i) => ({
      label: labelKey(it.label || it.num || (i + 1)) || String(i + 1),
      prompt: String(it.prompt || '').trim()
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
  const { llm, selection, stage, data, timeoutMs = 180000 } = opts;
  if (!llm || typeof llm.stream !== 'function') {
    throw Object.assign(new Error('DSH 模型服务（ctx.llm）不可用，请确认已在 DSH 中配置模型。'), { status: 503 });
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
  const { system, user, maxTokens } = buildLlmPrompt(stage, data);

  async function callModel(messages) {
    let text = '', finish = null, usage = null;
    const stream = llm.stream({
      provider: selection.provider,
      model: selection.model,
      sessionId: 'dsh-video-workbench-flow7',
      system,
      messages,
      maxTokens,
      signal: AbortSignal.timeout(timeoutMs)
    });
    for await (const chunk of stream) {
      if (!chunk) continue;
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
      else if (chunk.type === 'usage') usage = chunk.usage || null;
      else if (chunk.type === 'finish') finish = chunk.reason || null;
    }
    if (finish && (finish.kind === 'error' || finish.kind === 'aborted')) {
      const msg = (finish.failure && finish.failure.message) ? finish.failure.message : ('模型调用中断：' + finish.kind);
      throw Object.assign(new Error(msg), { isLlmApiError: true, status: 502 });
    }
    return { text, finish, usage };
  }

  const baseMessages = () => [Object.freeze({
    id: randomUUID(), role: 'user', content: [{ type: 'text', text: user }], source: { kind: 'plugin:dsh-video-workbench' }
  })];

  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { text, finish, usage } = await callModel(baseMessages());
      const obj = extractJsonObject(text);
      const result = normalizeStageResult(stage, obj);
      return { result, model: { provider: selection.provider, model: selection.model }, usage, truncated: finish && finish.reason && finish.kind === 'max-tokens' };
    } catch (err) {
      lastErr = err;
      if (err && err.isLlmApiError) throw err;
      if (err && err.name === 'TimeoutError') throw Object.assign(new Error('模型生成超时，请稍后重试或精简输入。'), { status: 504 });
    }
  }
  throw Object.assign(new Error('模型两次输出均未通过格式校验：' + (lastErr ? lastErr.message : '未知错误')), { status: 502 });
}

export function resolveDefaultModelSelection(deps, ctx) {
  if (deps && typeof deps.getModelSelection === 'function') {
    try { const s = deps.getModelSelection(); if (s && s.provider && s.model) return { provider: s.provider, model: s.model }; } catch { /* fall through */ }
  }
  try {
    const c = ctx || (deps && deps.ctx);
    const svc = c && typeof c.get === 'function' ? c.get('agentDefaultModel') : null;
    const sel = svc && typeof svc.currentSelection === 'function' ? svc.currentSelection() : null;
    if (sel && sel.provider && sel.model) return { provider: sel.provider, model: sel.model };
  } catch { /* ignore */ }
  return null;
}
