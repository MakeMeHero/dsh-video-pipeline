/**
 * Project-local text generation history store.
 *  - Primary storage: <project>/.video-workbench-history.json (+ single .bak), atomic rename,
 *    serialized read-modify-write per project root.
 *  - Fallback storage when the project folder is read-only/unwritable: injected callbacks
 *    persist the bounded history into the plugin's global state.json (host-side historyFallback).
 *  - Never overwrites an unrecoverable corrupt history file: throws HISTORY_CORRUPT (500).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto, { randomUUID } from 'node:crypto';
import { resolveFlow7Root } from './flow7.js';

export const HISTORY_FILE_NAME = '.video-workbench-history.json';
export const HISTORY_CAP_PER_KEY = 8;
export const HISTORY_KEY_CAP = 40;
export const HISTORY_TEXT_LIMIT = 40000;
export const HISTORY_ITEM_TEXT_LIMIT = 20000;
export const HISTORY_FALLBACK_PROJECT_CAP = 40;

const STAGES = new Set(['script', 'char', 'storyboard', 'keyframe', 'shot', 'sound']);

function normKey(p) { return process.platform === 'win32' ? String(p).toLowerCase() : String(p); }
function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function str(v, max) { return String(v == null ? '' : v).slice(0, max); }
function historyKeyOf(stage, itemKey) { return itemKey ? stage + '|' + itemKey : stage; }

function cleanListItems(list, mapFn, maxCount) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, maxCount).filter((it) => isPlainObject(it)).map(mapFn);
}

function cleanSnapshot(stage, snap) {
  if (!isPlainObject(snap)) return undefined;
  if (stage === 'script') return { scriptText: str(snap.scriptText, HISTORY_TEXT_LIMIT) };
  if (stage === 'storyboard') {
    return {
      globalStyle: str(snap.globalStyle, HISTORY_TEXT_LIMIT),
      aspect: str(snap.aspect, 20),
      shots: cleanListItems(snap.shots, (r) => ({
        label: str(r.label, 40), dur: str(r.dur, 20),
        combined: str(r.combined, HISTORY_ITEM_TEXT_LIMIT), sound: str(r.sound, 2000),
        jianyingTransition: str(r.jianyingTransition, 2000)
      }), 300)
    };
  }
  if (stage === 'char') {
    return {
      items: cleanListItems(snap.items, (c) => ({
        key: str(c.key, 80), name: str(c.name, 120), prompt: str(c.prompt, HISTORY_ITEM_TEXT_LIMIT)
      }), 200)
    };
  }
  if (stage === 'keyframe') {
    return {
      items: cleanListItems(snap.items, (it) => ({
        label: str(it.label, 40), prompt: str(it.prompt, HISTORY_ITEM_TEXT_LIMIT), lastPrompt: str(it.lastPrompt, HISTORY_ITEM_TEXT_LIMIT)
      }), 300)
    };
  }
  if (stage === 'shot') {
    return {
      items: cleanListItems(snap.items, (it) => ({
        label: str(it.label, 40), prompt: str(it.prompt, HISTORY_ITEM_TEXT_LIMIT)
      }), 300)
    };
  }
  if (stage === 'sound') {
    return {
      bgm: str(snap.bgm, HISTORY_TEXT_LIMIT),
      cues: cleanListItems(snap.cues, (c) => ({ label: str(c.label, 40), sfx: str(c.sfx, HISTORY_ITEM_TEXT_LIMIT) }), 300)
    };
  }
  return undefined;
}

const FIELD_LIMITS = {
  prompt: HISTORY_ITEM_TEXT_LIMIT,
  lastPrompt: HISTORY_ITEM_TEXT_LIMIT,
  globalStyle: HISTORY_ITEM_TEXT_LIMIT,
  combined: HISTORY_ITEM_TEXT_LIMIT,
  bgm: HISTORY_ITEM_TEXT_LIMIT,
  sfx: HISTORY_ITEM_TEXT_LIMIT,
  sound: 4000,
  jianyingTransition: 4000,
  dur: 20
};

// Structured per-item field snapshot: only the fields belonging to the item's
// current kind are written/applied, so e.g. a keyframe-last snapshot never
// touches kf.prompt and missing legacy fields never clear existing text.
function cleanFields(raw) {
  if (!isPlainObject(raw)) return undefined;
  const out = {};
  for (const k of Object.keys(FIELD_LIMITS)) {
    if (raw[k] !== undefined && raw[k] !== null) out[k] = str(raw[k], FIELD_LIMITS[k]);
  }
  return Object.keys(out).length ? out : undefined;
}

function cleanRecord(raw) {
  if (!isPlainObject(raw)) return null;
  const stage = str(raw.stage, 30);
  if (!STAGES.has(stage)) return null;
  const itemKey = str(raw.itemKey, 120);
  const text = str(raw.text, HISTORY_TEXT_LIMIT);
  const itemText = str(raw.itemText, HISTORY_ITEM_TEXT_LIMIT);
  const itemLast = str(raw.itemLast, HISTORY_ITEM_TEXT_LIMIT);
  const at = Number.isFinite(Number(raw.at)) && Number(raw.at) > 0 ? Number(raw.at) : 0;
  let id = str(raw.id, 80).trim();
  if (!id) {
    id = 'hl-' + crypto.createHash('sha1').update([stage, itemKey, at, text, itemText, itemLast].join('')).digest('hex').slice(0, 16);
  }
  const rec = {
    id,
    stage,
    itemKey,
    label: str(raw.label || stage, 120),
    at,
    source: raw.source === 'manual' || raw.source === 'restore' ? 'restore' : (raw.source === 'revision' ? 'revision' : 'generate'),
    text,
    itemText,
    itemLast
  };
  const fields = cleanFields(raw.fields);
  if (fields) rec.fields = fields;
  const snap = cleanSnapshot(stage, raw.snapshot);
  if (snap) rec.snapshot = snap;
  else rec.snapshot = null;
  return rec;
}

function sortAndCapList(list) {
  const sorted = list.slice().sort((a, b) => (b.at || 0) - (a.at || 0));
  const seen = new Set();
  const out = [];
  for (const rec of sorted) {
    if (seen.has(rec.id)) continue;
    seen.add(rec.id);
    out.push(rec);
    if (out.length >= HISTORY_CAP_PER_KEY) break;
  }
  return out;
}

export function cleanHistory(raw) {
  if (!isPlainObject(raw)) return {};
  const buckets = new Map();
  for (const mapKey of Object.keys(raw)) {
    if (mapKey === '__proto__' || mapKey === 'constructor' || mapKey === 'prototype') continue;
    const list = raw[mapKey];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const rec = cleanRecord(item);
      if (!rec) continue;
      const key = historyKeyOf(rec.stage, rec.itemKey);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(rec);
    }
  }
  const out = {};
  const keys = Array.from(buckets.keys());
  for (const key of keys) {
    const list = sortAndCapList(buckets.get(key));
    if (list.length) out[key] = list;
    else buckets.delete(key);
  }
  const kept = Object.keys(out);
  if (kept.length > HISTORY_KEY_CAP) {
    kept.sort((a, b) => ((out[b][0] && out[b][0].at) || 0) - ((out[a][0] && out[a][0].at) || 0));
    for (const k of kept.slice(HISTORY_KEY_CAP)) delete out[k];
  }
  return out;
}

export function mergeHistoryMaps(a, b) {
  const ca = cleanHistory(a);
  const cb = cleanHistory(b);
  const merged = Object.assign({}, ca);
  for (const k of Object.keys(cb)) merged[k] = (merged[k] || []).concat(cb[k]);
  return cleanHistory(merged);
}

export function appendHistoryRecord(history, entry) {
  const rec = cleanRecord(entry);
  if (!rec || !rec.at) {
    if (rec) rec.at = Date.now();
    else throw Object.assign(new Error('历史记录格式不正确或 stage 不受支持'), { status: 400 });
  }
  const base = cleanHistory(history);
  const key = historyKeyOf(rec.stage, rec.itemKey);
  const next = Object.assign({}, base);
  next[key] = [rec].concat((base[key] || []).filter((r) => r.id !== rec.id));
  return cleanHistory(next);
}

function historyFileAbs(rootReal) { return path.join(rootReal, HISTORY_FILE_NAME); }

function readJsonObjectSync(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isPlainObject(parsed)) throw new Error('history file is not a JSON object');
  return parsed;
}

function readLocalHistory(rootReal) {
  const file = historyFileAbs(rootReal);
  if (!fs.existsSync(file)) return { exists: false, history: {}, recovered: false };
  try {
    const parsed = readJsonObjectSync(file);
    return { exists: true, history: cleanHistory(parsed.history), recovered: false };
  } catch {
    try {
      const backup = readJsonObjectSync(file + '.bak');
      return { exists: true, history: cleanHistory(backup.history), recovered: true };
    } catch {
      throw Object.assign(new Error('项目历史文件已损坏且没有可用备份，原文件已保留：' + file), { status: 500, code: 'HISTORY_CORRUPT' });
    }
  }
}

function writeLocalHistory(rootReal, history, makeBackup = true) {
  const clean = cleanHistory(history);
  const file = historyFileAbs(rootReal);
  const payload = JSON.stringify({ version: 1, updatedAt: Date.now(), history: clean }, null, 2) + '\n';
  let backupTmp = '';
  if (makeBackup && fs.existsSync(file)) {
    try {
      readJsonObjectSync(file);
      backupTmp = file + '.bak.' + process.pid + '.' + randomUUID().slice(0, 8) + '.tmp';
      fs.copyFileSync(file, backupTmp);
      fs.renameSync(backupTmp, file + '.bak');
    } catch {
      try { if (backupTmp && fs.existsSync(backupTmp)) fs.unlinkSync(backupTmp); } catch { /* ignore */ }
    }
  }
  const tmp = file + '.' + process.pid + '.' + randomUUID().slice(0, 8) + '.tmp';
  try {
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
  return clean;
}

function preserveCorruptCopy(rootReal) {
  const file = historyFileAbs(rootReal);
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.corrupt-' + Date.now() + '-' + randomUUID().slice(0, 8) + '.json');
  } catch { /* best effort; original file is never unlinked */ }
}

// Process-wide per-project serial lock, shared across createHandler instances.
const locks = new Map();
function withHistoryLock(rootReal, fn) {
  const key = normKey(rootReal);
  const prev = locks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tracked = next.catch(() => {});
  locks.set(key, tracked);
  const cleanup = () => { if (locks.get(key) === tracked) locks.delete(key); };
  tracked.then(cleanup, cleanup);
  return next;
}

export function createHistoryStore(opts = {}) {
  const rootResolverFn = opts.resolveRoot || resolveFlow7Root;
  const readFallback = typeof opts.readFallback === 'function' ? opts.readFallback : () => ({});
  const writeFallback = typeof opts.writeFallback === 'function' ? opts.writeFallback : null;
  const clearFallback = typeof opts.clearFallback === 'function' ? opts.clearFallback : () => {};

  function resolveRoot(rootInput, rootResolver) {
    return rootResolverFn(rootInput, rootResolver);
  }

  function tryClearFallback(rootReal) {
    try { clearFallback(rootReal); } catch { /* never fail a completed project write */ }
  }

  function read(rootInput, rootResolver) {
    const rootReal = resolveRoot(rootInput, rootResolver);
    return withHistoryLock(rootReal, () => {
      const local = readLocalHistory(rootReal);
      if (local.recovered) {
        preserveCorruptCopy(rootReal);
        try { writeLocalHistory(rootReal, local.history, false); } catch { /* read-only dir: serve recovered data in memory */ }
      }
      const fb = cleanHistory(readFallback(rootReal) || {});
      if (local.exists) {
        const merged = Object.keys(fb).length ? mergeHistoryMaps(fb, local.history) : local.history;
        if (Object.keys(fb).length) {
          try { writeLocalHistory(rootReal, merged, true); tryClearFallback(rootReal); } catch { /* keep fallback for next read */ }
        }
        return {
          ok: true, exists: true, storage: 'project', history: merged,
          recovered: local.recovered, rootDir: rootReal, file: historyFileAbs(rootReal)
        };
      }
      if (Object.keys(fb).length) {
        return { ok: true, exists: true, storage: 'global-fallback', history: fb, recovered: false, rootDir: rootReal };
      }
      return { ok: true, exists: false, storage: 'none', history: {}, recovered: false, rootDir: rootReal };
    });
  }

  function applyUpdate(rootInput, computeNext, skipIfEmpty, rootResolver) {
    const rootReal = resolveRoot(rootInput, rootResolver);
    return withHistoryLock(rootReal, () => {
      const local = readLocalHistory(rootReal);
      const base = local.exists ? local.history : cleanHistory(readFallback(rootReal) || {});
      const next = cleanHistory(computeNext(base));
      if (skipIfEmpty && Object.keys(next).length === 0 && !local.exists && Object.keys(base).length === 0) {
        return { ok: true, persisted: false, storage: 'none', history: {}, rootDir: rootReal };
      }
      try {
        writeLocalHistory(rootReal, next, !local.recovered);
        tryClearFallback(rootReal);
        return { ok: true, persisted: true, storage: 'project', history: next, rootDir: rootReal, file: historyFileAbs(rootReal) };
      } catch (writeErr) {
        if (writeFallback) {
          try {
            writeFallback(rootReal, next);
            return {
              ok: true, persisted: true, storage: 'global-fallback', history: next, rootDir: rootReal,
              warning: '项目文件夹当前不可写，历史版本已暂存到插件全局状态目录（state.json）'
            };
          } catch { /* fall through to combined error */ }
        }
        throw Object.assign(
          new Error('写入项目历史文件失败：' + ((writeErr && writeErr.message) || String(writeErr))),
          { status: 500, code: 'HISTORY_WRITE_FAILED' }
        );
      }
    });
  }

  function push(rootInput, entry, rootResolver) {
    if (!isPlainObject(entry)) throw Object.assign(new Error('entry 必填且为对象'), { status: 400 });
    return applyUpdate(rootInput, (base) => appendHistoryRecord(base, entry), false, rootResolver);
  }

  function merge(rootInput, incomingHistory, rootResolver) {
    if (!isPlainObject(incomingHistory)) throw Object.assign(new Error('history 必填且为对象'), { status: 400 });
    return applyUpdate(rootInput, (base) => mergeHistoryMaps(base, incomingHistory), true, rootResolver);
  }

  return { read, push, merge };
}
