import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DATA_SOURCES, loadConversationTitles, loadGenMetrics, pruneGenMetricsCache } from './gen-metrics.mjs';
import { computeStepCost, getModelPricing, getQuotaGroupKey } from './pricing.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://token-monitor/dashboard.html';
const EXTRA_BRAIN_DIRS = DATA_SOURCES.map((d) => d.brainDir);
const HTML_PATH = process.env.TOKEN_MONITOR_HTML || path.join(__dirname, 'ui', 'dashboard.html');
const AGY_BIN = process.env.AGY_BIN || path.join(os.homedir(), '.local', 'bin', 'agy');
const CALIBRATION_PATH = path.join(__dirname, '.quota-calibration.json');
let probeInFlight = false;

// Per-file parsed cache keyed by conversationId -> { mtimeMs, size, title, steps }
const transcriptCache = new Map();

function extractTitle(content) {
  if (typeof content !== 'string') return '';
  const match = content.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  const raw = (match ? match[1] : content).replace(/\s+/g, ' ').trim();
  return raw.length > 56 ? `${raw.slice(0, 56)}…` : raw;
}

function parseTranscriptFile(convId, filePath, clientSource = 'app') {
  const stat = fs.statSync(filePath);
  const cached = transcriptCache.get(convId);
  if (cached && cached.filePath === filePath && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached;
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');
  let title = '';
  let sawUserInput = false;
  let lastNonSdkType = '';
  const steps = [];

  for (const line of lines) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const src = obj.source;
    const typ = obj.type;
    if ((src === 'USER_EXPLICIT' && typ === 'USER_INPUT') || src === 'user') {
      sawUserInput = true;
      if (!title && obj.content) {
        title = extractTitle(obj.content);
      }
    }

    if (obj.input_tokens !== undefined || obj.cache_read_tokens !== undefined || obj.output_tokens !== undefined) {
      const inputTokens = Number(obj.input_tokens ?? 0);
      const cacheReadTokens = Number(obj.cache_read_tokens ?? 0);
      const outputTokens = Number(obj.output_tokens ?? 0);
      if (inputTokens > 0 || cacheReadTokens > 0 || outputTokens > 0) {
        const trigger = sawUserInput ? 'user' : 'auto';
        const triggerReason = sawUserInput
          ? 'user'
          : (lastNonSdkType === 'GENERIC' ? 'tool' : 'system');
        steps.push({
          stepIndex: obj.step_index ?? steps.length,
          createdAt: obj.created_at || '',
          ts: obj.created_at ? Date.parse(obj.created_at) : 0,
          model: obj.model || 'unknown',
          inputTokens,
          cacheReadTokens,
          outputTokens,
          trigger,
          triggerReason,
        });
      }
      sawUserInput = false;
    }

    if (src !== 'SYSTEM_SDK') {
      lastNonSdkType = typ || '';
    }
  }

  const entry = {
    filePath,
    clientSource,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    title: title || convId.slice(0, 8),
    steps,
  };
  transcriptCache.set(convId, entry);
  return entry;
}

function findTranscriptLocation(convId) {
  for (const src of DATA_SOURCES) {
    const logPath = path.join(src.brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');
    if (fs.existsSync(logPath)) {
      return { logPath, clientSource: src.source };
    }
  }
  return null;
}

function loadAllTranscripts() {
  const liveIds = new Set();
  const conversations = [];
  const titles = loadConversationTitles();

  for (const src of DATA_SOURCES) {
    if (!fs.existsSync(src.brainDir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(src.brainDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const convId = ent.name;
      if (liveIds.has(convId)) continue;
      const logPath = path.join(src.brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');
      if (!fs.existsSync(logPath)) continue;
      liveIds.add(convId);
      const parsed = parseTranscriptFile(convId, logPath, src.source);
      if (parsed.steps.length > 0) {
        const displayTitle = titles.get(convId) || parsed.title || convId.slice(0, 8);
        conversations.push({ convId, ...parsed, title: displayTitle });
      }
    }
  }

  for (const key of transcriptCache.keys()) {
    if (!liveIds.has(key)) transcriptCache.delete(key);
  }
  pruneGenMetricsCache(liveIds);
  return conversations;
}

function attachLatencyMetrics(convId, steps, clientSource) {
  const gen = loadGenMetrics(convId, clientSource);
  if (!gen) return steps;
  return steps.map((s, idx) => {
    let m = gen.byLastStepIndex.get(s.stepIndex - 1);
    if (!m && gen.entries[idx] && gen.entries[idx].outputTokens === s.outputTokens) {
      m = gen.entries[idx];
    }
    if (!m) return s;
    const tokPerSec = m.totalMs !== null && m.totalMs >= 100 && s.outputTokens > 0
      ? s.outputTokens / (m.totalMs / 1000)
      : null;
    const resolvedModel = (s.model === 'unknown' || !s.model) && m.modelName ? m.modelName : s.model;
    return {
      ...s,
      model: resolvedModel,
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
  const avgTokPerSec = acc.totalSecSum > 0 ? acc.totalTokSum / acc.totalSecSum : null;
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
    if (s.totalMs >= 100 && s.outputTokens > 0) {
      acc.totalTokSum += s.outputTokens;
      acc.totalSecSum += s.totalMs / 1000;
    }
  }
}

function makeLatencyAcc() {
  return { ttftSumMs: 0, ttftCount: 0, totalSumMs: 0, totalCount: 0, totalTokSum: 0, totalSecSum: 0 };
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

function matchesClientSource(clientSource, sourceFilter) {
  if (!sourceFilter || sourceFilter === 'all') return true;
  if (sourceFilter === 'cli') return clientSource === 'cli' || clientSource === 'acp';
  return clientSource === 'app';
}

function computeStats(range = '7d', granularity, day, sourceFilter = 'all') {
  const cutoff = getRangeCutoff(range);
  const effectiveSource = sourceFilter === 'app' || sourceFilter === 'cli' ? sourceFilter : 'all';
  const effectiveGranularity = granularity || (range === 'today' ? 'hour' : 'day');
  const hourly = effectiveGranularity === 'hour';
  const selectedDay = hourly ? (day || formatLocalDate(Date.now())) : null;
  const conversations = loadAllTranscripts();

  const sourceBreakdown = {
    app: { calls: 0, conversations: 0, totalTokens: 0, costUsd: 0 },
    cli: { calls: 0, conversations: 0, totalTokens: 0, costUsd: 0 },
  };

  const totals = {
    calls: 0,
    cliCalls: 0,
    cliConversations: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    coldPrefills: 0,
    costUsd: 0,
    cacheSavedUsd: 0,
    unpricedCalls: 0,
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
        costUsd: 0,
        cacheSavedUsd: 0,
      });
    }
  }
  const convSummaries = [];

  for (const conv of conversations) {
    const clientSource = conv.clientSource || 'app';
    const isCliFamily = clientSource === 'cli' || clientSource === 'acp';
    const bucketKey = isCliFamily ? 'cli' : 'app';
    const includeInView = matchesClientSource(clientSource, effectiveSource);
    const stepsWithLatency = attachLatencyMetrics(conv.convId, conv.steps, clientSource);
    let cCalls = 0;
    let cIn = 0;
    let cCache = 0;
    let cOut = 0;
    let cCold = 0;
    let cUser = 0;
    let cAuto = 0;
    let cCost = 0;
    let cSaved = 0;
    let lastTs = 0;
    const cModels = new Set();
    const cLat = makeLatencyAcc();

    for (const s of stepsWithLatency) {
      const costInfo = computeStepCost(s.model, s.inputTokens, s.cacheReadTokens, s.outputTokens);
      const stepCost = costInfo.costUsd ?? 0;
      const stepSaved = costInfo.cacheSavedUsd ?? 0;

      // In hourly mode, always populate the selected day's 24-hour trend regardless of top range filter.
      if (includeInView && hourly && s.ts && formatLocalDate(s.ts) === selectedDay) {
        const key = formatHourKey(s.ts);
        const b = byBucket.get(key);
        b.calls += 1;
        b.inputTokens += s.inputTokens;
        b.cacheReadTokens += s.cacheReadTokens;
        b.outputTokens += s.outputTokens;
        b.costUsd += stepCost;
        b.cacheSavedUsd += stepSaved;
      }

      if (cutoff && s.ts && s.ts < cutoff) continue;
      if (cutoff && !s.ts) continue;

      const stepTotalTok = s.inputTokens + s.cacheReadTokens + s.outputTokens;
      sourceBreakdown[bucketKey].calls += 1;
      sourceBreakdown[bucketKey].totalTokens += stepTotalTok;
      sourceBreakdown[bucketKey].costUsd += stepCost;

      cCalls += 1;
      if (!includeInView) continue;

      if (s.trigger === 'user') cUser += 1;
      else cAuto += 1;
      cIn += s.inputTokens;
      cCache += s.cacheReadTokens;
      cOut += s.outputTokens;
      cCost += stepCost;
      cSaved += stepSaved;
      const isCold = s.cacheReadTokens === 0 && s.inputTokens > 0;
      if (isCold) cCold += 1;
      if (s.ts > lastTs) lastTs = s.ts;
      cModels.add(s.model);
      addLatencySample(cLat, s);

      totals.calls += 1;
      if (isCliFamily) totals.cliCalls += 1;
      totals.inputTokens += s.inputTokens;
      totals.cacheReadTokens += s.cacheReadTokens;
      totals.outputTokens += s.outputTokens;
      totals.costUsd += stepCost;
      totals.cacheSavedUsd += stepSaved;
      if (costInfo.costUsd === null) totals.unpricedCalls += 1;
      if (isCold) totals.coldPrefills += 1;
      addLatencySample(totalLat, s);

      const m = byModel.get(s.model) || {
        model: s.model,
        calls: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        coldPrefills: 0,
        costUsd: 0,
        cacheSavedUsd: 0,
        _lat: makeLatencyAcc(),
      };
      m.calls += 1;
      m.inputTokens += s.inputTokens;
      m.cacheReadTokens += s.cacheReadTokens;
      m.outputTokens += s.outputTokens;
      m.costUsd += stepCost;
      m.cacheSavedUsd += stepSaved;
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
          costUsd: 0,
          cacheSavedUsd: 0,
        };
        b.calls += 1;
        b.inputTokens += s.inputTokens;
        b.cacheReadTokens += s.cacheReadTokens;
        b.outputTokens += s.outputTokens;
        b.costUsd += stepCost;
        b.cacheSavedUsd += stepSaved;
        byBucket.set(key, b);
      }
    }

    if (cCalls > 0) {
      sourceBreakdown[bucketKey].conversations += 1;
      if (includeInView) {
        if (isCliFamily) totals.cliConversations += 1;
        const promptTotal = cIn + cCache;
        convSummaries.push({
          convId: conv.convId,
          clientSource,
          title: conv.title,
          lastTs,
          calls: cCalls,
          userCalls: cUser,
          autoCalls: cAuto,
          inputTokens: cIn,
          cacheReadTokens: cCache,
          outputTokens: cOut,
          totalTokens: promptTotal + cOut,
          cacheHitRate: promptTotal > 0 ? cCache / promptTotal : 0,
          coldPrefills: cCold,
          costUsd: cCost,
          cacheSavedUsd: cSaved,
          models: Array.from(cModels),
          ...finalizeLatency(cLat),
        });
      }
    }
  }

  const totalPrompt = totals.inputTokens + totals.cacheReadTokens;
  const totalTokens = totalPrompt + totals.outputTokens;
  const cacheHitRate = totalPrompt > 0 ? totals.cacheReadTokens / totalPrompt : 0;

  const models = Array.from(byModel.values())
    .map(({ _lat, ...m }) => {
      const p = m.inputTokens + m.cacheReadTokens;
      const pricing = getModelPricing(m.model);
      return {
        ...m,
        totalTokens: p + m.outputTokens,
        cacheHitRate: p > 0 ? m.cacheReadTokens / p : 0,
        pricing: pricing ? { input: pricing.input, cacheRead: pricing.cacheRead, output: pricing.output, label: pricing.label } : null,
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
    source: effectiveSource,
    sourceBreakdown,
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
  const loc = findTranscriptLocation(convId);
  if (loc) {
    parseTranscriptFile(convId, loc.logPath, loc.clientSource);
  }
  const entry = transcriptCache.get(convId);
  if (!entry) {
    return { convId, clientSource: 'app', title: convId.slice(0, 8), steps: [], summary: null };
  }
  const clientSource = entry.clientSource || 'app';
  const stepsWithLatency = attachLatencyMetrics(convId, entry.steps, clientSource);
  const titles = loadConversationTitles();
  const cLat = makeLatencyAcc();
  let cIn = 0;
  let cCache = 0;
  let cOut = 0;
  let cCold = 0;
  let cUser = 0;
  let cAuto = 0;
  let cCost = 0;
  let cSaved = 0;
  let lastTs = 0;
  const cModels = new Set();

  const steps = stepsWithLatency.map((s) => {
    const promptTotal = s.inputTokens + s.cacheReadTokens;
    const costInfo = computeStepCost(s.model, s.inputTokens, s.cacheReadTokens, s.outputTokens);
    const isCold = s.cacheReadTokens === 0 && s.inputTokens > 0;
    if (s.trigger === 'user') cUser += 1;
    else cAuto += 1;
    cIn += s.inputTokens;
    cCache += s.cacheReadTokens;
    cOut += s.outputTokens;
    if (isCold) cCold += 1;
    cCost += costInfo.costUsd ?? 0;
    cSaved += costInfo.cacheSavedUsd ?? 0;
    if (s.ts > lastTs) lastTs = s.ts;
    cModels.add(s.model);
    addLatencySample(cLat, s);
    return {
      stepIndex: s.stepIndex,
      createdAt: s.createdAt,
      model: s.model,
      trigger: s.trigger || 'auto',
      triggerReason: s.triggerReason || 'tool',
      inputTokens: s.inputTokens,
      cacheReadTokens: s.cacheReadTokens,
      outputTokens: s.outputTokens,
      thinkingTokens: s.thinkingTokens ?? null,
      responseTokens: s.responseTokens ?? null,
      totalTokens: promptTotal + s.outputTokens,
      cacheHitRate: promptTotal > 0 ? s.cacheReadTokens / promptTotal : 0,
      isColdPrefill: isCold,
      costUsd: costInfo.costUsd,
      cacheSavedUsd: costInfo.cacheSavedUsd,
      ttftMs: s.ttftMs ?? null,
      streamMs: s.streamMs ?? null,
      totalMs: s.totalMs ?? null,
      tokPerSec: s.tokPerSec ?? null,
    };
  });

  const promptTotal = cIn + cCache;
  return {
    convId,
    clientSource,
    title: titles.get(convId) || entry.title,
    summary: {
      convId,
      clientSource,
      title: titles.get(convId) || entry.title,
      lastTs,
      calls: steps.length,
      userCalls: cUser,
      autoCalls: cAuto,
      inputTokens: cIn,
      cacheReadTokens: cCache,
      outputTokens: cOut,
      totalTokens: promptTotal + cOut,
      cacheHitRate: promptTotal > 0 ? cCache / promptTotal : 0,
      coldPrefills: cCold,
      costUsd: cCost,
      cacheSavedUsd: cSaved,
      models: Array.from(cModels),
      ...finalizeLatency(cLat),
    },
    steps,
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function loadCalibrationStore() {
  try {
    if (!fs.existsSync(CALIBRATION_PATH)) {
      return { version: 1, calibrations: {}, lastSnapshots: {} };
    }
    const parsed = JSON.parse(fs.readFileSync(CALIBRATION_PATH, 'utf8'));
    return {
      version: 1,
      calibrations: parsed?.calibrations && typeof parsed.calibrations === 'object' ? parsed.calibrations : {},
      lastSnapshots: parsed?.lastSnapshots && typeof parsed.lastSnapshots === 'object' ? parsed.lastSnapshots : {},
    };
  } catch {
    return { version: 1, calibrations: {}, lastSnapshots: {} };
  }
}

function saveCalibrationStore(store) {
  const cutoff = Date.now() - 10 * 86400_000;
  for (const [k, v] of Object.entries(store.calibrations)) {
    const ts = v?.updatedAt ? Date.parse(v.updatedAt) : 0;
    if (ts && ts < cutoff) delete store.calibrations[k];
  }
  for (const [k, v] of Object.entries(store.lastSnapshots)) {
    if (typeof v?.ts === 'number' && v.ts < cutoff) delete store.lastSnapshots[k];
  }
  const tmpPath = `${CALIBRATION_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, CALIBRATION_PATH);
}

function getGroupCycleKey(group) {
  const gKey = getQuotaGroupKey(group.name) || String(group.name || '').trim().toLowerCase();
  const buckets = group.buckets || [];
  const weekly = buckets.find((b) => b.window === 'weekly') || buckets[0];
  if (weekly?.reset_time) {
    return `${gKey}::${weekly.reset_time}`;
  }
  const fallback = buckets.map((b) => `${b.id || b.window}:${b.reset_time || 'full'}`).join('|');
  return `${gKey}::${fallback}`;
}

function pickProbeModelForGroup(group) {
  const gKey = getQuotaGroupKey(group.name);
  if (gKey === '3p') return 'claude-sonnet-5-5-low';
  return 'gemini-4-neon-low';
}

function collectLocalGroupStepsInWindow(groupKey, startMs, endMs) {
  if (!groupKey) return { calls: 0, costUsd: 0, nearBoundary: false };
  const seenFiles = new Set();
  let calls = 0;
  let costUsd = 0;
  let nearBoundary = false;

  for (const dir of EXTRA_BRAIN_DIRS) {
    if (!fs.existsSync(dir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const logPath = path.join(dir, ent.name, '.system_generated', 'logs', 'transcript.jsonl');
      if (seenFiles.has(logPath) || !fs.existsSync(logPath)) continue;
      seenFiles.add(logPath);

      let stat;
      try {
        stat = fs.statSync(logPath);
      } catch {
        continue;
      }
      if (stat.mtimeMs < startMs - 10_000) continue;

      const content = fs.readFileSync(logPath, 'utf8');
      for (const line of content.split('\n')) {
        if (!line.trim()) continue;
        let obj;
        try {
          obj = JSON.parse(line);
        } catch {
          continue;
        }
        if (obj.input_tokens === undefined && obj.cache_read_tokens === undefined && obj.output_tokens === undefined) {
          continue;
        }
        const ts = obj.created_at ? Date.parse(obj.created_at) : 0;
        if (!ts) continue;
        const inTok = Number(obj.input_tokens ?? 0);
        const cacheTok = Number(obj.cache_read_tokens ?? 0);
        const outTok = Number(obj.output_tokens ?? 0);
        if (inTok === 0 && cacheTok === 0 && outTok === 0) continue;

        const costInfo = computeStepCost(obj.model || 'unknown', inTok, cacheTok, outTok);
        if (costInfo.group !== groupKey || costInfo.costUsd === null) continue;

        if (Math.abs(ts - startMs) <= 6_000 || Math.abs(endMs - ts) < 6_000) {
          nearBoundary = true;
        }
        if (ts > startMs && ts <= endMs) {
          calls += 1;
          costUsd += costInfo.costUsd;
        }
      }
    }
  }

  return { calls, costUsd, nearBoundary };
}

function updatePassiveCalibration(store, group, nowMs) {
  const groupKey = getQuotaGroupKey(group.name);
  const cycleKey = getGroupCycleKey(group);
  const buckets = group.buckets || [];
  const prevSnap = store.lastSnapshots[cycleKey];

  const currSnapBuckets = {};
  for (const b of buckets) {
    currSnapBuckets[b.id] = {
      remainingFraction: typeof b.remaining_fraction === 'number' ? b.remaining_fraction : null,
      resetTime: b.reset_time ?? null,
    };
  }

  if (groupKey && prevSnap && typeof prevSnap.ts === 'number') {
    const dt = nowMs - prevSnap.ts;
    if (dt >= 10_000 && dt <= 20 * 60_000) {
      const local = collectLocalGroupStepsInWindow(groupKey, prevSnap.ts, nowMs);
      if (!local.nearBoundary && local.calls > 0 && local.costUsd >= 0.04) {
        const deltas = {};
        for (const b of buckets) {
          const pb = prevSnap.buckets?.[b.id];
          const currFrac = typeof b.remaining_fraction === 'number' ? b.remaining_fraction : null;
          if (
            pb &&
            typeof pb.remainingFraction === 'number' &&
            currFrac !== null &&
            pb.resetTime &&
            pb.resetTime === (b.reset_time ?? null)
          ) {
            deltas[b.id] = pb.remainingFraction - currFrac;
          }
        }

        const wBucket = buckets.find((b) => b.window === 'weekly');
        const hBucket = buckets.find((b) => b.window === '5h');
        const drW = wBucket ? deltas[wBucket.id] : undefined;
        const drH = hBucket ? deltas[hBucket.id] : undefined;
        const crossValid = (drW === undefined || drH === undefined) ? true : (drH >= drW * 0.95);

        if (crossValid) {
          const calGroup = store.calibrations[cycleKey] || {
            groupName: group.name,
            cycleKey,
            updatedAt: new Date(nowMs).toISOString(),
            buckets: {},
          };
          for (const b of buckets) {
            const existing = calGroup.buckets[b.id];
            if (existing?.source === 'probe') continue;
            const dr = deltas[b.id];
            if (typeof dr !== 'number' || dr < 0.0005) continue;
            const impliedTotal = local.costUsd / dr;
            if (impliedTotal < 1.0 || impliedTotal > 5000) continue;

            const prevCost = existing?.source === 'passive' ? Number(existing.sampleCostUsd || 0) : 0;
            const prevDr = existing?.source === 'passive' ? Number(existing.deltaFraction || 0) : 0;
            const sumCost = prevCost + local.costUsd;
            const sumDr = prevDr + dr;
            calGroup.buckets[b.id] = {
              source: 'passive',
              totalUsd: sumCost / sumDr,
              sampleCostUsd: sumCost,
              deltaFraction: sumDr,
              calls: (existing?.source === 'passive' ? Number(existing.calls || 0) : 0) + local.calls,
              calibratedAt: new Date(nowMs).toISOString(),
              noisy: false,
            };
            calGroup.updatedAt = new Date(nowMs).toISOString();
          }
          if (Object.keys(calGroup.buckets).length > 0) {
            store.calibrations[cycleKey] = calGroup;
          }
        }
      }
    }
  }

  store.lastSnapshots[cycleKey] = { ts: nowMs, buckets: currSnapBuckets };
}

function buildBucketEstimate(calBucket, remainingFraction) {
  if (!calBucket || typeof calBucket.totalUsd !== 'number' || calBucket.totalUsd <= 0) {
    return null;
  }
  const frac = typeof remainingFraction === 'number' ? remainingFraction : 0;
  const usedFraction = Math.max(0, 1 - frac);
  const totalUsd = calBucket.totalUsd;
  return {
    source: calBucket.source || 'probe',
    totalUsd,
    remainingUsd: totalUsd * frac,
    usedUsd: totalUsd * usedFraction,
    sampleCostUsd: calBucket.sampleCostUsd ?? null,
    deltaFraction: calBucket.deltaFraction ?? null,
    calls: calBucket.calls ?? 1,
    model: calBucket.model ?? null,
    calibratedAt: calBucket.calibratedAt ?? null,
    noisy: Boolean(calBucket.noisy),
  };
}

async function readRawAgyQuota() {
  const bin = fs.existsSync(AGY_BIN) ? AGY_BIN : 'agy';
  const { stdout } = await execFileAsync(bin, ['usage', '--json'], { timeout: 10_000 });
  const data = JSON.parse(stdout);
  return data?.command?.data?.groups ?? [];
}

function formatQuotaResponse(groups, store, nowMs) {
  return {
    ok: true,
    fetchedAt: new Date(nowMs).toISOString(),
    groups: groups.map((g) => {
      const cycleKey = getGroupCycleKey(g);
      const calGroup = store.calibrations[cycleKey];
      const probeModel = pickProbeModelForGroup(g);
      return {
        name: g.name,
        probeModel,
        buckets: (g.buckets ?? []).map((b) => {
          const remFrac = typeof b.remaining_fraction === 'number' ? b.remaining_fraction : null;
          const resetTime = b.reset_time ?? null;
          const calBucket = calGroup?.buckets?.[b.id] || null;
          const estimate = buildBucketEstimate(calBucket, remFrac);
          return {
            id: b.id,
            name: b.name,
            window: b.window,
            remainingFraction: remFrac,
            resetTime,
            spentUsd: estimate ? estimate.usedUsd : null,
            estimatedTotalUsd: estimate ? estimate.totalUsd : null,
            estimatedRemainingUsd: estimate ? estimate.remainingUsd : null,
            estimate,
          };
        }),
      };
    }),
  };
}

async function fetchQuotaStatus() {
  try {
    const groups = await readRawAgyQuota();
    const nowMs = Date.now();
    const store = loadCalibrationStore();
    for (const g of groups) {
      updatePassiveCalibration(store, g, nowMs);
    }
    saveCalibrationStore(store);
    return formatQuotaResponse(groups, store, nowMs);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      groups: [],
    };
  }
}

function extractBucketMap(groups, groupName) {
  const target = groups.find((g) => g.name === groupName)
    || groups.find((g) => String(g.name || '').toLowerCase() === String(groupName || '').toLowerCase());
  if (!target) return null;
  const map = new Map();
  for (const b of target.buckets || []) {
    map.set(b.id, {
      id: b.id,
      window: b.window,
      name: b.name,
      frac: typeof b.remaining_fraction === 'number' ? b.remaining_fraction : null,
      resetTime: b.reset_time ?? null,
    });
  }
  return { group: target, map };
}

function maxFractionDrift(mapA, mapB) {
  let maxDrift = 0;
  for (const [id, a] of mapA.entries()) {
    const b = mapB.get(id);
    if (!b || a.frac === null || b.frac === null) continue;
    const d = Math.abs(a.frac - b.frac);
    if (d > maxDrift) maxDrift = d;
  }
  return maxDrift;
}

async function probeQuotaGroup(groupName) {
  if (probeInFlight) {
    return {
      probe: {
        ok: false,
        groupName,
        errorCode: 'probe_in_flight',
        error: 'A quota probe is already in progress; please wait.',
      },
      quota: await fetchQuotaStatus(),
    };
  }
  probeInFlight = true;
  const bin = fs.existsSync(AGY_BIN) ? AGY_BIN : 'agy';
  try {
    const groups0 = await readRawAgyQuota();
    const s0 = extractBucketMap(groups0, groupName);
    if (!s0) throw new Error(`Quota group not found: ${groupName}`);

    await sleep(1000);
    let groups1 = await readRawAgyQuota();
    let s1 = extractBucketMap(groups1, groupName);
    if (!s1) throw new Error(`Quota group not found: ${groupName}`);

    let preDrift = maxFractionDrift(s0.map, s1.map);
    if (preDrift > 0.00002) {
      await sleep(1200);
      const groups1Retry = await readRawAgyQuota();
      const s1Retry = extractBucketMap(groups1Retry, groupName);
      if (s1Retry) {
        preDrift = maxFractionDrift(s1.map, s1Retry.map);
        groups1 = groups1Retry;
        s1 = s1Retry;
      }
      if (preDrift > 0.00002) {
        const driftPct = (preDrift * 100).toFixed(3);
        const store = loadCalibrationStore();
        return {
          probe: {
            ok: false,
            groupName,
            abortedPrecheck: true,
            errorCode: 'concurrent_drift',
            driftPct,
            error: `Active quota drift detected (${driftPct}% in 1s from another session); probe aborted to avoid wasting quota.`,
          },
          quota: formatQuotaResponse(groups1, store, Date.now()),
        };
      }
    }

    for (const b of s1.map.values()) {
      if (b.frac !== null && b.frac <= 0.005) {
        const store = loadCalibrationStore();
        return {
          probe: {
            ok: false,
            groupName,
            abortedPrecheck: true,
            errorCode: 'low_quota',
            bucketName: b.name,
            bucketWindow: b.window,
            error: `${b.name} remaining quota is below 0.5%; probe skipped.`,
          },
          quota: formatQuotaResponse(groups1, store, Date.now()),
        };
      }
    }

    const probeModel = pickProbeModelForGroup(s1.group);
    const { stdout: probeStdout } = await execFileAsync(
      bin,
      [
        '-p',
        'Reply with one word: OK',
        '--model',
        probeModel,
        '--effort',
        'low',
        '--disable-slash-commands',
        '--output-format',
        'json',
      ],
      { timeout: 40_000, cwd: os.tmpdir() },
    );

    const jsonLine = probeStdout
      .trim()
      .split('\n')
      .reverse()
      .find((l) => l.trim().startsWith('{'));
    if (!jsonLine) {
      throw new Error('Failed to parse JSON output from agy probe');
    }
    const probeRes = JSON.parse(jsonLine);
    const u = probeRes?.usage;
    if (!u) {
      throw new Error(`Probe response did not include usage metrics (${probeRes?.status || 'unknown'})`);
    }

    const inTok = Number(u.input_tokens ?? 0);
    const cacheTok = Number(u.cache_read_tokens ?? 0);
    const rawOutTok = Number(u.output_tokens ?? 0);
    const thinkTok = Number(u.thinking_tokens ?? 0);
    const totTok = Number(u.total_tokens ?? 0);
    const billedOutTok = (thinkTok > 0 && totTok >= inTok + cacheTok + rawOutTok + thinkTok)
      ? rawOutTok + thinkTok
      : Math.max(rawOutTok, thinkTok);

    const costInfo = computeStepCost(probeModel, inTok, cacheTok, billedOutTok);
    const probeCostUsd = costInfo.costUsd ?? 0;
    if (probeCostUsd <= 0) {
      throw new Error('Computed probe token cost was 0');
    }

    await sleep(700);
    const groups2 = await readRawAgyQuota();
    const s2 = extractBucketMap(groups2, groupName);
    await sleep(1000);
    const groups3 = await readRawAgyQuota();
    const s3 = extractBucketMap(groups3, groupName);
    if (!s2 || !s3) {
      throw new Error('Failed to read agy usage after probe');
    }

    const postDrift = maxFractionDrift(s2.map, s3.map);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const store = loadCalibrationStore();
    const cycleKey = getGroupCycleKey(s3.group);
    const calGroup = store.calibrations[cycleKey] || {
      groupName: s3.group.name,
      cycleKey,
      updatedAt: nowIso,
      buckets: {},
    };

    const deltas = {};
    for (const [id, b3] of s3.map.entries()) {
      const b1 = s1.map.get(id);
      if (!b1 || b1.frac === null || b3.frac === null) continue;
      deltas[id] = b1.frac - b3.frac;
    }

    const wEntry = [...s3.map.values()].find((b) => b.window === 'weekly');
    const hEntry = [...s3.map.values()].find((b) => b.window === '5h');
    const drW = wEntry ? deltas[wEntry.id] : undefined;
    const drH = hEntry ? deltas[hEntry.id] : undefined;
    const weeklyInverted = typeof drW === 'number' && typeof drH === 'number' && drH > 0 && drW > drH * 1.05;

    let calibratedCount = 0;
    const warnings = [];
    const warningItems = [];
    if (postDrift > 0.00005) {
      const driftPct = (postDrift * 100).toFixed(3);
      warnings.push(`Detected ${driftPct}% post-probe drift within 1s`);
      warningItems.push({ code: 'post_drift', driftPct });
    }
    if (weeklyInverted) {
      warnings.push('Weekly drop exceeded 5h drop (sliding-window expiry or concurrent usage)');
      warningItems.push({ code: 'weekly_inverted' });
    }

    for (const [id, b3] of s3.map.entries()) {
      const dr = deltas[id];
      if (typeof dr !== 'number' || dr <= 0.000005) {
        warnings.push(`No positive drop observed for ${b3.name} (sliding-window refresh)`);
        warningItems.push({ code: 'no_positive_drop', bucketWindow: b3.window, bucketName: b3.name });
        continue;
      }
      const impliedTotal = probeCostUsd / dr;
      if (impliedTotal < 0.5 || impliedTotal > 10000) {
        const impliedUsd = `$${impliedTotal.toFixed(2)}`;
        warnings.push(`Ignored outlier estimate (${impliedUsd}) for ${b3.name}`);
        warningItems.push({ code: 'outlier_total', bucketWindow: b3.window, bucketName: b3.name, impliedUsd });
        continue;
      }
      const isNoisy = postDrift > 0.00005 || (b3.window === 'weekly' && weeklyInverted);
      calGroup.buckets[id] = {
        source: 'probe',
        totalUsd: impliedTotal,
        sampleCostUsd: probeCostUsd,
        deltaFraction: dr,
        calls: 1,
        model: probeModel,
        calibratedAt: nowIso,
        noisy: isNoisy,
      };
      calibratedCount += 1;
    }

    calGroup.updatedAt = nowIso;
    if (Object.keys(calGroup.buckets).length > 0) {
      store.calibrations[cycleKey] = calGroup;
    }

    const currSnapBuckets = {};
    for (const b of s3.group.buckets || []) {
      currSnapBuckets[b.id] = {
        remainingFraction: typeof b.remaining_fraction === 'number' ? b.remaining_fraction : null,
        resetTime: b.reset_time ?? null,
      };
    }
    store.lastSnapshots[cycleKey] = { ts: nowMs, buckets: currSnapBuckets };
    saveCalibrationStore(store);

    return {
      probe: {
        ok: calibratedCount > 0,
        groupName: s3.group.name,
        model: probeModel,
        probeCostUsd,
        inputTokens: inTok,
        cacheReadTokens: cacheTok,
        outputTokens: billedOutTok,
        calibratedCount,
        warningItems,
        warning: warnings.length > 0 ? warnings.join('; ') : null,
        errorCode: calibratedCount === 0 ? 'no_valid_delta' : null,
        error: calibratedCount === 0 ? (warnings.join('; ') || 'No valid quota delta observed') : null,
      },
      quota: formatQuotaResponse(groups3, store, nowMs),
    };
  } catch (err) {
    return {
      probe: {
        ok: false,
        groupName,
        error: err instanceof Error ? err.message : String(err),
      },
      quota: await fetchQuotaStatus(),
    };
  } finally {
    probeInFlight = false;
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
      source: z.enum(['all', 'app', 'cli']).optional(),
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
  async ({ range, source, granularity, day }) => {
    const stats = computeStats(range || '7d', granularity, day, source || 'all');
    const t = stats.totals;
    const speedStr = t.avgTokPerSec !== null ? `${t.avgTokPerSec.toFixed(1)} tok/s` : 'n/a';
    const ttftStr = t.avgTtftMs !== null ? `${(t.avgTtftMs / 1000).toFixed(2)}s` : 'n/a';
    const totalLatencyStr = t.avgTotalMs !== null ? `${(t.avgTotalMs / 1000).toFixed(2)}s` : 'n/a';
    const cliNote = t.cliCalls > 0 ? ` (incl. CLI: ${t.cliCalls} calls across ${t.cliConversations} sessions)` : '';
    const summaryText = [
      `Token Monitor (${stats.range}${stats.source !== 'all' ? `, source=${stats.source}` : ''}):`,
      `Calls: ${t.calls} across ${t.conversationCount} conversations${cliNote}`,
      `Total: ${fmtShort(t.totalTokens)} (uncached input ${fmtShort(t.inputTokens)}, cache read ${fmtShort(t.cacheReadTokens)}, output ${fmtShort(t.outputTokens)})`,
      `API equiv. cost: $${t.costUsd.toFixed(2)} (saved $${t.cacheSavedUsd.toFixed(2)} via cache)`,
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
    description: 'App-only tool to refresh token usage statistics for a selected time range, client source, and bucket granularity.',
    inputSchema: {
      range: z.enum(['today', '7d', '30d', 'all']).default('7d'),
      source: z.enum(['all', 'app', 'cli']).optional(),
      granularity: z.enum(['hour', 'day']).optional(),
      day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async ({ range, source, granularity, day }) => {
    const stats = computeStats(range, granularity, day, source || 'all');
    return {
      content: [{ type: 'text', text: `Loaded ${stats.totals.calls} calls for ${range} (${stats.source}, ${stats.granularity}${stats.selectedDay ? ` ${stats.selectedDay}` : ''})` }],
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

server.registerTool(
  'probe_quota_group',
  {
    title: 'Probe quota group',
    description: 'App-only tool to send one lightweight probe request via agy CLI and calibrate USD quota via before/after remaining_fraction delta.',
    inputSchema: {
      groupName: z.string(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async ({ groupName }) => {
    const result = await probeQuotaGroup(groupName);
    const p = result.probe;
    const text = p.ok
      ? `Calibrated ${p.groupName} via ${p.model} (probe cost $${p.probeCostUsd.toFixed(4)})`
      : `Probe failed for ${groupName}: ${p.error}`;
    return {
      content: [{ type: 'text', text }],
      structuredContent: result,
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
