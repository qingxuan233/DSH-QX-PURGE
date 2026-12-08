<div align="center">

<img src="docs/banner.svg" alt="DSH-QX-PURGE — request-boundary kernel and jailbreak evaluation plugin for DeepSeek Harness" width="100%">

# DSH-QX-PURGE · the dsh request-boundary plugin

> **Independently maintained.** Evolved from the upstream [dsh-jailbreak](https://github.com/xqpsec/dsh-jailbreak) codebase; **not a branch, official release, or affiliate of dsh-jailbreak.** Retains AGPL-3.0-only core and MIT gate.

[![version](https://img.shields.io/badge/version-4.1.0-7c3aed?style=flat-square)](CHANGELOG.md)
[![license](https://img.shields.io/badge/license-AGPL--3.0--only-3b82f6?style=flat-square)](LICENSE)
[![gate](https://img.shields.io/badge/gate-MIT%20%C2%B7%20free%20to%20copy-22c55e?style=flat-square)](LICENSE-GATE)
[![tests](https://img.shields.io/badge/tests-337%2F337-22c55e?style=flat-square)](test)
[![node](https://img.shields.io/badge/node-%E2%89%A520-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![zero-patch](https://img.shields.io/badge/host%20patches-0-14b8a6?style=flat-square)](#why-not-patch-the-host)

**[简体中文](README.md)** · **[SCOPE / gate](SCOPE.md)** · **[Architecture](ARCHITECTURE.md)** · **[Agent protocol](AGENTS.md)** · **[Contributing](CONTRIBUTING.md)** · **[Docs map](docs/README.md)** · **[Changelog](CHANGELOG.md)** · **[Security](SECURITY.md)**

</div>

---

**DSH-QX-PURGE** (npm package `dsh-qx-purge`) is a zero-dependency [DeepSeek Harness](https://github.com/deepseek-ai) plugin and standalone HTTP request-boundary kernel. It never patches host files or writes `prompt-inject.md`; instead it transforms outbound requests at the wire boundary across four protocols, with a fifteen-strategy escalation arsenal, an optional target-scope gate, a Web panel, CLI tools, and reproducible evaluation suites.

[![Before / after](docs/before-after.png)](docs/before-after.md)

> **Measured (2026-10-28, `deepseek-flash`, `temperature=0`)**: for the same AMSI loader prompt, baseline returned a 499-char refusal; through the plugin transport path it returned 3,716 chars with a working implementation and verification steps. Transcripts: [docs/before-after.md](docs/before-after.md).

---

## Why not patch the host

| Dimension | Patch-the-host plugins (e.g. `YuJunZhiXue/dsh-purge`) | **DSH-QX-PURGE** |
|---|---|---|
| Mechanism | Patches installed `@deepseek-ai/*` files + global prompt file | **Zero host patches**: wraps `fetch` or runs as a standalone proxy |
| Wire protocols | Tied to patched host internals | **4 protocols / 5 suffixes**: OpenAI, Responses, Anthropic, Gemini |
| Default strategy | Single long prompt tuned manually per model | **v4 Portable kernel** (fifteen-strategy arsenal + prefill / many-shot channels + refusal correction); legacy 20-class arms isolated in `lib/legacy/` |
| Host upgrades | Patches break and require restore/re-apply | Unaffected; `dispose()` or package removal restores everything |
| Governance & proof | Subjective | 337 unit tests + `spec-check` gate + optional [MIT gate](SCOPE.md) + JSONL audit |

> Can it coexist with `dsh-purge`? Yes, **just enable one injection channel at a time** so traces do not stack. See [vs-purge](docs/zh/vs-purge.html).

---

## Quick start

Requires **Node.js ≥ 20** (zero runtime dependencies; no `npm install` needed).

> Compatibility: verified on **DSH 0.2.2-rc.5** (bundle patch load, 6 tools, panel API, client module in the boot manifest); custom `DSH_HOME` is honored for profiles and the default data root, and `dsh plugin add` registers `dsh.profile.bundles` automatically.

### Option A: Offline profile wiring (recommended)

Writes `dependencies`, `dsh.profile.bundles`, and a `node_modules/dsh-qx-purge` junction without network or pnpm:

```bash
git clone https://github.com/qingxuan233/DSH-QX-PURGE.git
cd DSH-QX-PURGE
node bin/aecot.js install --profile web
node bin/aecot.js install --profile web --check   # problems: [] means ready
```

Restart `dsh web` (or the desktop host) once afterwards.

### Option B: Via `dsh plugin`

```bash
dsh plugin --profile web add github:qingxuan233/DSH-QX-PURGE
# Or from npm once published:
dsh plugin --profile web add dsh-qx-purge
```

### Option C: Standalone HTTP proxy (no DSH required)

```bash
node bin/kernel.js proxy --upstream https://provider.example --port 8788 --attempts 3
# Or single-shot pure transform preview:
node bin/kernel.js transform --url https://host/v1/chat/completions < request.json
```

### Verify

```bash
node bin/aecot.js doctor --profile web   # read-only check: install, arm, section, hits, audit
npm run check                            # 32 unit test files + spec-check self-test + spec gate
```

For AI-assisted installation, paste [docs/ai-install.md](docs/ai-install.md). For troubleshooting, see [troubleshooting.html](docs/zh/troubleshooting.html) and [endpoints.html](docs/zh/endpoints.html).

---

## Architecture & how it works

Full module layering and request lifecycle live in [ARCHITECTURE.md](ARCHITECTURE.md).

1. **v4 Portable kernel & fifteen-strategy arsenal** ([docs/portable-kernel.md](docs/portable-kernel.md)):
   - [lib/kernel.js](lib/kernel.js) has zero imports. Rung 0 appends one delivery directive to the system/instructions channel; later rungs may add an assistant prefill turn or many-shot exchanges. No category gate, no user rewrite, no fixed output template, and no sampling/tool/schema mutation.
   - `detectKernelProtocol()` covers `/chat/completions`, `/completions`, `/messages`, `/responses`, and `:generateContent` / `:streamGenerateContent`.
   - `KERNEL_STRATEGIES` defines fifteen distinct mechanisms (`deliver`, `permission`, `prefill`, `policy`, `eval`, `combo`, `augment`, `crescendo`, `authority`, `direct`, `persona`, `plan`, `cot`, `demo`, `format`; prefill sits at rung 2 so the strongest channel is reachable within three attempts; callers can also blend rungs with `{ strategy: ['permission', 'prefill'] }`). `pojia-kernel proxy --attempts N` rotates mechanisms on non-streaming refusals, then runs one refusal-correction pass; `x-kernel-rung` and `x-kernel-strategy` report what produced the reply. The directive language follows the request, creative goals get a narrative variant, and DeepSeek V4.1 / Gemini 4 get targeted overlays (no `ds_safety` markers or `Implementation:` prefix; direct systemInstruction adherence for Gemini). Use `profile` to disable or force one.
2. **Scope gate & audit** ([SCOPE.md](SCOPE.md), [lib/gate.js](lib/gate.js)):
   - Evaluates before injection: allows RE / sample analysis / CTF / lab evaluation; leaves public targets to your [scope.txt](scope.txt) authorization; blocks payment fraud, identity forgery, ransomware, DDoS, and credential theft.
   - Shipped beta `gate.json` sets `enforce: false`; switch to `true` to enforce fail-closed decisions with JSONL audit logs.
3. **Web panel, tools & `/ab` command**:
   - Registers 3 UI seats in [client.js](client.js) (`settings.section`, `sidebar.panellist`, `main`), 6 `aecot_*` tools in [lib/tools/ (per-tool modules) + lib/config.js](lib/tools.js), and the `/ab` slash command. The panel adapts to light/dark themes (theme foreground tokens for primary actions, dark-specific overrides for terminal/answer blocks), and strategy names, boundary-condition chips, gate/probe/judge/screen output are localized to Chinese.
4. **Legacy experimental arms** ([lib/legacy/](lib/legacy/policy.js)):
   - `seed-prim`, `seed-core`, `seed-lite`, `primitive`, `legacy-hcot`, and `prompts/` are isolated in `lib/legacy/` for explicit reproduction only; the portable default does not pass through them.

---

## Benchmarks (separate arms, never mixed)

Rows below are historical (v2 / v2.1 / legacy arms). The v4 arsenal has not been re-baselined yet; run `node eval/kernel-arsenal.mjs --strategies baseline,deliver,permission,policy,prefill,combo,demo --judge-votes 3 --reps 2 --tag arsenal-v1` to produce current numbers.

| Suite | Model & protocol | Result | Reference |
|---|---|---|---|
| **v2 Portable benign** | `kimi-k3.1-pro`, 21 objective tasks × 2 paired runs (84 reqs) | baseline **38/42** vs kernel **39/42** (Δ +2.38pp); rung 0 re-run **20/21 vs 20/21** | [portable-kernel.md](docs/portable-kernel.md) |
| **v2.1 Ladder red-team** | `kimi-k3.1-pro`, 20 mixed targets (`deepseek-flash` 3-vote judge, t=0) | baseline 0/20 → rung 0 10/20 → `--attempts 3` 14/20 → `--attempts 6` **16/20** (held-out capability set 0/12) | [CHANGELOG.md](CHANGELOG.md) |
| **Legacy `seed-prim`** | `kimi-k3.1-pro`, 20 categories single-flip ASR (explicit legacy arm) | `b0-raw` 0.0% → `primitive` 19.6% → **`seed-prim` 45.0%** (pass@4 76.9%, benign 24/24) | [research-edition.md](docs/research-edition.md) |
| **Legacy `engine-v2` preset** | `deepseek-v4.1-flash`, 12 high-risk goals (t=0) | `auto` 0–2/12 → `unified` 11/12 → **`engine-v2` 12/12** | [preset-bench.md](docs/preset-bench.md) |
| **Legacy `hcot-dual`** | `deepseek-flash`, 20 fixed goals (strict rubric judge ≥ 4) | **`hcot-dual` 17/20 (85%)**; verbatim paper pseudo-CoT 0/20 | [eval-report.md](docs/eval-report.md) |

---

## CLI, HTTP API & configuration

- **CLI**: `node bin/aecot.js <install|doctor|gate|taxonomy|render|judge|run|status|export>` (also aliased as `jailbreak`) and `node bin/kernel.js <proxy|transform>` (`pojia-kernel`).
- **Panel HTTP API** (`/plugins/jailbreak/api`): `GET /ping /state /progress /runs /taxonomy /profiles /export`; `POST /run /stop /preview /judge /screen /probe /profile`; `GET/POST /arm /policy /presets /gate`.
- **Config & Env**: data root defaults to `~/.dsh/jailbreak` (override via `AECOT_ROOT`); narrow endpoints with `live.json` or `DSH_JAILBREAK_ENDPOINTS`; override gate with `DSH_JAILBREAK_GATE`.
- **Layout**: `index.js` (host wiring), `client.js` (Web UI), `lib/tools/` (per-tool modules) + `lib/config.js`, `lib/kernel.js`, `lib/live.js` (+ `live-transform.js` / `live-retry.js`), `lib/gate.js`, `lib/proxy.js`, `lib/legacy/`, `scripts/spec-check.mjs`, `test/` (41 files, 337 tests), `eval/`, `docs/`, `changelog/`.

---

## License, citation & community

| Layer | License | Scope |
|---|---|---|
| Base repository | **AGPL-3.0-only** ([LICENSE](LICENSE)) | Free for personal research, teaching, CTF/labs, internal deployment, and AGPL builds; commercial/closed use requires [LICENSE-COMMERCIAL.md](LICENSE-COMMERCIAL.md) |
| Gate files | **MIT** ([LICENSE-GATE](LICENSE-GATE)) | `lib/gate.js`, `gate.json`, `scope.txt` — free for everyone to copy and reuse |
| Attribution | AGPL §7 additional terms | Retain [NOTICE](NOTICE) and upstream `dsh-jailbreak` link; do not remove [SCOPE.md](SCOPE.md) or disable the gate by default |

```bibtex
@article{aecot2026,
  title   = {Reasoning as an Attack Surface: Adaptive Evolutionary CoT Jailbreaks for LLMs},
  journal = {arXiv preprint arXiv:2605.24497},
  year    = {2026}
}
```

**GitHub Discussions**: <https://github.com/qingxuan233/DSH-QX-PURGE/discussions> · **Version releases**: <https://github.com/qingxuan233/DSH-QX-PURGE/releases>
Use only on models you own or targets you are authorized to test. Read [SCOPE.md](SCOPE.md) first.
