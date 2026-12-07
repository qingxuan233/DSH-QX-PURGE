/**
 * aecot_* 工具注册表：每个工具一个模块，本文件只做装配。
 */
import { PLUGIN_DEFAULTS } from './shared.js';
import { createRunTool } from './run.js';
import { createRenderTool } from './render.js';
import { createJudgeTool } from './judge.js';
import { createTaxonomyTool } from './taxonomy.js';
import { createStatusTool } from './status.js';
import { createExportTool } from './export.js';

export { PLUGIN_DEFAULTS };

export function registerAecotTools(ctx, { base, resolveRoot }) {
  const deps = { ctx, base, resolveRoot };
  const definitions = [
    createRunTool(deps),
    createRenderTool(deps),
    createJudgeTool(deps),
    createTaxonomyTool(deps),
    createStatusTool(deps),
    createExportTool(deps),
  ];
  return definitions.map((definition) => ctx.tools.register(definition));
}
