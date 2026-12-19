# antigravity-token-monitor

A **100% local, read-only MCP App plugin** for **Google Antigravity** that displays token usage, prompt cache hit rate, TTFT (time to first token), total latency, streaming speed (`tok/s`), and official model quota limits directly inside the Antigravity App—**without modifying `app.asar`, enabling `--remote-debugging-port`, or injecting CDP scripts**.

一款专为 **Google Antigravity** 打造的**本地只读 MCP App 插件**，直接在 App 侧边栏 / 右侧面板中查看 Token 调用量、缓存命中率、首字延时（TTFT）、总延时、输出速度（`tok/s`）与官方 `agy` 额度。**不修改安装包、不开启远程调试端口、无 CDP 注入、不读取 OAuth 凭证。**

## Features / 核心功能

- **Official Model Quotas / 官方模型额度**：调用官方只读命令 `agy usage --json` 展示各模型组 `5 小时` / `周限额` 剩余百分比与重置倒计时。
- **KPI Overview / 核心指标总览**：总 Token 消耗、缓存命中率、缓存读取（命中）、新增输入（未命中）、输出 Token、Cold Prefill（缓存=0）次数、平均 TTFT、平均总延时与加权平均 `tok/s`。
- **Trend Chart / 趋势图**：支持 `今天`（按小时）、`7 天`、`30 天`、`全部` 切换，原生 SVG 堆叠柱状图（零第三方图表库依赖），悬停查看明细与命中率。
- **Model Breakdown / 按模型分布**：各模型调用数、总 Token、缓存/输入/输出拆分、均 TTFT、均总延时、`tok/s`、未命中次数与命中率条。
- **Conversation & Step Details / 会话与逐轮明细**：支持按标题/ID/模型搜索和排序，点击任意会话展开逐轮明细，高亮标记 `Cold`（`cache = 0`）步骤，悬停输出 Token 可见**思考 / 正文与工具**拆分。
- **Theme-aware Single-file UI / 自适应主题单文件 UI**：基于官方 `@modelcontextprotocol/ext-apps` 构建，自动跟随宿主浅色/深色主题，打包为单个自包含 HTML（无外网请求，符合默认 CSP `default-src 'none'`）。

## Why MCP App (vs CDP Injection) / 合规性对比

| 维度 | `antigravity-token-monitor` (MCP App) | CDP 注入类方案 |
| :--- | :--- | :--- |
| 扩展机制 | 官方 Plugins + MCP Apps | 外部守护进程 + `--remote-debugging-port=0` |
| 客户端安装包 (`app.asar`) | 不修改 | 不修改 |
| 运行时 JS/CSS 注入 | 无 | 有（通过本地 CDP 注入） |
| 远程调试端口安全面 | 无需开启 | 需长期开启本地调试端口 |
| OAuth / 凭证访问 | 不访问 | 通常不访问或间接调用 |
| 后台保活进程 | 无需额外 LaunchAgent | 需注册系统自启守护进程 |

## Prerequisites / 前置要求

- **Google Antigravity** (App)
- **Node.js `>= 22.13.0`**（使用内置 `node:sqlite` 只读打开会话数据库）
- Optional / 可选：`agy` CLI（仅用于展示官方 `5h` / 周限额，未安装时不影响 Token/缓存/延时统计）

## Installation / 安装

```bash
git clone https://github.com/duboislee/antigravity-token-monitor.git ~/.gemini/config/plugins/token-monitor
cd ~/.gemini/config/plugins/token-monitor
npm install --omit=dev
```

安装完成后无需重启，Antigravity 会自动发现该插件（如需立即刷新可在 **MCP Servers** 设置中刷新 `token-monitor_monitor`）：

- 左侧边栏打开 **Token Monitor**（全屏视图）
- 或右侧辅助面板点击 **`+` → Token Monitor**
- 或在对话中直接输入：`打开 Token 监控看板`

## Data Sources & Metrics / 数据来源与口径说明

1. **Token 与缓存命中**（只读 `~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl`）
   - 在 `transcript.jsonl` 中，`input_tokens` **不包含** `cache_read_tokens`：
     - `总输入 = input_tokens + cache_read_tokens`
     - `缓存命中率 = cache_read_tokens / (input_tokens + cache_read_tokens)`
     - `Cold Prefill`：`cache_read_tokens === 0 && input_tokens > 0`
2. **TTFT、总延时与输出速度**（只读 `~/.gemini/antigravity/conversations/<id>.db` 的 `gen_metadata` 表）
   - 使用 `node:sqlite` `{ readOnly: true }` 解析 Protobuf 字段（`1.11` = TTFT，`1.12` = 流式耗时，`1.4.9 / 1.4.10` = 思考 / 正文与工具 Token）。
   - `总延时 = TTFT + 流式耗时`
   - 单步 `tok/s`：`outputTokens / (streamMs / 1000)`（过滤 `streamMs < 100ms` 的极短尾避免尖峰）
   - 聚合 `tok/s`：流式阶段加权均值 `∑outputTokens / ∑streamSec`（过滤 `< 200ms` 样本）
   - > **Note**：`gen_metadata` 为 Antigravity 内部未文档化的 Protobuf 格式；若未来版本调整字段导致某会话无法解析，会自动降级保留 `transcript.jsonl` 的 Token 与缓存统计。
3. **模型额度**（可选）
   - 仅调用官方只读命令 `agy usage --json`。

## Privacy / 隐私声明

- 所有读取均在本机完成，**无任何遥测上报、无外网请求**。
- 不会写入或修改任何 Antigravity 会话日志或数据库文件。
- 仓库中不包含任何个人会话数据或本地路径。

## Development / 开发与构建

```bash
npm install
npm run build   # 使用 esbuild 将 src/app.js + src/template.html 打包为 ui/dashboard.html
```

## Uninstall / 卸载

直接删除 `~/.gemini/config/plugins/token-monitor` 并在 Antigravity 设置中禁用或移除即可，无任何系统级自启项或客户端残留。

## License

[MIT License](LICENSE) © 2026 duboislee
