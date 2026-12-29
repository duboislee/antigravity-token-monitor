import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';

const CONVERSATIONS_DIR =
  process.env.ANTIGRAVITY_CONVERSATIONS_DIR ||
  path.join(os.homedir(), '.gemini', 'antigravity', 'conversations');
const CONVERSATIONS_DIRS = [
  CONVERSATIONS_DIR,
  path.join(os.homedir(), '.gemini', 'antigravity-cli', 'conversations'),
  path.join(os.homedir(), '.gemini', 'antigravity-acp', 'conversations'),
];
const SUMMARIES_DB =
  process.env.ANTIGRAVITY_SUMMARIES_DB ||
  path.join(os.homedir(), '.gemini', 'antigravity', 'conversation_summaries.db');
const SUMMARIES_DBS = [
  SUMMARIES_DB,
  path.join(os.homedir(), '.gemini', 'antigravity-cli', 'conversation_summaries.db'),
  path.join(os.homedir(), '.gemini', 'antigravity-acp', 'conversation_summaries.db'),
];

// Keyed by convId -> { sig, entries, byLastStepIndex }
const dbCache = new Map();
let titlesCache = { sig: '', map: new Map() };

function readVarint(buf, i) {
  let val = 0n;
  let shift = 0n;
  while (i < buf.length) {
    const b = buf[i++];
    val |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [Number(val), i];
    shift += 7n;
    if (shift > 63n) return [0, buf.length];
  }
  return [Number(val), i];
}

function parseFields(buf, start = 0, end = buf.length) {
  const fields = [];
  let i = start;
  while (i < end) {
    const [tag, ni] = readVarint(buf, i);
    if (ni === i) break;
    i = ni;
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (wt === 0) {
      const [val, next] = readVarint(buf, i);
      fields.push({ fn, wt, val });
      i = next;
    } else if (wt === 1) {
      i += 8;
    } else if (wt === 2) {
      const [len, next] = readVarint(buf, i);
      i = next;
      if (i + len > end) break;
      fields.push({ fn, wt, start: i, end: i + len });
      i += len;
    } else if (wt === 5) {
      i += 4;
    } else {
      break;
    }
  }
  return fields;
}

function readDurationMs(buf, start, end) {
  let seconds = 0;
  let nanos = 0;
  for (const f of parseFields(buf, start, end)) {
    if (f.fn === 1 && f.wt === 0) seconds = f.val;
    else if (f.fn === 2 && f.wt === 0) nanos = f.val;
  }
  if (seconds === 0 && nanos === 0) return null;
  return seconds * 1000 + nanos / 1e6;
}

function parseGenMetadataBlob(buf) {
  const top = parseFields(buf);
  const f1 = top.find((f) => f.fn === 1 && f.wt === 2);
  if (!f1) return null;

  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let thinkingTokens = 0;
  let responseTokens = 0;
  let ttftMs = null;
  let streamMs = null;
  let lastStepIndex = null;
  let modelLabel = '';
  let modelName = '';
  let contextUsedTokens = null;
  let contextLimitTokens = null;

  for (const f of parseFields(buf, f1.start, f1.end)) {
    if (f.fn === 4 && f.wt === 2) {
      for (const u of parseFields(buf, f.start, f.end)) {
        if (u.wt !== 0) continue;
        if (u.fn === 2) inputTokens = u.val;
        else if (u.fn === 3) outputTokens = u.val;
        else if (u.fn === 5) cacheReadTokens = u.val;
        else if (u.fn === 9) thinkingTokens = u.val;
        else if (u.fn === 10) responseTokens = u.val;
      }
    } else if (f.fn === 9 && f.wt === 2) {
      for (const sub of parseFields(buf, f.start, f.end)) {
        if (sub.fn === 10 && sub.wt === 2) {
          for (const ctx of parseFields(buf, sub.start, sub.end)) {
            if (ctx.wt !== 0) continue;
            if (ctx.fn === 1) contextUsedTokens = ctx.val;
            else if (ctx.fn === 4) contextLimitTokens = ctx.val;
          }
        }
      }
    } else if (f.fn === 11 && f.wt === 2) {
      ttftMs = readDurationMs(buf, f.start, f.end);
    } else if (f.fn === 12 && f.wt === 2) {
      streamMs = readDurationMs(buf, f.start, f.end);
    } else if (f.fn === 19 && f.wt === 2) {
      modelName = buf.subarray(f.start, f.end).toString('utf8');
    } else if (f.fn === 21 && f.wt === 2) {
      modelLabel = buf.subarray(f.start, f.end).toString('utf8');
    } else if (f.fn === 20 && f.wt === 2) {
      let key = '';
      let val = '';
      for (const kv of parseFields(buf, f.start, f.end)) {
        if (kv.fn === 1 && kv.wt === 2) key = buf.subarray(kv.start, kv.end).toString('utf8');
        else if (kv.fn === 2 && kv.wt === 2) val = buf.subarray(kv.start, kv.end).toString('utf8');
      }
      if (key === 'last_step_index') {
        const parsed = Number.parseInt(val, 10);
        if (Number.isFinite(parsed)) lastStepIndex = parsed;
      }
    }
  }

  const totalMs = ttftMs !== null && streamMs !== null ? ttftMs + streamMs : (ttftMs ?? streamMs);
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    thinkingTokens,
    responseTokens,
    ttftMs,
    streamMs,
    totalMs,
    lastStepIndex,
    modelName,
    modelLabel,
    contextUsedTokens,
    contextLimitTokens,
  };
}

function getFileSig(filePath) {
  let sig = '';
  for (const suffix of ['', '-wal']) {
    const p = filePath + suffix;
    try {
      const s = fs.statSync(p);
      sig += `${s.mtimeMs}:${s.size}|`;
    } catch {
      sig += '0:0|';
    }
  }
  return sig;
}

export function loadGenMetrics(convId, preferredRoot = null) {
  let dbPath = null;
  if (preferredRoot) {
    const candidate = path.join(preferredRoot, 'conversations', `${convId}.db`);
    if (fs.existsSync(candidate)) dbPath = candidate;
  }
  if (!dbPath) {
    for (const dir of CONVERSATIONS_DIRS) {
      const candidate = path.join(dir, `${convId}.db`);
      if (fs.existsSync(candidate)) {
        dbPath = candidate;
        break;
      }
    }
  }
  if (!dbPath) return null;

  const sig = getFileSig(dbPath);
  const cached = dbCache.get(convId);
  if (cached && cached.sig === sig) return cached;

  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx').all();
    const entries = [];
    const byLastStepIndex = new Map();

    for (const row of rows) {
      if (!row.data) continue;
      const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
      const parsed = parseGenMetadataBlob(buf);
      if (!parsed) continue;
      entries.push(parsed);
      if (parsed.lastStepIndex !== null) {
        byLastStepIndex.set(parsed.lastStepIndex, parsed);
      }
    }

    const result = { sig, entries, byLastStepIndex };
    dbCache.set(convId, result);
    return result;
  } catch {
    return null;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close errors on read-only handle
      }
    }
  }
}

export function pruneGenMetricsCache(liveIds) {
  for (const key of dbCache.keys()) {
    if (!liveIds.has(key)) dbCache.delete(key);
  }
}

const rootTitlesCache = new Map();

export function loadConversationTitleFromRoot(rootDir, convId) {
  if (!rootDir || !convId) return '';
  const dbPath = path.join(rootDir, 'conversation_summaries.db');
  if (!fs.existsSync(dbPath)) return '';
  const sig = getFileSig(dbPath);
  const cached = rootTitlesCache.get(dbPath);
  if (cached && cached.sig === sig) return cached.map.get(convId) || '';

  const map = new Map();
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db.prepare('SELECT conversation_id, title, agent_name FROM conversation_summaries').all();
    for (const r of rows) {
      if (!r.conversation_id) continue;
      const t = (r.title || '').trim();
      const agent = (r.agent_name || '').trim();
      if (t) map.set(r.conversation_id, t);
      else if (agent) map.set(r.conversation_id, agent);
    }
  } catch {
    // skip unreadable summaries db
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close errors on read-only handle
      }
    }
  }
  rootTitlesCache.set(dbPath, { sig, map });
  return map.get(convId) || '';
}

export function loadConversationTitles() {
  const existingDbs = SUMMARIES_DBS.filter((p) => fs.existsSync(p));
  if (existingDbs.length === 0) return new Map();
  const sig = existingDbs.map((p) => `${p}=>${getFileSig(p)}`).join('||');
  if (titlesCache.sig === sig && titlesCache.map.size > 0) return titlesCache.map;

  const map = new Map();
  for (const dbPath of existingDbs) {
    let db;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
      const rows = db.prepare('SELECT conversation_id, title, agent_name FROM conversation_summaries').all();
      for (const r of rows) {
        if (!r.conversation_id || map.has(r.conversation_id)) continue;
        const t = (r.title || '').trim();
        const agent = (r.agent_name || '').trim();
        if (t) map.set(r.conversation_id, t);
        else if (agent) map.set(r.conversation_id, agent);
      }
    } catch {
      // skip unreadable summaries db
    } finally {
      if (db) {
        try {
          db.close();
        } catch {
          // ignore close errors on read-only handle
        }
      }
    }
  }
  titlesCache = { sig, map };
  return map;
}
