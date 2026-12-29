function flow7Manifest(f) {
  if (!f.mediaBindings || !Array.isArray(f.mediaBindings.items)) f.mediaBindings = { version: 1, items: [], selected: {} };
  if (!f.mediaBindings.selected) f.mediaBindings.selected = {};
  return f.mediaBindings;
}
// Monotonic revision of the local media manifest. The disk poll fires every 4s and can
// be in flight while the user picks a version; that stale reply would silently overwrite
// the fresher manifest and flip 「选用这版」 back. Server replies to a binding write are
// always authoritative (the server is the source of truth for the manifest), so only the
// background poll is guarded by revision.
let flow7MediaRev = 0;
let flow7ManifestRevApplied = 0;
// A local mutation advanced the trusted revision: mark it so an in-flight poll's reply
// (captured before the mutation) is recognised as stale.
function flow7MediaBumpRev() {
  flow7MediaRev += 1;
  flow7ManifestRevApplied = flow7MediaRev;
  return flow7MediaRev;
}
// Adopt a disk-poll manifest only when no local mutation happened after the request was
// sent. rev is the revision captured at send time.
function flow7AdoptManifestFromPoll(f, manifest, sentRev) {
  if (!f || !manifest || !Array.isArray(manifest.items)) return false;
  if (sentRev < flow7ManifestRevApplied) return false;
  f.mediaBindings = manifest;
  flow7ManifestRevApplied = sentRev;
  return true;
}
// Adopt a manifest returned by a binding write (select / bind / move / upload / unbind).
// The server applied the mutation, so its reply wins unconditionally — an upload that
// intentionally binds+selects the new file must not be overridden by a client-side guess.
function flow7AdoptManifest(f, manifest) {
  if (!f || !manifest || !Array.isArray(manifest.items)) return false;
  f.mediaBindings = manifest;
  flow7MediaBumpRev();
  return true;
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
// 视频缩略预览：直接用 <video preload="metadata"> 解码展示视频自身第一帧，
// 底层垫一张参考图/图标兜底（解码中或编码不支持时不至于黑屏），中央常驻播放按钮。
function f7VideoFirstFrameHtml(url, fallbackImgUrl, altText) {
  const bg = fallbackImgUrl
    ? '<img class="f7-first-frame-fallback" src="' + esc(fallbackImgUrl) + '" alt="' + esc(altText || '') + '" loading="lazy" aria-hidden="true">'
    : '<span class="f7-video-ph" aria-hidden="true">' + ic('film') + '</span>';
  return bg +
    '<video class="f7-first-frame-video" src="' + esc(url) + '" preload="metadata" muted playsinline disablepictureinpicture tabindex="-1" aria-hidden="true"></video>';
}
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
  return im && im.bound && im.id ? '<button type="button" class="f7-link-btn f7-unbind-btn" data-act="f7-unbind-media" data-media-id="' + esc(im.id) + '" title="解除绑定（未被其他槽位引用时会移入「素材收件箱」，不删除文件；点击会先确认）">解绑</button>' : '';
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
// S-04: version badge reflects the filename's -vN suffix (plain 镜头1.mp4 is v1), never the array index.
function flow7ShotVersionNum(v) {
  const name = String((v && (v.name || v.rel)) || '');
  const m = name.match(/-v(\d+)(?:\.[a-z0-9]+)?$/i) || name.match(/-v(\d+)(?=[-_.])/i);
  return m ? Math.max(1, parseInt(m[1], 10) || 1) : 1;
}
function f7ShotVersionsHtml(f, label, st) {
  const curName = st.selected && !st.selected.proto ? st.selected.name : '';
  let chips = '';
  if (st.versions.length) {
    chips = '<div class="f7-ver-chips" role="group" aria-label="镜头 ' + esc(label) + ' 视频版本">' + st.versions.map(function (v, i) {
      const active = st.selected && ((v.id && v.id === st.selected.id) || (v.rel && v.rel === st.selected.rel));
      const vNum = flow7ShotVersionNum(v);
      return '<button type="button" class="f7-ver-chip' + (active ? ' active' : '') + '" data-act="f7-select-video" data-media-id="' + esc(v.id || '') + '" data-rel="' + esc(v.rel || '') + '" data-f7-label="' + esc(label) + '" title="' + esc('选用 ' + v.name + '（v' + vNum + '）') + '">v' + vNum + (active ? ' · 当前' : '') + '</button>';
    }).join('') + '</div>';
  }
  return '<div class="f7-shot-versions">' + chips +
    '<div class="f7-ver-meta"><span>' + (curName ? ('当前选用：' + esc(curName)) : (st.selected ? '当前为参考预览片段' : '还没有选用视频')) + '</span>' + (st.selected ? f7BoundUnbindBtn(st.selected) : '') + '</div>' +
    (f.shotMediaNotice && f.shotMediaNotice[label] ? '<div class="f7-new-ver-note">' + ic('info') + ' 有新导入版本待审，未自动替换当前选用。<button type="button" class="f7-link-btn" data-act="f7-dismiss-shot-notice" data-f7-label="' + esc(label) + '">知道了</button></div>' : '') +
    '</div>';
}
