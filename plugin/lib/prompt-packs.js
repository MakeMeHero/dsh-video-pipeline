/**
 * Stage-level AI video prompt rule packs (distilled & rewritten from high-score skills:
 * Dreamina official skills, Oh Story short-drama series (MIT), dexhunter Seedance prompt skill (MIT),
 * Seedance official 2.0/2.5 methodology and MiniMax Music 3 caption structure).
 *
 * No user-facing model/mode selectors: each stage has ONE curated pack injected into both
 * batch and single-item ctx.llm.stream calls so rules never drift. See prompt-packs/SOURCES.md.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const STAGE_PROMPT_PACKS = {
  script: { files: ['script-writing.md'], label: '即梦官方 story-script · Oh Story short-drama-write' },
  char: { files: ['char-image.md'], label: '即梦官方 story-asset-image · Oh Story image-prompts' },
  storyboard: { files: ['storyboard-craft.md'], label: '即梦官方 storyboard-design · Oh Story short-drama-storyboard' },
  keyframe: { files: ['keyframe-image.md'], label: '即梦官方资产规则 · Oh Story 首尾成对关键帧' },
  shot: { files: ['video-prompt.md'], label: 'Seedance 官方指南 · dexhunter Seedance 提示词 · Oh Story video-prompts' },
  sound: { files: ['sound-prompt.md'], label: 'MiniMax Music 编配结构 · 即梦 voice-gen · Oh Story 声音连续性' }
};

const packCache = new Map();

function readPackFile(name) {
  if (packCache.has(name)) return packCache.get(name);
  const url = new URL('../prompt-packs/' + name, import.meta.url);
  let text = '';
  try {
    const p = fileURLToPath(url);
    const raw = fs.readFileSync(p, 'utf8');
    text = raw.length > 32768 ? raw.slice(0, 32768) : raw;
    text = text.replace(/\r\n/g, '\n').trim();
  } catch (err) {
    throw Object.assign(new Error('内置提示词规则包缺失：' + name + '（' + ((err && err.message) || err) + '）'), { status: 500 });
  }
  packCache.set(name, text);
  return text;
}

/**
 * Build the rule block + provenance metadata for a stage.
 * Both buildLlmPrompt and buildSingleLlmPrompt call this.
 */
export function buildStagePromptPack(stage) {
  const def = STAGE_PROMPT_PACKS[stage];
  if (!def) throw Object.assign(new Error('该模块不支持模型生成：' + stage), { status: 400 });
  const parts = def.files.map((name) => readPackFile(name));
  const text = '\n\n【内置专业技能规则（来自高分编剧/分镜/提示词技能提炼，必须落实到 JSON 字段值中）】\n' +
    parts.join('\n\n---\n\n');
  return {
    text,
    meta: { stage, packLabel: def.label, files: def.files.slice() }
  };
}
