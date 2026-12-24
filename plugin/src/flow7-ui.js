// ============================================================================
// 7-module pipeline UI: 剧本 → 角色 → 脚本 → 关键帧 → 分镜 → 声音 → 成品
// Runs inside bootWorkbench(root, bridge, initial) scope.
// ============================================================================
const FLOW7_ORDER = ['script', 'char', 'storyboard', 'keyframe', 'shot', 'sound', 'final'];
const FLOW7_META = {
  script: { view: 'fs-script', name: '剧本', dir: '01.剧本', file: '剧本.md', icon: 'script' },
  char: { view: 'fs-char', name: '角色', dir: '02.角色', file: '角色提示词.md', icon: 'users' },
  storyboard: { view: 'fs-storyboard', name: '脚本', dir: '03.脚本', file: '分镜脚本.md', icon: 'board' },
  keyframe: { view: 'fs-keyframe', name: '关键帧', dir: '04.关键帧', file: '关键帧提示词.md', icon: 'image' },
  shot: { view: 'fs-shot', name: '分镜', dir: '05.分镜', file: '分镜提示词.md', icon: 'film' },
  sound: { view: 'fs-sound', name: '声音', dir: '06.声音', file: '声音方案.md', icon: 'audio' },
  final: { view: 'fs-final', name: '成品', dir: '07.成品', file: null, icon: 'clapper' }
};
const FLOW7_OLD_VIEW_MAP = { board: 'fs-shot', script: 'fs-script', assets: 'fs-char', studio: 'fs-keyframe', compose: 'fs-sound' };
const FLOW7_TODO_HINT = {
  script: '输入描述生成剧本，可直接手改；定稿后若角色为空则自动生成（已有内容不覆盖）',
  char: '复制提示词去外部平台生图，图片直接拖到角色卡或点「导入图片」即可；定稿后若脚本为空则自动生成',
  storyboard: '生成全局风格与画幅定调 + 分镜脚本表，可直接修改；定稿后若关键帧为空则自动生成（已有内容不覆盖）',
  keyframe: '图片直接拖到首帧/尾帧槽位、点导入或 Ctrl+V 粘贴，由插件自动落盘；定稿后生成镜头提示词',
  shot: '视频提示词已按每镜槽位参考图自动适配写法，一键复制去即梦；每个镜头单独定稿，全部定稿后本模块变绿',
  sound: '生成可直接复制去 AI 音乐/音效工具的整体 BGM 与逐镜音效提示词；确认后定稿',
  final: '剪映等工具导出的成片可直接拖入或导入到 07.成品，在这里带声播放验收后确认定稿'
};
const FLOW7_BUSY_TEXT = {
  script: '正在调用模型生成剧本…（通常 10–60 秒，请稍候）',
  char: '正在调用模型生成角色提示词…（通常 10–60 秒，请稍候）',
  storyboard: '正在调用模型生成分镜脚本…（通常 20–90 秒，请稍候）',
  keyframe: '正在调用模型生成关键帧提示词…（通常 20–90 秒，请稍候）',
  shot: '正在调用模型生成各镜头分镜提示词…（通常 20–90 秒，请稍候）',
  sound: '正在调用模型生成声音建议…（通常 10–40 秒，请稍候）'
};
const FLOW7_DONE_TEXT = {
  script: '已生成剧本草稿，可自行修改后点「剧本定稿」',
  char: '已生成角色提示词草稿',
  storyboard: '已生成分镜脚本草稿，可修改后定稿',
  keyframe: '已生成关键帧提示词草稿',
  shot: '已生成各镜头分镜提示词草稿，请逐镜检查并定稿',
  sound: '已生成声音建议草稿'
};
const FLOW7_CONFIRM_BUSY = {
  script: '正在保存剧本定稿并生成角色提示词…（通常 10–60 秒）',
  char: '正在保存角色定稿并生成脚本…（通常 20–90 秒）',
  storyboard: '正在保存脚本定稿并生成关键帧提示词…（通常 20–90 秒）',
  keyframe: '正在保存关键帧定稿并生成分镜提示词…（通常 20–90 秒）',
  sound: '正在保存声音方案定稿…',
  final: '正在保存成片确认…'
};
const FLOW7_CONFIRM_DONE = {
  script: '剧本已定稿，已自动生成角色提示词 → 去「角色」模块查看',
  char: '角色已定稿，已自动生成脚本 → 去「脚本」模块查看',
  storyboard: '脚本已定稿，已自动生成关键帧提示词 → 去「关键帧」模块查看',
  keyframe: '关键帧提示词已定稿，已自动生成分镜提示词 → 去「分镜」模块查看',
  shot: '分镜提示词已定稿',
  sound: '声音方案已定稿',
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
});

function flow7NormalizeView(view) {
  if (FLOW7_OLD_VIEW_MAP[view]) return FLOW7_OLD_VIEW_MAP[view];
  if (FLOW7_ORDER.some(function (k) { return FLOW7_META[k].view === view; })) return view;
  return 'fs-script';
}
function flow7StageOfView(view) {
  const v = flow7NormalizeView(view);
  for (let i = 0; i < FLOW7_ORDER.length; i++) if (FLOW7_META[FLOW7_ORDER[i]].view === v) return FLOW7_ORDER[i];
  return 'script';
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
      done: { script: false, char: false, storyboard: false, keyframe: false, shot: false, sound: false, final: false },
      ver: { script: 1, char: 1, storyboard: 1, keyframe: 1 },
      builtVer: { char: 0, storyboard: 0, keyframe: 0, shot: 0 },
      busy: '', busyStage: '', busyText: '', error: '', errorStage: '', hydrated: false, diskLoaded: false, loadingDisk: false,
      scriptGeneratedOnce: false, sourceMapSlots: false
    };
  }
  if (f.duration == null || !Number.isFinite(Number(f.duration))) f.duration = FLOW7_DEFAULT_DURATION;
  if (p.dir && f.rootDir !== p.dir) f.rootDir = p.dir;
  if (!f.mediaBindings || typeof f.mediaBindings !== 'object' || !Array.isArray(f.mediaBindings.items)) {
    f.mediaBindings = { version: 1, items: [], selected: {} };
  }
  if (!f.mediaBindings.selected) f.mediaBindings.selected = {};
  if (!f.shotMediaNotice || typeof f.shotMediaNotice !== 'object') f.shotMediaNotice = {};
  if (!f.mediaBusy || typeof f.mediaBusy !== 'object') f.mediaBusy = {};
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
  const up = { char: 'script', storyboard: 'char', keyframe: 'storyboard', shot: 'keyframe' }[stage];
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
    return { kind, key: '', target: { kind: 'charGlobal' }, stage: 'storyboard', title: '全局风格与画幅定调', aria: '重新生成全局风格与画幅定调',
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
  const dis = !!f.busy || !m.basisOk;
  const title = !m.basisOk ? m.basisMsg
    : (m.doneLocked ? ('当前已定稿；点击弹确认后重新生成并恢复为未定稿（依据：' + m.basisLabel + '）')
      : ('依据' + m.basisLabel + '重新生成这一条，只替换本条，其他条目不变'));
  return '<button type="button" class="btn btn-sm f7-item-regen-btn" data-act="f7-regen-item" data-f7-kind="' + esc(kind) + '" data-f7-key="' + esc(m.key) + '" aria-label="' + esc(m.aria) + '" title="' + esc(title) + '"' + (dis ? ' disabled' : '') + '>' + ic('refresh') + ' 重新生成</button>';
}

// ---------------- Disk load / save ----------------
function flow7PayloadFor(stage, f) {
  if (stage === 'script') return { scriptText: f.scriptText };
  if (stage === 'char') return { items: f.charPrompts };
  if (stage === 'storyboard') return { globalStyle: f.globalStyle, aspect: f.aspect, shots: f.storyboard };
  if (stage === 'keyframe') return { items: f.keyframes };
  if (stage === 'shot') return { items: f.shotPrompts };
  if (stage === 'sound') return { bgm: f.soundBgm, cues: f.soundCues };
  return null;
}
function flow7WriteToDisk(stage, quiet) {
  const f = flow7State(); const p = curP();
  const payload = flow7PayloadFor(stage, f);
  if (!f || !p || !payload) return Promise.resolve({ ok: false, error: '当前没有可保存的项目内容' });
  return fetch('/video-workbench/api/flow7/write', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rootDir: f.rootDir, fileKey: stage, payload: payload })
  }).then(function (r) {
    return r.text().then(function (text) {
      let j = null;
      try { j = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON error page */ }
      if (j && typeof j === 'object' && j.error) return { ok: !!(r.ok && j.ok), error: String(j.error), httpStatus: r.status };
      if (r.ok && j && j.ok) return { ok: true, httpStatus: r.status };
      return { ok: false, httpStatus: r.status, error: 'HTTP ' + r.status + (r.status === 404 || r.status === 405 ? '（保存接口不可用：插件后端可能尚未加载最新版本，请重载插件或重启 DSH）' : '') };
    });
  }).then(function (res) {
    if (!res.ok && !quiet) toast('写入文件夹失败：' + (res.error || '未知错误'), 'warn');
    return res;
  }).catch(function (err) {
    const msg = '网络异常（' + String(err && err.message || err) + '）';
    if (!quiet) toast('写入文件夹失败：' + msg, 'warn');
    return { ok: false, error: msg };
  });
}
function flow7SaveFailText(stage, res) {
  const meta = FLOW7_META[stage];
  return '保存「' + ((meta && meta.name) || stage) + '」到项目文件夹失败：' + ((res && res.error) || '未知错误');
}
function flow7SaveGenerated(stage, f) {
  return flow7WriteToDisk(stage, true).then(function (wr) {
    if (!wr.ok) { f.error = '草稿已生成，但写入项目文件夹失败：' + (wr.error || '未知错误'); f.errorStage = stage; renderAll(); }
    return wr;
  });
}
function flow7ScheduleSave(stage) {
  const p = curP(); if (!p) return;
  const key = p.id + ':' + stage;
  if (flow7SaveTimers[key]) clearTimeout(flow7SaveTimers[key]);
  flow7SaveTimers[key] = setTimeout(function () {
    flow7SaveTimers[key] = null;
    flow7WriteToDisk(stage, true).then(function (wr) {
      if (wr.ok) return;
      const f = flow7State();
      if (f) { f.error = '自动保存草稿到项目文件夹失败：' + (wr.error || '未知错误'); f.errorStage = stage; renderAll(); }
    });
  }, 800);
}
function flow7CallGenerate(stage, data) {
  const f = flow7State();
  const payloadData = Object.assign({}, data || {});
  if (stage === 'shot' && f && curP() && !payloadData.shotRefs) {
    const p = curP();
    const rows = (f.storyboard && f.storyboard.length ? f.storyboard : (f.shotPrompts || []));
    payloadData.shotRefs = rows.map(function (r) {
      const lbl = String(r.label);
      const st = flow7KfSlotState(f, p, lbl);
      const hf = !!(st && st.first && !st.firstIsProto);
      const hl = !!(st && st.last && !st.lastIsProto);
      const rc = st && Array.isArray(st.refs) ? st.refs.filter(function (im) { return im && !im.proto && !im.offDisk; }).length : 0;
      return { label: lbl, hasFirst: hf, hasLast: hl, refCount: rc };
    });
  }
  return fetch('/video-workbench/api/flow7/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ stage: stage, data: payloadData })
  }).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (j) {
      return { ok: r.ok && j && j.ok, result: j && j.result, promptMeta: j && j.promptMeta, error: (j && j.error) || ('HTTP ' + r.status) };
    });
  });
}
function flow7ShotRowFromPrototype(s, i) {
  const label = String(s.label || s.num || (i + 1));
  const dur = String(s.dur || Math.round(s.actualDur || 5));
  return {
    label: label, dur: dur,
    combined: '景别与运镜：' + (s.shotSize || '待填写') + (s.camera ? '，' + s.camera : '') + '\n画面与角色动作：' + (s.desc || '') + '\n转场：' + (s.transition || '硬切'),
    sound: s.sound || s.line || ''
  };
}
function flow7ApplyMediaArrays(f, m) {
  if (!m) return;
  f.charImages = Array.isArray(m.charImages) ? m.charImages : [];
  f.keyframeImages = Array.isArray(m.keyframeImages) ? m.keyframeImages : [];
  f.shotVideos = Array.isArray(m.shotVideos) ? m.shotVideos : [];
  f.soundFiles = Array.isArray(m.soundFiles) ? m.soundFiles : [];
  f.finalVideos = Array.isArray(m.finalVideos) ? m.finalVideos : [];
}
function flow7MediaSignature(f) {
  const pack = (arr) => (arr || []).map(function (x) { return [x.rel || x.name, x.size || 0, x.mtimeMs || 0]; });
  const mb = flow7Manifest(f);
  return JSON.stringify([pack(f.charImages), pack(f.keyframeImages), pack(f.shotVideos), pack(f.soundFiles), pack(f.finalVideos), mb.items.length, mb.selected]);
}
function flow7LoadDisk(opts) {
  const force = !!(opts && opts.force);
  const auto = !!(opts && opts.auto);
  const f = flow7State(); const p = curP();
  if (!f || !p) return;
  if (f.loadingDisk && !force) return Promise.resolve(false);
  if (!f.rootDir) return Promise.resolve(false);
  f.loadingDisk = true;
  const pid = p.id;
  return fetch('/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent(f.rootDir), { cache: 'no-store' })
    .then(function (res) { return res.json().catch(function () { return null; }); })
    .then(function (data) {
      f.loadingDisk = false; f.diskLoaded = true;
      if (!data || !data.ok) {
        if (force) toast('读取项目文件夹失败：' + ((data && data.error) || '未知错误'), 'warn');
        return false;
      }
      if (!curP() || curP().id !== pid) return false;
      const prevSig = flow7MediaSignature(f);
      const prevIbSig = flow7InboxListSig();
      const t = data.text || {}; const m = data.media || {};
      flow7ApplyMediaArrays(f, m);
      if (data.mediaBindings && Array.isArray(data.mediaBindings.items)) f.mediaBindings = data.mediaBindings;
      if (data.folderId) f.folderId = data.folderId;
      if (Array.isArray(data.inboxFiles)) {
        f.inboxFiles = data.inboxFiles;
        flow7SyncInboxFromServer(data.inboxFiles, f.mediaBindings || {});
      }
      f.legacyFileName = (data.files && data.files.legacyFileName) || '';
      const fill = !f.hydrated || force;
      if (!f.hydrated) {
        f.hydrated = true;
        // First hydration: never clobber text already persisted in plugin state; fill empty fields from disk/legacy
        if (!f.scriptText && t.scriptText) f.scriptText = t.scriptText;
        if (!f.scriptText) f.scriptText = p.scriptText || '';
        if (t.globalStyle && !f.globalStyle) f.globalStyle = t.globalStyle;
        if (t.aspect) f.aspect = t.aspect;
        if (Array.isArray(t.charItems) && t.charItems.length && !f.charPrompts.length) {
          f.charPrompts = t.charItems.map(function (it) { return { key: it.key, name: it.name, prompt: it.prompt, edited: false }; });
        }
        if (!f.storyboard.length) {
          if (Array.isArray(t.storyboardShots) && t.storyboardShots.length) f.storyboard = t.storyboardShots;
          else if (p.shots && p.shots.length) f.storyboard = p.shots.map(flow7ShotRowFromPrototype);
        }
        if (Array.isArray(t.keyframes) && t.keyframes.length && !f.keyframes.length) f.keyframes = t.keyframes;
        if (Array.isArray(t.shotPrompts) && t.shotPrompts.length && !f.shotPrompts.length) f.shotPrompts = t.shotPrompts;
        if (t.soundBgm) f.soundBgm = t.soundBgm;
        if (Array.isArray(t.soundCues) && t.soundCues.length && !f.soundCues.length) f.soundCues = t.soundCues;
      } else if (fill) {
        if (!f.scriptText && t.scriptText) f.scriptText = t.scriptText;
        if (!f.globalStyle && t.globalStyle) f.globalStyle = t.globalStyle;
        if (!f.charPrompts.length && Array.isArray(t.charItems)) f.charPrompts = t.charItems;
        if (!f.keyframes.length && Array.isArray(t.keyframes)) f.keyframes = t.keyframes;
        if (!f.shotPrompts.length && Array.isArray(t.shotPrompts)) f.shotPrompts = t.shotPrompts;
        if (!f.soundBgm && t.soundBgm) f.soundBgm = t.soundBgm;
        if (!f.soundCues.length && Array.isArray(t.soundCues)) f.soundCues = t.soundCues;
      }
      if (auto && prevSig === flow7MediaSignature(f)) {
        flow7RenderInboxBadge();
        if (flow7Inbox.open && prevIbSig !== flow7InboxListSig()) flow7RenderInbox();
        return true;
      }
      if (auto && root.__vsFileDragOver) return true;
      if (force) toast('已重新扫描项目文件夹：图片 / 视频 / 音频素材已更新', 'refresh');
      renderAll();
      flow7RenderInboxBadge();
      return true;
    })
    .catch(function () { f.loadingDisk = false; if (force) toast('读取项目文件夹失败：网络异常', 'warn'); return false; });
}
function flow7EnsureLoaded() {
  const f = flow7State();
  if (!f) return;
  if (f.hydrated || f.loadingDisk) return;
  flow7LoadDisk({ force: false });
}

// ---------------- Clipboard fast copy button ----------------
function flow7CopyText(text) {
  const s = String(text == null ? '' : text);
  if (!s.trim()) { toast('没有可复制的内容', 'info'); return; }
  const done = function () { toast('已复制到剪贴板，可直接粘贴到外部平台', 'check'); };
  const fallback = function () {
    try {
      const ta = document.createElement('textarea');
      ta.value = s;
      ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      (root || document.body).appendChild(ta);
      ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) done(); else toast('复制失败，请手动选中文字按 Ctrl+C', 'warn');
    } catch (e) { toast('复制失败，请手动选中文字按 Ctrl+C', 'warn'); }
  };
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(s).then(done).catch(fallback);
  } else fallback();
}
function flow7StoryboardAllText(f) {
  return (f.storyboard || []).map(function (r) {
    return '镜头' + r.label + '（建议 ' + (r.dur || '5') + 's）\n' + String(r.combined || '').trim();
  }).join('\n\n');
}
function flow7SoundAllText(f) {
  const lines = ['【整体背景音乐建议】', String(f.soundBgm || '').trim(), ''];
  (f.soundCues || []).forEach(function (c) {
    lines.push('【镜头 ' + c.label + ' · 音效建议】', String(c.sfx || '').trim(), '');
  });
  return lines.join('\n').trim();
}
function flow7CopyPayload(f, key) {
  const k = String(key || '');
  if (k === 'script') return f.scriptText;
  if (k === 'global') return '画幅：' + (f.aspect || '16:9') + '\n' + (f.globalStyle || '');
  if (k.indexOf('char:') === 0) {
    const cp = (f.charPrompts || []).find(function (c) { return String(c.key) === k.slice(5); });
    return cp ? cp.prompt : '';
  }
  if (k === 'storyboard-all') return flow7StoryboardAllText(f);
  if (k.indexOf('storyboard:') === 0) {
    const r = (f.storyboard || []).find(function (x) { return String(x.label) === k.slice(11); });
    return r ? r.combined : '';
  }
  if (k === 'keyframes-all') {
    return (f.keyframes || []).map(function (it) {
      const lp = String(it.lastPrompt || '').trim();
      return '镜头' + it.label + '\n' + String(it.prompt || '').trim() + (lp ? '\n\n【尾帧提示词】\n' + lp : '');
    }).join('\n\n');
  }
  if (k.indexOf('keyframe:') === 0) {
    const it = (f.keyframes || []).find(function (x) { return String(x.label) === k.slice(9); });
    return it ? it.prompt : '';
  }
  if (k.indexOf('keyframe-last:') === 0) {
    const it = (f.keyframes || []).find(function (x) { return String(x.label) === k.slice(14); });
    return it ? (it.lastPrompt || '') : '';
  }
  if (k === 'shots-all') return (f.shotPrompts || []).map(function (it) { return '镜头' + it.label + '\n' + it.prompt; }).join('\n\n');
  if (k.indexOf('shot:') === 0) {
    const it = (f.shotPrompts || []).find(function (x) { return String(x.label) === k.slice(5); });
    return it ? it.prompt : '';
  }
  if (k === 'sound-all') return flow7SoundAllText(f);
  if (k === 'sound-bgm') return f.soundBgm || '';
  if (k.indexOf('sound:') === 0) {
    const c = (f.soundCues || []).find(function (x) { return String(x.label) === k.slice(6); });
    return c ? c.sfx : '';
  }
  return '';
}

// ---------------- Media helpers (slot bindings + current version + disk fallback) ----------------
function flow7Manifest(f) {
  if (!f.mediaBindings || !Array.isArray(f.mediaBindings.items)) f.mediaBindings = { version: 1, items: [], selected: {} };
  if (!f.mediaBindings.selected) f.mediaBindings.selected = {};
  return f.mediaBindings;
}
function flow7SelectionKey(type, key, slot) { return String(type) + ':' + String(key) + ':' + String(slot); }
function flow7BoundItems(f, type, key, slot) {
  return flow7Manifest(f).items.filter(function (it) {
    return it.targetType === type && String(it.targetKey) === String(key) && (!slot || it.slot === slot);
  });
}
function flow7SelectedBound(f, type, key, slot) {
  const list = flow7BoundItems(f, type, key, slot);
  if (!list.length) return null;
  const selId = flow7Manifest(f).selected[flow7SelectionKey(type, key, slot)];
  return list.find(function (it) { return it.id === selId; }) || list[0];
}
function flow7MediaLookupUrl(f, im) {
  if (!im) return '';
  if (im.url) return im.url;
  const pools = [f.charImages, f.keyframeImages, f.shotVideos, f.soundFiles, f.finalVideos];
  for (let i = 0; i < pools.length; i++) {
    const hit = (pools[i] || []).find(function (x) { return x.rel === im.rel && x.url; });
    if (hit) return hit.url;
  }
  let fid = f.folderId || '';
  if (!fid) {
    for (let i = 0; i < pools.length; i++) {
      const sample = (pools[i] || [])[0];
      const m = sample && String(sample.url || '').match(/\/folder-media\/([^/]+)\//);
      if (m) { fid = m[1]; break; }
    }
  }
  if (fid && im.rel) {
    return '/video-workbench/folder-media/' + encodeURIComponent(fid) + '/' + String(im.rel).split('/').map(encodeURIComponent).join('/');
  }
  return '';
}
function flow7BoundView(f, im) {
  return {
    id: im.id, rel: im.rel, slot: im.slot, bound: true, offDisk: false,
    url: flow7MediaLookupUrl(f, im), name: im.name, size: im.size || 0,
    duration: im.duration || 0, width: im.width || 0, height: im.height || 0,
    sourceName: im.sourceName || ''
  };
}
function flow7DiskView(im) {
  return {
    id: '', rel: im.rel || '', slot: '', bound: false, offDisk: false,
    url: im.url, name: im.name, size: im.size || 0,
    duration: im.duration || 0, width: im.width || 0, height: im.height || 0,
    kindHint: im.kindHint || ''
  };
}
function flow7CharDiskMatch(im, cp) {
  const key = String(cp.key || '').toUpperCase();
  const name = String(cp.name || '').toUpperCase();
  const base = String(im.name || '').replace(/\.[^.]+$/, '').toUpperCase();
  if (name && name.length > 1 && base.indexOf(name) !== -1) return true;
  if (base.indexOf('角色' + key) !== -1) return true;
  const escKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^A-Z0-9])' + escKey + '([^A-Z0-9]|$)').test(base);
}
function flow7CharImagesFor(f, p, cp) {
  const key = String(cp.key);
  const bound = flow7BoundItems(f, 'char', key).map(function (im) { return flow7BoundView(f, im); });
  const seenRel = {};
  bound.forEach(function (im) { if (im.rel) seenRel[im.rel] = true; });
  const disk = (f.charImages || []).filter(function (im) {
    return !seenRel[im.rel] && flow7CharDiskMatch(im, cp);
  }).map(flow7DiskView);
  const out = bound.concat(disk);
  if (out.length) return out;
  if (p && Array.isArray(p.chars)) {
    const c = p.chars.find(function (x) { return String(x.id || '').toUpperCase() === String(cp.key || '').toUpperCase() || String(x.name || '').toUpperCase().indexOf(String(cp.key || '').toUpperCase()) !== -1; });
    if (c && c.img) return [{ url: mediaUrl(c.img), name: c.name || cp.name, offDisk: true, bound: false, proto: true }];
  }
  return [];
}
function flow7DiskKfForLabel(f, label) {
  const key = String(label);
  return (f.keyframeImages || []).filter(function (im) {
    const il = im.label != null ? String(im.label) : (im.shotNum != null ? String(im.shotNum) : '');
    return il === key;
  });
}
function flow7ProtoShot(f, p, label) {
  const key = String(label);
  const idx = (f.storyboard || []).findIndex(function (r) { return String(r.label) === key; });
  return p && Array.isArray(p.shots) ? (p.shots[idx >= 0 ? idx : Number(key) - 1] || null) : null;
}
function flow7KfSlotState(f, p, label) {
  const key = String(label);
  const firstVers = flow7BoundItems(f, 'keyframe', key, 'first').map(function (im) { return flow7BoundView(f, im); });
  const lastVers = flow7BoundItems(f, 'keyframe', key, 'last').map(function (im) { return flow7BoundView(f, im); });
  const refBinds = flow7BoundItems(f, 'keyframe', key, 'ref').map(function (im) { return flow7BoundView(f, im); });
  const boundRels = {};
  flow7BoundItems(f, 'keyframe', key).forEach(function (im) { boundRels[im.rel] = true; });
  const unbound = flow7DiskKfForLabel(f, key).filter(function (im) { return !boundRels[im.rel]; }).map(flow7DiskView);
  const selFirst = flow7SelectedBound(f, 'keyframe', key, 'first');
  const selLast = flow7SelectedBound(f, 'keyframe', key, 'last');
  const firstMain = firstVers.length ? (flow7BoundView(f, selFirst || flow7BoundItems(f, 'keyframe', key, 'first')[0]))
    : (unbound.find(function (x) { return x.kindHint === 'first'; }) || unbound[0] || null);
  const restUnbound = unbound.filter(function (x) { return !firstMain || x.rel !== firstMain.rel; });
  const lastMain = lastVers.length ? (flow7BoundView(f, selLast || flow7BoundItems(f, 'keyframe', key, 'last')[0]))
    : (restUnbound.find(function (x) { return x.kindHint === 'last'; }) || null);
  const restForRef = restUnbound.filter(function (x) { return !lastMain || x.rel !== lastMain.rel; });
  const ps = flow7ProtoShot(f, p, key);
  const protoFirst = (!firstMain && ps && (ps.kfFirst || ps.poster)) ? { url: mediaUrl(ps.kfFirst || ps.poster), name: '首帧参考 · ' + key, offDisk: true, proto: true } : null;
  const protoLast = (!lastMain && ps && ps.kfLast) ? { url: mediaUrl(ps.kfLast), name: '尾帧参考 · ' + key, offDisk: true, proto: true } : null;
  const refs = refBinds.concat(restForRef);
  return { first: firstMain || protoFirst, firstIsProto: !firstMain && !!protoFirst, last: lastMain || protoLast, lastIsProto: !lastMain && !!protoLast, refs: refs, firstVers: firstVers, lastVers: lastVers };
}
function flow7KeyframeImagesFor(f, p, label) {
  const st = flow7KfSlotState(f, p, label);
  const arr = [];
  const seen = {};
  [st.first, st.last].concat(st.refs).forEach(function (im) { if (im && im.url && !seen[im.url]) { seen[im.url] = true; arr.push(im); } });
  if (arr.length) return arr;
  const ps = flow7ProtoShot(f, p, label);
  if (ps) {
    if (ps.kfFirst) arr.push({ url: mediaUrl(ps.kfFirst), name: '首帧参考', offDisk: true });
    if (ps.kfLast) arr.push({ url: mediaUrl(ps.kfLast), name: '尾帧参考', offDisk: true });
    if (!arr.length && ps.poster) arr.push({ url: mediaUrl(ps.poster), name: '封面参考', offDisk: true });
  }
  return arr;
}
function flow7ShotState(f, p, label) {
  const key = String(label);
  const bound = flow7BoundItems(f, 'shot', key, 'video').map(function (im) { return flow7BoundView(f, im); });
  const boundRels = {};
  bound.forEach(function (v) { boundRels[v.rel] = true; });
  const unbound = (f.shotVideos || []).filter(function (im) {
    if (boundRels[im.rel]) return false;
    const il = im.label != null ? String(im.label) : (im.shotNum != null ? String(im.shotNum) : '');
    return il === key;
  }).map(flow7DiskView);
  const explicitSelId = flow7Manifest(f).selected[flow7SelectionKey('shot', key, 'video')];
  const explicitSel = explicitSelId ? bound.find(function (v) { return v.id === explicitSelId; }) : null;
  let selected = explicitSel || unbound[0] || bound[0] || null;
  if (!selected) {
    const ps = flow7ProtoShot(f, p, key);
    if (ps && ps.video) selected = { url: mediaUrl(ps.video), name: ps.video, offDisk: true, proto: true, bound: false };
  }
  return { selected: selected, versions: bound.concat(unbound), boundCount: bound.length };
}
function flow7ShotVideoFor(f, p, label) {
  const s = flow7ShotState(f, p, label).selected;
  return s && s.url ? { url: s.url, name: s.name, offDisk: !!s.offDisk } : null;
}
function flow7PosterFor(f, p, label) {
  const ims = flow7KeyframeImagesFor(f, p, label);
  if (ims.length) return ims[0].url;
  const ps = flow7ProtoShot(f, p, label);
  if (ps && ps.poster) return mediaUrl(ps.poster);
  return '';
}
function flow7FallbackFinalVideos(f, p) {
  if (f.finalVideos && f.finalVideos.length) return f.finalVideos;
  if (p && Array.isArray(p.outputs)) {
    return p.outputs.filter(function (o) { return o && o.video; }).map(function (o) {
      return { name: o.name || '成片', url: mediaUrl(o.video), size: o.size || 0, offDisk: true };
    });
  }
  return [];
}

// ---------------- HTML fragments ----------------
function f7ThumbHtml(url, name, title) {
  return '<button type="button" class="f7-thumb-btn" data-act="preview-img" data-src="' + esc(url) + '" data-title="' + esc(title || name || '图片预览') + '" title="点击放大查看图片">' +
    '<img class="f7-thumb" src="' + esc(url) + '" alt="' + esc(name || '') + '" loading="lazy"></button>';
}
function f7ImportRowHtml(targetType, targetKey, slot, kindLabel, hint) {
  return '<div class="f7-import-row">' +
    '<button type="button" class="btn btn-sm f7-import-btn" data-act="f7-pick-media" data-target-type="' + esc(targetType) + '" data-target-key="' + esc(targetKey) + '" data-slot="' + esc(slot) + '">' + ic('download') + ' 导入' + esc(kindLabel) + '</button>' +
    '<span class="f7-import-hint">' + esc(hint || '也可直接拖拽文件到这里，或点选卡片后 Ctrl+V 粘贴') + '</span></div>';
}
function f7BoundUnbindBtn(im) {
  return im && im.bound && im.id ? '<button type="button" class="f7-link-btn f7-unbind-btn" data-act="f7-unbind-media" data-media-id="' + esc(im.id) + '" title="解除绑定并移入「素材收件箱」（不删除文件）">解绑</button>' : '';
}
function f7KfSlotHtml(f, label, kind, st) {
  const isFirst = kind === 'first';
  const main = isFirst ? st.first : st.last;
  const isProto = isFirst ? st.firstIsProto : st.lastIsProto;
  const vers = isFirst ? st.firstVers : st.lastVers;
  const title = isFirst ? '首帧' : '尾帧';
  const selRec = flow7SelectedBound(f, 'keyframe', label, kind);
  const selId = selRec ? selRec.id : (vers[0] ? vers[0].id : '');
  let bodyHtml = '';
  if (main && main.url) {
    bodyHtml = '<div class="f7-slot-media">' + f7ThumbHtml(main.url, main.name, '镜头 ' + label + ' · ' + title + '（点击放大）') +
      '<div class="f7-slot-meta"><span>' + (main.bound ? (vers.length > 1 && main.id === selId ? '当前选用' : '已绑定') : (isProto ? '快照参考' : '目录识别')) + '</span>' + f7BoundUnbindBtn(main) + '</div></div>';
  } else {
    bodyHtml = '<div class="f7-slot-empty"><span>把图片拖到' + title + '框</span><small>自动复制进项目，无需改名搬目录</small></div>';
  }
  let versHtml = '';
  if (vers.length > 1) {
    versHtml = '<div class="f7-mini-vers">' + vers.map(function (v, i) {
      const on = v.id === (selId || (vers[0] && vers[0].id));
      return '<button type="button" class="f7-ver-chip' + (on ? ' active' : '') + '" data-act="f7-select-media" data-media-id="' + esc(v.id) + '" data-target-type="keyframe" data-target-key="' + esc(label) + '" data-slot="' + kind + '" title="选用 ' + esc(v.name) + '">第' + (i + 1) + '版' + (on ? ' · 当前' : '') + '</button>';
    }).join('') + '</div>';
  }
  return '<div class="f7-kf-slot f7-slot-' + kind + '" data-f7-slot="' + kind + '" data-drop-type="keyframe" data-drop-key="' + esc(label) + '" data-drop-slot="' + kind + '">' +
    '<div class="f7-slot-head"><span class="f7-slot-title">' + title + (kind === 'last' ? '<small>可选</small>' : '') + '</span>' +
    '<div><button type="button" class="f7-link-btn" data-act="f7-pick-media" data-target-type="keyframe" data-target-key="' + esc(label) + '" data-slot="' + kind + '" aria-label="导入镜头 ' + esc(label) + ' ' + title + '图片">导入</button></div></div>' +
    bodyHtml + versHtml + '</div>';
}
function f7KfRefsHtml(f, label, st) {
  if (!st.refs.length) return '';
  return '<div class="f7-kf-refs"><div class="f7-refs-label">参考 / 候选（' + st.refs.length + '）</div><div class="f7-ref-grid">' + st.refs.map(function (im) {
    return '<div class="f7-ref-item">' +
      f7ThumbHtml(im.url, im.name, '镜头 ' + label + ' · ' + im.name) +
      '<div class="f7-ref-acts">' +
        '<button type="button" class="f7-link-btn" data-act="f7-assign-media-slot" data-media-id="' + esc(im.id || '') + '" data-rel="' + esc(im.rel || '') + '" data-target-type="keyframe" data-target-key="' + esc(label) + '" data-slot="first">设首帧</button>' +
        '<button type="button" class="f7-link-btn" data-act="f7-assign-media-slot" data-media-id="' + esc(im.id || '') + '" data-rel="' + esc(im.rel || '') + '" data-target-type="keyframe" data-target-key="' + esc(label) + '" data-slot="last">设尾帧</button>' +
        (im.bound ? f7BoundUnbindBtn(im) : '') +
      '</div></div>';
  }).join('') + '</div></div>';
}
function f7ShotVersionsHtml(f, label, st) {
  const curName = st.selected && !st.selected.proto ? st.selected.name : '';
  let chips = '';
  if (st.versions.length) {
    chips = '<div class="f7-ver-chips" role="group" aria-label="镜头 ' + esc(label) + ' 视频版本">' + st.versions.map(function (v, i) {
      const active = st.selected && ((v.id && v.id === st.selected.id) || (v.rel && v.rel === st.selected.rel));
      return '<button type="button" class="f7-ver-chip' + (active ? ' active' : '') + '" data-act="f7-select-video" data-media-id="' + esc(v.id || '') + '" data-rel="' + esc(v.rel || '') + '" data-f7-label="' + esc(label) + '" title="' + esc(v.name) + '">v' + (i + 1) + (active ? ' · 当前' : '') + '</button>';
    }).join('') + '</div>';
  }
  return '<div class="f7-shot-versions">' + chips +
    '<div class="f7-ver-meta"><span>' + (curName ? ('当前选用：' + esc(curName)) : (st.selected ? '当前为参考预览片段' : '还没有选用视频')) + '</span>' + (st.selected ? f7BoundUnbindBtn(st.selected) : '') + '</div>' +
    (f.shotMediaNotice && f.shotMediaNotice[label] ? '<div class="f7-new-ver-note">' + ic('info') + ' 有新导入版本待审，未自动替换当前选用。<button type="button" class="f7-link-btn" data-act="f7-dismiss-shot-notice" data-f7-label="' + esc(label) + '">知道了</button></div>' : '') +
    '</div>';
}
function f7StatusHtml(stage, f, extraActionHtml) {
  const done = flow7IsDone(stage, f);
  const stale = flow7StaleOf(stage, f);
  const meta = FLOW7_META[stage];
  const busy = !!f.busy && (!f.busyStage || f.busyStage === stage);
  let stateText = done ? '已定稿' : '未定稿';
  let primaryBtn = '';
  const btnDis = busy ? ' disabled' : '';
  if (stage === 'final') {
    stateText = done ? '成片已确认定稿' : ((flow7FallbackFinalVideos(f, curP()).length ? '待确认成片' : '待放入成片'));
  } else if (stage === 'shot') {
    const pr = flow7ShotProgress(f);
    stateText = done ? '已定稿' : ('未定稿 · 已定稿 ' + pr.done + '/' + pr.total);
  }
  if (stage === 'shot') {
    if (done) primaryBtn = '<button type="button" class="btn btn-sm f7-unlock-btn" data-act="f7-unlock-all-shot"' + btnDis + '>解锁全部镜头</button>';
    else primaryBtn = '<button type="button" class="btn btn-sm btn-primary f7-confirm-btn" data-act="f7-confirm-all-shot"' + btnDis + '>' + ic('check') + ' 全部镜头定稿</button>';
  } else if (done) {
    primaryBtn = '<button type="button" class="btn btn-sm f7-unlock-btn" data-act="f7-unlock" data-f7-stage="' + stage + '"' + btnDis + '>解锁修改</button>';
  } else {
    const labels = { script: '剧本定稿', char: '角色定稿', storyboard: '脚本定稿', keyframe: '关键帧定稿', sound: '声音方案定稿', final: '确认成片定稿' };
    primaryBtn = '<button type="button" class="btn btn-sm btn-primary f7-confirm-btn" data-act="f7-confirm" data-f7-stage="' + stage + '"' + btnDis + '>' + ic('check') + ' ' + labels[stage] + '</button>';
  }
  const busyHtml = busy ? '<div class="f7-busybar" role="status">' + ic('spark') + '<span class="f7-spinner"></span><span>' + esc(f.busyText || '正在调用 DSH 当前模型生成… 请稍候') + '</span></div>' : '';
  const errHtml = f.error && (!f.errorStage || f.errorStage === stage) ? '<div class="f7-errorbar" role="alert">' + ic('warn') + '<span>' + esc(f.error) + '</span><button type="button" class="btn btn-sm" data-act="f7-dismiss-error">知道了</button></div>' : '';
  const staleHtml = stale ? '<div class="f7-stalebar" role="status">' + ic('warn') + '<span class="f7-stale-txt">上游内容已更新，当前模块保留你已生成/修改的内容（不自动覆盖）。</span><button type="button" class="btn btn-sm f7-btn-amber" data-act="f7-regen" data-f7-stage="' + stage + '"' + btnDis + '>' + ic('refresh') + ' 按最新上游重新生成</button></div>' : '';
  return '<div class="f7-statusbar ' + (done ? 'f7-state-done' : 'f7-state-todo') + '" data-f7-state="' + (done ? 'done' : 'todo') + '" data-f7-stage="' + stage + '">' +
    '<div class="f7-statusbar-main">' +
      '<span class="f7-state-badge">' + (done ? ic('checkCircle') : ic('clock')) + ' ' + stateText + '</span>' +
      '<span class="f7-status-dir" title="对应项目文件夹">' + esc(meta.dir) + (meta.file ? ' / ' + esc(meta.file) : '') + '</span>' +
      '<span class="f7-state-hint">' + esc(done ? '已保存定稿 · 可点「解锁修改」手改，或直接点「重新生成」' : (FLOW7_TODO_HINT[stage] || '')) + '</span>' +
    '</div>' +
    '<div class="f7-statusbar-actions">' + (extraActionHtml || '') + primaryBtn + '</div>' +
  '</div>' + busyHtml + errHtml + staleHtml;
}
function f7PageHead(stage, f, actionHtml) {
  const meta = FLOW7_META[stage];
  const done = flow7IsDone(stage, f);
  return '<div class="view-head f7-view-head"><div><h2>' + ic(meta.icon) + ' ' + meta.name + '</h2>' +
    '<div class="sub">`' + meta.dir + '` 对应模块 · ' + esc(meta.file ? ('固定文件 ' + meta.file) : '只读成片展示') + (f.legacyFileName && stage === 'script' ? ' · 已从旧稿导入参考' : '') + '</div></div>' +
    '<div class="f7-head-actions">' + (actionHtml || '') + '</div></div>';
}
function f7EmptyState(icon, title, desc, actionHtml) {
  return '<div class="panel f7-empty"><div class="f7-empty-icon">' + ic(icon) + '</div><div class="f7-empty-title">' + esc(title) + '</div><div class="f7-empty-desc">' + esc(desc) + '</div>' + (actionHtml ? '<div class="f7-empty-actions">' + actionHtml + '</div>' : '') + '</div>';
}

// ---------------- Views ----------------
function renderFsScript(f) {
  const locked = f.done.script || !!f.busy;
  const dur = flow7Duration(f);
  const durPct = (((dur - FLOW7_MIN_DURATION) / (FLOW7_MAX_DURATION - FLOW7_MIN_DURATION)) * 100).toFixed(2) + '%';
  return '<div class="f7-page f7-page-script">' +
    f7PageHead('script', f, '') +
    f7StatusHtml('script', f, '') +
    '<section class="panel f7-card f7-idea-card">' +
      '<div class="f7-card-head f7-idea-head"><h3>' + ic('spark') + ' 想生成的视频描述</h3><div class="f7-idea-head-right">' +
        '<div class="f7-duration-ctrl" role="group" aria-label="选择视频生成时长" title="拖动滑块或直接输入 5–60 秒，剧本与分镜总时长以此为准">' +
          '<span class="f7-duration-label">视频时长</span>' +
          '<div class="f7-duration-slider-box">' +
            '<input type="range" class="f7-duration-range" min="' + FLOW7_MIN_DURATION + '" max="' + FLOW7_MAX_DURATION + '" step="1" value="' + dur + '" data-f7="duration" aria-label="视频时长滑块" style="--f7-dur-pct:' + durPct + '" ' + (f.busy ? 'disabled' : '') + '>' +
            '<div class="f7-duration-ticks" aria-hidden="true"><span>5s</span><span>10s</span><span>30s</span><span>60s</span></div>' +
          '</div>' +
          '<label class="f7-duration-num-box"><input type="number" class="f7-input f7-duration-num" min="' + FLOW7_MIN_DURATION + '" max="' + FLOW7_MAX_DURATION + '" step="1" value="' + dur + '" data-f7="durationInput" aria-label="手动输入视频时长秒数" ' + (f.busy ? 'disabled' : '') + '><span class="f7-duration-unit">s</span></label>' +
        '</div>' +
        '<span class="f7-card-sub">写清题材、风格、角色、情绪</span></div></div>' +
      '<textarea id="f7-idea" class="f7-textarea f7-idea-input" data-f7="idea" rows="4" placeholder="例如：圣诞短剧，四位卡通少女在奶油色老公寓里拆礼物派对，日系手绘、暖黄胶片感、无对白……" ' + (f.busy ? 'readonly' : '') + '>' + esc(f.idea) + '</textarea>' +
      '<div class="f7-row-actions">' +
        '<button type="button" class="btn btn-primary f7-generate-btn" data-act="f7-generate" data-f7-stage="script"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' ' + (f.scriptText ? '重新生成剧本' : '生成剧本') + '</button>' +
      '</div>' +
    '</section>' +
    '<section class="panel f7-card f7-script-card">' +
      '<div class="f7-card-head">' +
        '<h3>' + ic('script') + ' 剧本正文 ' + (f.done.script ? '<span class="f7-readonly-tag">已定稿 · 只读</span>' : '<span class="f7-draft-tag">草稿 · 可自行修改</span>') + '</h3>' +
        '<div class="f7-head-tools"><button type="button" class="btn btn-sm f7-item-regen-btn" data-act="f7-script-regen" title="依据当前视频描述重新生成剧本正文（弹确认后替换并恢复为未定稿）"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 重新生成</button><button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="script">' + ic('link') + ' 复制剧本</button></div>' +
      '</div>' +
      '<textarea id="f7-script-text" class="f7-textarea f7-script-text" data-f7="scriptText" rows="16" placeholder="还没有剧本。在上方输入想生成的视频描述后点「生成剧本」，也可以直接在这里手写或粘贴剧本。" ' + (locked ? 'readonly' : '') + '>' + esc(f.scriptText) + '</textarea>' +
      '<div class="f7-card-foot">剧本定稿后会：① 保存到 <code>01.剧本/剧本.md</code>；② 若「角色」还没有提示词则自动调用模型生成填入；若已有内容则保留不自动覆盖，可手动点「重新生成」更新。</div>' +
    '</section>' +
  '</div>';
}

const FLOW7_ASPECT_OPTIONS = ['9:16', '16:9', '21:9', '4:3', '1:1', '3:4'];
function flow7SyncGlobalStyleAspect(text, aspect) {
  const t = String(text || '');
  const asp = String(aspect || '').trim();
  if (!t.trim() || !asp) return t;
  const ratio = '(?:21:9|16:9|9:16|4:3|3:4|1:1)';
  const reLabel = new RegExp('((?:画幅)?比例[：:\\s]*)' + ratio);
  if (reLabel.test(t)) return t.replace(reLabel, '$1' + asp);
  const reFirst = new RegExp('(^|[^\\d:])' + ratio + '(?![\\d:])');
  if (reFirst.test(t)) return t.replace(reFirst, '$1' + asp);
  return '画幅比例 ' + asp + '\n' + t;
}
function flow7SyncRowAspect(text, aspect) {
  const t = String(text || '');
  const asp = String(aspect || '').trim();
  if (!t || !asp) return t;
  return t.replace(/(^|[^\d:])(?:21:9|16:9|9:16|4:3|3:4|1:1)(?![\d:])/g, function (m, pre) { return pre + asp; });
}
function flow7GlobalStyleCardHtml(f, locked) {
  const curAsp = String(f.aspect || '9:16').trim() || '9:16';
  const opts = FLOW7_ASPECT_OPTIONS.slice();
  if (opts.indexOf(curAsp) === -1) opts.push(curAsp);
  const optHtml = opts.map(function (o) {
    return '<option value="' + esc(o) + '"' + (o === curAsp ? ' selected' : '') + '>' + esc(o) + '</option>';
  }).join('');
  return '<section class="panel f7-card f7-global-card">' +
    '<div class="f7-card-head"><h3>' + ic('layers') + ' 全局风格与画幅定调</h3>' +
      '<div class="f7-head-tools"><label class="f7-inline-field">画幅 <select class="f7-input f7-aspect-input f7-aspect-select" data-f7="aspect" aria-label="画幅比例" ' + (locked ? 'disabled' : '') + '>' + optHtml + '</select></label>' +
      f7ItemRegenBtn('charGlobal', '', f) +
      '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="global">' + ic('link') + ' 复制全局风格</button></div></div>' +
    '<textarea class="f7-textarea f7-global-style" data-f7="globalStyle" rows="3" placeholder="生成脚本时会一并产出全局风格与画幅定调，也可手动填写或单独点「重新生成」…" ' + (locked ? 'readonly' : '') + '>' + esc(f.globalStyle) + '</textarea>' +
  '</section>';
}

function renderFsChar(f) {
  const p = curP();
  const locked = f.done.char || !!f.busy;
  const hasScript = !!String(f.scriptText || '').trim();
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="char"' + (!hasScript || f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 按当前剧本重新生成角色提示词</button>';
  let cards = '';
  if (!f.charPrompts.length) {
    cards = f7EmptyState('users', '还没有角色提示词', hasScript ? '剧本已就绪：点下方按钮调用模型生成各角色生图提示词（或回「剧本」点「剧本定稿」自动生成；全局风格与画幅定调在「脚本」模块生成）。' : '请先到「剧本」模块完成剧本并定稿，系统会自动生成角色提示词。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="char"' + (!hasScript || f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成角色提示词</button>');
  } else {
    cards = '<div class="f7-char-grid">' + f.charPrompts.map(function (cp) {
      const imgs = flow7CharImagesFor(f, p, cp);
      const imgsHtml = imgs.length
        ? '<div class="f7-char-media">' + imgs.map(function (im) {
            return '<div class="f7-char-media-item"><button type="button" class="f7-thumb-btn f7-char-img-btn" data-act="preview-img" data-src="' + esc(im.url) + '" data-title="' + esc(cp.name + ' · ' + im.name) + '" title="点击灯箱放大查看（完整图）">' +
              '<img class="f7-thumb" src="' + esc(im.url) + '" alt="' + esc(im.name) + '" loading="lazy"></button>' +
              '<div class="f7-slot-meta"><span>' + (im.bound ? (im.slot === 'ref' ? '已绑定参考' : '角色图') : '按名称匹配') + '</span>' + f7BoundUnbindBtn(im) + '</div></div>';
          }).join('') + '</div>'
        : '<div class="f7-empty-media">' + ic('image') + '<span>还没有角色图片 · 直接拖图片到这张卡上、点下方「导入图片」，或点选本卡后按 Ctrl+V 粘贴，会自动存进 <code>02.角色</code></span></div>';
      return '<article class="panel f7-card f7-char-card" data-f7-char="' + esc(cp.key) + '" data-drop-type="char" data-drop-key="' + esc(cp.key) + '" data-drop-slot="main">' +
        '<div class="f7-card-head"><h3><span class="f7-char-key">' + esc(cp.key) + '</span> ' + esc(cp.name) + '</h3>' +
          '<div class="f7-head-tools">' + f7ItemRegenBtn('char', cp.key, f) + '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="char:' + esc(cp.key) + '">' + ic('link') + ' 复制提示词</button></div></div>' +
        '<textarea class="f7-textarea f7-char-prompt" data-f7="charPrompt" data-f7-key="' + esc(cp.key) + '" rows="9" placeholder="角色生图提示词（可把外部平台调试后的提示词粘贴/修改到这里）" ' + (locked ? 'readonly' : '') + '>' + esc(cp.prompt) + '</textarea>' +
        imgsHtml +
        f7ImportRowHtml('char', cp.key, 'main', '图片', '拖图到此卡即归入该角色') +
      '</article>';
    }).join('') + '</div>';
  }
  return '<div class="f7-page f7-page-char">' +
    f7PageHead('char', f, actions) +
    f7StatusHtml('char', f, '') +
    cards +
    '<div class="f7-tip">定稿前可反复把外部平台调试后的提示词贴回各角色框；角色定稿后自动保存 <code>02.角色/角色提示词.md</code>，并在「脚本」为空时自动生成全局风格定调与脚本（脚本已有内容则保留不自动覆盖）。</div>' +
  '</div>';
}

function renderFsStoryboard(f) {
  const locked = f.done.storyboard || !!f.busy;
  const actions = '<button type="button" class="btn btn-sm f7-copy-script-btn" data-act="f7-copy" data-f7-copy="storyboard-all">' + ic('link') + ' 复制整份脚本（综合提示词）</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="storyboard" title="按当前剧本与角色提示词重新生成全局风格定调与整份脚本（覆盖全部脚本行）"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 重新生成整份脚本</button>';
  let body = '';
  if (!f.storyboard.length) {
    body = f7EmptyState('board', '还没有脚本', '角色定稿后会自动生成全局风格与画幅定调及分镜脚本；也可以点下方按钮按当前剧本与角色提示词生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="storyboard"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成脚本</button>');
  } else {
    body = '<section class="panel f7-card f7-scriptboard-card">' +
      '<div class="f7-card-head"><h3>' + ic('board') + ' 分镜脚本表（' + f.storyboard.length + ' 镜 · 合计 ' + flow7StoryboardTotalSec(f.storyboard) + 's / 目标 ' + flow7Duration(f) + 's） ' + (f.done.storyboard ? '<span class="f7-readonly-tag">已定稿 · 只读</span>' : '<span class="f7-draft-tag">可自行修改 · 支持 Ctrl+V 粘贴</span>') + '</h3>' +
        '<div class="f7-head-tools"><span class="f7-card-sub">右上角可一键复制整份综合提示词去外部平台</span></div></div>' +
      '<div class="f7-script-table' + (locked ? ' f7-readonly' : '') + '">' +
        '<div class="f7-script-row f7-script-thead"><span>镜号</span><span>建议秒数</span><span>景别与运镜：画面与角色动作：转场（综合提示词）</span><span>操作</span></div>' +
        f.storyboard.map(function (r) {
          return '<div class="f7-script-row" data-f7-label="' + esc(r.label) + '">' +
            '<div class="f7-script-label"><b>' + esc(r.label) + '</b></div>' +
            '<div><input class="f7-input f7-dur-input" data-f7="sbDur" data-f7-key="' + esc(r.label) + '" value="' + esc(r.dur) + '" ' + (locked ? 'readonly' : '') + ' aria-label="镜头' + esc(r.label) + '建议秒数"></div>' +
            '<div><textarea class="f7-textarea f7-combined" data-f7="sbCombined" data-f7-key="' + esc(r.label) + '" rows="4" placeholder="景别与运镜：…&#10;画面与角色动作：…&#10;转场：…" ' + (locked ? 'readonly' : '') + '>' + esc(r.combined) + '</textarea></div>' +
            '<div class="f7-col-actions">' + f7ItemRegenBtn('storyboard', r.label, f) + '<button type="button" class="btn btn-sm btn-ghost" data-act="f7-copy" data-f7-copy="storyboard:' + esc(r.label) + '">复制本镜</button></div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</section>';
  }
  return '<div class="f7-page f7-page-storyboard">' +
    f7PageHead('storyboard', f, actions) +
    f7StatusHtml('storyboard', f, '') +
    flow7GlobalStyleCardHtml(f, locked) +
    body +
    '<div class="f7-tip">全局风格与画幅定调及脚本定稿后自动保存 <code>03.脚本/分镜脚本.md</code>，并在「关键帧」为空时自动生成分镜关键帧提示词（关键帧已有内容则保留不自动覆盖）。</div>' +
  '</div>';
}

function renderFsKeyframe(f) {
  const p = curP();
  const locked = f.done.keyframe || !!f.busy;
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="keyframes-all"' + (!f.keyframes.length ? ' disabled' : '') + '>' + ic('link') + ' 复制全部关键帧提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="keyframe"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 重新生成关键帧提示词</button>';
  let body = '';
  if (!f.keyframes.length) {
    body = f7EmptyState('image', '还没有关键帧提示词', '脚本定稿后会自动生成每镜关键帧提示词；也可以点下方按钮按当前脚本生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="keyframe"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成关键帧提示词</button>');
  } else {
    body = '<div class="f7-kf-grid">' + f.keyframes.map(function (kf) {
      const row = (f.storyboard || []).find(function (r) { return String(r.label) === String(kf.label); });
      const kst = flow7KfSlotState(f, p, kf.label);
      const lp = kf.lastPrompt || '';
      const tailBadge = '<small class="f7-tail-opt">终点画面 · 可选</small>';
      return '<article class="panel f7-card f7-kf-card" data-f7-label="' + esc(kf.label) + '" data-drop-type="keyframe" data-drop-key="' + esc(kf.label) + '" data-drop-slot="first">' +
        '<div class="f7-card-head"><h3><span class="f7-kf-no">镜头 ' + esc(kf.label) + '</span>' + (row ? '<span class="f7-kf-dur">建议 ' + esc(row.dur) + 's</span>' : '') + '</h3>' +
          '<div class="f7-head-tools"><span class="f7-kf-mode-mini">首/尾帧提示词</span></div></div>' +
        '<div class="f7-kf-slots">' + f7KfSlotHtml(f, kf.label, 'first', kst) + f7KfSlotHtml(f, kf.label, 'last', kst) + '</div>' +
        '<div class="f7-kf-prompt-block">' +
          '<div class="f7-subhead f7-kf-subhead"><span>首帧提示词</span><div class="f7-head-tools">' + f7ItemRegenBtn('keyframe', kf.label, f) +
            '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="keyframe:' + esc(kf.label) + '" title="复制首帧提示词">' + ic('link') + ' 复制首帧</button></div></div>' +
          '<textarea class="f7-textarea f7-kf-prompt" data-f7="keyframePrompt" data-f7-key="' + esc(kf.label) + '" rows="5" placeholder="该镜首帧（起始瞬间静止画面）生图提示词，可粘贴外部平台调试后的版本" ' + (locked ? 'readonly' : '') + '>' + esc(kf.prompt) + '</textarea>' +
        '</div>' +
        '<div class="f7-kf-prompt-block f7-kf-last-block' + (lp.trim() ? ' has-last' : '') + '">' +
          '<div class="f7-subhead f7-kf-subhead"><span>尾帧提示词 ' + tailBadge + '</span><div class="f7-head-tools">' + f7ItemRegenBtn('keyframeLast', kf.label, f) +
            '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="keyframe-last:' + esc(kf.label) + '" title="复制尾帧提示词"' + (!String(lp).trim() ? ' disabled' : '') + '>' + ic('link') + ' 复制尾帧</button></div></div>' +
          '<textarea class="f7-textarea f7-kf-prompt f7-kf-last-prompt" data-f7="lastKeyframePrompt" data-f7-key="' + esc(kf.label) + '" rows="4" placeholder="本镜终点静止画面提示词：自动生成首帧时会配套给出，也可手写或点上方「重新生成」单独补写" ' + (locked ? 'readonly' : '') + '>' + esc(lp) + '</textarea>' +
        '</div>' +
        f7KfRefsHtml(f, kf.label, kst) +
        f7ImportRowHtml('keyframe', kf.label, 'ref', '参考图', '拖到上方槽位精确归档；点选首/尾帧槽位后按 Ctrl+V 可精准粘贴') +
      '</article>';
    }).join('') + '</div>';
  }
  return '<div class="f7-page f7-page-keyframe">' +
    f7PageHead('keyframe', f, actions) +
    f7StatusHtml('keyframe', f, '') +
    body +
    '<div class="f7-tip">关键帧提示词定稿后自动保存 <code>04.关键帧/关键帧提示词.md</code>（有尾帧提示词时按「### 首帧提示词 / ### 尾帧提示词」分段落盘，兼容旧格式），并在「分镜」为空时自动生成各镜头分镜提示词（分镜已有内容则保留不自动覆盖）。</div>' +
  '</div>';
}

function renderFsShot(f) {
  const p = curP();
  const locked = !!f.busy;
  const doneAll = flow7IsDone('shot', f);
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="shots-all"' + (!f.shotPrompts.length ? ' disabled' : '') + '>' + ic('link') + ' 复制全部分镜提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="shot"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 重新生成分镜提示词</button>';
  let body = '';
  if (!f.shotPrompts.length) {
    body = f7EmptyState('film', '还没有分镜提示词', '关键帧提示词定稿后会自动生成每镜分镜提示词；也可以点下方按钮按当前脚本与关键帧提示词生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="shot"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成分镜提示词</button>');
  } else {
    body = '<div class="shots-grid f7-shot-grid">' + f.shotPrompts.map(function (sp) {
      const key = String(sp.label);
      const row = (f.storyboard || []).find(function (r) { return String(r.label) === key; });
      const shotSt = flow7ShotState(f, p, key);
      const vid = shotSt.selected;
      const poster = flow7PosterFor(f, p, key);
      const done = !!(f.shotDone && f.shotDone[key]);
      const mediaInner = vid
        ? (poster ? '<img class="media-main f7-shot-poster" src="' + esc(poster) + '" alt="镜头' + esc(key) + ' 分镜画面" loading="lazy">' : '<div class="f7-video-ph" aria-hidden="true">' + ic('film') + '</div>') +
          '<div class="play-center">' + ic('play') + '</div>' +
          '<span class="f7-video-badge">' + ic('play') + ' 点击播放镜头 ' + esc(key) + ' 片段</span>'
        : '<div class="f7-no-video">' + ic('film') + '<span>把镜头 ' + esc(key) + ' 的视频直接拖到这张卡，或点下方「导入视频」<br>自动复制进 05.分镜，无需改名放目录</span></div>';
      return '<article class="shot-card f7-shot-card ' + (done ? 'f7-shot-done' : 'f7-shot-todo') + '" data-f7-label="' + esc(key) + '" data-f7-state="' + (done ? 'done' : 'todo') + '" data-drop-type="shot" data-drop-key="' + esc(key) + '" data-drop-slot="video">' +
        '<div class="shot-card-head"><span class="shot-head-left"><span class="shot-no">镜头 ' + esc(key) + '</span><span class="shot-dur">' + esc(row ? (row.dur + 's') : '') + '</span></span>' +
          '<span class="f7-shot-pill">' + (done ? ic('checkCircle') + ' 已定稿' : ic('clock') + ' 未定稿') + '</span></div>' +
        '<div class="shot-media f7-shot-media" ' + (vid ? ('data-act="f7-play-video" role="button" tabindex="0" data-f7-url="' + esc(vid.url) + '" data-f7-title="镜头 ' + esc(key) + ' · 分镜视频预览" title="点击打开大视频框带声播放（默认不自动播放）"') : '') + '>' +
          mediaInner + '</div>' +
        f7ShotVersionsHtml(f, key, shotSt) +
        f7ImportRowHtml('shot', key, 'video', '视频', '新版本作为候选保留，不静默顶掉当前选用') +
        '<div class="f7-shot-prompt-wrap">' +
          '<div class="f7-subhead"><span>' + ic('film') + ' 分镜提示词</span><div class="f7-head-tools">' + f7ItemRegenBtn('shot', key, f) + '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="shot:' + esc(key) + '">' + ic('link') + ' 复制提示词</button></div></div>' +
          '<textarea class="f7-textarea f7-shot-prompt" data-f7="shotPrompt" data-f7-key="' + esc(key) + '" rows="6" placeholder="该镜分镜（视频生成）提示词，可粘贴外部平台调试后的版本" ' + (done || locked ? 'readonly' : '') + '>' + esc(sp.prompt) + '</textarea>' +
        '</div>' +
        '<div class="f7-shot-actions">' +
          '<button type="button" class="btn btn-sm ' + (done ? 'f7-unlock-btn' : 'btn-primary f7-confirm-btn') + '" data-act="' + (done ? 'f7-unlock-shot' : 'f7-confirm-shot') + '" data-f7-label="' + esc(key) + '"' + (f.busy ? ' disabled' : '') + '>' + (done ? '解锁本镜' : (ic('check') + ' 分镜定稿')) + '</button>' +
          (done ? '<span class="f7-shot-saved">' + ic('check') + ' 本镜已定稿</span>' : '') +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
    if (!doneAll) {
      body += '<div class="f7-tip f7-tip-shot">分镜是<b>逐镜头定稿</b>：每镜点「分镜定稿」后该镜变淡绿；<b>全部 ' + f.shotPrompts.length + ' 个镜头都定稿后，分镜模块整体才变淡绿</b>。全部完成后自动保存 <code>05.分镜/分镜提示词.md</code>。</div>';
    }
  }
  return '<div class="f7-page f7-page-shot">' +
    f7PageHead('shot', f, actions) +
    f7StatusHtml('shot', f, '') +
    body +
  '</div>';
}

function renderFsSound(f) {
  const locked = f.done.sound || !!f.busy;
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="sound-all"' + ((!f.soundBgm && !f.soundCues.length) ? ' disabled' : '') + '>' + ic('link') + ' 复制全部声音建议</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="sound"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' ' + ((f.soundBgm || f.soundCues.length) ? '重新生成声音建议' : '生成声音建议') + '</button>';
  let body = '';
  if (!f.soundBgm && !f.soundCues.length) {
    body = f7EmptyState('audio', '还没有声音建议', '综合已定稿的剧本与分镜脚本（镜头、动作节奏、转场与音乐音效列），点下方按钮让 DSH 模型给出整体 BGM 与对应位置特效音建议。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="sound"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成声音建议</button>');
  } else {
    body = '<section class="panel f7-card f7-bgm-card" data-drop-type="sound" data-drop-key="bgm" data-drop-slot="audio">' +
        '<div class="f7-card-head"><h3>' + ic('audio') + ' 整体背景音乐（BGM）建议</h3><div class="f7-head-tools">' + f7ItemRegenBtn('soundBgm', '', f) + '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="sound-bgm">' + ic('link') + ' 复制 BGM 建议</button></div></div>' +
        '<textarea class="f7-textarea" data-f7="soundBgm" rows="4" placeholder="整体背景音乐建议…" ' + (locked ? 'readonly' : '') + '>' + esc(f.soundBgm) + '</textarea>' +
        f7ImportRowHtml('sound', 'bgm', 'audio', '音频', '把 BGM 音频直接拖到这张卡') +
      '</section>' +
      '<section class="panel f7-card f7-sound-card">' +
        '<div class="f7-card-head"><h3>' + ic('mic') + ' 对应位置特效音 / 拟音建议</h3></div>' +
        '<div class="f7-sound-list">' + (f.soundCues.length ? f.soundCues.map(function (c) {
          return '<div class="f7-sound-row" data-f7-label="' + esc(c.label) + '" data-drop-type="sound" data-drop-key="' + esc(c.label) + '" data-drop-slot="audio">' +
            '<div class="f7-sound-label"><b>镜头 ' + esc(c.label) + '</b></div>' +
            '<textarea class="f7-textarea f7-sound-text" data-f7="soundCue" data-f7-key="' + esc(c.label) + '" rows="2" placeholder="特效音 / 拟音建议…" ' + (locked ? 'readonly' : '') + '>' + esc(c.sfx) + '</textarea>' +
            '<div class="f7-col-actions">' + f7ItemRegenBtn('soundCue', c.label, f) + '<button type="button" class="btn btn-sm btn-ghost" data-act="f7-copy" data-f7-copy="sound:' + esc(c.label) + '">复制本镜</button><button type="button" class="btn btn-sm btn-ghost" data-act="f7-pick-media" data-target-type="sound" data-target-key="' + esc(c.label) + '" data-slot="audio">导入音效</button></div>' +
          '</div>';
        }).join('') : '<div class="f7-empty-media">暂无对应位置音效建议，可点右上角重新生成。</div>') + '</div>' +
      '</section>';
  }
  const audioFiles = f.soundFiles || [];
  if (audioFiles.length) {
    body += '<section class="panel f7-card f7-audio-files"><div class="f7-card-head"><h3>' + ic('audio') + ' 06.声音 里已有的音频素材（' + audioFiles.length + '）</h3></div><div class="f7-audio-list">' +
      audioFiles.map(function (a) {
        return '<div class="f7-audio-row"><span class="f7-audio-name">' + ic('audio') + ' ' + esc(a.name) + '</span><audio controls preload="metadata" src="' + esc(a.url) + '"></audio></div>';
      }).join('') + '</div></section>';
  }
  return '<div class="f7-page f7-page-sound">' +
    f7PageHead('sound', f, actions) +
    f7StatusHtml('sound', f, '') +
    body +
    '<div class="f7-tip">声音建议基于已定稿的剧本与脚本；定稿后自动保存 <code>06.声音/声音方案.md</code>（只保存文字建议，不生成音频文件）。</div>' +
  '</div>';
}

function renderFsFinal(f) {
  const p = curP();
  const videos = flow7FallbackFinalVideos(f, p);
  const locked = !!f.busy;
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-pick-media" data-target-type="final" data-target-key="final" data-slot="video">' + ic('download') + ' 导入成片</button>';
  let body = '';
  if (!videos.length) {
    body = f7EmptyState('clapper', '还没有成片视频', '在剪映等工具剪辑导出后，把成片直接拖进本页或点「导入成片」，插件会自动复制到 07.成品（源文件不动），无需手动搬目录。',
      '<button type="button" class="btn btn-primary" data-act="f7-pick-media" data-target-type="final" data-target-key="final" data-slot="video">导入成片</button>');
  } else {
    body = '<div class="f7-final-grid">' + videos.map(function (v, i) {
      const mb = v.size ? (Math.round(v.size / 1024 / 1024 * 10) / 10 + ' MB') : '';
      const poster = flow7PosterFor(f, p, String(f.shotPrompts[i] && f.shotPrompts[i].label || (i + 1)));
      return '<article class="panel f7-card f7-final-card">' +
        '<div class="f7-final-thumb-wrap">' +
          '<button type="button" class="f7-final-thumb" data-act="play-output" data-src="' + esc(v.url) + '" data-title="' + esc(v.name) + '" title="点击打开大视频框带声播放成片">' +
            (poster ? '<img src="' + esc(poster) + '" alt="" loading="lazy">' : '<span class="f7-final-ph">' + ic('film') + '</span>') +
            '<span class="play-center f7-final-play">' + ic('play') + '</span>' +
          '</button>' +
        '</div>' +
        '<div class="f7-final-meta"><div class="f7-final-name">' + ic('clapper') + ' ' + esc(v.name) + '</div>' +
          '<div class="f7-final-sub">' + esc(mb) + (v.offDisk ? ' · 来自项目扫描' : ' · 07.成品 文件夹') + '</div>' +
          '<button type="button" class="btn btn-sm btn-soft f7-final-play-btn" data-act="play-output" data-src="' + esc(v.url) + '" data-title="' + esc(v.name) + '">' + ic('play') + ' 带声音播放成片</button>' +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
  }
  return '<div class="f7-page f7-page-final" data-drop-type="final" data-drop-key="final" data-drop-slot="video">' +
    f7PageHead('final', f, actions) +
    f7StatusHtml('final', f, '') +
    body +
    '<div class="f7-tip">导入的成片会复制到 07.成品（不改源文件、不覆盖已有视频）；播放走本地只读流（支持拖动进度、带原声）。</div>' +
  '</div>';
}

function renderFlow7View(view) {
  const v = flow7NormalizeView(view);
  const f = flow7State();
  if (!f) return '<div class="f7-page"><div class="panel">没有可用的项目数据</div></div>';
  const stage = flow7StageOfView(v);
  if (stage === 'script') return renderFsScript(f);
  if (stage === 'char') return renderFsChar(f);
  if (stage === 'storyboard') return renderFsStoryboard(f);
  if (stage === 'keyframe') return renderFsKeyframe(f);
  if (stage === 'shot') return renderFsShot(f);
  if (stage === 'sound') return renderFsSound(f);
  if (stage === 'final') return renderFsFinal(f);
  return renderFsScript(f);
}

// ---------------- Chrome decoration (pipeline 7 steps + nav status) ----------------
function renderFlow7Chrome() {
  const p = curP();
  if (!p) return;
  const f = flow7State();
  if (!f) return;
  flow7SyncInboxProject();
  flow7EnsureLoaded();
  const pills = byId('project-pills');
  if (pills) {
    const doneCount = FLOW7_ORDER.filter(function (stg) { return flow7IsDone(stg, f); }).length;
    const prP = flow7ShotProgress(f);
    pills.innerHTML =
      '<span class="tag tag-blue" title="7 个模块的定稿进度（成品为确认成片定稿）">' + ic('checkCircle') + '已定稿 ' + doneCount + '/7 模块</span>' +
      '<span class="tag" title="分镜模块逐镜定稿进度">' + ic('film') + '分镜 ' + prP.done + '/' + prP.total + '</span>' +
      '<button type="button" class="btn btn-ghost btn-sm f7-top-reset f7-inbox-top-btn" data-act="f7-inbox-open" aria-expanded="' + (flow7Inbox.open ? 'true' : 'false') + '" aria-controls="f7-inbox-layer" title="批量拖入图片或视频，自动预匹配后确认归档">' + (flow7Inbox.items.length ? '素材收件箱 (' + flow7Inbox.items.length + ')' : '素材收件箱') + '</button>' +
      '<button type="button" class="btn btn-ghost btn-sm f7-top-reset f7-refresh-top-btn" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + ' title="重新扫描当前项目文件夹，读取新落盘的素材（只读）">' + ic('refresh') + ' 刷新项目素材</button>' +
      '<button type="button" class="btn btn-ghost btn-sm f7-top-reset" data-act="f7-reset" title="重置当前项目在插件里保存的 7 模块文本与定稿进度（不会删除项目文件夹里的文件）">' + ic('refresh') + '重置进度</button>';
  }
  const bar = byId('pipeline-bar');
  if (bar) {
    bar.innerHTML = FLOW7_ORDER.map(function (stage, i) {
      const meta = FLOW7_META[stage];
      const done = flow7IsDone(stage, f);
      const stale = flow7StaleOf(stage, f);
      const active = state.view === meta.view;
      const pr = stage === 'shot' ? flow7ShotProgress(f) : null;
      const partial = stage === 'shot' && !done && pr && pr.done > 0;
      let cls = 'pipe-step f7-step ' + (done ? 'f7-step-done' : (partial ? 'f7-step-partial' : 'f7-step-todo'));
      if (active) cls += ' current';
      let subText = '';
      if (stage === 'shot') subText = done ? '已定稿' : (pr && pr.total ? (pr.done + '/' + pr.total + ' 已定稿') : '未定稿');
      else if (stage === 'final') subText = done ? '已确认成片' : ((f.finalVideos || []).length ? ((f.finalVideos || []).length + ' 个成片') : '待放入成片');
      else subText = done ? '已定稿' : '未定稿';
      const arrow = i < FLOW7_ORDER.length - 1 ? '<span class="pipe-arrow">' + ic('arrowR') + '</span>' : '';
      return '<button type="button" class="' + cls + '" data-act="nav-view" data-view="' + meta.view + '" title="点击进入「' + meta.name + '」模块">' +
        '<span class="pipe-num f7-pipe-ic" aria-hidden="true">' + ic(meta.icon) + '</span>' +
        '<span class="pipe-text"><span class="pipe-name">' + meta.name + '</span>' +
        '<span class="pipe-sub">' + esc(subText) + (stale ? ' · <span class="f7-stale-chip">上游已更新</span>' : '') + '</span></span>' +
      '</button>' + arrow;
    }).join('');
  }
}

function buildFlow7HandmadeNotes() {
  const p = curP(); const f = flow7State();
  if (!p || !f) return '';
  const doneCount = FLOW7_ORDER.filter(function (s) { return flow7IsDone(s, f); }).length;
  const st = flow7StageOfView(state.view);
  const meta = FLOW7_META[st];
  const rows = FLOW7_ORDER.map(function (s) {
    const m = FLOW7_META[s]; const done = flow7IsDone(s, f); const stale = flow7StaleOf(s, f);
    const partial = s === 'shot' ? flow7ShotProgress(f) : null;
    const mark = done ? '✓' : (partial && partial.total && partial.done > 0 ? '◐' : '○');
    const label = s === 'shot' && !done && partial && partial.total
      ? (partial.done + '/' + partial.total + ' 已定稿')
      : (done ? '已定稿' : (s === 'final' && (f.finalVideos || []).length ? '待确认成片' : '未定稿'));
    return '<li><span>' + mark + ' ' + m.name + (stale ? ' · 上游已更新' : '') + '</span><b>' + esc(label) + '</b></li>';
  }).join('');
  let img = '';
  const cp = (f.charPrompts && f.charPrompts[0]) || null;
  const imgs = cp ? flow7CharImagesFor(f, p, cp).slice() : [];
  if (!imgs.length && p.chars && p.chars[0] && p.chars[0].img) imgs.push({ url: mediaUrl(p.chars[0].img) });
  if (imgs.length) {
    img = '<div class="hw-polaroid"><span class="hw-tape"></span><img src="' + esc(imgs[0].url) + '" alt="' + esc(cp ? cp.name : '角色定妆') + ' 定妆参考"><div class="hw-pola-cap">' + esc(cp ? cp.name : '角色定妆') + ' · 定妆参考</div></div>';
  }
  return '<div class="hw-note"><span class="hw-tape"></span><div class="hw-note-k">主题</div>' +
    '<div class="hw-theme">《' + esc(p.name) + '》</div>' +
    '<div class="hw-kw">定稿进度：' + doneCount + '/7 模块</div>' +
    '<div class="hw-dir">' + esc(p.dir) + '</div>' +
    '<button type="button" class="hw-mood-btn" data-act="nav-view" data-view="' + meta.view + '">当前模块</button></div>' +
    '<div class="hw-note"><span class="hw-tape"></span><div class="hw-note-k">七模块进度</div><ul class="hw-check-list">' + rows + '</ul></div>' +
    '<div class="hw-note hw-note-art"><span class="hw-tape"></span><div class="hw-note-k">本页说明</div><p>' + esc(meta.name + '：' + (FLOW7_TODO_HINT[st] || '')) + '</p></div>' + img;
}

// ---------------- Actions ----------------
function flow7ApplyGenerated(stage, result, f, skipSave) {
  f.error = ''; f.errorStage = '';
  if (stage === 'script') {
    f.scriptText = result.scriptText || '';
    if (result.globalStyle) f.styleHint = result.globalStyle;
    if (result.aspect) f.aspect = result.aspect;
    if (Array.isArray(result.characters)) f.characters = result.characters;
    f.ver.script++;
    f.done.script = false;
    f.scriptGeneratedOnce = true;
    if (!skipSave) flow7SaveGenerated('script', f);
  } else if (stage === 'char') {
    f.charPrompts = (result.items || []).map(function (it) { return { key: it.key, name: it.name, prompt: it.prompt, edited: false }; });
    f.ver.char++;
    f.builtVer.char = f.ver.script;
    f.done.char = false;
    if (!skipSave) flow7SaveGenerated('char', f);
  } else if (stage === 'storyboard') {
    if (result.globalStyle) f.globalStyle = result.globalStyle;
    if (result.aspect) f.aspect = result.aspect;
    f.storyboard = (result.shots || []).map(function (s) { return { label: s.label, dur: s.dur, combined: s.combined, sound: s.sound || '', edited: false }; });
    f.ver.storyboard++;
    f.builtVer.storyboard = f.ver.char;
    f.done.storyboard = false;
    f.shotDone = {};
    if (!skipSave) flow7SaveGenerated('storyboard', f);
  } else if (stage === 'keyframe') {
    const prevLastByLabel = {};
    (f.keyframes || []).forEach(function (k) { prevLastByLabel[String(k.label)] = String(k.lastPrompt || ''); });
    f.keyframes = (result.items || []).map(function (it) {
      const lp = String(it.lastPrompt || '').trim() || String(prevLastByLabel[String(it.label)] || '').trim();
      return { label: it.label, prompt: it.prompt, lastPrompt: lp, edited: false };
    });
    f.ver.keyframe++;
    f.builtVer.keyframe = f.ver.storyboard;
    f.done.keyframe = false;
    if (!skipSave) flow7SaveGenerated('keyframe', f);
  } else if (stage === 'shot') {
    f.shotPrompts = (result.items || []).map(function (it) { return { label: it.label, prompt: it.prompt, edited: false }; });
    f.shotDone = {};
    f.builtVer.shot = f.ver.keyframe;
    if (!skipSave) flow7SaveGenerated('shot', f);
  } else if (stage === 'sound') {
    f.soundBgm = result.bgm || '';
    f.soundCues = (result.cues || []).map(function (c) { return { label: c.label, sfx: c.sfx }; });
    f.done.sound = false;
    if (!skipSave) flow7SaveGenerated('sound', f);
  }
}
function flow7GenerateData(stage, f, p) {
  const dur = flow7Duration(f);
  if (stage === 'script') return { idea: String(f.idea || '').trim() + '\n\n【成片总时长设定】视频总时长严格为 ' + dur + ' 秒，故事容量、情节密度与台词体量必须能在该时长内自然演完（短时长只保留核心微情节，勿写超篇幅剧情）；请输出一整段或连续几段连贯的叙事故事正文，不要分场标题、时间段落或分镜脚本格式。', duration: dur, existingScript: f.scriptText, projectName: p.name, rootDir: f.rootDir, styleHint: f.globalStyle, aspect: f.aspect };
  if (stage === 'char') return { scriptText: f.scriptText, aspect: f.aspect, globalStyle: f.globalStyle, styleHint: f.styleHint || f.globalStyle || '', projectName: p.name, rootDir: f.rootDir, charactersHint: f.characters };
  if (stage === 'storyboard') return { scriptText: f.scriptText, duration: dur, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, projectName: p.name, rootDir: f.rootDir, existingShots: f.storyboard };
  if (stage === 'keyframe') return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, shots: f.storyboard, projectName: p.name, rootDir: f.rootDir };
  if (stage === 'shot') return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, shots: f.storyboard, keyframes: f.keyframes, projectName: p.name, rootDir: f.rootDir };
  if (stage === 'sound') return { scriptText: f.scriptText, shots: f.storyboard, soundCues: f.soundCues, bgm: f.soundBgm, projectName: p.name, rootDir: f.rootDir };
  return {};
}
function flow7RunGenerate(stage) {
  const f = flow7State(); const p = curP();
  if (!f || !p || f.busy) return;
  if (stage === 'script' && !String(f.idea || '').trim()) { toast('请先输入想生成的视频描述', 'info'); return; }
  if (stage === 'script' && String(f.scriptText || '').trim()) {
    const msg = (f.done.script ? '当前剧本已定稿。' : '') + '重新生成会按当前视频描述替换剧本正文并恢复为未定稿（不会自动覆盖下游已有内容，上游更新会提示），是否继续？';
    if (!window.confirm(msg)) return;
  }
  f.busy = 'generate:' + stage; f.busyStage = stage; f.busyText = FLOW7_BUSY_TEXT[stage] || '正在调用模型生成…'; f.error = ''; f.errorStage = '';
  renderAll();
  flow7CallGenerate(stage, flow7GenerateData(stage, f, p)).then(function (res) {
    f.busy = ''; f.busyStage = ''; f.busyText = '';
    if (!res.ok) { f.error = '模型生成失败：' + (res.error || '未知错误'); f.errorStage = stage; toast(f.error, 'warn'); renderAll(); return; }
    flow7ApplyGenerated(stage, res.result, f);
    toast(FLOW7_DONE_TEXT[stage] || '生成完成', 'spark');
    renderAll();
  }).catch(function (err) {
    f.busy = ''; f.busyStage = ''; f.busyText = ''; f.error = '模型请求失败：' + String(err && err.message || err); f.errorStage = stage; renderAll();
  });
}

function flow7SingleResultValid(kind, r) {
  if (!r || typeof r !== 'object') return false;
  if (kind === 'char') return !!(r.item && String(r.item.prompt || '').trim());
  if (kind === 'charGlobal') return !!String(r.globalStyle || '').trim();
  if (kind === 'storyboard') return !!(r.shot && String(r.shot.combined || '').trim());
  if (kind === 'keyframe') return !!(r.item && String(r.item.prompt || '').trim());
  if (kind === 'keyframeLast') return !!(r.item && String(r.item.lastPrompt || '').trim());
  if (kind === 'shot') return !!(r.item && String(r.item.prompt || '').trim());
  if (kind === 'soundBgm') return !!String(r.bgm || '').trim();
  if (kind === 'soundCue') return !!String(r.sfx || '').trim();
  return false;
}

// Merge ONLY the regenerated item into state; never touch sibling items or sibling shotDone flags.
function flow7ApplyItemResult(kind, key, r, f) {
  if (kind === 'char') {
    const cp = (f.charPrompts || []).find(function (c) { return String(c.key) === String(key); });
    if (cp) { cp.prompt = r.item.prompt; cp.edited = false; }
    f.done.char = false; f.ver.char++;
  } else if (kind === 'charGlobal') {
    f.globalStyle = r.globalStyle;
    f.done.storyboard = false; f.ver.storyboard++;
  } else if (kind === 'storyboard') {
    const row = (f.storyboard || []).find(function (x) { return String(x.label) === String(key); });
    if (row) { row.dur = r.shot.dur || row.dur; row.combined = r.shot.combined; row.sound = r.shot.sound || ''; row.edited = false; }
    f.done.storyboard = false; f.ver.storyboard++;
  } else if (kind === 'keyframe') {
    const kf = (f.keyframes || []).find(function (x) { return String(x.label) === String(key); });
    if (kf) { kf.prompt = r.item.prompt; kf.lastPrompt = String(r.item.lastPrompt || ''); kf.edited = false; }
    f.done.keyframe = false; f.ver.keyframe++;
  } else if (kind === 'keyframeLast') {
    const kf = (f.keyframes || []).find(function (x) { return String(x.label) === String(key); });
    if (kf) { kf.lastPrompt = r.item.lastPrompt; kf.edited = false; }
    f.done.keyframe = false; f.ver.keyframe++;
  } else if (kind === 'shot') {
    const sp = (f.shotPrompts || []).find(function (x) { return String(x.label) === String(key); });
    if (sp) { sp.prompt = r.item.prompt; sp.edited = false; }
    if (f.shotDone) delete f.shotDone[key];
  } else if (kind === 'soundBgm') {
    f.soundBgm = r.bgm;
    f.done.sound = false;
  } else if (kind === 'soundCue') {
    const cue = (f.soundCues || []).find(function (x) { return String(x.label) === String(key); });
    if (cue) cue.sfx = r.sfx;
    f.done.sound = false;
  }
}

function flow7RegenerateItem(kind, key) {
  const f = flow7State(); const p = curP();
  if (!f || !p || f.busy) return;
  const m = flow7SingleTargetMeta(kind, key, f);
  if (!m) { toast('未找到要重新生成的条目，请刷新页面后重试', 'warn'); return; }
  if (!m.basisOk) { toast(m.basisMsg, 'info'); return; }
  let msg;
  if (m.doneLocked) {
    msg = '「' + m.title + '」当前已定稿。确认重新生成后，会依据' + m.basisLabel + '替换这一条内容，并' +
      (m.lockScope === 'shot' ? '仅将本镜恢复为未定稿（其他镜头的定稿状态不变）' : '将「' + FLOW7_META[m.stage].name + '」模块恢复为未定稿（其他条目内容不变）') +
      '，是否继续？';
  } else if (String(m.existing || '').trim()) {
    msg = '依据' + m.basisLabel + '重新生成「' + m.title + '」吗？只替换这一条，其他条目内容与定稿状态不变。';
  } else {
    msg = '依据' + m.basisLabel + '生成「' + m.title + '」吗？只填入这一条，其他条目不变。';
  }
  if (!window.confirm(msg)) return;
  f.busy = 'regen-item:' + kind + ':' + m.key; f.busyStage = m.stage;
  f.busyText = '正在依据当前上游重新生成「' + m.title + '」…（只替换这一条，其他条目不动）';
  f.error = ''; f.errorStage = '';
  renderAll();
  const data = flow7GenerateData(m.stage, f, p);
  data.target = m.target;
  flow7CallGenerate(m.stage, data).then(function (res) {
    f.busy = ''; f.busyStage = ''; f.busyText = '';
    if (!res || !res.ok) {
      f.error = '重新生成「' + m.title + '」失败：' + ((res && res.error) || '未知错误');
      f.errorStage = m.stage;
      toast(f.error, 'warn');
      renderAll();
      return;
    }
    if (!flow7SingleResultValid(kind, res.result)) {
      f.error = '重新生成「' + m.title + '」返回了非单条结果：请完全退出并重新打开 DSH 加载新版插件后端后再试（原内容未改动）';
      f.errorStage = m.stage;
      toast('返回结果格式不符，原内容未改动；请重启 DSH 后重试', 'warn');
      renderAll();
      return;
    }
    flow7ApplyItemResult(kind, m.key, res.result, f);
    flow7WriteToDisk(m.stage, true).then(function (wr) {
      if (!wr.ok) {
        f.error = '新提示词已生成，但' + flow7SaveFailText(m.stage, wr);
        f.errorStage = m.stage;
        toast('新内容已生成，但写入项目文件夹失败', 'warn');
      } else {
        f.error = ''; f.errorStage = '';
        toast('已重新生成「' + m.title + '」，其他条目未改动', 'spark');
      }
      renderAll();
    });
  }).catch(function (err) {
    f.busy = ''; f.busyStage = ''; f.busyText = '';
    f.error = '重新生成「' + m.title + '」请求失败：' + String(err && err.message || err);
    f.errorStage = m.stage;
    toast(f.error, 'warn');
    renderAll();
  });
}
function flow7Regenerate(stage) {
  const f = flow7State();
  if (!f || f.busy) return;
  const hasExisting = stage === 'char' ? (f.charPrompts.length > 0)
    : stage === 'storyboard' ? (f.storyboard.length > 0 || !!String(f.globalStyle || '').trim())
    : stage === 'keyframe' ? f.keyframes.length > 0
    : stage === 'shot' ? f.shotPrompts.length > 0
    : stage === 'sound' ? (!!f.soundBgm || f.soundCues.length > 0) : false;
  if (hasExisting) {
    if (!window.confirm('按最新上游重新生成「' + FLOW7_META[stage].name + '」会覆盖本模块已生成/修改的内容（不会改动上游模块），是否继续？')) return;
  }
  if (stage === 'char' && !String(f.scriptText || '').trim()) { toast('请先在「剧本」模块完成剧本', 'info'); return; }
  if (stage === 'storyboard' && (!String(f.scriptText || '').trim() || !f.charPrompts.length)) { toast('请先完成剧本与角色定稿，再生成脚本', 'info'); return; }
  if (stage === 'keyframe' && !f.storyboard.length) { toast('请先在「脚本」模块完成脚本', 'info'); return; }
  if (stage === 'shot' && !f.storyboard.length) { toast('请先在「脚本」模块完成脚本并生成关键帧提示词', 'info'); return; }
  if (stage === 'sound' && !f.storyboard.length) { toast('请先完成脚本后再生成声音建议', 'info'); return; }
  flow7RunGenerate(stage);
}
// Fresh downstream generation after 定稿 — ONLY invoked when the target module has no existing content.
function flow7AutoGenerateNext(nextStage, f, p) {
  const specs = {
    char: {
      busy: '剧本已定稿并保存，正在调用模型生成角色提示词…（通常 10–60 秒）',
      errPrefix: '剧本已定稿，但生成角色提示词失败：', saveLabel: '角色提示词已生成，但保存失败：',
      data: function () { return { scriptText: f.scriptText, aspect: f.aspect, globalStyle: f.globalStyle, styleHint: f.styleHint || f.globalStyle || '', projectName: p.name, rootDir: f.rootDir, charactersHint: f.characters }; }
    },
    storyboard: {
      busy: '角色已定稿并保存，正在调用模型生成脚本…（通常 20–90 秒）',
      errPrefix: '角色已定稿，但生成脚本失败：', saveLabel: '脚本已生成，但保存失败：',
      data: function () { return { scriptText: f.scriptText, duration: flow7Duration(f), globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, projectName: p.name, rootDir: f.rootDir, existingShots: f.storyboard }; }
    },
    keyframe: {
      busy: '脚本已定稿并保存，正在调用模型生成关键帧提示词…（通常 20–90 秒）',
      errPrefix: '脚本已定稿，但生成关键帧提示词失败：', saveLabel: '关键帧提示词已生成，但保存失败：',
      data: function () { return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, shots: f.storyboard, projectName: p.name, rootDir: f.rootDir }; }
    },
    shot: {
      busy: '关键帧提示词已定稿并保存，正在调用模型生成各镜头分镜提示词…（通常 20–90 秒）',
      errPrefix: '关键帧提示词已定稿，但生成分镜提示词失败：', saveLabel: '分镜提示词已生成，但保存失败：',
      data: function () { return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, shots: f.storyboard, keyframes: f.keyframes, projectName: p.name, rootDir: f.rootDir }; }
    }
  };
  const spec = specs[nextStage];
  if (!spec) return Promise.resolve();
  f.busyStage = nextStage; f.busyText = spec.busy; renderAll();
  return flow7CallGenerate(nextStage, spec.data()).then(function (r) {
    if (!r.ok) throw new Error(spec.errPrefix + r.error);
    flow7ApplyGenerated(nextStage, r.result, f, true);
    return flow7WriteToDisk(nextStage, true).then(function (wr2) {
      if (!wr2.ok) throw new Error(spec.saveLabel + (wr2.error || '未知错误'));
    });
  }).catch(function (err) {
    f.errorStage = nextStage;
    throw err;
  });
}
function flow7Confirm(stage) {
  const f = flow7State(); const p = curP();
  if (!f || !p || f.busy) return;
  if (stage === 'script' && !String(f.scriptText || '').trim()) { toast('剧本正文为空，请先生成或填写剧本', 'info'); return; }
  if (stage === 'char' && (!f.charPrompts.length || f.charPrompts.some(function (c) { return !String(c.prompt || '').trim(); }))) { toast('请先生成并补全所有角色的提示词再定稿', 'info'); return; }
  if (stage === 'storyboard' && (!f.storyboard.length || f.storyboard.some(function (r) { return !String(r.combined || '').trim(); }))) { toast('请先生成并补全所有镜头的综合提示词再定稿', 'info'); return; }
  if (stage === 'keyframe' && (!f.keyframes.length || f.keyframes.some(function (k) { return !String(k.prompt || '').trim(); }))) { toast('请先生成并补全所有镜头关键帧提示词再定稿', 'info'); return; }
  if (stage === 'sound' && !String(f.soundBgm || '').trim() && !f.soundCues.length) { toast('还没有声音建议，请先生成或填写', 'info'); return; }
  if (stage === 'final' && !flow7FallbackFinalVideos(f, p).length) { toast('07.成品 文件夹里还没有成片视频，请先放入最终合成视频', 'info'); return; }
  f.busy = 'confirm:' + stage;
  f.busyStage = ({ script: 'char', char: 'storyboard', storyboard: 'keyframe', keyframe: 'shot' })[stage] || stage;
  f.busyText = FLOW7_CONFIRM_BUSY[stage] || '正在保存定稿…'; f.error = ''; f.errorStage = stage;
  let skippedNext = '';
  renderAll();
  Promise.resolve().then(function () {
    if (stage === 'final') { f.done.final = true; return null; }
    return flow7WriteToDisk(stage, true).then(function (wr) {
      if (!wr.ok) throw new Error(flow7SaveFailText(stage, wr));
      f.done[stage] = true;
      const nextStage = ({ script: 'char', char: 'storyboard', storyboard: 'keyframe', keyframe: 'shot' })[stage] || '';
      if (!nextStage) return null;
      // Protection rule: if downstream already has prompt/text content, NEVER auto-generate over it.
      if (flow7HasStageContent(nextStage, f)) { skippedNext = nextStage; return null; }
      return flow7AutoGenerateNext(nextStage, f, p);
    });
  }).then(function () {
    f.busy = ''; f.busyStage = ''; f.busyText = ''; f.error = ''; f.errorStage = '';
    if (skippedNext) {
      toast(FLOW7_META[stage].name + '已定稿并保存；「' + FLOW7_META[skippedNext].name + '」已有内容，已保留未自动覆盖（可在「' + FLOW7_META[skippedNext].name + '」模块点「重新生成」手动更新）', 'checkCircle');
    } else {
      toast(FLOW7_CONFIRM_DONE[stage] || '已定稿', 'checkCircle');
    }
    renderAll();
  }).catch(function (err) {
    f.busy = ''; f.busyStage = ''; f.busyText = '';
    const msg = String(err && err.message || err);
    f.error = /保存|写入项目文件夹失败/.test(msg) ? msg : msg + '（可稍后在下一模块点「重新生成」重试）';
    toast('定稿未完成，请查看页面顶部提示', 'warn');
    renderAll();
  });
}
function flow7Unlock(stage) {
  const f = flow7State();
  if (!f || f.busy) return;
  f.done[stage] = false;
  f.error = '';
  renderAll();
  toast('已解锁修改；改完记得重新定稿', 'info');
}
function flow7UnlockAllShot() {
  const f = flow7State();
  if (!f || f.busy) return;
  f.shotDone = {};
  f.error = '';
  renderAll();
  toast('已解锁全部镜头，可修改分镜提示词后逐镜重新定稿', 'info');
}
function flow7ConfirmShot(label, all) {
  const f = flow7State();
  if (!f || f.busy) return;
  if (all) {
    if (!f.shotPrompts.length || f.shotPrompts.some(function (it) { return !String(it.prompt || '').trim(); })) { toast('请先补全所有镜头的分镜提示词', 'info'); return; }
    f.busy = 'confirm-all-shot'; f.busyStage = 'shot'; f.busyText = '正在保存全部分镜提示词定稿…'; renderAll();
    flow7WriteToDisk('shot', true).then(function (wr) {
      f.busy = ''; f.busyStage = ''; f.busyText = '';
      if (!wr.ok) { f.error = flow7SaveFailText('shot', wr); f.errorStage = 'shot'; toast('保存失败：' + (wr.error || '未知错误'), 'warn'); renderAll(); return; }
      f.shotPrompts.forEach(function (it) { f.shotDone[it.label] = true; });
      f.error = '';
      toast(FLOW7_CONFIRM_DONE.shot, 'checkCircle');
      renderAll();
    });
    return;
  }
  const it = (f.shotPrompts || []).find(function (x) { return String(x.label) === String(label); });
  if (!it || !String(it.prompt || '').trim()) { toast('该镜分镜提示词为空，请先补全', 'info'); return; }
  f.busy = 'shot:' + label; f.busyStage = 'shot'; f.busyText = '正在保存镜头 ' + label + ' 的分镜定稿…'; renderAll();
  flow7WriteToDisk('shot', true).then(function (wr) {
    f.busy = ''; f.busyStage = ''; f.busyText = '';
    if (!wr.ok) { f.error = flow7SaveFailText('shot', wr); f.errorStage = 'shot'; toast('保存失败：' + (wr.error || '未知错误'), 'warn'); renderAll(); return; }
    f.shotDone[label] = true;
    f.error = '';
    const pr = flow7ShotProgress(f);
    toast(pr.done >= pr.total ? '全部镜头分镜已定稿，分镜模块已变绿' : ('镜头 ' + label + ' 分镜已定稿（' + pr.done + '/' + pr.total + '）'), 'checkCircle');
    renderAll();
  });
}
function flow7UnlockShot(label) {
  const f = flow7State();
  if (!f || f.busy) return;
  delete f.shotDone[label];
  f.error = '';
  renderAll();
  toast('已解锁镜头 ' + label + '，修改后请重新定稿', 'info');
}
const FLOW7_RESET_FALLBACK = '将重置当前项目在插件里保存的 7 模块文本与定稿进度（不会删除项目文件夹里的任何文件），是否继续？';
let flow7ResetResolve = null;

function flow7AskReset() {
  const dlg = byId('dlg-flow7-reset');
  if (!dlg || typeof dlg.showModal !== 'function') {
    return Promise.resolve(window.confirm(FLOW7_RESET_FALLBACK));
  }
  const nameEl = byId('f7-reset-project-name');
  if (nameEl) nameEl.textContent = (curP() && curP().name) || '当前项目';
  if (dlg.open) return Promise.resolve(false);
  return new Promise(function (resolve) {
    flow7ResetResolve = resolve;
    dlg.returnValue = '';
    try {
      dlg.showModal();
    } catch (e) {
      flow7ResetResolve = null;
      resolve(window.confirm(FLOW7_RESET_FALLBACK));
    }
  });
}

(function bindFlow7ResetDialog() {
  const dlg = byId('dlg-flow7-reset');
  if (!dlg || dlg.__f7ResetBound) return;
  dlg.__f7ResetBound = true;
  dlg.addEventListener('close', function () {
    const resolve = flow7ResetResolve;
    flow7ResetResolve = null;
    const confirmed = dlg.returnValue === 'confirm';
    dlg.returnValue = '';
    if (resolve) resolve(confirmed);
  });
})();

function flow7Reset() {
  const p = curP();
  if (!p) return;
  flow7AskReset().then(function (confirmed) {
    if (!confirmed || root.__vsDestroyed) return;
    if (!curP() || curP().id !== p.id) return;
    delete flow7ByProject[p.id];
    renderAll();
  });
}

function exportFlow7Snapshot() {
  const out = {};
  Object.keys(flow7ByProject).forEach(function (pid) {
    const f = flow7ByProject[pid];
    if (!f || typeof f !== 'object' || !state.projects[pid]) return;
    out[pid] = {
      rootDir: f.rootDir || '',
      idea: f.idea || '',
      duration: flow7Duration(f),
      scriptText: f.scriptText || '',
      globalStyle: f.globalStyle || '',
      aspect: f.aspect || '16:9',
      characters: Array.isArray(f.characters) ? f.characters : [],
      charPrompts: Array.isArray(f.charPrompts) ? f.charPrompts : [],
      storyboard: Array.isArray(f.storyboard) ? f.storyboard : [],
      keyframes: Array.isArray(f.keyframes) ? f.keyframes : [],
      shotPrompts: Array.isArray(f.shotPrompts) ? f.shotPrompts : [],
      shotDone: f.shotDone && typeof f.shotDone === 'object' ? f.shotDone : {},
      soundBgm: f.soundBgm || '',
      soundCues: Array.isArray(f.soundCues) ? f.soundCues : [],
      done: f.done && typeof f.done === 'object' ? f.done : {},
      ver: f.ver && typeof f.ver === 'object' ? f.ver : { script: 1, char: 1, storyboard: 1, keyframe: 1 },
      builtVer: f.builtVer && typeof f.builtVer === 'object' ? f.builtVer : { char: 0, storyboard: 0, keyframe: 0, shot: 0 },
      legacyFileName: f.legacyFileName || '',
      scriptGeneratedOnce: !!f.scriptGeneratedOnce
    };
  });
  return out;
}

// ---------------- Media import, paste, drag-drop, inbox & auto-refresh (Phase 1) ----------------
const flow7Inbox = { rootDir: '', open: false, filter: 'all', items: [], busy: false, stagingPromise: null, seq: 1, lastFocus: null, notice: '' };
const flow7UndoBatches = {};
let flow7UndoSeq = 0;
let flow7PickerTarget = null;
let flow7ClickedPasteTarget = null;
let flow7DirectUploads = 0;
let flow7DragHideTimer = null;
let flow7InboxLayer = null;
let flow7InboxGeoObserver = null;
let flow7StatusPill = null;
let flow7FileInput = null;

function flow7EnsureMounts() {
  if (!flow7InboxLayer) {
    flow7InboxLayer = document.createElement('div');
    flow7InboxLayer.id = 'f7-inbox-layer';
    root.appendChild(flow7InboxLayer);
  }
  if (!flow7StatusPill) {
    flow7StatusPill = document.createElement('div');
    flow7StatusPill.className = 'f7-status-pill';
    flow7StatusPill.setAttribute('role', 'status');
    flow7StatusPill.setAttribute('aria-live', 'polite');
    flow7StatusPill.hidden = true;
    root.appendChild(flow7StatusPill);
  }
  if (!flow7FileInput) {
    flow7FileInput = document.createElement('input');
    flow7FileInput.type = 'file';
    flow7FileInput.multiple = true;
    flow7FileInput.className = 'f7-hidden-file-input';
    flow7FileInput.tabIndex = -1;
    flow7FileInput.setAttribute('aria-hidden', 'true');
    root.appendChild(flow7FileInput);
    flow7FileInput.addEventListener('change', function () {
      const files = Array.prototype.slice.call(flow7FileInput.files || []);
      const target = flow7PickerTarget;
      flow7PickerTarget = null;
      flow7FileInput.value = '';
      if (files.length) flow7HandleFilesForTarget(files, target);
    });
  }
}
flow7EnsureMounts();

function flow7ShowStatusPill(text) {
  if (!flow7StatusPill) return;
  flow7StatusPill.textContent = text || '';
  flow7StatusPill.hidden = !text;
}

function flow7MediaKind(file) {
  const ext = String(file && file.name || '').split('.').pop().toLowerCase();
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].indexOf(ext) >= 0) return 'image';
  if (['mp4', 'mov', 'm4v', 'webm', 'mkv'].indexOf(ext) >= 0) return 'video';
  if (['wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac'].indexOf(ext) >= 0) return 'audio';
  const mime = String(file && file.type || '');
  if (mime.indexOf('image/') === 0 && mime !== 'image/svg+xml') return 'image';
  if (mime.indexOf('video/') === 0) return 'video';
  if (mime.indexOf('audio/') === 0) return 'audio';
  return 'other';
}
function flow7TargetKind(targetType) {
  if (targetType === 'char' || targetType === 'keyframe') return 'image';
  if (targetType === 'shot' || targetType === 'final') return 'video';
  if (targetType === 'sound') return 'audio';
  return '';
}
function flow7AcceptForKind(kind) {
  if (kind === 'image') return '.png,.jpg,.jpeg,.webp,.gif,image/*';
  if (kind === 'video') return '.mp4,.mov,.m4v,.webm,.mkv,video/*';
  if (kind === 'audio') return '.wav,.mp3,.m4a,.aac,.ogg,.flac,audio/*';
  return '.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.m4v,.webm,.mkv,.wav,.mp3,.m4a,.aac,.ogg,.flac';
}
function flow7FormatBytes(n) {
  if (!n) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}
function flow7KnownShotLabels(f) {
  const seen = {};
  const out = [];
  [f.storyboard, f.keyframes, f.shotPrompts].forEach(function (arr) {
    (arr || []).forEach(function (it) {
      const l = String(it && it.label != null ? it.label : '').trim();
      if (l && !seen[l]) { seen[l] = true; out.push(l); }
    });
  });
  return out.sort(function (a, b) {
    const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return (pa[0] - pb[0]) || ((pa[1] || 0) - (pb[1] || 0));
  });
}
function flow7TargetLabelText(t) {
  if (!t || !t.targetType) return '';
  if (t.targetType === 'char') return '角色 ' + t.targetKey + ' · 图片';
  if (t.targetType === 'keyframe') return '镜头 ' + t.targetKey + ' · ' + (t.slot === 'first' ? '首帧' : (t.slot === 'last' ? '尾帧' : '参考候选'));
  if (t.targetType === 'shot') return '镜头 ' + t.targetKey + ' · 视频';
  if (t.targetType === 'sound') return (t.targetKey === 'bgm' ? '整体 BGM' : '镜头 ' + t.targetKey + ' 音效') + ' · 音频';
  return '最终成片（07.成品）';
}

function flow7UploadFileRaw(file, target, rootDir, onProgress) {
  return new Promise(function (resolve, reject) {
    let name = file.name || '';
    if (!name) {
      const extMap = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
      name = '粘贴素材-' + Date.now().toString(36) + '.' + (extMap[file.type] || 'png');
    }
    const qs = new URLSearchParams({
      rootDir: rootDir || '',
      targetType: target.targetType,
      targetKey: String(target.targetKey == null ? '' : target.targetKey),
      slot: target.slot || '',
      name: name
    });
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/video-workbench/api/flow7/media/upload?' + qs.toString());
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.timeout = 600000;
    if (xhr.upload) {
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && onProgress) onProgress(Math.min(99, Math.round(e.loaded / e.total * 100)));
      };
    }
    xhr.onload = function () {
      let j = null;
      try { j = JSON.parse(xhr.responseText || '{}'); } catch (e) { /* fall through */ }
      if (xhr.status >= 200 && xhr.status < 300 && j && j.ok) {
        if (onProgress) onProgress(100);
        resolve(j);
      } else {
        reject(new Error(flow7MediaApiErrText(xhr.status, j)));
      }
    };
    xhr.onerror = function () { reject(new Error('上传网络异常')); };
    xhr.ontimeout = function () { reject(new Error('上传超时，请检查文件大小或磁盘状态')); };
    xhr.send(file);
  });
}

function flow7MediaApiErrText(status, j) {
  if (status === 404 && (!j || !j.error || j.error === 'not found' || /not found/i.test(j.error))) {
    return '导入接口未加载（HTTP 404）：请完全退出并重开 DSH 桌面 App 后再试';
  }
  if (j && j.error) return j.error;
  return 'HTTP ' + status + (status === 404 ? '（导入接口未加载，请完全退出并重开 DSH）' : '');
}

function flow7MediaUpdate(payload, rootDirOverride) {
  const f = flow7State();
  const rootDir = rootDirOverride || (f && f.rootDir) || '';
  return fetch('/video-workbench/api/flow7/media/update', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(Object.assign({ rootDir: rootDir }, payload))
  }).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (j) {
      if (!r.ok || !j || !j.ok) throw new Error(flow7MediaApiErrText(r.status, j));
      if (f && f.rootDir === rootDir && rootDir === flow7State().rootDir) {
        if (j.manifest) f.mediaBindings = j.manifest;
        if (j.media) flow7ApplyMediaArrays(f, j.media);
        if (j.folderId) f.folderId = j.folderId;
        if (Array.isArray(j.inboxFiles)) { f.inboxFiles = j.inboxFiles; flow7SyncInboxFromServer(j.inboxFiles, f.mediaBindings || {}); }
      }
      return j;
    });
  });
}

function flow7UploadInboxFileRaw(file, rootDir, onProgress) {
  return new Promise(function (resolve, reject) {
    let name = file.name || '';
    if (!name) {
      const extMap = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4' };
      name = '剪贴板素材-' + Date.now().toString(36) + '.' + (extMap[file.type] || 'png');
    }
    const qs = new URLSearchParams({ rootDir: rootDir || '', name: name });
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/video-workbench/api/flow7/media/inbox/upload?' + qs.toString());
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.timeout = 600000;
    if (xhr.upload) {
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && onProgress) onProgress(Math.min(99, Math.round(e.loaded / e.total * 100)));
      };
    }
    xhr.onload = function () {
      let j = null;
      try { j = JSON.parse(xhr.responseText || '{}'); } catch (e) { /* fall through */ }
      if (xhr.status >= 200 && xhr.status < 300 && j && j.ok) {
        if (onProgress) onProgress(100);
        resolve(j);
      } else {
        reject(new Error(flow7MediaApiErrText(xhr.status, j)));
      }
    };
    xhr.onerror = function () { reject(new Error('写入素材收件箱网络异常')); };
    xhr.ontimeout = function () { reject(new Error('写入素材收件箱超时，请检查文件大小或磁盘状态')); };
    xhr.send(file);
  });
}

function flow7InboxApi(body, rootDirOverride) {
  const f = flow7State();
  const rootDir = rootDirOverride || (f && f.rootDir) || '';
  return fetch('/video-workbench/api/flow7/media/inbox', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(Object.assign({ rootDir: rootDir }, body))
  }).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (j) {
      if (!r.ok || !j || !j.ok) throw new Error(flow7MediaApiErrText(r.status, j));
      if (f && f.rootDir === rootDir && flow7State().rootDir === rootDir) {
        if (j.manifest) f.mediaBindings = j.manifest;
        if (j.media) flow7ApplyMediaArrays(f, j.media);
        if (j.folderId) f.folderId = j.folderId;
        if (Array.isArray(j.inboxFiles)) f.inboxFiles = j.inboxFiles;
      }
      return j;
    });
  });
}

function flow7ShowUndoToast(message, itemIds) {
  const wrap = byId('toast-wrap');
  if (!wrap) { toast(message, 'checkCircle'); return; }
  const batchId = 'ub' + (++flow7UndoSeq);
  flow7UndoBatches[batchId] = (itemIds || []).slice();
  while (wrap.children.length >= 2) wrap.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = 'toast f7-undo-toast';
  const icSpan = document.createElement('span');
  icSpan.className = 'toast-ic';
  icSpan.innerHTML = ic('checkCircle');
  const body = document.createElement('div');
  body.textContent = message + ' ';
  el.appendChild(icSpan); el.appendChild(body);
  if (itemIds && itemIds.length) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'f7-toast-undo-btn';
    b.setAttribute('data-act', 'f7-undo-imports');
    b.setAttribute('data-undo-batch', batchId);
    b.textContent = itemIds.length > 1 ? '撤销全部' : '撤销';
    body.appendChild(b);
  }
  wrap.appendChild(el);
  setTimeout(function () { delete flow7UndoBatches[batchId]; el.remove(); }, 10000);
}

function flow7UndoImportIds(ids) {
  if (!ids || !ids.length) return Promise.resolve();
  const f = flow7State();
  const rootDir = f.rootDir;
  const chain = ids.reduce(function (p, id) {
    return p.then(function () {
      return flow7MediaUpdate({ action: 'undoImport', itemId: id }, rootDir).then(function () {}, function () {});
    });
  }, Promise.resolve());
  return chain.then(function () {
    return flow7LoadDisk({ auto: true });
  }).then(function () {
    renderAll();
    flow7RenderInbox();
    flow7RenderInboxBadge();
    toast('已撤销本次导入（来自收件箱的文件已退回「素材收件箱」）', 'checkCircle');
  });
}

async function flow7RunDirectUploads(tasks, target) {
  const f = flow7State();
  const rootDir = f.rootDir;
  const allIds = [];
  let dupCount = 0;
  const errs = [];
  flow7DirectUploads++;
  for (let i = 0; i < tasks.length; i++) {
    const file = tasks[i].file || tasks[i];
    const itemTarget = tasks[i].target || target;
    flow7ShowStatusPill('正在复制素材到项目目录（' + (i + 1) + '/' + tasks.length + '）… 源文件不会被改动');
    try {
      const res = await flow7UploadFileRaw(file, itemTarget, rootDir, null);
      if (!res.duplicate) allIds.push(res.item.id);
      else dupCount++;
      if (f.rootDir === rootDir && flow7State().rootDir === rootDir) {
        if (res.manifest) f.mediaBindings = res.manifest;
        if (res.media) flow7ApplyMediaArrays(f, res.media);
        if (res.folderId) f.folderId = res.folderId;
        if (itemTarget.targetType === 'shot' && f.shotDone && f.shotDone[itemTarget.targetKey]) {
          const selKey = flow7SelectionKey('shot', itemTarget.targetKey, 'video');
          const currentSel = res.manifest && res.manifest.selected ? res.manifest.selected[selKey] : '';
          if (currentSel !== res.item.id) f.shotMediaNotice[itemTarget.targetKey] = true;
        }
      }
    } catch (err) {
      errs.push(file.name + '：' + String(err && err.message || err));
    }
  }
  flow7DirectUploads = Math.max(0, flow7DirectUploads - 1);
  flow7ShowStatusPill('');
  renderAll();
  if (allIds.length) {
    const head = allIds.length === 1 ? ('已导入「' + (tasks[0].file ? tasks[0].file.name : '素材') + '」') : ('已导入 ' + allIds.length + ' 个素材到对应目录');
    flow7ShowUndoToast(head + (errs.length ? ('（另有 ' + errs.length + ' 个失败）') : ''), allIds);
  }
  if (!allIds.length && dupCount > 0 && !errs.length) toast('这 ' + dupCount + ' 个素材与已有图片/视频内容完全相同，已自动去重，未重复复制', 'info');
  if (errs.length) toast('部分素材未导入：' + errs.slice(0, 2).join('；'), 'warn');
  else if (!allIds.length) toast('没有素材被导入', 'warn');
}

function flow7HandleFilesForTarget(files, target) {
  if (!files || !files.length) return;
  if (!target || target.inbox) { flow7StageFilesToInbox(files, true); return; }
  const f = flow7State();
  const wantKind = flow7TargetKind(target.targetType);
  const okFiles = files.filter(function (file) { return flow7MediaKind(file) === wantKind; });
  const otherFiles = files.filter(function (file) { return flow7MediaKind(file) !== wantKind; });
  if (otherFiles.length) flow7StageFilesToInbox(otherFiles, true, { hintTarget: target });
  if (!okFiles.length) return;

  const tasks = [];
  if (target.targetType === 'keyframe' && target.slot === 'first' && !target.exact) {
    const st = flow7KfSlotState(f, curP(), target.targetKey);
    const hasRealFirst = !!(st.first && !st.first.proto);
    if (!hasRealFirst) {
      tasks.push({ file: okFiles[0], target: { targetType: 'keyframe', targetKey: target.targetKey, slot: 'first' } });
      for (let i = 1; i < okFiles.length; i++) tasks.push({ file: okFiles[i], target: { targetType: 'keyframe', targetKey: target.targetKey, slot: 'ref' } });
    } else {
      for (let i = 0; i < okFiles.length; i++) tasks.push({ file: okFiles[i], target: { targetType: 'keyframe', targetKey: target.targetKey, slot: 'ref' } });
      toast('镜头 ' + target.targetKey + ' 已有首帧，这批图片先放入参考候选（可在候选下点「设首帧」）', 'info');
    }
  } else {
    for (let i = 0; i < okFiles.length; i++) tasks.push({ file: okFiles[i], target: { targetType: target.targetType, targetKey: target.targetKey, slot: target.slot } });
  }
  flow7RunDirectUploads(tasks, target).then(function () {
    // When several files land in an explicit first/last slot at once, keep the FIRST file as the current pick.
    if (target.targetType === 'keyframe' && (target.slot === 'first' || target.slot === 'last') && target.exact && okFiles.length > 1) {
      const mb = flow7Manifest(f);
      const vers = flow7BoundItems(f, 'keyframe', target.targetKey, target.slot);
      if (vers.length) {
        const firstNew = vers[vers.length - okFiles.length] || vers[0];
        if (firstNew && mb.selected[flow7SelectionKey('keyframe', target.targetKey, target.slot)] !== firstNew.id) {
          flow7MediaUpdate({ action: 'select', itemId: firstNew.id, targetType: 'keyframe', targetKey: target.targetKey, slot: target.slot }).then(function () { renderAll(); }, function () {});
        }
      }
    }
  });
}

function flow7OpenFilePicker(target) {
  flow7EnsureMounts();
  flow7PickerTarget = target || { inbox: true };
  flow7FileInput.accept = flow7AcceptForKind(target && target.targetType ? flow7TargetKind(target.targetType) : '');
  flow7FileInput.value = '';
  flow7FileInput.click();
}

function flow7SuggestTarget(name, kind, f) {
  const rawStem = String(name || '').replace(/\.[^.]+$/, '');
  const low = rawStem.toLowerCase();
  const stemCompact = rawStem.replace(/\s+/g, '');
  const cleanAuto = /^jimeng[-_]/i.test(stemCompact) || /^20\d{2}[-_.]\d{1,2}[-_.]\d{1,2}/.test(stemCompact) || /^\d{4,}/.test(stemCompact);
  const charList = f.charPrompts || [];
  if (kind === 'image') {
    for (let i = 0; i < charList.length; i++) {
      const cp = charList[i];
      const key = String(cp.key || '');
      const fullTag = '角色' + key;
      const nameStr = String(cp.name || '');
      const plain = nameStr.replace(/^角色/, '');
      const reAsciiKey = key.length <= 2 ? new RegExp('(?:^|[-_\\s])角色\\s*' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[-_\\s]|$)', 'i') : null;
      const hitTag = stemCompact.indexOf(fullTag) >= 0 || (reAsciiKey && reAsciiKey.test(rawStem)) ||
        (nameStr.length >= 2 && nameStr.indexOf('角色') === 0 && stemCompact.indexOf(nameStr) >= 0) ||
        (plain.length >= 2 && stemCompact.indexOf(plain) >= 0);
      if (hitTag) return { targetType: 'char', targetKey: String(cp.key), slot: 'main', confidence: 'high', reason: '文件名匹配角色 ' + (nameStr || key) };
    }
  }
  if (kind === 'audio' && !/(?:镜头|镜)\s*\d/.test(stemCompact) && /bgm|背景音乐|配乐/i.test(stemCompact)) {
    return { targetType: 'sound', targetKey: 'bgm', slot: 'audio', confidence: 'high', reason: '文件名标注 BGM' };
  }
  if (cleanAuto) return null;
  let m = stemCompact.match(/(?:镜头|镜|shot|clip|片段|视频)\s*[-_#]?\s*(\d{1,3})(?:\s*[-_.]\s*(\d{1,2}))?/i);
  let explicit = true;
  if (!m) {
    m = stemCompact.match(/^0*(\d{1,3})(?:\s*[-_.]\s*(\d{1,2}))?(?:[-_\s]|$)/);
    explicit = false;
  }
  if (!m) return null;
  const num = Number(m[1]);
  if (!num || num > 500) return null;
  const label = m[2] ? (num + '-' + Number(m[2])) : String(num);
  const conf = explicit ? 'high' : 'medium';
  const why = (explicit ? '文件名含镜号 ' : '开头数字像镜号 ') + label;
  if (kind === 'video') return { targetType: 'shot', targetKey: label, slot: 'video', confidence: conf, reason: why };
  if (kind === 'audio') return { targetType: 'sound', targetKey: label, slot: 'audio', confidence: conf, reason: why };
  if (kind === 'image') {
    if (/尾帧|末帧|last/.test(low)) return { targetType: 'keyframe', targetKey: label, slot: 'last', confidence: 'high', reason: why + ' · 尾帧' };
    if (/首帧|起始帧|first/.test(low)) return { targetType: 'keyframe', targetKey: label, slot: 'first', confidence: 'high', reason: why + ' · 首帧' };
    const st = flow7KfSlotState(f, curP(), label);
    const hasRealFirst = !!(st.first && !st.first.proto);
    if (hasRealFirst) return { targetType: 'keyframe', targetKey: label, slot: 'ref', confidence: 'medium', reason: why + ' · 首帧已有图，建议进候选' };
    return { targetType: 'keyframe', targetKey: label, slot: 'first', confidence: conf, reason: why };
  }
  return null;
}

function flow7InboxKindFromExt(ext) {
  const e = String(ext || '').toLowerCase();
  if (/\.(mp4|mov|m4v|webm|mkv)$/.test(e)) return 'video';
  if (/\.(wav|mp3|m4a|aac|ogg|flac)$/.test(e)) return 'audio';
  return 'image';
}

function flow7ComputeInboxSuggestion(name, kind, hint, f) {
  const sug = kind === 'other' ? null : flow7SuggestTarget(name, kind, f);
  let targetType = sug ? sug.targetType : '';
  let targetKey = sug ? sug.targetKey : '';
  let slot = sug ? sug.slot : '';
  let reason = sug ? sug.reason : '未能从文件名判断归属';
  let confidence = sug ? sug.confidence : 'low';
  let usedHint = false;
  if (!sug && hint) {
    if (kind === 'video' && hint.targetType !== 'shot' && hint.targetType !== 'final' && hint.targetKey) {
      targetType = 'shot'; targetKey = hint.targetKey; slot = 'video'; reason = '投放处为图片槽，已改建议到同镜号视频'; confidence = 'medium'; usedHint = true;
    } else if (kind === 'image' && hint.targetType === 'shot' && hint.targetKey) {
      targetType = 'keyframe'; targetKey = hint.targetKey; slot = 'ref'; reason = '投放到视频卡的图片，建议进同镜号参考候选'; confidence = 'medium'; usedHint = true;
    }
  }
  return { targetType: targetType, targetKey: targetKey, slot: slot, reason: reason, confidence: confidence, usedHint: usedHint };
}

function flow7MakeInboxItemFromDisk(sf, manifest, f) {
  const kind = sf.kind || flow7InboxKindFromExt(sf.ext || sf.name);
  const savedT = manifest && manifest.inboxTargets ? manifest.inboxTargets[sf.name] : null;
  const sg = flow7ComputeInboxSuggestion(sf.name, kind, null, f);
  const item = {
    id: 'in_d_' + (++flow7Inbox.seq) + '_' + Math.random().toString(36).slice(2, 7),
    rel: sf.rel, onDisk: true, file: null,
    name: sf.name, size: sf.size || 0, kind: kind, previewUrl: sf.url || '',
    duration: sf.duration || 0, width: sf.width || 0, height: sf.height || 0,
    targetType: savedT ? savedT.targetType : sg.targetType,
    targetKey: savedT ? savedT.targetKey : sg.targetKey,
    slot: savedT ? savedT.slot : sg.slot,
    confidence: savedT ? 'manual' : sg.confidence,
    reason: savedT ? '手动指定（已保存）' : sg.reason,
    manual: !!savedT, usedHint: false,
    status: 'pending', progress: 100, error: ''
  };
  return item;
}

function flow7SyncInboxFromServer(inboxFiles, manifest) {
  if (!Array.isArray(inboxFiles)) return;
  const f = flow7State();
  if (!f) return;
  const serverByRel = {};
  inboxFiles.forEach(function (sf) { if (sf && sf.rel) serverByRel[sf.rel] = sf; });
  const seenRel = {};
  const next = [];
  flow7Inbox.items.forEach(function (it) {
    if (!it.onDisk) {
      if (it.status === 'staging') next.push(it); // upload still in flight; staging loop owns it
      return; // failed pre-upload or orphaned local entries are rebuilt from server list below (keep failed staging with file)
    }
    if (it.rel && serverByRel[it.rel] && !seenRel[it.rel]) {
      seenRel[it.rel] = true;
      const sf = serverByRel[it.rel];
      it.name = sf.name; it.size = sf.size || it.size; it.kind = sf.kind || it.kind;
      if (sf.url) it.previewUrl = sf.url;
      if (sf.duration) it.duration = sf.duration;
      if (sf.width) it.width = sf.width;
      if (sf.height) it.height = sf.height;
      if (it.status !== 'error') it.status = 'pending';
      next.push(it);
    }
  });
  // Keep failed pre-upload items that still hold their local File for retry (never written to disk).
  flow7Inbox.items.forEach(function (it) {
    if (!it.onDisk && it.status === 'error' && it.file && next.indexOf(it) < 0) next.push(it);
  });
  // Append newly discovered files from the inbox folder (Explorer drop, previous session, or just-staged).
  inboxFiles.forEach(function (sf) {
    if (!sf || !sf.rel || seenRel[sf.rel]) return;
    const uploadingSameName = flow7Inbox.items.some(function (x) { return !x.onDisk && x.status === 'staging' && x.name === sf.name; });
    if (uploadingSameName) return;
    seenRel[sf.rel] = true;
    next.push(flow7MakeInboxItemFromDisk(sf, manifest, f));
  });
  flow7Inbox.items = next;
}

function flow7InboxListSig() {
  return JSON.stringify(flow7Inbox.items.map(function (it) {
    return [it.rel || it.id, it.size || 0, it.status, it.targetType || '', it.targetKey || '', it.slot || ''];
  }));
}

function flow7StageFilesToInbox(files, openDrawer, opts) {
  const f = flow7State();
  if (!f || !f.rootDir) return;
  flow7Inbox.rootDir = f.rootDir;
  const hint = opts && opts.hintTarget;
  const skipped = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const kind = flow7MediaKind(file);
    if (kind === 'other') { skipped.push(file.name || '(未命名文件)'); continue; }
    let name = file.name || '';
    if (!name) name = '剪贴板图片-' + (Date.now() + i).toString(36) + '.png';
    const sg = flow7ComputeInboxSuggestion(name, kind, hint, f);
    const item = {
      id: 'in_st_' + (++flow7Inbox.seq) + '_' + Math.random().toString(36).slice(2, 7),
      rel: '', onDisk: false, file: file, name: name, size: file.size || 0, kind: kind,
      previewUrl: '', duration: 0, width: 0, height: 0,
      targetType: sg.targetType, targetKey: sg.targetKey, slot: sg.slot,
      confidence: sg.confidence, reason: sg.reason, manual: false, usedHint: sg.usedHint,
      status: 'staging', progress: 0, error: ''
    };
    try { item.previewUrl = URL.createObjectURL(file); } catch (e) { item.previewUrl = ''; }
    flow7Inbox.items.push(item);
  }
  if (skipped.length) toast('已跳过不支持的文件（仅支持图片 / 视频 / 音频）：' + skipped.slice(0, 3).join('、'), 'warn');
  flow7Inbox.filter = 'all';
  flow7Inbox.notice = '';
  if (openDrawer) flow7OpenInbox(true);
  else { flow7RenderInbox(); flow7RenderInboxBadge(); }
  flow7ProcessInboxStaging();
}

function flow7ProcessInboxStaging() {
  if (flow7Inbox.stagingPromise) return flow7Inbox.stagingPromise;
  const rootDir = flow7Inbox.rootDir || flow7State().rootDir;
  const runNext = function () {
    if (flow7Inbox.rootDir !== rootDir) return Promise.resolve();
    const it = flow7Inbox.items.find(function (x) { return !x.onDisk && x.status === 'staging' && x.file; });
    if (!it) {
      // Persist hint-based suggestions so reload keeps them too.
      const hintTargets = {};
      flow7Inbox.items.forEach(function (x) {
        if (x.onDisk && x.usedHint && x.targetType) hintTargets[x.name] = { targetType: x.targetType, targetKey: x.targetKey, slot: x.slot };
      });
      if (Object.keys(hintTargets).length) flow7InboxApi({ action: 'targets', targets: hintTargets }, rootDir).catch(function () {});
      flow7RenderInbox(); flow7RenderInboxBadge();
      return Promise.resolve();
    }
    flow7RenderInbox(); flow7RenderInboxBadge();
    return flow7UploadInboxFileRaw(it.file, rootDir, function (p) {
      it.progress = p;
      if (flow7InboxLayer) {
        const bar = flow7InboxLayer.querySelector('progress[data-progress-for="' + it.id + '"]');
        const lab = flow7InboxLayer.querySelector('[data-progress-label="' + it.id + '"]');
        if (bar) bar.setAttribute('value', String(p));
        if (lab) lab.textContent = p >= 99 ? '写入收件箱…' : (p + '%');
      }
    }).then(function (res) {
      try { if (it.previewUrl && it.previewUrl.indexOf('blob:') === 0) URL.revokeObjectURL(it.previewUrl); } catch (e) {}
      it.onDisk = true; it.rel = res.rel; it.name = res.name; it.size = res.size || it.size;
      it.previewUrl = res.url || it.previewUrl; it.file = null; it.status = 'pending'; it.progress = 100;
      if (flow7Inbox.rootDir === rootDir) {
        const f = flow7State();
        if (res.manifest) f.mediaBindings = res.manifest;
        if (Array.isArray(res.inboxFiles)) flow7SyncInboxFromServer(res.inboxFiles, f.mediaBindings || {});
        f.inboxFiles = res.inboxFiles || f.inboxFiles;
      }
      flow7RenderInbox(); flow7RenderInboxBadge();
      return runNext();
    }).catch(function (err) {
      it.status = 'error'; it.error = String(err && err.message || err);
      flow7RenderInbox(); flow7RenderInboxBadge();
      return runNext();
    });
  };
  const p = runNext().then(function (v) { flow7Inbox.stagingPromise = null; return v; }, function (e) { flow7Inbox.stagingPromise = null; throw e; });
  flow7Inbox.stagingPromise = p;
  return p;
}

function flow7ScheduleChromeInboxBadge() {
  try { flow7RenderInboxBadge(); } catch (e) { /* ignore */ }
}
function flow7RenderInboxBadge() {
  const btn = root.querySelector('#project-pills .f7-inbox-top-btn');
  if (!btn) return;
  const n = flow7Inbox.items.length;
  btn.textContent = n ? ('素材收件箱 (' + n + ')') : '素材收件箱';
  btn.setAttribute('aria-expanded', flow7Inbox.open ? 'true' : 'false');
}
function flow7SyncInboxProject() {
  const f = flow7State();
  if (!f) return;
  if (flow7Inbox.rootDir !== f.rootDir) {
    flow7ResetInboxForRoot(f.rootDir);
    if (Array.isArray(f.inboxFiles)) flow7SyncInboxFromServer(f.inboxFiles, f.mediaBindings || {});
    flow7RenderInbox();
    flow7RenderInboxBadge();
  }
}

function flow7InboxTargetValue(t) {
  return t && t.targetType ? (t.targetType + '|' + t.targetKey + '|' + t.slot) : '';
}
function flow7InboxTargetOptions(item, f) {
  const labels = flow7KnownShotLabels(f);
  const curVal = flow7InboxTargetValue(item);
  const vals = {};
  const groups = [];
  const mk = function (title, arr) { if (arr.length) groups.push({ title: title, opts: arr }); };
  const add = function (t, label, groupArr) { const v = flow7InboxTargetValue(t); vals[v] = true; groupArr.push({ v: v, label: label }); };
  if (item.kind === 'image') {
    const cg = [];
    (f.charPrompts || []).forEach(function (cp) { add({ targetType: 'char', targetKey: cp.key, slot: 'main' }, cp.name || ('角色' + cp.key), cg); });
    mk('角色图片', cg);
    const fg = [], lg = [], rg = [];
    labels.forEach(function (l) {
      add({ targetType: 'keyframe', targetKey: l, slot: 'first' }, '镜头 ' + l + ' · 首帧', fg);
      add({ targetType: 'keyframe', targetKey: l, slot: 'last' }, '镜头 ' + l + ' · 尾帧', lg);
      add({ targetType: 'keyframe', targetKey: l, slot: 'ref' }, '镜头 ' + l + ' · 参考候选', rg);
    });
    mk('关键帧 · 首帧', fg); mk('关键帧 · 尾帧', lg); mk('关键帧 · 参考候选', rg);
  } else if (item.kind === 'video') {
    const sg = [];
    labels.forEach(function (l) { add({ targetType: 'shot', targetKey: l, slot: 'video' }, '镜头 ' + l + ' · 分镜视频', sg); });
    mk('分镜视频', sg);
    add({ targetType: 'final', targetKey: 'final', slot: 'video' }, '最终成片（07.成品）', sg);
    if (!sg.length) add({ targetType: 'final', targetKey: 'final', slot: 'video' }, '最终成片（07.成品）', sg);
  } else if (item.kind === 'audio') {
    const ag = [];
    add({ targetType: 'sound', targetKey: 'bgm', slot: 'audio' }, '整体背景音乐 BGM', ag);
    labels.forEach(function (l) { add({ targetType: 'sound', targetKey: l, slot: 'audio' }, '镜头 ' + l + ' · 音效', ag); });
    mk('声音音频', ag);
  }
  if (curVal && !vals[curVal]) {
    const nice = flow7TargetLabelText(item);
    groups.push({ title: '当前指定', opts: [{ v: curVal, label: nice || ('镜头 ' + item.targetKey) }] });
  }
  let html = '<option value="">待认领（选择归属…）</option>';
  groups.forEach(function (g) {
    html += '<optgroup label="' + esc(g.title) + '">' + g.opts.map(function (o) {
      return '<option value="' + esc(o.v) + '"' + (o.v === curVal ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('') + '</optgroup>';
  });
  return html;
}

function flow7AspectShort(w, h) {
  if (!w || !h) return '';
  const r = w / h;
  const defs = [[16 / 9, '16:9'], [9 / 16, '9:16'], [4 / 3, '4:3'], [3 / 4, '3:4'], [1, '1:1']];
  for (let i = 0; i < defs.length; i++) if (Math.abs(r - defs[i][0]) / defs[i][0] < 0.06) return defs[i][1];
  return w > h ? '横屏' : (w < h ? '竖屏' : '方形');
}
function flow7InboxWarnings(item, f) {
  const out = [];
  if (item.kind === 'video') {
    const asp = flow7AspectShort(item.width, item.height);
    const wantAsp = String(f.aspect || '').trim();
    if (asp && wantAsp && /^\d+:\d+$/.test(wantAsp) && asp !== wantAsp && (wantAsp === '16:9' || wantAsp === '9:16' || wantAsp === '4:3' || wantAsp === '3:4' || wantAsp === '1:1')) {
      out.push('画幅 ' + asp + ' 与全局设定 ' + wantAsp + ' 不一致');
    }
    if (item.duration && item.targetType === 'shot' && item.targetKey) {
      const row = (f.storyboard || []).find(function (r) { return String(r.label) === String(item.targetKey); });
      const plan = row ? parseFloat(row.dur) : NaN;
      if (isFinite(plan) && item.duration < plan - 0.15) out.push('实测 ' + item.duration.toFixed(2) + 's < 计划 ' + plan + 's');
    }
  }
  if (!item.targetType) return out;
  if (item.targetType === 'keyframe' && (item.slot === 'first' || item.slot === 'last')) {
    const cur = flow7SelectedBound(f, 'keyframe', item.targetKey, item.slot);
    if (cur) out.push('当前已有' + (item.slot === 'first' ? '首帧' : '尾帧') + '，确认后将切换显示为新图（旧文件保留）');
  }
  return out;
}

function flow7SyncInboxGeometry() {
  if (!flow7InboxLayer || !flow7Inbox.open) return;
  const drawer = flow7InboxLayer.querySelector('.f7-inbox-drawer');
  if (!drawer) return;
  const boundsEl = root.querySelector('.app-body') || root.querySelector('.studio');
  const rRect = root.getBoundingClientRect();
  if (!rRect.height) return;
  const bRect = boundsEl ? boundsEl.getBoundingClientRect() : rRect;
  const top = Math.max(0, Math.round(bRect.top - rRect.top));
  const bottom = Math.min(Math.round(rRect.height), Math.round(bRect.bottom - rRect.top));
  drawer.style.top = top + 'px';
  drawer.style.height = Math.max(200, bottom - top) + 'px';
}

function flow7WatchInboxGeometry() {
  if (flow7InboxGeoObserver) { flow7InboxGeoObserver.disconnect(); flow7InboxGeoObserver = null; }
  if (!flow7Inbox.open) return;
  flow7SyncInboxGeometry();
  const boundsEl = root.querySelector('.app-body') || root.querySelector('.studio');
  if (boundsEl && typeof ResizeObserver !== 'undefined') {
    flow7InboxGeoObserver = new ResizeObserver(function () { flow7SyncInboxGeometry(); });
    flow7InboxGeoObserver.observe(boundsEl);
  }
}

function flow7OpenInbox(open, triggerEl, opts) {
  const f = flow7State();
  if (flow7Inbox.rootDir !== f.rootDir) { flow7ResetInboxForRoot(f.rootDir); }
  if (open) {
    flow7Inbox.lastFocus = triggerEl || (root.querySelector(':focus') && root.contains(root.querySelector(':focus')) ? root.querySelector(':focus') : null);
    flow7Inbox.open = true;
    flow7RenderInbox();
    flow7WatchInboxGeometry();
    const drawer = flow7InboxLayer && flow7InboxLayer.querySelector('.f7-inbox-drawer');
    if (drawer) drawer.focus({ preventScroll: true });
    // Refresh staged folder contents immediately on open so Explorer-side additions appear right away.
    flow7InboxApi({ action: 'list' }, f.rootDir).then(function (j) {
      if (!j || !flow7Inbox.open) return;
      flow7SyncInboxFromServer(j.inboxFiles || [], j.manifest || f.mediaBindings || {});
      flow7RenderInbox(); flow7RenderInboxBadge();
    }).catch(function () { /* non-fatal: cached items still shown */ });
  } else {
    flow7Inbox.open = false;
    if (flow7InboxGeoObserver) { flow7InboxGeoObserver.disconnect(); flow7InboxGeoObserver = null; }
    flow7RenderInbox();
    const back = flow7Inbox.lastFocus;
    flow7Inbox.lastFocus = null;
    if (!opts || opts.restoreFocus !== false) {
      if (back && back.isConnected) back.focus();
      else { const b = root.querySelector('#project-pills .f7-inbox-top-btn'); if (b) b.focus(); }
    }
  }
  root.classList.toggle('f7-inbox-open', flow7Inbox.open);
  flow7RenderInboxBadge();
}

function flow7ResetInboxForRoot(rootDir) {
  flow7Inbox.items.forEach(function (it) { try { if (it.previewUrl) URL.revokeObjectURL(it.previewUrl); } catch (e) {} });
  flow7Inbox.items = [];
  flow7Inbox.busy = false;
  flow7Inbox.filter = 'all';
  flow7Inbox.notice = '';
  flow7Inbox.rootDir = rootDir || '';
  flow7Inbox.open = false;
  root.classList.remove('f7-inbox-open');
}

function flow7RenderInbox() {
  flow7EnsureMounts();
  if (!flow7InboxLayer) return;
  if (!flow7Inbox.open) {
    if (flow7InboxLayer.innerHTML) flow7InboxLayer.innerHTML = '';
    return;
  }
  const f = flow7State();
  const prevList = flow7InboxLayer.querySelector('.f7-inbox-list');
  const prevScroll = prevList ? prevList.scrollTop : 0;
  const focused = root.querySelector(':focus');
  const hadLayerFocus = !!(focused && flow7InboxLayer.contains(focused));
  const fk = hadLayerFocus ? focused.getAttribute('data-fk') : '';

  const pendingItems = flow7Inbox.items;
  const withTarget = pendingItems.filter(function (it) { return !!it.targetType && it.kind !== 'other'; });
  const unmatched = pendingItems.filter(function (it) { return !it.targetType || it.kind === 'other'; });
  const readyCount = withTarget.length;
  const shown = flow7Inbox.filter === 'matched' ? withTarget : (flow7Inbox.filter === 'unmatched' ? unmatched : pendingItems);

  let itemsHtml = '';
  if (!shown.length) {
    itemsHtml = '<div class="f7-inbox-empty">' + (pendingItems.length ? '当前筛选下没有素材' : '「素材收件箱」文件夹里还没有素材<br><span>拖到页面空白处、点「选择文件」，或直接把文件放进项目里的 素材收件箱/ 文件夹</span>') + '</div>';
  } else {
    itemsHtml = shown.map(function (it) {
      const warns = flow7InboxWarnings(it, f);
      const metaBits = [];
      if (it.size) metaBits.push(flow7FormatBytes(it.size));
      if (it.duration) metaBits.push(it.duration.toFixed(2) + 's');
      if (it.width && it.height) metaBits.push(it.width + '×' + it.height);
      const metaHtml = esc(metaBits.join(' · ') || '待识别') + (it.onDisk ? ' · <span class="f7-inbox-loc">已存于 素材收件箱/</span>' : ' · 写入中');
      const canDrag = it.onDisk;
      const thumb = (it.kind === 'image' && it.previewUrl)
        ? '<button type="button" class="f7-inbox-thumb is-img" data-act="f7-inbox-preview" data-inbox-id="' + esc(it.id) + '"' + (canDrag ? ' draggable="true" data-inbox-drag="' + esc(it.id) + '"' : '') + ' title="点击预览' + (canDrag ? '；也可拖到卡片上直接移动归档' : '') + '"><img src="' + esc(it.previewUrl) + '" alt=""></button>'
        : (it.kind === 'video' && it.previewUrl
          ? '<button type="button" class="f7-inbox-thumb is-video" data-act="f7-inbox-preview" data-inbox-id="' + esc(it.id) + '"' + (canDrag ? ' draggable="true" data-inbox-drag="' + esc(it.id) + '"' : '') + ' title="点击预览视频"><span>' + ic('play') + '</span></button>'
          : '<div class="f7-inbox-thumb is-icon">' + ic(it.kind === 'audio' ? 'audio' : (it.kind === 'other' ? 'warn' : 'image')) + '</div>');
      const confTag = !it.onDisk && it.status === 'staging'
        ? '<span class="f7-inbox-conf is-mid">正在存入素材收件箱文件夹…</span>'
        : (it.targetType ? '<span class="f7-inbox-conf ' + (it.confidence === 'high' ? 'is-high' : 'is-mid') + '">' + esc(it.reason || '已建议') + '</span>' : '<span class="f7-inbox-conf is-low">待认领（仍在 素材收件箱/）</span>');
      let progressHtml = '';
      if (it.status === 'staging') {
        progressHtml = '<div class="f7-inbox-progress"><progress max="100" value="' + esc(it.progress || 0) + '" data-progress-for="' + esc(it.id) + '" aria-label="' + esc(it.name + ' 写入收件箱进度') + '"></progress><span data-progress-label="' + esc(it.id) + '">' + esc(it.progress || 0) + '%</span></div>';
      } else if (it.status === 'moving') {
        progressHtml = '<div class="f7-inbox-progress"><progress max="100" aria-label="' + esc(it.name + ' 移动归档中') + '"></progress><span>移动中…</span></div>';
      }
      const canRemove = !flow7Inbox.busy && it.status !== 'staging' && it.status !== 'moving';
      return '<article class="f7-inbox-item' + (it.status === 'error' ? ' is-error' : '') + '" data-inbox-item="' + esc(it.id) + '">' +
        thumb +
        '<div class="f7-inbox-body">' +
          '<div class="f7-inbox-name" title="' + esc(it.name) + '">' + esc(it.name) + '</div>' +
          '<div class="f7-inbox-meta">' + metaHtml + '</div>' +
          '<div class="f7-inbox-reason">' + confTag + '</div>' +
          '<label class="f7-sr-only" for="sel-' + esc(it.id) + '">素材归属</label>' +
          '<select id="sel-' + esc(it.id) + '" class="f7-input f7-inbox-select" data-f7-inbox-target="' + esc(it.id) + '" data-fk="sel:' + esc(it.id) + '"' + (flow7Inbox.busy || it.status === 'moving' ? ' disabled' : '') + '>' +
            flow7InboxTargetOptions(it, f) +
          '</select>' +
          (warns.length ? '<div class="f7-inbox-warns">' + warns.map(function (w) { return '<span>' + ic('warn') + esc(w) + '</span>'; }).join('') + '</div>' : '') +
          progressHtml +
          (it.error ? '<div class="f7-inbox-error" role="alert">' + esc(it.error) + '</div>' : '') +
        '</div>' +
        '<button type="button" class="f7-inbox-remove" data-act="f7-inbox-remove" data-inbox-id="' + esc(it.id) + '" data-fk="rm:' + esc(it.id) + '" aria-label="从素材收件箱移除 ' + esc(it.name) + '" title="' + (it.onDisk ? '从 素材收件箱/ 删除这份暂存副本（外部原文件不动）' : '移除未写入的暂存项') + '"' + (canRemove ? '' : ' disabled') + '>×</button>' +
      '</article>';
    }).join('');
  }

  flow7InboxLayer.innerHTML = '<aside class="f7-inbox-drawer" role="dialog" aria-label="素材收件箱" aria-modal="false" tabindex="-1">' +
    '<div class="f7-inbox-head">' +
      '<div><h3>' + ic('folder') + ' 素材收件箱</h3><p>未匹配素材先存进 素材收件箱/ 文件夹 · 选好归属确认后移动进对应模块目录</p></div>' +
    '</div>' +
    '<div class="f7-inbox-actions-top">' +
      '<button type="button" class="btn btn-sm" data-act="f7-inbox-pick" data-fk="pick"' + (flow7Inbox.busy ? ' disabled' : '') + '>选择文件…</button>' +
      '<button type="button" class="btn btn-sm btn-ghost" data-act="f7-inbox-fill-empty" data-fk="fill"' + (flow7Inbox.busy || !unmatched.length ? ' disabled' : '') + ' title="把待认领素材按顺序预填到空缺镜头（仍需确认归档）">按顺序填空缺</button>' +
    '</div>' +
    '<div class="f7-inbox-tabs" role="group" aria-label="筛选收件箱素材">' +
      [['all', '全部 ' + pendingItems.length], ['matched', '已匹配 ' + withTarget.length], ['unmatched', '待认领 ' + unmatched.length]].map(function (d) {
        return '<button type="button" class="f7-inbox-tab' + (flow7Inbox.filter === d[0] ? ' active' : '') + '" data-act="f7-inbox-filter" data-filter="' + d[0] + '" data-fk="tab:' + d[0] + '" aria-pressed="' + (flow7Inbox.filter === d[0] ? 'true' : 'false') + '">' + d[1] + '</button>';
      }).join('') +
    '</div>' +
    '<div class="f7-inbox-list">' + itemsHtml + '</div>' +
    '<div class="f7-inbox-foot">' +
      (flow7Inbox.notice ? '<div class="f7-inbox-notice" role="status" aria-live="polite">' + esc(flow7Inbox.notice) + '</div>' : '') +
      '<button type="button" class="btn btn-primary f7-inbox-archive" data-act="f7-inbox-archive" data-fk="archive"' + (flow7Inbox.busy || !readyCount ? ' disabled' : '') + '>' +
        (flow7Inbox.busy ? '正在归档…' : '确认归档' + (readyCount ? '（' + readyCount + '）' : '')) + '</button>' +
      '<span class="f7-inbox-foot-hint">' + (unmatched.length ? ('剩余 ' + unmatched.length + ' 个未匹配素材继续保留在 素材收件箱/ 文件夹') : '确认后从 素材收件箱/ 移动到对应模块目录；撤销会移回收件箱') + '</span>' +
    '</div>' +
  '</aside>';

  const list = flow7InboxLayer.querySelector('.f7-inbox-list');
  if (list) list.scrollTop = prevScroll;
  if (fk) {
    const next = flow7InboxLayer.querySelector('[data-fk="' + CSS.escape(fk) + '"]');
    if (next && !next.disabled) next.focus({ preventScroll: true });
    else if (hadLayerFocus) { const d = flow7InboxLayer.querySelector('.f7-inbox-drawer'); if (d) d.focus({ preventScroll: true }); }
  } else if (hadLayerFocus) {
    const d = flow7InboxLayer.querySelector('.f7-inbox-drawer');
    if (d) d.focus({ preventScroll: true });
  }
}

async function flow7ArchiveInbox() {
  if (flow7Inbox.busy) return;
  const f = flow7State();
  const rootDir = f.rootDir;
  const retryStaging = flow7Inbox.items.filter(function (it) { return !it.onDisk && it.file && it.status === 'error'; });
  if (retryStaging.length) {
    retryStaging.forEach(function (it) { it.status = 'staging'; it.error = ''; });
    await flow7ProcessInboxStaging();
  }
  const targets = flow7Inbox.items.filter(function (it) { return it.onDisk && it.targetType && it.slot && it.kind !== 'other'; });
  if (!targets.length) {
    const stillStaging = flow7Inbox.items.some(function (it) { return it.status === 'staging'; });
    toast(stillStaging ? '素材正在写入「素材收件箱」文件夹，请稍候再确认归档' : '没有已填写归属的待归档素材（未匹配项会先留在 素材收件箱/ 文件夹）', 'info');
    return;
  }
  flow7Inbox.busy = true; flow7Inbox.notice = '';
  targets.forEach(function (it) { it.status = 'moving'; it.error = ''; });
  flow7RenderInbox();
  let okCount = 0, failCount = 0, apiMissingCount = 0;
  const okIds = [];
  try {
    const res = await flow7InboxApi({
      action: 'assign',
      items: targets.map(function (it) { return { name: it.name, targetType: it.targetType, targetKey: it.targetKey, slot: it.slot }; })
    }, rootDir);
    const byName = {};
    (res.results || []).forEach(function (r) { byName[r.name] = r; });
    targets.forEach(function (it) {
      const r = byName[it.name];
      if (r && r.ok) {
        it.status = 'done';
        okCount++;
        if (!r.duplicate && r.item) okIds.push(r.item.id);
        if (r.item && it.targetType === 'shot' && f.shotDone && f.shotDone[it.targetKey]) {
          const sel = res.manifest && res.manifest.selected ? res.manifest.selected[flow7SelectionKey('shot', it.targetKey, 'video')] : '';
          if (sel !== r.item.id) f.shotMediaNotice[it.targetKey] = true;
        }
      } else {
        it.status = 'error'; failCount++;
        it.error = (r && r.error) || '移动归档失败';
        if (it.error.indexOf('接口未加载') >= 0) apiMissingCount++;
      }
    });
    if (Array.isArray(res.inboxFiles)) flow7SyncInboxFromServer(res.inboxFiles, res.manifest || f.mediaBindings || {});
  } catch (err) {
    const msg = String(err && err.message || err);
    targets.forEach(function (it) {
      if (it.status !== 'done') {
        it.status = 'error'; it.error = msg;
        if (msg.indexOf('接口未加载') >= 0) apiMissingCount++;
      }
    });
    failCount = targets.filter(function (it) { return it.status !== 'done'; }).length;
  }
  // Remove any local leftover done markers; remaining items are unserved/failed items still in 素材收件箱.
  flow7Inbox.items = flow7Inbox.items.filter(function (it) { return it.status !== 'done'; });
  flow7Inbox.busy = false;
  flow7Inbox.notice = (apiMissingCount && !okCount)
    ? '归档接口未加载：当前 DSH 仍在运行旧后端。请完全退出并重开 DSH 桌面 App（只按 Ctrl+R 不够）——素材已保存在项目「素材收件箱」文件夹里不会丢，重启后会自动出现在这里。'
    : '本次归档成功 ' + okCount + ' 个（已从 素材收件箱 移动文件到目标目录）' + (failCount ? ('，失败 ' + failCount + ' 个（文件仍保留在 素材收件箱/ 文件夹，可改后重试）') : '');
  if (flow7State().rootDir === rootDir) renderAll();
  flow7RenderInbox();
  flow7RenderInboxBadge();
  if (okIds.length) flow7ShowUndoToast('已移动归档 ' + okIds.length + ' 个素材（点击撤销可移回素材收件箱）' + (failCount ? ('，' + failCount + ' 个未成功') : ''), okIds);
  if (apiMissingCount && !okIds.length) toast('归档接口未加载：请完全退出并重开 DSH；素材已保存在 素材收件箱/ 文件夹不会丢', 'warn');
  else if (!okIds.length) toast('本次没有文件成功归档，请查看列表里的错误原因', 'warn');
}

function flow7FillInboxEmptyTargets() {
  const f = flow7State();
  const unassigned = flow7Inbox.items.filter(function (it) { return !it.targetType && it.kind !== 'other'; });
  if (!unassigned.length) return;
  const labels = flow7KnownShotLabels(f);
  let cursor = 0;
  const pairs = [];
  unassigned.forEach(function (it) {
    while (cursor < labels.length) {
      const l = labels[cursor++];
      if (it.kind === 'video') {
        const st = flow7ShotState(f, curP(), l);
        const alreadyPlanned = pairs.some(function (p) { return p.targetType === 'shot' && p.targetKey === l; });
        if (!st.selected && !alreadyPlanned) { pairs.push({ it: it, targetType: 'shot', targetKey: l, slot: 'video' }); return; }
      } else if (it.kind === 'image') {
        const st = flow7KfSlotState(f, curP(), l);
        const alreadyPlanned = pairs.some(function (p) { return p.targetType === 'keyframe' && p.targetKey === l && p.slot === 'first'; });
        if ((!st.first || st.first.proto) && !alreadyPlanned) { pairs.push({ it: it, targetType: 'keyframe', targetKey: l, slot: 'first' }); return; }
      } else if (it.kind === 'audio') {
        pairs.push({ it: it, targetType: 'sound', targetKey: l, slot: 'audio' }); return;
      }
    }
  });
  if (!pairs.length) { toast('没有可对应的空缺镜头了，请用下拉框手动指定目标', 'info'); return; }
  if (!window.confirm('将按当前列表顺序为 ' + pairs.length + ' 个素材填入空缺镜头目标（例如第 1 个填到镜头 ' + pairs[0].targetKey + '）。这里只预填归属下拉框、不会移动文件（文件仍在 素材收件箱/ 文件夹），确认后再点「确认归档」移动，是否继续？')) return;
  const tmap = {};
  pairs.forEach(function (p) {
    p.it.targetType = p.targetType; p.it.targetKey = p.targetKey; p.it.slot = p.slot;
    p.it.confidence = 'manual'; p.it.reason = '按顺序填入空缺位'; p.it.manual = true; p.it.error = '';
    if (p.it.onDisk) tmap[p.it.name] = { targetType: p.targetType, targetKey: p.targetKey, slot: p.slot };
  });
  if (Object.keys(tmap).length) flow7InboxApi({ action: 'targets', targets: tmap }).catch(function () {});
  flow7RenderInbox();
}

function flow7ClearDropHighlights() {
  Array.prototype.forEach.call(root.querySelectorAll('.f7-drop-over'), function (el) { el.classList.remove('f7-drop-over'); });
}
function flow7IsFileDrag(e) {
  const types = e.dataTransfer && e.dataTransfer.types ? Array.prototype.slice.call(e.dataTransfer.types) : [];
  return types.indexOf('Files') >= 0;
}
function flow7IsInboxItemDrag(e) {
  const types = e.dataTransfer && e.dataTransfer.types ? Array.prototype.slice.call(e.dataTransfer.types) : [];
  return types.indexOf('text/x-vw-inbox') >= 0;
}
function flow7ZoneTargetFromEl(el) {
  if (!el || !el.getAttribute) return null;
  return {
    targetType: el.getAttribute('data-drop-type') || '',
    targetKey: el.getAttribute('data-drop-key') || '',
    slot: el.getAttribute('data-drop-slot') || '',
    exact: el.classList.contains('f7-kf-slot')
  };
}

function flow7ClearClickedPasteTarget() {
  flow7ClickedPasteTarget = null;
  Array.prototype.forEach.call(root.querySelectorAll('.f7-paste-clicked'), function (el) { el.classList.remove('f7-paste-clicked'); });
}

function flow7BindMediaEvents() {
  root.__vsCleanups = root.__vsCleanups || [];
  root.addEventListener('pointerdown', function (e) {
    if (root.__vsDestroyed) return;
    const t = e.target;
    const inDrawer = t && t.closest && t.closest('#f7-inbox-layer');
    const zone = !inDrawer && t && t.closest ? t.closest('[data-drop-type]') : null;
    if (zone && root.contains(zone)) {
      flow7ClearClickedPasteTarget();
      const st = flow7State();
      flow7ClickedPasteTarget = Object.assign(flow7ZoneTargetFromEl(zone), { rootDir: st && st.rootDir });
      zone.classList.add('f7-paste-clicked');
    } else if (!inDrawer) {
      flow7ClearClickedPasteTarget();
    }
  });
  root.addEventListener('dragstart', function (e) {
    const dragEl = e.target && e.target.closest ? e.target.closest('[data-inbox-drag]') : null;
    if (dragEl && e.dataTransfer) {
      try { e.dataTransfer.setData('text/x-vw-inbox', dragEl.getAttribute('data-inbox-drag')); e.dataTransfer.effectAllowed = 'copy'; } catch (err) {}
    }
  });
  root.addEventListener('dragover', function (e) {
    if (root.__vsDestroyed) return;
    const t = e.target;
    const zone = t && t.closest ? t.closest('[data-drop-type]') : null;
    if (flow7IsInboxItemDrag(e)) {
      flow7ClearDropHighlights();
      if (zone) {
        e.preventDefault();
        zone.classList.add('f7-drop-over');
        flow7ShowStatusPill('松开后从「素材收件箱」移动到：' + flow7TargetLabelText(flow7ZoneTargetFromEl(zone)));
      } else {
        flow7ShowStatusPill('');
      }
      return;
    }
    if (!flow7IsFileDrag(e)) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
    root.__vsFileDragOver = true;
    if (flow7DragHideTimer) clearTimeout(flow7DragHideTimer);
    flow7DragHideTimer = setTimeout(function () { root.__vsFileDragOver = false; flow7ClearDropHighlights(); flow7ShowStatusPill(''); }, 380);
    flow7ClearDropHighlights();
    const inDrawer = t && t.closest && t.closest('#f7-inbox-layer');
    if (zone && !inDrawer) {
      zone.classList.add('f7-drop-over');
      flow7ShowStatusPill('松开归入：' + flow7TargetLabelText(flow7ZoneTargetFromEl(zone)));
    } else {
      flow7ShowStatusPill('松开进入「素材收件箱」，自动预匹配镜号后再确认归档');
    }
  });
  root.addEventListener('dragleave', function (e) {
    if (!e.relatedTarget || !root.contains(e.relatedTarget)) {
      root.__vsFileDragOver = false;
      if (flow7DragHideTimer) { clearTimeout(flow7DragHideTimer); flow7DragHideTimer = null; }
      flow7ClearDropHighlights();
      if (!flow7DirectUploads) flow7ShowStatusPill('');
    }
  });
  root.addEventListener('drop', function (e) {
    if (root.__vsDestroyed) return;
    flow7ClearDropHighlights();
    root.__vsFileDragOver = false;
    if (flow7DragHideTimer) { clearTimeout(flow7DragHideTimer); flow7DragHideTimer = null; }
    const t = e.target;
    const inDrawer = t && t.closest && t.closest('#f7-inbox-layer');
    const zone = t && t.closest ? t.closest('[data-drop-type]') : null;
    if (flow7IsInboxItemDrag(e)) {
      e.preventDefault(); e.stopPropagation();
      flow7ShowStatusPill('');
      if (zone && !inDrawer) {
        const id = e.dataTransfer.getData('text/x-vw-inbox');
        const it = flow7Inbox.items.find(function (x) { return x.id === id; });
        if (it) {
          const zt = flow7ZoneTargetFromEl(zone);
          if (flow7TargetKind(zt.targetType) === it.kind) {
            if (!it.onDisk) {
              it.targetType = zt.targetType; it.targetKey = zt.targetKey; it.slot = zt.slot;
              it.confidence = 'manual'; it.reason = '手动拖到目标指定'; it.manual = true;
              flow7RenderInbox();
              toast('已预填归属到 ' + flow7TargetLabelText(zt) + '（正在写入收件箱文件夹，稍候点「确认归档」移动）', 'info');
            } else {
              it.status = 'moving'; it.error = ''; flow7RenderInbox();
              flow7InboxApi({ action: 'assign', items: [{ name: it.name, targetType: zt.targetType, targetKey: zt.targetKey, slot: zt.slot, select: (zt.exact && (zt.slot === 'first' || zt.slot === 'last')) || undefined }] }).then(function (res) {
                const r = (res.results || [])[0];
                if (!r || !r.ok) {
                  it.status = 'error'; it.error = (r && r.error) || '移动失败';
                  flow7RenderInbox(); flow7RenderInboxBadge();
                  toast('移动失败：' + it.error, 'warn');
                  return;
                }
                flow7SyncInboxFromServer(res.inboxFiles || [], res.manifest || f.mediaBindings || {});
                renderAll(); flow7RenderInboxBadge();
                toast('已从「素材收件箱」移动到 ' + flow7TargetLabelText(zt), 'checkCircle');
                if (r.item && !r.duplicate) flow7ShowUndoToast('已移入：' + it.name, [r.item.id]);
              }).catch(function (err) {
                it.status = 'error'; it.error = String(err && err.message || err);
                flow7RenderInbox(); flow7RenderInboxBadge();
                toast('移动失败：' + (err.message || err), 'warn');
              });
            }
          } else {
            toast('素材类型与目标槽位不匹配（此处需要' + (flow7TargetKind(zt.targetType) === 'image' ? '图片' : flow7TargetKind(zt.targetType) === 'video' ? '视频' : '音频') + '）', 'warn');
          }
        }
      }
      return;
    }
    if (!flow7IsFileDrag(e)) return;
    e.preventDefault(); e.stopPropagation();
    if (!flow7DirectUploads) flow7ShowStatusPill('');
    const files = Array.prototype.slice.call(e.dataTransfer.files || []);
    if (!files.length) { toast('没有读到可导入的文件，可点「导入图片/视频」选择文件', 'info'); return; }
    if (zone && !inDrawer) flow7HandleFilesForTarget(files, flow7ZoneTargetFromEl(zone));
    else flow7StageFilesToInbox(files, true);
  });

  const doc = root.ownerDocument || document;
  const onPaste = function (e) {
    if (root.__vsDestroyed || !e.clipboardData) return;
    const cd = e.clipboardData;
    const files = [];
    const seen = {};
    const pushF = function (fl) { if (!fl) return; const k = (fl.name || '') + ':' + fl.size + ':' + (fl.lastModified || 0); if (!seen[k]) { seen[k] = true; files.push(fl); } };
    Array.prototype.forEach.call(cd.items || [], function (it) { if (it.kind === 'file') pushF(it.getAsFile()); });
    if (!files.length) Array.prototype.forEach.call(cd.files || [], pushF);
    if (!files.length) return; // pure text paste: never intercept
    const path = e.composedPath ? e.composedPath() : [];
    const host = root.getRootNode && root.getRootNode().host;
    const inWorkbench = root.contains(e.target) || path.indexOf(root) >= 0 || (!!host && path.indexOf(host) >= 0);
    const activeEl = root.querySelector(':focus');
    const isEditable = activeEl && /^(TEXTAREA|INPUT|SELECT)$/.test(activeEl.tagName);
    const pasteState = flow7State();
    if (!pasteState || !pasteState.rootDir) return;
    let target = null;
    if (flow7ClickedPasteTarget && flow7ClickedPasteTarget.rootDir === pasteState.rootDir) {
      target = flow7ClickedPasteTarget;
      flow7ClearClickedPasteTarget();
    } else if (activeEl && activeEl.closest) {
      const zone = activeEl.closest('[data-drop-type]');
      if (zone) target = flow7ZoneTargetFromEl(zone);
    }
    if (target) {
      e.preventDefault();
      flow7HandleFilesForTarget(files, target);
    } else if (!isEditable && inWorkbench) {
      e.preventDefault();
      flow7StageFilesToInbox(files, true);
    }
  };
  doc.addEventListener('paste', onPaste, true);

  // Light dismiss: both press and release must be outside the drawer (and not on its toggle buttons or an open dialog),
  // so dragging a thumbnail out of the drawer or selecting text never dismisses it accidentally.
  let inboxDownOutside = false;
  const isInboxInternalEvent = function (e) {
    if (!flow7InboxLayer) return false;
    const path = e.composedPath ? e.composedPath() : [];
    if (path.indexOf(flow7InboxLayer) >= 0) return true;
    for (let i = 0; i < path.length; i++) {
      const n = path[i];
      if (!n || n.nodeType !== 1) continue;
      const act = n.getAttribute && n.getAttribute('data-act');
      if (act === 'f7-inbox-open' || act === 'f7-inbox-close') return true;
      if (n.tagName === 'DIALOG' && n.open) return true;
    }
    if (!path.length && (e.clientX || e.clientY)) {
      const drawer = flow7InboxLayer.querySelector('.f7-inbox-drawer');
      if (drawer) {
        const r = drawer.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return true;
      }
    }
    return false;
  };
  const onInboxPointerDown = function (e) {
    if (!flow7Inbox.open || root.__vsDestroyed) { inboxDownOutside = false; return; }
    inboxDownOutside = !isInboxInternalEvent(e);
  };
  const onInboxPointerUp = function (e) {
    const wasOutside = inboxDownOutside;
    inboxDownOutside = false;
    if (!flow7Inbox.open || !wasOutside || root.__vsDestroyed) return;
    if (!isInboxInternalEvent(e)) flow7OpenInbox(false, null, { restoreFocus: false });
  };
  const win = doc.defaultView || window;
  const onInboxWinResize = function () { flow7SyncInboxGeometry(); };
  doc.addEventListener('pointerdown', onInboxPointerDown, true);
  doc.addEventListener('pointerup', onInboxPointerUp, true);
  win.addEventListener('resize', onInboxWinResize);

  const onInboxKeydown = function (e) {
    if (e.defaultPrevented || e.key !== 'Escape' || !flow7Inbox.open || root.__vsDestroyed) return;
    if (e.target && e.target.tagName === 'SELECT') return;
    if (root.querySelector('dialog[open]') || doc.querySelector('dialog[open]')) return;
    e.preventDefault();
    flow7OpenInbox(false);
  };
  doc.addEventListener('keydown', onInboxKeydown);

  root.addEventListener('change', function (e) {
    const sel = e.target && e.target.getAttribute ? e.target.getAttribute('data-f7-inbox-target') : null;
    if (!sel) return;
    const it = flow7Inbox.items.find(function (x) { return x.id === sel; });
    if (!it) return;
    const val = e.target.value || '';
    if (!val) { it.targetType = ''; it.targetKey = ''; it.slot = ''; it.confidence = 'low'; it.reason = '手动设为待认领'; }
    else {
      const parts = val.split('|');
      it.targetType = parts[0] || ''; it.targetKey = parts[1] || ''; it.slot = parts[2] || '';
      it.confidence = 'manual'; it.reason = '手动指定'; it.error = '';
    }
    it.manual = !!val;
    if (it.status === 'error') it.status = 'pending';
    flow7RenderInbox();
    flow7RenderInboxBadge();
    if (it.onDisk) {
      const t = val ? { targetType: it.targetType, targetKey: it.targetKey, slot: it.slot } : null;
      flow7InboxApi({ action: 'targets', targets: (function () { const o = {}; o[it.name] = t; return o; })() }).catch(function () {});
    }
  });

  root.addEventListener('click', function (e) {
    const btn = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!btn) return;
    const act = btn.getAttribute('data-act') || '';
    if (act.indexOf('f7-') !== 0) return;
    const f = flow7State();
    if (!f) return;
    if (act === 'f7-pick-media') {
      e.preventDefault();
      flow7OpenFilePicker({ targetType: btn.getAttribute('data-target-type') || '', targetKey: btn.getAttribute('data-target-key') || '', slot: btn.getAttribute('data-slot') || '' });
    } else if (act === 'f7-inbox-open') {
      e.preventDefault();
      if (flow7Inbox.open && btn.hasAttribute('aria-expanded')) flow7OpenInbox(false);
      else flow7OpenInbox(true, btn);
    } else if (act === 'f7-inbox-pick') {
      e.preventDefault();
      flow7OpenFilePicker({ inbox: true });
    } else if (act === 'f7-inbox-filter') {
      e.preventDefault();
      flow7Inbox.filter = btn.getAttribute('data-filter') || 'all';
      flow7RenderInbox();
    } else if (act === 'f7-inbox-remove') {
      e.preventDefault();
      const id = btn.getAttribute('data-inbox-id');
      const it = flow7Inbox.items.find(function (x) { return x.id === id; });
      if (!it) return;
      if (!it.onDisk) {
        try { if (it.previewUrl && it.previewUrl.indexOf('blob:') === 0) URL.revokeObjectURL(it.previewUrl); } catch (err) {}
        flow7Inbox.items = flow7Inbox.items.filter(function (x) { return x.id !== id; });
        flow7RenderInbox(); flow7RenderInboxBadge();
        return;
      }
      if (!window.confirm('从「素材收件箱」文件夹中移除并删除暂存副本「' + it.name + '」吗？\n（只删除收件箱里的这份副本，你外部原来的源文件不受影响）')) return;
      const rootDir = f.rootDir;
      flow7InboxApi({ action: 'remove', name: it.name }, rootDir).then(function (res) {
        flow7SyncInboxFromServer(res.inboxFiles || [], res.manifest || f.mediaBindings || {});
        flow7RenderInbox(); flow7RenderInboxBadge();
        renderAll();
        toast('已从 素材收件箱/ 移除暂存副本（外部原文件未动）', 'checkCircle');
      }).catch(function (err) { toast('移除失败：' + (err.message || err), 'warn'); });
    } else if (act === 'f7-inbox-archive') {
      e.preventDefault();
      flow7ArchiveInbox();
    } else if (act === 'f7-inbox-fill-empty') {
      e.preventDefault();
      flow7FillInboxEmptyTargets();
    } else if (act === 'f7-inbox-preview') {
      e.preventDefault();
      const id = btn.getAttribute('data-inbox-id');
      const it = flow7Inbox.items.find(function (x) { return x.id === id; });
      if (it && it.previewUrl) {
        if (it.kind === 'image') openImagePreview(it.previewUrl, it.name);
        else if (it.kind === 'video') openVideoUrl(it.previewUrl, it.name, it.onDisk ? '素材收件箱预览（选归属确认后移入对应模块目录）' : '正在写入素材收件箱…', '', '');
      }
    } else if (act === 'f7-unbind-media') {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.getAttribute('data-media-id') || '';
      if (!id) return;
      const mb = f.mediaBindings && Array.isArray(f.mediaBindings.items) ? f.mediaBindings : null;
      const rec = mb ? mb.items.find(function (x) { return x.id === id; }) : null;
      const prevItems = mb ? mb.items.slice() : null;
      const prevSelected = mb && mb.selected ? Object.assign({}, mb.selected) : {};
      const rel = rec && rec.rel;
      if (mb) {
        mb.items = mb.items.filter(function (x) { return x.id !== id; });
        Object.keys(mb.selected || {}).forEach(function (k) { if (mb.selected[k] === id) delete mb.selected[k]; });
      }
      if (rel) {
        ['charImages', 'keyframeImages', 'shotVideos'].forEach(function (pool) {
          if (Array.isArray(f[pool])) f[pool] = f[pool].filter(function (x) { return x.rel !== rel; });
        });
      }
      renderAll();
      flow7MediaUpdate({ action: 'unbind', itemId: id }).then(function (res) {
        if (flow7Inbox.open) flow7RenderInbox();
        flow7RenderInboxBadge();
        renderAll();
        toast(res && res.movedToInbox ? '已解除绑定并移入「素材收件箱」（文件未删除）' : '已解除绑定', 'checkCircle');
      }).catch(function (err) {
        if (mb && prevItems) { mb.items = prevItems; mb.selected = prevSelected; }
        flow7LoadDisk({ force: true });
        toast('解除绑定失败：' + (err.message || err), 'warn');
      });
    } else if (act === 'f7-select-media') {
      e.preventDefault();
      flow7MediaUpdate({
        action: 'select', itemId: btn.getAttribute('data-media-id'),
        targetType: btn.getAttribute('data-target-type'), targetKey: btn.getAttribute('data-target-key'), slot: btn.getAttribute('data-slot')
      }).then(function () { renderAll(); }).catch(function (err) { toast('切换失败：' + (err.message || err), 'warn'); });
    } else if (act === 'f7-select-video') {
      e.preventDefault();
      const label = btn.getAttribute('data-f7-label') || '';
      const id = btn.getAttribute('data-media-id') || '';
      const rel = btn.getAttribute('data-rel') || '';
      const payload = id
        ? { action: 'select', itemId: id, targetType: 'shot', targetKey: label, slot: 'video' }
        : { action: 'bind', rel: rel, targetType: 'shot', targetKey: label, slot: 'video', select: true };
      flow7MediaUpdate(payload).then(function () {
        delete f.shotMediaNotice[label];
        renderAll();
      }).catch(function (err) { toast('选用视频失败：' + (err.message || err), 'warn'); });
    } else if (act === 'f7-assign-media-slot') {
      e.preventDefault();
      const id = btn.getAttribute('data-media-id') || '';
      const rel = btn.getAttribute('data-rel') || '';
      const target = { targetType: btn.getAttribute('data-target-type') || '', targetKey: btn.getAttribute('data-target-key') || '', slot: btn.getAttribute('data-slot') || '' };
      const payload = id ? Object.assign({ action: 'move', itemId: id, select: true }, target) : Object.assign({ action: 'bind', rel: rel, select: true }, target);
      flow7MediaUpdate(payload).then(function () {
        renderAll();
        toast('已设为 ' + flow7TargetLabelText(target), 'checkCircle');
      }).catch(function (err) { toast('设置槽位失败：' + (err.message || err), 'warn'); });
    } else if (act === 'f7-dismiss-shot-notice') {
      e.preventDefault();
      delete f.shotMediaNotice[btn.getAttribute('data-f7-label') || ''];
      renderAll();
    } else if (act === 'f7-undo-imports') {
      e.preventDefault();
      const batchId = btn.getAttribute('data-undo-batch') || '';
      const ids = flow7UndoBatches[batchId] || [];
      delete flow7UndoBatches[batchId];
      btn.disabled = true;
      flow7UndoImportIds(ids);
    }
  });

  const pollTimer = setInterval(function () {
    if (root.__vsDestroyed) return;
    if (doc.visibilityState === 'hidden') return;
    if (flow7DirectUploads > 0 || flow7Inbox.busy || root.__vsFileDragOver) return;
    if (String(state.view || '').indexOf('fs-') !== 0) return;
    flow7LoadDisk({ auto: true });
  }, 4000);

  root.__vsCleanups.push(function () {
    clearInterval(pollTimer);
    if (flow7DragHideTimer) clearTimeout(flow7DragHideTimer);
    doc.removeEventListener('paste', onPaste, true);
    doc.removeEventListener('keydown', onInboxKeydown);
    doc.removeEventListener('pointerdown', onInboxPointerDown, true);
    doc.removeEventListener('pointerup', onInboxPointerUp, true);
    win.removeEventListener('resize', onInboxWinResize);
    if (flow7InboxGeoObserver) { flow7InboxGeoObserver.disconnect(); flow7InboxGeoObserver = null; }
    flow7Inbox.items.forEach(function (it) { try { if (it.previewUrl) URL.revokeObjectURL(it.previewUrl); } catch (e) {} });
  });
}
flow7BindMediaEvents();

// ---------------- Event listeners (attached once per boot) ----------------
function flow7SyncDurationControls(dur, sourceEl) {
  const pct = (((dur - FLOW7_MIN_DURATION) / (FLOW7_MAX_DURATION - FLOW7_MIN_DURATION)) * 100).toFixed(2) + '%';
  root.querySelectorAll('[data-f7="duration"]').forEach(function (r) {
    if (r !== sourceEl) r.value = String(dur);
    r.style.setProperty('--f7-dur-pct', pct);
  });
  root.querySelectorAll('[data-f7="durationInput"]').forEach(function (n) {
    if (n !== sourceEl) n.value = String(dur);
  });
}
root.addEventListener('change', function (e) {
  const el = e.target;
  if (!el || !el.getAttribute || el.getAttribute('data-f7') !== 'durationInput') return;
  const f = flow7State();
  if (!f) return;
  f.duration = flow7NormDuration(el.value);
  el.value = String(f.duration);
  flow7SyncDurationControls(f.duration, el);
});
root.addEventListener('input', function (e) {
  const el = e.target;
  if (!el || !el.getAttribute) return;
  const fld = el.getAttribute('data-f7');
  if (!fld) return;
  const f = flow7State();
  if (!f || f.busy) return;
  const key = el.getAttribute('data-f7-key') || '';
  if (fld === 'idea') { f.idea = el.value; return; }
  if (fld === 'duration') {
    const dur = flow7NormDuration(el.value);
    f.duration = dur;
    flow7SyncDurationControls(dur, el);
    if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
    return;
  }
  if (fld === 'durationInput') {
    const raw = String(el.value).trim();
    if (raw !== '') {
      const n = Number(raw);
      if (Number.isFinite(n)) {
        const dur = flow7NormDuration(n);
        f.duration = dur;
        flow7SyncDurationControls(dur, el);
        if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
      }
    }
    return;
  }
  if (fld === 'scriptText') {
    if (f.done.script) return;
    f.scriptText = el.value; f.ver.script++; flow7ScheduleSave('script'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'globalStyle') {
    if (f.done.storyboard) return;
    f.globalStyle = el.value; f.ver.storyboard++; flow7ScheduleSave('storyboard'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'aspect') {
    if (f.done.storyboard) return;
    f.aspect = el.value;
    f.globalStyle = flow7SyncGlobalStyleAspect(f.globalStyle, f.aspect);
    const gsTa = root.querySelector('[data-f7="globalStyle"]');
    if (gsTa) gsTa.value = f.globalStyle;
    (f.storyboard || []).forEach(function (row) {
      const next = flow7SyncRowAspect(row.combined, f.aspect);
      if (next === row.combined) return;
      row.combined = next;
      const ta = root.querySelector('[data-f7="sbCombined"][data-f7-key="' + String(row.label).replace(/"/g, '') + '"]');
      if (ta) ta.value = next;
    });
    f.ver.storyboard++; flow7ScheduleSave('storyboard'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'charPrompt') {
    if (f.done.char) return;
    const cp = f.charPrompts.find(function (c) { return String(c.key) === key; });
    if (cp) { cp.prompt = el.value; cp.edited = true; f.ver.char++; flow7ScheduleSave('char'); flow7ScheduleChromeRefresh(); }
    return;
  }
  if (fld === 'sbDur' || fld === 'sbCombined') {
    if (f.done.storyboard) return;
    const row = f.storyboard.find(function (r) { return String(r.label) === key; });
    if (!row) return;
    if (fld === 'sbDur') row.dur = el.value;
    else row.combined = el.value;
    row.edited = true; f.ver.storyboard++; flow7ScheduleSave('storyboard'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'keyframePrompt') {
    if (f.done.keyframe) return;
    const kf = f.keyframes.find(function (k) { return String(k.label) === key; });
    if (kf) { kf.prompt = el.value; kf.edited = true; f.ver.keyframe++; flow7ScheduleSave('keyframe'); flow7ScheduleChromeRefresh(); if (bridge && typeof bridge.onChange === 'function') bridge.onChange(); }
    return;
  }
  if (fld === 'lastKeyframePrompt') {
    if (f.done.keyframe) return;
    const kf = f.keyframes.find(function (k) { return String(k.label) === key; });
    if (kf) {
      kf.lastPrompt = el.value; kf.edited = true; f.ver.keyframe++;
      const block = el.closest ? el.closest('.f7-kf-last-block') : null;
      if (block) {
        block.classList.toggle('has-last', !!el.value.trim());
        const copyBtn = block.querySelector('[data-f7-copy^="keyframe-last:"]');
        if (copyBtn) copyBtn.disabled = !el.value.trim();
      }
      flow7ScheduleSave('keyframe'); flow7ScheduleChromeRefresh(); if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
    }
    return;
  }
  if (fld === 'shotPrompt') {
    if (f.shotDone && f.shotDone[key]) return;
    const sp = f.shotPrompts.find(function (s) { return String(s.label) === key; });
    if (sp) { sp.prompt = el.value; sp.edited = true; flow7ScheduleSave('shot'); }
    return;
  }
  if (fld === 'soundBgm') {
    if (f.done.sound) return;
    f.soundBgm = el.value; flow7ScheduleSave('sound'); return;
  }
  if (fld === 'soundCue') {
    if (f.done.sound) return;
    const c = f.soundCues.find(function (x) { return String(x.label) === key; });
    if (c) { c.sfx = el.value; flow7ScheduleSave('sound'); }
    return;
  }
});

root.addEventListener('click', function (e) {
  const btn = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
  if (!btn) return;
  const act = btn.getAttribute('data-act') || '';
  if (act.indexOf('f7-') !== 0) return;
  const f = flow7State();
  if (!f) return;
  if (act === 'f7-copy') {
    e.preventDefault();
    flow7CopyText(flow7CopyPayload(f, btn.getAttribute('data-f7-copy')));
    return;
  }
  if (act === 'f7-generate') { e.preventDefault(); flow7RunGenerate('script'); return; }
  if (act === 'f7-confirm') { e.preventDefault(); flow7Confirm(btn.getAttribute('data-f7-stage')); return; }
  if (act === 'f7-unlock') { e.preventDefault(); flow7Unlock(btn.getAttribute('data-f7-stage')); return; }
  if (act === 'f7-regen') { e.preventDefault(); flow7Regenerate(btn.getAttribute('data-f7-stage')); return; }
  if (act === 'f7-regen-item') { e.preventDefault(); flow7RegenerateItem(btn.getAttribute('data-f7-kind'), btn.getAttribute('data-f7-key')); return; }
  if (act === 'f7-script-regen') { e.preventDefault(); flow7RunGenerate('script'); return; }
  if (act === 'f7-confirm-all-shot') { e.preventDefault(); flow7ConfirmShot('', true); return; }
  if (act === 'f7-confirm-shot') { e.preventDefault(); flow7ConfirmShot(btn.getAttribute('data-f7-label'), false); return; }
  if (act === 'f7-unlock-all-shot') { e.preventDefault(); flow7UnlockAllShot(); return; }
  if (act === 'f7-unlock-shot') { e.preventDefault(); flow7UnlockShot(btn.getAttribute('data-f7-label')); return; }
  if (act === 'f7-refresh-disk') { e.preventDefault(); flow7LoadDisk({ force: true }); return; }
  if (act === 'f7-reset') { e.preventDefault(); flow7Reset(); return; }
  if (act === 'f7-dismiss-error') { e.preventDefault(); f.error = ''; f.errorStage = ''; renderAll(); return; }
  if (act === 'f7-play-video') {
    e.preventDefault();
    const url = btn.getAttribute('data-f7-url') || '';
    const title = btn.getAttribute('data-f7-title') || '分镜视频预览';
    if (url) openVideoUrl(mediaUrl(url), title, '分镜视频来自 <b>05.分镜</b> 文件夹（只读原片）· 已开启声音（非静音），用播放器控制栏暂停 / 调音量', '', '');
    return;
  }
});
