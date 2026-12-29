export const FLOW7_CONFIG = [
  { key: 'script', view: 'fs-script', name: '剧本', subdir: '01.剧本', file: '剧本.md', icon: 'script', desc: '输入想法生成剧本，也可直接手写修改', upstream: null },
  { key: 'char', view: 'fs-char', name: '角色', subdir: '02.角色', file: '角色提示词.md', icon: 'users', desc: '角色生图提示词与定妆参考图管理', upstream: 'script' },
  { key: 'storyboard', view: 'fs-storyboard', name: '脚本', subdir: '03.脚本', file: '分镜脚本.md', icon: 'board', desc: '全局风格与画幅 + 分镜脚本表', upstream: 'char' },
  { key: 'keyframe', view: 'fs-keyframe', name: '关键帧', subdir: '04.关键帧', file: '关键帧提示词.md', icon: 'image', desc: '各镜头首帧与尾帧生图提示词及参考图', upstream: 'storyboard' },
  { key: 'shot', view: 'fs-shot', name: '分镜', subdir: '05.分镜', file: '分镜提示词.md', icon: 'film', desc: '各镜头分镜提示词、镜头视频与逐镜定稿', upstream: 'keyframe' },
  { key: 'sound', view: 'fs-sound', name: '声音', subdir: '06.声音', file: '声音方案.md', icon: 'audio', desc: '整体 BGM 与逐镜音效的文字建议（不生成音频）', upstream: null },
  { key: 'final', view: 'fs-final', name: '成品', subdir: '07.成品', file: null, icon: 'clapper', desc: '成片导入与本地带声播放验收', upstream: null }
];

export const FLOW7_STAGES = FLOW7_CONFIG.map(({ upstream, ...stage }) => stage);

export const FLOW7_UPSTREAM = FLOW7_CONFIG.reduce((map, stage) => {
  if (stage.upstream) map[stage.key] = stage.upstream;
  return map;
}, {});

/**
 * Canonical cross-module terminology (A-01 ~ A-16).
 * Pure JSON-serializable data: build.mjs injects this as FLOW7_TERMS into the client
 * bundle, and backend modules can import TERMS directly. Use {name} for slot text.
 */
export const TERMS = {
  status: { done: '已定稿', todo: '未定稿', stale: '上游已更新' },
  product: {
    script: '剧本',
    char: '角色提示词',
    storyboard: '脚本',
    keyframe: '关键帧提示词',
    shot: '分镜提示词',
    sound: '声音建议',
    shotField: '画面提示词',
    globalStyle: '全局风格与画幅',
    bgm: '整体背景音乐（BGM）建议',
    cue: '音效建议'
  },
  confirmLabel: {
    script: '剧本定稿',
    char: '角色定稿',
    storyboard: '脚本定稿',
    keyframe: '关键帧定稿',
    sound: '声音建议定稿',
    final: '确认成片定稿'
  },
  confirmAllShot: '全部镜头定稿',
  shotConfirmDoneAll: '全部镜头分镜提示词已定稿',
  upstream: {
    badge: '上游已更新',
    descTemplate: '上游「{name}」已更新，本模块内容尚未同步。',
    action: '前往处理'
  },
  history: {
    restoreLatest: '恢复上一版',
    restoreThis: '恢复此版本',
    compareLatest: '对比上一版',
    compareThis: '对比此版本'
  },
  backendOutdated: '插件后端版本过旧或未完全加载，请完全退出并重新启动 DSH（仅刷新页面无效）',
  unsavedAdvice: '请勿关闭或刷新页面，修改仍保留在当前页面内存中。'
};
