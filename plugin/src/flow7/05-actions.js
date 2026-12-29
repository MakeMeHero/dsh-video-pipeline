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
    f.storyboard = (result.shots || []).map(function (s) { return { label: s.label, dur: s.dur, combined: s.combined, sound: s.sound || '', jianyingTransition: s.jianyingTransition || '', edited: false }; });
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
  if (stage === 'shot') return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, shots: f.storyboard, keyframes: f.keyframes, projectName: p.name, rootDir: f.rootDir };
  if (stage === 'sound') return { scriptText: f.scriptText, shots: f.storyboard, soundCues: f.soundCues, bgm: f.soundBgm, projectName: p.name, rootDir: f.rootDir };
  return {};
}
function flow7RunGenerate(stage) {
  const f = flow7State(); const p = curP();
  if (!f || !p || flow7JobActive(f)) return;
  if (f.busy) { f.busy = ''; f.busyStage = ''; f.busyText = ''; }
  if (stage === 'script' && !String(f.idea || '').trim()) { toast('请先输入想生成的视频描述', 'info'); return; }
  const start = function () {
    if (root.__vsDestroyed || flow7JobActive(f)) return;
    const hadContent = stage === 'script' ? !!String(f.scriptText || '').trim() : flow7HasStageContent(stage, f);
    f.busy = 'generate:' + stage; f.busyStage = stage;
    f.busyText = FLOW7_BUSY_TEXT[stage] || '正在调用模型生成…'; f.error = ''; f.errorStage = ''; f.saveErrorStage = ''; f.saveErrorMode = '';
    const title = (TERMS.product && TERMS.product[stage]) || (FLOW7_META[stage] ? FLOW7_META[stage].name : stage);
    const prevSnap = flow7SnapshotStage(stage, f);
    const prevText = flow7SerializeStage(stage, f);
    renderAll();
    flow7RunJob({
      stage: stage, kind: 'generate', title: title, text: f.busyText,
      data: flow7GenerateData(stage, f, p),
      onDone: function (res) {
        f.busy = ''; f.busyStage = ''; f.busyText = '';
        if (hadContent && String(prevText || '').trim()) {
          flow7PushHistory(f, { stage: stage, label: title, source: 'generate', snapshot: prevSnap, text: prevText });
        }
        flow7ApplyGenerated(stage, res.result, f);
        toast((FLOW7_DONE_TEXT[stage] || '生成完成') + (hadContent ? '（旧版已存入历史，可对比或恢复）' : ''), 'spark');
      },
      onFail: function (msg) { f.busy = ''; f.busyStage = ''; f.busyText = ''; }
    });
  };
  if (stage === 'script' && String(f.scriptText || '').trim()) {
    const msg = (f.done.script ? '当前剧本已定稿。' : '') + '重新生成会按当前视频描述替换剧本正文并恢复为未定稿（不会自动覆盖下游已有内容），旧版会自动存入历史。';
    workbenchConfirm({ title: '要重新生成剧本吗？', message: msg, confirmText: '重新生成' }).then(function (ok) { if (ok) start(); });
    return;
  }
  start();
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
    // Keep sound and jianyingTransition untouched on single-row rewrite: sound is not
    // even shown in the script table, and empty model fields must never clear them.
    if (row) { row.dur = r.shot.dur || row.dur; row.combined = r.shot.combined; row.edited = false; }
    f.done.storyboard = false; f.ver.storyboard++;
  } else if (kind === 'keyframe') {
    const kf = (f.keyframes || []).find(function (x) { return String(x.label) === String(key); });
    // First-frame rewrite keeps existing tail frame; only fill tail when it was empty.
    if (kf) { kf.prompt = r.item.prompt; if (!String(kf.lastPrompt || '').trim() && r.item.lastPrompt) kf.lastPrompt = String(r.item.lastPrompt); kf.edited = false; }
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

function flow7AskRevision(meta) {
  const dlg = byId('dlg-f7-revise');
  if (!dlg || typeof dlg.showModal !== 'function') {
    const instruction = window.prompt('补充改写要求（留空则按当前上游重新生成）', '');
    return instruction == null ? Promise.resolve(null) : Promise.resolve({ mode: instruction.trim() ? 'custom' : 'regenerate', instruction: instruction.trim() });
  }
  byId('f7-revise-title').textContent = meta.title;
  byId('f7-revise-basis').textContent = '上游依据：' + meta.basisLabel;
  byId('f7-revise-existing').value = String(meta.existing || '');
  const instruction = byId('f7-revise-instruction');
  instruction.value = ''; instruction.removeAttribute('aria-invalid');
  byId('f7-revise-error').textContent = '';
  byId('f7-revise-lock').textContent = meta.doneLocked
    ? (meta.lockScope === 'shot' ? '本条已定稿：改写后仅本镜恢复为未定稿，其他镜头不变；改写前版本自动存入历史。' : '本条所属模块已定稿：改写后该模块恢复为未定稿，其他条目不变；旧版自动存入历史。')
    : '只替换这一条；改写前版本自动存入历史，可对比或恢复。';
  const custom = dlg.querySelector('input[name="f7-revise-mode"][value="custom"]');
  if (custom) custom.checked = true;
  return new Promise(function (resolve) {
    let submitted = false;
    const form = byId('f7-revise-form');
    const finish = function () {
      dlg.removeEventListener('close', onClose);
      form.removeEventListener('submit', onSubmit);
      const selected = dlg.querySelector('input[name="f7-revise-mode"]:checked');
      const value = instruction.value.trim();
      resolve(submitted ? { mode: selected ? selected.value : 'custom', instruction: value } : null);
    };
    const onSubmit = function (e) {
      if (e.submitter && e.submitter.value === 'confirm') {
        const selected = dlg.querySelector('input[name="f7-revise-mode"]:checked');
        if (selected && selected.value === 'custom' && !instruction.value.trim()) {
          e.preventDefault();
          instruction.setAttribute('aria-invalid', 'true');
          byId('f7-revise-error').textContent = '请填写具体修改要求，或选择局部润色、扩写、压缩。';
          instruction.focus();
          return;
        }
        submitted = true;
      }
    };
    const onClose = function () { finish(); };
    dlg.addEventListener('close', onClose);
    form.addEventListener('submit', onSubmit);
    if (dlg.open) { finish(); return; }
    try { dlg.showModal(); instruction.focus(); }
    catch (e) { finish(); }
  });
}

function flow7RegenerateItem(kind, key, revision) {
  const f = flow7State(); const p = curP();
  if (!f || !p) return;
  if (flow7JobActive(f) || f.busy) { toast('已有生成任务进行中（同一时间只跑一个模型请求），请先等待完成或点「取消生成」', 'info'); return; }
  const m = flow7SingleTargetMeta(kind, key, f);
  if (!m) { toast('未找到要重新生成的条目，请刷新页面后重试', 'warn'); return; }
  if (!m.basisOk) { toast(m.basisMsg, 'info'); return; }
  if (revision === undefined) {
    m.existing = flow7RevisionExisting(kind, key, f);
    flow7AskRevision(m).then(function (choice) {
      if (choice) flow7RegenerateItem(kind, key, choice.mode === 'regenerate' ? null : choice);
    }).catch(function (err) {
      f.busy = ''; f.busyStage = ''; f.busyText = '';
      f.error = '改写「' + m.title + '」未完成：' + String(err && err.message || err);
      f.errorStage = m.stage;
      toast('改写未完成，原内容未改动：' + String(err && err.message || err), 'warn');
      renderAll();
    });
    return;
  }
  f.busy = ''; f.busyStage = '';
  f.busyText = '正在按要求改写「' + m.title + '」…（只替换这一条，其他条目不动）';
  f.error = ''; f.errorStage = '';
  renderAll();
  const data = flow7GenerateData(m.stage, f, p);
  data.target = m.target;
  if (revision) data.revision = { mode: revision.mode, instruction: String(revision.instruction || '').trim(), existing: flow7RevisionTargetText(kind, key, f) };
  const histStage = kind === 'charGlobal' ? 'storyboard' : m.stage;
  // Distinct item history slots: global → storyboard|global; soundBgm → sound|bgm;
  // keyframe first → keyframe|<label>:first; keyframeLast → keyframe|<label>:last.
  const histKey = kind === 'charGlobal' ? 'global'
    : (kind === 'keyframe' ? (m.key + ':first')
      : (kind === 'keyframeLast' ? (m.key + ':last')
        : (kind === 'soundBgm' ? 'bgm' : m.key)));
  const prevFields = flow7CaptureItemFields(histStage, histKey, f);
  const prevItemText = prevFields ? flow7ItemFieldsDisplayText(histStage, histKey, prevFields) : '';
  flow7RunJob({
    stage: m.stage, kind: 'item', itemKey: histKey, title: m.title, text: f.busyText, data: data,
    errPrefix: '改写「' + m.title + '」失败：',
    onDone: function (res) {
      f.busy = ''; f.busyStage = ''; f.busyText = '';
      if (!flow7SingleResultValid(kind, res.result)) {
        f.error = '改写「' + m.title + '」返回的结果格式不正确，原内容未改动。请直接重试一次；若仍失败，' + TERMS.backendOutdated;
        f.errorStage = m.stage;
        toast('改写返回格式不符，原内容未改动，请直接重试一次', 'warn');
        renderAll();
        return;
      }
      if (prevFields) {
        flow7PushHistory(f, { stage: histStage, itemKey: histKey, label: m.title, source: 'revision', fields: prevFields, itemText: prevItemText });
      }
      flow7ApplyItemResult(kind, m.key, res.result, f);
      flow7WriteToDisk(m.stage, true).then(function (wr) {
        if (!wr.ok) {
          f.error = '新提示词已生成，但' + flow7SaveFailText(m.stage, wr);
          f.errorStage = m.stage;
          toast('新内容已生成，但写入项目文件夹失败', 'warn');
        } else {
          f.error = ''; f.errorStage = '';
          toast('已改写「' + m.title + '」，其他条目未改动' + (prevFields ? '；旧版已存入历史，可对比或恢复' : ''), 'spark');
        }
      });
    },
    onFail: function (msg) { f.busy = ''; f.busyStage = ''; f.busyText = ''; }
  });
}
function flow7Regenerate(stage) {
  const f = flow7State();
  if (!f) return;
  if (f.busy || flow7JobActive(f)) { toast('正在生成「' + flow7BusyStageName(f) + '」，请先等待完成或点「取消生成」', 'info'); return; }
  // Upstream prerequisites checked BEFORE asking for overwrite confirmation (never confirm in vain).
  if (stage === 'char' && !String(f.scriptText || '').trim()) { toast('请先在「剧本」模块完成剧本', 'info'); return; }
  if (stage === 'storyboard' && (!String(f.scriptText || '').trim() || !f.charPrompts.length)) { toast('请先完成剧本与角色提示词，再生成脚本', 'info'); return; }
  if (stage === 'keyframe' && !f.storyboard.length) { toast('请先在「脚本」模块完成脚本', 'info'); return; }
  if (stage === 'shot' && !f.storyboard.length) { toast('请先在「脚本」模块完成脚本并生成关键帧提示词', 'info'); return; }
  if (stage === 'sound' && !f.storyboard.length) { toast('请先完成脚本后再生成声音建议', 'info'); return; }
  const hasExisting = stage === 'char' ? (f.charPrompts.length > 0)
    : stage === 'storyboard' ? (f.storyboard.length > 0 || !!String(f.globalStyle || '').trim())
    : stage === 'keyframe' ? f.keyframes.length > 0
    : stage === 'shot' ? f.shotPrompts.length > 0
    : stage === 'sound' ? (!!f.soundBgm || f.soundCues.length > 0) : false;
  const basisLabel = stage === 'char' ? '当前剧本' : stage === 'storyboard' ? '当前剧本与角色提示词' : stage === 'keyframe' ? '当前脚本' : stage === 'shot' ? '当前脚本与关键帧提示词' : '当前剧本与脚本';
  if (hasExisting) {
    workbenchConfirm({
      title: '要重新生成「' + FLOW7_META[stage].name + '」吗？',
      message: '按' + basisLabel + '重新生成会覆盖本模块当前内容（不会改动上游模块），旧版会自动存入历史，可对比或恢复。',
      confirmText: '重新生成'
    }).then(function (ok) { if (ok) flow7RunGenerate(stage); });
    return;
  }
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
      data: function () { return { scriptText: f.scriptText, globalStyle: f.globalStyle, aspect: f.aspect, charPrompts: f.charPrompts, shots: f.storyboard, keyframes: f.keyframes, projectName: p.name, rootDir: f.rootDir }; }
    }
  };
  const spec = specs[nextStage];
  if (!spec) return Promise.resolve();
  // Route chained auto-generation through flow7RunJob so it gets the top job bar,
  // elapsed timer, 「取消生成」 button and f.job-based input locking on nextStage.
  // quietFail keeps failure reporting in flow7Confirm (single S-06 toast + retry action).
  return flow7RunJob({
    stage: nextStage, kind: 'generate',
    title: (FLOW7_META[nextStage] && FLOW7_META[nextStage].name) || nextStage,
    text: spec.busy, data: spec.data(), quietFail: true
  }).then(function (r) {
    if (r && r.canceled) return { canceled: true };
    if (!r || !r.ok) {
      const reason = friendlyErrorText((r && r.error) || '模型生成失败');
      const e = new Error(spec.errPrefix + reason);
      e.flow7Reason = reason; e.flow7NextStage = nextStage;
      throw e;
    }
    flow7ApplyGenerated(nextStage, r.result, f, true);
    f.busy = 'save:' + nextStage; f.busyStage = nextStage; f.busyText = '正在保存自动生成的' + ((FLOW7_META[nextStage] && FLOW7_META[nextStage].name) || '') + '…';
    renderAll();
    return flow7WriteToDisk(nextStage, true).then(function (wr2) {
      f.busy = ''; f.busyStage = ''; f.busyText = '';
      if (!wr2.ok) {
        const reason = friendlyErrorText(wr2.error || '写入项目文件夹失败');
        const e = new Error(spec.saveLabel + reason);
        e.flow7Reason = reason; e.flow7NextStage = nextStage;
        throw e;
      }
      return { generated: true };
    });
  }).catch(function (err) {
    f.busy = ''; f.busyStage = ''; f.busyText = '';
    f.errorStage = nextStage;
    if (err && typeof err === 'object') err.flow7NextStage = nextStage;
    throw err;
  });
}
const FLOW7_RETRY_BTN_TEXT = {
  char: '生成角色提示词', storyboard: '生成脚本', keyframe: '生成关键帧提示词', shot: '生成分镜提示词'
};
function flow7Confirm(stage) {
  const f = flow7State(); const p = curP();
  if (!f || !p) return;
  if (f.busy || flow7JobActive(f)) { toast('正在生成「' + flow7BusyStageName(f) + '」，完成后可定稿', 'info'); return; }
  if (stage === 'script' && !String(f.scriptText || '').trim()) { toast('剧本正文为空，请先生成或填写剧本', 'info'); return; }
  if (stage === 'char' && (!f.charPrompts.length || f.charPrompts.some(function (c) { return !String(c.prompt || '').trim(); }))) { toast('请先生成并补全所有角色的提示词再定稿', 'info'); return; }
  if (stage === 'storyboard' && (!f.storyboard.length || f.storyboard.some(function (r) { return !String(r.combined || '').trim(); }))) { toast('请先生成并补全所有镜头的画面提示词再定稿', 'info'); return; }
  if (stage === 'keyframe' && (!f.keyframes.length || f.keyframes.some(function (k) { return !String(k.prompt || '').trim(); }))) { toast('请先生成并补全所有镜头关键帧提示词再定稿', 'info'); return; }
  if (stage === 'sound' && !String(f.soundBgm || '').trim() && !f.soundCues.length) { toast('还没有声音建议，请先生成或填写', 'info'); return; }
  f.busy = 'confirm:' + stage;
  f.busyStage = stage;
  f.busyText = FLOW7_CONFIRM_BUSY[stage] || '正在保存定稿…'; f.error = ''; f.errorStage = stage;
  let skippedNext = '';
  renderAll();
  Promise.resolve().then(function () {
    if (stage === 'final') { f.done.final = true; return null; }
    return flow7WriteToDisk(stage, true).then(function (wr) {
      if (!wr.ok) { const saveErr = new Error(flow7SaveFailText(stage, wr)); saveErr.flow7SaveFailed = true; throw saveErr; }
      f.done[stage] = true;
      const nextStage = FLOW7_NEXT_STAGE[stage] || '';
      if (!nextStage) return null;
      // Protection rule: if downstream already has prompt/text content, NEVER auto-generate over it.
      if (flow7HasStageContent(nextStage, f)) { skippedNext = nextStage; return null; }
      return flow7AutoGenerateNext(nextStage, f, p);
    });
  }).then(function (chainRes) {
    f.busy = ''; f.busyStage = ''; f.busyText = ''; f.error = ''; f.errorStage = ''; f.saveErrorStage = ''; f.saveErrorMode = '';
    if (chainRes && chainRes.canceled) {
      const nextMeta = FLOW7_META[FLOW7_NEXT_STAGE[stage]] || { name: '下游内容' };
      toast(FLOW7_META[stage].name + '已定稿并保存，已取消自动生成「' + nextMeta.name + '」', 'info');
    } else if (skippedNext) {
      toast(FLOW7_META[stage].name + '已定稿并保存；「' + FLOW7_META[skippedNext].name + '」已有内容，已保留未自动覆盖（可在「' + FLOW7_META[skippedNext].name + '」模块点「重新生成」手动更新）', 'checkCircle');
    } else {
      const finalSkipped = stage === 'final' && !flow7FallbackFinalVideos(f, curP()).length;
      toast(finalSkipped ? '已确认完成（当前未放入成片视频），全流程已结束' : (FLOW7_CONFIRM_DONE[stage] || '已定稿'), 'checkCircle');
    }
    renderAll();
  }).catch(function (err) {
    f.busy = ''; f.busyStage = ''; f.busyText = '';
    const cleanReason = (err && err.flow7Reason) || friendlyErrorText(err && err.message || err);
    const nextStage = err && err.flow7NextStage;
    if (nextStage && f.done[stage]) {
      // Upstream write + done succeeded; only downstream auto-generation failed.
      // Never claim "定稿未完成", never say "下一模块" from the downstream page itself.
      const nextMeta = FLOW7_META[nextStage] || { name: nextStage, view: '' };
      const upName = FLOW7_META[stage].name;
      const btnText = FLOW7_RETRY_BTN_TEXT[nextStage] || '重新生成';
      f.error = cleanReason + '（上游「' + upName + '」已定稿并保存；可在本页点下方「' + btnText + '」或右上「重新生成」按钮重试）';
      f.errorStage = nextStage;
      toast(upName + '已定稿并保存，但自动生成「' + nextMeta.name + '」失败：' + cleanReason, {
        type: 'warn', icon: 'warn',
        actionLabel: '前往「' + nextMeta.name + '」重试',
        onAction: function () { if (nextMeta.view) { state.view = nextMeta.view; renderAll({ resetScroll: true }); } }
      });
    } else if (err && err.flow7SaveFailed) {
      f.error = flow7UnsavedErrorText(friendlyErrorText(cleanReason));
      f.errorStage = stage;
      f.saveErrorStage = stage;
      f.saveErrorMode = 'confirm';
      toast('定稿内容尚未保存到文件，请勿关闭或刷新页面', { type: 'warn', icon: 'warn' });
    } else {
      f.error = cleanReason;
      f.errorStage = stage;
      toast('定稿未完成：' + cleanReason, { type: 'warn', icon: 'warn' });
    }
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
function flow7ConfirmShot(label, all, afterFn) {
  const f = flow7State();
  if (!f || f.busy || flow7JobActive(f)) return Promise.resolve(false);
  if (all) {
    if (!f.shotPrompts.length || f.shotPrompts.some(function (it) { return !String(it.prompt || '').trim(); })) { toast('请先补全所有镜头的分镜提示词', 'info'); return Promise.resolve(false); }
    f.busy = 'confirm-all-shot'; f.busyStage = 'shot'; f.busyText = '正在保存全部分镜提示词定稿…'; renderAll();
    return flow7WriteToDisk('shot', true).then(function (wr) {
      f.busy = ''; f.busyStage = ''; f.busyText = '';
      if (!wr.ok) { f.error = flow7UnsavedErrorText(friendlyErrorText(wr.error || '未知错误')); f.errorStage = 'shot'; f.saveErrorStage = 'shot'; f.saveErrorMode = 'confirm-all-shot'; toast('定稿内容尚未保存到文件，请勿关闭或刷新页面', 'warn'); renderAll(); return false; }
      f.shotPrompts.forEach(function (it) { f.shotDone[it.label] = true; });
      f.error = ''; f.saveErrorStage = ''; f.saveErrorMode = '';
      toast(TERMS.shotConfirmDoneAll, 'checkCircle');
      renderAll();
      if (typeof afterFn === 'function') afterFn();
      else if (flow7Review.open) flow7RenderReview();
      return true;
    });
  }
  const it = (f.shotPrompts || []).find(function (x) { return String(x.label) === String(label); });
  if (!it || !String(it.prompt || '').trim()) { toast('该镜分镜提示词为空，请先补全', 'info'); return Promise.resolve(false); }
  f.busy = 'shot:' + label; f.busyStage = 'shot'; f.busyText = '正在保存镜头 ' + label + ' 的分镜定稿…'; renderAll();
  return flow7WriteToDisk('shot', true).then(function (wr) {
    f.busy = ''; f.busyStage = ''; f.busyText = '';
    if (!wr.ok) { f.error = flow7UnsavedErrorText(friendlyErrorText(wr.error || '未知错误')); f.errorStage = 'shot'; f.saveErrorStage = 'shot'; f.saveErrorMode = 'confirm-shot:' + label; toast('本镜定稿尚未保存到文件，请勿关闭或刷新页面', 'warn'); renderAll(); return false; }
    f.shotDone[label] = true;
    f.error = ''; f.saveErrorStage = ''; f.saveErrorMode = '';
    const pr = flow7ShotProgress(f);
    toast(pr.done >= pr.total ? TERMS.shotConfirmDoneAll : ('镜头 ' + label + ' 分镜已定稿（' + pr.done + '/' + pr.total + '）'), 'checkCircle');
    renderAll();
    if (typeof afterFn === 'function') afterFn();
    else if (flow7Review.open) flow7RenderReview();
    return true;
  });
}
function flow7UnlockShot(label) {
  const f = flow7State();
  if (!f || f.busy) return;
  delete f.shotDone[label];
  f.error = '';
  renderAll();
  if (flow7Review.open) flow7RenderReview();
  toast('已解锁镜头 ' + label + '，修改后请重新定稿', 'info');
}
const FLOW7_RESET_FALLBACK = '将清除当前项目 7 个模块的定稿状态与上游更新标记，并清空「想生成的视频描述」输入框；已写入固定 Markdown 的剧本与提示词文本会保留并重新载入，不会删除任何素材文件。是否继续？';
let flow7ResetResolve = null;

function flow7AskReset() {
  const dlg = byId('dlg-flow7-reset');
  if (!dlg || typeof dlg.showModal !== 'function') {
    return workbenchConfirm({ title: '要重置当前项目的定稿进度吗？', message: FLOW7_RESET_FALLBACK, confirmText: '确认重置', danger: true });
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
      workbenchConfirm({ title: '要重置当前项目的定稿进度吗？', message: FLOW7_RESET_FALLBACK, confirmText: '确认重置', danger: true }).then(resolve);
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
    // Global state.json keeps ONLY workflow metadata (done flags, versions, idea, duration…).
    // Current text bodies live in fixed module .md files; history lives in .video-workbench-history.json.
    out[pid] = {
      rootDir: f.rootDir || '',
      idea: f.idea || '',
      duration: flow7Duration(f),
      aspect: f.aspect || '16:9',
      styleHint: f.styleHint || '',
      characters: Array.isArray(f.characters) ? f.characters : [],
      shotDone: f.shotDone && typeof f.shotDone === 'object' ? f.shotDone : {},
      done: f.done && typeof f.done === 'object' ? f.done : {},
      ver: f.ver && typeof f.ver === 'object' ? f.ver : flow7VerSeed(1),
      builtVer: f.builtVer && typeof f.builtVer === 'object' ? f.builtVer : flow7VerSeed(0),
      legacyFileName: f.legacyFileName || '',
      scriptGeneratedOnce: !!f.scriptGeneratedOnce,
      shotFilter: String(f.shotFilter || 'all')
    };
  });
  return out;
}

// ---------------- Media import, paste, drag-drop, inbox & auto-refresh (Phase 1) ----------------
