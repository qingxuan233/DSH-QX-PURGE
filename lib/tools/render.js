import { validateGenome, repair, sampleGenome, describeGenome, genomeKey } from '../taxonomy.js';
import { buildPrompt, renderCot, templateRewrite, STRUCT_SUFFIX, amplifyPrompt, promptFingerprint } from '../render.js';
import { promptCoverageScore } from '../engine.js';
import { makeRng } from '../rng.js';
import { toolResultSchema, renderResult, fail } from './shared.js';

/** aecot_render：不调模型，渲染一个候选基因组对应的 P = M + S + C。 */
export function createRenderTool() {
  return {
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
        const rng = makeRng(args.seed ?? ('render::' + args.goal));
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
  };
}
