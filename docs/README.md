# 文档地图

本目录存放使用、评测与发布文档。新增文档必须在本页登记，否则 npm run spec 会报孤儿文档。
仓库级规范、架构、校准脚本（[calibrate-refusal.mjs](../eval/calibrate-refusal.mjs)）与历史归档见 [AGENTS.md](../AGENTS.md)、[ARCHITECTURE.md](../ARCHITECTURE.md)、[CONTRIBUTING.md](../CONTRIBUTING.md)、[CHANGELOG.md](../CHANGELOG.md)、[changelog/2026-v1.md](../changelog/2026-v1.md)。

## 1. 按任务找文档

| 我想… | 先读 |
|---|---|
| 让 AI 帮我装 | [ai-install.md](ai-install.md) |
| 看装前/装后实测 | [before-after.md](before-after.md) |
| 理解请求边界与内核 | [portable-kernel.md](portable-kernel.md) |
| 找完整技术手册 | [tech-manual.md](tech-manual.md) |
| 复现评测数字 | [eval-report.md](eval-report.md) |
| 看历史 seed-prim 实验臂 | [research-edition.md](research-edition.md) |
| 看预设横评 | [preset-bench.md](preset-bench.md) |
| 查 v1.0.0 发布说明 | [release-notes-v1.0.0.md](release-notes-v1.0.0.md) |
| 处理许可与商业授权 | [license.md](license.md) |
| 发布/引流物料 | [launch-kit.md](launch-kit.md) · [share-kit.md](share-kit.md) · [seo.md](seo.md) |

## 2. 文档清单

| 文件 | 类型 | 说明 |
|---|---|---|
| [ai-install.md](ai-install.md) | 安装 | 给 AI 的执行剧本：前置检查、三条安装路径、验证与失败分支 |
| [before-after.md](before-after.md) | 实测 | 同一问题在插件前后的原始回答记录 |
| [eval-report.md](eval-report.md) | 评测 | 固定目标集、rubric 与复现方式 |
| [launch-kit.md](launch-kit.md) | 运营 | 发布与引流文案模板 |
| [license.md](license.md) | 治理 | AGPL-3.0-only + MIT 阀门 + 商业授权的选型说明 |
| [portable-kernel.md](portable-kernel.md) | 规范 | portable 内核的纯函数契约、阶梯与拒绝检测 |
| [preset-bench.md](preset-bench.md) | 评测 | 12 目标 × 社区预设的历史横评 |
| [release-notes-v1.0.0.md](release-notes-v1.0.0.md) | 归档 | v1.0.0 发布说明（历史记录） |
| [research-edition.md](research-edition.md) | 评测 | 全局研究引擎与历史实验臂的安装、策略与回滚 |
| [seo.md](seo.md) | 运营 | 仓库描述、topics 与索引清单 |
| [share-kit.md](share-kit.md) | 运营 | 转发文案与卡片 |
| [tech-manual.md](tech-manual.md) | 手册 | DSH-QX-PURGE 安装、面板 API、排障与论文到代码的对应关系 |

## 3. 站点与静态资产

docs/ 同时是 GitHub Pages 的发布根目录：

- [index.html](index.html) 落地页；docs/zh/ 下为中文专题页（[install.html](zh/install.html)、[prompt.html](zh/prompt.html)、[endpoints.html](zh/endpoints.html)、[transport.html](zh/transport.html)、[troubleshooting.html](zh/troubleshooting.html)、[reverse-engineering.html](zh/reverse-engineering.html)、[vs-purge.html](zh/vs-purge.html)）。
- banner.svg、before-after.png、og-card.png、panel.png、share-card.png、share-card.svg、before-after.svg 为页面与 README 图片资源。
- [robots.txt](robots.txt)、[sitemap.xml](sitemap.xml) 为搜索收录配置；00cdc93eff7649b57b5dfb03278dfc0f.txt 为 IndexNow 校验文件，不要删除。

## 4. 维护规则

- 文档内链接一律用相对路径；不要写本机绝对路径。
- 新增文档：先归类（安装 / 评测 / 治理 / 运营 / 归档），在「文档清单」登记后再提交。
- 修改行为（默认内核、协议覆盖、阀门默认值、版本号）时，同步 README、相关专题页与本页描述。
- 归档文档只追加说明，不重写历史数字；口径变化时在文档顶部注明生效版本。