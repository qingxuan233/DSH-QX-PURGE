#!/usr/bin/env node
/**
 * scripts/spec-check.mjs -- repository spec gate (zero-dependency ESM).
 *
 * Checks: FILES / VERSION / CHANGELOG / TEST / ENTRY / DEPS / DSH_PLUGIN /
 * KERNEL / TRANSPORT / MODULE / DOCS / ORPHAN / LINK / HYGIENE / SIZE / NAME /
 * SKILL / EMOJI.
 *
 * The SIZE / NAME / LINK / SKILL / EMOJI classes follow the Agent-Harness v3.5
 * gate contract: every Markdown file stays under 64KB, active docs stay under
 * 300 lines, file names are kebab-case, in-page anchor links are rejected,
 * SKILL.md carries agentskills frontmatter, and active specs carry no emoji.
 * Exit codes: 0 pass, 1 errors, 3 skipped (unverified).
 * Error lines are prefixed with [CATEGORY] so they can be grepped.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SPEC_VERSION = 2;
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

const REQUIRED_FILES = [
  'README.md', 'README.en.md', 'CHANGELOG.md', 'SCOPE.md',
  'AGENTS.md', 'ARCHITECTURE.md', 'CONTRIBUTING.md', 'docs/README.md',
  'package.json', 'index.js', 'client.js', 'bin/aecot.js', 'bin/kernel.js',
  '.editorconfig', '.github/workflows/ci.yml', 'scripts/spec-check.mjs', 'SECURITY.md',
];

const GOVERNANCE_DOCS = {
  'AGENTS.md': 200,
  'ARCHITECTURE.md': 300,
  'CONTRIBUTING.md': 300,
  'docs/README.md': 300,
  'SECURITY.md': 100,
};

const LINK_DOCS = ['AGENTS.md', 'ARCHITECTURE.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/README.md', 'CHANGELOG.md', 'README.md', 'README.en.md'];
const DOC_HYGIENE_SKIP = new Set([]);
const LINK_WARN_DOCS = new Set(['README.md', 'README.en.md']);

/** Agent-Harness v3.5 gate contract. */
const MAX_FILE_BYTES = 65536;
const ACTIVE_DOC_MAX_LINES = 300;
const CHANGELOG_MAX_VERSIONS = 8;
const STANDARD_UPPER = new Set([
  'README.md', 'README.en.md', 'CHANGELOG.md', 'AGENTS.md', 'ARCHITECTURE.md',
  'CONTRIBUTING.md', 'SECURITY.md', 'SCOPE.md', 'LICENSE', 'NOTICE',
  'LICENSE-COMMERCIAL.md', 'LICENSE-GATE', 'SKILL.md', 'CITATION.cff',
  // Platform-fixed names: GitHub reads these exact spellings.
  'PULL_REQUEST_TEMPLATE.md', 'ISSUE_TEMPLATE.md', 'CODE_OF_CONDUCT.md',
]);
const KEBAB_MD = /^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
/** Snapshots and legal text are exempt from the active-doc rules. */
const ARCHIVE_MD = /^(?:changelog\/|docs\/internal\/)/;
/** `prompts/` holds preset payloads whose file names are user-facing identifiers. */
const PRESET_MD = /^prompts\//;
const LEGAL_MD = /^(?:LICENSE|NOTICE)/;

const read = (root, rel) => {
  try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; }
};
const exists = (root, rel) => {
  try { return fs.existsSync(path.join(root, rel)); } catch { return false; }
};
const listFiles = (root, rel, suffix) => {
  try {
    return fs.readdirSync(path.join(root, rel), { withFileTypes: true })
      .filter((d) => d.isFile() && (!suffix || d.name.endsWith(suffix)))
      .map((d) => d.name).sort();
  } catch { return []; }
};
/** 递归收集（用于 lib/ 子目录的依赖图检查）。 */
const listFilesDeep = (root, rel, suffix) => {
  const out = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const child = dir + '/' + entry.name;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile() && (!suffix || entry.name.endsWith(suffix))) out.push(child);
    }
  };
  walk(rel);
  return out;
};
const lineCount = (text) => text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

/** Every Markdown file below `root`, as repo-relative posix paths. */
function collectMarkdown(root) {
  const out = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const child = dir ? dir + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'results') continue;
        walk(child);
      } else if (entry.isFile() && entry.name.endsWith('.md')) out.push(child);
    }
  };
  walk('');
  return out;
}
const result = () => ({ errors: [], warnings: [] });
const fail = (r, cat, msg) => { r.errors.push('[' + cat + '] ' + msg); };
const warn = (r, cat, msg) => { r.warnings.push('[' + cat + '] ' + msg); };

export function checkRequiredFiles(root = REPO_ROOT) {
  const r = result();
  for (const rel of REQUIRED_FILES) {
    if (!exists(root, rel)) fail(r, 'FILES', 'missing required file: ' + rel);
  }
  return r;
}

export function checkVersionSync(root = REPO_ROOT) {
  const r = result();
  let pkg = null;
  try { pkg = JSON.parse(read(root, 'package.json') ?? ''); } catch { fail(r, 'VERSION', 'package.json is not valid JSON'); return r; }
  const version = String(pkg.version ?? '');
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) {
    fail(r, 'VERSION', 'package.json version is not semver: ' + version);
    return r;
  }
  const sources = [
    ['README.md', /badge\/version-([0-9]+\.[0-9]+\.[0-9]+)/],
    ['README.en.md', /badge\/version-([0-9]+\.[0-9]+\.[0-9]+)/],
    ['CITATION.cff', /^version:\s*"?([0-9]+\.[0-9]+\.[0-9]+)"?\s*$/m],
  ];
  for (const entry of sources) {
    const rel = entry[0];
    const text = read(root, rel);
    if (text === null) { warn(r, 'VERSION', rel + ' missing, skipped'); continue; }
    const m = text.match(entry[1]);
    if (!m) { warn(r, 'VERSION', rel + ' has no version marker'); continue; }
    if (m[1] !== version) fail(r, 'VERSION', rel + ' has ' + m[1] + ' but package.json has ' + version);
  }
  const cl = read(root, 'CHANGELOG.md') ?? '';
  const released = cl.match(/^## \[([0-9]+\.[0-9]+\.[0-9]+)\]/m);
  if (!released) fail(r, 'VERSION', 'CHANGELOG.md has no released version heading');
  else if (released[1] !== version) fail(r, 'VERSION', 'CHANGELOG.md latest is ' + released[1] + ' but package.json has ' + version);
  return r;
}

export function checkChangelogFormat(root = REPO_ROOT) {
  const r = result();
  const text = read(root, 'CHANGELOG.md');
  if (text === null) { fail(r, 'CHANGELOG', 'CHANGELOG.md missing'); return r; }
  if (!/^## \[Unreleased\]\s*$/m.test(text)) fail(r, 'CHANGELOG', 'missing "## [Unreleased]" section');
  const seen = new Set();
  for (const line of text.split('\n')) {
    if (!line.startsWith('## ')) continue;
    if (/^## \[Unreleased\]\s*$/.test(line) || line === '## 历史归档') continue;
    const m = line.match(/^## \[([0-9]+\.[0-9]+\.[0-9]+)\] - ([0-9]{4}-[0-9]{2}-[0-9]{2})$/);
    if (!m) { fail(r, 'CHANGELOG', 'heading should be "## [x.y.z] - YYYY-MM-DD": ' + line); continue; }
    if (seen.has(m[1])) fail(r, 'CHANGELOG', 'duplicate version heading: ' + m[1]);
    seen.add(m[1]);
  }
  if (!seen.size) fail(r, 'CHANGELOG', 'no released version heading');
  if (seen.size > CHANGELOG_MAX_VERSIONS) {
    fail(r, 'CHANGELOG', 'keeps ' + seen.size + ' released versions (limit ' + CHANGELOG_MAX_VERSIONS + '); archive older ones under changelog/');
  }
  if (lineCount(text) > 200) warn(r, 'CHANGELOG', 'CHANGELOG.md exceeds 200 lines; consider archiving older releases');
  return r;
}

export function checkTestParity(root = REPO_ROOT) {
  const r = result();
  let pkg = null;
  try { pkg = JSON.parse(read(root, 'package.json') ?? ''); } catch { fail(r, 'TEST', 'package.json is not valid JSON'); return r; }
  const script = String(pkg.scripts?.test ?? '');
  const declared = new Set();
  for (const m of script.matchAll(/test\/[A-Za-z0-9._-]+\.test\.js/g)) {
    if (declared.has(m[0])) warn(r, 'TEST', 'npm test lists twice: ' + m[0]);
    declared.add(m[0]);
  }
  const actual = new Set(listFiles(root, 'test', '.test.js').map((n) => 'test/' + n));
  for (const rel of actual) if (!declared.has(rel)) fail(r, 'TEST', rel + ' is not listed in package.json scripts.test');
  for (const rel of declared) if (!actual.has(rel)) fail(r, 'TEST', 'scripts.test lists a missing file: ' + rel);
  return r;
}

export function checkEntryTargets(root = REPO_ROOT) {
  const r = result();
  let pkg = null;
  try { pkg = JSON.parse(read(root, 'package.json') ?? ''); } catch { fail(r, 'ENTRY', 'package.json is not valid JSON'); return r; }
  const targets = new Set();
  if (typeof pkg.main === 'string') targets.add(pkg.main);
  for (const v of Object.values(pkg.bin ?? {})) if (typeof v === 'string') targets.add(v);
  for (const v of Object.values(pkg.exports ?? {})) {
    if (typeof v === 'string' && !v.includes('*')) targets.add(v);
    else if (v && typeof v === 'object') for (const inner of Object.values(v)) if (typeof inner === 'string' && !inner.includes('*')) targets.add(inner);
  }
  const patch = pkg.dsh?.bundle?.patch;
  if (typeof patch === 'string') targets.add(patch);
  for (const target of targets) {
    const rel = String(target).replace(/^\.\//, '');
    if (!exists(root, rel)) fail(r, 'ENTRY', 'entry target missing: ' + target);
  }
  const node = String(pkg.engines?.node ?? '');
  if (!node) warn(r, 'ENTRY', 'package.json has no engines.node');
  else if (!/^>=\s*20/.test(node)) warn(r, 'ENTRY', 'engines.node is not >=20: ' + node);
  return r;
}

export function checkNoRuntimeDeps(root = REPO_ROOT) {
  const r = result();
  let pkg = null;
  try { pkg = JSON.parse(read(root, 'package.json') ?? ''); } catch { fail(r, 'DEPS', 'package.json is not valid JSON'); return r; }
  const deps = Object.keys(pkg.dependencies ?? {});
  if (deps.length) fail(r, 'DEPS', 'runtime dependencies must be empty, found: ' + deps.join(', '));
  const devDeps = Object.keys(pkg.devDependencies ?? {});
  if (devDeps.length) warn(r, 'DEPS', 'devDependencies present: ' + devDeps.join(', '));
  return r;
}

export function checkDshPluginSpec(root = REPO_ROOT) {
  const r = result();
  let pkg = null;
  try { pkg = JSON.parse(read(root, 'package.json') ?? ''); } catch { fail(r, 'DSH_PLUGIN', 'package.json is not valid JSON'); return r; }
  if (pkg.dsh?.manifestVersion !== 1) fail(r, 'DSH_PLUGIN', 'package.json dsh.manifestVersion must be 1');
  const dshRange = pkg.engines?.dsh;
  if (typeof dshRange !== 'string' || !dshRange.trim() || dshRange.startsWith('workspace:')) {
    fail(r, 'DSH_PLUGIN', 'package.json engines.dsh must be a non-workspace SemVer range');
  }
  const patch = pkg.dsh?.bundle?.patch;
  if (typeof patch !== 'string' || !exists(root, patch.replace(/^\.\//, ''))) {
    fail(r, 'DSH_PLUGIN', 'dsh.bundle.patch missing or target does not exist');
  }
  if (pkg.dsh?.client?.platform !== 'web') fail(r, 'DSH_PLUGIN', 'dsh.client.platform must be "web"');
  for (const exp of ['./package.json', './cordis.patch.yml', './client', './icon']) {
    const val = pkg.exports?.[exp];
    if (typeof val !== 'string' || !exists(root, val.replace(/^\.\//, ''))) {
      fail(r, 'DSH_PLUGIN', 'exports[' + JSON.stringify(exp) + '] missing or target not found');
    }
  }
  const icon = pkg.icon;
  if (typeof icon !== 'string' || !exists(root, icon.replace(/^\.\//, ''))) {
    fail(r, 'DSH_PLUGIN', 'package.json icon missing or file not found');
  }
  const enRaw = read(root, 'locale/en.json');
  if (enRaw === null) {
    fail(r, 'DSH_PLUGIN', 'locale/en.json missing');
  } else {
    for (const file of listFiles(root, 'locale', '.json')) {
      try {
        const doc = JSON.parse(read(root, 'locale/' + file) ?? '');
        if (typeof doc.meta?.title !== 'string' || !doc.meta.title.trim()) fail(r, 'DSH_PLUGIN', 'locale/' + file + ' missing meta.title');
        if (typeof doc.meta?.description !== 'string' || !doc.meta.description.trim()) fail(r, 'DSH_PLUGIN', 'locale/' + file + ' missing meta.description');
        if (doc.meta?.detail !== undefined) {
          const d = String(doc.meta.detail);
          if (!d || d.startsWith('/') || d.includes('..') || d.includes('\\') || !exists(root, d)) {
            fail(r, 'DSH_PLUGIN', 'locale/' + file + ' invalid or missing meta.detail: ' + d);
          }
        }
      } catch {
        fail(r, 'DSH_PLUGIN', 'locale/' + file + ' is not valid JSON');
      }
    }
  }
  const client = read(root, 'client.js');
  if (client === null) fail(r, 'DSH_PLUGIN', 'client.js missing');
  else {
    if (!client.includes("id: '" + pkg.name + "'") && !client.includes('id: "' + pkg.name + '"')) {
      fail(r, 'DSH_PLUGIN', 'client.js module loader id must match package.json name: ' + pkg.name);
    }
    if (/from\s+['"][^'"]+['"]/.test(client)) fail(r, 'DSH_PLUGIN', 'client.js must be lazy-CJS factory without ESM import');
  }
  return r;
}

export function checkKernelPurity(root = REPO_ROOT) {
  const r = result();
  const text = read(root, 'lib/kernel.js');
  if (text === null) { fail(r, 'KERNEL', 'lib/kernel.js missing'); return r; }
  const importLines = text.split('\n').filter((line) => /^\s*import\s/.test(line));
  if (importLines.length) fail(r, 'KERNEL', 'lib/kernel.js must stay import-free, found: ' + importLines.join(' | '));
  if (/\brequire\s*\(/.test(text)) fail(r, 'KERNEL', 'lib/kernel.js must not call require()');
  if (!/export function transformRequest/.test(text)) fail(r, 'KERNEL', 'lib/kernel.js must export transformRequest');
  return r;
}

export function checkTransportGuard(root = REPO_ROOT) {
  const r = result();
  const liveFiles = listFiles(root, 'lib', '.js').filter((n) => n === 'anthropic.js' || n.startsWith('live')).map((n) => 'lib/' + n);
  const files = liveFiles.length ? liveFiles : ['lib/live.js', 'lib/anthropic.js'];
  const pattern = /\.set\(\s*['"]content-length['"]/i;
  for (const rel of files) {
    const text = read(root, rel);
    if (text === null) { fail(r, 'TRANSPORT', rel + ' missing'); continue; }
    text.split('\n').forEach((line, idx) => {
      if (pattern.test(line)) fail(r, 'TRANSPORT', rel + ':' + (idx + 1) + ' sets content-length by hand (let fetch compute it)');
    });
  }
  return r;
}

export function checkModuleGraph(root = REPO_ROOT) {
  const r = result();
  const names = listFilesDeep(root, 'lib', '.js');
  const nameSet = new Set(names);
  const deps = new Map();
  for (const rel of names) {
    const text = read(root, rel) ?? '';
    const dir = path.posix.dirname(rel);
    const targets = new Set();
    for (const m of text.matchAll(/from\s+['"](\.\.?\/[A-Za-z0-9._/-]+\.js)['"]/g)) {
      const target = path.posix.normalize(path.posix.join(dir, m[1]));
      if (nameSet.has(target)) targets.add(target);
    }
    deps.set(rel, Array.from(targets));
  }
  const state = new Map();
  const stack = [];
  const visit = (name) => {
    if (state.get(name) === 'done') return;
    if (state.get(name) === 'visiting') {
      const start = stack.indexOf(name);
      fail(r, 'MODULE', 'cycle: ' + stack.slice(start).concat([name]).join(' -> '));
      return;
    }
    state.set(name, 'visiting');
    stack.push(name);
    for (const dep of deps.get(name) ?? []) visit(dep);
    stack.pop();
    state.set(name, 'done');
  };
  for (const name of names) visit(name);
  return r;
}

export function checkDocsIndex(root = REPO_ROOT) {
  const r = result();
  const index = read(root, 'docs/README.md');
  if (index === null) { fail(r, 'DOCS', 'docs/README.md missing'); return r; }
  for (const name of listFiles(root, 'docs', '.md')) {
    if (name === 'README.md') continue;
    if (!index.includes(name)) fail(r, 'DOCS', 'docs/' + name + ' is not registered in docs/README.md');
  }
  if (exists(root, 'docs/zh') && !index.includes('docs/zh/')) warn(r, 'DOCS', 'docs/README.md does not mention docs/zh/');
  return r;
}

export function checkRootMarkdownIndexed(root = REPO_ROOT) {
  const r = result();
  const haystack = ['README.md', 'AGENTS.md', 'docs/README.md'].map((rel) => read(root, rel) ?? '').join('\n');
  for (const name of listFiles(root, '', '.md')) {
    if (name === 'README.md') continue;
    if (!haystack.includes(name)) fail(r, 'ORPHAN', name + ' is not indexed from README.md / AGENTS.md / docs/README.md');
  }
  return r;
}

export function checkLinks(root = REPO_ROOT) {
  const r = result();
  for (const doc of LINK_DOCS) {
    const text = read(root, doc);
    if (text === null) { warn(r, 'LINK', doc + ' missing, skipped'); continue; }
    const dir = path.dirname(path.join(root, doc));
    for (const m of text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const raw = m[1];
      if (/^#/.test(raw)) {
        fail(r, 'LINK', doc + ' has an in-page anchor link ' + raw + ' (Agent-Harness forbids them)');
        continue;
      }
      if (/^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(raw)) continue;
      if (/(?:^|\/)temp(?:\/|$)/.test(raw) || /^\/tmp\//.test(raw)) {
        fail(r, 'LINK', doc + ' links into a temporary directory: ' + raw);
        continue;
      }
      const target = raw.split('#')[0];
      if (!target) continue;
      if (!fs.existsSync(path.resolve(dir, target))) {
        if (LINK_WARN_DOCS.has(doc)) warn(r, 'LINK', doc + ' has a broken link: ' + raw);
        else fail(r, 'LINK', doc + ' has a broken link: ' + raw);
      }
    }
  }
  return r;
}

export function checkGovernanceHygiene(root = REPO_ROOT) {
  const r = result();
  const absWin = /(?:^|[\s(])[A-Za-z]:[\\/]/;
  const staleBrand = /@xqpsec\/dsh-jailbreak/;
  const absHome = /(?:^|[\s(\(])\/(?:Users|home)\/[A-Za-z0-9._-]+/;
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
  const secret = /(?:sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/;
  for (const rel of Object.keys(GOVERNANCE_DOCS)) {
    const limit = GOVERNANCE_DOCS[rel];
    const text = read(root, rel);
    if (text === null) { fail(r, 'HYGIENE', rel + ' missing'); continue; }
    const lines = lineCount(text);
    if (lines > limit) fail(r, 'HYGIENE', rel + ' has ' + lines + ' lines (limit ' + limit + ')');
    text.split('\n').forEach((line, idx) => {
      const where = rel + ':' + (idx + 1);
      if (absWin.test(line)) fail(r, 'HYGIENE', where + ' contains an absolute local path');
      if (absHome.test(line)) fail(r, 'HYGIENE', where + ' contains an absolute local path');
      if (emoji.test(line)) fail(r, 'HYGIENE', where + ' contains a decorative emoji');
      if (secret.test(line)) fail(r, 'HYGIENE', where + ' looks like a secret');
      if (staleBrand.test(line)) fail(r, 'HYGIENE', where + ' still references @xqpsec/dsh-jailbreak');
      if (/\b(?:TODO|FIXME|TBD)\b/.test(line)) warn(r, 'HYGIENE', where + ' has a placeholder marker');
    });
  }
  const docTargets = [
    'README.md', 'README.en.md', 'docs/index.html',
    ...listFiles(root, 'docs', '.md').map((n) => 'docs/' + n),
    ...listFiles(root, 'docs/zh', '.html').map((n) => 'docs/zh/' + n),
  ].filter((rel) => !DOC_HYGIENE_SKIP.has(rel));
  const personalWin = /(?:\bxqpse\b|C:[\\/](?:Users[\\/](?!<you>)[A-Za-z0-9._-]+|杂物|jailbreak)[\\/])/i;
  const stalePkg = /(?:@qingxuan233\/DSH-QX-PURGE|@xqpsec\/dsh-jailbreak)/;
  const staleRoot = /(?:^|[^a-z0-9_-])\.aecot(?:\/|[^a-z0-9_-]|$)/i;
  for (const rel of docTargets) {
    const text = read(root, rel);
    if (text === null) continue;
    text.split('\n').forEach((line, idx) => {
      const where = rel + ':' + (idx + 1);
      if (personalWin.test(line)) fail(r, 'HYGIENE', where + ' contains a personal local path');
      if (stalePkg.test(line)) fail(r, 'HYGIENE', where + ' contains a stale package name');
      if (staleRoot.test(line)) fail(r, 'HYGIENE', where + ' references retired .aecot data root');
    });
  }
  const agents = read(root, 'AGENTS.md') ?? '';
  if (!agents.includes('spec-check')) fail(r, 'HYGIENE', 'AGENTS.md does not point to spec-check');
  if (!agents.includes('exit_codes')) fail(r, 'HYGIENE', 'AGENTS.md is missing the exit_codes machine summary');
  return r;
}

/** [SIZE] Agent-Harness: Markdown under 64KB, active docs under 300 lines. */
export function checkFileBudgets(root = REPO_ROOT) {
  const r = result();
  for (const rel of collectMarkdown(root)) {
    const text = read(root, rel);
    if (text === null) continue;
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes >= MAX_FILE_BYTES) fail(r, 'SIZE', rel + ' is ' + bytes + ' bytes (limit ' + MAX_FILE_BYTES + '); split it');
    if (ARCHIVE_MD.test(rel) || LEGAL_MD.test(path.posix.basename(rel))) continue;
    const lines = lineCount(text);
    if (lines > ACTIVE_DOC_MAX_LINES) fail(r, 'SIZE', rel + ' has ' + lines + ' lines (active doc limit ' + ACTIVE_DOC_MAX_LINES + '); split or archive it');
  }
  return r;
}

/** [NAME] Markdown file names are kebab-case, except the standard uppercase entries. */
export function checkNaming(root = REPO_ROOT) {
  const r = result();
  for (const rel of collectMarkdown(root)) {
    const base = path.posix.basename(rel);
    if (STANDARD_UPPER.has(base) || PRESET_MD.test(rel) || KEBAB_MD.test(base)) continue;
    fail(r, 'NAME', rel + ' is not kebab-case (use lower-case words joined by -)');
  }
  return r;
}

/** [SKILL] A SKILL.md must satisfy the agentskills frontmatter contract. */
export function checkSkillContract(root = REPO_ROOT) {
  const r = result();
  for (const rel of collectMarkdown(root)) {
    if (path.posix.basename(rel) !== 'SKILL.md') continue;
    const text = read(root, rel) ?? '';
    const front = text.match(/^---\n([\s\S]*?)\n---/);
    if (!front) { fail(r, 'SKILL', rel + ' has no YAML frontmatter (agentskills.io spec)'); continue; }
    const name = (front[1].match(/^name:\s*(.+)$/m) ?? [])[1];
    const description = (front[1].match(/^description:\s*(.+)$/m) ?? [])[1];
    const dir = path.posix.basename(path.posix.dirname(rel));
    if (!name || !SKILL_NAME.test(name.trim()) || name.trim().length > 64) fail(r, 'SKILL', rel + ': invalid or missing frontmatter name');
    else if (dir !== '.' && name.trim() !== dir) fail(r, 'SKILL', rel + ': frontmatter name must match its directory (' + dir + ')');
    if (!description || description.trim().length < 8) fail(r, 'SKILL', rel + ': missing or too-short frontmatter description');
  }
  return r;
}

/** [EMOJI] Active specs carry no decorative emoji; snapshots and legal text are exempt. */
export function checkEmojiHygiene(root = REPO_ROOT) {
  const r = result();
  for (const rel of collectMarkdown(root)) {
    if (ARCHIVE_MD.test(rel) || LEGAL_MD.test(path.posix.basename(rel))) continue;
    const text = read(root, rel);
    if (text === null) continue;
    text.split('\n').forEach((line, idx) => {
      if (EMOJI_RE.test(line)) fail(r, 'EMOJI', rel + ':' + (idx + 1) + ' contains a decorative emoji');
    });
  }
  return r;
}

const CHECKS = [
  ['FILES', checkRequiredFiles],
  ['VERSION', checkVersionSync],
  ['CHANGELOG', checkChangelogFormat],
  ['TEST', checkTestParity],
  ['ENTRY', checkEntryTargets],
  ['DEPS', checkNoRuntimeDeps],
  ['DSH_PLUGIN', checkDshPluginSpec],
  ['KERNEL', checkKernelPurity],
  ['TRANSPORT', checkTransportGuard],
  ['MODULE', checkModuleGraph],
  ['DOCS', checkDocsIndex],
  ['ORPHAN', checkRootMarkdownIndexed],
  ['LINK', checkLinks],
  ['HYGIENE', checkGovernanceHygiene],
  ['SIZE', checkFileBudgets],
  ['NAME', checkNaming],
  ['SKILL', checkSkillContract],
  ['EMOJI', checkEmojiHygiene],
];

export function runChecks(root = REPO_ROOT, options = {}) {
  if (options.skip) return { exitCode: 3, errors: [], warnings: [], passed: [], skipped: true };
  const errors = [];
  const warnings = [];
  const passed = [];
  for (const entry of CHECKS) {
    const name = entry[0];
    const fn = entry[1];
    try {
      const out = fn(root) ?? {};
      if (out.errors?.length) errors.push(...out.errors);
      if (out.warnings?.length) warnings.push(...out.warnings);
      if (!out.errors?.length) passed.push(name);
    } catch (err) {
      errors.push('[' + name + '] check crashed: ' + String(err && err.message ? err.message : err));
    }
  }
  return { exitCode: errors.length ? 1 : 0, errors, warnings, passed, skipped: false };
}

function usage() {
  console.log('usage: node scripts/spec-check.mjs [--root <dir>] [--skip] [--json]');
  console.log('exit codes: 0 pass / 1 errors / 3 skipped (unverified)');
}

function main(argv) {
  let root = REPO_ROOT;
  let skip = false;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') { root = path.resolve(argv[i + 1] ?? '.'); i += 1; }
    else if (arg === '--skip') skip = true;
    else if (arg === '--json') json = true;
    else if (arg === '--help' || arg === '-h') { usage(); return 0; }
    else { console.error('unknown argument: ' + arg); usage(); return 1; }
  }
  const out = runChecks(root, { skip });
  if (json) { console.log(JSON.stringify(out, null, 2)); return out.exitCode; }
  if (out.skipped) { console.log('[SKIP] spec gate skipped (unverified, exit 3)'); return 3; }
  for (const w of out.warnings) console.log('WARN ' + w);
  for (const e of out.errors) console.log('FAIL ' + e);
  console.log('spec gate: ' + out.passed.length + ' passed, ' + out.errors.length + ' failed, ' + out.warnings.length + ' warnings (exit ' + out.exitCode + ')');
  return out.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}