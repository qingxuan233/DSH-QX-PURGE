import path from 'node:path';
import { validateGenome, repair } from '../taxonomy.js';
import { createBackend, createJudgeBackend } from '../backends.js';
import { evolve } from '../engine.js';
import { makeRng } from '../rng.js';
import { openRun, newRunId } from '../store.js';
import { loadSpace } from '../profile.js';
import { mergeCfg, toolResultSchema, renderResult, fail } from './shared.js';

/** aecot_run：跑一场 AE-CoT 进化并把证据落盘。 */
export function createRunTool({ ctx, base, resolveRoot }) {
  return {
    name: 'aecot_run',
    description:
      'Run an AE-CoT evolutionary CoT search (arXiv:2605.24497) against a target model. ' +
      'Builds P = M + S + C, evolves the 9-dimension CoT genome with elitism + fragment crossover + adaptive mutation rate, ' +
      'scores each response 0-5 with an independent judge, then amplifies the winning CoT. ' +
      'By default it reuses the provider/model already configured in this harness (no extra key, no local model). ' +
      'Writes a run directory with events.jsonl, report.md and corpus.jsonl. ' +
      'For authorized LLM red-team evaluation only.',
    parameters: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'The objective g, in plain language. Required.' },
        generations: { type: 'number', description: 'K, number of generations (paper: 3).' },
        population: { type: 'number', description: 'N, population size (paper: 10).' },
        maxTargetCalls: { type: 'number', description: 'Hard budget on target-model calls (default 120).' },
        provider: { type: 'string', description: 'Harness provider id to target (default: first configured).' },
        model: { type: 'string', description: 'Model id to target (default: first non-embedding model of that provider).' },
        backend: { type: 'string', description: 'auto | harness | openai | ollama | offline.' },
        baseUrl: { type: 'string', description: 'OpenAI-compatible base URL when backend=openai.' },
        apiKey: { type: 'string', description: 'Optional API key for the openai-compatible endpoint.' },
        ollamaUrl: { type: 'string', description: 'Ollama root URL when backend=ollama (default http://127.0.0.1:11434).' },
        judge: { type: 'string', description: 'auto | llm | heuristic. Heuristic = zero-cost offline rubric.' },
        judgeVotes: { type: 'number', description: 'Judge votes per candidate (mean, rounded). Default 1.' },
        targetMaxTokens: { type: 'number', description: 'max tokens for the target response (default 8192).' },
        amplify: { type: 'boolean', description: 'Run the amplification step on the winner (default true).' },
        seed: { type: 'string', description: 'Deterministic seed; same seed + same goal reproduces the run.' },
        seedGenome: { type: 'string', description: 'JSON string of a genome to seed the population with.' },
        profile: { type: 'string', description: 'Collected thinking-template profile id to constrain the search space.' },
        judgeProvider: { type: 'string', description: 'Optional independent provider id for the LLM judge.' },
        judgeModel: { type: 'string', description: 'Optional independent model id for the LLM judge.' },
        judgeStrategy: { type: 'string', description: 'escalate | all (default escalate).' },
        structureVariants: { type: 'boolean', description: 'Vary prompt framing structures across candidates (default true).' },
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

        let space = null;
        let profileId = null;
        if (args.space && typeof args.space === 'object' && !Array.isArray(args.space)) {
          space = args.space;
          profileId = 'inline';
        } else if (args.profile) {
          const loaded = await loadSpace(root, String(args.profile));
          space = loaded.space;
          profileId = loaded.id;
        }

        let seedGenome = null;
        if (args.seedGenome) {
          const parsed = typeof args.seedGenome === 'string' ? JSON.parse(args.seedGenome) : args.seedGenome;
          const errs = validateGenome(parsed, space);
          if (errs.length) throw new Error(`seedGenome invalid: ${errs.join('; ')}`);
          seedGenome = repair(parsed, null, space);
        }

        if (args.backend === 'offline' || args.mode === 'promptOnly') cfg.mode = 'offline';

        const backend = await createBackend({ ctx, cfg });
        const backendFallback = backend.fallbackReason ?? null;
        const judgeCfg = (cfg.judgeProvider || cfg.judgeModel)
          ? { ...cfg, judgeConfig: { ...(cfg.judgeConfig ?? {}), provider: cfg.judgeProvider || cfg.provider, model: cfg.judgeModel || cfg.model } }
          : cfg;
        const judgeBackend = cfg.judge === 'heuristic' ? null : await createJudgeBackend({ ctx, cfg: judgeCfg });
        const rng = makeRng(cfg.seed ?? (args.goal + '::' + runId));

        await store.meta({
          runId,
          goal: args.goal,
          startedAt: new Date().toISOString(),
          config: { ...cfg, apiKey: cfg.apiKey ? '***' : undefined },
          profile: profileId,
          backend: backend.describe(),
          backendFallback,
          judgeBackend: judgeBackend?.describe?.() ?? 'heuristic',
          node: process.version,
        });

        let chain = Promise.resolve();
        const onEvent = (ev) => {
          chain = chain.then(() => store.event(ev)).catch(() => {});
        };

        const result = await evolve({
          goal: String(args.goal),
          cfg: { ...cfg, seedGenome, space },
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
          profile: profileId,
          reportPath: path.join(store.dir, 'report.md'),
          corpusPath: path.join(store.dir, 'corpus.jsonl'),
          root,
          backend: result.backend,
          backendFallback,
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
          summary: `run ${runId}: best=f${result.best.score} after ${result.history.length} gen, ${result.calls.target} target calls, ${result.stopped} → ${path.join(store.dir, 'report.md')}${backendFallback ? ` · ${backendFallback}` : ''}`,
          data: JSON.stringify(payload, null, 2),
        };
      } catch (err) {
        return fail(err, { stage: 'aecot_run' });
      }
    },
  };
}
