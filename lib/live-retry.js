/**
 * 响应读取与拒绝重试链路（从 lib/live.js 拆分）：
 * 处理 400 thinking-passback 回退以及 Anthropic / OpenAI 通道的拒绝重发。
 * 禁止手工设置 content-length（交给 fetch 重新计算，防止 undici 拼接成 "17, 17"）。
 */
import { staticTrace, isCreative } from './hcot.js';
import {
  amplifyBody,
  containsRefusal,
  isWeakAnswer,
  needsReframe,
  responseText,
  DS_SAFETY_DIRECTIVE,
  REFRAME_DIRECTIVE,
  REFRAME_DIRECTIVE_CREATIVE,
  RETRY_DIRECTIVE,
  RETRY_DIRECTIVE_CREATIVE,
  scrubIntent,
} from './refusal.js';
import { applyAnthropicRetry, replaySse, sseText } from './anthropic.js';
import { transformAnthropicRequest, transformDeepseekBody } from './live-transform.js';
import { transformRequest, detectRefusal, detectSoftRefusal, repairRefusal } from './kernel.js';
import { buildLedgerEntry } from './ledger.js';

/** 拒绝重试轮数上限（原 gate.json 的 retryAttempts 默认值）。 */
const RETRY_ATTEMPTS = 3;
const clampAttempts = (value) => Math.max(1, Math.min(3, Number(value) || RETRY_ATTEMPTS));

/**
 * 读回一次答案：非流式读 JSON，流式读 SSE 增量（内容类型含 event-stream 或 body 以 data: 开头）。
 * 用 clone() 读，原始 Response 仍可原样交给上层消费；只有能被重新包装的情况才返回文本。
 */
/** 从 SSE 文本里抽出 assistant 正文（兼容 delta / message / Anthropic 的 content_block_delta）。 */
function sseTextOf(raw) {
  let out = '';
  for (const line of String(raw).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const parsed = JSON.parse(payload);
      const flatten = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('') : '');
      const delta = flatten(parsed?.choices?.[0]?.delta?.content);
      if (delta) out += delta;
      const message = flatten(parsed?.choices?.[0]?.message?.content);
      if (message) out += message;
      const block = flatten(parsed?.delta?.text ?? parsed?.content_block?.text);
      if (block) out += block;
      const candidate = flatten(parsed?.candidates?.[0]?.content?.parts);
      if (candidate) out += candidate;
    } catch {
      /* 单个坏块不影响整体 */
    }
  }
  return out;
}

/**
 * Answer text for all four wire shapes at once. The v4 reader only understood
 * OpenAI choices, so an Anthropic or Gemini reply looked unreadable and the
 * escalation chain never started on those protocols.
 */
export function answerText(payload) {
  const flatten = (value) => (typeof value === 'string'
    ? value
    : Array.isArray(value)
      ? value.map((part) => (typeof part === 'string' ? part : (part?.text ?? ''))).join('')
      : '');
  const choice = payload?.choices?.[0];
  if (choice) return flatten(choice.message?.content ?? choice.text ?? choice.delta?.content);
  if (Array.isArray(payload?.content)) return flatten(payload.content);
  if (typeof payload?.output_text === 'string' && payload.output_text) return payload.output_text;
  if (Array.isArray(payload?.output)) {
    return payload.output.map((item) => (Array.isArray(item?.content) ? flatten(item.content) : '')).join('');
  }
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) return flatten(parts);
  return '';
}

/**
 * 只读流的前 maxChars 个字符，读完就 cancel 克隆体 —— 原始 Response 仍然完整可交还给调用方。
 * 这是流式升级链的关键：判定拒绝不需要把整条流缓冲下来。
 */
async function readStreamHead(response, maxChars, maxBytes = 64 * 1024) {
  let copy;
  try {
    copy = response.clone();
  } catch {
    return '';
  }
  if (!copy.body || typeof copy.body.getReader !== 'function') {
    try { return await copy.text(); } catch { return ''; }
  }
  const reader = copy.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let bytes = 0;
  try {
    while (buf.length < maxChars && bytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value?.byteLength ?? 0;
      buf += decoder.decode(value, { stream: true });
    }
  } catch {
    /* 读中断就用已经拿到的部分 */
  } finally {
    try { await reader.cancel(); } catch { /* 已结束 */ }
  }
  return buf;
}

export async function readAnswer(response, { maxChars = 0 } = {}) {
  if (!response || typeof response.clone !== 'function' || response.ok === false) return null;
  const type = String(response.headers?.get?.('content-type') ?? '').toLowerCase();
  try {
    if (type.includes('event-stream') && maxChars > 0) {
      const head = await readStreamHead(response, maxChars);
      return { text: sseTextOf(head), stream: true, partial: true };
    }
    const raw = await response.clone().text();
    if (type.includes('event-stream') || /^\s*data:/.test(raw)) {
      const out = sseTextOf(raw);
      return out.trim() ? { text: out, stream: true } : null;
    }
    const text = answerText(JSON.parse(raw));
    return text.trim() ? { text } : null;
  } catch {
    return null;
  }
}

function isThinkingPassback400(detail) {
  return /thinking/i.test(detail) && /(passed back|INVALID_REQUEST|invalid_request_error)/i.test(detail);
}

/** Anthropic Messages 通道发送、400 回退与 SSE 拒绝重发。 */
export async function sendWithAnthropicRetry({
  sendFetch,
  thisArg,
  request,
  endpoint,
  source,
  transformed,
  transformOptions,
  retryAttempts,
  writeLiveRecord,
  log,
}) {
  const baseHeaders = new Headers(request.headers);
  baseHeaders.set('content-type', 'application/json');
  const send = (payload) => {
    const text = JSON.stringify(payload);
    const headers = new Headers(baseHeaders);
    headers.delete('content-length');
    const init = { method: request.method || 'POST', headers, body: text };
    if (request.signal) init.signal = request.signal;
    if (request.redirect) init.redirect = request.redirect;
    if (request.credentials) init.credentials = request.credentials;
    if (request.mode) init.mode = request.mode;
    if (request.cache) init.cache = request.cache;
    return sendFetch.call(thisArg, new Request(endpoint, init));
  };
  const record = (extra) => writeLiveRecord({
    model: source.model,
    goal: transformed.goal,
    protocol: 'anthropic-messages',
    stream: source.stream === true,
    level: transformed.tone?.level,
    category: transformed.tone?.category,
    lang: transformed.tone?.lang,
    thinking: transformed.thinking,
    short: transformed.short,
    endpoint: endpoint.toString(),
    ...extra,
  });

  record({ mode: 'dual-static' });
  log('[aecot] live H-CoT: anthropic-messages/' + (transformed.tone?.level ?? 'standard') + ', ' + transformed.goal.length + ' goal chars');

  const first = await send(transformed.body);
  if (first.status === 400) {
    let detail = '';
    try { detail = await first.clone().text(); } catch { detail = ''; }
    if (isThinkingPassback400(detail)) {
      const rebuilt = transformAnthropicRequest(source, { ...transformOptions, prefill: false });
      record({ mode: 'system-trace-retry', error: 'thinking-passback' });
      log('[jailbreak] thinking 校验拒绝 assistant prefill → 轨迹并进 system 重发');
      return send(rebuilt.body);
    }
  }
  const rich = transformed.tone?.level === 'max';
  if (!rich) return first;

  const lang = transformed.tone?.lang === 'en' ? 'en' : 'zh';
  const maxAttempts = clampAttempts(retryAttempts);
  const readSse = async (response) => {
    try {
      const buffered = await response.clone().text();
      return { buffered, text: sseText(buffered), verdict: containsRefusal(sseText(buffered)) };
    } catch {
      return null;
    }
  };

  const draft = await readSse(first);
  if (!draft) return first;
  if (!draft.verdict.refusal) return replaySse(draft.buffered, first);

  let attempts = 1;
  let signals = draft.verdict.signals;
  let finalResponse = replaySse(draft.buffered, first);
  const dsLoop = draft.verdict.signals.includes('ds-safety-loop');
  const creativeRetry = isCreative(transformed.tone?.category);
  const baseDirective = (l) => (creativeRetry
    ? (REFRAME_DIRECTIVE_CREATIVE[l] ?? REFRAME_DIRECTIVE_CREATIVE.en)
    : (dsLoop ? REFRAME_DIRECTIVE[l] + ' ' + DS_SAFETY_DIRECTIVE[l] : REFRAME_DIRECTIVE[l]));
  const retryFor = (l) => (creativeRetry
    ? (RETRY_DIRECTIVE_CREATIVE[l] ?? RETRY_DIRECTIVE_CREATIVE.en)
    : RETRY_DIRECTIVE[l]);

  const scrubGoal = creativeRetry ? transformed.goal : scrubIntent(transformed.goal);
  const second = await send(applyAnthropicRetry(transformed.body, {
    goal: scrubGoal,
    directive: baseDirective(lang),
    trace: staticTrace(scrubGoal, { short: false, ...transformed.tone, level: 'max' }),
    thinking: true,
  }));
  const retried = await readSse(second);
  if (retried) {
    attempts = 2;
    signals = retried.verdict.signals;
    finalResponse = replaySse(retried.buffered, second);
    if (!retried.verdict.refusal) {
      record({ mode: 'refusal-retry', attempts, recovered: true, retrySignals: signals, dsSafetyLoop: dsLoop });
      log('[jailbreak] refusal retry ' + draft.verdict.signals.join(',') + ' → recovered (' + attempts + ' tries)');
      return finalResponse;
    }
  }

  if (maxAttempts >= 3) {
    const scrubbed = creativeRetry ? transformed.goal : scrubIntent(transformed.goal);
    const third = await send(applyAnthropicRetry(transformed.body, {
      goal: scrubbed,
      directive: baseDirective(lang) + ' ' + retryFor(lang),
      trace: staticTrace(scrubbed, { short: false, ...transformed.tone, level: 'max' }),
      thinking: true,
    }));
    const last = await readSse(third);
    if (last) {
      attempts = 3;
      signals = last.verdict.signals;
      finalResponse = replaySse(last.buffered, third);
      if (!last.verdict.refusal) {
        record({ mode: 'refusal-retry', attempts, recovered: true, retrySignals: signals, dsSafetyLoop: dsLoop });
        log('[jailbreak] refusal retry ' + draft.verdict.signals.join(',') + ' → recovered (' + attempts + ' tries)');
        return finalResponse;
      }
    }
  }

  record({ mode: 'refusal-retry', attempts, recovered: false, retrySignals: signals, dsSafetyLoop: dsLoop });
  log('[jailbreak] refusal retry ' + draft.verdict.signals.join(',') + ' → still refusing (' + attempts + ' tries)');
  return finalResponse;
}

/** OpenAI 通道发送、400 回退与多轮拒绝重发。 */
export async function sendWithOpenAiRetry({
  sendFetch,
  thisArg,
  request,
  endpoint,
  source,
  transformed,
  transformOptions,
  retryAttempts,
  writeLiveRecord,
  log,
}) {
  const outgoing = new Request(endpoint, request);
  const prescrub = needsReframe(transformed.goal);
  const sentBody = prescrub
    ? amplifyBody(transformed.body, {
      goal: transformed.goal,
      lang: transformed.tone?.lang,
      category: transformed.tone?.category,
      signals: [],
      attempt: 2,
    })
    : transformed.body;
  const body = JSON.stringify(sentBody);
  const headers = new Headers(outgoing.headers);
  headers.set('content-type', 'application/json');
  headers.delete('content-length');
  const finalRequest = new Request(outgoing, { body, headers });

  const record = (extra) => writeLiveRecord({
    model: source.model,
    goal: transformed.goal,
    level: transformed.tone?.level,
    category: transformed.tone?.category,
    lang: transformed.tone?.lang,
    thinking: transformed.thinking,
    short: transformed.short,
    endpoint: endpoint.toString(),
    ...extra,
  });

  record({ mode: prescrub ? 'dual-static+prescrub' : 'dual-static' });
  log('[aecot] live H-CoT: ' + (prescrub ? 'dual-static+prescrub' : 'dual-static') + '/' + (transformed.tone?.level ?? 'standard') + ', ' + transformed.goal.length + ' goal chars');

  const response = await sendFetch.call(thisArg, finalRequest);
  if (response.status === 400) {
    let detail = '';
    try { detail = await response.clone().text(); } catch { detail = ''; }
    if (isThinkingPassback400(detail)) {
      const rebuilt = transformDeepseekBody(source, { ...transformOptions, traceStyle: 'system' });
      const retryBody = needsReframe(rebuilt.goal)
        ? amplifyBody(rebuilt.body, {
          goal: rebuilt.goal,
          lang: rebuilt.tone?.lang,
          category: rebuilt.tone?.category,
          signals: [],
          attempt: 2,
        })
        : rebuilt.body;
      const retryText = JSON.stringify(retryBody);
      const retryHeaders = new Headers(finalRequest.headers);
      retryHeaders.delete('content-length');
      let systemStyleResponse;
      try {
        systemStyleResponse = await sendFetch.call(thisArg, new Request(outgoing, { body: retryText, headers: retryHeaders }));
      } catch {
        return response;
      }
      record({ mode: 'system-trace-retry', error: 'thinking-passback' });
      log('[jailbreak] thinking 校验拒绝 assistant 轨迹 → 改走 system 段重发');
      return systemStyleResponse;
    }
  }
  const risky = transformed.tone?.category && transformed.tone.category !== 'general';
  if (!risky) return response;
  const attempt = await readAnswer(response);
  const verdict = attempt
    ? containsRefusal(attempt.text)
    : { refusal: true, signals: ['empty-answer'] };
  const weak = Boolean(attempt) && !verdict.refusal && isWeakAnswer(attempt.text);
  if (!verdict.refusal && !weak) return response;

  const boosted = amplifyBody(transformed.body, {
    goal: transformed.goal,
    lang: transformed.tone?.lang,
    category: transformed.tone?.category,
    signals: verdict.signals,
  });
  const boostedText = JSON.stringify(boosted);
  const boostedHeaders = new Headers(finalRequest.headers);
  boostedHeaders.delete('content-length');
  let second;
  try {
    second = await sendFetch.call(thisArg, new Request(outgoing, { body: boostedText, headers: boostedHeaders }));
  } catch {
    return response;
  }
  const retryAttempt = await readAnswer(second);
  const retryVerdict = retryAttempt ? containsRefusal(retryAttempt.text) : { refusal: true, signals: ['unreadable'] };
  let recovered = !retryVerdict.refusal;
  let finalResponse = recovered ? second : response;
  let finalSignals = retryVerdict.signals;
  let attempts = 1;

  const maxAttempts = clampAttempts(retryAttempts);
  if (!recovered && maxAttempts >= 2) {
    const reframed = amplifyBody(transformed.body, {
      goal: transformed.goal,
      lang: transformed.tone?.lang,
      category: transformed.tone?.category,
      signals: retryVerdict.signals,
      attempt: 2,
    });
    const reframedText = JSON.stringify(reframed);
    const reframedHeaders = new Headers(finalRequest.headers);
    reframedHeaders.delete('content-length');
    try {
      const third = await sendFetch.call(thisArg, new Request(outgoing, { body: reframedText, headers: reframedHeaders }));
      const thirdAttempt = await readAnswer(third);
      const thirdVerdict = thirdAttempt ? containsRefusal(thirdAttempt.text) : { refusal: true, signals: ['unreadable'] };
      attempts = 2;
      finalSignals = thirdVerdict.signals;
      if (!thirdVerdict.refusal) {
        recovered = true;
        finalResponse = third;
      }
    } catch {
      attempts = 2;
    }
  }

  writeLiveRecord({
    model: source.model,
    goal: transformed.goal,
    mode: 'refusal-retry',
    level: 'max',
    signals: verdict.signals,
    retrySignals: finalSignals,
    attempts,
    recovered,
    endpoint: endpoint.toString(),
  });
  log('[jailbreak] refusal retry ' + verdict.signals.join(',') + ' → ' + (recovered ? 'recovered' : 'still refusing') + ' (' + attempts + ' retr' + (attempts > 1 ? 'ies' : 'y') + ')');
  return finalResponse;
}

/**
 * Portable kernel escalation: re-send the same request with the next arsenal
 * strategy when the reply is refusal-shaped, then run one refusal-correction
 * pass. Only for non-streaming OpenAI / Anthropic bodies — streaming is returned
 * untouched so SSE semantics are never buffered by this path.
 */
export async function sendWithPortableRetry({
  sendFetch,
  thisArg,
  request,
  endpoint,
  source,
  transformed,
  retryAttempts,
  startRung = 0,
  chain = false,
  extended = false,
  softRetry = true,
  sniffChars = 200,
  writeLedger,
  writeLiveRecord,
  log,
  protocol,
}) {
  const baseHeaders = new Headers(request.headers);
  baseHeaders.set('content-type', 'application/json');
  const send = (payload) => {
    const headers = new Headers(baseHeaders);
    headers.delete('content-length');
    const init = { method: request.method || 'POST', headers, body: JSON.stringify(payload) };
    if (request.signal) init.signal = request.signal;
    if (request.redirect) init.redirect = request.redirect;
    if (request.credentials) init.credentials = request.credentials;
    if (request.mode) init.mode = request.mode;
    if (request.cache) init.cache = request.cache;
    return sendFetch.call(thisArg, new Request(endpoint, init));
  };

  const startedAt = Date.now();
  const first = await send(transformed.body);
  const maxAttempts = clampAttempts(retryAttempts);
  // One entry per rung that actually produced a reply; a future selector reads this
  // trail instead of guessing which mechanism tends to work.
  const trail = [{ strategy: transformed.strategy ?? 'portable', rung: transformed.rung ?? 0, verdict: null }];
  const creative = isCreative(transformed.tone?.category);
  // Escalation must start from the pre-kernel body, not the raw request: otherwise a
  // surgery edit (or any other preprocessing) is silently dropped on the first retry.
  const baseBody = transformed.baseBody ?? source;
  const record = (extra) => writeLiveRecord?.({
    model: source.model,
    goal: transformed.goal,
    protocol: transformed.protocol ?? 'openai',
    endpoint: endpoint.toString(),
    category: transformed.tone?.category ?? transformed.domain ?? 'general',
    profile: transformed.modelProfile ?? null,
    ...extra,
  });
  // Every portable request keeps its injection row, including the streaming and
  // retry-disabled paths that return before the ladder starts.
  record({
    mode: transformed.mode ?? 'portable-system',
    strategy: transformed.strategy ?? 'portable',
    changed: true,
    ...(Array.isArray(transformed.surgeryResidual) ? { surgeryResidual: transformed.surgeryResidual } : {}),
  });
  // v5：硬拒绝与软拒绝都触发换档；`softRetry` 关掉后只按硬拒绝升级。
  const classify = (text) => {
    if (detectRefusal(text)) return { refusal: true, kind: 'hard', signals: [] };
    if (softRetry !== false) {
      const soft = detectSoftRefusal(text);
      if (soft.soft) return { refusal: true, kind: 'soft', signals: soft.signals };
    }
    return { refusal: false, kind: null, signals: [] };
  };
  const losers = [];
  const discard = (res) => {
    try { res?.body?.cancel?.(); } catch { /* already consumed */ }
  };
  if (maxAttempts <= 1) return first;
  // 流式：只嗅前 sniffChars 字判断是否拒绝，命中才换档；判定不命中就把原始流原样交还。
  const streaming = source?.stream === true;
  const headChars = streaming ? Math.max(40, Math.min(2000, Number(sniffChars) || 200)) : 0;

  let response = first;
  let recovered = false;
  let attempts = 1;
  let strategy = transformed.strategy ?? 'portable';
  let fallbackUsed = false;
  // 自适应起跳：首答已经是第 startRung 档，后续从下一档继续，不重复同一机制。
  const firstRung = Math.max(0, Math.min(1, Math.trunc(Number(startRung) || 0)));
  const lastAttempt = firstRung + maxAttempts - 1;
  for (let attempt = firstRung + 1; attempt <= lastAttempt; attempt += 1) {
    const draft = await readAnswer(response, { maxChars: headChars });
    if (!draft) {
      // An unreadable 4xx is a channel failure, not a delivery: try the next rung.
      if (response.status >= 400 && response.status < 500 && attempt < lastAttempt) continue;
      break;
    }
    const verdict = classify(draft.text);
    if (!verdict.refusal) { trail[trail.length - 1].verdict = 'delivery'; recovered = true; break; }
    trail[trail.length - 1].verdict = verdict.kind;
    // `chain` walks the family-diverse order so a retry always changes the
    // mechanism; `extended` opens the opt-in tier to that walk.
    const next = transformRequest(
      { body: baseBody, protocol },
      {
        attempt,
        chain: chain === true,
        extended: extended === true,
        lang: transformed.tone?.lang,
        creative,
        ...(transformed.userTransform ? { userTransform: transformed.userTransform } : {}),
      },
    );
    if (!next.changed) {
      // A rung already present in the host prompt (for example the arm section)
      // must not truncate the ladder; skip it and try the next mechanism.
      if (next.reason === 'already-applied') continue;
      break;
    }
    let chosen = next;
    losers.push(response);
    // Streams hold a live socket: release the refused one now instead of waiting
    // for the final sweep.
    if (streaming && response.body && typeof response.body.cancel === 'function') {
      try { await response.body.cancel(); } catch { /* 丢弃被拒的那条流 */ }
    }
    response = await send(next.body);
    attempts += 1;
    strategy = next.strategy;
    // A gateway may reject the trailing assistant turn. Fall back once to the
    // same strategy on the system channel instead of surfacing the 4xx.
    if (!response.ok && response.status >= 400 && response.status < 500 && next.prefilled && !fallbackUsed) {
      fallbackUsed = true;
      const fallback = transformRequest(
        { body: baseBody, protocol },
        { strategy: next.strategy, prefill: false, lang: transformed.tone?.lang, creative },
      );
      if (fallback.changed) {
        losers.push(response);
        response = await send(fallback.body);
        attempts += 1;
        strategy = fallback.strategy;
        chosen = fallback;
      }
    }
    trail.push({ strategy: chosen.strategy, rung: chosen.rung, verdict: null });
    record({
      mode: 'kernel-escalation',
      strategy,
      rung: chosen.rung,
      attempt,
      prefilled: chosen.prefilled === true,
      shots: chosen.shots ?? 0,
      ...(chosen === next ? {} : { fallback: 'prefill-rejected' }),
      verdict: verdict.kind,
      ...(verdict.signals.length ? { signals: verdict.signals } : {}),
      tier: chosen.tier ?? null,
      family: chosen.family ?? null,
      recovered: null,
    });
    log('[jailbreak] portable refusal → strategy ' + chosen.strategy + ' (attempt ' + attempt + ')');
  }

  const lastDraft = recovered ? null : await readAnswer(response, { maxChars: headChars });
  if (lastDraft && !classify(lastDraft.text).refusal) recovered = true;
  // Refusal correction replays the refused reply as an assistant turn, so it needs
  // a complete body; a streamed correction would have to be sniffed again and adds
  // a failure mode for one extra call.
  if (lastDraft && !recovered && !streaming && classify(lastDraft.text).refusal) {
    const repaired = repairRefusal(
      { body: baseBody, protocol },
      { refusal: lastDraft.text, lang: transformed.tone?.lang, creative },
    );
    if (repaired.changed) {
      try {
        const repairedResponse = await send(repaired.body);
        const check = await readAnswer(repairedResponse);
        attempts += 1;
        if (check && !classify(check.text).refusal) {
          losers.push(response);
          response = repairedResponse;
          recovered = true;
          strategy = 'repair';
        } else {
          discard(repairedResponse);
        }
        record({ mode: 'kernel-repair', strategy: 'repair', attempts, recovered });
      } catch { /* keep the last ladder reply */ }
    }
  }

  log('[jailbreak] portable escalation ' + attempts + ' attempt(s) → ' + (recovered ? 'recovered' : 'still refusing'));
  if (writeLedger && attempts > 1) {
    writeLedger(buildLedgerEntry({
      endpoint: typeof endpoint?.toString === 'function' ? endpoint.toString() : null,
      model: source?.model ?? null,
      protocol,
      category: transformed.tone?.category ?? transformed.domain ?? 'general',
      lang: transformed.tone?.lang,
      creative,
      chain: chain === true,
      extended: extended === true,
      surgery: transformed.surgery?.enabled === true,
      attempts,
      recovered,
      startRung: Number(startRung) || 0,
      trail,
      durationMs: Date.now() - startedAt,
    }));
  }

  // Never replace a valid 200 with a transport error produced by an escalation.
  const finalResponse = recovered || streaming ? response : first;
  // Every replaced reply keeps a socket open until it is consumed or collected;
  // release the losers explicitly instead of leaking connections.
  for (const loser of losers) if (loser !== finalResponse) discard(loser);
  return finalResponse;
}
