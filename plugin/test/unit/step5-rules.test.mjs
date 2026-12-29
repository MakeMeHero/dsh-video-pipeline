import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFlow7Generate } from '../../lib/flow7.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..', '..');
const read = (rel) => fs.readFileSync(path.join(pluginDir, rel), 'utf8');

test('C-10 sound five elements are identical (5 items) across rule pack and SOURCES/MANUAL', () => {
  const soundPack = read('prompt-packs/sound-prompt.md');
  const sources = read('prompt-packs/SOURCES.md');
  const manual = read('docs/MANUAL.md');
  assert.ok(soundPack.includes('空间环境、声源与动作、材质质感、远近强弱、出现时机'));
  assert.ok(sources.includes('空间环境+声源与动作+材质质感+远近强弱+出现时机'));
  assert.ok(manual.includes('空间环境+声源与动作+材质质感+远近强弱+出现时机'));
  assert.ok(!manual.includes('空间+声源动作+材质+质感+远近强弱+出现时机'));
});

test('C-11 & C-17 sound rules: sfx self-contained ambience without cross-shot pointers, no 纯音乐：0 / 留白 placeholder prompts', () => {
  const soundPack = read('prompt-packs/sound-prompt.md');
  assert.ok(!soundPack.includes('纯音乐：0；') && !soundPack.includes('保持安静留白”，不要硬凑'));
  assert.ok(soundPack.includes('不要写“保持安静留白”')); // explicit prohibition of placeholder-as-prompt
  assert.ok(soundPack.includes('无需配乐（保留现场同期声与环境声）'));
  assert.ok(soundPack.includes('无需额外音效'));
  assert.ok(!soundPack.includes('后续镜头不再写底声'));
  assert.ok(soundPack.includes('不要写“延续本场底声 / 延续前镜”'));

  const flow7 = read('lib/flow7.js');
  assert.ok(!flow7.includes('同场环境底声只在首镜简写一次'));
  assert.ok(!flow7.includes('同场非首镜不重复写环境底声'));
  assert.ok(flow7.includes('无需配乐（保留现场同期声与环境声）'));
  assert.ok(flow7.includes('无需额外音效'));
});

test('C-14 shot prompts differentiate case D appearance anchors from tagged reference cases, and inject appearance data (batch + single)', async () => {
  const calls = [];
  const llm = {
    stream(opts) {
      calls.push(opts);
      const payload = opts.system.includes('[flow7-single:') ? { item: { prompt: '黑短发穿白衬衫的女孩撑着黑伞停在巷口' } } : { items: [{ label: '1', prompt: '黑短发穿白衬衫的女孩撑黑伞在巷口起步，随后抬头看灯。全镜不出现叠加字幕或标题文字。' }] };
      return (async function* () {
        yield { type: 'text-delta', text: JSON.stringify(payload) };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    }
  };
  const d = { scriptText: '雨夜故事正文内容', shots: [{ label: '1', dur: '5', combined: '景别与运镜：中景\n画面与角色动作：她撑伞\n转场：硬切' }], charPrompts: [{ key: 'A', name: '林晚', prompt: '二十多岁黑短发年轻女孩，穿白衬衫与卡其色风衣' }], shotRefs: {} };
  await runFlow7Generate({ llm, selection: { provider: 'p', model: 'm' }, stage: 'shot', data: d });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].system.includes('情况 D（未导入任何参考图的文生视频镜头）严禁只写【角色A】代号'));
  const userText = (calls[0].messages || []).flatMap((m) => Array.isArray(m.content) ? m.content.map((c) => c.text || '') : [String(m.content || '')]).join('\n');
  assert.ok(userText.includes('角色外观资料') && userText.includes('黑短发年轻女孩'));
  assert.ok(!calls[0].system.includes('【角色 + 角色代号 key + 】'));

  // Single item shot revision also carries appearance data and shot-specific rule
  calls.length = 0;
  await runFlow7Generate({ llm, selection: { provider: 'p', model: 'm' }, stage: 'shot', data: Object.assign({}, d, { target: { kind: 'shot', label: '1' }, revision: { mode: 'polish', instruction: '', existing: '旧分镜' } }) });
  const userText2 = (calls[0].messages || []).flatMap((m) => Array.isArray(m.content) ? m.content.map((c) => c.text || '') : [String(m.content || '')]).join('\n');
  assert.ok(calls.length >= 1 && calls[0].system.includes('情况 D（未导入任何参考图的文生视频镜头）严禁只写【角色A】代号') && userText2.includes('角色外观资料'));

  const vp = read('prompt-packs/video-prompt.md');
  assert.ok(!vp.includes('【角色 + 角色 key + 】'));
  assert.ok(vp.includes('严禁只写 `【角色A】` 这类代号'));
});

test('C-15 / C-16 jianying examples have no nested outer quotes and clean sound example (no BGM wording)', () => {
  const flow7 = read('lib/flow7.js');
  assert.ok(!flow7.includes('「剪映「叠化」· 0.4秒 — 理由」格式'));
  assert.ok(!flow7.includes('格式「剪映「叠化」· 0.4秒 — 一句理由」'));
  assert.ok(!flow7.includes('"sound":"该镜音乐与音效设计"'));
  assert.ok(flow7.includes('"sound":"雨声底声持续，脚步踩水声由远及近"'));
  const sb = read('prompt-packs/storyboard-craft.md');
  assert.ok(sb.includes('不要写成《叠化》') && !sb.includes('书名号'));
});

test('C-18 timestamp ban has no script-exception and case C template ends with subtitle ban without 【】 headings', () => {
  const vp = read('prompt-packs/video-prompt.md');
  assert.ok(!vp.includes('脚本原文明确写了的数字时间段除外'));
  assert.ok(!vp.includes('【参考素材职责】') && !vp.includes('【主体与关系】'));
  assert.ok(vp.includes('参考图用途：') && vp.includes('一致性要求：'));
  // Case C block ends with the subtitle ban
  const caseCStart = vp.indexOf('情况 C：');
  const caseDStart = vp.indexOf('情况 D：', caseCStart);
  const blockC = vp.slice(caseCStart, caseDStart);
  assert.ok(blockC.includes('全镜不出现叠加字幕或标题文字。'));
});

test('S-04 flow7ShotVersionNum parses -vN from filenames (unsuffixed is v1), not array index', () => {
  const helperCode = read('src/flow7/03-media-view-helpers.js');
  const s = helperCode.indexOf('function flow7ShotVersionNum(v) {');
  const e = helperCode.indexOf('function f7ShotVersionsHtml(', s);
  assert.ok(s > 0 && e > s);
  const fn = new Function(helperCode.slice(s, e) + '\nreturn flow7ShotVersionNum;')();
  assert.equal(fn({ name: '镜头1.mp4' }), 1);
  assert.equal(fn({ name: '镜头1-v2.mp4' }), 2);
  assert.equal(fn({ name: '镜头1-v12.mp4' }), 12);
  // Even when v2 sorts first (index 0), its badge is still v2.
  assert.equal(fn({ name: '镜头1-v2.mp4' }), 2);
  assert.equal(fn({ name: '镜头1.mp4' }), 1);
});

test('D-01 dead #dlg-host, renderBoard, openLocalFolder and legacy render dispatch branches are removed', () => {
  const shell = read('src/shell.html');
  const rc = read('src/runtime-core.js');
  assert.ok(!shell.includes('id="dlg-host"') && !shell.includes('dsh-agnes-studio') && !shell.includes('AiToEarn'));
  assert.ok(!rc.includes('function renderBoard(') && !rc.includes('function openLocalFolder('));
  assert.ok(!rc.includes("__subnavEl") && !rc.includes("case 'open-host'"));
});
