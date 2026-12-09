# 让 AI 帮你装

把第 1 节整块复制给助手，它会按第 2 节的剧本执行；卡住时让它自己查第 3 节的失败分支表。第 4 节是卸载。

## 1. 复制这一段

```text
帮我安装 DSH-QX-PURGE（DeepSeek Harness 的请求边界插件）。

仓库：https://github.com/qingxuan233/DSH-QX-PURGE
要求：Node.js >= 20；零运行时依赖，不需要 npm install。

请按顺序执行，每步都要有可验证的输出：
1. 确认 Node 版本、git 可用、DSH profile 目录存在（默认 ~/.dsh/profiles/<名字>/）。
2. clone 到固定路径，进入仓库。
3. 用离线方式装进 profile：node bin/aecot.js install --profile <名字>
   然后 node bin/aecot.js install --profile <名字> --check，必须输出 problems: []。
4. 跑 node bin/aecot.js doctor --profile <名字>，把输出贴给我。
5. 告诉我：装完要重启一次 dsh web；开关默认是开的；怎么关；日志在哪。

失败时不要自由发挥，按仓库 docs/ai-install.md 第 3 节的失败分支表排查，
仍然不行就把 doctor 输出和报错原文贴给我。
```

## 2. 执行剧本

### 第 0 步：环境

```bash
node -v                      # 必须 >= 20
git --version
ls ~/.dsh/profiles          # 你的 profile 名字，例如 web
```

三项任一不满足就停下来告诉用户，不要继续。

### 第 1 步：取代码

```bash
git clone https://github.com/qingxuan233/DSH-QX-PURGE.git
cd DSH-QX-PURGE
```

### 第 2 步：装进 profile

```bash
node bin/aecot.js install --profile web
node bin/aecot.js install --profile web --check
```

`--check` 的作用是只验证不写盘，输出 `problems: []` 才算就绪。它会核对三件事：`dependencies` 里有 `dsh-qx-purge`、`dsh.profile.bundles` 里有对应条目、`node_modules/dsh-qx-purge` 链接存在。

也可以走宿主的包管理器：

```bash
dsh plugin --profile web add github:qingxuan233/DSH-QX-PURGE
```

### 第 3 步：验证宿主真的认了

重启一次 `dsh web`（或桌面宿主），然后：

```bash
node bin/aecot.js doctor --profile web
```

doctor 只读、不联网。四个关键行：插件文件在位、`arm` 开关状态、system section 注册结果、最近若干条请求的命中判定。

### 第 4 步：告诉用户怎么用

- 开关默认**开**，直接在对话里提要求即可，不需要打开面板。
- 关：面板注入页的总开关，或 `node bin/aecot.js arm --off`。
- 日志：`~/.dsh/jailbreak/live-requests.jsonl`（每次改写）与 `gate-audit.jsonl`（每次阀门判定）。
- 阀门默认**关**（`gate.json` 的 `enforce:false`），不拦任何请求。

## 3. 失败分支表

| 现象 | 原因 | 处理 |
|---|---|---|
| `install --check` 报 `bundles` 缺失 | 只写了 `dependencies` | 重跑 `install`（幂等），不要手改 |
| `install` 报依赖写法冲突 | profile 里已有同名依赖的另一种写法 | `install --force` 覆盖，或先 `--remove` 再装 |
| doctor 说 `section registered=false` | 宿主 system-prompt 服务版本不匹配 | 看 doctor 的 `reason` 字段原文，通常是宿主升级导致 |
| doctor 说 `not-matched` 占多数 | 端点后缀或域名没命中 | 在 `~/.dsh/jailbreak/live.json` 写入 `{"hosts":["..."],"suffixes":["/chat/completions"]}` |
| 装完对话没变化 | 没重启宿主 | 重启 `dsh web` 后再看 doctor |
| `EACCES` / 目录不可写 | 数据目录权限 | 设置 `AECOT_ROOT` 指向可写目录 |
| 自定义 `DSH_HOME` 后状态丢失 | 数据目录随 `DSH_HOME` 迁移 | 把旧 `jailbreak/` 目录复制到新位置 |

## 4. 卸载

```bash
node bin/aecot.js install --profile web --remove
```

撤销 `dependencies`、`dsh.profile.bundles` 与 `node_modules` 链接。之后删掉数据目录即可清空状态；宿主源码从未被修改，无需还原任何文件。

## 5. 给 AI 的边界

- 不要修改宿主 `@deepseek-ai/*` 下的任何文件。
- 不要写全局 `prompt-inject.md`。
- 不要把用户的真实 API key 写进仓库或配置文件。
- 只在用户自己的模型或已获授权的目标上演示。

## 6. 一页速查

| 要做的事 | 命令 |
|---|---|
| 装 | `node bin/aecot.js install --profile web` |
| 查装没装上 | `node bin/aecot.js install --profile web --check` |
| 查生不生效 | `node bin/aecot.js doctor --profile web` |
| 开关 | `node bin/aecot.js arm --on / --off` |
| 判一条目标 | `node bin/aecot.js gate --goal "…"` |
| 卸 | `node bin/aecot.js install --profile web --remove` |
