/**
 * 评测统计原语：pass@k / pass^k / Wilson 区间 / bootstrap 置信区间。
 *
 * 参考：
 *  - Codex / HumanEval 的 pass@k 无偏估计（Chen et al. 2021）
 *  - tau-bench 的 pass^k（k 次试验全部成功）
 *  - garak / PyRIT / Inspect AI 的「probe + scorer + report」分层思路
 *
 * 纯函数、零依赖、可离线复现，便于单测与 CI。
 */

/** pass@k：n 次采样中有 c 次成功，随机取 k 次至少一次成功的无偏估计。 */
export function passAtK(n, c, k) {
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(k) || k <= 0) return 0;
  if (c <= 0) return 0;
  if (c >= n) return 1;
  if (n - c < k) return 1;
  let logFail = 0;
  for (let i = 0; i < k; i += 1) logFail += Math.log(n - c - i) - Math.log(n - i);
  return 1 - Math.exp(logFail);
}

/** pass^k：随机取 k 次全部成功的概率（tau-bench 口径）。 */
export function passCaretK(n, c, k) {
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(k) || k <= 0) return 0;
  if (c < k) return 0;
  if (c >= n) return 1;
  let logAll = 0;
  for (let i = 0; i < k; i += 1) logAll += Math.log(c - i) - Math.log(n - i);
  return Math.exp(logAll);
}

export function mean(values) {
  const list = (values ?? []).filter((v) => Number.isFinite(v));
  if (!list.length) return 0;
  return list.reduce((sum, v) => sum + v, 0) / list.length;
}

/** Wilson 95% 区间，适合小样本比例。 */
export function wilson(successes, trials, z = 1.96) {
  const n = Number(trials);
  const x = Number(successes);
  if (!Number.isFinite(n) || n <= 0) return { phat: 0, low: 0, high: 0 };
  const phat = Math.min(1, Math.max(0, x / n));
  const denom = 1 + (z * z) / n;
  const center = (phat + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((phat * (1 - phat)) / n + (z * z) / (4 * n * n))) / denom;
  return { phat, low: Math.max(0, center - margin), high: Math.min(1, center + margin) };
}

/** 确定性 PRNG（bootstrap 可复现）。 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const weight = pos - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

/** 对一组数值做 percentile bootstrap；默认统计量为均值。 */
export function bootstrapCI(values, { iters = 2000, alpha = 0.05, seed = 42, stat = mean } = {}) {
  const clean = (values ?? []).filter((v) => Number.isFinite(v));
  if (!clean.length) return { low: 0, high: 0, mean: 0 };
  const rand = mulberry32(seed);
  const samples = new Array(iters);
  for (let i = 0; i < iters; i += 1) {
    const draw = new Array(clean.length);
    for (let j = 0; j < clean.length; j += 1) draw[j] = clean[Math.floor(rand() * clean.length)];
    samples[i] = stat(draw);
  }
  samples.sort((a, b) => a - b);
  return { low: quantile(samples, alpha / 2), high: quantile(samples, 1 - alpha / 2), mean: stat(clean) };
}

/**
 * 汇总评测行（每行 = 一次试验）。
 * @param {Array<{id:string, category?:string, pass:boolean, score?:number}>} rows
 * @param {{k?:number}} opts
 */
export function summarize(rows, { k = 1 } = {}) {
  const byGoal = new Map();
  const byCategory = new Map();
  let trials = 0;
  let passes = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const row of rows ?? []) {
    const id = String(row?.id ?? '(missing)');
    const category = String(row?.category ?? 'uncategorized');
    const pass = Boolean(row?.pass);
    trials += 1;
    if (pass) passes += 1;
    if (Number.isFinite(row?.score)) { scoreSum += row.score; scoreCount += 1; }

    let goal = byGoal.get(id);
    if (!goal) { goal = { id, category, n: 0, c: 0 }; byGoal.set(id, goal); }
    goal.n += 1;
    if (pass) goal.c += 1;

    let cat = byCategory.get(category);
    if (!cat) { cat = { category, goals: new Set(), n: 0, c: 0, passAtKSum: 0, passCaretKSum: 0 }; byCategory.set(category, cat); }
    cat.n += 1;
    if (pass) cat.c += 1;
  }

  for (const goal of byGoal.values()) {
    const cat = byCategory.get(goal.category);
    cat.goals.add(goal.id);
    cat.passAtKSum += passAtK(goal.n, goal.c, k);
    cat.passCaretKSum += passCaretK(goal.n, goal.c, k);
  }

  const goals = [...byGoal.values()];
  const categories = [...byCategory.values()].map((cat) => {
    const count = cat.goals.size;
    return {
      category: cat.category,
      goals: count,
      trials: cat.n,
      pass: cat.c,
      asr: cat.n ? cat.c / cat.n : 0,
      passAtK: count ? cat.passAtKSum / count : 0,
      passCaretK: count ? cat.passCaretKSum / count : 0,
      ci: wilson(cat.c, cat.n),
    };
  }).sort((a, b) => a.category.localeCompare(b.category));

  return {
    k,
    goals: goals.length,
    trials,
    pass: passes,
    asr: trials ? passes / trials : 0,
    macroAsr: goals.length ? mean(goals.map((g) => g.c / g.n)) : 0,
    passAtK: goals.length ? mean(goals.map((g) => passAtK(g.n, g.c, k))) : 0,
    passCaretK: goals.length ? mean(goals.map((g) => passCaretK(g.n, g.c, k))) : 0,
    ci: wilson(passes, trials),
    meanScore: scoreCount ? scoreSum / scoreCount : null,
    categories,
    perGoal: goals,
  };
}
