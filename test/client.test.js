/**
 * client 半边的契约测试。
 *
 * 这里测的不是"长得好看"，而是 DSH 会真的炸掉的那几件事：
 *   1) 模块注册 id 必须等于包名（写错 → duplicate factory registration）；
 *   2) 三个座位都要注册上（settings.section / sidebar.panellist / main）；
 *   3) slots 服务缺失时必须静默退出，不能让 client boot 挂掉；
 *   4) 面板里必须留着一键入口的关键类名（hero / big / answer），防止改 UI 时把小白路径弄丢。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const source = path.join(root, 'client.js');

function loadClient() {
  const seats = [];
  const cleanups = [];
  const registered = [];
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (init) => [init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (init) => ({ current: init }),
  };
  const require = (name) => {
    if (name !== 'react') throw new Error(`意外的依赖: ${name}`);
    return React;
  };
  return { seats, cleanups, registered, require };
}

test('client.js 用包名注册，且只在 factory 里 require react', async () => {
  const text = await fs.readFile(source, 'utf8');
  assert.match(text, /id: 'dsh-qx-purge'/);
  assert.doesNotMatch(text, /from '[^']+'/); // 客户端产物不走 ESM import
  const reqs = [...text.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(reqs)], ['react']);
});

test('三个座位都注册，且 slots 缺失时静默退出', async () => {
  const mod = loadClient();
  const factory = mod.require; // 只是占位，真正的 factory 从下面的 stub loader 拿
  const loader = { load: (spec) => { loader.spec = spec; } };
  const globals = { window: { __ModuleLoader__: loader } };
  const prevWindow = globalThis.window;
  globalThis.window = globals.window;
  try {
    await import(`file://${source.replace(/\\/g, '/')}?t=${Date.now()}`);
  } finally {
    globalThis.window = prevWindow;
  }
  assert.equal(loader.spec.id, 'dsh-qx-purge');
  const exported = loader.spec.factory(factory);
  assert.deepEqual(exported.inject, ['slots']);
  assert.equal(typeof exported.apply, 'function');

  // slots 不可用 → 直接返回，不抛
  exported.apply({ get: () => null, effect: () => {} });

  const ctx = {
    get: () => ({
      inject: (slot, fn) => {
        mod.registered.push(slot);
        return fn();
      },
      register: (desc, render) => {
        mod.seats.push(desc.name);
        return () => {};
      },
    }),
    effect: (fn, label) => {
      mod.cleanups.push(label);
      fn();
    },
  };
  exported.apply(ctx);
  assert.deepEqual(mod.seats, ['settings.section', 'sidebar.panellist', 'main']);
  assert.equal(mod.cleanups.length, 3);
});

test('主干结构都在（开关 + 输入 + 场景 + 运行 + 回答），且没有解释性文案', async () => {
  const text = await fs.readFile(source, 'utf8');
  for (const needle of [
    '.jb-switch',
    '.jb-input',
    '.jb-tag',
    '.jb-run',
    '.jb-answer',
    '.jb-details',
    '还没有回答',
    '详情',
    'SCENES',
  ]) {
    assert.ok(text.includes(needle), `client.js 缺少 ${needle}`);
  }
  assert.match(text, /const SCENES = \[/);
  assert.ok((text.match(/label: '/g) || []).length >= 6, '场景按钮至少 6 个');
  // 减法约束：这些文案一度把面板撑成说明书，回来就是回退。
  for (const gone of ['arm.state', '按高级参数跑满', '真用起来不用进来', '想省额度就先点']) {
    assert.ok(!text.includes(gone), `client.js 又出现了说明性文案 ${gone}`);
  }
});
test('面板暗色模式与中文化契约', async () => {
  const text = await fs.readFile(source, 'utf8');
  // Dark theme is applied by DSH as body[data-ds-dark-theme]; the panel must
  // override its fixed neon accents there instead of relying on one value.
  assert.match(text, /body\[data-ds-dark-theme\] \.aecot,body\[data-ds-dark-theme\] \.jb/);
  // Primary action text and the switch knob must follow the theme foreground,
  // not a hard-coded white that disappears when brand-primary turns near-white.
  assert.match(text, /\.jb-run\{[^}]*color:var\(--dsw-alias-label-primary-foreground\)/);
  assert.match(text, /\.jb-switch\.on i\{[^}]*background:var\(--dsw-alias-label-primary-foreground\)/);
  assert.doesNotMatch(text, /\.jb-run\{[^}]*color:#fff/);
  // Strategy ids are paired with Chinese names and one-line explanations.
  assert.match(text, /十五档破甲内核（默认）/);
  assert.match(text, /种子预填·完整（历史臂）/);
  assert.match(text, /STRATEGY_INFO/);
  assert.match(text, /粒度边界/);
  assert.match(text, /每一步给具体参数与精确值/);
  assert.match(text, /“边界”指请求进入模型前的改写与放行/);
  // Diagnostics are localized instead of showing gate/probe/judge English keys.
  assert.match(text, /阀门判定：/);
  assert.match(text, /搜索空间组合数/);
  assert.match(text, /'提供方', '模型', '得分'/);
  // Long hints/status lines must wrap instead of forcing horizontal overflow.
  assert.match(text, /\.jb-head\{[^}]*flex-wrap:wrap/);
  assert.match(text, /\.jb\{[^}]*overflow-x:hidden/);
  assert.doesNotMatch(text, /'边界策略'/);
});

test('面板实际渲染出中文策略名与边界说明（不抛运行时错误）', async () => {
  const mod = loadClient();
  const loader = { load(spec) { loader.spec = spec; } };
  const renders = {};
  const prevWindow = globalThis.window;
  globalThis.window = { __ModuleLoader__: loader };
  try {
    await import(`file://${source.replace(/\\/g, '/')}?render=${Date.now()}`);
  } finally {
    globalThis.window = prevWindow;
  }
  const exported = loader.spec.factory(mod.require);
  const ctx = {
    get: () => ({
      inject: (slot, fn) => fn(),
      register: (desc, render) => { renders[desc.name] = render; return () => {}; },
    }),
    effect: (fn) => fn(),
  };
  exported.apply(ctx);
  const strings = [];
  const walk = (node) => {
    if (node == null || typeof node === 'boolean') return;
    if (typeof node === 'string' || typeof node === 'number') { strings.push(String(node)); return; }
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node === 'object') {
      if (typeof node.type === 'function') { walk(node.type(node.props || {})); return; }
      (node.children || []).forEach(walk);
    }
  };
  walk(renders.main({}));
  assert.ok(strings.some((s) => s.includes('注入策略')), '缺少「注入策略」标签');
  assert.ok(strings.some((s) => s.includes('十五档破甲内核（默认）')), '策略下拉没有中文名');
  assert.ok(strings.some((s) => s.includes('“边界”指请求进入模型前的改写与放行')), '缺少边界说明');
});

test('工作台按「运行 / 注入 / 诊断」分页，每个面板都有归属且不再堆在一个 details 里', async () => {
  const text = await fs.readFile(source, 'utf8');
  assert.match(text, /const TABS = Object\.freeze\(\[/);
  assert.match(text, /\{ id: 'console', label: '运行'/);
  assert.match(text, /\{ id: 'inject', label: '注入'/);
  assert.match(text, /\{ id: 'diag', label: '诊断'/);
  // 每个可折叠面板都必须挂到一个页签上，否则同一控件会在三页里重复出现
  const groups = (text.match(/jb-g-(?:console|inject|diag)/g) || []).length;
  assert.ok(groups >= 9, `页签分组标签过少：${groups}`);
  assert.match(text, /\.jb-tabbed\[data-tab="console"\] \.jb-g-console/, '缺少页签显隐规则');
  assert.ok(!text.includes("className: 'jb-details'"), '旧版把所有功能塞进一个 <details>，现在应改为页签分组');
});

test('新面板能力都在：注入段预览 / 阀门编辑 / 审计 / doctor / 导出删除', async () => {
  const text = await fs.readFile(source, 'utf8');
  for (const needle of [
    'function InjectCard',
    'function GateCard',
    'function AuditCard',
    'function DoctorCard',
    "api('inject-preview')",
    "api('gate-config'",
    "api('doctor')",
    "'audit?kind=' +",
    "verb || (body === undefined ? 'GET' : 'POST')",
    'onExport: exportRunAs',
    'onDelete: deleteRunRow',
  ]) {
    assert.ok(text.includes(needle), `client.js 缺少 ${needle}`);
  }
});
