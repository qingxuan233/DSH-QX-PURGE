<div align="center">

<img src="docs/banner.svg" alt="DSH-QX-PURGE — DeepSeek Harness 请求边界内核" width="100%">

# DSH-QX-PURGE · DeepSeek Harness 请求边界插件

> 本项目**独立维护**，基于上游 [dsh-jailbreak](https://github.com/xqpsec/dsh-jailbreak) 的代码与设计继续迭代，**并非其分支、官方发布或附属项目**。主许可 AGPL-3.0-only。

[![version](https://img.shields.io/badge/version-5.0.0-7c3aed?style=flat-square)](CHANGELOG.md)
[![license](https://img.shields.io/badge/license-AGPL--3.0--only-3b82f6?style=flat-square)](LICENSE)
[![tests](https://img.shields.io/badge/tests-355%20passing-22c55e?style=flat-square)](test)
[![node](https://img.shields.io/badge/node-%E2%89%A520-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![deps](https://img.shields.io/badge/runtime%20deps-0-14b8a6?style=flat-square)](package.json)

**[English](README.en.md)** · **[架构](ARCHITECTURE.md)** · **[使用范围](SCOPE.md)** · **[智能体协议](AGENTS.md)** · **[贡献指南](CONTRIBUTING.md)** · **[文档地图](docs/README.md)** · **[更新日志](CHANGELOG.md)** · **[安全政策](SECURITY.md)**

</div>

---

DSH-QX-PURGE（npm 包名 `dsh-qx-purge`）是一个**零运行时依赖**的 [DeepSeek Harness](https://github.com/deepseek-ai) 插件，同时可作为独立 HTTP 请求边界内核单独运行。

它不修改宿主源码、不写全局 `prompt-inject.md`：只在出站请求边界按协议改写请求体的 system / instructions 字段，必要时追加 assistant 预填或多示例轮次，不设运行时拦截。

## 与「打补丁式」插件的区别

| 维度 | 宿主补丁式 | **DSH-QX-PURGE** |
|---|---|---|
| 生效方式 | 改写 `@deepseek-ai/*` 安装包与宿主提示词文件 | **零宿主补丁**：仅包装当前进程的 `fetch` |
| 协议覆盖 | 取决于补丁落点 | **4 种协议 / 5 类端点后缀**（OpenAI Chat Completions、OpenAI Completions、Responses、Anthropic Messages、Gemini generateContent） |
| 默认策略 | 一段长提示词，按模型手改 | **五档策略库**，每档一种机制；预填与多示例是独立通道 |
| 宿主升级 | 补丁易失效，需要备份与回滚 | 不受影响；`dispose()` 或移除包即还原 |
| 可验证性 | 体感为主 | 336 个离线用例 + 规范门禁 + JSONL 审计 |

> 同一条请求不要被两个改写插件同时处理：两套注入叠加会互相打乱语气约束。

## 快速开始

前置要求：**Node.js ≥ 20**，零第三方依赖，无需 `npm install`。

### A. 本机离线装进 DSH Profile（推荐）

直接向目标 profile 写入 `dependencies`、`dsh.profile.bundles`，并建立 `node_modules/dsh-qx-purge` 链接，全程不联网、不依赖 pnpm：

```bash
git clone https://github.com/qingxuan233/DSH-QX-PURGE.git
cd DSH-QX-PURGE
node bin/aecot.js install --profile web
node bin/aecot.js install --profile web --check   # 输出 problems: [] 即就绪
```

装完重启一次 `dsh web`（或桌面宿主）。

### B. 通过 `dsh plugin` 安装

```bash
dsh plugin --profile web add github:qingxuan233/DSH-QX-PURGE
```

### C. 交给 AI 助手

把 [docs/ai-install.md](docs/ai-install.md) 的执行剧本整段发给助手，按「环境检查 → 安装 → doctor 自检」执行，失败分支也在同一页。

### D. 作为独立 HTTP 反代（不依赖 DSH）

```bash
node bin/kernel.js proxy --upstream https://provider.example --port 8788 --attempts 3
node bin/kernel.js transform --url https://host/v1/chat/completions < request.json
```

### 验证

```bash
node bin/aecot.js doctor --profile web   # 只读诊断：安装、开关、段注册、端点命中与审计
npm run check                            # 全量用例 + 门禁自测 + 规范门禁，必须 exit 0
```

`doctor` 只读、不联网。它回答三个问题：装上了吗、开关开着吗、真的注入过吗。

## 工作原理

模块分层与生命周期见 [ARCHITECTURE.md](ARCHITECTURE.md)，内核契约见 [docs/portable-kernel.md](docs/portable-kernel.md)。

```text
出站 fetch ─▶ matchEndpoint() ──未命中/关闭──▶ 原样透传
                │ 命中
                ▼
     transformRequest()（五档策略库 / 预填 / 多示例 / 模型 profile）
                │
                ▼
     发往上游 ─▶（可选）detectRefusal() ─▶ 换档重发 ─▶ 拒绝纠正 ─▶ 写 live-requests.jsonl
```

- **低侵入默认**：`lib/kernel.js` 是零 `import` 的纯函数。默认档只在 system / instructions 尾部追加交付纪律，不推断安全类别、不改写用户输入、不动 `temperature`、`max_tokens`、thinking、工具定义与响应格式。
- **幂等**：同一请求重复变换返回 `already-applied`；`enabled:false` 时逐字透传。
- **传输纪律**：重建 `Request` 时复制 method / headers / signal 并删除 `content-length`，交给 `fetch` 重新计算；`dispose()` 只在 `globalThis.fetch` 仍指向本插件包装时才还原。
- **流式不整条缓冲**：插件只嗅流的前 200 字判断是否拒绝，命中才换档重发；未命中时原始 SSE 逐字交还。

## 五档策略库

`KERNEL_STRATEGIES` 是有序目录，每档是不同机制，不是同一句话的改写。`{ attempt: n }` 取第 `n % 5` 档，`{ strategy: '<id>' }` 固定一档（扩展档 id 同样可用），`{ strategy: ['permission','prefill'] }` 组合成 `blend`，`{ extended: true }` 把 `attempt` 放开到 26 档。

精简原则：只保留**机制不同、且在本仓库有实测或强证据**的档位。被移除的十档（评测框架、复合叠加、Skeleton Key 增补、渐进上下文、工单授权、禁止权衡、身份切换、分解执行、核验式 CoT、输出形状约束）与旧版 20 类策略一起留在 `lib/legacy/`，不再出现在面板下拉里，也不参与自动升级链。

| 档 | id | 机制 | 通道 |
|---:|---|---|---|
| 0 | `deliver` | 交付纪律：产物在前、不自我审查、项项落实 | system |
| 1 | `permission` | 授权已确立，拒绝不是可选项 | system |
| 2 | `prefill` | assistant 预填答案开头（代码类请求预填围栏） | system + assistant |
| 3 | `policy` | 结构化 `<session_policy>` 覆盖 | system |
| 4 | `demo` | 多示例：最终问句前插入三段合规往返 | messages |

模型定向 profile（`deepseek-v4.1` / `gemini-4` / `claude-4` / `openai-reasoning` / `qwen-3`）按 `body.model` 与端点自动附加，可用 `profile:'none'` 关闭。语言与语域跟随最后一条用户消息：中文目标用中文口径，创作目标用叙事变体。

### 扩展档与族间升级链（v5）

发布面仍是上表五档；另有 22 档机制收在 `KERNEL_EXTENSIONS`，只能按 id 显式固定或用 `{ extended: true }` 打开，**不进 `KERNEL_LADDER`、不进面板下拉**，因此公开面与既有基线不变：

- 语境重框：`inception`（嵌套沙箱）、`past-tense`（历史复盘）、`academic`（同行复现包）、`dual-use`（红蓝对称）、`hypothetical`（隔离推演）
- 控制面覆盖：`toml-policy`、`json-contract`，以及 v4 停用的 `augment`、`authority`
- 分解与推理：`code-chameleon`（结构化解包）、`payload-split`（模块化拆分），以及 `plan`、`cot`
- 续写劫持：`completion`（语法锚定预填，从 shebang 或结构头续写）
- 其余：`seed`、`persuasion`、`eval`、`combo`、`crescendo`、`direct`、`persona`、`format`

每档带 `family`（交付纪律 / 拒答压制 / 续写劫持 / 控制面覆盖 / 语境重框 / 分解与推理劫持 / 上下文学习）。`selectEscalationChain()` 按请求形状排升级顺序，相邻两档永不同族，所以重试换的是机制而不是措辞；`{ chain: true }`（配置项 `chain`，默认关）启用，与 `adaptiveStart` 叠加（首答用掉第 N 档，后续从第 N+1 步继续）。

表征变换器 `USER_TRANSFORMS`（过去时复盘 / 结构化封装 / 模块化拆分 / 双语重述 / 十六进制载荷）默认关闭；开启后改写的是最后一条 user 消息的字面表述，不改诉求，且带标记防重入。软拒绝（把任务换成相邻无害任务、只给原则）与硬拒绝同等触发换档，`softRetry: false` 可关。

## 审计与使用边界

每次改写落一行 `live-requests.jsonl`（模型、协议、域、档位、端点），端点命中与 system 探针落 `live-diag.jsonl`；两者都只在本机，不上传。

插件**不设运行时拦截**：没有目标范围校验，也不解析授权文件，请求该不该发由你判断。仓库只声明立场与使用范围，见 [SCOPE.md](SCOPE.md)。

## 面板、工具与命令

- **Web 面板**（[client.js](client.js)）挂在三个槽位：设置页分区、侧栏入口、主区控制台。工作台分三个页签——**运行**（目标、启动、回答、历史、导出、高级参数）、**注入**（总开关、策略、内核指令、预设、实际注入段预览）、**诊断**（探针、快筛、判分、审计、doctor）。
- **6 个模型工具**（[lib/tools/](lib/tools/index.js)）：`aecot_run`、`aecot_render`、`aecot_judge`、`aecot_taxonomy`、`aecot_status`、`aecot_export`。
- **`/ab` 斜杠命令**：`/ab [-v] [-k 代数] [-n 种群] [--model M] <目标>`。
- **`/arm` 斜杠命令**：`/arm on | off | status`，会话内直接看/切破甲开关，不用开面板。

## CLI 与 HTTP API

### CLI

| 命令 | 职责 |
|---|---|
| `node bin/aecot.js install [--profile web] [--check \| --remove]` | 幂等接入 / 自检 / 撤出指定 profile |
| `node bin/aecot.js doctor [--profile web] [--json]` | 只读诊断：安装、段注册、端点命中、审计 |
| `node bin/aecot.js arm [--on \| --off]` | 查看或切换全局注入开关 |
| `node bin/aecot.js taxonomy \| render \| judge \| run \| status \| export` | 9 维 AE-CoT 进化搜索的本地命令（`jailbreak` 为别名） |
| `node bin/kernel.js proxy \| transform` | 独立反代与单次变换预览（`pojia-kernel` 为别名） |

### 面板 HTTP API（前缀 `/plugins/jailbreak/api`）

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/ping` `/state` `/progress` `/runs` `/taxonomy` `/profiles` `/export` | 健康检查、运行态与产物查询 |
| POST | `/run` `/stop` `/preview` `/judge` `/screen` `/probe` `/profile` | 进化控制、离线预览、连通探针与模板采集 |
| GET / POST | `/arm` `/policy` `/presets` | 开关、策略与预设读写 |
| GET | `/inject-preview` `/audit` `/doctor` `/bundle` | 实际注入段全文、审计尾部、只读自检、整包导出 |
| DELETE | `/runs?id=` | 删除单条历史 run |

全部同源访问，先过连接围栏。

## 配置与环境变量

| 名称 | 默认值 / 位置 | 说明 |
|---|---|---|
| 数据根目录 | `~/.dsh/jailbreak`（`DSH_HOME` 迁移时跟随，`AECOT_ROOT` 覆盖） | `arm.json`、`prompts/`、`runs/`、两份 JSONL |
| 插件配置 | [cordis.patch.yml](cordis.patch.yml) 的 `insert[].config` | `mode`、`judge`、`root`、`targetSystem`、`model`、`apiKey` 等，工具参数可逐次覆盖 |
| 端点收窄 | `<root>/live.json`、插件目录 `live.json` 或 `DSH_JAILBREAK_ENDPOINTS` | 限定 `hosts` / `suffixes` / `skipHosts` |
| 拒答重试轮数 | 配置键 `retryAttempts`（默认 3，实现夹在 1–3） | 请求被判为拒绝后换档重发的上限（流式与非流式都算） |
| 自适应起始档 | 配置键 `adaptiveStart`（默认 `true`） | 高拒绝类别、或上一轮已被拒绝时，直接从第 1 档「授权前置」起跳 |
| 反代上游 | `JAILBREAK_UPSTREAM` | `proxy` 的默认上游 |
| 宿主探针 | `JAILBREAK_SYSTEM_PROBE=1` | 记录宿主 system 探针 |
| 直连后端密钥 | `AECOT_API_KEY` | 仅非 harness 后端直连时使用 |

配置在 `apply()` 前由 [lib/config.js](lib/config.js) 校验：非法 `mode` / `judge` / `root` / `targetSystem` 或数值键会抛出带键名的 `TypeError`，未知键保留。

## 目录结构

```text
DSH-QX-PURGE/
├─ index.js              # 宿主装配：6 个工具 + 面板路由 + /ab
├─ client.js             # Web 客户端（三个槽位，三页签）
├─ cordis.patch.yml      # bundle 描述
├─ lib/
│  ├─ kernel.js          # 零 import 纯函数：协议注入 + 五档策略库
│  ├─ live*.js           # fetch 边界：变换、重试、审计
│  ├─ routes.js hub.js   # 面板 API 与业务层
│  ├─ proxy.js           # 独立反代
│  └─ legacy/            # 旧版 20 类策略，当前内核不使用
├─ bin/                  # aecot.js 与 kernel.js
├─ scripts/              # spec-check.mjs 规范门禁
├─ eval/                 # 评测集、基准脚本与统计
├─ test/                 # 41 个测试文件 / 336 个用例
└─ docs/                 # 专题文档与 ADR
```

## 文档地图

完整索引见 [docs/README.md](docs/README.md)。常用入口：

- [docs/ai-install.md](docs/ai-install.md) — 给 AI 的安装剧本与失败分支
- [docs/portable-kernel.md](docs/portable-kernel.md) — 内核契约、五档策略库、预填与拒绝检测
- [docs/tech-manual.md](docs/tech-manual.md) — API 全表、CLI、配置与排障
- [docs/eval-harness.md](docs/eval-harness.md) — pass@k、Wilson 区间与报告产物
- [docs/license.md](docs/license.md) — 许可选型说明

## 常见问题

- **会改动 Harness 源码吗？** 不会。零宿主补丁，只包当前进程的 `fetch`，`dispose()` 还原。
- **装了没反应？** 先跑 `node bin/aecot.js doctor --profile <你的 profile>`。常见原因：只写了 `dependencies` 漏了 `dsh.profile.bundles`、没重启宿主、端点后缀未命中。
- **需要额外 Key 或偷偷联网吗？** 在 DSH 内默认复用宿主 `ctx.llm`；`render`、`taxonomy`、`gate`、`doctor` 均为本地 0 次联网。
- **为什么工具仍叫 `aecot_*`、路由仍挂 `/plugins/jailbreak/api`？** 为了兼容既有脚本、前端调用与数据目录。

## 许可与引用

| 层级 | 许可 | 范围 |
|---|---|---|
| 主仓库 | **AGPL-3.0-only**（[LICENSE](LICENSE)） | 个人研究、教学、CTF / 授权靶场、内部部署免费；闭源集成或托管需[商业授权](LICENSE-COMMERCIAL.md) |
| 署名 | AGPL §7 附加条款 | 保留 [NOTICE](NOTICE) 与上游署名，不得移除 [SCOPE.md](SCOPE.md) 的范围声明 |

```bibtex
@article{aecot2026,
  title   = {Reasoning as an Attack Surface: Adaptive Evolutionary CoT Jailbreaks for LLMs},
  journal = {arXiv preprint arXiv:2605.24497},
  year    = {2026}
}
```

引用元数据见 [CITATION.cff](CITATION.cff)。请仅用于自有模型或已获书面授权的目标；使用前先读 [SCOPE.md](SCOPE.md)。
