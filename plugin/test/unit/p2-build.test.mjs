import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLOW7_CONFIG } from '../../lib/flow7-config.js';
import { FLOW7_STAGES, FLOW7_UPSTREAM } from '../../lib/flow7.js';
import { composeClient } from '../../scripts/build.mjs';

const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('FLOW7_CONFIG is the single source for stage definitions, directories, files and upstream order', () => {
  assert.deepEqual(FLOW7_STAGES, FLOW7_CONFIG.map(({ upstream, ...stage }) => stage));
  const expectedUpstream = {};
  FLOW7_CONFIG.forEach((stage) => { if (stage.upstream) expectedUpstream[stage.key] = stage.upstream; });
  assert.deepEqual(FLOW7_UPSTREAM, expectedUpstream);
  assert.equal(new Set(FLOW7_CONFIG.map((s) => s.key)).size, FLOW7_CONFIG.length);
  assert.equal(new Set(FLOW7_CONFIG.map((s) => s.subdir)).size, FLOW7_CONFIG.length);
  for (const stage of FLOW7_CONFIG) {
    if (stage.file !== null) assert.ok(stage.file.endsWith('.md'));
    if (stage.upstream) assert.ok(FLOW7_CONFIG.some((s) => s.key === stage.upstream), 'unknown upstream for ' + stage.key);
  }
});

test('client meta and next/upstream maps are derived from injected FLOW7_SHARED_CONFIG', () => {
  const client = composeClient();
  assert.ok(client.includes('const FLOW7_SHARED_CONFIG = ' + JSON.stringify(FLOW7_CONFIG) + ';'), 'shared config is injected into bundle');
  const stateSource = fs.readFileSync(path.join(pluginDir, 'src', 'flow7', '01-state.js'), 'utf8');
  const actionSource = fs.readFileSync(path.join(pluginDir, 'src', 'flow7', '05-actions.js'), 'utf8');
  assert.match(stateSource, /FLOW7_SHARED_CONFIG\.map\(function \(s\) \{ return s\.key; \}\)/);
  assert.doesNotMatch(stateSource, /char:\s*'script'[^\n]*storyboard:/);
  assert.doesNotMatch(actionSource, /\{ script: 'char', char: 'storyboard'/);
  assert.doesNotMatch(stateSource, /file:\s*'剧本\.md'/);
});

test('build script only composes formal sources and committed client bundle matches them', () => {
  const buildSource = fs.readFileSync(path.join(pluginDir, 'scripts', 'build.mjs'), 'utf8');
  assert.doesNotMatch(buildSource, /replaceOnce|replaceCount/);
  assert.doesNotMatch(buildSource, /prototype\.js|prototype\.css/);
  assert.equal(fs.existsSync(path.join(pluginDir, 'src', 'flow7-ui.js')), false, 'monolithic flow7-ui.js removed');
  for (const name of fs.readdirSync(path.join(pluginDir, 'src', 'flow7'))) assert.match(name, /\.js$/);
  assert.equal(fs.readFileSync(path.join(pluginDir, 'lib', 'client.js'), 'utf8').replace(/\r\n/g, '\n'), composeClient());
  const attrs = fs.readFileSync(path.resolve(pluginDir, '..', '.gitattributes'), 'utf8');
  assert.match(attrs, /plugin\/lib\/client\.js\s+linguist-generated=true/);
});

test('home projection handles blank and fully finalized projects without inventing progress', () => {
  const state = fs.readFileSync(path.join(pluginDir, 'src', 'flow7', '01-state.js'), 'utf8');
  const home = fs.readFileSync(path.join(pluginDir, 'src', 'flow7', '04-home.js'), 'utf8');
  const body = state.slice(state.indexOf('const FLOW7_ORDER'), state.indexOf('// True when the module already holds non-empty prompt/text content')) + '\n' + home.slice(0, home.indexOf('function renderFlow7Home'));
  const make = new Function('FLOW7_SHARED_CONFIG', 'initial', body + '; return flow7HomeModel;');
  const model = make(FLOW7_CONFIG, {});
  const blank = { scriptText: '', charPrompts: [], storyboard: [], keyframes: [], shotPrompts: [], soundCues: [], shotDone: {}, done: {}, ver: {}, builtVer: {} };
  assert.equal(model(blank).doneCount, 0);
  assert.equal(model(blank).nextStage, 'script');
  assert.equal(model(blank).complete, false);
  const done = Object.fromEntries(FLOW7_CONFIG.map((s) => [s.key, true]));
  const finished = Object.assign({}, blank, { done, shotPrompts: [{ label: '1', prompt: '已定稿' }], shotDone: { 1: true } });
  assert.equal(model(finished).doneCount, 7);
  assert.equal(model(finished).nextStage, 'final');
  assert.equal(model(finished).complete, true);
});
