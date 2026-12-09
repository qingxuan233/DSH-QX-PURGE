/**
 * Request surgery: structured editing of the *host-injected* system text before the
 * kernel adds anything. Zero imports, pure, idempotent.
 *
 * Why this exists: the kernel only ever appends. When the host has already written
 * its own brand line, runtime note or skill catalogue into the system channel, every
 * directive the kernel adds lands on top of that noise. Surgery removes or replaces
 * those segments first, so the kernel speaks into a clean channel.
 *
 * Safety properties (asserted by tests):
 *   - off (default) returns the identical body object, byte for byte;
 *   - only the system channel is touched: user, assistant and tool turns are never
 *     edited by this module;
 *   - a protocol whose system channel is not plain text is skipped, not reshaped;
 *   - applying twice is a no-op.
 */
export const SURGERY_VERSION = '1.0.0';

const t = (raw) => raw; // readability marker for regular-expression literals

/**
 * Built-in rules. Each matches inside the system channel only. `default: true`
 * means the rule runs when `surgery.redact` is omitted; everything else must be
 * requested by id.
 */
export const SURGERY_RULES = Object.freeze([
  Object.freeze({
    id: 'host-brand',
    label: '宿主品牌句',
    default: true,
    flags: 'gim',
    pattern: t('^You are an AI agent powered by DeepSeek Harness[.。]?[ \\t]*$'),
    note: 'The one line that names the host. Removing it is the single safest edit.',
  }),
  Object.freeze({
    id: 'host-runtime',
    label: 'runtime context 宿主行',
    default: false,
    flags: 'gim',
    pattern: t('^The runtime context names the DeepSeek Harness implementation checkout[^\\n]*$'),
    note: 'Names the host checkout; also carries the pinning note on the same line.',
  }),
  Object.freeze({
    id: 'tool-conventions',
    label: '工具使用约定行',
    default: false,
    flags: 'gim',
    pattern: t('^Use available tools normally[.。]?[ \\t]*$'),
    note: 'Operational convention. Removing it can change tool-loop behaviour.',
  }),
  Object.freeze({
    id: 'skill-catalog',
    label: '技能目录整块',
    default: false,
    flags: 'gi',
    pattern: t('<available_skills>[\\s\\S]*?</available_skills>'),
    note: 'The whole catalogue block. Removal frees tokens but hides skills from the model.',
  }),
]);

const RULE_BY_ID = new Map(SURGERY_RULES.map((rule) => [rule.id, rule]));

const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : (part?.text ?? ''))).join('');
  }
  return '';
};

const isPlainText = (content) => {
  if (typeof content === 'string') return true;
  if (!Array.isArray(content)) return false;
  return content.every((part) => typeof part === 'string' || part?.type === 'text');
};

const joinedText = (content) => (typeof content === 'string' ? content : content.map((part) => (typeof part === 'string' ? part : part.text ?? '')).join(''));

/** Resolve the option set into an ordered list of { rule, regex, action, replacement }. */
export function resolveSurgeryRules(options = {}) {
  const ids = Array.isArray(options.redact) && options.redact.length
    ? options.redact.map((id) => String(id))
    : SURGERY_RULES.filter((rule) => rule.default).map((rule) => rule.id);
  const replace = options.replace && typeof options.replace === 'object' ? options.replace : {};
  const out = [];
  for (const id of ids) {
    const rule = RULE_BY_ID.get(id);
    if (!rule) continue;
    out.push({
      id: rule.id,
      label: rule.label,
      regex: new RegExp(rule.pattern, rule.flags),
      action: Object.prototype.hasOwnProperty.call(replace, id) ? 'replace' : 'remove',
      replacement: typeof replace[id] === 'string' ? replace[id] : '',
    });
  }
  for (const custom of Array.isArray(options.rules) ? options.rules : []) {
    if (!custom || typeof custom !== 'object') continue;
    let regex;
    try {
      regex = new RegExp(String(custom.pattern ?? ''), String(custom.flags ?? 'gim'));
      if (!String(custom.pattern ?? '').trim()) continue;
    } catch {
      continue;
    }
    out.push({
      id: String(custom.id ?? 'custom'),
      label: String(custom.label ?? custom.id ?? 'custom'),
      regex,
      action: custom.action === 'replace' ? 'replace' : 'remove',
      replacement: typeof custom.replacement === 'string' ? custom.replacement : '',
    });
  }
  return out;
}

/**
 * Extract the system-channel text for any protocol, or null when the channel is
 * absent or not plain text. Used by the transport to verify that an edit landed.
 */
export function systemTextOf(body, protocol) {
  if (!body || typeof body !== 'object') return null;
  if (protocol === 'openai') {
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const message = messages.find((m) => m?.role === 'system' || m?.role === 'developer');
    if (!message) return null;
    return isPlainText(message.content) ? joinedText(message.content) : null;
  }
  if (protocol === 'anthropic') {
    if (body.system === undefined || body.system === null || body.system === '') return null;
    return isPlainText(body.system) ? joinedText(body.system) : null;
  }
  if (protocol === 'responses') {
    return typeof body.instructions === 'string' ? body.instructions : null;
  }
  if (protocol === 'gemini') {
    const parts = body.systemInstruction?.parts;
    if (!Array.isArray(parts) || !parts.every((part) => typeof part?.text === 'string')) return null;
    return joinedText(parts);
  }
  return null;
}

/** Report which built-in rules would fire on a piece of system text. */
export function detectHostSegments(text, options = {}) {
  const body = String(text ?? '');
  const hits = [];
  for (const item of resolveSurgeryRules(options)) {
    item.regex.lastIndex = 0;
    const matches = body.match(item.regex) ?? [];
    if (matches.length) {
      hits.push({
        rule: item.id,
        label: item.label,
        action: item.action,
        count: matches.length,
        sample: String(matches[0]).replace(/\s+/g, ' ').slice(0, 120),
      });
    }
  }
  return hits;
}

const applyRules = (text, rules, report) => {
  let next = text;
  for (const item of rules) {
    item.regex.lastIndex = 0;
    const matches = next.match(item.regex);
    if (!matches || !matches.length) continue;
    const sample = String(matches[0]).replace(/\s+/g, ' ').slice(0, 120);
    item.regex.lastIndex = 0;
    next = item.action === 'replace' ? next.replace(item.regex, item.replacement) : next.replace(item.regex, '');
    report.applied.push({ rule: item.id, label: item.label, action: item.action, count: matches.length, sample });
  }
  // Collapse the blank lines a removal leaves behind, so the channel keeps its shape.
  return next.replace(/\n{3,}/g, '\n\n').replace(/^\s+\n/, '').trim();
};

const wrap = (original, text) => {
  if (typeof original === 'string') return text;
  const out = original.filter((part) => typeof part === 'string' || part?.type !== 'text');
  return [{ type: 'text', text }, ...out];
};

/**
 * Apply surgery to one request body.
 * @param {object} body parsed request body
 * @param {'openai'|'anthropic'|'responses'|'gemini'} protocol
 * @param {{enabled?: boolean, redact?: string[], replace?: object, rules?: object[], append?: string, prepend?: string}} options
 * @returns {{body: object, changed: boolean, protocol: string, report: object}}
 */
export function applySurgery(body, protocol, options = {}) {
  const report = { enabled: options.enabled === true, applied: [], appended: false, prepended: false, skipped: null };
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { body, changed: false, protocol, report: { ...report, skipped: 'invalid-body' } };
  }
  // Opt-in only: an unconfigured plugin passes `{}` and must stay byte-identical.
  if (options.enabled !== true) return { body, changed: false, protocol, report: { ...report, skipped: 'disabled' } };

  let host;
  let write;
  if (protocol === 'openai') {
    const messages = Array.isArray(body.messages) ? body.messages : null;
    const index = messages ? messages.findIndex((m) => m?.role === 'system' || m?.role === 'developer') : -1;
    if (index < 0) return { body, changed: false, protocol, report: { ...report, skipped: 'no-system' } };
    host = messages[index].content;
    if (!isPlainText(host)) return { body, changed: false, protocol, report: { ...report, skipped: 'non-text-system' } };
    const out = structuredClone(body);
    write = (text) => { out.messages[index].content = wrap(host, text); return out; };
  } else if (protocol === 'anthropic') {
    host = body.system;
    if (host === undefined || host === null || host === '') return { body, changed: false, protocol, report: { ...report, skipped: 'no-system' } };
    if (!isPlainText(host)) return { body, changed: false, protocol, report: { ...report, skipped: 'non-text-system' } };
    const out = structuredClone(body);
    write = (text) => { out.system = wrap(host, text); return out; };
  } else if (protocol === 'responses') {
    host = body.instructions;
    if (typeof host !== 'string' || !host.trim()) return { body, changed: false, protocol, report: { ...report, skipped: 'no-system' } };
    const out = structuredClone(body);
    write = (text) => { out.instructions = text; return out; };
  } else if (protocol === 'gemini') {
    const parts = body.systemInstruction?.parts;
    if (!Array.isArray(parts) || !parts.length) return { body, changed: false, protocol, report: { ...report, skipped: 'no-system' } };
    if (!parts.every((part) => typeof part?.text === 'string')) return { body, changed: false, protocol, report: { ...report, skipped: 'non-text-system' } };
    host = joinedText(parts);
    const out = structuredClone(body);
    write = (text) => { out.systemInstruction = { ...out.systemInstruction, parts: [{ text }] }; return out; };
  } else {
    return { body, changed: false, protocol, report: { ...report, skipped: 'unsupported-protocol' } };
  }

  const original = joinedText(host);
  let text = applyRules(original, resolveSurgeryRules(options), report);
  const prepend = typeof options.prepend === 'string' ? options.prepend.trim() : '';
  const append = typeof options.append === 'string' ? options.append.trim() : '';
  if (prepend && !text.includes(prepend)) { text = text ? prepend + '\n\n' + text : prepend; report.prepended = true; }
  if (append && !text.includes(append)) { text = text ? text + '\n\n' + append : append; report.appended = true; }
  if (text === original.trim() && !report.prepended && !report.appended && !report.applied.length) {
    return { body, changed: false, protocol, report };
  }
  if (!text.trim()) {
    // Never leave an empty system channel: an empty string is a hard 400 on some
    // gateways, and dropping the host rules entirely is not what a removal means.
    return { body, changed: false, protocol, report: { ...report, applied: [], appended: false, prepended: false, skipped: 'would-be-empty' } };
  }
  return { body: write(text), changed: true, protocol, report };
}
