# 安全政策（Security Policy）

本仓库是 DeepSeek Harness 的请求边界插件与独立反代：默认只在本地改写请求、不收集遥测、不修改宿主源码。

## 支持范围

| 版本 | 状态 |
|---|---|
| 4.x | 接收安全修复 |
| 3.x | 仅接收高危缺陷 |
| 2.x 及更早 | 不再维护，仅作历史参考 |

## 报告漏洞

**请勿公开提交 issue。** 使用 GitHub 的私密漏洞报告：

<https://github.com/qingxuan233/DSH-QX-PURGE/security/advisories/new>

报告中请包含：受影响版本、最小复现步骤、影响面（数据泄露 / 宿主破坏 / 权限提升 / 拒绝服务）与建议修复。我们会在 7 天内确认、30 天内给出修复或缓解计划；修复发布后在 advisory 中致谢（可匿名）。

## 安全边界

- 本插件只应在你拥有或已获书面授权的模型与靶场上使用，范围见 [SCOPE.md](SCOPE.md)。
- 阀门（[gate.json](gate.json) / [scope.txt](scope.txt)）默认 `enforce:false`，属于 beta 行为；开启后按 fail-closed 判定并写 `gate-audit.jsonl`。
- 插件不会上传对话、凭证或审计日志；产物落在 `~/.dsh/jailbreak/`（可用 `AECOT_ROOT` 覆盖）。
- 如发现阀门可被绕过至五类硬禁用途，请按上述私密渠道报告，不要发布可复现的利用细节。
