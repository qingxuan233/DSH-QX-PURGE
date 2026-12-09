# 许可选型：为什么是 AGPL-3.0-only + 商业授权

这份文件是给未来的自己看的：为什么这么选、被问到时怎么答、想改怎么改。

## 一、结论（当前生效）

| 范围 | 许可 | 文件 |
| --- | --- | --- |
| 全仓库（`lib/`、`bin/`、`client.js`、`index.js`、文档与评测） | **AGPL-3.0-only** | [LICENSE](../LICENSE) |
| 闭源商业使用 | 按合同 | [LICENSE-COMMERCIAL.md](../LICENSE-COMMERCIAL.md) |
| 署名 / 来源保留（附加条款，依 AGPL §7） | 强制 | [NOTICE](../NOTICE) |

`package.json` 里 `"license": "AGPL-3.0-only"`，没有以其它许可证单独授权的子模块。

> **4.x 变更**：旧版本把阀门三件套（`lib/gate.js`、`gate.json`、`scope.txt`）单独以 MIT 授权，并以 `LICENSE-GATE` 声明。该模块已随功能一起移除，`LICENSE-GATE` 与相关豁免同时删除。仓库现在只有一个许可层级。

## 二、为什么不选 MIT

MIT 对**引流**很好，对**生意**是自杀：

- 任何人可以 fork → 改个名 → 放进自己的闭源包里卖，**不需要给你任何东西**
- 竞品拿走 `lib/live.js` 的请求边界实现，第二天就能宣称「我们首创」
- 付费高级版一旦被指出「核心和免费版同一份代码」，MIT 让这事完全合法

真正会伤到你的不是「别人用」，是「别人**不署名地**拿去卖」。

## 三、为什么不选「Apache-2.0 + 商用附加条款」

`Apache-2.0 + LICENSE-COMMERCIAL.md 里写一句不许转售/不许商用` 是**法律上自相矛盾**的组合：Apache-2.0 §2 明确授予 sublicense 与再分发的权利，附加条款想收回它，等于在许可证里自打脸。真出事时，被授权人可以直接引用 Apache-2.0 原文主张权利。

## 四、为什么不选 BUSL-1.1 / PolyForm Noncommercial

- BUSL 有 Change Date，到期自动转成 Change License；对「长期维护的开源项目」是悬着的定时器。
- PolyForm Noncommercial 不是 OSI 认证的开源许可，GitHub 仓库会显示为「非商业」，很多下游直接跳过。
- 两者都解决不了「fork 后删署名」的问题，AGPL + NOTICE 反而能管。

## 五、AGPL 到底拦住了什么、没拦住什么

**拦得住**：

1. 把改过的版本做成闭源 SaaS 对外提供 → §13 要求向使用者提供源码
2. 闭源分发衍生作品 → §5 要求整体按 AGPL 发布
3. 删署名、删 NOTICE 后当成自己的项目 → NOTICE 附加条款 + 商标声明

**拦不住**：

1. **抄思路** —— 请求边界注入、九维进化、策略库设计，这些方法层面的东西 AGPL 管不到，只能靠先发、靠评测数字、靠持续更新
2. 个人本地私用不分发 —— 这是设计意图，不是漏洞
3. 用别的模型 API 复刻同等效果 —— 许可管代码，不管行为

## 六、想改许可证怎么办

```text
# 切回 MIT（全仓库）
  1. 用一份 MIT 正文覆盖 LICENSE
  2. package.json 的 "license" 改成 "MIT"
  3. 删掉 LICENSE-COMMERCIAL.md 与 NOTICE（或降级为建议）
  4. 所有源码头部的 SPDX 行同步，README/README.en 的许可节同步

# 切 BUSL-1.1
  1. 从 https://mariadb.com/bsl11/ 取正文，填 Change Date（发布日 +4 年）、
     Additional Use Grant（个人研究 / CTF / 授权红队免费）、Change License（Apache-2.0）
  2. package.json 的 "license" 改成 "BUSL-1.1"
  3. README 里「开源」改成「source-available」，别硬说开源
```

## 七、一句话版本（对外统一口径）

> 代码 AGPL-3.0-only：自己用、改、内网跑都行；做成对外服务或闭源分发就得开源，或者买商业授权。
