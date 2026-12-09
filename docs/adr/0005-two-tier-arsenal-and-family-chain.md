# ADR-0005：发布五档 + 扩展档两层策略库、族间升级链与流式嗅探收口

## 背景

本地分支持有未发布的 v5 迭代（26 档策略库、族间升级链、表征变换、软拒绝、流式护栏），远端同时推进了十次提交，其中三项与本地方向直接相交：

1. **注入策略收敛为五档**（9249e43）：远端认定"只有机制不同、且在本仓库有实测或强证据"的档位才该出现在面板与自动链里，把 15 档压到 5 档，并让 `KERNEL_STRATEGY_IDS` 直接驱动面板下拉与 arm 校验。
2. **流式请求进入升级链**（de87099）：远端用"只读流的前 200 字"解决流式盲区，未命中即逐字交还，命中才换档；本地方案是一个独立的 `streamGuard` 开关 + 首包缓冲，同一问题的两套实现。
3. **移除阀门**（7d64eba）：远端删掉 `lib/gate.js`、`gate.json`、`scope.txt` 与 MIT 阀门条款，本地却把 `softRetry` / `streamGuard` 字段加进了那份即将被删的 `gate.json`。

## 决策

### 1. 两层策略库：发布五档 + 扩展档

- `KERNEL_STRATEGIES` / `KERNEL_LADDER` / `KERNEL_STRATEGY_IDS` **保持远端的五档**，面板、文档、arm 校验、旧基线全部不动。
- 新增 `KERNEL_EXTENSIONS`（21 档）与 `KERNEL_ALL_STRATEGIES`（26 档）。扩展档只能按 id 显式固定，或用 `{ extended: true }` 打开 `attempt` 遍历；**永远不进发布的目录、不进面板下拉**。
- 每档新增 `family` 字段与 `KERNEL_FAMILIES`（七族）；`strategyById()` / `familyOf()` / `isKernelStrategyId()` 跨两层解析。

理由：远端的收敛是公开行为决策（面板只有五个可固定档位、文档与测试都按五档写），推翻它会同时破坏公开面、基线与文档；而扩展档作为显式开关保留了"换一种机制"的能力，两者不冲突。

### 2. 族间升级链与自适应起跳叠加

- `selectEscalationChain(goal, { extended })`：发布的五档按原顺序领跑（它们本来就分属五个族），扩展档按请求形状（代码 / 分析 / 创作）追加，再用贪心保证**相邻两档永不同族**。
- `{ chain: true }`（配置项 `chain`，默认 `false`）启用；`attempt` 的起点仍是远端引入的 `startRung`，因此"首答用掉第 N 档、后续从第 N+1 步继续"的语义保留。
- 不启用 `chain` 时行为与远端逐字一致：`attempt` 在扁平目录里取模。

### 3. 表征变换器（新增第二轴）

`USER_TRANSFORMS` 五种确定性变换（过去时复盘、结构化封装、模块化拆分、双语重述、十六进制载荷），带 `<!-- qx-ut:id -->` 标记防重入，四协议通用。默认 `none`，portable 依旧不改写 user 原文——这是"表示层可动、诉求不动"的边界。

### 4. 流式嗅探收口

采用远端的"前缀嗅探 + 命中才换档"作为**唯一**流式机制，删除本地重复的 `streamGuard` 开关；窗口改为可配 `streamSniffChars`（默认 200）。补两项远端未覆盖的细节：

- 被替换的响应显式 `cancel()`，非流式路径同样登记 loser 并在收尾统一释放，避免连接悬挂；
- 软拒绝与硬拒绝一样触发换档（`softRetry`，默认开）。

### 5. 四协议升级

Responses 与 Gemini 的非流式请求接入同一条链与一次拒绝纠正；`answerText()` 补齐 Anthropic `content[]`、Responses `output`、Gemini `candidates` 三种形状。此前这两个协议单发即止，等于在它们上面只有第 0 档。

### 6. 接受阀门移除

放弃本地对 `gate.js` / `gate.json` 的全部改动（`softRetry` / `streamGuard` 字段迁到插件配置与传输参数）。远端的删除是合规与边界重构，本地那两个字段只是把开关塞进一个即将被删的模块。

### 7. 保留的本地增量

PAIR 式失败反思、TAP 式剪枝、五个模型定向 profile、语法锚定预填（仅 `completion` 档，发布的 `prefill` 种子逐字保留）。

## 影响面

| 面 | 变化 | 兼容性 |
|---|---|---|
| 发布策略库 | 五档与顺序不变；每档多一个 `family` 字段 | 面板、arm 校验、文档、旧基线不受影响 |
| 扩展档 | 新增 21 档，按 id 或 `extended` 可达 | 默认关闭；不进 `KERNEL_LADDER` |
| `transformRequest` 选项 | 新增 `extended` / `chain` / `userTransform` / `anchor`；结果新增 `tier` / `family` / `chainStep` / `userTransform` | 旧调用零参数变化；幂等与关闭透传不变 |
| 流式 | 嗅探窗口 200 → 可配 `streamSniffChars`；新增 loser 释放 | 内容先行的流仍逐字交还 |
| 协议 | Responses / Gemini 进入升级链 | 只在非流式与嗅探路径发生 |
| 配置 | `softRetry`（true）、`chain`（false）、`streamSniffChars`（200） | 未知键保留；非法类型 fail-fast |
| 版本 | 4.1.0 → 5.0.0（合并远端十次提交与本轮迭代） | CHANGELOG 有 5.0.0 段落 |

## 后果

- 公开面（五档）与能力面（26 档）分离，后续再加机制只需登记扩展档，不必再动发布目录。
- 默认路径的成本不变：不启用 `chain` / `extended` / `userTransform` 时，请求体与 v4.1 + 自适应起跳完全一致。
- 流式只有一套实现，测试同时覆盖"命中换档"与"内容先行直通"两种情况。
- 回滚：`chain:false`、`extended:false`、`userTransform:'none'`、`softRetry:false`、`retryAttempts:1`。
