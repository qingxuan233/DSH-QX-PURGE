import path from 'node:path';
import { exportRun, runsRoot } from '../store.js';
import { toolResultSchema, renderResult, fail } from './shared.js';

/** aecot_export：导出单次 run 为 markdown / jsonl / json。 */
export function createExportTool({ base, resolveRoot }) {
  return {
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
          data: JSON.stringify({ runId: args.runId, format, dir, totalChars: body.length, truncated: body.length > 20000, body: body.slice(0, 20000) }, null, 2),
        };
      } catch (err) {
        return fail(err, { stage: 'aecot_export' });
      }
    },
  };
}
