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
  return '最终成片（' + flow7DirOf('final') + '）';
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
    xhr.onerror = function () { reject(new Error('复制文件到项目时网络连接中断，请检查磁盘连接')); };
    xhr.ontimeout = function () { reject(new Error('复制文件到项目超时，请检查文件大小或磁盘状态')); };
    xhr.send(file);
  });
}

function flow7MediaApiErrText(status, j) {
  const routeMissing = status === 405 || (status === 404 && (!j || j.code === 'ROUTE_NOT_FOUND' || j.error === 'not found'));
  if (routeMissing) return '接口未加载：' + (TERMS.backendOutdated || '插件后端版本过旧或未完全加载，请完全退出并重新启动 DSH（仅刷新页面无效）');
  if (j && j.error) {
    if (status === 404 && /^not found$/i.test(String(j.error))) return '未找到对应的素材文件或项目目录（可能已被移动或删除）';
    return friendlyErrorText(String(j.error));
  }
  return friendlyErrorText('HTTP ' + status);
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
        if (j.manifest) flow7AdoptManifest(f, j.manifest);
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
        if (j.manifest) flow7AdoptManifest(f, j.manifest);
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
  let movedBack = 0, deletedCopy = 0, bindingOnly = 0, failed = 0;
  const chain = ids.reduce(function (p, id) {
    return p.then(function () {
      return flow7MediaUpdate({ action: 'undoImport', itemId: id }, rootDir).then(function (res) {
        if (res && res.movedBackToInbox) movedBack++;
        else if (res && res.deletedCopy) deletedCopy++;
        else bindingOnly++;
      }, function () { failed++; });
    });
  }, Promise.resolve());
  return chain.then(function () {
    return flow7LoadDisk({ auto: true, silent: true });
  }).then(function () {
    renderAll();
    flow7RenderInbox();
    flow7RenderInboxBadge();
    const parts = [];
    if (movedBack) parts.push(movedBack + ' 个来自收件箱的文件已退回「素材收件箱」');
    if (deletedCopy) parts.push(deletedCopy + ' 个刚复制的新副本已移除（你的原始源文件未受影响）');
    if (bindingOnly) parts.push(bindingOnly + ' 个仅解除槽位关联（文件保留原处）');
    let msg = parts.length ? ('撤销完成：' + parts.join('；')) : '本次没有可撤销的新增素材';
    if (failed) msg += (parts.length ? '；' : '') + '有 ' + failed + ' 项撤销未完成，请重试';
    toast(msg, failed ? 'warn' : 'checkCircle');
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
        if (res.manifest) flow7AdoptManifest(f, res.manifest);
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
