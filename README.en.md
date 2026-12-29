# Dream Foundry · AI Video Production Workbench

English | [简体中文](README.md)

**From one idea to a well-organized AI short film.**

**Dream Foundry** is a local AI video production workbench for DeepSeek Harness (DSH). The repository is `dsh-video-pipeline`; the installable plugin package is `@makemehero008/dsh-video-pipeline`.

It organizes an AI-assisted video project into seven stages: **Script → Characters → Storyboard Script → Keyframes → Shots → Sound → Final Cut**. Write or have a DSH model draft and refine text and prompts in the workbench, finalize each stage, copy prompts to external tools to produce media, then bring images, videos, and audio back into the project to organize them by shot, choose versions, preview with sound, and approve the final cut in one place.

> It is not an image, video, or audio generator, and it is not a video editor. It covers the creative planning and prompt work before generation, asset organization after generation, and the human approvals and handoffs between stages.

## Interface preview

**Characters · turn a description into reusable prompts**

![Dream Foundry Characters page: two sets of character prompts, copy buttons, and reference portraits side by side](plugin/docs/market-roles.png)

**Shots · move each shot toward sign-off**

![Dream Foundry Shots page: ten shot cards showing video prompts, the selected media version, and per-shot sign-off status](plugin/docs/market-storyboard.png)

> Both screenshots use the Dark Studio skin. The same project can switch between Luminous Light, Handmade Journal, and Dark Studio.

The workbench UI is currently in Chinese. UI labels below are quoted in Chinese with an English gloss where useful; the interface and detailed linked docs have not been fully localized yet.

## Key features

- **The project folder is the workspace**: The seven-step bar at the top is both navigation and status. Each module maps to a fixed folder and file in the project, so you can open an existing project or create a blank one and start immediately.
- **Resume with a clear next step**: Projects open on **继续创作** (Continue Creating), a home view showing finalized stages, pending work, and upstream updates. **继续下一步** takes you to the appropriate module without generating or overwriting anything.
- **AI drafts, human approves**: Use the model configured in DSH to generate or revise text for the Script, Characters, Storyboard Script, Keyframes, Shots, and Sound stages, or write it yourself. Finalizing locks the content and records an explicit state. Upstream edits never silently rewrite downstream work: the downstream stage is marked in amber and you decide whether to regenerate it from the latest upstream content.
- **Prompts ready for production**: Generate a whole batch or use **按要求改写** on a single item with instructions such as “shorten to 4 seconds”, “use less camera movement”, or “keep the dialogue and change only the action”. Polish, expand, and shorten modes are also available, and the previous version remains restorable. Video prompts automatically choose the right style for each shot's actual first frame, last frame, and reference images: first-and-last-frame, first-frame image-to-video, multi-reference, or text-to-video. The Sound module produces BGM and sound-effect prompts you can paste into AI music and sound tools.
- **Organized media without renaming files by hand**: Drag images, videos, and audio onto cards, paste them, or file them through the Inbox. Identical content is deduplicated; different content with a duplicate name is kept as a new version instead of overwriting an existing asset.
- **Local previews and three skins**: Character and keyframe images open in a zoomable lightbox. Videos prefer the original file with its audio track and support seeking. The workbench offers three distinct layouts: Luminous Light, Handmade Journal, and Dark Studio.

## Quick start

### Try the prototype in a browser first

Open [workbench-prototype.html](workbench-prototype.html) in a modern browser. No dependencies or server are required.

This is a pure front-end UI prototype using built-in sample data from real short-film projects: model calls are simulated and edits live only in page memory, with nothing written to disk. [workbench-handmade-board.html](workbench-handmade-board.html) and [workbench-dark-studio.html](workbench-dark-studio.html) are separate storyboard-board style explorations from the visual-selection phase, not features of the installable plugin.

### Install the DSH plugin

Prerequisites: a compatible DSH installation (the `engines.dsh` field in [plugin/package.json](plugin/package.json) declares `>=0.3.0-rc.2 <0.5.0-0`, covering DSH `0.3.0-rc.2+` on the 0.3.x and 0.4.x lines, including prereleases), and, for AI text generation, a usable model configured in DSH.

1. In DSH's plugin manager, install a local bundle and point the target at this repository's [plugin](plugin) directory.
2. Refresh or reopen DSH as prompted. A **造梦工厂** (Dream Foundry) entry appears in the sidebar.
3. Go to **DSH plugin management → 造梦工厂 → Settings** and choose the prompt-generation model and skin. Generation follows the DSH default model by default, or you can pick any model currently offered by DSH. This setting does not change DSH's global default model.
4. Open the workbench and click **选择文件夹** (Choose Folder) to load an existing project. Alternatively, select an outer folder and click **开始造梦** (Start Dreaming) to create a blank project with its seven module folders.

### A typical round

1. On **剧本** (Script), enter an idea to generate a story, or write or paste your own, then finalize it.
2. Once finalized, an empty downstream stage gets a generated draft. Copy the prompts to outside tools such as Jimeng, Seedance, or Suno to produce media.
3. Drag character sheets, keyframe images, and shot videos onto their cards or into **素材收件箱** (Media Inbox), then select the active version.
4. Finalize shots one at a time, approve the sound plan, preview the finished video with sound, and confirm it. Later edits can start by manually unlocking a stage or regenerating just one item.

## The seven-stage workflow

| Stage | Project folder | Fixed file written by the plugin | What it is for |
|---|---|---|---|
| Script | `01.剧本` | `剧本.md` | Write or generate the story; finalizing it can trigger character-prompt drafts. |
| Characters | `02.角色` | `角色提示词.md` | Manage per-character image prompts; import and view character reference images. Finalizing can trigger a storyboard-script draft. |
| Storyboard Script | `03.脚本` | `分镜脚本.md` | Generate the global style and aspect-ratio direction, and edit each shot's framing and camera movement, action, transition, and suggested duration; finalizing can trigger keyframe-prompt generation. |
| Keyframes | `04.关键帧` | `关键帧提示词.md` | Edit first-frame and last-frame prompt pairs, then import and choose first, last, and candidate reference images. Finalizing can trigger shot-prompt generation. |
| Shots | `05.分镜` | `分镜提示词.md` | Generate and manage per-shot video prompts, import videos, and switch the active version; finalize shots individually. |
| Sound | `06.声音` | `声音方案.md` | Write the overall BGM prompt and per-shot sound-effect prompts, and audition audio placed in the folder. Only the plan is finalized; no audio is generated. |
| Final Cut | `07.成品` | None (confirmation state is stored with the plugin state) | Preview finished videos with sound, import new cuts, and confirm the final cut. |

How the handoffs work:

- A downstream draft is generated automatically **only when that downstream stage is empty**. If it already has content, finalizing the upstream stage preserves it and reports that nothing was overwritten.
- After an upstream stage changes, downstream stages are marked **上游已更新** (upstream updated) but keep their existing content. They update only after you explicitly regenerate and confirm the overwrite. Shots can be unlocked one at a time. Re-finalizing keyframes clears per-shot finalization progress when the shot prompts are regenerated.
- Plugin-managed text is written atomically only to the fixed files listed above. Older combined drafts (for example, `01.剧本/圣诞短剧_剧本与分镜脚本.md`) are never overwritten; they are read-only inputs for an initial draft when the fixed file is missing. Media copies are added only during an explicit import or archive action.
- The folder names are conventions rather than mandatory names: the scanner also recognizes older layouts (`角色资产`, `关键帧`, `视频素材`, `成片`, and earlier separated project layouts). See the [plugin manual](plugin/docs/MANUAL.md) for the recognition rules.

## Project data, persistence, and sync

- **Inside the project**: Fixed Markdown files are readable copies of the text on disk. Media is stored without overwriting existing files in the corresponding module folders, and slot assignments plus the active version are recorded in `.video-workbench-media.json` at the project root. Copying or moving the whole project folder carries its text, media, and bindings with it; plugin-managed draft and approval state is described below.
- **Plugin state**: Drafts, finalized flags, upstream version numbers, per-shot approvals, skin preference, and model selection are kept in `state.json`. If `$DSH_PROFILE_DIR` is set, the path is `$DSH_PROFILE_DIR/video-workbench/state.json`. Otherwise, with `$DSH_HOME` as the base directory (falling back to the user's home directory), the path is `<base>/.dsh/video-workbench/state.json`, which defaults to `~/.dsh/video-workbench/state.json`. Recently opened folders are recorded in `folders.json` in the same directory.
- **Local first**: Reading, writing, and previewing project files happens on the local machine. There is no additional server, account, database, or cloud sync. Only text generation calls the model service configured in DSH; DSH manages the credentials, and the plugin ships no model API keys.
- **Your original assets are left intact**: The plugin adds copies, writes binding metadata, and manages the temporary and imported copies it creates. Uninstalling the plugin does not delete the state in the DSH profile or the fixed Markdown files already written into project folders.

## Three skins

Switch skins in **DSH plugin management → 造梦工厂 → Settings**. The choice applies immediately and persists. There is no skin selector inside the workbench; all three skins share the same data and functionality.

| Skin | Character |
|---|---|
| **Luminous Light** (`晨光纸白`) | Warm paper-white background, soft white rounded cards, ink-black buttons, and orange-red accents: a restrained everyday workspace. |
| **Handmade Journal** (`手作手帐`) | Paper texture, a self-hosted LXGW WenKai handwritten-style typeface, taped paper cards, and a right-hand sticky-note rail. |
| **Dark Studio** (`暗场剪辑台`) | Graphite dark surfaces, amber-orange accents, a full-width stage bar, and a wide canvas for long editing sessions. |

## Repository layout

```text
.
├── plugin/                       Installable DSH plugin
│   ├── lib/
│   │   ├── host.js               Host routes, state, folder picker, read-only media streams
│   │   ├── flow7.js              Seven-stage workflow, model calls, Markdown I/O
│   │   ├── flow7-config.js       Single source for stage keys, folders, files, and upstream links
│   │   ├── folder-scan.js        Project scanner and legacy-layout compatibility
│   │   ├── media-import.js       Media import, dedupe, versions, and bindings
│   │   ├── prompt-packs.js       Loads and assembles stage-specific prompt rules
│   │   └── client.js             Built front-end bundle (generated, do not edit by hand)
│   ├── src/                      Formal front-end source (runtime-core, flow7 slices), templates, styles
│   ├── prompt-packs/             Six generation rule packs with sources and licenses
│   ├── assets/                   Bundled sample media and Handmade Journal font
│   ├── test/                     Playwright end-to-end tests and style regression audit
│   ├── docs/MANUAL.md            Detailed Chinese plugin manual
│   ├── cordis.patch.yml          DSH Host plugin registration
│   └── package.json              Plugin manifest and version constraints
├── workbench-prototype.html      Standalone pure front-end interactive prototype
├── prototype.css / prototype.js  Prototype styles and runtime (design demo only, not a build input)
├── workbench-handmade-board.html Handmade Journal style exploration
├── workbench-dark-studio.html    Dark Studio style exploration
├── PRODUCT.md                    Prototype product facts and scope
├── DESIGN.md                     Visual rules, design tokens, and interface structure
├── prototype-assets/ / vibe_images/ Sample media and design references
└── plugin/assets/                Sample media and fonts packaged with the plugin
```

Further reading (currently in Chinese):

- [插件手册](plugin/docs/MANUAL.md) — installation, every interaction, Host APIs, and file rules.
- [SOURCES.md](plugin/prompt-packs/SOURCES.md) and [LICENSES.txt](plugin/prompt-packs/LICENSES.txt) — origins, adaptation notes, and third-party licenses for the prompt rule packs.

## Development and verification

The built front-end file [plugin/lib/client.js](plugin/lib/client.js) is composed purely from formal sources in [plugin/src](plugin/src) plus `lib/flow7-config.js`, never from the repository-root prototype. Do not edit it by hand; it is marked `linguist-generated` in `.gitattributes`. Stage keys, folders, filenames, and upstream relations are maintained only in `plugin/lib/flow7-config.js` (imported by the Host and injected into the client as `FLOW7_SHARED_CONFIG`). Node.js 22 and locked npm development dependencies are used for verification; no personal Playwright or sample-project paths are hard-coded.

First-time setup (PowerShell):

```powershell
cd plugin
npm ci
npx playwright install chromium
```

Run commands from `plugin`:

- `npm run build` composes formal sources into `lib/client.js` (run it and commit the bundle after front-end or stage-config edits).
- `npm run check:build` verifies committed `lib/client.js` matches a fresh composition of the current sources.
- `npm run check:syntax` checks every JS/MJS file under `lib`, `scripts`, `src`, and `test`.
- `npm run test:unit` runs fast Node built-in unit tests for Markdown, model normalization, path/target validation, naming, manifest migration, and build/config contracts.
- `npm run test:e2e` runs the main UI, P0/P1 experience, duration, empty/migration, state-recovery, and concurrent-merge suites.
- `npm run test:p0` covers background generation, history, and review; `npm run test:p1` covers the resume home and instruction-based item revisions.
- `npm run test:style` runs the responsive layout audit.
- `npm test` runs unit, browser, and style suites; `npm run verify` also rebuilds, checks bundle consistency, and checks syntax first.

`playwright` is a development dependency only; the plugin has no npm runtime dependencies. Optional `CHROMIUM_EXECUTABLE_PATH` and `PLAYWRIGHT_PACKAGE_DIR` environment variables override the default Playwright browser/package lookup. Fixtures are generated in temporary directories and tests do not touch personal project folders. CI is defined in [.github/workflows/ci.yml](.github/workflows/ci.yml) on Windows with Node 22, including a check that committed `lib/client.js` matches a clean build.

Production code does not scan personal folders or original sample videos unless configured. `DSH_VIDEO_WORKBENCH_SCAN_DIRS` sets extra default scan roots (using the OS path delimiter), and `DSH_VIDEO_WORKBENCH_ORIGINAL_DIRS` is a JSON map such as `{"xmas":"/path/to/project"}`. Missing or invalid optional paths fall back cleanly.
- After installing an update, front-end bundle-only changes usually load with a refresh or `Ctrl+R`. Changes to [host.js](plugin/lib/host.js), [flow7.js](plugin/lib/flow7.js), or the rule files under `prompt-packs/` require **quitting and reopening DSH completely** so the new Host code and rule cache are loaded.

## Scope and current limitations

- The plugin generates **text only** (scripts, prompts, and sound plans). It does not generate images, videos, or audio, and it does not provide timeline editing, compositing, voiceover, or subtitle authoring. Those steps still happen in external tools such as Jimeng, Seedance, and CapCut.
- The native folder picker currently supports Windows only; other platforms need an adapter first.
- The folder scanner is limited to a depth of four levels and 12,000 files. Direct video playback depends on the codecs built into Chromium; some `.mov`, `.webm`, or `.mkv` files may need transcoding first. See the [plugin manual](plugin/docs/MANUAL.md) for the full limits.
- The browser prototype is for demos and design review only. It is not connected to a live model and does not write local files; install the plugin for actual work.

## License

[plugin/package.json](plugin/package.json) declares the plugin under the MIT License. The bundled prompt rule packs adapt third-party methods and retain the MIT notices in [LICENSES.txt](plugin/prompt-packs/LICENSES.txt). The Handmade Journal typeface is licensed under the SIL Open Font License 1.1; see [LXGW-WenKai-OFL.txt](plugin/assets/fonts/LXGW-WenKai-OFL.txt). Keep these notices when redistributing.
