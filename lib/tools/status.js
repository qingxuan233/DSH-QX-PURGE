import { listRuns, loadRun, runsRoot } from '../store.js';
import { toolResultSchema, renderResult, fail } from './shared.js';

/** aecot_status：列出/读取历史 run。 */
export function createStatusTool({ base, resolveRoot }) {
  return {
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
          summary: rows.length ? `{rows.length} run(s) under ${runsRoot(root)}` : `no runs yet under ${runsRoot(root)}`,
          data: JSON.stringify({ root: runsRoot(root), runs: rows }, null, 2),
        };
      } catch (err) {
        return fail(err, { stage: 'aecot_status' });
      }
    },
  };
}
