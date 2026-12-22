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
  script: '输入描述生成剧本，可直接手改；定稿后自动生成角色提示词',
  char: '复制提示词去外部平台生图，调试后贴回提示词；定稿后自动生成脚本',
  storyboard: '直接修改综合提示词或从外部粘贴回来；定稿后自动生成关键帧提示词',
  keyframe: '复制提示词去外部平台生图，图片放进 04.关键帧；定稿后自动生成分镜提示词',
  shot: '每个镜头单独定稿；全部镜头定稿后本模块才变绿',
  sound: '综合剧本与脚本给出特效音与整体 BGM 建议；确认后定稿',
  final: '把外部工具合成好的成片放进 07.成品，在这里带声播放验收后确认定稿'
};
const FLOW7_BUSY_TEXT = {
  script: '正在调用 DSH 模型生成剧本…（通常 10–60 秒，请稍候）',
  char: '正在调用 DSH 模型生成角色提示词…（通常 10–60 秒，请稍候）',
  storyboard: '正在调用 DSH 模型生成分镜脚本…（通常 20–90 秒，请稍候）',
  keyframe: '正在调用 DSH 模型生成关键帧提示词…（通常 20–90 秒，请稍候）',
  shot: '正在调用 DSH 模型生成各镜头分镜提示词…（通常 20–90 秒，请稍候）',
  sound: '正在调用 DSH 模型生成声音建议…（通常 10–40 秒，请稍候）'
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
  pf.hydrated = false; pf.loadingDisk = false; pf.busy = ''; pf.busyText = ''; pf.error = '';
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
function flow7State() {
  const p = curP();
  if (!p) return null;
  let f = flow7ByProject[p.id];
  if (!f) {
    f = flow7ByProject[p.id] = {
      rootDir: p.dir || '',
      idea: '', scriptText: '', globalStyle: '', aspect: '16:9', characters: [],
      charPrompts: [], storyboard: [], keyframes: [], shotPrompts: [], shotDone: {},
      charImages: [], keyframeImages: [], shotVideos: [], soundFiles: [], finalVideos: [],
      soundBgm: '', soundCues: [],
      done: { script: false, char: false, storyboard: false, keyframe: false, shot: false, sound: false, final: false },
      ver: { script: 1, char: 1, storyboard: 1, keyframe: 1 },
      builtVer: { char: 0, storyboard: 0, keyframe: 0, shot: 0 },
      busy: '', busyText: '', error: '', hydrated: false, diskLoaded: false, loadingDisk: false,
      scriptGeneratedOnce: false, sourceMapSlots: false
    };
  }
  if (p.dir && f.rootDir !== p.dir) f.rootDir = p.dir;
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

// ---------------- Disk load / save ----------------
function flow7PayloadFor(stage, f) {
  if (stage === 'script') return { scriptText: f.scriptText };
  if (stage === 'char') return { aspect: f.aspect, globalStyle: f.globalStyle, items: f.charPrompts };
  if (stage === 'storyboard') return { shots: f.storyboard };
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
    if (!wr.ok) { f.error = '草稿已生成，但写入项目文件夹失败：' + (wr.error || '未知错误'); renderAll(); }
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
      if (f) { f.error = '自动保存草稿到项目文件夹失败：' + (wr.error || '未知错误'); renderAll(); }
    });
  }, 800);
}
function flow7CallGenerate(stage, data) {
  return fetch('/video-workbench/api/flow7/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ stage: stage, data: data })
  }).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (j) {
      return { ok: r.ok && j && j.ok, result: j && j.result, error: (j && j.error) || ('HTTP ' + r.status) };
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
function flow7LoadDisk(opts) {
  const force = !!(opts && opts.force);
  const f = flow7State(); const p = curP();
  if (!f || !p) return;
  if (f.loadingDisk && !force) return;
  if (!f.rootDir) return;
  f.loadingDisk = true;
  const pid = p.id;
  fetch('/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent(f.rootDir), { cache: 'no-store' })
    .then(function (res) { return res.json().catch(function () { return null; }); })
    .then(function (data) {
      f.loadingDisk = false; f.diskLoaded = true;
      if (!data || !data.ok) {
        if (force) toast('读取项目文件夹失败：' + ((data && data.error) || '未知错误'), 'warn');
        return;
      }
      if (!curP() || curP().id !== pid) return;
      const t = data.text || {}; const m = data.media || {};
      f.charImages = Array.isArray(m.charImages) ? m.charImages : [];
      f.keyframeImages = Array.isArray(m.keyframeImages) ? m.keyframeImages : [];
      f.shotVideos = Array.isArray(m.shotVideos) ? m.shotVideos : [];
      f.soundFiles = Array.isArray(m.soundFiles) ? m.soundFiles : [];
      f.finalVideos = Array.isArray(m.finalVideos) ? m.finalVideos : [];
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
      if (force) toast('已重新扫描项目文件夹：图片 / 视频 / 音频素材已更新', 'refresh');
      renderAll();
    })
    .catch(function () { f.loadingDisk = false; if (force) toast('读取项目文件夹失败：网络异常', 'warn'); });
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
  if (k === 'keyframes-all') return (f.keyframes || []).map(function (it) { return '镜头' + it.label + '\n' + it.prompt; }).join('\n\n');
  if (k.indexOf('keyframe:') === 0) {
    const it = (f.keyframes || []).find(function (x) { return String(x.label) === k.slice(9); });
    return it ? it.prompt : '';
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

// ---------------- Media helpers ----------------
function flow7CharImagesFor(f, p, cp) {
  const key = String(cp.key || '').toUpperCase();
  const name = String(cp.name || '').toUpperCase();
  const disk = (f.charImages || []).filter(function (im) {
    const base = String(im.name || '').replace(/\.[^.]+$/, '').toUpperCase();
    if (name && name.length > 0 && base.indexOf(name) !== -1) return true;
    if (base.indexOf('角色' + key) !== -1) return true;
    const re = new RegExp('(^|[^A-Z0-9])' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Z0-9]|$)');
    return re.test(base);
  }).map(function (im) { return { url: im.url, name: im.name, offDisk: false }; });
  if (disk.length) return disk;
  // Fallback to scanned project chars (built-in samples / local folder projects)
  if (p && Array.isArray(p.chars)) {
    const c = p.chars.find(function (x) { return String(x.id || '').toUpperCase() === key || String(x.name || '').toUpperCase().indexOf(key) !== -1; });
    if (c && c.img) return [{ url: mediaUrl(c.img), name: c.name || cp.name, offDisk: true }];
  }
  return [];
}
function flow7KeyframeImagesFor(f, p, label) {
  const key = String(label);
  const disk = (f.keyframeImages || []).filter(function (im) { return String(im.shotNum) === key; });
  if (disk.length) return disk.map(function (im) { return { url: im.url, name: im.name, offDisk: false }; });
  const idx = (f.storyboard || []).findIndex(function (r) { return String(r.label) === key; });
  const ps = p && Array.isArray(p.shots) ? (p.shots[idx >= 0 ? idx : Number(key) - 1] || null) : null;
  if (ps) {
    const arr = [];
    if (ps.kfFirst) arr.push({ url: mediaUrl(ps.kfFirst), name: '首帧参考 · ' + ps.label, offDisk: true });
    if (ps.kfLast) arr.push({ url: mediaUrl(ps.kfLast), name: '尾帧参考 · ' + ps.label, offDisk: true });
    if (!arr.length && ps.poster) arr.push({ url: mediaUrl(ps.poster), name: '封面参考 · ' + ps.label, offDisk: true });
    return arr;
  }
  return [];
}
function flow7ShotVideoFor(f, p, label) {
  const key = String(label);
  const list = f.shotVideos || [];
  let m = list.find(function (v) { return String(v.shotNum) === key; });
  if (!m) {
    m = list.find(function (v) {
      const mm = String(v.name || '').match(/(?:镜头|镜)\s*(\d{1,3})/);
      return mm && mm[1] === key;
    });
  }
  if (m) return { url: m.url, name: m.name, offDisk: false };
  const idx = (f.storyboard || []).findIndex(function (r) { return String(r.label) === key; });
  const ps = p && Array.isArray(p.shots) ? (p.shots[idx >= 0 ? idx : Number(key) - 1] || null) : null;
  if (ps && ps.video) return { url: mediaUrl(ps.video), name: ps.video, offDisk: true };
  return null;
}
function flow7PosterFor(f, p, label) {
  const ims = flow7KeyframeImagesFor(f, p, label);
  if (ims.length) return ims[0].url;
  const idx = (f.storyboard || []).findIndex(function (r) { return String(r.label) === String(label); });
  const ps = p && Array.isArray(p.shots) ? (p.shots[idx >= 0 ? idx : Number(label) - 1] || null) : null;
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
function f7StatusHtml(stage, f, extraActionHtml) {
  const done = flow7IsDone(stage, f);
  const stale = flow7StaleOf(stage, f);
  const meta = FLOW7_META[stage];
  const busy = !!f.busy;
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
  const errHtml = f.error ? '<div class="f7-errorbar" role="alert">' + ic('warn') + '<span>' + esc(f.error) + '</span><button type="button" class="btn btn-sm" data-act="f7-dismiss-error">知道了</button></div>' : '';
  const staleHtml = stale ? '<div class="f7-stalebar" role="status">' + ic('warn') + '<span class="f7-stale-txt">上游内容已更新，当前模块保留你已生成/修改的内容（不自动覆盖）。</span><button type="button" class="btn btn-sm f7-btn-amber" data-act="f7-regen" data-f7-stage="' + stage + '"' + btnDis + '>' + ic('refresh') + ' 按最新上游重新生成</button></div>' : '';
  return '<div class="f7-statusbar ' + (done ? 'f7-state-done' : 'f7-state-todo') + '" data-f7-state="' + (done ? 'done' : 'todo') + '" data-f7-stage="' + stage + '">' +
    '<div class="f7-statusbar-main">' +
      '<span class="f7-state-badge">' + (done ? ic('checkCircle') : ic('clock')) + ' ' + stateText + '</span>' +
      '<span class="f7-status-dir" title="对应项目文件夹">' + esc(meta.dir) + (meta.file ? ' / ' + esc(meta.file) : '') + '</span>' +
      '<span class="f7-state-hint">' + esc(done ? '已保存定稿 · 需要修改请先点「解锁修改」' : (FLOW7_TODO_HINT[stage] || '')) + '</span>' +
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
  const p = curP();
  const locked = f.done.script || !!f.busy;
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 刷新项目素材</button>';
  return '<div class="f7-page f7-page-script">' +
    f7PageHead('script', f, actions) +
    f7StatusHtml('script', f, '') +
    '<section class="panel f7-card f7-idea-card">' +
      '<div class="f7-card-head"><h3>' + ic('spark') + ' 想生成的视频描述</h3><span class="f7-card-sub">写清题材、风格、时长、角色、情绪；DSH 当前默认模型会据此写完整剧本</span></div>' +
      '<textarea id="f7-idea" class="f7-textarea f7-idea-input" data-f7="idea" rows="4" placeholder="例如：52 秒圣诞短剧，四位卡通少女在奶油色老公寓里拆礼物派对，日系手绘、暖黄胶片感、无对白……" ' + (f.busy ? 'readonly' : '') + '>' + esc(f.idea) + '</textarea>' +
      '<div class="f7-row-actions">' +
        '<button type="button" class="btn btn-primary f7-generate-btn" data-act="f7-generate" data-f7-stage="script"' + ((f.done.script || f.busy) ? ' disabled' : '') + '>' + ic('spark') + ' ' + (f.scriptText && f.scriptGeneratedOnce ? '重新生成剧本' : '生成剧本') + '</button>' +
        '<span class="f7-row-hint">' + esc(p && p.name ? ('当前项目：' + p.name + ' · ') : '') + '真实调用 DSH 模型生成，不是本地模板拼字；生成后可自行修改</span>' +
      '</div>' +
    '</section>' +
    '<section class="panel f7-card f7-script-card">' +
      '<div class="f7-card-head">' +
        '<h3>' + ic('script') + ' 剧本正文 ' + (f.done.script ? '<span class="f7-readonly-tag">已定稿 · 只读</span>' : '<span class="f7-draft-tag">草稿 · 可自行修改</span>') + '</h3>' +
        '<div class="f7-head-tools"><button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="script">' + ic('link') + ' 复制剧本</button></div>' +
      '</div>' +
      '<textarea id="f7-script-text" class="f7-textarea f7-script-text" data-f7="scriptText" rows="16" placeholder="还没有剧本。在上方输入想生成的视频描述后点「生成剧本」，也可以直接在这里手写或粘贴剧本。" ' + (locked ? 'readonly' : '') + '>' + esc(f.scriptText) + '</textarea>' +
      '<div class="f7-card-foot">剧本定稿后会：① 保存到 <code>01.剧本/剧本.md</code>；② 自动调用 DSH 模型生成「全局风格与画幅定调」+ 各角色生图提示词，填入「角色」模块（仍为未定稿，等你调试后定稿）。</div>' +
    '</section>' +
  '</div>';
}

function renderFsChar(f) {
  const p = curP();
  const locked = f.done.char || !!f.busy;
  const hasScript = !!String(f.scriptText || '').trim();
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="char"' + (!hasScript || f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 按当前剧本重新生成角色提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 刷新项目素材</button>';
  let cards = '';
  if (!f.charPrompts.length) {
    cards = f7EmptyState('users', '还没有角色提示词', hasScript ? '剧本已就绪：点下方按钮调用 DSH 模型生成全局风格与画幅定调 + 各角色生图提示词（或回「剧本」点「剧本定稿」自动生成）。' : '请先到「剧本」模块完成剧本并定稿，系统会自动生成角色提示词。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="char"' + (!hasScript || f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成角色提示词</button>');
  } else {
    cards = '<div class="f7-char-grid">' + f.charPrompts.map(function (cp) {
      const imgs = flow7CharImagesFor(f, p, cp);
      const imgsHtml = imgs.length
        ? '<div class="f7-char-media">' + imgs.map(function (im) {
            return '<button type="button" class="f7-thumb-btn f7-char-img-btn" data-act="preview-img" data-src="' + esc(im.url) + '" data-title="' + esc(cp.name + ' · ' + im.name) + '" title="点击灯箱放大查看（完整图）">' +
              '<img class="f7-thumb" src="' + esc(im.url) + '" alt="' + esc(im.name) + '" loading="lazy"></button>';
          }).join('') + '</div>'
        : '<div class="f7-empty-media">' + ic('image') + '<span>还没有角色图片 · 复制提示词去外部平台生图，图片放进 <code>02.角色</code> 后点「刷新项目素材」</span></div>';
      return '<article class="panel f7-card f7-char-card" data-f7-char="' + esc(cp.key) + '">' +
        '<div class="f7-card-head"><h3><span class="f7-char-key">' + esc(cp.key) + '</span> ' + esc(cp.name) + '</h3>' +
          '<div class="f7-head-tools"><button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="char:' + esc(cp.key) + '">' + ic('link') + ' 复制提示词</button></div></div>' +
        '<textarea class="f7-textarea f7-char-prompt" data-f7="charPrompt" data-f7-key="' + esc(cp.key) + '" rows="9" placeholder="角色生图提示词（可把外部平台调试后的提示词粘贴/修改到这里）" ' + (locked ? 'readonly' : '') + '>' + esc(cp.prompt) + '</textarea>' +
        imgsHtml +
      '</article>';
    }).join('') + '</div>';
  }
  return '<div class="f7-page f7-page-char">' +
    f7PageHead('char', f, actions) +
    f7StatusHtml('char', f, '') +
    '<section class="panel f7-card f7-global-card">' +
      '<div class="f7-card-head"><h3>' + ic('layers') + ' 全局风格与画幅定调</h3>' +
        '<div class="f7-head-tools"><label class="f7-inline-field">画幅 <input class="f7-input f7-aspect-input" data-f7="aspect" value="' + esc(f.aspect || '16:9') + '" ' + (locked ? 'readonly' : '') + '></label>' +
        '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="global">' + ic('link') + ' 复制全局风格</button></div></div>' +
      '<textarea class="f7-textarea f7-global-style" data-f7="globalStyle" rows="3" placeholder="全局美术风格、色调、质感与画幅定调…" ' + (locked ? 'readonly' : '') + '>' + esc(f.globalStyle) + '</textarea>' +
    '</section>' +
    cards +
    '<div class="f7-tip">定稿前可反复把外部平台调试后的提示词贴回各角色框；角色定稿后自动保存 <code>02.角色/角色提示词.md</code> 并调用 DSH 模型生成「脚本」（分镜脚本表）。</div>' +
  '</div>';
}

function renderFsStoryboard(f) {
  const locked = f.done.storyboard || !!f.busy;
  const actions = '<button type="button" class="btn btn-sm f7-copy-script-btn" data-act="f7-copy" data-f7-copy="storyboard-all">' + ic('link') + ' 复制整份脚本（综合提示词）</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 刷新项目素材</button>';
  let body = '';
  if (!f.storyboard.length) {
    body = f7EmptyState('board', '还没有脚本', '角色定稿后会自动生成分镜脚本；也可以点下方按钮按当前剧本与角色提示词生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="storyboard"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成脚本</button>');
  } else {
    body = '<section class="panel f7-card f7-scriptboard-card">' +
      '<div class="f7-card-head"><h3>' + ic('board') + ' 分镜脚本表（' + f.storyboard.length + ' 镜） ' + (f.done.storyboard ? '<span class="f7-readonly-tag">已定稿 · 只读</span>' : '<span class="f7-draft-tag">可自行修改 · 支持 Ctrl+V 粘贴</span>') + '</h3>' +
        '<div class="f7-head-tools"><span class="f7-card-sub">右上角可一键复制整份综合提示词去外部平台</span></div></div>' +
      '<div class="f7-script-table' + (locked ? ' f7-readonly' : '') + '">' +
        '<div class="f7-script-row f7-script-thead"><span>镜号</span><span>建议秒数</span><span>景别与运镜：画面与角色动作：转场（综合提示词）</span><span>音乐与音效</span><span>操作</span></div>' +
        f.storyboard.map(function (r) {
          return '<div class="f7-script-row" data-f7-label="' + esc(r.label) + '">' +
            '<div class="f7-script-label"><b>' + esc(r.label) + '</b></div>' +
            '<div><input class="f7-input f7-dur-input" data-f7="sbDur" data-f7-key="' + esc(r.label) + '" value="' + esc(r.dur) + '" ' + (locked ? 'readonly' : '') + ' aria-label="镜头' + esc(r.label) + '建议秒数"></div>' +
            '<div><textarea class="f7-textarea f7-combined" data-f7="sbCombined" data-f7-key="' + esc(r.label) + '" rows="4" placeholder="景别与运镜：…&#10;画面与角色动作：…&#10;转场：…" ' + (locked ? 'readonly' : '') + '>' + esc(r.combined) + '</textarea></div>' +
            '<div><textarea class="f7-textarea f7-sound-col" data-f7="sbSound" data-f7-key="' + esc(r.label) + '" rows="4" placeholder="该镜音乐与音效…" ' + (locked ? 'readonly' : '') + '>' + esc(r.sound) + '</textarea></div>' +
            '<div class="f7-col-actions"><button type="button" class="btn btn-sm btn-ghost" data-act="f7-copy" data-f7-copy="storyboard:' + esc(r.label) + '">复制本镜</button></div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</section>';
  }
  return '<div class="f7-page f7-page-storyboard">' +
    f7PageHead('storyboard', f, actions) +
    f7StatusHtml('storyboard', f, '') +
    body +
    '<div class="f7-tip">脚本定稿后自动保存 <code>03.脚本/分镜脚本.md</code>，并调用 DSH 模型为每个镜头生成「关键帧提示词」→ 进入「关键帧」模块。</div>' +
  '</div>';
}

function renderFsKeyframe(f) {
  const p = curP();
  const locked = f.done.keyframe || !!f.busy;
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="keyframes-all"' + (!f.keyframes.length ? ' disabled' : '') + '>' + ic('link') + ' 复制全部关键帧提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="keyframe"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 重新生成关键帧提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 刷新项目素材</button>';
  let body = '';
  if (!f.keyframes.length) {
    body = f7EmptyState('image', '还没有关键帧提示词', '脚本定稿后会自动生成每镜关键帧提示词；也可以点下方按钮按当前脚本生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="keyframe"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成关键帧提示词</button>');
  } else {
    body = '<div class="f7-kf-grid">' + f.keyframes.map(function (kf) {
      const row = (f.storyboard || []).find(function (r) { return String(r.label) === String(kf.label); });
      const imgs = flow7KeyframeImagesFor(f, p, kf.label);
      const imgsHtml = imgs.length
        ? imgs.map(function (im) { return f7ThumbHtml(im.url, im.name, '镜头' + kf.label + ' · ' + im.name); }).join('')
        : '<div class="f7-empty-media">' + ic('image') + '<span>还没有该镜关键帧图 · 复制提示词去外部平台生图，放进 <code>04.关键帧</code>（文件名带镜号，如 <code>镜头' + esc(kf.label) + '.png</code>）后刷新素材</span></div>';
      return '<article class="panel f7-card f7-kf-card" data-f7-label="' + esc(kf.label) + '">' +
        '<div class="f7-card-head"><h3><span class="f7-kf-no">镜头 ' + esc(kf.label) + '</span>' + (row ? '<span class="f7-kf-dur">建议 ' + esc(row.dur) + 's</span>' : '') + '</h3>' +
          '<div class="f7-head-tools"><button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="keyframe:' + esc(kf.label) + '">' + ic('link') + ' 复制提示词</button></div></div>' +
        '<textarea class="f7-textarea f7-kf-prompt" data-f7="keyframePrompt" data-f7-key="' + esc(kf.label) + '" rows="5" placeholder="该镜关键帧（首帧）生图提示词，可粘贴外部平台调试后的版本" ' + (locked ? 'readonly' : '') + '>' + esc(kf.prompt) + '</textarea>' +
        '<div class="f7-media-strip">' + imgsHtml + '</div>' +
      '</article>';
    }).join('') + '</div>';
  }
  return '<div class="f7-page f7-page-keyframe">' +
    f7PageHead('keyframe', f, actions) +
    f7StatusHtml('keyframe', f, '') +
    body +
    '<div class="f7-tip">关键帧提示词定稿后自动保存 <code>04.关键帧/关键帧提示词.md</code>，并调用 DSH 模型生成各镜头的「分镜提示词」→ 进入「分镜」模块。</div>' +
  '</div>';
}

function renderFsShot(f) {
  const p = curP();
  const locked = !!f.busy;
  const doneAll = flow7IsDone('shot', f);
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="shots-all"' + (!f.shotPrompts.length ? ' disabled' : '') + '>' + ic('link') + ' 复制全部分镜提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="shot"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 重新生成分镜提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 刷新项目素材</button>';
  let body = '';
  if (!f.shotPrompts.length) {
    body = f7EmptyState('film', '还没有分镜提示词', '关键帧提示词定稿后会自动生成每镜分镜提示词；也可以点下方按钮按当前脚本与关键帧提示词生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="shot"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成分镜提示词</button>');
  } else {
    body = '<div class="shots-grid f7-shot-grid">' + f.shotPrompts.map(function (sp) {
      const key = String(sp.label);
      const row = (f.storyboard || []).find(function (r) { return String(r.label) === key; });
      const vid = flow7ShotVideoFor(f, p, key);
      const poster = flow7PosterFor(f, p, key);
      const done = !!(f.shotDone && f.shotDone[key]);
      const mediaInner = vid
        ? (poster ? '<img class="media-main f7-shot-poster" src="' + esc(poster) + '" alt="镜头' + esc(key) + ' 分镜画面" loading="lazy">' : '<div class="f7-video-ph" aria-hidden="true">' + ic('film') + '</div>') +
          '<div class="play-center">' + ic('play') + '</div>' +
          '<span class="f7-video-badge">' + ic('play') + ' 点击播放镜头 ' + esc(key) + ' 片段</span>'
        : '<div class="f7-no-video">' + ic('film') + '<span>等待 <code>05.分镜/镜头' + esc(key) + '.mp4</code> 生成并放入后点「刷新项目素材」</span></div>';
      return '<article class="shot-card f7-shot-card ' + (done ? 'f7-shot-done' : 'f7-shot-todo') + '" data-f7-label="' + esc(key) + '" data-f7-state="' + (done ? 'done' : 'todo') + '">' +
        '<div class="shot-card-head"><span class="shot-head-left"><span class="shot-no">镜头 ' + esc(key) + '</span><span class="shot-dur">' + esc(row ? (row.dur + 's') : '') + '</span></span>' +
          '<span class="f7-shot-pill">' + (done ? ic('checkCircle') + ' 已定稿' : ic('clock') + ' 未定稿') + '</span></div>' +
        '<div class="shot-media f7-shot-media" ' + (vid ? ('data-act="f7-play-video" role="button" tabindex="0" data-f7-url="' + esc(vid.url) + '" data-f7-title="镜头 ' + esc(key) + ' · 分镜视频预览" title="点击打开大视频框带声播放（默认不自动播放）"') : '') + '>' +
          mediaInner + '</div>' +
        '<div class="f7-shot-prompt-wrap">' +
          '<div class="f7-subhead"><span>' + ic('film') + ' 分镜提示词</span><button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="shot:' + esc(key) + '">' + ic('link') + ' 复制提示词</button></div>' +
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
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="sound"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' ' + ((f.soundBgm || f.soundCues.length) ? '重新生成声音建议' : '生成声音建议') + '</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 刷新项目素材</button>';
  let body = '';
  if (!f.soundBgm && !f.soundCues.length) {
    body = f7EmptyState('audio', '还没有声音建议', '综合已定稿的剧本与分镜脚本（镜头、动作节奏、转场与音乐音效列），点下方按钮让 DSH 模型给出整体 BGM 与对应位置特效音建议。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="sound"' + (f.busy ? ' disabled' : '') + '>' + ic('spark') + ' 生成声音建议</button>');
  } else {
    body = '<section class="panel f7-card f7-bgm-card">' +
        '<div class="f7-card-head"><h3>' + ic('audio') + ' 整体背景音乐（BGM）建议</h3><div class="f7-head-tools"><button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="sound-bgm">' + ic('link') + ' 复制 BGM 建议</button></div></div>' +
        '<textarea class="f7-textarea" data-f7="soundBgm" rows="4" placeholder="整体背景音乐建议…" ' + (locked ? 'readonly' : '') + '>' + esc(f.soundBgm) + '</textarea>' +
      '</section>' +
      '<section class="panel f7-card f7-sound-card">' +
        '<div class="f7-card-head"><h3>' + ic('mic') + ' 对应位置特效音 / 拟音建议</h3></div>' +
        '<div class="f7-sound-list">' + (f.soundCues.length ? f.soundCues.map(function (c) {
          return '<div class="f7-sound-row" data-f7-label="' + esc(c.label) + '">' +
            '<div class="f7-sound-label"><b>镜头 ' + esc(c.label) + '</b></div>' +
            '<textarea class="f7-textarea f7-sound-text" data-f7="soundCue" data-f7-key="' + esc(c.label) + '" rows="2" placeholder="特效音 / 拟音建议…" ' + (locked ? 'readonly' : '') + '>' + esc(c.sfx) + '</textarea>' +
            '<div class="f7-col-actions"><button type="button" class="btn btn-sm btn-ghost" data-act="f7-copy" data-f7-copy="sound:' + esc(c.label) + '">复制本镜</button></div>' +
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
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + '>' + ic('refresh') + ' 刷新项目素材</button>';
  let body = '';
  if (!videos.length) {
    body = f7EmptyState('clapper', '07.成品 里还没有成片视频', '在剪映等工具剪辑合成导出后，把最终成片放进项目的 07.成品 文件夹，再点右上角「刷新项目素材」，即可在这里带声音播放验收。', '');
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
  return '<div class="f7-page f7-page-final">' +
    f7PageHead('final', f, actions) +
    f7StatusHtml('final', f, '') +
    body +
    '<div class="f7-tip">07.成品 为只读展示：看板不会写入或修改其中的视频文件；播放走本地只读流（支持拖动进度、带原声）。</div>' +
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
  flow7EnsureLoaded();
  const lt = byId('layout-tag');
  if (lt && (p.flow7Structured || (p.dir || '').indexOf('今晚，把快乐拆开') !== -1)) lt.textContent = '01–07 七目录结构';
  const pills = byId('project-pills');
  if (pills) {
    const doneCount = FLOW7_ORDER.filter(function (stg) { return flow7IsDone(stg, f); }).length;
    const prP = flow7ShotProgress(f);
    pills.innerHTML =
      '<span class="tag tag-blue" title="7 个模块的定稿进度（成品为确认成片定稿）">' + ic('checkCircle') + '已定稿 ' + doneCount + '/7 模块</span>' +
      '<span class="tag" title="分镜模块逐镜定稿进度">' + ic('film') + '分镜 ' + prP.done + '/' + prP.total + '</span>' +
      '<span class="tag" title="当前项目文件夹">' + ic('folder') + esc(p.name) + '</span>' +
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
  const stT = byId('vs-st-title');
  const stS = byId('vs-st-sub');
  if (stT) {
    const st = flow7StageOfView(state.view);
    stT.textContent = FLOW7_META[st].name;
    if (stS) {
      const done = flow7IsDone(st, f);
      const pr = st === 'shot' ? flow7ShotProgress(f) : null;
      stS.textContent = done ? '已定稿' : (st === 'shot' && pr && pr.total ? ('已定稿 ' + pr.done + '/' + pr.total) : '未定稿');
    }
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
  f.error = '';
  if (stage === 'script') {
    f.scriptText = result.scriptText || '';
    if (result.globalStyle) f.globalStyle = result.globalStyle;
    if (result.aspect) f.aspect = result.aspect;
    if (Array.isArray(result.characters)) f.characters = result.characters;
    f.ver.script++;
    f.done.script = false;
    f.scriptGeneratedOnce = true;
    if (!skipSave) flow7SaveGenerated('script', f);
    if (f.globalStyle) flow7ScheduleSave('char');
  } else if (stage === 'char') {
    if (result.globalStyle) f.globalStyle = result.globalStyle;
    if (result.aspect) f.aspect = result.aspect;
    f.charPrompts = (result.items || []).map(function (it) { return { key: it.key, name: it.name, prompt: it.prompt, edited: false }; });
    f.ver.char++;
    f.builtVer.char = f.ver.script;
    f.done.char = false;
    if (!skipSave) flow7SaveGenerated('char', f);
  } else if (stage === 'storyboard') {
    f.storyboard = (result.shots || []).map(function (s) { return { label: s.label, dur: s.dur, combined: s.combined, sound: s.sound || '', edited: false }; });
    f.ver.storyboard++;
    f.builtVer.storyboard = f.ver.char;
    f.done.storyboard = false;
    f.shotDone = {};
    if (!skipSave) flow7SaveGenerated('storyboard', f);
  } else if (stage === 'keyframe') {
    f.keyframes = (result.items || []).map(function (it) { return { label: it.label, prompt: it.prompt, edited: false }; });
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
  if (stage === 'script') return { idea: f.idea, existingScript: f.scriptText, projectName: p.name, rootDir: f.rootDir, styleHint: f.globalStyle, aspect: f.aspect };
  if (stage === 'char') return { scriptText: f.scriptText, aspect: f.aspect, globalStyle: f.globalStyle, projectName: p.name, rootDir: f.rootDir, charactersHint: f.characters };
  if (stage === 'storyboard') return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, projectName: p.name, rootDir: f.rootDir, existingShots: f.storyboard };
  if (stage === 'keyframe') return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, shots: f.storyboard, projectName: p.name, rootDir: f.rootDir };
  if (stage === 'shot') return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, shots: f.storyboard, keyframes: f.keyframes, projectName: p.name, rootDir: f.rootDir };
  if (stage === 'sound') return { scriptText: f.scriptText, shots: f.storyboard, projectName: p.name, rootDir: f.rootDir };
  return {};
}
function flow7RunGenerate(stage) {
  const f = flow7State(); const p = curP();
  if (!f || !p || f.busy) return;
  if (stage === 'script' && f.done.script) { toast('剧本已定稿，请先解锁修改再重新生成', 'info'); return; }
  if (stage === 'script' && !String(f.idea || '').trim()) { toast('请先输入想生成的视频描述', 'info'); return; }
  if (stage === 'script' && String(f.scriptText || '').trim() && !window.confirm('重新生成会替换当前剧本正文（不会删除你已定稿的其他模块内容，上游更新会提示），是否继续？')) return;
  f.busy = 'generate:' + stage; f.busyText = FLOW7_BUSY_TEXT[stage] || '正在调用 DSH 模型生成…'; f.error = '';
  renderAll();
  flow7CallGenerate(stage, flow7GenerateData(stage, f, p)).then(function (res) {
    f.busy = ''; f.busyText = '';
    if (!res.ok) { f.error = '模型生成失败：' + (res.error || '未知错误'); toast(f.error, 'warn'); renderAll(); return; }
    flow7ApplyGenerated(stage, res.result, f);
    toast(FLOW7_DONE_TEXT[stage] || '生成完成', 'spark');
    renderAll();
  }).catch(function (err) {
    f.busy = ''; f.busyText = ''; f.error = '模型请求失败：' + String(err && err.message || err); renderAll();
  });
}
function flow7Regenerate(stage) {
  const f = flow7State();
  if (!f || f.busy) return;
  const hasExisting = stage === 'char' ? (f.charPrompts.length > 0 || !!f.globalStyle)
    : stage === 'storyboard' ? f.storyboard.length > 0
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
function flow7Confirm(stage) {
  const f = flow7State(); const p = curP();
  if (!f || !p || f.busy) return;
  if (stage === 'script' && !String(f.scriptText || '').trim()) { toast('剧本正文为空，请先生成或填写剧本', 'info'); return; }
  if (stage === 'char' && (!f.charPrompts.length || f.charPrompts.some(function (c) { return !String(c.prompt || '').trim(); }))) { toast('请先生成并补全所有角色的提示词再定稿', 'info'); return; }
  if (stage === 'storyboard' && (!f.storyboard.length || f.storyboard.some(function (r) { return !String(r.combined || '').trim(); }))) { toast('请先生成并补全所有镜头的综合提示词再定稿', 'info'); return; }
  if (stage === 'keyframe' && (!f.keyframes.length || f.keyframes.some(function (k) { return !String(k.prompt || '').trim(); }))) { toast('请先生成并补全所有镜头关键帧提示词再定稿', 'info'); return; }
  if (stage === 'sound' && !String(f.soundBgm || '').trim() && !f.soundCues.length) { toast('还没有声音建议，请先生成或填写', 'info'); return; }
  if (stage === 'final' && !flow7FallbackFinalVideos(f, p).length) { toast('07.成品 文件夹里还没有成片视频，请先放入最终合成视频', 'info'); return; }
  f.busy = 'confirm:' + stage; f.busyText = FLOW7_CONFIRM_BUSY[stage] || '正在保存定稿…'; f.error = '';
  renderAll();
  Promise.resolve().then(function () {
    if (stage === 'final') { f.done.final = true; return null; }
    return flow7WriteToDisk(stage, true).then(function (wr) {
      if (!wr.ok) throw new Error(flow7SaveFailText(stage, wr));
      f.done[stage] = true;
      if (stage === 'script') {
        f.busyText = '剧本已定稿并保存，正在调用 DSH 模型生成角色提示词…（通常 10–60 秒）'; renderAll();
        return flow7CallGenerate('char', { scriptText: f.scriptText, aspect: f.aspect, globalStyle: f.globalStyle, projectName: p.name, rootDir: f.rootDir, charactersHint: f.characters }).then(function (r) {
          if (!r.ok) throw new Error('剧本已定稿，但生成角色提示词失败：' + r.error);
          flow7ApplyGenerated('char', r.result, f, true);
          return flow7WriteToDisk('char', true).then(function (wr2) {
            if (!wr2.ok) throw new Error('角色提示词已生成，但保存失败：' + (wr2.error || '未知错误'));
          });
        });
      }
      if (stage === 'char') {
        f.busyText = '角色已定稿并保存，正在调用 DSH 模型生成脚本…（通常 20–90 秒）'; renderAll();
        return flow7CallGenerate('storyboard', { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, projectName: p.name, rootDir: f.rootDir, existingShots: f.storyboard }).then(function (r) {
          if (!r.ok) throw new Error('角色已定稿，但生成脚本失败：' + r.error);
          flow7ApplyGenerated('storyboard', r.result, f, true);
          return flow7WriteToDisk('storyboard', true).then(function (wr2) {
            if (!wr2.ok) throw new Error('脚本已生成，但保存失败：' + (wr2.error || '未知错误'));
          });
        });
      }
      if (stage === 'storyboard') {
        f.busyText = '脚本已定稿并保存，正在调用 DSH 模型生成关键帧提示词…（通常 20–90 秒）'; renderAll();
        return flow7CallGenerate('keyframe', { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, shots: f.storyboard, projectName: p.name, rootDir: f.rootDir }).then(function (r) {
          if (!r.ok) throw new Error('脚本已定稿，但生成关键帧提示词失败：' + r.error);
          flow7ApplyGenerated('keyframe', r.result, f, true);
          return flow7WriteToDisk('keyframe', true).then(function (wr2) {
            if (!wr2.ok) throw new Error('关键帧提示词已生成，但保存失败：' + (wr2.error || '未知错误'));
          });
        });
      }
      if (stage === 'keyframe') {
        f.busyText = '关键帧提示词已定稿并保存，正在调用 DSH 模型生成各镜头分镜提示词…（通常 20–90 秒）'; renderAll();
        return flow7CallGenerate('shot', { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, shots: f.storyboard, keyframes: f.keyframes, projectName: p.name, rootDir: f.rootDir }).then(function (r) {
          if (!r.ok) throw new Error('关键帧提示词已定稿，但生成分镜提示词失败：' + r.error);
          flow7ApplyGenerated('shot', r.result, f, true);
          return flow7WriteToDisk('shot', true).then(function (wr2) {
            if (!wr2.ok) throw new Error('分镜提示词已生成，但保存失败：' + (wr2.error || '未知错误'));
          });
        });
      }
      return null;
    });
  }).then(function () {
    f.busy = ''; f.busyText = ''; f.error = '';
    toast(FLOW7_CONFIRM_DONE[stage] || '已定稿', 'checkCircle');
    renderAll();
  }).catch(function (err) {
    f.busy = ''; f.busyText = '';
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
    f.busy = 'confirm-all-shot'; f.busyText = '正在保存全部分镜提示词定稿…'; renderAll();
    flow7WriteToDisk('shot', true).then(function (wr) {
      f.busy = ''; f.busyText = '';
      if (!wr.ok) { f.error = flow7SaveFailText('shot', wr); toast('保存失败：' + (wr.error || '未知错误'), 'warn'); renderAll(); return; }
      f.shotPrompts.forEach(function (it) { f.shotDone[it.label] = true; });
      f.error = '';
      toast(FLOW7_CONFIRM_DONE.shot, 'checkCircle');
      renderAll();
    });
    return;
  }
  const it = (f.shotPrompts || []).find(function (x) { return String(x.label) === String(label); });
  if (!it || !String(it.prompt || '').trim()) { toast('该镜分镜提示词为空，请先补全', 'info'); return; }
  f.busy = 'shot:' + label; f.busyText = '正在保存镜头 ' + label + ' 的分镜定稿…'; renderAll();
  flow7WriteToDisk('shot', true).then(function (wr) {
    f.busy = ''; f.busyText = '';
    if (!wr.ok) { f.error = flow7SaveFailText('shot', wr); toast('保存失败：' + (wr.error || '未知错误'), 'warn'); renderAll(); return; }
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
function flow7Reset() {
  const p = curP();
  if (!p) return;
  if (!window.confirm('将重置当前项目在插件里保存的 7 模块文本与定稿进度（不会删除项目文件夹里的任何文件），是否继续？')) return;
  delete flow7ByProject[p.id];
  renderAll();
}

function exportFlow7Snapshot() {
  const out = {};
  Object.keys(flow7ByProject).forEach(function (pid) {
    const f = flow7ByProject[pid];
    if (!f || typeof f !== 'object') return;
    out[pid] = {
      rootDir: f.rootDir || '',
      idea: f.idea || '',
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

// ---------------- Event listeners (attached once per boot) ----------------
root.addEventListener('input', function (e) {
  const el = e.target;
  if (!el || !el.getAttribute) return;
  const fld = el.getAttribute('data-f7');
  if (!fld) return;
  const f = flow7State();
  if (!f || f.busy) return;
  const key = el.getAttribute('data-f7-key') || '';
  if (fld === 'idea') { f.idea = el.value; return; }
  if (fld === 'scriptText') {
    if (f.done.script) return;
    f.scriptText = el.value; f.ver.script++; flow7ScheduleSave('script'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'globalStyle') {
    if (f.done.char) return;
    f.globalStyle = el.value; f.ver.char++; flow7ScheduleSave('char'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'aspect') {
    if (f.done.char) return;
    f.aspect = el.value; f.ver.char++; flow7ScheduleSave('char'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'charPrompt') {
    if (f.done.char) return;
    const cp = f.charPrompts.find(function (c) { return String(c.key) === key; });
    if (cp) { cp.prompt = el.value; cp.edited = true; f.ver.char++; flow7ScheduleSave('char'); flow7ScheduleChromeRefresh(); }
    return;
  }
  if (fld === 'sbDur' || fld === 'sbCombined' || fld === 'sbSound') {
    if (f.done.storyboard) return;
    const row = f.storyboard.find(function (r) { return String(r.label) === key; });
    if (!row) return;
    if (fld === 'sbDur') row.dur = el.value;
    else if (fld === 'sbCombined') row.combined = el.value;
    else row.sound = el.value;
    row.edited = true; f.ver.storyboard++; flow7ScheduleSave('storyboard'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'keyframePrompt') {
    if (f.done.keyframe) return;
    const kf = f.keyframes.find(function (k) { return String(k.label) === key; });
    if (kf) { kf.prompt = el.value; kf.edited = true; f.ver.keyframe++; flow7ScheduleSave('keyframe'); flow7ScheduleChromeRefresh(); }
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
  if (act === 'f7-confirm-all-shot') { e.preventDefault(); flow7ConfirmShot('', true); return; }
  if (act === 'f7-confirm-shot') { e.preventDefault(); flow7ConfirmShot(btn.getAttribute('data-f7-label'), false); return; }
  if (act === 'f7-unlock-all-shot') { e.preventDefault(); flow7UnlockAllShot(); return; }
  if (act === 'f7-unlock-shot') { e.preventDefault(); flow7UnlockShot(btn.getAttribute('data-f7-label')); return; }
  if (act === 'f7-refresh-disk') { e.preventDefault(); flow7LoadDisk({ force: true }); return; }
  if (act === 'f7-reset') { e.preventDefault(); flow7Reset(); return; }
  if (act === 'f7-dismiss-error') { e.preventDefault(); f.error = ''; renderAll(); return; }
  if (act === 'f7-play-video') {
    e.preventDefault();
    const url = btn.getAttribute('data-f7-url') || '';
    const title = btn.getAttribute('data-f7-title') || '分镜视频预览';
    if (url) openVideoUrl(mediaUrl(url), title, '分镜视频来自 <b>05.分镜</b> 文件夹（只读原片）· 已开启声音（非静音），用播放器控制栏暂停 / 调音量', '', '');
    return;
  }
});
