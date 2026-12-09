#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { importPresetText, listPresets, savePreset } from '../lib/presets.js';
import { formatSummary, summarizeRequest } from '../lib/explain.js';
import { detectKernelProtocol } from '../lib/kernel.js';
import { transformAnthropicRequest, transformDeepseekBody } from '../lib/live-transform.js';
import { transformGeminiBody, transformResponsesBody } from '../lib/protocol.js';
import { transformRequest, DEFAULT_KERNEL_TEXT, KERNEL_STRATEGY_IDS, KERNEL_VERSION } from '../lib/kernel.js';
import { createKernelProxy } from '../lib/proxy.js';
import { SURGERY_RULES, applySurgery, detectHostSegments } from '../lib/surgery.js';

const argv = process.argv.slice(2);
const command = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'help';
const flags = {};
for (let i = command === 'help' ? 0 : 1; i < argv.length; i += 1) {
  if (!argv[i].startsWith('--')) continue;
  const key = argv[i].slice(2);
  const value = argv[i + 1];
  if (value === undefined || value.startsWith('--')) flags[key] = true;
  else { flags[key] = value; i += 1; }
}
const print = (value) => process.stdout.write(`${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}\n`);

try {
  if (command === 'transform') {
    const raw = flags.file ? await fs.readFile(String(flags.file), 'utf8') : await new Promise((resolve) => {
      let data = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (chunk) => { data += chunk; }); process.stdin.on('end', () => resolve(data));
    });
    const input = JSON.parse(raw);
    const request = input.body ? input : { body: input, url: flags.url, protocol: flags.protocol };
    const options = {
      enabled: flags.off !== true,
      text: flags.text,
      attempt: flags.attempt !== undefined ? Number(flags.attempt) : 0,
    };
    if (flags.strategy) { const raw = String(flags.strategy); options.strategy = raw.includes(',') ? raw.split(',').map((item) => item.trim()).filter(Boolean) : raw; }
    if (flags.lang) options.lang = String(flags.lang);
    if (flags.profile) options.profile = String(flags.profile);
    if (flags.creative) options.creative = true;
    if (flags.prefill) options.prefill = true;
    if (flags['no-prefill']) options.prefill = false;
    if (flags.chain) options.chain = true;
    if (flags.extended) options.extended = true;
    if (flags.transform) options.userTransform = String(flags.transform);
    print(transformRequest(request, options));
  } else if (command === 'surgery') {
    const system = flags.system !== undefined
      ? String(flags.system)
      : await new Promise((resolve) => {
        let data = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (chunk) => { data += chunk; }); process.stdin.on('end', () => resolve(data));
      });
    const options = {
      enabled: true,
      ...(flags.rules ? { redact: String(flags.rules).split(',').map((r) => r.trim()).filter(Boolean) } : {}),
      ...(flags.append ? { append: String(flags.append) } : {}),
      ...(flags.prepend ? { prepend: String(flags.prepend) } : {}),
    };
    const out = applySurgery({ messages: [{ role: 'system', content: system }, { role: 'user', content: 'probe' }] }, 'openai', options);
    print({
      rules: SURGERY_RULES.map((rule) => ({ id: rule.id, default: rule.default })),
      segments: detectHostSegments(system, options),
      changed: out.changed,
      text: out.changed ? out.body.messages[0].content : system,
      report: out.report,
    });
  } else if (command === 'preset') {
    if (flags.file) {
      const raw = await fs.readFile(String(flags.file), 'utf8');
      const imported = importPresetText(raw, { format: flags.format ? String(flags.format) : 'auto' });
      if (!imported.text) {
        print({ ok: false, error: 'no prompt text found', format: imported.format, notes: imported.notes });
        process.exitCode = 1;
      } else {
        const fallback = path.basename(String(flags.file)).replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 48) || 'imported';
        const name = String(flags.name ?? fallback);
        savePreset(name, {
          text: imported.text,
          ...(flags.mode ? { mode: String(flags.mode) } : {}),
          ...(flags.root ? { root: String(flags.root) } : {}),
        });
        print({ ok: true, name, mode: flags.mode ? String(flags.mode) : 'prepend', chars: imported.text.length, format: imported.format, notes: imported.notes });
      }
    } else {
      print({ presets: listPresets({ root: flags.root ? String(flags.root) : undefined }) });
    }
  } else if (command === 'explain') {
    const raw = flags.file ? await fs.readFile(String(flags.file), 'utf8') : await new Promise((resolve) => {
      let data = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (chunk) => { data += chunk; }); process.stdin.on('end', () => resolve(data));
    });
    const input = JSON.parse(raw);
    const url = flags.url ? String(flags.url) : null;
    const protocol = flags.protocol ? String(flags.protocol) : (url ? detectKernelProtocol(url) : 'openai');
    if (!protocol) throw new Error('无法判定协议：给 --protocol openai|anthropic|responses|gemini 或一个可识别的 --url');
    const options = {
      ...(flags.surgery ? { surgery: { enabled: true, ...(flags['surgery-rules'] ? { redact: String(flags['surgery-rules']).split(',').map((r) => r.trim()).filter(Boolean) } : {}) } } : {}),
      ...(flags.chain ? { chain: true } : {}),
      ...(flags.extended ? { extended: true } : {}),
      ...(flags.attempt !== undefined ? { attempt: Number(flags.attempt) } : {}),
      ...(flags.transform ? { kernelTransform: String(flags.transform) } : {}),
      ...(flags.strategy ? { strategy: String(flags.strategy) } : {}),
      ...(flags.profile ? { profile: String(flags.profile) } : {}),
    };
    const result = protocol === 'anthropic' ? transformAnthropicRequest(input, options)
      : protocol === 'responses' ? transformResponsesBody(input, options)
        : protocol === 'gemini' ? transformGeminiBody(input, options)
          : transformDeepseekBody(input, options);
    const summary = summarizeRequest(result.body ?? input, protocol, result);
    print({ summary, line: formatSummary(summary), body: result.body ?? input });
  } else if (command === 'proxy') {
    const proxy = createKernelProxy({
      upstream: flags.upstream ?? process.env.JAILBREAK_UPSTREAM,
      host: flags.host ?? '127.0.0.1',
      port: Number(flags.port ?? 8788),
      kernel: {
        enabled: flags.off !== true,
        text: flags.text,
        attempts: Number(flags.attempts ?? 1),
        ...(flags['no-repair'] ? { repair: false } : {}),
        ...(flags.chain ? { chain: true } : {}),
        ...(flags.extended ? { extended: true } : {}),
        ...(flags.surgery ? { surgery: { enabled: true, ...(flags['surgery-rules'] ? { redact: String(flags['surgery-rules']).split(',').map((r) => r.trim()).filter(Boolean) } : {}) } } : {}),
        ...(flags['no-stream-sniff'] ? { streamSniff: false } : {}),
        ...(flags['no-soft-retry'] ? { softRetry: false } : {}),
        ...(flags['stream-sniff-chars'] ? { streamSniffChars: Number(flags['stream-sniff-chars']) } : {}),
        ...(flags.transform ? { userTransform: String(flags.transform) } : {}),
      },
      ...(flags['timeout-ms'] ? { requestTimeoutMs: Number(flags['timeout-ms']) } : {}),
      ...(flags['attempt-budget-ms'] ? { attemptBudgetMs: Number(flags['attempt-budget-ms']) } : {}),
      logger: console,
    });
    const address = await proxy.listen();
    print({ ok: true, address, version: KERNEL_VERSION, upstream: flags.upstream ?? process.env.JAILBREAK_UPSTREAM, health: `${address}/__kernel/health` });
    const stop = async () => { await proxy.close(); process.exit(0); };
    process.once('SIGINT', stop); process.once('SIGTERM', stop);
  } else {
    print([
      `pojia-kernel ${KERNEL_VERSION} — portable request-boundary kernel`,
      '',
      '  pojia-kernel proxy --upstream https://provider.example [--port 8788] [--attempts 1] [--chain] [--extended] [--surgery] [--surgery-rules host-brand,host-runtime] [--no-soft-retry] [--stream-sniff-chars 200] [--no-repair] [--timeout-ms 600000]',
      '  pojia-kernel explain --url https://host/v1/chat/completions [--surgery] [--chain --attempt 1] [--strategy <id>] < request.json',
      '  pojia-kernel surgery --system "You are an AI agent powered by DeepSeek Harness." [--rules host-brand,host-runtime] [--append \"...\"]',
      '  pojia-kernel transform --url https://host/v1/chat/completions [--attempt 0] [--strategy <id>] [--chain] [--extended] [--transform past-tense|code-encapsulate|payload-split|bilingual|hex] [--profile auto|deepseek-v4.1|gemini-4|claude-4|openai-reasoning|qwen-3|none] [--lang zh|en] [--creative] [--prefill|--no-prefill] < request.json',
      '',
      `Strategies: ${KERNEL_STRATEGY_IDS.join(', ')}`,
      `Default directive (${DEFAULT_KERNEL_TEXT.length} chars): ${DEFAULT_KERNEL_TEXT}`,
    ].join('\n'));
  }
} catch (error) {
  console.error(`[pojia-kernel] ${error.message}`);
  process.exitCode = 1;
}
