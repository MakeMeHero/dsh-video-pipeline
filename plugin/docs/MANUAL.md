# @makemehero008/dsh-video-pipeline · 造梦工厂

DSH（DeepSeek Harness）插件：一个 **7 模块 AI 视频制作工作台**——
**剧本 → 角色 → 脚本 → 关键帧 → 分镜 → 声音 → 成品**。
顶部 7 步流线对应项目文件夹里的 7 个目录（`01.剧本` … `07.成品`），流线左侧另有「继续创作」首页入口；工作台内**不设侧边栏**（三款皮肤一致）。三款皮肤统一把首页入口与 7 步流线放在项目栏上方：标题栏 → 首页与 7 步流线 → 项目栏 → 内容区。每个模块中可编辑文本、右上角一键复制提示词、点「定稿」锁住并在必要时调用 **DSH 真实模型**（`ctx.llm.stream`）生成下一步的提示词。内置三款可选皮肤（晨光纸白 / 手作手帐 / 暗场剪辑台），整体沿用参考 HTML 的中性面板/描边风格，**只有模块小图标用红色（未定稿）/ 绿色（已定稿）/ 琥珀（上游已更新）表示状态**。

## 安装

要求 DSH 版本满足 `engines.dsh`：`>=0.3.0-rc.2 <0.5.0-0`（兼容 DSH `0.3.0-rc.2` 及以上 0.3.x、0.4.x，含 rc/alpha 预发布版）。在 DSH 里用插件管理器安装本目录（`plugin_manager` → `install_bundle`，目标为本目录绝对路径），或从插件市场安装 `@makemehero008/dsh-video-pipeline`，随后刷新/重开 DSH 界面。侧边栏会出现「造梦工厂」入口，点击进入主面板。

- 只改了前端 bundle（`lib/client.js`）：在 DSH 工作台按 `Ctrl+R` 刷新即可。
- 改了 `lib/host.js` / `lib/flow7.js`（Host 路由、模型调用）：**需要完全退出并重开 DSH 桌面 App** 才会加载新的 Host 代码。

**皮肤设置的唯一入口：DSH 插件管理 → 造梦工厂 → 设置**（`plugins.bundle.config` 槽位，key 为包名 `@makemehero008/dsh-video-pipeline`）。工作台内不展示皮肤设置入口或页面，导航保留顶部「继续创作」首页与 7 步流线；在插件设置里切换后，返回工作台即应用并自动保存，与看板共用同一份偏好。

**选择本地 AI 视频文件夹**：在工作台左上角项目下拉框旁点击 **「选择文件夹」左段**→ **直接弹出 Windows 系统文件夹选择框**，不再弹中间的「选择 AI 视频文件夹」窗口；选好即扫描打开，取消系统窗口则不改动当前项目。「选择文件夹」为两段式按钮：左段保持原按钮，右侧竖线隔开的 `?` 段在**鼠标悬浮 / 键盘聚焦 / 点击**时显示「文件夹结构说明」卡片（Esc、移出或点外部关闭），说明可选哪一级目录、推荐的 7 个模块目录（`01.剧本` … `07.成品`）加「素材收件箱」暂存目录与兼容的旧目录/散放素材结构。可以选择一个**外层文件夹 A**（里面放多个 AI 视频项目，甚至暂时为空），也可以选择某个具体项目。扫描器自动识别剧本 `.md`（故事正文、分镜表、角色表、画幅与风格词）、`角色资产` 定妆照、`关键帧`（首/尾帧）、`视频素材` 片段、`成片` 原片和音频，并读取 MP4 头计算真实时长与分辨率（自动比对画幅差异）。媒体经 `/video-workbench/folder-media/...` 只读流式提供（支持 `Range` 拖动）。插件管理的固定文本文件名见下表，推荐结构里列出的 `.md` 名称即插件定稿时写入的文件。

**项目下拉框与恢复**：左上下拉框只列真实本地项目（当前项目排最前）。**未选择本地文件夹时下拉框只显示禁用的「未选择文件夹」占位，不再出现内置样片**；页面显示「还没有选择项目文件夹」空状态和「选择文件夹」按钮，不会默认载入任何示例项目。外层工作区文件夹本身不列为项目，停留在外层工作区时显示「请选择项目…」占位。旧版 `state.json` 如果还把 `projectId` 停在内置样片，刷新/重启后会自动恢复到最近使用的真实本地项目（没有真实本地项目时回到空状态）并写回状态；之后始终记住上次选中的真实本地项目（`lastLocalProjectId`），项目名与右侧文件夹选择按钮的悬浮完整路径一致。

**开始造梦（「选择文件夹」右侧）**：选好外层文件夹 A 后按钮亮起；点击 → 输入新项目名称 → 在 A 中创建 `A\<项目名>\`，并在其中一次创建 7 个空模块目录：`01.剧本`、`02.角色`、`03.脚本`、`04.关键帧`、`05.分镜`、`06.声音`、`07.成品`。随后进入新项目的「剧本」空工作区，页面和项目下拉框会切到新项目；之后重新打开该项目会先进入「继续创作」首页。再点「开始造梦」仍是在原来的 A 里创建**同级**新项目（不会嵌套进上一个项目），刷新后这个目标也会保留。只新建，不覆盖同名目录；空白名称、路径分隔符、`..`、Windows 非法/保留名称会被内联错误拦住，其他文件夹/服务错误不会被误标为名称无效。尚未选择本地文件夹时按钮呈不可用态（仍可聚焦，点击会提示先选择文件夹）。

**继续创作首页**：打开或从下拉框重新选择项目时，默认进入「继续创作」首页；也可随时点击顶部流线左侧的首页入口。首页直接复用现有七阶段定稿状态与版本号，显示已定稿数量、待处理项、每步下一步操作和「上游已更新」模块。主按钮「继续下一步」优先进入最早的上游更新模块，否则进入第一个未定稿模块；全部完成后进入成品。它只负责跳转，不会自动生成或覆盖任何内容。首页视图会保存，刷新工作台可恢复；旧版没有首页视图的记录会安全回到首页。

**单条「按要求改写」**：角色卡、脚本全局风格与镜头行、关键帧首/尾帧、分镜提示词、声音 BGM 与音效旁的按钮升级为「按要求改写」。弹窗展示目标与当前原文，可选择「按要求改写 / 局部润色 / 适度扩写 / 压缩精简」，并输入例如“缩短到 4 秒”“减少运镜”“保留台词，只改动作”的补充要求（最多 500 字）；按要求改写必须填写要求，其他模式可选填。提交后仍以该模块原有上游依据调用 DSH 默认模型，并把当前原文、改写方式与补充要求传给 Host，只替换目标条目。改写前旧版沿用单条历史机制，可逐行对比、恢复；其他条目的内容与定稿状态不受影响。首帧改写默认保留现有尾帧，除非明确要求修改尾帧；模型返回空尾帧也不会清空已有内容。已定稿条目改写后按原有模块/逐镜规则解锁。模型报错或连续输出非法格式时保留原内容。该能力修改了 `lib/flow7.js`，升级后需完全退出并重开 DSH。

**定稿自动生成的「已有内容不覆盖」保护**：上游点「定稿」时（剧本→角色、角色→脚本、脚本→关键帧、关键帧→分镜），若下游模块**已经有提示词/文本内容**（例如剧本和角色已定稿，但脚本表已有 10 行导入或之前写好的内容），**不再自动调用模型覆盖它**，保留原内容与定稿状态，只保存上游定稿并用 toast 提示「已有内容，已保留未自动覆盖」。此时下游若因上游修改出现「上游已更新」提示，可由你点「按最新上游重新生成」、顶部「重新生成整份…」或任意单条的「按要求改写」手动更新。只有下游为空时，定稿才照旧自动生成下一模块草稿。

安装后的运行文件：`lib/client.js`（Client bundle）、`lib/host.js`（Host 路由）、`lib/flow7.js`（7 模块流程 Host 逻辑）、`lib/flow7-config.js`（七阶段唯一配置源）、`lib/runtime-config.js`（可选路径配置）、`lib/prompt-packs.js` 与 `prompt-packs/`（内置提示词规则包及来源/许可说明）、`assets/`（只读样片素材与字体）、`locale/`、`icon.svg`、`cordis.patch.yml`。

## 7 模块工作流（目录即工程）

| 模块（顶部流线） | 对应目录 | 插件固定写入文件 | 「定稿」后自动做的事（仅当下游为空时自动生成；下游已有内容则保留不自动覆盖） |
|---|---|---|---|
| 1 剧本 | `01.剧本` | `剧本.md` | 保存到固定文件 → 自动调用 DSH 模型生成各角色生图提示词，填入「角色」模块（仍为未定稿） |
| 2 角色 | `02.角色` | `角色提示词.md` | 宽屏两列大卡片；各角色生图提示词（可改、可复制），角色图按原比例**完整展示**（不裁切，点击灯箱放大）；保存定稿 → 自动生成「脚本」（全局风格与画幅定调 + 分镜脚本表） |
| 3 脚本 | `03.脚本` | `分镜脚本.md` | 生成「全局风格与画幅定调」（画幅、色调质感、一致性锚点）+ 分镜脚本表，一并保存到 `分镜脚本.md`（第 5 列附「剪映切镜建议」）→ 定稿后自动为每镜生成「关键帧提示词」。切镜由 AI 先在 `cutPlan` 中逐节拍判断再生成镜头：**换场景必切；同场景连贯则合并为 5–15s 一镜到底（不每 5 秒硬切）；确需切镜时做有效景别切换（如远景切近景）** |
| 4 关键帧 | `04.关键帧` | `关键帧提示词.md`（首帧 + 可选尾帧提示词） | 保存 → 自动为每镜生成「分镜提示词」 |
| 5 分镜 | `05.分镜` | `分镜提示词.md` | **逐镜定稿**：「分镜定稿 / 解锁本镜」按钮与「审片」放在卡片标题同一行（镜头视频上方），不另起按钮行、不重复显示「本镜已定稿」文字，全部镜头定稿后模块变为「已定稿」；分镜提示词输入框下一行展示本镜 → 下一镜的**剪映切镜特效建议**（需要特效时给出剪映可搜的特效名与建议时长，无需特效时写明硬切，可复制；随 `分镜脚本.md` 保存与恢复） |
| 6 声音 | `06.声音` | `声音方案.md` | 保存 BGM 与对应位置特效音建议的定稿状态（不生成音频） |
| 7 成品 | `07.成品` | （播放只读；可主动导入新副本，不写文本文件） | 点「带声音播放成片」验收，或直接拖入/导入新成片；「确认成片定稿」只记录状态 |

约定：

- **文本只写固定文件名**：每个模块只会原子写入（临时文件 + 重命名）上表列出的插件管理文件；**绝不覆盖**用户原有的合并稿（例如 `01.剧本/圣诞短剧_剧本与分镜脚本.md`）或任何图片/视频/音频素材。旧的合并稿只在插件固定文件缺失时被**只读导入**为初始剧本/分镜草稿（导入后还要你自己点定稿才会写入固定文件）。
- **媒体只在主动导入时新增副本**：拖拽、粘贴、导入按钮或收件箱确认归档时，插件把素材**复制**到对应模块目录（源文件不动、绝不覆盖同名文件、相同内容自动去重），并在项目根目录写轻量绑定清单 `.video-workbench-media.json` 记录槽位与当前选用版本。文本生成历史有记录时写入项目根目录的 `.video-workbench-history.json`（点号配置文件，连同 `.video-workbench-media.json` 随项目文件夹一起搬移即可保留）。除这两个配置清单外，插件不在项目目录创建其他隐藏 JSON 或多余 `.md`。
- **显式新建项目**：除上述固定文本文件外，只有用户主动点「开始造梦」并提交名称时，才会在所选外层文件夹里新建一个项目目录和 7 个空模块目录；不会改动已有文件，也不会删除或覆盖同名目录。
- **定稿 / 颜色**：默认红色小图标「未定稿」；点「剧本定稿 / 角色定稿 / … / 确认成片定稿」后变为绿色小图标「已定稿」并锁定只读，可随时「解锁修改」变回未定稿（内容保留）。**只有小图标着色**（顶部步骤圆标、状态条小图标、分镜卡/提示文字前的小图标）；页面底、卡片、状态条、提示条、按钮均保持参考 HTML 的中性风格，不做整块红/绿底色（三款皮肤一致）。状态旁始终有文字标签。顶部流线同时显示 7 个模块的图标状态与进度（分镜显示 `x/N 已定稿`）。
- **上游更新不自动覆盖**：上游解锁修改（或重生成）后，下游保持原内容 + 绿色「已定稿」，但顶部流线对应步骤与下游页面状态条会出现琥珀「上游已更新」提示；点页面上的「按最新上游重新生成」才会重算，覆盖前弹确认。`分镜` 是逐镜定稿：`关键帧` 重定稿后自动重生成 `分镜提示词` 并清空逐镜定稿进度。
- **复制按钮**：各模块右上角（角色卡 / 关键帧卡 / 分镜卡 / 声音行）的「复制提示词」按钮只做**一键复制到剪贴板**（复制提示词、脚本整段综合提示词、BGM/音效建议），不读取剪贴板；你复制去外部生图/生视频平台，调试后自己 `Ctrl+V` 贴回文本框再定稿。
- **媒体素材**：`02.角色` 图片显示在角色卡、`04.关键帧` 图片按槽位/镜号显示在关键帧卡、`05.分镜` 的镜头视频显示在分镜卡并可点击带声放大播放、`07.成品` 视频带声放大播放。界面渲染**优先采用绑定清单中的槽位与当前选用版本**，同时兼容目录里原有素材。文件放入目录后工作台每 4 秒自动检测并静默刷新（内容没变时不重绘页面），顶部胶囊区「刷新项目素材」（紧邻「素材收件箱」右侧）仍可手动立即扫描，不会覆盖文本修改。
- **真实模型调用**：生成走 DSH 的 `ctx.llm.stream`。模型优先取插件设置页「提示词生成模型」里指定的模型（可选列表与 DSH 模型选择器同步，来自 `modelController.catalog()`，保存在 `state.json` 的 `modelSelection`）；默认「跟随 DSH 默认模型」时取 `agentDefaultModel.currentSelection()`。提示词要求严格 JSON，返回后校验结构；格式错误自动重试一次，仍失败则报错（`502`），模型不可用报 `503`；错误显示在页面顶部，**不会用本地模板伪造结果**。不生成图片 / 视频。
- **后台生成任务**：点「生成 / 重新生成」后不再锁死整个页面——顶部任务条显示目标模块与「已等待 N 秒」，可点「去查看」跳到该模块（按任务所属模块跳转，任务继续运行不打断），或点「取消生成」中断本次模型请求（现有内容保持原样，不会写一半）。同一项目同一时间只跑一个模型任务；任务进行中只锁定它所属模块的生成/编辑入口，其他模块照常可改。任务完成时若你正在别的模块编辑，只刷新顶部与提示，不打断你的输入焦点与光标位置。刷新页面后在途任务不会残留（也不会自动续跑），已生成内容正常恢复。
- **生成前自动留档，可对比可回退**：每次重新生成（整模块或单条）前以及恢复历史版本前，被替换掉的旧版本会记入历史并保存到**当前项目根目录的 `.video-workbench-history.json`**（每个 key 保留最近 8 版、最多 40 个 key，落盘同样按 8 版保留；平时手动改字与点定稿不记历史）。Host 端按项目串行锁做「读-改-写」、临时文件原子替换并保留一份 `.bak`，多窗口同时推送按记录 `id` 去重合并互不覆盖。**每个模块**的状态条都会出现「本模块保留了 N 个重新生成前的旧版本」，带「对比上一版 / 恢复上一版 / 全部 N 版」按钮（剧本、角色、脚本、关键帧、声音都可用，不再只有分镜有按钮）；单条内容旁出现带时钟图标的历史操作芯片（不显示「有上一版 · 时间」前缀文字，直接给出按钮，悬停可查看时间与版本数），同样可对比、恢复与查看全部版本。恢复结果同步写回固定 `.md` 文件，定稿状态按模块规则重置（分镜只解锁被恢复的镜头）。首次打开升级前已有全局历史（`state.json` 旧 `flow7ByProject[pid].history`）的项目时，会自动按 `id` 去重合并迁入项目内历史文件，随后从全局 `state.json` 清除。若项目文件夹暂时不可写（如只读盘），历史自动暂存到全局 `state.json` 的 `historyFallback` 并提示一次（不被普通 `/api/state` 快照覆盖），下次写入成功时再合并落回项目内文件并清除兜底；若本地历史文件损坏且 `.bak` 不可用，拒绝覆盖原文件并提示，内存中的历史仍保留供本次页面使用。
- **连续审片与版本 A/B**：分镜页顶部有「全部 / 待审片 / 已定稿 / 新导入待审」筛选（数量为 0 的筛选项自动隐藏），右侧「连续审片」打开审片窗口：带声播放当前选用视频、显示镜号进度（如「镜头 1（1/3）」）与建议秒数、定稿状态、分镜提示词；支持「上一镜 / 下一镜」、键盘 ←/→ 切镜、空格暂停、Enter 播放、「播完自动下一镜」（可开关），定稿后自动跳到下一待审镜头并同步顶部进度。同一镜头有多版视频时出现「A/B 并排对比」，两版各自可播放并标注当前选用，点「选用这版」即切换主播放器与绑定清单（选用结果不会被 4 秒一次的素材自动扫描顶回）。
- **状态保存**：7 模块当前文本正文以项目目录下的固定 Markdown 文件为**唯一真源**（如 `剧本.md`、`角色提示词.md`、含尾帧提示词 `lastPrompt` 的 `关键帧提示词.md`、`分镜脚本.md` 等）。手动编辑文本后 800ms 防抖原子写入对应 `.md`，页面切后台/关闭/切换皮肤卸载时会立即冲刷未落盘的文本保存。打开或刷新项目时，**只要固定 `.md` 存在就以磁盘 `.md` 内容为准**（即使全局 `state.json` 里残留旧 `scriptText` 等正文）；对应固定 `.md` 尚不存在时才使用只读旧合并稿导入或旧状态兜底；只有旧版全局 `state.json` 的 `flow7ByProject` 明确存有某模块非空正文、而对应固定 `.md` 缺失时，才会一次性补写到该插件管理的固定 `.md`（绝不覆盖已存在的固定文件或用户旧合并稿；从旧合并稿/`p.shots` 只读导入的草稿不补写、不落盘脚本 `.md`），避免升级清理 `state.json` 文本时丢稿。全局 `state.json` 的 `flow7ByProject` 只保存工作流元数据：定稿状态 `done`、逐镜定稿 `shotDone`、版本号 `ver`/`builtVer`（判断上游是否更新）、`idea`、`duration`、`aspect`、`styleHint`、`characters`、`shotFilter` 等，不再保存各模块正文与生成历史；升级前 `state.json` 里残留的文本字段会在首次同步后自动清理。文本定稿仍先写固定 Markdown 成功，再置为已定稿。在途任务状态不持久化（重启后无残留任务条）。
- **并发合并**：工作台保存时携带上次同步快照作为合并基线，请求串行发送；服务端只把该页面改过的字段合并到最新状态上。不同字段的并发修改互不覆盖，同字段冲突由后保存者胜出，数组作为整体处理；皮肤通过 `skinUpdatedAt` 防止在途旧快照回写，未换肤页面的界面也会在收到保存响应后同步到最新皮肤。
- **损坏备份与恢复**：`state.json` 与 `.video-workbench-media.json` 在有效写入前保留 `.bak` 备份。主文件损坏时优先恢复备份，并把损坏原件另存为同目录的 `.corrupt-*.json`；若备份也不可用，接口返回错误，界面暂停自动保存（包括卸载时的兜底保存），原文件不会被空数据覆盖。可点击「重新加载」重试，或在「重置损坏状态」二次确认后清除当前状态与旧 `.bak`（损坏原件仍保留副本）并重新进入空工作区。

## 内置高分技能规则包（6 个生成环节后台自动生效，界面无任何选择器）

插件生成提示词是 Host 直接调用 `ctx.llm.stream` 拼 system prompt，**不经过 DSH 的 Agent 会话**，所以只给 DSH 或 Agnes 安装 SKILL.md 技能，本工作台不会自动读到。为此插件把精选高分技能的**方法论裁剪、重写为插件自带的精简规则文件**（`prompt-packs/*.md`），由 Host 在每次调用时按当前模块自动注入 system prompt；**整批生成、单条「按要求改写」与定稿自动生成的下一级草稿共用同一套规则组装逻辑**（`lib/flow7.js` 的 `buildLlmPrompt` / `buildSingleLlmPrompt` 都调用 `lib/prompt-packs.js` 的 `buildStagePromptPack`）。

**界面上没有“选目标模型 / 选生成方式”的规则条或下拉框**（三款皮肤均无）：不需要用户懂平台方言或手动切模式，点生成/重新生成就自动用对应环节的最佳规则。

### 规则来源与许可证（详见 `prompt-packs/SOURCES.md` 与 `prompt-packs/LICENSES.txt`）

- **剧本 `script-writing.md`**：即梦官方 `story-script` + **Oh Story `short-drama-write` / `dialogue-craft.md`**（`zenstory-ai/drama-skills` ★6.2k，MIT，skills.sh 5.7k 安装）——故事发动机与因果链、每场必须有变化、前 5 秒钩子、心理外化为动作、台词是行动与潜台词、去解释腔去 AI 味、真实语速估时。
- **角色图片提示词 `char-image.md`**：即梦官方 `story-asset-image` + Oh Story `short-drama-image-prompts` / `character-and-look.md`（5.4k 安装）——身份锚点 vs 单一自洽 Look、默认单人单视图全身定妆照、不写非视觉杂质、不堆画质词、参考友好构图。
- **脚本（分镜脚本）`storyboard-craft.md`**：即梦官方 `storyboard-design` + Oh Story `short-drama-storyboard` / `shot-craft.md`（6.2k 安装）——剧本保真优先、唯一职责与动作只设一个主落实镜头不重复演、切镜/不切镜标准、对白先估发声时间再定 `dur`、前后镜边界相接、情绪转轻量表演不扩写剧情、`sound` 写实际可听声并保留声音桥。
- **关键帧图片提示词 `keyframe-image.md`**：即梦官方资产规则 + Oh Story `short-drama-storyboard` 首尾成对（首帧只投影起点删掉终点才有的元素；尾帧只投影终点删掉起点残留，同空间/造型/画幅/机位可连续过渡）+ 连续性锁。
- **视频描述/视频提示词 `video-prompt.md`**：`dexhunter/seedance2-skill` 中文 `seedance-prompt-zh`（MIT，★4.7k）+ Seedance 2.0/2.5 官方指南 + Oh Story `short-drama-video-prompts` / `motion-recipe.md` / `camera-audio-continuity.md`（5.7k 安装）——参数分离（时长/画幅/分辨率不进正文）、**2.0 不写 `0-3秒` 数字时间戳**（用自然先后节拍）、固定首/尾帧独立精确句 `@图片1作为首帧。` / `@图片2作为尾帧。`、一人一图防双胞胎、单一主导变化与主导运镜、对白逐字只出现一次、非画内 BGM 留给声音模块统一铺。
- **声音提示词 `sound-prompt.md`**：**MiniMax 官方 `music-caption-rewriter`**（★1,089，skills.sh 1.5k 安装：Global Metadata / Vocal-Lead / Arrangement 三段式音乐提示词结构、BPM 给区间不伪造精确值、逐段乐器进出与能量曲线）+ **即梦官方 `voice-gen`**（音效五要素“空间+声源动作+材质+质感+远近强弱+出现时机”，BGM 写用途/风格/乐器/速度/进出/不压人声/收尾）+ Oh Story 声音连续性（单镜不烧独立 BGM、画内音乐声源单独标注、同场环境底声跨镜一致延续、区分 VO/OS/SFX）。

规则包文件共 6 份，与 6 个生成环节一一对应：`script-writing.md`、`char-image.md`、`storyboard-craft.md`、`keyframe-image.md`、`video-prompt.md`、`sound-prompt.md`（另有 `SOURCES.md` 来源与裁剪说明、`LICENSES.txt` MIT 署名）。每阶段只注入对应的 1 份（约几千字，绝不把几十 KB 原文整篇塞进上下文）。Host 首次使用时读入并缓存，修改规则文件后需重启 DSH 生效。

### 视频描述自动按槽位参考图实况选写法（不用手选“生成方式”）

- 每次生成/单条重生成视频提示词前，前端会读取每镜在 `04.关键帧` 槽位里的**真实图片状态**（首帧图是否已导入、尾帧图是否已导入、另有几张参考候选图；排除内置样片/原型兜底图），随请求传给 Host；Host 把逐镜实况写进模型 `user` 消息，规则包按四类情况自动匹配写法：
  - 首帧图 + 尾帧图都已导入 → 首尾帧写法（`@图片1作为首帧。`、`@图片2作为尾帧。` + 两帧之间的连续过渡过程）；
  - 只有首帧图 → 首帧图生写法（`@图片1作为首帧。`，不复述静态外观，重点写运动变化）；
  - 没首帧图但有参考候选图 → 多参考写法（逐图写用途，正文自带开场静态锚点，`@图片1…` 依次编号）；
  - 什么参考图都没有 → 文生视频写法（写足人物/场景/光色/构图静态锚点，不出现 `@图片` 或参考帧字样）。
- 同一批多镜头里不同镜头可以各自匹配不同情况，互不干扰；用户在即梦按提示词里 `@图片1`/`@图片2` 的编号顺序上传该镜参考图即可。

### 首帧 / 尾帧关键帧提示词与落盘格式

- 关键帧每张卡拆成 **首帧提示词** 与 **尾帧提示词** 两个独立文本块（都在首/尾帧图片槽位下方，首帧框仍是卡内第一个 `textarea`），各有自己的「按要求改写」与「复制首帧 / 复制尾帧」按钮：
  - 首帧「按要求改写」（`target.kind = 'keyframe'`）只替换本镜首帧提示词并配套返回尾帧提示词（首尾成对，一起更新本镜首/尾帧）。默认保留现有尾帧；模型返回空尾帧时也不清空旧内容。
  - 尾帧「按要求改写」（`target.kind = 'keyframeLast'`）**只改写本镜尾帧** `lastPrompt`，依据包含现有首帧提示词以保证构图/造型连续，首帧与其他镜头完全不动。
- 批量生成关键帧时规则要求模型每条都按“首尾成对”同时给出 `prompt`（首帧）与 `lastPrompt`（尾帧）；`prompt` 为空才判格式不合格并自动重试。`lastPrompt` 为可选配套字段（可手写、可单独重生成）；批量重生成时若模型返回空尾帧，前端保留你原先手写/已有的尾帧草稿不被清空。
- **落盘与读取向后兼容**：有非空尾帧时，`04.关键帧/关键帧提示词.md` 在该镜 `## 镜头 N` 下写 `### 首帧提示词` 与 `### 尾帧提示词` 两个子段；没有尾帧时保持旧的 `## 镜头 N` 纯文本格式（不引入多余子标题）。解析器两种格式都能无损读回，旧项目已有的 `关键帧提示词.md` 无需迁移。

### 声音模块输出可直接生成的提示词

- `声音方案.md` 的 **整体 BGM（`bgm`）** 与 **逐镜音效（`cues[].sfx`）** 不再是泛泛的“建议”，而是按技能规则写成的**可直接复制去 AI 音乐工具（即梦 Seed Music / 海绵音乐 / Suno）与 AI 音效/配音工具（即梦 Seed Audio / ElevenLabs 音效）的生成提示词**：
  - BGM 含全局曲风与合理 BPM 区间、纯音乐/主奏乐器声明、按剧情分段的乐器进出与能量曲线、对白下不压人声、收尾方式；
  - 每镜音效含持续环境底声 + 1–3 个关键动作音效（空间+声源动作+材质+远近强弱+触发时机），同场相邻镜头底声延续一致、不把非画内 BGM 塞进单镜。

## 素材导入（第一期：拖拽 / 粘贴 / 素材收件箱）

去即梦、豆包、可灵或剪映产出素材后，不再需要自己改名并搬进 `02.角色 / 04.关键帧 / 05.分镜`：

1. **明确目标直接落到卡片（立即生效 + 可撤销）**
   - 角色卡：把角色图拖到角色卡上、点卡片下方「导入图片」，或点选角色卡后按 `Ctrl+V` 粘贴，自动复制进 `02.角色` 并归入该角色。
   - 关键帧卡：卡内直接分成 **首帧**、**尾帧**（可选）两个投放槽，下方另有 **参考 / 候选** 区。
     - 拖进具体槽位框 → 复制进 `04.关键帧`（如 `镜头5-首帧.png`）并设为当前首/尾帧，旧图作为历史版本保留可切换。
     - 拖到卡片其他位置 → 若首帧为空则首图进首帧、其余进参考候选；若首帧已有真实图片，为避免误替换会先放进参考候选，并提示可点「设首帧」调整。
     - 直接点击首帧/尾帧槽位内部（槽位出现描边高亮）后按 `Ctrl+V`，即可把剪贴板图片贴进该槽位（粘贴后自动取消选中，点其他空白处取消选中；文本框内的普通文字粘贴不受任何影响）。
   - 分镜卡：把视频拖到镜头卡或点「导入视频」自动复制进 `05.分镜`（如 `镜头5.mp4`、再导入不同内容自动生成 `镜头5-v2.mp4`）。
     - **首个视频自动成为当前选用**；已有视频时新导入只作为新版本候选，**不静默顶掉当前版本**，卡片上点版本胶囊（`v1` / `v2`）即可切换并持久保存。
     - 若该镜头已经「分镜定稿」且新导入的是未选用的候选版本，显示 `有新导入版本待审` 提示，不改动原选用版本与定稿状态。
2. **批量或未归属素材 → 项目里的「素材收件箱」文件夹 + 右侧收件箱面板**
   - 项目目录结构为 **7 个模块文件夹 + 1 个「素材收件箱」文件夹**：「开始造梦」新建项目时会一并创建这 8 个文件夹；已有项目在第一次有素材上传暂存进收件箱时也会自动创建 `素材收件箱/`（选择文件夹和扫描本身纯只读，不会在外层空文件夹里乱建目录）。
   - **先落盘暂存，选好归属后再移动文件位置**：拖到非卡片的页面空白处、点收件箱里「选择文件…」、无目标粘贴或类型不符转入收件箱的图片/视频/音频，会**立即复制写入项目的 `素材收件箱/` 文件夹**（保留原文件名；同字节内容去重；不同内容重名自动 `-v2` 不覆盖），源文件不动。因为暂存文件已经在磁盘上，**重启 DSH、刷新页面都不会丢**。
   - **双向可见**：你可以直接用资源管理器往 `素材收件箱/` 文件夹里丢素材，工作台每 4 秒自动扫描，顶部「素材收件箱 (N)」角标与面板会自动出现这些文件。`素材收件箱/` 里的未归属文件**不会被扫描器自动当成角色定妆照或镜头首帧**（扫描器跳过该目录），也不会提前污染模块目录。
   - 面板按明确文件名 token 预匹配建议归属（`镜头5` / `5-1` / `角色A` / 角色名 / `首帧` / `尾帧` / `BGM` 等），`jimeng-` 导出串、日期前缀不瞎猜镜号；下拉框手动选归属会持久记住（存于绑定清单 `inboxTargets`），重开面板或刷新后保持。
   - **选好归属后移动**：点「确认归档（N）」→ Host 将文件从 `素材收件箱/` **移动（`rename` 原子移动，跨卷兜底复制+删除）** 到 `02.角色 / 04.关键帧 / 05.分镜` 等目标模块目录并写入槽位绑定，成功后这些文件从 `素材收件箱/` 消失；也可以直接把收件箱缩略图拖到左侧某张卡片上松手，立即移动到该卡片目标。未匹配项继续留在 `素材收件箱/` 文件夹里，不会乱塞。
   - **撤销退回收件箱**：从收件箱移入的文件点 toast「撤销」时，若文件哈希未被外部修改，会把文件**移回 `素材收件箱/`** 并解除槽位绑定（不会删除文件）。收件箱列表里的 `×` 会经确认后删除 `素材收件箱/` 内的暂存副本（外部原文件不受影响）。
   - 面板顶部筛选 `全部 / 已匹配 / 待认领`，支持「按顺序填空缺」（只预填归属下拉框，不移动文件）以及画幅/计划时长体检。抽屉高度对齐工作台区域 `.app-body`（不遮挡标题栏与窗口控制键）；无右上角关闭按钮，**点抽屉外部、再点顶部「素材收件箱」开关或按 Esc** 均可关闭。
3. **落盘与绑定规则**
   - 源文件永不移动、修改或删除；插件只在目标模块目录内创建新文件（`.tmp` 暂存 + 同卷硬链接/排他复制原子落盘），绝不覆盖已有媒体。
   - 相同 SHA-256 且同槽位的重复导入直接复用已有绑定，不再制造 `镜头5 (2).mp4`。
   - 槽位与「当前选用」记录在项目根目录 `.video-workbench-media.json`（原子写入），随项目文件夹一起搬移即可保留。
   - 「解绑」解除槽位关系并把文件**移回 素材收件箱/**（不删除文件，卡片上立即不再展示）；手动放进 `02/04/05` 的旧习惯仍然完全兼容，识别到的未绑定图片/视频在卡片上可一键「设首帧 / 设尾帧」正式绑定。

## 目录

```
plugin/
  package.json          DSH bundle manifest（dsh.bundle.patch / dsh.client）
  cordis.patch.yml      Host 插件行：id=video-workbench, name=@makemehero008/dsh-video-pipeline
  icon.svg              插件图标
  locale/{zh,en}.json   插件管理器的标题 / 描述
  docs/MANUAL.md        插件手册（不在插件设置页展示）
  lib/host.js           Host 半：状态 API + 文件夹扫描/原生选择框 API + 只读媒体流（Range）+ flow7 路由
  lib/flow7.js          7 模块 Host 逻辑：DSH ctx.llm.stream 调用/JSON 校验重试、固定文件读写、旧稿导入解析、媒体扫描
  lib/flow7-config.js   七阶段唯一配置源（key/view/name/subdir/file/icon/desc/upstream），Host 与客户端共用
  lib/prompt-packs.js   内置规则包加载/缓存与按 6 个生成环节的规则组装（批量与单条共用，无用户选项）
  prompt-packs/         6 份精简中文规则 .md（剧本/角色图/脚本/关键帧图/视频描述/声音）+ SOURCES.md + LICENSES.txt
  lib/media-import.js   第一期媒体导入：二进制流式落盘/源路径复制、SHA-256 去重、非覆盖版本命名、绑定清单读写
  lib/history-store.js  项目内文本生成历史：.video-workbench-history.json 读写、按项目串行锁、原子替换+.bak、容量裁剪与损坏保护
  lib/folder-scan.js    只读目录扫描器：剧本/角色表/分镜表解析、首/尾帧配对、MP4 时长与尺寸读取、候选目录发现
  lib/runtime-config.js 可选扫描根目录 / 内置演示原片目录环境变量解析
  lib/client.js         构建产物（不要手改；.gitattributes 标记 linguist-generated）
  assets/               样片素材 + fonts/lxgw-wenkai-screen/（霞鹜文楷屏幕阅读版 v1.530 切片，OFL）
  src/base.css          基础样式（已将 :root/body 作用域到 .vs-root，字号为最终像素值）
  src/shell.html        面板外壳模板（顶栏 / 内容区 / 弹层 / 手帐便签列 / 底部 dock）
  src/extra.css         Shadow DOM 适配 + 三款皮肤（纸白 token；手帐 / 暗场结构重排）
  src/flow7.css         7 模块样式与三皮肤状态色（正式样式源码，构建不再二次放大字号）
  src/runtime-core.js   bootWorkbench 核心运行时、SKINS、皮肤装饰、项目/文件夹选择与对话框
  src/flow7/            七模块前端（按顺序拼进同一 bootWorkbench 闭包）：
    01-state.js         由 FLOW7_SHARED_CONFIG 派生阶段/上下游/目录映射，状态种子、迁移与版本判断
    02-persistence.js   定稿落盘、草稿自动保存、模型调用、磁盘加载
    03-media-view-helpers.js  媒体清单、槽位与关键帧/分镜视图辅助函数
    04-render-modules.js 七模块页面 HTML、顶部流水线与手帐便签渲染
    05-actions.js       生成/单条重生成/自动下游/定稿解锁/重置/导出快照
    06-media-uploads.js 上传 API、撤销、直接导入与文件选择器
    07-inbox-drawer.js  素材收件箱预匹配、同步、抽屉渲染与归档
    08-events.js        拖放、粘贴、键盘、轮询、input/change/click 事件绑定
    09-review-jobs.js   P0 体验层：可取消后台生成任务、生成历史（逐行对比/恢复）、连续审片与 A/B 版本、镜头筛选
  src/runtime-tail.js   初始项目恢复、exportSnapshot、setSkin、destroy
  src/plugin-wrapper.js window.__ModuleLoader__ 外壳：WorkbenchPage（保存队列/三路合并/皮肤时间戳保护）与 BundleSkinSettings
  src/lxgw-wenkai-screen.css  手作手帐皮肤自托管字体声明（@font-face + unicode-range 切片）
  src/bundle.css        DSH 插件详情「设置」标签里的皮肤选择器样式（宿主 DOM，使用 DSH 主题 token）
  scripts/build.mjs     纯组合构建器：拼接正式源码、注入 FLOW7_SHARED_CONFIG、写出并自检语法
  scripts/check-build.mjs  校验磁盘 lib/client.js 与 composeClient() 结果一致（忽略 CRLF/LF 差异）
  scripts/check-syntax.mjs 对 lib/scripts/src/test 下全部 JS/MJS 做语法检查
  test/browser-runtime.mjs Playwright 依赖解析与 Chromium 启动公共入口
  test/unit/            Node 原生单元测试（核心纯函数、可选路径配置、P2 配置与构建契约）
  test/run-ui-test.mjs  构建级 E2E（Playwright，本地 HTTP + 真实 host handler + mock ctx.llm）
  test/run-p0-experience-test.mjs  P0 体验专项 E2E（后台任务/取消、历史对比恢复、连续审片与 A/B）
  test/run-p1-experience-test.mjs  P1 体验专项 E2E（继续创作首页、按要求改写、单条隔离与历史）
  test/harness.html     测试用最小 React 兼容渲染器 / 假 DSH __ModuleLoader__ 挂载页
```

## 可选路径配置

- `DSH_VIDEO_WORKBENCH_SCAN_DIRS`：未在 `folders.json` 配置 `scanRoots` 时使用的额外默认扫描目录，按系统路径分隔符拆分，缺失目录忽略，默认值为空。
- `DSH_VIDEO_WORKBENCH_ORIGINAL_DIRS`：内置演示 ID 到本地原片目录的 JSON 映射，例如 `{"xmas":"/path/to/project"}`。非法 JSON、未知 ID、目录不存在或原片缺失时均安全返回 404，前端回退内置预览素材。
- CI 文件 `.github/workflows/ci.yml` 在 Windows + Node 22 环境执行标准 npm 脚本，验证构建、语法、单元测试、浏览器回归、样式审计和客户端构建产物一致性。Gitee Go 若启用，需选择 Node 22 执行环境后在 `plugin` 目录运行 `npm run verify`（旧 `build@nodejs` 最高 Node 15 不适用）。

## 构建

构建只依赖 `plugin/src/` 下的正式源码与 `plugin/lib/flow7-config.js`，**不读取仓库根目录的 `prototype.js` / `prototype.css`**（它们仅是独立设计演示稿，可独立调整而不影响插件构建）：

```powershell
cd plugin
npm run build         # 组合正式源码 → lib/client.js，并做 new Function 语法自检
npm run check:build   # 校验磁盘 client.js 与重新组合结果一致
npm run check:syntax  # 检查 lib/scripts/src/test 下全部 JS/MJS 语法
```

构建做了什么（只做组合、注入与打包，不改写业务逻辑）：

1. 样式：原样拼接 `src/base.css` + `src/extra.css` + `src/flow7.css`（字号均已是最终像素值，构建不再统一 +2px），加上 `shell.html`、`lxgw-wenkai-screen.css` 与 `bundle.css` 作为字符串常量注入。
2. 脚本：把 `src/runtime-core.js`、按固定顺序排列的 `src/flow7/01…09` 职责分片（含继续创作首页）、`src/runtime-tail.js` 包进同一个 `bootWorkbench(root, bridge, initial)` 闭包——各分片共享闭包作用域，分片之间靠函数声明/顶层初始化顺序协作，新增分片需注册到 `scripts/build.mjs` 的 `FLOW7_UI_PARTS`。
3. 七阶段单一事实源：`lib/flow7-config.js` 的 `FLOW7_CONFIG` 是阶段 key、view、名称、`01.剧本`–`07.成品` 目录名、固定 `.md` 文件名、图标与 `upstream` 的唯一出处。Host 的 `flow7.js` 直接导入；构建把 `FLOW7_CONFIG` 以 JSON 注入为 `FLOW7_SHARED_CONFIG`，前端 `01-state.js` 据此派生顺序、meta、上游/下一阶段映射与初始版本对象，界面上的目录/文件提示也由此格式化。调整阶段定义只改 `flow7-config.js` 一处后重新构建即可。
4. 生成 Client bundle：通过 `window.__ModuleLoader__.load({ id, factory })` 注册 `main`（key `video-workbench`）、`sidebar.panellist`（id `video-workbench`，order 24，label 造梦工厂）与 `plugins.bundle.config`（key `@makemehero008/dsh-video-pipeline`，渲染 `BundleSkinSettings`）。
5. 产物维护：`lib/client.js` 是生成产物（文件头标明 do not edit by hand，`.gitattributes` 标记 `linguist-generated=true`），评审看 `plugin/src/` 与 `plugin/lib/` 源码即可。修改源码后运行 `npm run build` 并一并提交产物；CI 与本地 `npm run verify` 都会先跑 `check:build`，并用 `git diff --exit-code -- lib/client.js` 确认提交产物与干净重建一致。
6. 组件用 open Shadow DOM 挂载；首次挂载 `GET /video-workbench/api/state` 恢复状态，变更后 500ms 防抖 `POST` 保存。插件设置页保存皮肤后通过 `dsh-video-workbench:skin` window 事件通知已挂载的看板，看板重新挂载时也读取同一份偏好。

## 测试与持续集成

首次安装（Node.js 22，在仓库根目录执行）：

```powershell
cd plugin
npm ci
npx playwright install chromium
npm run verify
```

也可以按层运行：`npm run test:unit`（Node 原生 `node:test` 快速测试，无浏览器）、`npm run test:e2e`（七套核心浏览器流程：主流程、P0 / P1 体验、时长、空状态迁移、状态恢复、并发合并）、`npm run test:p0`（P0 体验专项）、`npm run test:p1`（继续创作首页与按要求改写专项）、`npm run test:style`（响应式布局审计），或 `npm test`（全部测试）。`npm run check:syntax` 统一检查所有 JS/MJS 文件。

所有 Playwright 测试统一通过 `test/browser-runtime.mjs` 加载依赖并启动浏览器：默认使用已安装依赖对应的 Chromium；仅在外部环境特殊需要时设置 `PLAYWRIGHT_PACKAGE_DIR` 或 `CHROMIUM_EXECUTABLE_PATH`，仓库和测试代码不再包含个人机器路径。

单元测试直接导入 `lib/flow7.js`、`lib/media-import.js`、`lib/folder-scan.js`、`lib/runtime-config.js` 与 `lib/flow7-config.js` 的纯逻辑，并导入 `scripts/build.mjs` 的 `composeClient()`，覆盖 Markdown 往返解析、模型 JSON/结果归一化、项目与素材路径校验、素材命名、清单迁移、可选扫描/原片配置、接口降级以及「七阶段配置单一来源 + 构建无原型替换 + 已提交 client.js 与源码一致」契约。

`run-empty-default-test.mjs` 是不依赖真实样片目录的专项回归：全新 profile 启动时页面为空状态、下拉框只有禁用的「未选择文件夹」占位（DOM 里没有 xmas / su 选项）、旧版只含内置样片的 `state.json` 会被清理；从空状态「选择文件夹」打开真实项目后只列本地项目，刷新后恢复。

主套件会启动本地 HTTP 服务器（直接复用 `lib/host.js` 的 handler，状态目录指向临时 profile），通过假的 DSH `__ModuleLoader__` 与极简 React 兼容渲染器挂载**真实的 WorkbenchPage 组件**与 **BundleSkinSettings 组件**（`?bundle=1`），再用 Playwright 验证完整主流程断言。测试在系统临时目录自生成十镜剧本、角色图片、分镜视频和成片夹具，不读写用户项目目录；只把 `ctx.llm.stream` 替换为可控 mock，并把原生选目录子进程调用替换为可控 mock，路由、落盘与校验均走真实代码。`run-state-merge-test.mjs` 额外验证三路合并的嵌套字段/删除/旧客户端兼容，以及两个真实页面间「工作台在途保存 + 设置页换肤」的竞态，以及旧保存响应到达后快速切换视图不丢失的合并基线推进。

`run-style-audit.mjs` 是独立的响应式样式回归：在临时 profile 里灌入长中文分镜、首/尾帧提示词与音效文本，覆盖三款皮肤、继续创作首页与 7 个模块（含首/尾帧提示词块）、19 个视口宽度与 11 个「窄主面板嵌在宽窗口」宽度，自动检查页面/卡片/表格行横向溢出、内容区纵向滚动、按钮/标签文字越界、控件重叠、文本框与操作列高度和窄屏堆叠宽度，并单独验证改写弹窗、Toast、保存提示药丸、文件夹说明浮层与素材收件箱在 280–520px 下的收口，同时输出全模块截图、窄屏弹窗截图与报告。

覆盖：7 步顶部流线导航与初始状态、**顶部已移除路径标签/项目名标签/目录结构标签，顶部「刷新项目素材」紧跟「素材收件箱」右侧，7 个模块页头均无「批量导入」/「刷新项目素材」**、**三款皮肤均无侧边栏（DOM 无 .subnav/#subnav，内容左对齐吃满宽度、无横向溢出）**、**参考风格中性表面断言（步骤/状态条/分镜卡用中性底，仅小图标红/绿：三皮肤下 done 图标为绿色、todo 图标为红色、卡片不整块变色）**、旧合并 md 只读导入（1232 字剧本 + 10 镜分镜表）、经 DSH 插件设置切换三皮肤 + 手帐字体/便签、**剧本生成（busy/spinner/按钮禁用）→ 手改 → 定稿落盘 → 自动生成角色提示词**、角色卡图片/灯箱/复制、**角色定稿 → 自动生成脚本**、脚本整段综合提示词右上角一键复制、**脚本手改定稿 → 自动生成关键帧提示词**、「刷新项目素材」识别新放入的 `04.关键帧/镜头1.png` 且不覆盖提示词、**关键帧定稿 → 自动生成分镜提示词**、分镜卡真实 `05.分镜` 视频带声弹窗 + 键盘 Enter、**逐镜分镜定稿 1/3 → 2/3 → 全部定稿才整模块变为已定稿**、声音建议生成/复制/定稿、成品只读展示/带声播放/确认定稿、三皮肤全绿截图、**上游变更不覆盖下游 + 琥珀「上游已更新」角标 + 手动重新生成覆盖确认**、刷新后状态恢复、**模型失败显示错误条且保留原文（无假模板）**、顶部「重置进度」后从固定文件重新补齐、脚本/关键帧/分镜边界安全的写接口校验（非法 stage / fileKey / final 只读 / 不存在目录 404）、文件夹扫描器兼容 7 目录布局等。

「单条重生成与不自动覆盖」专项覆盖：剧本定稿不覆盖已有角色提示词、角色定稿不覆盖已有 10 行脚本（0 次模型调用、保留原内容与未定稿状态、toast 提示未自动覆盖）、关键帧重新定稿不覆盖已有分镜且保留逐镜定稿状态；手动「重新生成整份脚本/分镜提示词」确认后才覆盖；角色B/角色A（定稿态直接点→确认后自动解锁）单条重生成只改本条、不动其他角色与全局风格并同步写入 `.md`；全局风格单条重生成；脚本镜头2单镜重生成（其他镜不变、落盘同步）与顶部整份重生成；关键帧镜头2单条重生成；分镜逐镜隔离（镜头1、3已定稿时对镜头1单条重生成只把镜头1恢复未定稿，镜头3保持已定稿且内容不变）；声音 BGM 与单镜音效分别单条重生成；单条重生成模型失败保留原文、坏 JSON 自动重试一次成功（截图 `plugin-45-item-regen-char.png`、`plugin-46-item-regen-storyboard.png`）。

「P1 体验」专项覆盖（`run-p1-experience-test.mjs`）：打开项目进入继续创作首页、七步状态与上游更新优先跳转、空白项目、首页视图刷新恢复、改写弹窗取消/空要求拦截、四种改写方式的真实 Host 参数传递、单条内容与定稿隔离、历史恢复及首帧改写保留尾帧。

「P0 体验」专项覆盖（`run-p0-experience-test.mjs`）：整模块与单条生成改为可取消后台任务——任务条显示目标模块与已等待秒数、可「去查看」跳转到任务所属模块且任务不中断、可「取消生成」并真实中断 Host 侧模型流（`AbortController` + `/api/flow7/generate-cancel`），取消后现有内容不被改动；同一项目同一时间只跑一个模型任务，且编辑锁只限任务所属模块（剧本生成中其他模块仍可编辑与单条重生成）；任务在其他模块完成时只刷新顶部与 toast，不打断当前输入焦点/光标/滚动；刷新后不残留假任务条、已恢复内容正确。生成历史：每次重新生成前把旧版快照存入 `f.history`（每键最多 8 版、最多 40 键，导出快照有界截断），模块级与单条级都支持逐行 diff 对比与一键恢复，恢复前当前内容再入历史可切回，恢复结果同步落盘；历史条目在导出快照中有界保留。连续审片：分镜页新增「全部 / 待审片 / 已定稿 / 新导入待审」筛选与「连续审片」入口，审片窗口带声播放当前选用版本、显示镜号进度与建议秒数/提示词，支持上一镜/下一镜、方向键切镜、播完自动下一镜（可关，专项用真实 ended 事件验证自动切镜）、审片内定稿后自动跳下一待审镜头并同步顶部进度；同一镜头有多版视频时可 A/B 并排播放并「选用这版」，主播放器与绑定清单同步切换，且选用结果在 4 秒素材自动轮询后仍保持（修复了旧快照顶回选用版本的竞态）；全流程 0 个 pageerror / console error。

「选择文件夹」两段按钮与「开始造梦」专项覆盖：点「选择文件夹」左段直接调原生系统选目录、绝不出现 `#dlg-folder`，取消不改动项目、失败弹 toast、空外层文件夹 A 直选成功；两段结构（原左段 + 竖线分隔 + SVG 圆圈问号）、悬浮左段不弹说明、悬浮 `?` 显示 7 模块目录结构说明且位置不越界、说明卡可移入停留、Esc / 外部点击关闭、键盘聚焦展开、三皮肤说明卡截图（`plugin-41-folder-split-tip-*.png`、近景 `plugin-44-folder-split-closeup-*.png`）；「开始造梦」按钮紧邻两段按钮右侧、可聚焦的 `aria-disabled` 状态与点击说明、目标路径提示；弹窗 7 目录预览与可访问性；空名称内联错误；路径穿越/非法名称由真实接口拒绝且不产生目录；请求进行中输入/提交/取消锁定与 aria-busy；结构化 404 不误报“重启 DSH”且不把名称标无效；提交后磁盘出现 `A\<项目名>` 与恰好 7 个空目录；自动进入空剧本工作区；刷新后仍恢复新项目与外层 A；从新项目再次创建得到同级项目而非嵌套子目录；三款皮肤弹窗截图（`plugin-37…plugin-40-dream-*.png`）。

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
| GET | `/video-workbench/api/model-settings` | 返回插件模型覆盖 `selected`、DSH 默认模型 `defaultSelection`、生效模型 `effectiveSelection` 与 DSH 可选模型分组 `groups`（来自 `modelController.catalog()`，带 `ctx.llm` 目录回退） |
| POST | `/video-workbench/api/model-settings` | 设置 / 清除插件生成模型：body `{ selection: { provider, model, reasoningEffort? } \| null }`；保存前按 DSH 可选模型目录与推理强度校验（不在目录 400），写入 `state.json` 的 `modelSelection` 字段 |
| POST | `/video-workbench/api/flow7/write` | 写固定文件：body `{ rootDir, fileKey, content }`（整段字符串）或 `{ rootDir, fileKey, payload }`（由 Host 用 `flow7.js` 统一序列化；`keyframe` 的 `items[]` 支持可选 `lastPrompt`，非空时序列化为 `### 首帧提示词` / `### 尾帧提示词` 子段，空则保持旧纯文本格式）；`fileKey ∈ script/char/storyboard/keyframe/shot/sound`，原子写、防路径穿越；`final` 拒写（400） |
| GET | `/video-workbench/api/flow7/history?rootDir=<项目根目录>` | 读取项目内 `.video-workbench-history.json`（不存在时不创建文件，返回 `{ ok, exists, storage, history }`；若存在全局只读兜底记录则一并合并返回） |
| POST | `/video-workbench/api/flow7/history` | 项目内历史写入：`action: 'push'` + `{ rootDir, entry }`（单条压入，按 `entry.id` 幂等去重）或 `action: 'merge'` + `{ rootDir, history }`（按 `id` 合并去重、按时间倒序裁剪至每 key 8 版 / 40 key，用于旧状态迁移与失败重试补偿）；按项目加锁、原子写 + `.bak`，返回 `{ ok, storage: 'project' \| 'global-fallback', history, ... }`；项目不可写时自动落 `state.json` 的 `historyFallback`（`modelSelection`、`historyFallback` 均不会被 `/api/state` 快照覆盖）；损坏且无 `.bak` 返回 500 `HISTORY_CORRUPT` 且不改写原文件 |
| POST | `/video-workbench/api/flow7/media/upload` | 二进制流式导入媒体（body 为原始文件字节，`application/octet-stream`）：query `rootDir / targetType / targetKey / slot / name`；非覆盖复制进模块目录、SHA-256 去重、写 `.video-workbench-media.json`，返回 `{ ok, item, manifest, media, folderId }`；单文件上限 2 GB（413） |
| POST | `/video-workbench/api/flow7/media/import` | 按本机路径批量复制导入：body `{ rootDir, items:[{ sourcePath, targetType, targetKey, slot }] }`（≤100 项），逐项返回成功/失败，源文件不动、目标不覆盖 |
| POST | `/video-workbench/api/flow7/media/update` | 更新槽位绑定/选用：body `{ rootDir, action, ... }`，`action ∈ select / unbind / move / undoImport / bind`；`unbind` 解除绑定并将无其他槽位共用的文件移入 `素材收件箱/`（返回 `inboxRel` 与 `inboxFiles`）；`undoImport` 对直接导入的新副本删除哈希未变副本，对从收件箱移入（`fromInbox`）的文件则移回 `素材收件箱/` |
| POST | `/video-workbench/api/flow7/media/inbox/upload` | 二进制流式上传暂存素材到项目 `素材收件箱/`（query `rootDir, name`）：同字节去重、重名 `-v2` 非覆盖，返回 `{ ok, rel, name, url, inboxFiles, manifest }` |
| POST | `/video-workbench/api/flow7/media/inbox` | 磁盘收件箱操作：body `{ rootDir, action }`，`action ∈ list / assign / remove / targets`；`assign` 按指定归属把文件从 `素材收件箱/` **移动**到目标模块目录并绑定（逐项返回 `results`），`targets` 保存手动归属建议，返回最新 `inboxFiles / manifest / media` |
| POST | `/video-workbench/api/flow7/generate` | 真实调用 DSH 模型：body `{ stage, data, jobId? }`（`stage ∈ script/char/storyboard/keyframe/shot/sound`；`data.target.kind` 支持 `keyframeLast` 单条尾帧重生成；`data.shotRefs` 为前端自动检测的各镜首/尾帧与参考候选图实况，Host 据此给模型逐镜自动选视频提示词写法；`jobId` 用于把本次生成注册为可取消任务）；system 按 stage 自动注入对应 1 份 `prompt-packs` 规则包，走 `ctx.llm.stream({ provider, model, reasoningEffort?, sessionId:'dsh-video-workbench-flow7', system, messages, maxTokens, signal })`（优先用 `modelSelection`，否则用默认模型），校验 JSON（格式不合格或推理耗尽 token 时重试 1 次，重试时加倍 maxTokens 并切低推理档；用户未指定推理强度时默认传 `low`，模型不支持该档位则自动回退不传），返回 `{ ok: true, result, model, modelSource, usage, promptMeta }`；模型不可用 503 / 输出不合格 502 / 输入不合法 400 |
| POST | `/video-workbench/api/flow7/generate-cancel` | 取消在途生成任务：body `{ jobId }`；命中时 abort 对应 `AbortController` 并返回 `{ ok: true, canceled: true }`，未命中返回 `{ ok: true, canceled: false }`；取消后现有内容不被改动 |

状态文件：`$DSH_PROFILE_DIR/video-workbench/state.json`（桌面宿主未设 `DSH_PROFILE_DIR` 时为 `$DSH_HOME/video-workbench/state.json`，`$DSH_HOME` 默认 `~/.dsh`；兼容只读回退旧的 `~/.dsh-video-workbench/state.json` 并在下次保存迁移）。已授权本地目录与最近列表保存在同目录 `folders.json`。`state.json` 保存皮肤偏好、插件生成模型 `modelSelection`、7 模块定稿/版本等工作流元数据（`flow7ByProject`）以及只读项目的历史兜底 `historyFallback`（`modelSelection` 只由 `/api/model-settings` 写入、`historyFallback` 只由历史存储管理，`/api/state` 快照保存均不会覆盖或清除它们）。当前文本正文保存在各模块固定 `.md` 文件，生成历史保存在项目根目录 `.video-workbench-history.json`，两者均随项目文件夹搬移。

## 边界

- 随包仍附带两份样片素材与只读快照数据（xmas / su），但**不会作为默认项目加载，也不会出现在下拉框或页面里**；只有你通过「选择文件夹」打开的真实本地项目才会被扫描和编辑。**7 模块文本落盘与模型生成始终针对当前项目的 `rootDir`**。媒体只在用户主动导入/确认收件箱时向对应模块目录**新增副本**并写 `.video-workbench-media.json`（不修改已有媒体；缺少模块子目录时按需创建）。本地项目通过左上角文件夹选择器实时扫描（深度 ≤ 4、文件数 ≤ 12000）。
- 文件夹选择器也接受空目录或只含子目录的容器作为「外层文件夹 A」；新项目创建后仍以 A 为目标，项目内记住的 `dreamRoot` 随 `state.json` 保存。新项目初始无镜头、无固定 `.md` 文件，直到你在工作台里生成或输入并定稿才会落盘。
- 模型生成只产出**文本**（剧本 / 提示词 / 声音建议），不生成图片、视频、音频，也不做剪辑 / 合成 / 配音；提示词复制去外部平台后的产物可直接拖进卡片/收件箱自动归档，手动放回目录后也会自动识别。
