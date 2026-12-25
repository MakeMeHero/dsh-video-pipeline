#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { createHandler } from '../lib/host.js';
import { readMediaManifest, stageAndCommitUpload, stageAndCommitInboxUpload, MEDIA_MANIFEST_NAME } from '../lib/media-import.js';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const roots = [];
const results = [];
let server = null;
let base = '';
let browser = null;
let statePostCount = 0;

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

async function run(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
    console.log('  PASS  ' + name);
  } catch (err) {
    results.push({ name, pass: false, error: String(err && err.stack || err) });
    console.error('  FAIL  ' + name + '\n' + (err && err.stack || err));
  }
}

async function withProfile(fn) {
  const profile = tempDir('dsh-state-recovery-profile-');
  const prev = process.env.DSH_PROFILE_DIR;
  process.env.DSH_PROFILE_DIR = profile;
  try { return await fn(profile); } finally {
    if (prev === undefined) delete process.env.DSH_PROFILE_DIR;
    else process.env.DSH_PROFILE_DIR = prev;
  }
}

async function api(method, pathname, body) {
  const res = await fetch(base + pathname, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

async function saveState(marker) {
  const r = await api('POST', '/video-workbench/api/state', { version: 1, projectId: '', projects: {}, flow7ByProject: {}, marker });
  assert.equal(r.status, 200, JSON.stringify(r));
}

try {
  const handler = createHandler({
    getLlm: () => null,
    getModelController: () => null,
    getModelSelection: () => null,
    flow7RootResolver: (root) => root
  });
  server = http.createServer((req, res) => {
    if (req.method === 'POST' && new URL(req.url, 'http://127.0.0.1').pathname === '/video-workbench/api/state') statePostCount++;
    return handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;

  await run('state corruption recovers the last valid backup and preserves the corrupt file', () => withProfile(async (profile) => {
    await saveState('first-valid');
    await saveState('second-valid');
    const dir = path.join(profile, 'video-workbench');
    const file = path.join(dir, 'state.json');
    const corruptText = '{"broken-state":';
    fs.writeFileSync(file, corruptText, 'utf8');

    const got = await api('GET', '/video-workbench/api/state');
    assert.equal(got.status, 200, JSON.stringify(got));
    assert.equal(got.json.recovered, true);
    assert.equal(got.json.state.marker, 'first-valid');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).marker, 'first-valid');
    const preserved = fs.readdirSync(dir).filter((name) => name.startsWith('state.json.corrupt-'));
    assert.equal(preserved.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, preserved[0]), 'utf8'), corruptText);
  }));

  await run('state corruption without backup is reported and cannot be overwritten by autosave', () => withProfile(async (profile) => {
    const dir = path.join(profile, 'video-workbench');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'state.json');
    const corruptText = '{"unsaved-project":"do-not-lose"';
    fs.writeFileSync(file, corruptText, 'utf8');

    const got = await api('GET', '/video-workbench/api/state');
    assert.equal(got.status, 500);
    assert.equal(got.json.ok, false);
    assert.equal(got.json.code, 'STATE_CORRUPT');
    assert.match(got.json.error, /备份/);
    assert.equal(fs.readFileSync(file, 'utf8'), corruptText);

    const posted = await api('POST', '/video-workbench/api/state', { version: 1, projectId: '', projects: {}, flow7ByProject: {} });
    assert.equal(posted.status, 500);
    assert.equal(posted.json.code, 'STATE_CORRUPT');
    assert.equal(fs.readFileSync(file, 'utf8'), corruptText);
  }));

  await run('explicit reset clears corrupt state and stale backup while preserving the corrupt original', () => withProfile(async (profile) => {
    await saveState('old-backup');
    await saveState('old-current');
    const dir = path.join(profile, 'video-workbench');
    const file = path.join(dir, 'state.json');
    const corruptText = '{"corrupt-before-reset":';
    fs.writeFileSync(file, corruptText, 'utf8');

    const reset = await api('POST', '/video-workbench/api/reset', {});
    assert.equal(reset.status, 200, JSON.stringify(reset));
    assert.equal(fs.existsSync(file + '.bak'), false);
    const got = await api('GET', '/video-workbench/api/state');
    assert.equal(got.status, 200);
    assert.equal(got.json.state, null);
    const preserved = fs.readdirSync(dir).filter((name) => name.startsWith('state.json.corrupt-'));
    assert.equal(preserved.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, preserved[0]), 'utf8'), corruptText);
  }));

  await run('media manifest corruption recovers backup and never overwrites it during recovery', () => {
    const root = tempDir('dsh-media-manifest-project-');
    const options = (text) => ({
      rootReal: root,
      fileName: 'character.png',
      stream: Readable.from([Buffer.from(text)]),
      target: { targetType: 'char', targetKey: 'A', slot: 'main' }
    });
    return (async () => {
      await stageAndCommitUpload(options('first-image-bytes'));
      await stageAndCommitUpload(options('second-image-bytes'));
      const file = path.join(root, MEDIA_MANIFEST_NAME);
      assert.equal(readMediaManifest(root).items.length, 2);
      const corruptText = '{"items":[';
      fs.writeFileSync(file, corruptText, 'utf8');

      const recovered = readMediaManifest(root);
      assert.equal(recovered.items.length, 1);
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).items.length, 1);
      assert.equal(JSON.parse(fs.readFileSync(file + '.bak', 'utf8')).items.length, 1);
      const preserved = fs.readdirSync(root).filter((name) => name.startsWith(MEDIA_MANIFEST_NAME + '.corrupt-'));
      assert.equal(preserved.length, 1);
      assert.equal(fs.readFileSync(path.join(root, preserved[0]), 'utf8'), corruptText);
    })();
  });

  await run('media manifest without backup rejects upload and stays byte-identical', () => {
    const root = tempDir('dsh-media-corrupt-project-');
    const file = path.join(root, MEDIA_MANIFEST_NAME);
    const corruptText = '{"items":[{"id":"unrecoverable"';
    fs.writeFileSync(file, corruptText, 'utf8');

    assert.throws(() => readMediaManifest(root), (err) => err && err.status === 500 && err.code === 'MEDIA_MANIFEST_CORRUPT');
    return assert.rejects(stageAndCommitUpload({
      rootReal: root,
      fileName: 'new.png',
      stream: Readable.from([Buffer.from('new-image')]),
      target: { targetType: 'char', targetKey: 'B', slot: 'main' }
    }), (err) => err && err.code === 'MEDIA_MANIFEST_CORRUPT')
      .then(() => assert.equal(fs.readFileSync(file, 'utf8'), corruptText));
  });

  await run('read-only disk scan survives a corrupt manifest and inbox upload preflights it', async () => {
    const root = tempDir('dsh-flow7-corrupt-manifest-');
    fs.mkdirSync(path.join(root, '01.剧本'), { recursive: true });
    fs.writeFileSync(path.join(root, '01.剧本', '剧本.md'), '清单损坏时仍应可读的剧本内容');
    const file = path.join(root, MEDIA_MANIFEST_NAME);
    const corruptText = '{"items":[{"id":"broken"';
    fs.writeFileSync(file, corruptText, 'utf8');

    const disk = await api('GET', '/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent(root));
    assert.equal(disk.status, 200, JSON.stringify(disk));
    assert.ok(String(disk.json.text.scriptText || '').includes('清单损坏时仍应可读'));
    assert.equal(fs.readFileSync(file, 'utf8'), corruptText);

    await assert.rejects(stageAndCommitInboxUpload({
      rootReal: root,
      fileName: 'inbox-image.png',
      stream: Readable.from([Buffer.from('inbox-image-bytes')])
    }), (err) => err && err.code === 'MEDIA_MANIFEST_CORRUPT');
    assert.equal(fs.readdirSync(path.join(root, '素材收件箱')).length, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), corruptText);
  });

  const require = createRequire(import.meta.url);
  const pwCandidates = [
    process.env.PLAYWRIGHT_PACKAGE_DIR,
    'C:/Users/xingchen.li/Documents/Codex/2026-12-17/html/work/node_modules/playwright-core',
    'playwright-core',
    'playwright'
  ].filter(Boolean);
  let chromium = null;
  for (const candidate of pwCandidates) {
    try { chromium = require(candidate).chromium; break; } catch { /* try next */ }
  }
  assert.ok(chromium, 'Playwright not found');
  const defaultChrome = 'C:/Users/xingchen.li/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(defaultChrome) ? defaultChrome : undefined) });
  const harnessHtml = fs.readFileSync(path.join(workspace, 'plugin/test/harness.html'), 'utf8');
  const clientJs = fs.readFileSync(path.join(workspace, 'plugin/lib/client.js'), 'utf8');

  async function openUiWithProfile(profile) {
    process.env.DSH_PROFILE_DIR = profile;
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: harnessHtml });
      if (url.pathname === '/client.js') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: clientJs });
      return route.continue();
    });
    await page.goto(base + '/', { waitUntil: 'load' });
    return { context, page };
  }

  await run('browser pauses autosave and displays an error when corrupt state has no backup', async () => {
    await withProfile(async (profile) => {
      const dir = path.join(profile, 'video-workbench');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'state.json');
      const corruptText = '{"browser-state":';
      fs.writeFileSync(file, corruptText, 'utf8');
      const { context, page } = await openUiWithProfile(profile);
      let beforePosts = 0;
      try {
        const SR = "document.querySelector('[data-dsh-video-workbench]').shadowRoot";
        await page.waitForFunction(`document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-state-write-blocked') === '1'`);
        beforePosts = statePostCount;
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: 'studio' } })));
        await page.waitForTimeout(1500);
        assert.equal(statePostCount, beforePosts);
        const message = await page.evaluate(`${SR}.querySelector('.f7-errorbar')?.textContent || ''`);
        assert.match(message, /已暂停自动保存/);
        assert.ok(message.includes(file), 'error banner should include the server-provided file path: ' + message);
        assert.equal(fs.readFileSync(file, 'utf8'), corruptText);
        await page.evaluate(() => window.__vsUnmount());
        await page.waitForTimeout(250);
      } finally {
        await context.close();
      }
      assert.equal(statePostCount, beforePosts);
      assert.equal(fs.readFileSync(file, 'utf8'), corruptText);
    });
  });

  await run('browser offers explicit reset for unrecoverable state and reloads cleanly', async () => {
    await withProfile(async (profile) => {
      const dir = path.join(profile, 'video-workbench');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'state.json');
      fs.writeFileSync(file, '{broken-reset-ui', 'utf8');
      const { context, page } = await openUiWithProfile(profile);
      try {
        await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('[data-state-reset]'));
        page.once('dialog', (d) => d.accept());
        await page.locator('[data-state-reset]').click();
        await page.waitForFunction(() => {
          const root = document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root');
          return root && root.getAttribute('data-state-write-blocked') === '0' && !root.querySelector('[data-state-reset]') && root.querySelector('[data-f7-noprj]');
        }, null, { timeout: 15000 });
        assert.equal(fs.readdirSync(dir).some((n) => n.startsWith('state.json.corrupt-')), true);
      } finally {
        await context.close();
      }
    });
  });

  await run('browser announces backup recovery and keeps state writable', async () => {
    await withProfile(async (profile) => {
      await saveState('recover-browser-first');
      await saveState('recover-browser-current');
      const dir = path.join(profile, 'video-workbench');
      fs.writeFileSync(path.join(dir, 'state.json'), '{broken-browser-state', 'utf8');
      const { context, page } = await openUiWithProfile(profile);
      try {
        await page.waitForFunction(() => Array.from(document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelectorAll('.f7-new-ver-note')).some((el) => el.textContent.includes('已从最近的备份恢复')));
        assert.equal(await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-state-write-blocked')), '0');
      } finally {
        await context.close();
      }
    });
  });
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await new Promise((resolve) => server.close(resolve));
  for (const dir of roots) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

const failed = results.filter((r) => !r.pass);
console.log('\n' + (failed.length ? `FAILED ${failed.length}/${results.length}` : `ALL ${results.length} CHECKS PASSED`));
process.exit(failed.length ? 1 : 0);
