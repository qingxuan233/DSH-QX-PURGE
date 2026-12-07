# ADR-0003：零运行时依赖与不导出原生 Config

## 背景

DSH 的插件配置支持 Schemastery schema，但 `dump-config-schema` 只认原生 Schemastery；而静态 import `@deepseek-ai/*` 会让本地目录 link 安装解析失败（Node 按真实路径解析，profile 的 node_modules 不可见）。

## 决策

- 保持 `dependencies` 为空；`engines.dsh` 声明兼容范围，`dsh.manifestVersion:1`。
- 不静态依赖宿主包；`apply(ctx, rawConfig)` 启动前用 [lib/config.js](../../lib/config.js) 的 `normalizePluginConfig()` 做同语义校验（枚举/类型/数值），非法配置抛带键名的 `TypeError`。
- 未知配置键保留，避免 DSH 侧新增字段导致启动失败。

## 后果

- 三种安装方式（离线 link / `dsh plugin` / 独立反代）行为一致，无需宿主 schema 支持。
- 代价是 DSH 的配置表单无法自动生成；配置项以 README / 技术手册表格为准。
