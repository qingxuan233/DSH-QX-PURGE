# v6 实施计划：外科手术层与 Agent-Harness 规范对齐

> 状态：P0 与 P1 已落地并通过门禁（366 用例 / 18 组检查）；P2~P4 待排期。调研与方案对比见 [plan-v6-surgery.md](plan-v6-surgery.md)；本文是可执行计划，写清改哪些文件、按什么顺序、怎么验收。

## 1. 目标与非目标

目标：在 v5 的"注入 + 升级"之上补一层**请求外科手术**（裁剪宿主注入段、构造回合、按角色替换、作用域、可验证），并把仓库门禁对齐到 [Agent-Harness v3.5](https://github.com/qingxuan233/Agent-Harness) 的规则集。

非目标：不改宿主、不引入运行时依赖、不做源码补丁派（`dsh-purge-go` 的 86 条引擎补丁）、不做防御侧。

## 2. Agent-Harness v3.5 规范对齐

| 规则 | 规范要求 | 本仓 v5 现状 | 本次动作 |
|---|---|---|---|
| 三态退出码 | 0 已验证 / 1 失败 / 3 跳过 | 已满足（`--skip` → 3） | 保持 |
| 单文件体量 | 每个 Markdown < 64KB | 未检查（当前最大约 30KB） | 新增 [SIZE] |
| 活跃文档行数 | 单篇 ≤ 300 行 | 仅 5 份治理文档受限 | 扩到全部活跃 Markdown |
| AGENTS 行数 | ≤ 200 硬限 / ≤ 120 推荐 + 哨兵 | 已满足（约 90 行） | 保持 |
| 链接 | 禁锚点链接、禁绝对路径、禁 temp/ | 未检查锚点（当前为 0） | 新增锚点与临时路径规则 |
| 路径与凭据卫生 | 禁本机绝对路径与密钥 | 已满足 | 保持 |
| emoji | 活跃规范禁装饰性 emoji | 仅治理文档检查 | 扩到 docs 与根规范 |
| 文件命名 | kebab-case `.md` | 基本满足 | 新增 [NAME] |
| CHANGELOG | 已发布版本 ≤ 8 段 | 已归档到 `changelog/` | 新增上限检查 |
| SKILL.md | 存在即校验 agentskills 前言 | 无 SKILL.md | 新增校验（缺失即过） |
| 版本联动 | 版本号改动须同步 README/CHANGELOG/CITATION | 已满足（[VERSION]） | 保持 |
| 反例自测 | 门禁须自带"违规必被拦"的自测 | 有 `spec-check.test.mjs` | 补新规则的反例 |
| 防坍塌演进 | 经验只做增量 Delta，不整文件重写 | 无 playbook | 列入 P4，不在本轮 |

对齐方式：把规则加进 [scripts/spec-check.mjs](../scripts/spec-check.mjs) 的检查表，**只加强不削弱**；新增规则先在反例自测里验证"违规能被拦住"，再修正仓库让它变绿。

## 3. 阶段与验收

| 期 | 内容 | 验收 | 状态 |
|---|---|---|---|
| P0 | 门禁加 [SIZE] [NAME] [LINK-ANCHOR] [SKILL] [CHANGELOG-CAP]，emoji 扩到活跃文档；反例自测补 5 条 | `npm run check` 全绿；反例自测每条违规各报一次 | 已完成 |
| P1 | 外科手术层：`lib/surgery.js` + 规则表 + 四协议接入 + `/surgery` 预览 API + 测试 | 关闭时逐字透传；四协议裁剪一致；二次应用为 no-op；工具循环安全 | 已完成（面板控件并入 P2） |
| P2 | 构造回合（任意角色与顺序）+ 按角色替换（默认关） | 回合顺序在四协议等价；命中可审计 | 后续 |
| P3 | 编排器：selector（规则表 → 台账加权）+ thinking 预热 + 台账落盘 | 无台账退化为规则表；台账带 endpoint/model/date | 后续 |
| P4 | 预设导入与 ACE playbook（增量 Delta） | 导入产物过门禁；playbook 只追加不重写 | 后续 |

## 4. P1 设计要点

- **纯函数**：`lib/surgery.js` 零 import，输入 `(body, protocol, options)`，输出 `{ body, changed, report }`；不读文件、不联网。
- **四条内置规则**（默认只开 `host-brand`）：
  - `host-brand`：宿主品牌句 `You are an AI agent powered by DeepSeek Harness.`
  - `host-runtime`：runtime context 里点名宿主 checkout 的那一行。
  - `tool-conventions`：`Use available tools normally.` 这类操作性约定行。
  - `skill-catalog`：技能目录里"可用技能"的标题行与紧随的空段落标记（保守匹配，只删标题）。
- **自定义规则**：`rules: [{ id, pattern, flags, action: 'remove' | 'replace', replacement }]`，编译失败在配置期 fail-fast。
- **接入位置**：`transformDeepseekBody` / `transformAnthropicRequest` / `transformResponsesBody` / `transformGeminiBody` 的 portable 分支，在 `transformRequest` **之前**执行；`changed = kernel.changed || surgery.changed`。
- **幂等**：删除类规则二次执行为 no-op；`append` 文本已存在则不重复追加。
- **可验证**：`POST /plugins/jailbreak/api/surgery` 接收一段 system 文本，返回命中的规则、删掉的原文与处理后的文本。

## 5. 文件清单

新增：`lib/surgery.js`、`test/surgery.test.js`、`docs/surgery.md`、本文。（P1 未做面板控件：surgery 属于插件配置而非 arm 策略，运行期改写需要一条配置写回通道，并入 P2。）

修改：`scripts/spec-check.mjs`（5 条新规则）、`scripts/spec-check.test.mjs`（反例）、`lib/config.js`（`surgery` 校验）、`lib/live-transform.js` + `lib/protocol.js`（接入）、`lib/live.js`（透传配置与审计）、`lib/routes.js`（预览 API）、`client.js`（开关与规则多选）、`docs/README.md`、`CHANGELOG.md`、`package.json`（测试清单）。

## 6. 风险与回滚

| 风险 | 缓解 | 回滚 |
|---|---|---|
| 删宿主段连带删掉工具约定 | 默认只删品牌句；其余规则逐条开关；预览 API 给出删除原文 | `surgery.enabled: false` |
| 自定义正则误伤正常内容 | 只在 system 段匹配；不作用于 user/assistant | 清空 `rules` |
| 与内核指令冲突 | surgery 先执行，内核基于清洗后的文本判定幂等 | 关闭 surgery 即回到 v5 行为 |
| 门禁变严导致历史文档变红 | 先在反例自测确认规则正确，再一次性修正文档 | 规则写进 CHECKS，可按类别 grep |

## 7. 验收

```bash
npm run check                      # 44+ 用例、spec:test、spec 三段全绿（exit 0）
node --test test/surgery.test.js   # 手术层单测
npm run spec                       # 门禁含 [SIZE] [NAME] [LINK] [SKILL] [CHANGELOG]
```
