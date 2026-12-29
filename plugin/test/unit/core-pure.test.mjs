import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  serializeStageContent,
  parseStageContent,
  serializeStoryboard,
  parseStoryboard,
  parseLegacyScriptMd,
  extractJsonObject,
  normalizeStageResult,
  normalizeSingleStageResult,
  runFlow7Generate,
  cleanGlobalStyleAspect,
  normalizeFlow7ProjectName,
  resolveFlow7Root,
  labelKey
} from '../../lib/flow7.js';
import { parseShotInfo, folderIdFor } from '../../lib/folder-scan.js';
import {
  normalizeMediaTarget,
  isExtAllowedForTarget,
  cleanManifest,
  baseStemForTarget
} from '../../lib/media-import.js';

test('Markdown serializers and parsers round-trip pipes, newlines, global style and first/last prompts', () => {
  const md = serializeStageContent('storyboard', {
    globalStyle: '电影感胶片\n柔和高光',
    aspect: '9:16',
    shots: [{ label: '1', dur: '4秒', combined: '近景｜侧拍\n推门', sound: '门轴声 | 风声' }]
  });
  const storyboard = parseStageContent('storyboard', md);
  assert.equal(storyboard.aspect, '9:16');
  assert.equal(storyboard.globalStyle, '电影感胶片\n柔和高光');
  assert.deepEqual(storyboard.storyboardShots, [{ label: '1', dur: '4', combined: '近景｜侧拍 推门', sound: '门轴声 | 风声' }]);

  const kfMd = serializeStageContent('keyframe', { items: [{ label: '3', prompt: '首帧画面', lastPrompt: '尾帧画面' }] });
  assert.deepEqual(parseStageContent('keyframe', kfMd).items, [{ label: '3', prompt: '首帧画面', lastPrompt: '尾帧画面' }]);
  assert.throws(() => parseStageContent('unknown', ''), /未知解析类型/);
});

test('storyboard table parser ignores other tables and separator rows', () => {
  const text = '| 名称 | 数量 |\n|---|---|\n| 道具 | 2 |\n\n' + serializeStoryboard([{ label: '2', dur: '7秒', combined: '画面', sound: '音效' }], '', '16:9');
  assert.deepEqual(parseStoryboard(text), [{ label: '2', dur: '7', combined: '画面', sound: '音效' }]);
});

test('legacy combined Markdown extracts body without bold markers and storyboard rows', () => {
  const parsed = parseLegacyScriptMd('# 标题\n\n## 完整剧本\n\n**小羊**推开木门。\n\n## 分镜表\n| 镜号 | 秒数 | 景别画面 | 声音 |\n|---|---|---|---|\n| 1 | 5秒 | 中景推门 | 门响 |\n', '旧稿.md');
  assert.equal(parsed.scriptText, '小羊推开木门。');
  assert.equal(parsed.legacyFileName, '旧稿.md');
  assert.equal(parsed.storyboardShots.length, 1);
});

test('model JSON extraction handles fences and braces inside strings and rejects truncation', () => {
  assert.deepEqual(extractJsonObject('说明 ```json\n{"text":"右花括号 } 和 \\"引号\\"","nested":{"ok":true}}\n``` 尾注'), {
    text: '右花括号 } 和 "引号"', nested: { ok: true }
  });
  assert.throws(() => extractJsonObject('没有对象'), /未找到 JSON/);
  assert.throws(() => extractJsonObject('{"a":'), /未闭合/);
});

test('model result normalization keeps flexible durations, enforces character tags and strips resolution', () => {
  const data = { charPrompts: [{ key: 'A', name: '红铃铛小羊' }] };
  const result = normalizeStageResult('storyboard', {
    globalStyle: '写实电影感（1920×1080）竖屏',
    aspect: '9:16',
    shots: [
      { dur: '7秒', shotSizeCamera: '近景', action: '红铃铛小羊推门，说“红铃铛小羊不走”', transition: '切', sound: '脚步' },
      { dur: '3', combined: '「角色A」转身', sound: '衣料声' }
    ]
  }, data);
  assert.deepEqual(result.shots.map((s) => s.dur), ['7', '3']);
  assert.match(result.shots[0].combined, /【角色A】推门/);
  assert.match(result.shots[0].combined, /“红铃铛小羊不走”/);
  assert.match(result.shots[1].combined, /【角色A】转身/);
  assert.equal(result.globalStyle.includes('1920'), false);
  assert.equal(result.globalStyle.includes('竖屏'), false);
  assert.throws(() => normalizeStageResult('storyboard', { globalStyle: '短', shots: [] }, data));
  assert.throws(() => normalizeSingleStageResult('shot', { prompt: '画面' }, { kind: 'char', key: 'A' }, data), /不匹配/);
});

test('project and media path/target validation rejects traversal and Windows reserved names', (t) => {
  assert.equal(normalizeFlow7ProjectName('  新项目  '), '新项目');
  for (const bad of ['', '..', 'a/b', 'a\\b', 'CON', '结尾.']) {
    assert.throws(() => normalizeFlow7ProjectName(bad), (err) => err.status === 400);
  }
  assert.throws(() => resolveFlow7Root('', null), (err) => err.status === 400);
  assert.throws(() => resolveFlow7Root(path.join(os.tmpdir(), 'definitely-missing-dsh-root-' + Date.now())), (err) => err.status === 404);

  assert.deepEqual(normalizeMediaTarget({ targetType: 'sound', targetKey: '5-1', slot: 'bad' }), {
    targetType: 'sound', targetKey: '5-1', slot: 'audio', subdir: '06.声音'
  });
  assert.throws(() => normalizeMediaTarget({ targetType: 'keyframe', targetKey: '../5', slot: 'first' }), (err) => err.status === 400);
  assert.throws(() => normalizeMediaTarget({ targetType: 'char', targetKey: 'A/B', slot: 'main' }), /角色标识不合法/);
  const charTarget = normalizeMediaTarget({ targetType: 'char', targetKey: 'A', slot: 'main' });
  assert.equal(isExtAllowedForTarget('角色A.PNG', charTarget), true);
  assert.equal(isExtAllowedForTarget('角色A.mp4', charTarget), false);
});

test('shot filename parsing and media naming produce stable identifiers', () => {
  assert.deepEqual(parseShotInfo('第2集-镜头05-2_推门', 'EP02'), { num: 5, sub: 2, ep: 2, rest: '推门' });
  assert.equal(parseShotInfo('jimeng_20261225', '').num, null);
  assert.match(folderIdFor(path.resolve('/tmp/demo-project')), /^fl[0-9a-f]{12}$/);
  assert.equal(labelKey('镜头 08'), '08');
});

test('media manifest cleaning migrates valid entries and drops unsafe relations and stale selections', () => {
  const cleaned = cleanManifest({
    items: [
      { id: 'ok', targetType: 'shot', targetKey: '3', slot: 'video', rel: '05.分镜/镜头3.mp4', name: '镜头3.mp4', size: 12 },
      { id: 'escape', targetType: 'shot', targetKey: '4', slot: 'video', rel: '../outside.mp4' },
      { id: 'windows-rel', targetType: 'shot', targetKey: '4', slot: 'video', rel: '05.分镜\\镜头4.mp4' },
      { id: 'bad-target', targetType: 'shot', targetKey: '../4', slot: 'video', rel: '05.分镜/a.mp4' }
    ],
    selected: { '05.分镜/镜头3.mp4': 'ok', stale: 'missing' },
    inboxTargets: { '素材.mp4': { targetType: 'shot', targetKey: '2', slot: 'video' }, '../坏文件': { targetType: 'shot', targetKey: '1' } }
  });
  assert.equal(cleaned.items.length, 1);
  assert.deepEqual(cleaned.selected, { '05.分镜/镜头3.mp4': 'ok' });
  assert.deepEqual(Object.keys(cleaned.inboxTargets), ['素材.mp4']);
  assert.equal(baseStemForTarget({ targetType: 'keyframe', targetKey: '3', slot: 'last' }), '镜头3-尾帧');
});

test('single-item revision validates modes and forwards the original text plus instructions', async () => {
  const calls = [];
  const llm = { async *stream(opts) {
    calls.push(opts);
    yield { type: 'text-delta', text: JSON.stringify({ item: { label: '1', prompt: '改写后的分镜提示词' } }) };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
  const base = { stage: 'shot', selection: { provider: 'mock', model: 'mock' }, llm,
    data: { projectName: '测试', scriptText: '剧本', target: { kind: 'shot', label: '1' }, shots: [{ label: '1', combined: '原始脚本' }], keyframes: [], shotRefs: [] } };
  const out = await runFlow7Generate(Object.assign({}, base, { data: Object.assign({}, base.data, { revision: { mode: 'shorten', instruction: '保留台词', existing: '原始分镜提示词，她说：“我接住了。”' } }) }));
  assert.equal(out.result.item.prompt, '改写后的分镜提示词');
  const prompt = calls[0].messages[0].content[0].text;
  assert.match(prompt, /方式：压缩精简/);
  assert.match(prompt, /保留台词/);
  assert.match(prompt, /原始分镜提示词/);
  await assert.rejects(() => runFlow7Generate(Object.assign({}, base, { data: Object.assign({}, base.data, { revision: { mode: 'unknown', instruction: '', existing: '原文' } }) })), /不支持的改写方式/);
  await assert.rejects(() => runFlow7Generate(Object.assign({}, base, { data: Object.assign({}, base.data, { revision: { mode: 'custom', instruction: '', existing: '原文' } }) })), /请填写本次改写要求/);
  await assert.rejects(() => runFlow7Generate(Object.assign({}, base, { data: Object.assign({}, base.data, { revision: { mode: 'custom', instruction: 'x'.repeat(501), existing: '原文' } }) })), /不超过 500 字/);
  await assert.rejects(() => runFlow7Generate(Object.assign({}, base, { data: Object.assign({}, base.data, { revision: { mode: 'custom', instruction: 123, existing: '原文' } }) })), /须为不超过 500 字的文本/);
  assert.equal(calls.length, 1);
});
