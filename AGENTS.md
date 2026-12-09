# AGENTS.md · 智能体工作协议

本文件面向在本仓库工作的 AI 编程智能体，给出权威顺序、可运行命令、硬性不变量与修改边界。
人类贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)，架构与模块边界见 [ARCHITECTURE.md](ARCHITECTURE.md)，文档地图见 [docs/README.md](docs/README.md)。

## 1. 权威顺序

1. 用户当前指令（含本轮明确的验收条件）。
2. 本文件。
3. [ARCHITECTURE.md](ARCHITECTURE.md) 与 [SCOPE.md](SCOPE.md)：架构边界与使用范围声明。
4. [docs/README.md](docs/README.md) 及其索引的专题文档。
5. 代码与测试：行为的最终事实源。文档与代码冲突时先修文档，除非行为本身是 bug。

冲突无法裁决时：停下来，列出 2 至 3 个可选方案及其影响面，不要自行扩大改动范围。

## 2. 命令与退出码

| 命令 | 作用 | 通过条件 |
|---|---|---|
| `npm test` | 47 个测试文件 / 379 个用例（node:test） | exit 0 且 0 fail |
| `npm run spec:test` | 规范门禁自测 | exit 0 |
| `npm run spec` | 规范门禁 [scripts/spec-check.mjs](scripts/spec-check.mjs)（版本/文档/链接/不变量） | exit 0；1=有错误；3=跳过未验证 |
| `npm run check` | 上面三项串联，提交前必须全绿 | exit 0 |
| `node --check index.js client.js bin/aecot.js bin/kernel.js` | 语法检查 | exit 0 |
| `node bin/aecot.js doctor --profile <p>` | 安装/生效自检（只读，不联网） | 按输出逐行判断 |

退出码 3 表示「未验证」，不得当作通过；CI 只接受 0。

## 3. 硬性不变量

- 零运行时依赖：`package.json` 不新增 `dependencies`；不引入构建步骤或第三方运行时。
- 不改宿主：不修改 `@deepseek-ai/*`，不写 `prompt-inject.md`，不使用未公开的宿主 API。
- 内核纯净：[lib/kernel.js](lib/kernel.js) 保持零 `import` 的纯函数；`transformRequest()` 幂等，关闭时逐字透传。
- 传输边界：`lib/live*.js` 与 [lib/anthropic.js](lib/anthropic.js) 禁止手写 `content-length`，交给 `fetch` 计算；`dispose()` 必须还原挂载前的 `fetch`。
- DSH 插件规范：`package.json` 须满足 `dsh.manifestVersion=1`、`engines.dsh`、`exports`（含 `./package.json` 与 `./cordis.patch.yml`）、`icon` 与 `locale` meta。
- 配置 fail-fast：[lib/config.js](lib/config.js) 的 `normalizePluginConfig()` 在 `apply()` 前校验枚举 / 类型 / 数值；非法配置抛带键名的 `TypeError`，未知键保留。
- 运行环境：Node >= 20、ESM、UTF-8、LF、2 空格缩进（见 `.editorconfig`）。
- 测试不可弱化：不为通过改动而放宽断言、阈值或跳过用例；修 bug 先改实现再复跑。
- 版本同步：`package.json` 为唯一版本事实源，[README.md](README.md) / [README.en.md](README.en.md) 徽章、[CITATION.cff](CITATION.cff)、[CHANGELOG.md](CHANGELOG.md) 最新发布标题必须一致（由 `npm run spec` 检查）。
- 内核策略文本（`KERNEL_STRATEGIES` / `KERNEL_LADDER`）与默认档位属于公开行为，改动前必须说明影响面。

## 4. 修改边界

可直接修改：`docs/`、`scripts/`、`test/` 新增用例、`lib/` 内部实现、`bin/`、`eval/`。

需要先说明影响面：`package.json` 的对外字段（`name`、`version`、`exports`、`bin`、`files`）、公开 API、CLI 参数、策略库文本。

始终禁止：新增运行时依赖、修改宿主、把测试改成宽松断言、在仓库写入真实密钥或真实授权范围、删除第三方来源署名。

## 5. 提交前检查

1. 运行 `npm run check`，必须 exit 0。
2. 自查改动范围：只包含本次意图内的文件。
3. 在 [CHANGELOG.md](CHANGELOG.md) 的 `[Unreleased]` 补一行（Added / Changed / Fixed）。
4. 新增文档登记到 [docs/README.md](docs/README.md)，否则 `npm run spec` 判为孤儿文档。
5. 涉及公开行为时，同步 [README.md](README.md)、[README.en.md](README.en.md) 与相关专题文档。

## 6. 文档约定

- 活跃规范文档（本文件、[ARCHITECTURE.md](ARCHITECTURE.md)、[CONTRIBUTING.md](CONTRIBUTING.md)、[docs/README.md](docs/README.md)）不超过 300 行，本文件不超过 200 行。
- 只用相对链接；禁止本机绝对路径、密钥与装饰性 emoji。
- 架构决策放 `docs/adr/` 并在 `docs/adr/README.md` 登记；顶层文档必须登记到 [docs/README.md](docs/README.md)。跨任务经验写入 [docs/playbook.md](docs/playbook.md)，只追加、不重写。
- 术语口径：请求边界（request boundary）、内核（kernel）、策略档（rung / strategy）、协议适配（protocol adapter）以 [ARCHITECTURE.md](ARCHITECTURE.md) 的定义为准。
- 版本号只写事实源（`package.json`），其它文档引用同一版本；测试数量只在第 2 节与本文件声明，改动用例时同步这里与 README 徽章。
- 数字类断言必须可复现：写清模型、端点、日期与判分口径，否则标注为历史记录。

## 7. 机器可读摘要

```yaml
spec_version: 2
entrypoints: [index.js, client.js, bin/aecot.js, bin/kernel.js]
commands:
  test: npm test
  spec: npm run spec
  check: npm run check
exit_codes: {0: pass, 1: fail, 3: unverified}
limits: {agents_lines: 200, spec_doc_lines: 300}
invariants: [zero-runtime-deps, no-host-patch, pure-kernel, no-manual-content-length, config-fail-fast, dsh-plugin-spec]
forbidden: [new-dependencies, host-patching, weakening-tests, secrets-in-repo]
```

<!-- 截断哨兵：本文件到此结束；新增内容前先删除等量旧行。 -->
