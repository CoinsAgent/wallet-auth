# Proposed delivery plan — US-006-01

## Approval and baseline

- `CoinsAgent` gave READY approval on 2026-12-01 (Asia/Shanghai) for AC-01 through AC-81 of the [revised GitHub-only story](../../backlog/US-006-01.md). [Shared distribution plan](https://chatgpt.com/share/6b0e8798-8ac4-83ec-be73-a7164d690e6a)
- Confirm the current WalletGate base when delivery resumes. The prior delivery branch `codex/us-006-01-agent-auth-distribution` includes the US-006 acceptance carry-forward `c4c619a`. Retain the verified parent record and declare its paths if included in the new delivery diff.
- Use the existing public `CoinsAgent/agent-auth` repository and the sibling checkout at `/home/btc/code/agent-auth`. The last status check found untracked project files and local candidate assets, with the reviewed commit and release workflow unavailable in that checkout. Reconcile the source and workflow history against the candidate manifest and the recorded evidence before relying on it.
- History, tested revisions, runtime inventory and actual results for the earlier distribution model are in [evidence.md](evidence.md). Classify which checks can be reused after source reconciliation and rerun the GitHub tarball, skill, lifecycle and release gates against the revised candidate.
- The existing GitHub `release` environment was verified with `CoinsAgent` as the required reviewer and administrator bypass disabled. Recheck protection on the actual target before the authorized hosted rehearsal. The human previously selected MIT for Agent Auth and for the redistributed CLI artifact.

## Architecture and writable paths

WalletGate keeps the authoritative protocol, state schema, lock, and local command entry. The independent package consumes a JavaScript build of that CLI with its source commit, hashes and bundled dependency evidence. A distribution entry selects the existing agent-mode path, uses explicit issuer discovery preflight, and activates packaged state-boundary checks before calling the existing commands. No backend or protocol relocation. The public metadata's Wallet Session Extension Grant opt-in and exact standard endpoint bindings identify the WalletGate agent API profile.

The previous [scope manifest](scope.json) records the last delivery diff. Reinspect the complete diff from the current base and declare the exact paths on both repositories before editing for the revised story. WalletGate's CLI entry, discovery, protected-storage checks and build remain in the existing CLI and tooling areas. Its MIT notice travels with the upstream artifact. The repository-local skill supplies the workflow input for the canonical standalone skill.

Agent Auth paths and ownership:

| Paths | Purpose |
|---|---|
| `.gitignore`, `AGENTS.md`, `LICENSE`, `README.md`, `SECURITY.md`, `CHANGELOG.md` | Repository governance, installation and release documentation |
| `package.json`, `package-lock.json`, `compatibility.json` | Private npm-format package, dependency pins, allowlist and release compatibility |
| `src/agent-auth.mjs`, `src/install-skill.mjs` | Public executable, diagnostics and setup that invokes the pinned Skills installer |
| `skills/agent-auth/SKILL.md`, `skills/agent-auth/LICENSE`, `skills/agent-auth/references/workflow.md` | Canonical skill, license notice and command reference |
| `vendor/walletgate/agent-cli.mjs`, `vendor/walletgate/third-party.txt`, `vendor/walletgate/LICENSE`, `vendor/walletgate/manifest.json`, `vendor/walletgate/audit-lock.json`, `vendor/walletgate/skill/SKILL.md`, `vendor/walletgate/skill/references/workflow.md` | WalletGate's built artifact, provenance and skill input |
| `scripts/import-walletgate.mjs`, `scripts/verify.mjs`, `scripts/release.mjs` | Verified import, packaging, release manifest, checksums and exact-candidate checks |
| `tests/distribution.test.mjs` | Tarball and pinned skill install, upgrade and rollback, malformed release and substitution tests |
| `.github/workflows/ci.yml`, `.github/workflows/release.yml` | Independent PR checks, release preparation and protected GitHub publication |

Only these two code repositories form the delivery diff. Generated tarballs, candidate logs and temporary state stay ignored.

## Delivery sequence

1. Reconcile the independent repo's source, earlier fixture tests and Git history. Verify the upstream WalletGate commit and artifact hash. Set the npm package to private, keep its local identifier and align the CLI, skill, tag and compatibility versions.
2. Produce the self-contained tarball and canonical skill archive with a file allowlist and license notices. Keep CLI installation on the reviewed GitHub asset and route skill setup to a pinned, tested Skills CLI. Verify a persistent install when npm exec launches onboarding from its temporary environment.
3. Have the preparation job build once and produce a candidate manifest, SHA-256 checksums, SBOM, provenance, compatibility data, notes and checks. Bind the preparation run, exact Agent Auth tag/commit and pinned upstream commit to the assets.
4. Give only the protected GitHub publication job release-write permission. Fetch the reviewed candidate by its preparation-run identity and revalidate the complete set before exposing a GitHub release. Preserve reviewed bytes across retry or incomplete upload. Use GitHub Actions OIDC only where needed for GitHub provenance.
5. Verify the exact distribution path in clean copies of Codex CLI, Claude Code and OpenClaw. After the required review and explicit hosted authorization, exercise the GitHub waiting, rejection, cancellation and approved paths in a rehearsal with public publication disabled. Record which outcomes were observed.

## Acceptance verification plan

| Criteria | Verification |
|---|---|
| AC-01–06 | Inspect separate repository history, source manifest and exact artifact provenance. Install tarball into a clean prefix and invoke it with no WalletGate checkout available. Verify WalletGate's existing CLI tests. |
| AC-07–13 | Validate canonical skill, reference paths, license and version. Inspect the prebuilt tarball for expected executable, bundled dependencies, prohibited files and credentials. |
| AC-14–23 | In fresh runtime environments, install the GitHub tarball using an empty npm cache and anonymous config. Test matching skill installation from a pinned GitHub ref and integrated npm exec onboarding for each target and scope. Record CLI network requests. Test repeat setup, conflicts, missing prerequisites, state isolation and absence of initialization. |
| AC-24–30 | Installed executable against enabled/disabled fixtures and incompatible HTTPS/TLS/HTTP metadata, challenge and redirect tests. Compare persisted issuer after re-execution. |
| AC-31–40 | Migrate no state. Compare installed and repository CLI identity; test storage guards, file permissions, malformed/incomplete state, isolated roots, repeated processes and suppressed credentials. Use actual runtime boundaries for isolation evidence. |
| AC-41–51 | Repeat the installed CLI lifecycle in each supported runtime. Also run inherited protocol and reconciliation regressions and two installed CLI deployment profiles. |
| AC-52–61 | Compare version metadata, mismatched CLI and skill, incompatible server/state, verified GitHub upgrade and rollback, uninstall/reinstall and logout with the old state. |
| AC-62–75 | Build from pinned commits and tools. Verify digests, SBOM, audit, asset allowlist, provenance, protected reviewer, exact asset and tag/run binding. Exercise missing assets, substituted bytes and waiting, rejected, cancelled and approved outcomes in the controlled no-publication rehearsal. |
| AC-76–81 | Full WalletGate verify with scope, independent repository verify, complete diff review, actual runtime evidence and human gates. |

## Delivery boundary

The human created the public repository. Reconcile local changes before implementing the approved story. Hosted review, controlled rehearsal and public publication follow the approvals in PROCESS. The GitHub-only delivery has no npm account, npm registry publication, trusted publisher or publishing-credential dependency. Anonymous downloads of pinned third-party tools remain within the documented dependency boundary.

Path refinement: `cli/agent-command.ts` owns the shared flag parser and existing autonomous command dispatch. Both entries use it. This excludes the browser/QR device entry and its dependencies from the package.

Path refinement: `cli/applications.ts` reuses the existing public application projection schema with the agent transport so credentials in unexpected response fields are discarded before output.

Path refinement: the MIT notice for the CLI artifact belongs at `docs/AGENT_CLI_LICENSE.md`. The executable ownership checker rejects a non-source file under `cli/`. The complete branch diff removes the intermediate placement.

Path refinement: `tests/app/agent-cli.test.ts` can run its existing recovery and concurrency cases against the installed package using the same executable override as the distribution integration suite.

Path refinement: add `skills/agent-auth/LICENSE` in the independent repository so the standalone skill archive and compatible installers carry the MIT notice with the skill.
