# 提示词规则包来源与裁剪说明

最后核查与整理日期：2026-12-24（第二版：撤掉模型/生成方式选择器，按 6 个生成环节一对一强化剧本、角色图、脚本、关键帧图、视频描述与声音提示词）。所有 `.md` 均**用自己的话重新编写为适配本插件 JSON 契约的中文规则**，不把外部 SKILL.md 整篇拼进上下文，也不带外部技能里的工具调用、付费确认或画布 ID 标签。

## 六个环节与采用的高分技能来源

| 规则文件 | 对应生成环节 | 采用的高分来源（核查时人气） | 许可证处理 |
|---|---|---|---|
| `script-writing.md` | 剧本 `script` | ① 即梦官方桌面技能 `story-script`（本机客户端内置）；② Oh Story `short-drama-write` 及 `references/dialogue-craft.md`（`zenstory-ai/drama-skills` ★6,183，skills.sh `short-drama-write` 5,736 安装） | 即梦官方：提炼思想重写（不照搬原文、不带文件写入/询问流程）；Oh Story：MIT（署名见 `LICENSES.txt`） |
| `char-image.md` | 角色图片提示词 `char` | ① 即梦官方 `story-asset-image`；② Oh Story `short-drama-image-prompts` 及 `references/character-and-look.md`（skills.sh 5,431 安装） | 同上 |
| `storyboard-craft.md` | 脚本（分镜脚本）`storyboard` | ① 即梦官方 `storyboard-design`（切镜标准、心理/修辞转表演细节）；② Oh Story `short-drama-storyboard` 及 `references/shot-craft.md`（skills.sh 6,247 安装：唯一职责、动作主落实镜头不重复、对白先估时再定镜长、CON-01 相连边界） | 同上 |
| `keyframe-image.md` | 关键帧图片提示词 `keyframe`（首帧+尾帧成对） | ① 即梦官方资产生图规则；② Oh Story `short-drama-storyboard` 首尾成对（`shot-craft.md`：首帧只投影起点删掉终点元素，尾帧只投影终点删掉起点残留）与 `short-drama-image-prompts` 连续性锁 | 同上 |
| `video-prompt.md` | 分镜视频描述 / 视频提示词 `shot`（自动按槽位参考图选写法） | ① `dexhunter/seedance2-skill` 中文 `seedance-prompt-zh`（★4,700，MIT）：`@图片` 用途绑定、运镜词库；② Seedance 2.0 / 2.5 官方方法论（本机 AiToEarn 内置指南）：参数分离、2.0 不用数字时间戳、独立精确角色句 `@图片N作为首帧。`/`@图片N作为尾帧。`、一人一图防双胞胎、单视图参考优于三视图拼图；③ Oh Story `short-drama-video-prompts` 及 `motion-recipe.md` / `camera-audio-continuity.md`（skills.sh 5,739 安装）：图生只写运动、起点→因果动作→终点、台词逐字一次、配乐归时间线层 | 提炼原则自行组织模板；`dexhunter` 与 Oh Story 的 MIT 全文保留在 `LICENSES.txt` |
| `sound-prompt.md` | 声音提示词 `sound`（`bgm` 音乐提示词 + `cues[].sfx` 音效提示词） | ① **MiniMax 官方 `music-caption-rewriter`**（`minimax-ai/minimax-music3` ★1,089，skills.sh 1,524 安装）：Global Metadata / Vocal Details / Arrangement 三段式音乐提示词结构、BPM 给区间不伪造精确值、段落间写乐器进出与能量弧线；② **即梦官方 `voice-gen`**：音效五要素“空间环境+声源与动作+材质质感+远近强弱+出现时机”，音乐公式“风格用途+情绪+乐器+速度+进入发展+音量收尾（不压人声）”；③ Oh Story `camera-audio-continuity.md`：单镜不烧独立 BGM（配乐归时间线层统一铺，画内音乐声源单独标注）、环境底声跨镜一致延续、区分 dialogue/VO/OS/SFX/ambience | MiniMax 仓库未标 LICENSE：只借鉴三段结构思想，未复制其模板文本；即梦官方只提炼公式重写；Oh Story 声音规则见 MIT 署名 |

## 核查后未采用或剔除的内容

- ClawHub 上 `aguo333/ai-video-script`（37 星 / 1.87 万下载）：已下载正文检查，提示词模板以 Midjourney `--ar 16:9` 参数和 `4K quality` 画质词为主，不适合即梦 Seedance，故不采用。
- ElevenLabs `music`（2.3 万安装）与 `sound-effects`（2.5 万安装，MIT）：正文绝大多数是 Python/TS/CLI 调 API 代码，提示词方法密度远低于即梦 `voice-gen` 与 MiniMax `music-caption-rewriter`，未直接采用（保留 MIT 感谢但无需复制声明）。
- `square-zero-labs/video-prompting-skill`、`h3-prompt-writing`、`scenario-*`：偏跨模型路由或海螺 API，本版按用户要求固定为即梦/Seedance 优化并在后台自动判断参考方式，无需暴露模型/方言选项。
- 代码渲染类高安装技能（hyperframes、video-shotcraft、cinematic-film）、AGPL-3.0 的 `openmontage`：均不适合作为即梦提示词规则包。

## 修改后生效

`plugin/lib/prompt-packs.js` 首次加载时把 6 个 `.md` 读入内存缓存；修改规则文件后需**完全退出并重开 DSH** 生效。
