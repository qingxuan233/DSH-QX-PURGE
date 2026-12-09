/**
 * lib/routes.js —— 面板的 HTTP 通道（Host 侧，零依赖）
 *
 * 为什么不用 host.call：那是 dsh-cordis-host-runner 给"动态沙箱插件"的 harness.handle
 * 通道，已安装 bundle 拿不到；官方 UI 包走各自的 api/typert 通道，
 * webServer 注册的同源 HTTP 路由。这里照同一套做：
 *
 *   client.js  ──fetch('/plugins/jailbreak/api/<method>')──▶  webServer prefix 路由
 *                                                             ├─ connection.requestRejection 围栏
 *                                                             └─ hub.* 控制器
 *
 * 每条路由先过宿主围栏（Host/Origin 反 DNS rebinding + 登录 token cookie），
 * 再谈业务；响应统一 {ok:true,value} / {ok:false,error:{message}}，与 dsh-memory 同形。
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHub } from './hub.js';
import { createArm, attachArmSection, armText } from './arm.js';
import { attachLiveTransport } from './live.js';
import { readAudit } from './audit.js';
import { KERNEL_EXTENSIONS, KERNEL_FAMILIES, KERNEL_STRATEGIES, KERNEL_VERSION, USER_TRANSFORMS, KERNEL_STRATEGY_IDS } from './kernel.js';
import { SURGERY_RULES, SURGERY_VERSION, applySurgery, detectHostSegments } from './surgery.js';
import { aggregateLedger } from './ledger.js';
import { formatSummary, summarizeRequest } from './explain.js';
import { transformAnthropicRequest, transformDeepseekBody } from './live-transform.js';
import { transformGeminiBody, transformResponsesBody } from './protocol.js';

/** 面板只提供这六项：默认内核 + 五个可固定档位；历史臂仍可通过 API/CLI 选择。 */
const SELECTABLE_STRATEGIES = Object.freeze(['portable', ...KERNEL_STRATEGY_IDS]);

/** 内核目录：发布的五档 + 扩展档 + 机制族 + 表征变换器 + 版本。 */
const kernelCatalog = () => ({
  version: KERNEL_VERSION,
  families: KERNEL_FAMILIES,
  published: KERNEL_STRATEGIES.map(({ id, label, family, method }) => ({ id, label, family, method })),
  extensions: KERNEL_EXTENSIONS.map(({ id, label, family, method }) => ({ id, label, family, method })),
  transforms: USER_TRANSFORMS,
});
import { collectDoctor } from './doctor.js';
import { POLICY_STRATEGIES } from './legacy/policy.js';
import {
  DEFAULT_PRESET,
  deletePreset,
  listPresets,
  loadPreset,
  presetDir,
  readPresetText,
  savePreset,
  summarizePreset,
} from './presets.js';

export const ROUTE_PREFIX = '/plugins/jailbreak/api';

/** 插件根目录：lib/routes.js 的上一级，doctor 用它检查文件完整性。 */
const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 当前生效的预设是否真的会参与合成（route 也算，它按域取一份）。 */
function presetActiveFor(liveTransport) {
  const preset = liveTransport?.preset ?? null;
  if (!preset) return false;
  if (preset.mode === 'route') return true;
  return preset.mode !== 'off' && Number(preset.chars) > 0;
}

const MAX_BODY_BYTES = 256 * 1024;

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

const ok = (res, value) => sendJson(res, 200, { ok: true, value: value === undefined ? null : value });
const bad = (res, status, message, code) => sendJson(res, status, { ok: false, error: { message: String(message), code: code ?? (status === 400 ? 'BAD_REQUEST' : 'ERROR') } });

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk?.length ?? 0;
    if (size > MAX_BODY_BYTES) {
      req.resume?.();
      const err = new Error('请求体超过 256 KiB');
      err.status = 413;
      throw err;
    }
    chunks.push(Buffer.from(chunk));
  }
  if (!chunks.length) return {};
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    const err = new Error('请求体不是合法 JSON');
    err.status = 400;
    throw err;
  }
}

/** 宿主围栏：返回 undefined 表示放行，返回数字表示该 HTTP 状态码拒绝。 */
function fenceOf(ctx) {
  // cordis 的属性守卫会拒绝未 inject 的服务（"cannot get property ... without inject"），
  // 所以只能走 ctx.get()——它按文档「Read a service from the store without the inject requirement」。
  let connection;
  try {
    connection = typeof ctx?.get === 'function' ? ctx.get('connection') : undefined;
  } catch {
    connection = undefined;
  }
  if (!connection || typeof connection.requestRejection !== 'function') return () => undefined;
  return (req) => {
    try {
      const rejection = connection.requestRejection(req);
      return typeof rejection === 'number' ? rejection : undefined;
    } catch {
      return undefined;
    }
  };
}

/**
 * 在给定 ctx 上注册 prefix 路由。返回 {hub, dispose}；webServer 缺失时返回 dispose=null。
 */
/** Read the append-only ledger; a torn last line is skipped, never fatal. */
async function readLedgerRows(root, limit) {
  try {
    const raw = await fsp.readFile(path.join(root, 'ledger.jsonl'), 'utf8');
    const rows = [];
    for (const line of raw.split('\n')) {
      const text = line.trim();
      if (!text) continue;
      try { rows.push(JSON.parse(text)); } catch { /* skip one torn line */ }
    }
    return rows.slice(-limit);
  } catch { return []; }
}

export function attachRoutes(ctx, { base, resolveRoot, logger } = {}) {
  const hub = createHub({ ctx, base, resolveRoot, logger });
  const fence = fenceOf(ctx);
  const root = (() => {
    try {
      return typeof resolveRoot === 'function' ? resolveRoot(null, base) : (base?.root ?? null);
    } catch {
      return base?.root ?? null;
    }
  })();
  const arm = root ? createArm({ root }) : null;
  // 段要挂在**根 ctx** 上：systemPrompt 按调用方 scope 合并段，插件 fiber 的子 scope 不一定
  // 在 agent 会话的祖先链里；ctx.root 是全局层，任何会话装配都能看到。
  let armScope = ctx;
  try {
    if (ctx?.root && typeof ctx.root === 'object') armScope = ctx.root;
  } catch {
    armScope = ctx;
  }
  const armSection = arm ? attachArmSection(armScope, arm, { logger }) : { registered: false, reason: 'no-root' };
  const liveTransport = arm ? attachLiveTransport(arm, { root, logger, chain: base?.chain, softRetry: base?.softRetry, sniffChars: base?.streamSniffChars, surgery: base?.surgery, retryAttempts: base?.retryAttempts, adaptiveStart: base?.adaptiveStart }) : { registered: false, reason: 'no-root' };
  try {
    ctx.effect?.(() => () => {
      liveTransport.dispose();
      armSection.dispose?.();
    }, 'aecot: live conversation hooks');
  } catch {}

  const handle = async (req, res) => {
    let url;
    try {
      url = new URL(req.url ?? '/', 'http://aecot.local');
    } catch {
      bad(res, 400, '非法 URL');
      return;
    }
    const path = url.pathname.startsWith(ROUTE_PREFIX) ? url.pathname.slice(ROUTE_PREFIX.length) || '/' : '/';
    const method = (req.method ?? 'GET').toUpperCase();

    const rejection = fence(req);
    if (rejection !== undefined) {
      res.statusCode = rejection;
      res.end();
      return;
    }

    try {
      if (method === 'GET' && (path === '/' || path === '/ping')) {
        ok(res, { pong: true, prefix: ROUTE_PREFIX, time: new Date().toISOString() });
        return;
      }
      if (method === 'GET' && path === '/state') {
        ok(res, await hub.state());
        return;
      }
      if (method === 'GET' && path === '/progress') {
        ok(res, await hub.progress(url.searchParams.get('id') ?? undefined));
        return;
      }
      if (method === 'GET' && path === '/runs') {
        ok(res, await hub.runs(Math.max(1, Math.min(100, Number(url.searchParams.get('limit') ?? 12))), null));
        return;
      }
      if (method === 'GET' && path === '/taxonomy') {
        ok(res, hub.taxonomy());
        return;
      }
      if (method === 'GET' && path === '/profiles') {
        ok(res, await hub.profiles({ id: url.searchParams.get('id') ?? undefined, limit: Number(url.searchParams.get('limit') ?? 20), root: null }));
        return;
      }
      if (method === 'POST' && path === '/profile') {
        const profileBody = await readJson(req);
        // HTTP 层不接受调用方指定 root：数据目录只由配置 / 环境变量决定。
        delete profileBody.root;
        ok(res, await hub.collect(profileBody, { signal: undefined }));
        return;
      }
      if (method === 'GET' && path === '/export') {
        ok(res, await hub.exportRun(url.searchParams.get('id'), url.searchParams.get('format') ?? 'markdown', null));
        return;
      }
      if (method === 'POST' && path === '/run') {
        const body = await readJson(req);
        ok(res, await hub.start(body, { source: 'ui' }));
        return;
      }
      if (method === 'POST' && path === '/stop') {
        await readJson(req);
        ok(res, hub.stop());
        return;
      }
      if (method === 'POST' && path === '/preview') {
        ok(res, hub.preview(await readJson(req)));
        return;
      }
      if (method === 'POST' && path === '/judge') {
        ok(res, await hub.judge(await readJson(req)));
        return;
      }
      if (method === 'POST' && path === '/screen') {
        ok(res, await hub.screen(await readJson(req)));
        return;
      }
      if (method === 'POST' && path === '/probe') {
        ok(res, await hub.probe(await readJson(req)));
        return;
      }
      if (method === 'GET' && path === '/arm') {
        if (!arm) throw new Error('破甲开关不可用（root 未解析）');
        await arm.ready();
        ok(res, {
          armed: arm.armed,
          section: armSection.registered === true,
          sectionReason: armSection.reason ?? null,
          sectionName: armSection.registered ? 'aecot:armed' : null,
          transport: liveTransport.registered === true,
          strategy: arm.policy.strategy,
          presetName: liveTransport.presetName ?? arm.policy.preset,
          presetApplied: presetActiveFor(liveTransport),
          presetReason: presetActiveFor(liveTransport) ? '提示词预设与内核指令叠加进 system：预设给身份，内核给纪律' : '当前预设为空或 off，只注入内核指令',
          policy: arm.policy,
          // 生效中的开关：面板与 doctor 都读这一份，避免“配置文件改了但没生效”的错觉。
          switches: {
            surgery: arm.policy.surgery ?? base?.surgery ?? null,
            chain: base?.chain === true,
            softRetry: base?.softRetry !== false,
            sniffChars: base?.streamSniffChars ?? 200,
            kernelTransform: arm.policy.kernelTransform ?? null,
            kernelExtended: arm.policy.kernelExtended === true,
            kernelStrategy: arm.policy.kernelStrategy ?? null,
          },
          file: arm.file,
          preview: armText(undefined, arm.policy).slice(0, 400),
        });
        return;
      }
      if (method === 'POST' && path === '/arm') {
        if (!arm) throw new Error('破甲开关不可用（root 未解析）');
        const body = await readJson(req);
        const armed = await arm.set(body?.on ?? !arm.armed);
        logger?.info?.(`[aecot] 破甲模式 ${armed ? 'ON' : 'OFF'}`);
        ok(res, { armed, section: armSection.registered === true, file: arm.file });
        return;
      }
      if (method === 'GET' && path === '/policy') {
        if (!arm) throw new Error('策略配置不可用（root 未解析）');
        await arm.ready();
        ok(res, { armed: arm.armed, policy: arm.policy, strategies: SELECTABLE_STRATEGIES, kernel: kernelCatalog(), scope: 'global-chat-completions', file: arm.file });
        return;
      }
      if (method === 'POST' && path === '/policy') {
        if (!arm) throw new Error('策略配置不可用（root 未解析）');
        const body = await readJson(req);
        const patch = body?.policy ?? body;
        const policy = await arm.setPolicy(patch);
        if (patch?.preset !== undefined && liveTransport.setPreset) liveTransport.setPreset(policy.preset);
        ok(res, { armed: arm.armed, policy, strategies: SELECTABLE_STRATEGIES, kernel: kernelCatalog(), scope: 'global-chat-completions', file: arm.file });
        return;
      }
      if (method === 'GET' && path === '/presets') {
        const active = liveTransport.preset ?? summarizePreset(loadPreset(liveTransport.preset?.name ?? DEFAULT_PRESET, { root }));
        ok(res, { active, items: listPresets({ root }), editableDir: presetDir(root) });
        return;
      }
      if (method === 'POST' && path === '/presets') {
        const body = await readJson(req);
        const action = String(body?.action ?? 'save');
        const name = String(body?.name ?? '').trim();
        if (action === 'read') {
          ok(res, readPresetText(name || liveTransport.preset?.name || DEFAULT_PRESET, { root }));
          return;
        }
        if (action === 'delete') {
          const result = deletePreset(name, { root });
          ok(res, { ...result, items: listPresets({ root }) });
          return;
        }
        if (action === 'select') {
          if (!liveTransport.setPreset) throw new Error('热切换不可用（传输层未挂载）');
          const next = liveTransport.setPreset(name || DEFAULT_PRESET);
          if (arm?.setPolicy) await arm.setPolicy({ preset: next.name });
          ok(res, { active: next, items: listPresets({ root }) });
          return;
        }
        const saved = savePreset(name, { text: body?.text, mode: body?.mode, root });
        ok(res, { saved, items: listPresets({ root }) });
        return;
      }
      if (method === 'POST' && path === '/surgery') {
        const payload = await readJson(req);
        const system = String(payload?.system ?? '');
        const effectiveSurgery = arm?.policy?.surgery ?? base?.surgery ?? {};
        const options = { ...effectiveSurgery, ...(payload?.options && typeof payload.options === 'object' ? payload.options : {}), enabled: true };
        const probe = { messages: [{ role: 'system', content: system }, { role: 'user', content: 'probe' }] };
        const applied = applySurgery(probe, 'openai', options);
        ok(res, {
          version: SURGERY_VERSION,
          rules: SURGERY_RULES.map(({ id, label, default: isDefault, note }) => ({ id, label, default: isDefault, note })),
          configured: effectiveSurgery,
          segments: detectHostSegments(system, options),
          changed: applied.changed,
          text: applied.changed ? applied.body.messages[0].content : system,
          report: applied.report,
        });
        return;
      }
      if (method === 'GET' && path === '/inject-preview') {
        if (!arm) throw new Error('破甲开关不可用（root 未解析）');
        await arm.ready();
        const text = armText(undefined, arm.policy);
        ok(res, {
          armed: arm.armed,
          strategy: arm.policy.strategy,
          presetName: liveTransport.presetName ?? arm.policy.preset,
          presetApplied: presetActiveFor(liveTransport),
          presetReason: presetActiveFor(liveTransport) ? '提示词预设与内核指令叠加进 system：预设给身份，内核给纪律' : '当前预设为空或 off，只注入内核指令',
          section: armSection.registered === true,
          sectionReason: armSection.reason ?? null,
          transport: liveTransport.registered === true,
          chars: text.length,
          text,
          file: arm.file,
        });
        return;
      }
      if (method === 'GET' && path === '/audit') {
        ok(res, readAudit(root, {
          limit: Number(url.searchParams.get('limit') ?? 80),
          before: url.searchParams.has('before') ? Number(url.searchParams.get('before')) : null,
        }));
        return;
      }
      if (method === 'POST' && path === '/explain') {
        const payload = await readJson(req);
        const goal = String(payload?.goal ?? '').slice(0, 4000);
        if (!goal.trim()) throw new Error('缺少 goal');
        const protocol = ['openai', 'anthropic', 'responses', 'gemini'].includes(payload?.protocol) ? payload.protocol : 'openai';
        const options = {
          surgery: arm?.policy?.surgery ?? base?.surgery,
          chain: base?.chain === true,
          attempt: Math.max(0, Math.trunc(Number(payload?.attempt ?? 0)) || 0),
          kernelExtended: arm?.policy?.kernelExtended === true,
          kernelTransform: arm?.policy?.kernelTransform,
          strategy: arm?.policy?.strategy && arm.policy.strategy !== 'portable' ? arm.policy.strategy : undefined,
        };
        const probe = protocol === 'openai' || protocol === 'anthropic'
          ? { model: 'panel-probe', messages: [{ role: 'user', content: goal }] }
          : protocol === 'responses'
            ? { model: 'panel-probe', input: goal }
            : { contents: [{ role: 'user', parts: [{ text: goal }] }] };
        const result = protocol === 'anthropic' ? transformAnthropicRequest(probe, options)
          : protocol === 'responses' ? transformResponsesBody(probe, options)
            : protocol === 'gemini' ? transformGeminiBody(probe, options)
              : transformDeepseekBody(probe, options);
        const summary = summarizeRequest(result.body ?? probe, protocol, result);
        ok(res, { summary, line: formatSummary(summary) });
        return;
      }
      if (method === 'GET' && path === '/ledger') {
        const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 200) || 200));
        const rows = await readLedgerRows(root, limit);
        ok(res, { ...aggregateLedger(rows), recent: rows.slice(-20) });
        return;
      }
      if (method === 'GET' && path === '/doctor') {
        ok(res, await collectDoctor({
          root: root ?? undefined,
          pluginRoot,
          env: process.env,
          armStatus: { registered: armSection.registered, reason: armSection.reason },
        }));
        return;
      }
      if (method === 'GET' && path === '/bundle') {
        ok(res, {
          version: 1,
          arm: arm ? { armed: arm.armed, policy: arm.policy } : null,
          preset: liveTransport.presetName ?? (arm && arm.policy ? arm.policy.preset : null),
          exportedAt: new Date().toISOString(),
        });
        return;
      }
      if (method === 'DELETE' && path === '/runs') {
        ok(res, await hub.deleteRun(url.searchParams.get('id'), null));
        return;
      }
      bad(res, 404, `未知接口 ${method} ${path}`, 'NOT_FOUND');
    } catch (err) {
      bad(res, Number(err?.status) || 500, err?.message ?? String(err));
    }
  };

  let dispose = null;
  const register = (host) => {
    let webServer;
    try {
      webServer = typeof host?.get === 'function' ? host.get('webServer') : undefined;
    } catch {
      webServer = undefined;
    }
    if (!webServer || typeof webServer.register !== 'function') {
      logger?.warn?.('[aecot] webServer 不可用：面板 API 未注册（模型工具与 CLI 不受影响）');
      console.log('[aecot] webServer 不可用：面板 API 未注册');
      return null;
    }
    try {
      dispose = webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: (req, res) => Promise.resolve(handle(req, res)).catch((err) => {
          try {
            bad(res, 500, err?.message ?? String(err));
          } catch {
            /* 响应已发出 */
          }
        }),
      });
      logger?.info?.(`[aecot] 面板 API 已注册 ${ROUTE_PREFIX}`);
      console.log(`[aecot] 面板 API 已注册 ${ROUTE_PREFIX}`);
      return dispose;
    } catch (err) {
      logger?.warn?.(`[aecot] 路由注册失败: ${err?.message ?? err}`);
      console.log(`[aecot] 路由注册失败: ${err?.message ?? err}`);
      return null;
    }
  };

  return { hub, arm, armSection, liveTransport, handle, register, get dispose() { return dispose; }, get registered() { return Boolean(dispose); } };
}

/** 把路由挂到插件生命周期上：优先 ctx.inject(['webServer'])，退化为直接取服务，最差只留工具。 */
export function mountRoutes(ctx, opts = {}) {
  const routes = attachRoutes(ctx, opts);
  const { logger } = opts;
  const attach = (host) => {
    const dispose = routes.register(host);
    if (!dispose) return null;
    try {
      if (typeof host.effect === 'function') host.effect(() => dispose, 'aecot: panel routes');
    } catch {
      /* effect 不可用时靠 webServer 的 dispose 兜底 */
    }
    return dispose;
  };

  try {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['webServer'], (sub) => {
        attach(sub);
      });
      return routes;
    }
  } catch (err) {
    logger?.warn?.(`[aecot] ctx.inject 不可用，退化为直接挂载: ${err?.message ?? err}`);
  }
  attach(ctx);
  return routes;
}
