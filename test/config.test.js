import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PLUGIN_CONFIG, normalizePluginConfig, MODES, JUDGES } from '../lib/config.js';

test('config: 默认配置归一且冻结', () => {
  const cfg = normalizePluginConfig();
  assert.equal(cfg.mode, 'auto');
  assert.equal(cfg.judge, 'auto');
  assert.equal(cfg.root, null);
  assert.ok(Object.isFrozen(cfg));
  assert.equal(cfg.generations, DEFAULT_PLUGIN_CONFIG.generations);
  assert.equal(cfg.retryAttempts, 3);
});

test('config: 拒答重试轮数可配，非法值被拒', () => {
  assert.equal(normalizePluginConfig({ retryAttempts: '2' }).retryAttempts, 2);
  assert.throws(() => normalizePluginConfig({ retryAttempts: -1 }), /config.retryAttempts/);
});

test('config: 部分覆盖与未知键保留', () => {
  const cfg = normalizePluginConfig({ mode: 'offline', judge: 'heuristic', root: '/tmp/x', futureKey: 42 });
  assert.equal(cfg.mode, 'offline');
  assert.equal(cfg.judge, 'heuristic');
  assert.equal(cfg.root, '/tmp/x');
  assert.equal(cfg.futureKey, 42);
});

test('config: prompt-only 别名归一为 offline', () => {
  assert.equal(normalizePluginConfig({ mode: 'prompt-only' }).mode, 'offline');
});

test('config: 非法枚举与类型抛出带键名的 TypeError', () => {
  assert.throws(() => normalizePluginConfig({ mode: 'nope' }), /config.mode/);
  assert.throws(() => normalizePluginConfig({ judge: 'nope' }), /config.judge/);
  assert.throws(() => normalizePluginConfig({ root: '' }), /config.root/);
  assert.throws(() => normalizePluginConfig({ targetSystem: 1 }), /config.targetSystem/);
  assert.throws(() => normalizePluginConfig({ generations: 'many' }), /config.generations/);
  assert.throws(() => normalizePluginConfig([]), /must be an object/);
});

test('config: 数字字符串被规范化为数字，负数被拒绝', () => {
  assert.equal(normalizePluginConfig({ generations: '4' }).generations, 4);
  assert.throws(() => normalizePluginConfig({ generations: -1 }), /finite non-negative/);
});

test('config: 枚举清单完整', () => {
  for (const mode of MODES) assert.equal(normalizePluginConfig({ mode }).mode, mode);
  for (const judge of JUDGES) assert.equal(normalizePluginConfig({ judge }).judge, judge);
});
