import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { readAudit, auditFile, AUDIT_KINDS } from '../lib/audit.js';
import { deleteRun, loadRun, exportRun, runsRoot } from '../lib/store.js';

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

  const empty = readAudit(path.join(root, 'nope'), { limit: 5 });
  assert.equal(empty.exists, false);
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(AUDIT_KINDS, ['live']);
  assert.throws(() => auditFile(root, 'gate'), /未知审计类型/);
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

test('store: runId 白名单挡住 "."、".." 与越界路径', async () => {
  const root = await tmp();
  const dir = path.join(runsRoot(root), '20261209010101-demo-abcd');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'best.json'), JSON.stringify({ goal: 'x', best: { score: 1 } }), 'utf8');

  for (const bad of ['.', '..', '../escape', 'a/b', 'x.']) {
    await assert.rejects(deleteRun(root, bad), /非法 runId|越界/, bad);
  }
  assert.equal((await fs.readdir(runsRoot(root))).length, 1, '目录必须还在');
  await assert.rejects(loadRun(root, '../'), /非法 runId/);
  await assert.rejects(exportRun(root, '../'), /非法 runId/);
  await fs.rm(root, { recursive: true, force: true });
});

