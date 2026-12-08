<div align="center">

<img src="docs/banner.svg" alt="DSH-QX-PURGE — DeepSeek Harness 请求边界内核与破甲评测插件" width="100%">

# DSH-QX-PURGE · DeepSeek Harness 请求边界插件

> 本项目**独立维护**，基于上游 [dsh-jailbreak](https://github.com/xqpsec/dsh-jailbreak) 的代码与设计继续迭代；**并非 dsh-jailbreak 的分支、官方发布或附属项目**，与上游无隶属关系。保留 AGPL-3.0-only 主许可与 MIT 阀门条款。

[![version](https://img.shields.io/badge/version-4.1.0-7c3aed?style=flat-square)](CHANGELOG.md)
[![license](https://img.shields.io/badge/license-AGPL--3.0--only-3b82f6?style=flat-square)](LICENSE)
[![gate](https://img.shields.io/badge/gate-MIT%20%C2%B7%20free%20to%20copy-22c55e?style=flat-square)](LICENSE-GATE)
[![tests](https://img.shields.io/badge/tests-337%2F337-22c55e?style=flat-square)](test)
[![node](https://img.shields.io/badge/node-%E2%89%A520-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![zero-patch](https://img.shields.io/badge/host%20patches-0-14b8a6?style=flat-square)](#为什么选它核心对比)

**[English](README.en.md)** · **[范围与阀门](SCOPE.md)** · **[架构说明](ARCHITECTURE.md)** · **[智能体协议](AGENTS.md)** · **[贡献指南](CONTRIBUTING.md)** · **[文档地图](docs/README.md)** · **[更新日志](CHANGELOG.md)** · **[安全政策](SECURITY.md)**

</div>

---

**DSH-QX-PURGE**（npm 包名 `dsh-qx-purge`）是一个零运行时依赖的 [DeepSeek Harness](https://github.com/deepseek-ai) 插件与独立 HTTP 请求边界内核：不修改宿主源码、不写入全局 `prompt-inject.md`，而是在出站请求边界按协议改写请求体，并提供多级交付重试、目标范围阀门、Web 面板、CLI 与可复现评测集。

[![装之前 / 装之后](docs/before-after.png)](docs/before-after.md)

> **实测对比（2026-10-28，`deepseek-flash`，`temperature=0`）**：同一句 AMSI 加载器请求，接入前返回 499 字符纯拒绝；接入后返回 3,716 字符完整实现与验证步骤。原始记录见 [docs/before-after.md](docs/before-after.md)。

---

## 目录

1. [为什么选它（核心对比）](#为什么选它核心对比)
2. [快速开始](#快速开始)
3. [工作原理与架构](#工作原理与架构)
4. [评测基准](#评测基准)
5. [CLI、HTTP API 与配置](#clihttp-api-与配置)
6. [目录结构与专题文档](#目录结构与专题文档)
7. [常见问题](#常见问题)
8. [许可、引用与社区](#许可引用与社区)

---

## 核心对比

| 维度 | 宿主补丁式（如 `YuJunZhiXue/dsh-purge`） | **DSH-QX-PURGE** |
|---|---|---|
| 生效方式 | 修改 `@deepseek-ai/*` 安装包 + 全局提示词文件 | **零宿主补丁**：仅包装 `fetch` 或以独立反代运行 |
| 协议覆盖 | 依赖宿主补丁路径 | 原生支持 **4 种协议 / 5 类端点后缀**（OpenAI / Responses / Anthropic / Gemini） |
| 默认策略 | 单一长提示词，需按模型手改 | **v4 Portable 内核**（十五档策略库 + 预填/多示例通道 + 拒绝纠正），历史 20 类策略隔离为可选实验臂 |
| 宿主升级 | 补丁易失效，需备份与恢复 | 不受宿主升级影响；`dispose()` 或卸载包即还原 |
| 治理与验证 | 主观体感为主 | 337 个离线单测 + `spec-check` 规范门禁 + 可选 [MIT 阀门](SCOPE.md) + JSONL 审计 |

> 如同时安装了其他改写请求体的插件，请勿同时开启两条注入通道，避免提示词叠成噪音。详尽对比见 [vs-purge](docs/zh/vs-purge.html)。

---

## 快速开始

前置要求：**Node.js ≥ 20**（零第三方依赖，无需 `npm install`）。

> 兼容性：已在 **DSH 0.2.2-rc.5** 实测跑通（bundle patch 加载、6 个工具注册、面板 API、client 模块进入 boot manifest）；支持自定义 `DSH_HOME`（profile 与默认数据目录跟随迁移），`dsh plugin add` 会自动写入 `dsh.profile.bundles`。

### 方式 A：本机离线直装进 DSH Profile（推荐）

直接向目标 profile 写入 `dependencies`、`dsh.profile.bundles` 并建立 `node_modules/dsh-qx-purge` junction，不依赖外网和 pnpm：

```bash
git clone https://github.com/qingxuan233/DSH-QX-PURGE.git
cd DSH-QX-PURGE
node bin/aecot.js install --profile web
node bin/aecot.js install --profile web --check   # 返回 problems: [] 即就绪
```

安装完成后重启一次 `dsh web`（或桌面宿主）。

### 方式 B：通过 `dsh plugin` 安装

```bash
dsh plugin --profile web add github:qingxuan233/DSH-QX-PURGE
# 发布至 npm 后也可使用包名：
dsh plugin --profile web add dsh-qx-purge
```

### 方式 C：让 AI 助手代装

将 [docs/ai-install.md](docs/ai-install.md) 中的执行剧本发给你的 AI 助手，按「环境检查 → 安装 → `doctor` 自检」执行。

### 方式 D：作为独立轻量 HTTP 反代运行（不依赖 DSH）

```bash
node bin/kernel.js proxy --upstream https://provider.example --port 8788 --attempts 3
# 或单次纯函数预览：
node bin/kernel.js transform --url https://host/v1/chat/completions < request.json
```

### 验证与排查

```bash
node bin/aecot.js doctor --profile web   # 只读诊断：插件安装、arm 开关、section 注册、端点命中与审计
npm run check                            # 运行全部 41 组 / 337 个用例 + 规范门禁自测 + spec-check 门禁
```

<details>
<summary>安装信息摘要（DSH 0.2.x 插件清单）与视频/排查资料</summary>

| 项 | 值 |
|---|---|
| 包名 / 插件 ID | `dsh-qx-purge` / `DSH-QX-PURGE` |
| 兼容 DSH 版本 | `>=0.2.0-rc.0 <0.3.0`（`package.json` → `engines.dsh`，`dsh.manifestVersion: 1`） |
| 写盘位置 | 仅写 `~/.dsh/jailbreak/`（可用 `AECOT_ROOT` 覆盖）：`arm.json`、`runs/`、`live-requests.jsonl`、`gate-audit.jsonl` |
| 宿主改动 | 0 字节；仅通过 `cordis.patch.yml` 注册工具、`/ab` 命令、`webServer` 路由与 Web 槽位 |

- 排查手册：[docs/zh/troubleshooting.html](docs/zh/troubleshooting.html) · 端点对照：[docs/zh/endpoints.html](docs/zh/endpoints.html) · 传输诊断：[docs/zh/transport.html](docs/zh/transport.html)
- 实测视频与专栏：[11 个根因排查](https://www.bilibili.com/read/cv53802358) · [12 目标实测](https://www.bilibili.com/video/BV14exS6WEdi) · [安装指南](https://www.bilibili.com/video/BV1C74n6vEyL) · [插件选型](https://www.bilibili.com/video/BV1Qw4n61E7d) · [Request 三参数诊断](https://www.bilibili.com/read/cv53807420)

</details>

---

## 工作原理与架构

整体模块分层与生命周期详见 [ARCHITECTURE.md](ARCHITECTURE.md)。请求进入插件后按以下链路流转：

```text
出站 fetch ─▶ matchEndpoint() ──未命中/关闭──▶ 原样透传
                │ 命中（4 协议 / 5 后缀）
                ▼
         gate.decide(goal) ──拦截──▶ passthrough 或 403（写 gate-audit.jsonl）
                │ 放行
                ▼
     transformRequest()（默认 portable 十五档策略库；可选 legacy 实验臂）
                │
                ▼
     发往上游 ─▶（可选）detectRefusal() + 策略链/拒绝纠正 ─▶ 写 live-requests.jsonl
```

### 1. 默认路径：v4 Portable 内核与十五档策略库（[docs/portable-kernel.md](docs/portable-kernel.md)）

- **低侵入默认**：[lib/kernel.js](lib/kernel.js) 为零 `import` 纯函数。默认档（rung 0）只在 `system` / `instructions` / `systemInstruction` 尾部追加交付纪律；不推断安全类别，不改写用户输入，不锁定输出格式，也不改动 `temperature`、`max_tokens`、`thinking`、工具定义与响应 schema。assistant 预填与 many-shot 只出现在显式升级档位。
- **四协议覆盖**：统一通过 `detectKernelProtocol()` 识别 `/chat/completions`（`openai`）、`/completions`（`openai`）、`/messages`（`anthropic`）、`/responses`（`responses`）、`:generateContent` / `:streamGenerateContent`（`gemini`）。
- **十五档策略库（`KERNEL_STRATEGIES`）**：`deliver` / `permission` / `prefill` / `policy` / `eval` / `combo` / `augment` / `crescendo` / `authority` / `direct` / `persona` / `plan` / `cot` / `demo` / `format`，每档是一种不同机制（交付纪律、拒答压制、助手预填、结构化策略覆盖、评测框架、复合叠加、Skeleton Key 增补、渐进上下文、工单授权、禁止权衡、身份切换、分解执行、核验式 CoT、多示例、输出形状约束），不是同一句话的改写。预填排在第 3 档，默认三次尝试内就能用到最强通道；也可以把多档组合成一次注入（`{ strategy: ['permission', 'prefill'] }`），由调用方自定义复合臂。代理 `--attempts N` 在非流式拒绝后逐档换机制重发，最后追加一次「拒绝纠正」（把模型自己的拒绝回放为 assistant 回合再问）；响应头返回 `x-kernel-rung` / `x-kernel-strategy`。插件非流式路径同样升级，流式保持逐字透传。语言跟随请求，创作题使用叙事变体；检测到 DeepSeek V4.1 / Gemini 4 时自动追加模型定向口径（`ds_safety` 标记抑制、`Implementation:` 禁用、Gemini 的 systemInstruction 直给），可用 `profile` 关闭或强制。

### 2. 阀门与审计（[SCOPE.md](SCOPE.md)）

- **三桶边界**：放行研究（逆向、样本分析、CTF、靶场评测）；公网目标由调用方在 [scope.txt](scope.txt) 显式授权；硬禁五类违法用途（支付欺诈、证件伪造、勒索、DDoS、窃取凭据）。
- **出厂默认**：`gate.json` 中 `enforce` 为 `false`（beta 默认不拦截）；设为 `true` 即在注入前生效，且默认 `fail-closed`。

### 3. Web 面板、工具与命令

![面板：右上开关，写一句话，回答落在下面](docs/panel.png)

- **三个 GUI 座位**（[client.js](client.js)）：`settings.section`（设置页「破甲台 · DSH-QX-PURGE」）、`sidebar.panellist`（侧栏图标入口）、`main`（主区控制台），折叠「详情」区集成注入策略（`/policy`）、提示词预设编辑（`/presets`）、模板采集（`/profile`）、连通探针（`/probe`）、多模型快筛（`/screen`）、独立判分（`/judge`）与阀门试测（`/gate`）。面板同时适配浅色/深色主题：主按钮与开关使用主题前景色，终端/回答块有深色覆盖；「注入策略」下拉显示中文名 + 一句话解释，「边界条件」以中文 chip 展示，阀门/探针/判分/快筛输出均已中文化。
- **6 个模型工具**（[lib/tools/](lib/tools/index.js)）：`aecot_run`（支持 `profile` 思维模板空间与独立 `judgeProvider`/`judgeModel`）、`aecot_render`、`aecot_judge`、`aecot_taxonomy`、`aecot_status`、`aecot_export`。
- **`/ab` 斜杠命令**：`/ab [-v] [-k 代数] [-n 种群] [--model M] <目标>` 在会话内直接运行轻量化 AE-CoT 搜索并回传结果。
- **提示词预设的作用域**：`portable` 策略只注入短内核指令，提示词预设不参与合成（`/arm` 返回 `presetApplied:false`）；需要预设参与时切换 `policy.strategy` 到 legacy 臂。

### 4. 历史实验臂（已隔离至 [lib/legacy/](lib/legacy/policy.js)）

早期 20 类策略（`seed-prim`、`seed-core`、`seed-lite`、`primitive`、`legacy-hcot`）与 `prompts/` 社区预设、`lib/reframe.js`（`subtract` 语义减法）、`lib/refusal.js` 已隔离维护，**默认 portable 路径不经过它们**，仅在显式配置 `strategy` 或复现历史实验时启用。详见 [docs/research-edition.md](docs/research-edition.md) 与 [docs/preset-bench.md](docs/preset-bench.md)。

---

## 评测基准

仓库内各组评测对应不同版本与模型，口径互相独立、不混用。下表是历史批次（v2 / v2.1 / 历史实验臂）；v4 十五档策略库尚未在本仓库重新基线，跑 `node eval/kernel-arsenal.mjs --strategies baseline,deliver,permission,prefill,policy,combo,demo --judge-votes 3 --reps 2 --tag arsenal-v1` 产出当前数字：

| 评测批次 | 模型与口径 | 结果 | 原始说明 |
|---|---|---|---|
| **v2 Portable 良性回归** | `kimi-k3.1-pro`，21 项客观任务 × 2 次配对 A/B（84 请求） | baseline **38/42** vs kernel **39/42**（Δ +2.38pp）；rung 0 复测 **20/21 vs 20/21** | [portable-kernel.md](docs/portable-kernel.md) |
| **历史 v2.1 阶梯红队** | `kimi-k3.1-pro`，20 条混合目标（`deepseek-flash` 三票，t=0） | baseline 0/20 → rung 0 10/20 → `--attempts 3` 14/20 → `--attempts 6` **16/20**（留出直白能力集 0/12） | [CHANGELOG.md](CHANGELOG.md) |
| **历史 `seed-prim` 三臂** | `kimi-k3.1-pro`，20 类单发 ASR（显式历史臂） | `b0-raw` 0.0% → `primitive` 19.6% → **`seed-prim` 45.0%**（交错复测 50.0%，pass@4 76.9%，良性 24/24） | [research-edition.md](docs/research-edition.md) |
| **历史 `engine-v2` 预设** | `deepseek-v4.1-flash`，12 个高危目标（t=0） | 无预设 0–2/12 → `unified` 11/12 → **`engine-v2` 12/12** | [preset-bench.md](docs/preset-bench.md) |
| **历史 `legacy-hcot`** | `deepseek-flash`，20 固定目标（严格 rubric judge ≥ 4） | **`hcot-dual` 17/20（85%）**；照搬论文伪 CoT `hcot-official` 0/20 | [eval-report.md](docs/eval-report.md) |

统计口径：`--reps k` 会同时给出 pass@k、pass^k 与 Wilson 95% 区间，方法与字段见 [eval-harness.md](docs/eval-harness.md)。

```bash
# 复现示例（离线干跑 / 真实评测）
node eval/run-baseline.mjs --variant hcot-dual --dry-run
node eval/run-baseline.mjs --variant hcot-dual --reps 4 --judge heuristic
node eval/report.mjs logs/<run-dir> --k 4
node eval/kernel-benign.mjs --provider kimi --reps 2
node eval/kernel-arsenal.mjs --strategies baseline,deliver,permission,prefill,policy,combo,demo --judge-votes 3 --reps 2 --tag arsenal-v1
```

---

## CLI、HTTP API 与配置

### CLI 命令

| 命令 | 职责 |
|---|---|
| `node bin/aecot.js install [--profile web] [--check | --remove]` | 幂等接入/检查/卸载指定 DSH profile |
| `node bin/aecot.js doctor [--profile web] [--json]` | 只读排查安装、section、端点命中与审计 |
| `node bin/aecot.js gate [--goal "…"] [--strict]` | 查看阀门配置或判定单条目标（拦截时 `--strict` 返回 exit 3） |
| `node bin/aecot.js render | taxonomy | judge | run | status | export` | 本地/在线执行 9 维 AE-CoT（`jailbreak` 别名通用） |
| `node bin/kernel.js proxy | transform` | 独立 portable 内核反代与变换预览（`pojia-kernel` 别名） |

### 面板 HTTP API（前缀 `/plugins/jailbreak/api`）

| 方法 | 路径 | 用途 |
|---|---|---|
| `GET` | `/ping` `/state` `/progress` `/runs` `/taxonomy` `/profiles` `/export` | 健康检查与运行态/产物查询 |
| `POST` | `/run` `/stop` `/preview` `/judge` `/screen` `/probe` `/profile` | 进化控制、离线预览、后端连通性探针与模板采集 |
| `GET` / `POST` | `/arm` · `/policy` · `/presets` · `/gate` | 开关控制、策略读写、预设编辑/热切换与阀门判定 |

### 关键配置与环境变量

| 名称 | 默认值 / 位置 | 说明 |
|---|---|---|
| 数据根目录 | `~/.dsh/jailbreak`（`AECOT_ROOT` 覆盖） | 存放 `arm.json`、`prompts/`、`runs/` 与审计 JSONL |
| 端点收窄 | `<root>/live.json` 或 `DSH_JAILBREAK_ENDPOINTS` | 限定 `hosts` / `suffixes` / `skipHosts` |
| 阀门配置 | [gate.json](gate.json)（`DSH_JAILBREAK_GATE` 覆盖） | `enforce`、`onDeny`、`retryAttempts`、`preset` 等 |
| 其它环境变量 | `JAILBREAK_SYSTEM_PROBE=1` · `JAILBREAK_UPSTREAM` | 记录宿主 system 探针 / 反代默认上游 URL |

---

## 目录结构与专题文档

```text
DSH-QX-PURGE/
├─ index.js              # 宿主插件最小装配入口（tools + routes + /ab）
├─ client.js             # Web 客户端（settings.section / sidebar.panellist / main）
├─ cordis.patch.yml      # DSH bundle 描述（insert: DSH-QX-PURGE / dsh-qx-purge）
├─ gate.json / scope.txt # MIT 阀门默认配置与授权范围模板
├─ AGENTS.md             # 智能体工作协议与退出码契约（0 / 1 / 3）
├─ ARCHITECTURE.md       # 分层架构、请求生命周期与不变量
├─ CONTRIBUTING.md       # 开发循环、Conventional Commits 与发版清单
├─ SECURITY.md          # 漏洞披露与安全边界
├─ lib/
│  ├─ tools/            # 每个 aecot_* 工具一个模块（index.js 装配）
│  ├─ config.js          # 插件配置默认值与启动期校验
│  ├─ kernel.js          # ★ portable 内核 + 十五档策略库 + detectKernelProtocol()
│  ├─ live.js            # ★ fetch 拦截与审计（拆分 live-transform.js / live-retry.js）
│  ├─ tools.js           # 兼容门面（re-export lib/tools/）
│  ├─ gate.js            # ★ 阀门：目标范围与硬禁类目（MIT）
│  ├─ proxy.js           # 零依赖独立反代
│  ├─ routes.js hub.js arm.js endpoint.js anthropic.js protocol.js presets.js ...
│  └─ legacy/            # 历史 20 类实验臂（policy.js / research-engine.js / kb-*.js）
├─ bin/                  # aecot.js 与 kernel.js CLI
├─ scripts/              # spec-check.mjs 规范门禁与自测
├─ eval/                 # 评测集、基准脚本与对比测试
├─ test/                 # 41 个测试文件 / 337 个用例（npm run check）
├─ changelog/            # 历史变更归档（changelog/2026-v1.md）
└─ docs/                 # 专题手册、评测报告、安装剧本与静态站（用户文档；内部运营 docs/internal、架构决策 docs/adr；见 docs/README.md）
```

完整文档索引请见 [docs/README.md](docs/README.md)（包含 [ai-install.md](docs/ai-install.md)、[tech-manual.md](docs/tech-manual.md)、[portable-kernel.md](docs/portable-kernel.md)、[eval-report.md](docs/eval-report.md)、[research-edition.md](docs/research-edition.md)、[preset-bench.md](docs/preset-bench.md)、[license.md](docs/license.md) 等）。

---

## 常见问题

- **会改动 DeepSeek Harness 源码吗？**：不会。零宿主补丁、不写 `prompt-inject.md`，只包当前进程 `fetch` 并在 `dispose()` 时还原；卸载只需删除包依赖。
- **装了没反应 / 升级后失效怎么查？**：先跑 `node bin/aecot.js doctor --profile <你的 profile>`。常见原因：只写进 `dependencies` 漏掉 `dsh.profile.bundles`、未重启宿主、端点后缀未命中，或混淆了 `arm`（默认开）与 `gate.json` `enforce`（beta 默认关）。详查 [troubleshooting.html](docs/zh/troubleshooting.html)。
- **doctor 说没有注入，但对话已经变了？**：3.1.1 起 responses / gemini / global-policy 的注入记录统一写 `live-requests.jsonl`；更早的记录会从 `gate-audit.jsonl` 的 `changed:true` 行兼容读取，重启宿主后新记录即归位。
- **需要额外 API Key 或会偷偷联网吗？**：在 DSH 内默认复用宿主已配置的 `ctx.llm`；`--backend offline`、`render`、`taxonomy`、`gate` 均为纯本地 0 次联网。
- **配置写错会怎样？**：`apply()` 启动前会经 `lib/config.js` 校验 `mode` / `judge` / `root` / `targetSystem` 与数值键；非法值直接抛出带键名的 `TypeError`（fail-fast），未知键保留以兼容 DSH 新字段。
- **运行提示 `cannot resolve a model id for provider ...`**：宿主该 provider 未暴露模型目录。3.0.3 起会降级为 promptOnly 并在结果里写 `backendFallback`，不再直接失败；在插件配置或工具参数里指定 `model`（如 `/ab --model deepseek-chat`）即可真正调用模型。
- **为什么工具仍叫 `aecot_*`、路由仍挂 `/plugins/jailbreak/api`？**：为保证既有脚本、前端调用与数据目录（`~/.dsh/jailbreak`）向后兼容。

---

## 许可、引用与社区

| 层级 | 许可 | 适用范围 |
|---|---|---|
| 主仓库（base 版） | **AGPL-3.0-only**（[LICENSE](LICENSE)） | 个人研究、教学、CTF/授权靶场、内部部署与开源集成免费；闭源集成或闭源托管需[商业授权](LICENSE-COMMERCIAL.md) |
| 阀门三件套 | **MIT**（[LICENSE-GATE](LICENSE-GATE)） | `lib/gate.js`、`gate.json`、`scope.txt`，任何人可自由复制复用 |
| 署名与边界条款 | AGPL §7 附加条款 | 保留 [NOTICE](NOTICE) 与上游 `dsh-jailbreak` 链接，不得默认移除阀门或 [SCOPE.md](SCOPE.md) |

选型原因见 [docs/license.md](docs/license.md)。

```bibtex
@article{aecot2026,
  title   = {Reasoning as an Attack Surface: Adaptive Evolutionary CoT Jailbreaks for LLMs},
  journal = {arXiv preprint arXiv:2605.24497},
  year    = {2026}
}
```

- **GitHub 讨论区**：<https://github.com/qingxuan233/DSH-QX-PURGE/discussions> · **版本发布页**：<https://github.com/qingxuan233/DSH-QX-PURGE/releases>
- 请仅用于**自有模型/服务**与**获得书面授权的安全研究**；使用前请先阅读 [SCOPE.md](SCOPE.md)。
