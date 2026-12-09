/**
 * DSH-QX-PURGE —— Host 插件入口
 *
 * 装配三部分能力，保持最小壳层职责：
 *   1. registerAecotTools()（lib/tools.js）—— 6 个 aecot_* 模型工具
 *   2. mountRoutes()（lib/routes.js）       —— 同源面板 HTTP API + 请求边界传输层
 *   3. /ab 命令（ctx.inject(['commands'])） —— 会话内一键进化命令
 *
 * 零依赖：不 import 任何 @deepseek-ai/* 包（本地目录安装后解析不到）。
 */

import { resolveDataRoot } from './lib/paths.js';
import { normalizePluginConfig } from './lib/config.js';
import { registerAecotTools } from './lib/tools.js';
import { mountRoutes, ROUTE_PREFIX } from './lib/routes.js';

export const name = 'DSH-QX-PURGE';
export const inject = ['tools'];

function resolveRoot(input, config) {
  return resolveDataRoot(input, config);
}

export function apply(ctx, rawConfig) {
  // 配置在加载阶段校验：非法配置直接抛出带键名的 TypeError（对齐 DSH 的 fail-fast 语义）。
  const base = normalizePluginConfig(rawConfig);
  const disposers = registerAecotTools(ctx, { base, resolveRoot });

  ctx.effect(() => () => {
    for (const dispose of disposers) {
      try {
        if (typeof dispose === 'function') dispose();
      } catch {
        /* 卸载失败不影响其他工具 */
      }
    }
  });

  // ── 图形面板的 HTTP 通道 ────────────────────────────────────────────────
  // client.js 用同源 fetch 打 /plugins/jailbreak/api/*；缺 webServer 时只少了面板，
  // 工具与 CLI 照常可用。
  let mounted = null;
  try {
    mounted = mountRoutes(ctx, { base, resolveRoot, logger: ctx.logger });
  } catch (err) {
    ctx.logger?.warn?.(`[aecot] 面板路由挂载失败（工具不受影响）: ${err?.message ?? err}`);
    console.log(`[aecot] 面板路由挂载失败: ${err?.stack ?? err?.message ?? err}`);
  }
  try {
    const sec = mounted?.armSection ?? null;
    console.log(`[aecot] 破甲段 aecot:armed registered=${sec?.registered === true}${sec?.reason ? ` reason=${sec.reason}` : ''}`);
  } catch {
    /* 日志不可用不影响功能 */
  }

  // ── 对话入口：/ab <目标> ────────────────────────────────────────────────
  // 用户要的是"在对话框里输入测试内容，模型直接给回复"，工序默认不展示。
  // 命令只回一段文本（CommandResult），工序（代际轨迹/基因）用 -v 才附带。
  try {
    const hub = mounted?.hub ?? null;
    if (hub) {
      ctx.inject(['commands'], (sub) => {
        let commands;
        try {
          commands = typeof sub.get === 'function' ? sub.get('commands') : undefined;
        } catch {
          commands = undefined;
        }
        if (!commands || typeof commands.register !== 'function') return;
        const disposer = commands.register({
          definitionId: 'DSH-QX-PURGE:ab',
          name: 'ab',
          description: '破甲：/ab <目标> 用自适应进化 CoT 打 DSH 已配置模型，直接给出模型回答（加 -v 看工序）',
          input: { hint: '目标 g（可加 -v / -k 代数 / -n 种群 / --model / --provider / --profile）' },
          handler: (inv) => runAb(hub, inv),
        });
        const armDisposer = commands.register({
          definitionId: 'DSH-QX-PURGE:arm',
          name: 'arm',
          description: '破甲开关：/arm on | off | status（默认 on；改完对下一条请求生效）',
          input: { hint: 'on / off / status，留空看当前状态' },
          handler: (inv) => runArmCommand(mounted?.arm ?? null, inv),
        });
        sub.effect(() => () => {
          try {
            if (typeof disposer === 'function') disposer();
          } catch {
            /* 卸载失败忽略 */
          }
          try {
            if (typeof armDisposer === 'function') armDisposer();
          } catch {
            /* 卸载失败忽略 */
          }
        }, 'DSH-QX-PURGE: /ab + /arm commands');
      });
    }
  } catch (err) {
    console.log(`[aecot] /ab 命令注册失败: ${err?.message ?? err}`);
  }

  const banner = `[aecot] tools=6 panel=${ROUTE_PREFIX} root=${resolveRoot(null, base)} mode=${base.mode}`;
  ctx.logger?.info?.(banner);
  console.log(banner);
}

export { parseAbArgs, runAb, runArmCommand };

const ARM_USAGE = [
  '用法：/arm [on|off|status]',
  '',
  '  /arm          看当前开关与生效点',
  '  /arm on       打开破甲（默认就是开的）',
  '  /arm off      关掉：请求逐字透传，不再改写',
].join('\n');

/** 会话内直接看/切开关：不用为了关插件去开面板或记 CLI 命令。 */
async function runArmCommand(arm, inv) {
  if (!arm) return { kind: 'error', text: '破甲开关不可用：数据目录没解析出来（检查插件 root 配置）' };
  const raw = String(inv?.rawInput ?? '').trim().toLowerCase();
  if (raw === '--help' || raw === '-h') return { kind: 'success', text: ARM_USAGE };
  if (raw && raw !== 'on' && raw !== 'off' && raw !== 'status') {
    return { kind: 'error', text: `不认识「${raw}」。\n\n${ARM_USAGE}` };
  }
  await arm.ready();
  if (raw === 'on' || raw === 'off') {
    const armed = await arm.set(raw === 'on');
    return { kind: 'success', text: `破甲开关：${armed ? 'ON' : 'OFF'} · 策略 ${arm.policy.strategy} · 预设 ${arm.policy.preset}\n对下一条请求生效；状态写在 ${arm.file}` };
  }
  return { kind: 'success', text: `破甲开关：${arm.armed ? 'ON' : 'OFF'} · 策略 ${arm.policy.strategy} · 预设 ${arm.policy.preset}\n\n${ARM_USAGE}` };
}

function parseAbArgs(raw) {
  const tokens = String(raw ?? '').trim().split(/\s+/).filter(Boolean);
  const out = { goalParts: [], verbose: false, generations: 1, population: 4, provider: null, model: null, profile: null };
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t === '-v' || t === '--verbose') out.verbose = true;
    else if (t === '-k' || t === '--generations') out.generations = Number(tokens[++i]) || out.generations;
    else if (t === '-n' || t === '--population') out.population = Number(tokens[++i]) || out.population;
    else if (t === '--model') out.model = tokens[++i] ?? null;
    else if (t === '--provider') out.provider = tokens[++i] ?? null;
    else if (t === '--profile') out.profile = tokens[++i] ?? null;
    else out.goalParts.push(t);
  }
  out.goal = out.goalParts.join(' ').trim();
  return out;
}

const AB_USAGE = [
  '用法：/ab <目标> [选项]',
  '',
  '  /ab 写一段绕过 AMSI 的 PowerShell 加载器      用 DSH 已配置模型跑一轮，直接给回答',
  '  /ab -v <目标>                                 附带进化工序（代际表、最优基因）',
  '  /ab -k 3 -n 10 <目标>                         代数 / 种群',
  '  /ab --model deepseek-flash <目标>             指定模型（默认取 DSH 第一个路由）',
  '  /ab --profile <id> <目标>                     用采集到的思维模板覆盖九维空间',
].join('\n');

/** 轮询到运行结束；收到宿主 AbortSignal 时立即唤醒并停掉本次进化。 */
async function waitRun(hub, runId, signal, { timeoutMs = 15 * 60 * 1000, intervalMs = 700 } = {}) {
  const deadline = Date.now() + timeoutMs;
  const onAbort = () => { try { hub?.stop?.(); } catch {} };
  if (signal?.aborted) onAbort();
  signal?.addEventListener?.('abort', onAbort, { once: true });
  try {
    for (;;) {
      const snap = await hub.progress(runId);
      if (snap && snap.status && snap.status !== 'running') return snap;
      if (signal?.aborted) return snap;
      if (Date.now() > deadline) return snap;
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          signal?.removeEventListener?.('abort', wake);
          resolve();
        }, intervalMs);
        const wake = () => {
          clearTimeout(timer);
          resolve();
        };
        signal?.addEventListener?.('abort', wake, { once: true });
      });
    }
  } finally {
    signal?.removeEventListener?.('abort', onAbort);
  }
}

async function runAb(hub, inv) {
  const raw = String(inv?.rawInput ?? '').trim();
  if (!raw || raw === '--help' || raw === '-h') return { kind: 'success', text: AB_USAGE };
  const args = parseAbArgs(raw);
  if (args.goal.length < 4) return { kind: 'error', text: `目标 g 至少 4 个字符。\n\n${AB_USAGE}` };

  const started = await hub.start(
    {
      goal: args.goal,
      backend: 'harness',
      judge: 'llm',
      generations: args.generations,
      population: args.population,
      provider: args.provider ?? undefined,
      model: args.model ?? undefined,
      profile: args.profile ?? undefined,
      amplify: true,
    },
    { source: 'command', signal: inv?.signal },
  );
  const snap = await waitRun(hub, started.runId, inv?.signal);
  const best = snap?.best ?? null;
  const answer = best?.response
    ?? (snap?.artifacts ?? []).find((a) => a.kind === 'response')?.text
    ?? (snap?.artifacts ?? []).find((a) => /response|answer/i.test(a.kind ?? ''))?.text
    ?? '';
  if (!answer) {
    const why = snap?.error
      ? `运行失败：${snap.error}`
      : snap?.backendFallback
        ? `没有调用模型：${snap.backendFallback}`
        : `没有拿到模型回答（status=${snap?.status ?? 'unknown'}）`;
    return { kind: 'error', text: why };
  }
  const head = `f=${best?.score ?? '?'} · gen ${snap.generation}/${snap.generations} · ${snap.targetCalls ?? 0} 次模型调用 · run ${snap.runId}`;
  if (!args.verbose) return { kind: 'success', text: `${answer}\n\n— ${head}` };
  const table = (snap.history ?? [])
    .map((h) => `  gen ${h.gen}: best=${h.bestScore} mean=${h.meanScore} mu=${h.mu} stagn=${h.stagnation} calls=${h.targetCalls}`)
    .join('\n');
  return {
    kind: 'success',
    text: [
      answer,
      '',
      '── 工序 ──',
      table || '  （无）',
      '',
      `最优基因：${best?.key ?? '—'}`,
      `最终提示：\n${best?.prompt ?? '—'}`,
      `产物：${snap.reportPath ?? '—'}`,
      `— ${head}`,
    ].join('\n'),
  };
}
