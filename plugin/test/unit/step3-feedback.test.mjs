import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFlow7Generate } from '../../lib/flow7.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..', '..');
const src = (rel) => fs.readFileSync(path.join(pluginDir, rel), 'utf8');

function extractFns(rel, startMarker, endMarker, exportNames, extra = '') {
  const code = src(rel);
  const s = code.indexOf(startMarker);
  const e = code.indexOf(endMarker, s);
  assert.ok(s > 0 && e > s, `slice ${startMarker}..${endMarker} found in ${rel}`);
  return new Function('toast', code.slice(s, e) + '\n' + extra + '\nreturn { ' + exportNames.join(', ') + ' };')();
}

function makeOkStream(calls, payload = { scriptText: '一段足够长的雨夜故事正文，主角在巷口撑伞前行。' }) {
  return {
    stream(opts) {
      calls.push(opts);
      return (async function* () {
        yield { type: 'text-delta', text: JSON.stringify(payload) };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    }
  };
}

test('S-16 empty reasoningEffort omits reasoningEffort field (true model default); explicit effort is honored; budget retry uses low', async () => {
  const callsDefault = [];
  await runFlow7Generate({
    llm: makeOkStream(callsDefault),
    selection: { provider: 'p', model: 'm' },
    stage: 'script', data: { idea: '雨夜撑伞女孩' }
  });
  assert.equal(callsDefault.length, 1);
  assert.equal('reasoningEffort' in callsDefault[0], false, 'no reasoningEffort key sent when user picked model default');

  const callsExplicit = [];
  await runFlow7Generate({
    llm: makeOkStream(callsExplicit),
    selection: { provider: 'p', model: 'm', reasoningEffort: 'high' },
    stage: 'script', data: { idea: '雨夜撑伞女孩' }
  });
  assert.equal(callsExplicit[0].reasoningEffort, 'high');

  const callsBudget = [];
  const budgetLlm = {
    stream(opts) {
      callsBudget.push(opts);
      const first = callsBudget.length === 1;
      return (async function* () {
        yield { type: 'text-delta', text: first ? '{"incomplete":' : JSON.stringify({ scriptText: '完整的故事正文，女孩在雨夜走进巷口茶馆躲雨。' }) };
        yield { type: 'finish', reason: { kind: first ? 'max-tokens' : 'stop' } };
      })();
    }
  };
  await runFlow7Generate({
    llm: budgetLlm,
    selection: { provider: 'p', model: 'm' },
    stage: 'script', data: { idea: '雨夜撑伞女孩' }
  });
  assert.equal(callsBudget.length, 2, 'budget truncation triggers one retry');
  assert.equal('reasoningEffort' in callsBudget[0], false, 'attempt 1 uses model default');
  assert.equal(callsBudget[1].reasoningEffort, 'low', 'budget retry attempt 2 drops to low');
});

test('S-10 format-invalid failure returns LLM_FORMAT_INVALID with clean user copy and no cutPlan/scriptText leak', async () => {
  let calls = 0;
  const badLlm = {
    stream(opts) {
      calls++;
      return (async function* () {
        yield { type: 'text-delta', text: '{"shots": []}' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    }
  };
  await assert.rejects(
    runFlow7Generate({ llm: badLlm, selection: { provider: 'p', model: 'm' }, stage: 'storyboard', data: { scriptText: '雨夜巷口女孩撑伞走入画面' } }),
    (err) => {
      assert.equal(calls, 2, 'retried once');
      assert.equal(err.status, 502);
      assert.equal(err.code, 'LLM_FORMAT_INVALID');
      assert.match(err.message, /原有内容已保留/);
      assert.doesNotMatch(err.message, /cutPlan|scriptText|globalStyle/);
      return true;
    }
  );
});

test('A-17 friendlyErrorText translates network, HTTP codes, ctx.llm and double colons; keeps text literal', () => {
  const { friendlyErrorText } = extractFns('src/runtime-core.js', 'function friendlyErrorText(raw) {', 'function openDialog(id) {', ['friendlyErrorText']);
  assert.equal(friendlyErrorText('Failed to fetch'), '网络连接中断，未能连上模型服务，请检查网络或稍后重试');
  assert.equal(friendlyErrorText(new Error('fetch failed')), '网络连接中断，未能连上模型服务，请检查网络或稍后重试');
  assert.match(friendlyErrorText('HTTP 500'), /模型服务内部错误/);
  assert.doesNotMatch(friendlyErrorText('模型生成失败：HTTP 500'), /HTTP 500/);
  assert.match(friendlyErrorText('HTTP 502'), /模型服务网关异常/);
  assert.match(friendlyErrorText('HTTP 503'), /模型服务暂不可用/);
  assert.equal(friendlyErrorText('DSH 模型服务（ctx.llm）不可用，请确认已在 DSH 中配置模型。'), '模型服务暂不可用，请确认已在 DSH 中配置可用模型。');
  assert.equal(friendlyErrorText('rootDir / fileKey 必填'), '缺少项目目录或目标文件参数，请刷新页面后重试');
  assert.equal(friendlyErrorText('invalid JSON body'), '请求数据格式无效，请重试');
  const doubleColon = friendlyErrorText('模型生成失败：模型服务不可用：服务超时');
  assert.doesNotMatch(doubleColon, /：[^：\n]{2,18}：/, 'no stacked colons: ' + doubleColon);
  const html = friendlyErrorText('HTTP 502 <html><body>Bad Gateway</body></html>');
  assert.doesNotMatch(html, /<html|Bad Gateway/);
  // XSS payload remains a plain string (DOM rendering with textContent is verified in E2E).
  const xss = '<img src=x onerror="window.__xss=1">';
  assert.equal(friendlyErrorText(xss), xss);
  // Format instruction text never reaches user
  assert.match(friendlyErrorText('模型两次输出均未通过格式校验：缺少切镜判断 cutPlan（须为非空数组）'), /格式都不符合要求/);
});

test('S-13 flow7JianyingFor extracts clean effectName and clean handoff fallback; flow7CopyToastText is specific', () => {
  const { flow7JianyingFor, flow7CopyToastText } = extractFns(
    'src/flow7/02-persistence.js',
    'function flow7JianyingFor(f, label) {',
    'function flow7StoryboardAllText(f) {',
    ['flow7JianyingFor']
  );
  const copyHelpers = extractFns('src/flow7/02-persistence.js', 'function flow7CopyToastText(key, text) {', '// ---------------- Media helpers', ['flow7CopyToastText']);

  const f1 = {
    shotPrompts: [{ label: '1' }, { label: '2' }],
    storyboard: [{ label: '1', combined: '转场：硬切', jianyingTransition: '剪映「叠化」· 0.4秒 — 雨夜氛围延续' }]
  };
  const j1 = flow7JianyingFor(f1, '1');
  assert.equal(j1.effectName, '叠化');
  assert.equal(j1.isHardCut, false);

  const f2 = {
    shotPrompts: [{ label: '1' }, { label: '2' }],
    storyboard: [{ label: '1', combined: '转场：硬切', jianyingTransition: '硬切（剪映直接拼接，不加转场特效）' }]
  };
  const j2 = flow7JianyingFor(f2, '1');
  assert.equal(j2.isHardCut, true);
  assert.equal(j2.effectName, '');

  const f3 = {
    shotPrompts: [{ label: '1' }, { label: '2' }],
    storyboard: [{ label: '1', combined: '转场：视线匹配剪辑，承接【角色A】下移的视线', jianyingTransition: '' }]
  };
  const j3 = flow7JianyingFor(f3, '1');
  assert.equal(j3.effectName, '');
  assert.equal(j3.isHandoffOnly, true);
  assert.doesNotMatch(j3.text, /【角色A】|同名或相近效果/);
  assert.match(j3.text, /剪辑手法，不是剪映固定特效名/);

  assert.equal(copyHelpers.flow7CopyToastText('jianying:1', '叠化'), '已复制转场特效名「叠化」，可在剪映「转场」面板粘贴搜索');
  assert.equal(copyHelpers.flow7CopyToastText('script', '正文'), '已复制剧本正文');
  assert.match(copyHelpers.flow7CopyToastText('shot:1', '【角色A】回头'), /【角色代号】对应到平台的参考图位置/);
});

test('S-09 host folder picker never tells users to paste paths or leaks raw stderr into error text', () => {
  const hostCode = src('lib/host.js');
  const s = hostCode.indexOf('function pickFolderNative(');
  const e = hostCode.indexOf('function openFolderAndRegister', s);
  const end = e > s ? e : s + 3000;
  const body = hostCode.slice(s, end);
  assert.doesNotMatch(body, /粘贴路径|粘贴文件夹路径/);
  assert.doesNotMatch(body, /stderr \|\| err\.message.*slice\(0, 300\)/);
  assert.match(body, /DSH_VIDEO_WORKBENCH_SCAN_DIRS/);
});
