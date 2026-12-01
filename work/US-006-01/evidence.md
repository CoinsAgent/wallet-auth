# Verification evidence — US-006-01

Status: PARTIAL

## Context and provenance

- WalletGate product revision: `eb955b13d16316e29df510128f5a48648518edb5`. Scope base: `e85493893d67c06393591de01294f92434526e25` on `origin/main`. Parent acceptance is carried forward in `c4c619a`.
- Independent Agent Auth review revision: `03b741bb093704cb1f975373f6d2ce31a9fe5e2c` on `codex/us-006-01-agent-auth-distribution`, based on the local empty `main` commit `ce876e3`.
- Candidate files: `/home/btc/code/agent-auth/artifacts/mit-candidate/`. The release-manifest SHA-256 is `0cb5d915869398d39b3f1959c74a3191b370b0bb8bd43d61a60a729e0bd8e425`. CLI tarball SHA-256 is `ea10f19c5d47b2d02f2d410ba295154e7b0e1e26a8454f408959efb59e697b52`. Both repositories and candidate files are local.
- Environment: Linux, Node 22.23.3, npm 10.9.9, util-linux flock 2.37.2, Codex CLI 0.172.0, Claude Code 2.1.333 and OpenClaw 2026.5.18. Model endpoints for the Claude Code and OpenClaw execution probes were local synthetic fixtures.
- Hosted story CI, release jobs and publication have not been requested.

## Verification

| Command or session | Observed result |
|---|---|
| WalletGate pre-edit `node scripts/check-lockfile.mjs`, `npm ci --no-audit --no-fund`, `bash scripts/verify.sh` | Exit 0. The full baseline passed 43 harness, 41 structure, 374 application and 91 browser tests, plus dependencies, lint, types and build. |
| `npm test -- tests/app/agent-distribution.test.ts tests/app/agent-cli.test.ts` | Exit 0, 12 tests during focused implementation. |
| `AGENT_AUTH_TEST_EXECUTABLE=/tmp/us00601-validation.71H59l/runtime/node_modules/.bin/agent-auth npm test -- tests/app/agent-distribution.test.ts` | Exit 0, 3 tests with the npm-installed executable. Covered existing state reuse, enabled/disabled discovery, substituted issuer/token/redirect, headless authentication, IAT, registration, read, default deletion denial, logout, sanitized projection and storage path rejection. The runtime tarball was from the same upstream source and preceded the metadata-only runtime version annotation. |
| Agent Auth `npm run verify`, `npm run audit:bundle`, and `npm run release:prepare -- artifacts/mit-candidate` | Exit 0 on `03b741b`. Three package suites tested clean npm installation, all runtime targets and installation scopes, idempotency, unrelated skill protection, version checks, upgrade/rollback/reinstallation, and release digest/substitution/reference rejection. Audit reported 0 known vulnerabilities in bundled dependencies. Local release preparation produced package, skill archive, SBOM, compatibility, notes and digests. |
| `diff -rq artifacts/mit-candidate /tmp/us00601-validation.71H59l/repeat-mit-candidate` | Exit 0 for two independent local builds at `03b741b`. Listing the skill archive confirmed the MIT notice, SKILL.md and the workflow reference. |
| Agent Skills reference validator at `83021e2be457a9b6679148719c1f6074f0ad975e` | `skills-ref validate /home/btc/code/agent-auth/skills/agent-auth` exited 0 with “Valid skill”. |
| actionlint 1.7.11 on both independent workflows | Exit 0. The downloaded tool archive matched its GitHub release SHA-256. Five fixtures for the publish-job GitHub review-history check accepted recorded human approval for release and rejected empty history, rejection, bot approval and approval for an unrelated environment. |
| Codex App Server `skills/list` and workspace-write `command/exec` | The installed skill was discovered. Agent Auth doctor passed after fixing the empty protective `.git` mount case. Executing the installed CLI through the sandbox passed the integration lifecycle test (1 selected; 2 not selected). A separate outer filesystem/network sandbox check passed doctor and verified that a peer runtime's test-state marker was invisible. |
| Claude Code and OpenClaw local native CLI probes | Each process exited 0 and returned the successful tool result through the fixture model. Inside a restricted filesystem mount namespace, each installed executable initialized a wallet, authenticated, obtained a scoped token, created, fetched and updated a fixture app, logged out and read the original identity. Neither runtime could see the peer test-state marker. OpenClaw's native skill inventory also reported the workspace skill eligible. |
| `STRUCTURE_SCOPE_BASE=origin/main STRUCTURE_SCOPE_HEAD=eb955b1 STRUCTURE_SCOPE_FILE=work/US-006-01/scope.json bash scripts/verify.sh` | Exit 0 on the pinned product revision. Passed 43 harness, 41 structure, 377 application and 91 browser tests, scope, lint, types and build. Log: `/tmp/walletgate-us-006-01-eb955b1.log`. |
| Installed candidate extended regression suite | `AGENT_AUTH_TEST_EXECUTABLE=/tmp/us00601-validation.71H59l/runtime/node_modules/.bin/agent-auth npm test -- tests/app/agent-distribution.test.ts tests/app/agent-cli.test.ts` exited 0 (14 tests) with final Agent Auth package `03b741b` (repeat completed in 39.43 seconds). The extended suite exercised local untrusted TLS rejection, all three confidential-client authentication methods, cross-wallet and sibling-client rejection, expiry recovery, reconciliation, exact-target deletion, incomplete logout and concurrent operations. `npm run typecheck` passed before the installed run. |
| `STRUCTURE_SCOPE_BASE=origin/main STRUCTURE_SCOPE_HEAD=28d1c66 STRUCTURE_SCOPE_FILE=work/US-006-01/scope.json bash scripts/verify.sh` | Exit 0 after extending the installed regression suite. Passed 43 harness, 41 structure, 379 application and 91 browser tests, dependency and scope checks, lint, types and build. Log: `/tmp/walletgate-us-006-01-28d1c66.log`. |
| WalletGate full scoped run on intermediate `f6098a8` | Exit 0, 377 application and 91 browser tests plus harness, structure, dependency, scope, lint, types and build. An earlier attempt at `693add0` exited at the structure gate because it rejects a non-source notice in `cli/`. The notice moved to `docs/AGENT_CLI_LICENSE.md` before the succeeding run. |

The final Codex runtime also passed all nine installed recovery/concurrency regressions plus selected TLS and three-method machine tests (2 passed, 3 deselected). The isolated Claude Code and OpenClaw tool probes separately created all three confidential-client types and listed their owned apps.

Runtime probe sources used in this session include `/tmp/us00601-validation.71H59l/codex-agent-auth`, `codex-smoke.py`, `codex-isolation.py`, `runtime-probe.py`, `runtime-flow.sh` and `runtime-machine-flow.sh` in the same temporary directory. The probes did not use real model credentials or shared WalletGate deployments. The final MIT candidate repeated isolated Codex discovery/doctor and Claude Code/OpenClaw runtime tool execution successfully. Disposable test state directories were removed after the probes. Probe scripts and reviewed release artifacts were retained.

## Acceptance and review

| Criteria | Evidence boundary |
|---|---|
| AC-01–13 | Independent local repository, packaged executable and generated canonical skill verified. The CLI bundle uses the declared WalletGate commit and MIT/third-party notices. The remote repository exists and is empty pending review. |
| AC-14–23 | Clean local tarball and skill installation verified for the three target locations. The exact public registry install and one-command registry onboarding await the reviewed package's availability. |
| AC-24–40 | Enabled and disabled WalletGate fixtures, discovery substitution/redirect checks, state reuse, package/project path guards and runtime filesystem isolation probes passed. The final installed-package suite also rejected a self-signed HTTPS issuer before sending an HTTP request. Exhaustive negative coverage on every runtime remains pending. |
| AC-41–51 | Installed lifecycle and native runtime probes passed the recorded operations. The full cross-runtime matrix including every policy-denial, suspension and deletion-enabled case remains pending. The final installed suite covered the three confidential-client methods, self-only authorization, cross-wallet denial, expiry, reconciliation and deletion. The authoritative server suite also covers suspension and restoration. |
| AC-52–61 | Local fixture upgrade/rollback, version mismatch, retained identity across uninstallation and reinstallation passed. Upgrade/rollback with real candidates and complete application-ownership and recovery-state checks across all three runtimes remain pending. |
| AC-62–75 | Pinning, inventories, credential scan, audit, local digest verification, immutable prior-run publication design and syntax checks are complete. The protected environment, hosted attestations and controlled approval/rejection/publication evidence remain pending. |
| AC-76–81 | Local structural scope and app regressions passed. Review of the tracked changes found and corrected the license-placement and sandbox Git-marker problems. Full story QA, review authorization, PR/CI and human merge are pending. |

## Remaining gates

- GitHub returns HTTP 404 for `CoinsAgent/agent-auth`'s `release` environment. The human authorized configuring required reviewer `CoinsAgent` and disabling administrator bypass on `CoinsAgent/agent-auth`. The GitHub connector confirms repository admin permissions for the account but offers no environment settings action. The Chrome, in-app and shared desktop browser entry points reported no available browser, and no authenticated GitHub CLI session was present. The public GitHub REST check still returned 404 after those attempts. Environment configuration and live reviewer verification remain blocked on administrative access.
- npm public registry returns HTTP 404 for `@coinsagent/agent-auth`. Namespace ownership and registry bootstrap must be confirmed by the authorized maintainer. Public publication has a separate authorization gate.
- A controlled hosted release rehearsal still needs authorization and an environment/registry target. Local workflow syntax and release artifact tests do not establish that GitHub enforced a real reviewer or that npm accepted the OIDC trust configuration.
