export const FLOW7_CONFIG = [
  { key: 'script', view: 'fs-script', name: '剧本', subdir: '01.剧本', file: '剧本.md', icon: 'script', desc: '输入描述生成剧本 · 定稿出角色提示词', upstream: null },
  { key: 'char', view: 'fs-char', name: '角色', subdir: '02.角色', file: '角色提示词.md', icon: 'users', desc: '提示词调试与复制 · 定稿自动生成脚本', upstream: 'script' },
  { key: 'storyboard', view: 'fs-storyboard', name: '脚本', subdir: '03.脚本', file: '分镜脚本.md', icon: 'board', desc: '全局风格与画幅定调 + 分镜脚本表 · 定稿出关键帧提示词', upstream: 'char' },
  { key: 'keyframe', view: 'fs-keyframe', name: '关键帧', subdir: '04.关键帧', file: '关键帧提示词.md', icon: 'image', desc: '关键帧提示词与图片 · 定稿自动生成镜头提示词', upstream: 'storyboard' },
  { key: 'shot', view: 'fs-shot', name: '分镜', subdir: '05.分镜', file: '分镜提示词.md', icon: 'film', desc: '分镜提示词与镜头视频 · 逐镜分镜定稿', upstream: 'keyframe' },
  { key: 'sound', view: 'fs-sound', name: '声音', subdir: '06.声音', file: '声音方案.md', icon: 'audio', desc: '对应位置特效音与整体 BGM 建议', upstream: null },
  { key: 'final', view: 'fs-final', name: '成品', subdir: '07.成品', file: null, icon: 'clapper', desc: '最终合成成片 · 只读带声播放', upstream: null }
];

export const FLOW7_STAGES = FLOW7_CONFIG.map(({ upstream, ...stage }) => stage);

export const FLOW7_UPSTREAM = FLOW7_CONFIG.reduce((map, stage) => {
  if (stage.upstream) map[stage.key] = stage.upstream;
  return map;
}, {});
