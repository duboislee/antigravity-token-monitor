import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loadGenMetrics, pruneGenMetricsCache } from './gen-metrics.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://token-monitor/dashboard.html';
const BRAIN_DIR = process.env.ANTIGRAVITY_BRAIN_DIR || path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
const HTML_PATH = process.env.TOKEN_MONITOR_HTML || path.join(__dirname, 'ui', 'dashboard.html');
const AGY_BIN = process.env.AGY_BIN || path.join(os.homedir(), '.local', 'bin', 'agy');

// Per-file parsed cache keyed by conversationId -> { mtimeMs, size, title, steps }
const transcriptCache = new Map();

function extractTitle(content) {
  if (typeof content !== 'string') return '';
  const match = content.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  const raw = (match ? match[1] : content).replace(/\s+/g, ' ').trim();
  return raw.length > 56 ? `${raw.slice(0, 56)}…` : raw;
}

function parseTranscriptFile(convId, filePath) {
  const stat = fs.statSync(filePath);
  const cached = transcriptCache.get(convId);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached;
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');
  let title = '';
  const steps = [];

  for (const line of lines) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (!title && obj.source === 'user' && obj.content) {
      title = extractTitle(obj.content);
    }

    if (obj.input_tokens === undefined && obj.cache_read_tokens === undefined && obj.output_tokens === undefined) {
      continue;
    }

    const inputTokens = Number(obj.input_tokens ?? 0);
    const cacheReadTokens = Number(obj.cache_read_tokens ?? 0);
    const outputTokens = Number(obj.output_tokens ?? 0);
    if (inputTokens === 0 && cacheReadTokens === 0 && outputTokens === 0) continue;

    steps.push({
      stepIndex: obj.step_index ?? steps.length,
      createdAt: obj.created_at || '',
      ts: obj.created_at ? Date.parse(obj.created_at) : 0,
      model: obj.model || 'unknown',
      inputTokens,
      cacheReadTokens,
      outputTokens,
    });
  }

  const entry = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    title: title || convId.slice(0, 8),
    steps,
  };
  transcriptCache.set(convId, entry);
  return entry;
}

function loadAllTranscripts() {
  if (!fs.existsSync(BRAIN_DIR)) return [];
  const entries = fs.readdirSync(BRAIN_DIR, { withFileTypes: true });
  const liveIds = new Set();
  const conversations = [];

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const convId = ent.name;
    const logPath = path.join(BRAIN_DIR, convId, '.system_generated', 'logs', 'transcript.jsonl');
    if (!fs.existsSync(logPath)) continue;
    liveIds.add(convId);
    const parsed = parseTranscriptFile(convId, logPath);
    if (parsed.steps.length > 0) {
      conversations.push({ convId, ...parsed });
    }
  }

  for (const key of transcriptCache.keys()) {
    if (!liveIds.has(key)) transcriptCache.delete(key);
  }
  pruneGenMetricsCache(liveIds);
  return conversations;
}

function attachLatencyMetrics(convId, steps) {
  const gen = loadGenMetrics(convId);
  if (!gen) return steps;
  return steps.map((s, idx) => {
    let m = gen.byLastStepIndex.get(s.stepIndex - 1);
    if (!m && gen.entries[idx] && gen.entries[idx].outputTokens === s.outputTokens) {
      m = gen.entries[idx];
    }
    if (!m) return s;
    const tokPerSec = m.streamMs !== null && m.streamMs >= 100 && s.outputTokens > 0
      ? s.outputTokens / (m.streamMs / 1000)
      : null;
    return {
      ...s,
      ttftMs: m.ttftMs,
      streamMs: m.streamMs,
      totalMs: m.totalMs,
      thinkingTokens: m.thinkingTokens,
      responseTokens: m.responseTokens,
      tokPerSec,
    };
  });
}

function finalizeLatency(acc) {
  const avgTtftMs = acc.ttftCount > 0 ? acc.ttftSumMs / acc.ttftCount : null;
  const avgTotalMs = acc.totalCount > 0 ? acc.totalSumMs / acc.totalCount : null;
  const avgTokPerSec = acc.streamSecSum > 0 ? acc.streamTokSum / acc.streamSecSum : null;
  return { avgTtftMs, avgTotalMs, avgTokPerSec, latencySamples: acc.ttftCount };
}

function addLatencySample(acc, s) {
  if (typeof s.ttftMs === 'number' && Number.isFinite(s.ttftMs)) {
    acc.ttftSumMs += s.ttftMs;
    acc.ttftCount += 1;
  }
  if (typeof s.totalMs === 'number' && Number.isFinite(s.totalMs)) {
    acc.totalSumMs += s.totalMs;
    acc.totalCount += 1;
  }
  if (typeof s.streamMs === 'number' && s.streamMs >= 200 && s.outputTokens > 0) {
    acc.streamTokSum += s.outputTokens;
    acc.streamSecSum += s.streamMs / 1000;
  }
}

function makeLatencyAcc() {
  return { ttftSumMs: 0, ttftCount: 0, totalSumMs: 0, totalCount: 0, streamTokSum: 0, streamSecSum: 0 };
}

function getRangeCutoff(range) {
  const now = new Date();
  if (range === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return start.getTime();
  }
  if (range === '7d') return now.getTime() - 7 * 86400_000;
  if (range === '30d') return now.getTime() - 30 * 86400_000;
  return 0;
}

function formatLocalDate(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatHourKey(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:00`;
}

function computeStats(range = '7d', granularity, day) {
  const cutoff = getRangeCutoff(range);
  const effectiveGranularity = granularity || (range === 'today' ? 'hour' : 'day');
  const hourly = effectiveGranularity === 'hour';
  const selectedDay = hourly ? (day || formatLocalDate(Date.now())) : null;
  const conversations = loadAllTranscripts();

  const totals = {
    calls: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    coldPrefills: 0,
  };
  const totalLat = makeLatencyAcc();
  const byModel = new Map();
  const byBucket = new Map();
  if (hourly) {
    for (let h = 0; h < 24; h += 1) {
      const key = `${String(h).padStart(2, '0')}:00`;
      byBucket.set(key, {
        label: key,
        calls: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
      });
    }
  }
  const convSummaries = [];

  for (const conv of conversations) {
    const stepsWithLatency = attachLatencyMetrics(conv.convId, conv.steps);
    let cCalls = 0;
    let cIn = 0;
    let cCache = 0;
    let cOut = 0;
    let cCold = 0;
    let lastTs = 0;
    const cModels = new Set();
    const cLat = makeLatencyAcc();

    for (const s of stepsWithLatency) {
      // In hourly mode, always populate the selected day's 24-hour trend regardless of top range filter.
      if (hourly && s.ts && formatLocalDate(s.ts) === selectedDay) {
        const key = formatHourKey(s.ts);
        const b = byBucket.get(key);
        b.calls += 1;
        b.inputTokens += s.inputTokens;
        b.cacheReadTokens += s.cacheReadTokens;
        b.outputTokens += s.outputTokens;
      }

      if (cutoff && s.ts && s.ts < cutoff) continue;
      if (cutoff && !s.ts) continue;

      cCalls += 1;
      cIn += s.inputTokens;
      cCache += s.cacheReadTokens;
      cOut += s.outputTokens;
      const isCold = s.cacheReadTokens === 0 && s.inputTokens > 0;
      if (isCold) cCold += 1;
      if (s.ts > lastTs) lastTs = s.ts;
      cModels.add(s.model);
      addLatencySample(cLat, s);

      totals.calls += 1;
      totals.inputTokens += s.inputTokens;
      totals.cacheReadTokens += s.cacheReadTokens;
      totals.outputTokens += s.outputTokens;
      if (isCold) totals.coldPrefills += 1;
      addLatencySample(totalLat, s);

      const m = byModel.get(s.model) || {
        model: s.model,
        calls: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        coldPrefills: 0,
        _lat: makeLatencyAcc(),
      };
      m.calls += 1;
      m.inputTokens += s.inputTokens;
      m.cacheReadTokens += s.cacheReadTokens;
      m.outputTokens += s.outputTokens;
      if (isCold) m.coldPrefills += 1;
      addLatencySample(m._lat, s);
      byModel.set(s.model, m);

      if (!hourly && s.ts) {
        const key = formatLocalDate(s.ts);
        const b = byBucket.get(key) || {
          label: key,
          calls: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
        };
        b.calls += 1;
        b.inputTokens += s.inputTokens;
        b.cacheReadTokens += s.cacheReadTokens;
        b.outputTokens += s.outputTokens;
        byBucket.set(key, b);
      }
    }

    if (cCalls > 0) {
      const promptTotal = cIn + cCache;
      convSummaries.push({
        convId: conv.convId,
        title: conv.title,
        lastTs,
        calls: cCalls,
        inputTokens: cIn,
        cacheReadTokens: cCache,
        outputTokens: cOut,
        totalTokens: promptTotal + cOut,
        cacheHitRate: promptTotal > 0 ? cCache / promptTotal : 0,
        coldPrefills: cCold,
        models: Array.from(cModels),
        ...finalizeLatency(cLat),
      });
    }
  }

  const totalPrompt = totals.inputTokens + totals.cacheReadTokens;
  const totalTokens = totalPrompt + totals.outputTokens;
  const cacheHitRate = totalPrompt > 0 ? totals.cacheReadTokens / totalPrompt : 0;

  const models = Array.from(byModel.values())
    .map(({ _lat, ...m }) => {
      const p = m.inputTokens + m.cacheReadTokens;
      return {
        ...m,
        totalTokens: p + m.outputTokens,
        cacheHitRate: p > 0 ? m.cacheReadTokens / p : 0,
        ...finalizeLatency(_lat),
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens);

  const timeline = Array.from(byBucket.values())
    .map((b) => {
      const p = b.inputTokens + b.cacheReadTokens;
      return {
        ...b,
        totalTokens: p + b.outputTokens,
        cacheHitRate: p > 0 ? b.cacheReadTokens / p : 0,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  convSummaries.sort((a, b) => b.lastTs - a.lastTs);

  return {
    range,
    granularity: effectiveGranularity,
    selectedDay,
    generatedAt: new Date().toISOString(),
    totals: {
      ...totals,
      totalPromptTokens: totalPrompt,
      totalTokens,
      cacheHitRate,
      conversationCount: convSummaries.length,
      ...finalizeLatency(totalLat),
    },
    models,
    timeline,
    conversations: convSummaries.slice(0, 60),
    totalConversationsInRange: convSummaries.length,
  };
}

function getConversationDetail(convId) {
  const cached = transcriptCache.get(convId);
  if (!cached) {
    loadAllTranscripts();
  }
  const entry = transcriptCache.get(convId);
  if (!entry) {
    return { convId, title: convId.slice(0, 8), steps: [] };
  }
  const stepsWithLatency = attachLatencyMetrics(convId, entry.steps);
  return {
    convId,
    title: entry.title,
    steps: stepsWithLatency.map((s) => {
      const promptTotal = s.inputTokens + s.cacheReadTokens;
      return {
        stepIndex: s.stepIndex,
        createdAt: s.createdAt,
        model: s.model,
        inputTokens: s.inputTokens,
        cacheReadTokens: s.cacheReadTokens,
        outputTokens: s.outputTokens,
        thinkingTokens: s.thinkingTokens ?? null,
        responseTokens: s.responseTokens ?? null,
        totalTokens: promptTotal + s.outputTokens,
        cacheHitRate: promptTotal > 0 ? s.cacheReadTokens / promptTotal : 0,
        isColdPrefill: s.cacheReadTokens === 0 && s.inputTokens > 0,
        ttftMs: s.ttftMs ?? null,
        streamMs: s.streamMs ?? null,
        totalMs: s.totalMs ?? null,
        tokPerSec: s.tokPerSec ?? null,
      };
    }),
  };
}

async function fetchQuotaStatus() {
  const bin = fs.existsSync(AGY_BIN) ? AGY_BIN : 'agy';
  try {
    const { stdout } = await execFileAsync(bin, ['usage', '--json'], { timeout: 10_000 });
    const data = JSON.parse(stdout);
    const groups = data?.command?.data?.groups ?? [];
    return {
      ok: true,
      fetchedAt: new Date().toISOString(),
      groups: groups.map((g) => ({
        name: g.name,
        buckets: (g.buckets ?? []).map((b) => ({
          id: b.id,
          name: b.name,
          window: b.window,
          remainingFraction: b.remaining_fraction ?? null,
          resetTime: b.reset_time ?? null,
        })),
      })),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      groups: [],
    };
  }
}

function fmtShort(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

const server = new McpServer({
  name: 'token-monitor',
  version: '1.0.0',
});

server.registerResource(
  'token-monitor-dashboard',
  APP_URI,
  {
    title: 'Token Monitor Dashboard',
    description: 'Interactive local token usage and prompt cache hit rate dashboard.',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = fs.readFileSync(HTML_PATH, 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: 'text/html;profile=mcp-app',
          text: html,
        },
      ],
    };
  },
);

server.registerTool(
  'open_dashboard',
  {
    title: 'Token Monitor',
    description: 'Open the local read-only Token Usage & Prompt Cache Hit Rate dashboard inside Antigravity.',
    inputSchema: {
      range: z.enum(['today', '7d', '30d', 'all']).optional(),
      granularity: z.enum(['hour', 'day']).optional(),
      day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Token Monitor' },
          { type: 'global', title: 'Token Monitor' },
        ],
      },
    },
  },
  async ({ range, granularity, day }) => {
    const stats = computeStats(range || '7d', granularity, day);
    const t = stats.totals;
    const speedStr = t.avgTokPerSec !== null ? `${t.avgTokPerSec.toFixed(1)} tok/s` : 'n/a';
    const ttftStr = t.avgTtftMs !== null ? `${(t.avgTtftMs / 1000).toFixed(2)}s` : 'n/a';
    const totalLatencyStr = t.avgTotalMs !== null ? `${(t.avgTotalMs / 1000).toFixed(2)}s` : 'n/a';
    const summaryText = [
      `Token Monitor (${stats.range}):`,
      `Calls: ${t.calls} across ${t.conversationCount} conversations`,
      `Total: ${fmtShort(t.totalTokens)} (uncached input ${fmtShort(t.inputTokens)}, cache read ${fmtShort(t.cacheReadTokens)}, output ${fmtShort(t.outputTokens)})`,
      `Cache hit rate: ${(t.cacheHitRate * 100).toFixed(1)}% (cold prefills: ${t.coldPrefills})`,
      `Latency: avg TTFT ${ttftStr}, avg total ${totalLatencyStr}, avg speed ${speedStr} (${t.latencySamples} samples)`,
    ].join('\n');
    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent: stats,
    };
  },
);

server.registerTool(
  'get_usage_stats',
  {
    title: 'Get usage stats',
    description: 'App-only tool to refresh token usage statistics for a selected time range and bucket granularity.',
    inputSchema: {
      range: z.enum(['today', '7d', '30d', 'all']).default('7d'),
      granularity: z.enum(['hour', 'day']).optional(),
      day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async ({ range, granularity, day }) => {
    const stats = computeStats(range, granularity, day);
    return {
      content: [{ type: 'text', text: `Loaded ${stats.totals.calls} calls for ${range} (${stats.granularity}${stats.selectedDay ? ` ${stats.selectedDay}` : ''})` }],
      structuredContent: stats,
    };
  },
);

server.registerTool(
  'get_conversation_detail',
  {
    title: 'Get conversation detail',
    description: 'App-only tool to load per-step token and cache metrics for a single conversation.',
    inputSchema: {
      conversationId: z.string(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async ({ conversationId }) => {
    const detail = getConversationDetail(conversationId);
    return {
      content: [{ type: 'text', text: `Loaded ${detail.steps.length} steps for ${conversationId}` }],
      structuredContent: detail,
    };
  },
);

server.registerTool(
  'get_quota_status',
  {
    title: 'Get quota status',
    description: 'App-only tool to fetch official model quotas using agy usage --json.',
    inputSchema: {},
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async () => {
    const quota = await fetchQuotaStatus();
    return {
      content: [{ type: 'text', text: quota.ok ? 'Quota loaded' : `Quota unavailable: ${quota.error}` }],
      structuredContent: quota,
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
