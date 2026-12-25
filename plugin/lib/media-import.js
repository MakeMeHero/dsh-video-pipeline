/**
 * media-import.js — user-initiated media import & slot binding for the 7-module workbench.
 *
 * Safety contract:
 *  - Source files are never moved, modified or deleted. Import copies NEW files into the
 *    module's standard subdirectory (02.角色 / 04.关键帧 / 05.分镜 / 06.声音 / 07.成品).
 *  - Existing files are NEVER overwritten: identical content is reused (deduplicated), and
 *    colliding different content receives a -v2 / -v3 suffix.
 *  - Binding metadata lives in <project>/.video-workbench-media.json (atomic writes).
 *  - Removing a binding never deletes a disk file. Undoing a fresh import deletes ONLY the
 *    newly copied file if its bytes still match the recorded sha256.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto, { randomUUID } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { folderIdFor, readMp4Info, parseShotInfo } from './folder-scan.js';

export const MEDIA_MANIFEST_NAME = '.video-workbench-media.json';
export const MAX_MEDIA_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB per file, streamed to disk
export const INBOX_DIR_NAME = '素材收件箱';

const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const VID_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);
const AUD_EXTS = new Set(['.wav', '.mp3', '.m4a', '.aac', '.ogg', '.flac']);
const ALL_MEDIA_EXTS = new Set([...IMG_EXTS, ...VID_EXTS, ...AUD_EXTS]);

const TARGET_SUBDIR = {
  char: '02.角色',
  keyframe: '04.关键帧',
  shot: '05.分镜',
  sound: '06.声音',
  final: '07.成品'
};
const TARGET_SLOTS = {
  char: new Set(['main', 'ref']),
  keyframe: new Set(['first', 'last', 'ref']),
  shot: new Set(['video']),
  sound: new Set(['audio']),
  final: new Set(['video'])
};

function normKey(p) { return process.platform === 'win32' ? String(p).toLowerCase() : String(p); }

function httpError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function safeFilePart(s, maxLen = 40) {
  return String(s == null ? '' : s)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, maxLen) || '素材';
}

function isShotLabel(s) {
  if (!/^\d{1,3}(?:-\d{1,2})?$/.test(s)) return false;
  return Number(s.split('-')[0]) >= 1;
}

export function normalizeMediaTarget(input) {
  const src = input && typeof input === 'object' ? input : {};
  const targetType = String(src.targetType || '').trim();
  if (!Object.prototype.hasOwnProperty.call(TARGET_SUBDIR, targetType)) {
    throw httpError('不支持的素材归属类型：' + (targetType || '(空)'), 400);
  }
  let targetKey = String(src.targetKey == null ? '' : src.targetKey).trim();
  if (targetType === 'final') targetKey = 'final';
  else if (targetType === 'char') {
    if (!targetKey || targetKey.length > 40 || targetKey.includes('..') || /[\\/\0\r\n:*?"<>|]/.test(targetKey)) {
      throw httpError('角色标识不合法', 400);
    }
  } else if (targetType === 'sound') {
    if (targetKey !== 'bgm' && !isShotLabel(targetKey)) throw httpError('声音归属需为 bgm 或有效镜号', 400);
  } else if (!isShotLabel(targetKey)) {
    throw httpError('镜号格式不正确（支持如 5 或 5-1）：' + targetKey, 400);
  }
  let slot = String(src.slot || '').trim();
  if (!TARGET_SLOTS[targetType].has(slot)) {
    const defaults = { char: 'main', keyframe: 'first', shot: 'video', sound: 'audio', final: 'video' };
    slot = defaults[targetType];
  }
  return { targetType, targetKey, slot, subdir: TARGET_SUBDIR[targetType] };
}

function extsForTarget(t) {
  if (t.targetType === 'char') return IMG_EXTS;
  if (t.targetType === 'keyframe') return IMG_EXTS;
  if (t.targetType === 'shot' || t.targetType === 'final') return VID_EXTS;
  return AUD_EXTS;
}

export function isExtAllowedForTarget(fileName, target) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return extsForTarget(target).has(ext) && ALL_MEDIA_EXTS.has(ext);
}

export function targetSelectionKey(t) {
  return t.targetType + ':' + t.targetKey + ':' + t.slot;
}

export function baseStemForTarget(t) {
  if (t.targetType === 'char') return '角色' + safeFilePart(t.targetKey) + (t.slot === 'ref' ? '-参考' : '');
  if (t.targetType === 'keyframe') return '镜头' + t.targetKey + (t.slot === 'first' ? '-首帧' : t.slot === 'last' ? '-尾帧' : '-参考');
  if (t.targetType === 'shot') return '镜头' + t.targetKey;
  if (t.targetType === 'sound') return t.targetKey === 'bgm' ? 'BGM' : ('镜头' + t.targetKey + '-音效');
  return '成片';
}

function mediaUrlFor(rootReal, relPosix) {
  return '/video-workbench/folder-media/' + encodeURIComponent(folderIdFor(rootReal)) + '/' +
    relPosix.split('/').map(encodeURIComponent).join('/');
}

function assertSubdirSafe(rootReal, subdir, create) {
  const dirAbs = path.resolve(rootReal, subdir);
  if (normKey(path.dirname(dirAbs)) !== normKey(rootReal)) throw httpError('非法模块目录', 403);
  if (create) fs.mkdirSync(dirAbs, { recursive: true });
  if (fs.existsSync(dirAbs)) {
    const realDir = fs.realpathSync(dirAbs);
    if (normKey(realDir) !== normKey(rootReal) && !normKey(realDir).startsWith(normKey(rootReal + path.sep))) {
      throw httpError('模块子目录指向项目外部，拒绝写入', 403);
    }
  }
  return dirAbs;
}

function safeExistingRelAbs(rootReal, relInput) {
  const rel = String(relInput || '').replace(/\\/g, '/').trim();
  if (!rel || rel.startsWith('/') || rel.includes('\0') || rel.split('/').includes('..')) {
    throw httpError('素材相对路径不合法', 400);
  }
  const abs = path.resolve(rootReal, rel);
  if (normKey(abs) === normKey(rootReal) || !normKey(abs).startsWith(normKey(rootReal + path.sep))) {
    throw httpError('素材路径超出项目目录', 403);
  }
  let real;
  try { real = fs.realpathSync(abs); } catch { throw httpError('项目内找不到素材文件：' + rel, 404); }
  if (!normKey(real).startsWith(normKey(rootReal + path.sep))) throw httpError('素材符号链接指向项目外部', 403);
  if (!fs.statSync(real).isFile()) throw httpError('目标不是文件：' + rel, 400);
  return { abs: real, rel: path.relative(rootReal, real).split(path.sep).join('/') };
}

function manifestFileAbs(rootReal) { return path.join(rootReal, MEDIA_MANIFEST_NAME); }

function emptyManifest() { return { version: 1, items: [], selected: {}, inboxTargets: {} }; }

function safeInboxFileName(n) {
  const s = String(n == null ? '' : n).trim();
  if (!s || s.length > 255 || s === '.' || s === '..' || s.includes('/') || s.includes('\\') || s.includes('\0') || s.startsWith('.')) return '';
  return s;
}

function kindForMediaExt(ext) {
  if (IMG_EXTS.has(ext)) return 'image';
  if (VID_EXTS.has(ext)) return 'video';
  if (AUD_EXTS.has(ext)) return 'audio';
  return 'other';
}

function cleanTargetRef(v) {
  const t = normalizeMediaTarget(v);
  return { targetType: t.targetType, targetKey: t.targetKey, slot: t.slot };
}

export function cleanManifest(raw) {
  const out = emptyManifest();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  if (Array.isArray(raw.items)) {
    for (const it of raw.items.slice(0, 10000)) {
      if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !it.id || typeof it.rel !== 'string') continue;
      let t;
      try { t = normalizeMediaTarget(it); } catch { continue; }
      if (it.rel.includes('..') || it.rel.startsWith('/') || it.rel.includes('\\')) continue;
      const clean = {
        id: it.id.slice(0, 80),
        targetType: t.targetType,
        targetKey: t.targetKey,
        slot: t.slot,
        rel: it.rel,
        name: String(it.name || path.basename(it.rel)).slice(0, 255),
        size: Number.isFinite(it.size) ? it.size : 0,
        sha256: typeof it.sha256 === 'string' ? it.sha256 : '',
        sourceName: String(it.sourceName || it.name || '').slice(0, 255),
        sourcePath: typeof it.sourcePath === 'string' ? it.sourcePath.slice(0, 1000) : '',
        importedAt: typeof it.importedAt === 'string' ? it.importedAt : ''
      };
      if (typeof it.duration === 'number') clean.duration = it.duration;
      if (typeof it.width === 'number') clean.width = it.width;
      if (typeof it.height === 'number') clean.height = it.height;
      if (it.boundFromDisk) clean.boundFromDisk = true;
      if (it.copiedNew === true) clean.copiedNew = true;
      if (it.fromInbox === true) clean.fromInbox = true;
      out.items.push(clean);
    }
  }
  if (raw.inboxTargets && typeof raw.inboxTargets === 'object' && !Array.isArray(raw.inboxTargets)) {
    Object.keys(raw.inboxTargets).slice(0, 2000).forEach((k) => {
      const name = safeInboxFileName(k);
      if (!name || !raw.inboxTargets[k] || typeof raw.inboxTargets[k] !== 'object') return;
      try { out.inboxTargets[name] = cleanTargetRef(raw.inboxTargets[k]); } catch { /* ignore invalid saved target */ }
    });
  }
  if (raw.selected && typeof raw.selected === 'object' && !Array.isArray(raw.selected)) {
    const ids = new Set(out.items.map((it) => it.id));
    Object.keys(raw.selected).forEach((k) => {
      if (typeof raw.selected[k] === 'string' && ids.has(raw.selected[k])) out.selected[k] = raw.selected[k];
    });
  }
  return out;
}

function readManifestJsonObject(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* handled by caller */ }
  throw Object.assign(new Error('媒体绑定清单已损坏'), { code: 'MEDIA_MANIFEST_CORRUPT' });
}

export function readMediaManifest(rootReal, opts = {}) {
  const file = manifestFileAbs(rootReal);
  if (!fs.existsSync(file)) return emptyManifest();
  try {
    return cleanManifest(readManifestJsonObject(file));
  } catch {
    let backup = null;
    try { backup = readManifestJsonObject(file + '.bak'); } catch {
      if (opts.allowCorrupt) return emptyManifest();
      throw Object.assign(new Error('媒体绑定清单已损坏且没有可用备份，原文件已保留，拒绝按空清单继续：' + file), { status: 500, code: 'MEDIA_MANIFEST_CORRUPT' });
    }
    if (opts.recover === false) return cleanManifest(backup);
    try {
      fs.copyFileSync(file, file + '.corrupt-' + Date.now() + '-' + randomUUID().slice(0, 8) + '.json');
      writeMediaManifest(rootReal, backup, false);
      return cleanManifest(backup);
    } catch (err) {
      throw Object.assign(new Error('媒体绑定清单恢复失败：' + (err && err.message ? err.message : String(err))), { status: 500, code: 'MEDIA_MANIFEST_RECOVERY_FAILED' });
    }
  }
}

function writeMediaManifest(rootReal, manifest, makeBackup = true) {
  const clean = cleanManifest(manifest);
  const file = manifestFileAbs(rootReal);
  let backupTmp = '';
  if (makeBackup && fs.existsSync(file)) {
    try {
      readManifestJsonObject(file);
      backupTmp = file + '.bak.' + process.pid + '.tmp';
      fs.copyFileSync(file, backupTmp);
      fs.renameSync(backupTmp, file + '.bak');
    } catch {
      try { if (backupTmp && fs.existsSync(backupTmp)) fs.unlinkSync(backupTmp); } catch { /* ignore */ }
    }
  }
  const tmp = file + '.' + process.pid + '.' + randomUUID().slice(0, 8) + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
  return clean;
}

// Serialize read-modify-write operations per project root.
const locks = new Map();
function withMediaLock(rootReal, fn) {
  const key = normKey(rootReal);
  const prev = locks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tracked = next.catch(() => {});
  locks.set(key, tracked);
  const cleanup = () => { if (locks.get(key) === tracked) locks.delete(key); };
  tracked.then(cleanup, cleanup);
  return next;
}

function hashFile(fileAbs) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(fileAbs);
    rs.on('data', (c) => h.update(c));
    rs.on('error', reject);
    rs.on('end', () => resolve(h.digest('hex')));
  });
}

async function stageStreamToTemp(input, dirAbs, maxBytes, prefix) {
  const tmpAbs = path.join(dirAbs, '.' + (prefix || 'vw-upload') + '-' + process.pid + '-' + randomUUID().slice(0, 8) + '.tmp');
  let size = 0;
  const hash = crypto.createHash('sha256');
  const meter = new Transform({
    transform(chunk, enc, cb) {
      size += chunk.length;
      if (size > maxBytes) {
        cb(httpError('单个文件超过大小上限（最大 2 GB）', 413));
        return;
      }
      hash.update(chunk);
      cb(null, chunk);
    }
  });
  try {
    await pipeline(input, meter, fs.createWriteStream(tmpAbs, { flags: 'wx' }));
    if (!size) throw httpError('导入的文件为空（0 字节），可能尚未下载完成', 400);
    return { tmpAbs, size, sha256: hash.digest('hex') };
  } catch (err) {
    try { if (fs.existsSync(tmpAbs)) fs.unlinkSync(tmpAbs); } catch { /* ignore */ }
    throw err;
  }
}

/** Move staged temp file into destDir under a free name (or reuse identical existing bytes). */
async function commitTempNonOverwrite(tmpAbs, dirAbs, baseStem, ext, size, sha256, sourceRealPath) {
  for (let i = 1; i <= 9999; i++) {
    const name = i === 1 ? (baseStem + ext) : (baseStem + '-v' + i + ext);
    const destAbs = path.resolve(dirAbs, name);
    if (sourceRealPath && normKey(sourceRealPath) === normKey(destAbs) && fs.existsSync(destAbs)) {
      try { fs.unlinkSync(tmpAbs); } catch { /* ignore */ }
      return { abs: destAbs, reusedExisting: true, copiedNew: false };
    }
    if (fs.existsSync(destAbs)) {
      try {
        const st = fs.statSync(destAbs);
        if (st.size === size && (await hashFile(destAbs)) === sha256) {
          try { fs.unlinkSync(tmpAbs); } catch { /* ignore */ }
          return { abs: destAbs, reusedExisting: true, copiedNew: false };
        }
      } catch { /* unreadable candidate -> try next name */ }
      continue;
    }
    try {
      fs.linkSync(tmpAbs, destAbs); // atomic create, fails with EEXIST if someone won the race
      fs.unlinkSync(tmpAbs);
      return { abs: destAbs, reusedExisting: false, copiedNew: true };
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      try {
        fs.copyFileSync(tmpAbs, destAbs, fs.constants.COPYFILE_EXCL);
        fs.unlinkSync(tmpAbs);
        return { abs: destAbs, reusedExisting: false, copiedNew: true };
      } catch (err2) {
        if (err2 && err2.code === 'EEXIST') continue;
        throw err2;
      }
    }
  }
  throw httpError('同名素材版本过多，未能生成新文件名', 409);
}

function finalizeRecord(rootReal, t, relPosix, fileAbs, meta) {
  const st = fs.statSync(fileAbs);
  const ext = path.extname(fileAbs).toLowerCase();
  const item = {
    id: 'mi_' + randomUUID().replace(/-/g, '').slice(0, 20),
    targetType: t.targetType,
    targetKey: t.targetKey,
    slot: t.slot,
    rel: relPosix,
    name: path.basename(relPosix),
    size: st.size,
    sha256: meta.sha256 || '',
    sourceName: String(meta.sourceName || path.basename(relPosix)).slice(0, 255),
    sourcePath: meta.sourcePath ? String(meta.sourcePath).slice(0, 1000) : '',
    importedAt: new Date().toISOString()
  };
  if (meta.copiedNew === true) item.copiedNew = true;
  if (ext === '.mp4') {
    const info = readMp4Info(fileAbs);
    if (info) {
      if (typeof info.duration === 'number') item.duration = info.duration;
      if (info.width) item.width = info.width;
      if (info.height) item.height = info.height;
    }
  }
  return item;
}

function manifestItemsForTarget(manifest, t) {
  return manifest.items.filter((it) => it.targetType === t.targetType && it.targetKey === t.targetKey && it.slot === t.slot);
}

function diskHasShotVideo(dirAbs, targetKey) {
  try {
    const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isFile() || !VID_EXTS.has(path.extname(e.name).toLowerCase())) continue;
      const info = parseShotInfo(path.basename(e.name, path.extname(e.name)), '');
      if (info && info.num) {
        const label = info.sub ? info.num + '-' + info.sub : String(info.num);
        if (label === String(targetKey)) return true;
      }
    }
  } catch { /* dir may not exist yet */ }
  return false;
}

function shouldAutoSelect(t, manifest, dirAbs) {
  // Keyframe first/last explicit drop selects the freshly supplied slot candidate.
  // Video only auto-selects when the shot has NO existing bound OR on-disk video version.
  if (t.targetType === 'keyframe' && (t.slot === 'first' || t.slot === 'last')) return true;
  if (t.targetType === 'shot') {
    return manifestItemsForTarget(manifest, t).length === 0 && !(dirAbs && diskHasShotVideo(dirAbs, t.targetKey));
  }
  if (t.targetType === 'final') return true;
  return false;
}

function mediaBundle(rootReal) {
  const folderId = folderIdFor(rootReal);
  const url = (rel) => mediaUrlFor(rootReal, rel);
  return { folderId, toUrl: url };
}

export function buildImportedMediaResponse(rootReal, listMediaFn) {
  const { folderId } = mediaBundle(rootReal);
  return { folderId, media: listMediaFn ? listMediaFn(rootReal) : null, manifest: readMediaManifest(rootReal) };
}

export async function stageAndCommitUpload(opts) {
  const rootReal = opts.rootReal;
  const t = normalizeMediaTarget(opts.target);
  const originalName = path.basename(String(opts.fileName || '素材')).replace(/^\.+/, '') || '素材';
  const ext = path.extname(originalName).toLowerCase();
  if (!extsForTarget(t).has(ext)) {
    throw httpError('该位置不支持文件类型 ' + (ext || '(无扩展名)') + '，请换用对应的图片/视频/音频文件', 400);
  }
  const dirAbs = assertSubdirSafe(rootReal, t.subdir, true);
  const staged = await stageStreamToTemp(opts.stream, dirAbs, opts.maxBytes || MAX_MEDIA_UPLOAD_BYTES, 'vw-upload');
  return withMediaLock(rootReal, async () => {
    try {
      const manifest = readMediaManifest(rootReal);
      const dup = manifest.items.find((it) => it.sha256 && it.sha256 === staged.sha256 && it.size === staged.size &&
        it.targetType === t.targetType && it.targetKey === t.targetKey && it.slot === t.slot);
      if (dup && fs.existsSync(path.join(rootReal, dup.rel))) {
        fs.unlinkSync(staged.tmpAbs);
        return { ok: true, duplicate: true, copiedNew: false, item: dup, manifest, url: mediaUrlFor(rootReal, dup.rel) };
      }
      const autoSel = shouldAutoSelect(t, manifest, dirAbs);
      const committed = await commitTempNonOverwrite(staged.tmpAbs, dirAbs, baseStemForTarget(t), ext, staged.size, staged.sha256, null);
      const relPosix = path.relative(rootReal, committed.abs).split(path.sep).join('/');
      const item = finalizeRecord(rootReal, t, relPosix, committed.abs, { sha256: staged.sha256, sourceName: originalName, sourcePath: '', copiedNew: committed.copiedNew });
      manifest.items.push(item);
      if (autoSel) manifest.selected[targetSelectionKey(t)] = item.id;
      const saved = writeMediaManifest(rootReal, manifest);
      return { ok: true, duplicate: false, copiedNew: committed.copiedNew, item, manifest: saved, url: mediaUrlFor(rootReal, relPosix) };
    } catch (err) {
      try { if (fs.existsSync(staged.tmpAbs)) fs.unlinkSync(staged.tmpAbs); } catch { /* ignore */ }
      throw err;
    }
  });
}

export async function importMediaPaths(rootReal, rawItems, defaultTarget) {
  const list = Array.isArray(rawItems) ? rawItems.slice(0, 100) : [];
  const results = [];
  for (const raw of list) {
    const sourceInput = String(raw && (raw.sourcePath || raw.path) || '').trim().replace(/^["']+|["']+$/g, '');
    try {
      if (!sourceInput || sourceInput.includes('\0')) throw httpError('缺少有效的本地文件路径', 400);
      let srcReal;
      try { srcReal = fs.realpathSync(path.resolve(sourceInput)); } catch { throw httpError('找不到源文件：' + sourceInput, 404); }
      if (!fs.statSync(srcReal).isFile()) throw httpError('不是文件：' + sourceInput, 400);
      const t = normalizeMediaTarget((raw && (raw.targetType || raw.targetKey || raw.slot)) ? raw : (raw && raw.target) || defaultTarget);
      const ext = path.extname(srcReal).toLowerCase();
      if (!isExtAllowedForTarget(srcReal, t)) throw httpError('文件类型不适合所选目标位置：' + path.basename(srcReal), 400);
      const st = fs.statSync(srcReal);
      if (!st.size) throw httpError('源文件为空（0 字节），可能仍在下载：' + path.basename(srcReal), 400);
      const dirAbs = assertSubdirSafe(rootReal, t.subdir, true);
      const itemRes = await withMediaLock(rootReal, async () => {
        // Stage inside target dir so hard-link commit is atomic and same-volume.
        const staged = await stageStreamToTemp(fs.createReadStream(srcReal), dirAbs, MAX_MEDIA_UPLOAD_BYTES, 'vw-copy');
        try {
          const manifest = readMediaManifest(rootReal);
          const dup = manifest.items.find((it) => it.sha256 && it.sha256 === staged.sha256 && it.size === staged.size &&
            it.targetType === t.targetType && it.targetKey === t.targetKey && it.slot === t.slot);
          if (dup && fs.existsSync(path.join(rootReal, dup.rel))) {
            fs.unlinkSync(staged.tmpAbs);
            return { item: dup, duplicate: true, copiedNew: false, manifest };
          }
          const autoSel = shouldAutoSelect(t, manifest, dirAbs);
          const committed = await commitTempNonOverwrite(staged.tmpAbs, dirAbs, baseStemForTarget(t), ext, staged.size, staged.sha256, srcReal);
          const relPosix = path.relative(rootReal, committed.abs).split(path.sep).join('/');
          const item = finalizeRecord(rootReal, t, relPosix, committed.abs, { sha256: staged.sha256, sourceName: path.basename(srcReal), sourcePath: srcReal, copiedNew: committed.copiedNew });
          manifest.items.push(item);
          if (autoSel) manifest.selected[targetSelectionKey(t)] = item.id;
          const saved = writeMediaManifest(rootReal, manifest);
          return { item, duplicate: false, copiedNew: committed.copiedNew, manifest: saved };
        } catch (err) {
          try { if (fs.existsSync(staged.tmpAbs)) fs.unlinkSync(staged.tmpAbs); } catch { /* ignore */ }
          throw err;
        }
      });
      results.push(Object.assign({ ok: true, sourcePath: srcReal, url: mediaUrlFor(rootReal, itemRes.item.rel) }, itemRes));
    } catch (err) {
      results.push({ ok: false, sourcePath: sourceInput, error: err instanceof Error ? err.message : String(err), status: (err && err.status) || 400 });
    }
  }
  const manifest = readMediaManifest(rootReal);
  return {
    ok: true,
    imported: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
    manifest
  };
}

export function updateMediaBindings(rootReal, body) {
  return withMediaLock(rootReal, async () => {
    const action = String(body && body.action || '');
    const manifest = readMediaManifest(rootReal);
    let extra = {};
    if (action === 'select') {
      const t = normalizeMediaTarget(body);
      const key = targetSelectionKey(t);
      const candidates = manifestItemsForTarget(manifest, t);
      if (body.itemId) {
        const hit = candidates.find((it) => it.id === String(body.itemId));
        if (!hit) throw httpError('要选用的素材不属于该位置或已被移除', 404);
        manifest.selected[key] = hit.id;
      } else {
        delete manifest.selected[key];
      }
    } else if (action === 'unbind') {
      const id = String(body.itemId || '');
      const idx = manifest.items.findIndex((it) => it.id === id);
      if (idx < 0) throw httpError('绑定记录不存在或已撤销', 404);
      const rec = manifest.items[idx];
      const stillUsed = manifest.items.some((it, i) => i !== idx && normKey(it.rel) === normKey(rec.rel));
      extra.movedToInbox = false;
      extra.inboxRel = '';
      if (!stillUsed) {
        let found = null;
        try { found = safeExistingRelAbs(rootReal, rec.rel); } catch (err) { if (err && err.status !== 404) throw err; }
        if (found) {
          const inboxPrefix = INBOX_DIR_NAME + '/';
          if (normKey(found.rel).startsWith(normKey(inboxPrefix))) {
            extra.movedToInbox = true;
            extra.inboxRel = found.rel;
          } else {
            const inboxDirAbs = ensureInboxDir(rootReal);
            const st = fs.statSync(found.abs);
            const ext = path.extname(found.abs);
            const stem = path.basename(found.abs, ext);
            const sha = rec.sha256 || (await hashFile(found.abs));
            const movedRes = await moveFileNonOverwrite(found.abs, inboxDirAbs, stem, ext, st.size, sha);
            extra.movedToInbox = true;
            extra.inboxRel = path.relative(rootReal, movedRes.abs).split(path.sep).join('/');
          }
        }
      }
      manifest.items.splice(idx, 1);
      Object.keys(manifest.selected).forEach((k) => {
        if (manifest.selected[k] === id) delete manifest.selected[k];
      });
      extra.deletedCopy = false;
      extra.inboxFiles = listInboxFiles(rootReal);
    } else if (action === 'undoImport') {
      const id = String(body.itemId || '');
      const idx = manifest.items.findIndex((it) => it.id === id);
      if (idx < 0) throw httpError('绑定记录不存在或已撤销', 404);
      const rec = manifest.items[idx];
      manifest.items.splice(idx, 1);
      Object.keys(manifest.selected).forEach((k) => {
        if (manifest.selected[k] === id) delete manifest.selected[k];
      });
      let deletedCopy = false;
      if (action === 'undoImport') {
        const stillUsed = manifest.items.some((it) => normKey(it.rel) === normKey(rec.rel));
        if (!stillUsed && rec.fromInbox === true) {
          // Files moved out of 素材收件箱 return to 素材收件箱 on undo (never deleted).
          try {
            const abs = path.resolve(rootReal, rec.rel);
            if (fs.existsSync(abs) && rec.sha256 && (await hashFile(abs)) === rec.sha256) {
              const inboxDirAbs = ensureInboxDir(rootReal);
              const st = fs.statSync(abs);
              const ext = path.extname(abs);
              const stem = path.basename(abs, ext);
              const back = await moveFileNonOverwrite(abs, inboxDirAbs, stem, ext, st.size, rec.sha256);
              extra.movedBackToInbox = !!back.moved;
            }
          } catch { /* best-effort return to inbox; binding already removed */ }
        } else if (!stillUsed && rec.copiedNew === true) {
          try {
            const abs = path.resolve(rootReal, rec.rel);
            if (fs.existsSync(abs) && rec.sha256 && (await hashFile(abs)) === rec.sha256) {
              fs.unlinkSync(abs);
              deletedCopy = true;
            }
          } catch { /* never fail undo on cleanup failure; binding is removed */ }
        }
      }
      extra.deletedCopy = deletedCopy;
    } else if (action === 'bind') {
      const t = normalizeMediaTarget(body);
      const found = safeExistingRelAbs(rootReal, body.rel);
      if (!isExtAllowedForTarget(found.rel, t)) throw httpError('该文件的类型不适合所选目标槽位', 400);
      const existing = manifest.items.find((it) => normKey(it.rel) === normKey(found.rel) &&
        it.targetType === t.targetType && it.targetKey === t.targetKey && it.slot === t.slot);
      if (existing) {
        if (body.select !== false) manifest.selected[targetSelectionKey(t)] = existing.id;
        extra.item = existing;
        extra.duplicate = true;
      } else {
        const sha256 = await hashFile(found.abs);
        const item = finalizeRecord(rootReal, t, found.rel, found.abs, { sha256, sourceName: path.basename(found.rel) });
        item.boundFromDisk = true;
        manifest.items.push(item);
        if (body.select !== false) manifest.selected[targetSelectionKey(t)] = item.id;
        extra.item = item;
      }
    } else if (action === 'move') {
      const id = String(body.itemId || '');
      const rec = manifest.items.find((it) => it.id === id);
      if (!rec) throw httpError('绑定记录不存在或已移除', 404);
      const t = normalizeMediaTarget(body);
      if (!isExtAllowedForTarget(rec.rel, t)) throw httpError('文件类型不适合目标槽位', 400);
      Object.keys(manifest.selected).forEach((k) => {
        if (manifest.selected[k] === id && k !== targetSelectionKey(t)) delete manifest.selected[k];
      });
      rec.targetType = t.targetType;
      rec.targetKey = t.targetKey;
      rec.slot = t.slot;
      if (body.select !== false) manifest.selected[targetSelectionKey(t)] = id;
      extra.item = rec;
    } else {
      throw httpError('不支持的媒体绑定操作：' + action, 400);
    }
    const saved = writeMediaManifest(rootReal, manifest);
    return { ok: true, manifest: saved, action, ...extra };
  });
}

// ---------------- Disk-backed 素材收件箱 (staging folder -> move to module folder) ----------------

const mp4ProbeCache = new Map();

/** Ensure <project>/素材收件箱 exists and does not escape via symlinks. Returns its abs path. */
export function ensureInboxDir(rootReal) {
  return assertSubdirSafe(rootReal, INBOX_DIR_NAME, true);
}

/** List media files directly inside <project>/素材收件箱 (read-only, safe against symlink escape). */
export function listInboxFiles(rootReal) {
  try {
    const dirAbs = path.join(rootReal, INBOX_DIR_NAME);
    if (!fs.existsSync(dirAbs)) return [];
    const realDir = fs.realpathSync(dirAbs);
    if (normKey(path.dirname(realDir)) !== normKey(rootReal)) return [];
    const out = [];
    for (const e of fs.readdirSync(realDir, { withFileTypes: true })) {
      if (!e.isFile() || e.isSymbolicLink() || e.name.startsWith('.')) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (!ALL_MEDIA_EXTS.has(ext)) continue;
      const full = path.join(realDir, e.name);
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      const relPosix = INBOX_DIR_NAME + '/' + e.name;
      const item = {
        name: e.name, rel: relPosix, url: mediaUrlFor(rootReal, relPosix),
        size: st.size, mtimeMs: Math.round(st.mtimeMs), ext, kind: kindForMediaExt(ext)
      };
      if (ext === '.mp4') {
        const ck = full + ':' + st.size + ':' + Math.round(st.mtimeMs);
        let vi = mp4ProbeCache.get(ck);
        if (vi === undefined) {
          vi = readMp4Info(full) || null;
          if (mp4ProbeCache.size > 500) mp4ProbeCache.clear();
          mp4ProbeCache.set(ck, vi);
        }
        if (vi) {
          if (typeof vi.duration === 'number') item.duration = vi.duration;
          if (vi.width) item.width = vi.width;
          if (vi.height) item.height = vi.height;
        }
      }
      out.push(item);
    }
    out.sort((a, b) => (a.mtimeMs - b.mtimeMs) || a.name.localeCompare(b.name, 'zh-CN'));
    return out;
  } catch {
    return [];
  }
}

/** Stream an unassigned upload into <project>/素材收件箱 (deduplicated by sha256 within inbox, never overwrites). */
export async function stageAndCommitInboxUpload(opts) {
  const rootReal = opts.rootReal;
  const rawName = path.basename(String(opts.fileName || '素材')).replace(/^\.+/, '') || '素材';
  const ext = path.extname(rawName).toLowerCase();
  if (!ALL_MEDIA_EXTS.has(ext)) {
    throw httpError('收件箱仅支持图片（jpg/png/webp/gif）、视频（mp4/mov/mkv/webm等）或音频（wav/mp3/m4a等）文件：' + rawName, 400);
  }
  const baseStem = safeFilePart(rawName.slice(0, rawName.length - ext.length) || '素材', 80);
  ensureInboxDir(rootReal);
  const dirAbs = assertSubdirSafe(rootReal, INBOX_DIR_NAME, true);
  const staged = await stageStreamToTemp(opts.stream, dirAbs, opts.maxBytes || MAX_MEDIA_UPLOAD_BYTES, 'vw-inbox');
  return withMediaLock(rootReal, async () => {
    try {
      readMediaManifest(rootReal);
      // Deduplicate identical bytes already staged in inbox (hash only same-size files).
      for (const ef of listInboxFiles(rootReal)) {
        if (ef.size !== staged.size) continue;
        const efAbs = path.join(dirAbs, ef.name);
        if ((await hashFile(efAbs)) === staged.sha256) {
          try { fs.unlinkSync(staged.tmpAbs); } catch { /* ignore */ }
          return {
            ok: true, duplicate: true, name: ef.name, rel: ef.rel, size: ef.size, sha256: staged.sha256,
            url: ef.url, inboxFiles: listInboxFiles(rootReal), manifest: readMediaManifest(rootReal)
          };
        }
      }
      const committed = await commitTempNonOverwrite(staged.tmpAbs, dirAbs, baseStem, ext, staged.size, staged.sha256, null);
      const relPosix = path.relative(rootReal, committed.abs).split(path.sep).join('/');
      return {
        ok: true, duplicate: false, name: path.basename(committed.abs), rel: relPosix,
        size: staged.size, sha256: staged.sha256, url: mediaUrlFor(rootReal, relPosix),
        inboxFiles: listInboxFiles(rootReal), manifest: readMediaManifest(rootReal)
      };
    } catch (err) {
      try { if (fs.existsSync(staged.tmpAbs)) fs.unlinkSync(staged.tmpAbs); } catch { /* ignore */ }
      throw err;
    }
  });
}

/** Atomically move srcAbs into destDirAbs under a free name; if identical bytes already exist there, drop only srcAbs. */
async function moveFileNonOverwrite(srcAbs, destDirAbs, baseStem, ext, size, sha256) {
  for (let i = 1; i <= 9999; i++) {
    const name = i === 1 ? (baseStem + ext) : (baseStem + '-v' + i + ext);
    const destAbs = path.resolve(destDirAbs, name);
    if (fs.existsSync(destAbs)) {
      try {
        const st = fs.statSync(destAbs);
        if (st.size === size && (await hashFile(destAbs)) === sha256) {
          try { fs.unlinkSync(srcAbs); } catch { /* ignore */ }
          return { abs: destAbs, moved: false, reusedExisting: true };
        }
      } catch { /* unreadable candidate -> next name */ }
      continue;
    }
    try {
      fs.renameSync(srcAbs, destAbs);
      return { abs: destAbs, moved: true, reusedExisting: false };
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      if (err && (err.code === 'EXDEV' || err.code === 'EPERM' || err.code === 'EACCES')) {
        try {
          fs.copyFileSync(srcAbs, destAbs, fs.constants.COPYFILE_EXCL);
          fs.unlinkSync(srcAbs);
          return { abs: destAbs, moved: true, reusedExisting: false };
        } catch (err2) {
          if (err2 && err2.code === 'EEXIST') continue;
          throw err2;
        }
      }
      throw err;
    }
  }
  throw httpError('目标目录同名素材版本过多，未能生成新文件名', 409);
}

/** Resolve a direct child file of 素材收件箱 safely (realpath-verified, non-symlink, inside inbox dir). */
function resolveInboxChildFile(rootReal, rawName) {
  const n = safeInboxFileName(rawName);
  if (!n) throw httpError('收件箱文件名不合法', 400);
  const ext = path.extname(n).toLowerCase();
  if (!ALL_MEDIA_EXTS.has(ext)) throw httpError('不支持的收件箱文件类型：' + n, 400);
  let inboxDirReal;
  try { inboxDirReal = fs.realpathSync(path.join(rootReal, INBOX_DIR_NAME)); } catch { throw httpError('项目还没有「素材收件箱」文件夹或其中没有该素材', 404); }
  if (normKey(path.dirname(inboxDirReal)) !== normKey(rootReal)) throw httpError('素材收件箱目录不安全', 403);
  const found = safeExistingRelAbs(rootReal, INBOX_DIR_NAME + '/' + n);
  if (normKey(path.dirname(found.abs)) !== normKey(inboxDirReal) || normKey(path.basename(found.abs)) !== normKey(n)) {
    throw httpError('只能操作「素材收件箱」文件夹内的直属素材文件', 403);
  }
  return { name: n, abs: found.abs, rel: found.rel };
}

export function handleInboxAction(rootReal, body) {
  const action = String(body && body.action || 'list');
  if (action === 'list') {
    // Read-only: never create directories during a list/scan.
    return Promise.resolve({ ok: true, action, manifest: readMediaManifest(rootReal), inboxFiles: listInboxFiles(rootReal) });
  }
  return withMediaLock(rootReal, async () => {
    const manifest = readMediaManifest(rootReal);
    if (action === 'targets') {
      const tmap = body.targets && typeof body.targets === 'object' && !Array.isArray(body.targets) ? body.targets : {};
      Object.keys(tmap).slice(0, 500).forEach((k) => {
        const name = safeInboxFileName(k);
        if (!name) return;
        const v = tmap[k];
        if (!v || typeof v !== 'object' || !v.targetType) delete manifest.inboxTargets[name];
        else { try { manifest.inboxTargets[name] = cleanTargetRef(v); } catch { /* ignore bad target */ } }
      });
      const saved = writeMediaManifest(rootReal, manifest);
      return { ok: true, action, manifest: saved, inboxFiles: listInboxFiles(rootReal) };
    }
    if (action === 'remove') {
      const rawNames = Array.isArray(body.names) ? body.names.slice(0, 200) : (body.name ? [body.name] : []);
      if (!rawNames.length) throw httpError('缺少要移除的收件箱文件名', 400);
      let removed = 0;
      for (const rn of rawNames) {
        const info = resolveInboxChildFile(rootReal, rn);
        fs.unlinkSync(info.abs); // deletes ONLY the staged copy inside 素材收件箱 (external original untouched)
        removed++;
        delete manifest.inboxTargets[info.name];
        const doomed = manifest.items.filter((it) => normKey(it.rel) === normKey(info.rel)).map((it) => it.id);
        if (doomed.length) {
          const doomedSet = new Set(doomed);
          manifest.items = manifest.items.filter((it) => !doomedSet.has(it.id));
          Object.keys(manifest.selected).forEach((k) => { if (doomedSet.has(manifest.selected[k])) delete manifest.selected[k]; });
        }
      }
      const saved = writeMediaManifest(rootReal, manifest);
      return { ok: true, action, removed, manifest: saved, inboxFiles: listInboxFiles(rootReal) };
    }
    if (action === 'assign') {
      const rawItems = Array.isArray(body.items) ? body.items.slice(0, 100) : (body.name ? [body] : []);
      if (!rawItems.length) throw httpError('没有指定要归档的收件箱素材', 400);
      const results = [];
      for (const raw of rawItems) {
        const rawName = String(raw && (raw.name || (raw.rel ? path.basename(String(raw.rel)) : '')) || '');
        try {
          const info = resolveInboxChildFile(rootReal, rawName);
          const t = normalizeMediaTarget(raw && (raw.target || raw));
          if (!isExtAllowedForTarget(info.name, t)) throw httpError('文件类型不适合目标位置：' + info.name, 400);
          const st = fs.statSync(info.abs);
          if (!st.size) throw httpError('文件为空（0 字节）：' + info.name, 400);
          const sha256 = await hashFile(info.abs);
          const key = targetSelectionKey(t);
          const dup = manifest.items.find((it) => it.sha256 && it.sha256 === sha256 && it.size === st.size &&
            it.targetType === t.targetType && it.targetKey === t.targetKey && it.slot === t.slot);
          let item, duplicate = false;
          if (dup && fs.existsSync(path.join(rootReal, dup.rel))) {
            try { fs.unlinkSync(info.abs); } catch { /* ignore */ }
            item = dup; duplicate = true;
          } else {
            const destDirAbs = assertSubdirSafe(rootReal, t.subdir, true);
            // Compute auto-select BEFORE moving so diskHasShotVideo doesn't see the just-moved video.
            const autoSel = raw.select === true || shouldAutoSelect(t, manifest, destDirAbs);
            const ext = path.extname(info.name).toLowerCase();
            const moved = await moveFileNonOverwrite(info.abs, destDirAbs, baseStemForTarget(t), ext, st.size, sha256);
            const relPosix = path.relative(rootReal, moved.abs).split(path.sep).join('/');
            const existingSameRel = manifest.items.find((it) => normKey(it.rel) === normKey(relPosix) &&
              it.targetType === t.targetType && it.targetKey === t.targetKey && it.slot === t.slot);
            if (existingSameRel) {
              item = existingSameRel;
            } else {
              item = finalizeRecord(rootReal, t, relPosix, moved.abs, { sha256, sourceName: info.name, sourcePath: '', copiedNew: false });
              item.fromInbox = true;
              manifest.items.push(item);
            }
            if (autoSel) manifest.selected[key] = item.id;
          }
          delete manifest.inboxTargets[info.name];
          results.push({ ok: true, name: info.name, item, duplicate, url: mediaUrlFor(rootReal, item.rel) });
        } catch (err) {
          results.push({ ok: false, name: rawName, error: (err && err.message) || String(err), status: (err && err.status) || 400 });
        }
      }
      const saved = writeMediaManifest(rootReal, manifest);
      return {
        ok: true, action, results,
        imported: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
        manifest: saved, inboxFiles: listInboxFiles(rootReal)
      };
    }
    throw httpError('不支持的收件箱操作：' + action, 400);
  });
}
