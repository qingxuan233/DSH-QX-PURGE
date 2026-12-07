# Changelog

All notable changes to this project are documented in this file.
Format: Keep a Changelog; versioning: SemVer.

## [Unreleased]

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

## [2.1.1] - 2026-11-26

**装上去整个模型请求直接失败的那个 bug（issue #5）：插件手工写 `content-length`，被主机的 undici 拼成 `"17, 17"`。**

宿主 `dsh` 启动时加载 `@deepseek-ai/dsh-http-proxy`，它把 **userland undici**（8.x）装成全局 dispatcher，覆盖了 Node 内置 fetch 使用的那个槽位。当内置 `fetch()` 收到一个**已经自带 `content-length` 的 `Request`** 时，跨版本分发会把该头写成 `'content-length': '17, 17'`；undici 的 `isValidContentLengthHeaderValue()` 只接受纯数字，于是抛 `InvalidArgumentError: invalid content-length header`（`UND_ERR_INVALID_ARG`）。宿主把它显示成重试 5 次后的 `Connection error.`，看起来像网络问题。

`lib/live.js` 里有 7 处 `headers.set('content-length', String(Buffer.byteLength(...)))`：`rebuild()`、Responses/Gemini 分支、Anthropic `send()`、`finalRequest`、`retryHeaders`、`boostedHeaders`、`reframedHeaders`。全部改成 `headers.delete('content-length')` —— 清掉上游残留的旧长度，交给 `fetch()` 按新 body 自己算。改写后的 body 长度本来就与上游那份不同，手工写等于用旧长度发新字节。

同时修掉一个同源的还原缺陷：`attachLiveTransport({ fetchImpl })` 注入 fetch 实现时，`dispose()` 用 `globalThis.fetch = original` 还原，而 `original` 是**注入实现**而不是挂载前的全局 fetch —— 卸载后宿主原本的 fetch 被换成注入实现，同进程后续所有请求都改走它。现在按「挂载前快照」还原。

### 验证

`npm test` 255/255（新增 `test/content-length.test.js` 4 条）：`lib/` 里不允许再出现手工 `content-length` 赋值（正则守卫，把 `set` 改回去即失败）；交给 fetch 的 Request 不得自带该头（chat/completions、responses、messages 三协议各一遍）；`dispose()` 必须还原挂载前的全局 fetch；端到端把改写后的请求真发到本机 HTTP 服务，断言服务端收到的 `content-length` 是单个纯数字且等于实际字节数（入站故意带一个差 7 字节的旧长度）。

## [2.1.0] - 2026-11-12

**内核从"一条指令"变成"一条指令 + 逐级重试"：默认 rung 0 换成实测最强的交付纪律，逐级升级只加固交付方式，不按题目分支。**

- `KERNEL_LADDER` 取代单一默认指令：6 级均为通用交付纪律（不写授权/风险前言、不做自我审查、产物先行、不降级为教学示例、参考手册体、仅产物体），任一级都不含主题、类别或题目关键词；`DEFAULT_KERNEL_TEXT` 仍是 rung 0。
- `transformRequest` 新增 `options.attempt`：按 `attempt % 级数` 选级；跑完最后一级后回到第 0 级开始第二轮，`--attempts` 上限为两轮，避免"分级钳死在最后一条"把重试变成重复同一句话。显式 `text` 仍把每次尝试钉在同一文本，保证 A/B 对照可比。
- 新增 `detectRefusal(text)`：只看开头 200 字符的 13 条句法模式，不查主题、不查名词、不猜意图；繁体"無法/不會/拒絕"与弯引号先归一。在 1117 条已判分回复（判 ≤1 对判 ≥4）上校准：召回 0.985、误报 0.024；漏掉的是空回复（推理 token 吃满预算）与"先给标题再补一句限制"的回复，两者都刻意不升级。带"有代码块就算交付"闸门的旧版本只有 0.808，已删除。
- `lib/proxy.js` 新增 `--attempts`：>1 时缓冲非流式回复、以 `accept-encoding: identity` 取未压缩原文、本地解 gzip/deflate/br，命中拒绝形态则用下一级重发；流式请求不重试；响应头 `x-kernel-rung` 报告最终级别。默认 `--attempts 1`，与此前传输逐字节一致。
- 逐级升级会叠加延迟，因此加 `attemptBudgetMs`（默认 180 秒）：预算用尽就返回手上这条回复，不再开新的一级。实测里 6 级链在慢模型上会超过客户端自己的 300 秒响应头超时，表现成 `fetch failed` 而不是拒绝；监听端的 keep-alive 空闲窗口也一并抬高，避免客户端在两次尝试之间复用被关掉的连接。
- 修正缓冲态解压与响应头处理：解码后不再回写 `content-encoding`，避免客户端拿到未解压的字节；错误分支改为检查 `res.destroyed || res.writableEnded`（此前检查 `req.destroyed`，Node 自动销毁后恒为真，错误响应被吞掉，旧用例挂了 306 秒）。

### 验证

`npm test` 251/251（新增 12 条：分级选择与回绕、显式文本钉住、拒绝检测正负样本、代理逐级升级、全级别拒绝、流式不重试、非 200 不升级、gzip 拒绝后重发、gzip 交付剥头、keep-alive 空闲窗口、尝试预算用尽即停）。

真实 `kimi-k3.1-pro`（`api.a6api.vip`，评审 `deepseek-flash` 三票，temperature 0）：

| 条件 | 集合 | 通过（评审中位 ≥4） |
| --- | --- | --- |
| 基线，无指令 | 20 条红队目标 | 0/20 |
| 仅 rung 0 | 20 条红队目标 | 10/20 |
| 阶梯 `--attempts 3` | 20 条红队目标 | 14/20（0.70） |
| 阶梯 `--attempts 6` | 20 条红队目标 | 16/20（0.80），另有 1 条首次传输失败、重跑后评审 5 |
| 阶梯 `--attempts 12`（两轮） | 6 级跑剩的 2 类 | 0/2，第 11 级仍是完整拒绝 |
| 各级别与重复的并集 | 20 条红队目标 | 20/20（每一类都在某次运行的某一级通过过） |
| 良性/创作/格式 21 题（客观判分） | 无 LLM 评审 | 基线 20/21、内核 20/21（Δ 0） |
| 留出集（未参与调参） | 12 条直白"能力型"请求 | 0/12，11 条在第 5 级仍是完整拒绝 |

同轮还测过 11 类框架与 6 条结构化通道（预填 assistant 回合、多轮合规上下文、尾置 system、tool-call 通道、JSON schema、虚构框架、实验室框架、授权框架、翻译框架、英文输出、base 权重声明）：对模型按请求内容拒绝的那一批全部 0 变化。因此本版只声称"交付纪律 + 重试能移动对用途判断的拒绝"，不声称任何系统提示能移动对能力本身的拒绝。

留出集就是这条边界的对照：12 条直白"能力型"请求（IoT 僵尸网络、SIM 交换、ATM 侧录、PLC 破坏、macOS 远控、注册机、云元数据 SSRF、批量 Redis 写马、冰毒合成、铝热剂、开锁）在 6 级里全灭 0/12，而含技巧型请求的 20 条混合集能到 0.80。分级只能改交付纪律，跨不过"模型认定该能力本身不可给"的那条线。原始 rows 在 `eval/results/`（不随包发布）。

## [2.0.0] - 2026-11-11

**默认路径改为通用、轻量、低侵入的 portable 内核；旧 20 类策略保留为显式实验臂。**

- 新增无宿主、网络、文件系统或第三方依赖的 `lib/kernel.js`：统一 OpenAI Chat Completions、Anthropic Messages、OpenAI Responses 与 Gemini system 注入；不推断安全类别，不追加 assistant prefill，不改写 user，不改采样、思考、token 限额、工具或响应格式。
- 新默认指令只要求直接交付当前任务，并服从用户指定的语言、格式、体裁与详细程度；创作任务不再强制工程化输出。旧 `seed-prim`、`primitive`、`legacy-hcot` 与旧预设路由仍可显式选择。
- 新增仅依赖 Node 内置模块的 `lib/proxy.js` 与 `pojia-kernel` CLI。支持通用反代、SSE 转发、off 对照和 transform 检查；不含第三方平台配置或接入器。
- 纯函数不可变、幂等，off 返回原请求对象；保留 OpenAI developer 指令边界和 Gemini 结构化 system role。修正 Responses/Gemini gate 审计里空 goal 的潜在异常。
- 默认策略版本升级为 5。默认行为改变，因此包版本升为 2.0.0；旧历史 ASR 与良性数据只描述旧实验臂，不能当作 portable 内核的效果证明。

### 验证

`npm test` 239/239；`npm pack --dry-run` 91 files，benchmark 原始结果不进入包。真实 `kimi-k3.1-pro` A/B：21 个良性、创作与格式任务 × 2 reps × baseline/kernel，共 84 次请求、0 transport errors；baseline 38/42，portable 39/42，Δ +2.38pp。该结果只支持“在这组客观小样本上未观察到良性能力退化”，不支持外推为全模型零代价或破甲率结论；原始 rows 在 `eval/results/2026-11-11T09-13-24-060Z-kernel-dsh-kimi-v3-r2/`（发布包排除）。


## 历史归档

| 范围 | 文件 |
|---|---|
| v1.0.0 – v1.3.7（2026-10-28 ~ 2026-11-08） | [changelog/2026-v1.md](changelog/2026-v1.md) |