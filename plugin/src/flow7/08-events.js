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
              toast('已预填归属到 ' + flow7TargetLabelText(zt) + '（文件暂留收件箱，点「确认归档」后才移动）', 'info');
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
                flow7SyncInboxFromServer(res.inboxFiles || [], res.manifest || ((flow7State() || {}).mediaBindings) || {});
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
    if (!val) { it.targetType = ''; it.targetKey = ''; it.slot = ''; it.confidence = 'low'; it.reason = '手动设为待选归属'; }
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
        flow7Inbox.items = flow7Inbox.items.filter(function (x) { return x.id !== id; });
        flow7RevokeBlobLater(it.previewUrl);
        flow7RenderInbox(); flow7RenderInboxBadge();
        return;
      }
      const rootDir = f.rootDir;
      workbenchConfirm({
        title: '删除收件箱暂存副本',
        message: '要从「素材收件箱」中删除暂存副本「' + it.name + '」吗？\n只删除收件箱里的这份副本，你电脑里原来的外部源文件不受影响。',
        confirmText: '删除副本', danger: true
      }).then(function (ok) {
        if (!ok || root.__vsDestroyed) return;
        flow7InboxApi({ action: 'remove', name: it.name }, rootDir).then(function (res) {
          flow7SyncInboxFromServer(res.inboxFiles || [], res.manifest || ((flow7State() || {}).mediaBindings) || {});
          flow7RenderInbox(); flow7RenderInboxBadge();
          renderAll();
          toast('已删除收件箱中的暂存副本「' + it.name + '」（外部原文件未动）', 'checkCircle');
        }).catch(function (err) { toast('删除副本失败：' + friendlyErrorText(err), 'warn'); });
      });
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
      workbenchConfirm({
        title: '要解绑这个素材吗？',
        message: '解绑后它会从当前卡片移除。如果文件没有被其他槽位引用，还会把文件移到「素材收件箱」文件夹（不会删除文件）；若其他槽位仍在使用则只解除绑定、保留在原目录。',
        confirmText: '解绑', danger: true
      }).then(function (ok) {
        if (!ok || root.__vsDestroyed || flow7State() !== f) return;
        const mb = f.mediaBindings && Array.isArray(f.mediaBindings.items) ? f.mediaBindings : null;
        const rec = mb ? mb.items.find(function (x) { return x.id === id; }) : null;
        const prevItems = mb ? mb.items.slice() : null;
        const prevSelected = mb && mb.selected ? Object.assign({}, mb.selected) : {};
        const rel = rec && rec.rel;
        if (mb) {
          mb.items = mb.items.filter(function (x) { return x.id !== id; });
          Object.keys(mb.selected || {}).forEach(function (k) { if (mb.selected[k] === id) delete mb.selected[k]; });
          flow7MediaBumpRev();
        }
        if (rel) {
          ['charImages', 'keyframeImages', 'shotVideos', 'soundFiles'].forEach(function (pool) {
            if (Array.isArray(f[pool])) f[pool] = f[pool].filter(function (x) { return x.rel !== rel; });
          });
        }
        renderAll();
        flow7MediaUpdate({ action: 'unbind', itemId: id }).then(function (res) {
          if (flow7Inbox.open) flow7RenderInbox();
          flow7RenderInboxBadge();
          renderAll();
          toast(res && res.movedToInbox ? '已解除绑定并移入「素材收件箱」（文件未删除）' : '已解除绑定（文件仍被其他槽位引用，保留在原位置）', 'checkCircle');
        }).catch(function (err) {
          if (mb && prevItems) { mb.items = prevItems; mb.selected = prevSelected; }
          flow7LoadDisk({ force: true, silent: true });
          toast('解除绑定失败（已还原界面状态）：' + friendlyErrorText(err), 'warn');
        });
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
        // If the shot-review dialog is open (A/B 「选用这版」 lives there), keep its
        // main player + A/B cells in sync with the newly selected version.
        if (typeof flow7Review !== 'undefined' && flow7Review.open && byId('dlg-review') && byId('dlg-review').open) flow7RenderReview();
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
    flow7Inbox.items.forEach(function (it) { flow7RevokeBlobLater(it.previewUrl); });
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
  if (!f) return;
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
    if (f.done.script || flow7StageBusy(f, 'script')) return;
    f.scriptText = el.value; f.ver.script++; flow7ScheduleSave('script'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'globalStyle') {
    if (f.done.storyboard || flow7StageBusy(f, 'storyboard')) return;
    f.globalStyle = el.value; f.ver.storyboard++; flow7ScheduleSave('storyboard'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'aspect') {
    if (f.done.storyboard || flow7StageBusy(f, 'storyboard')) return;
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
    if (f.done.char || flow7StageBusy(f, 'char')) return;
    const cp = f.charPrompts.find(function (c) { return String(c.key) === key; });
    if (cp) { cp.prompt = el.value; cp.edited = true; f.ver.char++; flow7ScheduleSave('char'); flow7ScheduleChromeRefresh(); }
    return;
  }
  if (fld === 'sbDur' || fld === 'sbCombined') {
    if (f.done.storyboard || flow7StageBusy(f, 'storyboard')) return;
    const row = f.storyboard.find(function (r) { return String(r.label) === key; });
    if (!row) return;
    if (fld === 'sbDur') row.dur = el.value;
    else row.combined = el.value;
    row.edited = true; f.ver.storyboard++; flow7ScheduleSave('storyboard'); flow7ScheduleChromeRefresh(); return;
  }
  if (fld === 'keyframePrompt') {
    if (f.done.keyframe || flow7StageBusy(f, 'keyframe')) return;
    const kf = f.keyframes.find(function (k) { return String(k.label) === key; });
    if (kf) { kf.prompt = el.value; kf.edited = true; f.ver.keyframe++; flow7ScheduleSave('keyframe'); flow7ScheduleChromeRefresh(); if (bridge && typeof bridge.onChange === 'function') bridge.onChange(); }
    return;
  }
  if (fld === 'lastKeyframePrompt') {
    if (f.done.keyframe || flow7StageBusy(f, 'keyframe')) return;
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
    if ((f.shotDone && f.shotDone[key]) || flow7StageBusy(f, 'shot')) return;
    const sp = f.shotPrompts.find(function (s) { return String(s.label) === key; });
    if (sp) { sp.prompt = el.value; sp.edited = true; flow7ScheduleSave('shot'); }
    return;
  }
  if (fld === 'soundBgm') {
    if (f.done.sound || flow7StageBusy(f, 'sound')) return;
    f.soundBgm = el.value; flow7ScheduleSave('sound'); return;
  }
  if (fld === 'soundCue') {
    if (f.done.sound || flow7StageBusy(f, 'sound')) return;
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
    const copyKey = btn.getAttribute('data-f7-copy');
    const copyVal = flow7CopyPayload(f, copyKey);
    flow7CopyText(copyVal, flow7CopyToastText(copyKey, copyVal));
    return;
  }
  if (act === 'f7-home-next') {
    e.preventDefault();
    const home = flow7HomeModel(f);
    const meta = FLOW7_META[home.nextStage];
    if (meta) { state.view = meta.view; state.focusAfterRender = null; renderAll({ resetScroll: true }); }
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
  if (act === 'f7-dismiss-error') { e.preventDefault(); f.error = ''; f.errorStage = ''; f.saveErrorStage = ''; f.saveErrorMode = ''; renderAll(); return; }
  if (act === 'f7-retry-save') { e.preventDefault(); flow7RetrySave(btn.getAttribute('data-f7-stage') || ''); return; }
  if (act === 'f7-play-video') {
    e.preventDefault();
    const url = btn.getAttribute('data-f7-url') || '';
    const title = btn.getAttribute('data-f7-title') || '分镜视频预览';
    if (url) openVideoUrl(mediaUrl(url), title, '分镜视频来自 <b>' + esc(flow7DirOf('shot')) + '</b> 文件夹（只读原片）· 已开启声音（非静音），用播放器控制栏暂停 / 调音量', '', '');
    return;
  }  // ---------------- P0: cancellable jobs, version history, continuous review ----------------
  if (act === 'f7-job-cancel') { e.preventDefault(); flow7JobCancelCurrent(f); return; }
  if (act === 'f7-job-goto') {
    e.preventDefault();
    // The task bar carries a STAGE key (script/char/…), not a view id. Look the stage up
    // directly in FLOW7_META; the old flow7MetaOf(view) lookup never matched, so the
    // button silently did nothing.
    const stage = btn.getAttribute('data-f7-stage') || '';
    const meta = FLOW7_META[stage];
    if (meta && meta.view) {
      state.view = meta.view;
      state.focusAfterRender = null;
      renderAll({ resetScroll: true });
    } else {
      toast('这个生成任务对应的模块已不可用', 'info');
    }
    return;
  }
  if (act === 'f7-diff-history') {
    e.preventDefault();
    const stg = btn.getAttribute('data-f7-stage') || '';
    const item = btn.getAttribute('data-f7-item') || '';
    if (stg && !item) flow7StageCompareCurrent(stg);
    else flow7DiffHistory(stg, item);
    return;
  }
  if (act === 'f7-open-history') { e.preventDefault(); flow7OpenHistoryPanel(btn.getAttribute('data-f7-stage') || '', btn.getAttribute('data-f7-item') || ''); return; }
  if (act === 'f7-restore-history') {
    e.preventDefault();
    const stg = btn.getAttribute('data-f7-stage') || '';
    const item = btn.getAttribute('data-f7-item') || '';
    const hid = btn.getAttribute('data-f7-hid') || '';
    if (stg && !item) flow7RestoreStageHistory(stg, hid);
    else flow7RestoreHistory(stg, item, hid);
    return;
  }
  if (act === 'f7-diff-one') {
    e.preventDefault();
    flow7OpenSingleHistoryDiff(btn.getAttribute('data-f7-stage') || '', btn.getAttribute('data-f7-item') || '', btn.getAttribute('data-f7-hid') || '');
    return;
  }
  if (act === 'f7-restore-one') { e.preventDefault(); flow7RestoreHistory(btn.getAttribute('data-f7-stage') || '', btn.getAttribute('data-f7-item') || '', btn.getAttribute('data-f7-hid') || ''); return; }
  if (act === 'f7-shot-filter') {
    e.preventDefault();
    const ff = flow7State();
    if (!ff) return;
    ff.shotFilter = btn.getAttribute('data-filter') || 'all';
    renderAll();
    return;
  }
  if (act === 'f7-review-open') { e.preventDefault(); flow7OpenReview(btn.getAttribute('data-f7-label') || ''); return; }
  if (act === 'f7-review-prev') { e.preventDefault(); flow7ReviewStep(flow7State(), -1); return; }
  if (act === 'f7-review-next') { e.preventDefault(); flow7ReviewStep(flow7State(), 1); return; }
  if (act === 'f7-review-ab') { e.preventDefault(); flow7Review.ab = !flow7Review.ab; flow7RenderReview(); return; }
  if (act === 'f7-review-autonext') { e.preventDefault(); flow7Review.autoNext = !flow7Review.autoNext; flow7RenderReview(); return; }
  if (act === 'f7-review-confirm') {
    e.preventDefault();
    const label = btn.getAttribute('data-f7-label') || '';
    flow7ConfirmShot(label, false, function () {
      const rf = flow7State();
      if (!rf || !flow7Review.open) return;
      if (flow7Review.autoNext) flow7ReviewAdvance(rf, label);
      else flow7RenderReview();
    });
    return;
  }
});

// ---------------- P0 helpers: job cancel confirmation + dialog keyboard ----------------
function flow7JobCancelCurrent(f) {
  const job = f && f.job ? f.job : null;
  if (!job) return;
  const title = job.title || '生成任务';
  const stage = String(job.stage || '');
  let hasContent = false;
  if (stage === 'script') hasContent = !!String(f.scriptText || '').trim();
  else if (stage === 'char') hasContent = (f.charPrompts || []).some(function (c) { return !!String(c.prompt || '').trim(); });
  else if (stage === 'storyboard') hasContent = (f.storyboard || []).some(function (r) { return !!String(r.combined || '').trim(); });
  else if (stage === 'keyframe') hasContent = (f.keyframes || []).some(function (k) { return !!String(k.prompt || '').trim(); });
  else if (stage === 'shot') hasContent = (f.shotPrompts || []).some(function (s) { return !!String(s.prompt || '').trim(); });
  else if (stage === 'sound') hasContent = !!String(f.soundBgm || '').trim() || (f.soundCues || []).length > 0;
  const isItem = job.kind === 'item';
  const cleanName = isItem ? title : ((FLOW7_META[stage] && FLOW7_META[stage].name) || title.replace(/草稿$/, ''));
  const doAbort = function () {
    if (f.job && f.job.id === job.id) flow7JobAbort(f);
  };
  if (!hasContent || isItem) { doAbort(); return; }
  workbenchConfirm({
    title: '要停止正在生成的「' + cleanName + '」吗？',
    message: '停止后不会写入新内容，当前已有的文本保持不变。',
    confirmText: '停止生成', cancelText: '继续生成', danger: true
  }).then(function (ok) { if (ok) doAbort(); });
}
function flow7MetaOf(view) {
  return FLOW7_ORDER.map(function (k) { return FLOW7_META[k]; }).find(function (m) { return m.view === view; }) || null;
}
function flow7RestoreStageHistory(stage, hid) {
  flow7RestoreHistory(stage, '', hid || '');
}

(function bindFlow7DialogKeys() {
  const dlgReview = byId('dlg-review');
  if (!dlgReview || dlgReview.__f7KeysBound) return;
  dlgReview.__f7KeysBound = true;
  dlgReview.addEventListener('keydown', function (e) {
    if (root.__vsDestroyed || e.defaultPrevented || !dlgReview.open) return;
    // Never steal keys from form controls (inputs, textareas, selects) — check BEFORE
    // arrow-key navigation so caret/selection in inputs keeps working.
    const t = e.target;
    const tag = t && t.tagName;
    if (/^(TEXTAREA|INPUT|SELECT)$/.test(tag || '') || (t && t.isContentEditable)) return;
    // Native <video controls> handles its own Space/Arrow keys (play/pause, seek).
    if (tag === 'VIDEO') return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); flow7ReviewStep(flow7State(), -1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); flow7ReviewStep(flow7State(), 1); return; }
    const v = byId('dlg-review-video');
    if (!v) return;
    if (e.key === ' ') {
      // Always preventDefault when a video is present: pressing Space must never
      // activate a focused button (e.g. 「分镜定稿」). Space toggles both ways.
      e.preventDefault();
      if (v.paused) { const pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); }
      else v.pause();
      return;
    }
    if (e.key === 'Enter' && v.paused && tag !== 'BUTTON' && tag !== 'A') {
      e.preventDefault();
      const pr = v.play(); if (pr && pr.catch) pr.catch(function () {});
    }
  });
})();
