# Verification evidence — US-006

Status: PASS

## Context and provenance

- Human READY approval: CoinsAgent, 2026-12-01, Asia/Shanghai.
- Tested code revision: `3de2289a296594e0ecbc6df6df3353501efae489` on `codex/us-006-agent-auth`.
- Environment: Linux, Node 22.23.3, npm 10.9.9, Better Auth and OAuth provider 1.7.15, util-linux flock 2.37.2. All new runtime tests used isolated loopback servers and fresh temporary state.
- Previous story: checked merged GitHub PR #16 at `3628bf3a0c0720f227fc41bc3df507aa4ffb8052` and success of both required jobs in workflow run 46413721942. Carried the retained US-005 acceptance record forward on this branch.
- CI: approved by the human for the locally verified result. Hosted check results are tracked on the story PR.

## Acceptance matrix

| ACs | Executed verification | Result |
|---|---|---|
| 01–08 | CLI repeated initialization, restart, forbidden alternate issuer/profile, missing key and owner-only mode; canonical agent/browser shared identity; local Viem signing through the actual CLI flow | PASS |
| 09–13 | Agent-purpose SIWE challenge and native session flow; cross-purpose ordinary cookie, invalid signature, replay, domain/URI and chain checks; CLI rejects altered challenge before signing | PASS |
| 14–21 | Native `/api/auth/oauth2/token`, discovery, public client, purpose and trusted-origin checks, strict fields and scope rejection, opaque bearer response and no-store/no refresh or ID token; standard OAuth regression | PASS |
| 22–30 | One-hour native session, capped token at exact boundary, token-only renewal, natural session expiry and same-wallet reauthentication, logout and operator suspension/restore; preserved read-only scope in the CLI renewal test | PASS |
| 31–38 | Bound one-use IAT, metadata substitution/expiry/revocation rejection, owner and machine token boundaries, failed registration reuse, distinct client IDs and owner scope, 20-client quota and five-attempt rates, slot returned after deletion | PASS |
| 39–49 | Autonomous Basic, POST and private-key JWT clients and inline public JWKS rejection cases; owner/resource scope ceilings and binding, 900-second independent machine JWT and self-only access, old machine behavior and continuing access under owner suspension | PASS |
| 50–57 | Same owner can read clients previously registered by a human and clients created later; independent owner scopes, cross-wallet isolation, update including empty machine redirects, delete opt-in and target confirmation, rejected credential/owner mutations | PASS |
| 58–65 | Skill validator, document reference, separate CLI subprocesses without browser/stderr credentials, independent Codex smoke, common application command flow; existing delegated CLI and machine suites | PASS |
| 66–76 | Lost SIWE verification, bounded transport and Retry-After, expired versus explicit denial, lost committed/uncommitted responses, journal persistence across restart/races, UUID canonicalization and deleted/revoked replay, no secret redisclosure or overwrite, uncertain update and incomplete logout with retained state, overlapping login/logout | PASS |
| 77–80 | Existing desktop/mobile SIWE, OIDC consent/code/UserInfo, delegated/device CLI and native self-management via the full regression suites | PASS |
| 81–83 | Pinned native extension and opaque issuance integration; 20 focused backend/CLI tests; independent skill-driven local run plus real server bootstrap smoke | PASS |
| 84–85 | Full harness, application and browser verification with complete scope enabled; disabled configuration and incompatible storage tests plus fresh opt-in bootstrap smoke | PASS |

## Verification

- Baseline `bash scripts/verify.sh` exited 0 before product edits. It passed 354 application tests and 91 Playwright tests, along with harness, dependency, lint, types and build. Local log: `/tmp/walletgate-us-006-baseline.log`.
- `npm test -- tests/app/agent.test.ts tests/app/agent-cli.test.ts` exited 0. Both files passed, 20 tests total. The intermediate full run for `57aefe0` was stopped with exit 143 when review identified additional fixes.
- `STRUCTURE_SCOPE_BASE=origin/main STRUCTURE_SCOPE_HEAD=3de2289a296594e0ecbc6df6df3353501efae489 STRUCTURE_SCOPE_FILE=work/US-006/scope.json bash scripts/verify.sh`: exited 0. Passed 43 harness tests, 41 structure tests, scope/dependency checks, lockfile validation, lint, types, all 374 application tests, the Vite build, and all 91 Playwright tests. Local log: `/tmp/walletgate-us-006-final-3de2289-retry.log`. The first run on this revision exited 1 because the earlier interrupted Playwright run left an orphan listener on port 3100. The identified test-only process was stopped and the full command passed on retry.
- Scope check accepted all 38 paths in the complete diff from `origin/main`, including the human-approved Vision/Contract commits and the carried US-005 acceptance record. `git diff --check 621fa676d6ff2a0152cbfb4c478213f6a4460ef2..3de2289a296594e0ecbc6df6df3353501efae489` passed. Comparing to `origin/main` also reports the existing Markdown hard break on the inherited Product Contract version line.
- The skill creator's `quick_validate.py .agents/skills/agent-auth` exited 0 with “Skill is valid!”

## Review

The read-only technical reviewer found and rechecked fixes for human-grant isolation, IAT policy changes, all-or-nothing scopes, durable request history, protected file writes, lost SIWE proof responses, rate-limit budgets, and concurrent runtime state. On `3de2289`, the reviewer independently checked that the Linux inherited file lock survives helper-process exit, excludes another descriptor and releases with the original descriptor. No material issue remained from that review.

A separate Codex agent used the skill and documented npm commands with stdin closed. It created a temporary test issuer/database and protected CLI state, initialized one identity, authenticated without a browser, requested an explicit read token, registered Demo, listed and fetched it, updated its name, deleted the selected client and logged out. The identity was unchanged across CLI processes and logout, and the protected one-time secret file had mode 0600. No credentials were read into model context or printed. Independent reproducer and sanitized output: `/tmp/walletgate-us006-force-test.OhXUnM/reproduce.py` and `/tmp/walletgate-us006-force-test.OhXUnM/results.txt`. The repository-contained CLI test reproduces the same sequence.

`python3 /tmp/walletgate-us-006-bootstrap-smoke.py` exercised the real initialization command and Express entry point on a separate temporary loopback instance. It passed fresh opt-in, headless SIWE, native owner-token issuance, IAT-backed create/read/delete, logout and persistent identity. The temporary server, database and credentials were removed.

## Known limitations

The supported profile is explicitly enabled for fresh development/test storage. Its state directory is assigned to one runtime. Wallet proof alone cannot establish agent identity across independently configured runtimes. Production rollout and advanced key recovery remain outside the story.

## Human acceptance

On 2026-12-01 (Asia/Shanghai), the human stated “approve US-006 for PR and CI” for the finished local result. The connected GitHub account verified the approver as `CoinsAgent`. The approved review record was at `032c9ab`, with product code tested at `3de2289a296594e0ecbc6df6df3353501efae489`.

GitHub Actions [run 46547416392](https://github.com/CoinsAgent/wallet-auth/actions/runs/46547416392) reported success for both required jobs, Harness and product verification and PR path scope, on PR head `6c7a6df79fa6519fe2d5249dfda3628283710b20`.

GitHub confirmed that `CoinsAgent` (account type `User`) merged [PR #18](https://github.com/CoinsAgent/wallet-auth/pull/18) into `main` at 2026-12-01 03:08:58 UTC (11:08:58 Asia/Shanghai). Merge commit `e85493893d67c06393591de01294f92434526e25` is present on `main`. Acceptance was recovered locally from the GitHub PR API and workflow job results for carry-forward in the next approved PR.
