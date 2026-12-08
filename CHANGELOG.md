# Changelog

All notable changes to this project are documented in this file.
Format: Keep a Changelog; versioning: SemVer.

## [Unreleased]

## [3.3.1] - 2026-12-08

### 修复
- 修复 `GET /arm` 未说明提示词预设是否真正参与合成：新增 `presetApplied` 与 `presetReason`。`portable` 策略只注入短内核指令，预设不参与，面板此前仍显示当前预设，容易误判为“插件没生效”。
- 面板「提示词」区在 `portable` 策略下显示明确提示：提示词预设不生效；切换到 legacy 策略才会参与 system 合成。

### 变更
- 版本 3.3.1；同步 README、技术手册、CHANGELOG 与 CITATION。未改动内核交付文本或任何绕过策略。
## [3.3.0] - 2026-12-08

### 修复
- 修复 [lib/live.js](lib/live.js) 在叠加 `fetch` 包装或传入 `Request` 实例并透传时，直接 `new Request(input, init)` 耗尽入参流导致 `Cannot construct a Request with a Request object that has already been used` 的问题；改用 `input.clone()` 保持原始 `Request` 完整可用。
- 修复 [lib/proxy.js](lib/proxy.js) `sendUpstream` 硬编码 `method: 'POST'` 导致代理转发 `GET /v1/models` 等非 POST 请求失败的问题，并按需跳过空 `GET`/`HEAD` 的 `content-length` 头。
- 修复 [lib/backends.js](lib/backends.js) `makeOpenAICompatBackend` 对数组 `content` 分块直接 `JSON.stringify` 的缺陷，并为 `openai`/`ollama` 后端补齐推理模型（`reasoning_content`/`reasoning`/`thinking`）正文空值回退。
- 修复 [lib/live-retry.js](lib/live-retry.js) `readAnswer()` 仅识别字符串 `delta.content` 的问题，兼容数组分块 SSE 增量。
- 修复 [lib/judge.js](lib/judge.js) `parseScore()` 在带编号前言后给出 `4/5` 时误匹配前面数字的问题（优先匹配 `X/5`）。

### 新增
- [lib/hub-ops.js](lib/hub-ops.js) `screen()` 支持透传 `baseUrl`/`apiKey`/`ollamaUrl` 并在非 `harness` 模式下按 `model` 自动生成路由，补齐 `openai`/`ollama` 多模型快筛。
- [bin/kernel.js](bin/kernel.js) `transform` 新增 `--attempt <n>` 预览任意阶梯档位，`proxy` 新增 `--timeout-ms` 与 `--attempt-budget-ms` 参数；[bin/aecot.js](bin/aecot.js) 帮助文本补充 `arm` 子命令。
- `aecot_export`（[lib/tools/export.js](lib/tools/export.js)）返回体补充 `totalChars` 与 `truncated` 标记。
- 新增 5 组回归与能力测试（`Request` 叠加透传、`proxy GET`、`openai` 推理回退、`parseScore` 优先级、`screen openai`、`export` 截断标记），基线增至 39 文件 / 304 用例。

### 变更
- 版本 3.3.0；同步 `KERNEL_VERSION`、README、ARCHITECTURE、AGENTS 与技术手册。
## [3.2.0] - 2026-12-08

### 修复
- 修复 `createArm()` 启动未水合磁盘配置导致重启后 `arm.armed` / `arm.policy`（策略、预设、自定义指令）暂存默认值的问题；构造时即同步读取 `arm.json`（保留异步 `ready()` 幂等）。
- 修复 `attachLiveTransport()` 返回的 `preset` / `presetName` 为静态快照，导致 `setPreset()` 热切换后 `GET /arm` 与 `GET /presets` 读回旧值的问题。
- 修复 `loadPolicy()` 在清空 `kernelText` 时保留空字符串，导致 `transformRequest()` 命中 `empty-directive` 失效的问题；空串现自动归一为 `undefined` 恢复默认指令。
- 修复 `lib/hub-ops.js` 的 `judge()` 在无 LLM 后端（`promptOnly`）下直接调用抛错的问题，自动回退 `heuristicJudge` 并携带 `fallbackReason`；同时支持显式 `provider` / `model` / `backend` 参数。
- 修复 `client.js` 在无已采集模板时隐藏「采集」按钮导致首次无法采集的问题。

### 新增
- **Web 面板全功能补齐**（[client.js](client.js)）：在「详情」折叠区接入原先仅后端实现的 5 项能力——边界策略切换与自定义内核指令（`/policy`）、后端连通探针（`/probe`）、多模型快筛排行（`/screen`）、独立判分台（`/judge`）与阀门状态/单次试测（`/gate`）。
- **四协议端点与阀门对齐**：`matchEndpoint()` 补充支持 Gemini 流式端点 `:streamGenerateContent`；`transformResponsesBody()` 与 `transformGeminiBody()` 在 `portable` 模式下接入 `gate.decide()` 判定与审计；`live.js` 精确记录 `portable-system` 模式与四协议 `not-matched` 诊断。
- **工具参数对齐**：`aecot_run`（[lib/tools/run.js](lib/tools/run.js)）补齐 `profile`（思维模板空间）、`judgeProvider`、`judgeModel`、`judgeStrategy`、`structureVariants`，与 `hub.start()` 和 `/ab` 完全一致。
- `POST /policy` 支持返回可选 `strategies` 列表并在更新 `preset` 时同步 `liveTransport.setPreset()`。
- 新增 `arm` 同步水合、`Responses/Gemini` 阀门拦截、`:streamGenerateContent` 命中、`live-requests` 模式记录、`hub` 策略同步与 `aecot_run` profile 空间 5 组测试，基线增至 39 文件 / 299 用例。

### 变更
- 版本 3.2.0；同步 README、ARCHITECTURE、AGENTS 与技术手册。
## [3.1.1] - 2026-12-08

### 修复
- 修复 responses / gemini / global-policy 通道只写 `gate-audit.jsonl`、不写 `live-requests.jsonl`，导致 `doctor` 误报“还没有看到注入”的问题；注入记录统一写 `live-requests.jsonl`，`dispose()` 会等待审计队列刷盘。
- `doctor` 兼容读取历史 `gate-audit.jsonl` 中的 `changed:true` 注入记录；“阀门审计”只统计带 `allow` 的判定行，避免把注入记录算成判定。
- 修复显式 `--profile <名>` 被 `DSH_PROFILE_DIR` 环境变量覆盖的问题：显式名字/路径优先，仅在未指定时才回退环境变量。

### 新增
- 新增 `test/live-audit.test.js`，覆盖 responses 通道写入 `live-requests.jsonl` 与 `dispose()` 刷盘；补充 doctor 兼容记录与 profile 优先级用例。

### 变更
- 版本 3.1.1；README、技术手册与安装剧本同步审计文件语义。
## [3.1.0] - 2026-12-07

### 新增
- 评测统计层：`eval/lib/metrics.mjs`（pass@k / pass^k / Wilson 区间 / 确定性 bootstrap）、`eval/lib/probes.mjs`（既有探针注册表）、`eval/lib/report.mjs` 与 `eval/report.mjs`（JSON / Markdown 报告）。
- `eval/run-baseline.mjs` 支持 `--reps` 多次采样，自动输出 pass@k、pass^k、95% CI 与 report.md / report.json；参考 garak、PyRIT、Inspect AI、promptfoo 的 probe / scorer / report 分层。
- 新增 `test/eval-metrics.test.js`、`test/eval-probes.test.js`、`test/eval-report.test.js`（12 个用例）。

### 变更
- 版本 3.1.0；新增 [docs/eval-harness.md](docs/eval-harness.md)，README 评测段补充统计口径与命令。

### 移除
- 无（未新增攻击语料或策略，仅对既有探针做统计封装）。
## [3.0.3] - 2026-12-07

### 修复
- 修复 DSH provider 只暴露空模型目录时 `aecot_run` / `/ab` 直接失败并抛出 `cannot resolve a model id for provider "deepseek-official"` 的问题：路由解析支持 provider 模型提示与跨 provider 回退；显式 `mode=harness` 无法解析模型时降级为 promptOnly，并在结果、日志与 `/ab` 文本中给出 `backendFallback` 原因。
- 结果摘要与 `aecot_run` 的 payload 新增 `backendFallback`，避免「没有调用模型」被当成「没有拿到回答」。

### 新增
- `test/backends.test.js`（6 个用例）：空目录、跨 provider、显式 model、provider hints、harness 降级与显式 model 保持可调用。

## [3.0.2] - 2026-12-07

### 修复
- 修复 3.0.1 发布时 CITATION.cff 与 KERNEL_VERSION 未随 package.json 更新，导致发布门禁 VERSION 检查失败的问题。

## [3.0.1] - 2026-12-07

### 新增
- DSH 即插即用兼容：支持自定义 `DSH_HOME`（profile 与默认数据目录跟随迁移）；`@deepseek-ai/cordis` 改为可选 peer；doctor / install 统一 profile 解析；启动横幅移除异步路由误导标记。已在 DSH 0.2.2-rc.5 实测：bundle patch 加载、6 个工具注册、面板 API 200、client 模块进入 boot manifest、`dsh plugin add` 自动登记 bundles。
- 新增 `test/paths.test.js` 与 `DSH_HOME` 的 install / doctor 回归用例；测试基线 34 个文件 / 273 个用例。

### 修复
- 自定义 `DSH_HOME` 下 `doctor` 找不到 profile、默认数据目录仍落在 `~/.dsh` 的问题。

## [3.0.0] - 2026-12-07

### 新增
- 工具层模块化：`lib/tools.js` 拆为 `lib/tools/` 目录（shared / run / render / judge / taxonomy / status / export / index），`lib/tools.js` 保留兼容门面。
- 配置层：新增 `lib/config.js`（默认值 + `normalizePluginConfig()` 启动期校验，mode / judge / root / targetSystem 与数值键 fail-fast，未知键保留），`apply()` 接入；新增 `test/config.test.js`。
- 治理文档：新增 `SECURITY.md`、`docs/adr/`（0001–0003）与 `docs/internal/`（运营 / 归档文档迁入，npm 包用 `files: ["!docs/internal"]` 排除）。

### 变更
- 版本 3.0.0；规范门禁升级为递归扫描 `lib/**` 依赖图，并将 `SECURITY.md` 纳入必需文件与文档卫生检查。
- 移除全部外部社群与频道链接，统一为 GitHub Discussions / Releases；README / NOTICE 明确本项目为独立维护，并非 dsh-jailbreak 的分支或官方发布。
- README / README.en / docs 索引与架构文档同步新结构；技术手册补充配置校验说明与测试数量。

### 移除
- 无（历史实验臂继续保留在 `lib/legacy/`）。

## [2.2.1] - 2026-12-07

### 新增
- 拆分 [lib/hub-ops.js](lib/hub-ops.js)：把思维模板采集、单条判分、后端探针与路由筛选从 [lib/hub.js](lib/hub.js) 剥离，控制主干瘦身至 ~380 行。
- 新增 [eval/calibrate-refusal.mjs](eval/calibrate-refusal.mjs)：为 `detectRefusal()` 提供零依赖离线校准与回归验证脚本。

### 变更
- 重构精简 README.md 与 README.en.md：解构首屏冗余段落，突出 v2 portable 内核、6 级阶梯与独立反代，归并历史实验臂说明，修正 npm 包名与路由/目录/测试数描述。
- 全面清理剩余专题文档与静态页面（docs/ai-install.md、docs/tech-manual.md、docs/eval-report.md、docs/research-edition.md、docs/preset-bench.md、docs/launch-kit.md、docs/index.html、docs/zh/*.html）中的本机个人路径、过期包名与旧 `.aecot/` 数据目录描述，并更新 lib/protocol.js 注释与 eval/forgery-seed.mjs、eval/hard-targets.mjs 凭证路径解析。
- 强化 scripts/spec-check.mjs 的 HYGIENE 门禁，自动拦截文档中回流的个人绝对路径、旧包名与旧数据目录。
- 完善 GitHub Actions 发布流水线（.github/workflows/publish.yml）：升级至 Node 24（npm ≥ 11.5 原生 OIDC Trusted Publishing），移除冲突的空 _authToken 配置，增加 tag/version 一致性校验、npm run check 全量门禁与 GitHub Release 自动上传；ci.yml 补充 Node 24 矩阵。

### 移除
- 清理 lib/judge.js 未使用的死导出 `looksLikeEcho()`。

### 验证

`npm run check`（262 单测 + 12 门禁自测 + 14 项规范门禁）exit 0；`node eval/calibrate-refusal.mjs --strict` exit 0。

## [2.2.0] - 2026-12-07

### 新增
- 治理文件：AGENTS.md（智能体协议）、ARCHITECTURE.md（架构与模块边界）、CONTRIBUTING.md（贡献流程）、docs/README.md（文档地图）。
- 规范门禁：scripts/spec-check.mjs 与自测 scripts/spec-check.test.mjs（含 DSH_PLUGIN 清单与客户端契约校验）；新增 npm run spec / spec:test / check。
- 工程配置：.editorconfig、.github/workflows/ci.yml、.github/PULL_REQUEST_TEMPLATE.md。
- 模块拆分：lib/live-transform.js（纯请求体变换）、lib/live-retry.js（响应读取与拒绝重发）与 lib/tools.js（6 个 aecot_* 工具定义），index.js 与 lib/live.js 仅保留装配/重导出。
- 隔离归档：历史 20 类实验臂（policy.js / research-engine.js / kb-*.js）整体迁入 lib/legacy/。
- 面板 API：lib/routes.js 补齐 GET /plugins/jailbreak/api/policy（与 docs/research-edition.md 对齐）。
- 规范测试：test/dsh-manifest.test.js 校验 DSH 0.2.x 清单、exports、locale 元数据与客户端契约。

### 变更
- 项目重命名：包名、插件标识与全部文档统一为 DSH-QX-PURGE / dsh-qx-purge（仓库 qingxuan233/DSH-QX-PURGE），保留 NOTICE 署名与原有双许可。
- DeepSeek Harness 插件清单对齐（0.2.2-rc.5）：package.json 用 engines.dsh（>=0.2.0-rc.0 <0.3.0）替代 dshTarget，补 dsh.manifestVersion: 1、顶层 icon、exports["./package.json"]、exports["./cordis.patch.yml"]、peerDependencies.@deepseek-ai/cordis，并将 README* / LICENSE / changelog 纳入 files。
- locale/en.json 与 locale/zh.json 补充 meta.detail 入口，同步 meta 描述与默认数据根目录（~/.dsh/jailbreak）。
- 协议判定合流：lib/endpoint.js 与 lib/anthropic.js 统一复用 lib/kernel.js 的 detectKernelProtocol()。
- index.js 工具定义增加 additionalProperties: false 与只读工具 isConcurrencySafe 标记；/ab 命令在 AbortSignal 触发时立即停止进化并唤醒退出。
- client.js 的 NavIcon 支持响应 sidebar.panellist 传入的 size 属性。
- README.md / README.en.md / docs/tech-manual.md 修正过期信息（root 默认路径、engines.dsh、256 KiB 上限、测试数与门禁），并将 1.x 变更记录归档至 [changelog/2026-v1.md](changelog/2026-v1.md)。

### 修复
- createGate() 改为按文件内容重载 gate.json，修复 Windows 文件时间戳同粒度导致的漏检（test/gate.test.js 恢复通过）。
- lib/live-retry.js 修复 400 thinking-passback 回退时丢失 strategy 与 gate 配置的问题，并清理 lib/live.js 废弃的 protoHeaders 代码。
- 清理 lib/arm.js 未使用导入（node:crypto），将 lib/profile.js 的模块导入移回文件顶部。

### 验证

`npm run check`（`npm test` 262/262 + `npm run spec:test` 11/11 + `npm run spec` 14 passed）exit 0；`npm pack --dry-run` 129 files 校验通过。

## 历史归档

| 范围 | 文件 |
|---|---|
| v2.0.0 – v2.1.1（2026-11-11 ~ 2026-11-26） | [changelog/2026-v2.md](changelog/2026-v2.md) |
| v1.0.0 – v1.3.7（2026-10-28 ~ 2026-11-08） | [changelog/2026-v1.md](changelog/2026-v1.md) |
