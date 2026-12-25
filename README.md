# antigravity-token-monitor

<p align="center">
  <strong>English</strong> | <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/duboislee/antigravity-token-monitor/releases"><img src="https://img.shields.io/github/v/release/duboislee/antigravity-token-monitor?label=release&color=2B7FFF" alt="Release"></a>
  <img src="https://img.shields.io/static/v1?label=Node.js&message=%3E%3D%2022.13.0&color=339933&logo=nodedotjs&logoColor=white" alt="Node.js >= 22.13.0">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/duboislee/antigravity-token-monitor?color=10B981" alt="MIT License"></a>
  <a href="https://github.com/duboislee/antigravity-token-monitor/stargazers"><img src="https://img.shields.io/github/stars/duboislee/antigravity-token-monitor?style=social" alt="GitHub Stars"></a>
</p>

A **100% local, read-only MCP App plugin** for **Google Antigravity** that displays token usage, prompt cache hit rate, TTFT (time to first token), total latency, streaming speed (`tok/s`), and official model quota limits directly inside the Antigravity App — **without modifying `app.asar`, enabling `--remote-debugging-port`, or injecting CDP scripts**.

## Screenshots

### 24-Hour Trend with Interactive Hover Tooltip
![24-Hour Trend and Tooltip](assets/dashboard-24h-tooltip-en.png)

### Dark Theme — Overview (7D & Daily Trend)
![Dark Theme Overview](assets/dashboard-dark-en.png)

### Light Theme
![Light Theme Overview](assets/dashboard-light-en.png)

## Features

- **App & `agy` CLI Unified Tracking**: Aggregates local sessions from both Antigravity App (`~/.gemini/antigravity`) and `agy` CLI / ACP (`~/.gemini/antigravity-cli`, `antigravity-acp`), with a topbar **`All Sources | App | CLI`** filter and `CLI` / `ACP` conversation badges.
- **Official Model Quotas & Differential USD Calibration**: Reads `5h` / `weekly` remaining percentages and reset countdowns via `agy usage --json`, plus estimated **used / remaining / total USD** calibrated via `Total = ΔCost / (r₁ - r₂)` (isolated per account cycle by weekly `reset_time` to prevent multi-account/cross-device log mixing), supporting both passive idle snapshot deltas and an opt-in **`⚡ Probe Quota`** button (1s idle drift pre-check + 1 lightweight `agy -p` request).
- **API Cost & Cache Savings**: Converts token usage to USD using official Google Gemini API & Anthropic Claude API list rates (`0.05×` cache read), showing total cost, **saved via cache**, per-model cost (hover for unit rates), per-conversation cost (with `Sort by Cost`), and per-step cost.
- **KPI Overview**: Total tokens, API-equivalent cost & cache savings, prompt cache hit rate, cache read tokens, uncached input tokens, output tokens, cold prefills (`cache = 0`), average TTFT, average total latency, and weighted average end-to-end speed (`tok/s`).
- **Trend Chart**: Switch between `Today`, `7D`, `30D`, and `All`, and manually toggle **Hourly (24h per-day picker `00:00`–`23:00`)** vs. **Daily** view. Built with native inline SVG stacked bars (zero third-party charting libraries) and an instant custom hover tooltip showing exact token breakdown, API cost, cache savings, and hit rate.
- **Model Breakdown**: Per-model call count, total tokens, cache/input/output split, API cost, average TTFT, average total latency, `tok/s`, cold prefill count, and cache hit rate bar.
- **Conversation & Step Details**: Displays real sidebar conversation titles (from read-only `conversation_summaries.db`, falling back to `transcript.jsonl`), shows **Prompt vs. Auto call split**, and is searchable and sortable by recency, cost, total tokens, or cold prefills. Expand any conversation to inspect **reverse-chronological** step details with a **sticky table header**, **Prompt / Tool / System** source badges & quick filter, `Cold` (`cache = 0`) badges, and hover tooltips showing **thinking vs. response/tool** output token breakdown.
- **Theme-aware & Bilingual Single-file UI**: Built with the official `@modelcontextprotocol/ext-apps` SDK, automatically follows the host light/dark theme and locale (with a `中 | EN` toggle), and bundles into a single self-contained HTML file with no external network requests (compliant with the default CSP `default-src 'none'`).

## Why MCP App (vs. CDP Injection)

| Aspect | `antigravity-token-monitor` (MCP App) | CDP Injection Patches |
| :--- | :--- | :--- |
| Extension mechanism | Official Plugins + MCP Apps | External daemon + `--remote-debugging-port=0` |
| App bundle (`app.asar`) | Unmodified | Unmodified |
| Runtime JS/CSS injection | None | Yes (injected via local CDP) |
| Remote debugging port exposure | Not required | Must remain open locally |
| OAuth / credential access | None | Typically indirect or unused |
| Background daemon | No extra LaunchAgent needed | Requires persistent autostart service |

## Prerequisites

- **Google Antigravity** (App)
- **Node.js `>= 22.13.0`** (uses built-in `node:sqlite` in read-only mode)
- Optional: `agy` CLI (only used to show official `5h` / weekly quotas; token, cache, and latency metrics work without it)

## Installation

### One-Click Install via Antigravity

Paste this prompt into Antigravity:

> Install `https://github.com/duboislee/antigravity-token-monitor` into `~/.gemini/config/plugins/token-monitor`, run `npm install --omit=dev`, and refresh the `token-monitor_monitor` MCP server so I can open Token Monitor from the sidebar.

### Manual Install

```bash
git clone https://github.com/duboislee/antigravity-token-monitor.git ~/.gemini/config/plugins/token-monitor
cd ~/.gemini/config/plugins/token-monitor
npm install --omit=dev
```

Antigravity automatically discovers the plugin without a restart (or refresh `token-monitor_monitor` in **MCP Servers** settings to pick it up immediately):

- Open **Token Monitor** from the left sidebar (full-page view)
- Or click **`+` → Token Monitor** in the right auxiliary pane
- Or ask in chat: `Open the Token Monitor dashboard`

## Data Sources & Metrics

1. **Tokens & Prompt Cache** (read-only `~/.gemini/{antigravity,antigravity-cli,antigravity-acp}/brain/<id>/.system_generated/logs/transcript.jsonl`)
   - In `transcript.jsonl`, `input_tokens` **excludes** `cache_read_tokens`:
     - `Total Prompt = input_tokens + cache_read_tokens`
     - `Cache Hit Rate = cache_read_tokens / (input_tokens + cache_read_tokens)`
     - `Cold Prefill`: `cache_read_tokens === 0 && input_tokens > 0`
2. **TTFT, Total Latency & Streaming Speed** (read-only `~/.gemini/{antigravity,antigravity-cli,antigravity-acp}/conversations/<id>.db`, `gen_metadata` table)
   - Parsed via `node:sqlite` (`{ readOnly: true }`) from Protobuf fields (`1.11` = TTFT, `1.12` = streaming duration, `1.4.9 / 1.4.10` = thinking / response & tool tokens).
   - `Total Latency = TTFT + streaming duration`
   - Per-step `tok/s`: `outputTokens / (totalMs / 1000)` (end-to-end, filters `totalMs < 100ms` to avoid burst artifacts from buffered tool calls)
   - Aggregate `tok/s`: weighted end-to-end mean `sum(outputTokens) / sum(totalSec)` (filters `totalMs < 100ms`)
   - > **Note**: `gen_metadata` uses an internal, undocumented Protobuf schema. If a future Antigravity update changes field numbers, the plugin gracefully falls back to `transcript.jsonl` token and cache metrics.
3. **Conversation Titles** (read-only `~/.gemini/{antigravity,antigravity-cli,antigravity-acp}/conversation_summaries.db`)
   - Reads the official `title` column (falling back to `agent_name`, then the first `USER_EXPLICIT` message in `transcript.jsonl`).
4. **API Pricing & Quota Estimates** (`pricing.mjs`, USD per 1M tokens)
   - `gemini-4-hydrogen` / `gemini-helium`: `$1.50` / `$0.075` / `$7.50` (input / cache read / output)
   - `gemini-4-neon`: `$3.00` / `$0.15` / `$15.00`
   - `gemini-4-carbon`: `$4.00` / `$0.20` / `$20.00`
   - `claude-sonnet-5-5`: `$2.00` / `$0.10` / `$10.00`
   - `claude-opus-5-5`: `$4.00` / `$0.20` / `$20.00`
   - Quota window USD totals/remaining are calibrated differentially via `Total = ΔCost / (r₁ - r₂)` and persisted per account cycle (keyed by weekly `reset_time` in `.quota-calibration.json`), via passive idle snapshot deltas or an opt-in **`⚡ Probe Quota`** single `agy -p` CLI request.
5. **Model Quotas** (optional)
   - Calls the official read-only command `agy usage --json`.

## Privacy

- All reads happen locally on your machine with **no telemetry and no outbound network requests**.
- Never writes to or modifies any Antigravity logs or SQLite databases.
- Contains no personal conversation data or local filesystem paths.

## Development

```bash
npm install
npm run build   # Bundles src/app.js + src/template.html into ui/dashboard.html via esbuild
```

## Uninstall

Delete `~/.gemini/config/plugins/token-monitor` and disable or remove it in Antigravity settings. No system-level autostart services or client modifications are left behind.

## License

[MIT License](LICENSE) © 2026 duboislee
