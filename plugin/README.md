# dsh-video-workbench · 造梦工厂

DSH（DeepSeek Harness）插件：一个 **7 模块 AI 视频制作工作台**——
**剧本 → 角色 → 脚本 → 关键帧 → 分镜 → 声音 → 成品**。
顶部 7 步流线就是项目文件夹里的 7 个目录（`01.剧本` … `07.成品`），也是唯一导航；工作台内**不设侧边栏**（三款皮肤一致）。每个模块中可编辑文本、右上角一键复制提示词、点「定稿」锁住并在必要时调用 **DSH 真实模型**（`ctx.llm.stream`）生成下一步的提示词。内置三款可选皮肤（晨光纸白 / 手作手帐 / 暗场剪辑台），整体沿用参考 HTML 的中性面板/描边风格，**只有模块小图标用红色（未定稿）/ 绿色（已定稿）/ 琥珀（上游已更新）表示状态**。

## 安装

在 DSH 里用插件管理器安装本目录（`plugin_manager` → `install_bundle`，目标为本目录绝对路径），随后刷新/重开 DSH 界面。侧边栏会出现「造梦工厂」入口，点击进入主面板。

- 只改了前端 bundle（`lib/client.js`）：在 DSH 工作台按 `Ctrl+R` 刷新即可。
- 改了 `lib/host.js` / `lib/flow7.js`（Host 路由、模型调用）：**需要完全退出并重开 DSH 桌面 App** 才会加载新的 Host 代码。

**皮肤设置的唯一入口：DSH 插件管理 → 造梦工厂 → 设置**（`plugins.bundle.config` 槽位，key 为包名 `dsh-video-workbench`）。工作台内不展示皮肤设置入口或页面，导航只保留顶部 7 步流线；在插件设置里切换后，返回工作台即应用并自动保存，与看板共用同一份偏好。

**选择本地 AI 视频文件夹**：在工作台左上角项目下拉框旁点击 **「选择文件夹」左段**（或 **路径标签**）→ **直接弹出 Windows 系统文件夹选择框**，不再弹中间的「选择 AI 视频文件夹」窗口；选好即扫描打开，取消系统窗口则不改动当前项目。「选择文件夹」为两段式按钮：左段保持原按钮，右侧竖线隔开的 `?` 段在**鼠标悬浮 / 键盘聚焦 / 点击**时显示「文件夹结构说明」卡片（Esc、移出或点外部关闭），说明可选哪一级目录、推荐的 7 个模块目录（`01.剧本` … `07.成品`）与兼容的旧目录/散放素材结构。可以选择一个**外层文件夹 A**（里面放多个 AI 视频项目，甚至暂时为空），也可以选择某个具体项目。扫描器自动识别剧本 `.md`（故事正文、分镜表、角色表、画幅与风格词）、`角色资产` 定妆照、`关键帧`（首/尾帧）、`视频素材` 片段、`成片` 原片和音频，并读取 MP4 头计算真实时长与分辨率（自动比对画幅差异）。媒体经 `/video-workbench/folder-media/...` 只读流式提供（支持 `Range` 拖动）。插件管理的固定文本文件名见下表，推荐结构里列出的 `.md` 名称即插件定稿时写入的文件。

**开始造梦（「选择文件夹」右侧）**：选好外层文件夹 A 后按钮亮起；点击 → 输入新项目名称 → 在 A 中创建 `A\<项目名>\`，并在其中一次创建 7 个空模块目录：`01.剧本`、`02.角色`、`03.脚本`、`04.关键帧`、`05.分镜`、`06.声音`、`07.成品`。随后直接进入新项目的「剧本」空工作区，页面和项目下拉框会切到新项目；再点「开始造梦」仍是在原来的 A 里创建**同级**新项目（不会嵌套进上一个项目），刷新后这个目标也会保留。只新建，不覆盖同名目录；空白名称、路径分隔符、`..`、Windows 非法/保留名称会被内联错误拦住，其他文件夹/服务错误不会被误标为名称无效。未选择本地文件夹或切到内置样片时按钮呈不可用态（仍可聚焦，点击会提示先选择文件夹）。

安装后的运行文件：`lib/client.js`（Client bundle）、`lib/host.js`（Host 路由）、`lib/flow7.js`（7 模块流程 Host 逻辑）、`assets/`（只读样片素材与字体）、`locale/`、`docs/DETAIL.md`、`icon.svg`、`cordis.patch.yml`。

## 7 模块工作流（目录即工程）

| 模块（顶部流线） | 对应目录 | 插件固定写入文件 | 「定稿」后自动做的事 |
|---|---|---|---|
| 1 剧本 | `01.剧本` | `剧本.md` | 保存到固定文件 → 自动调用 DSH 模型生成「全局风格与画幅定调」+ 各角色生图提示词，填入「角色」模块（仍为未定稿） |
| 2 角色 | `02.角色` | `角色提示词.md` | 宽屏两列大卡片；全局风格与画幅定调 + 各角色生图提示词（可改、可复制），角色图按原比例**完整展示**（不裁切，点击灯箱放大）；保存定稿 → 自动生成「脚本」（分镜脚本表） |
| 3 脚本 | `03.脚本` | `分镜脚本.md` | 保存 → 自动为每镜生成「关键帧提示词」 |
| 4 关键帧 | `04.关键帧` | `关键帧提示词.md` | 保存 → 自动为每镜生成「分镜提示词」 |
| 5 分镜 | `05.分镜` | `分镜提示词.md` | **逐镜定稿**：每镜单独点「分镜定稿」，全部镜头定稿后模块整体才变为「已定稿」 |
| 6 声音 | `06.声音` | `声音方案.md` | 保存 BGM 与对应位置特效音建议的定稿状态（不生成音频） |
| 7 成品 | `07.成品` | （只读展示，不写文件） | 点「带声音播放成片」验收；「确认成片定稿」只记录状态 |

约定：

- **只写固定文件名**：每个模块只会原子写入（临时文件 + 重命名）上表列出的插件管理文件；**绝不覆盖**用户原有的合并稿（例如 `01.剧本/圣诞短剧_剧本与分镜脚本.md`）或任何图片/视频/音频素材。旧的合并稿只在插件固定文件缺失时被**只读导入**为初始剧本/分镜草稿（导入后还要你自己点定稿才会写入固定文件）。
- **显式新建项目**：除上述固定文本文件外，只有用户主动点「开始造梦」并提交名称时，才会在所选外层文件夹里新建一个项目目录和 7 个空模块目录；不会改动已有文件，也不会删除或覆盖同名目录。
- **定稿 / 颜色**：默认红色小图标「未定稿」；点「剧本定稿 / 角色定稿 / … / 确认成片定稿」后变为绿色小图标「已定稿」并锁定只读，可随时「解锁修改」变回未定稿（内容保留）。**只有小图标着色**（顶部步骤圆标、状态条小图标、分镜卡/提示文字前的小图标）；页面底、卡片、状态条、提示条、按钮均保持参考 HTML 的中性风格，不做整块红/绿底色（三款皮肤一致）。状态旁始终有文字标签。顶部流线同时显示 7 个模块的图标状态与进度（分镜显示 `x/N 已定稿`）。
- **上游更新不自动覆盖**：上游解锁修改（或重生成）后，下游保持原内容 + 绿色「已定稿」，但顶部流线对应步骤与下游页面状态条会出现琥珀「上游已更新」提示；点页面上的「按最新上游重新生成」才会重算，覆盖前弹确认。`分镜` 是逐镜定稿：`关键帧` 重定稿后自动重生成 `分镜提示词` 并清空逐镜定稿进度。
- **复制按钮**：各模块右上角（角色卡 / 关键帧卡 / 分镜卡 / 声音行）的「复制提示词」按钮只做**一键复制到剪贴板**（复制提示词、脚本整段综合提示词、BGM/音效建议），不读取剪贴板；你复制去外部生图/生视频平台，调试后自己 `Ctrl+V` 贴回文本框再定稿。
- **媒体素材**：`02.角色` 图片显示在角色卡、`04.关键帧` 图片按镜号（如 `镜头1.png`）显示在关键帧卡、`05.分镜` 的 `镜头N.mp4` 显示在分镜卡并可点击带声放大播放、`07.成品` 视频只读展示并可带声放大播放。放入新素材后点页面右上角「刷新项目素材」即时出现，不会覆盖你在页面上的文本修改。
- **真实模型调用**：生成走 DSH 的 `ctx.llm.stream`，模型取 `agentDefaultModel.currentSelection()`（当前默认模型 provider/model）。提示词要求严格 JSON，返回后校验结构；格式错误自动重试一次，仍失败则报错（`502`），模型不可用报 `503`；错误显示在页面顶部，**不会用本地模板伪造结果**。不生成图片 / 视频。
- **状态保存**：7 模块文本、手改标记、定稿状态、逐镜定稿、版本号（判断上游是否更新）保存在插件状态文件 `flow7ByProject` 中；固定 Markdown 文件是文本的落盘副本。重启/刷新后从状态恢复，空字段会从项目固定文件（或旧合并稿）补齐。

## 目录

```
plugin/
  package.json          DSH bundle manifest（dsh.bundle.patch / dsh.client）
  cordis.patch.yml      Host 插件行：id=video-workbench, name=dsh-video-workbench
  icon.svg              插件图标
  locale/{zh,en}.json   插件管理器的标题 / 描述 / 详情链接
  docs/DETAIL.md        插件详情页文档
  lib/host.js           Host 半：状态 API + 文件夹扫描/原生选择框 API + 只读媒体流（Range）+ flow7 路由
  lib/flow7.js          7 模块 Host 逻辑：DSH ctx.llm.stream 调用/JSON 校验重试、固定文件读写、旧稿导入解析、媒体扫描
  lib/folder-scan.js    只读目录扫描器：剧本/角色表/分镜表解析、首/尾帧配对、MP4 时长与尺寸读取、候选目录发现
  lib/client.js         构建产物（不要手改）
  assets/               样片素材 + fonts/lxgw-wenkai-screen/（霞鹜文楷屏幕阅读版 v1.530 切片，OFL）
  src/shell.html        面板外壳模板（顶栏 / 内容区 / 弹层 / 手帐便签列 / 底部 dock）
  src/extra.css         Shadow DOM 适配 + 三款皮肤（纸白 token；手帐 / 暗场结构重排）
  src/flow7-ui.js       7 模块前端：7 个页面、图标红/绿/琥珀状态、定稿门禁、剪贴板复制、上游提示、状态持久化
  src/flow7.css         7 模块样式与三皮肤状态色（暗场用深色半透明底）
  src/lxgw-wenkai-screen.css  手作手帐皮肤自托管字体声明（@font-face + unicode-range 切片）
  src/bundle.css        DSH 插件详情「设置」标签里的皮肤选择器样式（宿主 DOM，使用 DSH 主题 token）
  scripts/build.mjs     构建：prototype.js → bootWorkbench 运行时 + flow7 7 模块界面 + React 外壳 + BundleSkinSettings
  test/run-ui-test.mjs  构建级 E2E（Playwright，本地 HTTP + 真实 host handler + mock ctx.llm）
  test/harness.html     测试用最小 React 兼容渲染器 / 假 DSH __ModuleLoader__ 挂载页
```

## 构建

需要工作区根目录的 `prototype.js` / `prototype.css`（基础运行时与数据快照）以及 `plugin/src/flow7-ui.js` / `flow7.css`：

```powershell
node plugin/scripts/build.mjs
node --check plugin/lib/client.js
node --check plugin/lib/host.js
node --check plugin/lib/flow7.js
```

`build.mjs` 对原型的结构做了断言（`document.getElementById` 38 处等）；原型变动时构建会失败并指出失配处，而不是静默产出坏包。

构建做了什么：

1. 将 `prototype.js` 的 IIFE 包成 `bootWorkbench(root, bridge, initial)`，所有 `document.*` 全局查询/监听改为传入的 `.vs-root` 局部根；去掉仅浏览器原型用的 hash 初始化和旧「浅/深主题」按钮；新增三款皮肤与 `exportSnapshot()`，不注入皮肤设置页。`VIEWS` / 渲染分发改为 7 个 flow7 视图（`fs-script` … `fs-final`），`exportSnapshot()` 增加 `flow7ByProject`。
2. 将 `prototype.css` 的 `:root` / `body` 规则改写到 `.vs-root`，再拼接 `src/extra.css` 与 `src/flow7.css`（统一做 +2px 字号）；手作手帐 / 暗场剪辑台不只是换色：分别重排手帐栏 / 便签列 / 胶片带与顶栏，由 `renderSkinExtras()` 注入皮肤专属装饰 DOM（七模块版的便签进度、拍立得等）。`shell.html` 已移除 `#subnav` 侧边栏，三套皮肤的网格/弹性布局都只保留主内容（手帐保留右侧便签栏，暗场不再有左侧占位列）。
3. 追加 `src/flow7-ui.js` 到 `bootWorkbench`：7 个模块页面、7 步顶部流线（红/绿/琥珀、也是唯一模块导航）、定稿/解锁、逐镜分镜定稿、上游更新提示、复制按钮、图片灯箱/视频弹窗复用、`/api/flow7/*` 接口调用与状态持久化；「重置进度」按钮位于顶部项目胶囊区。
4. 生成 Client bundle：`window.__ModuleLoader__.load({ id, factory })`，factory 内注册 `main`（key `video-workbench`）、`sidebar.panellist`（id `video-workbench`，order 24，label 造梦工厂）与 `plugins.bundle.config`（key `dsh-video-workbench`，渲染 `BundleSkinSettings`）。
5. 组件用 open Shadow DOM 挂载；首次挂载 `GET /video-workbench/api/state` 恢复状态，变更后 500ms 防抖 `POST` 保存。插件设置页保存皮肤后通过 `dsh-video-workbench:skin` window 事件通知已挂载的看板，看板重新挂载时也读取同一份偏好。

## 测试

```powershell
node plugin/test/run-ui-test.mjs
```

会启动一个本地 HTTP 服务器（直接复用 `lib/host.js` 的 handler，状态目录指向临时 profile），通过假的 DSH `__ModuleLoader__` 与极简 React 兼容渲染器挂载**真实的 WorkbenchPage 组件**与 **BundleSkinSettings 组件**（`?bundle=1`），再用 Playwright 验证 **163 项**。测试只把 `ctx.llm.stream` 替换为可控的 mock（记录 provider/model/提示词、可注入延迟与失败、可返回坏 JSON），并把原生选目录的 PowerShell 子进程调用替换为可控 mock（不弹真实系统窗口，但 `/api/folder/pick` 路由、Base64 解析、目录扫描与注册全部走真实代码），路由 / 落盘 / 校验全部是真实代码；测试用的 7 目录通过 Windows 硬链接指向真实项目的只读素材（不复制 300MB，也绝不写入真实用户目录，测试结束校验用户素材与旧合并稿大小/mtime 未变、旧合并稿逐字节未变；并发运行的真实工作台写入插件管理固定文件不影响此断言）。

覆盖：7 步顶部流线导航与初始状态、**三款皮肤均无侧边栏（DOM 无 .subnav/#subnav，内容左对齐吃满宽度、无横向溢出）**、**参考风格中性表面断言（步骤/状态条/分镜卡用中性底，仅小图标红/绿：三皮肤下 done 图标为绿色、todo 图标为红色、卡片不整块变色）**、旧合并 md 只读导入（1232 字剧本 + 10 镜分镜表）、经 DSH 插件设置切换三皮肤 + 手帐字体/便签、**剧本生成（busy/spinner/按钮禁用）→ 手改 → 定稿落盘 → 自动生成角色提示词**、角色卡图片/灯箱/复制、**角色定稿 → 自动生成脚本**、脚本整段综合提示词右上角一键复制、**脚本手改定稿 → 自动生成关键帧提示词**、「刷新项目素材」识别新放入的 `04.关键帧/镜头1.png` 且不覆盖提示词、**关键帧定稿 → 自动生成分镜提示词**、分镜卡真实 `05.分镜` 视频带声弹窗 + 键盘 Enter、**逐镜分镜定稿 1/3 → 2/3 → 全部定稿才整模块变为已定稿**、声音建议生成/复制/定稿、成品只读展示/带声播放/确认定稿、三皮肤全绿截图、**上游变更不覆盖下游 + 琥珀「上游已更新」角标 + 手动重新生成覆盖确认**、刷新后状态恢复、**模型失败显示错误条且保留原文（无假模板）**、顶部「重置进度」后从固定文件重新补齐、脚本/关键帧/分镜边界安全的写接口校验（非法 stage / fileKey / final 只读 / 不存在目录 404）、文件夹扫描器兼容 7 目录布局等。

「选择文件夹」两段按钮与「开始造梦」专项覆盖：点「选择文件夹」左段或路径标签直接调原生系统选目录、绝不出现 `#dlg-folder`，取消不改动项目、失败弹 toast、空外层文件夹 A 直选成功；两段结构（原左段 + 竖线分隔 + SVG 圆圈问号）、悬浮左段不弹说明、悬浮 `?` 显示 7 模块目录结构说明且位置不越界、说明卡可移入停留、Esc / 外部点击关闭、键盘聚焦展开、三皮肤说明卡截图（`plugin-41-folder-split-tip-*.png`、近景 `plugin-44-folder-split-closeup-*.png`）；「开始造梦」按钮紧邻两段按钮右侧、可聚焦的 `aria-disabled` 状态与点击说明、目标路径提示；弹窗 7 目录预览与可访问性；空名称内联错误；路径穿越/非法名称由真实接口拒绝且不产生目录；请求进行中输入/提交/取消锁定与 aria-busy；结构化 404 不误报“重启 DSH”且不把名称标无效；提交后磁盘出现 `A\<项目名>` 与恰好 7 个空目录；自动进入空剧本工作区；刷新后仍恢复新项目与外层 A；从新项目再次创建得到同级项目而非嵌套子目录；三款皮肤弹窗截图（`plugin-37…plugin-40-dream-*.png`）。

截图与结果在 `../.impeccable/review/plugin-*.png` 与 `plugin-test-results.json`（主力截图为 `plugin-20…plugin-36-flow7-*.png`）。

## Host 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/video-workbench/api/health` | 存活检查（含状态文件路径） |
| GET | `/video-workbench/api/state` | 读取已保存状态（无则 `null`） |
| POST | `/video-workbench/api/state` | 保存状态（JSON，≤ 8 MB；含 `flow7ByProject`） |
| POST | `/video-workbench/api/reset` | 删除状态文件 |
| GET/HEAD | `/video-workbench/assets/<file>` | 内置只读素材；`Range` → 206 |
| GET/HEAD | `/video-workbench/original-video/<pid>/<num>` | 两部内置样片项目目录中的原片 mp4（带原声音轨；只读、防路径穿越，`Range` → 206） |
| GET | `/video-workbench/api/folders` | 最近打开的本地文件夹、发现的候选项目、扫描根目录 |
| POST | `/video-workbench/api/folders/roots` | 添加扫描上级目录（body `{ path }`） |
| POST | `/video-workbench/api/folder/open` | 扫描指定本地文件夹（body `{ path }`），返回完整项目数据 |
| POST | `/video-workbench/api/dream/create` | 创建新项目：body `{ rootDir, name }`；校验为直接子目录、不覆盖同名目录；返回 `201 { ok, workspaceRoot, project, folders }`，并注册到最近列表（重复 409，非法名称 400，外层目录不存在 404） |
| POST | `/video-workbench/api/folder/pick` | Windows 系统文件夹选择框并扫描所选路径 |
| POST | `/video-workbench/api/folder/forget` | 从最近列表移除（body `{ id }`，不删除文件） |
| GET/HEAD | `/video-workbench/folder-media/<folderId>/<rel>` | 已授权目录内的只读图片/音视频；`Range` → 206，路径穿越/非媒体 → 404 |
| GET | `/video-workbench/api/flow7/disk?rootDir=<项目根目录>` | 读取 7 模块固定文件文本、旧合并稿导入参考、扫描 `02.角色/04.关键帧/05.分镜/06.声音/07.成品` 媒体；并把该根目录加入本进程的只读媒体白名单 |
| POST | `/video-workbench/api/flow7/write` | 写固定文件：body `{ rootDir, fileKey, content }`（整段字符串）或 `{ rootDir, fileKey, payload }`（由 Host 用 `flow7.js` 统一序列化）；`fileKey ∈ script/char/storyboard/keyframe/shot/sound`，原子写、防路径穿越；`final` 拒写（400） |
| POST | `/video-workbench/api/flow7/generate` | 真实调用 DSH 模型：body `{ stage, data }`（`stage ∈ script/char/storyboard/keyframe/shot/sound`）；走 `ctx.llm.stream({ provider, model, sessionId:'dsh-video-workbench-flow7', system, messages, maxTokens, signal })`，校验 JSON（失败重试 1 次），返回 `{ ok: true, result, model, usage }`；模型不可用 503 / 输出不合格 502 / 输入不合法 400 |

状态文件：`$DSH_PROFILE_DIR/video-workbench/state.json`（桌面宿主未设 `DSH_PROFILE_DIR` 时为 `$DSH_HOME/video-workbench/state.json`，`$DSH_HOME` 默认 `~/.dsh`；兼容只读回退旧的 `~/.dsh-video-workbench/state.json` 并在下次保存迁移）。已授权本地目录与最近列表保存在同目录 `folders.json`。`state.json` 保存皮肤偏好、文件夹路径索引、7 模块草稿/定稿状态与版本号；文本同时写入项目目录下的固定文件名（见上表）。

## 边界

- 内置两部样片项目（xmas / su）的只读快照仍是界面与媒体的基础数据；**7 模块文本落盘与模型生成始终针对当前项目的 `rootDir`**（内置 xmas 为 `D:\Study\AI视频\今晚，把快乐拆开！`，只写 `01.剧本/剧本.md` 等 6 个固定文件；`su` 该目录没有 7 个标准目录时会自动退化为快照文本与空媒体提示，不会报错）。本地项目通过左上角文件夹选择器实时扫描（深度 ≤ 4、文件数 ≤ 12000）。
- 文件夹选择器也接受空目录或只含子目录的容器作为「外层文件夹 A」；新项目创建后仍以 A 为目标，项目内记住的 `dreamRoot` 随 `state.json` 保存。新项目初始无镜头、无固定 `.md` 文件，直到你在工作台里生成或输入并定稿才会落盘。
- 模型生成只产出**文本**（剧本 / 提示词 / 声音建议），不生成图片、视频、音频，也不做剪辑 / 合成 / 配音；提示词复制去外部平台后的产物需你放回对应目录后点「刷新项目素材」。
- 「Agent 只读解读」为示例抽屉，本版未注册 Agent 工具。
