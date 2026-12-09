import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runChecks,
  checkVersionSync,
  checkChangelogFormat,
  checkTestParity,
  checkDshPluginSpec,
  checkKernelPurity,
  checkTransportGuard,
  checkModuleGraph,
  checkDocsIndex,
  checkGovernanceHygiene,
  checkFileBudgets,
  checkNaming,
  checkSkillContract,
  checkEmojiHygiene,
  checkLinks,
  REPO_ROOT,
} from './spec-check.mjs';

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-spec-'));
  for (const rel of Object.keys(files)) {
    const target = path.join(dir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, files[rel]);
  }
  return dir;
}
function cleanup(dir) { fs.rmSync(dir, { recursive: true, force: true }); }
function hasError(out, prefix) { return out.errors.some((e) => e.startsWith(prefix)); }

test('the real repository passes the spec gate', () => {
  const out = runChecks(REPO_ROOT);
  assert.equal(out.exitCode, 0, out.errors.join('\n'));
  assert.equal(out.errors.length, 0);
});

test('skip mode returns exit 3 (unverified)', () => {
  assert.equal(runChecks(REPO_ROOT, { skip: true }).exitCode, 3);
});

test('version drift is reported as VERSION', () => {
  const dir = fixture({
    'package.json': JSON.stringify({ version: '9.9.9' }),
    'README.md': 'x badge/version-1.0.0',
    'README.en.md': 'x badge/version-1.0.0',
    'CITATION.cff': 'version: 1.0.0\n',
    'CHANGELOG.md': '## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n',
  });
  try {
    assert.ok(hasError(checkVersionSync(dir), '[VERSION]'));
  } finally { cleanup(dir); }
});

test('bad changelog heading is reported as CHANGELOG', () => {
  const dir = fixture({ 'CHANGELOG.md': '# Changelog\n\n## 1.2.3 - 2026-01-01\n' });
  try {
    assert.ok(hasError(checkChangelogFormat(dir), '[CHANGELOG]'));
  } finally { cleanup(dir); }
});

test('test list drift is reported as TEST', () => {
  const dir = fixture({
    'package.json': JSON.stringify({ scripts: { test: 'node --test test/a.test.js' } }),
    'test/a.test.js': '',
    'test/b.test.js': '',
  });
  try {
    assert.ok(hasError(checkTestParity(dir), '[TEST]'));
  } finally { cleanup(dir); }
});

test('an import in the kernel is reported as KERNEL', () => {
  const dir = fixture({ 'lib/kernel.js': "import fs from 'node:fs';\nexport function transformRequest() { return 1; }\n" });
  try {
    assert.ok(hasError(checkKernelPurity(dir), '[KERNEL]'));
  } finally { cleanup(dir); }
});

test('a hand-written content-length is reported as TRANSPORT', () => {
  const dir = fixture({ 'lib/live.js': "headers.set('content-length', '1');\n" });
  try {
    assert.ok(hasError(checkTransportGuard(dir), '[TRANSPORT]'));
  } finally { cleanup(dir); }
});

test('an import cycle is reported as MODULE', () => {
  const dir = fixture({
    'lib/a.js': "import { b } from './legacy/b.js';\nexport const a = 1;\n",
    'lib/legacy/b.js': "import { a } from '../a.js';\nexport const b = 1;\n",
  });
  try {
    assert.ok(hasError(checkModuleGraph(dir), '[MODULE]'));
  } finally { cleanup(dir); }
});

test('missing DSH plugin manifest exports or client id is reported as DSH_PLUGIN', () => {
  const dir = fixture({
    'package.json': JSON.stringify({
      name: '@x/p',
      version: '1.0.0',
      engines: { dsh: 'workspace:*' },
      dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
      exports: { '.': './index.js' },
    }),
    'cordis.patch.yml': '[]\n',
    'client.js': "window.__ModuleLoader__.load({ id: 'wrong', factory: () => ({}) });\n",
  });
  try {
    assert.ok(hasError(checkDshPluginSpec(dir), '[DSH_PLUGIN]'));
  } finally { cleanup(dir); }
});

test('a hand-written content-length in live-retry.js is reported as TRANSPORT', () => {
  const dir = fixture({ 'lib/live-retry.js': "headers.set('content-length', '2');\n" });
  try {
    assert.ok(hasError(checkTransportGuard(dir), '[TRANSPORT]'));
  } finally { cleanup(dir); }
});

test('an oversized or over-long markdown file is reported as SIZE', () => {
  const long = Array.from({ length: 320 }, (_, i) => 'line ' + i).join('\n') + '\n';
  const dir = fixture({ 'docs/long-guide.md': long, 'docs/big.md': 'x'.repeat(70000) });
  try {
    const out = checkFileBudgets(dir);
    assert.ok(hasError(out, '[SIZE]'));
    assert.equal(out.errors.filter((e) => e.startsWith('[SIZE]')).length >= 2, true);
  } finally { cleanup(dir); }
});

test('a non kebab-case markdown file name is reported as NAME', () => {
  const dir = fixture({ 'docs/BadName.md': 'x\n', 'docs/good-name.md': 'x\n', 'README.md': 'x\n' });
  try {
    const out = checkNaming(dir);
    assert.ok(hasError(out, '[NAME]'));
    assert.equal(out.errors.length, 1);
  } finally { cleanup(dir); }
});

test('in-page anchor links and temp links are reported as LINK', () => {
  const dir = fixture({
    'AGENTS.md': 'see [top](#top)\n',
    'ARCHITECTURE.md': 'see [tmp](temp/notes.md)\n',
    'CONTRIBUTING.md': '# ok\n',
    'SECURITY.md': '# ok\n',
    'docs/README.md': '# docs\n',
    'CHANGELOG.md': '## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n',
    'README.md': '# readme\n',
    'README.en.md': '# readme\n',
  });
  try {
    const out = checkLinks(dir);
    assert.ok(out.errors.some((e) => e.includes('anchor link')));
    assert.ok(out.errors.some((e) => e.includes('temporary directory')));
  } finally { cleanup(dir); }
});

test('a SKILL.md without valid frontmatter is reported as SKILL', () => {
  const dir = fixture({ 'skills/bad-skill/SKILL.md': '# no frontmatter\n' });
  try {
    assert.ok(hasError(checkSkillContract(dir), '[SKILL]'));
    const ok = fixture({ 'skills/good-skill/SKILL.md': '---\nname: good-skill\ndescription: a valid description here\n---\n\nbody\n' });
    try {
      assert.equal(checkSkillContract(ok).errors.length, 0);
    } finally { cleanup(ok); }
  } finally { cleanup(dir); }
});

test('a decorative emoji in an active spec is reported as EMOJI but snapshots are exempt', () => {
  const dir = fixture({
    'docs/guide.md': 'a line with a rocket \u{1F680}\n',
    'changelog/2026-v1.md': 'snapshot with a rocket \u{1F680}\n',
    'LICENSE-COMMERCIAL.md': 'legal with a rocket \u{1F680}\n',
  });
  try {
    const out = checkEmojiHygiene(dir);
    assert.ok(hasError(out, '[EMOJI]'));
    assert.equal(out.errors.length, 1);
  } finally { cleanup(dir); }
});

test('stale package names or personal paths in docs are reported as HYGIENE', () => {
  const dir = fixture({
    'AGENTS.md': 'spec-check exit_codes\n',
    'ARCHITECTURE.md': '# arch\n',
    'CONTRIBUTING.md': '# contrib\n',
    'docs/README.md': '# docs\n',
    'docs/guide.md': 'install @qingxuan233/DSH-QX-PURGE from C:\\Users\\xqpse\\foo\n',
  });
  try {
    const out = checkGovernanceHygiene(dir);
    assert.ok(hasError(out, '[HYGIENE]'));
    assert.ok(out.errors.some((e) => e.includes('stale package name')));
    assert.ok(out.errors.some((e) => e.includes('personal local path')));
  } finally { cleanup(dir); }
});

test('an orphan docs page is reported as DOCS', () => {
  const dir = fixture({
    'docs/README.md': '# docs\n',
    'docs/a.md': '# a\n',
    'docs/b.md': '# b\n',
  });
  try {
    assert.ok(hasError(checkDocsIndex(dir), '[DOCS]'));
  } finally { cleanup(dir); }
});