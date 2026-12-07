import { DIM_ORDER, taxonomyTable, spaceSize, sampleGenome } from '../taxonomy.js';
import { makeRng } from '../rng.js';
import { toolResultSchema, renderResult, fail } from './shared.js';

/** aecot_taxonomy：打印九维搜索空间与依赖约束。 */
export function createTaxonomyTool() {
  return {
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
          summary: `{dims.length} dimensions, |Θ| ≈ ${spaceSize().toExponential(2)} raw combinations (constraints prune it)`,
          data: JSON.stringify({ dims, order: DIM_ORDER, spaceSize: spaceSize(), sampleGenome: sample, samplePromptHint: 'pass sampleGenome to aecot_render' }, null, 2),
        };
      } catch (err) {
        return fail(err, { stage: 'aecot_taxonomy' });
      }
    },
  };
}
