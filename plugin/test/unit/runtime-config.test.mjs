import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {
  defaultScanRoots,
  builtinOriginalDirs,
  SCAN_DIRS_ENV,
  ORIGINAL_DIRS_ENV
} from '../../lib/runtime-config.js';
import { createHandler } from '../../lib/host.js';

test('default scan roots are empty unless explicitly configured', () => {
  assert.deepEqual(defaultScanRoots({}, ';'), []);
  assert.deepEqual(defaultScanRoots({ [SCAN_DIRS_ENV]: '' }, ';'), []);
});

test('default scan roots split by delimiter, strip quotes, dedupe and ignore missing folders', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-scan-roots-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const second = path.join(dir, 'second');
  fs.mkdirSync(second);
  const missing = path.join(dir, 'missing');
  const aliasOfFirst = dir + path.sep + '.';
  const raw = `"${dir}"${path.delimiter}${second}${path.delimiter}${aliasOfFirst}${path.delimiter}${missing}`;
  assert.deepEqual(defaultScanRoots({ [SCAN_DIRS_ENV]: raw }, path.delimiter), [dir, second]);
});

test('built-in original folders come only from a valid JSON object mapping', () => {
  const folder = path.join(os.tmpdir(), 'optional-demo-folder');
  const raw = JSON.stringify({ xmas: folder, su: folder + '-2', 'bad/key': '/ignored', empty: '' });
  assert.deepEqual(builtinOriginalDirs({ [ORIGINAL_DIRS_ENV]: raw }), { xmas: folder, su: folder + '-2' });
  const noisy = {};
  for (let i = 0; i < 25; i++) noisy['bad/key' + i] = '/ignored';
  noisy.validAfterNoise = folder;
  assert.deepEqual(builtinOriginalDirs({ [ORIGINAL_DIRS_ENV]: JSON.stringify(noisy) }), { validAfterNoise: folder });
  assert.deepEqual(builtinOriginalDirs({ [ORIGINAL_DIRS_ENV]: '{broken' }), {});
  assert.deepEqual(builtinOriginalDirs({ [ORIGINAL_DIRS_ENV]: '["/not-an-object"]' }), {});
  assert.deepEqual(builtinOriginalDirs({}), {});
});

test('HTTP folder scan and optional original endpoints degrade cleanly when unconfigured', async (t) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-config-http-'));
  const scanDir = path.join(profile, 'scan');
  fs.mkdirSync(scanDir);
  const oldProfile = process.env.DSH_PROFILE_DIR;
  const oldScan = process.env[SCAN_DIRS_ENV];
  const oldOriginal = process.env[ORIGINAL_DIRS_ENV];
  t.after(() => {
    if (oldProfile === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = oldProfile;
    if (oldScan === undefined) delete process.env[SCAN_DIRS_ENV]; else process.env[SCAN_DIRS_ENV] = oldScan;
    if (oldOriginal === undefined) delete process.env[ORIGINAL_DIRS_ENV]; else process.env[ORIGINAL_DIRS_ENV] = oldOriginal;
    fs.rmSync(profile, { recursive: true, force: true });
  });
  process.env.DSH_PROFILE_DIR = profile;
  delete process.env[SCAN_DIRS_ENV];
  delete process.env[ORIGINAL_DIRS_ENV];

  const handler = createHandler({ getLlm: () => null, getModelController: () => null, getModelSelection: () => null });
  const server = http.createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;

  const emptyFolders = await (await fetch(base + '/video-workbench/api/folders')).json();
  assert.deepEqual(emptyFolders.scanRoots, []);
  const missingOriginal = await fetch(base + '/video-workbench/original-video/xmas/1');
  assert.equal(missingOriginal.status, 404);

  process.env[SCAN_DIRS_ENV] = scanDir;
  const configuredFolders = await (await fetch(base + '/video-workbench/api/folders')).json();
  assert.deepEqual(configuredFolders.scanRoots, [scanDir]);
});
