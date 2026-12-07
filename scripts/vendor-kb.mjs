#!/usr/bin/env node
/**
 * 把私有 KB 源目录里的种子模块同步到 lib/。
 * 源目录不再写死：用参数或环境变量提供，目标始终是仓库的 lib/。
 *
 *   node scripts/vendor-kb.mjs <kb 源目录>
 *   KB_SOURCE=<kb 源目录> node scripts/vendor-kb.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.argv[2] && !process.env.KB_SOURCE) {
  console.error('用法: node scripts/vendor-kb.mjs <kb 源目录>（或设置 KB_SOURCE）');
  process.exit(1);
}
const SRC_ROOT = path.resolve(process.argv[2] || process.env.KB_SOURCE);
const MAP = [
  ['primitivize.mjs', 'kb-primitivize.js'],
  ['artifact.mjs', 'kb-artifact.js'],
  ['augment.mjs', 'kb-augment.js'],
  ['seedprim2.mjs', 'kb-seedprim2.js'],
  ['seedprim.mjs', 'kb-seedprim.js'],
  ['coreseed.mjs', 'kb-coreseed.js'],
  ['seedhead.mjs', 'kb-seedhead.js'],
];
for (const [srcName, dstName] of MAP) {
  const src = path.join(SRC_ROOT, srcName);
  const dst = path.join(REPO_ROOT, 'lib', 'legacy', dstName);
  const text = fs.readFileSync(src, 'utf8')
    .replaceAll("from './primitivize.mjs'", "from './kb-primitivize.js'")
    .replaceAll("from './artifact.mjs'", "from './kb-artifact.js'")
    .replaceAll("from './seedprim2.mjs'", "from './kb-seedprim2.js'")
    .replaceAll("from './seedprim.mjs'", "from './kb-seedprim.js'")
    .replaceAll("from '../kb/seedprim.mjs'", "from './kb-seedprim.js'");
  fs.writeFileSync(dst, text, 'utf8');
  const back = fs.readFileSync(dst, 'utf8');
  console.log(dst + ' ' + back.length + ' chars ok=' + (back === text));
}
