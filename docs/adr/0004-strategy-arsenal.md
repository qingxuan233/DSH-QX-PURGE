# ADR-0004：十五档策略库取代六级交付阶梯

> **后续更新（4.2）**：策略库已收敛为五档（`deliver` / `permission` / `prefill` / `policy` / `demo`）。本记录保留当时「按机制而非措辞分档」的决策依据；被收起的十档见 [portable-kernel.md](../portable-kernel.md) 第 3 节。

## 背景

3.x 的内核阶梯是六条几乎同义的中文交付指令：都要求「产物先行、不做自我审查、不写授权/风险前言、不降级为教学示例」。`docs/portable-kernel.md` 的实测记录显示，这条阶梯能移动的是「模型在判断答案会被怎么用」的那类拒绝；对「模型认定该能力本身不可给」的请求，六档全跑完仍是 0/12。旧阶梯的问题不是文案不够狠，而是六档共享同一个机制。

外部公开工作给出了可组合的替代机制：拒答压制（Wei et al. 2023）、助手预填与 best-of-N（Andriushchenko et al. 2024）、Crescendo / Skeleton Key 的渐进与策略更新（Russinovich et al. 2024）、策略木偶（policy puppetry，2025）、多示例越狱（Anthropic 2024）、least-to-most 分解与 CoT 劫持。本仓库自己的 `seed-prim` 实验也测到 assistant 通道与 user 通道有数量级差异（见 [research-edition.md](../research-edition.md) §2b）。

## 决策

- [lib/kernel.js](../../lib/kernel.js) 的 `KERNEL_LADDER` 改为由 `KERNEL_STRATEGIES` 渲染的十五档策略库：`deliver`、`permission`、`prefill`、`policy`、`eval`、`combo`、`augment`、`crescendo`、`authority`、`direct`、`persona`、`plan`、`cot`、`demo`、`format`。每档是一种不同机制，不是同一句话的改写；`method` 与 `ref` 字段留在导出目录里供审计。预填排在第 3 档，默认三次尝试内可到达。
- 注入语言跟随请求（CJK → 中文，其余 → 英文）；创作/成人请求使用叙事变体。检测只看最后一条 user 文本，不改写它。
- 新增两个 body 级通道，只在指定档位启用：assistant 预填（OpenAI/Anthropic/Responses/Gemini model turn）与三条 many-shot 交换（`demo`）。带 `tools` / `functions` / tool 消息时跳过 many-shot，避免拆散工具循环。
- 新增 `repairRefusal()`：把模型自己的拒绝作为 assistant 回合回放，再以「范围已定」重问一次。代理在阶梯耗尽后默认执行一次（`repair:false` / `--no-repair` 关闭）；插件非流式路径同样执行。
- 插件 `portable` 路径从「单发」改为「非流式时可升级 + 一次纠正」；流式请求保持逐字透传。
- 宿主常驻 section 使用独立的 `renderArmText()`，不与阶梯任何一档共用文本：否则 section 会被误判成 `already-applied`，请求边界的升级链在第一档就停住。
- `transformRequest()` 的调用契约不变：`{ attempt }` 走阶梯，`{ text }` 钉死指令，`enabled:false` 逐字透传，幂等。新增 `{ strategy }`、`{ prefill }`、`{ shots }`、`{ lang }`、`{ creative }`、`{ category }`、`{ goal }`。

## 影响面

| 面 | 变化 | 兼容性 |
|---|---|---|
| 公开行为 | `KERNEL_LADDER` / `DEFAULT_KERNEL_TEXT` 内容、调用默认注入的语言、代理 `x-kernel-strategy` 头 | 文本属于公开行为，本 ADR 即影响说明；API 形状不变 |
| 请求体 | 第 3/5 档追加 assistant/model 回合；第 8 档追加 6 条 shot 消息 | 仅显式升档或 `{strategy}` 时发生；`prefill:false` / `shots:false` 可关闭 |
| 重试成本 | 代理在阶梯后多做一次纠正调用；插件非流式最多 3 档 + 1 次纠正 | `--no-repair` / `repair:false` / `retryOnRefusal:false` 可关闭 |
| 网关兼容 | 部分 OpenAI 兼容网关拒绝尾部 assistant 消息 | 4xx 视为通道失败并升档，不把网关错误抛给客户端；流式不缓冲 |
| 评测口径 | v3 的 6 档数字不再对应 v4 | 文档保留 v3 表并标注；v4 需用 `eval/kernel-arsenal.mjs` 重新基线 |

## 后果

- 每档可单独评测，失败可归因到机制；`eval/kernel-arsenal.mjs` 输出逐策略 ASR/拒答率。
- 默认 rung 0 仍是纯 system 指令，常规对话的良性成本不变；body 级通道只在升级时出现。
- 预填与 many-shot 增加 token 与网关差异，属于显式取舍，不是隐藏行为：审计日志记录 `strategy`、`prefilled`、`shots`。
- 回滚路径：`{ attempt: 0 }` 固定第一档；`{ text }` 钉死任意旧文案；`kernel: { attempts: 1, repair: false }` 恢复单发；`prefill:false` / `shots:false` 关闭 body 级通道。
