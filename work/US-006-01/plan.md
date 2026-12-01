# Delivery plan — US-006-01

## Approval and baseline

- Story: `backlog/US-006-01.md`, AC-01–AC-81. CoinsAgent approved on 2026-12-01 Asia/Shanghai, then created the independent public `CoinsAgent/agent-auth` repository and selected MIT for Agent Auth and the redistributed CLI artifact. Review channel: this delivery conversation.
- WalletGate branch: `codex/us-006-01-agent-auth-distribution`. Compare to `e85493893d67c06393591de01294f92434526e25` on `origin/main`. Acceptance carry-forward commit `c4c619a` supplies the two named parent paths in the scope.
- Agent Auth: empty remote verified through GitHub; use sibling checkout `/home/btc/code/agent-auth` with an independent local branch. Final PR and CI follow finished-result approval. A local empty base at `ce876e3` provides the common ancestor for its first PR. The remote is still empty. The local base and delivery branch can be pushed in the review phase.
- WalletGate pre-edit checks on the carry-forward revision: `node scripts/check-lockfile.mjs`, `npm ci --no-audit --no-fund`, and `bash scripts/verify.sh` exited 0. The full baseline passed 43 harness tests, 41 structure tests, 374 application tests, 91 browser tests, lint, types and build. The acceptance-only scope check exited 0.
- GitHub REST returned 404 for the release environment, and npm registry returned 404 for the public package. Confirm the actual human-protected environment and npm namespace/bootstrap with the authorized owner before controlled hosted verification. Public publishing has a separate approval.
- Runtime inventory: Node 22.23.3, npm 10.9.9, util-linux flock 2.37.2, Codex CLI 0.172.0, OpenClaw 2026.5.18. Claude Code was absent at preflight. Actual runtime isolation and runtime-specific E2E are required verification.

## Architecture and writable paths

WalletGate keeps the authoritative protocol, state schema, lock, and local command entry. The independent package consumes a JavaScript build of that CLI with its source commit, hashes and bundled dependency evidence. A distribution entry selects the existing agent-mode path, uses explicit issuer discovery preflight, and activates packaged state-boundary checks before calling the existing commands. No backend or protocol relocation. The public metadata's Wallet Session Extension Grant opt-in and exact standard endpoint bindings identify the WalletGate agent API profile.

WalletGate's exact paths are in [scope.json](scope.json). The new CLI entry, discovery helper, protected-storage guard and build script belong to the existing CLI and tooling areas. The first-party CLI artifact has a scoped MIT license. The existing local skill supplies the workflow text for a generated standalone version with version checks. One new test file covers the bundled command's actual integration with an enabled and disabled WalletGate instance.

Agent Auth paths and ownership:

| Paths | Purpose |
|---|---|
| `.gitignore`, `AGENTS.md`, `LICENSE`, `README.md`, `SECURITY.md`, `CHANGELOG.md` | Repository governance, installation and release documentation |
| `package.json`, `package-lock.json`, `compatibility.json` | Version pinning, package contents and compatibility |
| `src/agent-auth.mjs`, `src/install-skill.mjs` | Public executable, diagnostics and explicit skill installation |
| `skills/agent-auth/SKILL.md`, `skills/agent-auth/references/workflow.md` | Canonical generated skill for this release |
| `vendor/walletgate/agent-cli.mjs`, `vendor/walletgate/third-party.txt`, `vendor/walletgate/LICENSE`, `vendor/walletgate/manifest.json`, `vendor/walletgate/audit-lock.json`, `vendor/walletgate/skill/SKILL.md`, `vendor/walletgate/skill/references/workflow.md` | WalletGate's built artifact, provenance and skill input |
| `scripts/import-walletgate.mjs`, `scripts/verify.mjs`, `scripts/release.mjs` | Verified import, local checks and exact release artifact preparation/verification |
| `tests/distribution.test.mjs` | Offline package, installation, upgrade and substitution checks |
| `.github/workflows/ci.yml`, `.github/workflows/release.yml` | Independent PR checks and gated release jobs |

Only these two code repositories form the delivery diff. Generated tarballs, candidate logs and temporary state stay ignored.

## Acceptance verification plan

| Criteria | Verification |
|---|---|
| AC-01–06 | Inspect separate repository history, source manifest and exact artifact provenance. Install tarball into a clean prefix and invoke it with no WalletGate checkout available. Verify WalletGate's existing CLI tests. |
| AC-07–13 | Validate canonical generated skill, reference paths/version, npm bin, package file inventory, build graph and sanitized outputs. |
| AC-14–23 | Run version-pinned npm installation and explicit skill setup against user/project roots for all runtimes. Test repeat installation, conflicts, missing prerequisites, isolated storage and no initialization. Verify runtime discovery separately. |
| AC-24–30 | Installed executable against enabled/disabled fixtures and incompatible HTTPS/TLS/HTTP metadata, challenge and redirect tests. Compare persisted issuer after re-execution. |
| AC-31–40 | Migrate no state. Compare installed and repository CLI identity; test storage guards, file permissions, malformed/incomplete state, isolated roots, repeated processes and suppressed credentials. Use actual runtime boundaries for isolation evidence. |
| AC-41–51 | Repeat the installed CLI lifecycle in each supported runtime. Also run inherited protocol and reconciliation regressions and two installed CLI deployment profiles. |
| AC-52–61 | Compare version metadata, mismatched CLI and skill, incompatible server/state, upgrade, rollback, uninstall/reinstall and logout with old state. |
| AC-62–75 | Build from pinned commits and tools. Verify digests, SBOM, dependency audit, allowlist, immutable artifact consumption and rejection tests. Verify required reviewers and rejected/approved paths in authorized test infrastructure. |
| AC-76–81 | Full WalletGate verify with scope, independent repository verify, complete diff review, actual runtime evidence and human gates. |

## Delivery boundary

Public repository creation was performed by the human. Changes are local while the finished result is under development. Confirm any required environment, registry/admin or hosted test permissions through the existing human approval workflow. No public publication is authorized by story approval.

Path refinement: `cli/agent-command.ts` owns the shared flag parser and existing autonomous command dispatch. Both entries use it. This excludes the browser/QR device entry and its dependencies from the package.

Path refinement: `cli/applications.ts` reuses the existing public application projection schema with the agent transport so credentials in unexpected response fields are discarded before output.

Path refinement: the MIT notice for the CLI artifact belongs at `docs/AGENT_CLI_LICENSE.md`. The executable ownership checker rejects a non-source file under `cli/`. The complete branch diff removes the intermediate placement.

Path refinement: `tests/app/agent-cli.test.ts` can run its existing recovery and concurrency cases against the installed package using the same executable override as the distribution integration suite.

Path refinement: add `skills/agent-auth/LICENSE` in the independent repository so the standalone skill archive and compatible installers carry the MIT notice with the skill.
