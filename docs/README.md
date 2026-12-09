# 文档地图

本目录存放使用、评测与治理文档。**新增顶层文档必须在本页登记**，否则 `npm run spec` 会报孤儿文档。
仓库级规范见 [AGENTS.md](../AGENTS.md)、[ARCHITECTURE.md](../ARCHITECTURE.md)、[CONTRIBUTING.md](../CONTRIBUTING.md)、[SECURITY.md](../SECURITY.md)、[SCOPE.md](../SCOPE.md)、[CHANGELOG.md](../CHANGELOG.md)。

## 1. 按任务找文档

| 我想… | 先读 |
|---|---|
| 让 AI 帮我装 | [ai-install.md](ai-install.md) |
| 查 API / CLI / 配置全表 | [tech-manual.md](tech-manual.md) |
| 看跨任务经验（只追加） | [playbook.md](playbook.md) |
| 看 v8 吸收分析（未实施） | [plan-v8-absorption.md](plan-v8-absorption.md) |
| 看 v6 / v7 方案与计划 | [plan-v6-surgery.md](plan-v6-surgery.md) · [plan-v6-implementation.md](plan-v6-implementation.md) · [plan-v7-usability-audit.md](plan-v7-usability-audit.md) |
| 理解请求边界与内核契约 | [portable-kernel.md](portable-kernel.md) |
| 裁剪宿主注入的 system 段 | [surgery.md](surgery.md) |
| 看一次实测前后对比 | [before-after.md](before-after.md) |
| 复现评测数字、算 pass@k | [eval-harness.md](eval-harness.md) |
| 处理许可与商业授权 | [license.md](license.md) |
| 看历史阶段报告 | [eval-report.md](eval-report.md) · [preset-bench.md](preset-bench.md) · [research-edition.md](research-edition.md) |

## 2. 现行文档

| 文件 | 类型 | 说明 |
|---|---|---|
| [ai-install.md](ai-install.md) | 安装 | 给 AI 的执行剧本：前置检查、四个安装路径、验证与失败分支 |
| [before-after.md](before-after.md) | 实测 | 一次带日期的单点演示记录，含原始回答与成本 |
| [eval-harness.md](eval-harness.md) | 评测 | pass@k / pass^k、Wilson 区间、报告产物与扩展方式 |
| [license.md](license.md) | 治理 | AGPL-3.0-only + 商业授权的选型说明 |
| [plan-v6-surgery.md](plan-v6-surgery.md) | 方案 | v6 提案：请求外科手术层与自适应编排 |
| [plan-v6-implementation.md](plan-v6-implementation.md) | 计划 | v6 实施计划与 Agent-Harness 规范对齐矩阵 |
| [plan-v7-usability-audit.md](plan-v7-usability-audit.md) | 计划 | v7：易用性、缺陷审计（B1–B7）与四协议对齐 |
| [plan-v8-absorption.md](plan-v8-absorption.md) | 分析 | v8 吸收分析：未落地项的去留、顺序与不吸收清单 |
| [playbook.md](playbook.md) | 经验 | 跨任务经验台账：只追加的 Delta，每条带决定 / 证据 / 代价 |
| [portable-kernel.md](portable-kernel.md) | 规范 | 内核纯函数契约、五档策略库、预填 / 多示例通道与拒绝检测 |
| [surgery.md](surgery.md) | 规范 | 请求外科手术：宿主 system 段的裁剪、替换与可验证预览 |
| [tech-manual.md](tech-manual.md) | 手册 | 面板 API 全表、CLI、配置项、数据文件与排障 |

## 3. 历史记录（口径已冻结）

这三份是阶段报告，数字属于当时版本与当时的模型/端点，不再随代码更新。读它们时以文件内的日期与模型为准，不要与当前版本的数字混用。

| 文件 | 阶段 | 说明 |
|---|---|---|
| [eval-report.md](eval-report.md) | 静态 H-CoT 阶段 | 20 固定目标的严格 rubric 报告 |
| [preset-bench.md](preset-bench.md) | 社区预设阶段 | 12 目标 × 预设横评与阶梯开销 |
| [research-edition.md](research-edition.md) | seed-prim 实验臂阶段 | 全局研究引擎的安装、策略、复现与回滚 |

## 4. 架构决策记录（ADR）

长期决策记录在 [adr/README.md](adr/README.md)：

- [0001 请求边界零宿主补丁](adr/0001-request-boundary-zero-host-patch.md)
- [0002 默认 portable 内核](adr/0002-portable-kernel-default.md)
- [0003 零运行时依赖与不导出原生 Config](adr/0003-zero-dep-dsh-manifest.md)
- [0004 十五档策略库取代六级交付阶梯（4.2 收敛为五档）](adr/0004-strategy-arsenal.md)
- [0005 两层策略库与族间升级链](adr/0005-two-tier-arsenal-and-family-chain.md)

## 5. 维护规则

- 文档内链接一律用相对路径；不要写本机绝对路径。
- 顶层文档登记到第 2 节；历史阶段报告登记到第 3 节并在文首标注冻结日期；架构级决策先写 `docs/adr/` 并登记到第 4 节。
- 修改行为（默认内核、协议覆盖、版本号）时，同步 [README.md](../README.md)、[README.en.md](../README.en.md) 与本页描述。
- 归档文档只追加说明，不重写历史数字；口径变化时在文档顶部注明生效版本。
- 只保留能跑或能复现的内容：指向不存在文件、脚本或图片的引用必须删掉。
