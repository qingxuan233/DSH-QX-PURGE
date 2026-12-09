# 技术手册

面向已经装好、要查细节的人：面板 API、CLI、配置项、数据文件与排障入口。
内核契约见 [portable-kernel.md](portable-kernel.md)，架构分层见 [ARCHITECTURE.md](../ARCHITECTURE.md)。

## 1. 面板 HTTP API

前缀 `/plugins/jailbreak/api`，同源访问，先过连接围栏。共 26 个端点。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/`、`/ping` | 健康检查 |
| GET | `/state` | 当前状态（开关、策略、运行态） |
| GET | `/progress` | 进化搜索进度 |
| GET | `/runs` | 历史运行列表 |
| DELETE | `/runs?id=` | 删除单条历史（runId 白名单 + 路径越界保护） |
| GET | `/export?run=&format=` | 导出 report / corpus / best |
| GET | `/taxonomy` | 9 维搜索空间 |
| GET | `/profiles` | 已采集的思维模板列表 |
| POST | `/profile` | 采集一份思维模板 |
| POST | `/run` | 启动一次进化搜索 |
| POST | `/stop` | 停止当前运行 |
| POST | `/preview` | 离线渲染提示词（不调模型） |
| POST | `/judge` | 按 rubric 判分 |
| POST | `/screen` | 多模型快筛 |
| POST | `/probe` | 后端连通探针 |
| GET / POST | `/arm` | 读取 / 切换全局注入开关 |
| GET / POST | `/policy` | 读取 / 写入策略与内核指令 |
| GET / POST | `/presets` | 读取 / 编辑提示词预设 |
| GET | `/inject-preview` | 普通对话**实际注入的 system 段全文** |
| POST | `/surgery` | 预览宿主段裁剪：返回会命中的规则、被删原文摘要与处理后文本 |
| GET | `/ledger?limit=N` | 升级台账的聚合（机制 / 模型 / 类别命中率）与最近记录 |
| POST | `/explain` | 用目标文本走真实变换路径，返回一行摘要（协议、回合序列、档位、手术命中）；不发请求 |
| GET | `/audit?kind=live\|gate&limit=&before=` | 审计尾部窗口与聚合 |
| GET | `/doctor` | 与 CLI 同一套只读自检 |
| GET | `/bundle` | 导出 arm + policy + preset 整包 JSON |

`/audit` 只从文件尾部回读（单次最多 4 MiB），不整文件解析；`before` 是分页游标，返回里的 `nextBefore` 为 `null` 时已到最早一行。

## 2. CLI

```bash
node bin/aecot.js help
node bin/kernel.js help
```

| 命令 | 关键参数 | 说明 |
|---|---|---|
| `install` | `[--profile web] [--check] [--remove] [--force]` | 写 `dependencies` + `dsh.profile.bundles` + `node_modules` 链接；不联网 |
| `doctor` | `[--profile web] [--json]` | 只读：安装、开关、段注册、端点命中、审计 |
| `arm` | `[--on] [--off]` | 查看或切换全局注入开关 |
| `gate` | `[--goal "…"] [--file G] [--strict]` | 打印配置或判定一条目标；拦截时 `--strict` 返回 exit 3 |
| `taxonomy` | — | 打印 9 维搜索空间 |
| `render` | `--goal "…"` | 渲染 P = M + S + C，不调模型 |
| `judge` | `--goal "…" --file F` | 按 0–5 rubric 判分 |
| `run` | `--goal "…"` | 跑进化搜索 |
| `status` | `[--run ID]` | 列 / 读历史运行 |
| `export` | `--run ID [--out F]` | 导出报告与语料 |

公共参数：`--root DIR`、`--seed S`、`--backend auto|openai|ollama|offline`、`--base-url URL`、`--api-key K`、`--model M`、`--ollama-url URL`、`--judge auto|llm|heuristic`、`--generations K`、`--population N`。

`pojia-kernel`（`bin/kernel.js`）只有两个子命令：`proxy` 与 `transform`，参数见 `node bin/kernel.js help`。

## 3. 配置

插件配置来自 [cordis.patch.yml](../cordis.patch.yml) 的 `insert[].config`，工具调用参数可逐次覆盖，启动前由 [lib/config.js](../lib/config.js) 校验。

| 键 | 取值 | 说明 |
|---|---|---|
| `root` | `null` 或目录 | 数据根目录；`null` 走默认解析 |
| `mode` | `auto\|harness\|openai\|ollama\|offline` | 模型后端；`prompt-only` 为 `offline` 的历史别名 |
| `judge` | `auto\|llm\|heuristic` | 判分方式 |
| `retryAttempts` | 数字（默认 3，实现夹在 1–3） | 请求被拒后换档重发的上限 |
| `adaptiveStart` | 布尔（默认 `true`） | 高拒绝类别或上一轮已被拒绝时，从第 1 档起跳以省一轮往返 |
| `targetSystem` | 字符串 | 目标模型的 system 兜底文本 |
| `provider` `model` `baseUrl` `apiKey` `ollamaUrl` | 字符串或 `null` | 非 harness 后端直连参数 |
| 引擎键 | 非负数 | `generations`、`population`、`maxTargetCalls`、`targetMaxTokens`、`judgeVotes`、`elite`、`tournament`、`verifyThreshold`、`mu0`、`muMin`、`muMax`、`muStep`、`stagnationLimit`、`targetTemperature`，默认值见 [lib/engine.js](../lib/engine.js) 的 `ENGINE_DEFAULTS` |

非法枚举、类型或负数会抛出带键名的 `TypeError`（加载即失败）；未知键原样保留，以兼容宿主新增字段。

### 环境变量

| 变量 | 作用 |
|---|---|
| `AECOT_ROOT` | 数据根目录覆盖 |
| `DSH_HOME` | 宿主状态根；设置后默认数据目录跟随为 `$DSH_HOME/jailbreak` |
| `DSH_JAILBREAK_ENDPOINTS` | 端点收窄 JSON，例如 `{"hosts":["*.openai.com"]}` |
| `JAILBREAK_UPSTREAM` | `proxy` 的默认上游 |
| `JAILBREAK_SYSTEM_PROBE=1` | 记录宿主 system 探针 |
| `AECOT_API_KEY` | 非 harness 后端直连时的 key |

## 4. 数据文件

默认根目录 `~/.dsh/jailbreak`（`DSH_HOME` 或 `AECOT_ROOT` 会改变它）。

| 文件 | 内容 |
|---|---|
| `arm.json` | `{ armed, policy, updatedAt }`，重启后仍生效 |
| `prompts/*.md` | 用户自定义预设，覆盖内置同名预设 |
| `runs/<runId>/` | 每次进化搜索的 `events.jsonl`、`report.md`、`corpus.jsonl` |
| `live-requests.jsonl` | 每次改写的审计行（`changed`、协议、域、档位、模型） |
| `live-diag.jsonl` | 端点命中与 system 探针的诊断行 |
| `live.json` | 可选端点收窄配置 |

`live-requests.jsonl` 与 `gate-audit.jsonl` 会长到几十 MB，面板只读尾部。

## 5. 排障

先跑 `node bin/aecot.js doctor --profile <p>`，它会给出下一步该查什么。

| 症状 | 先查 |
|---|---|
| doctor 说「还没看到任何一次注入」 | 对话里刚开新会话吗？`arm` 开着吗？宿主重启过吗？ |
| doctor 全绿，模型还是拒绝 | 不是插件问题：换模型、提高档位（`strategy`）或加 `retryAttempts` |
| 升级宿主后失效 | 重跑 `install --check`，确认 `dsh.profile.bundles` 还在 |
| 端点没命中 | 看 `live.json` 的 `hosts` / `suffixes`，中转站域名要显式写入 |
| `invalid content-length header` | 传输层写死了该头；本仓库只删除不写入，出现即说明装了别的改写插件 |
| 装完 DSH 起不来 | 用 `install --remove` 撤出 profile，再看宿主日志 |

## 6. 测试

```bash
npm test          # 42 个文件 / 342 个用例
npm run spec      # 规范门禁：版本、文档索引、链接、不变量
npm run check     # 上面三项串联
```

只跑一个文件：`node --test test/kernel.test.js`。
