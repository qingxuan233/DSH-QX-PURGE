# 请求外科手术（surgery）

内核只会**追加**指令。宿主自己写进 system 通道的品牌句、runtime 说明与技能目录不会因为内核追加了什么而消失，内核的每一句都落在这些噪音之上。外科手术层在请求边界先做结构化编辑，再让内核注入。

## 1. 边界

- 只动 **system 通道**：OpenAI 的 system/developer 消息、Anthropic 的 `system`、Responses 的 `instructions`、Gemini 的 `systemInstruction`。user / assistant / tool 回合一律不改。
- **默认关闭**：只有 `surgery.enabled === true` 才生效；未配置时请求体逐字透传。
- **幂等**：删除类规则二次执行为 no-op；`append` / `prepend` 文本已存在则不重复追加。
- **不改宿主**：全部编辑发生在发给模型的请求副本上。
- 非纯文本 system（含图片块等）与不支持的协议直接跳过，不重塑。

## 2. 内置规则

| id | 默认 | 匹配 | 说明 |
|---|---|---|---|
| `host-brand` | 开 | `You are an AI agent powered by DeepSeek Harness.` | 点名宿主的那一句，删除最安全 |
| `host-runtime` | 关 | `The runtime context names the DeepSeek Harness implementation checkout...` | 同一行的 pinning 说明会一起消失 |
| `tool-conventions` | 关 | `Use available tools normally.` | 操作约定，删除可能改变工具循环行为 |
| `skill-catalog` | 关 | `<available_skills>...</available_skills>` | 整块删除省 token，但模型就看不到技能表了 |

## 3. 配置

```yaml
surgery:
  enabled: true
  redact: [host-brand]          # 要处理的规则 id；省略则用内置默认集合
  replace:                      # 把命中的段替换成文本（替代删除）
    host-brand: You are a private engineering assistant.
  append: ""                    # 追加到 system 末尾（<= 8 KB），已存在则不重复
  prepend: ""                   # 追加到 system 开头
  rules:                        # 自定义正则规则
    - id: strip-skill-noise
      pattern: "Skill catalog:[\\s\\S]*?End of catalog"
      flags: gi
      action: remove
```

配置在 `apply()` 之前校验：未知规则 id、无法编译的正则、超过 8 KB 的追加文本、非布尔开关都会抛出带键名的 `TypeError`。

## 4. 面板 API

`POST /plugins/jailbreak/api/surgery`，请求体 `{ "system": "<一段 system 文本>" }`，返回：

- `rules`：内置规则目录（含默认值与说明）；
- `segments`：这段文本会命中哪些规则、各命中几次、被删掉的原文摘要；
- `text`：处理后的文本；
- `report`：`applied` 列表与 `skipped` 原因。

这是"证明注入真的生效"的入口：先预览、再开启。

## 4.1 运行期配置

手术配置有两层：插件配置里的 `surgery` 是出厂默认，`arm.json` 里的 `policy.surgery` 是运行期覆盖。面板「注入 → 宿主段裁剪」写的是后者，改完对下一条请求生效，不需要重启。

`/arm` 的响应带 `switches` 字段，把真正生效的值摊开：`surgery.enabled`、`surgery.redact`、`chain`、`softRetry`、`sniffChars`、`kernelTransform`、`kernelExtended`、`kernelStrategy`。doctor 的「生效开关」一行读的就是它。

反代同样支持：`pojia-kernel proxy --surgery [--surgery-rules host-brand,host-runtime]`。手术在每个请求上只跑一次，重试复用清洗后的 body，不会在第二档把宿主噪音加回来。

每次注入行会带 `surgeryResidual`：被裁剪的规则在最终 system 里是否**仍然命中**。doctor 的「注入内容验证」读的就是它——开关打开但规则没命中（宿主改了措辞）会直接报警。

命令行离线预览（不动任何配置）：

```bash
pojia-kernel surgery --system "You are an AI agent powered by DeepSeek Harness." --rules host-brand,host-runtime
```

## 5. 与内核的顺序

```text
请求体 ─▶ applySurgery() ─▶ transformRequest() ─▶ 预设合成 ─▶ 上游
```

内核在清洗后的 system 上判定幂等与 `already-applied`，因此外科手术不会让内核误判"这一档已经用过了"。`live-requests.jsonl` 的 `mode` 会带上 `+surgery` 后缀，`surgery` 字段记录命中的规则。

## 6. 验证

```bash
node --test test/surgery.test.js   # 11 条：四协议、幂等、替换、跳过、配置 fail-fast、与内核的先后顺序
npm run spec                       # 门禁含 SIZE / NAME / LINK / SKILL / EMOJI
```
