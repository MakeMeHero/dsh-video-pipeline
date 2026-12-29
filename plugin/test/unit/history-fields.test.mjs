import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHistoryStore, appendHistoryRecord, mergeHistoryMaps } from '../../lib/history-store.js';
import { runFlow7Generate } from '../../lib/flow7.js';

const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Load the pure client state helpers from src/flow7/01-state.js (same slice pattern
// used by p2-build.test.mjs) so field snapshot/restore contracts are unit-testable.
function loadStateFieldHelpers() {
  const src = fs.readFileSync(path.join(pluginDir, 'src', 'flow7', '01-state.js'), 'utf8');
  const start = src.indexOf('function flow7SingleTargetMeta');
  const end = src.indexOf('// ---------------- Disk load / save ----------------');
  assert.ok(start > 0 && end > start, '01-state.js helpers found');
  const body = src.slice(start, end);
  const factory = new Function('esc', 'ic', body + '\nreturn { flow7RevisionExisting, flow7RevisionTargetText, flow7CaptureItemFields, flow7ItemFieldsDisplayText, flow7ApplyItemFields };');
  return factory((s) => String(s), () => '');
}

function loadApplyItemResult() {
  const src = fs.readFileSync(path.join(pluginDir, 'src', 'flow7', '05-actions.js'), 'utf8');
  const start = src.indexOf('function flow7ApplyItemResult');
  const end = src.indexOf('function flow7AskRevision');
  assert.ok(start > 0 && end > start, '05-actions.js flow7ApplyItemResult found');
  return new Function(src.slice(start, end) + '\nreturn flow7ApplyItemResult;')();
}

function baseF() {
  return {
    scriptText: '剧本正文', globalStyle: '冷青雨夜 16:9', aspect: '16:9',
    charPrompts: [{ key: 'A', name: '林晚', prompt: '角色A提示词' }],
    storyboard: [{ label: '1', dur: '5', combined: '旧画面脚本', sound: '雨声底声', jianyingTransition: '剪映「叠化」· 0.4秒 — 过渡' }],
    keyframes: [
      { label: '1', prompt: '首帧旧文A', lastPrompt: '尾帧旧文A' },
      { label: '2', prompt: '首帧2原文', lastPrompt: '尾帧2原文' }
    ],
    shotPrompts: [{ label: '1', prompt: '分镜提示词1' }, { label: '2', prompt: '分镜提示词2' }],
    shotDone: { '1': true, '2': true },
    done: { script: false, char: false, storyboard: false, keyframe: false, shot: false, sound: false, final: false },
    ver: { script: 1, char: 1, storyboard: 1, keyframe: 1, shot: 1, sound: 1, final: 1 },
    soundBgm: 'BGM建议', soundCues: [{ label: '1', sfx: '脚步音效' }]
  };
}

test('item snapshot fields isolate keyframe first/last and charGlobal and restore full storyboard row', () => {
  const h = loadStateFieldHelpers();
  const f = baseF();

  // S-01: tail snapshot must never touch first frame (and sibling shots untouched)
  const lastSnap = h.flow7CaptureItemFields('keyframe', '1:last', f);
  assert.deepEqual(lastSnap, { lastPrompt: '尾帧旧文A' });
  assert.equal(h.flow7ApplyItemFields('keyframe', '1:last', { lastPrompt: '尾帧恢复目标' }, f), true);
  assert.equal(f.keyframes[0].lastPrompt, '尾帧恢复目标');
  assert.equal(f.keyframes[0].prompt, '首帧旧文A', 'first prompt never touched by last restore');
  assert.equal(f.keyframes[1].lastPrompt, '尾帧2原文', 'sibling keyframe untouched');

  const firstSnap = h.flow7CaptureItemFields('keyframe', '1:first', f);
  assert.equal(h.flow7ApplyItemFields('keyframe', '1:first', { prompt: '首帧恢复目标' }, f), true);
  assert.equal(f.keyframes[0].prompt, '首帧恢复目标');
  assert.equal(f.keyframes[0].lastPrompt, '尾帧恢复目标', 'tail untouched by first restore');
  assert.equal(h.flow7CaptureItemFields('keyframe', '1', f), null, 'legacy mixed keyframe key refused');
  assert.equal(h.flow7ItemFieldsDisplayText('keyframe', '1:last', lastSnap), '尾帧旧文A');

  // S-02: globalStyle snapshot restores f.globalStyle directly (no fake success on wrong row)
  const gSnap = h.flow7CaptureItemFields('storyboard', 'global', f);
  assert.deepEqual(gSnap, { globalStyle: '冷青雨夜 16:9' });
  f.globalStyle = '全新风格BBB';
  assert.equal(h.flow7ApplyItemFields('storyboard', 'global', gSnap, f), true);
  assert.equal(f.globalStyle, '冷青雨夜 16:9');

  // S-12: storyboard row snapshot restores dur/combined/sound/jianyingTransition together
  const rSnap = h.flow7CaptureItemFields('storyboard', '1', f);
  f.storyboard[0] = { label: '1', dur: '11', combined: '改写后正文', sound: '新音效', jianyingTransition: '' };
  assert.equal(h.flow7ApplyItemFields('storyboard', '1', rSnap, f), true);
  assert.deepEqual(f.storyboard[0], { label: '1', dur: '5', combined: '旧画面脚本', sound: '雨声底声', jianyingTransition: '剪映「叠化」· 0.4秒 — 过渡', edited: true });

  // Partial legacy fields never clear missing fields; missing target returns false cleanly.
  f.storyboard[0] = { label: '1', dur: '9', combined: '现文', sound: '现有声音', jianyingTransition: '现有切镜' };
  assert.equal(h.flow7ApplyItemFields('storyboard', '1', { combined: '仅恢复正文' }, f), true);
  assert.equal(f.storyboard[0].combined, '仅恢复正文');
  assert.equal(f.storyboard[0].dur, '9');
  assert.equal(f.storyboard[0].sound, '现有声音');
  assert.equal(h.flow7ApplyItemFields('storyboard', '999', { combined: 'x' }, f), false);
});

test('B-54 line diff highlights only changed character segments on long single-line prompts', () => {
  const src = fs.readFileSync(path.join(pluginDir, 'src', 'flow7', '09-review-jobs.js'), 'utf8');
  const start = src.indexOf('function flow7InlinePairSegs');
  const end = src.indexOf('function flow7DiffHtml');
  assert.ok(start > 0 && end > start);
  const { flow7DiffLines } = new Function(src.slice(start, end) + '\nreturn { flow7DiffLines };')();
  const base = '【景别与运镜】中景平视缓慢推镜头，'.repeat(8); // ~120 chars single line
  const oldLine = base + '林晚撑黑伞站在巷口中央，目光冷冷望向远处霓虹招牌。';
  const newLine = base + '林晚撑黑伞站在巷口中央，目光静静望向远处霓虹招牌。';
  const diff = flow7DiffLines(oldLine, newLine);
  assert.equal(diff.trunc, false);
  assert.equal(diff.same, 0);
  const delRow = diff.rows.find((r) => r.t === 'del');
  const addRow = diff.rows.find((r) => r.t === 'add');
  const hiDel = delRow.segs.filter((s) => s.hi).map((s) => s.s).join('');
  const hiAdd = addRow.segs.filter((s) => s.hi).map((s) => s.s).join('');
  assert.ok(hiDel.length <= 4 && hiAdd.length <= 4, 'only tiny changed words highlighted: ' + JSON.stringify({ hiDel, hiAdd }));
  assert.ok(delRow.segs.some((s) => !s.hi && s.s.length > 100), 'long common prefix kept unhighlighted');

  // Oversized fallback keeps BOTH full texts for real side-by-side rendering
  const bigA = Array.from({ length: 700 }, (_, i) => 'A' + i).join('\n');
  const bigB = Array.from({ length: 700 }, (_, i) => 'B' + i).join('\n');
  const trunc = flow7DiffLines(bigA, bigB);
  assert.equal(trunc.trunc, true);
  assert.equal(trunc.oldText, bigA);
  assert.equal(trunc.newText, bigB);
});

test('capture/apply round-trip works on EVERY item history bucket without touching siblings', () => {
  const h = loadStateFieldHelpers();
  const pairs = [
    ['char', 'A'], ['storyboard', 'global'], ['storyboard', '1'],
    ['keyframe', '1:first'], ['keyframe', '1:last'], ['shot', '1'],
    ['sound', 'bgm'], ['sound', '1']
  ];
  for (const [stage, itemKey] of pairs) {
    const orig = baseF();
    const snap = h.flow7CaptureItemFields(stage, itemKey, orig);
    assert.ok(snap && typeof snap === 'object', stage + '|' + itemKey + ' snapshot captured');
    const origSnapshotText = h.flow7ItemFieldsDisplayText(stage, itemKey, snap);
    // Mutate EVERY string field on f to simulate an edit after snapshot
    const dirty = JSON.parse(JSON.stringify(orig));
    dirty.globalStyle = '脏全局'; dirty.soundBgm = '脏BGM';
    dirty.charPrompts.forEach((c) => { c.prompt = '脏角色' + c.key; });
    dirty.storyboard.forEach((r) => { r.dur = '99'; r.combined = '脏脚本'; r.sound = '脏音效'; r.jianyingTransition = '脏切镜'; });
    dirty.keyframes.forEach((k) => { k.prompt = '脏首帧'; k.lastPrompt = '脏尾帧'; });
    dirty.shotPrompts.forEach((s) => { s.prompt = '脏分镜'; });
    dirty.soundCues.forEach((c) => { c.sfx = '脏音效cue'; });
    assert.equal(h.flow7ApplyItemFields(stage, itemKey, snap, dirty), true, stage + '|' + itemKey + ' apply succeeded');
    assert.equal(h.flow7ItemFieldsDisplayText(stage, itemKey, h.flow7CaptureItemFields(stage, itemKey, dirty)), origSnapshotText, stage + '|' + itemKey + ' field round-tripped');
    // Target restored, all other sibling buckets must still hold dirty values (untouched by restore)
    if (!(stage === 'char')) assert.equal(dirty.charPrompts[0].prompt, '脏角色A');
    if (!(stage === 'storyboard' && itemKey === 'global')) assert.equal(dirty.globalStyle, '脏全局');
    if (!(stage === 'sound' && itemKey === 'bgm')) assert.equal(dirty.soundBgm, '脏BGM');
    if (stage !== 'keyframe') { assert.equal(dirty.keyframes[0].prompt, '脏首帧'); assert.equal(dirty.keyframes[0].lastPrompt, '脏尾帧'); }
    if (stage === 'keyframe' && itemKey === '1:first') assert.equal(dirty.keyframes[0].lastPrompt, '脏尾帧');
    if (stage === 'keyframe' && itemKey === '1:last') assert.equal(dirty.keyframes[0].prompt, '脏首帧');
    if (!(stage === 'shot' && itemKey === '1')) assert.equal(dirty.shotPrompts[0].prompt, '脏分镜');
  }
});

test('rewrite preview uses Chinese labels only and model input gets clean target text', () => {
  const h = loadStateFieldHelpers();
  const f = baseF();
  const kPreview = h.flow7RevisionExisting('keyframe', '1', f);
  assert.ok(kPreview.includes('首帧旧文A') && kPreview.includes('尾帧旧文A'));
  assert.doesNotMatch(kPreview, /lastPrompt|prompt：/);
  const rPreview = h.flow7RevisionExisting('storyboard', '1', f);
  assert.ok(rPreview.includes('旧画面脚本') && rPreview.includes('雨声底声'));
  assert.doesNotMatch(rPreview, /\bdur\b|combined|sound|\b5s\b/);
  assert.equal(h.flow7RevisionTargetText('keyframe', '1', f), '首帧旧文A');
  assert.equal(h.flow7RevisionTargetText('storyboard', '1', f), '旧画面脚本');
});

test('S-18 single-item apply keeps existing tail on first rewrite and keeps sound/transition on script rewrite', () => {
  const apply = loadApplyItemResult();
  const f = baseF();
  apply('keyframe', '1', { item: { prompt: '新首帧', lastPrompt: '模型顺手给的尾帧' } }, f);
  assert.equal(f.keyframes[0].prompt, '新首帧');
  assert.equal(f.keyframes[0].lastPrompt, '尾帧旧文A', 'non-empty existing lastPrompt preserved');

  f.keyframes[1].lastPrompt = '';
  apply('keyframe', '2', { item: { prompt: '新首帧2', lastPrompt: '补空尾帧' } }, f);
  assert.equal(f.keyframes[1].lastPrompt, '补空尾帧', 'empty tail may be filled when model supplies it');

  apply('storyboard', '1', { shot: { dur: '8', combined: '新画面', sound: '', jianyingTransition: '' } }, f);
  assert.equal(f.storyboard[0].dur, '8');
  assert.equal(f.storyboard[0].combined, '新画面');
  assert.equal(f.storyboard[0].sound, '雨声底声', 'hidden sound not cleared by single-row rewrite');
  assert.equal(f.storyboard[0].jianyingTransition, '剪映「叠化」· 0.4秒 — 过渡', 'transition not cleared');
});

test('Host single keyframe prompt asks only for first frame (lastPrompt fixed empty)', async () => {
  const seen = [];
  const llm = { async *stream(opts) {
    seen.push(opts);
    yield { type: 'text-delta', text: JSON.stringify({ item: { label: '1', prompt: '改写后的首帧提示词', lastPrompt: '' } }) };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
  const out = await runFlow7Generate({
    llm, selection: { provider: 'mock', model: 'm' }, stage: 'keyframe',
    data: {
      scriptText: '剧本', globalStyle: '冷青', aspect: '16:9', charPrompts: [{ key: 'A', name: '林晚', prompt: '提示词' }],
      shots: [{ label: '1', dur: '5', combined: '景别与运镜：远景\n画面与角色动作：走\n转场：硬切' }],
      keyframes: [{ label: '1', prompt: '旧首帧', lastPrompt: '旧尾帧' }],
      target: { kind: 'keyframe', label: '1' },
      revision: { mode: 'polish', instruction: '', existing: '旧首帧' }
    }
  });
  assert.equal(out.result.item.prompt, '改写后的首帧提示词');
  assert.equal(out.result.item.lastPrompt, '');
  assert.ok(seen[0].messages[0].content[0].text.includes('lastPrompt 固定返回 ""'));
});

test('history-store preserves fields, source tags and storyboard jianyingTransition through disk write and merge', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-hist-fields-'));
  const store = createHistoryStore();
  await store.push(dir, {
    id: 'h-rev-1', stage: 'storyboard', itemKey: '1', label: '镜头 1 脚本内容', at: 1000, source: 'revision',
    fields: { dur: '5', combined: '旧画面', sound: '雨声', jianyingTransition: '剪映「叠化」· 0.4秒 — 过渡' },
    itemText: '旧画面'
  });
  await store.push(dir, {
    id: 'h-kf-last', stage: 'keyframe', itemKey: '1:last', label: '镜头 1 尾帧', at: 2000, source: 'revision',
    fields: { lastPrompt: '尾帧快照' }, itemText: '尾帧快照'
  });
  await store.push(dir, {
    id: 'h-kf-first', stage: 'keyframe', itemKey: '1:first', label: '镜头 1 首帧', at: 3000, source: 'manual',
    fields: { prompt: '首帧快照' }, itemText: '首帧快照'
  });
  await store.push(dir, {
    id: 'h-sb-stage', stage: 'storyboard', itemKey: '', label: '脚本', at: 4000, source: 'generate',
    snapshot: { globalStyle: '风格', aspect: '16:9', shots: [{ label: '1', dur: '5', combined: '正文', sound: '声', jianyingTransition: '硬切' }] },
    text: '整模块文本'
  });
  const readBack = await store.read(dir);
  assert.equal(readBack.history['storyboard|1'][0].source, 'revision');
  assert.deepEqual(readBack.history['storyboard|1'][0].fields, { dur: '5', combined: '旧画面', sound: '雨声', jianyingTransition: '剪映「叠化」· 0.4秒 — 过渡' });
  assert.equal(readBack.history['keyframe|1:first'][0].source, 'restore', 'legacy manual normalized to restore');
  assert.equal(readBack.history['keyframe|1:last'][0].fields.lastPrompt, '尾帧快照');
  assert.equal(readBack.history['keyframe|1:last'][0].id, 'h-kf-last', 'first and last buckets separate');
  assert.equal(readBack.history.storyboard[0].snapshot.shots[0].jianyingTransition, '硬切', 'module snapshot keeps jianyingTransition');

  const merged = mergeHistoryMaps(readBack.history, appendHistoryRecord({}, { id: 'h-other', stage: 'char', itemKey: 'A', at: 5000, fields: { prompt: '角色P' } }));
  assert.ok(merged['storyboard|1'] && merged['char|A'] && merged['keyframe|1:first']);
});
