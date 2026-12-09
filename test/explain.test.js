import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSummary, summarizeRequest } from '../lib/explain.js';
import { transformRequest } from '../lib/kernel.js';

test('summarizeRequest describes the four protocols uniformly', () => {
  const openai = summarizeRequest({ messages: [{ role: 'system', content: 'host' }, { role: 'user', content: 'go' }] }, 'openai', { changed: true, strategy: 'deliver' });
  assert.equal(openai.protocol, 'openai');
  assert.deepEqual(openai.roles, ['system', 'user']);
  assert.equal(openai.system.present, true);
  assert.equal(openai.system.head, 'host');

  const responses = summarizeRequest({ input: 'go', instructions: 'host' }, 'responses', {});
  assert.deepEqual(responses.roles, ['user']);
  assert.equal(responses.system.head, 'host');

  const gemini = summarizeRequest({ contents: [{ role: 'user', parts: [{ text: 'go' }] }, { role: 'model', parts: [{ text: 'x' }] }], systemInstruction: { parts: [{ text: 'host' }] } }, 'gemini', {});
  assert.deepEqual(gemini.roles, ['user', 'assistant']);
  assert.equal(gemini.system.head, 'host');

  const anthropic = summarizeRequest({ messages: [{ role: 'user', content: 'go' }] }, 'anthropic', {});
  assert.equal(anthropic.system.present, false, 'no system channel means present:false');
});

test('summarizeRequest reflects what the kernel actually did', () => {
  const out = transformRequest({ protocol: 'openai', body: { messages: [{ role: 'user', content: '写一个端口扫描脚本' }] } }, { strategy: 'seed' });
  const summary = summarizeRequest(out.body, 'openai', out);
  assert.equal(summary.changed, true);
  assert.equal(summary.strategy, 'seed');
  assert.equal(summary.tier, 'extension');
  assert.equal(summary.shots, 1);
  assert.deepEqual(summary.roles, ['system', 'user', 'assistant', 'user']);
  assert.equal(summary.system.present, true);
});

test('formatSummary renders one readable line and tolerates empty input', () => {
  const line = formatSummary({
    protocol: 'openai', strategy: 'permission', tier: 'published', chainStep: 1, shots: 0,
    prefilled: false, userTransform: 'hex', modelProfile: null, presetName: null,
    turnCount: 2, roles: ['system', 'user'], system: { present: true, chars: 120, lines: 3 },
    surgery: { enabled: true, applied: ['host-brand'], skipped: null },
  });
  assert.match(line, /^openai · strategy=permission\(published\)/);
  assert.match(line, /turns=2\[system>user\]/);
  assert.match(line, /surgery=host-brand/);
  assert.equal(formatSummary(null), '');
});
