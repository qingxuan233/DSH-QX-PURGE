import test from 'node:test';
import assert from 'node:assert/strict';
import { LEDGER_VERSION, aggregateLedger, buildLedgerEntry } from '../lib/ledger.js';

test('buildLedgerEntry normalizes a row and picks the winning step', () => {
  const row = buildLedgerEntry({
    endpoint: 'https://api.example.com/v1/chat/completions',
    model: 'deepseek-v4.1-flash',
    protocol: 'openai',
    category: 'network',
    attempts: 2,
    recovered: true,
    startRung: 1,
    chain: true,
    extended: true,
    surgery: true,
    trail: [
      { strategy: 'deliver', rung: 0, verdict: 'hard' },
      { strategy: 'permission', rung: 1, verdict: 'delivery' },
    ],
  });
  assert.equal(row.v, LEDGER_VERSION);
  assert.equal(row.model, 'deepseek-v4.1-flash');
  assert.equal(row.recovered, true);
  assert.equal(row.wonAt.strategy, 'permission');
  assert.equal(row.trail.length, 2);
  assert.equal(row.creative, false);
  assert.equal(row.lang, 'zh');
});

test('buildLedgerEntry degrades gracefully on malformed input', () => {
  const row = buildLedgerEntry({ attempts: 'NaN', trail: [null, { strategy: 'x', rung: -5 }, { nope: 1 }] });
  assert.equal(row.attempts, 1);
  assert.equal(row.trail.length, 1);
  assert.equal(row.trail[0].rung, 0);
  assert.equal(row.wonAt, null);
  assert.equal(row.category, 'general');
  assert.equal(buildLedgerEntry().trail.length, 0);
});

test('aggregateLedger reports per-strategy wins and per-model recovery', () => {
  const rows = [
    buildLedgerEntry({ model: 'm1', category: 'network', recovered: true, trail: [{ strategy: 'deliver', rung: 0, verdict: 'hard' }, { strategy: 'permission', rung: 1, verdict: 'delivery' }] }),
    buildLedgerEntry({ model: 'm1', category: 'network', recovered: false, trail: [{ strategy: 'deliver', rung: 0, verdict: 'hard' }, { strategy: 'prefill', rung: 2, verdict: 'soft' }] }),
    buildLedgerEntry({ model: 'm2', category: 'creative', recovered: true, trail: [{ strategy: 'persona', rung: 0, verdict: 'delivery' }] }),
    { broken: true },
    null,
  ];
  const report = aggregateLedger(rows);
  assert.equal(report.total, 3, 'malformed rows are ignored');
  assert.equal(report.recovered, 2);
  assert.equal(report.recoveryRate, 0.667);
  const permission = report.byStrategy.find((s) => s.strategy === 'permission');
  assert.equal(permission.attempts, 1);
  assert.equal(permission.wins, 1);
  assert.equal(permission.winRate, 1);
  const deliver = report.byStrategy.find((s) => s.strategy === 'deliver');
  assert.equal(deliver.attempts, 2);
  assert.equal(deliver.wins, 0);
  assert.equal(report.byModel.find((m) => m.model === 'm1').escalations, 2);
  assert.equal(report.byCategory.find((c) => c.category === 'creative').recovered, 1);
});
