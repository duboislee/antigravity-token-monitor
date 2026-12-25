// Official API list pricing (USD per 1,000,000 tokens).
// Sources:
// - Google Gemini API / Cloud Platform API standard global rates (cache read = 0.05x input)
// - Anthropic Claude API standard rates (cache read = 0.05x input)

export const PRICING_RULES = [
  {
    match: (m) =>
      m.includes('gemini-4-carbon') ||
      m.includes('gemini-carbon') ||
      m.includes('gemini-4-argon') ||
      m.includes('gemini-argon') ||
      (m.includes('orchestrator') && !m.includes('neon')),
    label: 'Gemini 4 Carbon / Argon',
    group: 'gemini',
    input: 4.0,
    cacheRead: 0.2,
    output: 20.0,
  },
  {
    match: (m) => m.includes('gemini-4-neon') || m.includes('gemini-neon') || m.includes('orchestrator-neon'),
    label: 'Gemini 4 Neon',
    group: 'gemini',
    input: 3.0,
    cacheRead: 0.15,
    output: 15.0,
  },
  {
    match: (m) =>
      m.includes('gemini-4-hydrogen') ||
      m.includes('gemini-hydrogen') ||
      m.includes('gemini-4-helium') ||
      m.includes('gemini-helium'),
    label: 'Gemini 4 Hydrogen / Helium',
    group: 'gemini',
    input: 1.5,
    cacheRead: 0.075,
    output: 7.5,
  },
  {
    match: (m) => m.includes('claude-opus-5-5') || m.includes('claude-opus-5.5'),
    label: 'Claude Opus 5.5',
    group: '3p',
    input: 4.0,
    cacheRead: 0.2,
    output: 20.0,
  },
  {
    match: (m) => m.includes('claude-sonnet-5-5') || m.includes('claude-sonnet-5.5'),
    label: 'Claude Sonnet 5.5',
    group: '3p',
    input: 2.0,
    cacheRead: 0.1,
    output: 10.0,
  },
];

export function getModelPricing(model) {
  if (!model || typeof model !== 'string') return null;
  const lower = model.toLowerCase();
  for (const rule of PRICING_RULES) {
    if (rule.match(lower)) return rule;
  }
  return null;
}

export function getQuotaGroupKey(groupName) {
  const lower = String(groupName || '').toLowerCase();
  if (lower.includes('gemini')) return 'gemini';
  if (lower.includes('claude') || lower.includes('gpt')) return '3p';
  return null;
}

export function computeStepCost(model, inputTokens, cacheReadTokens, outputTokens) {
  const rule = getModelPricing(model);
  if (!rule) return { costUsd: null, cacheSavedUsd: null, group: null, pricing: null };

  const inCost = (inputTokens / 1_000_000) * rule.input;
  const cacheCost = (cacheReadTokens / 1_000_000) * rule.cacheRead;
  const outCost = (outputTokens / 1_000_000) * rule.output;
  const costUsd = inCost + cacheCost + outCost;
  const cacheSavedUsd = (cacheReadTokens / 1_000_000) * (rule.input - rule.cacheRead);
  return { costUsd, cacheSavedUsd, group: rule.group, pricing: rule };
}
