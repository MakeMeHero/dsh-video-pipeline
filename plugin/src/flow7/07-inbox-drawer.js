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
      flow7RevokeBlobLater(it.previewUrl);
      it.onDisk = true; it.rel = res.rel; it.name = res.name; it.size = res.size || it.size;
      it.previewUrl = res.url || it.previewUrl; it.file = null; it.status = 'pending'; it.progress = 100;
      if (flow7Inbox.rootDir === rootDir) {
        const f = flow7State();
        if (res.manifest) flow7AdoptManifest(f, res.manifest);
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
  btn.textContent = n ? ('素材收件箱（' + n + '）') : '素材收件箱';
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
    add({ targetType: 'final', targetKey: 'final', slot: 'video' }, '最终成片（' + flow7DirOf('final') + '）', sg);
    if (!sg.length) add({ targetType: 'final', targetKey: 'final', slot: 'video' }, '最终成片（' + flow7DirOf('final') + '）', sg);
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
  let html = '<option value="">请选择归属…</option>';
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

// 延迟回收 blob URL：先让 DOM 里的旧 <video> 节点卸载完毕，避免在媒体元素仍引用时 revoke 导致请求报错。
function flow7RevokeBlobLater(url) {
  if (!url || String(url).indexOf('blob:') !== 0) return;
  setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1000);
}
function flow7ResetInboxForRoot(rootDir) {
  flow7Inbox.items.forEach(function (it) { flow7RevokeBlobLater(it.previewUrl); });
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
        ? '<button type="button" class="f7-inbox-thumb is-img" data-act="f7-inbox-preview" data-inbox-id="' + esc(it.id) + '"' + (canDrag ? ' draggable="true" data-inbox-drag="' + esc(it.id) + '"' : '') + ' title="点击预览' + (canDrag ? '；也可拖到卡片上直接归档到该位置' : '') + '"><img src="' + esc(it.previewUrl) + '" alt=""></button>'
        : (it.kind === 'video' && it.previewUrl
          ? '<button type="button" class="f7-inbox-thumb is-video" data-act="f7-inbox-preview" data-inbox-id="' + esc(it.id) + '"' + (canDrag ? ' draggable="true" data-inbox-drag="' + esc(it.id) + '"' : '') + ' title="点击预览视频">' +
            '<video class="f7-first-frame-video" src="' + esc(it.previewUrl) + '" preload="metadata" muted playsinline disablepictureinpicture tabindex="-1" aria-hidden="true"></video>' +
            '<span class="f7-inbox-play-ic" aria-hidden="true">' + ic('play') + '</span></button>'
          : '<div class="f7-inbox-thumb is-icon">' + ic(it.kind === 'audio' ? 'audio' : (it.kind === 'other' ? 'warn' : 'image')) + '</div>');
      const confTag = !it.onDisk && it.status === 'staging'
        ? '<span class="f7-inbox-conf is-mid">正在存入素材收件箱文件夹…</span>'
        : (it.targetType ? '<span class="f7-inbox-conf ' + (it.confidence === 'high' ? 'is-high' : 'is-mid') + '">' + esc(it.reason || '已建议') + '</span>' : '<span class="f7-inbox-conf is-low">待选归属（暂存收件箱）</span>');
      let progressHtml = '';
      if (it.status === 'staging') {
        progressHtml = '<div class="f7-inbox-progress"><progress max="100" value="' + esc(it.progress || 0) + '" data-progress-for="' + esc(it.id) + '" aria-label="' + esc(it.name + ' 写入收件箱进度') + '"></progress><span data-progress-label="' + esc(it.id) + '">' + esc(it.progress || 0) + '%</span></div>';
      } else if (it.status === 'moving') {
        progressHtml = '<div class="f7-inbox-progress"><progress max="100" aria-label="' + esc(it.name + ' 归档中') + '"></progress><span>归档中…</span></div>';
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
        '<button type="button" class="f7-inbox-remove" data-act="f7-inbox-remove" data-inbox-id="' + esc(it.id) + '" data-fk="rm:' + esc(it.id) + '" aria-label="从素材收件箱删除 ' + esc(it.name) + '" title="' + (it.onDisk ? '删除收件箱里的这份副本（外部原文件不动）' : '移除尚未写入文件夹的暂存项') + '"' + (canRemove ? '' : ' disabled') + '>×</button>' +
      '</article>';
    }).join('');
  }

  const prevVideoThumbs = {};
  Array.prototype.forEach.call(flow7InboxLayer.querySelectorAll('.f7-inbox-thumb.is-video'), function (btn) {
    const vid = btn.querySelector('video');
    const id = btn.getAttribute('data-inbox-id');
    if (vid && id) prevVideoThumbs[id + '|' + vid.getAttribute('src')] = btn;
  });

  flow7InboxLayer.innerHTML = '<aside class="f7-inbox-drawer" role="dialog" aria-label="素材收件箱" aria-modal="false" tabindex="-1">' +
    '<div class="f7-inbox-head">' +
      '<div><h3>' + ic('folder') + ' 素材收件箱</h3><p>未匹配素材先存进 素材收件箱/ 文件夹 · 选好归属确认后移动进对应模块目录</p></div>' +
    '</div>' +
    '<div class="f7-inbox-actions-top">' +
      '<button type="button" class="btn btn-sm" data-act="f7-inbox-pick" data-fk="pick"' + (flow7Inbox.busy ? ' disabled' : '') + '>选择文件…</button>' +
      '<button type="button" class="btn btn-sm btn-ghost" data-act="f7-inbox-fill-empty" data-fk="fill"' + (flow7Inbox.busy || !unmatched.length ? ' disabled' : '') + ' title="把待选归属的素材按顺序预填到空缺镜头（仍需确认归档）">按顺序填空缺</button>' +
    '</div>' +
    '<div class="f7-inbox-tabs" role="group" aria-label="筛选收件箱素材">' +
      [['all', '全部 ' + pendingItems.length], ['matched', '已匹配 ' + withTarget.length], ['unmatched', '待选归属 ' + unmatched.length]].map(function (d) {
        return '<button type="button" class="f7-inbox-tab' + (flow7Inbox.filter === d[0] ? ' active' : '') + '" data-act="f7-inbox-filter" data-filter="' + d[0] + '" data-fk="tab:' + d[0] + '" aria-pressed="' + (flow7Inbox.filter === d[0] ? 'true' : 'false') + '">' + d[1] + '</button>';
      }).join('') +
    '</div>' +
    '<div class="f7-inbox-list">' + itemsHtml + '</div>' +
    '<div class="f7-inbox-foot">' +
      (flow7Inbox.notice ? '<div class="f7-inbox-notice" role="status" aria-live="polite">' + esc(flow7Inbox.notice) + '</div>' : '') +
      '<button type="button" class="btn btn-primary f7-inbox-archive" data-act="f7-inbox-archive" data-fk="archive"' + (flow7Inbox.busy || !readyCount ? ' disabled' : '') + '>' +
        (flow7Inbox.busy ? '正在归档…' : '确认归档' + (readyCount ? '（' + readyCount + '）' : '')) + '</button>' +
      '<span class="f7-inbox-foot-hint">' + (unmatched.length ? ('剩余 ' + unmatched.length + ' 个待选归属素材继续保留在 素材收件箱/ 文件夹') : '确认后从 素材收件箱/ 移动到对应模块目录；撤销会移回收件箱') + '</span>' +
    '</div>' +
  '</aside>';

  Array.prototype.forEach.call(flow7InboxLayer.querySelectorAll('.f7-inbox-thumb.is-video'), function (btn) {
    const vid = btn.querySelector('video');
    const id = btn.getAttribute('data-inbox-id');
    const reuse = vid && id ? prevVideoThumbs[id + '|' + vid.getAttribute('src')] : null;
    if (reuse && reuse !== btn) btn.replaceWith(reuse);
  });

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
    toast(stillStaging ? '素材正在写入「素材收件箱」文件夹，请稍候再确认归档' : '没有已选好归属的待归档素材（待选归属的素材会继续留在 素材收件箱/ 文件夹）', 'info');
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
        it.error = (r && r.error) || '归档移动失败';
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
    ? ('归档接口未加载：' + (TERMS.backendOutdated || '插件后端版本过旧或未完全加载，请完全退出并重新启动 DSH（仅刷新页面无效）') + ' 素材已保存在「素材收件箱」文件夹里不会丢，重启后会自动出现在这里。')
    : '本次归档成功 ' + okCount + ' 个（已从素材收件箱移动到对应模块目录）' + (failCount ? ('，失败 ' + failCount + ' 个（文件仍保留在素材收件箱文件夹中，可修改归属后重试）') : '');
  if (flow7State().rootDir === rootDir) renderAll();
  flow7RenderInbox();
  flow7RenderInboxBadge();
  if (okIds.length) flow7ShowUndoToast('已归档 ' + okIds.length + ' 个素材到对应模块目录（点「撤销」可移回素材收件箱）' + (failCount ? ('，' + failCount + ' 个未成功') : ''), okIds);
  if (apiMissingCount && !okIds.length) toast('归档接口未加载：' + TERMS.backendOutdated + ' 素材已保留在素材收件箱文件夹中', 'warn');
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
  workbenchConfirm({
    title: '按顺序填入空缺镜头归属？',
    message: '将按当前列表顺序为 ' + pairs.length + ' 个素材填入空缺镜头目标（第 1 个填到镜头 ' + pairs[0].targetKey + '）。\n只预填归属下拉框、不移动文件（文件仍在素材收件箱中），之后可再点「确认归档」移动。',
    confirmText: '填入下拉框'
  }).then(function (ok) {
    if (!ok || root.__vsDestroyed) return;
    const tmap = {};
    pairs.forEach(function (p) {
      p.it.targetType = p.targetType; p.it.targetKey = p.targetKey; p.it.slot = p.slot;
      p.it.confidence = 'manual'; p.it.reason = '按顺序填入空缺位'; p.it.manual = true; p.it.error = '';
      if (p.it.onDisk) tmap[p.it.name] = { targetType: p.targetType, targetKey: p.targetKey, slot: p.slot };
    });
    if (Object.keys(tmap).length) flow7InboxApi({ action: 'targets', targets: tmap }).catch(function () {});
    flow7RenderInbox();
  });
}
