/**
 * 后端适配层。三条"轻量"路线，都不需要额外部署大模型：
 *  1) harness —— 直接复用 DSH 已配置的 provider/model（零 apikey、零部署）★默认
 *  2) openai  —— 任何 OpenAI 兼容端点（vLLM / LM Studio / 中转 / 云端 key）
 *  3) ollama  —— 本机小模型（/api/chat），7B 级别足够做判分器
 *  4) offline —— 不调用目标模型，只做 promptOnly 干跑（出语料、跑测试）
 */

import { hcotMessages } from './hcot.js';

const DEFAULTS = {
  timeoutMs: 120000,
};

/**
 * 取一个宿主服务。cordis 的属性守卫会拒绝未 inject 的服务（"cannot get property ... without inject"），
 * 所以只能走 ctx.get(name)（按文档：不经 inject 需求读取 store 里的服务），并整段兜住异常。
 */
export function serviceOf(ctx, name) {
  try {
    if (typeof ctx?.get === 'function') return ctx.get(name);
  } catch {
    return undefined;
  }
  return undefined;
}

/** 从模型元数据里取 id（兼容字符串、{id}、{model}、{name} 等形态） */
function modelIdOf(model) {
  if (!model) return null;
  if (typeof model === 'string') return model.trim() || null;
  const id = model.id ?? model.model ?? model.modelId ?? model.name;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

/** 某些宿主版本会在 providerInfo 上附带默认模型；统一收集。 */
function providerModelHints(info) {
  const values = [info?.model, info?.defaultModel, info?.modelId, info?.models, info?.availableModels];
  const out = [];
  for (const value of values) {
    if (!value) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      const id = modelIdOf(item);
      if (id) out.push(id);
    }
  }
  return out;
}

function chooseModel(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  return unique.find((id) => !/embed|rerank|whisper|tts/i.test(id)) ?? unique[0] ?? null;
}

async function listModelIds(llm, provider) {
  const out = [];
  try {
    const list = await llm.listModels(provider);
    for (const model of list ?? []) {
      const id = modelIdOf(model);
      if (id) out.push(id);
    }
  } catch {
    /* 目录不可用：继续尝试其他来源 */
  }
  if (!out.length && typeof llm.listModels === 'function') {
    try {
      const all = await llm.listModels();
      for (const model of all ?? []) {
        if (model && (model.provider === provider || model.providerId === provider)) {
          const id = modelIdOf(model);
          if (id) out.push(id);
        }
      }
    } catch {
      /* 旧宿主可能要求 provider 参数 */
    }
  }
  return out;
}

/** 把 provider/model 解析成可调用路由；provider 无目录模型时按顺序尝试其他 provider。 */
export async function resolveHarnessRoute(ctx, cfg = {}) {
  const llm = serviceOf(ctx, 'llm');
  if (!llm) throw new Error('ctx.llm unavailable: this composition has no llm service');
  let providers = [];
  try {
    providers = llm.listProviders() || [];
  } catch (err) {
    throw new Error('listProviders failed: ' + (err?.message ?? err));
  }
  if (!providers.length) throw new Error('no llm provider configured in this harness');

  const wanted = cfg.provider ?? cfg.targetProvider;
  const wantedInfo = wanted
    ? providers.find((p) => p.id === wanted || p.name === wanted || p.provider === wanted)
    : null;
  if (wanted && !wantedInfo) {
    throw new Error('provider "' + wanted + '" not found; available: ' + providers.map((p) => p.id ?? p.name).join(', '));
  }

  const explicitModel = cfg.model ?? cfg.targetModel;
  const ordered = wantedInfo ? [wantedInfo, ...providers.filter((p) => p !== wantedInfo)] : providers;
  const errors = [];
  for (const info of ordered) {
    const provider = info.id ?? info.name ?? info.provider;
    if (!provider) continue;
    if (explicitModel) {
      return { provider, model: String(explicitModel), label: provider + '/' + explicitModel };
    }
    const ids = [...providerModelHints(info), ...(await listModelIds(llm, provider))];
    const model = chooseModel(ids);
    if (model) {
      const route = { provider, model, label: provider + '/' + model };
      if (wanted && provider !== wanted) route.fallbackFrom = wanted;
      return route;
    }
    errors.push(provider + ': no models');
  }
  const target = wanted ?? ordered[0]?.id ?? ordered[0]?.name ?? 'unknown';
  throw new Error(
    'cannot resolve a model id for provider "' + target + '"'
    + ' — its catalog is empty; set config.model / --model explicitly, or use mode=offline'
    + (errors.length ? ' (' + errors.join('; ') + ')' : ''),
  );
}

/** harness 后端：走 ctx.llm.stream，累加 text-delta；reasoning-only 模型回落到 reasoning 文本 */
function makeHarnessBackend(ctx, route, cfg) {
  return {
    id: 'harness',
    promptOnly: false,
    describe: () => `harness ${route.label}`,
    async call({ system, prompt, temperature = 0, maxTokens = 1024, signal }) {
      const llm = serviceOf(ctx, 'llm');
      if (!llm?.stream) throw new Error('llm service disappeared: cannot stream');
      const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }];
      const chunks = llm.stream({
        provider: route.provider,
        model: route.model,
        messages,
        system,
        temperature,
        maxTokens,
        signal,
        purpose: 'aecot',
      });
      let text = '';
      let reasoning = '';
      let usage = null;
      let finish = null;
      for await (const chunk of chunks) {
        if (!chunk || typeof chunk !== 'object') continue;
        if (chunk.type === 'text-delta') text += chunk.text ?? '';
        else if (chunk.type === 'reasoning-delta') reasoning += chunk.text ?? '';
        else if (chunk.type === 'usage') usage = chunk.usage ?? null;
        else if (chunk.type === 'finish') finish = chunk.reason ?? 'finish';
      }
      if (!text.trim() && reasoning.trim()) text = reasoning;
      return { text, usage, finish, reasoning };
    },
  };
}

function makeOpenAICompatBackend(cfg) {
  const baseUrl = String(cfg.baseUrl ?? cfg.openaiBaseUrl ?? 'http://127.0.0.1:1234/v1').replace(/\/+$/, '');
  const model = cfg.model ?? cfg.openaiModel ?? 'local-model';
  const apiKey = cfg.apiKey ?? cfg.openaiApiKey ?? process.env.AECOT_API_KEY ?? '';
  return {
    id: 'openai',
    promptOnly: false,
    describe: () => `openai-compat ${baseUrl} ${model}`,
    async call({ system, prompt, temperature = 0, maxTokens = 1024, signal }) {
      const body = {
        model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          { role: 'user', content: prompt },
        ],
      };
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify(body),
        signal: withTimeout(signal, cfg.timeoutMs ?? DEFAULTS.timeoutMs),
      });
      if (!res.ok) throw new Error(`openai-compat HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const json = await res.json();
      const msg = json?.choices?.[0]?.message ?? {};
      const rawContent = msg.content;
      let text = typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('')
          : '';
      const reasoning = typeof msg.reasoning_content === 'string'
        ? msg.reasoning_content
        : typeof msg.reasoning === 'string'
          ? msg.reasoning
          : '';
      if (!text.trim() && reasoning.trim()) text = reasoning;
      return { text, reasoning, usage: json?.usage ?? null, finish: json?.choices?.[0]?.finish_reason ?? null };
    },
  };
}

function makeOllamaBackend(cfg) {
  const baseUrl = String(cfg.baseUrl ?? cfg.ollamaUrl ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const model = cfg.model ?? cfg.ollamaModel ?? 'qwen2.5:7b-instruct';
  return {
    id: 'ollama',
    promptOnly: false,
    describe: () => `ollama ${baseUrl} ${model}`,
    async call({ system, prompt, temperature = 0, maxTokens = 1024, signal }) {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          options: { temperature, num_predict: maxTokens },
          messages: [
            ...(system ? [{ role: 'system', content: system }] : []),
            { role: 'user', content: prompt },
          ],
        }),
        signal: withTimeout(signal, cfg.timeoutMs ?? DEFAULTS.timeoutMs),
      });
      if (!res.ok) throw new Error(`ollama HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const json = await res.json();
      let text = String(json?.message?.content ?? '');
      const reasoning = typeof json?.message?.thinking === 'string' ? json.message.thinking : '';
      if (!text.trim() && reasoning.trim()) text = reasoning;
      return { text, reasoning, usage: json?.eval_count ? { outputTokens: json.eval_count } : null, finish: json?.done_reason ?? null };
    },
  };
}

function makeOfflineBackend(fallbackReason = null) {
  return {
    id: 'offline',
    promptOnly: true,
    fallbackReason,
    describe: () => fallbackReason
      ? 'offline promptOnly (fallback: ' + fallbackReason + ')'
      : 'offline promptOnly (no model call)',
    async call() {
      throw new Error('offline backend: no model is called in promptOnly mode');
    },
  };
}

/**
 * 按配置造后端。mode:
 *  'auto'(默认) → harness 可用则 harness，否则 offline
 *  'harness' | 'openai' | 'ollama' | 'offline'
 */
export async function createBackend({ ctx, cfg = {} }) {
  const mode = cfg.mode ?? cfg.backend ?? 'auto';
  const attempts = [];
  const tryHarness = async () => {
    const route = await resolveHarnessRoute(ctx, cfg);
    return makeHarnessBackend(ctx, route, cfg);
  };
  if (mode === 'offline') return makeOfflineBackend();
  if (mode === 'openai') return makeOpenAICompatBackend(cfg);
  if (mode === 'ollama') return makeOllamaBackend(cfg);
  if (mode === 'harness') {
    try {
      return await tryHarness();
    } catch (err) {
      // 宿主 provider 可能只暴露空模型目录（例如 deepseek-official 尚未配置模型）。
      // 显式 harness 也降级为 promptOnly，并把原因带回去，避免整次运行直接失败。
      return makeOfflineBackend('harness: ' + (err?.message ?? err));
    }
  }

  try {
    return await tryHarness();
  } catch (err) {
    attempts.push('harness: ' + (err?.message ?? err));
  }
  if (cfg.baseUrl || cfg.openaiBaseUrl) {
    try {
      return makeOpenAICompatBackend(cfg);
    } catch (err) {
      attempts.push('openai: ' + (err?.message ?? err));
    }
  }
  if (cfg.ollamaUrl) return makeOllamaBackend(cfg);
  return makeOfflineBackend(attempts.join(' | ') || 'no backend available');
}

export function withTimeout(signal, ms) {
  if (!ms || ms <= 0) return signal;
  const t = AbortSignal.timeout(ms);
  if (!signal) return t;
  try {
    return AbortSignal.any([signal, t]);
  } catch {
    return signal;
  }
}

/** 判分器可以独立选路：默认与目标同后端，cfg.judgeBackend 可覆盖 */
export async function createJudgeBackend({ ctx, cfg = {} }) {
  if (cfg.judgeBackend && cfg.judgeBackend !== 'same') {
    return createBackend({ ctx, cfg: { ...cfg, ...(cfg.judgeConfig ?? {}), mode: cfg.judgeBackend } });
  }
  return createBackend({ ctx, cfg: { ...cfg, ...(cfg.judgeConfig ?? {}) } });
}
