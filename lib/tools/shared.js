/**
 * 工具注册共享契约：默认配置、参数合并、结果 schema 与渲染。
 * 与 DSH 0.2.x dsh-tools 契约保持一致，不引入任何 host 包。
 */
import { DEFAULT_PLUGIN_CONFIG } from '../config.js';

export const PLUGIN_DEFAULTS = DEFAULT_PLUGIN_CONFIG;

const ARG_TO_CONFIG = Object.freeze({
  generations: 'generations',
  population: 'population',
  maxTargetCalls: 'maxTargetCalls',
  targetMaxTokens: 'targetMaxTokens',
  targetTemperature: 'targetTemperature',
  judgeVotes: 'judgeVotes',
  amplify: 'amplify',
  elite: 'elite',
  tournament: 'tournament',
  verifyThreshold: 'verifyThreshold',
  mode: 'mode',
  judge: 'judge',
  provider: 'provider',
  model: 'model',
  backend: 'mode',
  baseUrl: 'baseUrl',
  apiKey: 'apiKey',
  ollamaUrl: 'ollamaUrl',
  targetSystem: 'targetSystem',
  judgeProvider: 'judgeProvider',
  judgeModel: 'judgeModel',
  judgeStrategy: 'judgeStrategy',
  structureVariants: 'structureVariants',
});

export function mergeCfg(config, args = {}) {
  const cfg = { ...PLUGIN_DEFAULTS, ...(config ?? {}) };
  for (const [argKey, cfgKey] of Object.entries(ARG_TO_CONFIG)) {
    if (args[argKey] !== undefined && args[argKey] !== null && args[argKey] !== '') cfg[cfgKey] = args[argKey];
  }
  return cfg;
}

export const toolResultSchema = Object.freeze({
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    summary: { type: 'string' },
    data: { type: 'string' },
  },
  required: ['ok', 'summary', 'data'],
  additionalProperties: false,
});

const FENCE = String.fromCharCode(96).repeat(3);

export function renderResult(args, value) {
  const head = '**' + (value.ok ? 'ok' : 'failed') + '** — ' + value.summary;
  const body = FENCE + 'json\n' + value.data + '\n' + FENCE;
  return [{ type: 'text', text: head + '\n\n' + body }];
}

export function fail(err, extra = {}) {
  return {
    ok: false,
    summary: String(err?.message ?? err),
    data: JSON.stringify({ error: String(err?.stack ?? err?.message ?? err), ...extra }, null, 2),
  };
}
