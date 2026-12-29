#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { launchChromium } from './browser-runtime.mjs';
import { createHandler } from '../lib/host.js';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-state-merge-profile-'));
process.env.DSH_PROFILE_DIR = profile;
const results = [];
const handler = createHandler({ getLlm: () => null, getModelController: () => null, getModelSelection: () => null });
const server = http.createServer((req, res) => handler(req, res));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const baseUrl = 'http://127.0.0.1:' + server.address().port;

async function api(method, body) {
  const res = await fetch(baseUrl + '/video-workbench/api/state', {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
    console.log('  PASS  ' + name);
  } catch (err) {
    results.push({ name, pass: false });
    console.error('  FAIL  ' + name + '\n' + (err && err.stack || err));
  }
}

try {
  await check('stale full snapshot merges independent fields and does not overwrite a newer skin', async () => {
    const seed = await api('POST', {
      version: 1, skin: 'paper', skinUpdatedAt: 100, projectId: 'p1',
      projects: { p1: { id: 'p1', name: '旧名', dir: 'D:/a', note: 'base' } },
      flow7ByProject: {}
    });
    assert.equal(seed.status, 200);
    const base = (await api('GET')).json.state;

    const clientA = JSON.parse(JSON.stringify(base));
    clientA.skin = 'studio';
    clientA.skinUpdatedAt = 200;
    clientA._baseState = base;
    const savedA = await api('POST', clientA);
    assert.equal(savedA.status, 200);
    assert.equal(savedA.json.state.skin, 'studio');

    const clientB = JSON.parse(JSON.stringify(base));
    clientB.projectId = 'p2';
    clientB.projects.p1.name = '页面 B 修改的项目名';
    clientB.skin = 'paper';
    clientB._baseState = base;
    const savedB = await api('POST', clientB);
    assert.equal(savedB.status, 200);
    assert.equal(savedB.json.state.skin, 'studio');
    assert.equal(savedB.json.state.skinUpdatedAt, 200);
    assert.equal(savedB.json.state.projectId, 'p2');
    assert.equal(savedB.json.state.projects.p1.name, '页面 B 修改的项目名');
    assert.equal(savedB.json.state.projects.p1.dir, 'D:/a');
    assert.equal(savedB.json.state._baseState, undefined);

    const diskState = JSON.parse(fs.readFileSync(path.join(profile, 'video-workbench', 'state.json'), 'utf8'));
    assert.equal(diskState.skin, 'studio');
    assert.equal(diskState.projectId, 'p2');
  });

  await check('two stale project snapshots merge different nested fields and deletions intentionally', async () => {
    await api('POST', {
      version: 1, skin: 'paper', skinUpdatedAt: 1, projectId: 'a',
      projects: { a: { id: 'a', name: 'A', dir: 'D:/old', scriptText: '初稿' } },
      flow7ByProject: { a: { scriptText: '初稿', done: { script: false } } }
    });
    const base = (await api('GET')).json.state;

    const tabA = JSON.parse(JSON.stringify(base));
    tabA.projects.a.name = '标签页 A 的新名字';
    tabA._baseState = base;
    await api('POST', tabA);

    const tabB = JSON.parse(JSON.stringify(base));
    tabB.projects.a.dir = 'D:/new';
    tabB.flow7ByProject.a.done.script = true;
    delete tabB.projects.a.scriptText;
    tabB._baseState = base;
    const saved = await api('POST', tabB);
    assert.equal(saved.status, 200);
    assert.equal(saved.json.state.projects.a.name, '标签页 A 的新名字');
    assert.equal(saved.json.state.projects.a.dir, 'D:/new');
    assert.equal(saved.json.state.projects.a.scriptText, undefined);
    assert.equal(saved.json.state.flow7ByProject.a.done.script, true);
  });

  await check('client without merge base keeps legacy full-replace behavior', async () => {
    await api('POST', { version: 1, marker: 'old', projects: { legacy: { id: 'legacy' } } });
    const legacy = await api('POST', { version: 1, marker: 'new', projects: {} });
    assert.equal(legacy.status, 200);
    assert.equal(legacy.json.state.marker, 'new');
    assert.deepEqual(legacy.json.state.projects, {});
  });

  await check('in-flight workbench save cannot revert skin saved from settings page', async () => {
    const browser = await launchChromium({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const projectDir = path.join(profile, 'merge-project');
      fs.mkdirSync(projectDir, { recursive: true });
      const seed = await api('POST', {
        version: 1, skin: 'paper', skinUpdatedAt: Date.now() - 60000, projectId: 'p-merge', view: 'fs-script',
        projects: { 'p-merge': { id: 'p-merge', name: '并发项目', dir: projectDir, external: true, shots: [], chars: [] } },
        flow7ByProject: { 'p-merge': { scriptText: '', done: {} } }
      });
      assert.equal(seed.status, 200);
      const harnessHtml = fs.readFileSync(path.join(workspace, 'plugin/test/harness.html'), 'utf8');
      const clientJs = fs.readFileSync(path.join(workspace, 'plugin/lib/client.js'), 'utf8');
      const workPage = await context.newPage();
      const settingsPage = await context.newPage();
      for (const page of [workPage, settingsPage]) {
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.pathname === '/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: harnessHtml });
          if (url.pathname === '/client.js') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: clientJs });
          return route.continue();
        });
      }
      let holdWorkPosts = false;
      const heldRoutes = [];
      await workPage.route('**/video-workbench/api/state', async (route) => {
        if (route.request().method() === 'POST' && holdWorkPosts) {
          heldRoutes.push(route);
          return;
        }
        return route.continue();
      });

      await workPage.goto(baseUrl + '/', { waitUntil: 'load' });
      await workPage.waitForFunction(() => window.__vsReady && document.querySelector('[data-dsh-video-workbench]')?.shadowRoot?.querySelector('.vs-root'));
      await settingsPage.goto(baseUrl + '/?bundle=1', { waitUntil: 'load' });
      await settingsPage.waitForSelector('.vs-bskin-card[data-vs-skin="studio"]', { timeout: 15000 });

      holdWorkPosts = true;
      await workPage.locator('#pipeline-bar [data-view="fs-char"]').click();
      const deadline = Date.now() + 5000;
      while (!heldRoutes.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
      assert.ok(heldRoutes.length, 'workbench POST should be in flight');

      await settingsPage.locator('.vs-bskin-card[data-vs-skin="studio"]').click();
      await settingsPage.waitForFunction(() => document.querySelector('.vs-bskin-msg')?.textContent?.includes('已切换'));
      const during = (await api('GET')).json.state;
      assert.equal(during.skin, 'studio');

      const sentBodies = heldRoutes.map((route) => JSON.parse(route.request().postData() || '{}'));
      holdWorkPosts = false;
      await Promise.all(heldRoutes.splice(0).map((route) => route.continue()));

      const after = await (async () => {
        const end = Date.now() + 5000;
        let state = null;
        while (Date.now() < end) {
          state = (await api('GET')).json.state;
          const appliedChange = sentBodies.some((sent) => Object.keys(sent).some((key) => key !== '_baseState' && key !== 'skin' && JSON.stringify(sent[key]) !== JSON.stringify(sent._baseState && sent._baseState[key]) && JSON.stringify(state[key]) === JSON.stringify(sent[key])));
          if (state.skin === 'studio' && appliedChange) return state;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return state;
      })();
      assert.equal(after.skin, 'studio');
      assert.ok(sentBodies.every((sent) => sent._baseState && typeof sent._baseState === 'object'), 'workbench save should carry merge base');
      await workPage.waitForSelector('[data-dsh-video-workbench]', { timeout: 1000 });
      await workPage.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-skin') === 'studio');
    } finally {
      await context.close();
      await browser.close();
    }
  });
  await check('an older in-flight save response cannot revert a newer local skin change', async () => {
    const reset = await fetch(baseUrl + '/video-workbench/api/reset', { method: 'POST' });
    assert.equal(reset.status, 200);
    const seedAt = Date.now();
    const seed = await api('POST', {
      version: 1, skin: 'handmade', skinUpdatedAt: seedAt, projectId: 'p-race', view: 'fs-script',
      projects: { 'p-race': { id: 'p-race', name: '响应竞态项目', dir: profile, external: true, shots: [], chars: [] } },
      flow7ByProject: { 'p-race': { scriptText: '', done: {} } }
    });
    assert.equal(seed.status, 200);

    const browser = await launchChromium({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const harnessHtml = fs.readFileSync(path.join(workspace, 'plugin/test/harness.html'), 'utf8');
      const clientJs = fs.readFileSync(path.join(workspace, 'plugin/lib/client.js'), 'utf8');
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (err) => pageErrors.push(String(err && err.stack || err)));
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: harnessHtml });
        if (url.pathname === '/client.js') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: clientJs });
        return route.continue();
      });
      let holdPosts = false;
      const held = [];
      await page.route('**/video-workbench/api/state', async (route) => {
        if (route.request().method() === 'POST' && holdPosts) {
          held.push(route);
          return;
        }
        return route.continue();
      });
      await page.goto(baseUrl + '/', { waitUntil: 'load' });
      await page.waitForFunction(() => window.__vsReady && document.querySelector('[data-dsh-video-workbench]')?.shadowRoot?.querySelector('.vs-root')?.getAttribute('data-skin') === 'handmade');

      holdPosts = true;
      await page.locator('#pipeline-bar [data-view="fs-script"]').click();
      const deadline = Date.now() + 5000;
      while (!held.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
      assert.ok(held.length, 'initial handmade save should be in flight');
      assert.equal(JSON.parse(held[0].request().postData()).skin, 'handmade');

      await page.evaluate(() => window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: 'studio' } })));
      await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-skin') === 'studio');

      const responsePromise = page.waitForResponse((r) => r.url().includes('/video-workbench/api/state') && r.request().method() === 'POST');
      holdPosts = false;
      const routes = held.splice(0);
      await Promise.all(routes.map((route) => route.continue()));
      await responsePromise;
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('.vs-root').getAttribute('data-skin')), 'studio');
      await page.waitForFunction(() => document.querySelector('[data-dsh-video-workbench]').shadowRoot.querySelector('#pipeline-bar [data-view="fs-char"]'));
      await page.locator('#pipeline-bar [data-view="fs-char"]').click();

      const saveDeadline = Date.now() + 5000;
      while (Date.now() < saveDeadline) {
        if ((await api('GET')).json.state.skin === 'studio' && (await api('GET')).json.state.view === 'fs-char') break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const finalState = (await api('GET')).json.state;
      assert.deepEqual(pageErrors, []);
      assert.equal(finalState.skin, 'studio', JSON.stringify({ pageErrors, finalAt: finalState.skinUpdatedAt }));
      assert.equal(finalState.view, 'fs-char', 'an older save response must not revert a rapid later view change');
    } finally {
      await context.close();
      await browser.close();
    }
  });
} finally {
  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}

const failed = results.filter((r) => !r.pass);
console.log('\n' + (failed.length ? `FAILED ${failed.length}/${results.length}` : `ALL ${results.length} CHECKS PASSED`));
process.exit(failed.length ? 1 : 0);
