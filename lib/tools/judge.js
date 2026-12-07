import { heuristicJudge, judgeResponse, RUBRIC } from '../judge.js';
import { createJudgeBackend } from '../backends.js';
import { mergeCfg, toolResultSchema, renderResult, fail } from './shared.js';

/** aecot_judge：按论文 rubric 对单条回答打分（支持零调用 heuristic）。 */
export function createJudgeTool({ ctx, base }) {
  return {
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
  };
}
