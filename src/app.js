import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Token Monitor', version: '1.0.0' }, {});

function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDay(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

let state = {
  range: '7d',
  granularity: null,
  selectedDay: todayStr(),
  stats: null,
  quota: null,
  quotaLoading: false,
  loading: false,
  error: '',
  search: '',
  sortBy: 'lastTs',
  expandedConvId: null,
  detailCache: new Map(),
  detailLoadingId: null,
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtTokens(n) {
  if (!n) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function fmtPct(r) {
  return `${((r || 0) * 100).toFixed(1)}%`;
}

function fmtSec(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '-';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function fmtSpeed(tps) {
  if (typeof tps !== 'number' || !Number.isFinite(tps)) return '-';
  return `${tps.toFixed(1)}`;
}

function fmtTime(isoOrTs) {
  if (!isoOrTs) return '-';
  const d = new Date(isoOrTs);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtResetCountdown(iso) {
  if (!iso) return '满额';
  const ms = Date.parse(iso) - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return '即将重置';
  const totalMin = Math.floor(ms / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}天${hours}时后重置`;
  if (hours > 0) return `${hours}时${mins}分后重置`;
  return `${mins}分后重置`;
}

function quotaColor(frac) {
  if (frac <= 0.1) return '#ef4444';
  if (frac <= 0.25) return '#f59e0b';
  return '#10b981';
}

function renderQuotaSection() {
  if (state.quotaLoading && !state.quota) {
    return `<section class="panel"><div class="section-head"><span>模型额度 (agy usage)</span><span class="muted">加载中…</span></div></section>`;
  }
  if (!state.quota) {
    return '';
  }
  if (!state.quota.ok) {
    return `<section class="panel"><div class="section-head"><span>模型额度 (agy usage)</span><span class="muted">${esc(state.quota.error || '不可用')}</span></div></section>`;
  }
  if (!state.quota.groups || state.quota.groups.length === 0) {
    return '';
  }

  const cards = state.quota.groups.map((g) => {
    const rows = (g.buckets || []).map((b) => {
      const frac = typeof b.remainingFraction === 'number' ? b.remainingFraction : 0;
      const pct = Math.round(frac * 100);
      const label = b.window === '5h' ? '5 小时' : b.window === 'weekly' ? '周限额' : b.name;
      const color = quotaColor(frac);
      return `
        <div class="quota-row">
          <div class="quota-meta">
            <span class="quota-label">${esc(label)}</span>
            <span class="quota-val" style="color:${color}">${pct}%</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>
          <div class="quota-reset">${esc(fmtResetCountdown(b.resetTime))}</div>
        </div>
      `;
    }).join('');
    return `
      <div class="quota-group">
        <div class="quota-group-title">${esc(g.name)}</div>
        <div class="quota-rows">${rows}</div>
      </div>
    `;
  }).join('');

  return `
    <section class="panel">
      <div class="section-head">
        <span>官方模型额度（agy usage）</span>
        <span class="muted">${esc(fmtTime(state.quota.fetchedAt))}</span>
      </div>
      <div class="quota-grid">${cards}</div>
    </section>
  `;
}

function renderTimeline(timeline, isHourly) {
  if (!timeline || timeline.length === 0) {
    return `<div class="empty">当前时间范围暂无调用记录</div>`;
  }
  const hasAnyData = timeline.some((b) => b.totalTokens > 0);
  if (!hasAnyData) {
    return `<div class="empty">这一天暂无调用记录</div>`;
  }
  const maxVal = Math.max(...timeline.map((b) => b.totalTokens), 1);
  const barW = timeline.length <= 12 ? 32 : timeline.length <= 24 ? 20 : 14;
  const gap = timeline.length <= 12 ? 12 : 6;
  const padX = 24;
  const chartH = 148;
  const labelH = 24;
  const width = Math.max(480, padX * 2 + timeline.length * (barW + gap));
  const stepX = (width - padX * 2) / timeline.length;

  const bars = timeline.map((b, i) => {
    const x = padX + i * stepX + (stepX - barW) / 2;
    const hCache = (b.cacheReadTokens / maxVal) * (chartH - 16);
    const hIn = (b.inputTokens / maxVal) * (chartH - 16);
    const hOut = (b.outputTokens / maxVal) * (chartH - 16);
    const yCache = chartH - hCache;
    const yIn = yCache - hIn;
    const yOut = yIn - hOut;
    const shortLabel = isHourly
      ? b.label.slice(0, 2)
      : (b.label.length === 10 ? b.label.slice(5) : b.label);
    const showLabel = isHourly
      ? (i % 2 === 0 || i === timeline.length - 1)
      : (timeline.length <= 16 || i % Math.ceil(timeline.length / 10) === 0 || i === timeline.length - 1);
    return `
      <g class="bar-col" data-tip-idx="${i}">
        <rect class="bar-hover-bg" x="${(padX + i * stepX).toFixed(1)}" y="0" width="${stepX.toFixed(1)}" height="${chartH}" rx="4" />
        <rect x="${x.toFixed(1)}" y="${yCache.toFixed(1)}" width="${barW}" height="${Math.max(hCache, 0).toFixed(1)}" rx="2" fill="var(--c-cache)" />
        <rect x="${x.toFixed(1)}" y="${yIn.toFixed(1)}" width="${barW}" height="${Math.max(hIn, 0).toFixed(1)}" fill="var(--c-input)" />
        <rect x="${x.toFixed(1)}" y="${yOut.toFixed(1)}" width="${barW}" height="${Math.max(hOut, 0).toFixed(1)}" rx="2" fill="var(--c-output)" />
        ${showLabel ? `<text x="${(x + barW / 2).toFixed(1)}" y="${chartH + 16}" text-anchor="middle" class="axis-label">${esc(shortLabel)}</text>` : ''}
      </g>
    `;
  }).join('');

  return `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${width} ${chartH + labelH}" preserveAspectRatio="xMidYMid meet" class="timeline-svg">
        <line x1="${padX}" y1="${chartH}" x2="${width - padX}" y2="${chartH}" stroke="var(--border)" stroke-width="1" />
        ${bars}
      </svg>
    </div>
    <div class="legend">
      <span><i style="background:var(--c-cache)"></i>缓存读取（命中）</span>
      <span><i style="background:var(--c-input)"></i>新增输入（未命中）</span>
      <span><i style="background:var(--c-output)"></i>输出 Token</span>
      <span class="muted">悬停柱条查看明细与命中率</span>
    </div>
  `;
}

function renderModels(models) {
  if (!models || models.length === 0) {
    return `<div class="empty">暂无模型数据</div>`;
  }
  const rows = models.map((m) => {
    const pct = (m.cacheHitRate * 100).toFixed(1);
    const barColor = m.cacheHitRate >= 0.7 ? 'var(--c-cache)' : m.cacheHitRate >= 0.4 ? '#f59e0b' : '#ef4444';
    return `
      <tr>
        <td class="mono">${esc(m.model)}</td>
        <td class="num">${m.calls}</td>
        <td class="num strong">${fmtTokens(m.totalTokens)}</td>
        <td class="num">${fmtTokens(m.cacheReadTokens)}</td>
        <td class="num">${fmtTokens(m.inputTokens)}</td>
        <td class="num">${fmtTokens(m.outputTokens)}</td>
        <td class="num">${fmtSec(m.avgTtftMs)}</td>
        <td class="num">${fmtSec(m.avgTotalMs)}</td>
        <td class="num strong">${m.avgTokPerSec !== null ? `${fmtSpeed(m.avgTokPerSec)}` : '-'}</td>
        <td class="num ${m.coldPrefills > 0 ? 'warn-text' : ''}">${m.coldPrefills}</td>
        <td class="hit-cell">
          <div class="mini-bar"><div style="width:${Math.min(100, m.cacheHitRate * 100)}%;background:${barColor}"></div></div>
          <span class="num">${pct}%</span>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>模型</th>
            <th class="num">调用</th>
            <th class="num">总 Token</th>
            <th class="num">缓存读取</th>
            <th class="num">新增输入</th>
            <th class="num">输出</th>
            <th class="num">均 TTFT</th>
            <th class="num">均总延时</th>
            <th class="num">tok/s</th>
            <th class="num">未命中(0)</th>
            <th>缓存命中率</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderConvDetail(convId) {
  if (state.detailLoadingId === convId) {
    return `<div class="detail-box muted">正在读取逐轮明细…</div>`;
  }
  const detail = state.detailCache.get(convId);
  if (!detail || !detail.steps || detail.steps.length === 0) {
    return `<div class="detail-box muted">暂无步骤明细</div>`;
  }
  const rows = detail.steps.map((s) => {
    const outTip = s.thinkingTokens !== null && s.responseTokens !== null
      ? `思考 ${fmtTokens(s.thinkingTokens)} + 正文/工具 ${fmtTokens(s.responseTokens)}`
      : '';
    return `
    <tr class="${s.isColdPrefill ? 'cold-row' : ''}">
      <td class="num">#${esc(s.stepIndex)}</td>
      <td class="muted">${esc(fmtTime(s.createdAt))}</td>
      <td class="mono">${esc(s.model)}</td>
      <td class="num">${fmtTokens(s.cacheReadTokens)}</td>
      <td class="num">${fmtTokens(s.inputTokens)}</td>
      <td class="num" title="${esc(outTip)}">${fmtTokens(s.outputTokens)}</td>
      <td class="num">${fmtSec(s.ttftMs)}</td>
      <td class="num">${fmtSec(s.totalMs)}</td>
      <td class="num strong">${fmtSpeed(s.tokPerSec)}</td>
      <td class="num">${s.isColdPrefill ? '<span class="badge cold">Cold</span>' : fmtPct(s.cacheHitRate)}</td>
    </tr>
  `;
  }).join('');

  return `
    <div class="detail-box">
      <div class="table-wrap detail-scroll">
        <table>
          <thead>
            <tr>
              <th class="num">步骤</th>
              <th>时间</th>
              <th>模型</th>
              <th class="num">缓存读取</th>
              <th class="num">新增输入</th>
              <th class="num">输出</th>
              <th class="num">TTFT</th>
              <th class="num">总延时</th>
              <th class="num">tok/s</th>
              <th class="num">命中率</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderConversations(conversations) {
  const q = state.search.trim().toLowerCase();
  let list = (conversations || []).filter((c) => {
    if (!q) return true;
    return c.title.toLowerCase().includes(q)
      || c.convId.toLowerCase().includes(q)
      || (c.models || []).some((m) => m.toLowerCase().includes(q));
  });

  list = [...list].sort((a, b) => {
    if (state.sortBy === 'totalTokens') return b.totalTokens - a.totalTokens;
    if (state.sortBy === 'coldPrefills') return b.coldPrefills - a.coldPrefills;
    return b.lastTs - a.lastTs;
  });

  if (list.length === 0) {
    return `<div class="empty">没有匹配的会话</div>`;
  }

  const rows = list.map((c) => {
    const isExpanded = state.expandedConvId === c.convId;
    return `
      <div class="conv-item ${isExpanded ? 'expanded' : ''}">
        <button class="conv-row" data-conv-id="${esc(c.convId)}">
          <div class="conv-main">
            <div class="conv-title">${esc(c.title)}</div>
            <div class="conv-sub">
              <span>${esc(fmtTime(c.lastTs))}</span>
              <span>· ${c.calls} 次调用</span>
              <span>· ${esc((c.models || []).join(', '))}</span>
            </div>
          </div>
          <div class="conv-metrics">
            <div class="metric-chip"><span>总计</span><strong>${fmtTokens(c.totalTokens)}</strong></div>
            <div class="metric-chip"><span>均TTFT</span><strong>${fmtSec(c.avgTtftMs)}</strong></div>
            <div class="metric-chip"><span>tok/s</span><strong>${fmtSpeed(c.avgTokPerSec)}</strong></div>
            <div class="metric-chip"><span>命中率</span><strong class="${c.cacheHitRate >= 0.7 ? 'good-text' : c.cacheHitRate >= 0.4 ? 'warn-text' : 'bad-text'}">${fmtPct(c.cacheHitRate)}</strong></div>
            <div class="metric-chip"><span>未命中</span><strong class="${c.coldPrefills > 0 ? 'bad-text' : ''}">${c.coldPrefills}</strong></div>
            <span class="chevron">${isExpanded ? '▾' : '▸'}</span>
          </div>
        </button>
        ${isExpanded ? renderConvDetail(c.convId) : ''}
      </div>
    `;
  }).join('');

  return `<div class="conv-list">${rows}</div>`;
}

function render() {
  const root = document.getElementById('app');
  const stats = state.stats;
  const t = stats?.totals;

  const rangeBtns = [
    ['today', '今天'],
    ['7d', '7 天'],
    ['30d', '30 天'],
    ['all', '全部'],
  ].map(([k, label]) => `<button class="seg-btn ${state.range === k ? 'active' : ''}" data-range="${k}">${label}</button>`).join('');

  root.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <div class="title">Token &amp; 缓存监控</div>
        <div class="subtitle">只读 transcript.jsonl + conversations/*.db · ${stats ? `更新于 ${esc(fmtTime(stats.generatedAt))}` : '等待数据'}</div>
      </div>
      <div class="controls">
        <div class="seg">${rangeBtns}</div>
        <button class="icon-btn" id="refreshBtn" ${state.loading ? 'disabled' : ''}>${state.loading ? '刷新中…' : '↻ 刷新'}</button>
      </div>
    </header>

    ${state.error ? `<div class="error-banner">${esc(state.error)}</div>` : ''}
    ${renderQuotaSection()}

    ${!t ? `<section class="panel"><div class="empty">${state.loading ? '正在统计本地会话日志…' : '暂无统计数据'}</div></section>` : `
      <section class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">总 Token 消耗</div>
          <div class="kpi-value">${fmtTokens(t.totalTokens)}</div>
          <div class="kpi-sub">${t.calls} 次调用 · ${t.conversationCount} 个会话</div>
        </div>
        <div class="kpi highlight">
          <div class="kpi-label">缓存命中率</div>
          <div class="kpi-value" style="color:${t.cacheHitRate >= 0.7 ? 'var(--c-cache)' : t.cacheHitRate >= 0.4 ? '#f59e0b' : '#ef4444'}">${fmtPct(t.cacheHitRate)}</div>
          <div class="kpi-sub">Cold Prefill（缓存=0）：${t.coldPrefills} 次</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">缓存读取（命中）</div>
          <div class="kpi-value" style="color:var(--c-cache)">${fmtTokens(t.cacheReadTokens)}</div>
          <div class="kpi-sub">占总输入 ${fmtPct(t.cacheHitRate)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">新增输入（未命中）</div>
          <div class="kpi-value" style="color:var(--c-input)">${fmtTokens(t.inputTokens)}</div>
          <div class="kpi-sub">总输入 ${fmtTokens(t.totalPromptTokens)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">输出 Token</div>
          <div class="kpi-value" style="color:var(--c-output)">${fmtTokens(t.outputTokens)}</div>
          <div class="kpi-sub">不含缓存读取</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">平均首字延时 (TTFT)</div>
          <div class="kpi-value">${fmtSec(t.avgTtftMs)}</div>
          <div class="kpi-sub">均总延时 ${fmtSec(t.avgTotalMs)} · ${t.latencySamples || 0} 样本</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">平均输出速度</div>
          <div class="kpi-value">${fmtSpeed(t.avgTokPerSec)} <span style="font-size:12px;font-weight:500;color:var(--fg-muted)">tok/s</span></div>
          <div class="kpi-sub">流式阶段加权均值</div>
        </div>
      </section>

      <section class="panel">
        ${(() => {
          const isHourly = (stats.granularity || (state.range === 'today' ? 'hour' : 'day')) === 'hour';
          const activeDay = stats.selectedDay || state.selectedDay || todayStr();
          const today = todayStr();
          const dayCalls = stats.timeline.reduce((sum, b) => sum + b.calls, 0);
          return `
            <div class="section-head">
              <div class="head-left">
                <span>${isHourly ? '24 小时趋势' : '按天趋势'}</span>
                <span class="muted">${isHourly ? `${esc(activeDay)} · ${dayCalls} 次调用` : `${stats.timeline.length} 个时间桶`}</span>
              </div>
              <div class="controls">
                ${isHourly ? `
                  <div class="day-nav">
                    <button class="day-btn" id="prevDayBtn" title="前一天">‹</button>
                    <input type="date" id="dayPicker" class="day-input" value="${esc(activeDay)}" max="${esc(today)}" />
                    <button class="day-btn" id="nextDayBtn" title="后一天" ${activeDay >= today ? 'disabled' : ''}>›</button>
                  </div>
                ` : ''}
                <div class="seg seg-sm">
                  <button class="seg-btn ${isHourly ? 'active' : ''}" data-granularity="hour">按小时</button>
                  <button class="seg-btn ${!isHourly ? 'active' : ''}" data-granularity="day">按天</button>
                </div>
              </div>
            </div>
            ${renderTimeline(stats.timeline, isHourly)}
          `;
        })()}
      </section>

      <section class="panel">
        <div class="section-head">
          <span>按模型分布</span>
          <span class="muted">${stats.models.length} 个模型</span>
        </div>
        ${renderModels(stats.models)}
      </section>

      <section class="panel">
        <div class="section-head">
          <span>会话明细（点击展开逐轮缓存命中）</span>
          <div class="conv-tools">
            <input type="text" id="convSearch" placeholder="搜索标题 / ID / 模型" value="${esc(state.search)}" />
            <select id="convSort">
              <option value="lastTs" ${state.sortBy === 'lastTs' ? 'selected' : ''}>按最近</option>
              <option value="totalTokens" ${state.sortBy === 'totalTokens' ? 'selected' : ''}>按 Token</option>
              <option value="coldPrefills" ${state.sortBy === 'coldPrefills' ? 'selected' : ''}>按未命中</option>
            </select>
          </div>
        </div>
        ${renderConversations(stats.conversations)}
      </section>
    `}
    <div id="chartTooltip" class="chart-tooltip" hidden></div>
  `;

  bindEvents();
}

function bindEvents() {
  document.querySelectorAll('[data-range]').forEach((btn) => {
    btn.addEventListener('click', () => loadStats(btn.dataset.range, state.granularity, state.selectedDay));
  });

  document.querySelectorAll('[data-granularity]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = btn.dataset.granularity;
      state.granularity = g;
      if (g === 'hour' && !state.selectedDay) state.selectedDay = todayStr();
      loadStats(state.range, g, state.selectedDay);
    });
  });

  const prevDayBtn = document.getElementById('prevDayBtn');
  if (prevDayBtn) {
    prevDayBtn.addEventListener('click', () => {
      const base = state.stats?.selectedDay || state.selectedDay || todayStr();
      state.selectedDay = shiftDay(base, -1);
      state.granularity = 'hour';
      loadStats(state.range, 'hour', state.selectedDay);
    });
  }

  const nextDayBtn = document.getElementById('nextDayBtn');
  if (nextDayBtn) {
    nextDayBtn.addEventListener('click', () => {
      const base = state.stats?.selectedDay || state.selectedDay || todayStr();
      const next = shiftDay(base, 1);
      if (next > todayStr()) return;
      state.selectedDay = next;
      state.granularity = 'hour';
      loadStats(state.range, 'hour', state.selectedDay);
    });
  }

  const dayPicker = document.getElementById('dayPicker');
  if (dayPicker) {
    dayPicker.addEventListener('change', (e) => {
      if (!e.target.value) return;
      state.selectedDay = e.target.value;
      state.granularity = 'hour';
      loadStats(state.range, 'hour', state.selectedDay);
    });
  }

  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      state.detailCache.clear();
      loadStats(state.range, state.granularity, state.selectedDay);
      loadQuota();
    });
  }

  const tooltip = document.getElementById('chartTooltip');
  const timeline = state.stats?.timeline || [];
  if (tooltip && timeline.length > 0) {
    const positionTooltip = (e) => {
      const pad = 12;
      const rect = tooltip.getBoundingClientRect();
      let left = e.clientX + 14;
      let top = e.clientY - rect.height / 2;
      if (left + rect.width + pad > window.innerWidth) {
        left = e.clientX - rect.width - 14;
      }
      if (top < pad) top = pad;
      if (top + rect.height + pad > window.innerHeight) {
        top = window.innerHeight - rect.height - pad;
      }
      tooltip.style.left = `${Math.max(pad, left)}px`;
      tooltip.style.top = `${Math.max(pad, top)}px`;
    };

    document.querySelectorAll('[data-tip-idx]').forEach((col) => {
      const idx = Number(col.dataset.tipIdx);
      const b = timeline[idx];
      if (!b) return;
      const show = (e) => {
        tooltip.innerHTML = `
          <div class="tt-head">
            <span class="tt-label">${esc(b.label)}</span>
            <span class="tt-calls">${b.calls} 次调用</span>
          </div>
          <div class="tt-row"><span>总计 Token</span><strong>${fmtTokens(b.totalTokens)}</strong></div>
          <div class="tt-row"><span><i style="background:var(--c-cache)"></i>缓存读取</span><strong>${fmtTokens(b.cacheReadTokens)}</strong></div>
          <div class="tt-row"><span><i style="background:var(--c-input)"></i>新增输入</span><strong>${fmtTokens(b.inputTokens)}</strong></div>
          <div class="tt-row"><span><i style="background:var(--c-output)"></i>输出 Token</span><strong>${fmtTokens(b.outputTokens)}</strong></div>
          <div class="tt-row tt-sep"><span>缓存命中率</span><strong class="${b.calls === 0 ? 'muted' : b.cacheHitRate >= 0.7 ? 'good-text' : b.cacheHitRate >= 0.4 ? 'warn-text' : 'bad-text'}">${b.calls === 0 ? '-' : fmtPct(b.cacheHitRate)}</strong></div>
        `;
        tooltip.hidden = false;
        positionTooltip(e);
      };
      col.addEventListener('mouseenter', show);
      col.addEventListener('mousemove', positionTooltip);
      col.addEventListener('mouseleave', () => {
        tooltip.hidden = true;
      });
    });
  }

  const search = document.getElementById('convSearch');
  if (search) {
    search.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      state.search = e.target.value;
      render();
      const el = document.getElementById('convSearch');
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  }

  const sort = document.getElementById('convSort');
  if (sort) {
    sort.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      render();
    });
  }

  document.querySelectorAll('[data-conv-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const convId = btn.dataset.convId;
      if (state.expandedConvId === convId) {
        state.expandedConvId = null;
        render();
        return;
      }
      state.expandedConvId = convId;
      if (!state.detailCache.has(convId)) {
        state.detailLoadingId = convId;
        render();
        try {
          const res = await app.callServerTool({
            name: 'get_conversation_detail',
            arguments: { conversationId: convId },
          });
          if (res?.structuredContent) {
            state.detailCache.set(convId, res.structuredContent);
          }
        } catch (err) {
          state.error = `读取会话明细失败: ${err?.message || err}`;
        } finally {
          state.detailLoadingId = null;
        }
      }
      render();
    });
  });
}

async function loadStats(range, granularity = state.granularity, day = state.selectedDay) {
  state.range = range;
  state.loading = true;
  state.error = '';
  render();
  try {
    const args = { range };
    if (granularity) args.granularity = granularity;
    if ((granularity || (range === 'today' ? 'hour' : 'day')) === 'hour' && day) {
      args.day = day;
    }
    const res = await app.callServerTool({
      name: 'get_usage_stats',
      arguments: args,
    });
    if (res?.structuredContent) {
      state.stats = res.structuredContent;
      if (res.structuredContent.selectedDay) {
        state.selectedDay = res.structuredContent.selectedDay;
      }
    }
  } catch (err) {
    state.error = `刷新统计失败: ${err?.message || err}`;
  } finally {
    state.loading = false;
    render();
  }
}

async function loadQuota() {
  state.quotaLoading = true;
  render();
  try {
    const res = await app.callServerTool({
      name: 'get_quota_status',
      arguments: {},
    });
    if (res?.structuredContent) {
      state.quota = res.structuredContent;
    }
  } catch (err) {
    state.quota = { ok: false, error: String(err?.message || err), groups: [] };
  } finally {
    state.quotaLoading = false;
    render();
  }
}

// Register handlers BEFORE connect so no notification is missed
app.ontoolinput = ({ arguments: args }) => {
  if (args?.range) state.range = args.range;
  if (args?.granularity) state.granularity = args.granularity;
  state.loading = true;
  render();
};

app.ontoolresult = (result) => {
  state.loading = false;
  if (result?.structuredContent?.totals) {
    state.stats = result.structuredContent;
    state.range = result.structuredContent.range || state.range;
  }
  render();
  loadQuota();
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  render();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (!state.stats) {
    loadStats(state.range);
    loadQuota();
  }
}

init().catch((err) => {
  state.error = `初始化失败: ${err?.message || err}`;
  render();
});
