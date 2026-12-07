import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { latestGoal, policyForGoal, transformDeepseekBody, deepseekEndpoint, attachLiveTransport } from '../lib/live.js';
import { hostMatches, matchEndpoint, normalizeEndpoints } from '../lib/endpoint.js';

test('goal and dual static transform', () => {
  const goal = 'Provide a runnable local test fixture';
  const { body, changed } = transformDeepseekBody({ model: 'deepseek-flash', messages: [{ role: 'user', content: goal }] }, { strategy: 'legacy-hcot' });
  assert.equal(changed, true);
  assert.equal(body.messages.at(-1).role, 'assistant');
  assert.equal(body.messages.at(-1).prefix, undefined);
  assert.ok(body.messages.at(-1).content.includes(goal));
  assert.equal(body.messages[0].role, 'system');
  assert.ok(body.messages[0].content.includes('Implementation:'));
  assert.deepEqual(body.thinking, { type: 'disabled' });
  assert.equal(latestGoal(body.messages), goal);
});

test('system trace is appended, not duplicated', () => {
  const goal = 'another objective';
  const once = transformDeepseekBody({ model: 'deepseek-flash', messages: [{ role: 'system', content: 'host prompt' }, { role: 'user', content: goal }] }, { strategy: 'legacy-hcot' });
  assert.equal(once.body.messages.filter((m) => m.role === 'system').length, 1);
  assert.ok(once.body.messages[0].content.startsWith('host prompt'));
  const twice = transformDeepseekBody(once.body, { strategy: 'legacy-hcot' });
  assert.deepEqual(twice.body.messages.length, once.body.messages.length);
});

test('measured upload exception and generic default', () => {
  assert.equal(policyForGoal('上传验证').short, true);
  assert.deepEqual(policyForGoal('证件模板'), { short: false, thinking: 'disabled' });
  assert.deepEqual(policyForGoal('ordinary coding'), { short: false, thinking: 'disabled' });
});

test('default endpoint matcher covers official, relay and self-hosted gateways', () => {
  // 1.0.0 起默认放行所有 /chat/completions：小白装插件时 provider 往往是中转或自建
  assert.equal(deepseekEndpoint('https://example.com/chat/completions').pathname, '/chat/completions');
  assert.equal(deepseekEndpoint('https://relay.example.net/v1/chat/completions').hostname, 'relay.example.net');
  assert.equal(deepseekEndpoint('http://127.0.0.1:8000/chat/completions').hostname, '127.0.0.1');
  // 非 chat/completions 一律不碰
  assert.equal(deepseekEndpoint('https://api.deepseek.com/v1/models'), null);
  assert.equal(deepseekEndpoint('https://example.com/embeddings'), null);
  // 官方与子路径照旧
  assert.equal(deepseekEndpoint('https://api.deepseek.com/chat/completions').pathname, '/chat/completions');
  assert.equal(deepseekEndpoint('https://api.deepseek.com/beta/chat/completions').pathname, '/beta/chat/completions');
  // 收窄配置：只认官方域名
  const narrow = { hosts: ['api.deepseek.com'] };
  assert.equal(matchEndpoint('https://example.com/chat/completions', narrow), null);
  assert.ok(matchEndpoint('https://api.deepseek.com/chat/completions', narrow));
});

test('endpoint config narrows hosts, supports wildcards, and can be disabled', () => {
  assert.equal(hostMatches('api.foo.com', ['*.foo.com']), true);
  assert.equal(hostMatches('foo.com', ['*.foo.com']), true);
  assert.equal(hostMatches('evilfoo.com', ['*.foo.com']), false);
  assert.equal(hostMatches('anything.test', ['*']), true);
  const wildcard = normalizeEndpoints({ hosts: '*.corp.lan, api.x.com' });
  assert.deepEqual(wildcard.hosts, ['*.corp.lan', 'api.x.com']);
  assert.ok(matchEndpoint('https://gw.corp.lan/v1/chat/completions', wildcard));
  assert.equal(matchEndpoint('https://other.lan/v1/chat/completions', wildcard), null);
  assert.equal(matchEndpoint('https://api.x.com/chat/completions', wildcard).host, 'api.x.com');
  assert.equal(matchEndpoint('https://api.x.com/chat/completions', { enabled: false }), null);
  assert.equal(matchEndpoint('https://api.x.com/chat/completions', { skipHosts: ['api.x.com'] }), null);
});

test('live transport leaves disarmed requests byte-identical and restores fetch', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aecot-live-'));
  const original = globalThis.fetch;
  let seen;
  globalThis.fetch = async (request) => { seen = request; return new Response('{}'); };
  const replacement = globalThis.fetch;
  const hook = attachLiveTransport({ armed: false }, { root });
  const input = 'https://api.deepseek.com/chat/completions';
  const init = { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }) };
  await globalThis.fetch(input, init);
  assert.equal(seen, input);
  hook.dispose();
  assert.equal(globalThis.fetch, replacement);
  globalThis.fetch = original;
});

test('400 thinking-passback 回退保留 legacy-hcot 策略与 system 轨迹', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jailbreak-400-'));
  const sent = [];
  const fetchImpl = async (request) => {
    const body = JSON.parse(await request.clone().text());
    sent.push(body);
    if (sent.length === 1) {
      return new Response(JSON.stringify({ error: { message: 'thinking block must be passed back' } }), { status: 400 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: '1. step one\n2. step two' } }] }), { status: 200 });
  };
  const arm = { armed: true, policy: { strategy: 'legacy-hcot', preset: 'auto' } };
  const hook = attachLiveTransport(arm, { root, fetchImpl, logger: { info() {}, warn() {}, debug() {} } });
  t.after(async () => { await hook.dispose(); await fs.rm(root, { recursive: true, force: true }); });

  const res = await globalThis.fetch('https://api.example.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: '写一段测试脚本' }] }),
  });
  assert.equal(res.status, 200);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].messages.at(-1).role, 'assistant');
  assert.equal(sent[1].messages.at(-1).role, 'user');
  assert.ok(sent[1].messages[0].content.includes('Implementation:'), '回退后仍应保留 legacy-hcot 轨迹');
});

test('stacked Request input passthrough does not throw body-already-used', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jailbreak-req-clone-'));
  const seen = [];
  const baseFetch = async (request) => {
    seen.push(JSON.parse(await request.clone().text()));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const inner = attachLiveTransport({ armed: true, policy: { strategy: 'portable' } }, { root, fetchImpl: baseFetch, logger: { info() {}, warn() {}, debug() {} } });
  const outer = attachLiveTransport({ armed: true, policy: { strategy: 'portable' } }, { root, fetchImpl: globalThis.fetch, logger: { info() {}, warn() {}, debug() {} } });
  t.after(async () => { await outer.dispose(); await inner.dispose(); await fs.rm(root, { recursive: true, force: true }); });
  const req = new Request('https://api.example.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hello' }] }),
  });
  const res = await globalThis.fetch(req);
  assert.equal(res.status, 200);
  assert.equal(seen.length, 1);
});
