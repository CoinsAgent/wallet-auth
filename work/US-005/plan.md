# Delivery plan — US-005

## Story and approval

Human explicitly approved READY on 2026-11-29, then instructed “Implementation start”. Deliver exactly AC-01–12 in backlog/US-005.md. No agent identity, sibling/root management, credential rotation, disable/reactivate, production reset or deployment.

## Recovery and branch

Confirmed CoinsAgent merged US-004-01 PR14 at 2026-11-28T03:13:01Z; both required jobs passed on 7f9ec674 in run46101503883. Acceptance retained in c3b5932 on codex/accept-us-004-01 and carried into this branch. Complete-diff base: 7da33436e55f6406c015c1ed97d0808d914dc646. Branch: codex/us-005-peer-management. Preserve unrelated dirty work/US-004/{evidence,manual-test,plan}.md; never stage those files. Approved shaping input: US-005 and map.

## Architecture, skeleton and paths

Exact allowed files are declared in scope.json before implementation, including execution artifacts and carried acceptance. backend/oidc/machine.ts owns supported native machine authentication/issuance, permission approval and JWT validation; applications owns registration and common CRUD. Existing oidc/policy.ts delegates the machine grant to that narrow policy; no parallel issuer. A durable pending registration binds exact metadata, approved operations and owner to an IAT; atomic application creation assigns the server-owned native machine scope ceiling. frontend/authorization/machine.tsx owns approval/permission controls; pages/bootstrap assemble with existing sign-in. cli/machine.ts extends existing registration via public command inputs. Fresh schema/bootstrap includes storage and reset fences, without migration. No new domain directories or dependencies. Document this skeleton in PROJECT_STRUCTURE before product changes.

Use native authentication/mint/validation APIs; retain distinct machine and CLI authorization. JWTs snapshot permissions; lookup current client existence/ownership on every use without re-reading latest permission approval. Separate native resource audience prevents ordinary RP/user tokens from becoming machine authority. Same-client target checks occur before common CRUD. Browser permission edits use SIWE owner, same-origin JSON and optimistic revision checks. Credentials stay local.

## Baseline

Full bash scripts/verify.sh started before implementation; output /tmp/us005-baseline.log. Baseline passed:43 harness tests,41 structure fixtures,331 application/CLI tests and88 browser tests, plus lint/types/build/lockfile/dependency checks. Existing runtime/deployed storage is untouched. Any non-disposable database reset requires an identified local/test path after implementation completion; do not confuse the repository data path with an authorized local instance (earlier records show it served a deployed service).

Technical paths: applications/index.ts exposes the validated registration contract across domain public interfaces; oidc/protocol.ts updates discovery to accurately advertise the new methods; existing oidc acceptance metadata assertions may need corresponding updates. These narrow files are included in scope.json.

Final verification exposed an obsolete reset-test expectation that excluded only the original system resource. Declare tests/app/reset.test.ts to preserve/check the complete pre-reset resource snapshot (including the newly introduced machine resource) and populate the new dependent tables. This strengthens preservation/deletion coverage without weakening reset safety or changing product behavior.

## Acceptance tests

| AC | Planned observable checks | Layer |
|---|---|---|
|01|CLI request, unchecked owner consent, exact IAT binding, rollback and reuse rejection|integration/browser/CLI|
|02–03|all methods, mixed profiles, invalid methods/JWKS/assertions/replay|native integration|
|04–05|scope ceiling/subsets, native JWT claims/resource/purpose/900s, no machine refresh|integration|
|06–07|same-owner sibling and foreign denial, self CRUD/update allowlist/deletion|integration|
|08–09|SIWE controls/revision/cancel, persistence, delayed changes/revoke and exact expiry|integration/browser|
|10|deletion cutoff and independent clients, lookup failure|integration|
|11|actual CLI registration and light/dark/mobile/keyboard/accessibility plus walkthrough|CLI/browser|
|12|fresh/reset isolated database and full SIWE/OIDC/CLI/device regressions|integration/full verification|

## Verification and review

Focused tests while implementing; preserve failing tests for debugging. Full bash scripts/verify.sh with complete committed scope before QA_PASSED, plus complete diff review and fresh independent technical review. Record actual commands, tested revision, results, UI captures and limitations in evidence.md. No PR/CI until human finished-result approval; merge is human acceptance.

## Execution checklist

- [x] READY and implementation authorization recorded
- [x] Previous acceptance recovered before WIP
- [x] Branch and narrow scope declared
- [x] Baseline completed
- Baseline completed successfully; retained output in artifacts/baseline.log.
- [x] Implement and test AC-01–12
- [x] Full verification and fresh review passed
- [ ] Present QA_PASSED result before PR/CI
- [ ] Human merge recorded after current-head required CI

## Implementation and review checkpoint — 2026-11-29

Implemented native machine authentication/minting, atomic approved registration, common self-only CRUD, owner permission controls with target/session/revision-bound review proofs, existing CLI extensions and walkthrough. Review found missing requesting-CLI context and insufficient target binding for permission changes; both corrected and regression-tested. The independent read-only reviewer rechecked corrections and reported no material unresolved security/correctness findings. Native mint/verify adaptation captures the supported API response correctly and supplies returnHeaders for its internal JWKS lookup. Combined OIDC avoids double consumption of client assertions; all three methods exercise code/refresh/revocation separately from machine issuance.

Focused verification so far:23 machine/CLI tests and118 existing OIDC/management/database tests pass;3 actual CLI browser flows passed before final review/UI additions. Lint/types pass; full final verification still required. The existing production-configured service points to repository data/walletgate.sqlite, so it is outside the authorized local/test reset. Asked the human asynchronously to identify a separate target or use data/us-005-development.sqlite; no runtime reset until the answer arrives. Isolated test fixtures exercise the real reset command and fencing.

## Final local QA

Full verification on c1d17dbc577eb31f5146bf4d0d9c0675d35ececf exited0:43 harness tests,41 structure fixtures,354 application/CLI tests and91 browser tests, with lint/types/build/lockfile/dependency/complete-diff scope checks. Independent corrections reviewed; final light/dark mobile captures inspected. Record QA_PASSED with full AC evidence. Subsequent changes are lifecycle/plan/evidence only; product/tests match the verified revision. Local reset target remains unresolved and no deployed storage was touched. Present the finished result for human review before PR/CI; human merge after required CI is acceptance.

## Manual guide revision — 2026-11-30

Human requested manual-test.md for all three client authentication methods. Add work/US-005/manual-test.md within the already-declared work/US-005 directory; update only this plan and evidence alongside it. Documentation-only: preserve story status, product/test source and unrelated US-004 edits. Reuse the verified registration/token contracts, include independent expected results and safe disposable setup, and syntax-check every Bash block/embedded Node helper. Manual outcomes remain unexecuted until observed by the tester; no deployment or database reset is performed.

## Requested checklist execution — 2026-11-30

Run every manual-test.md case against a newly initialized disposable database on localhost:3205, using Chromium and the existing simulated EIP-1193 signing fixture. Declare execution-only paths work/US-005/artifacts/manual-run{.spec.ts,.config.ts,.log,-results.json}, artifacts/manual-*.png and temporary private files under a mode-0700 /tmp directory. Extract and execute the guide's exchange/request helpers without changing them. Exercise real CLI and owner browser approvals, all three clients together, permission snapshots, foreign-owner denial and deletion isolation. Supplement exact-expiry/OIDC assertions with focused existing integration tests as needed, clearly identifying simulated time/wallet limitations. Append observed results to evidence.md; annotate the guide with agent-run results separately from human pending cells. No product code, story status, PR/CI or unrelated edits.

Execution path revision: also retain artifacts/{exchange,request}-guide-source.txt, artifacts/manual-focused.log and artifacts/manual-run-initial-{setup,assertion}-failure.log for reproducibility/debug history. Correct the guide prerequisite reference from nonexistent root DEVELOPMENT.md to docs/DEVELOPMENT.md. Final browser scenario passed (25.2s), 23 focused tests passed; evidence/guide updated. Removed temporary credential files and all five disposable runner database directories after the isolated server stopped. No status or product changes.

## Step 3 private-key exchange troubleshooting — 2026-11-30

Human reports HTTP 400 from /tmp/tmp.LnnfYkWMh0/exchange.mjs, confirms private_key_jwt. Read-only inspection found Basic/Post token files, three correctly configured local clients and a live disposable server on localhost:3205. Diagnose without exposing keys/tokens or editing client permissions. Narrow edits: work/US-005/{plan,evidence,manual-test}.md and the reported temporary exchange.mjs helper. Add argument validation and allowlisted OAuth error diagnostics to the helper/guide; rerun against the exact registered public key-client ID with an exclusive protected output file. No product/approval/status changes.

## Human authorization to publish all changed work — 2026-11-30

After reviewing status and the three-method walkthrough, the human explicitly instructed “check in all the changed code to PR.” This authorizes committing/pushing the finished US-005 branch and opening its PR with required CI, including the existing US-004 documentation maintenance. Declare additional exact paths work/US-004/{manual-test,plan,evidence}.md in US-005 scope.json before committing; these contain previously requested origin/retest guidance and evidence, with no product or approval changes. Preserve ignored credentials/databases/logs/captures as local only. tmp.bash appeared briefly as an untracked file but was absent on subsequent inspection; no scratch file is included. Product/tests remain the previously verified revision; run focused harness, documentation syntax, whitespace and complete committed path-scope checks, then open one PR. Human merge remains the acceptance gate.
