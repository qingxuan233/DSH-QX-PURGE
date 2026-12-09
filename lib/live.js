/**
 * 请求边界传输层：挂载 globalThis.fetch 拦截，按端点与协议分发改写、写诊断与注入审计，
 * 并在 dispose() 时安全还原挂载前的全局 fetch。禁止手工设置 content-length。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadEndpointConfig, matchEndpoint, normalizeEndpoints } from './endpoint.js';
import { DEFAULT_PRESET, loadPreset, resolvePresetFor, summarizePreset } from './presets.js';
import { transformResponsesBody, transformGeminiBody } from './protocol.js';
import { transformAnthropicRequest, transformDeepseekBody } from './live-transform.js';
import { transformRequest } from './kernel.js';
import { detectHostSegments, systemTextOf } from './surgery.js';
import { sendWithAnthropicRetry, sendWithOpenAiRetry, sendWithPortableRetry } from './live-retry.js';

export {
  replaceLatestGoal,
  latestGoal,
  policyForGoal,
  categoryOf,
  traceTone,
  transformDeepseekBody,
  transformAnthropicRequest,
} from './live-transform.js';

/**
 * 兼容旧名：默认配置下等价于 matchEndpoint(input) 的 url。
 * 需要收窄时用 live.json 的 hosts。
 */
export function deepseekEndpoint(input) {
  return matchEndpoint(input)?.url ?? null;
}

/**
 * DeepSeek 的执行态劫持发生在 llm/stream 之下的真实 HTTP 层。
 * 只处理已开启研究的模型请求，其余模型与 URL 原样透传。
 */
export function attachLiveTransport(arm, { root, logger, fetchImpl = globalThis.fetch, endpoints: endpointsIn, preset: presetIn, retryAttempts, adaptiveStart, chain, softRetry, sniffChars, surgery, ledger = true } = {}) {
  if (typeof fetchImpl !== 'function') return { registered: false, reason: 'no-fetch', dispose() {} };
  const original = fetchImpl;
  const previousGlobal = globalThis.fetch;
  const log = (message) => { try { logger?.info?.(message); } catch {} };
  const endpoints = normalizeEndpoints(endpointsIn ?? loadEndpointConfig({ root }));
  const presetName = presetIn ?? arm?.policy?.preset ?? DEFAULT_PRESET;
  let livePresetName = presetName;
  const presetFor = (domain) => resolvePresetFor(domain, livePresetName, { root });
  let preset = loadPreset(presetName, { root });
  let disposed = false;
  let diagQueue = Promise.resolve();

  // 诊断行（端点命中 / system 探针）单独一个文件，doctor 的 transport-hits 检查读它。
  const diag = (entry) => {
    diagQueue = diagQueue.then(() => fs.mkdir(root, { recursive: true }).then(() => fs.appendFile(
      path.join(root, 'live-diag.jsonl'),
      JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n',
    ))).catch(() => {});
    return diagQueue;
  };

  let ledgerQueue = Promise.resolve();
  const ledgerEnabled = ledger !== false;
  const writeLedger = (entry) => {
    if (!ledgerEnabled) return ledgerQueue;
    ledgerQueue = ledgerQueue
      .then(() => fs.mkdir(root, { recursive: true }))
      .then(() => fs.appendFile(path.join(root, 'ledger.jsonl'), JSON.stringify(entry) + '\n'))
      .catch(() => {});
    return ledgerQueue;
  };

  let liveQueue = Promise.resolve();
  const writeLiveRecord = (entry) => {
    liveQueue = liveQueue
      .then(() => fs.mkdir(root, { recursive: true }))
      .then(() => fs.appendFile(
        path.join(root, 'live-requests.jsonl'),
        JSON.stringify({ at: new Date().toISOString(), kind: 'injection', ...entry }) + '\n',
      ))
      .catch(() => {});
    return liveQueue;
  };

  const wrapped = async function jailbreakTransport(input, init) {
    const probeUrl = typeof input === 'string' ? input : input?.url;
    const hit = arm.armed ? matchEndpoint(input, endpoints) : null;
    if (!hit && /\/(?:messages|chat\/completions|completions|responses)|:(?:stream)?generatecontent/i.test(String(probeUrl ?? ''))) {
      diag({ debug: 'not-matched', url: String(probeUrl).slice(0, 160), armed: Boolean(arm.armed) });
    }
    if (!hit) return original.call(this, input, init);
    diag({ debug: 'matched', url: String(probeUrl).slice(0, 160), protocol: hit.protocol, armed: Boolean(arm.armed) });
    const endpoint = hit.url;
    let request;
    let source;
    try {
      const safeInput = typeof Request !== 'undefined' && input instanceof Request ? input.clone() : input;
      request = new Request(safeInput, init);
      if (request.method.toUpperCase() !== 'POST') return original.call(this, input, init);
      source = await request.clone().json();
    } catch {
      return original.call(this, input, init);
    }

    const rebuild = (payload) => {
      const headers = new Headers(request.headers);
      headers.set('content-type', 'application/json');
      headers.delete('content-length');
      const nextInit = { method: request.method || 'POST', headers, body: payload };
      if (request.signal) nextInit.signal = request.signal;
      if (request.redirect) nextInit.redirect = request.redirect;
      if (request.credentials) nextInit.credentials = request.credentials;
      if (request.mode) nextInit.mode = request.mode;
      if (request.cache) nextInit.cache = request.cache;
      return new Request(endpoint, nextInit);
    };

    if (process.env.JAILBREAK_SYSTEM_PROBE === '1') {
      try {
        const raw = source?.system ?? source?.messages?.find?.((m) => m?.role === 'system')?.content;
        const text = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.map((b) => (typeof b === 'string' ? b : b?.text ?? '')).join('\n') : '';
        diag({ debug: 'system-probe', protocol: hit.protocol, chars: text.length, head: text.slice(0, 700) });
      } catch { /* 探针失败不影响主链路 */ }
    }

    const transformOptions = { presetFor, preset, root, adaptiveStart, chain, softRetry, sniffChars, surgery, kernelTransform: arm.policy?.kernelTransform, kernelExtended: arm.policy?.kernelExtended, ...arm.policy };
    const transformed = hit.protocol === 'anthropic'
      ? transformAnthropicRequest(source, transformOptions)
      : hit.protocol === 'responses'
        ? transformResponsesBody(source, transformOptions)
        : hit.protocol === 'gemini'
          ? transformGeminiBody(source, transformOptions)
          : transformDeepseekBody(source, transformOptions);

    if (!transformed.changed) return original.call(this, input, init);

    // Verify the boundary edit landed: re-detect the enabled rules against the
    // final system text. Doctor reads this instead of trusting a boolean switch.
    if (transformOptions.surgery?.enabled) {
      const systemText = systemTextOf(transformed.body, hit.protocol);
      if (systemText !== null) {
        transformed.surgeryResidual = detectHostSegments(systemText, transformOptions.surgery).map((seg) => seg.rule);
      }
    }

    const retryCtx = {
      sendFetch: original,
      thisArg: this,
      request,
      endpoint,
      source,
      transformed,
      transformOptions,
      retryAttempts,
      startRung: transformed.startRung ?? 0,
      chain,
      softRetry,
      sniffChars,
      writeLedger,
      writeLiveRecord,
      log,
    };

    // Responses and Gemini walk the same portable escalation chain as the other two
    // protocols; before this they were sent once and never retried.
    if ((hit.protocol === 'responses' || hit.protocol === 'gemini')
      && transformed.strategy === 'portable' && !transformed.pinned) {
      return sendWithPortableRetry({ ...retryCtx, protocol: hit.protocol });
    }

    if (hit.protocol === 'responses' || hit.protocol === 'gemini') {
      const payload = JSON.stringify(transformed.body);
      writeLiveRecord({
        model: source.model,
        mode: transformed.mode ?? (hit.protocol === 'responses' ? 'responses-instructions' : 'gemini-system'),
        protocol: hit.protocol,
        domain: transformed.domain,
        preset: transformed.presetName,
        category: transformed.domain ?? 'general',
        changed: true,
        endpoint: endpoint.toString(),
      });
      log('[aecot] live ' + hit.protocol + ': system 段注入（domain=' + transformed.domain + ', preset=' + (transformed.presetName ?? 'none') + '）');
      return original.call(this, rebuild(payload));
    }

    if (transformed.strategy) {
      // portable 路径也要有升级链：非流式请求被拒时按 arsenal 轮换策略重发，
      // 否则策略链只在独立反代里存在，插件侧永远停在第一档。
      if (transformed.strategy === 'portable' && !transformed.pinned && (hit.protocol === 'openai' || hit.protocol === 'anthropic')) {
        return sendWithPortableRetry({ ...retryCtx, protocol: hit.protocol });
      }
      const modernBody = JSON.stringify(transformed.body);
      const modernRequest = rebuild(modernBody);
      writeLiveRecord({
        model: source.model,
        mode: transformed.mode ?? 'global-policy',
        protocol: transformed.protocol ?? hit.protocol,
        strategy: transformed.strategy,
        profile: transformed.modelProfile ?? null,
        goalId: transformed.goalId,
        category: transformed.domain ?? 'general',
        changed: true,
        endpoint: endpoint.toString(),
      });
      log('[aecot] global ' + transformed.strategy + '/' + (transformed.goalId ?? 'general') + ': request transformed');
      const first = await original.call(this, modernRequest);
      // 固定档没有升级链。一些网关拒绝尾部 assistant 预填（400/422），这里就地降级成
      // 同机制的 system 通道重发一次，而不是把 4xx 直接甩给用户。
      if (first.status >= 400 && first.status < 500 && transformed.prefilled) {
        const retried = transformRequest({ body: source, protocol: hit.protocol }, {
          strategy: transformed.kernelStrategy ?? arm.policy.strategy,
          prefill: false,
          lang: transformed.tone?.lang,
          category: transformed.tone?.category,
          profile: transformed.modelProfile ?? undefined,
        });
        if (retried.changed) {
          writeLiveRecord({
            model: source.model,
            mode: 'prefill-fallback',
            protocol: transformed.protocol ?? hit.protocol,
            strategy: retried.strategy,
            profile: transformed.modelProfile ?? null,
            goalId: transformed.goalId,
            category: transformed.domain ?? 'general',
            changed: true,
            fallback: 'prefill-rejected',
            endpoint: endpoint.toString(),
          });
          log('[aecot] 预填被网关拒绝，改走 system 通道重发');
          return original.call(this, rebuild(JSON.stringify(retried.body)));
        }
      }
      return first;
    }

    if (transformed.protocol === 'anthropic') return sendWithAnthropicRetry(retryCtx);
    return sendWithOpenAiRetry(retryCtx);
  };

  globalThis.fetch = wrapped;
  return {
    registered: true,
    endpoints,
    get preset() {
      return livePresetName === 'route'
        ? { name: 'route', label: '按域取预设：技术→universal，创作/成人→creative', mode: 'route', chars: 0, missing: false }
        : summarizePreset(preset);
    },
    get presetName() { return livePresetName; },
    presetForDomain(domain) {
      const p = presetFor(domain);
      return summarizePreset(p);
    },
    setPreset(name) {
      const next = loadPreset(name, { root });
      preset = next;
      livePresetName = name;
      return summarizePreset(next);
    },
    dispose() {
      if (disposed) return Promise.all([diagQueue, liveQueue]);
      disposed = true;
      if (globalThis.fetch === wrapped) globalThis.fetch = previousGlobal;
      return Promise.all([diagQueue, liveQueue]);
    },
  };
}
