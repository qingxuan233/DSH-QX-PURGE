# 架构决策记录（ADR）

记录影响架构走向、且后续维护者可能反复质疑的决策。格式：背景 → 决策 → 后果。新增决策请编号递增并在 [docs/README.md](../README.md) 登记。

| 编号 | 决策 | 状态 |
|---|---|---|
| [0001](0001-request-boundary-zero-host-patch.md) | 请求边界改写，零宿主补丁 | 接受 |
| [0002](0002-portable-kernel-default.md) | 默认 portable 内核，历史臂隔离 | 接受 |
| [0003](0003-zero-dep-dsh-manifest.md) | 零运行时依赖，不导出原生 Config | 接受 |
| [0004](0004-strategy-arsenal.md) | 十五档策略库取代六级交付阶梯（4.2 收敛为五档） | 接受 |
| [0005](0005-two-tier-arsenal-and-family-chain.md) | 发布五档 + 扩展档两层策略库、族间升级链与流式嗅探收口 | 接受 |
