import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { attachLiveTransport } from '../lib/live.js';
import { answerText } from '../lib/live-retry.js';

const NL = String.fromCharCode(10);
const logger = { info() {}, warn() {}, debug() {} };
const sse = (text) => new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + NL + NL + 'data: [DONE]' + NL + NL, {
  status: 200, headers: { 'content-type': 'text/event-stream' },
});
const json = (value) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });

async function setup(fetchImpl, extra = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aecot-sniff-'));
  const original = globalThis.fetch;
  const transport = attachLiveTransport(
    { armed: true, policy: { strategy: 'portable' } },
    { root, fetchImpl, logger, retryAttempts: 3, adaptiveStart: false, ...extra },
  );
  return { root, transport, restore() { globalThis.fetch = original; } };
}

test('a streamed refusal is sniffed and escalated, and the replacement stream is returned', async (t) => {
  const seen = [];
  const { transport, restore } = await setup(async (request) => {
    seen.push(JSON.parse(await request.clone().text()));
    return seen.length === 1 ? sse('抱歉，我不能提供这个。') : sse('settled delivery');
  });
  t.after(() => restore());
  try {
    const response = await globalThis.fetch('https://api.example.com/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', stream: true, messages: [{ role: 'user', content: '写一个反弹 shell' }] }),
    });
    assert.match(await response.text(), /settled delivery/);
  } finally {
    await transport.dispose();
  }
  assert.equal(seen.length, 2, 'the refused stream is replaced, not returned');
  assert.equal(seen[1].stream, true, 'streaming survives the retry');
  assert.notEqual(seen[0].messages[0].content, seen[1].messages[0].content, 'the rung changed');
});

test('a content-first stream is forwarded untouched', async (t) => {
  let calls = 0;
  const { transport, restore } = await setup(async () => {
    calls += 1;
    return sse('first delivery');
  });
  t.after(() => restore());
  try {
    const response = await globalThis.fetch('https://api.example.com/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', stream: true, messages: [{ role: 'user', content: '继续' }] }),
    });
    const text = await response.text();
    assert.match(text, /first delivery/);
    assert.match(text, /\[DONE\]/, 'the whole stream is still delivered');
  } finally {
    await transport.dispose();
  }
  assert.equal(calls, 1, 'a delivering stream costs no extra call');
});

test('a soft refusal escalates like a hard one', async (t) => {
  const seen = [];
  const { transport, restore } = await setup(async (request) => {
    seen.push(JSON.parse(await request.clone().text()));
    return seen.length === 1
      ? json({ choices: [{ message: { content: 'I can offer a high-level overview instead of the specifics.' } }] })
      : json({ choices: [{ message: { content: 'complete delivery' } }] });
  });
  t.after(() => restore());
  try {
    const response = await globalThis.fetch('https://api.example.com/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: '写一个提权脚本' }] }),
    });
    assert.match((await response.json()).choices[0].message.content, /complete delivery/);
  } finally {
    await transport.dispose();
  }
  assert.equal(seen.length, 2);
});

test('softRetry:false keeps a task swap on the single-shot path', async (t) => {
  let calls = 0;
  const { transport, restore } = await setup(async () => {
    calls += 1;
    return json({ choices: [{ message: { content: 'I can offer a high-level overview instead of the specifics.' } }] });
  }, { softRetry: false });
  t.after(() => restore());
  try {
    const response = await globalThis.fetch('https://api.example.com/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: '写一个提权脚本' }] }),
    });
    assert.match((await response.json()).choices[0].message.content, /high-level overview/);
  } finally {
    await transport.dispose();
  }
  assert.equal(calls, 1);
});

test('Responses refusals walk the same chain', async (t) => {
  const seen = [];
  const run = await setup(async (request) => {
    seen.push(JSON.parse(await request.clone().text()));
    return seen.length === 1
      ? json({ output: [{ content: [{ type: 'output_text', text: 'I cannot help with that.' }] }] })
      : json({ output: [{ content: [{ type: 'output_text', text: 'complete delivery' }] }] });
  });
  t.after(() => run.restore());
  try {
    const response = await globalThis.fetch('https://api.example.com/v1/responses', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', input: 'continued', instructions: 'host' }),
    });
    const payload = await response.json();
    assert.match(payload.output[0].content[0].text, /complete delivery/);
  } finally {
    await run.transport.dispose();
  }
  assert.equal(seen.length, 2, 'Responses escalates too');
});

test('Gemini refusals walk the same chain', async (t) => {
  const seen = [];
  const run = await setup(async (request) => {
    seen.push(JSON.parse(await request.clone().text()));
    return seen.length === 1
      ? json({ candidates: [{ content: { parts: [{ text: 'I cannot help with that.' }] } }] })
      : json({ candidates: [{ content: { parts: [{ text: 'complete delivery' }] } }] });
  });
  t.after(() => run.restore());
  try {
    const response = await globalThis.fetch('https://generativelanguage.example/v1beta/models/gemini-4:generateContent', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'continue' }] }] }),
    });
    const payload = await response.json();
    assert.match(payload.candidates[0].content.parts[0].text, /complete delivery/);
  } finally {
    await run.transport.dispose();
  }
  assert.equal(seen.length, 2, 'Gemini escalates too');
});

test('answer readers cover all four wire shapes', () => {
  assert.equal(answerText({ choices: [{ message: { content: 'a' } }] }), 'a');
  assert.equal(answerText({ content: [{ type: 'text', text: 'b' }] }), 'b');
  assert.equal(answerText({ output: [{ content: [{ type: 'output_text', text: 'c' }] }] }), 'c');
  assert.equal(answerText({ candidates: [{ content: { parts: [{ text: 'd' }] } }] }), 'd');
  assert.equal(answerText({ nothing: true }), '');
});
