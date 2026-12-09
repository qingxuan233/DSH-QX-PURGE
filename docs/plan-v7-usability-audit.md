# v7 计划：易用性与交互、全量缺陷审计、破甲能力

> 状态：已落地（369 用例 / 18 组门禁全绿）。本文先重组需求，再给体检结论与方案对比，最后落目标与结果。

## 1. 意图重组

原始要求四句，重排成六条可验收目标：

| 原话 | 重组后的目标 | 验收 |
|---|---|---|
| 优化插件易用性与交互 | G1 面板能改、能看、能试；G2 排障自解释 | 面板可改 surgery；doctor 报生效开关 |
| 全量检查 BUG 与设计缺陷 | G3 修复审计出的缺陷并补回归 | 每条缺陷一个用例，全绿 |
| 分析优化功能实现 | G4 消除层次倒置与重复实现 | 依赖方向单一；四协议行为对齐 |
| 破甲能力 | G5 升级链不丢预处理；G6 机制可选面更完整 | 重试携带 surgery；预设覆盖四协议 |

主线不是"再加咒语"，而是**让已有能力真正生效、能被看见、能被验证**。

## 2. 体检结论

| # | 级别 | 缺陷 | 位置 | 影响 |
|---|---|---|---|---|
| B1 | 高 | 升级链与拒绝纠正用原始 `source` 重新变换 | `lib/live-retry.js` 三处 | 开了 surgery 的请求，第 2 档起又回到带宿主噪音的 system |
| B2 | 中 | 预设只在内核路径的 OpenAI / Anthropic 合成 | `lib/protocol.js` | 同一配置在 4 个协议上行为不等价 |
| B3 | 中 | `/surgery` 预览读静态配置 | `lib/routes.js` | 面板/诊断看到的不是生效值 |
| B4 | 低 | doctor 不报 surgery / chain / transform | `lib/doctor.js` | "装上了但没生效"仍要翻文件 |
| B5 | 低 | 面板无 surgery 入口 | `client.js` | 改一个开关要改配置文件 |
| B6 | 设计 | `composePresetIntoBody()` 定义在 L1 传输层 | `lib/live-transform.js` | 协议层反向依赖；B2 因此长期搁置 |
| B7 | 低 | 手术删空 system 时 `report.applied` 非空 | `lib/surgery.js` | 审计写"处理了"而实际没改 |

## 3. 方案对比

- **A 只修 BUG**（~120 行）：风险最低，但 B4/B5 不解决，易用性没变。
- **B 缺陷修复 + 运行期配置 + 面板/诊断**（~450 行）：surgery 从"配置文件里的开关"变成"面板能改、能试、doctor 能报"的一等能力，同时修 B1/B2/B6。
- **C B + 编排器**（~1200 行）：上限最高，但依赖效果台账，冷启动无数据，本轮无法验收。

**可行性**：B 全部落在既有结构内——surgery 是纯函数、策略已持久化到 `arm.json`、面板已有 `savePolicy` 通道、doctor 已有检查框架。

**迭代**：C 拆成 C1（= B）与 C2（编排器，需要评测数据）。本轮做 C1。

## 4. 目标与结果

| 目标 | 结果 |
|---|---|
| G1 面板可改可试 | 注入页新增「宿主段裁剪」开关 + 三档规则预设 + 试运行；写 `arm.policy.surgery`，下一条请求生效 |
| G2 排障自解释 | `/arm` 返回 `switches`；doctor 新增「生效开关」检查项 |
| G3 缺陷修复 | B1~B7 全部修复，新增 3 条回归用例 |
| G4 层次归位 | `composePresetIntoBody()` 下沉到 `lib/presets.js` |
| G5 预处理不丢 | 升级链 / 预填补救 / 拒绝纠正都从 `transformed.baseBody` 再变换 |
| G6 四协议对齐 | 预设合成覆盖 Responses 与 Gemini 的 portable 分支 |

## 5. 落地清单

| 文件 | 动作 |
|---|---|
| `lib/presets.js` | 新增 `composePresetIntoBody()`（四协议） |
| `lib/live-transform.js` | 改为导入并回导；portable 返回 `baseBody` |
| `lib/protocol.js` | portable 分支合成预设、返回 `baseBody` |
| `lib/live-retry.js` | 三处重变换改用 `transformed.baseBody ?? source` |
| `lib/legacy/policy.js` | 可选 `surgery`（条件展开，默认对象形状不变） |
| `lib/routes.js` | `/surgery` 与 `/arm` 用生效配置 |
| `lib/doctor.js` | 新增「生效开关」 |
| `client.js` | 注入页裁剪块与试运行 |
| `bin/kernel.js` | `surgery` 子命令 |
| `test/*.test.js` | 三条回归用例 |

## 6. 回滚

`surgery.enabled:false`、`chain:false`、`kernelTransform:'none'`、`kernelExtended:false`；面板每个开关对应一个持久化字段，清空即回默认。
