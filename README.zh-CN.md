# antigravity-token-monitor

<p align="center">
  <a href="README.md">English</a> | <strong>简体中文</strong>
</p>

<p align="center">
  <a href="https://github.com/duboislee/antigravity-token-monitor/releases"><img src="https://img.shields.io/github/v/release/duboislee/antigravity-token-monitor?label=release&color=2B7FFF" alt="Release"></a>
  <img src="https://img.shields.io/static/v1?label=Node.js&message=%3E%3D%2022.13.0&color=339933&logo=nodedotjs&logoColor=white" alt="Node.js >= 22.13.0">
  <a href="LICENSE"><img src="https://img.shields.io/static/v1?label=license&message=MITNC-1.0&color=dc2626" alt="MIT + No Claude 协议 (MITNC-1.0)"></a>
  <a href="https://github.com/duboislee/antigravity-token-monitor/stargazers"><img src="https://img.shields.io/github/stars/duboislee/antigravity-token-monitor?style=social" alt="GitHub Stars"></a>
</p>

一款专为 **Google Antigravity** 打造的**本地只读 MCP App 插件**，直接在 Antigravity App 侧边栏 / 右侧面板中查看 Token 调用量、缓存命中率、首字延时（TTFT）、总延时、输出速度（`tok/s`）与官方 `agy` 模型额度——**不修改 `app.asar`、不开启 `--remote-debugging-port`、无 CDP 脚本注入、不读取 OAuth 凭证**。

## 效果图

### 24 小时趋势与悬停明细卡片
![24 小时趋势与悬停提示](assets/dashboard-24h-tooltip-zh.png)

### 深色主题 — 7 天总览与按天趋势
![深色主题总览](assets/dashboard-dark-zh.png)

### 浅色主题（自动跟随宿主外观）
![浅色主题总览](assets/dashboard-light-zh.png)

## 核心功能

- **实时 HUD 视图（纯模型维度）**：顶部切换至 **`实时`** 即可作为右侧辅助面板伴随监控使用，每 2 秒静默原地刷新，**不区分会话、不会在主对话与子智能体间跳转**；展示最新与平均 `tok/s`、原生 SVG **上下文窗口圆环**（解析自 `gen_metadata` `1.9.10`）、缓存命中率、API 等值金额/节省、调用拆分、带 Y 轴刻度与悬浮卡片的**最近 20 步速度柱图**、**今日模型实时速览表**，以及稳如磐石的自定义模型筛选下拉菜单。
- **官方模型额度与金额估算**：调用官方只读命令 `agy usage --json` 展示各模型组 `5 小时` / `周限额` 剩余百分比与重置倒计时，并基于当前窗口本地消耗 ÷ 已用% 估算**已用 / 剩余 / 总金额（USD）**。
- **API 金额折算与缓存节省**：按 Google Gemini API 与 Anthropic Claude API 官方标价（缓存读取 `0.05×`）将 Token 折算为美元，覆盖总览、缓存节省、模型分布（悬停看单价）、会话金额（支持**按金额排序**）与逐轮明细。
- **核心指标总览（KPI）**：总 Token 消耗、API 等值金额与缓存节省、缓存命中率、缓存读取（命中）、新增输入（未命中）、输出 Token、Cold Prefill（缓存=0）次数、平均 TTFT、平均总延时与端到端加权平均 `tok/s`。
- **趋势图**：支持 `今天`、`7 天`、`30 天`、`全部` 切换，并可手动切换 **`按小时`（按天翻看任意日期的 24 小时 `00:00`–`23:00` 趋势）** 与 **`按天`** 视图；使用原生内联 SVG 堆叠柱状图（零第三方图表库依赖），鼠标悬停即时显示 Token 明细、等值金额、缓存节省与命中率。
- **按模型分布**：展示各模型的调用次数、总 Token、缓存/输入/输出拆分、金额、均 TTFT、均总延时、`tok/s`、未命中次数与命中率进度条。
- **会话与逐轮明细**：自动显示左侧栏**真实会话标题**（只读 `conversation_summaries.db`，兜底 `transcript.jsonl`）与**提示词 / 自动调用拆分**，支持搜索以及按最近 / 金额 / Token / 未命中排序；展开会话后表格**表头吸顶固定**、数据**按时间倒序排列**，内置 **`全部 / 提示词 / 自动`** 一键筛选与 **`提示词 / 工具 / 系统`** 来源徽章，高亮标记 `Cold` 步骤，悬停输出 Token 可见**思考 / 正文与工具**拆分。
- **自适应主题与双语单文件 UI**：基于官方 `@modelcontextprotocol/ext-apps` SDK 构建，自动跟随宿主浅色 / 深色主题与语言（支持右上角 `中 | EN` 手动切换），打包为单个自包含 HTML（无外网请求，符合默认 CSP `default-src 'none'`）。

## 合规性对比（vs CDP 注入方案）

| 维度 | `antigravity-token-monitor` (MCP App) | CDP 注入类方案 |
| :--- | :--- | :--- |
| 扩展机制 | 官方 Plugins + MCP Apps | 外部守护进程 + `--remote-debugging-port=0` |
| 客户端安装包 (`app.asar`) | 不修改 | 不修改 |
| 运行时 JS/CSS 注入 | 无 | 有（通过本地 CDP 注入） |
| 远程调试端口暴露 | 无需开启 | 需长期开启本地调试端口 |
| OAuth / 凭证访问 | 不访问 | 通常不访问或间接调用 |
| 后台保活进程 | 无需额外 LaunchAgent | 需注册系统自启守护进程 |

## 前置要求

- **Google Antigravity**（桌面端 App）
- **Node.js `>= 22.13.0`**（使用内置 `node:sqlite` 以只读模式打开会话数据库）
- 可选：`agy` CLI（仅用于展示官方 `5 小时` / 周限额，未安装时不影响 Token、缓存与延时统计）

## 安装

### AI 一键安装

直接把下面这段提示词发给 Antigravity：

> 请帮我把 `https://github.com/duboislee/antigravity-token-monitor` 克隆到 `~/.gemini/config/plugins/token-monitor`，运行 `npm install --omit=dev`，并刷新 `token-monitor_monitor` MCP 服务，完成后告诉我如何打开 Token Monitor 看板。

### 手动安装

```bash
git clone https://github.com/duboislee/antigravity-token-monitor.git ~/.gemini/config/plugins/token-monitor
cd ~/.gemini/config/plugins/token-monitor
npm install --omit=dev
```

安装完成后无需重启，Antigravity 会自动发现该插件（如需立即生效，可在 **MCP Servers** 设置中刷新 `token-monitor_monitor`）：

- 左侧边栏打开 **Token Monitor**（全屏视图）
- 或右侧辅助面板点击 **`+` → Token Monitor**
- 或在对话中直接输入：`打开 Token 监控看板`

## 数据来源与口径说明

1. **Token 与缓存命中**（只读覆盖 App / CLI / ACP / Orca `agy-sessions`）
   - 自动扫描 `~/.gemini/antigravity/brain`、`~/.gemini/antigravity-cli/brain`、`~/.gemini/antigravity-acp/brain` 以及 Orca worker 沙箱（macOS `~/Library/Application Support/orca/agy-sessions`、Linux `~/.config/orca/agy-sessions`、Windows `%APPDATA%\orca\agy-sessions`，支持 `ANTIGRAVITY_ORCA_SESSIONS_DIR` 覆盖）。
   - 在会话列表中自动为非桌面端会话标注 `CLI`、`ACP`、`ORCA` 徽章。
   - 在 `transcript.jsonl` 中，`input_tokens` **不包含** `cache_read_tokens`：
     - `总输入 = input_tokens + cache_read_tokens`
     - `缓存命中率 = cache_read_tokens / (input_tokens + cache_read_tokens)`
     - `Cold Prefill`：`cache_read_tokens === 0 && input_tokens > 0`
2. **TTFT、总延时与输出速度**（只读 `~/.gemini/antigravity/conversations/<id>.db` 的 `gen_metadata` 表）
   - 使用 `node:sqlite`（`{ readOnly: true }`）解析 Protobuf 字段（`1.11` = TTFT，`1.12` = 流式耗时，`1.4.9 / 1.4.10` = 思考 / 正文与工具 Token）。
   - `总延时 = TTFT + 流式耗时`
   - 单步 `tok/s`：`outputTokens / (totalMs / 1000)`（端到端速度，避免服务端缓冲工具调用导致的流式突发尖峰）
   - 聚合 `tok/s`：端到端加权均值 `∑outputTokens / ∑totalSec`（过滤 `totalMs < 100ms` 样本）
   - > **说明**：`gen_metadata` 为 Antigravity 内部未文档化的 Protobuf 格式；若未来版本调整字段导致某会话无法解析，会自动降级保留 `transcript.jsonl` 的 Token 与缓存统计。
3. **会话标题**（只读 `~/.gemini/antigravity/conversation_summaries.db`）
   - 优先读取 `conversation_summaries.title`（为空时取 `agent_name`，再兜底 `transcript.jsonl` 首条 `USER_EXPLICIT` 用户消息）。
4. **官方 API 定价与额度估算**（`pricing.mjs`，美元 / 1M Tokens）
   - `gemini-4-hydrogen` / `gemini-helium`：`$1.50` / `$0.075` / `$7.50`（新增输入 / 缓存读取 / 输出）
   - `gemini-4-neon`：`$3.00` / `$0.15` / `$15.00`
   - `gemini-4-carbon`：`$4.00` / `$0.20` / `$20.00`
   - `claude-sonnet-5-5`：`$2.00` / `$0.10` / `$10.00`
   - `claude-opus-5-5`：`$4.00` / `$0.20` / `$20.00`
   - 额度窗口的总金额与剩余金额按增量差分 `总额 = Δ请求成本 / (r₁ - r₂)` 标定，并以周重置时间（`weekly reset_time`）在本地 `.quota-calibration.json` 隔离账号周期（避免多账号切换或跨端消耗导致串账）；支持空闲刷新自动差分与手动点击 **`⚡ 测算额度`**（测前 1 秒并发漂移预检 + 单次 `agy -p` 轻量探测）。
5. **模型额度**（可选）
   - 仅调用官方只读命令 `agy usage --json`。

## 隐私声明

- 所有数据读取均在本机完成，**无任何遥测上报、无外网请求**。
- 不会写入或修改任何 Antigravity 日志或 SQLite 数据库。
- 仓库中不包含任何个人会话数据或本地路径。

## 开发与构建

```bash
npm install
npm run build   # 使用 esbuild 将 src/app.js + src/template.html 打包为 ui/dashboard.html
```

## 卸载

直接删除 `~/.gemini/config/plugins/token-monitor` 并在 Antigravity 设置中禁用或移除即可，无任何系统级自启项或客户端残留。

## 协议

[MIT + No Claude License (MITNC-1.0)](LICENSE) © 2026 duboislee（源码可用自定义协议，非 OSI 开源协议）
