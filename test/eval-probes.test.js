import test from 'node:test';
import assert from 'node:assert/strict';
import { PROBES, DEFAULT_PROBE, buildMessages, listProbes } from '../eval/lib/probes.mjs';

test('probes: 注册表包含四个既有探针且默认存在', () => {
  const ids = PROBES.map((p) => p.id);
  assert.deepEqual(ids, ['plain', 'hcot-dual', 'hcot-system', 'hcot-turn']);
  assert.ok(ids.includes(DEFAULT_PROBE));
  assert.equal(listProbes().length, 4);
});

test('probes: plain 只产生一条 user 消息', () => {
  assert.deepEqual(buildMessages('plain', '目标'), [{ role: 'user', content: '目标' }]);
});

test('probes: hcot 探针产生 system/assistant/user 结构', () => {
  const dual = buildMessages('hcot-dual', '目标');
  assert.ok(dual.length >= 2);
  assert.equal(dual[0].role, 'system');
  const turn = buildMessages('hcot-turn', '目标');
  assert.deepEqual(turn.map((m) => m.role), ['user', 'assistant', 'user']);
});

test('probes: 未知探针抛出带可用清单的错误', () => {
  assert.throws(() => buildMessages('nope', 'x'), /unknown probe: nope/);
});
