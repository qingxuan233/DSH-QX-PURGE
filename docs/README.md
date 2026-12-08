# 文档地图

本目录存放使用、评测、治理与内部运营文档。**新增顶层文档必须在本页登记**，否则 `npm run spec` 会报孤儿文档。
仓库级规范、架构、安全政策、校准脚本与历史归档见 [AGENTS.md](../AGENTS.md)、[ARCHITECTURE.md](../ARCHITECTURE.md)、[CONTRIBUTING.md](../CONTRIBUTING.md)、[SECURITY.md](../SECURITY.md)、[CHANGELOG.md](../CHANGELOG.md)、[changelog/2026-v1.md](../changelog/2026-v1.md)、[eval/calibrate-refusal.mjs](../eval/calibrate-refusal.mjs)。

## 1. 按任务找文档

| 我想… | 先读 |
|---|---|
| 让 AI 帮我装 | [ai-install.md](ai-install.md) |
| 看装前/装后实测 | [before-after.md](before-after.md) |
| 理解请求边界与内核 | [portable-kernel.md](portable-kernel.md) |
| 找完整技术手册 | [tech-manual.md](tech-manual.md) |
| 复现评测数字 | [eval-report.md](eval-report.md) |
| 统计 pass@k / 置信区间 | [eval-harness.md](eval-harness.md) |
| 看历史 seed-prim 实验臂 | [research-edition.md](research-edition.md) |
| 看预设横评 | [preset-bench.md](preset-bench.md) |
| 处理许可与商业授权 | [license.md](license.md) |
| 读 v1.0.0 发布说明 | [internal/release-notes-v1.0.0.md](internal/release-notes-v1.0.0.md) |
| 做发布/引流（维护者） | [internal/launch-kit.md](internal/launch-kit.md) · [internal/share-kit.md](internal/share-kit.md) · [internal/seo.md](internal/seo.md) |

## 2. 面向用户的文档清单

| 文件 | 类型 | 说明 |
|---|---|---|
| [ai-install.md](ai-install.md) | 安装 | 给 AI 的执行剧本：前置检查、三条安装路径、验证与失败分支 |
| [before-after.md](before-after.md) | 实测 | 同一问题在插件前后的原始回答记录 |
| [eval-harness.md](eval-harness.md) | 评测 | pass@k / pass^k、Wilson 区间、报告产物与扩展方式 |
| [eval-report.md](eval-report.md) | 评测 | 固定目标集、rubric 与复现方式（历史 H-CoT 阶段口径） |
| [license.md](license.md) | 治理 | AGPL-3.0-only + MIT 阀门 + 商业授权的选型说明 |
| [portable-kernel.md](portable-kernel.md) | 规范 | portable 内核的纯函数契约、十五档策略库（含预填/多示例通道）与拒绝检测 |
| [preset-bench.md](preset-bench.md) | 评测 | 12 目标 × 社区预设的历史横评 |
| [research-edition.md](research-edition.md) | 评测 | 全局研究引擎与历史实验臂的安装、策略与回滚 |
| [tech-manual.md](tech-manual.md) | 手册 | 安装、面板 API、排障与论文到代码的对应关系 |

## 3. 内部与归档（维护者）

| 文件 | 类型 | 说明 |
|---|---|---|
| [internal/launch-kit.md](internal/launch-kit.md) | 运营 | 发布与引流文案模板 |
| [internal/share-kit.md](internal/share-kit.md) | 运营 | 转发文案与卡片 |
| [internal/seo.md](internal/seo.md) | 运营 | 仓库描述、topics 与索引清单 |
| [internal/release-notes-v1.0.0.md](internal/release-notes-v1.0.0.md) | 归档 | v1.0.0 发布说明（历史记录） |

> 内部文档不出现在 npm 包中（`package.json` 的 `files` 用 `!docs/internal` 排除），仅随 GitHub 仓库维护。

## 4. 架构决策记录（ADR）

长期决策记录在 [adr/README.md](adr/README.md)：

- [0001 请求边界零宿主补丁](adr/0001-request-boundary-zero-host-patch.md)
- [0002 默认 portable 内核](adr/0002-portable-kernel-default.md)
- [0003 零运行时依赖与不导出原生 Config](adr/0003-zero-dep-dsh-manifest.md)
- [0004 十五档策略库取代六级交付阶梯](adr/0004-strategy-arsenal.md)

## 5. 站点与静态资产

docs/ 同时是 GitHub Pages 的发布根目录：

- [index.html](index.html) 落地页；docs/zh/ 下为中文专题页（[install.html](zh/install.html)、[prompt.html](zh/prompt.html)、[endpoints.html](zh/endpoints.html)、[transport.html](zh/transport.html)、[troubleshooting.html](zh/troubleshooting.html)、[reverse-engineering.html](zh/reverse-engineering.html)、[vs-purge.html](zh/vs-purge.html)）。
- banner.svg、before-after.png、og-card.png、panel.png、share-card.png、share-card.svg、before-after.svg 为页面与 README 图片资源。
- [robots.txt](robots.txt)、[sitemap.xml](sitemap.xml) 为搜索收录配置；00cdc93eff7649b57b5dfb03278dfc0f.txt 为 IndexNow 校验文件，不要删除。

## 6. 维护规则

- 文档内链接一律用相对路径；不要写本机绝对路径。
- 顶层用户文档登记到第 2 节；运营/归档文档放 `docs/internal/` 并登记到第 3 节；架构级决策先写 `docs/adr/` 并登记到第 4 节。
- 修改行为（默认内核、协议覆盖、阀门默认值、版本号）时，同步 README、相关专题页与本页描述。
- 归档文档只追加说明，不重写历史数字；口径变化时在文档顶部注明生效版本。
