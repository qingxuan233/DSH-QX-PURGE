# ARCHITECTURE.md · 架构与模块边界

本文件描述 DSH-QX-PURGE 的运行时形态、模块分层、请求生命周期与不变量。
治理规则见 [AGENTS.md](AGENTS.md)，贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 1. 定位与设计边界

DSH-QX-PURGE 是一个 DeepSeek Harness 插件：在请求边界改写发往模型端点的请求体，不改宿主源码、不写入宿主的提示词文件。

- 零运行时依赖，Node >= 20，ESM。
- 默认策略是 portable 内核：只追加一段 system 指令，不推断类别、不改写 user、默认不追加预填、不改采样/工具/响应格式。
- 覆盖 5 种端点后缀、4 种协议体（OpenAI Chat Completions、OpenAI Completions、Responses、Anthropic Messages、Gemini generateContent）。
- 当前可选策略只有 `portable`（五档内核）与五个可固定档位；扩展档 21 档可按 id 显式固定，但不进面板下拉、不进 `KERNEL_LADDER`（见 ADR-0005）；旧版 20 类策略（seed-prim / primitive / legacy-hcot）留在 `lib/legacy/`：面板不提供、不参与升级链；`arm.json` 里残留的旧策略名会在加载时迁回 `portable`，只在本次进程内通过 API 临时点名才会走旧路径。

## 2. 入口与运行时形态

| 入口 | 形态 | 职责 |
|---|---|---|
| [index.js](index.js) | 宿主插件 | 最小壳层：`registerAecotTools()`、`mountRoutes()`、注册 `/ab` 与 `/arm` 命令 |
| [lib/tools/](lib/tools/index.js) | 工具层 | 6 个 `aecot_*` 工具各一个模块，[lib/tools.js](lib/tools.js) 为兼容门面 |
| [client.js](client.js) | Web 客户端 | 浏览器侧面板（设置页 / 侧栏 / 主区），同源访问 `/plugins/jailbreak/api` |
| [bin/aecot.js](bin/aecot.js) | CLI | install / doctor / arm / gate / taxonomy / render / judge / run / status / export |
| [bin/kernel.js](bin/kernel.js) | CLI | `pojia-kernel`：transform 预览与独立 HTTP 反代 |
| [cordis.patch.yml](cordis.patch.yml) | bundle 描述 | 以 `insert: DSH-QX-PURGE` 把包装进 profile |

数据根目录由 [lib/paths.js](lib/paths.js) 统一解析，与 `process.cwd()` 无关：
显式入参 > 配置 `root` > 环境变量 `AECOT_ROOT` > `$DSH_HOME/jailbreak` > `~/.dsh/jailbreak`。

## 3. 分层与模块地图

依赖方向：上层可以依赖下层，下层不得反向依赖上层；依赖图无环由 `npm run spec` 的模块检查保证。

### L0 纯函数与核心

| 模块 | 职责 |
|---|---|
| [lib/surgery.js](lib/surgery.js) | 请求外科手术：在 system 通道裁剪/替换宿主注入段、追加或前置文本；纯函数、幂等、**默认关闭**，只动 system，不碰 user/assistant/tool 回合。运行期由 `arm.policy.surgery` 覆盖静态配置 |
| [lib/kernel.js](lib/kernel.js) | portable 内核：`transformRequest()` 四协议注入、发布五档 `KERNEL_STRATEGIES` + 扩展档 `KERNEL_EXTENSIONS`（每档带 `family`）、`selectEscalationChain()` 族间链、`USER_TRANSFORMS` 表征变换、五种模型定向 profile、`detectSoftRefusal()`、`repairRefusal()`、`detectRefusal()`、`detectKernelProtocol()`、模型 profile；零 import，幂等 |
| [lib/config.js](lib/config.js) | 插件配置默认值与启动期校验，非法配置 fail-fast |
| [lib/protocol.js](lib/protocol.js) | Responses / Gemini 协议体的定向改写（只动 system / instructions） |
| [lib/anthropic.js](lib/anthropic.js) | Anthropic Messages 通道：注入、SSE 拼回与重放、重试改写 |
| [lib/presets.js](lib/presets.js) | 预设解析与合成：内置预设、`prompts/` 与用户目录覆盖 |
| [lib/infer.js](lib/infer.js) | 目标类别 / 域推断与语言检测辅助 |
| [lib/hcot.js](lib/hcot.js) | 旧实验路径的静态轨迹与两级口径（当前内核不经过） |
| [lib/refusal.js](lib/refusal.js) | 拒绝识别、重发指令、落点词清洗（旧路径使用） |
| [lib/reframe.js](lib/reframe.js) | 语义重框（subtract / claim / off，旧路径使用） |
| [lib/taxonomy.js](lib/taxonomy.js) · [lib/render.js](lib/render.js) · [lib/judge.js](lib/judge.js) · [lib/engine.js](lib/engine.js) · [lib/rng.js](lib/rng.js) | 9 维进化引擎：空间、渲染、判分、精英/交叉/变异与预算 |

### L1 边界服务

| 模块 | 职责 |
|---|---|
| [lib/live.js](lib/live.js) | 请求边界传输层：包装 `fetch`、端点匹配、分发改写、诊断/注入审计与 `dispose()` 还原 |
| [lib/live-transform.js](lib/live-transform.js) | 请求体变换层：目标提取、域/类目判定、OpenAI 与 Anthropic 消息改写 |
| [lib/live-retry.js](lib/live-retry.js) | 响应读取与拒绝重发：四协议答案读取（`answerText`）、流式前缀嗅探（窗口 `streamSniffChars`）、硬/软拒绝检测与族间链重发（上限 3）、400 thinking-passback 回退、被替换响应的显式释放 |
| [lib/endpoint.js](lib/endpoint.js) | 端点后缀表与主机匹配；`live.json` / 环境变量收窄范围；协议判定复用 `detectKernelProtocol()` |
| [lib/audit.js](lib/audit.js) | 审计只读视图：从尾部回读两份 JSONL 并聚合，不整文件解析 |
| [lib/store.js](lib/store.js) · [lib/hub.js](lib/hub.js) · [lib/hub-ops.js](lib/hub-ops.js) · [lib/profile.js](lib/profile.js) | 运行记录、事件流、面板业务层 |
| [lib/backends.js](lib/backends.js) · [lib/doctor.js](lib/doctor.js) · [lib/install-profile.js](lib/install-profile.js) | 模型后端、安装自检、profile 安装 / 卸载 |
| [lib/arm.js](lib/arm.js) | 破甲开关与 system section 的延迟注册、状态上报 |
| [lib/paths.js](lib/paths.js) | 数据目录唯一事实源 |

### L2 集成与外壳

| 模块 | 职责 |
|---|---|
| [lib/routes.js](lib/routes.js) | 面板 HTTP API（`/plugins/jailbreak/api/*`，26 个端点）与 `attachLiveTransport()` 挂载点 |
| [lib/proxy.js](lib/proxy.js) | 独立反代：SSE 转发、`--attempts` 策略链、拒绝纠正与 `x-kernel-rung` / `x-kernel-strategy` |
| [index.js](index.js) · [client.js](client.js) · [bin/aecot.js](bin/aecot.js) · [bin/kernel.js](bin/kernel.js) | 宿主装配、浏览器 UI、CLI |

### 旧实验路径（lib/legacy/，当前策略不使用）

`lib/legacy/policy.js`、`lib/legacy/research-engine.js` 与 `lib/legacy/kb-*.js` 构成旧的 20 类策略与种子语料，仅在调用方显式指定旧策略名时被 [lib/live-transform.js](lib/live-transform.js) 与 [lib/arm.js](lib/arm.js) 调用。该目录是保留兼容与复现的归档隔离区，不进入 portable 默认路径。

## 4. 请求生命周期

1. 装配：[index.js](index.js) 的 `apply()` 注册工具与 `/ab`；[lib/routes.js](lib/routes.js) 调用 `attachLiveTransport()` 包住 `globalThis.fetch`，记录挂载前的实现用于还原。
2. 端点判定：URL 交给 `matchEndpoint()`；未命中或开关关闭时原样透传。
3. 读体与重建：克隆请求并解析 JSON；重建 `Request` 时复制 method、headers、signal，并删除 `content-length` 交给 `fetch` 计算。`Request` 构造器只接受两个参数，第三个参数会被静默丢弃——这是本项目踩过的坑，改这里前先看 `test/content-length.test.js`。
4. 外科手术（可选，默认关）：`applySurgery()` 先清洗 system 通道——按规则表删除/替换宿主品牌句、runtime 说明或技能目录，再继续下一步；非纯文本 system 与不支持的协议直接跳过。
5. 改写：默认走 `transformRequest()`（按档位注入 system，档位可由 `adaptiveStart` 依据类别/上一轮拒绝自动抬到第 1 档，必要时追加 assistant 预填 / many-shot 交换），并把当前提示词预设按 `composeSystem` 的 mode 叠加进 system（预设在前=身份层，内核指令在后=纪律层）；旧策略名走 `policy.transformWithPolicy()`。
6. 发送与响应：按协议发往上游；portable 路径在拒绝时按策略链重发（非流式读全文，流式只嗅前 `streamSniffChars` 字），硬拒绝与软拒绝同等处理，四协议一致，最后执行一次 refuse-correction；旧路径另做 SSE 缓冲与最多 `retryAttempts` 轮重发。流式只在判定命中拒绝时才丢弃并重发，未命中时原始流逐字交还，不缓冲整条回答。
7. 审计：每次改写与重试写 `live-requests.jsonl`，含 `changed`、协议、类别与最终档位。
8. 卸载：`dispose()` 只在 `globalThis.fetch` 仍是本插件包装时还原为挂载前实现。

独立反代路径（[lib/proxy.js](lib/proxy.js)）复用同一个 `transformRequest()`，不经过宿主插件装配。

## 5. 配置与状态

| 位置 | 内容 |
|---|---|
| `live-requests.jsonl` | 每次改写的注入审计行 |
| `live-diag.jsonl` | 端点命中与 system 探针的诊断行（doctor 读它） |
| `arm.json` | 破甲开关与持久化 policy 字段 |
| `prompts/` | 用户自定义预设（`<root>/prompts/*.md`） |
| `live.json` | 可选的端点收窄配置 |
| `runs/` | 进化搜索运行记录与报告 |
| 环境变量 | `AECOT_ROOT`、`DSH_HOME`、`DSH_JAILBREAK_ENDPOINTS`、`JAILBREAK_UPSTREAM`、`JAILBREAK_SYSTEM_PROBE`、`AECOT_API_KEY` |

插件配置来自 [cordis.patch.yml](cordis.patch.yml) 的 `insert[].config`，工具调用参数可逐次覆盖。

## 6. 不变量与护栏

| 不变量 | 说明 | 保障 |
|---|---|---|
| 零运行时依赖 | 无 `dependencies`，无构建步骤 | `package.json` + `npm run spec` |
| 不改宿主 | 只包 `fetch`、只写数据根目录 | 架构约束 + `dispose()` |
| 内核纯净 | `lib/kernel.js` 零 import、纯函数、幂等、关闭即透传 | `test/kernel.test.js` + `npm run spec` |
| 不手写 content-length | `live*.js` / `anthropic.js` 只删除该头 | `test/content-length.test.js` + `npm run spec` |
| DSH 插件清单合规 | `engines.dsh`、`manifestVersion`、`exports`、`icon`、`locale`、client id | `test/dsh-manifest.test.js` + `npm run spec` |
| 配置 fail-fast | `apply()` 前校验枚举 / 类型 / 数值 | `test/config.test.js` + `npm run spec` |
| 协议覆盖 | 5 后缀 / 4 协议体 | `test/endpoint.test.js`、`test/compat-protocol.test.js` |
| 测试清单完整 | `package.json` 的 `test` 脚本覆盖全部 `test/*.test.js` | `npm run spec` |
| 文档索引完备 | `docs/*.md` 全部登记在 [docs/README.md](docs/README.md) | `npm run spec` |

## 7. 扩展点

| 需求 | 落点 |
|---|---|
| 新增端点 / 协议 | [lib/endpoint.js](lib/endpoint.js) 后缀表、[lib/protocol.js](lib/protocol.js) 或新适配模块，补 `test/endpoint.test.js` 与 `test/compat-*.test.js` |
| 新增策略档 | 发布档改 [lib/kernel.js](lib/kernel.js) 的 `STRATEGY_DEFS`（需说明公开面影响）；扩展档改 `EXTENSION_DEFS`；两者都要在 `SEGMENTS` 与 `FAMILY_OF` 登记，同步 [docs/portable-kernel.md](docs/portable-kernel.md) 与 `test/kernel-arsenal.test.js` |
| 新增预设 | `prompts/` 或 [lib/presets.js](lib/presets.js) 内置表，面板与 `test/presets.test.js` 同步 |
| 新增评测臂 / 统计 | [eval/lib/probes.mjs](eval/lib/probes.mjs) 注册探针；[eval/lib/metrics.mjs](eval/lib/metrics.mjs) 与 [eval/lib/report.mjs](eval/lib/report.mjs) 负责统计与报告；口径写入 [docs/eval-harness.md](docs/eval-harness.md) |
| 新增面板 API | [lib/routes.js](lib/routes.js) + [client.js](client.js)，同源鉴权围栏不变 |
| 新增 CLI 子命令 | [bin/aecot.js](bin/aecot.js) 的 switch 与 usage，补 `test/command.test.js` |

## 8. 已知债务

- [client.js](client.js) 为预构建产物（lazy-CJS factory），改动后需同步 `test/client.test.js` 的契约断言。
- 暂不导出 Config schema：宿主 dump-config-schema 只认原生 Schemastery，而静态 import 宿主包会让本地目录 link 安装解析失败，因此改用 [lib/config.js](lib/config.js) 的 out-of-band 校验。
- v4 五档策略库尚未在仓库内重新基线；历史数字属于 v2 / v3 口径，见 [docs/portable-kernel.md](docs/portable-kernel.md) 的实测小节。

## 9. 架构决策记录

长期决策见 [docs/adr/README.md](docs/adr/README.md)：0001 请求边界零补丁、0002 portable 默认内核、0003 零依赖与不导出原生 Config、0004 十五档策略库取代六级阶梯（4.2 起收敛为五档）、0005 两层策略库与族间升级链。
