# 贡献指南

感谢参与 DSH-QX-PURGE。本文件给出开发、验证、提交与发版的最小闭环；
智能体协议见 [AGENTS.md](AGENTS.md)，架构见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 1. 环境

- Node.js >= 20（与 `package.json` 的 `engines.node` 一致）。
- 零运行时依赖：无需 `npm install` 即可运行测试与 CLI。
- 平台：Windows / macOS / Linux 均可；CI 跑 Linux 上的 Node 20 / 22 / 24。

## 2. 开发循环

```bash
git clone https://github.com/qingxuan233/DSH-QX-PURGE.git
cd DSH-QX-PURGE
npm run check     # 全量用例 + 门禁自测 + 规范门禁
npm test          # 只跑单元测试（42 个文件 / 342 个用例）
node bin/aecot.js doctor   # 可选：本机安装/生效自检（只读）
```

只改单个模块时：

```bash
node --test test/kernel.test.js
node scripts/spec-check.mjs
```

## 3. 代码约定

- ESM、单引号、分号、2 空格缩进、LF 换行；行宽不强制，但避免超长单行。
- [lib/kernel.js](lib/kernel.js) 必须保持零 import 的纯函数；需要 I/O 的逻辑放到边界模块（[lib/live.js](lib/live.js)、[lib/routes.js](lib/routes.js)、`bin/`）。
- 新增协议适配放在 [lib/protocol.js](lib/protocol.js) 或对应分支，并在 [lib/endpoint.js](lib/endpoint.js) 的后缀表登记。
- 不新增运行时依赖；确需开发工具时放进 `devDependencies` 并在 PR 说明。
- 注释只写「为什么」，不写「是什么」；已知坑与历史根因值得保留。

## 4. 提交信息

使用 Conventional Commits 前缀（仓库历史即此约定）：

| 前缀 | 用途 |
|---|---|
| `feat:` | 新能力、新文档页、新 CLI 子命令 |
| `fix:` | bug 修复 |
| `docs:` | 只改文档 |
| `test:` | 只改测试 |
| `chore:` | 构建、发布、杂项 |
| `refactor:` | 不改变行为的重构 |
| `perf:` | 性能 |

示例：`fix(gate): 按内容比对重载 gate.json，修复 Windows 同粒度时间戳漏检`

## 5. PR 检查清单

- [ ] `npm run check` 通过（exit 0）。
- [ ] 变更包含测试，或说明为何不可测。
- [ ] 公开行为变化已写入 [CHANGELOG.md](CHANGELOG.md) 的 `[Unreleased]`。
- [ ] 新增文档已登记到 [docs/README.md](docs/README.md)。
- [ ] 未新增运行时依赖、未修改宿主、未放宽测试断言。
- [ ] 涉及版本号时同步 `package.json`、README 徽章、[CITATION.cff](CITATION.cff)、CHANGELOG。
- [ ] 用例数量变化时同步 [AGENTS.md](AGENTS.md) 第 2 节与 README 的 tests 徽章。

## 6. 发版流程

1. 确认 `main` 上 `npm run check` 全绿。
2. 把 `[Unreleased]` 改为 `## [x.y.z] - YYYY-MM-DD`（Keep a Changelog 格式）。
3. 同步版本事实源：`package.json`、[README.md](README.md) / [README.en.md](README.en.md) 徽章、[CITATION.cff](CITATION.cff)。
4. 提交并打 tag：`git tag vX.Y.Z && git push origin main --tags`。
5. `publish` 工作流在 tag 推送（或 `workflow_dispatch`）时运行 `npm run check`、校验 tag 与版本号一致，再发布到 npm 并创建 GitHub Release。

## 7. 边界与安全

- 只接受本地 / 授权范围内的用法；仓库边界见 [SCOPE.md](SCOPE.md)，阀门实现见 [lib/gate.js](lib/gate.js)。
- 不要提交真实 API key、cookie、真实公网 targets 或授权文件内容。
- 仓库包含安全研究向的提示词与评测样本；贡献内容不得超出 [SCOPE.md](SCOPE.md) 的声明范围。

## 8. 文档与语言

- 中文为主文档，[README.en.md](README.en.md) 与中文同步维护。
- 新增长文档前先看 [docs/README.md](docs/README.md) 的文档地图，避免重复与孤儿文件。
- 文档中的命令输出与版本号以实际运行结果为准；历史数字保留原口径并标注日期与模型。
