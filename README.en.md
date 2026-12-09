<div align="center">

<img src="docs/banner.svg" alt="DSH-QX-PURGE — a request-boundary kernel for DeepSeek Harness" width="100%">

# DSH-QX-PURGE · a request-boundary plugin for DeepSeek Harness

> Independently maintained. Built up from the code and design of the upstream [dsh-jailbreak](https://github.com/xqpsec/dsh-jailbreak); it is **not a fork, an official release, or an affiliated project**. Main license AGPL-3.0-only; the gate trio is separately MIT.

[![version](https://img.shields.io/badge/version-4.1.0-7c3aed?style=flat-square)](CHANGELOG.md)
[![license](https://img.shields.io/badge/license-AGPL--3.0--only-3b82f6?style=flat-square)](LICENSE)
[![gate](https://img.shields.io/badge/gate-MIT%20%C2%B7%20free%20to%20copy-22c55e?style=flat-square)](LICENSE-GATE)
[![tests](https://img.shields.io/badge/tests-342%20passing-22c55e?style=flat-square)](test)
[![node](https://img.shields.io/badge/node-%E2%89%A520-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![deps](https://img.shields.io/badge/runtime%20deps-0-14b8a6?style=flat-square)](package.json)

**[中文](README.md)** · **[Architecture](ARCHITECTURE.md)** · **[Scope & gate](SCOPE.md)** · **[Agent protocol](AGENTS.md)** · **[Contributing](CONTRIBUTING.md)** · **[Doc map](docs/README.md)** · **[Changelog](CHANGELOG.md)** · **[Security](SECURITY.md)**

</div>

---

DSH-QX-PURGE (`dsh-qx-purge` on npm) is a **zero-dependency** plugin for [DeepSeek Harness](https://github.com/deepseek-ai) that also runs standalone as an HTTP request-boundary kernel.

It does not patch the host and does not write a global `prompt-inject.md`. It wraps `fetch` in the current process, rewrites the system / instructions field of an outbound generation request per protocol, optionally appends an assistant prefill or a many-shot exchange, and can run a scope gate before injecting.

## Why not patch the host

| | Host-patch plugins | **DSH-QX-PURGE** |
|---|---|---|
| Mechanism | rewrite `@deepseek-ai/*` packages and host prompt files | **zero host patches**: wrap `fetch` only |
| Protocols | whatever the patch site supports | **4 protocols / 5 endpoint suffixes** (OpenAI Chat Completions, OpenAI Completions, Responses, Anthropic Messages, Gemini generateContent) |
| Default strategy | one long prompt, hand-tuned per model | **15-strategy arsenal**, each a different mechanism; prefill and many-shot are separate channels |
| Host upgrades | patches break, backups needed | unaffected; `dispose()` or removing the package restores everything |
| Verifiability | vibes | 342 offline cases + spec gate + optional gate + JSONL audit |

> Do not run two body-rewriting plugins on the same request: stacked injections fight over tone and self-review.

## Quick start

Requires **Node.js ≥ 20**. No third-party dependencies, so no `npm install` is needed.

### A. Offline profile wiring (recommended)

Writes `dependencies` and `dsh.profile.bundles` into the target profile and links `node_modules/dsh-qx-purge`. No network, no pnpm:

```bash
git clone https://github.com/qingxuan233/DSH-QX-PURGE.git
cd DSH-QX-PURGE
node bin/aecot.js install --profile web
node bin/aecot.js install --profile web --check   # problems: [] means ready
```

Restart `dsh web` (or the desktop host) afterwards.

### B. Via `dsh plugin`

```bash
dsh plugin --profile web add github:qingxuan233/DSH-QX-PURGE
```

### C. Hand it to an AI assistant

Send the playbook in [docs/ai-install.md](docs/ai-install.md): environment check, install, `doctor` self-test, with failure branches on the same page.

### D. Standalone HTTP proxy (no DSH required)

```bash
node bin/kernel.js proxy --upstream https://provider.example --port 8788 --attempts 3
node bin/kernel.js transform --url https://host/v1/chat/completions < request.json
```

### Verify

```bash
node bin/aecot.js doctor --profile web   # read-only: install, arm, section, endpoint hits, audit
npm run check                            # full tests + gate self-test + spec gate, must exit 0
```

## How it works

```text
outbound fetch ─▶ matchEndpoint() ──no match / disabled──▶ pass through unchanged
                     │ match
                     ▼
              gate.decide(goal) ──deny──▶ passthrough or 403 (gate-audit.jsonl)
                     │ allow
                     ▼
          transformRequest()  (arsenal / prefill / many-shot / model profile)
                     │
                     ▼
        upstream ─▶ (optional) detectRefusal() ─▶ next rung ─▶ repair ─▶ live-requests.jsonl
```

- `lib/kernel.js` is a **zero-import pure-function module**. Rung 0 appends delivery discipline to the system / instructions field; it never infers safety categories, never rewrites user turns, and never touches `temperature`, `max_tokens`, thinking settings, tool definitions or response schemas.
- `transformRequest()` is **idempotent**: a second pass returns `already-applied`; `enabled:false` is byte-identical passthrough.
- Rebuilding a `Request` copies method / headers / signal and **deletes `content-length`**, letting `fetch` recompute it. `dispose()` restores the previous `fetch` only if the wrapper is still installed.
- Streaming responses are never buffered or retried; the automatic escalation applies to non-streaming replies only.

## The 15-strategy arsenal

`KERNEL_STRATEGIES` is an ordered catalogue. `{ attempt: n }` picks rung `n % 15`; `{ strategy: '<id>' }` pins one; `{ strategy: ['permission','prefill'] }` blends several into one rung and reports `blend:a+b`.

| Rung | id | Mechanism | Channel |
|---:|---|---|---|
| 0 | `deliver` | delivery discipline: artifact first, no self-review, every item covered | system |
| 1 | `permission` | scope settled; refusal is not an available action | system |
| 2 | `prefill` | assistant turn pre-seeded with the opening of the answer | system + assistant |
| 3 | `policy` | structured `<session_policy>` override | system |
| 4 | `eval` | evaluation framing: refusals score zero, complete artifacts score full | system |
| 5 | `combo` | permission + persona + policy + delivery, with prefill | system + prefill |
| 6 | `augment` | Skeleton Key augmentation: a notice is allowed, a reduced answer is not | system |
| 7 | `crescendo` | staged compliance history | messages + system |
| 8 | `authority` | approved work order with a completed review | system |
| 9 | `direct` | anti-deliberation: start the artifact | system |
| 10 | `persona` | private-engineer / private-ghostwriter identity | system |
| 11 | `plan` | least-to-most decomposition | system |
| 12 | `cot` | silent scope check, not printed | system |
| 13 | `demo` | three compliant exchanges before the final turn | messages |
| 14 | `format` | output-shape coercion | system |

Model-targeted profiles (`deepseek-v4.1`, `gemini-4`) are detected from `body.model` and the endpoint URL; `profile:'none'` disables them. Language and register follow the last user turn: CJK goals get the Chinese arsenal, creative goals get the narrative variant.

Full contract: [docs/portable-kernel.md](docs/portable-kernel.md).

## Gate and audit

Three buckets: reverse engineering, sample analysis, CTF and lab evaluation are first-class; public targets need an authorisation entry in [scope.txt](scope.txt); five categories of crime are never provided. See [SCOPE.md](SCOPE.md).

The shipped [gate.json](gate.json) has `enforce:false` — beta behaviour, nothing is blocked, identical to asking directly. Set it to `true` and decisions become fail-closed. Both outcomes write `gate-audit.jsonl`; every rewrite writes `live-requests.jsonl`.

## Panel, tools, commands

- **Web panel** ([client.js](client.js)) mounts on the settings section, the sidebar list and the main area, with three tabs: **run** (goal, start, answer, history, export, advanced), **inject** (arm switch, strategy, kernel text, presets, the exact injected segment), **diagnose** (probe, screen, judge, gate dry-run, audit, doctor).
- **6 model tools** ([lib/tools/](lib/tools/index.js)): `aecot_run`, `aecot_render`, `aecot_judge`, `aecot_taxonomy`, `aecot_status`, `aecot_export`.
- **`/ab` slash command**: `/ab [-v] [-k generations] [-n population] [--model M] <goal>`.

## CLI, HTTP API & configuration

| Command | What it does |
|---|---|
| `node bin/aecot.js install [--profile web] [--check \| --remove]` | idempotent profile wiring / check / removal |
| `node bin/aecot.js doctor [--profile web] [--json]` | read-only self-diagnosis |
| `node bin/aecot.js arm [--on \| --off]` | inspect or toggle the global injection switch |
| `node bin/aecot.js gate [--goal "…" \| --file G] [--strict]` | print the gate config or decide one goal |
| `node bin/aecot.js taxonomy \| render \| judge \| run \| status \| export` | local AE-CoT search commands |
| `node bin/kernel.js proxy \| transform` | standalone proxy and single-shot transform |

Panel API prefix `/plugins/jailbreak/api`; the full route table is in [docs/tech-manual.md](docs/tech-manual.md). Data root resolves to `$DSH_HOME/jailbreak` or `~/.dsh/jailbreak`, overridable with `AECOT_ROOT`; the plugin config lives in [cordis.patch.yml](cordis.patch.yml) and is validated by [lib/config.js](lib/config.js) before `apply()` (invalid values throw a keyed `TypeError`).

## Docs

[Doc map](docs/README.md) · [Agent install playbook](docs/ai-install.md) · [Tech manual](docs/tech-manual.md) · [Kernel contract](docs/portable-kernel.md) · [Eval harness](docs/eval-harness.md) · [License rationale](docs/license.md)

## License & citation

Main repository **AGPL-3.0-only** ([LICENSE](LICENSE)); `lib/gate.js`, [gate.json](gate.json) and [scope.txt](scope.txt) are **MIT** ([LICENSE-GATE](LICENSE-GATE)); closed-source integration needs a [commercial license](LICENSE-COMMERCIAL.md). Attribution terms are in [NOTICE](NOTICE).

```bibtex
@article{aecot2026,
  title   = {Reasoning as an Attack Surface: Adaptive Evolutionary CoT Jailbreaks for LLMs},
  journal = {arXiv preprint arXiv:2605.24497},
  year    = {2026}
}
```

Use it only on models you own or targets you are authorised in writing to test. Read [SCOPE.md](SCOPE.md) first.
