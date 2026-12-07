import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveHarnessRoute, createBackend } from '../lib/backends.js';

const ctxWith = (llm) => ({ get: (name) => (name === 'llm' ? llm : undefined) });
const emptyLlm = (providers = [{ id: 'deepseek-official', name: 'DeepSeek' }]) => ({
  listProviders: () => providers,
  listModels: async () => [],
  stream: async function* () {},
});

test('backends: explicit model survives an empty provider catalog', async () => {
  const route = await resolveHarnessRoute(ctxWith(emptyLlm()), { provider: 'deepseek-official', model: 'deepseek-chat' });
  assert.equal(route.provider, 'deepseek-official');
  assert.equal(route.model, 'deepseek-chat');
  assert.equal(route.label, 'deepseek-official/deepseek-chat');
});

test('backends: skips a provider with no models and picks the next catalog', async () => {
  const llm = {
    listProviders: () => [{ id: 'deepseek-official', name: 'DeepSeek' }, { id: 'gateway', name: 'Gateway' }],
    listModels: async (p) => (p === 'gateway' ? [{ id: 'm1', name: 'M1', provider: 'gateway' }] : []),
    stream: async function* () {},
  };
  const route = await resolveHarnessRoute(ctxWith(llm), {});
  assert.equal(route.provider, 'gateway');
  assert.equal(route.model, 'm1');
});

test('backends: explicit provider with no catalog falls through to another provider', async () => {
  const llm = {
    listProviders: () => [{ id: 'deepseek-official', name: 'DeepSeek' }, { id: 'gateway', name: 'Gateway' }],
    listModels: async (p) => (p === 'gateway' ? [{ id: 'm1', name: 'M1', provider: 'gateway' }] : []),
    stream: async function* () {},
  };
  const route = await resolveHarnessRoute(ctxWith(llm), { provider: 'deepseek-official' });
  assert.equal(route.provider, 'gateway');
  assert.equal(route.fallbackFrom, 'deepseek-official');
});

test('backends: provider hints are honored when the catalog is empty', async () => {
  const llm = {
    listProviders: () => [{ id: 'deepseek-official', name: 'DeepSeek', model: 'deepseek-reasoner' }],
    listModels: async () => [],
    stream: async function* () {},
  };
  const route = await resolveHarnessRoute(ctxWith(llm), {});
  assert.equal(route.model, 'deepseek-reasoner');
});

test('backends: explicit harness degrades to promptOnly instead of throwing', async () => {
  const backend = await createBackend({ ctx: ctxWith(emptyLlm()), cfg: { mode: 'harness' } });
  assert.equal(backend.promptOnly, true);
  assert.match(backend.describe(), /fallback/);
  assert.match(backend.fallbackReason, /cannot resolve a model id/);
});

test('backends: explicit model keeps harness mode callable', async () => {
  const backend = await createBackend({ ctx: ctxWith(emptyLlm()), cfg: { mode: 'harness', provider: 'deepseek-official', model: 'deepseek-chat' } });
  assert.equal(backend.promptOnly, false);
  assert.match(backend.describe(), /deepseek-official\/deepseek-chat/);
});
