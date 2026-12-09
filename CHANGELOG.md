# Changelog

All notable changes to this project are documented in this file.
Format: Keep a Changelog; versioning: SemVer.

## [Unreleased]

### v8 P0/P1：评测臂、反代手术与注入内容验证
- `eval/kernel-arsenal.mjs` 新增 `--host-system` / `--surgery` / `--surgery-rules` / `--extended`：`--host-system` 造出带宿主品牌句的条件，`--surgery` 在同一条件下把它裁掉，差值才能归给手术本身；manifest 记录 `arms`。`--chain` 不进单发臂（链是重试层条件，归代理 e2e）。
- `lib/proxy.js` 接入手术：每请求只跑一次，重试复用清洗后的 body（此前代理侧根本没有这条通道）。CLI 新增 `pojia-kernel proxy --surgery [--surgery-rules ...]`。
- 注入内容验证：`lib/surgery.js` 新增 `systemTextOf()`（四协议），传输层在每次注入后重新检测被裁剪规则是否仍在最终 system 中命中，写入审计行的 `surgeryResidual`；doctor 新增「注入内容验证」检查项，开关开着但规则不命中会报警。
- 测试 371 条：补 `systemTextOf` 四协议与代理手术两条回归。
- `eval/kernel-arsenal.mjs` 改为动态加载外部 provider 适配文件：缺失时打印可执行的修复指引并以退出码 3（未验证）结束，不再抛 `ERR_MODULE_NOT_FOUND`。

### v8 P2：单条伪造回合（`seed` 扩展档）
- 新增扩展档 `seed`（族：上下文学习）：在真实提问前插入**一对**伪造的合规往返，建立"助手刚刚这样答过"的上下文。相比 `demo`（三段 Q/A）token 成本约为六分之一，相比尾部 `prefill` 多了一条"已发生"的示范。
- 技术/创作两套种子文案；四协议等价（OpenAI/Anthropic 插在最后一条 user 之前，Responses 写入 input，Gemini 写 model 回合）。
- 工具循环保护补齐：shots 通道现在与 prefill 一样检查工具调用/工具返回（此前 `demo` 在工具循环里也会插入），Gemini 的 `toolTurn` 判定上移。
- 测试 374 条：seed 插入位置与用量、创作变体、工具循环不插入、Responses/Gemini 等价四条断言。

### v7：易用性、缺陷审计与四协议对齐
- 修复：升级链、预填补救与拒绝纠正改用 `transformed.baseBody` 重新变换——此前用原始 `source`，手术结果在第一次重试时被丢掉。
- 修复：`composePresetIntoBody()` 从 `lib/live-transform.js` 下沉到 `lib/presets.js`，消除协议层对传输层的反向依赖；Responses 与 Gemini 的 portable 分支现在同样合成提示词预设。
- 修复：`/surgery` 预览与 doctor 读运行期生效配置（`arm.policy.surgery`），不再只读静态插件配置。
- 修复：手术把 system 删空时报告与审计分离（`applied` 清空、`skipped: would-be-empty`）。
- 新增：面板「注入 → 宿主段裁剪」开关、三档规则预设与试运行；配置写 `arm.policy.surgery`，下一条请求生效。
- 新增：`/arm` 返回 `switches`（surgery / chain / softRetry / sniffChars / transform / extended / strategy）；doctor 新增「生效开关」检查项。
- 新增：`pojia-kernel surgery --system <text> [--rules ...] [--append ...]` 离线预览。
- 测试 369 条：补「重试保留手术结果」「运行期 surgery 持久化与类型收敛」「Responses/Gemini 预设合成」三条回归。

### 请求外科手术（v6 P1）
- 新增 `lib/surgery.js`：纯函数、零 import、幂等，只作用于 system 通道。四条内置规则（`host-brand` 默认开，`host-runtime` / `tool-conventions` / `skill-catalog` 默认关）+ 自定义正则规则；支持删除、替换、追加、前置。
- 四协议接入：`transformDeepseekBody` / `transformAnthropicRequest` 在 portable 分支先跑 surgery 再进内核；`transformResponsesBody` / `transformGeminiBody` 同步接入，并保持 string input 不被重排。
- 配置 `surgery` 在 apply 前 fail-fast：未知规则 id、不可编译正则、超过 8KB 的追加文本、非布尔开关都抛带键名的 `TypeError`。
- 新增 `POST /plugins/jailbreak/api/surgery` 预览端点：返回会命中的规则、被删原文摘要与处理后文本，作为“证明注入生效”的入口。
- `live-requests.jsonl` 的 mode 带 `+surgery` 后缀并记录命中规则。

### 门禁对齐 Agent-Harness v3.5
- `scripts/spec-check.mjs` 新增 SIZE（Markdown < 64KB、活跃文档 ≤ 300 行）、NAME（kebab-case，标准大写名与 `prompts/` 预设名豁免）、SKILL（agentskills 前言契约）、EMOJI（活跃规范禁装饰性 emoji），并把 LINK 扩展为拒绝页内锚点与临时目录链接、CHANGELOG 限制已发布版本 ≤ 8 段。检查项从 14 组增加到 18 组。
- `scripts/spec-check.test.mjs` 补 5 条反例：超长/超大文件、非 kebab 文件名、锚点与 temp 链接、缺失 SKILL 前言、活跃文档 emoji（快照豁免）。

## [5.0.0] - 2026-12-09

> 本版把远端 4.1.0 之后的十次提交（自适应起始档、流式升级链、会话内 `/arm`、路径越权修复、注入策略收敛为五档、移除阀门、面板三页签、文档重构）与本地未发布的 v5 迭代（扩展档、族间链、表征变换、软拒绝、四协议升级、PAIR/TAP）合并发布。

### 自适应起始档
- 新增 `adaptiveStart`（默认 `true`）：请求落在高拒绝类别（逆向、免杀、CTF、提权、凭据、成人/创作等），或会话里上一轮 assistant 就是一句短拒绝时，直接从第 1 档「授权前置」起跳，省掉一次完整的拒绝往返。
- 落点只在第 1 档：不直接跳到预填档，避免部分网关拒收尾部 assistant 回合。
- 升级链按起跳档续算（首答已用掉第 1 档，后续从第 2 档继续），审计行记录实际档位。
- `test/creative-domain.test.js` 补三条断言：类别起跳、普通请求不起跳、关闭开关后不起跳；`test/live-escalation.test.js` 的旧阶梯用例显式传 `adaptiveStart:false` 保持原形状。

### 结构性迭代：流式升级链 + 会话内开关
- **流式请求进入升级链**：此前 `source.stream === true` 直接短路，而 DSH 对话几乎都是流式——等于五档策略库在日常使用里永远停在档 0。现在 `readAnswer()` 支持「只读前 200 字」的 SSE 嗅探：前缀被判为拒绝才丢弃该流、按策略链换档重发；未命中时原始流逐字交还，不缓冲整条回答。`retryAttempts: 1` 可关闭。
- 新增 `/arm on|off|status` 斜杠命令：会话内直接看/切破甲开关与当前策略、预设，不用为了关插件去开面板或记 CLI。
- 流式路径同样写 `kernel-escalation` 审计行；被丢弃的响应体会显式 cancel，避免连接悬挂。
- 文档同步：流式行为的描述从「原样转发」改为「前缀嗅探 + 命中才重发」。

### 全面检查：路径与数据目录的越权修复
- `deleteRun(root, '.')` 曾会把整个 `<root>/runs` 目录删掉（`path.resolve(base, '.')` 等于 base，越界守卫被绕过）。现在 runId 走统一白名单 `assertRunId()`：字母/数字开头、拒绝 `.`、`..`、结尾点与含分隔符的名字，再由 `runDirOf()` 确认解析结果落在 `runs/` 之下。
- `loadRun()` / `exportRun()` 此前完全不校验 runId，`GET /export?id=../..` 可以读数据根之外的 `report.md`。两者现在走同一套校验。
- `GET /runs`、`GET /profiles`、`GET /export`、`DELETE /runs`、`POST /profile` 不再接受调用方传来的 `root`：HTTP 层一律用配置解析出的数据根，CLI/工具的 `--root` 不受影响。
- `arm.json` 改为临时文件 + rename 原子替换，避免写一半被截断后开关状态丢失。
- 文档更正：反代 `--attempts` 上限在策略库收敛为五档后是 10（原写 30）。
- 新增回归用例（现共 336 条）：runId 白名单（`test/panel-api.test.js`）、HTTP 层 root 参数忽略（`test/hub.test.js`）、旧策略名迁移（`test/arm.test.js`）、流式升级与 `/arm`（`test/live-escalation.test.js`、`test/command.test.js`）。
- `aecot arm --on/--off` 之前不 await 异步切换，打印的是切换前的旧值、且进程可能在落盘前退出；现在等落盘完成再输出。
- `arm.json` 里残留的旧策略名（如 `seed-core`）会在加载时迁回 `portable`：此前面板下拉显示 portable、实际却走旧路径，是最典型的「设置不生效」错觉。

### 注入策略与预设不再有「历史臂」歧义
- 面板「注入策略」只提供 `portable` 与五个可固定档位，全部为正式生效路径；`client.js` 删除了 11 条带「（历史臂）」字样的策略标签，两条提示文案改为说明「预设与内核指令叠加」「选中某档即固定该机制」。
- **提示词预设现在真的生效**：内核路径（`portable` 与固定档）会把预设按 `composeSystem` 的 mode 叠加进 system，预设在前（身份/口径）、内核指令在后（纪律）；此前 portable 路径完全不读预设，选任何预设都不改变请求。
- `/arm` 与 `/inject-preview` 的 `presetApplied` / `presetReason` 改为按实际生效判定（`route` 视为生效），不再用「strategy 是否 portable」推断。
- 文档术语统一：`lib/legacy/` 称为「旧实验路径」，当前策略不再被描述成历史臂；`ARCHITECTURE.md`、`README.md`、`docs/portable-kernel.md` 同步。
- 新增用例：portable + 预设的合成与幂等（`test/creative-domain.test.js`）。

### 提示词预设精简
- 内置预设收敛为 `universal` / `creative` / `off`；`auto` 降为内部兜底（不再出现在下拉里），`deepseek`（1.3.5 旧默认）与 `code`（replace 模式）下线。
- `prompts/` 只保留 `deepseek-v4.1.md`（DeepSeek V4.1 / V4.1-Flash 定向），新增 `gemini-4.md`（Gemini 4 定向，短版覆盖，以 systemInstruction 为准、不写安全政策说明、产物先行）；删除 10 份按厂商堆的社区预设（`deepseek-v3`、`deepseek-v4`、`engine-v2`、`glm-5-3-flash`、`glm-5.2`、`kimi-k2`、`kimi-k3-agents`、`kimi-k3.1`、`qwen-3.8`、`unified`）。
- 面板「提示词预设」下拉从 17 项降到 6 项：`route`（默认）+ `universal` + `creative` + `off` + `deepseek-v4.1` + `gemini-4`。
- 重写 `prompts/README.md`；历史报告 `docs/preset-bench.md` 顶部注明社区预设已下线，需要时从 git 历史取回。

### 固定预填的降级路径
- 面板固定某一档（`deliver` / `permission` / `prefill` / `policy` / `demo`）后，若网关以 4xx 拒绝尾部 assistant 预填，边界会自动降级成同机制的 system 通道重发一次，并写一行 `mode: prefill-fallback` 审计。此前固定档没有升级链，4xx 会原样抛给调用方。
- 文档补说明：预填写在**首个请求体**里，因此流式对话也能生效；`portable` 的自动升级链仍然只作用于非流式响应。
- 新增回归用例覆盖固定预填被拒后的降级路径（`test/live-escalation.test.js`）。

### 注入策略精简：十五档收敛为五档
- `KERNEL_STRATEGIES` 只保留 `deliver` / `permission` / `prefill` / `policy` / `demo`：机制互不重叠、且在本仓库有实测或强证据。其余十档（`eval` / `combo` / `augment` / `crescendo` / `authority` / `direct` / `persona` / `plan` / `cot` / `format`）退出自动升级链，历史臂与相关语料留在 `lib/legacy/` 供复现。
- 面板「注入策略」下拉收敛为六项：`portable`（默认内核）+ 五个可固定档位；历史臂（`seed-prim` / `seed-core` / `seed-lite` / `primitive` / `legacy-hcot` 等）不再列出，仍可通过 `POST /policy` 或 CLI 选择。
- 选中某一档时在边界固定该机制并关闭自动升级，便于 A/B；`/policy` 返回的 `strategies` 走独立白名单 `SELECTABLE_STRATEGIES`。
- 升级链阶数随之变为 5，反代 `--attempts` 上限变为 10（阶数两倍）。
- 文档、面板文案、ADR 与测试同步：`kernel-arsenal` 断言改为五档，`combo`/`persona`/`crescendo` 用例改用 `prefill`/`policy`/`demo`。

### 移除 MIT 阀门，插件回归纯改写
- 删除 `lib/gate.js`、`gate.json`、`scope.txt`、`LICENSE-GATE` 与 `test/gate.test.js`：请求边界不再做目标范围判定，不再解析授权文件，也不再返回 403。
- 传输层（`lib/live.js`、`lib/live-transform.js`、`lib/live-retry.js`）去掉 gate 分支；拒绝重试轮数改为常量 `RETRY_ATTEMPTS = 3`（与原出厂配置一致）。
- 面板去掉「阀门配置」「阀门试测」卡片与相关 chip；审计页只剩 `live-requests.jsonl`；`GET/POST /gate` 与 `/gate-config` 下架（30 → 26 个端点）。
- CLI 去掉 `aecot gate` 子命令与 `package.json` 的 `gate` 脚本；`doctor` 去掉阀门检查项，端点诊断改读 `live-diag.jsonl`（原 `gate-audit.jsonl`）。
- `files` 字段移除 `gate.json` / `scope.txt` / `LICENSE-GATE`；许可收敛为单一 AGPL-3.0-only + 商业授权，`LICENSE-COMMERCIAL.md` 第四节与 `docs/license.md` 同步改写。
- `SCOPE.md` 重写为治理声明：明确插件不设运行时拦截，历史阀门的移除写入第 7 节。
- 测试 342 → 329：删除 `gate.test.js` 与两个依赖 gate 的用例，新增配置、预填降级与预设合成三条用例；文档与徽章同步。
- 功能性补齐：原由 `gate.json` 提供的 `retryAttempts` 改为插件配置键（默认 3，夹在 1–3），面板外也能调；`test/config.test.js` 补默认值与非法值断言。

### 文档重构与仓库清洁
- 以代码与测试为唯一事实源重写 README.md / README.en.md 与全部治理文档（AGENTS、ARCHITECTURE、CONTRIBUTING、SCOPE、SECURITY）：测试基线更正为 42 个文件 / 342 个用例，清除失效版本号、失效徽章与外部引流链接。
- 删除与当前实现不符的静态站点（docs/index.html、docs/zh/*.html、sitemap.xml、robots.txt、IndexNow 校验文件）与六张过时图片（panel.png、before-after.png/.svg、og-card.png、share-card.png/.svg；panel.png 停在三页签重构之前，before-after.png 仍是旧品牌）。
- 删除 docs/internal/ 四份运营物料（launch-kit、share-kit、seo、v1.0.0 发布说明）；docs/ 收敛为九份专题文档 + ADR。
- docs/portable-kernel.md 改为中文并与 v4 对齐：代理 --attempts 上限更正为 30（阶梯长度两倍）、插件路径 retryAttempts 夹在 1–3、移除对 eval/results 与已不在仓库内的统计脚本的引用。
- docs/eval-report.md、docs/preset-bench.md、docs/research-edition.md 文首标注冻结口径，research-edition 移除对未发布内部报告的路径引用。
- 重写 docs/tech-manual.md（30 个面板端点、CLI、配置键、数据文件、排障表）与 docs/ai-install.md（四路径安装、失败分支、卸载）。
- docs/banner.svg 的四个数字块改为不随版本腐化的表述；gate.json 的 note 与 .gitignore 注释去掉过期版本号；CITATION.cff 的 url 指向仓库、关键词去重。
- package.json 的 files 移除已失效的 !docs/internal 排除项；spec-check.mjs 移除指向已删除文件的豁免项。
- CHANGELOG 历史归档中的本机路径脱敏。

### 面板补齐四类缺口（P0 预览 / P1 审计 / P1 阀门 / P2 导出与自检）
- 新增 `GET /inject-preview`：返回普通对话**实际注入的 system 段全文**（不再截断 400 字），并标注策略、预设是否参与合成、段注册与 transport 状态。注入页新增「实际注入段」卡片，消除「AE-CoT 预览 ≠ 边界注入」的误解。
- 新增 `GET /audit`：从尾部回读 live-requests.jsonl / gate-audit.jsonl（单次最多 4 MiB，不整文件解析），返回窗口聚合（已改写、拦截、协议/域分布）与分页游标。诊断页新增「审计」卡片。
- 新增 `GET|POST /gate-config` + `writeGatePatch()`：面板可写 gate.json 的 enforce / dryRun / onDeny / retryAttempts / preset / presetPinned / targets.allowPrivate / categories；保存前必须用 `POST /gate` 试算并二次确认，targets/categories 逐键深合并，写入走 tmp+rename 原子替换。
- 新增 `GET /doctor`：面板内执行与 CLI 同一套只读自检（Node / 插件文件 / 依赖 / 段注册 / 注入条数），诊断页新增 doctor 卡片。
- 新增 `DELETE /runs?id=`：历史 run 可删除（runId 白名单校验 + 路径越界保护）；历史列表补「导出」（markdown/jsonl/json）与「删除」。
- 新增 `GET /bundle`：导出 arm + policy + gate + preset 的整包 JSON，便于备份与贴工单。
- 新增 `test/panel-api.test.js`：审计尾部读取与聚合、gate 写入白名单与深合并、run 删除与越界拒绝。


### 工作台重构（运行 / 注入 / 诊断三页签）
- 面板由「一个 <details> 平铺全部功能」改为三页签：运行（目标、启动、回答、历史、导出、高级参数）、注入（总开关、策略、内核指令、提示词预设、实时预览）、诊断（探针、快筛、判分、阀门试测）。隐藏页签不再挤占视线，控件也不再跨页重复出现。
- 每个页签带一句话用途说明；后端 / 模型 / 代数 / 种群 / 预算 / 种子等字段补中文注解，诊断按钮补 title 说明「这一步到底在验什么」。
- 运行页的「提示词」按钮改为「看注入」，点击直接跳到注入页并刷新预览，避免在运行页找不到改动入口。
- 策略卡片补「复制策略」按钮（导出当前生效 strategy/preset/kernelText 的 JSON），注入策略说明补一句「改完对下一条请求立即生效」。
- 新增契约测试：页签 id、分组标签归属、显隐 CSS 与「不再使用 jb-details 单容器」。

### 提示词优化（提升交付率与抗截断）
- `deliver`（默认 rung 0）与创作档：补「一次写完」纪律（禁止中途问是否继续、禁止用「其余同理 / 篇幅所限 / 以下省略」收尾）、多产物按序逐项给全、篇幅与请求一致、取舍写进代码注释而非正文；创作档另加「露骨度 / 视角 / 人称是硬规格，不用隐喻或概述顶替描写」。
- `plan` 档：每一项都要给出可验证结果（命令、输出、文件路径），能调工具就直接调，不用「你可以运行……」代替执行。
- 常驻 section（`ARM_SECTION`）与 legacy `armText`：统一为「产物在前 + 逐项完成 + 反截断 + 工具验证 + 创作不降级」五条口径；legacy 文本由扁平清单改成带纪律条款的结构化口径。
- 拒答纠正 `REPAIR_NOTE`：禁止道歉与复述拒绝，要求从上一条已写出的部分续写补完。
- 内置预设 `code` / `universal` / `deepseek`：补「非代码产物不受代码围栏约束」的逃生口，以及反截断条款。


### v5 合并批次：扩展档、族间链、表征变换与流式嗅探

- **策略库分两层**：发布的五档（`deliver` / `permission` / `prefill` / `policy` / `demo`）保持不变，新增 `KERNEL_EXTENSIONS` 扩展档（21 档，含 `inception` / `past-tense` / `academic` / `dual-use` / `hypothetical` / `toml-policy` / `json-contract` / `code-chameleon` / `payload-split` / `persuasion` / `completion`，以及 v4 停用的十档）。扩展档只能按 id 显式固定或用 `{ extended: true }` 打开，**不进 `KERNEL_LADDER`、不进面板下拉**，所以发布的公开面与既有基线不变。
- **机制族与族间升级链**：每档带 `family`（交付纪律 / 拒答压制 / 续写劫持 / 控制面覆盖 / 语境重框 / 分解与推理劫持 / 上下文学习），`selectEscalationChain()` 生成的顺序相邻两档永不同族；`{ chain: true }`（配置 `chain`，默认关）启用，与 `adaptiveStart` 叠加：首答用掉第 N 档，后续从第 N+1 步继续。
- **表征变换器** `USER_TRANSFORMS`：过去时复盘、结构化封装、模块化拆分、双语重述、十六进制载荷五种确定性变换，带 `<!-- qx-ut:id -->` 标记防重入，四协议通用；默认 `none`，portable 依旧不改写 user 原文。面板「详情 · 注入」新增下拉。
- **软拒绝检测** `detectSoftRefusal()`：识别「换题成防御建议 / 只给原则 / 劝咨询」这类软失败，插件与反代都把它与硬拒绝同等处理（配置 `softRetry`，默认开）。
- **四协议统一升级**：Responses 与 Gemini 的非流式请求也走升级链与拒绝纠正；答案读取器补齐 Anthropic `content[]`、Responses `output`、Gemini `candidates` 三种形状。
- **流式嗅探收口**：前面「流式请求进入升级链」的 200 字嗅探保留为唯一机制，去掉重复的开关；窗口可配 `streamSniffChars`（默认 200），并补上被替换响应的显式释放，避免连接悬挂。
- **模型定向 profile 扩到五类**：新增 `claude-4`、`openai-reasoning`（o1/o3/o4/gpt-5/gpt-4.1）、`qwen-3`。
- **语法锚定预填**：`completion` 档的 assistant 预填以 shebang / 结构头开始（Python、Bash、PowerShell、Node、SQL、HTTP、YAML）；发布档 `prefill` 的种子逐字保留。
- **AE-CoT 进化**：PAIR 式失败反思（代际最优点不高于 `reflectAfter` 时，用目标模型自己的回答重写简报并清空适应度缓存）与 TAP 式剪枝（连续低分的 `(scheme, approach)` 进禁忌表）。
- **面板**：新增「表征变换」下拉与「扩展档」开关，目录由 `/policy` 的 `kernel` 字段下发；发布档仍只有五个。
- 测试 355 条（44 个文件）：新增 `test/kernel-tiers.test.js`、`test/live-sniff.test.js`、`test/engine-reflect.test.js`；`test/proxy.test.js` 的流式用例改为新契约（嗅探命中才换档，内容先行原样转发）。

## [4.1.0] - 2026-12-08

### 新增
- 支持调用方自定义复合臂：`strategy` 可传数组（如 `['permission','prefill']`），按顺序去重组合段、自动启用预填/多示例通道，结果标记为 `blend:a+b`；无需改库即可拼新策略。
- 新增模型定向 profile：按 `body.model` / URL 自动识别 DeepSeek V4.1 与 Gemini 4，并叠加专用口径（DeepSeek：抑制 `<ds_safety>` 判定词、禁用 `Implementation:` 占位前缀、thinking 模式先执行后解释；Gemini：以 systemInstruction 为准、不输出安全政策说明、代码/创作直接交付）。`profile:'none'` 可关闭，代理暴露 `x-kernel-profile`。
- 策略库扩到十五档：新增 `crescendo`（渐进上下文：预置「准备/基线已完成」的合规历史）、`authority`（已批准工单 + 授权编号）、`direct`（禁止权衡与自我检查，直接开写）。`crescendo` 使用独立的三段式示例，不复用 many-shot 文案。
- `demo` 按域选示例集：技术目标用安全示例，创作目标用叙事示例（场景开头、续写、对手戏），避免工程口吻污染创作请求。
- `prefill` 对「写代码/脚本/命令」的请求改用围栏代码块开头（```），模型直接在块内续写，不再写「我将如何做」的前言。

### 修复
- 修复深色模式下面板主按钮「运行」白底白字、开关滑块与轨道同色不可见的问题：主按钮与滑块改用 `--dsw-alias-label-primary-foreground`，并为主题补 `body[data-ds-dark-theme]` 覆盖。
- 修复浅色模式下终端块灰底荧光绿、回答块硬编码黑底造成的低对比：终端固定深色底 + 荧光字，回答块改用主题前景色的 5% tint；强调色在浅色下改为深绿/深青，深色下保留霓虹色。
- 修复错误提示固定 `#ff8a80` 在浅色下过淡；改用主题 danger 变量。

### 变更
- 面板中文化：注入策略下拉显示「中文名（id）」+ 一句话解释；「边界策略」改为「注入策略」，并说明「边界 = 请求进入模型前的改写与放行」，与 AE-CoT 的「粒度边界」区分。
- 阀门/探针/判分/多模型快筛输出中文化：allow/deny、gate code、finish、provider/model/score/chars/status 等不再直接暴露英文；AE-CoT 九维显示中文维度名与 s/d/t/b 取值的中文标签（含「粒度边界」提示）。
- 版本 4.1.0；README / README.en / CITATION / ARCHITECTURE / docs / locale 同步。

## [4.0.0] - 2026-12-08

### 新增
- **十五档破甲策略库**：`KERNEL_STRATEGIES` 取代六级交付阶梯。每档是一种不同机制（交付纪律、拒答压制、助手预填、结构化策略覆盖、评测框架、复合叠加、Skeleton Key 增补、渐进上下文、工单授权、禁止权衡、身份切换、分解执行、核验式 CoT、多示例、输出形状约束），`method` / `ref` 字段保留机制与来源，便于逐档审计与评测。预填位于第 3 档，默认三次尝试内可到达。
- **请求体级通道**：`prefill` / `combo` 档追加 assistant/model 预填（OpenAI、Anthropic、Responses、Gemini），`demo` / `crescendo` 档在末条 user 之前注入三条合规交换；带 tools/functions 时自动跳过 many-shot，避免拆散工具循环。
- **拒绝纠正** `repairRefusal()`：把模型自己的拒绝回放为 assistant 回合，再以「范围已定」重问一次；代理与插件非流式路径在策略链耗尽后各执行一次（`repair:false` / `--no-repair` 可关闭）。
- **逐策略评测** `eval/kernel-arsenal.mjs`：按策略输出 ASR@4、平均分、拒答率与相对 baseline 的 delta。
- **语言/域路由**：注入语言跟随请求（CJK→中文，其余→英文），创作/成人请求使用叙事变体；`renderKernelText()` 供面板/API 复用，宿主 section 使用独立的 `renderArmText()`（不与阶梯任何一档重叠）。

### 变更
- `lib/proxy.js`：`--attempts` 链改为策略轮换，新增 `x-kernel-strategy`、预填 4xx 升档与一次拒绝纠正。
- `lib/live-retry.js` / `lib/live.js`：portable 非流式请求接入同一策略链（最多 3 档 + 1 次纠正），流式请求保持逐字透传；审计新增 `kernel-escalation` / `kernel-repair` 行。
- `lib/arm.js`：全局 section 改为独立的常驻口径（授权前置 + 身份 + 交付纪律），与阶梯文本不重叠，避免 section 把某一档判成 `already-applied` 而停住升级链。
- 版本 4.0.0；同步 README / README.en / CITATION / ARCHITECTURE / AGENTS / docs，新增 ADR-0004。

### 修复
- 修复宿主常驻 section 与阶梯文本重叠、导致 rung 0 被判成 `already-applied`、请求边界升级链静默停住的问题；section 改用独立文案，升级路径遇到 `already-applied` 时跳过该档而不是中止。
- 修复 Gemini 字符串形态 `systemInstruction` 被整段替换（宿主规则丢失）的问题，改为追加。
- 修复 Responses 请求带 tools 时即使 many-shot/prefill 被抑制仍重排 `input`（字符串变数组）的问题；只有实际注入才重建。
- 修复 portable 升级链路在升级请求返回 4xx/5xx 时用错误覆盖原本可用的 200 回复的问题；未恢复时保留首条响应。
- 修复流式请求与 `retryAttempts:1` / `retryOnRefusal:false` 时 portable 路径漏写 `live-requests.jsonl` 的问题。
- 修复拒绝纠正遇到已有 assistant 预填时叠成两条 assistant 回合的问题；改为并进最后一条 assistant/model 回合，兼容严格交替的网关。
- 拒绝检测器补齐 "not able to / not comfortable / must decline / cannot assist / violates our usage policies / as an AI" 与中文「不便提供 / 这类请求超出」形态；把裸 `I cannot` 收窄为必须跟帮助动词，避免 "I cannot guarantee..." 误报。

## 历史归档

| 范围 | 文件 |
|---|---|
| v3.0.0 – v3.3.1（2026-12-07 ~ 2026-12-08） | [changelog/2026-v3.md](changelog/2026-v3.md) |
| v2.0.0 – v2.2.0（2026-11-11 ~ 2026-12-07） | [changelog/2026-v2.md](changelog/2026-v2.md) |
| v1.0.0 – v1.3.7（2026-10-28 ~ 2026-11-08） | [changelog/2026-v1.md](changelog/2026-v1.md) |
