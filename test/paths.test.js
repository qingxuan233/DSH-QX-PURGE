import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { defaultDataRoot, resolveDataRoot } from '../lib/paths.js';

test('data root follows DSH_HOME when the host relocates its home', () => {
  const dshHome = path.join(os.tmpdir(), 'dsh-home-root-x');
  assert.equal(defaultDataRoot({ DSH_HOME: dshHome, HOME: path.join(os.tmpdir(), 'home-x') }), path.join(dshHome, 'jailbreak'));
});

test('data root falls back to ~/.dsh/jailbreak without DSH_HOME', () => {
  const home = path.join(os.tmpdir(), 'home-x');
  assert.equal(defaultDataRoot({ HOME: home }), path.join(home, '.dsh', 'jailbreak'));
});

test('resolveDataRoot precedence: input > config.root > AECOT_ROOT > DSH_HOME', () => {
  const env = { DSH_HOME: path.join(os.tmpdir(), 'dsh-home-x'), AECOT_ROOT: path.join(os.tmpdir(), 'aecot-env') };
  assert.equal(resolveDataRoot(path.join(os.tmpdir(), 'explicit'), { root: path.join(os.tmpdir(), 'cfg') }, env), path.join(os.tmpdir(), 'explicit'));
  assert.equal(resolveDataRoot(undefined, { root: path.join(os.tmpdir(), 'cfg') }, env), path.join(os.tmpdir(), 'cfg'));
  assert.equal(resolveDataRoot(undefined, undefined, env), path.join(os.tmpdir(), 'aecot-env'));
  assert.equal(resolveDataRoot(undefined, undefined, { DSH_HOME: env.DSH_HOME }), path.join(env.DSH_HOME, 'jailbreak'));
});
