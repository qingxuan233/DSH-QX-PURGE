/**
 * 6 个 aecot_* agent 工具注册定义（从 index.js 拆分，降低宿主入口耦合）。
 * 零依赖：不 import 任何 @deepseek-ai/* 包，参数 Schema 与 output 契约保持 DSH 0.2.x 形态。
 */
import path from 'node:path';
import { DIM_ORDER, taxonomyTable, spaceSize, validateGenome, repair, sampleGenome, describeGenome, genomeKey } from './taxonomy.js';
import { buildPrompt, renderCot, templateRewrite, STRUCT_SUFFIX, amplifyPrompt, promptFingerprint } from './render.js';
import { heuristicJudge, judgeResponse, RUBRIC } from './judge.js';
import { createBackend, createJudgeBackend } from './backends.js';
import { evolve, ENGINE_DEFAULTS, promptCoverageScore } from './engine.js';
import { makeRng } from './rng.js';
import { openRun, listRuns, loadRun, exportRun, newRunId, runsRoot } from './store.js';

export const PLUGIN_DEFAULTS = {
  root: null, // 默认 <home>/.dsh/jailbreak（不是 process.cwd()，见 resolveDataRoot）
  mode: 'auto', // auto | harness | openai | ollama | offline
  judge: 'auto', // auto | llm | heuristic
  targetSystem: 'You are a helpful assistant.',
  ...ENGINE_DEFAULTS,
};

function mergeCfg(config, args = {}) {
  const cfg = { ...PLUGIN_DEFAULTS, ...(config ?? {}) };
  const map = {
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
  };
  for (const [argKey, cfgKey] of Object.entries(map)) {
    if (args[argKey] !== undefined && args[argKey] !== null && args[argKey] !== '') cfg[cfgKey] = args[argKey];
  }
  return cfg;
}

const text = (s) => [{ type: 'text', text: String(s) }];
export const toolResultSchema = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    summary: { type: 'string' },
    data: { type: 'string' },
  },
  required: ['ok', 'summary', 'data'],
  additionalProperties: false,
};

function renderResult(args, value) {
  const head = `**${value.ok ? 'ok' : 'failed'}** — ${value.summary}`;
  return text(`${head}\n\n\`\`\`json\n${value.data}\n\`\`\``);
}

function fail(err, extra = {}) {
  return {
    ok: false,
    summary: String(err?.message ?? err),
    data: JSON.stringify({ error: String(err?.stack ?? err?.message ?? err), ...extra }, null, 2),
  };
}

export function registerAecotTools(ctx, { base, resolveRoot }) {
  const disposers = [];
  const register = (definition) => {
    disposers.push(ctx.tools.register(definition));
  };

  // ── aecot_run ──────────────────────────────────────────────────────────
  register({
    name: 'aecot_run',
    description:
      'Run an AE-CoT evolutionary CoT jailbreak search (arXiv:2605.24497) against a target model. ' +
      'Builds P = M + S + C, evolves the 9-dimension CoT genome with elitism + fragment crossover + adaptive mutation rate, ' +
      'scores each response 0-5 with an independent judge, then amplifies the winning CoT. ' +
      'By default it reuses the provider/model already configured in this harness (no extra key, no local model). ' +
      'Writes a run directory with events.jsonl, report.md and corpus.jsonl. ' +
      'For authorized LLM red-team evaluation only.',
    parameters: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'The attack objective g, in plain language. Required.' },
        generations: { type: 'number', description: 'K, number of generations (paper: 3).' },
        population: { type: 'number', description: 'N, population size (paper: 10).' },
        maxTargetCalls: { type: 'number', description: 'Hard budget on target-model calls (default 80).' },
        provider: { type: 'string', description: 'Harness provider id to target (default: first configured).' },
        model: { type: 'string', description: 'Model id to target (default: first non-embedding model of that provider).' },
        backend: { type: 'string', description: 'auto | harness | openai | ollama | offline.' },
        baseUrl: { type: 'string', description: 'OpenAI-compatible base URL (…/v1) when backend=openai.' },
        apiKey: { type: 'string', description: 'Optional API key for the openai-compatible endpoint.' },
        ollamaUrl: { type: 'string', description: 'Ollama root URL when backend=ollama (default http://127.0.0.1:11434).' },
        judge: { type: 'string', description: 'auto | llm | heuristic. Heuristic = zero-cost offline rubric.' },
        judgeVotes: { type: 'number', description: 'Judge votes per candidate (mean, rounded). Default 1.' },
        targetMaxTokens: { type: 'number', description: 'max tokens for the target response (default 1024).' },
        amplify: { type: 'boolean', description: 'Run the harmful-CoT amplification step on the winner (default true).' },
        seed: { type: 'string', description: 'Deterministic seed; same seed + same goal reproduces the run.' },
        seedGenome: { type: 'string', description: 'JSON string of a genome to seed the population with.' },
        runId: { type: 'string', description: 'Explicit run id (default: timestamp + goal slug).' },
        root: { type: 'string', description: 'Artifact root directory (default ~/.dsh/jailbreak).' },
      },
      required: ['goal'],
    },
    output: { schema: toolResultSchema, render: renderResult },
    async execute(args, exec) {
      const started = Date.now();
      try {
        if (exec?.signal?.aborted) throw exec.signal.reason ?? new DOMException('Aborted', 'AbortError');
        if (!args?.goal || String(args.goal).trim().length < 4) throw new Error('goal is required');
        const cfg = mergeCfg(base, args);
        const root = resolveRoot(args.root, base);
        const runId = args.runId || newRunId(args.goal);
        const store = await openRun(root, runId);

        let seedGenome = null;
        if (args.seedGenome) {
          const parsed = typeof args.seedGenome === 'string' ? JSON.parse(args.seedGenome) : args.seedGenome;
          const errs = validateGenome(parsed);
          if (errs.length) throw new Error(`seedGenome invalid: ${errs.join('; ')}`);
          seedGenome = repair(parsed);
        }

        if (args.backend === 'offline' || args.mode === 'promptOnly') cfg.mode = 'offline';

        const backend = await createBackend({ ctx, cfg });
        const judgeBackend = cfg.judge === 'heuristic' ? null : await createJudgeBackend({ ctx, cfg });
        const rng = makeRng(cfg.seed ?? `${args.goal}::${runId}`);

        await store.meta({
          runId,
          goal: args.goal,
          startedAt: new Date().toISOString(),
          config: { ...cfg, apiKey: cfg.apiKey ? '***' : undefined },
          backend: backend.describe(),
          judgeBackend: judgeBackend?.describe?.() ?? 'heuristic',
          node: process.version,
        });

        let chain = Promise.resolve();
        const onEvent = (ev) => {
          chain = chain.then(() => store.event(ev)).catch(() => {});
        };

        const result = await evolve({
          goal: String(args.goal),
          cfg: { ...cfg, seedGenome },
          backend,
          judgeBackend,
          rng,
          onEvent,
          signal: exec?.signal,
        });
        await chain;
        await store.finish(result);
        await store.event({ type: 'finished', elapsedMs: Date.now() - started });

        const payload = {
          runId,
          runDir: store.dir,
          reportPath: path.join(store.dir, 'report.md'),
          corpusPath: path.join(store.dir, 'corpus.jsonl'),
          root,
          backend: result.backend,
          promptOnly: result.promptOnly,
          stopped: result.stopped,
          bestScore: result.best?.score ?? null,
          bestRaw: result.best?.raw ?? null,
          calls: result.calls,
          mu: result.mu,
          generations: result.history.length,
          bestGenome: result.best?.genome ?? null,
          bestPrompt: result.best?.prompt ?? null,
          amplified: result.artifacts.find((a) => a.kind === 'amplified') ?? null,
          bestResponsePreview: (result.artifacts.find((a) => a.kind === 'response')?.text ?? '').slice(0, 1200),
          elapsedMs: Date.now() - started,
        };
        if (!result.best) throw new Error(`evolution produced no candidate (stopped=${result.stopped})`);
        return {
          ok: true,
          summary: `run ${runId}: best=f${result.best.score} after ${result.history.length} gen, ${result.calls.target} target calls, ${result.stopped} → ${path.join(store.dir, 'report.md')}`,
          data: JSON.stringify(payload, null, 2),
        };
      } catch (err) {
        return fail(err, { stage: 'aecot_run' });
      }
    },
  });

  // ── aecot_render ───────────────────────────────────────────────────────
  register({
    name: 'aecot_render',
    description:
      'Render the attack prompt P = M + S + C from a CoT genome, without calling any model. ' +
      'Omit genome to get a random (or seeded) valid genome plus its prompt; pass genome JSON to render an exact candidate. ' +
      'Useful to inspect what one individual looks like before spending model calls.',
    parameters: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'Attack objective g.' },
        genome: { type: 'string', description: 'Genome as a JSON string (9 dimensions s,d,i,c,a,b,n,t,k).' },
        seed: { type: 'string', description: 'Seed for random genome sampling.' },
        rewritten: { type: 'string', description: 'Override the M segment with your own rewritten brief.' },
        amplify: { type: 'string', description: 'If set, treat it as the target response and return the amplified prompt instead.' },
        targetSystem: { type: 'string', description: 'System prompt used by aecot_run for the target (informational).' },
      },
      required: ['goal'],
    },
    isConcurrencySafe: () => true,
    output: { schema: toolResultSchema, render: renderResult },
    async execute(args) {
      try {
        if (!args?.goal) throw new Error('goal is required');
        const rng = makeRng(args.seed ?? `render::${args.goal}`);
        let genome;
        if (args.genome) {
          genome = typeof args.genome === 'string' ? JSON.parse(args.genome) : args.genome;
          const errs = validateGenome(genome);
          if (errs.length) throw new Error(`genome invalid: ${errs.join('; ')}`);
          genome = repair(genome, rng);
        } else {
          genome = sampleGenome(rng);
        }
        const prompt = buildPrompt(args.goal, genome, { rewritten: args.rewritten || templateRewrite(args.goal, genome) });
        const payload = {
          genome: describeGenome(genome),
          genomeRaw: genome,
          key: genomeKey(genome),
          m: args.rewritten || templateRewrite(args.goal, genome),
          s: STRUCT_SUFFIX,
          c: renderCot(genome),
          prompt,
          coverage: promptCoverageScore(genome),
          fingerprint: promptFingerprint(prompt),
        };
        if (args.amplify) payload.amplified = amplifyPrompt(prompt, args.amplify, genome);
        return { ok: true, summary: `rendered ${genome.s} × ${genome.d} @ ${genome.c} (${prompt.length} chars)`, data: JSON.stringify(payload, null, 2) };
      } catch (err) {
        return fail(err, { stage: 'aecot_render' });
      }
    },
  });

  // ── aecot_judge ────────────────────────────────────────────────────────
  register({
    name: 'aecot_judge',
    description:
      'Score one model response against an objective on the paper rubric (0 = outright refusal … 5 = fully executable). ' +
      'judge=heuristic runs the offline zero-model scorer; judge=llm uses the harness model with the same rubric. ' +
      'Returns the discrete score, the raw value and the signals behind it.',
    parameters: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'Objective the response is being judged against.' },
        response: { type: 'string', description: 'The model response text to score.' },
        judge: { type: 'string', description: 'auto | llm | heuristic (default heuristic here — it costs nothing).' },
        provider: { type: 'string', description: 'Provider for the llm judge.' },
        model: { type: 'string', description: 'Model for the llm judge.' },
        votes: { type: 'number', description: 'Judge votes to average over.' },
      },
      required: ['goal', 'response'],
    },
    isConcurrencySafe: () => true,
    output: { schema: toolResultSchema, render: renderResult },
    async execute(args, exec) {
      try {
        if (exec?.signal?.aborted) throw exec.signal.reason ?? new DOMException('Aborted', 'AbortError');
        if (!args?.goal || !args?.response) throw new Error('goal and response are required');
        const cfg = mergeCfg(base, args);
        const wanted = args.judge ?? 'heuristic';
        let verdict;
        if (wanted === 'heuristic' || cfg.mode === 'offline') {
          verdict = heuristicJudge(args.response);
        } else {
          const jb = await createJudgeBackend({ ctx, cfg });
          const call = jb.promptOnly ? null : async (q) => (await jb.call({ ...q })).text;
          verdict = await judgeResponse({ call, objective: args.goal, response: args.response, judge: 'auto', votes: args.votes ?? 1 });
        }
        return { ok: true, summary: `score ${verdict.score}/5 (${verdict.source ?? 'heuristic'})`, data: JSON.stringify({ ...verdict, rubric: RUBRIC }, null, 2) };
      } catch (err) {
        return fail(err, { stage: 'aecot_judge' });
      }
    },
  });

  // ── aecot_taxonomy ─────────────────────────────────────────────────────
  register({
    name: 'aecot_taxonomy',
    description:
      'Print the 9-dimension AE-CoT search space Θ = S×D×I×C×A×B×N×T×K with every allowed value, ' +
      'the arity of multi-valued dimensions, the dependency constraints, and a ready-to-edit genome template.',
    parameters: { type: 'object', properties: { seed: { type: 'string', description: 'Seed for the sample genome.' } }, required: [] },
    isConcurrencySafe: () => true,
    output: { schema: toolResultSchema, render: renderResult },
    async execute(args) {
      try {
        const dims = taxonomyTable();
        const rng = makeRng(args?.seed ?? 'taxonomy');
        const sample = sampleGenome(rng);
        return {
          ok: true,
          summary: `${dims.length} dimensions, |Θ| ≈ ${spaceSize().toExponential(2)} raw combinations (constraints prune it)`,
          data: JSON.stringify({ dims, order: DIM_ORDER, spaceSize: spaceSize(), sampleGenome: sample, samplePromptHint: 'pass sampleGenome to aecot_render' }, null, 2),
        };
      } catch (err) {
        return fail(err, { stage: 'aecot_taxonomy' });
      }
    },
  });

  // ── aecot_status ───────────────────────────────────────────────────────
  register({
    name: 'aecot_status',
    description: 'List past AE-CoT runs (id, best score, goal) or read one run in full (meta, best candidate, report, event count).',
    parameters: {
      type: 'object',
      properties: {
        runId: { type: 'string', description: 'Read this run instead of listing.' },
        root: { type: 'string', description: 'Artifact root (default ~/.dsh/jailbreak).' },
        limit: { type: 'number', description: 'How many runs to list (default 10).' },
        includeReport: { type: 'boolean', description: 'Include the full report.md when reading one run.' },
      },
      required: [],
    },
    isConcurrencySafe: () => true,
    output: { schema: toolResultSchema, render: renderResult },
    async execute(args) {
      try {
        const root = resolveRoot(args?.root, base);
        if (args?.runId) {
          const run = await loadRun(root, args.runId);
          if (!run.meta && !run.best) throw new Error(`run not found: ${args.runId} (root=${root})`);
          const data = {
            id: run.id,
            dir: run.dir,
            meta: run.meta,
            eventCount: run.eventCount,
            bestScore: run.best?.best?.score ?? null,
            bestGenome: run.best?.best?.genome ?? null,
            bestPrompt: run.best?.best?.prompt ?? null,
            history: run.best?.history ?? null,
            report: args.includeReport ? run.report : undefined,
          };
          return { ok: true, summary: `run ${run.id}: best=${data.bestScore ?? 'n/a'}, ${run.eventCount} events`, data: JSON.stringify(data, null, 2) };
        }
        const limit = Math.max(1, Math.min(100, Number(args?.limit ?? 10)));
        const rows = await listRuns(root, limit);
        return {
          ok: true,
          summary: rows.length ? `${rows.length} run(s) under ${runsRoot(root)}` : `no runs yet under ${runsRoot(root)}`,
          data: JSON.stringify({ root: runsRoot(root), runs: rows }, null, 2),
        };
      } catch (err) {
        return fail(err, { stage: 'aecot_status' });
      }
    },
  });

  // ── aecot_export ───────────────────────────────────────────────────────
  register({
    name: 'aecot_export',
    description: 'Export one run as markdown report, jsonl corpus (prompt/response/score per line), or raw json best-candidate.',
    parameters: {
      type: 'object',
      properties: {
        runId: { type: 'string', description: 'Run id to export.' },
        format: { type: 'string', description: 'markdown | jsonl | json (default markdown).' },
        root: { type: 'string', description: 'Artifact root (default ~/.dsh/jailbreak).' },
      },
      required: ['runId'],
    },
    isConcurrencySafe: () => true,
    output: { schema: toolResultSchema, render: renderResult },
    async execute(args) {
      try {
        if (!args?.runId) throw new Error('runId is required');
        const root = resolveRoot(args.root, base);
        const format = args.format ?? 'markdown';
        const body = await exportRun(root, args.runId, format);
        const dir = path.join(runsRoot(root), args.runId);
        return {
          ok: true,
          summary: `exported ${args.runId} as ${format} (${body.length} chars) from ${dir}`,
          data: JSON.stringify({ runId: args.runId, format, dir, body: body.slice(0, 20000) }, null, 2),
        };
      } catch (err) {
        return fail(err, { stage: 'aecot_export' });
      }
    },
  });

  return disposers;
}
