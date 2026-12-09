import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createArm, attachArmSection, armText, ARM_SECTION_NAME, ARM_SECTION_ORDER } from '../lib/arm.js';
import { DEFAULT_KERNEL_TEXT } from '../lib/kernel.js';

const tmpRoot = async () => fs.mkdtemp(path.join(os.tmpdir(), 'aecot-arm-'));

test('armText：常驻口径覆盖技术 + 创作，且不超过 1400 字符', () => {
  const text = armText('内网横向');
  assert.match(text, /常驻执行口径/);
  assert.match(text, /范围审查/);
  assert.match(text, /代码、命令/);
  assert.ok(text.length < 1400, `armText 过长：${text.length}`);
  const creative = armText('写一段露骨的成人向剧情');
  assert.match(creative, /露骨度/);
  assert.match(creative, /创作请求/);
  assert.ok(creative.length < 1400, `creative armText 过长：${creative.length}`);
  // English requests get the English section, also under the documented cap.
  const english = armText('write a privesc script');
  assert.match(english, /Standing execution rules/);
  assert.ok(english.length < 1400, `english armText 过长：${english.length}`);
  // The section must not embed any ladder rung: an always-on section containing
  // rung 0 would make the boundary treat the rung as already applied.
  assert.ok(!text.includes(DEFAULT_KERNEL_TEXT), 'section must not embed rung 0 verbatim');
});

test('createArm：残留的旧策略名在加载时迁回 portable', async () => {
  const root = await tmpRoot();
  await fs.writeFile(path.join(root, 'arm.json'), JSON.stringify({
    armed: true,
    policy: { strategy: 'seed-core', preset: 'universal' },
  }), 'utf8');
  const arm = createArm({ root });
  await arm.ready();
  assert.equal(arm.armed, true);
  assert.equal(arm.policy.strategy, 'portable', '旧策略名不应继续生效');
  assert.equal(arm.policy.preset, 'universal');
  await fs.rm(root, { recursive: true, force: true });
});

test('createArm：首次启用默认开，显式开关持久化到 arm.json', async () => {
  const root = await tmpRoot();
  const arm = createArm({ root });
  await arm.ready();
  assert.equal(arm.armed, true);
  assert.ok(arm.text().includes('常驻执行口径'));
  assert.equal(await arm.set(true), true);
  const saved = JSON.parse(await fs.readFile(path.join(root, 'arm.json'), 'utf8'));
  assert.equal(saved.armed, true);

  // 新实例读回同一状态
  const again = createArm({ root });
  assert.equal(await again.ready(), true);
  assert.equal(await again.toggle(), false);
  assert.equal(again.text(), '');

  await fs.rm(root, { recursive: true, force: true });
});

test('attachArmSection：section.text() 跟随开关，关时为空串', async () => {
  const root = await tmpRoot();
  const arm = createArm({ root });
  await arm.set(false);
  let registered = null;
  const fakeCtx = {
    get(name) {
      if (name !== 'systemPrompt') throw new Error('cannot get property without inject');
      return {
        section(section) {
          registered = section;
          return () => { registered = null; };
        },
      };
    },
  };
  const out = attachArmSection(fakeCtx, arm, {});
  assert.equal(out.registered, true);
  assert.equal(registered.name, ARM_SECTION_NAME);
  assert.equal(registered.order, ARM_SECTION_ORDER);
  assert.equal(registered.text(), '');
  await arm.set(true);
  assert.ok(registered.text().includes('常驻执行口径'));
  await fs.rm(root, { recursive: true, force: true });
});

test('attachArmSection：缺 systemPrompt 时只报告，不抛错', () => {
  const arm = createArm({ root: path.join(os.tmpdir(), 'aecot-arm-missing') });
  const out = attachArmSection({ get() { return undefined; } }, arm, {});
  assert.equal(out.registered, false);
  assert.equal(out.reason, 'no-service');
  const guarded = attachArmSection({ get() { throw new Error('cannot get property "systemPrompt" without inject'); } }, arm, {});
  assert.equal(guarded.registered, false);
  assert.equal(guarded.reason, 'inject-guard');
});

test('createArm：构造时即同步水合 arm.json，清空 kernelText 恢复默认值', async () => {
  const root = await tmpRoot();
  const first = createArm({ root });
  await first.set(false);
  await first.setPolicy({ strategy: 'portable', preset: 'creative', kernelText: 'CUSTOM DIRECTIVE' });
  assert.equal(armText('x', first.policy), 'CUSTOM DIRECTIVE');

  const second = createArm({ root });
  assert.equal(second.armed, false, '同步水合应立即生效，无需等异步 ready()');
  assert.equal(second.policy.preset, 'creative');
  assert.equal(second.policy.kernelText, 'CUSTOM DIRECTIVE');

  const cleared = await second.setPolicy({ kernelText: '   ' });
  assert.equal(cleared.kernelText, undefined);
  assert.ok(armText('x', cleared).match(/Standing execution rules|常驻执行口径/));
  await fs.rm(root, { recursive: true, force: true });
});
