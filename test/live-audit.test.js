import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { attachLiveTransport } from '../lib/live.js';

const logger = { info() {}, warn() {}, debug() {} };
const okFetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });

async function readJsonl(file) {
  const text = await fs.readFile(file, 'utf8').catch(() => '');
  return text.trim() ? text.trim().split('\n').map((line) => JSON.parse(line)) : [];
}

test('responses 通道写入 live-requests.jsonl 并在 dispose 时刷新', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aecot-live-log-'));
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const hook = attachLiveTransport({ armed: true, policy: { strategy: 'portable' } }, { root, fetchImpl: okFetch, logger });
  const res = await globalThis.fetch('https://example.com/v1/responses', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'm', input: 'hello' }),
  });
  assert.equal(res.status, 200);
  await hook.dispose();

  const live = await readJsonl(path.join(root, 'live-requests.jsonl'));
  assert.equal(live.length, 1);
  assert.equal(live[0].protocol, 'responses');
  assert.equal(live[0].changed, true);
  assert.equal(live[0].kind, 'injection');

  const audit = await readJsonl(path.join(root, 'gate-audit.jsonl'));
  assert.ok(audit.some((line) => line.debug === 'matched'));
  assert.ok(!audit.some((line) => line.changed === true), '注入记录不应再写进 gate-audit');
});

test('portable openai 通道在 live-requests.jsonl 中记为 portable-system 而非 global-policy', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aecot-live-portable-'));
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const hook = attachLiveTransport({ armed: true, policy: { strategy: 'portable' } }, { root, fetchImpl: okFetch, logger });
  const res = await globalThis.fetch('https://example.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: '写一个快速排序' }] }),
  });
  assert.equal(res.status, 200);
  await hook.dispose();

  const live = await readJsonl(path.join(root, 'live-requests.jsonl'));
  assert.equal(live.length, 1);
  assert.equal(live[0].mode, 'portable-system');
  assert.equal(live[0].protocol, 'openai');
  assert.equal(live[0].strategy, 'portable');
});
