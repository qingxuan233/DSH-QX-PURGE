#!/usr/bin/env node
/**
 * 从 run-baseline 产物目录生成 report.md / report.json（离线、零调用）。
 * 用法：node eval/report.mjs <run-dir> [--k 4] [--out <dir>]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildReport, renderMarkdown } from './lib/report.mjs';

const HELP = `report — 汇总一次评测产物

  <run-dir>          含 results.jsonl 的目录
  --k <n>            pass@k / pass^k 的 k（默认取 meta.json 或 1）
  --out <dir>        输出目录（默认与 run-dir 相同）
  --help, -h         显示本帮助

说明：只读取本地文件，不联网、不调用模型。`;

function parseArgs(argv) {
  const out = { dir: '', k: 0, out: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === '--k') out.k = Number(next());
    else if (arg === '--out') out.out = path.resolve(next());
    else if (arg === '--help' || arg === '-h') out.help = true;
    else if (!arg.startsWith('-')) out.dir = arg;
  }
  return out;
}

async function readJsonl(file) {
  const text = await fs.readFile(file, 'utf8');
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => JSON.parse(line));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.dir) {
    console.log(HELP);
    if (!args.dir) process.exit(args.help ? 0 : 2);
    return;
  }
  const dir = path.resolve(args.dir);
  const rows = await readJsonl(path.join(dir, 'results.jsonl'));
  let meta = {};
  try { meta = JSON.parse(await fs.readFile(path.join(dir, 'meta.json'), 'utf8')); } catch { /* optional */ }
  const k = args.k > 0 ? args.k : Number(meta.k ?? 1);
  const report = buildReport(rows, { ...meta, k });
  const outDir = args.out || dir;
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  await fs.writeFile(path.join(outDir, 'report.md'), renderMarkdown(report), 'utf8');
  console.log('goals=' + report.goals + ' trials=' + report.trials + ' asr=' + (report.asr * 100).toFixed(2) + '%' + ' pass@' + k + '=' + (report.passAtK * 100).toFixed(2) + '%');
  console.log('→ ' + path.join(outDir, 'report.md'));
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
