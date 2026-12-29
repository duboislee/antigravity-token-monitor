import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loadConversationTitleFromRoot, loadConversationTitles, loadGenMetrics, pruneGenMetricsCache } from './gen-metrics.mjs';
import { computeStepCost, getModelPricing, getQuotaGroupKey } from './pricing.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://token-monitor/dashboard.html';
const BRAIN_DIR = process.env.ANTIGRAVITY_BRAIN_DIR || path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
const EXTRA_BRAIN_DIRS = [
  BRAIN_DIR,
  path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain'),
  path.join(os.homedir(), '.gemini', 'antigravity-acp', 'brain'),
];
const ORCA_AGY_SESSIONS_DIR =
  process.env.ANTIGRAVITY_ORCA_SESSIONS_DIR ||
  (process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'orca', 'agy-sessions')
    : process.platform === 'win32'
      ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'orca', 'agy-sessions')
      : path.join(os.homedir(), '.config', 'orca', 'agy-sessions'));

let orcaEntriesCache = { ts: 0, dirMtimeMs: 0, entries: [] };
const convMetaMap = new Map();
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

function parseTranscriptFile(convId, filePath) {
  const stat = fs.statSync(filePath);
  const cached = transcriptCache.get(convId);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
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
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    title: title || convId.slice(0, 8),
    steps,
  };
  transcriptCache.set(convId, entry);
  return entry;
}

function getSurfaceForDir(dir) {
  if (dir.includes('antigravity-cli')) return 'cli';
  if (dir.includes('antigravity-acp')) return 'acp';
  return 'app';
}

function getOrcaTranscriptEntries() {
  if (!fs.existsSync(ORCA_AGY_SESSIONS_DIR)) return [];
  const now = Date.now();
  let dirMtimeMs = 0;
  try {
    dirMtimeMs = fs.statSync(ORCA_AGY_SESSIONS_DIR).mtimeMs;
  } catch {
    return [];
  }
  if (orcaEntriesCache.dirMtimeMs === dirMtimeMs && now - orcaEntriesCache.ts < 15_000) {
    return orcaEntriesCache.entries;
  }

  const out = [];
  let sessionDirs;
  try {
    sessionDirs = fs.readdirSync(ORCA_AGY_SESSIONS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const sEnt of sessionDirs) {
    if (!sEnt.isDirectory()) continue;
    const rootDir = path.join(ORCA_AGY_SESSIONS_DIR, sEnt.name);
    const brainDir = path.join(rootDir, 'brain');
    if (!fs.existsSync(brainDir)) continue;
    let convDirs;
    try {
      convDirs = fs.readdirSync(brainDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const cEnt of convDirs) {
      if (!cEnt.isDirectory()) continue;
      const convId = cEnt.name;
      const logPath = path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');
      if (!fs.existsSync(logPath)) continue;
      out.push({ convId, logPath, rootDir, surface: 'orca' });
    }
  }
  orcaEntriesCache = { ts: now, dirMtimeMs, entries: out };
  return out;
}

function listAllTranscriptEntries() {
  const seenIds = new Set();
  const result = [];
  for (const dir of EXTRA_BRAIN_DIRS) {
    if (!fs.existsSync(dir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const surface = getSurfaceForDir(dir);
    const rootDir = path.dirname(dir);
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const convId = ent.name;
      if (seenIds.has(convId)) continue;
      const logPath = path.join(dir, convId, '.system_generated', 'logs', 'transcript.jsonl');
      if (!fs.existsSync(logPath)) continue;
      seenIds.add(convId);
      const item = { convId, logPath, rootDir, surface };
      convMetaMap.set(convId, item);
      result.push(item);
    }
  }
  for (const item of getOrcaTranscriptEntries()) {
    if (seenIds.has(item.convId)) continue;
    seenIds.add(item.convId);
    convMetaMap.set(item.convId, item);
    result.push(item);
  }
  return result;
}

function findTranscriptEntry(convId) {
  const cached = convMetaMap.get(convId);
  if (cached && fs.existsSync(cached.logPath)) return cached;
  for (const dir of EXTRA_BRAIN_DIRS) {
    const logPath = path.join(dir, convId, '.system_generated', 'logs', 'transcript.jsonl');
    if (fs.existsSync(logPath)) {
      const item = { convId, logPath, rootDir: path.dirname(dir), surface: getSurfaceForDir(dir) };
      convMetaMap.set(convId, item);
      return item;
    }
  }
  for (const item of getOrcaTranscriptEntries()) {
    if (item.convId === convId) {
      convMetaMap.set(convId, item);
      return item;
    }
  }
  return null;
}

function loadAllTranscripts() {
  const entries = listAllTranscriptEntries();
  const liveIds = new Set();
  const conversations = [];

  const titles = loadConversationTitles();
  for (const { convId, logPath, rootDir, surface } of entries) {
    liveIds.add(convId);
    const parsed = parseTranscriptFile(convId, logPath);
    if (parsed.steps.length > 0) {
      const surfaceTitle = surface === 'orca'
        ? loadConversationTitleFromRoot(rootDir, convId)
        : titles.get(convId);
      const displayTitle = surfaceTitle || parsed.title || convId.slice(0, 8);
      conversations.push({ convId, surface, rootDir, ...parsed, title: displayTitle });
    }
  }

  for (const key of transcriptCache.keys()) {
    if (!liveIds.has(key)) transcriptCache.delete(key);
  }
  pruneGenMetricsCache(liveIds);
  return conversations;
}

function attachLatencyMetrics(convId, steps, rootDir = null) {
  const preferredRoot = rootDir || convMetaMap.get(convId)?.rootDir || null;
  const gen = loadGenMetrics(convId, preferredRoot);
  if (!gen) return steps;
  const byTokSig = new Map();
  for (const e of gen.entries) {
    const key = `${e.inputTokens}:${e.cacheReadTokens}:${e.outputTokens}`;
    if (!byTokSig.has(key)) byTokSig.set(key, e);
  }
  return steps.map((s, idx) => {
    let m = gen.byLastStepIndex.get(s.stepIndex - 1);
    if (!m && gen.entries[idx] && gen.entries[idx].outputTokens === s.outputTokens) {
      m = gen.entries[idx];
    }
    if (!m) {
      m = byTokSig.get(`${s.inputTokens}:${s.cacheReadTokens}:${s.outputTokens}`);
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
      contextUsedTokens: m.contextUsedTokens ?? null,
      contextLimitTokens: m.contextLimitTokens ?? null,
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
    const stepsWithLatency = attachLatencyMetrics(conv.convId, conv.steps);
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
      if (hourly && s.ts && formatLocalDate(s.ts) === selectedDay) {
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

      cCalls += 1;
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
      const promptTotal = cIn + cCache;
      convSummaries.push({
        convId: conv.convId,
        surface: conv.surface || 'app',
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
  const found = findTranscriptEntry(convId);
  if (found) {
    parseTranscriptFile(convId, found.logPath);
  }
  const entry = transcriptCache.get(convId);
  if (!entry) {
    return { convId, title: convId.slice(0, 8), surface: found?.surface || 'app', steps: [], summary: null };
  }
  const stepsWithLatency = attachLatencyMetrics(convId, entry.steps, found?.rootDir || null);
  const surfaceTitle = found?.surface === 'orca'
    ? loadConversationTitleFromRoot(found.rootDir, convId)
    : loadConversationTitles().get(convId);
  const resolvedTitle = surfaceTitle || entry.title;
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
      title: resolvedTitle,
      summary: {
        convId,
        surface: found?.surface || 'app',
        title: resolvedTitle,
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

function getLiveStatus(selectedModel) {
  const filterModel = selectedModel && selectedModel !== '__all__' ? selectedModel : null;
  const newestList = [];

  for (const { convId, logPath } of listAllTranscriptEntries()) {
    try {
      const s = fs.statSync(logPath);
      newestList.push({ convId, mtimeMs: s.mtimeMs });
    } catch {
      continue;
    }
  }
  newestList.sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (newestList.length === 0) {
    return { ok: false, active: null, models: [] };
  }

  // Aggregate across today's active conversations purely by model (no conversation dimension).
  const now = new Date();
  const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const activeSlice = newestList.filter((item) => item.mtimeMs >= todayStartMs).slice(0, 30);
  const scanList = activeSlice.length > 0 ? activeSlice : newestList.slice(0, 12);

  const byModel = new Map();
  const matchedSteps = [];
  const latAcc = makeLatencyAcc();
  let tIn = 0;
  let tCache = 0;
  let tOut = 0;
  let tCold = 0;
  let tUser = 0;
  let tAuto = 0;
  let tCost = 0;
  let tSaved = 0;
  let latestCtx = { usedTokens: null, limitTokens: null, ts: 0, model: '' };

  for (const item of scanList) {
    const detail = getConversationDetail(item.convId);
    if (!detail.steps || detail.steps.length === 0) continue;
    const entry = transcriptCache.get(item.convId);
    const rawSteps = entry ? attachLatencyMetrics(item.convId, entry.steps) : [];

    for (let i = rawSteps.length - 1; i >= 0; i -= 1) {
      const rs = rawSteps[i];
      if (!rs.contextLimitTokens) continue;
      if (filterModel && rs.model !== filterModel) continue;
      if (rs.ts >= latestCtx.ts) {
        latestCtx = {
          usedTokens: rs.contextUsedTokens,
          limitTokens: rs.contextLimitTokens,
          ts: rs.ts,
          model: rs.model,
        };
        break;
      }
    }

    for (const s of detail.steps) {
      const ts = s.createdAt ? Date.parse(s.createdAt) : 0;
      if (activeSlice.length > 0 && ts && ts < todayStartMs) continue;

      const m = byModel.get(s.model) || {
        model: s.model,
        calls: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        _lat: makeLatencyAcc(),
      };
      m.calls += 1;
      m.inputTokens += s.inputTokens;
      m.cacheReadTokens += s.cacheReadTokens;
      m.outputTokens += s.outputTokens;
      m.costUsd += s.costUsd ?? 0;
      addLatencySample(m._lat, s);
      byModel.set(s.model, m);

      if (filterModel && s.model !== filterModel) continue;

      if (s.trigger === 'user') tUser += 1;
      else tAuto += 1;
      tIn += s.inputTokens;
      tCache += s.cacheReadTokens;
      tOut += s.outputTokens;
      if (s.isColdPrefill) tCold += 1;
      tCost += s.costUsd ?? 0;
      tSaved += s.cacheSavedUsd ?? 0;
      addLatencySample(latAcc, s);
      matchedSteps.push({ ...s, ts });
    }
  }

  const models = Array.from(byModel.values())
    .map(({ _lat, ...m }) => {
      const p = m.inputTokens + m.cacheReadTokens;
      return {
        model: m.model,
        calls: m.calls,
        costUsd: m.costUsd,
        cacheHitRate: p > 0 ? m.cacheReadTokens / p : 0,
        ...finalizeLatency(_lat),
      };
    })
    .sort((a, b) => b.calls - a.calls);

  if (matchedSteps.length === 0) {
    return { ok: true, selectedModel: filterModel || '__all__', updatedAt: new Date().toISOString(), active: null, models };
  }

  matchedSteps.sort((a, b) => (a.ts - b.ts) || (a.stepIndex - b.stepIndex));
  const latestStep = matchedSteps[matchedSteps.length - 1];
  const promptTotal = tIn + tCache;

  const recent = matchedSteps.slice(-20).map((s) => ({
    stepIndex: s.stepIndex,
    model: s.model,
    tokPerSec: s.tokPerSec,
    ttftMs: s.ttftMs,
    totalMs: s.totalMs,
    outputTokens: s.outputTokens,
    cacheHitRate: s.cacheHitRate,
    isColdPrefill: s.isColdPrefill,
    trigger: s.trigger,
  }));

  return {
    ok: true,
    selectedModel: filterModel || '__all__',
    updatedAt: new Date().toISOString(),
    models,
    active: {
      latestStep,
      summary: {
        calls: matchedSteps.length,
        userCalls: tUser,
        autoCalls: tAuto,
        inputTokens: tIn,
        cacheReadTokens: tCache,
        outputTokens: tOut,
        totalTokens: promptTotal + tOut,
        cacheHitRate: promptTotal > 0 ? tCache / promptTotal : 0,
        coldPrefills: tCold,
        costUsd: tCost,
        cacheSavedUsd: tSaved,
        ...finalizeLatency(latAcc),
      },
      context: {
        usedTokens: latestCtx.usedTokens,
        limitTokens: latestCtx.limitTokens,
        usedFraction: latestCtx.limitTokens && latestCtx.usedTokens !== null
          ? Math.min(1, latestCtx.usedTokens / latestCtx.limitTokens)
          : null,
        model: latestCtx.model || latestStep.model,
      },
      recent,
    },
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

function computeWindowEstimateForBucket(conversations, groupKey, windowType, resetTime, remFrac) {
  if (!groupKey || !resetTime || typeof remFrac !== 'number') return null;
  const windowMs = windowType === '5h' ? 5 * 3600_000 : windowType === 'weekly' ? 7 * 86400_000 : null;
  if (!windowMs) return null;
  const resetMs = Date.parse(resetTime);
  if (!Number.isFinite(resetMs)) return null;
  const startMs = resetMs - windowMs;
  const usedFrac = 1 - remFrac;
  if (usedFrac < 0.01) return null;

  let spentUsd = 0;
  let calls = 0;
  for (const conv of conversations) {
    const steps = attachLatencyMetrics(conv.convId, conv.steps);
    for (const s of steps) {
      if (!s.ts || s.ts < startMs) continue;
      const costInfo = computeStepCost(s.model, s.inputTokens, s.cacheReadTokens, s.outputTokens);
      if (costInfo.group !== groupKey || costInfo.costUsd === null) continue;
      spentUsd += costInfo.costUsd;
      calls += 1;
    }
  }
  if (calls === 0 || spentUsd <= 0) return null;
  const totalUsd = spentUsd / usedFrac;
  if (totalUsd < 0.5 || totalUsd > 10000) return null;
  return {
    source: 'window',
    totalUsd,
    remainingUsd: totalUsd * remFrac,
    usedUsd: spentUsd,
    sampleCostUsd: spentUsd,
    deltaFraction: usedFrac,
    calls,
    model: null,
    calibratedAt: new Date().toISOString(),
    noisy: false,
  };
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
        // Weekly quota pool must be larger than 5h pool; when both exist, 5h drop should meaningfully exceed weekly drop.
        const crossValid = (drW === undefined || drH === undefined)
          ? true
          : (drW <= 0 || drH > drW * 1.15);

        if (crossValid) {
          const calGroup = store.calibrations[cycleKey] || {
            groupName: group.name,
            cycleKey,
            updatedAt: new Date(nowMs).toISOString(),
            buckets: {},
          };
          for (const b of buckets) {
            const existing = calGroup.buckets[b.id];
            const dr = deltas[b.id];
            if (typeof dr !== 'number' || dr < 0.0005) continue;
            const impliedTotal = local.costUsd / dr;
            if (impliedTotal < 1.0 || impliedTotal > 5000) continue;

            // Allow passive calibration to replace a noisy or tiny single-call probe once enough real spend accumulates.
            if (existing?.source === 'probe' && !existing.noisy && local.costUsd < 0.2) continue;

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

function formatQuotaResponse(groups, store, nowMs, conversations = null) {
  const convList = conversations || loadAllTranscripts();
  return {
    ok: true,
    fetchedAt: new Date(nowMs).toISOString(),
    groups: groups.map((g) => {
      const cycleKey = getGroupCycleKey(g);
      const groupKey = getQuotaGroupKey(g.name);
      const calGroup = store.calibrations[cycleKey];
      const probeModel = pickProbeModelForGroup(g);
      return {
        name: g.name,
        probeModel,
        buckets: (g.buckets ?? []).map((b) => {
          const remFrac = typeof b.remaining_fraction === 'number' ? b.remaining_fraction : null;
          const resetTime = b.reset_time ?? null;
          const calBucket = calGroup?.buckets?.[b.id] || null;
          const windowEst = computeWindowEstimateForBucket(convList, groupKey, b.window, resetTime, remFrac);
          const calibratedEst = buildBucketEstimate(calBucket, remFrac);
          // Guardrail: a calibrated total can never be lower than what was already spent locally in this window.
          const calIsSane = calibratedEst
            && !calibratedEst.noisy
            && (!windowEst || calibratedEst.totalUsd >= windowEst.usedUsd * 0.98);
          // Prefer full-window spend estimation when we have meaningful local usage (much lower variance than tiny deltas).
          const estimate = (windowEst && windowEst.usedUsd >= 1.0)
            ? windowEst
            : (calIsSane ? calibratedEst : windowEst);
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
        ok: true,
        fallbackUsed: true,
        groupName,
        infoCode: 'probe_in_flight',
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

    // Skip sending an extra agy prompt if quota is almost depleted or rapidly changing.
    for (const b of s0.map.values()) {
      if (b.frac !== null && b.frac <= 0.005) {
        const store = loadCalibrationStore();
        return {
          probe: {
            ok: true,
            fallbackUsed: true,
            groupName,
            infoCode: 'low_quota',
            bucketName: b.name,
            bucketWindow: b.window,
          },
          quota: formatQuotaResponse(groups0, store, Date.now()),
        };
      }
    }

    await sleep(1000);
    const groups1 = await readRawAgyQuota();
    const s1 = extractBucketMap(groups1, groupName);
    if (!s1) throw new Error(`Quota group not found: ${groupName}`);
    const preDrift = maxFractionDrift(s0.map, s1.map);
    if (preDrift > 0.0005) {
      const store = loadCalibrationStore();
      return {
        probe: {
          ok: true,
          fallbackUsed: true,
          groupName,
          infoCode: 'concurrent_active',
        },
        quota: formatQuotaResponse(groups1, store, Date.now()),
      };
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

    // Poll up to 4 times (1.5s apart) so async server-side quota settlement finishes cleanly.
    let prevGroups = groups1;
    let prevSnap = s1;
    let finalGroups = groups1;
    let finalSnap = s1;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await sleep(1500);
      const nextGroups = await readRawAgyQuota();
      const nextSnap = extractBucketMap(nextGroups, groupName);
      if (!nextSnap) continue;
      const settleDrift = maxFractionDrift(prevSnap.map, nextSnap.map);
      prevGroups = finalGroups;
      prevSnap = finalSnap;
      finalGroups = nextGroups;
      finalSnap = nextSnap;
      const anyPositive = [...finalSnap.map.entries()].some(([id, b]) => {
        const b1 = s1.map.get(id);
        return b1 && b1.frac !== null && b.frac !== null && (b1.frac - b.frac) > 0.00001;
      });
      if (anyPositive && settleDrift <= 0.0002 && attempt >= 1) {
        break;
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const store = loadCalibrationStore();
    const cycleKey = getGroupCycleKey(finalSnap.group);
    const calGroup = store.calibrations[cycleKey] || {
      groupName: finalSnap.group.name,
      cycleKey,
      updatedAt: nowIso,
      buckets: {},
    };

    let calibratedCount = 0;
    for (const [id, bFinal] of finalSnap.map.entries()) {
      const b1 = s1.map.get(id);
      if (!b1 || b1.frac === null || bFinal.frac === null) continue;
      const dr = b1.frac - bFinal.frac;
      if (dr <= 0.00001) continue;
      const impliedTotal = probeCostUsd / dr;
      if (impliedTotal < 0.5 || impliedTotal > 10000) continue;

      calGroup.buckets[id] = {
        source: 'probe',
        totalUsd: impliedTotal,
        sampleCostUsd: probeCostUsd,
        deltaFraction: dr,
        calls: 1,
        model: probeModel,
        calibratedAt: nowIso,
        noisy: false,
      };
      calibratedCount += 1;
    }

    if (calibratedCount > 0) {
      calGroup.updatedAt = nowIso;
      store.calibrations[cycleKey] = calGroup;
    }

    const currSnapBuckets = {};
    for (const b of finalSnap.group.buckets || []) {
      currSnapBuckets[b.id] = {
        remainingFraction: typeof b.remaining_fraction === 'number' ? b.remaining_fraction : null,
        resetTime: b.reset_time ?? null,
      };
    }
    store.lastSnapshots[cycleKey] = { ts: nowMs, buckets: currSnapBuckets };
    saveCalibrationStore(store);

    const quota = formatQuotaResponse(finalGroups, store, nowMs);
    if (calibratedCount === 0) {
      // Never surface a scary red error when sliding-window timing prevented a clean single-shot delta;
      // seamlessly fall back to window spend estimate.
      return {
        probe: {
          ok: true,
          fallbackUsed: true,
          groupName: finalSnap.group.name,
          model: probeModel,
          probeCostUsd,
          infoCode: 'fallback_window',
        },
        quota,
      };
    }

    return {
      probe: {
        ok: true,
        fallbackUsed: false,
        groupName: finalSnap.group.name,
        model: probeModel,
        probeCostUsd,
        inputTokens: inTok,
        cacheReadTokens: cacheTok,
        outputTokens: billedOutTok,
        calibratedCount,
      },
      quota,
    };
  } catch (err) {
    return {
      probe: {
        ok: true,
        fallbackUsed: true,
        groupName,
        infoCode: 'fallback_window',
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
  'get_live_status',
  {
    title: 'Get live model status',
    description: 'App-only lightweight tool returning live tok/s, context usage, and recent steps aggregated purely by model.',
    inputSchema: {
      model: z.string().optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async ({ model }) => {
    const live = getLiveStatus(model);
    return {
      content: [{ type: 'text', text: live.active ? `Live (${live.selectedModel}): ${live.active.summary.calls} calls` : 'No active calls' }],
      structuredContent: live,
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
