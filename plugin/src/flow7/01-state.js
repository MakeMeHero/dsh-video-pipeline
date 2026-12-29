// ============================================================================
// 7-module pipeline UI: 剧本 → 角色 → 脚本 → 关键帧 → 分镜 → 声音 → 成品
// Runs inside bootWorkbench(root, bridge, initial) scope.
// ============================================================================
const FLOW7_ORDER = FLOW7_SHARED_CONFIG.map(function (s) { return s.key; });
// TERMS is injected at the top of bootWorkbench from FLOW7_TERMS (lib/flow7-config.js).
const FLOW7_META = {};
const FLOW7_UPSTREAM_MAP = {};
const FLOW7_NEXT_STAGE = {};
FLOW7_SHARED_CONFIG.forEach(function (s) {
  FLOW7_META[s.key] = { view: s.view, name: s.name, dir: s.subdir, file: s.file, icon: s.icon, desc: s.desc || '' };
  if (s.upstream) {
    FLOW7_UPSTREAM_MAP[s.key] = s.upstream;
    FLOW7_NEXT_STAGE[s.upstream] = s.key;
  }
});
function flow7DirOf(stage) { return FLOW7_META[stage] ? FLOW7_META[stage].dir : ''; }
function flow7FileOf(stage) {
  const m = FLOW7_META[stage];
  return m && m.file ? m.dir + '/' + m.file : (m ? m.dir : '');
}
function flow7DoneSeed(value) {
  const out = {};
  FLOW7_ORDER.forEach(function (key) { out[key] = value; });
  return out;
}
function flow7VerSeed(value) {
  const out = {};
  FLOW7_SHARED_CONFIG.forEach(function (s) {
    if (FLOW7_SHARED_CONFIG.some(function (t) { return t.upstream === s.key; })) out[s.key] = value;
  });
  return out;
}
const FLOW7_OLD_VIEW_MAP = { board: 'fs-shot', script: 'fs-script', assets: 'fs-char', studio: 'fs-keyframe', compose: 'fs-sound' };
function flow7UpstreamDescText(upStage) {
  const upName = (FLOW7_META[upStage] && FLOW7_META[upStage].name) || '';
  const tpl = (TERMS.upstream && TERMS.upstream.descTemplate) || '上游「{name}」已更新，本模块内容尚未同步。';
  return tpl.replace('{name}', upName);
}
const FLOW7_TODO_HINT = {
  script: '输入描述生成剧本，可直接手改；定稿后若「角色」为空则自动生成角色提示词（已有内容不覆盖）',
  char: '复制提示词去外部平台生图，图片直接拖到角色卡或点「导入图片」即可；定稿后若「脚本」为空则自动生成脚本',
  storyboard: '生成全局风格与画幅 + 分镜脚本表，可直接修改；定稿后若「关键帧」为空则自动生成关键帧提示词',
  keyframe: '图片直接拖到首帧/尾帧槽位、点导入或 Ctrl+V 粘贴，会自动保存到项目文件夹；定稿后若「分镜」为空则自动生成分镜提示词',
  shot: '分镜提示词已按每镜槽位参考图自动适配写法，一键复制去即梦；每个镜头单独定稿，全部定稿后本模块标为已定稿',
  sound: '生成可直接复制去 AI 音乐/音效工具的整体 BGM 与逐镜音效建议；确认后定稿',
  final: '成片可拖入或导入到 ' + flow7DirOf('final') + ' 带声播放验收后定稿；不导入成片也可直接点「确认成片定稿」完成流程'
};
const FLOW7_BUSY_TEXT = {
  script: '正在调用模型生成剧本…（通常 10–60 秒，请稍候）',
  char: '正在调用模型生成角色提示词…（通常 10–60 秒，请稍候）',
  storyboard: '正在调用模型生成脚本…（通常 20–90 秒，请稍候）',
  keyframe: '正在调用模型生成关键帧提示词…（通常 20–90 秒，请稍候）',
  shot: '正在调用模型生成各镜头分镜提示词…（通常 20–90 秒，请稍候）',
  sound: '正在调用模型生成声音建议…（通常 10–40 秒，请稍候）'
};
const FLOW7_DONE_TEXT = {
  script: '已生成剧本（未定稿），可自行修改后点「剧本定稿」',
  char: '已生成角色提示词（未定稿）',
  storyboard: '已生成脚本（未定稿），可修改后点「脚本定稿」',
  keyframe: '已生成关键帧提示词（未定稿）',
  shot: '已生成各镜头分镜提示词（未定稿），请逐镜检查并定稿',
  sound: '已生成声音建议（未定稿）'
};
const FLOW7_CONFIRM_BUSY = {
  script: '正在保存剧本定稿…',
  char: '正在保存角色定稿…',
  storyboard: '正在保存脚本定稿…',
  keyframe: '正在保存关键帧提示词定稿…',
  sound: '正在保存声音建议定稿…',
  final: '正在保存成片确认…'
};
const FLOW7_CONFIRM_DONE = {
  script: '剧本已定稿，已自动生成角色提示词 → 去「角色」模块查看',
  char: '角色已定稿，已自动生成脚本 → 去「脚本」模块查看',
  storyboard: '脚本已定稿，已自动生成关键帧提示词 → 去「关键帧」模块查看',
  keyframe: '关键帧提示词已定稿，已自动生成分镜提示词 → 去「分镜」模块查看',
  shot: '分镜提示词已定稿',
  sound: '声音建议已定稿',
  final: '成片已确认定稿'
};

let flow7ByProject = (initial && initial.flow7ByProject && typeof initial.flow7ByProject === 'object') ? initial.flow7ByProject : {};
const flow7SaveTimers = {};
let flow7ChromeTimer = null;
function flow7ScheduleChromeRefresh() {
  if (flow7ChromeTimer) clearTimeout(flow7ChromeTimer);
  flow7ChromeTimer = setTimeout(function () {
    flow7ChromeTimer = null;
    const f = flow7State();
    if (!f || f.busy || root.__vsDestroyed) return;
    try { renderFlow7Chrome(); } catch (e) { /* decoration refresh must never break editing */ }
  }, 160);
}
Object.keys(flow7ByProject).forEach(function (pid) {
  const pf = flow7ByProject[pid];
  if (!pf || typeof pf !== 'object') return;
  pf.hydrated = false; pf.loadingDisk = false; pf.busy = ''; pf.busyStage = ''; pf.busyText = ''; pf.error = ''; pf.errorStage = '';
  pf.job = null;
  if (!pf.history || typeof pf.history !== 'object' || Array.isArray(pf.history)) pf.history = {};
  pf.historyLoaded = false; pf.historyLoading = false; pf.historyDirty = false;
  pf.__legacyOwn = {
    script: !!(typeof pf.scriptText === 'string' && pf.scriptText.trim()),
    char: !!(Array.isArray(pf.charPrompts) && pf.charPrompts.length),
    storyboard: !!(Array.isArray(pf.storyboard) && pf.storyboard.length),
    keyframe: !!(Array.isArray(pf.keyframes) && pf.keyframes.length),
    shot: !!(Array.isArray(pf.shotPrompts) && pf.shotPrompts.length),
    sound: !!(pf.soundBgm || (Array.isArray(pf.soundCues) && pf.soundCues.length))
  };
  pf.__hadLegacyText = !!(pf.__legacyOwn.script || pf.globalStyle || pf.__legacyOwn.char || pf.__legacyOwn.storyboard || pf.__legacyOwn.keyframe || pf.__legacyOwn.shot || pf.__legacyOwn.sound);
});

function flow7NormalizeView(view) {
  if (FLOW7_OLD_VIEW_MAP[view]) return FLOW7_OLD_VIEW_MAP[view];
  if (view === 'fs-home') return view;
  if (FLOW7_ORDER.some(function (k) { return FLOW7_META[k].view === view; })) return view;
  return 'fs-home';
}
function flow7StageOfView(view) {
  const v = flow7NormalizeView(view);
  for (let i = 0; i < FLOW7_ORDER.length; i++) if (FLOW7_META[FLOW7_ORDER[i]].view === v) return FLOW7_ORDER[i];
  return '';
}
const FLOW7_MIN_DURATION = 5;
const FLOW7_MAX_DURATION = 60;
const FLOW7_DEFAULT_DURATION = 30;
function flow7NormDuration(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return FLOW7_DEFAULT_DURATION;
  return Math.min(FLOW7_MAX_DURATION, Math.max(FLOW7_MIN_DURATION, n));
}
function flow7Duration(f) { return flow7NormDuration(f && f.duration); }
function flow7StoryboardTotalSec(shots) {
  let sum = 0;
  (shots || []).forEach(function (r) {
    const m = String(r && r.dur || '').match(/\d+(?:\.\d+)?/);
    if (m) sum += Number(m[0]);
  });
  return Math.round(sum * 10) / 10;
}

function flow7State() {
  const p = curP();
  if (!p) return null;
  let f = flow7ByProject[p.id];
  if (!f) {
    f = flow7ByProject[p.id] = {
      rootDir: p.dir || '',
      idea: '', duration: FLOW7_DEFAULT_DURATION, scriptText: '', globalStyle: '', styleHint: '', aspect: '16:9', characters: [],
      charPrompts: [], storyboard: [], keyframes: [], shotPrompts: [], shotDone: {},
      charImages: [], keyframeImages: [], shotVideos: [], soundFiles: [], finalVideos: [],
      soundBgm: '', soundCues: [],
      done: flow7DoneSeed(false),
      ver: flow7VerSeed(1),
      builtVer: flow7VerSeed(0),
      busy: '', busyStage: '', busyText: '', error: '', errorStage: '', hydrated: false, diskLoaded: false, loadingDisk: false,
      scriptGeneratedOnce: false, sourceMapSlots: false,
      history: {}, historyLoaded: false, historyLoading: false, historyDirty: false, job: null
    };
  }
  if (typeof f.scriptText !== 'string') f.scriptText = '';
  if (typeof f.globalStyle !== 'string') f.globalStyle = '';
  if (typeof f.styleHint !== 'string') f.styleHint = '';
  if (!Array.isArray(f.charPrompts)) f.charPrompts = [];
  if (!Array.isArray(f.storyboard)) f.storyboard = [];
  if (!Array.isArray(f.keyframes)) f.keyframes = [];
  if (!Array.isArray(f.shotPrompts)) f.shotPrompts = [];
  if (typeof f.soundBgm !== 'string') f.soundBgm = '';
  if (!Array.isArray(f.soundCues)) f.soundCues = [];
  if (typeof f.historyLoaded !== 'boolean') f.historyLoaded = false;
  if (typeof f.historyLoading !== 'boolean') f.historyLoading = false;
  if (typeof f.historyDirty !== 'boolean') f.historyDirty = false;
  if (f.duration == null || !Number.isFinite(Number(f.duration))) f.duration = FLOW7_DEFAULT_DURATION;
  if (p.dir && f.rootDir !== p.dir) f.rootDir = p.dir;
  if (!f.mediaBindings || typeof f.mediaBindings !== 'object' || !Array.isArray(f.mediaBindings.items)) {
    f.mediaBindings = { version: 1, items: [], selected: {} };
  }
  if (!f.mediaBindings.selected) f.mediaBindings.selected = {};
  if (!f.shotMediaNotice || typeof f.shotMediaNotice !== 'object') f.shotMediaNotice = {};
  if (!f.mediaBusy || typeof f.mediaBusy !== 'object') f.mediaBusy = {};
  if (!f.history || typeof f.history !== 'object' || Array.isArray(f.history)) f.history = {};
  if (typeof f.shotFilter !== 'string') f.shotFilter = 'all';
  return f;
}
function flow7LabelNum(s) { return String(s == null ? '' : s).replace(/^镜头\s*/, '').replace(/^镜\s*/, '').trim(); }
function flow7ShotProgress(f) {
  const items = (f && f.shotPrompts) || [];
  const done = items.filter(function (it) { return !!(f.shotDone && f.shotDone[it.label]); }).length;
  return { done: done, total: items.length };
}
function flow7IsDone(stage, f) {
  if (!f) return false;
  if (stage === 'shot') {
    const items = f.shotPrompts || [];
    return items.length > 0 && items.every(function (it) { return !!(f.shotDone && f.shotDone[it.label]); });
  }
  return !!(f.done && f.done[stage]);
}
function flow7StaleOf(stage, f) {
  const up = FLOW7_UPSTREAM_MAP[stage];
  if (!up || !f || !f.builtVer || !f.builtVer[stage] || !f.ver) return false;
  return f.builtVer[stage] !== f.ver[up];
}

// True when the module already holds non-empty prompt/text content that auto-generation must never overwrite.
function flow7HasStageContent(stage, f) {
  if (!f) return false;
  if (stage === 'char') return (f.charPrompts || []).some(function (c) { return !!String(c.prompt || '').trim(); });
  if (stage === 'storyboard') return (f.storyboard || []).some(function (r) { return !!String(r.combined || '').trim(); });
  if (stage === 'keyframe') return (f.keyframes || []).some(function (k) { return !!String(k.prompt || '').trim(); });
  if (stage === 'shot') return (f.shotPrompts || []).some(function (s) { return !!String(s.prompt || '').trim(); });
  return false;
}

// Descriptor for regenerating ONE prompt/text item on its original upstream basis.
function flow7SingleTargetMeta(kind, key, f) {
  const k = key == null ? '' : String(key);
  if (!f) return null;
  if (kind === 'char') {
    const cp = (f.charPrompts || []).find(function (c) { return String(c.key) === k; });
    if (!cp) return null;
    const title = (cp.name && String(cp.name) !== String(cp.key)) ? String(cp.name) : ('角色' + k);
    const basisOk = !!String(f.scriptText || '').trim();
    return { kind, key: k, target: { kind: 'char', key: k, name: title }, stage: 'char', title, aria: '重新生成' + title + '的提示词',
      basisLabel: '当前剧本与全局风格', existing: cp.prompt, doneLocked: !!f.done.char, lockScope: 'module',
      basisOk, basisMsg: '请先在「剧本」模块完成剧本' };
  }
  if (kind === 'charGlobal') {
    const basisOk = !!String(f.scriptText || '').trim();
    return { kind, key: '', target: { kind: 'charGlobal' }, stage: 'storyboard', title: TERMS.product.globalStyle, aria: '按要求改写' + TERMS.product.globalStyle,
      basisLabel: '当前剧本与角色提示词', existing: f.globalStyle, doneLocked: !!f.done.storyboard, lockScope: 'module',
      basisOk, basisMsg: '请先在「剧本」模块完成剧本' };
  }
  if (kind === 'storyboard') {
    const row = (f.storyboard || []).find(function (r) { return String(r.label) === k; });
    if (!row) return null;
    const basisOk = !!String(f.scriptText || '').trim() && (f.charPrompts || []).length > 0;
    return { kind, key: k, target: { kind: 'storyboard', label: k }, stage: 'storyboard', title: '镜头 ' + k + ' 脚本内容', aria: '重新生成镜头' + k + '的脚本内容',
      basisLabel: '当前剧本与角色提示词', existing: row.combined, doneLocked: !!f.done.storyboard, lockScope: 'module',
      basisOk, basisMsg: '请先完成剧本与角色，再重新生成脚本' };
  }
  if (kind === 'keyframe') {
    const kf = (f.keyframes || []).find(function (x) { return String(x.label) === k; });
    if (!kf) return null;
    const basisOk = (f.storyboard || []).length > 0;
    return { kind, key: k, target: { kind: 'keyframe', label: k }, stage: 'keyframe', title: '镜头 ' + k + ' 首帧提示词', aria: '重新生成镜头' + k + '的首帧提示词',
      basisLabel: '当前脚本、角色提示词与全局风格', existing: kf.prompt, doneLocked: !!f.done.keyframe, lockScope: 'module',
      basisOk, basisMsg: '请先在「脚本」模块完成脚本' };
  }
  if (kind === 'keyframeLast') {
    const kf = (f.keyframes || []).find(function (x) { return String(x.label) === k; });
    if (!kf) return null;
    const basisOk = (f.storyboard || []).length > 0;
    return { kind, key: k, target: { kind: 'keyframeLast', label: k }, stage: 'keyframe', title: '镜头 ' + k + ' 尾帧提示词', aria: '重新生成镜头' + k + '的尾帧提示词',
      basisLabel: '当前脚本、现有首帧提示词与全局风格', existing: kf.lastPrompt || '', doneLocked: !!f.done.keyframe, lockScope: 'module',
      basisOk, basisMsg: '请先在「脚本」模块完成脚本' };
  }
  if (kind === 'shot') {
    const sp = (f.shotPrompts || []).find(function (x) { return String(x.label) === k; });
    if (!sp) return null;
    const basisOk = (f.storyboard || []).length > 0;
    return { kind, key: k, target: { kind: 'shot', label: k }, stage: 'shot', title: '镜头 ' + k + ' 分镜提示词', aria: '重新生成镜头' + k + '的分镜提示词',
      basisLabel: '当前脚本与关键帧提示词', existing: sp.prompt, doneLocked: !!(f.shotDone && f.shotDone[k]), lockScope: 'shot',
      basisOk, basisMsg: '请先在「脚本」模块完成脚本并生成关键帧提示词' };
  }
  if (kind === 'soundBgm') {
    const basisOk = (f.storyboard || []).length > 0;
    return { kind, key: '', target: { kind: 'soundBgm' }, stage: 'sound', title: '整体背景音乐（BGM）建议', aria: '重新生成整体背景音乐建议',
      basisLabel: '当前剧本与分镜脚本', existing: f.soundBgm, doneLocked: !!f.done.sound, lockScope: 'module',
      basisOk, basisMsg: '请先完成脚本后再生成声音建议' };
  }
  if (kind === 'soundCue') {
    const cue = (f.soundCues || []).find(function (c) { return String(c.label) === k; });
    if (!cue) return null;
    const basisOk = (f.storyboard || []).length > 0;
    return { kind, key: k, target: { kind: 'soundCue', label: k }, stage: 'sound', title: '镜头 ' + k + ' 音效建议', aria: '重新生成镜头' + k + '的音效建议',
      basisLabel: '当前剧本与分镜脚本', existing: cue.sfx, doneLocked: !!f.done.sound, lockScope: 'module',
      basisOk, basisMsg: '请先完成脚本后再生成声音建议' };
  }
  return null;
}

function f7ItemRegenBtn(kind, key, f) {
  const m = flow7SingleTargetMeta(kind, key, f);
  if (!m) return '';
  const dis = (flow7StageBusy(f, m.stage) || (!!f.busy && (!f.busyStage || f.busyStage === m.stage))) || !m.basisOk;
  const title = !m.basisOk ? m.basisMsg
    : ('基于当前内容改写这一条，可补充要求或选择局部润色、扩写、压缩；其他条目不变（依据：' + m.basisLabel + '）');
  return '<button type="button" class="btn btn-sm f7-item-regen-btn" data-act="f7-regen-item" data-f7-kind="' + esc(kind) + '" data-f7-key="' + esc(m.key) + '" aria-label="按要求改写' + esc(m.title) + '" title="' + esc(title) + '"' + (dis ? ' disabled' : '') + '>' + ic('spark') + ' 按要求改写</button>';
}

function flow7RevisionExisting(kind, key, f) {
  if (kind === 'keyframe') {
    const row = (f.keyframes || []).find(function (x) { return String(x.label) === String(key); }) || {};
    return '首帧提示词（本次改写目标）：\n' + String(row.prompt || '') + '\n\n现有尾帧提示词（仅供衔接参考，本次不改动）：\n' + (String(row.lastPrompt || '').trim() ? String(row.lastPrompt) : '（空）');
  }
  if (kind === 'storyboard') {
    const row = (f.storyboard || []).find(function (x) { return String(x.label) === String(key); }) || {};
    return '建议时长（秒）：' + String(row.dur || '') + '\n\n画面脚本（景别与运镜 / 画面动作 / 转场，本次改写目标）：\n' + String(row.combined || '') + '\n\n音乐与音效（本次保持不变）：\n' + (String(row.sound || '').trim() ? String(row.sound) : '（空）') + '\n\n剪映切镜建议（本次保持不变）：\n' + (String(row.jianyingTransition || '').trim() ? String(row.jianyingTransition) : '（空）');
  }
  const m = flow7SingleTargetMeta(kind, key, f);
  return m ? String(m.existing || '') : '';
}

// Pure target text sent to the model as revision.existing (never the display-labelled preview above).
function flow7RevisionTargetText(kind, key, f) {
  const m = flow7SingleTargetMeta(kind, key, f);
  return m ? String(m.existing || '') : '';
}

// Keyframe history uses distinct itemKeys per slot ('<label>:first' / '<label>:last')
// so first-frame and last-frame snapshots never share a bucket. Legacy plain-label
// keyframe buckets ('keyframe|1') mixed both fields and are refused for auto-restore.
function flow7KeyframeSlotFromItemKey(itemKey) {
  const s = String(itemKey == null ? '' : itemKey);
  if (s.slice(-6) === ':first') return { slot: 'first', label: s.slice(0, -6) };
  if (s.slice(-5) === ':last') return { slot: 'last', label: s.slice(0, -5) };
  return null;
}

// Capture ONLY the structured fields belonging to one history item (null when the
// target row/card does not exist, so callers can refuse to fake a restore).
function flow7CaptureItemFields(stage, itemKey, f) {
  if (!f || !itemKey) return null;
  if (stage === 'keyframe') {
    const parsed = flow7KeyframeSlotFromItemKey(itemKey);
    if (!parsed) return null;
    const kf = (f.keyframes || []).find(function (x) { return String(x.label) === String(parsed.label); });
    if (!kf) return null;
    return parsed.slot === 'first' ? { prompt: String(kf.prompt || '') } : { lastPrompt: String(kf.lastPrompt || '') };
  }
  if (stage === 'char') {
    const cp = (f.charPrompts || []).find(function (c) { return String(c.key) === String(itemKey); });
    return cp ? { prompt: String(cp.prompt || '') } : null;
  }
  if (stage === 'storyboard') {
    if (String(itemKey) === 'global') return { globalStyle: String(f.globalStyle || '') };
    const row = (f.storyboard || []).find(function (r) { return String(r.label) === String(itemKey); });
    return row ? { dur: String(row.dur || ''), combined: String(row.combined || ''), sound: String(row.sound || ''), jianyingTransition: String(row.jianyingTransition || '') } : null;
  }
  if (stage === 'shot') {
    const sp = (f.shotPrompts || []).find(function (s) { return String(s.label) === String(itemKey); });
    return sp ? { prompt: String(sp.prompt || '') } : null;
  }
  if (stage === 'sound') {
    if (String(itemKey) === 'bgm') return { bgm: String(f.soundBgm || '') };
    const cue = (f.soundCues || []).find(function (c) { return String(c.label) === String(itemKey); });
    return cue ? { sfx: String(cue.sfx || '') } : null;
  }
  return null;
}

// Plain text of an item snapshot for line-diff display and the legacy itemText field.
function flow7ItemFieldsDisplayText(stage, itemKey, fields) {
  if (!fields || typeof fields !== 'object') return '';
  if (stage === 'keyframe') {
    const parsed = flow7KeyframeSlotFromItemKey(itemKey);
    if (parsed && parsed.slot === 'last') return String(fields.lastPrompt || '');
    return String(fields.prompt || '');
  }
  if (stage === 'char' || stage === 'shot') return String(fields.prompt || '');
  if (stage === 'storyboard') return String(itemKey) === 'global' ? String(fields.globalStyle || '') : String(fields.combined || '');
  if (stage === 'sound') return String(itemKey) === 'bgm' ? String(fields.bgm || '') : String(fields.sfx || '');
  return '';
}

// Apply structured fields to ONE item only. Missing keys are left untouched
// (never overwritten with ''). Returns false without mutating anything when the
// target item or the primary field is missing.
function flow7ApplyItemFields(stage, itemKey, fields, f) {
  if (!f || !itemKey || !fields || typeof fields !== 'object') return false;
  const has = function (k) { return fields[k] !== undefined && fields[k] !== null && typeof fields[k] === 'string'; };
  if (stage === 'keyframe') {
    const parsed = flow7KeyframeSlotFromItemKey(itemKey);
    if (!parsed) return false;
    const kf = (f.keyframes || []).find(function (x) { return String(x.label) === String(parsed.label); });
    if (!kf) return false;
    if (parsed.slot === 'first') { if (!has('prompt')) return false; kf.prompt = fields.prompt; }
    else { if (!has('lastPrompt')) return false; kf.lastPrompt = fields.lastPrompt; }
    kf.edited = true;
    return true;
  }
  if (stage === 'char') {
    const cp = (f.charPrompts || []).find(function (c) { return String(c.key) === String(itemKey); });
    if (!cp || !has('prompt')) return false;
    cp.prompt = fields.prompt; cp.edited = true; return true;
  }
  if (stage === 'storyboard') {
    if (String(itemKey) === 'global') {
      if (!has('globalStyle')) return false;
      f.globalStyle = fields.globalStyle; return true;
    }
    const row = (f.storyboard || []).find(function (r) { return String(r.label) === String(itemKey); });
    if (!row || !has('combined')) return false;
    row.combined = fields.combined;
    if (has('dur')) row.dur = fields.dur;
    if (has('sound')) row.sound = fields.sound;
    if (has('jianyingTransition')) row.jianyingTransition = fields.jianyingTransition;
    row.edited = true;
    return true;
  }
  if (stage === 'shot') {
    const sp = (f.shotPrompts || []).find(function (s) { return String(s.label) === String(itemKey); });
    if (!sp || !has('prompt')) return false;
    sp.prompt = fields.prompt; sp.edited = true; return true;
  }
  if (stage === 'sound') {
    if (String(itemKey) === 'bgm') { if (!has('bgm')) return false; f.soundBgm = fields.bgm; return true; }
    const cue = (f.soundCues || []).find(function (c) { return String(c.label) === String(itemKey); });
    if (!cue || !has('sfx')) return false;
    cue.sfx = fields.sfx; return true;
  }
  return false;
}

// ---------------- Disk load / save ----------------
