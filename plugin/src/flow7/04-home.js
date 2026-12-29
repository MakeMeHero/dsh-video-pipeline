// ---------------- P1: resumable project home ----------------
// Read-only projection of the canonical seven-stage state. No progress is duplicated here.
function flow7HomeHasContent(stage, f) {
  if (stage === 'script') return !!String(f.scriptText || '').trim();
  if (stage === 'char') return (f.charPrompts || []).length > 0;
  if (stage === 'storyboard') return (f.storyboard || []).length > 0 || !!String(f.globalStyle || '').trim();
  if (stage === 'keyframe') return (f.keyframes || []).length > 0;
  if (stage === 'shot') return (f.shotPrompts || []).length > 0;
  if (stage === 'sound') return !!String(f.soundBgm || '').trim() || (f.soundCues || []).length > 0;
  if (stage === 'final') return (f.finalVideos || []).length > 0;
  return false;
}
function flow7HomeTask(stage, f) {
  if (flow7StaleOf(stage, f)) return '按最新「' + FLOW7_META[FLOW7_UPSTREAM_MAP[stage]].name + '」检查并更新本模块';
  if (flow7IsDone(stage, f)) return '本模块已定稿，可查看内容或解锁修改';
  const draft = flow7HomeHasContent(stage, f);
  if (stage === 'script') return draft ? '检查剧本内容并点击「剧本定稿」' : '输入视频描述，生成第一版剧本';
  if (stage === 'char') return draft ? '检查角色提示词与定妆图，完成角色定稿' : '根据剧本生成角色提示词';
  if (stage === 'storyboard') return draft ? '检查分镜脚本与全局风格，完成脚本定稿' : '根据剧本与角色生成分镜脚本';
  if (stage === 'keyframe') return draft ? '检查首帧 / 尾帧提示词与素材，完成关键帧定稿' : '根据脚本生成关键帧提示词';
  if (stage === 'shot') {
    const pr = flow7ShotProgress(f);
    return draft ? (pr.done ? '还有 ' + (pr.total - pr.done) + '/' + pr.total + ' 镜待定稿，可继续逐镜检查' : '检查每镜提示词并逐镜定稿') : '根据脚本与关键帧生成分镜提示词';
  }
  if (stage === 'sound') return draft ? '试听并确认 BGM 与逐镜音效，完成声音定稿' : '根据剧本与脚本生成声音建议';
  if (stage === 'final') return draft ? '播放已有成片，验收后确认成片定稿' : '导入最终成片，完成验收与定稿';
  return FLOW7_TODO_HINT[stage] || '继续处理本模块';
}
function flow7HomeModel(f) {
  const stages = FLOW7_ORDER.map(function (stage) {
    return { stage: stage, done: flow7IsDone(stage, f), stale: flow7StaleOf(stage, f), content: flow7HomeHasContent(stage, f), task: flow7HomeTask(stage, f) };
  });
  const doneCount = stages.filter(function (s) { return s.done; }).length;
  const staleCount = stages.filter(function (s) { return s.stale; }).length;
  const pendingCount = stages.filter(function (s) { return !s.done; }).length;
  const firstPending = stages.find(function (s) { return !s.done; });
  // Finish already-completed stages in order, but surface newly stale downstream work first.
  const next = stages.find(function (s) { return s.stale; }) || firstPending || stages[stages.length - 1];
  return { stages: stages, doneCount: doneCount, staleCount: staleCount, pendingCount: pendingCount, nextStage: next.stage,
    nextReason: next.stale ? '上游「' + FLOW7_META[FLOW7_UPSTREAM_MAP[next.stage]].name + '」有更新，请先检查这里的现有内容。' : next.task,
    complete: doneCount === stages.length && !staleCount };
}
function renderFlow7Home(f) {
  const p = curP();
  const model = flow7HomeModel(f);
  const next = FLOW7_META[model.nextStage];
  const nextIndex = FLOW7_ORDER.indexOf(model.nextStage) + 1;
  const pct = Math.round(model.doneCount / FLOW7_ORDER.length * 100);
  let updates = '';
  if (model.staleCount) {
    const rows = model.stages.filter(function (s) { return s.stale; }).map(function (s) {
      const up = FLOW7_META[FLOW7_UPSTREAM_MAP[s.stage]];
      return '<div class="f7-home-update-row"><div><b>' + FLOW7_META[s.stage].name + '</b><span>上游「' + up.name + '」已更新，请检查并重新生成或手动修改本模块。</span></div><button type="button" class="btn btn-sm" data-act="nav-view" data-view="' + FLOW7_META[s.stage].view + '">去检查' + ic('arrowR') + '</button></div>';
    }).join('');
    updates = '<section class="panel f7-home-updates" aria-labelledby="f7-home-updates-title"><h3 id="f7-home-updates-title">' + ic('warn') + '上游有 ' + model.staleCount + ' 项更新</h3>' + rows + '</section>';
  }
  const cards = model.stages.map(function (s, i) {
    const m = FLOW7_META[s.stage];
    const status = s.stale ? '上游已更新' : (s.done ? '已定稿' : (s.content ? '待定稿' : '待开始'));
    const cls = s.stale ? 'is-stale' : (s.done ? 'is-done' : (s.stage === model.nextStage ? 'is-next' : 'is-todo'));
    return '<button type="button" class="f7-home-stage ' + cls + '" data-act="nav-view" data-view="' + m.view + '" aria-label="第' + (i + 1) + '步 ' + m.name + '：' + status + '">' +
      '<span class="f7-home-stage-top"><span class="f7-home-stage-num">' + (i + 1) + '</span>' + ic(m.icon) + '<span class="f7-home-stage-badge">' + status + '</span></span>' +
      '<strong>' + m.name + '</strong><span class="f7-home-stage-task">' + esc(s.task) + '</span><span class="f7-home-stage-go">进入模块' + ic('arrowR') + '</span></button>';
  }).join('');
  return '<div class="f7-page f7-page-home">' +
    '<div class="f7-home-hero"><div class="f7-home-hero-copy"><span class="f7-home-kicker">继续创作 · 项目工作台</span><h2 id="f7-home-title">' + esc(p.name) + '</h2><p>' + (model.complete ? '七个模块都已完成，可以回到成品验收，或继续打磨任意模块。' : '上次进行到「' + next.name + '」。接着这一步就好，其他内容都还在。') + '</p><div class="f7-home-next-note"><span>下一步</span><b>第 ' + nextIndex + ' 步 · ' + next.name + '</b><p>' + esc(model.nextReason) + '</p></div><div class="f7-home-actions"><button type="button" class="btn btn-primary f7-home-next" data-act="f7-home-next">' + ic(model.complete ? 'play' : 'arrowR') + (model.complete ? '查看最终成品' : '继续下一步') + '</button><span>只进入模块，不会自动生成或覆盖内容</span></div></div>' +
    '<div class="f7-home-progress" aria-label="已定稿 ' + model.doneCount + ' / 7 模块"><div class="f7-home-progress-num"><strong>' + model.doneCount + '<small>/7</small></strong><span>模块已定稿</span></div><div class="f7-home-progress-track" role="progressbar" aria-label="项目定稿进度" aria-valuemin="0" aria-valuemax="7" aria-valuenow="' + model.doneCount + '"><i style="width:' + pct + '%"></i></div><div class="f7-home-stats"><span><b>' + model.pendingCount + '</b> 项待处理</span><span class="' + (model.staleCount ? 'has-stale' : '') + '"><b>' + model.staleCount + '</b> 项上游更新</span></div></div></div>' +
    updates +
    '<section class="f7-home-map" aria-labelledby="f7-home-map-title"><div class="f7-home-section-head"><div><h3 id="f7-home-map-title">创作进度</h3><p>点击任意模块查看或继续编辑；定稿前都可以修改。</p></div><span>' + model.doneCount + ' 已完成 · ' + model.pendingCount + ' 待处理</span></div><div class="f7-home-stage-grid">' + cards + '</div></section>' +
  '</div>';
}
