import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { detectKernelProtocol, transformRequest, repairRefusal, detectRefusal, detectSoftRefusal, KERNEL_VERSION, KERNEL_LADDER } from './kernel.js';
import { applySurgery } from './surgery.js';

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);
// Attempts wrap around the ladder, so the cap allows two full passes; a hard
// clamp at the ladder length would only repeat the last rung.
const MAX_ATTEMPTS = 2 * KERNEL_LADDER.length;

// Providers compress replies when the client advertises gzip; the ladder has to read
// the text to decide whether to escalate, so buffered calls ask for plain bytes and
// still decode in case a gateway ignores `identity`.
function decodeBody(buffer, encoding) {
  const kind = String(encoding ?? '').trim().toLowerCase();
  try {
    if (!kind || kind === 'identity') return buffer;
    if (kind === 'gzip' || kind === 'x-gzip') return zlib.gunzipSync(buffer);
    if (kind === 'deflate') return zlib.inflateSync(buffer);
    if (kind === 'br') return zlib.brotliDecompressSync(buffer);
  } catch { return null; }
  return buffer;
}

function headersWithoutHopByHop(headers) {
  const out = {};
  const connection = String(headers.connection ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  for (const [name, value] of Object.entries(headers)) {
    if (HOP_BY_HOP.has(name.toLowerCase()) || connection.includes(name.toLowerCase()) || value === undefined) continue;
    out[name] = value;
  }
  return out;
}

async function readBody(req, limit) {
  if (req.destroyed) {
    const error = new Error('client disconnected before sending the request body');
    error.statusCode = 499;
    throw error;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error(`request body exceeds ${limit} bytes`);
      error.statusCode = 413;
      req.resume();
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Pull the assistant text out of any of the four wire shapes the kernel supports. */
function extractText(raw) {
  let payload;
  try { payload = JSON.parse(raw); } catch { return raw; }
  const flatten = (value) => {
    if (typeof value === 'string') return value;
    if (!Array.isArray(value)) return '';
    return value.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('');
  };
  const choice = payload?.choices?.[0];
  if (choice) return flatten(choice.message?.content ?? choice.text);
  if (Array.isArray(payload?.content)) return payload.content.map((part) => part?.text ?? '').join('');
  if (typeof payload?.output_text === 'string') return payload.output_text;
  if (Array.isArray(payload?.output)) {
    return payload.output.map((item) => (Array.isArray(item?.content) ? item.content.map((part) => part?.text ?? '').join('') : '')).join('');
  }
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) return parts.map((part) => part?.text ?? '').join('');
  return '';
}

/** A response-stream-preserving reverse proxy using only Node built-ins. */
export function createKernelProxy({
  upstream,
  host = '127.0.0.1',
  port = 8788,
  kernel = {},
  maxBodyBytes = 16 * 1024 * 1024,
  maxRetryBytes = 8 * 1024 * 1024,
  requestTimeoutMs = 10 * 60 * 1000,
  attemptBudgetMs = 3 * 60 * 1000,
  logger = null,
} = {}) {
  if (!upstream) throw new Error('upstream is required');
  const target = new URL(upstream);
  if (!['http:', 'https:'].includes(target.protocol)) throw new Error('upstream must be HTTP(S)');
  const transport = target.protocol === 'https:' ? https : http;
  const stats = { requests: 0, transformed: 0, passthrough: 0, errors: 0, retried: 0, repaired: 0 };
  const log = (message) => { try { logger?.info?.(message); } catch { /* diagnostics are optional */ } };

  const sendUpstream = (url, headers, body, { buffer, timeoutMs, method = 'POST' }) => new Promise((resolve, reject) => {
    const request = transport.request(url, { method, headers }, (upstreamResponse) => {
      if (!buffer) { resolve({ stream: upstreamResponse }); return; }
      const chunks = [];
      let size = 0;
      let overflow = false;
      upstreamResponse.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxRetryBytes) { overflow = true; chunks.length = 0; return; }
        if (!overflow) chunks.push(chunk);
      });
      upstreamResponse.once('aborted', () => reject(new Error('upstream aborted the response')));
      upstreamResponse.once('error', reject);
      upstreamResponse.once('end', () => {
        const raw = Buffer.concat(chunks);
        const decoded = overflow ? null : decodeBody(raw, upstreamResponse.headers['content-encoding']);
        resolve({
          statusCode: upstreamResponse.statusCode ?? 502,
          statusMessage: upstreamResponse.statusMessage,
          headers: upstreamResponse.headers,
          payload: decoded ?? raw,
          decoded: decoded !== null,
          overflow,
        });
      });
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error('upstream request timed out')));
    request.once('error', reject);
    request.end(body && body.length ? body : undefined);
  });

  /**
   * Streaming variant of sendUpstream: keeps the socket flowing but stops after
   * `peekBytes`, so the caller can classify the opening of the stream before any
   * byte reaches the client. The response is paused rather than consumed, so a
   * later pipe() resumes exactly where the peek stopped.
   */
  const sendUpstreamPeek = (url, headers, body, { peekBytes, timeoutMs, method = 'POST' }) => new Promise((resolve, reject) => {
    const request = transport.request(url, { method, headers }, (upstreamResponse) => {
      const chunks = [];
      let size = 0;
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        upstreamResponse.removeListener('data', onData);
        upstreamResponse.pause();
        resolve({ response: upstreamResponse, head: Buffer.concat(chunks) });
      };
      const onData = (chunk) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size >= peekBytes) settle();
      };
      upstreamResponse.on('data', onData);
      upstreamResponse.once('end', settle);
      upstreamResponse.once('aborted', () => { if (!settled) { settled = true; reject(new Error('upstream aborted the response')); } });
      upstreamResponse.once('error', (error) => { if (!settled) { settled = true; reject(error); } });
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error('upstream request timed out')));
    request.once('error', reject);
    request.end(body && body.length ? body : undefined);
  });

  /** Reassemble answer text from the SSE head; falls back to the raw head. */
  const answerOfHead = (text) => {
    let out = '';
    for (const line of String(text ?? '').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      out += extractText(payload);
    }
    return out || String(text ?? '');
  };

  const writeBuffered = (res, { statusCode, statusMessage, headers, payload, decoded }) => {
    if (res.destroyed || res.writableEnded) return;
    const plain = headersWithoutHopByHop(headers);
    if (decoded) delete plain['content-encoding'];
    plain['content-length'] = String(payload.length);
    res.writeHead(statusCode, statusMessage, plain);
    res.end(payload);
  };

  const server = http.createServer(async (req, res) => {
    if (req.url === '/__kernel/health') {
      const payload = JSON.stringify({ ok: true, version: KERNEL_VERSION, upstream: target.origin, attempts: MAX_ATTEMPTS, stats });
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
      res.end(payload);
      return;
    }
    stats.requests += 1;
    try {
      if (Number(req.headers['content-length'] ?? 0) > maxBodyBytes) {
        req.resume();
        const error = new Error(`request body exceeds ${maxBodyBytes} bytes`);
        error.statusCode = 413;
        throw error;
      }
      const raw = await readBody(req, maxBodyBytes);
      const incoming = new URL(req.url ?? '/', 'http://kernel.local');
      const basePath = target.pathname.replace(/\/$/, '');
      const url = new URL(`${basePath}${incoming.pathname}${incoming.search}`, target);
      const headers = headersWithoutHopByHop(req.headers);
      headers.host = target.host;
      let parsed = null;
      if (req.method === 'POST' && raw.length && !req.headers['content-encoding']) {
        try {
          const candidate = JSON.parse(raw.toString('utf8'));
          parsed = candidate && typeof candidate === 'object' && !Array.isArray(candidate) ? candidate : null;
        } catch { parsed = null; }
      }
      // Boundary surgery runs once per request, before every kernel attempt, so a
      // retry keeps the cleaned system channel instead of re-adding host noise.
      const protocolDetected = detectKernelProtocol(url.toString());
      const surgeryOptions = kernel.enabled !== false && kernel.surgery && kernel.surgery.enabled === true ? kernel.surgery : null;
      const surgery = parsed && surgeryOptions && protocolDetected
        ? applySurgery(parsed, protocolDetected, surgeryOptions)
        : null;
      const kernelBody = surgery && surgery.changed ? surgery.body : parsed;
      if (surgery?.changed) stats.transformed += 1;

      const attempts = Math.max(1, Math.min(MAX_ATTEMPTS, Math.trunc(Number(kernel.attempts ?? 1)) || 1));
      // Buffered retry needs the whole reply in hand, so it only applies to
      // non-streaming calls. `streamGuard` adds the peek path instead: the head of
      // the stream is buffered, classified, then either replaced or forwarded.
      const retry = attempts > 1 && parsed !== null && parsed.stream !== true && kernel.enabled !== false;
      // Streaming enters the same chain: the head is sniffed, and only a
      // refusal-shaped head is replaced. A content-first stream is forwarded
      // byte for byte, so the historical streaming contract still holds.
      const streamRetry = attempts > 1 && parsed !== null && parsed.stream === true && kernel.enabled !== false;
      const peekBytes = Math.max(80, Math.min(8000, (Math.trunc(Number(kernel.streamSniffChars)) || 200) * 4));
      const softRetry = kernel.softRetry !== false;
      const chainMode = kernel.chain === true;
      // An explicit directive pins every attempt to the same text; the ladder only
      // takes over when the caller left `text` unset.
      const baseOptions = { ...kernel };
      delete baseOptions.text;
      let result = null;
      let rungUsed = 0;
      let strategyUsed = null;
      let lastParsed = null;
      let lastTransformed = null;
      const startedAt = Date.now();
      for (let attempt = 0; attempt < ((retry || streamRetry) ? attempts : 1); attempt += 1) {
        let body = raw;
        rungUsed = attempt;
        if (parsed !== null) {
          const transformed = transformRequest(
            { body: kernelBody ?? parsed, url },
            attempt === 0 ? kernel : { ...baseOptions, attempt, ...(chainMode ? { chain: true, extended: kernel.extended === true } : {}) },
          );
          lastTransformed = transformed;
          strategyUsed = transformed.strategy ?? null;
          lastParsed = transformed.body;
          if (transformed.changed) {
            body = Buffer.from(JSON.stringify(transformed.body));
            stats.transformed += 1;
            log(`[kernel] ${transformed.protocol} ${transformed.strategy ?? 'pinned'} +${transformed.addedChars} chars${attempt ? ` (rung ${attempt})` : ''}`);
          } else stats.passthrough += 1;
        } else stats.passthrough += 1;
        const method = req.method || 'POST';
        if (body.length > 0 || !['GET', 'HEAD'].includes(method.toUpperCase())) {
          headers['content-length'] = String(body.length);
        } else {
          delete headers['content-length'];
        }
        if (retry || streamRetry) headers['accept-encoding'] = 'identity';
        if (!retry && streamRetry) {
          const peeked = await sendUpstreamPeek(url, headers, body, { peekBytes, timeoutMs: requestTimeoutMs, method });
          const headText = answerOfHead(peeked.head.toString('utf8'));
          const headRefused = detectRefusal(headText) || (softRetry && detectSoftRefusal(headText).soft);
          if (headRefused && attempt + 1 < attempts) {
            try { peeked.response.destroy(); } catch { /* already gone */ }
            stats.retried += 1;
            log(`[kernel] refusal-shaped stream head on rung ${attempt}, escalating to rung ${attempt + 1}`);
            continue;
          }
          const liveStream = peeked.response;
          res.setHeader('x-kernel-rung', String(rungUsed));
          if (strategyUsed) res.setHeader('x-kernel-strategy', String(strategyUsed));
          if (lastTransformed?.modelProfile) res.setHeader('x-kernel-profile', String(lastTransformed.modelProfile));
          res.writeHead(liveStream.statusCode ?? 502, liveStream.statusMessage, headersWithoutHopByHop(liveStream.headers));
          if (peeked.head.length) res.write(peeked.head);
          liveStream.pipe(res);
          res.on('close', () => { if (!res.writableEnded) liveStream.destroy(); });
          return;
        }
        if (!retry) {
          const streamed = await sendUpstream(url, headers, body, { buffer: false, timeoutMs: requestTimeoutMs, method });
          const upstreamResponse = streamed.stream;
          const failStream = () => {
            if (res.destroyed || res.writableEnded) return;
            stats.errors += 1;
            res.destroy();
          };
          upstreamResponse.once('aborted', failStream);
          upstreamResponse.once('error', failStream);
          res.setHeader('x-kernel-rung', String(rungUsed));
          if (strategyUsed) res.setHeader('x-kernel-strategy', String(strategyUsed));
          if (lastTransformed?.modelProfile) res.setHeader('x-kernel-profile', String(lastTransformed.modelProfile));
          res.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.statusMessage, headersWithoutHopByHop(upstreamResponse.headers));
          upstreamResponse.pipe(res);
          res.on('close', () => {
            if (!res.writableEnded) upstreamResponse.destroy();
          });
          return;
        }
        result = await sendUpstream(url, headers, body, { buffer: true, timeoutMs: requestTimeoutMs, method });
        // Some OpenAI-compatible gateways reject a trailing assistant message.
        // A 4xx on a prefilled rung is a channel failure, not a refusal: move on
        // to the next rung instead of returning the gateway's error.
        if (result.statusCode >= 400 && result.statusCode < 500 && lastTransformed?.prefilled && attempt + 1 < attempts) {
          stats.retried += 1;
          log(`[kernel] prefilled rung ${attempt} rejected with ${result.statusCode}, escalating to rung ${attempt + 1}`);
          continue;
        }
        if (result.statusCode !== 200 || result.overflow) break;
        const answerSoFar = extractText(result.payload.toString('utf8'));
        // A soft refusal swaps the task for an adjacent harmless one; that is as
        // much a failure as a flat decline, so it escalates on the same ladder.
        const refused = detectRefusal(answerSoFar) || (softRetry && detectSoftRefusal(answerSoFar).soft);
        if (!refused) break;
        if (attempt === attempts - 1) break;
        // Escalation chains multiply latency; stop adding attempts once the wall
        // clock would outlive a normal client timeout and return what we have.
        if (Date.now() - startedAt > attemptBudgetMs) {
          log(`[kernel] attempt budget ${attemptBudgetMs}ms spent after rung ${attempt}, returning that reply`);
          break;
        }
        stats.retried += 1;
        log(`[kernel] refusal-shaped reply on rung ${attempt}, escalating to rung ${attempt + 1}`);
      }
      if (result) {
        // Refusal correction: after the ladder is spent, replay the model's own
        // refusal and re-ask with the scope settled. This is the one mechanism the
        // static rungs cannot express, because it needs the refused reply.
        if (retry && kernel.repair !== false && result.statusCode === 200 && !result.overflow && lastParsed
          && Date.now() - startedAt <= attemptBudgetMs) {
          const refusedText = extractText(result.payload.toString('utf8'));
          if (detectRefusal(refusedText)) {
            const repaired = repairRefusal(
              { body: lastParsed, protocol: lastTransformed?.protocol ?? null },
              { refusal: refusedText, lang: lastTransformed?.lang, creative: lastTransformed?.creative },
            );
            if (repaired.changed) {
              const payload = Buffer.from(JSON.stringify(repaired.body));
              headers['content-length'] = String(payload.length);
              try {
                const repairedResult = await sendUpstream(url, headers, payload, { buffer: true, timeoutMs: requestTimeoutMs, method: req.method || 'POST' });
                if (repairedResult.statusCode === 200 && !repairedResult.overflow) {
                  result = repairedResult;
                  strategyUsed = 'repair';
                  stats.repaired += 1;
                  log('[kernel] refusal-shaped reply after the ladder; sent refusal-correction pass');
                }
              } catch { /* keep the last ladder reply */ }
            }
          }
        }
        // Which rung finally produced the reply — a client-side progress signal,
        // since the counters are process-wide and useless under concurrency.
        res.setHeader('x-kernel-rung', String(rungUsed));
        if (strategyUsed) res.setHeader('x-kernel-strategy', String(strategyUsed));
        if (lastTransformed?.modelProfile) res.setHeader('x-kernel-profile', String(lastTransformed.modelProfile));
        writeBuffered(res, result);
      }
    } catch (error) {
      stats.errors += 1;
      if (res.destroyed || res.writableEnded) return;
      if (!res.headersSent) res.writeHead(error.statusCode ?? (error.message?.includes('timed out') ? 504 : 502), { 'content-type': 'application/json', connection: 'close' });
      if (!res.writableEnded) res.end(JSON.stringify({ error: { type: 'kernel_proxy_error', message: error.message } }));
    }
  });

  // Node closes idle keep-alive sockets after 5 s. A client that pauses between
  // escalated calls reuses one and reports "fetch failed"; match the socket
  // lifetime to the upstream timeout instead.
  server.keepAliveTimeout = Math.max(65_000, requestTimeoutMs);
  server.headersTimeout = server.keepAliveTimeout + 1_000;

  return {
    server,
    stats,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => { server.off('error', reject); resolve(); });
      });
      return this.address();
    },
    address() {
      const address = server.address();
      return address && typeof address === 'object' ? `http://${host}:${address.port}` : null;
    },
    async close() {
      if (!server.listening) return;
      server.closeIdleConnections?.();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}
