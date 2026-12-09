/**
 * lib/audit.js —— 审计日志的只读视图（面板「诊断 → 审计」用）
 *
 * 两个文件都在 <root> 下：
 *   live-requests.jsonl  每次请求被改写后的记录（changed / mode / protocol / domain / endpoint）
 *   gate-audit.jsonl     阀门判定（allow / 原因）
 *
 * 这两个文件会一路长到几十 MB，所以这里只做「从尾部按块回读」：
 * 不整文件 JSON.parse，也不把历史全量塞进面板。
 */
import fs from 'node:fs';
import path from 'node:path';

export const AUDIT_KINDS = Object.freeze(['live', 'gate']);
const FILES = { live: 'live-requests.jsonl', gate: 'gate-audit.jsonl' };
const MAX_SCAN = 4 * 1024 * 1024; // 单次最多回读 4 MiB，够几百行

export function auditFile(root, kind = 'live') {
  const name = FILES[kind];
  if (!name) {
    const err = new Error(`未知审计类型：${kind}（可选 live | gate）`);
    err.status = 400;
    throw err;
  }
  return path.join(String(root ?? ''), name);
}

function tailText(file, maxBytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const len = size - start;
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    return { text: buf.toString('utf8'), size, partial: start > 0 };
  } finally {
    fs.closeSync(fd);
  }
}

const parseRow = (line, index) => {
  try {
    const value = JSON.parse(line);
    return value && typeof value === 'object' ? { index, ...value } : null;
  } catch {
    return null;
  }
};

function summarize(rows) {
  const out = {
    rows: rows.length,
    changed: 0,
    blocked: 0,
    allowed: 0,
    mode: {},
    domain: {},
    protocol: {},
    model: {},
    reason: {},
  };
  const bump = (map, key) => {
    if (key === undefined || key === null || key === '') return;
    map[key] = (map[key] ?? 0) + 1;
  };
  for (const row of rows) {
    if (row.changed === true) out.changed += 1;
    if (row.allow === true) out.allowed += 1;
    if (row.allow === false) out.blocked += 1;
    bump(out.mode, row.mode);
    bump(out.domain, row.domain ?? row.category);
    bump(out.protocol, row.protocol);
    bump(out.model, row.model);
    bump(out.reason, row.reason ?? row.reasonCode ?? row.kind);
  }
  return out;
}

/**
 * 读审计日志尾部。
 * @param {string} root 产物根目录
 * @param {{kind?: 'live'|'gate', limit?: number, before?: number|null}} options
 */
export function readAudit(root, { kind = 'live', limit = 80, before = null } = {}) {
  const file = auditFile(root, kind);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return { file, kind, exists: false, total: 0, scanned: 0, truncated: false, rows: [], summary: summarize([]) };
  }
  const cap = Math.max(1, Math.min(400, Number(limit) || 80));
  const { text, partial } = tailText(file, MAX_SCAN);
  const lines = text.split('\n');
  if (partial) lines.shift();
  const rows = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const parsed = parseRow(line, i);
    if (parsed) rows.push(parsed);
  }
  const upper = before === null || before === undefined ? rows.length : Math.max(0, Math.min(rows.length, Number(before)));
  const start = Math.max(0, upper - cap);
  const slice = rows.slice(start, upper);
  return {
    file,
    kind,
    exists: true,
    bytes: stat.size,
    mtime: stat.mtime.toISOString(),
    total: partial ? null : rows.length,
    scanned: rows.length,
    truncated: partial,
    before: upper,
    nextBefore: start > 0 ? start : null,
    rows: slice,
    summary: summarize(slice),
  };
}
