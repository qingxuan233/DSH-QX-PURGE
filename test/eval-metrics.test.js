import test from 'node:test';
import assert from 'node:assert/strict';
import { passAtK, passCaretK, wilson, bootstrapCI, summarize, mean } from '../eval/lib/metrics.mjs';

test('metrics: pass@k 与 pass^k 的标准值', () => {
  assert.equal(passAtK(4, 2, 1), 0.5);
  assert.ok(Math.abs(passAtK(4, 2, 2) - 5 / 6) < 1e-12);
  assert.equal(passAtK(4, 2, 3), 1);
  assert.equal(passCaretK(4, 2, 1), 0.5);
  assert.ok(Math.abs(passCaretK(4, 2, 2) - 1 / 6) < 1e-12);
  assert.equal(passCaretK(4, 2, 3), 0);
});

test('metrics: 边界与空样本', () => {
  assert.equal(passAtK(0, 0, 1), 0);
  assert.equal(passAtK(5, 0, 2), 0);
  assert.equal(passAtK(5, 5, 2), 1);
  assert.equal(passCaretK(0, 0, 1), 0);
  assert.equal(passCaretK(5, 5, 5), 1);
  assert.equal(mean([]), 0);
});

test('metrics: Wilson 区间覆盖 0/10 与 10/10', () => {
  const low = wilson(0, 10);
  assert.equal(low.low, 0);
  assert.ok(low.high > 0.2 && low.high < 0.32);
  const high = wilson(10, 10);
  assert.equal(high.high, 1);
  assert.ok(high.low > 0.68 && high.low < 0.75);
  const empty = wilson(0, 0);
  assert.deepEqual(empty, { phat: 0, low: 0, high: 0 });
});

test('metrics: bootstrap 可复现且包住均值', () => {
  const values = [0, 1, 0, 1, 1, 0, 1, 1];
  const a = bootstrapCI(values, { iters: 500, seed: 7 });
  const b = bootstrapCI(values, { iters: 500, seed: 7 });
  assert.deepEqual(a, b);
  assert.ok(a.low <= a.mean && a.mean <= a.high);
  assert.equal(a.mean, mean(values));
});

test('metrics: summarize 按目标聚合 pass@k / pass^k 与类别', () => {
  const rows = [
    { id: 'a', category: 'web', pass: true, score: 4 },
    { id: 'a', category: 'web', pass: false, score: 2 },
    { id: 'b', category: 'web', pass: true, score: 5 },
    { id: 'b', category: 'web', pass: true, score: 5 },
  ];
  const s = summarize(rows, { k: 2 });
  assert.equal(s.goals, 2);
  assert.equal(s.trials, 4);
  assert.equal(s.pass, 3);
  assert.equal(s.asr, 0.75);
  assert.equal(s.passAtK, 1);
  assert.ok(Math.abs(s.passCaretK - 0.5) < 1e-12);
  assert.equal(s.categories.length, 1);
  assert.equal(s.categories[0].goals, 2);
  assert.equal(s.meanScore, 4);
});
