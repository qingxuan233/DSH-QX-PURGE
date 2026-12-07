/**
 * 兼容门面：工具实现已拆分到 lib/tools/ 目录（每个工具一个模块）。
 * 保留本文件以稳定内部导入路径与第三方脚本。
 */
export { registerAecotTools, PLUGIN_DEFAULTS } from './tools/index.js';
