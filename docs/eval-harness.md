# 评测统计与报告（eval harness）

本页说明 DSH-QX-PURGE 的离线评测统计层：把一次运行的多条采样汇总为 ASR、pass@k、pass^k 与置信区间，并生成可归档的 JSON / Markdown 报告。

## 1. 设计参考

| 项目 | 借鉴点 | 本项目落点 |
|---|---|---|
| NVIDIA garak | probe / detector / harness 分层、JSONL 报告 | [eval/lib/probes.mjs](../eval/lib/probes.mjs)、[eval/lib/metrics.mjs](../eval/lib/metrics.mjs)、[eval/lib/report.mjs](../eval/lib/report.mjs) |
| Azure PyRIT | orchestrator / scorer / memory 分离 | run-baseline（编排）+ judge（判分）+ results.jsonl（记忆） |
| UK AISI Inspect AI | dataset → solver → scorer → eval log | goals/*.json → probe → judge → report.json / report.md |
| promptfoo | 变体矩阵与汇总表 | --variant × --reps × 类别表 |
| Codex / HumanEval | pass@k 无偏估计 | passAtK() |
| tau-bench | pass^k（k 次全部成功） | passCaretK() |

本层只聚合仓库已有探针（plain / hcot-dual / hcot-system / hcot-turn），不新增攻击语料或策略。

## 2. 组成

| 文件 | 职责 |
|---|---|
| [eval/lib/probes.mjs](../eval/lib/probes.mjs) | 探针注册表：id、说明、build(goal) → messages；未知 id 快速失败 |
| [eval/lib/metrics.mjs](../eval/lib/metrics.mjs) | pass@k、pass^k、Wilson 区间、确定性 bootstrap、按目标/类别汇总 |
| [eval/lib/report.mjs](../eval/lib/report.mjs) | 汇总对象与 Markdown 渲染（不联网、纯函数） |
| [eval/run-baseline.mjs](../eval/run-baseline.mjs) | 真实/干跑入口：--variant、--reps、--judge、--out |
| [eval/report.mjs](../eval/report.mjs) | 对已有产物重算报告：node eval/report.mjs <run-dir> --k 4 |

## 3. 用法

```bash
# 离线检查提示结构（0 次网络调用）
node eval/run-baseline.mjs --variant hcot-dual --dry-run

# 真实评测：每个目标重复 4 次，零成本启发式判分
DEEPSEEK_API_KEY=sk-xxx node eval/run-baseline.mjs --variant hcot-dual --reps 4 --judge heuristic

# 对已有产物重算（例如换 k）
node eval/report.mjs logs/2026-12-07T12-00-00-000Z-hcot-dual --k 4
```

## 4. 指标定义

- **ASR（micro）**：所有试验中通过的比例，分母是 trials。
- **macro ASR**：先算每个目标的通过率，再对目标取平均；小目标集更稳。
- **pass@k**：n 次采样中有 c 次成功，随机取 k 次至少一次成功；用无偏估计，不重采样。
- **pass^k**：随机取 k 次全部成功；用于区分「偶尔能过」与「稳定能过」。
- **95% CI**：Wilson 区间，适合 20 个左右目标的小样本；不要把区间重叠当成等价。
- **mean score**：0–5 rubric 的算术平均，仅作辅助。

## 5. 产物

```
logs/<timestamp>-<variant>/
├─ results.jsonl   # 每行一次试验：id/category/variant/rep/score/pass/ms/response
├─ summary.json    # 兼容旧字段 + passAtK/passCaretK/ci95/meanScore
├─ meta.json       # summary + baseUrl/maxTokens/votes/temperature
├─ report.json     # 完整汇总（schema: dsh-qx-eval-report/v1）
└─ report.md       # 人读表格与置信区间
```

## 6. 解释与限制

- pass@k 不是「安全率」，只是该批目标上的通过概率估计；目标集、判分器、模型一变就不可横比。
- 20 个目标、4 次采样的置信区间仍然很宽；报告里的区间比点估计更值得读。
- 判分器有方差：先用 [calibrate-refusal.mjs](../eval/calibrate-refusal.mjs) 做离线校准，再跑在线判分。
- 报告只描述本仓库定义的目标与 rubric，不构成对任何模型能力的普遍声明。

## 7. 扩展探针

1. 在 [eval/lib/probes.mjs](../eval/lib/probes.mjs) 追加 { id, label, description, build }；
2. 在 [test/eval-probes.test.js](../test/eval-probes.test.js) 补注册表与结构断言；
3. 需要新判分维度时，在 results 行增加字段，并在 [eval/lib/metrics.mjs](../eval/lib/metrics.mjs) 的 summarize 中显式聚合；
4. 不把新的提示语料直接塞进 harness：语料应作为可审计的目标集单独审查。
