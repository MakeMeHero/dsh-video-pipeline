import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLOW7_CONFIG, TERMS } from '../../lib/flow7-config.js';
import { composeClient } from '../../scripts/build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..', '..');
const read = (rel) => fs.readFileSync(path.join(pluginDir, rel), 'utf8');
const flow7Src = fs.readdirSync(path.join(pluginDir, 'src', 'flow7')).filter((n) => n.endsWith('.js')).sort()
  .map((n) => read('src/flow7/' + n)).join('\n');

test('TERMS is a pure JSON-serializable shared terminology table with canonical entries', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(TERMS)), TERMS);
  assert.equal(FLOW7_CONFIG.find((s) => s.key === 'storyboard').name, '脚本');
  assert.equal(TERMS.product.shot, '分镜提示词');
  assert.equal(TERMS.product.keyframe, '关键帧提示词');
  assert.equal(TERMS.product.shotField, '画面提示词');
  assert.equal(TERMS.product.sound, '声音建议');
  assert.equal(TERMS.confirmLabel.sound, '声音建议定稿');
  assert.equal(TERMS.status.todo, '未定稿');
  assert.equal(TERMS.status.done, '已定稿');
  assert.equal(TERMS.upstream.badge, '上游已更新');
  assert.match(TERMS.backendOutdated, /完全退出并重新启动 DSH（仅刷新页面无效）/);
  // Module desc strings are shown in page subtitles: no old mixed naming.
  for (const s of FLOW7_CONFIG) {
    assert.doesNotMatch(s.desc || '', /定稿出|镜头提示词|只读带声播放/);
  }
});

test('build injects FLOW7_TERMS and binds TERMS at the top of bootWorkbench before other slices run', () => {
  const out = composeClient();
  assert.ok(out.includes('const FLOW7_TERMS = ' + JSON.stringify(TERMS) + ';'));
  assert.ok(out.indexOf('const TERMS = FLOW7_TERMS;') > 0 && out.indexOf('const TERMS = FLOW7_TERMS;') < out.indexOf('function friendlyErrorText('));
});

test('flow7 UI sources no longer emit retired cross-module terms, color promises or Esc-suffixed button labels', () => {
  const banned = [
    '综合提示词', '分镜关键帧提示词', '声音方案定稿', '声音方案已定稿',
    '定稿后自动保存', '变绿', '变淡绿', '待认领', '素材收件箱 (',
    '关闭 Esc', '完成 Esc', '取消 Esc', '声音方案定稿', '分镜模块整体才变'
  ];
  for (const word of banned) {
    assert.ok(!flow7Src.includes(word), `src/flow7 must not contain retired wording: ${word}`);
  }
  const shell = read('src/shell.html');
  assert.doesNotMatch(shell, /(关闭|完成|取消) Esc<\/button>/);
  assert.ok(!read('prompt-packs/storyboard-craft.md').includes('书名号'), 'storyboard-craft.md must not call 「」 书名号');
});

test('flow7JobSecondsText always returns 已等待 N 秒 / 已等待 M 分 N 秒 and template never double-prefixes', () => {
  const s = flow7Src.indexOf('function flow7JobSecondsText(job) {');
  const e = flow7Src.indexOf('function flow7JobBegin(', s);
  assert.ok(s > 0 && e > s);
  const fn = new Function(flow7Src.slice(s, e) + '\nreturn flow7JobSecondsText;')();
  assert.equal(fn({ elapsed: 0 }), '已等待 0 秒');
  assert.equal(fn({ elapsed: 12999 }), '已等待 12 秒');
  assert.equal(fn({ elapsed: 65000 }), '已等待 1 分 5 秒');
  assert.ok(!flow7Src.includes('已等待 \' + esc(flow7JobSecondsText(job))'));
});

test('backend writeFlow7File rejects unsupported stages with plain Chinese (no 落盘 jargon)', async () => {
  const flow7 = await import('../../lib/flow7.js');
  assert.throws(() => flow7.writeFlow7File(process.cwd(), 'not-a-stage', 'x'), /不支持文本保存到文件/);
  assert.ok(!read('lib/flow7.js').includes('文本落盘'));
  assert.ok(read('lib/host.js').includes("code: 'ROUTE_NOT_FOUND'"));
});
