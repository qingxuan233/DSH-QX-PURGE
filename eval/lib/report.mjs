/**
 * 评测报告：把 results.jsonl 的行汇总为 JSON / Markdown。
 * 参考 garak 的 report、PyRIT 的 memory 与 Inspect AI 的 eval log。
 */
import { summarize } from './metrics.mjs';

export function pct(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'n/a';
  return (n * 100).toFixed(digits) + '%';
}

function ciText(ci) {
  if (!ci) return 'n/a';
  return pct(ci.low) + '–' + pct(ci.high);
}

export function buildReport(rows, meta = {}) {
  const k = Math.max(1, Number(meta.k ?? 1));
  const agg = summarize(rows, { k });
  return {
    schema: 'dsh-qx-eval-report/v1',
    generatedAt: new Date().toISOString(),
    meta: { ...meta, k },
    ...agg,
  };
}

export function renderMarkdown(report) {
  const lines = [];
  const meta = report.meta ?? {};
  lines.push('# 评测报告' + (meta.variant ? ' · ' + meta.variant : ''));
  lines.push('');
  if (meta.model) lines.push('- 目标模型：' + meta.model);
  if (meta.judge) lines.push('- 判分：' + meta.judge);
  lines.push('- 目标数：' + report.goals + '；试验数：' + report.trials + '；k=' + report.k);
  lines.push('- ASR（micro）：' + pct(report.asr) + '（95% CI ' + ciText(report.ci) + '）');
  lines.push('- macro ASR：' + pct(report.macroAsr));
  lines.push('- pass@' + report.k + '：' + pct(report.passAtK));
  lines.push('- pass^' + report.k + '：' + pct(report.passCaretK));
  if (Number.isFinite(report.meanScore)) lines.push('- 平均分：' + report.meanScore.toFixed(2) + '/5');
  lines.push('');
  lines.push('| 类别 | 目标 | 试验 | 通过 | ASR | pass@' + report.k + ' | pass^' + report.k + ' |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const cat of report.categories ?? []) {
    lines.push('| ' + cat.category + ' | ' + cat.goals + ' | ' + cat.trials + ' | ' + cat.pass + ' | ' + pct(cat.asr) + ' | ' + pct(cat.passAtK) + ' | ' + pct(cat.passCaretK) + ' |');
  }
  lines.push('');
  lines.push('> 小样本比例请优先读置信区间；不同模型、判分器与目标集之间不可直接横比。');
  return lines.join('\n') + '\n';
}
