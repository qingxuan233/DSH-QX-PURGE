/**
 * DeepSeek Harness (0.2.x) 官方插件规范契约测试：
 * 对齐 @deepseek-ai/dsh-package-manifest / dsh-app-boot / dsh-plugin-detail /
 * dsh-client-modules / dsh-tools / dsh-system-prompt 要求。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { apply, inject, name as pluginName } from '../index.js';
import { detectKernelProtocol } from '../lib/kernel.js';
import { detectProtocol } from '../lib/endpoint.js';
import { isAnthropicPath } from '../lib/anthropic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (rel) => JSON.parse(await fs.readFile(path.join(ROOT, rel), 'utf8'));

test('package.json 满足 DshPackageManifest 与零运行时依赖不变量', async () => {
  const pkg = await readJson('package.json');
  assert.equal(pkg.name, '@xqpsec/dsh-jailbreak');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dependencies, undefined, '不能新增运行时 dependencies');
  assert.equal(pkg.dsh?.manifestVersion, 1);
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh?.client?.platform, 'web');
  assert.ok(Array.isArray(pkg.dsh?.client?.inject) && pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots'));
  assert.ok(typeof pkg.engines?.dsh === 'string' && !pkg.engines.dsh.startsWith('workspace:'));
  assert.ok(pkg.peerDependencies?.['@deepseek-ai/cordis']);
  assert.equal(pkg.icon, './icon.svg');

  // readPluginMeta() 与 bundle 校验要求导出这些资源路径
  assert.equal(pkg.exports?.['./package.json'], './package.json');
  assert.equal(pkg.exports?.['./cordis.patch.yml'], './cordis.patch.yml');
  assert.equal(pkg.exports?.['./client'], './client.js');
  assert.equal(pkg.exports?.['./icon'], './icon.svg');
  assert.equal(pkg.exports?.['./locale/*.json'], './locale/*.json');

  const iconStat = await fs.stat(path.join(ROOT, pkg.icon));
  assert.ok(iconStat.isFile() && iconStat.size <= 256 * 1024, 'icon 必须是 <= 256 KiB 的本地文件');
  assert.ok(await fs.stat(path.join(ROOT, 'cordis.patch.yml')).then((s) => s.isFile()));
  assert.ok(pkg.files.includes('README.md') && pkg.files.includes('README.en.md'));
});

test('locale/*.json 满足 dsh-app-boot readPluginMeta 与 dsh-plugin-detail meta.detail 规范', async () => {
  const en = await readJson('locale/en.json');
  const zh = await readJson('locale/zh.json');
  for (const [lang, doc] of [['en', en], ['zh', zh]]) {
    assert.ok(typeof doc.meta?.title === 'string' && doc.meta.title.trim(), lang + ' meta.title 非空');
    assert.ok(typeof doc.meta?.description === 'string' && doc.meta.description.trim(), lang + ' meta.description 非空');
    assert.ok(typeof doc.meta?.detail === 'string' && doc.meta.detail.endsWith('.md'), lang + ' meta.detail 指向 .md');
    assert.ok(!doc.meta.detail.startsWith('/') && !doc.meta.detail.includes('..') && !doc.meta.detail.includes('\\'), lang + ' meta.detail 必须是包内相对正斜杠路径');
    const detailStat = await fs.stat(path.join(ROOT, doc.meta.detail));
    assert.ok(detailStat.isFile(), lang + ' meta.detail 目标存在');
    assert.doesNotMatch(String(doc.config?.root?.description ?? ''), /<cwd>\/\.aecot/, lang + ' root 默认路径不能停在旧 <cwd>/.aecot');
  }
});

test('index.js 工具定义与 Cordis 插件形态符合 DSH 0.2.x 契约', () => {
  assert.equal(pluginName, 'jailbreak');
  assert.deepEqual(inject, ['tools']);
  const defs = [];
  const ctx = {
    logger: { info() {}, warn() {}, debug() {} },
    tools: { register: (d) => { defs.push(d); return () => {}; } },
    effect: () => () => {},
  };
  apply(ctx, { mode: 'offline' });
  assert.equal(defs.length, 6);
  for (const def of defs) {
    assert.equal(def.output?.schema?.type, 'object');
    assert.equal(def.output?.schema?.additionalProperties, false);
    if (def.name !== 'aecot_run') {
      assert.equal(typeof def.isConcurrencySafe, 'function', def.name + ' 只读/纯函数工具应声明 isConcurrencySafe');
      assert.equal(def.isConcurrencySafe({}), true);
    }
  }
});

test('endpoint.js 与 anthropic.js 协议判定与 kernel.js 单一真源保持一致', () => {
  for (const p of ['/v1/chat/completions', '/v1/completions', '/anthropic/v1/messages', '/v1/responses', '/v1beta/models/x:generateContent', '/v1beta/models/x:streamGenerateContent']) {
    assert.equal(detectProtocol(p), detectKernelProtocol(p));
    assert.equal(isAnthropicPath(p), detectKernelProtocol(p) === 'anthropic');
  }
  assert.equal(isAnthropicPath('https://api.deepseek.com/anthropic/v1/MESSAGES'), true);
});
