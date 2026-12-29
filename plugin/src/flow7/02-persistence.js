function flow7PayloadFor(stage, f) {
  if (stage === 'script') return { scriptText: f.scriptText };
  if (stage === 'char') return { items: f.charPrompts };
  if (stage === 'storyboard') return { globalStyle: f.globalStyle, aspect: f.aspect, shots: f.storyboard };
  if (stage === 'keyframe') return { items: f.keyframes };
  if (stage === 'shot') return { items: f.shotPrompts };
  if (stage === 'sound') return { bgm: f.soundBgm, cues: f.soundCues };
  return null;
}
const flow7DirtyTextStages = {};
function flow7WriteToDisk(stage, quiet, keepalive, fOverride) {
  const f = fOverride || flow7State();
  const p = fOverride ? null : curP();
  const payload = flow7PayloadFor(stage, f);
  if (!f || !f.rootDir || (!fOverride && !p) || !payload) return Promise.resolve({ ok: false, error: '当前没有可保存的项目内容' });
  // Explicit write already carries the newest state: cancel any pending debounce timer
  // for this stage so it cannot race a second atomic rename to the same file 0.8s later.
  const projId = p ? p.id : (Object.keys(state.projects || {}).find(function (k) { return state.projects[k] && (state.projects[k].dir === f.rootDir || state.projects[k].flow7Root === f.rootDir); }) || '');
  if (projId) {
    const tKey = projId + ':' + stage;
    if (flow7SaveTimers[tKey]) { clearTimeout(flow7SaveTimers[tKey]); flow7SaveTimers[tKey] = null; }
    delete flow7DirtyTextStages[tKey];
  }
  const body = JSON.stringify({ rootDir: f.rootDir, fileKey: stage, payload: payload });
  const opts = { method: 'POST', headers: { 'content-type': 'application/json' }, body: body };
  if (keepalive && body.length < 60000) opts.keepalive = true;
  return fetch('/video-workbench/api/flow7/write', opts).then(function (r) {
    return r.text().then(function (text) {
      let j = null;
      try { j = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON error page */ }
      if (j && typeof j === 'object' && j.error) {
        const isRouteMissing = r.status === 405 || (r.status === 404 && (j.code === 'ROUTE_NOT_FOUND' || j.error === 'not found'));
        const msg = isRouteMissing ? (TERMS.backendOutdated || '插件后端版本过旧，请完全退出并重新启动 DSH（仅刷新页面无效）') : friendlyErrorText(String(j.error));
        return { ok: !!(r.ok && j.ok), error: msg, httpStatus: r.status, routeMissing: isRouteMissing };
      }
      if (r.ok && j && j.ok) return { ok: true, httpStatus: r.status };
      const fallbackErr = (r.status === 404 || r.status === 405) ? (TERMS.backendOutdated || '插件后端版本过旧，请完全退出并重新启动 DSH（仅刷新页面无效）') : friendlyErrorText('HTTP ' + r.status);
      return { ok: false, httpStatus: r.status, error: fallbackErr };
    });
  }).then(function (res) {
    if (res.ok) {
      Object.keys(flow7ByProject).forEach(function (k) {
        if (flow7ByProject[k] === f) delete flow7DirtyTextStages[k + ':' + stage];
      });
      if (f.saveErrorStage === stage) { f.saveErrorStage = ''; f.saveErrorMode = ''; if (f.error && f.errorStage === stage) { f.error = ''; f.errorStage = ''; } }
    }
    if (!res.ok && !quiet) toast('保存到项目文件夹失败：' + (res.error || '未知错误'), 'warn');
    return res;
  }).catch(function (err) {
    const msg = friendlyErrorText(String(err && err.message || err || '网络连接中断'));
    if (!quiet) toast('保存到项目文件夹失败：' + msg, 'warn');
    return { ok: false, error: msg };
  });
}
function flow7SaveFailText(stage, res) {
  const meta = FLOW7_META[stage];
  return '保存「' + ((meta && meta.name) || stage) + '」到项目文件夹失败：' + ((res && res.error) || '未知错误');
}
function flow7UnsavedErrorText(detail) {
  const clean = friendlyErrorText(String(detail || '未知错误')).replace(/[。；;]+$/, '');
  return '内容尚未保存到文件（原因：' + clean + '）。' + (TERMS.unsavedAdvice || '请勿关闭或刷新页面。');
}
function flow7SaveGenerated(stage, f) {
  return flow7WriteToDisk(stage, true).then(function (wr) {
    if (!wr.ok) { f.error = flow7UnsavedErrorText('生成内容后自动保存失败：' + (wr.error || '未知错误')); f.errorStage = stage; f.saveErrorStage = stage; f.saveErrorMode = 'write'; renderAll(); }
    return wr;
  });
}
function flow7ScheduleSave(stage) {
  const f = flow7State(); const p = curP(); if (!f || !p) return;
  const key = p.id + ':' + stage;
  flow7DirtyTextStages[key] = true;
  if (flow7SaveTimers[key]) clearTimeout(flow7SaveTimers[key]);
  flow7SaveTimers[key] = setTimeout(function () {
    flow7SaveTimers[key] = null;
    flow7WriteToDisk(stage, true, false, f).then(function (wr) {
      if (wr.ok) { delete flow7DirtyTextStages[key]; renderAll(); return; }
      const cur = flow7State();
      if (cur && cur === f && !root.__vsDestroyed) { f.error = flow7UnsavedErrorText('自动保存失败：' + (wr.error || '未知错误')); f.errorStage = stage; f.saveErrorStage = stage; f.saveErrorMode = 'write'; renderAll(); }
    });
  }, 800);
}
function flow7RetrySave(stage) {
  const f = flow7State();
  if (!f || f.busy || !stage) return;
  const mode = f.saveErrorMode || '';
  if (mode === 'confirm') { flow7Confirm(stage); return; }
  if (mode === 'confirm-all-shot') { flow7ConfirmShot('', true); return; }
  if (mode.indexOf('confirm-shot:') === 0) { flow7ConfirmShot(mode.slice(13), false); return; }
  flow7WriteToDisk(stage, true).then(function (wr) {
    if (wr.ok) { f.error = ''; f.errorStage = ''; f.saveErrorStage = ''; f.saveErrorMode = ''; renderAll(); toast('已保存到项目文件夹', 'check'); }
    else { f.error = flow7UnsavedErrorText(wr.error || '未知错误'); f.errorStage = stage; f.saveErrorStage = stage; renderAll(); toast('重试保存仍未成功，请勿关闭或刷新页面', 'warn'); }
  });
}
// Flush pending .md autosaves on page hide / unmount so .md stays the only source of truth
// for text bodies (global state.json no longer stores them).
function flow7FlushPendingTextSaves(keepalive) {
  Object.keys(flow7SaveTimers).forEach(function (key) {
    if (!flow7SaveTimers[key]) return;
    clearTimeout(flow7SaveTimers[key]);
    flow7SaveTimers[key] = null;
    const stage = key.slice(key.lastIndexOf(':') + 1);
    const pid = key.slice(0, key.lastIndexOf(':'));
    const f = flow7ByProject[pid];
    if (f && FLOW7_META[stage]) flow7WriteToDisk(stage, true, keepalive, f).catch(function () {});
  });
}
function flow7CallGenerate(stage, data, opts) {
  const o = opts || {};
  const signal = o.signal;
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
    body: JSON.stringify({ stage: stage, data: payloadData, jobId: o.jobId || '' }),
    signal: signal
  }).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (j) {
      return { ok: r.ok && j && j.ok, result: j && j.result, promptMeta: j && j.promptMeta, error: (j && j.error) || ('HTTP ' + r.status), code: (j && j.code) || '', status: r.status };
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
  // Revision captured when the request is sent. If a local mutation (version pick /
  // unbind / upload) lands while this poll is in flight, the reply is stale and must
  // not overwrite the fresher manifest.
  const sentRev = flow7MediaRev;
  return fetch('/video-workbench/api/flow7/disk?rootDir=' + encodeURIComponent(f.rootDir), { cache: 'no-store' })
    .then(function (res) { return res.json().catch(function () { return null; }); })
    .then(function (data) {
      f.loadingDisk = false; f.diskLoaded = true;
      if (!data || !data.ok) {
        if (force && !(opts && opts.silent)) toast('读取项目文件夹失败：' + friendlyErrorText((data && data.error) || '未知错误'), 'warn');
        return false;
      }
      if (!curP() || curP().id !== pid) return false;
      const prevSig = flow7MediaSignature(f);
      const prevIbSig = flow7InboxListSig();
      const t = data.text || {}; const m = data.media || {};
      flow7ApplyMediaArrays(f, m);
      if (data.mediaBindings && Array.isArray(data.mediaBindings.items)) flow7AdoptManifestFromPoll(f, data.mediaBindings, sentRev);
      if (data.folderId) f.folderId = data.folderId;
      if (Array.isArray(data.inboxFiles)) {
        f.inboxFiles = data.inboxFiles;
        flow7SyncInboxFromServer(data.inboxFiles, f.mediaBindings || {});
      }
      f.legacyFileName = (data.files && data.files.legacyFileName) || '';
      const files = data.files || {};
      const fill = !f.hydrated || force;
      if (!f.hydrated) {
        f.hydrated = true;
        // .md files are the source of truth for text bodies. One-time upgrade rule: when a
        // stage had explicit text in the OLD global state.json flow7ByProject (own.* flags from
        // boot, never filled by legacy md imports or p.shots) but its fixed .md is missing,
        // materialize it into its fixed .md so cleaning text out of state.json cannot lose it.
        // Legacy combined-md imports without explicit state.json text are never materialized.
        const dirty = function (stage) { return !!flow7DirtyTextStages[pid + ':' + stage]; };
        const own = f.__legacyOwn || {};
        const materialize = [];
        if (!dirty('script')) {
          if (files.scriptExists) f.scriptText = String(t.scriptText || '');
          else {
            if (!f.scriptText) f.scriptText = t.scriptText || p.scriptText || '';
            if (own.script && f.scriptText) materialize.push('script');
          }
        }
        if (files.storyboardExists) {
          f.globalStyle = t.globalStyle || '';
          if (t.aspect) f.aspect = t.aspect;
        } else {
          if (!f.globalStyle && t.globalStyle) f.globalStyle = t.globalStyle;
          if (files.charExists && t.globalStyle && !f.globalStyle) f.globalStyle = t.globalStyle;
          if (t.aspect && files.charExists) f.aspect = t.aspect;
        }
        if (!dirty('char')) {
          if (files.charExists) {
            f.charPrompts = (Array.isArray(t.charItems) ? t.charItems : []).map(function (it) { return { key: it.key, name: it.name, prompt: it.prompt, edited: false }; });
          } else if (own.char && f.charPrompts.length) materialize.push('char');
        }
        if (!dirty('storyboard')) {
          if (files.storyboardExists) f.storyboard = Array.isArray(t.storyboardShots) ? t.storyboardShots : [];
          else {
            if (!f.storyboard.length) {
              if (Array.isArray(t.storyboardShots) && t.storyboardShots.length) f.storyboard = t.storyboardShots;
              else if (p.shots && p.shots.length) f.storyboard = p.shots.map(flow7ShotRowFromPrototype);
            }
            if (own.storyboard && f.storyboard.length) materialize.push('storyboard');
          }
        }
        if (!dirty('keyframe')) {
          if (files.keyframeExists) f.keyframes = Array.isArray(t.keyframes) ? t.keyframes : [];
          else if (own.keyframe && f.keyframes.length) materialize.push('keyframe');
        }
        if (!dirty('shot')) {
          if (files.shotExists) f.shotPrompts = Array.isArray(t.shotPrompts) ? t.shotPrompts : [];
          else if (own.shot && f.shotPrompts.length) materialize.push('shot');
        }
        if (!dirty('sound')) {
          if (files.soundExists) { f.soundBgm = t.soundBgm || ''; f.soundCues = Array.isArray(t.soundCues) ? t.soundCues : []; }
          else if (own.sound && (f.soundBgm || f.soundCues.length)) materialize.push('sound');
        }
        const syncWrites = materialize.map(function (stage) { return flow7WriteToDisk(stage, true, false, f).catch(function () {}); });
        Promise.all(syncWrites).then(function () {
          if ((f.__hadLegacyText || materialize.length) && bridge && typeof bridge.onChange === 'function' && !root.__vsDestroyed) {
            f.__hadLegacyText = false;
            bridge.onChange();
          }
        });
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
      if (force && !(opts && opts.silent)) toast('已重新扫描项目文件夹：图片 / 视频 / 音频素材已更新', 'refresh');
      renderAll();
      flow7RenderInboxBadge();
      return true;
    })
    .catch(function () { f.loadingDisk = false; if (force) toast('读取项目文件夹失败：网络异常', 'warn'); return false; });
}
function flow7EnsureLoaded() {
  const f = flow7State();
  if (!f) return;
  flow7EnsureHistoryLoaded(f);
  if (f.hydrated || f.loadingDisk) return;
  flow7LoadDisk({ force: false });
}
(function bindFlow7TextFlush() {
  root.__vsCleanups = root.__vsCleanups || [];
  const onPageHide = function () { flow7FlushPendingTextSaves(true); };
  const onVisChange = function () { if (document.visibilityState === 'hidden') flow7FlushPendingTextSaves(true); };
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisChange);
  root.__vsCleanups.push(function () {
    window.removeEventListener('pagehide', onPageHide);
    document.removeEventListener('visibilitychange', onVisChange);
    flow7FlushPendingTextSaves(false);
  });
})();

// ---------------- Clipboard fast copy button ----------------
function flow7CopyText(text, toastText) {
  const s = String(text == null ? '' : text);
  if (!s.trim()) { toast('没有可复制的内容', 'info'); return; }
  const msg = typeof toastText === 'function' ? toastText() : (toastText || '已复制到剪贴板');
  const done = function () { toast(msg, 'check'); };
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
function flow7JianyingFor(f, label) {
  const shots = (f && f.shotPrompts) || [];
  const idx = shots.findIndex(function (s) { return String(s.label) === String(label); });
  const next = idx >= 0 ? shots[idx + 1] : null;
  if (!next) return { hasNext: false, nextLabel: '', text: '', isHardCut: true, effectName: '' };
  const row = ((f && f.storyboard) || []).find(function (r) { return String(r.label) === String(label); }) || {};
  let text = String(row.jianyingTransition || '').replace(/\s+/g, ' ').trim()
    .replace(/^镜头\s*\S+\s*→\s*镜头?\s*\S+\s*[：:]\s*/, '');
  const quoted = text ? text.match(/「([^」]{1,12})」/) : null;
  const isHardCut = /^硬切/.test(text) || (/无需转场特效|不加转场特效/.test(text) && !quoted);
  if (text && !isHardCut && quoted && quoted[1] !== '转场') {
    return { hasNext: true, nextLabel: String(next.label), text: text, isHardCut: false, effectName: quoted[1].trim() };
  }
  if (isHardCut) {
    return { hasNext: true, nextLabel: String(next.label), text: '硬切（剪映直接拼接，不加转场特效）', isHardCut: true, effectName: '' };
  }
  if (!text) {
    const m = String(row.combined || '').match(/转场[：:]\s*([^\n]+)/);
    const tr = m ? m[1].trim() : '';
    if (!tr || /硬切|直接切|无转场/.test(tr)) return { hasNext: true, nextLabel: String(next.label), text: '硬切（剪映直接拼接，不加转场特效）', isHardCut: true, effectName: '' };
  }
  // Fallback or non-quoted editing technique (e.g. 视线匹配 / J-cut): NOT a fixed Jianying
  // effect name, so never tell users to search the whole sentence in Jianying's panel.
  const src = text || '剪辑衔接';
  const cleanSrc = src.replace(/【[^】]*】/g, '').replace(/^参考脚本转场[：:]\s*/, '').replace(/^脚本建议的衔接方式[：:]\s*/, '');
  const shortName = cleanSrc.split(/[，,。；（(]/)[0].trim().slice(0, 12) || '剪辑手法';
  text = '脚本建议的衔接方式：' + shortName + '（这是剪辑手法，不是剪映固定特效名；如需加转场特效，可在剪映「转场」面板搜索叠化、闪白等）';
  return { hasNext: true, nextLabel: String(next.label), text: text, isHardCut: false, isHandoffOnly: true, effectName: '' };
}
function flow7StoryboardAllText(f) {
  return (f.storyboard || []).map(function (r) {
    return '镜头' + r.label + '（建议 ' + (r.dur || '5') + ' 秒）\n' + String(r.combined || '').trim();
  }).join('\n\n');
}
function flow7IsBgmNoneText(text) {
  const t = String(text || '').trim();
  return /^【?无需配乐/.test(t) || /^【?无背景音乐[（(]?纯音乐：0/.test(t);
}
function flow7IsSfxNoneText(text) {
  return /^\s*【?无需额外音效/.test(String(text || ''));
}
function flow7SoundAllText(f) {
  const lines = [];
  if (String(f.soundBgm || '').trim() && !flow7IsBgmNoneText(f.soundBgm)) {
    lines.push('【整体背景音乐建议】', String(f.soundBgm || '').trim(), '');
  }
  (f.soundCues || []).forEach(function (c) {
    if (!String(c.sfx || '').trim() || flow7IsSfxNoneText(c.sfx)) return;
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
  if (k.indexOf('jianying:') === 0) {
    const info = flow7JianyingFor(f, k.slice(9));
    return info.hasNext ? (info.effectName || '') : '';
  }
  if (k === 'sound-all') return flow7SoundAllText(f);
  if (k === 'sound-bgm') return flow7IsBgmNoneText(f.soundBgm) ? '' : (f.soundBgm || '');
  if (k.indexOf('sound:') === 0) {
    const c = (f.soundCues || []).find(function (x) { return String(x.label) === k.slice(6); });
    return c && !flow7IsSfxNoneText(c.sfx) ? (c.sfx || '') : '';
  }
  return '';
}

// Per-content copy feedback (A-10 / S-13): name WHAT was copied and where it belongs.
function flow7CopyToastText(key, text) {
  const k = String(key || '');
  const s = String(text || '');
  const roleHint = s.indexOf('【角色') >= 0 ? '（粘贴后请将【角色代号】对应到平台的参考图位置）' : '';
  if (k.indexOf('jianying:') === 0) {
    return s ? ('已复制转场特效名「' + s + '」，可在剪映「转场」面板粘贴搜索') : '已复制';
  }
  if (k === 'script') return '已复制剧本正文';
  if (k === 'global') return '已复制全局风格与画幅比例';
  if (k === 'storyboard-all') return '已复制整份分镜脚本';
  if (k.indexOf('storyboard:') === 0) return '已复制镜头 ' + k.slice(11) + ' 画面提示词';
  if (k === 'keyframes-all') return '已复制全部关键帧提示词' + roleHint;
  if (k.indexOf('keyframe:') === 0) return '已复制镜头 ' + k.slice(9) + ' 首帧提示词' + roleHint;
  if (k.indexOf('keyframe-last:') === 0) return '已复制镜头 ' + k.slice(14) + ' 尾帧提示词' + roleHint;
  if (k.indexOf('char:') === 0) return '已复制角色生图提示词';
  if (k === 'shots-all') return '已复制全部分镜提示词' + roleHint;
  if (k.indexOf('shot:') === 0) return '已复制镜头 ' + k.slice(5) + ' 分镜提示词' + roleHint;
  if (k === 'sound-all') return '已复制全部声音建议（BGM 与逐镜音效）';
  if (k === 'sound-bgm') return '已复制整体背景音乐（BGM）建议';
  if (k.indexOf('sound:') === 0) return '已复制镜头 ' + k.slice(6) + ' 音效提示词';
  return '已复制到剪贴板';
}

// ---------------- Media helpers (slot bindings + current version + disk fallback) ----------------
