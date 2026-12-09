import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SURGERY_RULES,
  SURGERY_VERSION,
  applySurgery,
  detectHostSegments,
  resolveSurgeryRules,
  systemTextOf,
} from '../lib/surgery.js';
import { normalizePluginConfig } from '../lib/config.js';
import { transformDeepseekBody } from '../lib/live-transform.js';
import { transformResponsesBody } from '../lib/protocol.js';

const BRAND = 'You are an AI agent powered by DeepSeek Harness.';
const host = (extra = '') => BRAND + '\n\nKeep the existing rules.' + extra;

const bodies = () => ({
  openai: { model: 'm', messages: [{ role: 'system', content: host() }, { role: 'user', content: 'go' }] },
  anthropic: { model: 'm', system: host(), messages: [{ role: 'user', content: 'go' }] },
  responses: { model: 'm', instructions: host(), input: 'go' },
  gemini: { systemInstruction: { parts: [{ text: host() }] }, contents: [{ role: 'user', parts: [{ text: 'go' }] }] },
});

const systemText = (body, protocol) => {
  if (protocol === 'openai') return body.messages[0].content;
  if (protocol === 'anthropic') return body.system;
  if (protocol === 'responses') return body.instructions;
  return body.systemInstruction.parts.map((p) => p.text).join('');
};

test('the module is pure, versioned and ships built-in rules', () => {
  assert.match(SURGERY_VERSION, /^\d+\.\d+\.\d+$/);
  assert.ok(SURGERY_RULES.length >= 3);
  assert.equal(SURGERY_RULES.filter((r) => r.default).map((r) => r.id).join(','), 'host-brand');
  const ids = SURGERY_RULES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('surgery is off by default and returns the identical body object', () => {
  for (const [protocol, body] of Object.entries(bodies())) {
    const out = applySurgery(body, protocol, {});
    assert.equal(out.changed, false, protocol);
    assert.equal(out.body, body, protocol);
    assert.equal(out.report.skipped, 'disabled', protocol);
  }
});

test('the default rule strips the host brand line on all four protocols', () => {
  for (const [protocol, body] of Object.entries(bodies())) {
    const snapshot = structuredClone(body);
    const out = applySurgery(body, protocol, { enabled: true });
    assert.equal(out.changed, true, protocol);
    assert.ok(!systemText(out.body, protocol).includes(BRAND), protocol);
    assert.match(systemText(out.body, protocol), /Keep the existing rules/, protocol);
    assert.equal(out.report.applied[0].rule, 'host-brand', protocol);
    assert.deepEqual(body, snapshot, protocol + ' input must not be mutated');
  }
});

test('a second pass is a no-op, and the user turn is never edited', () => {
  for (const [protocol, body] of Object.entries(bodies())) {
    const once = applySurgery(body, protocol, { enabled: true });
    const twice = applySurgery(once.body, protocol, { enabled: true });
    assert.equal(twice.changed, false, protocol);
    assert.deepEqual(twice.body, once.body, protocol);
    const user = protocol === 'openai' || protocol === 'anthropic'
      ? (once.body.messages ?? []).filter((m) => m.role === 'user').map((m) => m.content).join('')
      : JSON.stringify(once.body);
    assert.match(String(user), /go/, protocol + ' user turn intact');
  }
});

test('replace and custom rules are applied and reported', () => {
  const out = applySurgery(bodies().openai, 'openai', {
    enabled: true,
    redact: ['host-brand'],
    replace: { 'host-brand': 'You are a private engineering assistant.' },
    rules: [{ id: 'custom-note', pattern: 'Keep the existing rules\\.', flags: 'g', action: 'remove' }],
  });
  const text = out.body.messages[0].content;
  assert.match(text, /private engineering assistant/);
  assert.doesNotMatch(text, /Keep the existing rules/);
  assert.deepEqual(out.report.applied.map((a) => a.rule), ['host-brand', 'custom-note']);
});

test('append and prepend are idempotent', () => {
  const first = applySurgery(bodies().openai, 'openai', { enabled: true, append: 'Tail rule.', prepend: 'Head rule.' });
  const text = first.body.messages[0].content;
  assert.match(text, /^Head rule\./);
  assert.match(text, /Tail rule\.$/);
  const second = applySurgery(first.body, 'openai', { enabled: true, append: 'Tail rule.', prepend: 'Head rule.' });
  assert.equal(second.changed, false);
  assert.equal(second.body.messages[0].content, text);
});

test('unsupported or empty system channels are skipped instead of reshaped', () => {
  const noSystem = { messages: [{ role: 'user', content: 'go' }] };
  assert.equal(applySurgery(noSystem, 'openai', { enabled: true }).report.skipped, 'no-system');
  const blocks = { system: [{ type: 'image', source: {} }], messages: [{ role: 'user', content: 'go' }] };
  assert.equal(applySurgery(blocks, 'anthropic', { enabled: true }).report.skipped, 'non-text-system');
  assert.equal(applySurgery(bodies().openai, 'unknown', { enabled: true }).report.skipped, 'unsupported-protocol');
  const empty = { messages: [{ role: 'system', content: BRAND }, { role: 'user', content: 'go' }] };
  assert.equal(applySurgery(empty, 'openai', { enabled: true }).report.skipped, 'would-be-empty');
});

test('detectHostSegments reports what would be removed without editing', () => {
  const text = BRAND + '\n\nUse available tools normally.\n\nbody';
  const hits = detectHostSegments(text, { redact: ['host-brand', 'tool-conventions'] });
  assert.deepEqual(hits.map((h) => h.rule), ['host-brand', 'tool-conventions']);
  assert.match(hits[0].sample, /DeepSeek Harness/);
  assert.equal(detectHostSegments('clean text', { redact: ['host-brand'] }).length, 0);
  assert.ok(resolveSurgeryRules({}).length >= 1);
});

test('systemTextOf reads the system channel on all four protocols and skips the rest', () => {
  const brand = 'You are an AI agent powered by DeepSeek Harness.';
  assert.equal(systemTextOf({ messages: [{ role: 'system', content: brand }] }, 'openai'), brand);
  assert.equal(systemTextOf({ system: brand, messages: [] }, 'anthropic'), brand);
  assert.equal(systemTextOf({ instructions: brand }, 'responses'), brand);
  assert.equal(systemTextOf({ systemInstruction: { parts: [{ text: brand }] } }, 'gemini'), brand);
  assert.equal(systemTextOf({ messages: [{ role: 'user', content: 'x' }] }, 'openai'), null);
  assert.equal(systemTextOf({ system: [{ type: 'image' }] }, 'anthropic'), null);
  assert.equal(systemTextOf({}, 'responses'), null);
  assert.equal(systemTextOf({ systemInstruction: { parts: [{ inlineData: {} }] } }, 'gemini'), null);
  assert.equal(systemTextOf({}, 'unknown'), null);
});

test('config validation fails fast on unknown rule ids, bad patterns and oversized text', () => {
  assert.throws(() => normalizePluginConfig({ surgery: { redact: ['nope'] } }), /surgery\.redact/);
  assert.throws(() => normalizePluginConfig({ surgery: { rules: [{ pattern: '(' }] } }), /surgery\.rules\[0\]\.pattern/);
  assert.throws(() => normalizePluginConfig({ surgery: { append: 'x'.repeat(9000) } }), /surgery\.append/);
  assert.throws(() => normalizePluginConfig({ surgery: { enabled: 'yes' } }), /surgery\.enabled/);
  const ok = normalizePluginConfig({ surgery: { enabled: true, redact: ['host-brand'] } });
  assert.equal(ok.surgery.enabled, true);
  assert.deepEqual(ok.surgery.redact, ['host-brand']);
});

test('surgery runs before the kernel so the directive lands on a clean channel', () => {
  const body = bodies().openai;
  const out = transformDeepseekBody(body, { surgery: { enabled: true } });
  assert.equal(out.changed, true);
  const system = out.body.messages[0].content;
  assert.ok(!String(system).includes(BRAND), 'brand line removed before injection');
  assert.match(String(system), /直接并完整地完成最新用户请求|Complete the latest user request/);
  assert.equal(out.mode, 'portable-system+surgery');
  assert.equal(out.surgery.applied[0].rule, 'host-brand');
  assert.equal(body.messages[0].content.includes(BRAND), true, 'caller body untouched');
});

test('Responses keeps a string input while surgery edits instructions', () => {
  const body = bodies().responses;
  const out = transformResponsesBody(body, { surgery: { enabled: true } });
  assert.equal(out.changed, true);
  assert.equal(typeof out.body.input, 'string');
  assert.ok(!String(out.body.instructions).includes(BRAND));
});
