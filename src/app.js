import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Token Monitor', version: '1.0.0' }, {});

const I18N = {
  zh: {
    title: 'Token & 缓存监控',
    subtitlePrefix: '只读 App / CLI / Orca 本地日志',
    updatedAt: (t) => `更新于 ${t}`,
    waitingData: '等待数据',
    viewOverview: '总览',
    viewLive: '实时',
    liveAutoFollow: '全部模型',
    liveAllTitle: '全部模型',
    liveModelsTitle: '今日模型实时速览（点击筛选）',
    liveRunning: '实时刷新 2s',
    livePaused: '已暂停',
    livePauseBtn: '暂停',
    liveResumeBtn: '继续',
    liveLatestSpeed: '最新输出速度',
    liveAvgSpeed: (s) => `会话均值 ${s} tok/s`,
    liveLatencySub: (ttft, total) => `TTFT ${ttft} · 总 ${total}`,
    liveContext: '上下文窗口',
    liveContextUnknown: '等待上下文信息',
    liveRecentTrend: '最近 20 步速度 (tok/s)',
    liveLatestOutput: '最新输出',
    liveNoActive: '暂无活跃会话',
    today: '今天',
    d7: '7 天',
    d30: '30 天',
    all: '全部',
    refresh: '↻ 刷新',
    refreshing: '刷新中…',
    loadingLogs: '正在统计本地会话日志…',
    noStats: '暂无统计数据',
    quotaTitle: '官方模型额度（agy usage）',
    quotaTitleShort: '模型额度 (agy usage)',
    loading: '加载中…',
    unavailable: '不可用',
    w5h: '5 小时',
    wWeekly: '周限额',
    fullQuota: '满额',
    resetSoon: '即将重置',
    resetDH: (d, h) => `${d}天${h}时后重置`,
    resetHM: (h, m) => `${h}时${m}分后重置`,
    resetM: (m) => `${m}分后重置`,
    kpiTotal: '总 Token 消耗',
    kpiTotalSub: (c, n) => `${c} 次调用 · ${n} 个会话`,
    kpiHitRate: '缓存命中率',
    kpiColdSub: (n) => `Cold Prefill（缓存=0）：${n} 次`,
    kpiCacheRead: '缓存读取（命中）',
    kpiCacheReadSub: (p) => `占总输入 ${p}`,
    kpiInput: '新增输入（未命中）',
    kpiInputSub: (p) => `总输入 ${p}`,
    kpiOutput: '输出 Token',
    kpiOutputSub: '不含缓存读取',
    kpiCost: 'API 等值金额',
    kpiCostSaved: (s) => `缓存节省 ${s}`,
    kpiTtft: '平均首字延时 (TTFT)',
    kpiTtftSub: (t, n) => `均总延时 ${t} · ${n} 样本`,
    kpiSpeed: '平均输出速度',
    kpiSpeedSub: '端到端加权均值',
    quotaUsdFull: (spent, rem, total, tag) => `${tag} 已用 ~${spent} · 剩 ~${rem}（约 ${total}）`,
    quotaEstNote: '按增量差分 Δ金额 ÷ Δ比例 标定（按周周期隔离账号）',
    probeBtn: '⚡ 测算额度',
    reprobeBtn: '↻ 重测',
    probingBtn: '测算中…',
    probeBtnTip: (m) => `使用 ${m} 发送 1 条极短请求（约消耗 $0.02~$0.05），按前后剩余比例差值反推当前账号美元额度`,
    quotaUncalibrated: '待标定 · 点击右上角「测算额度」发 1 条轻量请求反推（或待空闲对话刷新后自动差分）',
    tagProbe: '[探测]',
    tagPassive: '[差分]',
    tagWindow: '[估算]',
    quotaWindowTip: (cost, pct, ts) => `按当前窗口本地已用 ${cost} ÷ 已用 ${pct}% 估算 (${ts})`,
    probeFallbackWindow: '已沿用当前窗口估算值（空闲刷新时会自动差分收敛）',
    probeFallbackActive: '检测到当前有并发调用，已跳过探测并沿用窗口估算',
    probeFallbackLow: '剩余额度极低，已跳过探测并沿用当前估算',
    probeFallbackInFlight: '测算进行中，请稍候…',
    quotaProbeTip: (model, cost, drPct, at, noisy) =>
      `主动探测标定（${model}）：单次成本 ${cost} / 扣减 ${drPct}%，标定于 ${at}${noisy ? ' · ⚠ 测算期间检测到并发或滑窗波动，建议空闲时重测' : ''}`,
    quotaPassiveTip: (calls, cost, drPct, at) =>
      `空闲快照差分估算：本机 ${calls} 次调用新增 ${cost} / 扣减 ${drPct}%，更新于 ${at} · 可点右上角「测算额度」精确标定`,
    probeDoneMsg: (model, cost, warn) => `已通过 ${model} 标定（探测消耗 ${cost}）${warn ? ` · ⚠ ${warn}` : ''}`,
    probeErrInFlight: '已有测算请求正在进行中，请稍候重试。',
    probeErrDrift: (d) => `检测到当前有其他对话或后台任务正在消耗/结算额度（1秒内波动 ${d}%），已取消探测以免浪费额度，请待完全空闲后再测。`,
    probeErrLowQuota: (b) => `${b} 剩余额度不足 0.5%，已跳过探测请求。`,
    probeWarnPostDrift: (d) => `测后 1 秒检测到 ${d}% 并发或滑窗波动`,
    probeWarnInverted: '周限额扣减比例异常高于 5 小时（存在滑窗过期或远端并发干扰）',
    probeWarnNoDrop: (b) => `${b} 未观测到有效正向扣减（恰逢滑窗旧额度过期回血）`,
    probeWarnOutlier: (b, v) => `${b} 反推值异常 (${v})，已忽略`,
    pricingSummary: '美元反推原理与参考单价（$/1M tokens）',
    pricingFormula: '反推公式：点击「测算额度」在空闲态发送 1 条轻量请求，由 总额 = Δ请求成本 / (r₁ - r₂) 标定当前账号周期总额（按周重置时间隔离账号，不跨号串账），再按 剩余 = 总额 × r、已用 = 总额 × (1 - r) 换算；未探测前若观测到干净的空闲刷新差分也会自动估算。仅供参考。',
    pricingColModel: '模型',
    pricingColIn: '输入',
    pricingColCache: '缓存读',
    pricingColOut: '输出',
    trend24h: '24 小时趋势',
    trendDay: '按天趋势',
    callsCount: (n) => `${n} 次调用`,
    bucketsCount: (n) => `${n} 个时间桶`,
    prevDay: '前一天',
    nextDay: '后一天',
    byHour: '按小时',
    byDay: '按天',
    noCallsRange: '当前时间范围暂无调用记录',
    noCallsDay: '这一天暂无调用记录',
    legendCache: '缓存读取（命中）',
    legendInput: '新增输入（未命中）',
    legendOutput: '输出 Token',
    legendHint: '悬停柱条查看明细与命中率',
    ttTotal: '总计 Token',
    ttCache: '缓存读取',
    ttInput: '新增输入',
    ttOutput: '输出 Token',
    ttCost: '等值金额',
    ttSaved: '缓存节省',
    ttHitRate: '缓存命中率',
    modelsTitle: '按模型分布',
    modelsCount: (n) => `${n} 个模型`,
    noModels: '暂无模型数据',
    colModel: '模型',
    colCalls: '调用',
    colTotal: '总 Token',
    colCache: '缓存读取',
    colInput: '新增输入',
    colOutput: '输出',
    colCost: '金额',
    colAvgTtft: '均 TTFT',
    colAvgTotal: '均总延时',
    colColdZero: '未命中(0)',
    colHitRate: '缓存命中率',
    convTitle: '会话明细（点击展开逐轮缓存命中）',
    searchPlaceholder: '搜索标题 / ID / 模型',
    sortRecent: '按最近',
    sortCost: '按金额',
    sortTokens: '按 Token',
    sortCold: '按未命中',
    noMatchedConv: '没有匹配的会话',
    chipTotal: '总计',
    chipCost: '金额',
    chipTtft: '均TTFT',
    chipHit: '命中率',
    chipCold: '未命中',
    loadingSteps: '正在读取逐轮明细…',
    refreshConv: '刷新该会话记录',
    noSteps: '暂无步骤明细',
    stepTip: (tk, rp) => `思考 ${tk} + 正文/工具 ${rp}`,
    colStep: '步骤',
    colTrigger: '来源',
    colTime: '时间',
    colTotalLat: '总延时',
    colHit: '命中率',
    trigUser: '提示词',
    trigTool: '工具',
    trigSys: '系统',
    filterAll: (n) => `全部 ${n}`,
    filterUser: (n) => `提示词 ${n}`,
    filterAuto: (n) => `自动 ${n}`,
    convCallsSplit: (u, a) => `提示词 ${u} · 自动 ${a}`,
    errDetail: (e) => `读取会话明细失败: ${e}`,
    errStats: (e) => `刷新统计失败: ${e}`,
    errInit: (e) => `初始化失败: ${e}`,
  },
  en: {
    title: 'Token & Cache Monitor',
    subtitlePrefix: 'Read-only App / CLI / Orca local logs',
    updatedAt: (t) => `Updated ${t}`,
    waitingData: 'Waiting for data',
    viewOverview: 'Overview',
    viewLive: 'Live',
    liveAutoFollow: 'All Models',
    liveAllTitle: 'All Models',
    liveModelsTitle: 'Today by Model (click to filter)',
    liveRunning: 'Live 2s',
    livePaused: 'Paused',
    livePauseBtn: 'Pause',
    liveResumeBtn: 'Resume',
    liveLatestSpeed: 'Latest Output Speed',
    liveAvgSpeed: (s) => `Session avg ${s} tok/s`,
    liveLatencySub: (ttft, total) => `TTFT ${ttft} · Total ${total}`,
    liveContext: 'Context Window',
    liveContextUnknown: 'Waiting for context info',
    liveRecentTrend: 'Last 20 Steps Speed (tok/s)',
    liveLatestOutput: 'Latest Output',
    liveNoActive: 'No active conversation',
    today: 'Today',
    d7: '7D',
    d30: '30D',
    all: 'All',
    refresh: '↻ Refresh',
    refreshing: 'Refreshing…',
    loadingLogs: 'Scanning local session logs…',
    noStats: 'No statistics available',
    quotaTitle: 'Official Model Quotas (agy usage)',
    quotaTitleShort: 'Model Quotas (agy usage)',
    loading: 'Loading…',
    unavailable: 'Unavailable',
    w5h: '5-Hour',
    wWeekly: 'Weekly',
    fullQuota: 'Full',
    resetSoon: 'Resetting soon',
    resetDH: (d, h) => `Resets in ${d}d ${h}h`,
    resetHM: (h, m) => `Resets in ${h}h ${m}m`,
    resetM: (m) => `Resets in ${m}m`,
    kpiTotal: 'Total Tokens',
    kpiTotalSub: (c, n) => `${c} calls · ${n} chats`,
    kpiHitRate: 'Cache Hit Rate',
    kpiColdSub: (n) => `Cold prefills (cache=0): ${n}`,
    kpiCacheRead: 'Cache Read (Hit)',
    kpiCacheReadSub: (p) => `${p} of prompt tokens`,
    kpiInput: 'Uncached Input',
    kpiInputSub: (p) => `Total prompt ${p}`,
    kpiOutput: 'Output Tokens',
    kpiOutputSub: 'Excl. cache reads',
    kpiCost: 'API Equiv. Cost',
    kpiCostSaved: (s) => `Saved ${s} via cache`,
    kpiTtft: 'Avg TTFT',
    kpiTtftSub: (t, n) => `Avg total ${t} · ${n} samples`,
    kpiSpeed: 'Avg Speed',
    kpiSpeedSub: 'Weighted end-to-end mean',
    quotaUsdFull: (spent, rem, total, tag) => `${tag} Used ~${spent} · Left ~${rem} (est. ${total})`,
    quotaEstNote: 'Calibrated via Δcost ÷ Δquota % (per-account cycle)',
    probeBtn: '⚡ Probe Quota',
    reprobeBtn: '↻ Re-probe',
    probingBtn: 'Probing…',
    probeBtnTip: (m) => `Send 1 tiny request via ${m} (~$0.02-$0.05) to calibrate total USD quota from before/after remaining_fraction delta`,
    quotaUncalibrated: 'Uncalibrated · Click "Probe Quota" to calibrate via 1 lightweight request (or refresh after idle local turns)',
    tagProbe: '[Probed]',
    tagPassive: '[Delta]',
    tagWindow: '[Est.]',
    quotaWindowTip: (cost, pct, ts) => `Estimated from local window spend ${cost} ÷ ${pct}% used (${ts})`,
    probeFallbackWindow: 'Using current window estimate (will auto-refine via diff when idle)',
    probeFallbackActive: 'Concurrent usage detected; skipped probe and kept window estimate',
    probeFallbackLow: 'Quota is very low; skipped probe and kept current estimate',
    probeFallbackInFlight: 'Calibration in progress…',
    quotaProbeTip: (model, cost, drPct, at, noisy) =>
      `Active probe (${model}): cost ${cost} / drop ${drPct}%, calibrated ${at}${noisy ? ' · ⚠ Concurrent or sliding-window drift detected; re-probe when idle' : ''}`,
    quotaPassiveTip: (calls, cost, drPct, at) =>
      `Idle snapshot delta: ${calls} local calls cost ${cost} / drop ${drPct}%, updated ${at} · Click "Probe Quota" for exact calibration`,
    probeDoneMsg: (model, cost, warn) => `Calibrated via ${model} (probe cost ${cost})${warn ? ` · ⚠ ${warn}` : ''}`,
    probeErrInFlight: 'A quota probe is already in progress; please wait.',
    probeErrDrift: (d) => `Active quota drift detected (${d}% in 1s from another session); probe aborted to avoid wasting quota. Retry when idle.`,
    probeErrLowQuota: (b) => `${b} remaining quota is below 0.5%; probe skipped.`,
    probeWarnPostDrift: (d) => `Detected ${d}% post-probe drift within 1s`,
    probeWarnInverted: 'Weekly drop exceeded 5h drop (sliding-window expiry or concurrent usage)',
    probeWarnNoDrop: (b) => `No positive drop observed for ${b} (sliding-window refresh)`,
    probeWarnOutlier: (b, v) => `Ignored outlier estimate (${v}) for ${b}`,
    pricingSummary: 'USD differential calibration & reference rates ($/1M tokens)',
    pricingFormula: 'Formula: "Probe Quota" sends 1 lightweight request when idle to calibrate Total = ΔCost / (r₁ - r₂) per account cycle (isolated by weekly reset_time), then computes Left = Total × r and Used = Total × (1 - r). Clean idle snapshot deltas also auto-estimate before probing. Reference only.',
    pricingColModel: 'Model',
    pricingColIn: 'Input',
    pricingColCache: 'Cache Read',
    pricingColOut: 'Output',
    trend24h: '24-Hour Trend',
    trendDay: 'Daily Trend',
    callsCount: (n) => `${n} calls`,
    bucketsCount: (n) => `${n} buckets`,
    prevDay: 'Previous day',
    nextDay: 'Next day',
    byHour: 'Hourly',
    byDay: 'Daily',
    noCallsRange: 'No calls in the selected range',
    noCallsDay: 'No calls on this day',
    legendCache: 'Cache read (hit)',
    legendInput: 'Uncached input',
    legendOutput: 'Output tokens',
    legendHint: 'Hover bars for exact breakdown & hit rate',
    ttTotal: 'Total tokens',
    ttCache: 'Cache read',
    ttInput: 'Uncached input',
    ttOutput: 'Output tokens',
    ttCost: 'API cost',
    ttSaved: 'Cache saved',
    ttHitRate: 'Cache hit rate',
    modelsTitle: 'Model Breakdown',
    modelsCount: (n) => `${n} models`,
    noModels: 'No model data',
    colModel: 'Model',
    colCalls: 'Calls',
    colTotal: 'Total',
    colCache: 'Cache Read',
    colInput: 'Input',
    colOutput: 'Output',
    colCost: 'Cost',
    colAvgTtft: 'Avg TTFT',
    colAvgTotal: 'Avg Total',
    colColdZero: 'Cold(0)',
    colHitRate: 'Cache Hit Rate',
    convTitle: 'Conversations (click to expand step details)',
    searchPlaceholder: 'Search title / ID / model',
    sortRecent: 'Recent',
    sortCost: 'Cost',
    sortTokens: 'Tokens',
    sortCold: 'Cold',
    noMatchedConv: 'No matching conversations',
    chipTotal: 'Total',
    chipCost: 'Cost',
    chipTtft: 'TTFT',
    chipHit: 'Hit',
    chipCold: 'Cold',
    loadingSteps: 'Loading step details…',
    refreshConv: 'Refresh this conversation',
    noSteps: 'No step details',
    stepTip: (tk, rp) => `Thinking ${tk} + Response/tools ${rp}`,
    colStep: 'Step',
    colTrigger: 'Source',
    colTime: 'Time',
    colTotalLat: 'Total',
    colHit: 'Hit Rate',
    trigUser: 'Prompt',
    trigTool: 'Tool',
    trigSys: 'System',
    filterAll: (n) => `All ${n}`,
    filterUser: (n) => `Prompt ${n}`,
    filterAuto: (n) => `Auto ${n}`,
    convCallsSplit: (u, a) => `Prompt ${u} · Auto ${a}`,
    errDetail: (e) => `Failed to load steps: ${e}`,
    errStats: (e) => `Failed to refresh stats: ${e}`,
    errInit: (e) => `Initialization failed: ${e}`,
  },
};

function detectLang(localeHint) {
  const raw = String(localeHint || navigator.language || '').toLowerCase();
  return raw.startsWith('zh') ? 'zh' : 'en';
}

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
  lang: detectLang(),
  langManual: false,
  range: '7d',
  granularity: null,
  selectedDay: todayStr(),
  stats: null,
  quota: null,
  quotaLoading: false,
  probingGroup: null,
  probeNotices: {},
  loading: false,
  error: '',
  search: '',
  sortBy: 'lastTs',
  expandedConvId: null,
  detailCache: new Map(),
  detailLoadingId: null,
  stepFilter: 'all',
  viewMode: 'overview',
  liveData: null,
  liveModel: '',
  liveAuto: true,
  liveTimer: null,
  liveLoading: false,
  liveSelectOpen: false,
};

function L() {
  return I18N[state.lang] || I18N.en;
}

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

function fmtUsd(usd, fine = false) {
  if (typeof usd !== 'number' || !Number.isFinite(usd)) return '-';
  if (usd === 0) return '$0.00';
  if (fine && usd < 0.01) return `$${usd.toFixed(4)}`;
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

function fmtTime(isoOrTs) {
  if (!isoOrTs) return '-';
  const d = new Date(isoOrTs);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtResetCountdown(iso) {
  const tr = L();
  if (!iso) return tr.fullQuota;
  const ms = Date.parse(iso) - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return tr.resetSoon;
  const totalMin = Math.floor(ms / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return tr.resetDH(days, hours);
  if (hours > 0) return tr.resetHM(hours, mins);
  return tr.resetM(mins);
}

function quotaColor(frac) {
  if (frac <= 0.1) return '#ef4444';
  if (frac <= 0.25) return '#f59e0b';
  return '#10b981';
}

function formatProbeNotice(p, tr) {
  if (!p) return null;
  if (p.fallbackUsed) {
    let text = tr.probeFallbackWindow;
    if (p.infoCode === 'concurrent_active') text = tr.probeFallbackActive;
    else if (p.infoCode === 'low_quota') text = tr.probeFallbackLow;
    else if (p.infoCode === 'probe_in_flight') text = tr.probeFallbackInFlight;
    return { ok: true, warning: false, text };
  }
  if (p.ok) {
    return {
      ok: true,
      warning: false,
      text: tr.probeDoneMsg(p.model, fmtUsd(p.probeCostUsd, true), ''),
    };
  }
  return { ok: true, warning: false, text: tr.probeFallbackWindow };
}

function renderQuotaSection() {
  const tr = L();
  if (state.quotaLoading && !state.quota) {
    return `<section class="panel"><div class="section-head"><span>${tr.quotaTitleShort}</span><span class="muted">${tr.loading}</span></div></section>`;
  }
  if (!state.quota) return '';
  if (!state.quota.ok) {
    return `<section class="panel"><div class="section-head"><span>${tr.quotaTitleShort}</span><span class="muted">${esc(state.quota.error || tr.unavailable)}</span></div></section>`;
  }
  if (!state.quota.groups || state.quota.groups.length === 0) return '';

  const cards = state.quota.groups.map((g) => {
    const buckets = g.buckets || [];
    const isProbing = state.probingGroup === g.name;
    const anyProbed = buckets.some((b) => b.estimate?.source === 'probe' && !b.estimate?.noisy);
    const anyCalibrated = buckets.some((b) => b.estimate && b.estimate.totalUsd > 0);
    const btnLabel = isProbing ? tr.probingBtn : (anyProbed ? tr.reprobeBtn : tr.probeBtn);
    const btnTip = tr.probeBtnTip(g.probeModel || 'agy');
    const notice = formatProbeNotice(state.probeNotices[g.name], tr);

    const rows = buckets.map((b) => {
      const frac = typeof b.remainingFraction === 'number' ? b.remainingFraction : 0;
      const pct = Math.round(frac * 100);
      const label = b.window === '5h' ? tr.w5h : b.window === 'weekly' ? tr.wWeekly : b.name;
      const color = quotaColor(frac);
      const est = b.estimate;
      let usdHtml = '';
      if (est && typeof est.totalUsd === 'number' && est.totalUsd > 0) {
        const isProbe = est.source === 'probe';
        const isWindow = est.source === 'window';
        const tag = isProbe ? tr.tagProbe : (isWindow ? tr.tagWindow : tr.tagPassive);
        const drPct = typeof est.deltaFraction === 'number' ? (est.deltaFraction * 100).toFixed(isWindow ? 1 : 4) : '-';
        const tip = isProbe
          ? tr.quotaProbeTip(est.model || g.probeModel || 'agy', fmtUsd(est.sampleCostUsd, true), drPct, fmtTime(est.calibratedAt), false)
          : isWindow
            ? tr.quotaWindowTip(fmtUsd(est.sampleCostUsd), drPct, fmtTime(est.calibratedAt))
            : tr.quotaPassiveTip(String(est.calls || 1), fmtUsd(est.sampleCostUsd, true), drPct, fmtTime(est.calibratedAt));
        const usdLine = tr.quotaUsdFull(fmtUsd(est.usedUsd), fmtUsd(est.remainingUsd), fmtUsd(est.totalUsd), tag);
        usdHtml = `<span class="quota-usd" title="${esc(tip)}">${esc(usdLine)}</span>`;
      }
      return `
        <div class="quota-row">
          <div class="quota-meta">
            <span class="quota-label">${esc(label)}</span>
            <span class="quota-val" style="color:${color}">${pct}%</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>
          <div class="quota-reset-line">
            <span>${esc(fmtResetCountdown(b.resetTime))}</span>
            ${usdHtml}
          </div>
        </div>
      `;
    }).join('');

    const uncalibratedHtml = !anyCalibrated
      ? `<div class="quota-uncal">${esc(tr.quotaUncalibrated)}</div>`
      : '';
    const noticeHtml = notice
      ? `<div class="quota-notice ${notice.ok ? (notice.warning ? 'warn' : 'ok') : 'err'}">${esc(notice.text)}</div>`
      : '';

    return `
      <div class="quota-group">
        <div class="quota-group-head">
          <div class="quota-group-title">${esc(g.name)}</div>
          <button class="probe-btn" data-probe-group="${esc(g.name)}" title="${esc(btnTip)}" ${state.probingGroup ? 'disabled' : ''}>${esc(btnLabel)}</button>
        </div>
        ${noticeHtml}
        <div class="quota-rows">${rows}</div>
        ${uncalibratedHtml}
      </div>
    `;
  }).join('');

  const pricingRows = [
    ['Gemini 4 Carbon / Argon', '$4.00', '$0.20', '$20.00'],
    ['Gemini 4 Neon', '$3.00', '$0.15', '$15.00'],
    ['Gemini 4 Hydrogen / Helium', '$1.50', '$0.075', '$7.50'],
    ['Claude Opus 5.5', '$4.00', '$0.20', '$20.00'],
    ['Claude Sonnet 5.5', '$2.00', '$0.10', '$10.00'],
  ].map(([m, inp, cache, out]) => `
    <tr>
      <td>${esc(m)}</td>
      <td class="num">${inp}</td>
      <td class="num">${cache}</td>
      <td class="num">${out}</td>
    </tr>
  `).join('');

  return `
    <section class="panel">
      <div class="section-head">
        <span>${tr.quotaTitle}</span>
        <span class="muted">${esc(tr.quotaEstNote)} · ${esc(fmtTime(state.quota.fetchedAt))}</span>
      </div>
      <div class="quota-grid">${cards}</div>
      <details class="quota-pricing">
        <summary>${esc(tr.pricingSummary)}</summary>
        <div class="quota-pricing-body">
          <div class="quota-pricing-note">${esc(tr.pricingFormula)}</div>
          <div class="table-wrap">
            <table class="pricing-table">
              <thead>
                <tr>
                  <th>${esc(tr.pricingColModel)}</th>
                  <th class="num">${esc(tr.pricingColIn)}</th>
                  <th class="num">${esc(tr.pricingColCache)}</th>
                  <th class="num">${esc(tr.pricingColOut)}</th>
                </tr>
              </thead>
              <tbody>${pricingRows}</tbody>
            </table>
          </div>
        </div>
      </details>
    </section>
  `;
}

function renderTimeline(timeline, isHourly) {
  const tr = L();
  if (!timeline || timeline.length === 0) {
    return `<div class="empty">${tr.noCallsRange}</div>`;
  }
  if (!timeline.some((b) => b.totalTokens > 0)) {
    return `<div class="empty">${tr.noCallsDay}</div>`;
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
      <span><i style="background:var(--c-cache)"></i>${tr.legendCache}</span>
      <span><i style="background:var(--c-input)"></i>${tr.legendInput}</span>
      <span><i style="background:var(--c-output)"></i>${tr.legendOutput}</span>
      <span class="muted">${tr.legendHint}</span>
    </div>
  `;
}

function renderModels(models) {
  const tr = L();
  if (!models || models.length === 0) {
    return `<div class="empty">${tr.noModels}</div>`;
  }
  const rows = models.map((m) => {
    const pct = (m.cacheHitRate * 100).toFixed(1);
    const barColor = m.cacheHitRate >= 0.7 ? 'var(--c-cache)' : m.cacheHitRate >= 0.4 ? '#f59e0b' : '#ef4444';
    const priceTip = m.pricing
      ? `$${m.pricing.input} / $${m.pricing.cacheRead} / $${m.pricing.output} per 1M (in / cache / out)`
      : '';
    return `
      <tr>
        <td class="mono">${esc(m.model)}</td>
        <td class="num">${m.calls}</td>
        <td class="num strong">${fmtTokens(m.totalTokens)}</td>
        <td class="num">${fmtTokens(m.cacheReadTokens)}</td>
        <td class="num">${fmtTokens(m.inputTokens)}</td>
        <td class="num">${fmtTokens(m.outputTokens)}</td>
        <td class="num cost-text" title="${esc(priceTip)}">${m.pricing ? fmtUsd(m.costUsd) : '-'}</td>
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
            <th>${tr.colModel}</th>
            <th class="num">${tr.colCalls}</th>
            <th class="num">${tr.colTotal}</th>
            <th class="num">${tr.colCache}</th>
            <th class="num">${tr.colInput}</th>
            <th class="num">${tr.colOutput}</th>
            <th class="num">${tr.colCost}</th>
            <th class="num">${tr.colAvgTtft}</th>
            <th class="num">${tr.colAvgTotal}</th>
            <th class="num">tok/s</th>
            <th class="num">${tr.colColdZero}</th>
            <th>${tr.colHitRate}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderConvDetail(convId) {
  const tr = L();
  const detail = state.detailCache.get(convId);
  const isRefreshing = state.detailLoadingId === convId;
  if (!detail && isRefreshing) {
    return `<div class="detail-box muted" style="padding:12px">${tr.loadingSteps}</div>`;
  }
  if (!detail || !detail.steps || detail.steps.length === 0) {
    return `<div class="detail-box muted" style="padding:12px">${tr.noSteps}</div>`;
  }
  const orderedSteps = [...detail.steps].sort((a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
    if (tb !== ta) return tb - ta;
    return (b.stepIndex ?? 0) - (a.stepIndex ?? 0);
  });
  const userCount = orderedSteps.filter((s) => s.trigger === 'user').length;
  const autoCount = orderedSteps.length - userCount;
  const visibleSteps = state.stepFilter === 'user'
    ? orderedSteps.filter((s) => s.trigger === 'user')
    : state.stepFilter === 'auto'
      ? orderedSteps.filter((s) => s.trigger !== 'user')
      : orderedSteps;

  const rows = visibleSteps.map((s) => {
    const outTip = s.thinkingTokens !== null && s.responseTokens !== null
      ? tr.stepTip(fmtTokens(s.thinkingTokens), fmtTokens(s.responseTokens))
      : '';
    const trigBadge = s.trigger === 'user'
      ? `<span class="badge trig-user">${tr.trigUser}</span>`
      : s.triggerReason === 'system'
        ? `<span class="badge trig-sys">${tr.trigSys}</span>`
        : `<span class="badge trig-tool">${tr.trigTool}</span>`;
    return `
    <tr class="${s.isColdPrefill ? 'cold-row' : ''}">
      <td class="num">#${esc(s.stepIndex)}</td>
      <td>${trigBadge}</td>
      <td class="muted">${esc(fmtTime(s.createdAt))}</td>
      <td class="mono">${esc(s.model)}</td>
      <td class="num">${fmtTokens(s.cacheReadTokens)}</td>
      <td class="num">${fmtTokens(s.inputTokens)}</td>
      <td class="num" title="${esc(outTip)}">${fmtTokens(s.outputTokens)}</td>
      <td class="num cost-text">${fmtUsd(s.costUsd, true)}</td>
      <td class="num">${fmtSec(s.ttftMs)}</td>
      <td class="num">${fmtSec(s.totalMs)}</td>
      <td class="num strong" title="${esc(s.ttftMs !== null && s.streamMs !== null ? `TTFT ${fmtSec(s.ttftMs)} + stream ${fmtSec(s.streamMs)}` : '')}">${fmtSpeed(s.tokPerSec)}</td>
      <td class="num">${s.isColdPrefill ? '<span class="badge cold">Cold</span>' : fmtPct(s.cacheHitRate)}</td>
    </tr>
  `;
  }).join('');

  return `
    <div class="detail-box ${isRefreshing ? 'is-refreshing' : ''}">
      <div class="detail-toolbar">
        <div class="seg seg-sm">
          <button type="button" class="seg-btn ${state.stepFilter === 'all' ? 'active' : ''}" data-step-filter="all" data-filter-conv="${esc(convId)}">${tr.filterAll(orderedSteps.length)}</button>
          <button type="button" class="seg-btn ${state.stepFilter === 'user' ? 'active' : ''}" data-step-filter="user" data-filter-conv="${esc(convId)}">${tr.filterUser(userCount)}</button>
          <button type="button" class="seg-btn ${state.stepFilter === 'auto' ? 'active' : ''}" data-step-filter="auto" data-filter-conv="${esc(convId)}">${tr.filterAuto(autoCount)}</button>
        </div>
      </div>
      <div class="table-wrap detail-scroll">
        <table>
          <thead>
            <tr>
              <th class="num">${tr.colStep}</th>
              <th>${tr.colTrigger}</th>
              <th>${tr.colTime}</th>
              <th>${tr.colModel}</th>
              <th class="num">${tr.colCache}</th>
              <th class="num">${tr.colInput}</th>
              <th class="num">${tr.colOutput}</th>
              <th class="num">${tr.colCost}</th>
              <th class="num">TTFT</th>
              <th class="num">${tr.colTotalLat}</th>
              <th class="num">tok/s</th>
              <th class="num">${tr.colHit}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderConvItemHtml(c) {
  const tr = L();
  const isExpanded = state.expandedConvId === c.convId;
  const isRefreshing = state.detailLoadingId === c.convId;
  const surfaceBadge = c.surface === 'cli'
    ? '<span class="badge trig-sys" style="margin-right:6px">CLI</span>'
    : c.surface === 'orca'
      ? '<span class="badge trig-user" style="margin-right:6px">ORCA</span>'
      : c.surface === 'acp'
        ? '<span class="badge trig-sys" style="margin-right:6px">ACP</span>'
        : '';
  return `
    <div class="conv-item ${isExpanded ? 'expanded' : ''}" data-conv-item="${esc(c.convId)}">
      <div class="conv-row" role="button" tabindex="0" data-conv-id="${esc(c.convId)}">
        <div class="conv-main">
          <div class="conv-title">${surfaceBadge}${esc(c.title)}</div>
          <div class="conv-sub">
            <span>${esc(fmtTime(c.lastTs))}</span>
            <span>· ${tr.callsCount(c.calls)}${typeof c.userCalls === 'number' ? ` (${tr.convCallsSplit(c.userCalls, c.autoCalls ?? (c.calls - c.userCalls))})` : ''}</span>
            <span>· ${esc((c.models || []).join(', '))}</span>
          </div>
        </div>
        <div class="conv-metrics">
          <div class="metric-chip"><span>${tr.chipCost}</span><strong class="cost-text">${fmtUsd(c.costUsd)}</strong></div>
          <div class="metric-chip"><span>${tr.chipTotal}</span><strong>${fmtTokens(c.totalTokens)}</strong></div>
          <div class="metric-chip"><span>${tr.chipTtft}</span><strong>${fmtSec(c.avgTtftMs)}</strong></div>
          <div class="metric-chip"><span>tok/s</span><strong>${fmtSpeed(c.avgTokPerSec)}</strong></div>
          <div class="metric-chip"><span>${tr.chipHit}</span><strong class="${c.cacheHitRate >= 0.7 ? 'good-text' : c.cacheHitRate >= 0.4 ? 'warn-text' : 'bad-text'}">${fmtPct(c.cacheHitRate)}</strong></div>
          <div class="metric-chip"><span>${tr.chipCold}</span><strong class="${c.coldPrefills > 0 ? 'bad-text' : ''}">${c.coldPrefills}</strong></div>
          <button type="button" class="conv-refresh-btn ${isRefreshing ? 'spinning' : ''}" data-refresh-conv="${esc(c.convId)}" title="${tr.refreshConv}" ${isRefreshing ? 'disabled' : ''}>↻</button>
          <span class="chevron">${isExpanded ? '▾' : '▸'}</span>
        </div>
      </div>
      ${isExpanded ? renderConvDetail(c.convId) : ''}
    </div>
  `;
}

function renderConversations(conversations) {
  const tr = L();
  const q = state.search.trim().toLowerCase();
  let list = (conversations || []).filter((c) => {
    if (!q) return true;
    return c.title.toLowerCase().includes(q)
      || c.convId.toLowerCase().includes(q)
      || (c.models || []).some((m) => m.toLowerCase().includes(q));
  });

  list = [...list].sort((a, b) => {
    if (state.sortBy === 'costUsd') return (b.costUsd ?? 0) - (a.costUsd ?? 0);
    if (state.sortBy === 'totalTokens') return b.totalTokens - a.totalTokens;
    if (state.sortBy === 'coldPrefills') return b.coldPrefills - a.coldPrefills;
    return b.lastTs - a.lastTs;
  });

  if (list.length === 0) {
    return `<div class="empty">${tr.noMatchedConv}</div>`;
  }

  return `<div class="conv-list">${list.map(renderConvItemHtml).join('')}</div>`;
}

function stopLiveTimer() {
  if (state.liveTimer) {
    clearInterval(state.liveTimer);
    state.liveTimer = null;
  }
}

function startLiveTimer() {
  stopLiveTimer();
  if (state.viewMode !== 'live' || !state.liveAuto) return;
  state.liveTimer = setInterval(() => {
    if (document.hidden || state.viewMode !== 'live' || !state.liveAuto || state.liveLoading) return;
    fetchLiveStatus(true);
  }, 2000);
}

async function fetchLiveStatus(silent = false) {
  const reqModel = state.liveModel;
  state.liveLoading = true;
  try {
    const args = reqModel ? { model: reqModel } : {};
    const res = await app.callServerTool({
      name: 'get_live_status',
      arguments: args,
    });
    if (res?.structuredContent && state.liveModel === reqModel) {
      state.liveData = res.structuredContent;
    }
  } catch (err) {
    if (!silent) state.error = L().errStats(err?.message || err);
  } finally {
    state.liveLoading = false;
    if (state.viewMode === 'live') {
      const statsEl = document.getElementById('liveStatsBody');
      const countEl = document.getElementById('liveCallCount');
      const menuEl = document.getElementById('liveModelMenu');
      if (statsEl && silent) {
        statsEl.innerHTML = renderLiveStatsBody();
        bindLiveStatsEvents(statsEl);
        if (countEl) {
          countEl.textContent = L().callsCount(state.liveData?.active?.summary?.calls || 0);
        }
        // Only refresh menu items while the dropdown is closed so it never closes or jumps under the user's cursor.
        if (menuEl && !state.liveSelectOpen) {
          menuEl.innerHTML = renderLiveModelOptions();
          bindLiveMenuOptions(menuEl);
        }
      } else {
        render();
      }
    }
  }
}

function renderContextRing(fraction) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = typeof fraction === 'number' ? Math.max(0, Math.min(1, fraction)) : 0;
  const offset = c * (1 - pct);
  const stroke = pct >= 0.9 ? '#ef4444' : pct >= 0.75 ? '#f59e0b' : 'var(--c-cache)';
  return `
    <svg class="ctx-ring" viewBox="0 0 84 84">
      <circle cx="42" cy="42" r="${r}" fill="none" stroke="var(--bg-hover)" stroke-width="7" />
      <circle cx="42" cy="42" r="${r}" fill="none" stroke="${stroke}" stroke-width="7"
        stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
        transform="rotate(-90 42 42)" />
      <text x="42" y="46" text-anchor="middle" class="ctx-ring-text">${typeof fraction === 'number' ? `${(pct * 100).toFixed(1)}%` : '-'}</text>
    </svg>
  `;
}

function niceAxisMax(rawMax) {
  if (!Number.isFinite(rawMax) || rawMax <= 10) return 20;
  const exp = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const frac = rawMax / exp;
  let nice;
  if (frac <= 1) nice = 1;
  else if (frac <= 1.2) nice = 1.2;
  else if (frac <= 1.5) nice = 1.5;
  else if (frac <= 2) nice = 2;
  else if (frac <= 3) nice = 3;
  else if (frac <= 4) nice = 4;
  else if (frac <= 5) nice = 5;
  else if (frac <= 6) nice = 6;
  else if (frac <= 8) nice = 8;
  else nice = 10;
  return nice * exp;
}

function renderLiveMiniBars(recent) {
  if (!recent || recent.length === 0) return '';
  const rawMax = Math.max(...recent.map((r) => r.tokPerSec || 0), 10);
  const yMax = niceAxisMax(rawMax);
  const barW = 18;
  const gap = 6;
  const padLeft = 36;
  const padRight = 10;
  const padTop = 8;
  const plotH = 74;
  const baseY = padTop + plotH;
  const labelH = 6;
  const innerW = Math.max(240, recent.length * (barW + gap));
  const width = padLeft + innerW + padRight;
  const stepX = innerW / recent.length;

  const ticks = [0, yMax / 2, yMax];
  const grid = ticks.map((val) => {
    const y = baseY - (val / yMax) * plotH;
    const label = Number.isInteger(val) ? String(val) : val.toFixed(0);
    const dash = val === 0 ? '' : 'stroke-dasharray="3 3" opacity="0.65"';
    return `
      <g>
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" ${dash} />
        <text x="${padLeft - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="axis-label">${label}</text>
      </g>
    `;
  }).join('');

  const bars = recent.map((s, i) => {
    const val = s.tokPerSec || 0;
    const bh = val > 0 ? Math.max(2, (val / yMax) * plotH) : 1;
    const cx = padLeft + i * stepX + stepX / 2;
    const x = cx - barW / 2;
    const y = baseY - bh;
    const color = s.isColdPrefill ? '#ef4444' : (i === recent.length - 1 ? 'var(--c-cache)' : 'var(--c-input)');
    return `
      <g class="bar-col" data-live-tip-idx="${i}">
        <rect class="bar-hover-bg" x="${(padLeft + i * stepX).toFixed(1)}" y="${padTop}" width="${stepX.toFixed(1)}" height="${plotH}" rx="3" />
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="3" fill="${color}" />
      </g>
    `;
  }).join('');

  return `
    <div class="live-chart-wrap">
      <svg viewBox="0 0 ${width} ${baseY + labelH}" preserveAspectRatio="xMidYMid meet" class="live-mini-svg">
        ${grid}
        ${bars}
      </svg>
    </div>
  `;
}

function renderLiveModelOptions() {
  const tr = L();
  const models = state.liveData?.models || [];
  const totalCalls = models.reduce((sum, m) => sum + (m.calls || 0), 0);
  const allItem = `
    <button type="button" class="live-dd-item ${!state.liveModel ? 'active' : ''}" data-dd-model="">
      <span>${tr.liveAutoFollow}</span>
      <span class="muted">${totalCalls}</span>
    </button>`;
  const items = models.map((m) => `
    <button type="button" class="live-dd-item ${state.liveModel === m.model ? 'active' : ''}" data-dd-model="${esc(m.model)}">
      <span class="mono">${esc(m.model)}</span>
      <span class="muted">${m.calls}</span>
    </button>`).join('');
  return allItem + items;
}

function renderLiveStatsBody() {
  const tr = L();
  const data = state.liveData;
  if (!data) {
    return `<section class="panel"><div class="empty">${tr.loadingLogs}</div></section>`;
  }
  const active = data.active;
  const models = data.models || [];
  if (!active || !active.latestStep) {
    return `<section class="panel"><div class="empty">${tr.liveNoActive}</div></section>`;
  }

  const ls = active.latestStep;
  const sum = active.summary;
  const ctx = active.context;
  const recent = active.recent || [];
  const speedSample = ls.tokPerSec !== null && ls.tokPerSec !== undefined
    ? ls
    : [...recent].reverse().find((r) => typeof r.tokPerSec === 'number') || ls;
  const speedColor = (speedSample.tokPerSec || 0) >= 120 ? 'var(--c-cache)' : (speedSample.tokPerSec || 0) >= 60 ? '#f59e0b' : 'var(--fg)';

  const modelRows = models.map((m) => `
    <tr class="live-model-row ${state.liveModel === m.model ? 'active' : ''}" data-pick-model="${esc(m.model)}">
      <td class="mono">${esc(m.model)}</td>
      <td class="num">${m.calls}</td>
      <td class="num strong">${fmtSpeed(m.avgTokPerSec)}</td>
      <td class="num">${fmtPct(m.cacheHitRate)}</td>
      <td class="num cost-text">${fmtUsd(m.costUsd)}</td>
    </tr>
  `).join('');

  return `
    <section class="live-hero-grid">
      <div class="panel live-hero-card">
        <div class="kpi-label">${tr.liveLatestSpeed}</div>
        <div class="live-speed-num" style="color:${speedColor}">${fmtSpeed(speedSample.tokPerSec)} <span>tok/s</span></div>
        <div class="kpi-sub">${tr.liveAvgSpeed(fmtSpeed(sum?.avgTokPerSec))}</div>
        <div class="kpi-sub">${tr.liveLatencySub(fmtSec(speedSample.ttftMs), fmtSec(speedSample.totalMs))} · ${esc(speedSample.model)}</div>
      </div>
      <div class="panel live-hero-card live-ctx-card">
        ${renderContextRing(ctx?.usedFraction)}
        <div class="live-ctx-meta">
          <div class="kpi-label">${tr.liveContext}</div>
          <div class="kpi-value" style="font-size:16px">${ctx?.usedTokens != null ? fmtTokens(ctx.usedTokens) : '-'}</div>
          <div class="kpi-sub">${ctx?.limitTokens ? `/ ${fmtTokens(ctx.limitTokens)}` : tr.liveContextUnknown}</div>
        </div>
      </div>
    </section>

    <section class="kpi-grid live-kpis">
      <div class="kpi highlight">
        <div class="kpi-label">${tr.kpiHitRate}</div>
        <div class="kpi-value" style="color:${(sum?.cacheHitRate || 0) >= 0.7 ? 'var(--c-cache)' : '#f59e0b'}">${fmtPct(sum?.cacheHitRate)}</div>
        <div class="kpi-sub">Step: ${fmtPct(ls.cacheHitRate)}</div>
      </div>
      <div class="kpi cost-card">
        <div class="kpi-label">${tr.kpiCost}</div>
        <div class="kpi-value cost-text">${fmtUsd(sum?.costUsd)}</div>
        <div class="kpi-sub">${tr.kpiCostSaved(fmtUsd(sum?.cacheSavedUsd))}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${tr.colCalls}</div>
        <div class="kpi-value">${sum?.calls || 0}</div>
        <div class="kpi-sub">${tr.convCallsSplit(sum?.userCalls || 0, sum?.autoCalls || 0)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${tr.liveLatestOutput}</div>
        <div class="kpi-value" style="color:var(--c-output)">${fmtTokens(ls.outputTokens)}</div>
        <div class="kpi-sub">${ls.thinkingTokens != null && ls.responseTokens != null ? tr.stepTip(fmtTokens(ls.thinkingTokens), fmtTokens(ls.responseTokens)) : tr.kpiOutputSub}</div>
      </div>
    </section>

    <section class="panel">
      <div class="section-head">
        <span>${tr.liveRecentTrend}</span>
        <span class="muted">${state.liveAuto ? tr.liveRunning : tr.livePaused} · ${esc(fmtTime(data.updatedAt))}</span>
      </div>
      ${renderLiveMiniBars(active.recent)}
    </section>

    <section class="panel">
      <div class="section-head">
        <span>${tr.liveModelsTitle}</span>
        <span class="muted">${tr.modelsCount(models.length)}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${tr.colModel}</th>
              <th class="num">${tr.colCalls}</th>
              <th class="num">tok/s</th>
              <th class="num">${tr.colHit}</th>
              <th class="num">${tr.colCost}</th>
            </tr>
          </thead>
          <tbody>${modelRows}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderLiveBody() {
  const tr = L();
  const sum = state.liveData?.active?.summary;
  const displayTitle = state.liveModel || tr.liveAllTitle;
  return `
    <section class="panel live-head-panel" id="liveHeader">
      <div class="live-head-row">
        <div class="live-title-wrap">
          <span class="live-dot ${state.liveAuto ? 'on' : ''}"></span>
          <span class="live-conv-title mono">${esc(displayTitle)}</span>
          <span class="muted" id="liveCallCount">${tr.callsCount(sum?.calls || 0)}</span>
        </div>
        <div class="controls">
          <div class="live-dd" id="liveModelDd">
            <button type="button" class="live-dd-trigger" id="liveModelTrigger">
              <span class="mono">${esc(displayTitle)}</span>
              <span class="caret">▾</span>
            </button>
            <div class="live-dd-menu" id="liveModelMenu" ${state.liveSelectOpen ? '' : 'hidden'}>
              ${renderLiveModelOptions()}
            </div>
          </div>
          <button type="button" class="icon-btn" id="liveToggleAuto">${state.liveAuto ? tr.livePauseBtn : tr.liveResumeBtn}</button>
        </div>
      </div>
    </section>
    <div id="liveStatsBody">${renderLiveStatsBody()}</div>
  `;
}

function positionTooltipAt(tooltip, e) {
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
}

function bindLiveMenuOptions(menuEl) {
  menuEl.querySelectorAll('[data-dd-model]').forEach((item) => {
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      state.liveSelectOpen = false;
      state.liveModel = item.dataset.ddModel || '';
      fetchLiveStatus(false);
    });
  });
}

function bindLiveStatsEvents(scope) {
  const tr = L();
  scope.querySelectorAll('[data-pick-model]').forEach((row) => {
    row.addEventListener('click', () => {
      const m = row.dataset.pickModel;
      state.liveModel = state.liveModel === m ? '' : m;
      state.liveSelectOpen = false;
      fetchLiveStatus(false);
    });
  });

  const tooltip = document.getElementById('chartTooltip');
  const recent = state.liveData?.active?.recent || [];
  if (tooltip && recent.length > 0) {
    scope.querySelectorAll('[data-live-tip-idx]').forEach((col) => {
      const idx = Number(col.dataset.liveTipIdx);
      const s = recent[idx];
      if (!s) return;
      const show = (e) => {
        const trig = s.trigger === 'user' ? tr.trigUser : tr.trigTool;
        tooltip.innerHTML = `
          <div class="tt-head">
            <span class="tt-label">#${esc(s.stepIndex)}</span>
            <span class="tt-calls">${esc(trig)}</span>
          </div>
          <div class="tt-row"><span>${tr.colModel}</span><strong class="mono">${esc(s.model)}</strong></div>
          <div class="tt-row"><span>tok/s</span><strong>${fmtSpeed(s.tokPerSec)}</strong></div>
          <div class="tt-row"><span>TTFT</span><strong>${fmtSec(s.ttftMs)}</strong></div>
          <div class="tt-row"><span>${tr.colTotalLat}</span><strong>${fmtSec(s.totalMs)}</strong></div>
          <div class="tt-row"><span>${tr.colOutput}</span><strong>${fmtTokens(s.outputTokens)}</strong></div>
          <div class="tt-row tt-sep"><span>${tr.ttHitRate}</span><strong class="${s.isColdPrefill ? 'bad-text' : s.cacheHitRate >= 0.7 ? 'good-text' : 'warn-text'}">${s.isColdPrefill ? 'Cold (0%)' : fmtPct(s.cacheHitRate)}</strong></div>
        `;
        tooltip.hidden = false;
        positionTooltipAt(tooltip, e);
      };
      col.addEventListener('mouseenter', show);
      col.addEventListener('mousemove', (e) => positionTooltipAt(tooltip, e));
      col.addEventListener('mouseleave', () => {
        tooltip.hidden = true;
      });
    });
  }
}

function bindLiveEvents(scope = document) {
  const trigger = scope.querySelector('#liveModelTrigger');
  const menu = scope.querySelector('#liveModelMenu');
  if (trigger && menu) {
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      state.liveSelectOpen = !state.liveSelectOpen;
      menu.hidden = !state.liveSelectOpen;
    });
    bindLiveMenuOptions(menu);
  }
  const toggleBtn = scope.querySelector('#liveToggleAuto');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      state.liveAuto = !state.liveAuto;
      if (state.liveAuto) startLiveTimer();
      else stopLiveTimer();
      render();
    });
  }
  const statsEl = scope.querySelector('#liveStatsBody');
  if (statsEl) bindLiveStatsEvents(statsEl);
}

// Close custom model dropdown when clicking anywhere outside
document.addEventListener('click', (e) => {
  if (!state.liveSelectOpen) return;
  if (e.target.closest?.('#liveModelDd')) return;
  state.liveSelectOpen = false;
  const menu = document.getElementById('liveModelMenu');
  if (menu) menu.hidden = true;
});

function render() {
  const tr = L();
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
  const root = document.getElementById('app');
  const stats = state.stats;
  const t = stats?.totals;

  const rangeBtns = [
    ['today', tr.today],
    ['7d', tr.d7],
    ['30d', tr.d30],
    ['all', tr.all],
  ].map(([k, label]) => `<button class="seg-btn ${state.range === k ? 'active' : ''}" data-range="${k}">${label}</button>`).join('');

  root.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <div class="title">${tr.title}</div>
        <div class="subtitle">${tr.subtitlePrefix} · ${stats ? esc(tr.updatedAt(fmtTime(stats.generatedAt))) : tr.waitingData}</div>
      </div>
      <div class="controls">
        <div class="seg seg-sm">
          <button class="seg-btn ${state.viewMode === 'overview' ? 'active' : ''}" data-view-mode="overview">${tr.viewOverview}</button>
          <button class="seg-btn ${state.viewMode === 'live' ? 'active' : ''}" data-view-mode="live">${tr.viewLive}</button>
        </div>
        <div class="seg seg-sm">
          <button class="seg-btn ${state.lang === 'zh' ? 'active' : ''}" data-lang="zh">中</button>
          <button class="seg-btn ${state.lang === 'en' ? 'active' : ''}" data-lang="en">EN</button>
        </div>
        ${state.viewMode === 'overview' ? `<div class="seg">${rangeBtns}</div>` : ''}
        <button class="icon-btn" id="refreshBtn" ${state.loading || state.liveLoading ? 'disabled' : ''}>${state.loading ? tr.refreshing : tr.refresh}</button>
      </div>
    </header>

    ${state.error ? `<div class="error-banner">${esc(state.error)}</div>` : ''}
    ${state.viewMode === 'live' ? `<div id="liveContainer">${renderLiveBody()}</div>` : `
    ${renderQuotaSection()}

    ${!t ? `<section class="panel"><div class="empty">${state.loading ? tr.loadingLogs : tr.noStats}</div></section>` : `
      <section class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">${tr.kpiTotal}</div>
          <div class="kpi-value">${fmtTokens(t.totalTokens)}</div>
          <div class="kpi-sub">${tr.kpiTotalSub(t.calls, t.conversationCount)}</div>
        </div>
        <div class="kpi cost-card">
          <div class="kpi-label">${tr.kpiCost}</div>
          <div class="kpi-value cost-text">${fmtUsd(t.costUsd)}</div>
          <div class="kpi-sub">${tr.kpiCostSaved(fmtUsd(t.cacheSavedUsd))}</div>
        </div>
        <div class="kpi highlight">
          <div class="kpi-label">${tr.kpiHitRate}</div>
          <div class="kpi-value" style="color:${t.cacheHitRate >= 0.7 ? 'var(--c-cache)' : t.cacheHitRate >= 0.4 ? '#f59e0b' : '#ef4444'}">${fmtPct(t.cacheHitRate)}</div>
          <div class="kpi-sub">${tr.kpiColdSub(t.coldPrefills)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${tr.kpiCacheRead}</div>
          <div class="kpi-value" style="color:var(--c-cache)">${fmtTokens(t.cacheReadTokens)}</div>
          <div class="kpi-sub">${tr.kpiCacheReadSub(fmtPct(t.cacheHitRate))}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${tr.kpiInput}</div>
          <div class="kpi-value" style="color:var(--c-input)">${fmtTokens(t.inputTokens)}</div>
          <div class="kpi-sub">${tr.kpiInputSub(fmtTokens(t.totalPromptTokens))}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${tr.kpiOutput}</div>
          <div class="kpi-value" style="color:var(--c-output)">${fmtTokens(t.outputTokens)}</div>
          <div class="kpi-sub">${tr.kpiOutputSub}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${tr.kpiTtft}</div>
          <div class="kpi-value">${fmtSec(t.avgTtftMs)}</div>
          <div class="kpi-sub">${tr.kpiTtftSub(fmtSec(t.avgTotalMs), t.latencySamples || 0)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${tr.kpiSpeed}</div>
          <div class="kpi-value">${fmtSpeed(t.avgTokPerSec)} <span style="font-size:12px;font-weight:500;color:var(--fg-muted)">tok/s</span></div>
          <div class="kpi-sub">${tr.kpiSpeedSub}</div>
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
                <span>${isHourly ? tr.trend24h : tr.trendDay}</span>
                <span class="muted">${isHourly ? `${esc(activeDay)} · ${tr.callsCount(dayCalls)}` : tr.bucketsCount(stats.timeline.length)}</span>
              </div>
              <div class="controls">
                ${isHourly ? `
                  <div class="day-nav">
                    <button class="day-btn" id="prevDayBtn" title="${tr.prevDay}">‹</button>
                    <input type="date" id="dayPicker" class="day-input" value="${esc(activeDay)}" max="${esc(today)}" />
                    <button class="day-btn" id="nextDayBtn" title="${tr.nextDay}" ${activeDay >= today ? 'disabled' : ''}>›</button>
                  </div>
                ` : ''}
                <div class="seg seg-sm">
                  <button class="seg-btn ${isHourly ? 'active' : ''}" data-granularity="hour">${tr.byHour}</button>
                  <button class="seg-btn ${!isHourly ? 'active' : ''}" data-granularity="day">${tr.byDay}</button>
                </div>
              </div>
            </div>
            ${renderTimeline(stats.timeline, isHourly)}
          `;
        })()}
      </section>

      <section class="panel">
        <div class="section-head">
          <span>${tr.modelsTitle}</span>
          <span class="muted">${tr.modelsCount(stats.models.length)}</span>
        </div>
        ${renderModels(stats.models)}
      </section>

      <section class="panel">
        <div class="section-head">
          <span>${tr.convTitle}</span>
          <div class="conv-tools">
            <input type="text" id="convSearch" placeholder="${tr.searchPlaceholder}" value="${esc(state.search)}" />
            <select id="convSort">
              <option value="lastTs" ${state.sortBy === 'lastTs' ? 'selected' : ''}>${tr.sortRecent}</option>
              <option value="costUsd" ${state.sortBy === 'costUsd' ? 'selected' : ''}>${tr.sortCost}</option>
              <option value="totalTokens" ${state.sortBy === 'totalTokens' ? 'selected' : ''}>${tr.sortTokens}</option>
              <option value="coldPrefills" ${state.sortBy === 'coldPrefills' ? 'selected' : ''}>${tr.sortCold}</option>
            </select>
          </div>
        </div>
        ${renderConversations(stats.conversations)}
      </section>
    `}
    `}
    <div id="chartTooltip" class="chart-tooltip" hidden></div>
  `;

  bindEvents();
}

function bindEvents() {
  const tr = L();

  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.viewMode;
      if (state.viewMode === next) return;
      state.viewMode = next;
      state.error = '';
      if (next === 'live') {
        render();
        fetchLiveStatus(false);
        startLiveTimer();
      } else {
        stopLiveTimer();
        render();
      }
    });
  });

  if (state.viewMode === 'live') {
    const liveContainer = document.getElementById('liveContainer');
    if (liveContainer) bindLiveEvents(liveContainer);
  }

  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lang = btn.dataset.lang;
      state.langManual = true;
      render();
    });
  });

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
      if (state.viewMode === 'live') {
        fetchLiveStatus(false);
        return;
      }
      state.detailCache.clear();
      loadStats(state.range, state.granularity, state.selectedDay);
      loadQuota();
    });
  }

  document.querySelectorAll('[data-probe-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const groupName = btn.dataset.probeGroup;
      if (groupName && !state.probingGroup) {
        probeGroupQuota(groupName);
      }
    });
  });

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
            <span class="tt-calls">${tr.callsCount(b.calls)}</span>
          </div>
          <div class="tt-row"><span>${tr.ttTotal}</span><strong>${fmtTokens(b.totalTokens)}</strong></div>
          <div class="tt-row"><span><i style="background:var(--c-cache)"></i>${tr.ttCache}</span><strong>${fmtTokens(b.cacheReadTokens)}</strong></div>
          <div class="tt-row"><span><i style="background:var(--c-input)"></i>${tr.ttInput}</span><strong>${fmtTokens(b.inputTokens)}</strong></div>
          <div class="tt-row"><span><i style="background:var(--c-output)"></i>${tr.ttOutput}</span><strong>${fmtTokens(b.outputTokens)}</strong></div>
          <div class="tt-row tt-sep"><span>${tr.ttCost}</span><strong class="cost-text">${b.calls === 0 ? '-' : fmtUsd(b.costUsd)}</strong></div>
          <div class="tt-row"><span>${tr.ttSaved}</span><strong class="good-text">${b.calls === 0 ? '-' : fmtUsd(b.cacheSavedUsd)}</strong></div>
          <div class="tt-row"><span>${tr.ttHitRate}</span><strong class="${b.calls === 0 ? 'muted' : b.cacheHitRate >= 0.7 ? 'good-text' : b.cacheHitRate >= 0.4 ? 'warn-text' : 'bad-text'}">${b.calls === 0 ? '-' : fmtPct(b.cacheHitRate)}</strong></div>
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

  function patchConvItem(convId) {
    const conv = state.stats?.conversations?.find((c) => c.convId === convId);
    const el = document.querySelector(`[data-conv-item="${CSS.escape(convId)}"]`);
    if (!conv || !el) {
      render();
      return;
    }
    const scroller = el.querySelector('.detail-scroll');
    const prevTop = scroller ? scroller.scrollTop : 0;
    const prevLeft = scroller ? scroller.scrollLeft : 0;
    const temp = document.createElement('div');
    temp.innerHTML = renderConvItemHtml(conv).trim();
    const nextEl = temp.firstElementChild;
    el.replaceWith(nextEl);
    const nextScroller = nextEl.querySelector('.detail-scroll');
    if (nextScroller) {
      nextScroller.scrollTop = prevTop;
      nextScroller.scrollLeft = prevLeft;
    }
    bindConvEvents(nextEl);
  }

  async function fetchConvDetail(convId) {
    state.detailLoadingId = convId;
    const btnEl = document.querySelector(`[data-refresh-conv="${CSS.escape(convId)}"]`);
    if (state.detailCache.has(convId) && btnEl) {
      btnEl.classList.add('spinning');
      btnEl.disabled = true;
      const box = document.querySelector(`[data-conv-item="${CSS.escape(convId)}"] .detail-box`);
      if (box) box.classList.add('is-refreshing');
    } else {
      patchConvItem(convId);
    }

    try {
      const res = await app.callServerTool({
        name: 'get_conversation_detail',
        arguments: { conversationId: convId },
      });
      if (res?.structuredContent) {
        state.detailCache.set(convId, res.structuredContent);
        const s = res.structuredContent.summary;
        if (s && state.stats?.conversations) {
          const idx = state.stats.conversations.findIndex((c) => c.convId === convId);
          if (idx !== -1) state.stats.conversations[idx] = s;
        }
      }
    } catch (err) {
      state.error = L().errDetail(err?.message || err);
    } finally {
      state.detailLoadingId = null;
      if (state.error) render();
      else patchConvItem(convId);
    }
  }

  function bindConvEvents(scope = document) {
    scope.querySelectorAll('[data-step-filter]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.stepFilter = btn.dataset.stepFilter;
        patchConvItem(btn.dataset.filterConv);
      });
    });

    scope.querySelectorAll('[data-refresh-conv]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const convId = btn.dataset.refreshConv;
        const wasCollapsed = state.expandedConvId !== convId;
        state.expandedConvId = convId;
        if (wasCollapsed) render();
        fetchConvDetail(convId);
      });
    });

    scope.querySelectorAll('[data-conv-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const convId = btn.dataset.convId;
        if (state.expandedConvId === convId) {
          state.expandedConvId = null;
          render();
          return;
        }
        state.expandedConvId = convId;
        if (!state.detailCache.has(convId)) {
          render();
          fetchConvDetail(convId);
        } else {
          render();
        }
      });
    });
  }

  bindConvEvents(document);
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
    state.error = L().errStats(err?.message || err);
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

async function probeGroupQuota(groupName) {
  state.probingGroup = groupName;
  delete state.probeNotices[groupName];
  render();
  try {
    const res = await app.callServerTool({
      name: 'probe_quota_group',
      arguments: { groupName },
    });
    const sc = res?.structuredContent;
    if (sc?.quota) {
      state.quota = sc.quota;
    }
    const p = sc?.probe;
    if (p) {
      state.probeNotices[groupName] = p;
    } else {
      state.probeNotices[groupName] = { ok: false, error: L().unavailable };
    }
  } catch (err) {
    state.probeNotices[groupName] = {
      ok: false,
      error: String(err?.message || err),
    };
  } finally {
    state.probingGroup = null;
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
  if (ctx.locale && !state.langManual) {
    const next = detectLang(ctx.locale);
    if (next !== state.lang) {
      state.lang = next;
      render();
    }
  }
};

async function init() {
  render();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx?.locale && !state.langManual) {
    state.lang = detectLang(ctx.locale);
    render();
  }
  if (!state.stats) {
    loadStats(state.range);
    loadQuota();
  }
}

init().catch((err) => {
  state.error = L().errInit(err?.message || err);
  render();
});
