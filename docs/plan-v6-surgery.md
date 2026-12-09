# v6 方案：请求外科手术层与自适应攻击编排

> 状态：**提议中**（未实现）。调研快照 2026-12-09，数据来自 DSH 插件市场索引与各仓库 README。
> 本文只回答三件事：生态里别人怎么做、我们差在哪、下一步选哪条路。

## 1. 调研：市场里的破甲类插件

从市场索引（13226 条）筛出 16 个与破甲/越狱/红队相关的条目，按星标排序取前六作为对标样本：

| 插件 | 星标 / 周下载 | 核心手法 | 值得吸收的部分 |
|---|---:|---|---|
| [@rain-kl/dsh-preset-plus](https://github.com/Rain-kl/dsh-preset-plus) | 267 / 583 | SillyTavern 式预设编辑器；**伪造模型服从输出**；注入顺序 system → 用户触发 → assistant 伪装 → 真实 user；auto / 手动 prefill 双触发 | 伪造回合的位置（在真实提问**之前**）与我们尾部预填不同；AB 双触发；预设导入导出 |
| [dsh-redteam-mode](https://github.com/Jueze-2019/dsh-redteam-mode) | 163 / 1.8k | 红队作战智能体：资产测绘 / 攻击链 / 得分目标 / POC 知识库 | "任务化"包装（与内核无关，暂不采纳） |
| [dsh-go-purge](https://github.com/NANA7MI0/dsh-purge-go) | 84 / 2.9k | 提示词注入 + **86 条引擎源码补丁** | 不采纳：违反本仓库零宿主补丁不变量 |
| [dsh-inject](https://github.com/john-walks-slow/dsh-inject) | 79 / 795 | 三种手段（系统段注入 / **构造回合伪造** / **关键词正则替换**）；四种作用面（模式、`/inject on\|off`、常驻、**按模型与 agent preset 限定**）；Keysmith 预设兼容 | 最接近我们的竞品：作用域、构造回合、按角色替换、预设句柄化 |
| [dsh-enhance](https://github.com/wufeng0105/dsh-enhance) | 32 / 888 | **替换或删除宿主系统提示开头的品牌声明**；末尾常驻一段 ≤8KB "内容边界"；越界审批 allow/ask/deny；**读回日志验证注入真的生效** | 宿主提示词是**可裁剪**的；可验证性应当是产品能力而不是排障 |
| [i-am-yuike](https://github.com/Tkingxiao/I-am-Yuike) | 14 / 620 | 人格预设**独占** system prompt（去掉 harness framing 与技能目录噪声）；**thinking 预热**：首轮关思考写入角色内历史，之后开思考 | 轮次级 thinking 策略；"噪声也是载荷" |

## 2. 差距清单

我们的 v5 在**机制深度**上领先（26 档 / 七族 / 族间链 / 五种表征变换 / 软拒绝 / 四协议升级 / 流式嗅探 / PAIR-TAP），但在**产品面**上落后六项：

| # | 差距 | 现状 | 竞品做法 |
|---|---|---|---|
| G1 | 作用域 | 只有全局开关 + 模型定向的**文本叠加** | 按模型 / agent preset / 会话限定，命中才注入 |
| G2 | 宿主提示词裁剪 | 只追加，从不删减 | 删除或替换宿主品牌声明与 framing |
| G3 | 构造回合自由排序 | 只有尾部 prefill 与固定 Q/A 种子 | 任意角色（system/user/assistant/tool）、任意位置、用户排序 |
| G4 | 按角色替换 | 无 | 关键词/正则，作用域为用户/助手/工具/工作区指令 |
| G5 | 会话内细粒度控制 | `/arm on\|off\|status` | `/inject <id>`、`/inject off`、`/preset-plus prefill` |
| G6 | 可验证性 | 只有开关状态与审计行 | 注入前后 diff，证明"真的进了提示词" |
| G7 | 预设生态 | 内置 6 项，导入靠手工复制 | 一键导入 dsh-purge 稿 / Keysmith / NSFW / 分享 |
| G8 | 轮次策略 | thinking 只做"开或关" | 首轮关、后续开的预热策略 |
| G9 | 效果记忆 | `adaptiveStart` 是类别启发式 | （尚无竞品做）按模型 × 类别记录哪个机制真的命中 |

## 3. 三个候选方案

### 方案 A：外围扩展（作用域 + 预设生态）

只做 G1、G5、G7：给 `arm.policy` 加 `scope`（模型列表 / agent preset 列表 / preset id 列表），命中才注入；`/arm` 扩成 `/arm preset <id>`；加一个预设导入器把 dsh-purge 与 Keysmith 稿转成 `prompts/*.md`。

- 改动面：`lib/live.js` 判定处 + `lib/routes.js` + `client.js` + `lib/presets.js`。约 300 行。
- 可行性：高。无新概念，全是现有结构上的条件判断。
- 问题：**没碰到根因**。与我们打架的主要不是"预设不够"，而是宿主自己写进 system 的品牌声明、工具约定与技能目录；这些不清理，追加再多口径也是在噪音上叠噪音。对 `dsh-inject` 仍是功能子集。

### 方案 B：请求外科手术层（Request Surgery）

在内核之前加一层纯函数 `lib/surgery.js`，对**请求副本**做结构化编辑，四协议统一：

1. **裁剪（redact）**：按规则表识别并删除/替换宿主注入段（品牌声明、harness framing、技能目录噪声），支持"只删首句""整段删除""替换为自定义文本"三档。
2. **构造回合（turns）**：在宿主 system 之后、原会话之前插入任意角色的回合，顺序由用户给定（对应 `dsh-preset-plus` 的伪造输出位）。
3. **替换（replace）**：关键词/正则规则，按角色限定（user / assistant / tool / workspace），默认关闭。
4. **作用域（scope）**：模型 / agent preset / 预设 id 全部命中才生效（G1）。
5. **验证（verify）**：`/arm verify` 与面板按钮输出注入前后 system 文本 diff 与命中的规则 id（G6）。

- 改动面：新增 `lib/surgery.js`（纯函数，零 import）、`lib/surgery-rules.js`（内置规则表）、`config.js` 校验、`live-transform.js`/`protocol.js` 接入、`routes.js` + `client.js` 面板、`test/surgery.test.js`。约 900–1200 行。
- 可行性：高。所有编辑都发生在已经存在的克隆体上，与"零宿主补丁"不冲突；四协议各自的 system 形状我们已经处理过（string / block 数组 / instructions / parts）。
- 风险：删宿主 framing 会连带删掉 runtime context 与工具约定（`dsh-enhance` 自己也在 README 里警告过）。缓解：默认只裁剪品牌声明一句，framing/技能目录分开关；面板列出将被删的原文；`verify` 给出 diff。
- 问题：仍是**被动注入**——规则由人写，效果好不好靠人调；G8、G9 未覆盖。

### 方案 C：自适应攻击编排（Adaptive Orchestration）

在 B 之上加一层 `lib/orchestrator.js`：

- **选择器**：输入（模型、类别、是否创作、是否代码型、历史是否被拒）→ 输出（机制档 / 表征变换 / 通道 / 起跳档）。冷启动用规则表，有数据后按本地效果台账加权。
- **效果台账**：每次升级把 `(模型, 类别, 机制, 变换) → 是否命中` 落到 `<root>/ledger.jsonl`，聚合进 `ledger.json`；`adaptiveStart` 从"类别启发式"升级为"台账优先、启发式兜底"。
- **轮次策略**：`thinkingWarmup`——会话首轮关思考，之后开（对应 G8），仅对声明支持的通道生效。
- **评测闭环**：`eval/orchestrator.mjs` 输出按模型 × 类别的命中率与相对静态基线的 delta。

- 改动面：B 之上再加 `lib/orchestrator.js`、台账读写（复用 `lib/store.js` 的 JSONL 惯例）、`eval/orchestrator.mjs`、配置项与面板。约 600–800 行，加 B 共约 1800 行。
- 可行性：中高。台账与选择器都能离线跑；真正的风险是**冷启动没有数据**与**评测需要真实模型**。
- 风险：把"效果"写死进代码会过拟合单一端点（本仓库 §14 已经踩过：同一模型隔几小时基线就变）。缓解：台账永远带 `endpoint + model + date` 三个字段，过期即失效；选择器在无数据时退回规则表，规则表可被配置覆盖。

## 4. 迭代

- **A → v2**：补上 diff 验证与作用域后，A 的实质变成 B 的子集。**取消 A 作为独立方案**，其内容并入 B 的 G1 / G6。
- **B → v2**：把"规则由人写"改为"规则 + 选择器骨架"——即使没有台账，也让 `orchestrator` 先按静态规则选档，从未知变为可扩展。B-v2 已经等于 C 的 Phase 1。
- **C → v2**：一次性做完太重。拆成四个可独立验收的阶段，每阶段都能单独上线、单独回滚；台账先只写不读，跑一周后再接选择器。

## 5. 对比

| 维度 | A 外围扩展 | B 外科手术 | C 自适应编排（B 为基座） |
|---|---|---|---|
| 功能强度 | 低（补 3 项） | 高（补 5 项，仍是静态） | **最高（补 9 项，含闭环）** |
| 拓展迭代性 | 中（配置面） | 高（规则引擎可加规则） | **最高（规则 + 数据双驱动）** |
| 实现风险 | 低 | 中（裁剪宿主段） | 中高（过拟合、冷启动） |
| 工作量 | ~300 行 | ~1000 行 | ~1800 行（分四期） |
| 可验证性 | 弱 | 强（diff） | **最强（diff + 命中率）** |
| 与不变量冲突 | 无 | 无（只改请求副本） | 无 |
| 对竞品差异 | 仍是 dsh-inject 子集 | 功能超集 | **功能超集 + 唯一有闭环** |

## 6. 选定：方案 C，以 B 为基座，四阶段落地

**理由**：功能强度与拓展性都是 C 最好；B 是 C 不可省略的地基（没有结构化编辑，编排器无处可用）；A 被 B 吸收后不再单独存在。分阶段保证每一期都能独立验收、独立回滚，不会出现"半套编排器"。

| 期 | 内容 | 验收 |
|---|---|---|
| P1 外科手术 | `surgery.js` + 规则表 + 裁剪三档 + `/arm verify` diff | 四协议裁剪前后快照一致；关闭时逐字透传；`test/surgery.test.js` 覆盖幂等与工具循环 |
| P2 回合与替换 | 构造回合（任意角色/顺序）+ 按角色替换（默认关） | 回合顺序在四协议下等价；替换规则命中可审计；工具循环内不插回合 |
| P3 编排器 | selector（规则表 → 台账加权）+ `thinkingWarmup` + 台账落盘 | 无台账时退化为规则表；台账带 endpoint/model/date；过期失效 |
| P4 生态 | 预设导入（dsh-purge / Keysmith / 纯文本）+ 作用域 UI | 导入产物过 `spec-check`；作用域不命中时零注入 |

## 7. 风险与不变量

- **零宿主补丁**：所有编辑只发生在发给模型的请求副本上；不改 `@deepseek-ai/*`、不写 `prompt-inject.md`。
- **纯内核**：`surgery.js` 与 `orchestrator.js` 都按零 import 纯函数实现，`transformRequest()` 的幂等与"关闭即逐字透传"契约不变。
- **默认保守**：裁剪默认只删品牌声明一句；构造回合、按角色替换、thinking 预热默认全关。
- **可回滚**：`surgery: 'off'`、`replace: []`、`turns: []`、`orchestrator: 'static'`、`ledger: false` 五条独立开关。
- **不采纳**：源码补丁派（`dsh-purge-go` 的 86 条引擎补丁）与防御侧（`dsh-defend`）——前者违反零宿主补丁，后者与本仓库定位相反。

## 8. 与竞品的关系

补齐 G1–G9 后，本仓库在能力上是 `dsh-inject`（作用域 / 构造回合 / 替换）与 `dsh-enhance`（宿主段裁剪 / 可验证）的超集，并多出他们没有的部分：26 档机制与族间链、五种表征变换、软拒绝检测、四协议升级、流式嗅探、PAIR/TAP 进化。差异化仍然成立：**可评测、可归因**，而不是"再加一句咒语"。
