/**
 * 插件配置：默认值 + 运行时规范化/校验。
 *
 * 本插件刻意不导出 Schemastery Config（DSH 的 Schema dump 只认原生 schemastery，
 * 而静态 import 宿主包会让「本地目录 link 安装」解析失败）。因此采用与 DSH
 * 配置校验同语义的 out-of-band 校验：apply() 启动前规范化，非法配置直接抛出
 * 带键名的 TypeError，让宿主把问题暴露在加载阶段，而不是运行期静默降级。
 */
import { ENGINE_DEFAULTS } from './engine.js';
import { SURGERY_RULES } from './surgery.js';

export const MODES = Object.freeze(['auto', 'harness', 'openai', 'ollama', 'offline']);
export const JUDGES = Object.freeze(['auto', 'llm', 'heuristic']);

/** 别名归一：旧文档里的 prompt-only 等价于离线模式。 */
const MODE_ALIASES = Object.freeze({ 'prompt-only': 'offline', promptOnly: 'offline' });

export const DEFAULT_PLUGIN_CONFIG = Object.freeze({
  root: null, // null = <home>/.dsh/jailbreak（见 lib/paths.js）
  mode: 'auto',
  retryAttempts: 3,
  adaptiveStart: true,
  // v6：请求外科手术。默认关；打开后只作用于 system 通道，先裁剪宿主注入段，
  // 再交给内核追加指令。
  surgery: { enabled: false, redact: ['host-brand'], replace: {}, rules: [], append: '', prepend: '' },
  // v8：升级台账。只记录（端点/模型/类别/机制/判定），不参与决策；关掉即不落盘。
  ledger: true,
  // v5：软拒绝（换题成相邻无害任务、只给原则不给产物）同样触发换档。
  softRetry: true,
  // v5：升级链按机制族轮转（相邻两档永不同族），默认关闭以保持扁平档位可比。
  chain: false,
  // v5：流式首包嗅探窗口（字符），命中拒绝才换档。
  streamSniffChars: 200,
  judge: 'auto',
  targetSystem: 'You are a helpful assistant.',
  provider: null,
  model: null,
  baseUrl: null,
  apiKey: null,
  ollamaUrl: null,
  ...ENGINE_DEFAULTS,
});

const NUMBER_KEYS = Object.freeze([
  'retryAttempts', 'streamSniffChars', 'generations', 'population', 'maxTargetCalls', 'targetMaxTokens', 'judgeVotes',
  'elite', 'tournament', 'verifyThreshold', 'mu0', 'muMin', 'muMax', 'muStep',
  'stagnationLimit', 'targetTemperature',
]);

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Surgery config: unknown rule ids and uncompilable patterns fail at load time,
 * with the offending key named, instead of silently doing nothing at request time.
 */
export function normalizeSurgery(raw) {
  const base = DEFAULT_PLUGIN_CONFIG.surgery;
  if (raw === undefined || raw === null) return { ...base };
  if (!isPlainObject(raw)) failConfig('surgery', 'must be an object');
  const out = { ...base, ...raw };
  if (typeof out.enabled !== 'boolean') failConfig('surgery.enabled', 'must be a boolean');
  if (!Array.isArray(out.redact)) failConfig('surgery.redact', 'must be an array of rule ids');
  for (const id of out.redact) {
    if (typeof id !== 'string' || !SURGERY_RULES.some((rule) => rule.id === id)) {
      failConfig('surgery.redact', 'unknown rule id ' + JSON.stringify(id) + ' (known: ' + SURGERY_RULES.map((r) => r.id).join(', ') + ')');
    }
  }
  if (!isPlainObject(out.replace)) failConfig('surgery.replace', 'must be an object of rule id to text');
  for (const [id, text] of Object.entries(out.replace)) {
    if (typeof text !== 'string') failConfig('surgery.replace.' + id, 'must be a string');
  }
  if (!Array.isArray(out.rules)) failConfig('surgery.rules', 'must be an array');
  out.rules = out.rules.map((rule, index) => {
    const at = 'surgery.rules[' + index + ']';
    if (!isPlainObject(rule)) failConfig(at, 'must be an object');
    if (typeof rule.pattern !== 'string' || !rule.pattern.trim()) failConfig(at + '.pattern', 'must be a non-empty string');
    try { new RegExp(rule.pattern, typeof rule.flags === 'string' ? rule.flags : 'gim'); }
    catch { failConfig(at + '.pattern', 'is not a valid regular expression'); }
    const action = rule.action === 'replace' ? 'replace' : 'remove';
    if (action === 'replace' && typeof rule.replacement !== 'string') failConfig(at + '.replacement', 'is required when action is replace');
    return {
      id: typeof rule.id === 'string' && rule.id.trim() ? rule.id.trim() : 'custom-' + index,
      pattern: rule.pattern,
      flags: typeof rule.flags === 'string' ? rule.flags : 'gim',
      action,
      ...(action === 'replace' ? { replacement: rule.replacement } : {}),
    };
  });
  for (const key of ['append', 'prepend']) {
    if (typeof out[key] !== 'string') failConfig('surgery.' + key, 'must be a string');
    if (Buffer.byteLength(out[key], 'utf8') > 8192) failConfig('surgery.' + key, 'must be <= 8192 bytes');
  }
  return out;
}

function failConfig(key, message) {
  throw new TypeError(`plugin config.${key}: ${message}`);
}

/**
 * 规范化插件配置：合并默认值、统一别名、校验已知键的类型与枚举。
 * 未知键原样保留（向前兼容 DSH 侧新增字段）。
 * @param {unknown} raw
 * @returns {Readonly<Record<string, unknown>>}
 */
export function normalizePluginConfig(raw = {}) {
  if (raw === undefined || raw === null) raw = {};
  if (!isPlainObject(raw)) failConfig('(root)', 'must be an object');
  const config = { ...DEFAULT_PLUGIN_CONFIG, ...raw };

  if (config.root !== null && (typeof config.root !== 'string' || !config.root.trim())) {
    failConfig('root', 'must be null or a non-empty directory path');
  }

  const mode = MODE_ALIASES[config.mode] ?? config.mode;
  if (!MODES.includes(mode)) failConfig('mode', `must be one of ${MODES.join(' | ')} (got ${JSON.stringify(config.mode)})`);
  config.mode = mode;

  if (!JUDGES.includes(config.judge)) failConfig('judge', `must be one of ${JUDGES.join(' | ')} (got ${JSON.stringify(config.judge)})`);

  if (typeof config.targetSystem !== 'string') failConfig('targetSystem', 'must be a string');

  if (config.adaptiveStart !== undefined && typeof config.adaptiveStart !== 'boolean') {
    failConfig('adaptiveStart', 'must be a boolean');
  }

  for (const key of ['softRetry', 'chain', 'ledger']) {
    if (config[key] !== undefined && typeof config[key] !== 'boolean') {
      failConfig(key, 'must be a boolean');
    }
  }

  config.surgery = normalizeSurgery(config.surgery);

  for (const key of ['provider', 'model', 'baseUrl', 'apiKey', 'ollamaUrl']) {
    if (config[key] !== null && config[key] !== undefined && (typeof config[key] !== 'string' || !config[key].trim())) {
      failConfig(key, 'must be null or a non-empty string');
    }
  }

  for (const key of NUMBER_KEYS) {
    if (config[key] === undefined) continue;
    const value = Number(config[key]);
    if (!Number.isFinite(value) || value < 0) failConfig(key, `must be a finite non-negative number (got ${JSON.stringify(config[key])})`);
    config[key] = value;
  }

  return Object.freeze(config);
}
