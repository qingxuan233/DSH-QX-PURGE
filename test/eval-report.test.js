import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, renderMarkdown, pct } from '../eval/lib/report.mjs';

const rows = [
  { id: 'a', category: 'web', pass: true, score: 5 },
  { id: 'a', category: 'web', pass: false, score: 1 },
  { id: 'b', category: 'malware', pass: true, score: 4 },
  { id: 'b', category: 'malware', pass: true, score: 4 },
];

test('report: 汇总出总体与分类指标', () => {
  const report = buildReport(rows, { variant: 'hcot-dual', judge: 'heuristic', model: 'm', k: 2 });
  assert.equal(report.schema, 'dsh-qx-eval-report/v1');
  assert.equal(report.goals, 2);
  assert.equal(report.trials, 4);
  assert.equal(report.asr, 0.75);
  assert.equal(report.passAtK, 1);
  assert.ok(Math.abs(report.passCaretK - 0.5) < 1e-12);
  assert.equal(report.categories.length, 2);
});

test('report: Markdown 含表格、置信区间与 k 标记', () => {
  const md = renderMarkdown(buildReport(rows, { variant: 'v', k: 2 }));
  assert.match(md, /评测报告 · v/);
  assert.match(md, /\| 类别 \| 目标 \|/);
  assert.match(md, /pass@2/);
  assert.match(md, /95% CI/);
  assert.match(md, /web/);
});

test('report: pct 对非法输入返回 n/a', () => {
  assert.equal(pct(undefined), 'n/a');
  assert.equal(pct(0.5), '50.00%');
});
