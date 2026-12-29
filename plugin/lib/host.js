/**
 * dsh-video-workbench — Host half.
 *
 * Registers one authenticated prefix route on DSH's own web server:
 *   GET  /video-workbench/api/health          → liveness
 *   GET  /video-workbench/api/state           → saved UI/workflow metadata state (or null)
 *   POST /video-workbench/api/state           → save UI/workflow metadata + skin preference
 *   GET/POST /video-workbench/api/flow7/history → project-local text history (.video-workbench-history.json)
 *   GET  /video-workbench/api/model-settings  → plugin model override + DSH selectable model catalog
 *   POST /video-workbench/api/model-settings  → save/clear plugin model override ({ selection })
 *   POST /video-workbench/api/reset           → remove the saved state
 *   GET  /video-workbench/assets/<file>       → built-in read-only demo assets, Range supported
 *   GET  /video-workbench/api/folders         → recent local folders, discovered candidates, scan roots
 *   POST /video-workbench/api/folders/roots   → add a root directory to scan for candidate projects
 *   POST /video-workbench/api/folder/open     → scan a local AI video project folder (read-only)
 *   POST /video-workbench/api/folder/pick     → open native Windows folder dialog, then scan the chosen folder
 *   GET  /video-workbench/api/workspace/projects → discover direct child project folders in a workspace
 *   POST /video-workbench/api/folder/forget   → remove a folder from the recent list
 *   POST /video-workbench/api/dream/create    → create one named project child folder + its seven module folders
 *   GET  /video-workbench/folder-media/<folderId>/<rel> → read-only media files inside opened folders (Range supported)
 *
 * UI/workflow metadata, appearance and folder list are saved in DSH's profile directory.
 * Project text bodies live in fixed module .md files; text generation history lives in
 * <project>/.video-workbench-history.json (falling back to state.json historyFallback only when read-only).
 * User-initiated media import endpoints copy NEW media files into module folders without
 * overwriting or modifying existing files, and record bindings in a project manifest.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanProjectFolder, discoverCandidateFolders, resolveExistingDir, folderIdFor } from './folder-scan.js';
import { defaultScanRoots as configuredDefaultScanRoots, builtinOriginalDirs } from './runtime-config.js';
import { scanFlow7Disk, writeFlow7File, writeFlow7Payload, runFlow7Generate, resolveDefaultModelSelection, normalizeModelSelection, createFlow7Project, resolveFlow7Root, listFlow7Media, FLOW7_STAGES } from './flow7.js';
import { stageAndCommitUpload, importMediaPaths, updateMediaBindings, stageAndCommitInboxUpload, handleInboxAction, listInboxFiles, MAX_MEDIA_UPLOAD_BYTES } from './media-import.js';
import { createHistoryStore, HISTORY_FALLBACK_PROJECT_CAP } from './history-store.js';

export const name = 'dsh-video-pipeline';
export const inject = ['webServer'];

const here = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(here, '..');
const ASSETS_DIR = path.join(PKG_DIR, 'assets');
const BASE = '/video-workbench';
const STATE_LIMIT = 8 * 1024 * 1024;

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8'
};

const MEDIA_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac'
};

function statePaths() {
  const profileDir = process.env.DSH_PROFILE_DIR;
  const home = process.env.DSH_HOME || os.homedir();
  const dir = profileDir ? path.join(profileDir, 'video-workbench') : path.join(home, '.dsh', 'video-workbench');
  // Legacy fallback used when DSH_PROFILE_DIR was absent (kept read-only for seamless migration).
  const legacyDir = path.join(os.homedir(), '.dsh-video-workbench');
  return {
    dir,
    file: path.join(dir, 'state.json'),
    foldersFile: path.join(dir, 'folders.json'),
    legacyFile: profileDir ? null : path.join(legacyDir, 'state.json'),
    legacyFoldersFile: profileDir ? null : path.join(legacyDir, 'folders.json')
  };
}

function normKey(p) { return process.platform === 'win32' ? String(p).toLowerCase() : String(p); }

// In-flight model generations, keyed by the client-supplied jobId so the UI can cancel
// a long generation without killing the whole DSH session. Aborts the llm.stream call.
const flow7ActiveGenerations = new Map();

function sendJson(res, status, data) {
  if (res.headersSent) return;
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let failed = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        // Drain remaining bytes instead of destroying the socket so the client gets a clean 413 JSON.
        req.resume();
        reject(Object.assign(new Error('提交内容过大，请精简后重试'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      failed = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8') || '{}';
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('请求数据格式无效，请重试'), { status: 400 }));
      }
    });
    req.on('error', (err) => { if (!failed) { failed = true; reject(Object.assign(err, { status: 400 })); } });
  });
}

function jsonCorruptError(label, file, code) {
  return Object.assign(new Error(label + '已损坏且没有可用备份，原文件已保留，拒绝写入空数据：' + file), { status: 500, code });
}

function readJsonObject(file, label, code) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* handled as corrupt below */ }
  throw jsonCorruptError(label, file, code);
}

function uniqueCorruptCopyName(file) {
  return file + '.corrupt-' + Date.now() + '-' + Math.floor(Math.random() * 100000) + '.json';
}

function atomicWriteJson(file, data, opts = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let backupTmp = '';
  if (opts.backup !== false && fs.existsSync(file)) {
    try {
      readJsonObject(file, 'JSON 文件', 'JSON_CORRUPT');
      backupTmp = file + '.bak.' + process.pid + '.tmp';
      fs.copyFileSync(file, backupTmp);
      fs.renameSync(backupTmp, file + '.bak');
    } catch {
      try { if (backupTmp && fs.existsSync(backupTmp)) fs.unlinkSync(backupTmp); } catch { /* ignore */ }
    }
  }
  const tmp = file + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
    renameWithRetryLocal(tmp, file);
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

function renameWithRetryLocal(src, dst) {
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

function readRecoverableJsonObject(file, label, code, targetFile) {
  try {
    return { data: readJsonObject(file, label, code), recovered: false };
  } catch {
    let backup = null;
    try { backup = readJsonObject(file + '.bak', label, code); } catch { throw jsonCorruptError(label, file, code); }
    try {
      const dest = targetFile || file;
      fs.copyFileSync(file, uniqueCorruptCopyName(dest));
      atomicWriteJson(dest, backup, { backup: false });
      return { data: backup, recovered: true };
    } catch (err) {
      throw Object.assign(new Error(label + '从备份恢复失败：' + (err instanceof Error ? err.message : String(err))), { status: 500, code: 'STATE_RECOVERY_FAILED' });
    }
  }
}

function loadStateResult() {
  const { file, legacyFile } = statePaths();
  const p = fs.existsSync(file) ? file : (legacyFile && fs.existsSync(legacyFile) ? legacyFile : null);
  if (!p) return { state: null, recovered: false };
  const result = readRecoverableJsonObject(p, '状态文件', 'STATE_CORRUPT', file);
  return { state: result.data, recovered: result.recovered };
}

function loadState() {
  return loadStateResult().state;
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function safeMergeKey(key) {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function stateValuesEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => stateValuesEqual(v, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a).filter(safeMergeKey).sort();
    const kb = Object.keys(b).filter(safeMergeKey).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && stateValuesEqual(a[k], b[k]));
  }
  return false;
}

function mergeChangedValue(base, incoming, latest) {
  if (isPlainObject(base) && isPlainObject(incoming)) {
    const out = {};
    if (isPlainObject(latest)) {
      for (const key of Object.keys(latest)) if (safeMergeKey(key)) out[key] = latest[key];
    }
    const keys = new Set(Object.keys(base).concat(Object.keys(incoming), Object.keys(out)).filter(safeMergeKey));
    for (const key of keys) {
      const inHas = Object.prototype.hasOwnProperty.call(incoming, key);
      const baseHas = Object.prototype.hasOwnProperty.call(base, key);
      const latestHas = Object.prototype.hasOwnProperty.call(out, key);
      if (!inHas) {
        if (baseHas && (!latestHas || stateValuesEqual(out[key], base[key]))) delete out[key];
        continue;
      }
      out[key] = mergeChangedValue(baseHas ? base[key] : undefined, incoming[key], latestHas ? out[key] : undefined);
    }
    return out;
  }
  return stateValuesEqual(incoming, base) ? latest : incoming;
}

function mergeStateChanges(base, incoming, latest) {
  return mergeChangedValue(base, incoming, latest);
}

function saveState(data) {
  const { file } = statePaths();
  if (fs.existsSync(file)) readJsonObject(file, '状态文件', 'STATE_CORRUPT');
  atomicWriteJson(file, data);
  return file;
}

// Read-only project fallback for history: lives in global state.json under historyFallback,
// keyed by folderIdFor(rootDir). Never touched by client /api/state snapshots.
function readHistoryFallback(rootReal) {
  try {
    const st = loadState() || {};
    const map = st.historyFallback && typeof st.historyFallback === 'object' ? st.historyFallback : {};
    const entry = map[folderIdFor(rootReal)];
    return entry && entry.history && typeof entry.history === 'object' ? entry.history : {};
  } catch {
    return {};
  }
}

function writeHistoryFallback(rootReal, history) {
  const st = loadState() || {};
  const fb = Object.assign({}, st.historyFallback || {});
  const now = Date.now();
  fb[folderIdFor(rootReal)] = { rootDir: rootReal, updatedAt: now, history };
  const keys = Object.keys(fb);
  if (keys.length > HISTORY_FALLBACK_PROJECT_CAP) {
    keys.sort((a, b) => Number(fb[b] && fb[b].updatedAt || 0) - Number(fb[a] && fb[a].updatedAt || 0));
    for (const k of keys.slice(HISTORY_FALLBACK_PROJECT_CAP)) delete fb[k];
  }
  saveState(Object.assign({}, st, { historyFallback: fb }));
}

function clearHistoryFallback(rootReal) {
  const st = loadState();
  if (!st || !st.historyFallback || typeof st.historyFallback !== 'object') return;
  const key = folderIdFor(rootReal);
  if (!Object.prototype.hasOwnProperty.call(st.historyFallback, key)) return;
  const fb = Object.assign({}, st.historyFallback);
  delete fb[key];
  const next = Object.assign({}, st);
  if (Object.keys(fb).length) next.historyFallback = fb;
  else delete next.historyFallback;
  saveState(next);
}

function readSavedModelSelection() {
  const st = loadState();
  return normalizeModelSelection(st && st.modelSelection);
}

function catalogModelInGroups(groups, sel) {
  for (const g of groups || []) {
    if (!g || g.id !== sel.provider || !Array.isArray(g.models)) continue;
    const m = g.models.find((item) => item && item.id === sel.model);
    if (m) return m;
  }
  return null;
}

// Model choices mirror DSH's own model selectors (modelController.catalog()),
// with a direct ctx.llm registry fallback if the controller is unavailable.
async function buildPluginModelCatalog(deps) {
  const ctx = deps.ctx;
  let catalogErr = '';
  const mc = typeof deps.getModelController === 'function'
    ? deps.getModelController()
    : (ctx && typeof ctx.get === 'function' ? ctx.get('modelController') : (ctx && ctx.modelController));
  if (mc && typeof mc.catalog === 'function') {
    try {
      const cat = await mc.catalog();
      if (cat && Array.isArray(cat.groups)) {
        return {
          groups: cat.groups.map((g) => ({
            id: g.id,
            name: g.name || g.id,
            models: (g.models || []).map((m) => ({
              id: m.id,
              name: m.name || m.id,
              description: typeof m.description === 'string' ? m.description : '',
              reasoning: m.reasoning && Array.isArray(m.reasoning.efforts) && m.reasoning.efforts.length
                ? {
                    efforts: m.reasoning.efforts.map((e) => ({ id: e.id, name: e.name || e.id })),
                    defaultEffort: m.reasoning.defaultEffort || ''
                  }
                : null
            }))
          })).filter((g) => g.id && g.models.length > 0),
          defaultSelection: normalizeModelSelection(cat.default) || resolveDefaultModelSelection(deps, ctx),
          failures: Array.isArray(cat.failures) ? cat.failures.map((f) => ({ id: f.id, name: f.name || f.id, message: f.message || '' })) : [],
          catalogError: ''
        };
      }
    } catch (err) {
      catalogErr = err instanceof Error ? err.message : String(err);
    }
  }
  const llm = typeof deps.getLlm === 'function' ? deps.getLlm() : deps.llm;
  if (llm && typeof llm.listProviders === 'function' && typeof llm.listModels === 'function') {
    const groups = [];
    const failures = [];
    try {
      const providers = await llm.listProviders();
      for (const p of providers || []) {
        try {
          const models = await llm.listModels(p.id);
          if (Array.isArray(models) && models.length) {
            groups.push({
              id: p.id,
              name: p.name || p.id,
              models: models.map((m) => ({ id: m.id, name: m.name || m.id, description: m.description || '', reasoning: null }))
            });
          }
        } catch (e) {
          failures.push({ id: p.id, name: p.name || p.id, message: e instanceof Error ? e.message : String(e) });
        }
      }
      return { groups, defaultSelection: resolveDefaultModelSelection(deps, ctx), failures, catalogError: '' };
    } catch (err) {
      catalogErr = catalogErr || (err instanceof Error ? err.message : String(err));
    }
  }
  return {
    groups: [],
    defaultSelection: resolveDefaultModelSelection(deps, ctx),
    failures: [],
    catalogError: catalogErr || 'DSH 模型目录服务暂不可用'
  };
}

function modelSettingsPayload(cat) {
  const selected = readSavedModelSelection();
  return {
    ok: true,
    selected,
    defaultSelection: cat.defaultSelection || null,
    effectiveSelection: selected || cat.defaultSelection || null,
    groups: cat.groups,
    failures: cat.failures || [],
    catalogError: cat.catalogError || ''
  };
}

// ---------------- Folder registry (persisted under DSH profile) ----------------
function defaultScanRoots() {
  return configuredDefaultScanRoots(process.env);
}

let regCache = { mtime: null, data: null, mediaMap: null };

function readRegistryRaw() {
  const { foldersFile, legacyFoldersFile } = statePaths();
  let readPath = foldersFile;
  let mtime = 0;
  try { mtime = fs.statSync(foldersFile).mtimeMs; } catch { mtime = -1; }
  if (mtime < 0 && legacyFoldersFile) {
    try { const lm = fs.statSync(legacyFoldersFile).mtimeMs; mtime = lm - 1000000000000; readPath = legacyFoldersFile; } catch { /* ignore */ }
  }
  if (regCache.mtime === mtime && regCache.data) return { data: regCache.data, mediaMap: regCache.mediaMap, mtime };
  let data = { roots: [], recent: [], scanRoots: [] };
  if (mtime !== -1 && readPath && fs.existsSync(readPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(readPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.roots)) data.roots = parsed.roots.filter((s) => typeof s === 'string').slice(0, 200);
        if (Array.isArray(parsed.recent)) data.recent = parsed.recent.filter((r) => r && typeof r.path === 'string').slice(0, 30);
        if (Array.isArray(parsed.scanRoots)) data.scanRoots = parsed.scanRoots.filter((s) => typeof s === 'string').slice(0, 20);
      }
    } catch { /* corrupted file -> start fresh defaults */ }
  }
  regCache = { mtime, data, mediaMap: null };
  return { data, mediaMap: null, mtime };
}

function writeRegistry(data) {
  const { foldersFile } = statePaths();
  atomicWriteJson(foldersFile, data);
  try { regCache.mtime = fs.statSync(foldersFile).mtimeMs; } catch { regCache.mtime = null; }
  regCache.data = data;
  regCache.mediaMap = null;
}

function getAllowedMediaMap() {
  const cached = readRegistryRaw();
  if (cached.mediaMap) return cached.mediaMap;
  const map = new Map();
  const candidates = (cached.data.roots || []).concat((cached.data.recent || []).map((r) => r.path));
  const seen = new Set();
  for (const p of candidates) {
    try {
      const real = resolveExistingDir(p);
      const key = normKey(real);
      if (seen.has(key)) continue;
      seen.add(key);
      map.set(folderIdFor(real), real);
    } catch { /* folder deleted since last time -> skip */ }
  }
  regCache.mediaMap = map;
  return map;
}

// Read-only media allowlist for project roots explicitly scanned by the 7-module workflow.
// In-memory only (never persisted); revoked when the folder is forgotten.
const flow7AllowedMediaRoots = new Map();

function isDirectoryOnlyContainer(dir) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'));
    return entries.length === 0 || entries.every((e) => e.isDirectory());
  } catch { return false; }
}

// Names used by the workbench's own asset buckets must never surface as child projects.
const WORKSPACE_BUCKET_DIR_RE = /^(?:\d+[._、\-\s]*)?(?:剧本|剧本脚本|脚本|文案|角色资产|角色|人设|关键帧|分镜|图片|图片素材|视频素材|视频片段|视频|成片|成品|声音|音乐|配乐|音频|音效|素材|素材收件箱)$/;

// A workspace is an outer folder whose direct children can themselves be projects.
// Scan only immediate children and accept only folders that demonstrably contain
// project material or the seven-module layout; ordinary asset buckets are skipped.
function scanWorkspaceProjects(rootInput) {
  const real = resolveExistingDir(rootInput);
  let entries = [];
  try { entries = fs.readdirSync(real, { withFileTypes: true }); } catch { return []; }
  const dirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !WORKSPACE_BUCKET_DIR_RE.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    .slice(0, 40);
  const out = [];
  const seen = new Set();
  for (const e of dirs) {
    let childReal;
    try { childReal = resolveExistingDir(path.join(real, e.name)); } catch { continue; }
    if (childReal === real || !normKey(childReal).startsWith(normKey(real) + path.sep)) continue;
    try {
      const project = scanProjectFolder(childReal);
      const st = project.stats || {};
      const hasProjectShape = !!(project.flow7Structured
        || (project.shots && project.shots.length)
        || (project.chars && project.chars.length)
        || st.videos || st.images || st.outputs);
      if (!hasProjectShape || seen.has(project.id)) continue;
      project.dreamRoot = real;
      seen.add(project.id);
      out.push(project);
      // The workspace was explicitly opened, so its discovered children are
      // readable right away through the same workspace-scoped media route.
      flow7AllowedMediaRoots.set(project.folderId || folderIdFor(childReal), childReal);
    } catch { /* an unreadable child must not break other projects */ }
  }
  return out;
}

function openFolderAndRegister(inputPath, opts = {}) {
  const real = resolveExistingDir(inputPath); // throws with .status 400 on invalid path
  const project = scanProjectFolder(real);
  if (!project.shots.length && !opts.allowEmpty && !isDirectoryOnlyContainer(real)) {
    return { ok: false, status: 422, error: '在这个文件夹里没有识别到视频、图片或分镜表（支持 .mp4/.mov/.png/.jpg 等素材与 .md 剧本）。请选择具体的项目文件夹。' };
  }
  // The selected folder is also the target for "开始造梦". New projects created from it
  // retain this outer workspace path so the button keeps creating siblings, not nested folders.
  project.dreamRoot = real;
  const reg = readRegistryRaw().data;
  const roots = [real].concat(reg.roots || []);
  const dedupRoots = [];
  const seenR = new Set();
  for (const r of roots) {
    const k = normKey(r);
    if (seenR.has(k)) continue;
    seenR.add(k);
    dedupRoots.push(r);
    if (dedupRoots.length >= 100) break;
  }
  const recentEntry = { id: project.folderId, path: real, name: project.name, lastOpenedAt: new Date().toISOString() };
  const recent = [recentEntry].concat((reg.recent || []).filter((r) => r.path !== real)).slice(0, 20);
  const next = { roots: dedupRoots, recent, scanRoots: reg.scanRoots || [] };
  writeRegistry(next);
  return { ok: true, status: 200, project };
}

// ---------------- Native Windows folder picker (PowerShell STA FolderBrowserDialog) ----------------
let activePickPromise = null;
let execFileImpl = execFile;

function buildFolderPickScript() {
  return [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$owner.WindowState = [System.Windows.Forms.FormWindowState]::Minimized',
    '$owner.ShowInTaskbar = $false',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$d.Description = "选择 AI 视频项目文件夹（剧本 / 角色 / 关键帧 / 视频素材）"',
    '$d.ShowNewFolderButton = $false',
    'if ($env:VS_FOLDER_INITIAL -and (Test-Path -LiteralPath $env:VS_FOLDER_INITIAL)) { $d.SelectedPath = $env:VS_FOLDER_INITIAL }',
    '$r = $d.ShowDialog($owner)',
    'if ($r -eq [System.Windows.Forms.DialogResult]::OK -and $d.SelectedPath) { $b = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($d.SelectedPath)); [Console]::Out.Write("VW_DIR_B64:" + $b) }',
    '$owner.Dispose()'
  ].join('\n');
}

function buildFolderPickArgs(initialDir, scriptOverride) {
  const script = typeof scriptOverride === 'string' ? scriptOverride : buildFolderPickScript();
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return {
    file: 'powershell.exe',
    args: ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
    opts: {
      timeout: 180000,
      maxBuffer: 1024 * 1024,
      env: Object.assign({}, process.env, { VS_FOLDER_INITIAL: typeof initialDir === 'string' ? initialDir : '' })
    }
  };
}

function parseFolderPickStdout(stdout) {
  const m = /VW_DIR_B64:([A-Za-z0-9+/=]+)/.exec(String(stdout || ''));
  if (!m) return null;
  let selected = '';
  try { selected = Buffer.from(m[1], 'base64').toString('utf8'); } catch { return null; }
  return selected || null;
}

function pickFolderNative(initialDir) {
  if (process.platform !== 'win32') {
    return Promise.resolve({ ok: false, unsupported: true, error: '当前系统不支持直接弹出系统文件夹选择框。请用环境变量 DSH_VIDEO_WORKBENCH_SCAN_DIRS 配置扫描目录并重新打开 DSH，然后在项目列表中选择对应项目。' });
  }
  if (activePickPromise) return activePickPromise;
  const { file, args, opts } = buildFolderPickArgs(initialDir);

  activePickPromise = new Promise((resolve) => {
      execFileImpl(file, args, opts, (err, stdout, stderr) => {
        activePickPromise = null;
        if (err) {
          if (err.killed) {
            resolve({ ok: false, error: '系统文件夹选择框等待超时已关闭，请重试。' });
          } else {
            try { console.warn('[video-workbench] folder pick failed:', String(stderr || err.message || err).slice(0, 1000)); } catch {}
            resolve({ ok: false, error: '系统文件夹选择框未能正常打开，请重试；若多次失败请检查系统 PowerShell 是否可用。' });
          }
          return;
        }
        const selected = parseFolderPickStdout(stdout);
        if (!selected) { resolve({ ok: false, cancelled: true }); return; }
        try {
          const result = openFolderAndRegister(selected);
          if (!result.ok) resolve({ ok: false, error: result.error, path: selected });
          else resolve({ ok: true, path: selected, project: result.project });
        } catch (e) {
          resolve({ ok: false, error: e instanceof Error ? e.message : String(e), path: selected });
        }
      });
  });
  return activePickPromise;
}

// ---------------- Static / media file streaming with Range support ----------------
function streamFile(req, res, file, type, cacheControl) {
  let stat;
  try { stat = fs.statSync(file); } catch { return sendJson(res, 404, { ok: false, error: 'not found' }); }
  if (!stat.isFile()) return sendJson(res, 404, { ok: false, error: 'not found' });

  const etag = 'W/"' + stat.size.toString(16) + '-' + Math.floor(stat.mtimeMs).toString(16) + '"';
  const baseHeaders = {
    'accept-ranges': 'bytes',
    'etag': etag,
    'cache-control': cacheControl || 'public, max-age=3600',
    'x-content-type-options': 'nosniff'
  };
  if (req.headers && req.headers['if-none-match'] === etag) {
    res.writeHead(304, baseHeaders);
    res.end();
    return;
  }

  const range = req.headers && typeof req.headers.range === 'string' ? req.headers.range : '';
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (match) {
    const start = match[1] === '' ? Math.max(0, stat.size - Number(match[2] || 0)) : Number(match[1]);
    const end = match[1] === '' || match[2] === '' ? stat.size - 1 : Math.min(Number(match[2]), stat.size - 1);
    if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < stat.size) {
      res.writeHead(206, Object.assign({}, baseHeaders, {
        'content-type': type,
        'content-length': String(end - start + 1),
        'content-range': 'bytes ' + start + '-' + end + '/' + stat.size
      }));
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(file, { start, end });
      stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
      stream.pipe(res);
      return;
    }
    res.writeHead(416, { 'content-range': 'bytes */' + stat.size });
    res.end();
    return;
  }

  res.writeHead(200, Object.assign({}, baseHeaders, { 'content-type': type, 'content-length': String(stat.size) }));
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = fs.createReadStream(file);
  stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
  stream.pipe(res);
}

function serveAsset(req, res, fileName) {
  const parts = fileName.split('/');
  if (!parts.length || !parts.every((part) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part))) {
    return sendJson(res, 404, { ok: false, error: 'not found' });
  }
  const file = path.join(ASSETS_DIR, ...parts);
  if (!file.startsWith(ASSETS_DIR + path.sep)) {
    return sendJson(res, 404, { ok: false, error: 'not found' });
  }
  return streamFile(req, res, file, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'public, max-age=3600');
}

// Optional read-only originals are configured through DSH_VIDEO_WORKBENCH_ORIGINAL_DIRS.
// Bundled *-preview-*.mp4 files remain the fallback when an original folder is absent.
let builtinOrigCache = { at: 0, key: '', data: null };

function builtinOriginalRel(pid, num, dirs) {
  if (!Object.prototype.hasOwnProperty.call(dirs, pid)) return null;
  if (!Number.isInteger(num) || num < 1 || num > 500) return null;
  const cacheKey = JSON.stringify(dirs);
  if (!builtinOrigCache.data || builtinOrigCache.key !== cacheKey || Date.now() - builtinOrigCache.at > 20000) {
    const data = {};
    Object.keys(dirs).forEach((k) => {
      const m = {};
      try {
        const proj = scanProjectFolder(dirs[k]);
        (proj.shots || []).forEach((s) => {
          const rel = s.videoPath || String(s.video || '').split('/').slice(5).map(decodeURIComponent).join('/');
          const key = Number(s.num || s.label);
          if (rel && Number.isFinite(key)) m[key] = rel;
        });
      } catch { /* optional folder unavailable -> client uses bundled preview */ }
      data[k] = m;
    });
    builtinOrigCache = { at: Date.now(), key: cacheKey, data };
  }
  return builtinOrigCache.data[pid] ? builtinOrigCache.data[pid][num] || null : null;
}

function serveBuiltinOriginalVideo(req, res, pid, numStr) {
  if (!/^\d{1,3}$/.test(numStr)) return sendJson(res, 404, { ok: false, error: 'not found' });
  const dirs = builtinOriginalDirs(process.env);
  const dir = Object.prototype.hasOwnProperty.call(dirs, pid) ? dirs[pid] : null;
  if (!dir) return sendJson(res, 404, { ok: false, error: 'unknown project' });
  const rel = builtinOriginalRel(pid, Number(numStr), dirs);
  if (!rel || rel.includes('\0') || rel.includes('\\')) return sendJson(res, 404, { ok: false, error: 'original video not found' });
  const ext = path.extname(rel).toLowerCase();
  const type = MEDIA_MIME[ext];
  if (!type || !type.startsWith('video/')) return sendJson(res, 404, { ok: false, error: 'unsupported media type' });
  let rootReal;
  try { rootReal = fs.realpathSync(dir); } catch { return sendJson(res, 404, { ok: false, error: 'project folder not found' }); }
  const candidate = path.resolve(rootReal, rel);
  if (!normKey(candidate).startsWith(normKey(rootReal + path.sep))) {
    return sendJson(res, 404, { ok: false, error: 'path outside project root' });
  }
  let realFile;
  try { realFile = fs.realpathSync(candidate); } catch { return sendJson(res, 404, { ok: false, error: 'not found' }); }
  if (!normKey(realFile).startsWith(normKey(rootReal + path.sep))) {
    return sendJson(res, 404, { ok: false, error: 'symlink escapes project root' });
  }
  return streamFile(req, res, realFile, type, 'private, max-age=30');
}

function serveFolderMedia(req, res, folderId, relPath) {
  if (!/^[A-Za-z0-9]{4,32}$/.test(folderId)) return sendJson(res, 404, { ok: false, error: 'not found' });
  if (!relPath || relPath.includes('\0') || relPath.includes('\\')) return sendJson(res, 404, { ok: false, error: 'not found' });
  const map = getAllowedMediaMap();
  const rootReal = map.get(folderId) || flow7AllowedMediaRoots.get(folderId);
  if (!rootReal) return sendJson(res, 404, { ok: false, error: 'unknown folder' });

  const ext = path.extname(relPath).toLowerCase();
  const type = MEDIA_MIME[ext];
  if (!type) return sendJson(res, 404, { ok: false, error: 'unsupported media type' });

  const candidate = path.resolve(rootReal, relPath);
  if (normKey(candidate) !== normKey(rootReal) && !normKey(candidate).startsWith(normKey(rootReal + path.sep))) {
    return sendJson(res, 404, { ok: false, error: 'path outside folder root' });
  }
  let realFile;
  try { realFile = fs.realpathSync(candidate); } catch { return sendJson(res, 404, { ok: false, error: 'not found' }); }
  if (!normKey(realFile).startsWith(normKey(rootReal + path.sep))) {
    return sendJson(res, 404, { ok: false, error: 'symlink escapes folder root' });
  }
  return streamFile(req, res, realFile, type, 'private, max-age=30');
}

let discCache = { key: '', at: 0, data: [] };
function getDiscoveredCandidates(scanRoots) {
  const key = JSON.stringify(scanRoots || []);
  const now = Date.now();
  if (discCache.key === key && now - discCache.at < 10000) return discCache.data;
  const data = discoverCandidateFolders(scanRoots);
  discCache = { key, at: now, data };
  return data;
}

/** The HTTP handler, exported so the build can test it without DSH's loader. */
export function createHandler(deps = {}) {
  const historyStore = createHistoryStore({
    readFallback: readHistoryFallback,
    writeFallback: writeHistoryFallback,
    clearFallback: clearHistoryFallback
  });
  return function handler(req, res) {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'bad url' });
    }
    if (!pathname.startsWith(BASE)) return sendJson(res, 404, { ok: false, error: 'not found' });
    const rel = pathname.slice(BASE.length) || '/';

    if (rel.startsWith('/assets/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('allow', 'GET, HEAD');
        return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      }
      return serveAsset(req, res, rel.slice('/assets/'.length));
    }

    if (rel.startsWith('/folder-media/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('allow', 'GET, HEAD');
        return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      }
      const rest = rel.slice('/folder-media/'.length);
      const slash = rest.indexOf('/');
      const folderId = slash >= 0 ? rest.slice(0, slash) : rest;
      const mediaRel = slash >= 0 ? rest.slice(slash + 1) : '';
      return serveFolderMedia(req, res, folderId, mediaRel);
    }

    if (rel.startsWith('/original-video/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('allow', 'GET, HEAD');
        return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      }
      const rest = rel.slice('/original-video/'.length);
      const slash = rest.indexOf('/');
      const pid = slash >= 0 ? rest.slice(0, slash) : rest;
      const numStr = slash >= 0 ? rest.slice(slash + 1) : '';
      return serveBuiltinOriginalVideo(req, res, pid, numStr);
    }

    if (rel === '/api/health') {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return sendJson(res, 200, { ok: true, plugin: name, stateFile: statePaths().file, assets: fs.existsSync(ASSETS_DIR), folderScan: true });
    }

    if (rel === '/api/folders') {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      try {
        const reg = readRegistryRaw().data;
        const scanRoots = (reg.scanRoots && reg.scanRoots.length ? reg.scanRoots : defaultScanRoots());
        const recent = (reg.recent || []).map((r) => Object.assign({}, r, { exists: (() => { try { return fs.statSync(r.path).isDirectory(); } catch { return false; } })() }));
        return sendJson(res, 200, { ok: true, recent, candidates: getDiscoveredCandidates(scanRoots), scanRoots });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (rel === '/api/folders/roots') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 65536).then((body) => {
        const real = resolveExistingDir(body && body.path);
        const reg = readRegistryRaw().data;
        const cur = (reg.scanRoots && reg.scanRoots.length ? reg.scanRoots : defaultScanRoots()).slice();
        const next = [real].concat(cur.filter((p) => normKey(p) !== normKey(real))).slice(0, 16);
        const nextReg = { roots: reg.roots || [], recent: reg.recent || [], scanRoots: next };
        discCache.at = 0; // explicit scan-root request always re-scans
        writeRegistry(nextReg);
        return sendJson(res, 200, { ok: true, scanRoots: next, candidates: getDiscoveredCandidates(next) });
      }).catch((err) => sendJson(res, err.status || 400, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/workspace/projects') {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        const real = resolveExistingDir(u.searchParams.get('rootDir') || '');
        return sendJson(res, 200, { ok: true, rootDir: real, projects: scanWorkspaceProjects(real) });
      } catch (err) {
        return sendJson(res, err.status || 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (rel === '/api/folder/open') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 65536).then((body) => {
        const result = openFolderAndRegister(body && body.path);
        return sendJson(res, result.status, result.ok ? { ok: true, project: result.project } : { ok: false, error: result.error });
      }).catch((err) => sendJson(res, err.status || 400, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/dream/create') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 65536).then((body) => {
        const created = createFlow7Project(body && body.rootDir, body && body.name);
        let opened;
        try {
          opened = openFolderAndRegister(created.path, { allowEmpty: true });
        } catch (err) {
          try { fs.rmSync(created.path, { recursive: true, force: true }); } catch { /* best-effort rollback */ }
          throw err;
        }
        if (!opened.ok) {
          try { fs.rmSync(created.path, { recursive: true, force: true }); } catch { /* best-effort rollback */ }
          return sendJson(res, opened.status || 422, { ok: false, error: opened.error });
        }
        const project = opened.project;
        // A freshly scaffolded project starts with a truly empty script editor,
        // not the scanner's "no markdown found" placeholder.
        project.scriptText = '';
        project.dreamRoot = created.rootDir;
        project.createdByDream = true;
        project.flow7Structured = true;
        discCache.at = 0;
        return sendJson(res, 201, {
          ok: true,
          workspaceRoot: created.rootDir,
          project,
          folders: created.subdirs
        });
      }).catch((err) => {
        const payload = { ok: false, error: err instanceof Error ? err.message : String(err) };
        if (err && err.field) payload.field = err.field;
        return sendJson(res, err.status || 500, payload);
      });
    }

    if (rel === '/api/folder/pick') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 65536).then((body) => pickFolderNative(body && body.initialDir)).then((r) => sendJson(res, 200, r))
        .catch((err) => sendJson(res, 200, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/folder/forget') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 65536).then((body) => {
        const id = body && typeof body.id === 'string' ? body.id : '';
        const reg = readRegistryRaw().data;
        const nextRoots = (reg.roots || []).filter((p) => folderIdFor(p) !== id);
        const next = { roots: nextRoots, recent: (reg.recent || []).filter((r) => r.id !== id), scanRoots: reg.scanRoots || [] };
        writeRegistry(next);
        flow7AllowedMediaRoots.delete(id);
        return sendJson(res, 200, { ok: true });
      }).catch((err) => sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    // ---------------- 7-module pipeline (flow7): disk scan, fixed-file write, real LLM generation ----------------
    if (rel === '/api/flow7/disk') {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        const rootDir = u.searchParams.get('rootDir') || '';
        const result = scanFlow7Disk(rootDir, {
          rootResolver: deps.flow7RootResolver,
          onAllowedRoot(real) { flow7AllowedMediaRoots.set(folderIdFor(real), real); }
        });
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, err.status || 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (rel === '/api/flow7/write') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 3 * 1024 * 1024).then((body) => {
        if (!body || typeof body.rootDir !== 'string' || typeof body.fileKey !== 'string') {
          return sendJson(res, 400, { ok: false, error: '缺少项目目录或目标文件参数，请刷新页面后重试' });
        }
        if (typeof body.content !== 'string' && (!body.payload || typeof body.payload !== 'object')) {
          return sendJson(res, 400, { ok: false, error: '缺少要保存的文件内容，请重试' });
        }
        const written = typeof body.content === 'string'
          ? writeFlow7File(body.rootDir, body.fileKey, body.content, deps.flow7RootResolver)
          : writeFlow7Payload(body.rootDir, body.fileKey, body.payload, deps.flow7RootResolver);
        return sendJson(res, 200, written);
      }).catch((err) => sendJson(res, err.status || 500, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/flow7/history') {
      if (req.method === 'GET') {
        try {
          const u = new URL(req.url, 'http://127.0.0.1');
          return historyStore.read(u.searchParams.get('rootDir') || '', deps.flow7RootResolver)
            .then((result) => sendJson(res, 200, result))
            .catch((err) => sendJson(res, (err && err.status) || 500, { ok: false, code: (err && err.code) || undefined, error: (err && err.message) || String(err) }));
        } catch (err) {
          return sendJson(res, (err && err.status) || 500, { ok: false, code: (err && err.code) || undefined, error: (err && err.message) || String(err) });
        }
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'GET, POST');
        return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      }
      return readBody(req, 4 * 1024 * 1024).then((body) => {
        if (!body || typeof body.rootDir !== 'string' || !body.rootDir.trim()) {
          return sendJson(res, 400, { ok: false, error: '缺少项目目录参数' });
        }
        const action = body.action || 'push';
        let op;
        if (action === 'push') op = () => historyStore.push(body.rootDir, body.entry, deps.flow7RootResolver);
        else if (action === 'merge') op = () => historyStore.merge(body.rootDir, body.history, deps.flow7RootResolver);
        else return sendJson(res, 400, { ok: false, error: '不支持的 action：' + String(action) });
        return Promise.resolve().then(op)
          .then((result) => sendJson(res, 200, result))
          .catch((err) => sendJson(res, (err && err.status) || 500, { ok: false, code: (err && err.code) || undefined, error: (err && err.message) || String(err) }));
      }).catch((err) => sendJson(res, (err && err.status) || 400, { ok: false, error: (err && err.message) || String(err) }));
    }

    // ---- User-initiated media import & slot bindings (non-overwriting copies) ----
    if (rel === '/api/flow7/media/inbox/upload') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      (async () => {
        try {
          const u = new URL(req.url, 'http://127.0.0.1');
          const rootReal = resolveFlow7Root(u.searchParams.get('rootDir'), deps.flow7RootResolver);
          flow7AllowedMediaRoots.set(folderIdFor(rootReal), rootReal);
          const result = await stageAndCommitInboxUpload({
            rootReal,
            fileName: u.searchParams.get('name'),
            stream: req,
            maxBytes: MAX_MEDIA_UPLOAD_BYTES
          });
          return sendJson(res, 200, Object.assign({}, result, { rootDir: rootReal, folderId: folderIdFor(rootReal) }));
        } catch (err) {
          return sendJson(res, (err && err.status) || 500, { ok: false, error: (err && err.message) || String(err) });
        }
      })();
      return;
    }

    if (rel === '/api/flow7/media/inbox') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 2 * 1024 * 1024).then((body) => {
        if (!body || typeof body.rootDir !== 'string') throw Object.assign(new Error('缺少项目目录参数'), { status: 400 });
        const rootReal = resolveFlow7Root(body.rootDir, deps.flow7RootResolver);
        flow7AllowedMediaRoots.set(folderIdFor(rootReal), rootReal);
        return handleInboxAction(rootReal, body).then((result) => sendJson(res, 200, Object.assign({}, result, {
          rootDir: rootReal, folderId: folderIdFor(rootReal), media: listFlow7Media(rootReal), inboxFiles: result.inboxFiles || listInboxFiles(rootReal)
        })));
      }).catch((err) => sendJson(res, (err && err.status) || 400, { ok: false, error: (err && err.message) || String(err) }));
    }

    if (rel === '/api/flow7/media/upload') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      (async () => {
        try {
          const u = new URL(req.url, 'http://127.0.0.1');
          const rootReal = resolveFlow7Root(u.searchParams.get('rootDir'), deps.flow7RootResolver);
          flow7AllowedMediaRoots.set(folderIdFor(rootReal), rootReal);
          const result = await stageAndCommitUpload({
            rootReal,
            target: { targetType: u.searchParams.get('targetType'), targetKey: u.searchParams.get('targetKey'), slot: u.searchParams.get('slot') },
            fileName: u.searchParams.get('name'),
            stream: req,
            maxBytes: MAX_MEDIA_UPLOAD_BYTES
          });
          return sendJson(res, 200, Object.assign({}, result, { rootDir: rootReal, folderId: folderIdFor(rootReal), media: listFlow7Media(rootReal), inboxFiles: listInboxFiles(rootReal) }));
        } catch (err) {
          return sendJson(res, (err && err.status) || 500, { ok: false, error: (err && err.message) || String(err) });
        }
      })();
      return;
    }

    if (rel === '/api/flow7/media/import') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 4 * 1024 * 1024).then(async (body) => {
        if (!body || typeof body.rootDir !== 'string') throw Object.assign(new Error('缺少项目目录参数'), { status: 400 });
        const items = Array.isArray(body.items) ? body.items : [{ sourcePath: body.sourcePath, targetType: body.targetType, targetKey: body.targetKey, slot: body.slot }];
        if (items.length > 100) throw Object.assign(new Error('单次最多导入 100 个本地路径'), { status: 400 });
        const rootReal = resolveFlow7Root(body.rootDir, deps.flow7RootResolver);
        flow7AllowedMediaRoots.set(folderIdFor(rootReal), rootReal);
        const result = await importMediaPaths(rootReal, items, body.target || null);
        return sendJson(res, 200, Object.assign({}, result, { rootDir: rootReal, folderId: folderIdFor(rootReal), media: listFlow7Media(rootReal), inboxFiles: listInboxFiles(rootReal) }));
      }).catch((err) => sendJson(res, (err && err.status) || 400, { ok: false, error: (err && err.message) || String(err) }));
    }

    if (rel === '/api/flow7/media/update') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 2 * 1024 * 1024).then(async (body) => {
        if (!body || typeof body.rootDir !== 'string') throw Object.assign(new Error('缺少项目目录参数'), { status: 400 });
        const rootReal = resolveFlow7Root(body.rootDir, deps.flow7RootResolver);
        flow7AllowedMediaRoots.set(folderIdFor(rootReal), rootReal);
        const result = await updateMediaBindings(rootReal, body);
        return sendJson(res, 200, Object.assign({}, result, { rootDir: rootReal, folderId: folderIdFor(rootReal), media: listFlow7Media(rootReal) }));
      }).catch((err) => sendJson(res, (err && err.status) || 400, { ok: false, error: (err && err.message) || String(err) }));
    }

    if (rel === '/api/flow7/generate') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 2 * 1024 * 1024).then(async (body) => {
        const stage = body && body.stage;
        if (!stage || !['script', 'char', 'storyboard', 'keyframe', 'shot', 'sound'].includes(stage)) {
          return sendJson(res, 400, { ok: false, error: '不支持的生成阶段：' + String(stage) });
        }
        const jobId = String((body && body.jobId) || '').slice(0, 64);
        const ctrl = new AbortController();
        if (jobId) flow7ActiveGenerations.set(jobId, ctrl);
        req.on('close', () => {
          if (!res.writableEnded && jobId) flow7ActiveGenerations.delete(jobId);
          if (!res.writableEnded) ctrl.abort();
        });
        const llm = typeof deps.getLlm === 'function' ? deps.getLlm() : deps.llm;
        const savedModel = readSavedModelSelection();
        const selection = savedModel || resolveDefaultModelSelection(deps, deps.ctx);
        try {
          const out = await runFlow7Generate({ llm, selection, stage, data: (body && body.data) || {}, signal: ctrl.signal });
          if (jobId) flow7ActiveGenerations.delete(jobId);
          return sendJson(res, 200, { ok: true, stage, result: out.result, model: out.model, modelSource: savedModel ? 'plugin' : 'default', usage: out.usage || null, promptMeta: out.promptMeta || null });
        } catch (err) {
          if (jobId) flow7ActiveGenerations.delete(jobId);
          return sendJson(res, err.status || 502, { ok: false, code: (err && err.code) || undefined, error: err instanceof Error ? err.message : String(err) });
        }
      }).catch((err) => sendJson(res, err.status || 400, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/flow7/generate-cancel') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      return readBody(req, 65536).then((body) => {
        const jobId = String((body && body.jobId) || '');
        const ctrl = jobId ? flow7ActiveGenerations.get(jobId) : null;
        if (!ctrl) return sendJson(res, 200, { ok: true, canceled: false });
        flow7ActiveGenerations.delete(jobId);
        ctrl.abort();
        return sendJson(res, 200, { ok: true, canceled: true });
      }).catch((err) => sendJson(res, err.status || 400, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/state') {
      if (req.method === 'GET') {
        try {
          const result = loadStateResult();
          return sendJson(res, 200, { ok: true, state: result.state, recovered: result.recovered });
        } catch (err) {
          return sendJson(res, (err && err.status) || 500, { ok: false, code: err && err.code, error: err instanceof Error ? err.message : String(err) });
        }
      }
      if (req.method === 'POST') {
        readBody(req, STATE_LIMIT).then((data) => {
          if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return sendJson(res, 400, { ok: false, error: '状态数据格式不正确' });
          }
          try {
            const current = loadState() || {};
            const hasMergeBase = isPlainObject(data._baseState);
            const next = hasMergeBase ? mergeStateChanges(data._baseState, data, current) : Object.assign({}, data);
            delete next._baseState;
            if (Number(current.skinUpdatedAt) > Number(next.skinUpdatedAt || 0)) {
              next.skin = current.skin;
              next.skinUpdatedAt = current.skinUpdatedAt;
            }
            // modelSelection is managed only via /api/model-settings; workbench snapshots omit it.
            const savedModel = readSavedModelSelection();
            if (savedModel) next.modelSelection = savedModel;
            else delete next.modelSelection;
            // historyFallback is managed only by the history store (read-only project fallback);
            // workbench snapshots never carry it and must not wipe it.
            if (isPlainObject(current.historyFallback)) next.historyFallback = current.historyFallback;
            else delete next.historyFallback;
            const file = saveState(next);
            sendJson(res, 200, { ok: true, savedAt: new Date().toISOString(), stateFile: file, state: next });
          } catch (err) {
            sendJson(res, (err && err.status) || 500, { ok: false, code: err && err.code, error: err instanceof Error ? err.message : String(err) });
          }
        }).catch((err) => {
          sendJson(res, err.status || 400, { ok: false, error: err.message });
        });
        return;
      }
      res.setHeader('allow', 'GET, POST');
      return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
    }

    if (rel === '/api/model-settings') {
      if (req.method === 'GET') {
        return buildPluginModelCatalog(deps).then((cat) => sendJson(res, 200, modelSettingsPayload(cat)))
          .catch((err) => sendJson(res, err.status || 500, { ok: false, code: err && err.code, error: err instanceof Error ? err.message : String(err) }));
      }
      if (req.method !== 'POST') { res.setHeader('allow', 'GET, POST'); return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' }); }
      return readBody(req, 64 * 1024).then(async (body) => {
        if (!body || typeof body !== 'object' || !Object.prototype.hasOwnProperty.call(body, 'selection')) {
          return sendJson(res, 400, { ok: false, error: '缺少 selection 字段（传 null 表示跟随 DSH 默认模型）' });
        }
        const rawSel = body.selection;
        let sel = null;
        if (rawSel !== null && rawSel !== undefined && rawSel !== '') {
          sel = normalizeModelSelection(rawSel);
          if (!sel) return sendJson(res, 400, { ok: false, error: 'selection 格式不正确：需要 { provider, model }' });
        }
        const cat = await buildPluginModelCatalog(deps);
        if (sel) {
          if (!cat.groups.length && cat.catalogError) {
            return sendJson(res, 503, { ok: false, error: '暂时无法读取 DSH 可选模型列表：' + cat.catalogError });
          }
          const found = catalogModelInGroups(cat.groups, sel);
          if (!found) {
            return sendJson(res, 400, { ok: false, error: '该模型不在 DSH 当前可选模型列表中（可能已下线或提供方不可用），请刷新列表后重新选择：' + sel.provider + '/' + sel.model });
          }
          if (sel.reasoningEffort) {
            const efforts = found.reasoning && Array.isArray(found.reasoning.efforts) ? found.reasoning.efforts : [];
            if (!efforts.some((e) => e.id === sel.reasoningEffort)) {
              return sendJson(res, 400, { ok: false, error: '所选推理强度不适用于该模型：' + sel.reasoningEffort });
            }
          }
        }
        const nextState = Object.assign({}, loadState() || {});
        if (sel) nextState.modelSelection = sel;
        else delete nextState.modelSelection;
        saveState(nextState);
        return sendJson(res, 200, modelSettingsPayload(cat));
      }).catch((err) => sendJson(res, err.status || 500, { ok: false, code: err && err.code, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/reset') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '不支持该请求方式，请刷新页面后重试' });
      try {
        let savedModel = null;
        try { savedModel = readSavedModelSelection(); } catch { /* explicit reset also works without a readable backup */ }
        const { file } = statePaths();
        if (fs.existsSync(file)) {
          try { readJsonObject(file, '状态文件', 'STATE_CORRUPT'); fs.unlinkSync(file); }
          catch { fs.renameSync(file, uniqueCorruptCopyName(file)); }
        }
        if (fs.existsSync(file + '.bak')) fs.unlinkSync(file + '.bak');
        if (savedModel) saveState({ modelSelection: savedModel });
        return sendJson(res, 200, { ok: true });
      } catch (err) {
        return sendJson(res, err.status || 500, { ok: false, code: err && err.code, error: err instanceof Error ? err.message : String(err) });
      }
    }

    return sendJson(res, 404, { ok: false, code: 'ROUTE_NOT_FOUND', error: 'not found' });
  };
}

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: BASE,
    handler: createHandler({
      ctx,
      getLlm: () => (typeof ctx.get === 'function' ? ctx.get('llm') : ctx.llm),
      getModelController: () => {
        try { return typeof ctx.get === 'function' ? ctx.get('modelController') : ctx.modelController; } catch { return null; }
      },
      getModelSelection: () => {
        try {
          const svc = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : ctx.agentDefaultModel;
          return svc && typeof svc.currentSelection === 'function' ? svc.currentSelection() : null;
        } catch { return null; }
      }
    })
  }), 'dsh-video-pipeline: routes');
}

export const __test = {
  statePaths,
  SERVER_PREFIX: BASE,
  buildFolderPickScript,
  buildFolderPickArgs,
  parseFolderPickStdout,
  setExecFileImpl(fn) { execFileImpl = typeof fn === 'function' ? fn : execFile; },
  FLOW7_STAGES
};
