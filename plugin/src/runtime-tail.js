  if (!initial || typeof initial !== 'object') initial = {};
  if (initial.projects && typeof initial.projects === 'object') {
    Object.keys(initial.projects).forEach(function (k) {
      if (!initial.projects[k] || typeof initial.projects[k] !== 'object') return;
      const saved = initial.projects[k];
      if (state.projects[k]) {
        const base = state.projects[k];
        state.projects[k] = Object.assign({}, base, saved, { initialShots: base.initialShots, initialScriptText: base.initialScriptText });
      } else if (saved.external || k.indexOf('local-') === 0) {
        const p = Object.assign({}, saved, {
          external: true,
          chars: Array.isArray(saved.chars) ? saved.chars : [],
          shots: Array.isArray(saved.shots) ? saved.shots : [],
          outputs: Array.isArray(saved.outputs) ? saved.outputs : [],
          styleTags: Array.isArray(saved.styleTags) ? saved.styleTags : ['本地项目素材'],
          sceneAsset: saved.sceneAsset || { name: '场景参考', desc: '', img: '' },
          initialShots: Array.isArray(saved.initialShots) ? saved.initialShots : clone(saved.shots || []),
          initialScriptText: typeof saved.initialScriptText === 'string' ? saved.initialScriptText : (saved.scriptText || '')
        });
        // A freshly scaffolded "开始造梦" project legitimately has zero shots until
        // script generation; keep it restorable instead of silently dropping it.
        if (!Array.isArray(p.shots)) return;
        state.projects[k] = p;
      } else {
        return;
      }
      if (!state.projects[k].flow) resetFlow(state.projects[k]);
    });
  }
  // flow7ByProject is restored from the saved snapshot before this boot runs; drop sections
  // that belong to projects no longer loaded (e.g. retired built-in demo snapshots).
  Object.keys(flow7ByProject).forEach(function (pid) {
    if (!state.projects[pid]) delete flow7ByProject[pid];
  });
  state.lastLocalProjectId = '';
  if (typeof initial.lastLocalProjectId === 'string' && vsIsLocalProject(initial.lastLocalProjectId)) state.lastLocalProjectId = initial.lastLocalProjectId;
  const __vsRestoredId = vsRestoreProjectId(initial.projectId);
  if (__vsRestoredId && state.projects[__vsRestoredId]) { state.projectId = __vsRestoredId; initMapSlots(state.projectId); }
  if (!state.projects[state.projectId]) state.projectId = '';
  if (vsIsLocalProject(state.projectId) && !vsIsWorkspaceContainer(state.projectId)) state.lastLocalProjectId = state.projectId;
  if (initial.view && VIEWS.some(function (v) { return v.id === initial.view; })) state.view = initial.view;
  if (initial.studioTab === 'video' || initial.studioTab === 'keyframe') state.studioTab = initial.studioTab;
  if (Number.isFinite(initial.selectedShotIdx)) state.selectedShotIdx = initial.selectedShotIdx;
  if (initial.scriptColsOverride) state.scriptColsOverride = initial.scriptColsOverride;
  if (initial.skin && SKINS.some(function (sk) { return sk.id === initial.skin; })) state.skin = initial.skin;
  state.skinUpdatedAt = Number(initial.skinUpdatedAt) || 0;
  let saveErrorNotified = false;
  bridge.onSaveError = function (info) {
    if (saveErrorNotified || root.__vsDestroyed) return;
    saveErrorNotified = true;
    toast('工作台设置与进度自动保存暂未成功：' + friendlyErrorText(String(info || '未知错误')) + '。修改仍在当前页面内存中，请勿直接刷新页面，稍后改动会再次尝试保存', { type: 'warn', icon: 'warn' });
    setTimeout(function () { saveErrorNotified = false; }, 20000);
  };
  root.setAttribute('data-skin', state.skin || 'paper');
  renderAll({ resetScroll: true });
  setTimeout(syncKnownWorkspaceProjects, 0);

  function exportSnapshot() {
    const projectsOut = {};
    Object.keys(state.projects).forEach(function (k) {
      const copy = clone(state.projects[k]);
      if (!copy.external) { delete copy.initialShots; delete copy.initialScriptText; }
      projectsOut[k] = copy;
    });
    return {
      version: 1,
      skin: state.skin || 'paper',
      skinUpdatedAt: state.skinUpdatedAt || 0,
      projectId: state.projectId,
      lastLocalProjectId: (function () {
        const pick = function (id) { return vsIsLocalProject(id) && !vsIsWorkspaceContainer(id) ? id : ''; };
        return pick(state.projectId) || pick(state.lastLocalProjectId);
      })(),
      view: state.view,
      studioTab: state.studioTab,
      selectedShotIdx: state.selectedShotIdx,
      scriptColsOverride: state.scriptColsOverride || null,
      projects: projectsOut,
      flow7ByProject: exportFlow7Snapshot()
    };
  }

  function setSkin(skin, skinUpdatedAt) {
    if (!SKINS.some(function (sk) { return sk.id === skin; })) return false;
    state.skin = skin;
    state.skinUpdatedAt = Number(skinUpdatedAt) || Date.now();
    root.setAttribute('data-skin', skin);
    renderAll();
    return true;
  }

  function destroy() {
    root.__vsDestroyed = true;
    if (state.generating) state.generating = null;
    if (typeof flow7JobsTeardown === 'function') flow7JobsTeardown();
    if (Array.isArray(root.__vsCleanups)) { root.__vsCleanups.forEach(function (fn) { try { fn(); } catch (e) {} }); root.__vsCleanups = []; }
  }

  return { exportSnapshot: exportSnapshot, setSkin: setSkin, destroy: destroy, getState: function () { return state; } };