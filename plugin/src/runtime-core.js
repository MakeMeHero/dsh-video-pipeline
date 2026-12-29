  const byId = function (id) { return root.querySelector('#' + id); };
  root.__vsDestroyed = false;


  const ASSETS = '/video-workbench/assets/';

  // ---------- SVG 图标（统一 24x24 描边风格） ----------
  const ICONS = {
    home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/>',
    board: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    script: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    clapper: '<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9M12.4 3.4l3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    warn: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3" fill="currentColor" stroke="none"/>',
    film: '<rect x="2" y="2" width="20" height="20" rx="3"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M17 7h5M2 17h5M17 17h5"/>',
    spark: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M21 17h-4"/>',
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/>',
    arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 19v3"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    coins: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9.5c-.6-.8-1.5-1.2-2.5-1.2-1.7 0-3 .9-3 2s1.3 1.8 3 2.2 3 .9 3 2.1-1.3 2-3 2c-1.1 0-2.1-.5-2.6-1.3M12 6v12"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>'
  };
  function ic(name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.info) + '</svg>';
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ---------- 真实项目数据（封面/视频/时长/分辨率均来自磁盘实测） ----------
  function xmasShots() {
    return [
      { label: '1', num: 1, dur: 5, shotSize: '中景', camera: '缓慢前推→手持跟拍', mode: 'first', roles: ['A'], status: 'approved', versions: 2, credits: 20, actualDur: 5.09, res: '720×1280', transition: '硬切',
        desc: '隔着薄雾旧格窗，A 抱巨大礼盒从逆光里跌跌撞撞冲进画面，贝雷帽被风吹歪；抬头瞬间盒盖“啵”地弹开，彩带金纸扑向镜头遮挡转场。',
        line: '无对白（全片无人声）', sound: '柔和电钢琴开场+极轻钟琴；礼盒弹开“啵”声、彩纸飞散声', poster: 'xmas-shot-1.jpg', video: 'xmas-preview-1.mp4' },
      { label: '2', num: 2, dur: 5, shotSize: '低机位近景→镜前全景', camera: '随围巾横扫后拉远上升', mode: 'fl', roles: ['B', 'A', 'C', 'D'], status: 'review', versions: 4, credits: 40, actualDur: 5.06, res: '720×1280', transition: '红围巾遮挡转场',
        desc: 'B 甩红围巾擦过镜头，红色散开后切到穿衣镜前全景：四人各自不同圣诞造型亮相，A 扶贝雷帽、B 扶兔耳插兜、C 理颈带、D 拉低毛线帽。',
        line: '无对白', sound: '围巾“呼”掠镜声；贝斯与轻复古鼓组进入', poster: 'xmas-shot-2.jpg', video: 'xmas-preview-2.mp4',
        note: '4 人同框重点审「四套造型有没有串装/统一成同款裙子」（剧本统一要求第 1 条）；适合首尾帧锁住镜前四人站位尾帧。' },
      { label: '3', num: 3, dur: 6, shotSize: '中近景+特写', camera: '轻微手持穿插特写', mode: 'first', roles: ['A', 'B', 'C', 'D'], status: 'trim', versions: 3, credits: 30, actualDur: 5.09, res: '720×1280', transition: '碰杯高光闪白',
        desc: '四人转圈互相打量，B 慢半拍被 A 拉回队伍，D 打哈欠提开衫；最后各自拿姜饼人马克杯在画面中央碰杯。',
        line: '无对白', sound: '碰杯清脆声卡在音乐重拍；不同衣料摩擦声与脚步声', poster: 'xmas-shot-3.jpg', video: 'xmas-preview-3.mp4',
        note: '计划 6 秒、实测素材只有 5.09 秒：碰杯动作若在 5 秒内已完成，粗剪直接按 5 秒排，不靠慢放硬凑。' },
      { label: '4', num: 4, dur: 3, shotSize: '近景→礼盒特写', camera: '随礼盒快速前推', mode: 'fl', roles: ['C'], status: 'trim', versions: 2, credits: 20, actualDur: 5.09, res: '720×1280', transition: '暖金光晕转场',
        desc: 'C 从圣诞树旁把系红缎带的迷你礼盒推向镜头，盒盖“咚”地弹开，暖金色光一层层溢出直到晕满全屏。',
        line: '无对白', sound: '礼盒打开低频“咚”+极轻铃铛；鼓组抽掉留贝斯', poster: 'xmas-shot-4.jpg', video: 'xmas-preview-4.mp4',
        note: '计划 3 秒、实测 5.09 秒：在粗剪里截取“推盒→开盖溢光”最干净的 3 秒即可。' },
      { label: '5', num: 5, dur: 8, shotSize: '长桌俯拍中景→侧面特写', camera: '俯拍中景穿插手部/面部特写', mode: 'omni', roles: ['A', 'B', 'C', 'D'], status: 'review', versions: 5, credits: 100, actualDur: 10.08, res: '720×1280', transition: '丝带卷遮挡转场',
        desc: '长桌包礼物：A 折纸、B 贴贴纸、C 剪缎带；D 趴桌打瞌睡，C 偷偷给她帽旁贴上大红蝴蝶结，D 惊醒茫然眨眼，三人憋笑，丝带滚向画面边缘。',
        line: '无台词、无笑声人声（全靠表情肩膀颤动）', sound: '拆胶带/剪纸/贴纸/拉丝带组成节奏；贴好后轻巧“啵”声', poster: 'xmas-shot-5.jpg', video: 'xmas-preview-5.mp4',
        note: '一镜里塞了「包礼物 + 恶作剧 + 惊醒 + 滚丝带」四段信息、计划 8s 实际出了 10.08s——典型“该拆镜/降级裁剪”候选。' },
      { label: '6', num: 6, dur: 5, shotSize: '竖屏套画幅→全景', camera: '手持跟拍，画幅向两侧展开', mode: 'first', roles: ['A', 'B', 'C', 'D'], status: 'approved', versions: 2, credits: 20, actualDur: 5.09, res: '720×1280', transition: '画幅展开衔接',
        desc: 'D 用滑到肩下的开衫袖口拿起手机模拟竖屏手持视角，随后四人拎礼物袋跑向窗边飘雪区，A 在逆光里回头招手。',
        line: '无对白', sound: '鼓组重新进入节奏抬升；脚步、礼物袋摩擦、窗户开合声', poster: 'xmas-shot-6.jpg', video: 'xmas-preview-6.mp4' },
      { label: '7', num: 7, dur: 7, shotSize: '逆光全景', camera: '小幅横移，中段切慢动作', mode: 'omni', roles: ['A', 'B', 'C', 'D'], status: 'approved', versions: 3, credits: 45, actualDur: 7.1, res: '720×1280', transition: '顺视线快摇转场',
        desc: '四人在飘雪区跳“拆礼物舞”：交叉打开、原地轻跳、转身指镜头；B 慢半拍、C 多转一圈带裙摆拖影、D 松散被拉回；中段慢动作雪粒悬停。',
        line: '无对白', sound: '音乐进入最轻快段落；弹跳贝斯、电钢琴、克制铜管', poster: 'xmas-shot-7.jpg', video: 'xmas-preview-7.mp4',
        note: '复杂舞蹈编排用「全能参考」一次出多镜头；若衔接不顺再用首尾帧补胶水镜头（笔记第 21 集决策顺序）。' },
      { label: '8', num: 8, dur: 5, shotSize: '低机位中景', camera: '缓慢推近停在盒内灯牌', mode: 'fl', roles: ['A', 'B', 'C', 'D'], status: 'approved', versions: 2, credits: 20, actualDur: 5.09, res: '720×1280', transition: '光线提亮承接',
        desc: '四双鞋围拢把樱桃红大礼盒推到中央，A 和 B 同时掀开盒盖，暖光依次照亮四张凑近的脸，盒内小灯牌亮起。',
        line: '无对白（灯牌字“今晚不许愿，直接把快乐拆开！”建议后期叠字）', sound: '音乐收窄停顿半拍；开盒声与灯牌电流声', poster: 'xmas-shot-8.jpg', video: 'xmas-preview-8.mp4',
        note: '长中文句子交给 AI 直接写容易错字，成片里建议用后期字幕/贴片合成灯牌文字（笔记第 11 集经验）。' },
      { label: '9', num: 9, dur: 4, shotSize: '四人中近景', camera: '镜头微后仰，带手持感', mode: 'first', roles: ['A', 'B', 'C', 'D'], status: 'trim', versions: 2, credits: 20, actualDur: 5.06, res: '720×1280', transition: 'D 探手遮挡前奏',
        desc: '四人围着礼盒默契停顿半拍，同时掌心朝下并拢再向两侧展开做“拆礼物”手势，随后合力把亮着的灯牌举向镜头。',
        line: '无对白', sound: '鼓组贝斯停顿后重新落下，配合手势最后一个重拍', poster: 'xmas-shot-9.jpg', video: 'xmas-preview-9.mp4' },
      { label: '10', num: 10, dur: 4, shotSize: '袖口极近特写', camera: '完全遮住后失焦、暗下', mode: 'fl', roles: ['D'], status: 'approved', versions: 2, credits: 20, actualDur: 5.09, res: '720×1280', transition: '袖口盖镜淡出黑场',
        desc: 'D 用雾蓝开衫宽松袖口盖住画面，失焦化为蓝灰暖色残影，再像胶片遮光一样由边缘向中心暗下；黑场浮现手写胶片字卡（后期加字）。',
        line: '无对白（片尾字卡 Merry Christmas, stay merry! 后期加）', sound: '礼盒合上“啪嗒”声 + 一声清亮钟琴，极短胶片转动底噪', poster: 'xmas-shot-10.jpg', video: 'xmas-preview-10.mp4' }
    ];
  }

  function suShots() {
    return [
      { label: '1', num: 1, dur: 5, shotSize: '全景', camera: '跟拍', mode: 'first', roles: ['doubao', 'qianwen', 'xuanjing'], status: 'approved', versions: 2, credits: 20, actualDur: 5.09, res: '720×1280', transition: '硬切',
        desc: '巅峰竞技场聚光灯下，国内三人组高调入场（背影/侧影），豆包举自拍杆直播走在最前。', line: '豆包：「家人们，今天给海外模型上上强度！」', sound: '浮夸电子登场曲 + 欢呼', poster: 'su-shot-1.jpg', video: 'su-preview-1.mp4' },
      { label: '2', num: 2, dur: 3, shotSize: '近景', camera: '固定', mode: 'first', roles: ['qianwen'], status: 'trim', versions: 2, credits: 20, actualDur: 4.1, res: '720×1280', transition: '硬切',
        desc: '千问「唰」地展开折扇遮半张脸，自负微笑。', line: '千问：「我读过天下所有的书。」', sound: '折扇展开脆响', poster: 'su-shot-2.jpg', video: 'su-preview-2.mp4',
        note: '计划 3s，但说完这句台词自然语速需要约 4s（实测 4.1s）：剪辑上不建议硬压到 3s，可放宽为 4s 并从别镜省时间。' },
      { label: '3', num: 3, dur: 3, shotSize: '近景', camera: '固定', mode: 'first', roles: ['xuanjing'], status: 'trim', versions: 1, credits: 10, actualDur: 5.02, res: '704×1248', transition: '硬切',
        desc: '玄鲸插兜抬下巴，眼皮半垂。', line: '玄鲸：「快点，我推理很便宜。」', sound: 'BGM 突然安静半拍（装逼定格）', poster: 'su-shot-3.jpg', video: 'su-preview-3.mp4' },
      { label: '4', num: 4, dur: 4, shotSize: '近景', camera: '缓推', mode: 'first', roles: ['taoshen', 'linghuan', 'shuangyao'], status: 'review', versions: 2, credits: 10, actualDur: 5.02, res: '704×1248', transition: '硬切',
        desc: '陶绅起身鞠躬，背后虚化的灵环O闭目、双曜双色瞳转动。', line: '陶绅：「请多指教。」', sound: '礼貌的静音，风声', poster: 'su-shot-4.jpg', video: 'su-preview-4.mp4',
        note: '主近景清晰但后景两人虚化，审片重点看双曜发色有没有糊成色块；台词镜头遵循正面近景原则方便对口型。' },
      { label: '5', num: 5, dur: 4, shotSize: '中景', camera: '固定', mode: 'fl', roles: ['doubao', 'taoshen'], status: 'approved', versions: 3, credits: 20, actualDur: 5.02, res: '704×1248', transition: '硬切（叮声卡拍）',
        desc: '豆包冲拳，陶绅侧身让过，一根手指轻点她额头。', line: '陶绅：「抱歉。」', sound: '「叮」一声轻响', poster: 'su-shot-5.jpg', video: 'su-preview-5.mp4',
        kfFirst: 'su-kf-5-1.jpg', kfLast: 'su-kf-5-2.jpg',
        note: '首尾帧教科书案例（你脚本里的真实决策）：只有首帧「豆包冲拳」AI 不知道终点，补一张尾帧「陶绅点她额头」，中间运动就稳了。' },
      { label: '6', num: 6, dur: 3, shotSize: '近景', camera: '甩镜', mode: 'first', roles: ['doubao'], status: 'review', versions: 3, credits: 30, actualDur: 5.02, res: '704×1248', transition: '闪白 + 轰鸣音效',
        desc: '豆包转体飞出砸进大屏，屏幕碎裂，手机落地镜头朝上仍在直播。', line: '无台词（弹幕「就这？」「退钱」后期贴纸加）', sound: '玻璃碎裂 + 弹幕提示音密集', poster: 'su-shot-6.jpg', video: 'su-preview-6.mp4',
        note: '「强烈白光闪过/闪白」不浪费积分生成，交给后期转场 + 音效（笔记第 11、15 集）；弹幕也建议后期滚动。' },
      { label: '7', num: 7, dur: 5, shotSize: '中景', camera: '固定', mode: 'fl', roles: ['qianwen', 'shuangyao'], status: 'approved', versions: 2, credits: 20, actualDur: 5.02, res: '704×1248', transition: '硬切',
        desc: '千问千卷书文化作长龙扑出 → 双曜蓝红光影交错逐卷拆解，漫天纸屑落满千问一头。', line: '无台词', sound: '纸张撕裂声如雨', poster: 'su-shot-7.jpg', video: 'su-preview-7.mp4',
        kfFirst: 'su-kf-7-1.jpg', kfLast: 'su-kf-7-2.jpg' },
      { label: '8', num: 8, dur: 5, shotSize: '中景→特写', camera: '快推', mode: 'fl', roles: ['xuanjing', 'linghuan'], status: 'approved', versions: 2, credits: 20, actualDur: 5.02, res: '704×1248', transition: '死寂静音切',
        desc: '玄鲸蓝鲸数据流全力爆发 → 灵环O终于抬眼一掌按下，蓝鲸碎成光点，全场死寂。', line: '无台词', sound: '鲸鸣戛然而止，全场死寂', poster: 'su-shot-8.jpg', video: 'su-preview-8.mp4',
        kfFirst: 'su-kf-8-1.jpg', kfLast: 'su-kf-8-2.jpg' },
      { label: '9', num: 9, dur: 5, shotSize: '全景', camera: '缓拉', mode: 'first', roles: ['doubao', 'qianwen', 'xuanjing', 'taoshen'], status: 'review', versions: 2, credits: 20, actualDur: 5.02, res: '704×1248', transition: '硬切',
        desc: '三人躺在坑里，手机屏幕朝上弹幕刷屏（剪映加），陶绅蹲下礼貌伸手。', line: '陶绅：「要不要考虑接入我们的 API？」', sound: '尴尬蝉鸣 + 弹幕音', poster: 'su-shot-9.jpg', video: 'su-preview-9.mp4', historyErr: '20110',
        note: '真实历史踩坑：第一版提交被平台退回「20110 Input image copyright verification failed」（参考图版权校验未通过）。后来换原创构图图 v2 后生成成功（目录里已有 9-三人躺坑-v2.png）。' },
      { label: '10', num: 10, dur: 4, shotSize: '特写', camera: '缓推', mode: 'first', roles: ['xuanjing'], status: 'approved', versions: 2, credits: 20, actualDur: 5.02, res: '704×1248', transition: '黑屏收尾',
        desc: '黑暗里玄鲸挣扎抬手，按下一枚发光按钮——「开源」（按钮二字与下集预告字幕剪映加）。', line: '无台词（黑屏字幕：下一集：打不过？那就免费）', sound: '按钮「咔哒」，黑屏', poster: 'su-shot-10.jpg', video: 'su-preview-10.mp4' }
    ];
  }

  const BASE_PROJECTS = {
    xmas: {
      id: 'xmas', name: '今晚，把快乐拆开！',
      dir: 'demo-projects/xmas',
      layoutTag: '01–05 五目录结构',
      folderHint: '01.剧本脚本 / 02.图片 / 03.视频 / 04.音乐 / 05.成品',
      scriptFile: '01.剧本脚本\\圣诞短剧_剧本与分镜脚本.md',
      targetAspect: '16:9', actualAspect: '9:16', aspectWarn: true,
      styleTags: ['暖黄高光', '青灰阴影', 'Kodak Portra 400 胶片颗粒', '低对比柔焦', '强逆光光晕', '轻微动态拖影'],
      styleTextMismatch: '你的脚本「表现形式」写的是“日系二维手绘卡通”，但生成的 4 张定妆照和 10 条成片实际偏“3D 卡通手办质感”。这里把「文字风格词」和「真实参考图」放在一起对照，避免各镜画风打架。',
      musicBrief: '约 124 BPM electro-swing 融合 future funk：弹跳贝斯、轻复古鼓组、柔和电钢琴、克制铜管切分；避免直接圣诞歌曲，钟琴与雪橇铃只作首尾点缀。',
      soundLock: '全片无对白、无口播、无人声（包括口号与笑声），情绪全由表情、动作、音乐与拟音表达。',
      audioStatusText: '04.音乐 目录目前为空（暂无配音 wav / BGM 文件）',
      outputs: [
        { name: '12月21日.mp4', note: '剪映导出的当前成片版本（05.成品）' }
      ],
      chars: [
        { id: 'A', name: '角色A', title: '高马尾 · 外向行动力', img: 'xmas-role-a.jpg', tags: ['高马尾', '红贝雷帽', '樱桃红露肩短裙', '红丝绒短披肩', '白过膝袜'], voice: '无需配音（无人声设定）', role: '抱大礼盒开场 / 领舞带节奏', threeView: false },
        { id: 'B', name: '角色B', title: '利落短发 · 薄荷兔女郎', img: 'xmas-role-b.jpg', tags: ['薄荷绿挂脖兔女郎装', '兔耳发箍红蝴蝶结', '白毛球兔尾', '黑高跟短靴'], voice: '无需配音（无人声设定）', role: '甩红围巾擦镜转场 / 慢半拍', threeView: false },
        { id: 'C', name: '角色C', title: '蓬松长卷发 · 雪白礼服', img: 'xmas-role-c.jpg', tags: ['奶油白毛绒抹胸礼服', '红丝绒颈带小金铃', '金色星星发夹', '毛绒臂套'], voice: '无需配音（无人声设定）', role: '推礼盒光晕转场 / 贴蝴蝶结恶作剧', threeView: false },
        { id: 'D', name: '角色D', title: '低马尾 · 圣诞精灵装', img: 'xmas-role-d.jpg', tags: ['红白格纹露腰装', '雾蓝oversize开衫', '麋鹿角毛线帽', '白毛线帽'], voice: '无需配音（无人声设定）', role: '打瞌睡被整蛊 / 袖口盖镜收尾', threeView: false }
      ],
      sceneAsset: { name: '场景 · 圣诞礼物补给站（奶油色老公寓）', desc: '奶油白墙面、浅色木地板、旧格窗青蓝细雪、暖黄串灯、圣诞树与姜饼屋、墙上霓虹 “unwrap the joy”', img: 'xmas-kf-1-1.jpg' },
      scriptText: '四位卡通少女在奶油色老公寓里开启一场轻盈欢快的圣诞送礼派对，全片没有对白与口号，只通过动作、表情和声音推进故事。\n\n0—5秒：隔着轻微失焦的窗玻璃，穿樱桃红露肩短裙、搭红丝绒小披肩的A抱着巨大礼盒从逆光里跌跌撞撞冲进画面。贝雷帽被风吹歪，盒盖伴随“啵”声弹开，彩带金纸扑向镜头形成遮挡转场。\n\n5—10秒：B将红色围巾甩向镜头化作一片流动的红色；围巾掠过后，四人穿着各自不同的圣诞造型在穿衣镜前亮相，用不同小动作迅速建立性格。\n\n10—19秒：四人转圈、整理衣摆、逗趣，B故意慢半拍被A拉回，最后举姜饼人杯子碰杯卡在重拍。C把迷你礼盒推向镜头，盒盖打开暖金光晕溢满画面完成光晕转场。\n\n19—27秒：四人围长桌接力包装礼物，D趴桌打瞌睡，C把夸张的大红蝴蝶结贴到她的毛线帽与麋鹿角旁。D惊醒茫然眨眼，丝带卷滚向画面边缘带入下一场。\n\n32—44秒：四人跑向窗边飘雪区跳“拆礼物舞”，动作不机械整齐；随后合力推开大礼盒，盒内灯牌亮起“今晚不许愿，直接把快乐拆开！”。\n\n48—52秒：D走近镜头用宽松袖口轻轻盖镜，画面失焦柔化如胶片遮光般暗下，黑场保留礼盒合上的“啪嗒”声和一声清亮钟琴，片尾浮现手写胶片字卡。',
      shots: xmasShots(),
      scriptCols: 'xmas'
    },
    su: {
      id: 'su', name: '算力之巅（第 1 集）',
      dir: 'demo-projects/su',
      layoutTag: '角色资产 / 关键帧 / 视频素材 结构',
      folderHint: '角色资产/ · 关键帧/第1集/ · 视频素材/第1集/ · 成片/（导入时自动识别，不强制搬目录）',
      scriptFile: '01-剧本与脚本.md',
      targetAspect: '9:16', actualAspect: '9:16', aspectWarn: false,
      styleTags: ['高精度 3D 国漫', '赛博科幻竞技场', '冷蓝霓虹主光', '高反差电影光效', '竖屏 9:16'],
      styleTextMismatch: '这个项目画幅设定 9:16 与实测一致（9:16），但实测分辨率有 720×1280（镜 1、2）与 704×1248（镜 3–10）两种尺寸——合成前需要统一画幅尺寸避免跳边。',
      musicBrief: '浮夸电子登场曲 → 折扇脆响 → BGM 骤停半拍装逼定格 → 玻璃碎裂 → 纸张撕裂如雨 → 鲸鸣戛然而止全场死寂 → 尴尬蝉鸣 → 按钮咔哒黑屏。',
      soundLock: '台词短促有力、情绪外化；弹幕与屏幕字（「就这？」「开源」「下集预告」）一律剪映后期加，不让 AI 画屏幕小字。',
      audioStatusText: '04.音乐 暂无配音 wav（5 段台词待配音）',
      outputs: [],
      chars: [
        { id: 'doubao', name: '豆包', title: '红围巾直播担当', img: 'su-role-doubao.jpg', tags: ['棕色齐肩短发', '红针织围巾', '黑色排扣上衣', '自拍杆'], voice: '元气活泼女声 · 话最多冲最前', role: '开场冲锋直播 / 被打飞手机还在播', threeView: false },
        { id: 'qianwen', name: '千问', title: '摇扇书生 · 新中式', img: 'su-role-qianwen.jpg', tags: ['28岁男性', '深蓝新中式长衫马甲', '六瓣几何花结徽记', '白折扇蓝符文'], voice: '沉稳自负青年男声', role: '千卷书长龙 → 被拆成漫天纸屑', threeView: false },
        { id: 'xuanjing', name: '玄鲸', title: 'DeepSeek 拟人 · 高冷', img: 'su-role-xuanjing.jpg', tags: ['黑短发挑染深蓝', '银蓝瞳', '深蓝白科技长风衣', '蓝鲸徽记'], voice: '清冷低磁男声 · 语速从容', role: '蓝鲸数据流 → 碎鲸 → 结尾按下开源按钮', threeView: false },
        { id: 'taoshen', name: '陶绅', title: 'Claude 拟人 · 绅士', img: 'su-role-taoshen.jpg', tags: ['35岁绅士', '陶土橙长外套三件套', '白手套', '太阳纹徽记'], voice: '温和礼貌英伦腔男声', role: '全程鞠躬道歉，一边道歉一边秒杀', threeView: false },
        { id: 'shuangyao', name: '双曜', title: 'Gemini 拟人 · 双色', img: 'su-role-shuangyao.jpg', tags: ['半蓝半红双色发', '蓝红渐变机甲', '异色双瞳', '四色光环'], voice: '几乎不说话 · 冷酷合成感', role: '蓝红光影拆解一切花活', threeView: false },
        { id: 'linghuan', name: '灵环O', title: 'OpenAI 拟人 · 压阵', img: 'su-role-linghuan.jpg', tags: ['银白背头金瞳', '黑白金机甲西装', '悬浮金色六边形环'], voice: '极简低沉 · 只出一掌', role: '全程闭目养神，只抬一次眼、出一掌', threeView: false }
      ],
      sceneAsset: { name: '场景 · 巅峰竞技场', desc: '冷蓝霓虹环形巨幕、聚光灯、观众席虚化成光斑、大屏碎裂特效位', img: 'su-shot-1.jpg' },
      scriptText: '巅峰竞技场，国内三人组高调登场：豆包举着手机全程直播——「家人们，今天给海外模型上上强度！」千问摇扇轻笑：「我读过天下所有的书。」玄鲸压轴插兜，眼皮都懒得抬：「快点，我推理很便宜。」对面席位，灵环O闭目养神，双曜双色瞳孔同步转动，陶绅起身，礼貌鞠躬：「请多指教。」\n\n豆包率先冲锋，甩出「全能连招」，陶绅侧身让过，一根手指轻点她额头：「抱歉。」豆包原地转体三周半砸进大屏。\n\n千问折扇一挥，千卷书文化作长龙扑出，双曜蓝红光影交错，逐卷拆解，漫天纸屑落了千问一头。\n\n玄鲸瞳孔一凛，蓝鲸数据流全力爆发——灵环O终于抬眼，一掌按下，蓝鲸碎成光点，全场死寂。\n\n三人躺在坑里，豆包的手机还在直播，弹幕刷屏：「就这？」陶绅蹲下，礼貌伸手：「要不要考虑接入我们的 API？」黑暗里，玄鲸挣扎着抬手，按下一枚发光按钮——「开源」。\n\n（黑屏字幕：下一集：打不过？那就免费）',
      shots: suShots(),
      scriptCols: 'su'
    }
  };

  // ---------- 运行时状态 ----------
  // 文本创作门禁初始态：剧本与分镜脚本已定稿（来自项目文件）、分镜提示词为草稿待确认、角色提示词待生成
  const BASE_FLOW = { script: 'confirmed', charPrompts: 'todo', storyboard: 'confirmed', shotPrompts: 'draft' };
  const state = {
    projectId: '',
    view: 'fs-home',
    selectedShotIdx: 3,
    boardFilter: 'all',
    studioTab: 'video',
    expandPromptIdx: null,
    editShotLabel: null,
    generating: null,
    theme: 'light',
    skin: 'paper',
    showMetaphorDemo: false,
    mapSlots: [],
    shotRefs: [],
    shotRefsForLabel: '',
    projects: {}
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  BASE_PROJECTS_KEYS();

  function BASE_PROJECTS_KEYS() {
    // Deliberately empty: the bundled demo snapshots (xmas / su) are NOT loaded into state.projects.
    // A fresh launch waits for the user to select a real local folder and never offers fake projects.
  }

  function curP() { return state.projects[state.projectId]; }

  function statusMeta(st) {
    switch (st) {
      case 'approved': return { text: '已通过', cls: 'tag-green', dot: 'ok' };
      case 'review': return { text: '待审片', cls: 'tag-amber', dot: 'warn' };
      case 'trim': return { text: '需裁剪对轴', cls: 'tag-red', dot: 'err' };
      case 'missing': return { text: '待生成', cls: 'tag', dot: '' };
      default: return { text: '草稿', cls: 'tag', dot: '' };
    }
  }

  function findRole(pid, roleId) {
    const p = state.projects[pid];
    if (!p) return { name: roleId, short: roleId, img: '', id: roleId };
    return p.chars.find(function (c) { return c.id === roleId; }) || { name: roleId, short: roleId, img: '', id: roleId };
  }

  function initMapSlots(pid) {
    const p = state.projects[pid];
    if (p && p.external) {
      state.mapSlots = [];
      (p.chars || []).slice(0, 2).forEach(function (c, i) { if (c.img) state.mapSlots.push({ key: 'c' + i, roleId: c.id, kind: 'role', label: '角色 · ' + c.name, short: '角色', img: c.img }); });
      if (p.sceneAsset && p.sceneAsset.img) state.mapSlots.push({ key: 'sc', kind: 'scene', label: p.sceneAsset.name, short: '场景', img: p.sceneAsset.img });
      return;
    }
    if (pid === 'xmas') {
      state.mapSlots = [
        { key: 'rA', roleId: 'A', kind: 'role', label: '角色A（高马尾红裙）', short: '女孩', img: 'xmas-role-a.jpg' },
        { key: 'rB', roleId: 'B', kind: 'role', label: '角色B（薄荷兔女郎）', short: '女孩', img: 'xmas-role-b.jpg' },
        { key: 'sc', kind: 'scene', label: '场景 · 圣诞公寓', short: '房间', img: p.sceneAsset.img }
      ];
    } else {
      state.mapSlots = [
        { key: 'rDoubao', roleId: 'doubao', kind: 'role', label: '角色 · 豆包', short: '女孩', img: 'su-role-doubao.jpg' },
        { key: 'rTao', roleId: 'taoshen', kind: 'role', label: '角色 · 陶绅', short: '穿橙外套的男人', img: 'su-role-taoshen.jpg' },
        { key: 'sc', kind: 'scene', label: '场景 · 巅峰竞技场', short: '竞技场', img: p.sceneAsset.img }
      ];
    }
  }

  // ---------- Toast & 对话框工具 ----------
  const toastWrap = byId('toast-wrap');
  // Safe toast: dynamic text ALWAYS goes through textContent (never innerHTML).
  // Second arg accepts legacy icon name ('warn', 'info', 'check', 'spark'…) or an
  // options object { type: 'ok'|'info'|'warn', icon, durationMs, actionLabel, onAction, closable }.
  function toast(msg, iconOrOpts) {
    const opts = (iconOrOpts && typeof iconOrOpts === 'object') ? iconOrOpts : { icon: iconOrOpts };
    const rawIcon = String(opts.icon || opts.type || 'checkCircle');
    const type = opts.type || (rawIcon === 'warn' || rawIcon === 'warning' || rawIcon === 'error' ? 'warn' : (rawIcon === 'info' ? 'info' : 'ok'));
    const iconName = ({ warn: 'warn', warning: 'warn', error: 'warn', danger: 'warn', info: 'info', check: 'check' })[rawIcon] || rawIcon || 'checkCircle';
    while (toastWrap.children.length >= 2) toastWrap.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'warn' ? ' toast-warn' : type === 'info' ? ' toast-info' : '');
    el.setAttribute('role', type === 'warn' ? 'alert' : 'status');
    const icSpan = document.createElement('span');
    icSpan.className = 'toast-ic';
    icSpan.innerHTML = ic(iconName);
    const body = document.createElement('div');
    body.className = 'toast-msg';
    body.textContent = String(msg == null ? '' : msg);
    el.appendChild(icSpan);
    el.appendChild(body);
    let timer = null;
    const dismiss = function () {
      if (!el.parentNode) return;
      if (timer) clearTimeout(timer);
      el.style.opacity = '0';
      el.style.transition = 'opacity .2s';
      setTimeout(function () { el.remove(); }, 220);
    };
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'f7-toast-action-btn';
      btn.textContent = String(opts.actionLabel);
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
        try { opts.onAction(); } catch (err) {}
      });
      body.appendChild(document.createTextNode(' '));
      body.appendChild(btn);
    }
    if (type === 'warn' || opts.closable) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'f7-toast-close';
      closeBtn.setAttribute('aria-label', '关闭提示');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', function (e) { e.preventDefault(); dismiss(); });
      el.appendChild(closeBtn);
    }
    toastWrap.appendChild(el);
    const duration = typeof opts.durationMs === 'number' ? opts.durationMs : (type === 'warn' ? 8000 : 4200);
    if (duration > 0) timer = setTimeout(dismiss, duration);
  }

  // Unified in-workbench confirmation dialog (replaces native window.confirm in flow7).
  // Returns Promise<boolean>; resolves true only on the explicit confirm button.
  let workbenchConfirmActive = null;
  function workbenchConfirm(opts) {
    const o = (opts && typeof opts === 'object') ? opts : { message: String(opts == null ? '' : opts) };
    const msg = String(o.message || '');
    const dlg = byId('dlg-f7-confirm');
    if (!dlg || typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(msg));
    if (workbenchConfirmActive) {
      const prev = workbenchConfirmActive;
      workbenchConfirmActive = null;
      prev(false);
    }
    if (dlg.open) { try { dlg.close('cancel'); } catch (e) {} }
    byId('f7-confirm-title').textContent = o.title || '确认操作';
    byId('f7-confirm-body').textContent = msg;
    const iconWrap = byId('f7-confirm-icon');
    if (iconWrap) iconWrap.classList.toggle('is-danger', !!o.danger);
    const cancelBtn = byId('f7-confirm-cancel');
    const okBtn = byId('f7-confirm-ok');
    cancelBtn.textContent = o.cancelText || '取消';
    okBtn.textContent = o.confirmText || '确认';
    okBtn.className = o.danger ? 'btn f7-reset-confirm f7-confirm-ok' : 'btn btn-primary f7-confirm-ok';
    return new Promise(function (resolve) {
      const form = dlg.querySelector('form');
      let settled = false;
      const done = function (val) {
        if (settled) return;
        settled = true;
        dlg.removeEventListener('close', onClose);
        if (form) form.removeEventListener('submit', onSubmit);
        if (workbenchConfirmActive === cancelActive) workbenchConfirmActive = null;
        resolve(val);
      };
      const onClose = function () { done(dlg.returnValue === 'confirm'); };
      const onSubmit = function (e) {
        if (!e.submitter) return;
        e.preventDefault();
        const ok = e.submitter.value === 'confirm';
        try { dlg.close(ok ? 'confirm' : 'cancel'); } catch (err) {}
        done(ok);
      };
      const cancelActive = function (val) {
        done(val);
        if (dlg.open) { try { dlg.close('cancel'); } catch (e) {} }
      };
      workbenchConfirmActive = cancelActive;
      dlg.addEventListener('close', onClose);
      if (form) form.addEventListener('submit', onSubmit);
      dlg.returnValue = '';
      try {
        dlg.showModal();
        cancelBtn.focus();
      } catch (e) {
        done(window.confirm(msg));
      }
    });
  }

  // Friendly error translation layer (A-17 / S-09 / S-10): translate network & HTTP
  // status strings, strip internal identifiers (ctx.llm) and never expose model-format
  // prompt feedback (cutPlan/scriptText instructions) to creators.
  function friendlyErrorText(raw) {
    let s = String(raw == null ? '' : (raw && raw.message ? raw.message : raw)).trim();
    if (!s) return '操作未完成，请稍后重试';
    if (/failed to fetch|fetch failed|networkerror|network request failed|load failed/i.test(s)) {
      return '网络连接中断，未能连上模型服务，请检查网络或稍后重试';
    }
    if (/模型两次输出均未通过格式校验|缺少切镜判断 cutPlan/.test(s)) {
      return '模型连续两次生成的格式都不符合要求，原有内容已保留。请直接重试一次，或在插件设置中更换模型。';
    }
    const known = {
      'rootDir / fileKey 必填': '缺少项目目录或目标文件参数，请刷新页面后重试',
      'content 或 payload 必填': '缺少要保存的文件内容，请重试',
      'payload too large': '提交内容过大，请精简后重试',
      'invalid JSON body': '请求数据格式无效，请重试',
      'method not allowed': '该接口不支持当前请求方式，请刷新页面后重试'
    };
    if (known[s]) return known[s];
    if (s === 'not found') return '未找到对应的文件或资源（可能已被移动或删除）';
    s = s.replace(/DSH 模型服务（ctx\.llm）不可用，请确认已在 DSH 中配置模型。?/g, '模型服务暂不可用，请确认已在 DSH 中配置可用模型。').replace(/DSH 模型服务（ctx\.llm）不可用/g, '模型服务暂不可用').replace(/（ctx\.llm）/g, '');
    if (/<\/?(html|head|body|pre)[\s>]/i.test(s)) {
      const st = s.match(/HTTP\s*(\d{3})/i);
      s = st ? ('HTTP ' + st[1]) : '模型服务返回了无法识别的响应';
    }
    const httpMap = {
      '400': '请求参数有误，请检查输入内容',
      '401': '模型服务鉴权未通过，请检查模型密钥配置',
      '403': '模型服务拒绝访问，请检查模型权限或额度',
      '404': '请求的模型或资源不存在，请检查模型配置',
      '413': '提交内容过大，请精简后重试',
      '429': '模型请求过于频繁，请稍等片刻再重试',
      '500': '模型服务内部错误，请稍后重试或检查模型配置',
      '502': '模型服务网关异常，请稍后重试或检查模型配置',
      '503': '模型服务暂不可用，请稍后重试或确认模型服务已启动',
      '504': '模型服务响应超时，请稍后重试或精简输入'
    };
    s = s.replace(/HTTP\s*(\d{3})(?:\s+[A-Za-z ]{2,30})?/gi, function (full, code) {
      return httpMap[code] || ('请求未完成（状态码 ' + code + '）');
    });
    // Avoid awkward double colons like "失败：模型服务不可用：fetch failed"
    s = s.replace(/(失败|错误)：([^：。；\n]{2,18})：/g, function (m, p1, mid) {
      return /[一-龥]/.test(mid) ? (p1 + '（' + mid + '）：') : m;
    });
    s = s.replace(/：{2,}/g, '：').replace(/。{2,}/g, '。');
    return s;
  }

  function openDialog(id) {
    const d = byId(id);
    if (d && !d.open) d.showModal();
  }
  function closeDialog(id) {
    const d = byId(id);
    if (d && d.open) d.close();
  }

  root.querySelectorAll('[data-close-dlg]').forEach(function (btn) {
    btn.addEventListener('click', function () { closeDialog(btn.getAttribute('data-close-dlg')); });
  });
  root.querySelectorAll('dialog').forEach(function (d) {
    d.addEventListener('click', function (e) {
      if (e.target === d) d.close();
    });
    d.addEventListener('close', function () {
      const v = d.querySelector('video');
      if (v) { v.pause(); }
    });
  });

  // ---------- 顶部骨架 & 流水线 & 子导航 ----------
  const VIEWS = [
    { id: 'fs-home', name: '继续创作', icon: 'home' },
    { id: 'fs-script', name: '剧本', icon: 'script' },
    { id: 'fs-char', name: '角色', icon: 'users' },
    { id: 'fs-storyboard', name: '脚本', icon: 'board' },
    { id: 'fs-keyframe', name: '关键帧', icon: 'image' },
    { id: 'fs-shot', name: '分镜', icon: 'film' },
    { id: 'fs-sound', name: '声音', icon: 'audio' },
    { id: 'fs-final', name: '成品', icon: 'clapper' }
  ];

  function renderChrome() {
    root.setAttribute('data-skin', state.skin || 'paper');

    const p = curP();
    syncProjectSelectOptions();
    const __vsProjSel = byId('project-select');
    __vsProjSel.value = state.projects[state.projectId] ? state.projectId : '';
    // Outer workspace active (not a project option): show its explicit placeholder.
    if (__vsProjSel.value !== state.projectId) __vsProjSel.value = '';

  }

  // ---------- 渲染分发 ----------
  let renderTimer = null;
  function renderAll(opts) {
    if (root.__vsDestroyed) return;
    const options = opts || {};
    const el = byId('content');
    const prevTop = el.scrollTop;
    state.view = flow7NormalizeView(state.view);
    if (!curP()) { renderWorkspaceEmpty(); return; }
    renderChrome();
    el.innerHTML = renderFlow7View(state.view);
    pauseInlineVideos();
    enhanceClickableMedia();
    if (state.focusAfterRender) {
      const t = byId(state.focusAfterRender);
      state.focusAfterRender = null;
      el.scrollTop = prevTop;
      if (t) {
        const delta = t.getBoundingClientRect().top - el.getBoundingClientRect().top - 10;
        el.scrollTo({ top: Math.max(0, el.scrollTop + delta), behavior: 'smooth' });
        t.classList.remove('hl-flash');
        void t.offsetWidth;
        t.classList.add('hl-flash');
      }
    } else if (options.resetScroll) {
      el.scrollTop = 0;
    } else {
      el.scrollTop = prevTop;
    }
    renderSkinExtras();
    if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
  }

  // ---------- 视图 1：分镜总看板 ----------
  // ---------- 视图 2：剧本与分镜 ----------
  function buildImagePrompt(p, s) {
    if (p.external) {
      const roleTxt = (s.roles || []).map(function (r) { return findRole(p.id, r).name; }).join('、');
      return (s.shotSize || '') + (roleTxt ? '，' + roleTxt : '') + '，' + s.desc + '，' + (p.styleTags || []).slice(0, 4).join('，') + (p.targetAspect ? '，' + p.targetAspect + ' 画幅' : '');
    }
    const roleNames = s.roles.map(function (r) { return findRole(p.id, r).name; }).join('、');
    const firstRole = s.roles.length ? findRole(p.id, s.roles[0]).name : '角色';
    const styleStr = p.styleTags.slice(0, 4).join('，');
    if (p.id === 'xmas') {
      return s.shotSize + '，' + p.sceneAsset.name.replace('场景 · ', '') + '，' +
        (s.roles.length > 1 ? '图一的' + '女孩与参考角色同框' : '图一的女孩（' + firstRole + '）') +
        '，' + s.desc.split('，').slice(0, 2).join('，').replace(/[A-D]/g, firstRole) +
        '，暖黄色侧逆光照亮发丝，' + styleStr + '，' + (p.targetAspect === '16:9' ? '16:9 横向画幅' : '9:16 竖向画幅');
    }
    return s.shotSize + '，巅峰竞技场聚光灯与冷蓝霓虹下，' + roleNames.replace(/豆包/g, '图一的角色') +
      '，' + s.desc + '，' + styleStr + '，' + p.targetAspect + ' 画幅，角色外观严格参考图。';
  }

  function buildMotionPrompt(s) {
    return s.camera + '，' + s.desc
      .replace(/穿[^\uff0c\uff1b\u3002]*?[，\u3002]/g, '')
      .slice(0, 58) + '；保持人物造型与背景陈设不变，动作自然流畅。';
  }

  // ---------- 文本创作流程：状态、生成与门禁 ----------
  function flowOf(p) { return p.flow; }

  function flowMeta(st) {
    if (st === 'confirmed') return { text: '已定稿', cls: 'tag-green' };
    if (st === 'draft') return { text: '草稿待确认', cls: 'tag-amber' };
    return { text: '待生成', cls: 'tag' };
  }

  function buildCharPrompts(p) {
    const map = {};
    p.chars.forEach(function (c) {
      map[c.id] = '全身照，纯白色背景，正面站立，无阴影；' + c.name + '（' + c.title + '）：' + c.tags.join('、') +
        '；画幅 ' + p.targetAspect + '，' + p.styleTags.join('，');
    });
    return map;
  }

  function buildShotPrompts(p) {
    const map = {};
    p.shots.forEach(function (s) {
      map[s.label] = { img: buildImagePrompt(p, s), vid: buildMotionPrompt(s) };
    });
    return map;
  }

  function resetFlow(p) {
    p.flow = clone(BASE_FLOW);
    p.charPrompts = buildCharPrompts(p);
    p.shotPrompts = buildShotPrompts(p);
  }

  function polishScriptText(text) {
    let t = String(text || '').replace(/\r\n/g, '\n').trim();
    t = t.replace(/\s*(?=\d+\s*[—\-–~]\s*\d+\s*秒[：:])/g, '\n\n');
    t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
    return t;
  }

  function simGenerate(kind) {
    const p = curP();
    const f = flowOf(p);
    if (state.generating) return;
    if (kind === 'step2') {
      if (f.script !== 'confirmed') { toast('请先确认剧本定稿，再一键生成角色提示词 + 分镜脚本', 'warn'); return; }
      state.generating = 'step2';
      renderAll();
      setTimeout(function () {
        state.generating = null;
        if (curP() !== p) { renderAll(); return; }
        p.charPrompts = buildCharPrompts(p);
        if (!p.external) p.shots = clone(p.initialShots);
        p.shotPrompts = p.external ? buildShotPrompts(p) : {};
        f.charPrompts = 'draft';
        if (!p.external) f.storyboard = 'draft';
        f.shotPrompts = p.external ? 'draft' : 'todo';
        state.expandPromptIdx = null;
        state.editShotLabel = null;
        toast('已用本地模板生成草稿：<b>角色提示词</b>（' + p.chars.length + ' 个角色）+ <b>分镜脚本</b>（' + p.shots.length + ' 镜）。请分别检查后确认定稿。', 'spark');
        renderAll();
      }, 900);
    } else if (kind === 'step3') {
      if (f.storyboard !== 'confirmed') { toast('请先确认分镜脚本定稿，再一键生成分镜提示词', 'warn'); return; }
      state.generating = 'step3';
      renderAll();
      setTimeout(function () {
        state.generating = null;
        if (curP() !== p) { renderAll(); return; }
        p.shotPrompts = buildShotPrompts(p);
        f.shotPrompts = 'draft';
        toast('已用本地模板生成草稿：<b>分镜提示词</b>（' + p.shots.length + ' 镜 × 生图/视频两段）。请逐镜检查后确认定稿。', 'spark');
        renderAll();
      }, 900);
    }
  }

  function splitShotAt(idx) {
    const p = curP();
    if (flowOf(p).storyboard !== 'draft') return;
    const s = p.shots[idx];
    if (!s) return;
    if (String(s.label).indexOf('-') !== -1) {
      toast('这一镜已经是子镜头了（不再继续往下拆）', 'info');
      return;
    }
    const text = s.desc || '';
    const segs = text.split(/[，；。]/).filter(Boolean);
    let d1 = text, d2 = '';
    if (segs.length >= 2) {
      const half = Math.ceil(segs.length / 2);
      d1 = segs.slice(0, half).join('，');
      d2 = segs.slice(half).join('，');
    } else {
      const mid = Math.max(8, Math.floor(text.length / 2));
      d1 = text.slice(0, mid); d2 = text.slice(mid);
    }
    const dur1 = Math.max(2, Math.ceil(s.dur / 2));
    const dur2 = Math.max(2, s.dur - dur1);
    const baseLabel = s.label;
    const a = Object.assign({}, s, {
      label: baseLabel + '-1', dur: dur1, desc: d1 + '（拆镜 1/2）', transition: '硬切（同场景拆镜直连）',
      actualDur: s.actualDur ? +(s.actualDur * (dur1 / s.dur)).toFixed(2) : null,
      note: '由原镜头 ' + baseLabel + ' 拆出：前半段保留原素材可剪辑部分。'
    });
    const b = Object.assign({}, s, {
      label: baseLabel + '-2', num: s.num, dur: dur2, desc: (d2 || d1) + '（拆镜 2/2）', mode: 'first',
      actualDur: null, res: s.res, poster: '', video: '', status: 'missing', credits: 0, versions: 0,
      note: '由原镜头 ' + baseLabel + ' 拆出的新镜头：待补齐素材。'
    });
    p.shots.splice(idx, 1, a, b);
    state.expandPromptIdx = null;
    state.editShotLabel = null;
    toast('已把镜头 ' + baseLabel + ' 拆成 <b>' + a.label + '</b> 和 <b>' + b.label + '</b>（分镜脚本草稿）', 'film');
    renderAll();
  }

  function addShotToStoryboard() {
    const p = curP();
    if (flowOf(p).storyboard !== 'draft') return;
    const maxNum = p.shots.reduce(function (m, s) { return Math.max(m, Number(s.num) || 0); }, 0);
    const label = String(maxNum + 1);
    p.shots.push({
      label: label, num: maxNum + 1, dur: 4, shotSize: '中景', camera: '固定', mode: 'first', roles: [],
      status: 'missing', versions: 0, credits: 0, actualDur: null, res: '待定', transition: '硬切',
      desc: '（新镜头）请填写画面内容与角色动作', line: '无对白', sound: '（待填写）', poster: '', video: ''
    });
    state.editShotLabel = label;
    state.expandPromptIdx = null;
    toast('已新增镜头 ' + label + '（草稿）', 'film');
    renderAll();
  }

  // ---------- 视图 3：角色与资产库 ----------
  // ---------- 视图 4：关键帧与片段（只读素材浏览） ----------
  // ---------- 视图 5：声音与成片（只读） ----------
  function bindContentHoverPlay() {}

  // ---------- 全局事件委托 ----------
  root.addEventListener('click', function (e) {
    const railBtn = e.target.closest('.rail-item');
    if (railBtn) {
      const r = railBtn.getAttribute('data-rail');
      if (r === 'chat') {
        toast('在真实插件里，点击这里执行 ctx.layout.selectPanel(null) 切回 DSH 对话页。', 'info');
      } else if (r === 'plugins') {
        toast('这是 DSH 自带的「插件管理」页位置（原型未展开）。本插件通过 plugin_manager install_bundle 安装后会出现在那里。', 'info');
      }
      return;
    }

    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-act');
    const p = curP();

    switch (act) {
      case 'nav-view': {
        state.view = btn.getAttribute('data-view');
        state.focusAfterRender = null;
        renderAll({ resetScroll: true });
        break;
      }
      case 'open-shot': {
        state.selectedShotIdx = Number(btn.getAttribute('data-idx')) || 0;
        state.view = 'studio';
        renderAll({ resetScroll: true });
        break;
      }
      case 'select-shot': {
        state.selectedShotIdx = Number(btn.getAttribute('data-idx')) || 0;
        renderAll();
        break;
      }
      case 'goto-script': {
        state.view = 'script';
        state.scriptFocus = 'sec-storyboard';
        state.focusAfterRender = 'sec-storyboard';
        renderAll({ resetScroll: true });
        break;
      }
      case 'prev-shot': state.selectedShotIdx = Math.max(0, state.selectedShotIdx - 1); renderAll({ resetScroll: true }); break;
      case 'next-shot': state.selectedShotIdx = Math.min(p.shots.length - 1, state.selectedShotIdx + 1); renderAll({ resetScroll: true }); break;
      case 'studio-tab': state.studioTab = btn.getAttribute('data-tab'); renderAll(); break;
      case 'goto-assets-aspect': state.view = 'assets'; state.focusAfterRender = 'sec-style'; renderAll(); break;
      case 'goto-compose': state.view = 'compose'; state.focusAfterRender = 'sec-timeline'; renderAll(); break;
      case 'play-shot-media': {
        const idx = Number(btn.getAttribute('data-idx'));
        const s = p.shots[idx];
        if (s && s.video) openVideoModal(s);
        else if (s && (s.poster || s.kfFirst || s.kfLast)) openImagePreview(mediaUrl(s.poster || s.kfFirst || s.kfLast), '镜头' + s.label + ' · 封面图');
        else toast('这一镜暂无图片或视频素材。', 'info');
        break;
      }
      case 'open-shot-modal':
      case 'play-shot-video': {
        const s = p.shots[Number(btn.getAttribute('data-idx'))];
        if (s && s.video) openVideoModal(s);
        else if (s && (s.poster || s.kfFirst || s.kfLast)) openImagePreview(mediaUrl(s.poster || s.kfFirst || s.kfLast), '镜头' + s.label + ' · 封面图');
        break;
      }
      case 'preview-img': {
        openImagePreview(btn.getAttribute('data-src'), btn.getAttribute('data-title'));
        break;
      }
      case 'reset-demo': {
        p.shots = clone(p.initialShots);
        p.scriptText = p.initialScriptText;
        resetFlow(p);
        state.expandPromptIdx = null;
        state.editShotLabel = null;
        state.showMetaphorDemo = false;
        state.boardFilter = 'all';
        toast('当前项目已恢复到初始文本（不改动你的真实文件）', 'refresh');
        renderAll();
        break;
      }
      case 'tbl-cols': state.scriptColsOverride = btn.getAttribute('data-cols'); renderAll(); break;
      case 'toggle-prompt': {
        const lb = btn.getAttribute('data-label');
        state.expandPromptIdx = state.expandPromptIdx === lb ? null : lb;
        renderAll();
        const row = root.querySelector('[data-shot-row="' + lb + '"]');
        if (row) row.scrollIntoView({ block: 'nearest' });
        break;
      }
      case 'metaphor-demo': state.showMetaphorDemo = !state.showMetaphorDemo; state.focusAfterRender = 'sec-script'; renderAll(); break;
      case 'gen-cast-storyboard': simGenerate('step2'); break;
      case 'gen-shot-prompts': simGenerate('step3'); break;
      case 'unlock-script': {
        if (flowOf(p).script !== 'confirmed') break;
        flowOf(p).script = 'draft';
        state.showMetaphorDemo = false;
        renderAll();
        break;
      }
      case 'confirm-script': {
        const f = flowOf(p);
        if (f.script !== 'draft') break;
        if (!String(p.scriptText || '').trim()) { toast('剧本内容为空，请先填写剧本再确认定稿', 'warn'); break; }
        f.script = 'confirmed';
        toast('剧本已确认定稿并锁定；第 2 步「一键生成角色提示词 + 分镜脚本」已解锁', 'checkCircle');
        renderAll();
        break;
      }
      case 'polish-script': {
        const f = flowOf(p);
        if (f.script !== 'draft') break;
        p.scriptText = polishScriptText(p.scriptText);
        renderAll();
        toast('本地润色（模板）：已整理段落与标点，草稿已更新', 'spark');
        break;
      }
      case 'unlock-storyboard': {
        if (flowOf(p).storyboard !== 'confirmed') break;
        flowOf(p).storyboard = 'draft';
        state.editShotLabel = null;
        renderAll();
        break;
      }
      case 'confirm-storyboard': {
        const f = flowOf(p);
        if (f.storyboard !== 'draft') break;
        f.storyboard = 'confirmed';
        state.editShotLabel = null;
        toast('分镜脚本已确认定稿并锁定；第 3 步「一键生成分镜提示词」已解锁', 'checkCircle');
        renderAll();
        break;
      }
      case 'add-shot': addShotToStoryboard(); break;
      case 'del-shot': {
        const f = flowOf(p);
        if (f.storyboard !== 'draft') break;
        const idx = Number(btn.getAttribute('data-idx'));
        if (p.shots.length <= 1) { toast('至少保留 1 个镜头', 'warn'); break; }
        const removed = p.shots.splice(idx, 1)[0];
        if (state.editShotLabel === removed.label) state.editShotLabel = null;
        if (state.expandPromptIdx === removed.label) state.expandPromptIdx = null;
        if (state.selectedShotIdx >= p.shots.length) state.selectedShotIdx = Math.max(0, p.shots.length - 1);
        toast('已从分镜脚本草稿删除镜头 ' + removed.label, 'refresh');
        renderAll();
        break;
      }
      case 'split-shot': splitShotAt(Number(btn.getAttribute('data-idx'))); break;
      case 'edit-shot': {
        if (flowOf(p).storyboard !== 'draft') break;
        const lb = btn.getAttribute('data-label');
        state.editShotLabel = state.editShotLabel === lb ? null : lb;
        renderAll();
        const row = root.querySelector('[data-shot-row="' + lb + '"]');
        if (row) row.scrollIntoView({ block: 'nearest' });
        break;
      }
      case 'unlock-char-prompts': {
        if (flowOf(p).charPrompts !== 'confirmed') break;
        flowOf(p).charPrompts = 'draft';
        renderAll();
        break;
      }
      case 'confirm-char-prompts': {
        const f = flowOf(p);
        if (f.charPrompts !== 'draft') break;
        f.charPrompts = 'confirmed';
        toast('角色提示词已确认定稿并锁定', 'checkCircle');
        renderAll();
        break;
      }
      case 'unlock-shot-prompts': {
        if (flowOf(p).shotPrompts !== 'confirmed') break;
        flowOf(p).shotPrompts = 'draft';
        renderAll();
        break;
      }
      case 'confirm-shot-prompts': {
        const f = flowOf(p);
        if (f.shotPrompts !== 'draft') break;
        f.shotPrompts = 'confirmed';
        toast('分镜提示词已确认定稿并锁定', 'checkCircle');
        renderAll();
        break;
      }
      case 'export-md': exportMarkdown(); break;
      case 'set-filter': {
        state.boardFilter = btn.getAttribute('data-filter') || 'all';
        state.view = 'board';
        renderAll();
        break;
      }
      case 'folder-native-pick': runNativeFolderPick(btn); break;
      case 'start-dream': openDreamDialog(); break;
      case 'play-output': playOutputVideo(btn.getAttribute('data-src') || '', btn.getAttribute('data-title') || '成片预览'); break;
      default: break;
    }
  });

  // 下拉与输入变更
  root.addEventListener('change', function (e) {
    const t = e.target;
    if (t.id === 'project-select') {
      if (!t.value) return;
      state.projectId = t.value;
      if (vsIsLocalProject(t.value) && !vsIsWorkspaceContainer(t.value)) state.lastLocalProjectId = t.value;
      state.selectedShotIdx = Math.min(3, Math.max(0, (curP().shots || []).length - 1));
      state.boardFilter = 'all';
      state.expandPromptIdx = null;
      state.editShotLabel = null;
      state.showMetaphorDemo = false;
      state.mapSlots = [];
      initMapSlots(t.value);
      state.scriptColsOverride = null;
      state.view = 'fs-home';
      renderAll({ resetScroll: true });
      toast((curP().external ? '已切换到本地项目「' + curP().name + '」（素材来自 ' + curP().dir + '，只读）' : '已切换到「' + curP().name + '」——内置自真实项目目录的只读快照'), 'folder');
      return;
    }
    if (t.id === 'board-filter') {
      state.boardFilter = t.value;
      renderAll();
      return;
    }
    if (t.id === 'studio-shot-jump') {
      state.selectedShotIdx = Number(t.value);
      renderAll();
      return;
    }
    const ch = t.getAttribute('data-change');
    if (ch === 'shot-mode') {
      const cp = curP();
      if (flowOf(cp).storyboard !== 'draft') return;
      const s = cp.shots[Number(t.getAttribute('data-idx'))];
      if (s) { s.mode = t.value; renderAll(); }
      return;
    }
    if (t.hasAttribute && t.hasAttribute('data-edit-shot')) {
      const cp = curP();
      if (flowOf(cp).storyboard !== 'draft') return;
      const idx = Number(t.getAttribute('data-edit-shot'));
      const field = t.getAttribute('data-edit-field');
      const shot = cp.shots[idx];
      if (!shot) return;
      if (field === 'dur') {
        const n = Number(t.value);
        shot.dur = (isFinite(n) && n > 0) ? n : shot.dur;
      } else {
        shot[field] = t.value;
      }
      // 这里不整页重绘：避免失焦销毁正在编辑的相邻输入框；收起编辑或确认定稿时统一刷新
      return;
    }
  });

  // 文本编辑（草稿态实时写回项目数据，不整页重绘以保持焦点）
  root.addEventListener('input', function (e) {
    const t = e.target;
    const cp = curP();
    if (t.id === 'script-editor') {
      if (flowOf(cp).script === 'draft') cp.scriptText = t.value;
      return;
    }
    if (t.hasAttribute && t.hasAttribute('data-char-prompt')) {
      if (flowOf(cp).charPrompts === 'draft') {
        if (!cp.charPrompts) cp.charPrompts = {};
        cp.charPrompts[t.getAttribute('data-char-prompt')] = t.value;
      }
      return;
    }
    if (t.hasAttribute && t.hasAttribute('data-shot-prompt')) {
      if (flowOf(cp).shotPrompts === 'draft') {
        const lb = t.getAttribute('data-shot-prompt');
        const kind = t.getAttribute('data-kind');
        if (!cp.shotPrompts) cp.shotPrompts = {};
        if (!cp.shotPrompts[lb]) cp.shotPrompts[lb] = { img: '', vid: '' };
        cp.shotPrompts[lb][kind] = t.value;
      }
      return;
    }
  });

  function pauseInlineVideos() {
    Array.prototype.forEach.call(root.querySelectorAll('video.media-video, .cand-media video'), function (v) {
      if (!v.paused) v.pause();
    });
    Array.prototype.forEach.call(root.querySelectorAll('.playing'), function (el) { el.classList.remove('playing'); });
  }

  function openVideoUrl(src, title, metaHtml, posterSrc, fallbackSrc) {
    if (!src) return;
    pauseInlineVideos();
    const imgDlg = byId('dlg-image');
    if (imgDlg && imgDlg.open) imgDlg.close();
    const dlg = byId('dlg-video');
    const v = byId('dlg-video-el');
    if (!dlg || !v) return;
    v.pause();
    v.onerror = null;
    v.controls = true;
    if (!dlg.__vsFsGuard) {
      dlg.__vsFsGuard = true;
      dlg.addEventListener('close', function () {
        try { const fsEl = (root.getRootNode && root.getRootNode().fullscreenElement) || document.fullscreenElement; if (fsEl && typeof document.exitFullscreen === 'function') document.exitFullscreen().catch(function () {}); } catch (e) {}
        try { v.pause(); } catch (e) {}
      });
    }
    v.muted = false;
    v.defaultMuted = false;
    v.removeAttribute('muted');
    try { v.volume = 1; } catch (e) {}
    if (posterSrc) v.poster = posterSrc; else v.removeAttribute('poster');
    byId('dlg-video-title').textContent = title || '视频预览';
    byId('dlg-video-meta').innerHTML = metaHtml || '';
    const playNow = function () {
      if (root.__vsDestroyed) return;
      try { v.muted = false; v.volume = 1; } catch (e) {}
      const p = v.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    };
    if (fallbackSrc && fallbackSrc !== src) {
      v.onerror = function () {
        v.onerror = null;
        byId('dlg-video-meta').innerHTML = '<span>项目目录里的原片暂不可读，已回退到内置预览片段（内置预览片段本身无音轨）。</span>';
        v.poster = '';
        v.src = fallbackSrc;
        playNow();
      };
    }
    v.src = src;
    if (!dlg.open) openDialog('dlg-video');
    playNow();
  }

  function openVideoModal(shot) {
    if (!shot || !shot.video) {
      if (shot && shot.poster) openImagePreview(mediaUrl(shot.poster), '镜头' + shot.label + ' · 封面图');
      return;
    }
    const p = curP();
    const num = Number(shot.num || shot.label);
    const fallback = mediaUrl(shot.video);
    const isExternal = !!(p && p.external) || String(shot.video).indexOf('/folder-media/') !== -1;
    let src = fallback;
    let isOrig = false;
    if (!isExternal && Number.isInteger(num) && num > 0) {
      src = '/video-workbench/original-video/' + encodeURIComponent(p.id) + '/' + num;
      isOrig = true;
    }
    const meta = '实测时长 <b>' + (shot.actualDur ? shot.actualDur.toFixed(2) + 's' : '—') + '</b> · 分辨率 <b>' + esc(shot.res || '—') + '</b>' +
      '<br><span>播放器已开启声音（非静音）· 用播放器控制栏暂停 / 调音量，双击画面可全屏</span>';
    openVideoUrl(src, '镜头 ' + shot.label + ' · 原速预览', meta, shot.poster ? mediaUrl(shot.poster) : '', isOrig ? fallback : '');
  }

  function bindImageLightbox(dlg, stage, img) {
    let mode = 'fit', zoom = 1, baseScale = 1, drag = null;
    function computeFit() {
      const availW = Math.max(80, stage.clientWidth - 28);
      const availH = Math.max(80, stage.clientHeight - 28);
      if (!img.naturalWidth || !img.naturalHeight) return 1;
      return Math.min(availW / img.naturalWidth, availH / img.naturalHeight, 1);
    }
    function apply() {
      if (!img.naturalWidth || !stage.clientWidth || !stage.clientHeight) return;
      if (mode === 'fit') { baseScale = computeFit(); zoom = 1; }
      img.style.width = Math.max(24, Math.round(img.naturalWidth * baseScale * zoom)) + 'px';
      img.style.height = 'auto';
      const pct = byId('dlg-image-zoom-pct');
      if (pct) pct.textContent = Math.round(baseScale * zoom * 100) + '%';
    }
    function reset() { mode = 'fit'; zoom = 1; stage.scrollLeft = 0; stage.scrollTop = 0; apply(); }
    function setZoom(next) {
      const clamped = Math.min(12, Math.max(0.1, next));
      if (mode === 'custom') { zoom = clamped; } else { baseScale = computeFit(); zoom = clamped; }
      mode = 'custom';
      apply();
    }
    function zoomIn() { setZoom(zoom * 1.25); }
    function zoomOut() { setZoom(zoom / 1.25); }
    dlg.__lbApply = apply;
    dlg.__lbReset = reset;
    img.addEventListener('load', apply);
    Array.prototype.forEach.call(dlg.querySelectorAll('[data-img-zoom]'), function (b) {
      b.addEventListener('click', function () {
        const k = b.getAttribute('data-img-zoom');
        if (k === 'in') zoomIn();
        else if (k === 'out') zoomOut();
        else if (k === 'orig') { const fs = computeFit(); baseScale = fs; mode = 'custom'; zoom = 1 / (fs || 1); apply(); }
        else reset();
      });
    });
    stage.addEventListener('wheel', function (e) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });
    dlg.addEventListener('keydown', function (e) {
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomIn(); }
      else if (e.key === '-') { e.preventDefault(); zoomOut(); }
      else if (e.key === '0') { e.preventDefault(); reset(); }
    });
    img.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      drag = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop };
      try { img.setPointerCapture(e.pointerId); } catch (err) {}
    });
    img.addEventListener('pointermove', function (e) {
      if (!drag) return;
      stage.scrollLeft = drag.left - (e.clientX - drag.x);
      stage.scrollTop = drag.top - (e.clientY - drag.y);
    });
    const endDrag = function () { drag = null; };
    img.addEventListener('pointerup', endDrag);
    img.addEventListener('pointercancel', endDrag);
    const onWinResize = function () { if (dlg.open && mode === 'fit') apply(); };
    window.addEventListener('resize', onWinResize);
    root.__vsCleanups = root.__vsCleanups || [];
    root.__vsCleanups.push(function () { window.removeEventListener('resize', onWinResize); });
    dlg.__lbBound = true;
  }

  function openImagePreview(src, title) {
    const url = mediaUrl(src);
    if (!url) return;
    pauseInlineVideos();
    const vd = byId('dlg-video');
    const vv = byId('dlg-video-el');
    if (vv) { vv.pause(); vv.onerror = null; vv.removeAttribute('src'); try { vv.load(); } catch (e) {} }
    if (vd && vd.open) vd.close();
    const dlg = byId('dlg-image');
    const img = byId('dlg-image-el');
    const stage = byId('dlg-image-stage');
    if (!dlg || !img || !stage) return;
    if (!dlg.__lbBound) bindImageLightbox(dlg, stage, img);
    byId('dlg-image-title').textContent = title || '图片预览';
    img.style.width = '';
    img.src = url;
    if (!dlg.open) openDialog('dlg-image');
    dlg.__lbReset();
    requestAnimationFrame(function () { if (dlg.open) dlg.__lbApply(); });
  }

  function markZoomable(el, src, title) {
    if (!el || !src) return;
    el.setAttribute('data-act', 'preview-img');
    el.setAttribute('data-src', src);
    el.setAttribute('data-title', title || '图片预览');
    el.setAttribute('title', '点击放大查看图片');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.classList.add('is-zoomable');
  }
  function enhanceClickableMedia() {
    const scope = byId('content');
    if (scope) {
      Array.prototype.forEach.call(scope.querySelectorAll('img'), function (img) {
        if (img.classList.contains('media-blur')) return;
        if (img.closest('.cand-media, .shot-media, .hero-media, .hw-polaroid')) return;
        const src = img.getAttribute('src');
        if (!src) return;
        const box = img.closest('.char-img-wrap, .ff-frame');
        if (box) { markZoomable(box, src, img.getAttribute('alt')); return; }
        const actEl = img.closest('[data-act]');
        if (actEl && actEl !== img) return;
        if (img.getAttribute('data-act') !== 'preview-img') markZoomable(img, src, img.getAttribute('alt'));
      });
    }
    Array.prototype.forEach.call(root.querySelectorAll('.vs-journal-notes .hw-polaroid'), function (pol) {
      const im = pol.querySelector('img');
      if (im) markZoomable(pol, im.getAttribute('src'), im.getAttribute('alt') || '定妆参考');
    });
  }
  function exportMarkdown() {
    const p = curP();
    const isXmasCols = state.scriptColsOverride ? state.scriptColsOverride === 'xmas' : p.scriptCols === 'xmas';
    let md = '# ' + p.name + ' · 分镜脚本\n\n';
    if (isXmasCols) {
      md += '| 镜号 | 建议秒数 | 景别与运镜：画面与角色动作：转场 | 音乐与音效 |\n|---|---|---|---|\n';
      p.shots.forEach(function (s) {
        md += '| **' + s.label + '** | ' + s.dur + '秒 | **景别与运镜：**' + s.shotSize + '，' + s.camera + '。**画面与角色动作：**' + s.desc + '。**转场：**' + s.transition + ' | ' + s.sound + '（' + s.line + '） |\n';
      });
    } else {
      md += '| 镜号 | 景别 | 运镜 | 时长 | 画面内容 | 台词 | 声音设计 |\n|---|---|---|---|---|---|---|\n';
      p.shots.forEach(function (s) {
        md += '| ' + s.label + ' | ' + s.shotSize + ' | ' + s.camera + ' | ' + s.dur + 's | ' + s.desc + ' | ' + s.line + ' | ' + s.sound + ' |\n';
      });
    }
    md += '\n> 由「造梦工厂 · AI 视频制作看板」DSH 插件导出。\n';
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '分镜脚本-' + p.name.replace(/[《》（）]/g, '') + '.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('已用浏览器下载真实的 .md 文件——表格列格式与你现有项目完全一致', 'download');
  }

  root.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      const zt = e.target && e.target.closest ? e.target.closest('[data-act][tabindex="0"]') : null;
      if (zt && zt.tagName !== 'BUTTON') { e.preventDefault(); zt.click(); }
    }
  });

  // ---------- 顶部按钮事件 ----------

  // ---------- DSH plugin: three skins (chooser is in DSH plugin settings) ----------
  const SKINS = [
    { id: 'paper', name: '晨光纸白', en: 'Luminous Light', tone: '浅色 · 暖白纸感', desc: '暖白纸感底、纯白大圆角卡片与橙红点缀——干净克制的日常工作台，长时间整理剧本与分镜最耐看。' },
    { id: 'handmade', name: '手作手帐', en: 'Handmade Journal', tone: '暖纸 · 手帐拼贴', desc: '旧纸肌理、楷体墨字与砖红批注——像把分镜贴进一本导演的手作剪贴本，适合找灵感时翻看。' },
    { id: 'studio', name: '暗场剪辑台', en: 'Dark Studio', tone: '深色 · 专业剪辑台', desc: '石墨黑放映室底、琥珀橙播放头与等宽时间码——深夜审片不刺眼，专业剪辑台的利落气质。' }
  ];

  // ---------- DSH plugin: handmade journal / dark studio skins (structure + extras) ----------
  function renderSkinExtras() {
    const contentEl = byId('content');
    if (!contentEl) return;
    const skin = state.skin || 'paper';
    const p = curP();
    contentEl.classList.toggle('is-board-view', state.view === 'board');
    root.setAttribute('data-view', state.view);
    const jn = byId('vs-journal-notes');
    if (jn) {
      if (skin !== 'handmade') jn.innerHTML = '';
      else if (typeof buildFlow7HandmadeNotes === 'function') jn.innerHTML = buildFlow7HandmadeNotes();
    }
    const dock = byId('vs-skin-dock');
    if (dock) dock.innerHTML = '';
    syncFolderChrome();
    renderFlow7Chrome();
  }

  // ---------- Local AI video project folder selection (top-left folder picker) ----------
  function mediaUrl(u) {
    if (!u) return '';
    const s = String(u);
    if (/^(\/|https?:|blob:|data:)/.test(s)) return s;
    return ASSETS + s;
  }

  function syncFolderChrome() {
    const p = curP() || {};
    root.setAttribute('data-external', p.external ? '1' : '0');
    if (p.id) root.removeAttribute('data-no-project');
    else root.setAttribute('data-no-project', '1');
    const projectSelect = byId('project-select');
    if (projectSelect) projectSelect.setAttribute('data-project-dir', p.dir || '');
    const pickBtn = byId('btn-folder-pick');
    if (pickBtn) {
      const folderRoot = p.external ? String(p.dreamRoot || p.dir || '').trim() : '';
      let folderName = '';
      if (folderRoot) {
        const parts = folderRoot.split('\\').join('/').split('/');
        for (let i = parts.length - 1; i >= 0; i--) { if (parts[i]) { folderName = parts[i]; break; } }
      }
      const span = pickBtn.querySelector('span');
      if (span) span.textContent = folderName ? (folderName.length > 5 ? folderName.slice(0, 5) + '…' : folderName) : '选择文件夹';
      pickBtn.title = folderName
        ? '当前已选择文件夹：' + folderName + '（完整路径：' + folderRoot + '）。点击重新选择本地文件夹'
        : '打开系统文件夹选择框，直接选择本机 AI 视频文件夹';
      if (folderName) pickBtn.setAttribute('aria-label', '当前已选择文件夹：' + folderName + '，点击重新选择本地文件夹');
      else pickBtn.removeAttribute('aria-label');
    }
    const dreamBtn = byId('btn-start-dream');
    if (dreamBtn) {
      const workspaceDir = p.external ? String(p.dreamRoot || p.dir || '').trim() : '';
      const label = dreamBtn.querySelector('.dream-btn-label');
      dreamBtn.disabled = dreamCreateBusy;
      dreamBtn.setAttribute('aria-disabled', (dreamCreateBusy || !workspaceDir) ? 'true' : 'false');
      dreamBtn.setAttribute('aria-busy', dreamCreateBusy ? 'true' : 'false');
      dreamBtn.title = dreamCreateBusy
        ? '正在创建新项目和 7 个模块文件夹及「素材收件箱」…'
        : (workspaceDir
          ? '在「' + workspaceDir + '」中新建一个项目文件夹，并在其中创建 7 个模块文件夹和「素材收件箱」'
          : '请先在左侧点「选择文件夹」选定项目位置（点击按钮可查看提示）');
      if (label) label.textContent = dreamCreateBusy ? '正在创建…' : '开始造梦';
    }
    if (p.external) {
      const pills = root.querySelectorAll('#project-pills .tag');
      for (let i = 0; i < pills.length; i++) {
        if (pills[i].textContent.indexOf('积分') >= 0) pills[i].textContent = '本地原片 · 只读索引';
      }
    }
  }

  // ---------- Project dropdown: only real local project folders ----------
  // The bundled xmas/su snapshots are never loaded into state.projects and never become options.
  // A fresh launch shows a single disabled "未选择文件夹" placeholder until the user picks a folder.

  function vsNormDir(d) {
    let s = String(d || '').split('\\').join('/').toLowerCase();
    while (s.length > 1 && s.charAt(s.length - 1) === '/') s = s.slice(0, -1);
    return s;
  }

  function vsIsLocalProject(id) {
    const p = id ? state.projects[id] : null;
    return !!(p && p.external && p.dir);
  }

  // A local entry is an outer workspace (not a project) when another local project lives inside it,
  // i.e. a child's dreamRoot points at this folder. The workspace stays on the folder controls on
  // the right and is never offered as a project option.
  function vsIsWorkspaceContainer(id) {
    const p = id ? state.projects[id] : null;
    if (!p || !p.external || !p.dir) return false;
    const d = vsNormDir(p.dir);
    return Object.keys(state.projects).some(function (k) {
      if (k === id) return false;
      const c = state.projects[k];
      if (!c || !c.external || !c.dir) return false;
      if (vsNormDir(c.dir) === d) return false;
      return vsNormDir(c.dreamRoot || c.dir) === d;
    });
  }

  function vsProjectRecency(id) {
    const p = id ? state.projects[id] : null;
    if (!p) return 0;
    const touched = Number(p.localTouchedAt || 0);
    if (touched) return touched;
    const scanned = Date.parse(p.scannedAt || '');
    return Number.isFinite(scanned) ? scanned : 0;
  }

  function vsRealLocalIds() {
    return Object.keys(state.projects).filter(function (k) { return vsIsLocalProject(k); });
  }

  function vsProjectOptions(currentId) {
    const all = vsRealLocalIds();
    const cur = currentId ? state.projects[currentId] : null;
    if (!cur || !cur.external) return { locals: [], localTotal: all.length };
    const locals = all.filter(function (k) {
      if (vsIsWorkspaceContainer(k)) return false;
      return true;
    });
    locals.sort(function (a, b) {
      if (a === currentId) return -1;
      if (b === currentId) return 1;
      return vsProjectRecency(b) - vsProjectRecency(a);
    });
    return { locals: locals, localTotal: all.length };
  }

  // On boot: a saved selection may still point at a built-in demo snapshot (older state files
  // did exactly that). Whenever real local projects exist, restore the last real local project
  // (newest real project folder as a fallback for old state without lastLocalProjectId).
  function vsRestoreProjectId(savedId) {
    const validSaved = !!(savedId && state.projects[savedId]);
    const all = vsRealLocalIds();
    if (all.length && (!validSaved || !vsIsLocalProject(savedId))) {
      if (vsIsLocalProject(state.lastLocalProjectId) && !vsIsWorkspaceContainer(state.lastLocalProjectId)) return state.lastLocalProjectId;
      const visible = all.filter(function (k) { return !vsIsWorkspaceContainer(k); });
      visible.sort(function (a, b) { return vsProjectRecency(b) - vsProjectRecency(a); });
      if (visible.length) return visible[0];
      if (vsIsLocalProject(state.lastLocalProjectId)) return state.lastLocalProjectId;
      all.sort(function (a, b) { return vsProjectRecency(b) - vsProjectRecency(a); });
      return all[0];
    }
    return validSaved ? savedId : '';
  }

  function vsSupportsCustomProjectSelect() {
    const cssApi = typeof CSS !== 'undefined' ? CSS : null;
    return !!(cssApi && typeof cssApi.supports === 'function'
      && cssApi.supports('appearance', 'base-select')
      && cssApi.supports('selector(select::picker(select))'));
  }

  function vsEnsureProjectSelectTrigger(sel) {
    if (!vsSupportsCustomProjectSelect()) return null;
    const existing = sel.querySelector(':scope > .vs-select-trigger');
    if (existing) return existing;
    const btn = sel.ownerDocument.createElement('button');
    btn.type = 'button';
    btn.className = 'vs-select-trigger';
    btn.tabIndex = -1;
    btn.innerHTML = '<span class="vs-select-value"><selectedcontent></selectedcontent></span>' +
      '<span class="vs-select-chevron" aria-hidden="true"></span>';
    return btn;
  }

  function syncProjectSelectOptions() {
    const sel = byId('project-select');
    if (!sel) return;
    const doc = sel.ownerDocument;
    const trigger = vsEnsureProjectSelectTrigger(sel);
    // Rebuild from scratch: legacy optgroups and stale options must not survive a rebuild.
    while (sel.firstChild) sel.removeChild(sel.firstChild);
    if (trigger) sel.appendChild(trigger);

    const curId = state.projectId;
    const cur = state.projects[curId];
    const info = vsProjectOptions(curId);
    const frag = doc.createDocumentFragment();

    if (info.localTotal > 0) {
      sel.disabled = false;
      sel.removeAttribute('title');
      // Real data exists: only real project folders of the current workspace are listed.
      if (cur && cur.external && info.locals.indexOf(curId) === -1) {
        // The outer workspace folder itself is open (not a project): show an explicit prompt
        // instead of pretending the workspace is a project option.
        const ph = doc.createElement('option');
        ph.value = '';
        ph.textContent = '请选择项目…';
        ph.disabled = true;
        ph.setAttribute('data-placeholder', '1');
        frag.appendChild(ph);
      }
      info.locals.forEach(function (k) {
        const opt = doc.createElement('option');
        opt.value = k;
        opt.setAttribute('data-local', '1');
        opt.textContent = state.projects[k].name;
        frag.appendChild(opt);
      });
    } else {
      // No real local folder chosen yet: never fall back to built-in demo snapshots.
      // One disabled placeholder keeps the control readable without inventing choices.
      const ph = doc.createElement('option');
      ph.value = '';
      ph.textContent = '未选择文件夹';
      ph.disabled = true;
      ph.selected = true;
      ph.setAttribute('data-placeholder', '1');
      frag.appendChild(ph);
      sel.disabled = true;
      sel.title = '请先点击「选择文件夹」打开本地项目文件夹';
    }
    sel.appendChild(frag);
  }

  // Fresh state: no local folder has been chosen yet. Render an honest empty workspace
  // instead of borrowing any built-in demo project data.
  function renderWorkspaceEmpty() {
    root.setAttribute('data-skin', state.skin || 'paper');
    root.setAttribute('data-external', '0');
    root.setAttribute('data-no-project', '1');
    syncProjectSelectOptions();
    const sel = byId('project-select');
    if (sel) sel.value = '';
    const pillsEl = byId('project-pills');
    if (pillsEl) pillsEl.innerHTML = '';
    const barEl = byId('pipeline-bar');
    if (barEl) barEl.innerHTML = '';
    const notesEl = byId('vs-journal-notes');
    if (notesEl) notesEl.innerHTML = '';
    const dockEl = byId('vs-skin-dock');
    if (dockEl) dockEl.innerHTML = '';
    const contentEl = byId('content');
    if (contentEl) {
      contentEl.classList.remove('is-board-view');
      contentEl.innerHTML = '<div class="f7-page f7-noprj-page" data-f7-noprj="1">' +
        '<div class="panel f7-empty f7-noprj-card">' +
          '<div class="f7-empty-icon" aria-hidden="true">' + ic('folder') + '</div>' +
          '<div class="f7-empty-title">还没有选择项目文件夹</div>' +
          '<div class="f7-empty-desc">选择一个本地 AI 视频项目文件夹，或包含多个项目的外层文件夹，就可以开始整理剧本、角色与分镜。插件只读取你选择的文件夹，不会改动其中的素材。</div>' +
          '<div class="f7-empty-actions"><button type="button" class="btn btn-primary" data-act="folder-native-pick">' + ic('folder') + '选择文件夹</button></div>' +
          '<div class="f7-noprj-hint">不会默认载入任何示例项目</div>' +
        '</div>' +
      '</div>';
    }
    syncFolderChrome();
    if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
  }

  // Auto-discover direct child projects of an outer workspace, e.g. AI视频/ can hold
  // several projects. New children are merged without disturbing the selected project
  // or any in-memory edits of projects already present in state.
  const workspaceSyncInFlight = {};
  function vsDirname(p) {
    const s = String(p || '').split('\\').join('/').replace(/\/+$/, '');
    const i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(0, i) : '';
  }
  function mergeWorkspaceProjects(rootDir, projects) {
    let changed = false;
    (projects || []).forEach(function (proj) {
      if (!proj || !proj.id) return;
      proj.external = true;
      proj.dreamRoot = rootDir;
      const existing = state.projects[proj.id];
      if (existing && existing.external) {
        if (!existing.dreamRoot) existing.dreamRoot = rootDir;
        return;
      }
      proj.initialShots = clone(proj.shots || []);
      proj.initialScriptText = proj.scriptText || '';
      if (!proj.flow) resetFlow(proj);
      state.projects[proj.id] = proj;
      changed = true;
    });
    return changed;
  }

  // Fallback for an already-running Host from before the workspace endpoint existed:
  // reuse the public candidate scan + folder/open APIs to load missing direct children.
  function fetchMissingWorkspaceProjects(rootPath) {
    return fetch('/video-workbench/api/folders/roots', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: rootPath })
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ok || !Array.isArray(j.candidates)) return [];
        const rootKey = vsNormDir(rootPath);
        const known = {};
        Object.keys(state.projects).forEach(function (k) {
          const p = state.projects[k];
          if (p && p.external && p.dir) known[vsNormDir(p.dir)] = true;
        });
        const paths = [];
        j.candidates.forEach(function (c) {
          const cp = c && c.path;
          if (!cp || vsNormDir(vsDirname(cp)) !== rootKey) return;
          const ck = vsNormDir(cp);
          if (known[ck] || paths.indexOf(cp) !== -1) return;
          paths.push(cp);
        });
        return Promise.all(paths.slice(0, 20).map(function (cp) {
          return fetch('/video-workbench/api/folder/open', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: cp })
          })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (res) {
              if (!res || !res.ok || !res.project) return null;
              res.project.dreamRoot = rootPath;
              return res.project;
            })
            .catch(function () { return null; });
        })).then(function (list) { return list.filter(Boolean); });
      })
      .catch(function () { return []; });
  }

  function syncWorkspaceProjects(rootDir) {
    const rootPath = String(rootDir || '').trim();
    const key = vsNormDir(rootPath);
    if (!key || workspaceSyncInFlight[key]) return;
    workspaceSyncInFlight[key] = true;
    fetch('/video-workbench/api/workspace/projects?rootDir=' + encodeURIComponent(rootPath))
      .then(function (r) { return r.status === 404 ? { fallback: true } : (r.ok ? r.json() : null); })
      .then(function (j) {
        if (root.__vsDestroyed) return null;
        if (j && j.fallback) {
          return fetchMissingWorkspaceProjects(rootPath).then(function (projects) {
            return { ok: true, rootDir: rootPath, projects: projects };
          });
        }
        return j;
      })
      .then(function (j) {
        if (root.__vsDestroyed || !j || !j.ok || !Array.isArray(j.projects)) return;
        if (mergeWorkspaceProjects(j.rootDir || rootPath, j.projects)) {
          syncProjectSelectOptions();
          if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
        }
      })
      .catch(function () {})
      .then(function () { delete workspaceSyncInFlight[key]; });
  }

  function syncKnownWorkspaceProjects() {
    const roots = {};
    Object.keys(state.projects).forEach(function (k) {
      const p = state.projects[k];
      if (!p || !p.external || !p.dir) return;
      const root = String(p.dreamRoot || p.dir).trim();
      if (root) roots[vsNormDir(root)] = root;
    });
    Object.keys(roots).forEach(function (k) { syncWorkspaceProjects(roots[k]); });
  }

  let folderReqSeq = 0;
  let dreamCreateBusy = false;
  let dreamRequestSeq = 0;
  let dreamDialogRoot = '';

  function setFolderStatus(text, kind) {
    const el = byId('folder-pick-status');
    if (!el) return;
    el.textContent = text || '';
    el.setAttribute('data-kind', kind || '');
  }

  function setDreamStatus(text, kind) {
    const el = byId('dream-create-status');
    if (!el) return;
    el.textContent = text || '';
    el.setAttribute('data-kind', kind || '');
  }

  function setDreamBusy(busy) {
    dreamCreateBusy = !!busy;
    const dlg = byId('dlg-dream');
    if (dlg) {
      Array.prototype.forEach.call(dlg.querySelectorAll('[data-dream-lock]'), function (el) { el.disabled = dreamCreateBusy; });
    }
    const form = byId('dream-create-form');
    if (form) form.setAttribute('aria-busy', dreamCreateBusy ? 'true' : 'false');
    const submit = byId('dream-create-submit');
    if (submit) {
      submit.disabled = dreamCreateBusy;
      const sl = submit.querySelector('.dream-submit-label');
      if (sl) sl.textContent = dreamCreateBusy ? '正在创建…' : '创建并开始造梦';
    }
    syncFolderChrome();
  }

  function openDreamDialog() {
    const p = curP() || {};
    const workspace = p.external ? String(p.dreamRoot || p.dir || '').trim() : '';
    if (!workspace) {
      toast('请先点「选择文件夹」选定项目位置，再开始造梦', 'info');
      return;
    }
    dreamDialogRoot = workspace;
    const rootEl = byId('dream-root-preview');
    const hintEl = byId('dream-destination-hint');
    if (rootEl) rootEl.textContent = workspace;
    if (hintEl) hintEl.textContent = '将在所选文件夹中新建 1 个项目文件夹，并在其中创建 7 个模块文件夹和「素材收件箱」。';
    const input = byId('dream-name-input');
    if (input) { input.value = ''; input.removeAttribute('aria-invalid'); }
    setDreamStatus('', '');
    setDreamBusy(false);
    openDialog('dlg-dream');
    if (input) setTimeout(function () { try { input.focus(); } catch (e) {} }, 30);
  }

  function submitDreamProject(e) {
    if (e) e.preventDefault();
    if (dreamCreateBusy) return;
    const input = byId('dream-name-input');
    const name = input ? String(input.value || '').trim() : '';
    if (!dreamDialogRoot) {
      setDreamStatus('当前没有可用的外层文件夹，请先选择文件夹。', 'error');
      return;
    }
    if (!name) {
      setDreamStatus('请输入新项目的名称。', 'error');
      if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
      return;
    }
    if (input) input.removeAttribute('aria-invalid');
    const seq = ++dreamRequestSeq;
    setDreamStatus('正在创建项目文件夹、7 个模块文件夹和「素材收件箱」…', 'busy');
    setDreamBusy(true);
    fetch('/video-workbench/api/dream/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rootDir: dreamDialogRoot, name: name })
    })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, data: j }; });
      })
      .then(function (res) {
        if (seq !== dreamRequestSeq || root.__vsDestroyed) return;
        const j = res && res.data;
        if (!j || !j.ok || !j.project) {
          let msg;
          if (res.status === 404 && (!j || j.error === 'not found')) {
            msg = '开始造梦接口未加载（404）：' + ((TERMS && TERMS.backendOutdated) || '插件后端版本过旧或未完全加载，请完全退出并重新启动 DSH（仅刷新页面无效）');
          } else {
            msg = (j && j.error) ? j.error : '未能创建项目文件夹（HTTP ' + res.status + '）';
          }
          const nameError = !!(j && j.field === 'name');
          setDreamBusy(false);
          setDreamStatus(msg, 'error');
          if (nameError && input) {
            input.setAttribute('aria-invalid', 'true');
            input.focus();
          } else {
            if (input) input.removeAttribute('aria-invalid');
            const submitBtn = byId('dream-create-submit');
            if (submitBtn) submitBtn.focus();
          }
          return;
        }
        setDreamBusy(false);
        closeDialog('dlg-dream');
        setDreamStatus('', '');
        if (input) { input.value = ''; input.removeAttribute('aria-invalid'); }
        const workspace = j.workspaceRoot || dreamDialogRoot;
        applyScannedProject(j.project, { dreamRoot: workspace, view: 'fs-script', created: true });
      })
      .catch(function (err) {
        if (seq !== dreamRequestSeq || root.__vsDestroyed) return;
        setDreamBusy(false);
        setDreamStatus('创建失败：网络异常（' + String(err && err.message || err) + '）。请检查 DSH 服务后重试。', 'error');
        if (input) input.removeAttribute('aria-invalid');
        const submitBtn = byId('dream-create-submit');
        if (submitBtn) submitBtn.focus();
      });
  }

  function applyScannedProject(proj, opts) {
    opts = opts || {};
    if (!proj || !proj.id) return false;
    proj.external = true;
    proj.localTouchedAt = Date.now();
    const existing = state.projects[proj.id];
    if (opts.dreamRoot) proj.dreamRoot = opts.dreamRoot;
    else if (opts.refresh && existing && existing.dreamRoot) proj.dreamRoot = existing.dreamRoot;
    else if (!proj.dreamRoot) proj.dreamRoot = proj.dir;
    proj.initialShots = clone(proj.shots);
    proj.initialScriptText = proj.scriptText;
    state.projects[proj.id] = proj;
    if (!proj.flow || opts.refresh) {
      resetFlow(proj);
      // Real storyboard & script come from disk already; prompts are prebuilt local drafts ready to edit/confirm.
      proj.flow = { script: 'confirmed', charPrompts: 'draft', storyboard: 'confirmed', shotPrompts: 'draft' };
    }
    state.projectId = proj.id;
    if (!vsIsWorkspaceContainer(proj.id)) state.lastLocalProjectId = proj.id;
    const firstVidIdx = proj.shots.findIndex(function (s) { return !!s.video; });
    state.selectedShotIdx = opts.refresh ? Math.min(state.selectedShotIdx || 0, Math.max(0, proj.shots.length - 1)) : Math.max(0, firstVidIdx);
    state.boardFilter = 'all';
    state.expandPromptIdx = null;
    state.editShotLabel = null;
    state.showMetaphorDemo = false;
    state.mapSlots = [];
    state.scriptColsOverride = null;
    // Opening / switching a project always lands on its resumable home, except a deliberate in-place refresh.
    state.view = flow7NormalizeView(opts.view || (opts.refresh ? state.view : 'fs-home'));
    initMapSlots(proj.id);
    renderAll({ resetScroll: true });
    if (bridge && typeof bridge.onChange === 'function') bridge.onChange();
    const st = proj.stats || {};
    if (opts.created) {
      toast('已创建「' + proj.name + '」的 7 个模块文件夹和「素材收件箱」。从「剧本」输入想法，开始造梦吧', 'spark');
    } else {
      toast('已打开本地项目「' + proj.name + '」：' + (st.shots || proj.shots.length) + ' 个镜头 · ' + (st.chars || 0) + ' 个角色 · ' + (st.videos || 0) + ' 段素材视频（只读）', 'folder');
    }
    syncWorkspaceProjects(proj.dreamRoot || proj.dir);
    return true;
  }

  function runNativeFolderPick(btn) {
    if (btn && btn.disabled) return;
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    setFolderStatus('正在打开系统文件夹选择框…（请在系统窗口中选择文件夹，取消即可关闭）', 'busy');
    const initialDir = curP() && curP().dir ? curP().dir : '';
    fetch('/video-workbench/api/folder/pick', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ initialDir: initialDir })
    })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) {
          const routeMissing = r.status === 405 || (r.status === 404 && j && (j.code === 'ROUTE_NOT_FOUND' || j.error === 'not found'));
          if (routeMissing) return { ok: false, error: '文件夹选择接口未加载：' + (TERMS.backendOutdated || '请完全退出并重新启动 DSH（仅刷新页面无效）') };
          if (!j || typeof j !== 'object') return { ok: false, error: friendlyErrorText('HTTP ' + r.status) };
          return j;
        });
      })
      .then(function (j) {
        if (btn) { btn.disabled = false; btn.setAttribute('aria-busy', 'false'); }
        if (root.__vsDestroyed) return;
        if (j && j.ok && j.project) { setFolderStatus('', ''); applyScannedProject(j.project, {}); return; }
        if (j && j.cancelled) { setFolderStatus('已取消系统文件夹选择。', ''); return; }
        const msg = (j && j.error) ? j.error : '未能选择文件夹，请重试。';
        setFolderStatus(msg, 'error');
        toast(msg, 'warn');
      })
      .catch(function (err) {
        if (btn) { btn.disabled = false; btn.setAttribute('aria-busy', 'false'); }
        if (root.__vsDestroyed) return;
        const msg = '无法打开系统文件夹选择框：' + friendlyErrorText(err && err.message ? err.message : String(err));
        setFolderStatus(msg, 'error');
        toast(msg, 'warn');
      });
  }

  function playOutputVideo(src, title) {
    if (!src) return;
    openVideoUrl(src, title || '成片原片预览', '直接播放项目文件夹里的原始成片文件（只读 · 已开启声音）', '', '');
  }

  // Folder structure tooltip on the right segment of 「选择文件夹」:
  // hover / keyboard focus opens it, moving onto the card keeps it open, click pins it,
  // Escape / outside click / pointer-leave dismisses without moving focus (WCAG 1.4.13).
  (function initFolderStructureTip() {
    const helpBtn = byId('btn-folder-pick-help');
    const tipEl = byId('folder-pick-tip');
    if (!helpBtn || !tipEl || helpBtn.__vsFolderTipBound) return;
    helpBtn.__vsFolderTipBound = true;
    let tipOpen = false;
    let tipPinned = false;
    let hideTimer = null;

    function clearHideTimer() {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    }

    function positionFolderTip() {
      tipEl.style.left = '0px';
      tipEl.setAttribute('data-placement', 'bottom');
      const wrap = byId('folder-pick-wrap') || helpBtn.parentNode;
      const wrapRect = wrap.getBoundingClientRect();
      const rootRect = root.getBoundingClientRect();
      const tipRect = tipEl.getBoundingClientRect();
      const leftLimit = rootRect.left + 10;
      const rightLimit = rootRect.right - 10;
      const topLimit = rootRect.top + 8;
      const bottomLimit = rootRect.bottom - 8;
      let leftPx = 0;
      if (wrapRect.left + tipRect.width > rightLimit) leftPx = Math.min(0, rightLimit - wrapRect.left - tipRect.width);
      if (wrapRect.left + leftPx < leftLimit) leftPx = leftLimit - wrapRect.left;
      tipEl.style.left = leftPx + 'px';
      const helpRect = helpBtn.getBoundingClientRect();
      const maxArrow = Math.max(14, tipRect.width - 24);
      const arrowX = Math.max(14, Math.min(maxArrow, helpRect.left + helpRect.width / 2 - wrapRect.left - leftPx - 4.5));
      tipEl.style.setProperty('--tip-arrow-x', arrowX + 'px');
      if (wrapRect.bottom + 10 + tipRect.height > bottomLimit && wrapRect.top - 10 - tipRect.height > topLimit) {
        tipEl.setAttribute('data-placement', 'top');
      }
    }

    function openFolderTip(pin) {
      if (root.__vsDestroyed) return;
      clearHideTimer();
      tipOpen = true;
      if (pin) tipPinned = true;
      tipEl.hidden = false;
      helpBtn.setAttribute('aria-expanded', 'true');
      positionFolderTip();
    }

    function closeFolderTip() {
      clearHideTimer();
      if (!tipOpen) return;
      tipOpen = false;
      tipPinned = false;
      tipEl.hidden = true;
      helpBtn.setAttribute('aria-expanded', 'false');
    }

    function scheduleFolderTipClose() {
      if (tipPinned) return;
      clearHideTimer();
      hideTimer = setTimeout(function () {
        hideTimer = null;
        closeFolderTip();
      }, 220);
    }

    helpBtn.addEventListener('mouseenter', function () { openFolderTip(false); });
    helpBtn.addEventListener('mouseleave', scheduleFolderTipClose);
    helpBtn.addEventListener('focus', function () { openFolderTip(false); });
    helpBtn.addEventListener('blur', function (e) {
      if (e.relatedTarget && tipEl.contains(e.relatedTarget)) return;
      scheduleFolderTipClose();
    });
    helpBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (tipOpen && tipPinned) closeFolderTip();
      else openFolderTip(true);
    });
    tipEl.addEventListener('mouseenter', clearHideTimer);
    tipEl.addEventListener('mouseleave', scheduleFolderTipClose);

    const onRootClick = function (e) {
      if (!tipOpen) return;
      if (e.target && tipEl.contains(e.target)) return;
      closeFolderTip();
    };
    root.addEventListener('click', onRootClick);

    const doc = root.ownerDocument || document;
    const onDocPointerDown = function (e) {
      if (!tipOpen) return;
      const hostNode = root.getRootNode && root.getRootNode().host;
      if (hostNode && e.target && hostNode.contains(e.target)) return; // inside workbench: handled by root click
      closeFolderTip();
    };
    doc.addEventListener('pointerdown', onDocPointerDown, true);

    const onKeyDownCapture = function (e) {
      if (e.key === 'Escape' && tipOpen) {
        closeFolderTip();
        e.stopPropagation();
      }
    };
    doc.addEventListener('keydown', onKeyDownCapture, true);

    const onWinResize = function () { if (tipOpen) positionFolderTip(); };
    window.addEventListener('resize', onWinResize);

    root.__vsCleanups = root.__vsCleanups || [];
    root.__vsCleanups.push(function () {
      clearHideTimer();
      root.removeEventListener('click', onRootClick);
      doc.removeEventListener('pointerdown', onDocPointerDown, true);
      doc.removeEventListener('keydown', onKeyDownCapture, true);
      window.removeEventListener('resize', onWinResize);
    });
  })();

  // Dream creation dialog: custom name submission, inline errors and busy lock.
  const dreamForm = byId('dream-create-form');
  if (dreamForm && !dreamForm.__vsDreamBound) {
    dreamForm.__vsDreamBound = true;
    dreamForm.addEventListener('submit', submitDreamProject);
  }
  const dreamNameInput = byId('dream-name-input');
  if (dreamNameInput && !dreamNameInput.__vsDreamBound) {
    dreamNameInput.__vsDreamBound = true;
    dreamNameInput.addEventListener('input', function () {
      if (dreamCreateBusy) return;
      dreamNameInput.removeAttribute('aria-invalid');
      const st = byId('dream-create-status');
      if (st && st.getAttribute('data-kind') === 'error') setDreamStatus('', '');
    });
  }
  const dreamDlg = byId('dlg-dream');
  if (dreamDlg && !dreamDlg.__vsDreamBound) {
    dreamDlg.__vsDreamBound = true;
    dreamDlg.addEventListener('cancel', function (e) {
      if (dreamCreateBusy) { e.preventDefault(); return; }
      setDreamStatus('', '');
      const input = byId('dream-name-input');
      if (input) input.removeAttribute('aria-invalid');
    });
    // While the request is in flight, an outside click must not hide its feedback.
    dreamDlg.addEventListener('click', function (e) {
      if (dreamCreateBusy && e.target === dreamDlg) e.stopImmediatePropagation();
    }, true);
  }
