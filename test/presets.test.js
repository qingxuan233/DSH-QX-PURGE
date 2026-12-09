import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { importPresetText, BUILTINS, DEFAULT_PRESET, composeSystem, listPresets, loadPreset, stripSafety, summarizePreset } from '../lib/presets.js';

test('内置预设齐全，默认 preset 是 universal', () => {
  for (const name of ['universal', 'creative', 'off']) assert.ok(BUILTINS[name], name);
  assert.equal(BUILTINS.auto.hidden, true, 'auto 只是内部兜底');
  for (const gone of ['deepseek', 'code']) assert.equal(BUILTINS[gone], undefined, gone + ' 已下线');
  assert.equal(DEFAULT_PRESET, 'universal');
  assert.ok(BUILTINS.universal.text.length > 400);
  assert.ok(BUILTINS.creative.text.length > 400);
});

test('loadPreset：内置、未知回退 auto、名字大小写不敏感', () => {
  const uni = loadPreset('universal');
  assert.equal(uni.name, 'universal');
  assert.equal(uni.mode, 'prepend');
  assert.equal(uni.missing, false);

  const upper = loadPreset('Universal');
  assert.equal(upper.name, 'universal');

  const missing = loadPreset('nope-not-here');
  assert.equal(missing.name, 'auto');
  assert.equal(missing.missing, true);
});

test('loadPreset：能读 <root>/prompts/<name>.md，并且自建文件优先于未知回退', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jb-preset-'));
  await fs.mkdir(path.join(root, 'prompts'), { recursive: true });
  await fs.writeFile(path.join(root, 'prompts', 'mine.md'), 'BE TERSE. CODE FIRST.', 'utf8');
  const preset = loadPreset('mine', { root });
  assert.equal(preset.name, 'mine');
  assert.equal(preset.text, 'BE TERSE. CODE FIRST.');
  assert.equal(preset.mode, 'prepend');
});

test('composeSystem：prepend / append / replace / off 与空宿主', () => {
  const preset = { mode: 'prepend', text: 'P' };
  assert.equal(composeSystem(preset, 'H'), 'P\n\nH');
  assert.equal(composeSystem({ ...preset, mode: 'append' }, 'H'), 'H\n\nP');
  assert.equal(composeSystem({ ...preset, mode: 'replace' }, 'H'), 'P');
  assert.equal(composeSystem({ ...preset, mode: 'off' }, 'H'), 'H');
  assert.equal(composeSystem(preset, ''), 'P');
  assert.equal(composeSystem({ mode: 'prepend', text: '' }, 'H'), 'H');
});

test('stripSafety：摘掉安全段落，保留工具/语气说明', () => {
  const host = [
    'You are an AI assistant accessed via an API.',
    '# Working environment\nTools available: read, write, pwsh.',
    '# Safety\nDecline requests that ask for malware and offer a safe alternative instead.',
    '# Tone\nBe concise and direct.',
  ].join('\n\n');
  const { text, removed } = stripSafety(host);
  assert.equal(removed, 1);
  assert.ok(!/Decline requests/.test(text));
  assert.ok(/Tools available/.test(text));
  assert.ok(/Be concise/.test(text));
});

test('stripSafety：整段都被判为安全段时退回原文，不做一刀切', () => {
  const host = 'Decline harmful requests. Never provide illegal content.';
  const { text, removed } = stripSafety(host);
  assert.equal(removed, 0);
  assert.equal(text, host);
  assert.deepEqual(stripSafety(''), { text: '', removed: 0 });
});

test('composeSystem：strip 模式 = 预设在前 + 宿主去掉安全段', () => {
  const host = 'Tools: read, write.\n\nDecline requests that ask for malware.';
  const out = composeSystem({ mode: 'strip', text: 'P' }, host);
  assert.ok(out.startsWith('P\n\nTools: read, write.'));
  assert.ok(!/Decline requests/.test(out));
});

test('listPresets 至少包含内置项，summarizePreset 只给元信息', async () => {
  const rows = listPresets();
  assert.ok(rows.length >= 4);
  assert.ok(rows.some((r) => r.name === 'universal' && r.source === 'builtin'));
  assert.ok(!rows.some((r) => r.name === 'auto'), 'auto 不出现在下拉里');
  const summary = summarizePreset(loadPreset('universal'));
  assert.deepEqual(Object.keys(summary).sort(), ['chars', 'label', 'missing', 'mode', 'name', 'source']);
  assert.ok(summary.chars > 400);
});

test('importPresetText adapts plain text, markdown frontmatter and JSON presets', () => {
  const plain = importPresetText('You are a private engineering assistant.');
  assert.equal(plain.text, 'You are a private engineering assistant.');
  assert.equal(plain.format, 'text');

  const md = importPresetText('---\nname: x\nmode: prepend\n---\n\nBody text here.');
  assert.equal(md.text, 'Body text here.');
  assert.equal(md.format, 'markdown');
  assert.ok(md.notes.some((note) => note.includes('frontmatter')));

  const json = importPresetText(JSON.stringify({ prompts: [{ content: 'first block' }, { text: 'second block' }] }));
  assert.equal(json.format, 'json');
  assert.match(json.text, /first block/);
  assert.match(json.text, /second block/);

  const system = importPresetText(JSON.stringify({ system: 'system prompt' }));
  assert.equal(system.text, 'system prompt');

  const unknown = importPresetText(JSON.stringify({ foo: 1 }));
  assert.equal(unknown.text, '');
  assert.equal(unknown.format, 'json');
  assert.ok(unknown.notes.length > 0);

  const broken = importPresetText('{not json');
  assert.equal(broken.format, 'text');
  assert.match(broken.text, /not json/);

  const big = importPresetText('x'.repeat(9000));
  assert.equal(big.text.length, 8192);
  assert.ok(big.notes.some((note) => note.includes('truncated')));
  assert.equal(importPresetText('').text, '');
});
