
function VideoWorkbenchIcon(props) {
  const size = props && typeof props.size === 'number' ? props.size : 18;
  return React.createElement('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true
  },
    React.createElement('rect', { x: 2, y: 2, width: 20, height: 20, rx: 3 }),
    React.createElement('path', { d: 'M7 2v20M17 2v20M2 12h20M2 7h5M17 7h5M2 17h5M17 17h5' })
  );
}

function WorkbenchPage() {
  const hostRef = React.useRef(null);
  React.useEffect(function () {
    const hostEl = hostRef.current;
    if (!hostEl) return undefined;
    let disposed = false;
    let saveTimer = null;
    let runtime = null;
    const shadow = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
    // Chromium ignores @font-face declared inside a Shadow DOM style, so the
    // self-hosted WenKai faces must live on the document, not in the shadow tree.
    let fontStyle = document.querySelector('style[data-dsh-video-workbench-fonts]');
    if (!fontStyle) {
      fontStyle = document.createElement('style');
      fontStyle.setAttribute('data-dsh-video-workbench-fonts', '');
      fontStyle.textContent = __VS_FONT_CSS__;
      document.head.appendChild(fontStyle);
    }
    shadow.innerHTML = '<style>' + __VS_CSS__ + '</style><div class="vs-root" data-skin="paper" data-theme="light">' + __VS_SHELL__ + '</div>';
    const root = shadow.querySelector('.vs-root');
    let stateWriteBlocked = false;
    let syncedState = null;
    let saveChain = Promise.resolve();
    const cloneState = function (value) { return JSON.parse(JSON.stringify(value || {})); };
    // A response may acknowledge an older request while newer edits are already queued.
    // Advance only fields contained in that request; later diffs still see their true base.
    const mergeStatePatch = function (base, patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return cloneState(patch);
      const out = base && typeof base === 'object' && !Array.isArray(base) ? cloneState(base) : {};
      Object.keys(patch).forEach(function (key) {
        if (key === '_baseState') return;
        const value = patch[key];
        if (value && typeof value === 'object' && !Array.isArray(value)) out[key] = mergeStatePatch(out[key], value);
        else out[key] = cloneState(value);
      });
      return out;
    };
    const saveNow = function () {
      if (!runtime || disposed || stateWriteBlocked) return;
      saveChain = saveChain.catch(function () {}).then(function () {
        if (!runtime || disposed || stateWriteBlocked) return;
        const snapshot = runtime.exportSnapshot();
        snapshot._baseState = cloneState(syncedState);
        return fetch('/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(snapshot) })
          .then(function (r) {
            return r.json().catch(function () { return null; }).then(function (j) {
              if (!r.ok || !j || !j.ok) throw new Error((j && j.error) ? String(j.error) : ('HTTP ' + r.status));
              if (j.state && typeof j.state === 'object') {
                syncedState = mergeStatePatch(syncedState, snapshot);
                if (j.state.skinUpdatedAt != null) syncedState.skinUpdatedAt = j.state.skinUpdatedAt;
                if (j.state.skin) syncedState.skin = j.state.skin;
                if (runtime && j.state.skin && runtime.getState().skin !== j.state.skin && Number(j.state.skinUpdatedAt || 0) > Number(runtime.getState().skinUpdatedAt || 0) && typeof runtime.setSkin === 'function') runtime.setSkin(j.state.skin, j.state.skinUpdatedAt);
              }
            });
          })
          .catch(function (err) { if (!disposed && runtime && typeof bridge.onSaveError === 'function') bridge.onSaveError((err && err.message) || 'network'); });
      });
    };
    const bridge = {
      onChange: function () {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(function () { saveTimer = null; saveNow(); }, 500);
      }
    };
    const onSkinEvent = function (ev) {
      if (!disposed && runtime && ev && ev.detail && ev.detail.skin) {
        // Skin switches must persist immediately through the serialized save chain; relying on later edits
        // to piggyback a save leaves state.json on the previous skin after a reload.
        if (runtime.setSkin(ev.detail.skin, ev.detail.skinUpdatedAt)) saveNow();
      }
    };
    window.addEventListener('dsh-video-workbench:skin', onSkinEvent);
    fetch('/video-workbench/api/state', { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then(function (res) {
        return res.text().then(function (text) {
          let body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) {}
          return { status: res.status, body: body };
        });
      })
      .catch(function (err) { return { status: 0, body: null, error: (err && err.message) || '网络连接失败' }; })
      .then(function (info) {
        if (disposed) return;
        const payload = info.body;
        const saved = payload && payload.ok && payload.state && typeof payload.state === 'object' ? payload.state : {};
        if (!payload || !payload.ok) stateWriteBlocked = true;
        syncedState = cloneState(saved);
        runtime = bootWorkbench(root, bridge, saved);
        root.setAttribute('data-skin', runtime.getState().skin || 'paper');
        root.setAttribute('data-state-write-blocked', stateWriteBlocked ? '1' : '0');
        if (payload && payload.recovered || stateWriteBlocked) {
          const notice = document.createElement('div');
          notice.className = stateWriteBlocked ? 'f7-errorbar' : 'f7-new-ver-note';
          notice.setAttribute('role', stateWriteBlocked ? 'alert' : 'status');
          const detail = payload && payload.error ? payload.error : (info.error || ('HTTP ' + info.status));
          notice.textContent = stateWriteBlocked
            ? ('状态读取失败：' + detail + '。已暂停自动保存，原文件不会被覆盖。')
            : '检测到原状态文件损坏，已从最近的备份恢复。';
          if (stateWriteBlocked) {
            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.className = 'btn btn-sm';
            retryBtn.textContent = '重新加载';
            retryBtn.addEventListener('click', function () { window.location.reload(); });
            notice.appendChild(document.createTextNode(' '));
            notice.appendChild(retryBtn);
          }
          if (stateWriteBlocked && payload && payload.code === 'STATE_CORRUPT') {
            const resetBtn = document.createElement('button');
            resetBtn.type = 'button';
            resetBtn.className = 'btn btn-sm';
            resetBtn.setAttribute('data-state-reset', '1');
            resetBtn.textContent = '重置损坏状态';
            resetBtn.addEventListener('click', function () {
              if (!window.confirm('将把损坏原件另存为 .corrupt 副本并清除当前状态与备份，确定继续？')) return;
              resetBtn.disabled = true;
              fetch('/video-workbench/api/reset', { method: 'POST' })
                .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                .then(function () { window.location.reload(); })
                .catch(function (err) { resetBtn.disabled = false; window.alert('状态重置失败：' + (err && err.message || err)); });
            });
            notice.appendChild(document.createTextNode(' '));
            notice.appendChild(resetBtn);
          }
          root.insertBefore(notice, root.firstChild);
        }
      });
    return function () {
      disposed = true;
      window.removeEventListener('dsh-video-workbench:skin', onSkinEvent);
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      if (runtime) {
        if (!stateWriteBlocked) {
          try {
            const snapshot = runtime.exportSnapshot();
            snapshot._baseState = cloneState(syncedState);
            const body = JSON.stringify(snapshot);
            // Chromium caps keepalive bodies at 64 KiB — only use keepalive when it fits.
            const opts = { method: 'POST', headers: { 'content-type': 'application/json' }, body: body };
            if (body.length < 60000) opts.keepalive = true;
            fetch('/video-workbench/api/state', opts).catch(function () {});
          } catch (e) {}
        }
        try { runtime.destroy(); } catch (e) {}
        runtime = null;
      }
      try { shadow.innerHTML = ''; } catch (e) {}
    };
  }, []);
  return React.createElement('div', {
    ref: hostRef,
    'data-dsh-video-workbench': '',
    style: { flex: '1 1 auto', minHeight: 0, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }
  });
}

// DSH plugin detail → Settings tab → bundle config slot.
const __VS_BUNDLE_SKINS__ = [
  { id: 'paper', name: '晨光纸白', en: 'Luminous Light', tone: '浅色 · 暖白纸感', desc: '暖白纸感底、纯白圆角卡片与橙红点缀。' },
  { id: 'handmade', name: '手作手帐', en: 'Handmade Journal', tone: '暖纸 · 手帐拼贴', desc: '旧纸肌理、楷体墨字与砖红批注。' },
  { id: 'studio', name: '暗场剪辑台', en: 'Dark Studio', tone: '深色 · 专业剪辑台', desc: '石墨黑底、琥珀橙播放头与等宽时间码。' }
];

function BundleSkinSettings() {
  const rootRef = React.useRef(null);
  React.useEffect(function () {
    const el = rootRef.current;
    if (!el) return undefined;
    let disposed = false;
    let skin = 'paper';
    let busy = false;
    let msg = '';
    let msgKind = '';
    let focusAfterPaint = null;
    let modelLoading = true;
    let modelSaving = false;
    let modelData = null;
    let modelMsg = '';
    let modelMsgKind = '';
    let focusModelControl = null;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-vs-bskin', '');
    styleEl.textContent = __VS_BUNDLE_CSS__;
    document.head.appendChild(styleEl);
    const metaOf = function (id) { return __VS_BUNDLE_SKINS__.filter(function (s) { return s.id === id; })[0]; };
    const escHtml = function (v) {
      return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
      });
    };
    const encodeModelVal = function (provider, model) { return JSON.stringify([provider, model]); };
    const decodeModelVal = function (v) {
      try {
        const arr = JSON.parse(v);
        if (Array.isArray(arr) && arr.length === 2 && typeof arr[0] === 'string' && typeof arr[1] === 'string') return arr;
      } catch (e) {}
      return null;
    };
    const findCatalogModel = function (groups, provider, model) {
      for (const g of (groups || [])) {
        if (g.id !== provider) continue;
        const hit = (g.models || []).filter(function (m) { return m.id === model; })[0];
        if (hit) return hit;
      }
      return null;
    };
    const modelOptionText = function (m) {
      if (!m) return '';
      return m.name && m.name !== m.id ? (m.name + '（' + m.id + '）') : m.id;
    };
    const selectionText = function (sel, groups) {
      if (!sel || !sel.provider || !sel.model) return '未配置';
      const m = findCatalogModel(groups, sel.provider, sel.model);
      const base = sel.provider + '/' + sel.model;
      return m && m.name && m.name !== m.id ? (base + ' · ' + m.name) : base;
    };
    function applyModelPayload(j) {
      modelData = {
        selected: j.selected || null,
        defaultSelection: j.defaultSelection || null,
        effectiveSelection: j.effectiveSelection || null,
        groups: Array.isArray(j.groups) ? j.groups : [],
        failures: Array.isArray(j.failures) ? j.failures : [],
        catalogError: j.catalogError || ''
      };
    }
    function renderModelHtml() {
      const groups = modelData ? modelData.groups : [];
      const sel = modelData ? modelData.selected : null;
      const def = modelData ? modelData.defaultSelection : null;
      const totalModels = groups.reduce(function (n, g) { return n + (g.models ? g.models.length : 0); }, 0);
      let inner = '';
      if (modelLoading) {
        inner = '<div class="vs-bmodel-loading" role="status">正在读取 DSH 可选模型列表…</div>';
      } else {
        const curVal = sel ? encodeModelVal(sel.provider, sel.model) : '';
        const defText = def ? selectionText(def, groups) : '未配置';
        let opts = '<option value="">' + escHtml('跟随 DSH 默认模型（' + defText + '）') + '</option>';
        let foundCur = !sel;
        groups.forEach(function (g) {
          opts += '<optgroup label="' + escHtml(g.name + (g.name !== g.id ? ' · ' + g.id : '')) + '">';
          (g.models || []).forEach(function (m) {
            const v = encodeModelVal(g.id, m.id);
            if (v === curVal) foundCur = true;
            opts += '<option value="' + escHtml(v) + '">' + escHtml(modelOptionText(m)) + '</option>';
          });
          opts += '</optgroup>';
        });
        if (!foundCur && sel) {
          opts += '<option value="' + escHtml(curVal) + '">' + escHtml('已保存但当前不在可选列表：' + sel.provider + '/' + sel.model) + '</option>';
        }
        const curModel = sel ? findCatalogModel(groups, sel.provider, sel.model) : null;
        let effortField = '';
        if (curModel && curModel.reasoning && curModel.reasoning.efforts && curModel.reasoning.efforts.length) {
          const curEffort = (sel && sel.reasoningEffort) || '';
          let eOpts = '<option value="">' + escHtml('模型默认推理强度' + (curModel.reasoning.defaultEffort ? '（' + curModel.reasoning.defaultEffort + '）' : '（跟随模型自身默认）')) + '</option>';
          curModel.reasoning.efforts.forEach(function (ef) {
            eOpts += '<option value="' + escHtml(ef.id) + '">' + escHtml(ef.name + (String(ef.name).toLowerCase() !== String(ef.id).toLowerCase() ? '（' + ef.id + '）' : '')) + '</option>';
          });
          effortField = '<div class="vs-bmodel-field"><label class="vs-bmodel-label" for="vs-bmodel-effort">推理强度（可选）</label>' +
            '<select id="vs-bmodel-effort" class="vs-bmodel-select" data-vs-effort-select' + (modelSaving ? ' disabled' : '') + '>' + eOpts + '</select></div>';
        }
        const eff = modelData.effectiveSelection;
        inner = '<div class="vs-bmodel-card">' +
          '<div class="vs-bmodel-row"><div class="vs-bmodel-field"><label class="vs-bmodel-label" for="vs-bmodel-select">生成模型（可选模型与 DSH 同步）</label>' +
          '<select id="vs-bmodel-select" class="vs-bmodel-select" data-vs-model-select aria-label="生成模型"' + (modelSaving ? ' disabled' : '') + '>' + opts + '</select></div>' +
          effortField +
          '<button type="button" class="vs-bmodel-btn" data-vs-model-refresh' + (modelSaving ? ' disabled' : '') + '>刷新模型列表</button></div>' +
          (eff ? '<div class="vs-bmodel-effective">当前生效模型：<code>' + escHtml(eff.provider + '/' + eff.model) + '</code>' + (eff.reasoningEffort ? ' · 推理强度 ' + escHtml(eff.reasoningEffort) : ' · 推理强度：模型默认（不强制 low）') + '</div>' : '') +
          '<div class="vs-bmodel-meta">共 ' + totalModels + ' 个可选模型，来自 DSH ' + groups.length + ' 个提供方分组。用于剧本、角色提示词、脚本、关键帧、分镜提示词与声音建议的生成 / 重新生成；点选立即生效并自动保存。</div>' +
          (modelData.catalogError ? '<div class="vs-bmodel-warn">模型目录读取异常：' + escHtml(modelData.catalogError) + '</div>' : '') +
          (modelData.failures.length ? '<div class="vs-bmodel-warn">部分提供方读取失败：' + escHtml(modelData.failures.slice(0, 3).map(function (f) { return (f.name || f.id) + '（' + f.message + '）'; }).join('；')) + '</div>' : '') +
          '<div class="vs-bmodel-foot"><span>保存在插件状态文件 video-workbench/state.json 的 modelSelection，不影响 DSH 全局默认模型。</span>' +
          '<span class="vs-bmodel-msg" data-kind="' + escHtml(modelMsgKind) + '" role="status" aria-live="polite">' + escHtml(modelMsg) + '</span></div>' +
          '</div>';
      }
      const badgeText = !modelLoading && modelData && modelData.selected ? '插件指定模型' : '跟随 DSH 默认';
      const badgeCls = !modelLoading && modelData && modelData.selected ? ' is-custom' : '';
      return '<div class="vs-bmodel" aria-busy="' + ((modelLoading || modelSaving) ? 'true' : 'false') + '">' +
        '<div class="vs-bmodel-head"><div><div class="vs-bmodel-kicker">模型</div><h3 class="vs-bmodel-title">提示词生成模型</h3>' +
        '<p class="vs-bmodel-lede">默认跟随 DSH 的当前默认模型；也可以在这里指定一个 DSH 可选模型，仅用于造梦工厂的文本与提示词生成，不影响全局默认模型。</p></div>' +
        '<span class="vs-bmodel-badge' + badgeCls + '">' + escHtml(badgeText) + '</span></div>' + inner + '</div>';
    }
    function paint() {
      if (disposed) return;
      const cur = metaOf(skin) || __VS_BUNDLE_SKINS__[0];
      let cards = '';
      __VS_BUNDLE_SKINS__.forEach(function (s) {
        const on = s.id === cur.id;
        cards += '<button type="button" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" tabindex="' + (on ? '0' : '-1') + '" class="vs-bskin-card' + (on ? ' is-active' : '') + '" data-vs-skin="' + s.id + '">' +
          '<span class="vs-bskin-pv vs-bskin-pv-' + s.id + '" aria-hidden="true"><span class="pv-top"><i></i><i></i><i></i></span><span class="pv-hero"><i class="pv-thumb"></i><span class="pv-lines"><i></i><i></i><i></i></span></span><span class="pv-cards"><i></i><i></i><i></i></span></span>' +
          '<span class="vs-bskin-meta"><span class="vs-bskin-name">' + s.name + ' <em>' + s.en + '</em></span><span class="vs-bskin-tone">' + s.tone + '</span><span class="vs-bskin-desc">' + s.desc + '</span></span>' +
          '<span class="vs-bskin-state">' + (on ? '✓ 使用中' : '选择这款皮肤') + '</span></button>';
      });
      el.innerHTML = '<div class="vs-bskin-settings">' + renderModelHtml() +
        '<div class="vs-bskin" aria-busy="' + (busy ? 'true' : 'false') + '"><div class="vs-bskin-head"><div><div class="vs-bskin-kicker">外观</div><h3 class="vs-bskin-title">皮肤</h3><p class="vs-bskin-lede">给「造梦工厂」选一套界面气质。三款皮肤共用同一份数据与全部功能，点选立即生效并自动保存。</p></div><span class="vs-bskin-current">当前 · ' + cur.name + '</span></div>' +
        '<div class="vs-bskin-grid" role="radiogroup" aria-label="皮肤">' + cards + '</div>' +
        '<div class="vs-bskin-foot"><span>皮肤偏好保存在 DSH 配置目录的 video-workbench/state.json，不写入原项目文件。</span><span class="vs-bskin-msg" data-kind="' + msgKind + '" role="status" aria-live="polite">' + msg + '</span></div></div></div>';
      if (modelData) {
        const mSel = el.querySelector('[data-vs-model-select]');
        if (mSel) mSel.value = modelData.selected ? encodeModelVal(modelData.selected.provider, modelData.selected.model) : '';
        const eSel = el.querySelector('[data-vs-effort-select]');
        if (eSel) eSel.value = (modelData.selected && modelData.selected.reasoningEffort) || '';
      }
      if (focusAfterPaint) {
        const fb = el.querySelector('[data-vs-skin="' + focusAfterPaint + '"]');
        if (fb) fb.focus();
        focusAfterPaint = null;
      }
      if (focusModelControl) {
        const selMap = { select: '[data-vs-model-select]', effort: '[data-vs-effort-select]', refresh: '[data-vs-model-refresh]' };
        const target = el.querySelector(selMap[focusModelControl] || '[data-vs-model-select]');
        focusModelControl = null;
        if (target && !target.disabled) target.focus();
      }
    }
    function loadModels(manual) {
      if (modelSaving) return;
      modelLoading = true;
      if (!manual) { modelMsg = ''; modelMsgKind = ''; }
      paint();
      fetch('/video-workbench/api/model-settings', { cache: 'no-store', headers: { accept: 'application/json' } })
        .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (!r.ok || !j || !j.ok) throw new Error((j && j.error) || ('HTTP ' + r.status)); return j; }); })
        .then(function (j) {
          if (disposed) return;
          applyModelPayload(j);
          modelLoading = false;
          if (manual) {
            const total = modelData.groups.reduce(function (n, g) { return n + (g.models ? g.models.length : 0); }, 0);
            modelMsg = '模型列表已刷新（共 ' + total + ' 个可选模型）'; modelMsgKind = 'ok'; focusModelControl = 'refresh';
          }
          paint();
        })
        .catch(function (err) {
          if (disposed) return;
          modelLoading = false;
          if (!modelData) modelData = { selected: null, defaultSelection: null, effectiveSelection: null, groups: [], failures: [], catalogError: '' };
          modelMsg = '读取模型列表失败：' + (err && err.message ? err.message : String(err)); modelMsgKind = 'error';
          paint();
        });
    }
    function saveModelSelection(nextSel, focusKind) {
      if (modelSaving || modelLoading) return;
      modelSaving = true; modelMsg = '保存中…'; modelMsgKind = ''; focusModelControl = focusKind || 'select';
      paint();
      fetch('/video-workbench/api/model-settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selection: nextSel }) })
        .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (!r.ok || !j || !j.ok) throw new Error((j && j.error) || ('HTTP ' + r.status)); return j; }); })
        .then(function (j) {
          if (disposed) return;
          applyModelPayload(j);
          modelSaving = false;
          modelMsg = nextSel
            ? '已设置生成模型：' + selectionText(modelData.selected, modelData.groups) + '，立即生效。'
            : '已恢复跟随 DSH 默认模型（当前：' + selectionText(modelData.defaultSelection, modelData.groups) + '）。';
          modelMsgKind = 'ok';
          try { window.dispatchEvent(new CustomEvent('dsh-video-workbench:model', { detail: { selection: modelData.selected } })); } catch (e) {}
          paint();
        })
        .catch(function (err) {
          if (disposed) return;
          modelSaving = false;
          modelMsg = '保存失败：' + (err && err.message ? err.message : String(err)); modelMsgKind = 'error';
          paint();
        });
    }
    function choose(next) {
      if (busy || !metaOf(next) || next === skin) return;
      focusAfterPaint = next;
      busy = true; msg = '保存中…'; msgKind = ''; paint();
      let skinUpdatedAt = 0;
      fetch('/video-workbench/api/state', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : { ok: false }; })
        .then(function (j) {
          const saved = j && j.ok && j.state && typeof j.state === 'object' ? j.state : {};
          const baseSaved = JSON.parse(JSON.stringify(saved));
          saved.skin = next;
          saved.skinUpdatedAt = Date.now();
          skinUpdatedAt = saved.skinUpdatedAt;
          saved._baseState = baseSaved;
          return fetch('/video-workbench/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(saved) })
            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
        })
        .then(function (savedResult) {
          if (disposed) return;
          if (savedResult && savedResult.state && savedResult.state.skinUpdatedAt) skinUpdatedAt = savedResult.state.skinUpdatedAt;
          skin = next; busy = false; msg = '已切换到「' + metaOf(next).name + '」，立即生效。'; msgKind = 'ok';
          focusAfterPaint = next; paint();
          try { window.dispatchEvent(new CustomEvent('dsh-video-workbench:skin', { detail: { skin: next, skinUpdatedAt: skinUpdatedAt } })); } catch (e) {}
        })
        .catch(function (err) {
          if (disposed) return;
          busy = false; msg = '保存失败：' + (err && err.message ? err.message : String(err)); msgKind = 'error';
          focusAfterPaint = next; paint();
        });
    }
    function onClick(e) {
      const refreshBtn = e.target && e.target.closest ? e.target.closest('[data-vs-model-refresh]') : null;
      if (refreshBtn) { loadModels(true); return; }
      const btn = e.target && e.target.closest ? e.target.closest('[data-vs-skin]') : null;
      if (btn) choose(btn.getAttribute('data-vs-skin'));
    }
    function onChange(e) {
      const t = e.target;
      if (!t || !t.getAttribute) return;
      if (t.getAttribute('data-vs-model-select') !== null) {
        const pair = t.value ? decodeModelVal(t.value) : null;
        saveModelSelection(pair ? { provider: pair[0], model: pair[1] } : null, 'select');
      } else if (t.getAttribute('data-vs-effort-select') !== null) {
        const s = modelData && modelData.selected;
        if (!s) return;
        const next = { provider: s.provider, model: s.model };
        if (t.value) next.reasoningEffort = t.value;
        saveModelSelection(next, 'effort');
      }
    }
    function onKeyDown(e) {
      if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].indexOf(e.key) === -1) return;
      const btn = e.target && e.target.closest ? e.target.closest('[data-vs-skin]') : null;
      if (!btn) return;
      e.preventDefault();
      const ids = __VS_BUNDLE_SKINS__.map(function (s) { return s.id; });
      let i = ids.indexOf(btn.getAttribute('data-vs-skin'));
      if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = ids.length - 1;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') i = (i + 1) % ids.length;
      else i = (i - 1 + ids.length) % ids.length;
      if (ids[i] !== skin) choose(ids[i]);
    }
    function onSkinEvent(e) {
      const next = e && e.detail && e.detail.skin;
      if (next && metaOf(next) && next !== skin) { skin = next; paint(); }
    }
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    el.addEventListener('keydown', onKeyDown);
    window.addEventListener('dsh-video-workbench:skin', onSkinEvent);
    el.innerHTML = '<div class="vs-bskin-loading">正在读取皮肤设置…</div>';
    loadModels(false);
    fetch('/video-workbench/api/state', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (disposed) return; if (j && j.ok && j.state && metaOf(j.state.skin)) skin = j.state.skin; paint(); })
      .catch(function () { if (!disposed) paint(); });
    return function () {
      disposed = true;
      el.removeEventListener('click', onClick);
      el.removeEventListener('change', onChange);
      el.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('dsh-video-workbench:skin', onSkinEvent);
      try { styleEl.remove(); } catch (e) {}
    };
  }, []);
  return React.createElement('div', { ref: rootRef, 'data-dsh-video-workbench-settings': '' });
}

const inject = ['slots'];
function apply(ctx) {
  ctx.slots.inject('main', function () {
    return ctx.slots.register({ name: 'main', key: 'video-workbench' }, WorkbenchPage);
  });
  ctx.slots.inject('sidebar.panellist', function () {
    return ctx.slots.register({ name: 'sidebar.panellist', id: 'video-workbench', order: 24, label: '造梦工厂' }, VideoWorkbenchIcon);
  });
  ctx.slots.inject('plugins.bundle.config', function () {
    return ctx.slots.register({ name: 'plugins.bundle.config', key: '@makemehero008/dsh-video-pipeline' }, BundleSkinSettings);
  });
}

if (typeof window !== 'undefined' && window.__DSH_VS_TEST__) {
  window.__dshVideoWorkbenchTest = { bootWorkbench: bootWorkbench, css: __VS_CSS__, shell: __VS_SHELL__, WorkbenchPage: WorkbenchPage, BundleSkinSettings: BundleSkinSettings };
}

module.exports = { inject: inject, apply: apply };
