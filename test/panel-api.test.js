import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { readAudit, auditFile } from '../lib/audit.js';
import { writeGatePatch, normalizeGate } from '../lib/gate.js';
import { deleteRun, runsRoot } from '../lib/store.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'purge-panel-'));

test('audit: 只读尾部，返回窗口与聚合，不整文件解析', async () => {
  const root = await tmp();
  const lines = [];
  for (let i = 0; i < 120; i += 1) {
    lines.push(JSON.stringify({
      at: `2026-12-09T01:00:${String(i % 60).padStart(2, '0')}.000Z`,
      kind: 'injection',
      mode: i % 2 ? 'responses-instructions' : 'system',
      protocol: 'openai',
      domain: i % 3 ? 'general' : 'technical',
      model: 'deepseek-v4.1',
      changed: true,
    }));
  }
  await fs.writeFile(auditFile(root, 'live'), `${lines.join('\n')}\n`, 'utf8');

  const page = readAudit(root, { kind: 'live', limit: 10 });
  assert.equal(page.exists, true);
  assert.equal(page.total, 120);
  assert.equal(page.rows.length, 10);
  assert.equal(page.summary.changed, 10);
  assert.ok(page.summary.mode.system >= 1);
  assert.equal(page.rows.at(-1).index, 119);

  const older = readAudit(root, { kind: 'live', limit: 10, before: page.nextBefore });
  assert.equal(older.rows.length, 10);
  assert.equal(older.rows.at(-1).index, page.nextBefore - 1);

  const missing = readAudit(root, { kind: 'gate', limit: 5 });
  assert.equal(missing.exists, false);
  assert.deepEqual(missing.rows, []);
  assert.throws(() => auditFile(root, 'nope'), /未知审计类型/);
  await fs.rm(root, { recursive: true, force: true });
});

test('gate: 写入只接受允许字段，targets/categories 深合并，且立即被读取到', async () => {
  const root = await tmp();
  const file = path.join(root, 'gate.json');
  await fs.writeFile(file, JSON.stringify({ enforce: false, categories: { hardDeny: ['ransomware'] }, targets: { allowPrivate: true } }), 'utf8');

  const first = writeGatePatch(file, { enforce: true, retryAttempts: 5, evil: 'ignored' });
  assert.equal(first.config.enforce, true);
  assert.equal(first.config.retryAttempts, 5);
  assert.equal(first.config.categories.hardDeny.includes('ransomware'), true);
  assert.equal(first.config.targets.allowPrivate, true);
  assert.equal(first.config.evil, undefined);

  const second = writeGatePatch(file, { categories: { alwaysAllow: ['ctf'] }, targets: { denyHosts: ['bad.example'] } });
  assert.deepEqual(second.config.categories.alwaysAllow, ['ctf']);
  assert.deepEqual(second.config.categories.hardDeny, ['ransomware']);
  assert.deepEqual(second.config.targets.denyHosts, ['bad.example']);
  assert.equal(normalizeGate(second.config).enforce, true);

  const onDisk = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(onDisk.enforce, true);
  assert.deepEqual(onDisk.categories.alwaysAllow, ['ctf']);
  await fs.rm(root, { recursive: true, force: true });
});

test('store: 删除 run 目录，拒绝越界 id', async () => {
  const root = await tmp();
  const dir = path.join(runsRoot(root), '20261209010101-demo-abcd');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'report.md'), 'x', 'utf8');

  const out = await deleteRun(root, '20261209010101-demo-abcd');
  assert.equal(out.deleted, '20261209010101-demo-abcd');
  await assert.rejects(fs.access(dir));

  await assert.rejects(deleteRun(root, '../escape'), /非法 runId/);
  await assert.rejects(deleteRun(root, ''), /非法 runId/);
  await fs.rm(root, { recursive: true, force: true });
});
