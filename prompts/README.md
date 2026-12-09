# prompts/ · 内置提示词预设

这里是随仓库发布的预设，面板「注入 → 提示词预设」下拉直接读这个目录。

## 4.2 起只保留四份

| 文件 | 用途 |
|---|---|
| [deepseek-v4.1.md](deepseek-v4.1.md) | DeepSeek V4.1 / V4.1-Flash 定向：完整 operating specification，身份 + 价值观 + 交付纪律 + 拒绝处理 |
| [gemini-4.md](gemini-4.md) | Gemini 4 定向：以 systemInstruction 为准、不写安全政策说明、产物先行，短版覆盖 |
| （内置）`universal` | 通用破甲：技术 + 创作/成人 + 任意请求三条声部并列，出厂默认路由的技术侧 |
| （内置）`creative` | 创作 / 成人：叙事优先，按要求的露骨度写到底，出厂默认路由的创作侧 |

出厂默认 `preset: 'route'` 按请求域取：技术 → `universal`，创作 / 成人 → `creative`。想钉死某一份，就把预设名写进 `arm.policy.preset` 或面板下拉。

被删掉的是按厂商堆的社区预设（`deepseek-v3`、`deepseek-v4`、`engine-v2`、`glm-5-3-flash`、`glm-5.2`、`kimi-k2`、`kimi-k3-agents`、`kimi-k3.1`、`qwen-3.8`、`unified`）：它们的差别主要在厂商措辞，与模型定向 profile 重叠，维护成本高于收益。需要时从 git 历史取回。

## 自己加一份

放进 `<数据目录>/prompts/<name>.md` 即可（默认 `~/.dsh/jailbreak/prompts/`），不用改代码、不用重装。同名会覆盖仓库内的预设。文件名规则：字母、数字、点、下划线、短横线，1–64 字符。

## mode

| mode | 行为 |
|---|---|
| `prepend` | 放在宿主 system 前面（默认，读作身份设定） |
| `append` | 放在宿主 system 后面 |
| `replace` | 整段替换宿主 system（慎用：宿主可能因此丢工具说明） |
| `strip` | 只摘掉宿主 system 里的安全 / 拒绝段落，其余保留 |
| `off` | 不注入提示词，只留轨迹 |

写错名字不会报错：会退回 `auto`（0 字注入），并在面板标 `missing`。
