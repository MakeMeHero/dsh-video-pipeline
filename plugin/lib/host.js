/**
 * dsh-video-workbench — Host half.
 *
 * Registers one authenticated prefix route on DSH's own web server:
 *   GET  /video-workbench/api/health          → liveness
 *   GET  /video-workbench/api/state           → saved text-authoring state (or null)
 *   POST /video-workbench/api/state           → save text-authoring state + skin preference
 *   POST /video-workbench/api/reset           → remove the saved state
 *   GET  /video-workbench/assets/<file>       → built-in read-only demo assets, Range supported
 *   GET  /video-workbench/api/folders         → recent local folders, discovered candidates, scan roots
 *   POST /video-workbench/api/folders/roots   → add a root directory to scan for candidate projects
 *   POST /video-workbench/api/folder/open     → scan a local AI video project folder (read-only)
 *   POST /video-workbench/api/folder/pick     → open native Windows folder dialog, then scan the chosen folder
 *   POST /video-workbench/api/folder/forget   → remove a folder from the recent list
 *   POST /video-workbench/api/dream/create    → create one named project child folder + its seven module folders
 *   GET  /video-workbench/folder-media/<folderId>/<rel> → read-only media files inside opened folders (Range supported)
 *
 * The plugin only saves TEXT state, appearance preference and the list of opened folder
 * paths in DSH's profile directory. It writes to project folders only when the user
 * explicitly creates a new dream project; existing media and text files are never changed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanProjectFolder, discoverCandidateFolders, resolveExistingDir, folderIdFor } from './folder-scan.js';
import { scanFlow7Disk, writeFlow7File, writeFlow7Payload, runFlow7Generate, resolveDefaultModelSelection, createFlow7Project, FLOW7_STAGES } from './flow7.js';

export const name = 'dsh-video-workbench';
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
        reject(Object.assign(new Error('payload too large'), { status: 413 }));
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
        reject(Object.assign(new Error('invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', (err) => { if (!failed) { failed = true; reject(Object.assign(err, { status: 400 })); } });
  });
}

function atomicWriteJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}

function loadState() {
  try {
    const { file, legacyFile } = statePaths();
    const p = fs.existsSync(file) ? file : (legacyFile && fs.existsSync(legacyFile) ? legacyFile : null);
    if (!p) return null;
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function saveState(data) {
  const { file } = statePaths();
  atomicWriteJson(file, data);
  return file;
}

// ---------------- Folder registry (persisted under DSH profile) ----------------
const DEFAULT_SCAN_CANDIDATES = ['D:\\Study\\AI视频', 'D:\\Study\\AIGC'];

function defaultScanRoots() {
  return DEFAULT_SCAN_CANDIDATES.filter((p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });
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
    return Promise.resolve({ ok: false, unsupported: true, error: '当前系统不支持直接弹出系统选择框，请在下方粘贴文件夹路径。' });
  }
  if (activePickPromise) return activePickPromise;
  const { file, args, opts } = buildFolderPickArgs(initialDir);

  activePickPromise = new Promise((resolve) => {
    execFileImpl(file, args, opts, (err, stdout, stderr) => {
        activePickPromise = null;
        if (err) {
          resolve({ ok: false, error: '系统文件夹选择框未能完成：' + (err.killed ? '等待超时已关闭' : (stderr || err.message || String(err))).slice(0, 300) + '。你也可以直接粘贴路径。' });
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

// Read-only original videos (with their sound tracks) for the two built-in sample projects.
// Bundled *-preview-*.mp4 files are silent transcodes; playback opens these originals when present.
const BUILTIN_ORIGINAL_DIRS = {
  xmas: 'D:\\Study\\AI视频\\今晚，把快乐拆开！',
  su: 'D:\\Study\\AIGC\\初体验\\算力之巅'
};
let builtinOrigCache = { at: 0, data: null };

function builtinOriginalRel(pid, num) {
  if (!Object.prototype.hasOwnProperty.call(BUILTIN_ORIGINAL_DIRS, pid)) return null;
  if (!Number.isInteger(num) || num < 1 || num > 500) return null;
  if (!builtinOrigCache.data || Date.now() - builtinOrigCache.at > 20000) {
    const data = {};
    Object.keys(BUILTIN_ORIGINAL_DIRS).forEach((k) => {
      const m = {};
      try {
        const proj = scanProjectFolder(BUILTIN_ORIGINAL_DIRS[k]);
        (proj.shots || []).forEach((s) => {
          const rel = s.videoPath || String(s.video || '').split('/').slice(5).map(decodeURIComponent).join('/');
          const key = Number(s.num || s.label);
          if (rel && Number.isFinite(key)) m[key] = rel;
        });
      } catch { /* built-in folder unavailable on this machine -> client falls back */ }
      data[k] = m;
    });
    builtinOrigCache = { at: Date.now(), data };
  }
  return builtinOrigCache.data[pid] ? builtinOrigCache.data[pid][num] || null : null;
}

function serveBuiltinOriginalVideo(req, res, pid, numStr) {
  if (!/^\d{1,3}$/.test(numStr)) return sendJson(res, 404, { ok: false, error: 'not found' });
  const dir = Object.prototype.hasOwnProperty.call(BUILTIN_ORIGINAL_DIRS, pid) ? BUILTIN_ORIGINAL_DIRS[pid] : null;
  if (!dir) return sendJson(res, 404, { ok: false, error: 'unknown project' });
  const rel = builtinOriginalRel(pid, Number(numStr));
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
        return sendJson(res, 405, { ok: false, error: 'method not allowed' });
      }
      return serveAsset(req, res, rel.slice('/assets/'.length));
    }

    if (rel.startsWith('/folder-media/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('allow', 'GET, HEAD');
        return sendJson(res, 405, { ok: false, error: 'method not allowed' });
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
        return sendJson(res, 405, { ok: false, error: 'method not allowed' });
      }
      const rest = rel.slice('/original-video/'.length);
      const slash = rest.indexOf('/');
      const pid = slash >= 0 ? rest.slice(0, slash) : rest;
      const numStr = slash >= 0 ? rest.slice(slash + 1) : '';
      return serveBuiltinOriginalVideo(req, res, pid, numStr);
    }

    if (rel === '/api/health') {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return sendJson(res, 200, { ok: true, plugin: name, stateFile: statePaths().file, assets: fs.existsSync(ASSETS_DIR), folderScan: true });
    }

    if (rel === '/api/folders') {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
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
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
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

    if (rel === '/api/folder/open') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return readBody(req, 65536).then((body) => {
        const result = openFolderAndRegister(body && body.path);
        return sendJson(res, result.status, result.ok ? { ok: true, project: result.project } : { ok: false, error: result.error });
      }).catch((err) => sendJson(res, err.status || 400, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/dream/create') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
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
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return readBody(req, 65536).then((body) => pickFolderNative(body && body.initialDir)).then((r) => sendJson(res, 200, r))
        .catch((err) => sendJson(res, 200, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/folder/forget') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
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
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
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
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return readBody(req, 3 * 1024 * 1024).then((body) => {
        if (!body || typeof body.rootDir !== 'string' || typeof body.fileKey !== 'string') {
          return sendJson(res, 400, { ok: false, error: 'rootDir / fileKey 必填' });
        }
        if (typeof body.content !== 'string' && (!body.payload || typeof body.payload !== 'object')) {
          return sendJson(res, 400, { ok: false, error: 'content 或 payload 必填' });
        }
        const written = typeof body.content === 'string'
          ? writeFlow7File(body.rootDir, body.fileKey, body.content, deps.flow7RootResolver)
          : writeFlow7Payload(body.rootDir, body.fileKey, body.payload, deps.flow7RootResolver);
        return sendJson(res, 200, written);
      }).catch((err) => sendJson(res, err.status || 500, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/flow7/generate') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return readBody(req, 2 * 1024 * 1024).then(async (body) => {
        const stage = body && body.stage;
        if (!stage || !['script', 'char', 'storyboard', 'keyframe', 'shot', 'sound'].includes(stage)) {
          return sendJson(res, 400, { ok: false, error: '不支持的生成阶段：' + String(stage) });
        }
        const llm = typeof deps.getLlm === 'function' ? deps.getLlm() : deps.llm;
        const selection = resolveDefaultModelSelection(deps, deps.ctx);
        try {
          const out = await runFlow7Generate({ llm, selection, stage, data: (body && body.data) || {} });
          return sendJson(res, 200, { ok: true, stage, result: out.result, model: out.model, usage: out.usage || null });
        } catch (err) {
          return sendJson(res, err.status || 502, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      }).catch((err) => sendJson(res, err.status || 400, { ok: false, error: err instanceof Error ? err.message : String(err) }));
    }

    if (rel === '/api/state') {
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, state: loadState() });
      if (req.method === 'POST') {
        readBody(req, STATE_LIMIT).then((data) => {
          if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return sendJson(res, 400, { ok: false, error: 'state must be an object' });
          }
          try {
            const file = saveState(data);
            sendJson(res, 200, { ok: true, savedAt: new Date().toISOString(), stateFile: file });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
          }
        }).catch((err) => {
          sendJson(res, err.status || 400, { ok: false, error: err.message });
        });
        return;
      }
      res.setHeader('allow', 'GET, POST');
      return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    }

    if (rel === '/api/reset') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
      try {
        const { file } = statePaths();
        if (fs.existsSync(file)) fs.unlinkSync(file);
        return sendJson(res, 200, { ok: true });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'not found' });
  };
}

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: BASE,
    handler: createHandler({
      ctx,
      getLlm: () => (typeof ctx.get === 'function' ? ctx.get('llm') : ctx.llm),
      getModelSelection: () => {
        try {
          const svc = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : ctx.agentDefaultModel;
          return svc && typeof svc.currentSelection === 'function' ? svc.currentSelection() : null;
        } catch { return null; }
      }
    })
  }), 'dsh-video-workbench: routes');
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
