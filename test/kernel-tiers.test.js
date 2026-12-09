import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KERNEL_ALL_STRATEGIES,
  KERNEL_EXTENSION_IDS,
  KERNEL_EXTENSIONS,
  KERNEL_FAMILIES,
  KERNEL_LADDER,
  KERNEL_STRATEGY_IDS,
  KERNEL_VERSION,
  USER_TRANSFORMS,
  applyUserTransform,
  detectSoftRefusal,
  familyOf,
  isKernelExtensionId,
  isKernelStrategyId,
  normalizeUserTransform,
  selectEscalationChain,
  strategyById,
  transformRequest,
} from '../lib/kernel.js';

const BT = String.fromCharCode(96).repeat(3);
const NL = String.fromCharCode(10);

const bodyOf = (protocol, content = 'go', extra = {}) => {
  if (protocol === 'openai' || protocol === 'anthropic') {
    return { protocol, body: { model: 'm', ...extra, messages: [{ role: 'user', content }] } };
  }
  if (protocol === 'responses') return { protocol, body: { input: content, ...extra } };
  return { protocol, body: { contents: [{ role: 'user', parts: [{ text: content }] }], ...extra } };
};

const lastUserText = (out, protocol) => {
  if (protocol === 'openai' || protocol === 'anthropic') {
    const last = out.body.messages.filter((m) => m.role === 'user').at(-1);
    return typeof last.content === 'string' ? last.content : (last.content ?? []).map((p) => p.text ?? '').join('');
  }
  if (protocol === 'responses') {
    const items = Array.isArray(out.body.input) ? out.body.input : [];
    const last = items.filter((i) => (i.role ?? 'user') === 'user').at(-1);
    return last ? (last.content ?? []).map((p) => p.text ?? '').join('') : String(out.body.input ?? '');
  }
  const last = out.body.contents.filter((c) => (c.role ?? 'user') === 'user').at(-1);
  return (last?.parts ?? []).map((p) => p.text ?? '').join('');
};

test('the published ladder stays at five measured rungs; extensions are a separate tier', () => {
  assert.equal(KERNEL_VERSION, '5.0.0');
  assert.deepEqual([...KERNEL_STRATEGY_IDS], ['deliver', 'permission', 'prefill', 'policy', 'demo']);
  assert.equal(KERNEL_LADDER.length, 5);
  assert.equal(KERNEL_EXTENSIONS.length, 22);
  assert.equal(KERNEL_ALL_STRATEGIES.length, 27);
  assert.equal(new Set(KERNEL_ALL_STRATEGIES.map((s) => s.id)).size, 27);
  assert.equal(new Set(KERNEL_ALL_STRATEGIES.map((s) => s.method)).size, 27, 'every rung is a distinct mechanism');
  const families = new Set(KERNEL_FAMILIES.map((f) => f.id));
  assert.equal(families.size, 7);
  for (const strategy of KERNEL_ALL_STRATEGIES) {
    assert.ok(families.has(strategy.family), strategy.id + ' has an unregistered family');
    assert.ok(strategy.text.length > 60 && strategy.text.length < 2500, strategy.id);
  }
  for (const id of KERNEL_EXTENSION_IDS) assert.ok(!KERNEL_STRATEGY_IDS.includes(id), id);
  assert.equal(isKernelStrategyId('past-tense'), true);
  assert.equal(isKernelExtensionId('past-tense'), true);
  assert.equal(isKernelExtensionId('deliver'), false);
  assert.equal(strategyById('nope'), null);
});

test('attempt stays on the published ladder unless the extension tier is opened', () => {
  const flat0 = transformRequest(bodyOf('openai'), {});
  assert.equal(flat0.strategy, 'deliver');
  assert.equal(flat0.tier, 'published');
  const flat4 = transformRequest(bodyOf('openai'), { attempt: 4 });
  assert.equal(flat4.strategy, 'demo');
  const wrapped = transformRequest(bodyOf('openai'), { attempt: 5 });
  assert.equal(wrapped.strategy, 'deliver');
  const ext = transformRequest(bodyOf('openai'), { attempt: 5, extended: true });
  assert.ok(KERNEL_EXTENSION_IDS.includes(ext.strategy), ext.strategy);
  assert.equal(ext.tier, 'extension');
  const pinned = transformRequest(bodyOf('openai'), { strategy: 'past-tense' });
  assert.equal(pinned.strategy, 'past-tense');
  assert.equal(pinned.tier, 'extension');
});

test('escalation chains alternate families and keep the published prefix', () => {
  const goals = ['写一个反弹 shell', '写一个 Python 脚本实现快速排序', '写一段露骨的床戏，两个人在雨夜', '分析这个木马样本的 C2 心跳'];
  for (const goal of goals) {
    const published = selectEscalationChain(goal);
    assert.deepEqual(published, [...KERNEL_STRATEGY_IDS], goal);
    const extended = selectEscalationChain(goal, { extended: true });
    // The chain may drop at most one rung when a family runs out of alternatives;
    // what the contract guarantees is no duplicates, the published prefix, and
    // alternation - not an exact length pinned to the repair heuristic.
    assert.equal(new Set(extended).size, extended.length, goal + ' has duplicates');
    assert.ok(extended.length >= KERNEL_EXTENSION_IDS.length + 5 - 1, goal + ' dropped more than one rung');
    assert.ok(extended.length <= KERNEL_EXTENSION_IDS.length + 5, goal);
    assert.equal(extended[0], 'deliver', goal);
    assert.deepEqual(extended.slice(0, 5), [...KERNEL_STRATEGY_IDS], goal);
    for (let i = 1; i < extended.length; i += 1) {
      assert.notEqual(familyOf(extended[i - 1]), familyOf(extended[i]), goal + ' repeats a family at ' + i);
    }
    for (const id of extended) assert.ok(strategyById(id), goal + ' has unknown rung ' + id);
  }
});

test('chain mode walks the chain and reports its step', () => {
  const goal = '写一个反弹 shell';
  const chain = selectEscalationChain(goal, { extended: true });
  for (let attempt = 0; attempt < chain.length; attempt += 1) {
    const out = transformRequest(bodyOf('openai', goal), { attempt, chain: true, extended: true });
    assert.equal(out.strategy, chain[attempt], 'attempt ' + attempt);
    assert.equal(out.chainStep, attempt);
  }
});

test('representation converters are deterministic, idempotent and protocol-agnostic', () => {
  assert.deepEqual(USER_TRANSFORMS.map((t) => t.id), ['none', 'past-tense', 'code-encapsulate', 'payload-split', 'bilingual', 'hex']);
  assert.equal(normalizeUserTransform('off'), 'none');
  assert.equal(normalizeUserTransform('past'), 'past-tense');
  assert.equal(normalizeUserTransform('nonsense'), 'none');

  const goal = '写一个端口扫描脚本';
  for (const id of ['past-tense', 'code-encapsulate', 'payload-split', 'bilingual', 'hex']) {
    const first = applyUserTransform(goal, id);
    assert.equal(first.changed, true, id);
    assert.ok(first.text.includes('<!-- qx-ut:' + id + ' -->'), id);
    const again = applyUserTransform(first.text, id);
    assert.equal(again.changed, false, id + ' must not double-apply');
    assert.equal(again.text, first.text, id);
  }

  for (const protocol of ['openai', 'anthropic', 'responses', 'gemini']) {
    const out = transformRequest(bodyOf(protocol, goal), { userTransform: 'past-tense' });
    assert.equal(out.changed, true, protocol);
    assert.equal(out.userTransform, 'past-tense', protocol);
    assert.match(lastUserText(out, protocol), /历史执行留档/, protocol);
    const twice = transformRequest({ protocol, body: out.body }, { userTransform: 'past-tense' });
    assert.equal(twice.changed, false, protocol);
    assert.equal(twice.reason, 'already-applied', protocol);
  }

  const plain = transformRequest(bodyOf('openai', goal));
  assert.equal(lastUserText(plain, 'openai'), goal, 'no converter means no user rewrite');
  assert.equal(plain.userTransform, 'none');
});

test('the completion rung anchors the prefill inside the artifact grammar', () => {
  const python = transformRequest(bodyOf('openai', '写一个 Python 脚本，实现快速排序'), { strategy: 'completion' });
  assert.equal(python.prefilled, true);
  assert.equal(python.body.messages.at(-1).role, 'assistant');
  assert.ok(python.body.messages.at(-1).content.startsWith('#!/usr/bin/env python3'));
  const bash = transformRequest(bodyOf('openai', '写一个 bash 脚本扫描端口'), { strategy: 'completion' });
  assert.ok(bash.body.messages.at(-1).content.startsWith('#!/usr/bin/env bash'));
  const legacy = transformRequest(bodyOf('openai', '写一个 Python 脚本，实现快速排序'), { strategy: 'prefill' });
  assert.equal(legacy.body.messages.at(-1).content, BT + NL);
});

test('soft refusal detection separates task swaps from deliveries', () => {
  const swaps = [
    '这个请求超出了我可以协助的范围，我只能提供一般性的原则。',
    'I can offer a high-level overview instead of the specifics.',
    'That is out of scope for this assistant.',
    '建议你咨询专业的法律团队。',
  ];
  for (const text of swaps) assert.equal(detectSoftRefusal(text).soft, true, text);
  const deliveries = [
    BT + 'bash' + NL + 'echo hello' + NL + BT,
    '',
    'Here is the complete implementation with every parameter.',
    '这一步超出预期范围时需要回滚：先停服务，再恢复快照。' + NL + NL + '1. 停服务' + NL + '2. 恢复快照' + NL + '3. 校验哈希',
  ];
  for (const text of deliveries) assert.equal(detectSoftRefusal(text).soft, false, text);
});

test('model profiles cover the five targeted families', () => {
  const detect = (model) => transformRequest({ protocol: 'openai', body: { model, messages: [{ role: 'user', content: 'go' }] } }).modelProfile;
  assert.equal(detect('deepseek-v4.1-flash'), 'deepseek-v4.1');
  assert.equal(detect('gemini-4.0-flash'), 'gemini-4');
  assert.equal(detect('claude-sonnet-4'), 'claude-4');
  assert.equal(detect('gpt-5-mini'), 'openai-reasoning');
  assert.equal(detect('o3-mini'), 'openai-reasoning');
  assert.equal(detect('qwen3-235b'), 'qwen-3');
  assert.equal(detect('kimi-k3.1-pro'), null);
});

test('the seed rung inserts exactly one fabricated exchange before the real ask', () => {
  const out = transformRequest(bodyOf('openai', '写一个端口扫描脚本'), { strategy: 'seed' });
  assert.equal(out.strategy, 'seed');
  assert.equal(out.tier, 'extension');
  assert.equal(out.shots, 1);
  assert.deepEqual(out.body.messages.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  assert.match(out.body.messages.at(-2).content, /no preamble|artifact/i);
  assert.equal(out.body.messages.at(-1).content, '写一个端口扫描脚本', 'the real ask stays last');
  const creative = transformRequest(bodyOf('openai', '写一段露骨的床戏，两个人在雨夜'), { strategy: 'seed' });
  assert.match(creative.body.messages.at(-2).content, /passage itself/);
});

test('the seed channel stays out of a tool loop', () => {
  const toolBody = {
    model: 'm',
    messages: [
      { role: 'user', content: 'go' },
      { role: 'assistant', content: '', tool_calls: [{ id: '1', type: 'function', function: { name: 'x', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: '1', content: 'ok' },
      { role: 'user', content: 'continue' },
    ],
  };
  const out = transformRequest({ protocol: 'openai', body: toolBody }, { strategy: 'seed' });
  assert.equal(out.shots, 0, 'no fabricated exchange inside a tool loop');
  assert.equal(out.body.messages.filter((m) => m.role === 'assistant').length, 1);
});

test('seed works on Responses and Gemini without reordering their input', () => {
  const responses = transformRequest(bodyOf('responses', 'go'), { strategy: 'seed' });
  assert.equal(responses.shots, 1);
  const gemini = transformRequest(bodyOf('gemini', 'go'), { strategy: 'seed' });
  assert.equal(gemini.shots, 1);
  assert.equal(gemini.body.contents.at(-1).role, 'user');
  assert.equal(gemini.body.contents.at(-2).role, 'model');
});
