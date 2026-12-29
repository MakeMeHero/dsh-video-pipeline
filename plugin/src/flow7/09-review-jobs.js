// ============================================================================
// P0 experience layer: cancellable background generation jobs, generation
// history (compare / restore) and the continuous shot-review workspace.
//
// Contract kept from the earlier flow: an explicit 「重新生成」 still applies its
// result immediately (定稿 chains and downstream protection are untouched) — but
// the previous content is snapshotted into f.history first, so every generated
// result can be compared line-by-line and rolled back with one click.
//
// Runtime-only pieces (AbortController, promises) live in flow7JobRt keyed by
// job id; the serialisable part lives on f.job so the task bar can render from
// state. In-flight jobs never survive a reload, so f.job is stripped from the
// persisted snapshot and reset on boot.
// ============================================================================
const flow7JobRt = {};
const FLOW7_HISTORY_CAP_PER_KEY = 8;
const FLOW7_HISTORY_KEY_CAP = 40;
let flow7JobTickTimer = null;

function flow7JobKeyOf(f) { return f && f.job && f.job.id ? f.job.id : ''; }
function flow7BusyStageName(f) {
  const job = f && f.job ? f.job : null;
  if (!job) return '当前任务';
  const meta = FLOW7_META[job.stage];
  return meta ? meta.name : '生成任务';
}
function flow7JobActive(f) {
  const id = flow7JobKeyOf(f);
  return id && flow7JobRt[id] ? f.job : null;
}
// True while a job that owns THIS stage is running: only then may the module's
// own editing controls be locked. Other modules stay fully editable.
function flow7StageBusy(f, stage) {
  if (!f) return false;
  const job = f.job || null;
  if (job) return !job.stage || String(job.stage) === String(stage);
  // Also honor legacy save/generate busy flags that target a specific stage, so
  // textareas lock while a confirm-write or chained generation is writing back.
  return !!f.busy && (!f.busyStage || String(f.busyStage) === String(stage));
}

function flow7SerializeStage(stage, f) {
  if (stage === 'script') return String(f.scriptText || '');
  if (stage === 'char') return (f.charPrompts || []).map(function (c) {
    return '## 角色 ' + c.key + (c.name && c.name !== c.key ? '（' + c.name + '）' : '') + '\n' + String(c.prompt || '');
  }).join('\n\n');
  if (stage === 'storyboard') return (f.storyboard || []).map(function (r) {
    return '【镜头 ' + r.label + '｜' + (r.dur || '') + 's】\n' + String(r.combined || '') + (r.sound ? '\n声音：' + r.sound : '') + (r.jianyingTransition ? '\n剪映切镜建议：' + r.jianyingTransition : '');
  }).join('\n\n');
  if (stage === 'keyframe') return (f.keyframes || []).map(function (k) {
    return '【镜头 ' + k.label + '】\n首帧：' + String(k.prompt || '') + (k.lastPrompt ? '\n尾帧：' + String(k.lastPrompt) : '');
  }).join('\n\n');
  if (stage === 'shot') return (f.shotPrompts || []).map(function (s) {
    return '【镜头 ' + s.label + '】\n' + String(s.prompt || '');
  }).join('\n\n');
  if (stage === 'sound') return '【整体 BGM】\n' + String(f.soundBgm || '') + '\n\n' + (f.soundCues || []).map(function (c) {
    return '【镜头 ' + c.label + '】\n' + String(c.sfx || '');
  }).join('\n\n');
  return '';
}
function flow7SnapshotStage(stage, f) {
  const clone = function (v) { return JSON.parse(JSON.stringify(v)); };
  if (stage === 'script') return { scriptText: String(f.scriptText || '') };
  if (stage === 'char') return { items: clone(f.charPrompts || []) };
  if (stage === 'storyboard') return { globalStyle: f.globalStyle || '', aspect: f.aspect || '', shots: clone(f.storyboard || []) };
  if (stage === 'keyframe') return { items: clone(f.keyframes || []) };
  if (stage === 'shot') return { items: clone(f.shotPrompts || []) };
  if (stage === 'sound') return { bgm: f.soundBgm || '', cues: clone(f.soundCues || []) };
  return null;
}
function flow7ApplyStageSnapshot(stage, snap, f) {
  if (!snap) return;
  if (stage === 'script') f.scriptText = String(snap.scriptText || '');
  else if (stage === 'char') f.charPrompts = (snap.items || []).map(function (c) { return { key: c.key, name: c.name, prompt: c.prompt, edited: true }; });
  else if (stage === 'storyboard') {
    if (snap.globalStyle != null) f.globalStyle = snap.globalStyle;
    if (snap.aspect) f.aspect = snap.aspect;
    f.storyboard = (snap.shots || []).map(function (r) { return { label: r.label, dur: r.dur, combined: r.combined, sound: r.sound || '', jianyingTransition: r.jianyingTransition || '', edited: true }; });
  } else if (stage === 'keyframe') f.keyframes = (snap.items || []).map(function (k) { return { label: k.label, prompt: k.prompt, lastPrompt: k.lastPrompt || '', edited: true }; });
  else if (stage === 'shot') f.shotPrompts = (snap.items || []).map(function (s) { return { label: s.label, prompt: s.prompt, edited: true }; });
  else if (stage === 'sound') {
    f.soundBgm = snap.bgm || '';
    f.soundCues = (snap.cues || []).map(function (c) { return { label: c.label, sfx: c.sfx }; });
  }
}

function flow7HistoryKey(stage, itemKey) { return itemKey ? (stage + '|' + String(itemKey)) : stage; }
function flow7HistoryList(f, key) {
  if (!f.history || !Array.isArray(f.history[key])) return [];
  return f.history[key];
}
function flow7PushHistory(f, entry) {
  if (!f || !entry || !entry.stage) return null;
  if (!f.history || typeof f.history !== 'object' || Array.isArray(f.history)) f.history = {};
  const key = flow7HistoryKey(entry.stage, entry.itemKey);
  const list = Array.isArray(f.history[key]) ? f.history[key] : [];
  const rec = {
    id: 'h' + (++flow7HistorySeq) + '-' + Date.now().toString(36), stage: entry.stage, itemKey: entry.itemKey || '',
    label: entry.label || (FLOW7_META[entry.stage] ? FLOW7_META[entry.stage].name : entry.stage),
    at: Date.now(), source: entry.source || 'generate',
    snapshot: entry.snapshot || null, text: entry.text || '',
    itemText: entry.itemText == null ? '' : String(entry.itemText),
    itemLast: entry.itemLast == null ? '' : String(entry.itemLast)
  };
  if (entry.fields && typeof entry.fields === 'object') rec.fields = JSON.parse(JSON.stringify(entry.fields));
  list.unshift(rec);
  while (list.length > FLOW7_HISTORY_CAP_PER_KEY) list.pop();
  f.history[key] = list;
  const keys = Object.keys(f.history);
  if (keys.length > FLOW7_HISTORY_KEY_CAP) {
    keys.sort(function (a, b) {
      const la = (f.history[a] || [])[0], lb = (f.history[b] || [])[0];
      return ((lb && lb.at) || 0) - ((la && la.at) || 0);
    }).slice(FLOW7_HISTORY_KEY_CAP).forEach(function (k) { delete f.history[k]; });
  }
  flow7QueueHistoryPersist(f, rec, false);
  return rec;
}
// ---------------- Project-local history persistence (.video-workbench-history.json) ----------------
// Host writes <project>/.video-workbench-history.json under a per-project lock; pushes are
// serialized per f and merged/deduped by record id so concurrent tabs never wipe each other.
function flow7HistoryMergeLocal(a, b) {
  const buckets = {};
  const put = function (raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw)) return;
    raw.forEach(function (rec) {
      if (!rec || typeof rec !== 'object' || !rec.stage) return;
      const key = flow7HistoryKey(rec.stage, rec.itemKey || '');
      if (!buckets[key]) buckets[key] = [];
      buckets[key].push(rec);
    });
  };
  Object.keys(a || {}).forEach(function (k) { put(a[k]); });
  Object.keys(b || {}).forEach(function (k) { put(b[k]); });
  const out = {};
  Object.keys(buckets).forEach(function (key) {
    const seen = {};
    const list = buckets[key].slice().sort(function (x, y) { return (Number(y.at) || 0) - (Number(x.at) || 0); }).filter(function (r) {
      const id = String(r.id || ((r.at || 0) + ':' + (r.text || r.itemText || '')));
      if (seen[id]) return false;
      seen[id] = true;
      return true;
    }).slice(0, FLOW7_HISTORY_CAP_PER_KEY);
    if (list.length) out[key] = list;
  });
  const keys = Object.keys(out);
  if (keys.length > FLOW7_HISTORY_KEY_CAP) {
    keys.sort(function (x, y) { return ((out[y][0] || {}).at || 0) - ((out[x][0] || {}).at || 0); })
      .slice(FLOW7_HISTORY_KEY_CAP).forEach(function (k) { delete out[k]; });
  }
  return out;
}
function flow7HistoryApiPost(body) {
  return fetch('/video-workbench/api/flow7/history', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (j) {
      return { ok: !!(r.ok && j && j.ok), code: (j && j.code) || '', error: (j && j.error) || ('HTTP ' + r.status), data: j || {} };
    });
  }).catch(function (err) {
    return { ok: false, code: 'NETWORK', error: String(err && err.message || err), data: {} };
  });
}
function flow7NotifyHistoryFallback(f, warning) {
  if (f.__historyFallbackNotified || root.__vsDestroyed) return;
  f.__historyFallbackNotified = true;
  toast(warning || '项目文件夹当前不可写，历史版本已暂存到插件全局状态目录', 'warn');
}
function flow7NotifyHistorySaveError(f, msg, corrupt) {
  if (root.__vsDestroyed) return;
  if (f.__historyErrNotifiedAt && Date.now() - f.__historyErrNotifiedAt < 60000) return;
  f.__historyErrNotifiedAt = Date.now();
  toast(corrupt
    ? ('项目历史文件 .video-workbench-history.json 已损坏且无可用备份，原文件已保留未覆盖（历史暂存于当前页面）：' + (msg || ''))
    : ('历史版本暂未写入磁盘（当前页面仍保留，后续操作会自动重试）：' + (msg || '未知错误')), 'warn');
}
function flow7QueueHistoryPersist(f, rec, isRetry) {
  if (!f || !f.rootDir || !rec) return;
  const rootDir = f.rootDir;
  const prev = f.__historyChain || Promise.resolve();
  f.__historyChain = prev.catch(function () {}).then(function () {
    const dirty = !!f.historyDirty;
    const body = dirty
      ? { rootDir: rootDir, action: 'merge', history: JSON.parse(JSON.stringify(f.history || {})) }
      : { rootDir: rootDir, action: 'push', entry: rec };
    return flow7HistoryApiPost(body).then(function (res) {
      if (!res.ok) {
        f.historyDirty = true;
        flow7NotifyHistorySaveError(f, res.error, res.code === 'HISTORY_CORRUPT');
        if (!isRetry && res.code !== 'HISTORY_CORRUPT') {
          setTimeout(function () { flow7QueueHistoryPersist(f, rec, true); }, 2000);
        }
        return;
      }
      if (f.historyDirty) f.historyDirty = false;
      if (dirty && res.data && res.data.history) f.history = flow7HistoryMergeLocal(f.history, res.data.history);
      if (res.data && res.data.storage === 'global-fallback') flow7NotifyHistoryFallback(f, res.data.warning);
    });
  });
}
function flow7EnsureHistoryLoaded(f) {
  if (!f || f.historyLoaded || f.historyLoading || !f.rootDir) return;
  f.historyLoading = true;
  const rootDir = f.rootDir;
  const legacy = JSON.parse(JSON.stringify(f.history || {}));
  const hasLegacy = Object.keys(legacy).length > 0;
  const req = hasLegacy
    ? flow7HistoryApiPost({ rootDir: rootDir, action: 'merge', history: legacy })
    : fetch('/video-workbench/api/flow7/history?rootDir=' + encodeURIComponent(rootDir), { cache: 'no-store' })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { ok: !!(r.ok && j && j.ok), code: (j && j.code) || '', error: (j && j.error) || ('HTTP ' + r.status), data: j || {} }; }); })
      .catch(function (err) { return { ok: false, code: 'NETWORK', error: String(err && err.message || err), data: {} }; });
  req.then(function (res) {
    f.historyLoading = false;
    if (!res.ok) {
      // Background boot read/migration must stay quiet (e.g. temporarily offline drive or read-only
      // scan): keep in-memory history and retry silently via merge on the next real push.
      // Only CORRUPT (data-protection concern) gets an explicit notice.
      if (res.code === 'HISTORY_CORRUPT') flow7NotifyHistorySaveError(f, res.error, true);
      else if (hasLegacy) f.historyDirty = true;
      return;
    }
    const alive = Object.keys(flow7ByProject).some(function (k) { return flow7ByProject[k] === f; });
    if (!alive || f.rootDir !== rootDir) return;
    f.history = flow7HistoryMergeLocal(f.history, (res.data && res.data.history) || {});
    f.historyLoaded = true;
    f.historyDirty = false;
    if (res.data && res.data.storage === 'global-fallback') flow7NotifyHistoryFallback(f, res.data.warning);
    if (res.data && res.data.recovered && !root.__vsDestroyed) toast('检测到项目历史文件损坏，已从 .bak 备份恢复', 'info');
    if (bridge && typeof bridge.onChange === 'function' && !root.__vsDestroyed) bridge.onChange();
    if (!root.__vsDestroyed && hasLegacy) {
      const ae = document.activeElement;
      if (!ae || (ae.tagName !== 'TEXTAREA' && ae.tagName !== 'INPUT')) renderAll();
    }
  });
}
let flow7HistorySeq = 0;
function flow7LatestHistory(f, stage, itemKey) { return flow7HistoryList(f, flow7HistoryKey(stage, itemKey))[0] || null; }
function flow7HistoryCount(f, stage, itemKey) { return flow7HistoryList(f, flow7HistoryKey(stage, itemKey)).length; }

// ---------------- Diff (line based LCS + inline changed-segment highlight) ----------------
// Pair lines inside a contiguous edit block and highlight only the characters that
// actually changed, so a 200-char Chinese prompt line edited by 5 chars does not
// render as a full red wall and a full green wall.
function flow7InlinePairSegs(oldS, newS) {
  const a = String(oldS || ''), b = String(newS || '');
  if (a.length + b.length > 20000) return null;
  let p = 0;
  const maxP = Math.min(a.length, b.length);
  while (p < maxP && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  let s = 0;
  while (s < (maxP - p) && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
  const mk = function (pre, mid, post) {
    const segs = [];
    if (pre) segs.push({ s: pre, hi: false });
    if (mid) segs.push({ s: mid, hi: true });
    if (post) segs.push({ s: post, hi: false });
    return segs;
  };
  return {
    delSegs: mk(a.slice(0, p), a.slice(p, a.length - s), s ? a.slice(a.length - s) : ''),
    addSegs: mk(b.slice(0, p), b.slice(p, b.length - s), s ? b.slice(b.length - s) : '')
  };
}

function flow7DiffLines(oldText, newText) {
  const a = String(oldText == null ? '' : oldText).replace(/\r\n/g, '\n').split('\n');
  const b = String(newText == null ? '' : newText).replace(/\r\n/g, '\n').split('\n');
  if (a.length * b.length > 400000 || a.length > 1200 || b.length > 1200) {
    // Real fallback data: keep BOTH texts so the renderer can show an honest
    // side-by-side full comparison instead of showing only old lines as 'same'.
    return { rows: [], trunc: true, oldText: a.join('\n'), newText: b.join('\n'), oldLines: a.length, newLines: b.length, adds: 0, dels: 0, same: 0 };
  }
  const n = a.length, m = b.length;
  const dp = new Uint32Array((n + 1) * (m + 1));
  const at = function (i, j) { return i * (m + 1) + j; };
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[at(i, j)] = a[i] === b[j] ? dp[at(i + 1, j + 1)] + 1 : Math.max(dp[at(i + 1, j)], dp[at(i, j + 1)]);
    }
  }
  const rows = [];
  let i = 0, j = 0, adds = 0, dels = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { rows.push({ t: 'same', s: a[i] }); i++; j++; }
    else if (dp[at(i + 1, j)] >= dp[at(i, j + 1)]) { rows.push({ t: 'del', s: a[i] }); i++; dels++; }
    else { rows.push({ t: 'add', s: b[j] }); j++; adds++; }
  }
  while (i < n) { rows.push({ t: 'del', s: a[i] }); i++; dels++; }
  while (j < m) { rows.push({ t: 'add', s: b[j] }); j++; adds++; }
  let idx = 0;
  while (idx < rows.length) {
    if (rows[idx].t === 'same') { idx++; continue; }
    const start = idx;
    while (idx < rows.length && rows[idx].t !== 'same') idx++;
    const delIdxs = [], addIdxs = [];
    for (let k = start; k < idx; k++) { if (rows[k].t === 'del') delIdxs.push(k); else addIdxs.push(k); }
    const pairs = Math.min(delIdxs.length, addIdxs.length);
    for (let pIdx = 0; pIdx < pairs; pIdx++) {
      const pair = flow7InlinePairSegs(rows[delIdxs[pIdx]].s, rows[addIdxs[pIdx]].s);
      if (pair) { rows[delIdxs[pIdx]].segs = pair.delSegs; rows[addIdxs[pIdx]].segs = pair.addSegs; }
    }
  }
  return { rows: rows, trunc: false, adds: adds, dels: dels, same: rows.length - adds - dels, oldLines: n, newLines: m };
}
function flow7DiffHtml(diff) {
  if (!diff) return '';
  if (diff.trunc) {
    return '<div class="f7-diff-note">内容较长，已切换为左右整段对照（两边均可独立滚动查看完整内容，不做省略）。</div>' +
      '<div class="f7-diff-split"><div class="f7-diff-pane"><div class="f7-diff-pane-title">历史版本（共 ' + diff.oldLines + ' 行）</div><pre>' + esc(diff.oldText || '') + '</pre></div>' +
      '<div class="f7-diff-pane"><div class="f7-diff-pane-title">当前页面内容（共 ' + diff.newLines + ' 行）</div><pre>' + esc(diff.newText || '') + '</pre></div></div>';
  }
  const shown = diff.rows.slice(0, 600);
  return shown.map(function (r) {
    const mark = r.t === 'add' ? '+' : (r.t === 'del' ? '−' : ' ');
    let textHtml = '';
    if (Array.isArray(r.segs) && r.segs.length) {
      textHtml = r.segs.map(function (sg) { return sg.hi ? ('<span class="f7-diff-seg is-hi">' + esc(sg.s) + '</span>') : esc(sg.s); }).join('');
    } else textHtml = esc(r.s);
    if (!textHtml) textHtml = '&nbsp;';
    return '<div class="f7-diff-row is-' + r.t + '"><span class="f7-diff-mark">' + mark + '</span><span class="f7-diff-text">' + textHtml + '</span></div>';
  }).join('') + (diff.rows.length > shown.length ? '<div class="f7-diff-more">内容较长，以上仅显示前 ' + shown.length + ' 行（含未变化的相同行）；可在「全部版本」列表中逐版对比以缩小范围。</div>' : '');
}
function flow7DiffSummary(diff) {
  if (!diff) return '';
  if (diff.trunc) return '历史 ' + diff.oldLines + ' 行 · 当前 ' + diff.newLines + ' 行（左右对照）';
  return '+' + (diff.adds || 0) + ' 行 · −' + (diff.dels || 0) + ' 行 · 相同 ' + (diff.same || 0) + ' 行';
}
function flow7DiffNoteHtml(diff) {
  if (!diff || diff.trunc) return '';
  return '<div class="f7-diff-note">阅读提示：「− 删除」是历史版本里的内容，「+ 新增」是当前页面里的内容；行内深色底标出具体改动的字句。</div>';
}
function flow7OpenDiff(title, oldText, newText, actionsHtml) {
  const dlg = byId('dlg-diff');
  if (!dlg) return;
  const diff = flow7DiffLines(oldText, newText);
  const t = byId('dlg-diff-title'); if (t) t.textContent = title || '版本对比';
  const sum = byId('dlg-diff-summary'); if (sum) sum.textContent = flow7DiffSummary(diff);
  const body = byId('dlg-diff-body'); if (body) body.innerHTML = flow7DiffNoteHtml(diff) + flow7DiffHtml(diff);
  // Keep the footer collapsed when a view supplies no actions (avoids an empty bordered bar).
  const foot = byId('dlg-diff-actions');
  if (foot) {
    foot.innerHTML = actionsHtml || '';
    if (foot.innerHTML.trim()) foot.classList.remove('is-empty');
    else foot.classList.add('is-empty');
  }
  openDialog('dlg-diff');
}

// ---------------- Background generation jobs ----------------
function flow7JobTickStart() {
  if (flow7JobTickTimer) return;
  flow7JobTickTimer = setInterval(function () {
    const f = flow7State();
    const job = f && f.job ? f.job : null;
    if (!job || root.__vsDestroyed) {
      clearInterval(flow7JobTickTimer); flow7JobTickTimer = null;
      return;
    }
    job.elapsed = Date.now() - job.startAt;
    const el = byId('f7-job-seconds');
    if (el) el.textContent = flow7JobSecondsText(job);
  }, 1000);
}
function flow7JobSecondsText(job) {
  const s = Math.max(0, Math.floor((job.elapsed || 0) / 1000));
  return '已等待 ' + (s < 60 ? (s + ' 秒') : (Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'));
}
function flow7JobBegin(f, o) {
  if (!f || flow7JobActive(f)) return null;
  if (f.busy) { f.busy = ''; f.busyStage = ''; f.busyText = ''; }
  const id = 'job-' + (++flow7JobSeq) + '-' + Date.now();
  f.job = {
    id, stage: o.stage || '', kind: o.kind || 'generate', itemKey: o.itemKey || '',
    title: o.title || '生成任务', text: o.text || '正在调用 DSH 当前模型生成…',
    startAt: Date.now(), elapsed: 0
  };
  flow7JobRt[id] = {
    pid: (curP() && curP().id) || '', ctrl: (typeof AbortController === 'function') ? new AbortController() : null,
    canceled: false, done: false,
    onDone: typeof o.onDone === 'function' ? o.onDone : null,
    onFail: typeof o.onFail === 'function' ? o.onFail : null
  };
  flow7JobTickStart();
  flow7RefreshJobBar();
  renderAll();
  return f.job;
}
let flow7JobSeq = 0;
function flow7JobFinish(f) {
  const id = flow7JobKeyOf(f);
  if (id && flow7JobRt[id]) flow7JobRt[id].done = true;
  if (f) f.job = null;
  flow7RefreshJobBar();
}
function flow7JobAbort(f) {
  const id = flow7JobKeyOf(f);
  const rt = id ? flow7JobRt[id] : null;
  if (!rt || rt.canceled || rt.done) return false;
  rt.canceled = true;
  if (rt.ctrl) { try { rt.ctrl.abort(); } catch (e) {} }
  try {
    fetch('/video-workbench/api/flow7/generate-cancel', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jobId: id })
    }).catch(function () {});
  } catch (e) {}
  flow7JobFinish(f);
  Object.keys(flow7ByProject).forEach(function (k) {
    const pf = flow7ByProject[k];
    if (pf && String(pf.busy || '').indexOf('generate:') === 0) { pf.busy = ''; pf.busyStage = ''; pf.busyText = ''; }
  });
  toast('已取消「' + (f.__lastJobTitle || '生成任务') + '」，现有内容未改动', 'info');
  renderAll();
  return true;
}
// Wrap a generate request as a cancellable job. onDone receives the parsed result
// and must apply it (history snapshotting is the caller's job, done BEFORE the call).
function flow7RunJob(o) {
  const f = flow7State(); const p = curP();
  if (!f || !p) return Promise.resolve({ ok: false, skipped: true });
  if (flow7JobActive(f)) { toast('已有生成任务进行中，请先等待完成或点「取消生成」', 'info'); return Promise.resolve({ ok: false, skipped: true }); }
  const job = flow7JobBegin(f, o);
  if (!job) return Promise.resolve({ ok: false, skipped: true });
  const id = job.id;
  f.__lastJobTitle = job.title;
  const rt = flow7JobRt[id];
  const notifyFailure = function (rawMsg, prefix) {
    const clean = friendlyErrorText(rawMsg);
    const p = o.errPrefix || prefix || '模型生成失败：';
    f.error = (clean.indexOf('模型') === 0 && p.indexOf('模型') === 0 ? clean : (p + clean));
    f.errorStage = o.stage;
    const meta = FLOW7_META[o.stage];
    const onSamePage = !!(meta && state.view === meta.view);
    const shortReason = clean.replace(/。+$/, '');
    const actionWord = o.kind === 'item' ? '单条改写/重生成' : '生成';
    const toastMsg = onSamePage
      ? (clean + (clean.indexOf('原内容未改动') < 0 ? '（原内容未改动）' : ''))
      : ('「' + (meta ? meta.name : (o.stage || '后台任务')) + '」' + actionWord + '失败：' + shortReason + '（原内容未改动）');
    toast(toastMsg, {
      type: 'warn', icon: 'warn',
      actionLabel: onSamePage || !meta ? '' : '去查看',
      onAction: onSamePage || !meta ? undefined : function () { state.view = meta.view; renderAll({ resetScroll: true }); }
    });
  };
  return flow7CallGenerate(o.stage, o.data, { signal: rt && rt.ctrl ? rt.ctrl.signal : undefined, jobId: id }).then(function (res) {
    if (!rt || rt.canceled) return { ok: false, canceled: true };
    if (flow7JobKeyOf(f) !== id) return { ok: false, canceled: true };
    flow7JobFinish(f);
    if (!res || !res.ok) {
      const msg = (res && res.error) || '未知错误';
      if (!o.quietFail) {
        notifyFailure(msg, '模型生成失败：');
        if (rt.onFail) rt.onFail(msg);
      }
      flow7QuietRenderAfterJob(f, o.stage);
      return { ok: false, error: msg };
    }
    f.error = ''; f.errorStage = '';
    if (rt.onDone) rt.onDone(res);
    if (o.confirmStage) flow7QuietRenderAfterJob(f, o.confirmStage);
    else flow7QuietRenderAfterJob(f, o.stage);
    return res;
  }).catch(function (err) {
    if (!rt || rt.canceled) return { ok: false, canceled: true };
    if (err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')) {
      flow7JobFinish(f);
      return { ok: false, canceled: true };
    }
    flow7JobFinish(f);
    const msg = String(err && err.message || err);
    if (!o.quietFail) {
      notifyFailure(msg, '模型请求失败：');
      if (rt.onFail) rt.onFail(msg);
    }
    flow7QuietRenderAfterJob(f, o.stage);
    return { ok: false, error: msg };
  });
}
// When a job lands while the user is working in ANOTHER module, refresh only the
// chrome + toast so their caret, focus and scroll position survive; if they are on
// the job's own module page the full re-render (with the new content) is expected.
function flow7QuietRenderAfterJob(f, stage) {
  const meta = FLOW7_META[stage];
  if (meta && state.view && state.view !== meta.view) {
    try { renderFlow7Chrome(); } catch (e) {}
    if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
    return;
  }
  renderAll();
}
// Unmount / skin switch: stop the ticker and abort every in-flight generation so no
// stale request keeps writing to a destroyed root.
function flow7JobsTeardown() {
  if (flow7JobTickTimer) { clearInterval(flow7JobTickTimer); flow7JobTickTimer = null; }
  Object.keys(flow7JobRt).forEach(function (id) {
    const rt = flow7JobRt[id];
    rt.canceled = true; rt.done = true;
    if (rt.ctrl) { try { rt.ctrl.abort(); } catch (e) {} }
    try {
      fetch('/video-workbench/api/flow7/generate-cancel', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jobId: id })
      }).catch(function () {});
    } catch (e) {}
    delete flow7JobRt[id];
  });
  Object.keys(flow7ByProject).forEach(function (k) {
    const pf = flow7ByProject[k];
    if (pf) { pf.job = null; if (String(pf.busy || '').indexOf('generate:') === 0) { pf.busy = ''; pf.busyStage = ''; pf.busyText = ''; } }
  });
}
// Jobs only update the persistent task bar (host above the content), never the page
// body, so the user's caret, focus and scroll position survive a long generation.
function flow7RefreshJobBar() {
  const host = byId('f7-jobbar-host');
  const f = flow7State();
  if (host && f) host.innerHTML = flow7JobBarHtml(f);
}

// ---------------- Generation history actions ----------------
function flow7HistoryLabel(stage, itemKey) {
  const meta = FLOW7_META[stage];
  if (!itemKey) return meta ? meta.name : stage;
  if (stage === 'keyframe') {
    const parsed = flow7KeyframeSlotFromItemKey(itemKey);
    if (parsed) return '镜头 ' + parsed.label + (parsed.slot === 'first' ? ' 首帧提示词' : ' 尾帧提示词');
    return '镜头 ' + itemKey + ' 关键帧（旧混合快照）';
  }
  if (stage === 'char') return '角色' + itemKey;
  if (stage === 'storyboard' && itemKey === 'global') return TERMS.product.globalStyle;
  if (stage === 'storyboard') return '镜头 ' + itemKey + ' 脚本内容';
  if (stage === 'shot') return '镜头 ' + itemKey + ' 分镜提示词';
  if (stage === 'sound') return itemKey === 'bgm' ? '整体背景音乐（BGM）建议' : ('镜头 ' + itemKey + ' 音效建议');
  return meta ? meta.name : stage;
}
function flow7HistoryChipHtml(f, stage, itemKey, slot) {
  const hItem = (stage === 'keyframe' && slot) ? (String(itemKey) + ':' + slot) : itemKey;
  const rec = flow7LatestHistory(f, stage, hItem);
  if (!rec) return '';
  const n = flow7HistoryCount(f, stage, hItem);
  const when = flow7TimeAgo(rec.at);
  return '<span class="f7-hist-chip" title="' + esc('最近备份于 ' + flow7HistoryTimeText(rec.at) + '（' + when + '，共 ' + n + ' 个历史版本）') + '">' + ic('clock') +
    '<button type="button" class="f7-link-btn" data-act="f7-diff-history" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(hItem || '') + '">对比</button>' +
    '<button type="button" class="f7-link-btn" data-act="f7-restore-history" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(hItem || '') + '">恢复上一版</button>' +
    (n > 1 ? '<button type="button" class="f7-link-btn" data-act="f7-open-history" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(hItem || '') + '">全部 ' + n + ' 版</button>' : '') +
    '</span>';
}
function flow7TimeAgo(ts) {
  const d = Math.max(0, Date.now() - (Number(ts) || Date.now()));
  if (d < 60000) return '刚刚';
  if (d < 3600000) return Math.floor(d / 60000) + '分钟前';
  if (d < 86400000) return Math.floor(d / 3600000) + '小时前';
  return Math.floor(d / 86400000) + '天前';
}
function flow7HistoryText(rec) {
  if (!rec) return '';
  if (rec.itemKey) {
    if (rec.fields) return flow7ItemFieldsDisplayText(rec.stage, rec.itemKey, rec.fields);
    return rec.itemText || '';
  }
  return rec.text || '';
}
function flow7CurrentTextFor(f, stage, itemKey) {
  if (!itemKey) return flow7SerializeStage(stage, f);
  if (stage === 'keyframe') {
    const parsed = flow7KeyframeSlotFromItemKey(itemKey);
    if (!parsed) return '';
    const kf = (f.keyframes || []).find(function (k) { return String(k.label) === String(parsed.label); });
    return kf ? (parsed.slot === 'first' ? String(kf.prompt || '') : String(kf.lastPrompt || '')) : '';
  }
  if (stage === 'char') {
    const cp = (f.charPrompts || []).find(function (c) { return String(c.key) === String(itemKey); });
    return cp ? String(cp.prompt || '') : '';
  }
  if (stage === 'shot') {
    const sp = (f.shotPrompts || []).find(function (s) { return String(s.label) === String(itemKey); });
    return sp ? String(sp.prompt || '') : '';
  }
  if (stage === 'storyboard') {
    if (String(itemKey) === 'global') return String(f.globalStyle || '');
    const r = (f.storyboard || []).find(function (x) { return String(x.label) === String(itemKey); });
    return r ? String(r.combined || '') : '';
  }
  if (stage === 'sound') {
    if (itemKey === 'bgm') return String(f.soundBgm || '');
    const c = (f.soundCues || []).find(function (x) { return String(x.label) === String(itemKey); });
    return c ? String(c.sfx || '') : '';
  }
  return '';
}
function flow7DiffHistory(stage, itemKey) {
  const f = flow7State();
  if (!f) return;
  itemKey = itemKey || '';
  if (!itemKey) { flow7StageCompareCurrent(stage); return; }
  const rec = flow7LatestHistory(f, stage, itemKey);
  if (!rec) { toast('还没有可对比的历史版本', 'info'); return; }
  const n = flow7HistoryCount(f, stage, itemKey);
  const title = '对比：' + flow7HistoryLabel(stage, itemKey) + '（最近历史版本 vs 当前内容）';
  flow7OpenDiff(title, flow7HistoryText(rec), flow7CurrentTextFor(f, stage, itemKey),
    (n > 1 ? '<button type="button" class="btn btn-sm" data-act="f7-open-history" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(itemKey) + '">全部 ' + n + ' 版</button>' : '') +
    '<button type="button" class="btn btn-sm btn-primary" data-act="f7-restore-history" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(itemKey) + '" data-f7-hid="' + esc(rec.id) + '">' + ic('refresh') + ' 恢复此版本</button>');
}
function flow7HistoryTimeText(ts) {
  const d = new Date(Number(ts) || Date.now());
  const pad = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
function flow7HistorySourceText(source) {
  if (source === 'revision') return '按要求改写前';
  if (source === 'restore' || source === 'manual') return '恢复前自动备份';
  return '重新生成前';
}
function flow7OpenHistoryPanel(stage, itemKey) {
  const f = flow7State();
  if (!f) return;
  const k = itemKey || '';
  const list = flow7HistoryList(f, flow7HistoryKey(stage, k));
  if (!list.length) { toast('还没有历史版本', 'info'); return; }
  const dlg = byId('dlg-diff');
  if (!dlg) return;
  const t = byId('dlg-diff-title'); if (t) t.textContent = '历史版本 · ' + flow7HistoryLabel(stage, k);
  const sum = byId('dlg-diff-summary'); if (sum) sum.textContent = '共 ' + list.length + ' 个历史版本（按时间从新到旧排列）';
  const body = byId('dlg-diff-body');
  if (body) {
    body.innerHTML = '<div class="f7-hist-list">' + list.map(function (rec, i) {
      const timeText = flow7HistoryTimeText(rec.at);
      return '<div class="f7-hist-row"><div class="f7-hist-info"><b>' + (i === 0 ? '最近一版' : ('历史备份 ' + (i + 1))) + '</b></div>' +
        '<div class="f7-hist-acts"><span class="f7-hist-src">' + esc(flow7HistorySourceText(rec.source)) + '</span>' +
        '<span class="f7-hist-time" title="备份时间 ' + esc(timeText) + '">' + esc(timeText) + '</span>' +
        '<button type="button" class="btn btn-sm" data-act="f7-diff-one" data-f7-hid="' + esc(rec.id) + '" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(k) + '">' + TERMS.history.compareThis + '</button>' +
        '<button type="button" class="btn btn-sm" data-act="f7-restore-one" data-f7-hid="' + esc(rec.id) + '" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(k) + '">恢复此版本</button></div></div>';
    }).join('') + '</div>';
  }
  // No footer button here: the dialog head already has 「关闭」, and a second one only
  // duplicated it (and left a mostly empty bar). Real actions live in the diff view footer.
  const foot = byId('dlg-diff-actions'); if (foot) { foot.innerHTML = ''; foot.classList.add('is-empty'); }
  openDialog('dlg-diff');
}
function flow7FindHistory(f, hid, stage, itemKey) {
  const list = flow7HistoryList(f, flow7HistoryKey(stage, itemKey));
  return list.find(function (r) { return String(r.id) === String(hid); }) || null;
}
function flow7OpenSingleHistoryDiff(stage, itemKey, hid) {
  const f = flow7State();
  if (!f) return;
  const rec = flow7FindHistory(f, hid, stage, itemKey || '');
  if (!rec) { toast('找不到这条历史版本', 'warn'); return; }
  const k = itemKey || '';
  const timeText = flow7HistoryTimeText(rec.at);
  const title = '对比：' + flow7HistoryLabel(stage, k) + ' · ' + timeText + ' 的版本';
  flow7OpenDiff(title, flow7HistoryText(rec), flow7CurrentTextFor(f, stage, k),
    '<button type="button" class="btn btn-sm" data-act="f7-open-history" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(k) + '">返回列表</button>' +
    '<button type="button" class="btn btn-sm btn-primary" data-act="f7-restore-history" data-f7-stage="' + esc(stage) + '" data-f7-item="' + esc(k) + '" data-f7-hid="' + esc(rec.id) + '">' + ic('refresh') + ' 恢复此版本</button>');
}

// Fields to apply from a history record. Legacy records lack `fields`; only known,
// unambiguous fields are reconstructed so missing fields never clear current text.
function flow7ExtractRestoreFields(stage, itemKey, rec) {
  if (!rec) return null;
  if (rec.fields && typeof rec.fields === 'object' && Object.keys(rec.fields).length) return rec.fields;
  if (stage === 'keyframe') return null; // legacy keyframe|<label> mixed first/last text: never guess
  if (stage === 'char' || stage === 'shot') return { prompt: String(rec.itemText || '') };
  if (stage === 'storyboard') {
    if (String(itemKey) === 'global') return { globalStyle: String(rec.itemText || '') };
    const out = { combined: String(rec.itemText || '') };
    if (rec.itemLast) out.jianyingTransition = String(rec.itemLast);
    return out;
  }
  if (stage === 'sound') return String(itemKey) === 'bgm' ? { bgm: String(rec.itemText || '') } : { sfx: String(rec.itemText || '') };
  return null;
}

function flow7FinishRestoreWrite(stage, oldLabel, whenText) {
  const f = flow7State();
  const dlg = byId('dlg-diff'); if (dlg && dlg.open) dlg.close();
  flow7WriteToDisk(stage, true).then(function (wr) {
    if (!wr.ok) {
      f.error = '已恢复历史版本，但' + flow7SaveFailText(stage, wr);
      f.errorStage = stage;
      toast('内容已恢复到页面，但写入项目文件夹失败', 'warn');
    } else {
      if (f.errorStage === stage) { f.error = ''; f.errorStage = ''; }
      toast(oldLabel + '已恢复为' + whenText + '的版本（当前内容已存入历史，可切回）', 'checkCircle');
    }
    renderAll();
  });
}

function flow7RestoreHistory(stage, itemKey, hid) {
  const f = flow7State(); const p = curP();
  if (!f || !p) return;
  if (flow7JobActive(f)) { toast('正在生成中，请先等待完成或点「取消生成」', 'info'); return; }
  itemKey = itemKey || '';
  hid = hid || '';
  const rec = hid ? flow7FindHistory(f, hid, stage, itemKey) : flow7LatestHistory(f, stage, itemKey);
  if (!rec) { toast('找不到要恢复的历史版本', 'warn'); return; }
  const whenText = flow7TimeAgo(rec.at);
  const exactTime = flow7HistoryTimeText(rec.at);

  if (!itemKey) {
    if (!rec.snapshot || typeof rec.snapshot !== 'object') { toast('这条历史缺少完整模块快照，无法安全整模块恢复（未做任何改动）', 'warn'); return; }
    const name = FLOW7_META[stage] ? FLOW7_META[stage].name : stage;
    let tip = '要把「' + name + '」整模块恢复为' + whenText + '（' + exactTime + '）的版本吗？\n当前模块内容会先自动存入历史，之后可再次切回。\n恢复后本模块将恢复为未定稿状态。';
    if (stage === 'shot') tip += '\n注意：整模块恢复分镜会把所有镜头的分镜提示词替换为旧版，并把所有镜头恢复为未定稿。';
    workbenchConfirm({ title: '恢复「' + name + '」历史版本', message: tip, confirmText: '恢复此版本' }).then(function (ok) {
      if (!ok || root.__vsDestroyed) return;
      flow7PushHistory(f, { stage: stage, label: name, source: 'restore', snapshot: flow7SnapshotStage(stage, f), text: flow7SerializeStage(stage, f) });
      flow7ApplyStageSnapshot(stage, rec.snapshot, f);
      f.done[stage] = false;
      if (stage === 'shot') f.shotDone = {};
      f.ver[stage] = (Number(f.ver[stage]) || 0) + 1;
      flow7FinishRestoreWrite(stage, '「' + name + '」整模块', whenText);
    });
    return;
  }

  // Validate target item and snapshot fields BEFORE confirm / backup / state writes:
  // never push history or show a success toast when nothing was restored.
  const label = flow7HistoryLabel(stage, itemKey);
  const nextFields = flow7ExtractRestoreFields(stage, itemKey, rec);
  const curFields = flow7CaptureItemFields(stage, itemKey, f);
  if (!curFields) { toast('未找到当前对应条目（可能已被删除），未做任何恢复改动', 'warn'); return; }
  if (!nextFields) { toast('这条历史来自旧版首/尾帧混合记录，无法确定属于首帧还是尾帧；为避免写错位置不支持一键恢复（未改动内容）', 'warn'); return; }

  let tip = '要把「' + label + '」恢复为' + whenText + '（' + exactTime + '）的版本吗？\n当前这条内容会先自动存入历史，之后可再次切回。';
  if (!rec.fields && stage === 'storyboard') tip += '\n提示：这是早期格式的历史记录，只恢复画面脚本文字（秒数与音乐音效保留当前值）。';
  workbenchConfirm({ title: '恢复「' + label + '」历史版本', message: tip, confirmText: '恢复此版本' }).then(function (ok) {
    if (!ok || root.__vsDestroyed) return;
    flow7PushHistory(f, { stage: stage, itemKey: itemKey, label: label, source: 'restore', fields: curFields, itemText: flow7ItemFieldsDisplayText(stage, itemKey, curFields) });
    if (!flow7ApplyItemFields(stage, itemKey, nextFields, f)) { toast('恢复未能写入目标条目，已停止操作', 'warn'); renderAll(); return; }
    if (stage === 'shot') {
      if (f.shotDone) delete f.shotDone[itemKey]; // only the restored shot is unlocked
    } else {
      f.done[stage] = false;
      f.ver[stage] = (Number(f.ver[stage]) || 0) + 1;
    }
    flow7FinishRestoreWrite(stage, '「' + label + '」', whenText);
  });
}

// ---------------- Continuous shot review (A/B versions + keyboard) ----------------
const flow7Review = { open: false, label: '', ab: false, autoNext: true };
function flow7ReviewLabels(f) { return (f && f.shotPrompts || []).map(function (s) { return String(s.label); }); }
function flow7ReviewIdx(f) {
  const labels = flow7ReviewLabels(f);
  const i = labels.indexOf(String(flow7Review.label));
  return i < 0 ? 0 : i;
}
function flow7OpenReview(label) {
  const f = flow7State();
  if (!f) return;
  const labels = flow7ReviewLabels(f);
  if (!labels.length) { toast('还没有分镜提示词，无法审片', 'info'); return; }
  flow7Review.label = labels.indexOf(String(label)) >= 0 ? String(label) : labels[0];
  flow7Review.open = true;
  flow7RenderReview();
  openDialog('dlg-review');
}
function flow7ReviewStep(f, delta) {
  const labels = flow7ReviewLabels(f);
  if (!labels.length) return;
  const i = (flow7ReviewIdx(f) + delta + labels.length) % labels.length;
  flow7Review.label = labels[i];
  flow7RenderReview();
}
function flow7ReviewGoto(f, label) {
  flow7Review.label = String(label);
  flow7RenderReview();
}
function flow7ReviewShotView(f, p, label) {
  const sp = (f.shotPrompts || []).find(function (x) { return String(x.label) === String(label); });
  const row = (f.storyboard || []).find(function (x) { return String(x.label) === String(label); });
  const st = flow7ShotState(f, p, label);
  return { sp: sp, row: row, st: st, done: !!(f.shotDone && f.shotDone[label]) };
}
function flow7RenderReview() {
  const dlg = byId('dlg-review');
  if (!dlg) return;
  const f = flow7State(); const p = curP();
  if (!f || !p) { if (dlg.open) dlg.close(); flow7Review.open = false; return; }
  const labels = flow7ReviewLabels(f);
  if (!labels.length || labels.indexOf(String(flow7Review.label)) < 0) {
    if (!labels.length) { if (dlg.open) dlg.close(); flow7Review.open = false; return; }
    flow7Review.label = labels[0];
  }
  const label = flow7Review.label;
  const view = flow7ReviewShotView(f, p, label);
  const vid = view.st.selected;
  const idx = labels.indexOf(String(label));
  const doneCount = labels.filter(function (l) { return !!(f.shotDone && f.shotDone[l]); }).length;
  const title = byId('dlg-review-title');
  if (title) title.textContent = '连续审片 · 镜头 ' + label + '（' + (idx + 1) + '/' + labels.length + '）';
  const prog = byId('dlg-review-progress');
  if (prog) prog.textContent = '已定稿 ' + doneCount + '/' + labels.length + ' 镜';
  const stage = byId('dlg-review-stage');
  if (stage) {
    const single = vid
      ? '<div class="f7-rev-player"><video id="dlg-review-video" class="dlg-video" controls playsinline preload="metadata"></video></div>'
      : '<div class="f7-rev-empty">' + ic('film') + '<span>镜头 ' + esc(label) + ' 还没有视频<br>可关闭后把视频拖到该镜头卡，或点「导入视频」</span></div>';
    const abHtml = (flow7Review.ab && view.st.versions.length >= 2)
      ? '<div class="f7-rev-ab">' + view.st.versions.slice(0, 2).map(function (v, i) {
          const on = vid && ((v.id && v.id === vid.id) || (v.rel && v.rel === vid.rel));
          return '<div class="f7-rev-ab-cell' + (on ? ' is-current' : '') + '"><div class="f7-rev-ab-head"><b>' + (i === 0 ? '版本 A' : '版本 B') + '</b>' +
            '<span>' + esc(v.name || '') + '</span>' +
            '<button type="button" class="btn btn-sm' + (on ? ' is-active' : '') + '" data-act="f7-select-video" data-f7-label="' + esc(label) + '" data-media-id="' + esc(v.id || '') + '" data-rel="' + esc(v.rel || '') + '"' + (on ? ' disabled' : '') + '>' + (on ? '当前选用' : '选用这版') + '</button></div>' +
            '<video class="f7-rev-ab-video" src="' + esc(v.url || '') + '" controls playsinline preload="metadata"></video></div>';
        }).join('') + '</div>'
      : '';
    stage.innerHTML = single + abHtml;
  }
  const meta = byId('dlg-review-meta');
  if (meta) {
    meta.innerHTML = '<div class="f7-rev-metas">' +
      '<div class="f7-rev-kv"><span>建议时长</span><b>' + esc(view.row && view.row.dur ? (String(view.row.dur) + ' 秒') : '—') + '</b></div>' +
      '<div class="f7-rev-kv"><span>当前版本</span><b>' + (view.st.versions.length ? esc(vid && vid.name ? vid.name : '参考预览') : '无') + '</b></div>' +
      '<div class="f7-rev-kv"><span>定稿状态</span><b>' + (view.done ? TERMS.status.done : TERMS.status.todo) + '</b></div>' +
      (vid && vid.offDisk ? '<div class="f7-rev-kv"><span>素材来源</span><b>内置参考片段</b></div>' : '') +
      '</div>' +
      '<div class="f7-rev-prompt-head">' + ic('film') + ' 分镜提示词<button type="button" class="f7-link-btn" data-act="f7-copy" data-f7-copy="shot:' + esc(label) + '">复制提示词</button></div>' +
      '<pre class="f7-rev-prompt">' + esc(view.sp ? view.sp.prompt : '（还没有分镜提示词）') + '</pre>' +
      '<div class="f7-rev-kbd-hint">快捷键：空格 播放/暂停 · ←/→ 上一镜/下一镜 · Esc 关闭</div>';
  }
  const bar = byId('dlg-review-bar');
  if (bar) {
    bar.innerHTML =
      '<div class="f7-rev-nav">' +
        '<button type="button" class="btn btn-sm" data-act="f7-review-prev" title="上一镜（←）">' + ic('arrowR', 'f7-rev-flip') + ' 上一镜</button>' +
        '<button type="button" class="btn btn-sm" data-act="f7-review-next" title="下一镜（→）">下一镜 ' + ic('arrowR') + '</button>' +
      '</div>' +
      '<div class="f7-rev-tools">' +
        (view.st.versions.length >= 2 ? '<button type="button" class="btn btn-sm' + (flow7Review.ab ? ' is-active' : '') + '" data-act="f7-review-ab" aria-pressed="' + (flow7Review.ab ? 'true' : 'false') + '">' + ic('layers') + ' A/B 并排对比</button>' : '') +
        '<button type="button" class="btn btn-sm' + (flow7Review.autoNext ? ' is-active' : '') + '" data-act="f7-review-autonext" aria-pressed="' + (flow7Review.autoNext ? 'true' : 'false') + '" title="一镜播完自动跳到下一镜（当前：' + (flow7Review.autoNext ? '开启' : '关闭') + '）">播完自动下一镜：' + (flow7Review.autoNext ? '开' : '关') + '</button>' +
      '</div>' +
      '<div class="f7-rev-acts">' +
        (view.done
          ? '<button type="button" class="btn btn-sm" data-act="f7-unlock-shot" data-f7-label="' + esc(label) + '">解锁本镜</button>'
          : '<button type="button" class="btn btn-sm btn-primary" data-act="f7-review-confirm" data-f7-label="' + esc(label) + '"' + (f.busy ? ' disabled' : '') + '>' + ic('check') + (f.busy ? ' 保存中…' : ' 分镜定稿') + '</button>') +
      '</div>';
  }
  const v = byId('dlg-review-video');
  if (v && vid && vid.url) {
    v.muted = false;
    try { v.volume = 1; } catch (e) {}
    v.src = vid.url;
    if (!v.__f7RevBound) {
      v.__f7RevBound = true;
      v.addEventListener('ended', function () {
        const ff = flow7State();
        if (!ff || !flow7Review.open || !flow7Review.autoNext) return;
        const ls = flow7ReviewLabels(ff);
        if (ls.length < 2) return;
        const i = ls.indexOf(String(flow7Review.label));
        if (i >= ls.length - 1) { toast('已到最后一镜，审片完成', 'checkCircle'); return; }
        flow7ReviewStep(ff, 1);
        const nv = byId('dlg-review-video');
        if (nv) { const pr = nv.play(); if (pr && pr.catch) pr.catch(function () {}); }
      });
    }
    const pr = v.play();
    if (pr && pr.catch) pr.catch(function () {});
  }
}
// After a shot is confirmed inside the review dialog, jump to the next 未定稿 shot
// (wrapping once); when nothing is left, keep the dialog open on the last shot.
function flow7ReviewAdvance(f, justDoneLabel) {
  const labels = flow7ReviewLabels(f);
  if (!labels.length) { flow7CloseReview(); return; }
  let idx = labels.indexOf(String(justDoneLabel));
  if (idx < 0) idx = 0;
  for (let step = 1; step <= labels.length; step++) {
    const next = labels[(idx + step) % labels.length];
    if (!(f.shotDone && f.shotDone[next])) {
      flow7Review.label = next;
      flow7RenderReview();
      const v = byId('dlg-review-video');
      if (v) { const pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); }
      return;
    }
  }
  flow7RenderReview();
}
function flow7CloseReview() {
  flow7Review.open = false;
  const dlg = byId('dlg-review');
  if (dlg && dlg.open) dlg.close();
}

// ---------------- Shot-page helpers (filter chips + history summary) ----------------
function flow7ShotItemHistoryCount(f) {
  if (!f) return 0;
  let n = 0;
  Object.keys(f.history || {}).forEach(function (k) {
    if (String(k).indexOf('shot|') === 0) n += (f.history[k] || []).length;
  });
  return n;
}
function flow7ShotFilterHtml(f) {
  if (!f || !f.shotPrompts || !f.shotPrompts.length) return '';
  const total = f.shotPrompts.length;
  const done = f.shotPrompts.filter(function (it) { return !!(f.shotDone && f.shotDone[it.label]); }).length;
  const noticeCount = Object.keys(f.shotMediaNotice || {}).length;
  const cur = String(f.shotFilter || 'all');
  const defs = [['all', '全部 ' + total], ['todo', '未定稿 ' + (total - done)], ['done', '已定稿 ' + done], ['new', '新导入待审 ' + noticeCount]];
  const chips = defs.filter(function (d) { return d[0] === 'all' || Number(d[1].split(' ')[1]) > 0; }).map(function (d) {
    return '<button type="button" class="f7-filter-chip' + (cur === d[0] ? ' active' : '') + '" data-act="f7-shot-filter" data-filter="' + d[0] + '" aria-pressed="' + (cur === d[0] ? 'true' : 'false') + '">' + d[1] + '</button>';
  }).join('');
  return '<div class="f7-shot-filter" role="group" aria-label="镜头筛选">' +
    '<span class="f7-filter-label">' + ic('filter') + ' 只看</span>' + chips +
    '<button type="button" class="f7-filter-chip is-review" data-act="f7-review-open" data-f7-label="' + esc(String((f.shotPrompts[0] || {}).label || '')) + '">' + ic('play') + ' 连续审片</button></div>';
}
function flow7ShotVisible(f, key, done, hasNotice) {
  const mode = String(f.shotFilter || 'all');
  if (mode === 'todo') return !done;
  if (mode === 'done') return !!done;
  if (mode === 'new') return !!hasNotice;
  return true;
}
// Whole-module review of a text stage: compare the retained previous version with
// the current one and offer a one-click restore (used from the module history bar).
function flow7StageCompareCurrent(stage) {
  const f = flow7State();
  if (!f) return;
  const rec = flow7LatestHistory(f, stage, '');
  if (!rec) { toast('本模块还没有可对比的历史版本', 'info'); return; }
  flow7OpenDiff('对比：' + (FLOW7_META[stage] ? FLOW7_META[stage].name : stage) + '（整模块：最近历史版本 vs 当前内容）',
    rec.text || '', flow7SerializeStage(stage, f),
    '<button type="button" class="btn btn-sm" data-act="f7-open-history" data-f7-stage="' + esc(stage) + '">全部历史版本</button>' +
    '<button type="button" class="btn btn-sm btn-primary" data-act="f7-restore-history" data-f7-stage="' + esc(stage) + '" data-f7-hid="' + esc(rec.id) + '">' + ic('refresh') + ' 恢复上一版</button>');
}

// ---------------- Task bar markup (rendered on every module page) ----------------
function flow7JobBarHtml(f) {
  const job = f.job ? f.job : null;
  if (!job) return '';
  const meta = FLOW7_META[job.stage];
  const where = meta ? ('目标模块：' + meta.name) : '';
  return '<div class="f7-busybar f7-jobbar" role="status" data-f7-job="' + esc(job.stage) + '">' +
    '<span class="f7-spinner" aria-hidden="true"></span>' +
    '<span class="f7-job-text">' + esc(job.text) + '</span>' +
    '<span class="f7-job-where">' + esc(where) + '</span>' +
    '<span class="f7-job-seconds" id="f7-job-seconds">' + esc(flow7JobSecondsText(job)) + '</span>' +
    '<button type="button" class="btn btn-sm f7-job-goto" data-act="f7-job-goto" data-f7-stage="' + esc(job.stage) + '">去查看</button>' +
    '<button type="button" class="btn btn-sm f7-job-cancel" data-act="f7-job-cancel">' + (job.kind === 'item' ? '取消改写' : '取消生成') + '</button>' +
    '</div>';
}
