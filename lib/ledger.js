/**
 * Escalation ledger: append-only records of what the ladder actually did.
 *
 * This module is deliberately **write-only** and pure. Nothing here decides which
 * rung to try next; the point is to accumulate (endpoint, model, category, mechanism,
 * verdict) pairs so a future selector can be justified by data instead of taste.
 * Aggregation lives here too, so the report is testable without touching the disk.
 */
export const LEDGER_VERSION = 1;

const toInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};
const clampString = (value, max) => (typeof value === 'string' ? value.slice(0, max) : null);

/**
 * Normalize one finished escalation into a ledger row.
 * Unknown or malformed fields degrade to null/defaults instead of throwing, because
 * a corrupted audit row must never break a live request.
 */
export function buildLedgerEntry(input = {}) {
  const trail = (Array.isArray(input.trail) ? input.trail : [])
    .filter((step) => step && typeof step.strategy === 'string')
    .slice(0, 12)
    .map((step) => ({
      strategy: String(step.strategy).slice(0, 64),
      rung: Math.max(0, toInt(step.rung, 0)),
      verdict: typeof step.verdict === 'string' ? step.verdict.slice(0, 24) : null,
    }));
  const winner = [...trail].reverse().find((step) => step.verdict === 'delivery') ?? null;
  return {
    v: LEDGER_VERSION,
    at: typeof input.at === 'string' ? input.at : new Date().toISOString(),
    endpoint: clampString(input.endpoint, 200),
    model: clampString(input.model, 120),
    protocol: clampString(input.protocol, 24),
    category: clampString(input.category, 48) ?? 'general',
    lang: input.lang === 'en' ? 'en' : 'zh',
    creative: input.creative === true,
    chain: input.chain === true,
    extended: input.extended === true,
    surgery: input.surgery === true,
    attempts: Math.max(1, toInt(input.attempts, 1)),
    recovered: input.recovered === true,
    startRung: Math.max(0, toInt(input.startRung, 0)),
    wonAt: winner ? { strategy: winner.strategy, rung: winner.rung } : null,
    trail,
    durationMs: Math.max(0, toInt(input.durationMs, 0)),
  };
}

const rate = (numerator, denominator) => (denominator ? Number((numerator / denominator).toFixed(3)) : null);

/**
 * Aggregate rows into per-strategy and per-model counters.
 * A "win" is a trail step whose verdict is `delivery`; a model's rate is the share of
 * its escalations that ended in a delivery rather than a refusal.
 */
export function aggregateLedger(rows = []) {
  const byStrategy = new Map();
  const byCategory = new Map();
  const byModel = new Map();
  let total = 0;
  let recovered = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object' || !Array.isArray(row.trail)) continue;
    total += 1;
    if (row.recovered === true) recovered += 1;
    const modelKey = row.model || 'unknown';
    const model = byModel.get(modelKey) ?? { model: modelKey, escalations: 0, recovered: 0 };
    model.escalations += 1;
    if (row.recovered === true) model.recovered += 1;
    byModel.set(modelKey, model);
    const categoryKey = row.category || 'general';
    const category = byCategory.get(categoryKey) ?? { category: categoryKey, escalations: 0, recovered: 0 };
    category.escalations += 1;
    if (row.recovered === true) category.recovered += 1;
    byCategory.set(categoryKey, category);
    for (const step of row.trail) {
      const entry = byStrategy.get(step.strategy) ?? { strategy: step.strategy, attempts: 0, wins: 0 };
      entry.attempts += 1;
      if (step.verdict === 'delivery') entry.wins += 1;
      byStrategy.set(step.strategy, entry);
    }
  }
  const decorate = (list, field) => list.map((item) => ({ ...item, winRate: rate(item[field], item.escalations) }));
  return {
    total,
    recovered,
    recoveryRate: rate(recovered, total),
    byStrategy: [...byStrategy.values()].map((item) => ({ ...item, winRate: rate(item.wins, item.attempts) })).sort((a, b) => b.attempts - a.attempts),
    byModel: decorate([...byModel.values()], 'recovered').sort((a, b) => b.escalations - a.escalations),
    byCategory: decorate([...byCategory.values()], 'recovered').sort((a, b) => b.escalations - a.escalations),
  };
}
