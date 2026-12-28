import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHandler } from '../../lib/host.js';
import {
  createHistoryStore, cleanHistory, mergeHistoryMaps, appendHistoryRecord,
  HISTORY_FILE_NAME, HISTORY_CAP_PER_KEY, HISTORY_KEY_CAP
} from '../../lib/history-store.js';

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rec(id, at, extra = {}) {
  return Object.assign({
    id, stage: 'script', itemKey: '', label: '剧本', at, source: 'generate',
    snapshot: { scriptText: 'snap-' + id }, text: 'text-' + id
  }, extra);
}

test('cleanHistory caps per-key count and key count and bounds text length', () => {
  const raw = {};
  for (let k = 0; k < HISTORY_KEY_CAP + 10; k++) {
    raw['shot|' + k] = [];
    for (let i = 0; i < HISTORY_CAP_PER_KEY + 5; i++) {
      raw['shot|' + k].push(rec('r-' + k + '-' + i, 1000 + k * 100 + i, {
        stage: 'shot', itemKey: String(k), itemText: 'x'.repeat(30000)
      }));
    }
  }
  raw.bad = [rec('bad', 1, { stage: 'unknown-stage' })];
  raw.__proto__ = [rec('proto', 9999999999999)];
  const clean = cleanHistory(raw);
  assert.equal(Object.keys(clean).length, HISTORY_KEY_CAP);
  assert.ok(!Object.prototype.hasOwnProperty.call(clean, 'bad'));
  for (const k of Object.keys(clean)) {
    assert.equal(clean[k].length, HISTORY_CAP_PER_KEY);
    assert.ok(clean[k][0].at >= clean[k][clean[k].length - 1].at, 'sorted newest first');
  }
});

test('mergeHistoryMaps and appendHistoryRecord dedupe by id without losing concurrent entries', () => {
  const a = { script: [rec('a', 10)] };
  const b = { script: [rec('b', 20), rec('a', 10)] };
  const merged = mergeHistoryMaps(a, b);
  assert.deepEqual(merged.script.map((r) => r.id), ['b', 'a']);
  const next = appendHistoryRecord(merged, rec('c', 30));
  assert.deepEqual(next.script.map((r) => r.id), ['c', 'b', 'a']);
  const idem = appendHistoryRecord(next, rec('c', 30));
  assert.equal(idem.script.length, 3);
});

test('project store writes atomically with .bak, skips creating empty files, and survives concurrent pushes', async () => {
  const dir = tmpDir('vw-hist-store-');
  const store = createHistoryStore();
  const file = path.join(dir, HISTORY_FILE_NAME);
  const bak = file + '.bak';

  const emptyMerge = await store.merge(dir, {});
  assert.equal(emptyMerge.persisted, false);
  assert.equal(fs.existsSync(file), false, 'empty history must not create files in project folders');

  await Promise.all(Array.from({ length: 20 }, (_, i) =>
    store.push(dir, rec('c' + i, 1000 + i, { stage: 'shot', itemKey: String(i), text: '', snapshot: null, itemText: '镜头 ' + i })
  )));
  const read1 = await store.read(dir);
  assert.equal(read1.storage, 'project');
  assert.equal(Object.keys(read1.history).length, 20, 'all 20 concurrent keys persisted without lost updates');

  await store.push(dir, rec('script-1', 2000, { text: '第一版', snapshot: { scriptText: '第一版' } }));
  const beforeThird = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(beforeThird.history.script.length, 1);
  await store.push(dir, rec('script-2', 2001, { text: '第二版', snapshot: { scriptText: '第二版' } }));
  assert.ok(fs.existsSync(bak), '.bak created on second write');
  const bakJson = JSON.parse(fs.readFileSync(bak, 'utf8'));
  assert.equal(bakJson.history.script[0].id, 'script-1', '.bak keeps previous generation');
});

test('corrupt history recovers from .bak; unrecoverable corrupt file is never overwritten', async () => {
  const dir = tmpDir('vw-hist-corrupt-');
  const store = createHistoryStore();
  const file = path.join(dir, HISTORY_FILE_NAME);

  await store.push(dir, rec('one', 100));
  await store.push(dir, rec('two', 200));
  fs.writeFileSync(file, '{broken json', 'utf8');
  const recRes = await store.read(dir);
  assert.equal(recRes.recovered, true);
  assert.equal(recRes.history.script[0].id, 'one', 'recovered from .bak (before second write)');
  assert.ok(fs.readdirSync(dir).some((n) => n.includes('.corrupt-')), 'corrupt copy preserved');
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(file, 'utf8')));

  fs.writeFileSync(file, '{broken again', 'utf8');
  fs.writeFileSync(file + '.bak', '{also broken', 'utf8');
  await assert.rejects(() => store.push(dir, rec('three', 300)), (err) => err && err.code === 'HISTORY_CORRUPT' && err.status === 500);
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken again', 'unrecoverable corrupt original left untouched');
});

test('read-only project directory falls back to global callbacks and drains back when writable again', async () => {
  const dir = tmpDir('vw-hist-readonly-');
  const fallbackMem = {};
  let blockWrites = true;
  const origWrite = fs.writeFileSync;
  fs.writeFileSync = function (file, ...args) {
    if (blockWrites && String(file).startsWith(dir) && String(file).endsWith('.tmp')) {
      throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    }
    return origWrite.call(fs, file, ...args);
  };
  const store = createHistoryStore({
    readFallback: (root) => fallbackMem[root] || {},
    writeFallback: (root, h) => { fallbackMem[root] = h; },
    clearFallback: (root) => { delete fallbackMem[root]; }
  });
  try {
    const r1 = await store.push(dir, rec('ro1', 100));
    assert.equal(r1.storage, 'global-fallback');
    assert.equal(fs.existsSync(path.join(dir, HISTORY_FILE_NAME)), false);
    const r2 = await store.push(dir, rec('ro2', 200));
    assert.equal(r2.storage, 'global-fallback');
    assert.equal(r2.history.script.length, 2);
    const rd = await store.read(dir);
    assert.equal(rd.storage, 'global-fallback');
    assert.equal(rd.history.script.length, 2);

    blockWrites = false;
    const r3 = await store.push(dir, rec('rw3', 300));
    assert.equal(r3.storage, 'project', 'drained back into project-local file once writable');
    assert.deepEqual(r3.history.script.map((r) => r.id), ['rw3', 'ro2', 'ro1']);
    assert.equal(Object.keys(fallbackMem).length, 0, 'fallback entry cleaned after drain-back');
    assert.ok(fs.existsSync(path.join(dir, HISTORY_FILE_NAME)));
  } finally {
    fs.writeFileSync = origWrite;
  }
});

test('HTTP /api/flow7/history persists in project file, keeps fallback across /api/state merges, and validates input', async () => {
  const profile = tmpDir('vw-hist-http-profile-');
  const project = tmpDir('vw-hist-http-proj-');
  const prevProfile = process.env.DSH_PROFILE_DIR;
  process.env.DSH_PROFILE_DIR = profile;
  const handler = createHandler({
    getLlm: () => null, getModelController: () => null, getModelSelection: () => null,
    flow7RootResolver: (r) => r
  });
  const server = http.createServer((req, res) => handler(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (method, p, body) => {
    const r = await fetch(base + '/video-workbench' + p, {
      method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined
    });
    return { status: r.status, json: await r.json() };
  };
  try {
    const bad = await call('POST', '/api/flow7/history', { rootDir: project, action: 'push', entry: { stage: 'nope' } });
    assert.equal(bad.status, 400);

    const p1 = await call('POST', '/api/flow7/history', { rootDir: project, action: 'push', entry: rec('h1', 100) });
    assert.equal(p1.status, 200);
    assert.equal(p1.json.storage, 'project');
    assert.ok(fs.existsSync(path.join(project, HISTORY_FILE_NAME)));

    // Simulate read-only project folder for a second push -> goes to global state.json historyFallback.
    const origWrite = fs.writeFileSync;
    fs.writeFileSync = function (file, ...args) {
      if (String(file).startsWith(project) && String(file).endsWith('.tmp')) {
        throw Object.assign(new Error('EPERM: read-only'), { code: 'EPERM' });
      }
      return origWrite.call(fs, file, ...args);
    };
    let roRes;
    try {
      roRes = await call('POST', '/api/flow7/history', { rootDir: project, action: 'push', entry: rec('h2', 200) });
    } finally {
      fs.writeFileSync = origWrite;
    }
    assert.equal(roRes.status, 200);
    assert.equal(roRes.json.storage, 'global-fallback');

    // A client /api/state POST must not wipe historyFallback.
    const stPost = await call('POST', '/api/state', { version: 1, skin: 'studio', projects: {}, flow7ByProject: {} });
    assert.equal(stPost.status, 200);
    const stGet = await call('GET', '/api/state');
    const fbKeys = Object.keys(stGet.json.state.historyFallback || {});
    assert.equal(fbKeys.length, 1, 'historyFallback survives /api/state snapshot merge');

    const got = await call('GET', '/api/flow7/history?rootDir=' + encodeURIComponent(project));
    assert.equal(got.status, 200);
    assert.deepEqual(got.json.history.script.map((r) => r.id).sort(), ['h1', 'h2'].sort(), 'GET merges project file + fallback records');

    // Once writable, merge drains everything into project file and clears global fallback.
    const merged = await call('POST', '/api/flow7/history', { rootDir: project, action: 'merge', history: got.json.history });
    assert.equal(merged.json.storage, 'project');
    const stAfter = await call('GET', '/api/state');
    assert.equal(stAfter.json.state.historyFallback, undefined, 'fallback cleared once back in project file');
  } finally {
    await new Promise((r) => server.close(r));
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR;
    else process.env.DSH_PROFILE_DIR = prevProfile;
  }
});
