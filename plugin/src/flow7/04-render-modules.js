function f7StatusHtml(stage, f, extraActionHtml) {
  const done = flow7IsDone(stage, f);
  const stale = flow7StaleOf(stage, f);
  const meta = FLOW7_META[stage];
  const job = flow7JobActive(f);

  const jobForStage = !!job && String(job.stage || '') === String(stage);
  const legacyBusy = !!f.busy && (!f.busyStage || f.busyStage === stage);
  const busy = jobForStage || legacyBusy;
  let stateText = done ? '已定稿' : '未定稿';
  let primaryBtn = '';
  const btnDis = busy ? ' disabled' : '';
  if (stage === 'final') {
    stateText = done ? '成片已确认定稿' : ((flow7FallbackFinalVideos(f, curP()).length ? '待确认成片' : '待放入成片'));
  } else if (stage === 'shot') {
    const pr = flow7ShotProgress(f);
    stateText = done ? '已定稿' : (pr.total > 0 ? ('未定稿 · ' + pr.done + '/' + pr.total + ' 镜已定稿') : '未定稿');
  }
  if (stage === 'shot') {
    if (done) primaryBtn = '<button type="button" class="btn btn-sm f7-unlock-btn" data-act="f7-unlock-all-shot"' + btnDis + '>解锁全部镜头</button>';
    else { const prAll = flow7ShotProgress(f); primaryBtn = '<button type="button" class="btn btn-sm btn-primary f7-confirm-btn" data-act="f7-confirm-all-shot"' + (btnDis || (!prAll.total ? ' disabled' : '')) + ' title="' + (!prAll.total ? '还没有分镜提示词，请先生成后再定稿' : '确认全部镜头的分镜提示词为已定稿') + '">' + ic('check') + ' ' + TERMS.confirmAllShot + '</button>'; }
  } else if (done) {
    primaryBtn = '<button type="button" class="btn btn-sm f7-unlock-btn" data-act="f7-unlock" data-f7-stage="' + stage + '"' + btnDis + '>解锁修改</button>';
  } else {
    const labels = TERMS.confirmLabel;
    primaryBtn = '<button type="button" class="btn btn-sm btn-primary f7-confirm-btn" data-act="f7-confirm" data-f7-stage="' + stage + '"' + btnDis + '>' + ic('check') + ' ' + labels[stage] + '</button>';
  }
  // Every module that kept an old version must expose the actual compare / restore entry,
  // not just a passive note. Only 分镜 previously got a button, so 剧本/角色/脚本/关键帧/声音
  // history was stored but unreachable from the UI.
  // Module banner counts and opens ONLY whole-module snapshots ('<stage>' bucket).
  // Per-item history lives on each item's own chip so count and dialog always match.
  const stageHistCount = flow7HistoryCount(f, stage, '');
  let histHtml = '';
  if (stageHistCount > 0) {
    const n = stageHistCount;
    histHtml = '<div class="f7-hist-bar">' + ic('clock') +
      '<span class="f7-hist-txt">本模块保留了 ' + n + ' 个整模块旧版本（含重新生成、改写或恢复前备份），可随时对比或恢复。</span>' +
      '<button type="button" class="btn btn-sm f7-hist-compare" data-act="f7-diff-history" data-f7-stage="' + esc(stage) + '">' + TERMS.history.compareLatest + '</button>' +
      '<button type="button" class="btn btn-sm f7-hist-restore" data-act="f7-restore-history" data-f7-stage="' + esc(stage) + '">' + TERMS.history.restoreLatest + '</button>' +
      '<button type="button" class="btn btn-sm f7-hist-all" data-act="f7-open-history" data-f7-stage="' + esc(stage) + '">全部 ' + n + ' 版</button>' +
      '</div>';
  }
  const busyHtml = legacyBusy ? '<div class="f7-busybar" role="status">' + ic('spark') + '<span class="f7-spinner"></span><span>' + esc(f.busyText || '正在调用 DSH 当前模型生成… 请稍候') + '</span></div>' : '';
  const errHtml = f.error && (!f.errorStage || f.errorStage === stage) ? '<div class="f7-errorbar" role="alert">' + ic('warn') + '<span>' + esc(f.error) + '</span>' + (f.saveErrorStage === stage ? '<button type="button" class="btn btn-sm btn-primary" data-act="f7-retry-save" data-f7-stage="' + esc(stage) + '">重试保存</button>' : '') + '<button type="button" class="btn btn-sm" data-act="f7-dismiss-error">知道了</button></div>' : '';
  const staleHtml = stale ? '<div class="f7-stalebar" role="status">' + ic('warn') + '<span class="f7-stale-txt">' + esc(flow7UpstreamDescText(FLOW7_UPSTREAM_MAP[stage])) + '已保留当前内容，不自动覆盖。</span><button type="button" class="btn btn-sm f7-btn-amber" data-act="f7-regen" data-f7-stage="' + stage + '"' + btnDis + ' title="按最新上游内容重新生成本模块，旧版会存入历史">' + ic('refresh') + ' 按最新上游重新生成</button></div>' : '';
  return '<div class="f7-statusbar ' + (done ? 'f7-state-done' : 'f7-state-todo') + '" data-f7-state="' + (done ? 'done' : 'todo') + '" data-f7-stage="' + stage + '">' +
    '<div class="f7-statusbar-main">' +
      '<span class="f7-state-badge">' + (done ? ic('checkCircle') : ic('clock')) + ' ' + stateText + '</span>' +
      '<span class="f7-status-dir" title="对应项目文件夹">' + esc(meta.dir) + (meta.file ? ' / ' + esc(meta.file) : '') + '</span>' +
      '<span class="f7-state-hint">' + esc(done ? '已保存定稿 · 可点「解锁修改」手改，或直接点「重新生成」' : (FLOW7_TODO_HINT[stage] || '')) + '</span>' +
    '</div>' +
    '<div class="f7-statusbar-actions">' + (extraActionHtml || '') + primaryBtn + '</div>' +
  '</div>' + busyHtml + histHtml + errHtml + staleHtml;
}
function f7PageHead(stage, f, actionHtml) {
  const meta = FLOW7_META[stage];
  return '<div class="view-head f7-view-head"><div><h2>' + ic(meta.icon) + ' ' + meta.name + '</h2>' +
    '<div class="sub">' + esc(meta.desc || meta.name) + (f.legacyFileName && stage === 'script' ? ' · 已从旧稿导入参考' : '') + '</div></div>' +
    '<div class="f7-head-actions">' + (actionHtml || '') + '</div></div>';
}
function f7EmptyState(icon, title, desc, actionHtml) {
  return '<div class="panel f7-empty"><div class="f7-empty-icon">' + ic(icon) + '</div><div class="f7-empty-title">' + esc(title) + '</div><div class="f7-empty-desc">' + esc(desc) + '</div>' + (actionHtml ? '<div class="f7-empty-actions">' + actionHtml + '</div>' : '') + '</div>';
}

// ---------------- Views ----------------
function renderFsScript(f) {
  const locked = f.done.script || flow7StageBusy(f, 'script');
  const dur = flow7Duration(f);
  const durPct = (((dur - FLOW7_MIN_DURATION) / (FLOW7_MAX_DURATION - FLOW7_MIN_DURATION)) * 100).toFixed(2) + '%';
  return '<div class="f7-page f7-page-script">' +
    f7PageHead('script', f, '') +
    f7StatusHtml('script', f, '') +
    '<section class="panel f7-card f7-idea-card">' +
      '<div class="f7-card-head f7-idea-head"><h3>' + ic('spark') + ' 想生成的视频描述</h3><div class="f7-idea-head-right">' +
        '<div class="f7-duration-ctrl" role="group" aria-label="选择视频生成时长" title="拖动滑块或直接输入 5–60 秒：作为剧本容量与分镜参考总时长；分镜按镜头应有长短拆分，总时长可在参考值基础上浮动 0–5 秒">' +
          '<span class="f7-duration-label">视频时长</span>' +
          '<div class="f7-duration-slider-box">' +
            '<input type="range" class="f7-duration-range" min="' + FLOW7_MIN_DURATION + '" max="' + FLOW7_MAX_DURATION + '" step="1" value="' + dur + '" data-f7="duration" aria-label="视频时长滑块" style="--f7-dur-pct:' + durPct + '" ' + (flow7StageBusy(f, 'script') ? 'disabled' : '') + '>' +
            '<div class="f7-duration-ticks" aria-hidden="true"><span>5秒</span><span>30秒</span><span>60秒</span></div>' +
          '</div>' +
          '<label class="f7-duration-num-box"><input type="number" class="f7-input f7-duration-num" min="' + FLOW7_MIN_DURATION + '" max="' + FLOW7_MAX_DURATION + '" step="1" value="' + dur + '" data-f7="durationInput" aria-label="手动输入视频时长秒数" ' + (flow7StageBusy(f, 'script') ? 'disabled' : '') + '><span class="f7-duration-unit">秒</span></label>' +
        '</div>' +
        '<span class="f7-card-sub">写清题材、风格、角色、情绪</span></div></div>' +
      '<textarea id="f7-idea" class="f7-textarea f7-idea-input" data-f7="idea" rows="4" placeholder="例如：圣诞短剧，四位卡通少女在奶油色老公寓里拆礼物派对，日系手绘、暖黄胶片感、无对白……" ' + (flow7StageBusy(f, 'script') ? 'readonly' : '') + '>' + esc(f.idea) + '</textarea>' +
      '<div class="f7-row-actions">' +
        '<button type="button" class="btn btn-primary f7-generate-btn" data-act="f7-generate" data-f7-stage="script"' + (flow7StageBusy(f, 'script') ? ' disabled' : '') + '>' + ic('spark') + ' ' + (f.scriptText ? '重新生成剧本' : '生成剧本') + '</button>' +
      '</div>' +
    '</section>' +
    '<section class="panel f7-card f7-script-card">' +
      '<div class="f7-card-head">' +
        '<h3>' + ic('script') + ' 剧本正文 ' + (f.done.script ? '<span class="f7-readonly-tag">已定稿 · 只读</span>' : '<span class="f7-draft-tag">未定稿 · 可自行修改</span>') + '</h3>' +
        '<div class="f7-head-tools"><button type="button" class="btn btn-sm f7-item-regen-btn" data-act="f7-script-regen" title="依据当前视频描述重新生成剧本正文（弹确认后替换并恢复为未定稿）"' + (flow7StageBusy(f, 'script') ? ' disabled' : '') + '>' + ic('refresh') + ' 重新生成</button><button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="script">' + ic('link') + ' 复制剧本</button></div>' +
      '</div>' +
      '<textarea id="f7-script-text" class="f7-textarea f7-script-text" data-f7="scriptText" rows="16" placeholder="还没有剧本。在上方输入想生成的视频描述后点「生成剧本」，也可以直接在这里手写或粘贴剧本。" ' + (locked ? 'readonly' : '') + '>' + esc(f.scriptText) + '</textarea>' +
      '<div class="f7-card-foot">修改会自动保存到 <code>' + esc(flow7FileOf('script')) + '</code>（停止输入约 0.8 秒后）；点击「剧本定稿」确认当前版本，并在「角色」为空时自动调用模型生成角色提示词（已有内容则保留不自动覆盖，可手动点「重新生成」更新）。</div>' +
    '</section>' +
  '</div>';
}

const FLOW7_ASPECT_OPTIONS = ['9:16', '16:9', '21:9', '4:3', '1:1', '3:4'];
function flow7SyncGlobalStyleAspect(text, aspect) {
  const t = String(text || '');
  const asp = String(aspect || '').trim();
  if (!t.trim() || !asp) return t;
  const ratio = '(?:21:9|16:9|9:16|4:3|3:4|1:1)';
  const reLabel = new RegExp('((?:画幅)?比例[：:\\s]*)' + ratio);
  if (reLabel.test(t)) return t.replace(reLabel, '$1' + asp);
  const reFirst = new RegExp('(^|[^\\d:])' + ratio + '(?![\\d:])');
  if (reFirst.test(t)) return t.replace(reFirst, '$1' + asp);
  return '画幅比例 ' + asp + '\n' + t;
}
function flow7SyncRowAspect(text, aspect) {
  const t = String(text || '');
  const asp = String(aspect || '').trim();
  if (!t || !asp) return t;
  return t.replace(/(^|[^\d:])(?:21:9|16:9|9:16|4:3|3:4|1:1)(?![\d:])/g, function (m, pre) { return pre + asp; });
}
function flow7GlobalStyleCardHtml(f, locked) {
  const curAsp = String(f.aspect || '9:16').trim() || '9:16';
  const opts = FLOW7_ASPECT_OPTIONS.slice();
  if (opts.indexOf(curAsp) === -1) opts.push(curAsp);
  const optHtml = opts.map(function (o) {
    return '<option value="' + esc(o) + '"' + (o === curAsp ? ' selected' : '') + '>' + esc(o) + '</option>';
  }).join('');
  return '<section class="panel f7-card f7-global-card">' +
    '<div class="f7-card-head"><h3>' + ic('layers') + ' 全局风格与画幅</h3>' +
      '<div class="f7-head-tools"><label class="f7-inline-field">画幅 <select class="f7-input f7-aspect-input f7-aspect-select" data-f7="aspect" aria-label="画幅比例" ' + (locked ? 'disabled' : '') + '>' + optHtml + '</select></label>' +
      flow7HistoryChipHtml(f, 'storyboard', 'global') + f7ItemRegenBtn('charGlobal', '', f) +
      '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="global">' + ic('link') + ' 复制全局风格</button></div></div>' +
    '<textarea class="f7-textarea f7-global-style" data-f7="globalStyle" rows="3" placeholder="生成脚本时会一并产出全局风格与画幅，也可直接手写，或点右上「按要求改写」单独改写全局风格…" ' + (locked ? 'readonly' : '') + '>' + esc(f.globalStyle) + '</textarea>' +
  '</section>';
}

function renderFsChar(f) {
  const p = curP();
  const locked = f.done.char || flow7StageBusy(f, 'char');
  const hasScript = !!String(f.scriptText || '').trim();
  const hasCharContent = f.charPrompts.length > 0;
  const charTopTitle = !hasScript ? '请先在「剧本」模块生成剧本' : (hasCharContent ? '按当前剧本重新生成全部角色提示词（旧版存入历史）' : '按当前剧本生成角色提示词');
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="char" title="' + esc(charTopTitle) + '"' + (!hasScript || flow7StageBusy(f, 'char') ? ' disabled' : '') + '>' + ic('refresh') + ' ' + (hasCharContent ? '重新生成角色提示词' : '生成角色提示词') + '</button>';
  let cards = '';
  if (!f.charPrompts.length) {
    cards = f7EmptyState('users', '还没有角色提示词', hasScript ? (f.done.script ? '剧本已定稿：点下方按钮调用模型生成各角色生图提示词（也可解锁「剧本」重新定稿触发生成；全局风格与画幅在「脚本」模块生成）。' : '剧本已就绪：点下方按钮调用模型生成各角色生图提示词（也可回「剧本」点「剧本定稿」自动生成；全局风格与画幅在「脚本」模块生成）。') : '请先到「剧本」模块完成剧本并定稿，系统会自动生成角色提示词。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="char" title="' + esc(charTopTitle) + '"' + (!hasScript || flow7StageBusy(f, 'char') ? ' disabled' : '') + '>' + ic('spark') + ' 生成角色提示词</button>');
  } else {
    cards = '<div class="f7-char-grid">' + f.charPrompts.map(function (cp) {
      const imgs = flow7CharImagesFor(f, p, cp);
      const imgsHtml = imgs.length
        ? '<div class="f7-char-media">' + imgs.map(function (im) {
            return '<div class="f7-char-media-item"><button type="button" class="f7-thumb-btn f7-char-img-btn" data-act="preview-img" data-src="' + esc(im.url) + '" data-title="' + esc(cp.name + ' · ' + im.name) + '" title="点击灯箱放大查看（完整图）">' +
              '<img class="f7-thumb" src="' + esc(im.url) + '" alt="' + esc(im.name) + '" loading="lazy"></button>' +
              '<div class="f7-slot-meta"><span>' + (im.bound ? (im.slot === 'ref' ? '已绑定参考' : '角色图') : '按名称匹配') + '</span>' + f7BoundUnbindBtn(im) + '</div></div>';
          }).join('') + '</div>'
        : '<div class="f7-empty-media">' + ic('image') + '<span>还没有角色图片 · 直接拖图片到这张卡上、点下方「导入图片」，或点选本卡后按 Ctrl+V 粘贴，会自动存进 <code>' + esc(flow7DirOf('char')) + '</code></span></div>';
      return '<article class="panel f7-card f7-char-card" data-f7-char="' + esc(cp.key) + '" data-drop-type="char" data-drop-key="' + esc(cp.key) + '" data-drop-slot="main">' +
        '<div class="f7-card-head"><h3><span class="f7-char-key">' + esc(cp.key) + '</span> ' + esc(cp.name) + '</h3>' +
          '<div class="f7-head-tools">' + flow7HistoryChipHtml(f, 'char', cp.key) + f7ItemRegenBtn('char', cp.key, f) + '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="char:' + esc(cp.key) + '">' + ic('link') + ' 复制提示词</button></div></div>' +
        '<textarea class="f7-textarea f7-char-prompt" data-f7="charPrompt" data-f7-key="' + esc(cp.key) + '" rows="9" placeholder="角色生图提示词（可把外部平台调试后的提示词粘贴/修改到这里）" ' + (locked ? 'readonly' : '') + '>' + esc(cp.prompt) + '</textarea>' +
        imgsHtml +
        f7ImportRowHtml('char', cp.key, 'main', '图片', '拖图到此卡即归入该角色') +
      '</article>';
    }).join('') + '</div>';
  }
  return '<div class="f7-page f7-page-char">' +
    f7PageHead('char', f, actions) +
    f7StatusHtml('char', f, '') +
    cards +
    '<div class="f7-tip">修改会自动保存到 <code>' + esc(flow7FileOf('char')) + '</code>（停止输入约 0.8 秒后），也可反复粘贴外部平台调试后的提示词；点击「角色定稿」确认当前版本，并在「脚本」为空时自动生成脚本（脚本已有内容则保留不自动覆盖）。</div>' +
  '</div>';
}

function renderFsStoryboard(f) {
  const locked = f.done.storyboard || flow7StageBusy(f, 'storyboard');
  const hasSbContent = f.storyboard.length > 0 || !!String(f.globalStyle || '').trim();
  const sbRegenTitle = '按当前剧本与角色提示词' + (hasSbContent ? '重新生成' : '生成') + '全局风格与画幅和整份脚本' + (hasSbContent ? '（覆盖当前脚本行，旧版存入历史）' : '');
  const actions = '<button type="button" class="btn btn-sm f7-copy-script-btn" data-act="f7-copy" data-f7-copy="storyboard-all"' + (!hasSbContent ? ' disabled title="还没有可复制的脚本内容，请先生成"' : ' title="复制全部镜头的画面提示词与建议时长"') + '>' + ic('link') + ' 复制全部脚本</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="storyboard" title="' + esc(sbRegenTitle) + '"' + (flow7StageBusy(f, 'storyboard') ? ' disabled' : '') + '>' + ic('refresh') + ' ' + (hasSbContent ? '重新生成整份脚本' : '生成整份脚本') + '</button>';
  let body = '';
  if (!f.storyboard.length) {
    body = f7EmptyState('board', '还没有脚本', '角色定稿后会自动生成全局风格与画幅及分镜脚本；也可以点下方按钮按当前剧本与角色提示词生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="storyboard"' + (flow7StageBusy(f, 'storyboard') ? ' disabled' : '') + '>' + ic('spark') + ' 生成脚本</button>');
  } else {
    body = '<section class="panel f7-card f7-scriptboard-card">' +
      '<div class="f7-card-head"><h3>' + ic('board') + ' 分镜脚本表（' + f.storyboard.length + ' 镜 · 合计 ' + flow7StoryboardTotalSec(f.storyboard) + ' 秒 / 目标 ' + flow7Duration(f) + ' 秒） ' + (f.done.storyboard ? '<span class="f7-readonly-tag">已定稿 · 只读</span>' : '<span class="f7-draft-tag">未定稿 · 可自行修改</span>') + '</h3>' +
        '<div class="f7-head-tools"><span class="f7-card-sub">支持 Ctrl+V 粘贴 · 右上角可复制全部脚本</span></div></div>' +
      '<div class="f7-script-table' + (locked ? ' f7-readonly' : '') + '">' +
        '<div class="f7-script-row f7-script-thead"><span>镜号</span><span>建议秒数</span><span>画面提示词（景别与运镜 / 动作 / 转场）</span><span>操作</span></div>' +
        f.storyboard.map(function (r) {
          return '<div class="f7-script-row" data-f7-label="' + esc(r.label) + '">' +
            '<div class="f7-script-label"><b>' + esc(r.label) + '</b></div>' +
            '<div><input class="f7-input f7-dur-input" data-f7="sbDur" data-f7-key="' + esc(r.label) + '" value="' + esc(r.dur) + '" ' + (locked ? 'readonly' : '') + ' aria-label="镜头' + esc(r.label) + '建议秒数"></div>' +
            '<div><textarea class="f7-textarea f7-combined" data-f7="sbCombined" data-f7-key="' + esc(r.label) + '" rows="4" placeholder="景别与运镜：…&#10;画面与角色动作：…&#10;转场：…" ' + (locked ? 'readonly' : '') + '>' + esc(r.combined) + '</textarea></div>' +
            '<div class="f7-col-actions">' + flow7HistoryChipHtml(f, 'storyboard', r.label) + f7ItemRegenBtn('storyboard', r.label, f) + '<button type="button" class="btn btn-sm btn-ghost" data-act="f7-copy" data-f7-copy="storyboard:' + esc(r.label) + '">复制本镜</button></div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</section>';
  }
  return '<div class="f7-page f7-page-storyboard">' +
    f7PageHead('storyboard', f, actions) +
    f7StatusHtml('storyboard', f, '') +
    flow7GlobalStyleCardHtml(f, locked) +
    body +
    '<div class="f7-tip">切镜原则：换场景必切；同场景动作连贯则合并为 <b>5–15 秒一镜到底</b>（不到点硬切）；确需切镜时做有效景别切换（如远景切近景）。每镜「本镜 → 下一镜」的<b>剪映切镜建议</b>会显示在「分镜」页分镜提示词输入框下一行。<br>修改会自动保存到 <code>' + esc(flow7FileOf('storyboard')) + '</code>（停止输入约 0.8 秒后）；点击「脚本定稿」确认当前版本，并在「关键帧」为空时自动生成关键帧提示词（关键帧已有内容则保留不自动覆盖）。</div>' +
  '</div>';
}

function renderFsKeyframe(f) {
  const p = curP();
  const locked = f.done.keyframe || flow7StageBusy(f, 'keyframe');
  const kfRegenTitle = f.storyboard.length ? '按当前脚本与角色提示词生成关键帧提示词' : '请先在「脚本」模块完成脚本';
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="keyframes-all"' + (!f.keyframes.length ? ' disabled title="还没有关键帧提示词可复制，请先生成"' : ' title="复制各镜头首帧与尾帧提示词"') + '>' + ic('link') + ' 复制全部关键帧提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="keyframe" title="' + esc(kfRegenTitle) + '"' + (flow7StageBusy(f, 'keyframe') ? ' disabled' : '') + '>' + ic('refresh') + ' ' + (f.keyframes.length ? '重新生成关键帧提示词' : '生成关键帧提示词') + '</button>';
  let body = '';
  if (!f.keyframes.length) {
    body = f7EmptyState('image', '还没有关键帧提示词', '脚本定稿后会自动生成每镜关键帧提示词；也可以点下方按钮按当前脚本生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="keyframe"' + (flow7StageBusy(f, 'keyframe') ? ' disabled' : '') + '>' + ic('spark') + ' 生成关键帧提示词</button>');
  } else {
    body = '<div class="f7-kf-grid">' + f.keyframes.map(function (kf) {
      const row = (f.storyboard || []).find(function (r) { return String(r.label) === String(kf.label); });
      const kst = flow7KfSlotState(f, p, kf.label);
      const lp = kf.lastPrompt || '';
      const tailBadge = '<small class="f7-tail-opt">终点画面 · 可选</small>';
      return '<article class="panel f7-card f7-kf-card" data-f7-label="' + esc(kf.label) + '" data-drop-type="keyframe" data-drop-key="' + esc(kf.label) + '" data-drop-slot="first">' +
        '<div class="f7-card-head"><h3><span class="f7-kf-no">镜头 ' + esc(kf.label) + '</span>' + (row && row.dur ? '<span class="f7-kf-dur">建议 ' + esc(row.dur) + ' 秒</span>' : '') + '</h3>' +
          '<div class="f7-head-tools"><span class="f7-kf-mode-mini">首/尾帧提示词</span></div></div>' +
        '<div class="f7-kf-slots">' + f7KfSlotHtml(f, kf.label, 'first', kst) + f7KfSlotHtml(f, kf.label, 'last', kst) + '</div>' +
        '<div class="f7-kf-prompt-block">' +
          '<div class="f7-subhead f7-kf-subhead"><span>首帧提示词</span><div class="f7-head-tools">' + flow7HistoryChipHtml(f, 'keyframe', kf.label, 'first') + f7ItemRegenBtn('keyframe', kf.label, f) +
            '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="keyframe:' + esc(kf.label) + '" title="复制首帧提示词">' + ic('link') + ' 复制首帧</button></div></div>' +
          '<textarea class="f7-textarea f7-kf-prompt" data-f7="keyframePrompt" data-f7-key="' + esc(kf.label) + '" rows="5" placeholder="该镜首帧（起始瞬间静止画面）生图提示词，可粘贴外部平台调试后的版本" ' + (locked ? 'readonly' : '') + '>' + esc(kf.prompt) + '</textarea>' +
        '</div>' +
        '<div class="f7-kf-prompt-block f7-kf-last-block' + (lp.trim() ? ' has-last' : '') + '">' +
          '<div class="f7-subhead f7-kf-subhead"><span>尾帧提示词 ' + tailBadge + '</span><div class="f7-head-tools">' + flow7HistoryChipHtml(f, 'keyframe', kf.label, 'last') + f7ItemRegenBtn('keyframeLast', kf.label, f) +
            '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="keyframe-last:' + esc(kf.label) + '" title="复制尾帧提示词"' + (!String(lp).trim() ? ' disabled' : '') + '>' + ic('link') + ' 复制尾帧</button></div></div>' +
          '<textarea class="f7-textarea f7-kf-prompt f7-kf-last-prompt" data-f7="lastKeyframePrompt" data-f7-key="' + esc(kf.label) + '" rows="4" placeholder="本镜终点静止画面提示词：生成关键帧时会配套给出，也可直接手写，或点右侧「按要求改写」单独补写这一条" ' + (locked ? 'readonly' : '') + '>' + esc(lp) + '</textarea>' +
        '</div>' +
        f7KfRefsHtml(f, kf.label, kst) +
        f7ImportRowHtml('keyframe', kf.label, 'ref', '参考图', '拖到上方槽位精确归档；点选首/尾帧槽位后按 Ctrl+V 可精准粘贴') +
      '</article>';
    }).join('') + '</div>';
  }
  return '<div class="f7-page f7-page-keyframe">' +
    f7PageHead('keyframe', f, actions) +
    f7StatusHtml('keyframe', f, '') +
    body +
    '<div class="f7-tip">修改会自动保存到 <code>' + esc(flow7FileOf('keyframe')) + '</code>（约 0.8 秒后；有尾帧提示词时按「### 首帧提示词 / ### 尾帧提示词」分段保存，兼容旧格式）；点击「关键帧定稿」确认当前版本，并在「分镜」为空时自动生成分镜提示词（分镜已有内容则保留不自动覆盖）。</div>' +
  '</div>';
}

function renderFsShot(f) {
  const p = curP();
  const locked = flow7StageBusy(f, 'shot');
  const doneAll = flow7IsDone('shot', f);
  const shotRegenTitle = f.storyboard.length ? '按当前脚本与关键帧提示词生成分镜提示词' : '请先在「脚本」模块完成脚本';
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="shots-all"' + (!f.shotPrompts.length ? ' disabled title="还没有分镜提示词可复制，请先生成"' : ' title="复制全部分镜提示词"') + '>' + ic('link') + ' 复制全部分镜提示词</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="shot" title="' + esc(shotRegenTitle) + '"' + (flow7StageBusy(f, 'shot') ? ' disabled' : '') + '>' + ic('refresh') + ' ' + (f.shotPrompts.length ? '重新生成分镜提示词' : '生成分镜提示词') + '</button>';
  let body = '';
  if (!f.shotPrompts.length) {
    body = f7EmptyState('film', '还没有分镜提示词', '关键帧提示词定稿后会自动生成每镜分镜提示词；也可以点下方按钮按当前脚本与关键帧提示词生成。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="shot"' + (flow7StageBusy(f, 'shot') ? ' disabled' : '') + '>' + ic('spark') + ' 生成分镜提示词</button>');
  } else {
    const visibleCards = f.shotPrompts.filter(function (sp) {
      const key = String(sp.label);
      const done = !!(f.shotDone && f.shotDone[key]);
      const hasNotice = !!(f.shotMediaNotice && f.shotMediaNotice[key]);
      return flow7ShotVisible(f, key, done, hasNotice);
    });
    if (visibleCards.length) {
    body = '<div class="shots-grid f7-shot-grid">' + visibleCards.map(function (sp) {
      const key = String(sp.label);
      const row = (f.storyboard || []).find(function (r) { return String(r.label) === key; });
      const shotSt = flow7ShotState(f, p, key);
      const vid = shotSt.selected;
      const poster = flow7PosterFor(f, p, key);
      const done = !!(f.shotDone && f.shotDone[key]);
      const hasNotice = !!(f.shotMediaNotice && f.shotMediaNotice[key]);
      const mediaInner = vid
        ? f7VideoFirstFrameHtml(vid.url, poster, '镜头' + key + ' 视频首帧') +
          '<div class="play-center" aria-hidden="true">' + ic('play') + '</div>'
        : '<div class="f7-no-video">' + ic('film') + '<span>把镜头 ' + esc(key) + ' 的视频直接拖到这张卡，或点下方「导入视频」<br>自动复制进 ' + esc(flow7DirOf('shot')) + '，无需改名放目录</span></div>';
      const newBadge = hasNotice ? '<span class="f7-shot-new-badge">' + ic('info') + ' 有新版本待审</span>' : '';
      const jy = flow7JianyingFor(f, key);
      const jyHtml = '<div class="f7-jianying-tip' + (jy.hasNext && !jy.isHardCut ? ' has-effect' : '') + (jy.hasNext ? '' : ' is-tail') + '" data-f7-jianying="' + esc(key) + '">' +
        '<div class="f7-jianying-head">' + ic('spark') + '<span>' + (jy.hasNext ? ('剪映切镜建议（镜头 ' + esc(key) + ' → 镜头 ' + esc(jy.nextLabel) + '）') : '剪映切镜建议（片尾）') + '</span></div>' +
        '<div class="f7-jianying-body">' +
          (jy.hasNext
            ? '<span class="f7-jianying-text">' + esc(jy.text) + '</span>' + (jy.effectName ? '<button type="button" class="f7-link-btn f7-jianying-copy" data-act="f7-copy" data-f7-copy="jianying:' + esc(key) + '" title="复制剪映可搜索的转场特效名「' + esc(jy.effectName) + '」">复制特效名</button>' : '')
            : '<span class="f7-jianying-text f7-jianying-muted">本镜为最后一镜，无后续切镜</span>') +
        '</div>' +
      '</div>';
      return '<article class="shot-card f7-shot-card ' + (done ? 'f7-shot-done' : 'f7-shot-todo') + '" data-f7-label="' + esc(key) + '" data-f7-state="' + (done ? 'done' : 'todo') + '" data-drop-type="shot" data-drop-key="' + esc(key) + '" data-drop-slot="video">' +
        '<div class="shot-card-head"><span class="shot-head-left"><span class="shot-no">镜头 ' + esc(key) + '</span><span class="shot-dur">' + esc(row && row.dur ? (row.dur + ' 秒') : '') + '</span></span>' +
          '<span class="f7-shot-head-tools"><button type="button" class="f7-link-btn f7-shot-review-btn" data-act="f7-review-open" data-f7-label="' + esc(key) + '" title="打开连续审片：播放、A/B 版本对比、定稿">' + ic('play') + ' 审片</button>' +
          '<button type="button" class="btn btn-sm ' + (done ? 'f7-unlock-btn' : 'btn-primary f7-confirm-btn') + '" data-act="' + (done ? 'f7-unlock-shot' : 'f7-confirm-shot') + '" data-f7-label="' + esc(key) + '"' + (flow7StageBusy(f, 'shot') ? ' disabled' : '') + '>' + (done ? '解锁本镜' : (ic('check') + ' 分镜定稿')) + '</button>' + newBadge +
          '<span class="f7-shot-pill">' + (done ? ic('checkCircle') + ' 已定稿' : ic('clock') + ' 未定稿') + '</span></span></div>' +
        '<div class="shot-media f7-shot-media" ' + (vid ? ('data-act="f7-play-video" role="button" tabindex="0" data-f7-url="' + esc(vid.url) + '" data-f7-title="镜头 ' + esc(key) + ' · 分镜视频预览" title="点击播放镜头 ' + esc(key) + ' 视频（打开大视频框带声播放）"') : '') + '>' +
          mediaInner + '</div>' +
        f7ShotVersionsHtml(f, key, shotSt) +
        f7ImportRowHtml('shot', key, 'video', '视频', '新版本作为候选保留，不静默顶掉当前选用') +
        '<div class="f7-shot-prompt-wrap">' +
          '<div class="f7-subhead"><span>' + ic('film') + ' 分镜提示词</span><div class="f7-head-tools">' + flow7HistoryChipHtml(f, 'shot', key) + f7ItemRegenBtn('shot', key, f) + '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="shot:' + esc(key) + '">' + ic('link') + ' 复制提示词</button></div></div>' +
          '<textarea class="f7-textarea f7-shot-prompt" data-f7="shotPrompt" data-f7-key="' + esc(key) + '" rows="6" placeholder="该镜分镜（视频生成）提示词，可粘贴外部平台调试后的版本" ' + (done || locked ? 'readonly' : '') + '>' + esc(sp.prompt) + '</textarea>' +
          jyHtml +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
    } else {
      body = '<div class="f7-empty-shot">' + ic('filter') + '<span>当前筛选下没有镜头</span><button type="button" class="btn btn-sm" data-act="f7-shot-filter" data-filter="all">查看全部镜头</button></div>';
    }
    if (!doneAll) {
      body += '<div class="f7-tip f7-tip-shot">分镜支持<b>逐镜定稿</b>：每镜点「分镜定稿」后该镜标记为「已定稿」；<b>全部 ' + f.shotPrompts.length + ' 个镜头都定稿后，分镜模块整体才显示为「已定稿」</b>。修改会自动保存到 <code>' + esc(flow7FileOf('shot')) + '</code>（约 0.8 秒后）。</div>';
    }
  }
  const reviewBtn = '<button type="button" class="btn btn-sm f7-review-open-btn" data-act="f7-review-open" data-f7-label="' + esc((f.shotPrompts[0] || {}).label || '') + '"' + (!f.shotPrompts.length ? ' disabled title="还没有分镜提示词，请先生成后再审片"' : ' title="打开连续审片窗口，逐镜播放核对并定稿"') + '>' + ic('play') + ' 连续审片</button>';
  return '<div class="f7-page f7-page-shot">' +
    f7PageHead('shot', f, actions) +
    f7StatusHtml('shot', f, reviewBtn) +
    flow7ShotFilterHtml(f) +
    body +
  '</div>';
}

function renderFsSound(f) {
  const locked = f.done.sound || flow7StageBusy(f, 'sound');
  const bgmNone = flow7IsBgmNoneText(f.soundBgm);
  const soundAllEmpty = !flow7SoundAllText(f);
  const soundRegenTitle = f.storyboard.length ? '根据当前剧本与脚本生成声音建议' : '请先在「脚本」模块完成脚本';
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-copy" data-f7-copy="sound-all"' + (soundAllEmpty ? ' disabled title="暂无可复制去生成音频的提示词（无需配乐/无需音效条目已自动跳过）"' : ' title="复制全部可生成的 BGM 与逐镜音效建议（自动跳过无需配乐/无需音效条目）"') + '>' + ic('link') + ' 复制全部声音建议</button>' +
    '<button type="button" class="btn btn-sm" data-act="f7-regen" data-f7-stage="sound" title="' + esc(soundRegenTitle) + '"' + (flow7StageBusy(f, 'sound') ? ' disabled' : '') + '>' + ic('spark') + ' ' + ((f.soundBgm || f.soundCues.length) ? '重新生成声音建议' : '生成声音建议') + '</button>';
  let body = '';
  if (!f.soundBgm && !f.soundCues.length) {
    body = f7EmptyState('audio', '还没有声音建议', '基于当前剧本与脚本（镜头、动作节奏与转场），调用模型给出整体背景音乐（BGM）与逐镜音效建议（文字建议，不生成音频）。',
      '<button type="button" class="btn btn-primary" data-act="f7-regen" data-f7-stage="sound"' + (flow7StageBusy(f, 'sound') ? ' disabled' : '') + '>' + ic('spark') + ' 生成声音建议</button>');
  } else {
    body = '<section class="panel f7-card f7-bgm-card" data-drop-type="sound" data-drop-key="bgm" data-drop-slot="audio">' +
        '<div class="f7-card-head"><h3>' + ic('audio') + ' 整体背景音乐（BGM）建议</h3><div class="f7-head-tools">' + flow7HistoryChipHtml(f, 'sound', 'bgm') + f7ItemRegenBtn('soundBgm', '', f) + '<button type="button" class="btn btn-sm f7-copy-btn" data-act="f7-copy" data-f7-copy="sound-bgm"' + (bgmNone ? ' disabled title="当前建议不配置背景音乐（保留现场同期声），无需复制生成 BGM"' : ' title="复制可粘贴到音乐生成工具的 BGM 提示词"') + '>' + ic('link') + ' 复制 BGM 建议</button></div></div>' +
        (bgmNone ? '<div class="f7-sound-none-note">建议本剧不配背景音乐，保留现场同期声与环境声（无需生成 BGM，已禁用复制）</div>' : '') +
        '<textarea class="f7-textarea" data-f7="soundBgm"rows="4" placeholder="整体背景音乐建议…" ' + (locked ? 'readonly' : '') + '>' + esc(f.soundBgm) + '</textarea>' +
        f7ImportRowHtml('sound', 'bgm', 'audio', '音频', '把 BGM 音频直接拖到这张卡') +
      '</section>' +
      '<section class="panel f7-card f7-sound-card">' +
        '<div class="f7-card-head"><h3>' + ic('mic') + ' 逐镜音效建议</h3></div>' +
        '<div class="f7-sound-list">' + (f.soundCues.length ? f.soundCues.map(function (c) {
          return '<div class="f7-sound-row" data-f7-label="' + esc(c.label) + '" data-drop-type="sound" data-drop-key="' + esc(c.label) + '" data-drop-slot="audio">' +
            '<div class="f7-sound-label"><b>镜头 ' + esc(c.label) + '</b></div>' +
            '<textarea class="f7-textarea f7-sound-text" data-f7="soundCue" data-f7-key="' + esc(c.label) + '" rows="2" placeholder="' + (flow7IsSfxNoneText(c.sfx) ? '本镜无需额外音效（保留现场同期声即可）' : '音效建议…') + '" ' + (locked ? 'readonly' : '') + '>' + esc(c.sfx) + '</textarea>' +
            '<div class="f7-col-actions">' + flow7HistoryChipHtml(f, 'sound', c.label) + f7ItemRegenBtn('soundCue', c.label, f) + '<button type="button" class="btn btn-sm btn-ghost" data-act="f7-copy" data-f7-copy="sound:' + esc(c.label) + '"' + (flow7IsSfxNoneText(c.sfx) ? ' disabled title="本镜无需额外音效（保留现场同期声即可），无需复制去生成音频"' : ' title="复制本镜音效提示词去 AI 音效工具生成"') + '>复制本镜</button><button type="button" class="btn btn-sm btn-ghost" data-act="f7-pick-media" data-target-type="sound" data-target-key="' + esc(c.label) + '" data-slot="audio">导入音效</button></div>' +
          '</div>';
        }).join('') : '<div class="f7-empty-media">暂无逐镜音效建议，可点右上角重新生成。</div>') + '</div>' +
      '</section>';
  }
  const audioFiles = f.soundFiles || [];
  if (audioFiles.length) {
    body += '<section class="panel f7-card f7-audio-files"><div class="f7-card-head"><h3>' + ic('audio') + ' ' + esc(flow7DirOf('sound')) + ' 里已有的音频素材（' + audioFiles.length + '）</h3></div><div class="f7-audio-list">' +
      audioFiles.map(function (a) {
        return '<div class="f7-audio-row"><span class="f7-audio-name">' + ic('audio') + ' ' + esc(a.name) + '</span><audio controls preload="metadata" src="' + esc(a.url) + '"></audio></div>';
      }).join('') + '</div></section>';
  }
  return '<div class="f7-page f7-page-sound">' +
    f7PageHead('sound', f, actions) +
    f7StatusHtml('sound', f, '') +
    body +
    '<div class="f7-tip">修改会自动保存到 <code>' + esc(flow7FileOf('sound')) + '</code>（约 0.8 秒后，只保存文字建议，不生成音频文件）；点击「声音建议定稿」确认当前版本。</div>' +
  '</div>';
}

function renderFsFinal(f) {
  const p = curP();
  const videos = flow7FallbackFinalVideos(f, p);
  const locked = flow7StageBusy(f, 'final');
  const actions = '<button type="button" class="btn btn-sm" data-act="f7-pick-media" data-target-type="final" data-target-key="final" data-slot="video">' + ic('download') + ' 导入成片</button>';
  let body = '';
  if (!videos.length) {
    body = f7EmptyState('clapper', '还没有成片视频', '在剪映等工具剪辑导出后，把成片直接拖进本页或点「导入成片」，插件会自动复制到 ' + esc(flow7DirOf('final')) + '（源文件不动），无需手动搬目录。',
      '<button type="button" class="btn btn-primary" data-act="f7-pick-media" data-target-type="final" data-target-key="final" data-slot="video">导入成片</button>');
  } else {
    body = '<div class="f7-final-grid">' + videos.map(function (v, i) {
      const mb = v.size ? (Math.round(v.size / 1024 / 1024 * 10) / 10 + ' MB') : '';
      const poster = flow7PosterFor(f, p, String(f.shotPrompts[i] && f.shotPrompts[i].label || (i + 1)));
      return '<article class="panel f7-card f7-final-card">' +
        '<div class="f7-final-thumb-wrap">' +
          '<button type="button" class="f7-final-thumb" data-act="play-output" data-src="' + esc(v.url) + '" data-title="' + esc(v.name) + '" title="点击播放成片（打开大视频框带声播放）">' +
            f7VideoFirstFrameHtml(v.url, poster, v.name) +
            '<span class="play-center f7-final-play" aria-hidden="true">' + ic('play') + '</span>' +
          '</button>' +
        '</div>' +
        '<div class="f7-final-meta"><div class="f7-final-name">' + ic('clapper') + ' ' + esc(v.name) + '</div>' +
          '<div class="f7-final-sub">' + esc(mb) + (v.offDisk ? ' · 来自项目扫描' : ' · ' + esc(flow7DirOf('final')) + ' 文件夹') + '</div>' +
          '<button type="button" class="btn btn-sm btn-soft f7-final-play-btn" data-act="play-output" data-src="' + esc(v.url) + '" data-title="' + esc(v.name) + '">' + ic('play') + ' 带声音播放成片</button>' +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
  }
  return '<div class="f7-page f7-page-final" data-drop-type="final" data-drop-key="final" data-drop-slot="video">' +
    f7PageHead('final', f, actions) +
    f7StatusHtml('final', f, '') +
    body +
    '<div class="f7-tip">导入的成片会复制到 ' + esc(flow7DirOf('final')) + '（不改源文件、不覆盖已有视频）；播放走本地只读流（支持拖动进度、带原声）。</div>' +
  '</div>';
}

function renderFlow7View(view) {
  const v = flow7NormalizeView(view);
  const f = flow7State();
  if (!f) return '<div class="f7-page"><div class="panel">没有可用的项目数据</div></div>';
  if (v === 'fs-home') return renderFlow7Home(f);
  const stage = flow7StageOfView(v);
  if (stage === 'script') return renderFsScript(f);
  if (stage === 'char') return renderFsChar(f);
  if (stage === 'storyboard') return renderFsStoryboard(f);
  if (stage === 'keyframe') return renderFsKeyframe(f);
  if (stage === 'shot') return renderFsShot(f);
  if (stage === 'sound') return renderFsSound(f);
  if (stage === 'final') return renderFsFinal(f);
  return renderFlow7Home(f);
}

// ---------------- Chrome decoration (pipeline 7 steps + nav status) ----------------
function renderFlow7Chrome() {
  const p = curP();
  if (!p) return;
  const f = flow7State();
  if (!f) return;
  flow7SyncInboxProject();
  const jobBarHost = byId('f7-jobbar-host');
  if (jobBarHost) jobBarHost.innerHTML = flow7JobBarHtml(f);
  flow7EnsureLoaded();
  const doneCount = FLOW7_ORDER.filter(function (stg) { return flow7IsDone(stg, f); }).length;
  const pills = byId('project-pills');
  if (pills) {
    pills.innerHTML =
      // 三个顶部动作共用同一套实体按钮外观（素材收件箱 / 刷新项目素材 / 重置进度），
      // 定稿进度只在流线与继续创作首页展示，项目栏不再重复显示。
      // f7-inbox-top-btn 仍是收件箱的状态钩子（aria-expanded 与测试选择器）。
      '<button type="button" class="btn btn-sm f7-top-reset f7-inbox-top-btn" data-act="f7-inbox-open" aria-expanded="' + (flow7Inbox.open ? 'true' : 'false') + '" aria-controls="f7-inbox-layer" title="批量拖入图片或视频，自动预匹配后确认归档">' + (flow7Inbox.items.length ? '素材收件箱（' + flow7Inbox.items.length + '）' : '素材收件箱') + '</button>' +
      '<button type="button" class="btn btn-sm f7-top-reset f7-refresh-top-btn" data-act="f7-refresh-disk"' + (f.busy ? ' disabled' : '') + ' title="重新扫描当前项目文件夹，读取新保存的素材（只读）">' + ic('refresh') + '刷新项目素材</button>' +
      '<button type="button" class="btn btn-sm f7-top-reset" data-act="f7-reset" title="清除当前项目的定稿进度与上游更新标记并清空视频描述输入；已保存的 Markdown 文本与素材文件保留">' + ic('refresh') + '重置进度</button>';
  }
  const bar = byId('pipeline-bar');
  if (bar) {
    const homeActive = state.view === 'fs-home';
    bar.innerHTML = '<button type="button" class="pipe-step f7-step f7-home-step' + (homeActive ? ' current' : '') + '" data-act="nav-view" data-view="fs-home" title="继续创作 · 查看项目进度与下一步"><span class="pipe-num f7-pipe-ic" aria-hidden="true">' + ic('home') + '</span><span class="pipe-text"><span class="pipe-name">继续创作</span><span class="pipe-sub">' + doneCount + '/7 已定稿</span></span></button><span class="pipe-arrow">' + ic('arrowR') + '</span>';
    bar.innerHTML += FLOW7_ORDER.map(function (stage, i) {
      const meta = FLOW7_META[stage];
      const done = flow7IsDone(stage, f);
      const stale = flow7StaleOf(stage, f);
      const active = state.view === meta.view;
      const pr = stage === 'shot' ? flow7ShotProgress(f) : null;
      const partial = stage === 'shot' && !done && pr && pr.done > 0;
      let cls = 'pipe-step f7-step ' + (done ? 'f7-step-done' : (partial ? 'f7-step-partial' : 'f7-step-todo'));
      if (active) cls += ' current';
      let subHtml = '', subTitle = '';
      if (stale) {
        // Short, fixed subtitle: never concatenate "已定稿 · 上游已更新" into a truncated "…" phrase.
        subHtml = '<span class="f7-stale-chip">' + TERMS.upstream.badge + '</span>';
        subTitle = '上游已更新（原内容未自动覆盖）';
      } else {
        let subText = '';
        if (stage === 'shot') subText = done ? '已定稿' : (pr && pr.total ? (pr.done + '/' + pr.total + ' 镜') : '未定稿');
        else if (stage === 'final') subText = done ? '已确认成片' : ((f.finalVideos || []).length ? ((f.finalVideos || []).length + ' 个成片') : '待放入成片');
        else subText = done ? '已定稿' : '未定稿';
        subHtml = esc(subText);
        subTitle = subText;
      }
      const arrow = i < FLOW7_ORDER.length - 1 ? '<span class="pipe-arrow">' + ic('arrowR') + '</span>' : '';
      return '<button type="button" class="' + cls + '" data-act="nav-view" data-view="' + meta.view + '" title="' + esc('点击进入「' + meta.name + '」模块（' + subTitle + '）') + '">' +
        '<span class="pipe-num f7-pipe-ic" aria-hidden="true">' + ic(meta.icon) + '</span>' +
        '<span class="pipe-text"><span class="pipe-name">' + meta.name + '</span>' +
        '<span class="pipe-sub">' + subHtml + '</span></span>' +
      '</button>' + arrow;
    }).join('');
    flow7EnsureActivePipeVisible(bar);
  }
}

// Scroll ONLY the pipeline container horizontally when the active step overflows its visible box.
function flow7EnsureActivePipeVisible(bar) {
  if (!bar) return;
  const cur = bar.querySelector('.pipe-step.current');
  if (!cur || bar.scrollWidth <= bar.clientWidth + 1) return;
  const left = cur.offsetLeft, right = left + cur.offsetWidth;
  if (left < bar.scrollLeft + 6) bar.scrollLeft = Math.max(0, left - 12);
  else if (right > bar.scrollLeft + bar.clientWidth - 6) bar.scrollLeft = right - bar.clientWidth + 12;
}

// Concise, page-specific notes for the handmade sidebar (never repeat the status bar's TODO hint verbatim).
const FLOW7_NOTE_TIPS = {
  script: '文字改动约 0.8 秒自动保存到剧本.md；「剧本定稿」是确认当前版本并解锁下一步。',
  char: '外部平台生图后把图片拖进对应角色卡即可归档；复制提示词粘贴时对应角色参考图。',
  storyboard: '单镜文本是「画面提示词」；镜头到下一镜的剪映切镜建议在「分镜」页卡片里查看。',
  keyframe: '首帧锁起点、尾帧锁终点；首帧与尾帧的历史各自独立保存，互不影响。',
  shot: '复制提示词后把【角色代号】对应到平台参考图；多版视频可在审片窗 A/B 对比。',
  sound: '这里只产出文字建议、不生成音频；复制 BGM 或音效建议到音乐/音效工具生成。',
  final: '导入成片只会把副本复制到 07.成品（原文件不动），支持本地带声播放验收。'
};
function flow7HandmadeDirLabel(dir) {
  const clean = String(dir || '').replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/).filter(Boolean);
  if (!parts.length) return { text: '', full: '' };
  // Show parent folder name only (project name is already shown in the note heading); full path in title.
  const parent = parts.length >= 2 ? parts[parts.length - 2] : '';
  return { text: parent ? ('位于：' + parent) : ('目录：' + parts[parts.length - 1]), full: clean };
}
function buildFlow7HandmadeNotes() {
  const p = curP(); const f = flow7State();
  if (!p || !f) return '';
  const doneCount = FLOW7_ORDER.filter(function (s) { return flow7IsDone(s, f) && !flow7StaleOf(s, f); }).length;
  const dirInfo = flow7HandmadeDirLabel(p.dir);
  const dirHtml = dirInfo.text ? ('<div class="hw-dir" title="' + esc(dirInfo.full) + '">' + esc(dirInfo.text) + '</div>') : '';
  const noteRow = function (s) {
    const m = FLOW7_META[s], done = flow7IsDone(s, f), stale = flow7StaleOf(s, f);
    const pr = s === 'shot' ? flow7ShotProgress(f) : null;
    if (stale) return '<li><span>△ ' + m.name + '</span><b>上游已更新</b></li>';
    const mark = done ? '✓ ' : ((pr && pr.total && pr.done > 0) ? '◐ ' : '○ ');
    const label = (s === 'shot' && !done && pr && pr.total && pr.done > 0) ? (pr.done + '/' + pr.total + ' 镜已定稿')
      : (done ? '已定稿' : (s === 'final' && (f.finalVideos || []).length ? '待确认成片' : '未定稿'));
    return '<li><span>' + mark + m.name + '</span><b>' + esc(label) + '</b></li>';
  };
  if (state.view === 'fs-home') {
    const home = flow7HomeModel(f);
    const homeMeta = FLOW7_META[home.nextStage];
    const homeRows = FLOW7_ORDER.map(noteRow).join('');
    return '<div class="hw-note"><span class="hw-tape"></span><div class="hw-note-k">继续创作</div><div class="hw-theme">「' + esc(p.name) + '」</div><div class="hw-kw">定稿进度：' + doneCount + '/7 模块</div>' + dirHtml + '<button type="button" class="hw-mood-btn" data-act="f7-home-next">继续下一步</button></div>' +
      '<div class="hw-note"><span class="hw-tape"></span><div class="hw-note-k">七模块进度</div><ul class="hw-check-list">' + homeRows + '</ul></div>' +
      '<div class="hw-note hw-note-art"><span class="hw-tape"></span><div class="hw-note-k">下一步</div><p>' + esc(home.complete ? '七个模块都已定稿，随时回到成品验收。' : homeMeta.name + '：' + home.nextReason) + '</p></div>';
  }
  const st = flow7StageOfView(state.view);
  const meta = FLOW7_META[st];
  const rows = FLOW7_ORDER.map(noteRow).join('');
  let img = '';
  const cp = (f.charPrompts && f.charPrompts[0]) || null;
  const imgs = cp ? flow7CharImagesFor(f, p, cp).slice() : [];
  if (!imgs.length && p.chars && p.chars[0] && p.chars[0].img) imgs.push({ url: mediaUrl(p.chars[0].img) });
  if (imgs.length) {
    img = '<div class="hw-polaroid"><span class="hw-tape"></span><img src="' + esc(imgs[0].url) + '" alt="' + esc(cp ? cp.name : '角色定妆') + ' 定妆参考"><div class="hw-pola-cap">' + esc(cp ? cp.name : '角色定妆') + ' · 定妆参考</div></div>';
  }
  return '<div class="hw-note"><span class="hw-tape"></span><div class="hw-note-k">主题</div>' +
    '<div class="hw-theme">「' + esc(p.name) + '」</div>' +
    '<div class="hw-kw">定稿进度：' + doneCount + '/7 模块</div>' +
    dirHtml +
    '<div class="hw-current-tag">当前查看：' + esc(meta.name) + '</div></div>' +
    '<div class="hw-note"><span class="hw-tape"></span><div class="hw-note-k">七模块进度</div><ul class="hw-check-list">' + rows + '</ul></div>' +
    '<div class="hw-note hw-note-art"><span class="hw-tape"></span><div class="hw-note-k">小提示</div><p>' + esc(FLOW7_NOTE_TIPS[st] || '') + '</p></div>' + img;
}

// ---------------- Actions ----------------
