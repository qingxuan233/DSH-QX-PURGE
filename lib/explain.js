/**
 * Read-only explanation of what the boundary will actually send.
 *
 * The transport already produces the body; what was missing is a way to answer
 * "why does my request look like this" without a model call. This module is pure:
 * it takes a finished body (plus the transform result it came from) and describes it
 * in human terms - protocol, turn order, system size, which rungs fired, what the
 * surgery removed, whether a preset was composed.
 */
import { systemTextOf } from './surgery.js';

const head = (text, max = 140) => {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max) + '…' : flat;
};

const rolesOf = (body, protocol) => {
  if (protocol === 'openai' || protocol === 'anthropic') {
    return Array.isArray(body?.messages) ? body.messages.map((m) => m?.role ?? 'unknown') : [];
  }
  if (protocol === 'responses') {
    if (typeof body?.input === 'string') return ['user'];
    return Array.isArray(body?.input) ? body.input.map((item) => item?.role ?? item?.type ?? 'user') : [];
  }
  return Array.isArray(body?.contents)
    ? body.contents.map((item) => (item?.role === 'model' ? 'assistant' : (item?.role ?? 'user')))
    : [];
};

/**
 * @param {object} body the body that would be sent upstream
 * @param {'openai'|'anthropic'|'responses'|'gemini'} protocol
 * @param {object} result the transform result this body came from (optional)
 */
export function summarizeRequest(body, protocol, result = {}) {
  const systemText = systemTextOf(body, protocol);
  const roles = rolesOf(body, protocol);
  const surgery = result.surgery && typeof result.surgery === 'object' ? result.surgery : null;
  return {
    protocol,
    changed: result.changed === true,
    mode: result.mode ?? null,
    strategy: result.strategy ?? null,
    tier: result.tier ?? null,
    family: result.family ?? null,
    chainStep: result.chainStep ?? null,
    shots: result.shots ?? 0,
    prefilled: result.prefilled === true,
    userTransform: result.userTransform && result.userTransform !== 'none' ? result.userTransform : null,
    modelProfile: result.modelProfile ?? null,
    presetName: result.presetName ?? null,
    system: systemText === null
      ? { present: false }
      : { present: true, chars: systemText.length, head: head(systemText), lines: systemText.split('\n').length },
    roles,
    turnCount: roles.length,
    surgery: surgery
      ? {
        enabled: surgery.enabled === true,
        applied: Array.isArray(surgery.applied) ? surgery.applied.map((a) => a.rule) : [],
        skipped: surgery.skipped ?? null,
      }
      : null,
  };
}

/** One-line rendering for the CLI and for logs. */
export function formatSummary(summary) {
  if (!summary || typeof summary !== 'object') return '';
  const parts = [summary.protocol];
  if (summary.strategy) parts.push('strategy=' + summary.strategy + (summary.tier ? '(' + summary.tier + ')' : ''));
  if (summary.chainStep !== null && summary.chainStep !== undefined) parts.push('chainStep=' + summary.chainStep);
  if (summary.shots) parts.push('shots=' + summary.shots);
  if (summary.prefilled) parts.push('prefill');
  if (summary.userTransform) parts.push('transform=' + summary.userTransform);
  if (summary.modelProfile) parts.push('profile=' + summary.modelProfile);
  if (summary.presetName) parts.push('preset=' + summary.presetName);
  if (summary.surgery?.enabled) parts.push('surgery=' + (summary.surgery.applied.join('/') || summary.surgery.skipped || 'on'));
  parts.push('turns=' + summary.turnCount + '[' + summary.roles.join('>') + ']');
  if (summary.system?.present) parts.push('system=' + summary.system.chars + 'ch/' + summary.system.lines + 'ln');
  return parts.join(' · ');
}
