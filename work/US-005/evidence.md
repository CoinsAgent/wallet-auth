# Verification evidence — US-005

## Confirmed human merge acceptance — 2026-11-30

Confirmed through GitHub PR/API records: CoinsAgent merged https://github.com/CoinsAgent/wallet-auth/pull/16 at `2026-11-30T11:58:02Z` (`2026-11-30` Asia/Shanghai), merge commit `3628bf3a0c0720f227fc41bc3df507aa4ffb8052` on `main`. Reviewed PR head `732525ca9d5b4d3810dc2d5b4869d213b84bbc74` (identical tree to local `codex/us-005-peer-management` commit `dcae2638b0aed11fe68d9047199c477fa0831dce`) completed both required jobs, “Harness and product verification” and “PR path scope”, with `success` in https://github.com/CoinsAgent/wallet-auth/actions/runs/46413721942. Under PROCESS, this confirmed human merge constitutes business acceptance of US-005. Earlier pending-acceptance notes below are historical. Preserved locally on `codex/accept-us-005` to be carried into the next approved story PR without an acceptance-only PR or redundant post-merge CI.

Status: PASS

## Context and provenance

- Story: US-005; human READY approval and “Implementation start” recorded in chat on 2026-11-29, approved_by CoinsAgent.
- Branch: codex/us-005-peer-management. Full tested revision: `c1d17dbc577eb31f5146bf4d0d9c0675d35ececf`. Subsequent QA metadata changes do not alter product/test source.
- Complete-diff base: `7da33436e55f6406c015c1ed97d0808d914dc646`.
- Prior US-004-01 acceptance recovered before WIP evaluation: local commit `c3b5932`, retained on codex/accept-us-004-01 and carried into this branch. Confirmed PR14 human merger/check/merge provenance is in work/US-004-01/evidence.md.
- Runtime: Node v22.23.3, npm10.9.9; installed Better Auth/core/OAuth Provider1.7.15; repository-pinned Playwright Chromium and existing dependencies. No dependency or host-protection changes.
- CI/PR: not requested. Explicit human approval of the finished result is required first.

## Implementation and actual paths

Native Better Auth authenticates clients and signs/verifies resource JWTs. WalletGate adds exact registration approval/IAT binding, privileged scope assignment, owner claims, self-only target policy and current client checks. US-004 wallet-delegated opaque credentials retain their own authorization path on the shared CRUD API. New browser controls approve registration and later permission changes; existing Linux CLI supports all three methods. The walkthrough is docs/US-005-WALKTHROUGH.md.

The complete branch diff contains33 declared files, including the carried acceptance record. Proposed files not needed: frontend/authorization/device.tsx, tests/app/database.test.ts and tests/app/oidc.test.ts. No new domain directories, dependency exceptions or application migrations. Unrelated pre-existing edits in work/US-004/{evidence,manual-test,plan}.md remain unstaged and outside story commits. Legacy browser artifacts remain in their declared prior-story ignored artifact directories.

## Acceptance matrix

All rows below were exercised by the full verification command on c1d17db. “PASS” describes automated local engineering checks, not human acceptance or physical-device certification.

| AC | Actual observable checks | Result / evidence |
|---|---|---|
|01|Actual CLI request/browser approval for all methods; unchecked controls and requesting CLI context; exact metadata/IAT binding; failed creation rollback and secret-free reconciliation; reviewed session/denial/expiry/parent revocation|PASS — machine.test.ts, machine-cli.test.ts, machine.spec.ts; existing management tests|
|02|Basic, Post and private-key authentication; Client Credentials-only and combined profiles; wrong method/secret, conflicting auth, public/disabled and absent-grant rejection|PASS — machine.test.ts;3 actual CLI browser flows|
|03|Public JWKS/private-key custody, malformed/private/unsupported-algorithm key rejection; assertion signature, issuer/subject/audience/expiry and replay rejection|PASS — native machine tests and public-only CLI file tests|
|04|Approved scope subsets/default ceiling, mixed unauthorized scopes rejected, zero permission/revocation denies issuance; repeated native exchanges without browser; machine responses omit refresh/ID tokens|PASS — machine.test.ts|
|05|Native900-second bearer JWT, client subject, authoritative owner claim, resource/purpose enforcement, signed wrong owner/subject/issuer/audience/type/scope rejection; ordinary OIDC tokens denied|PASS — machine.test.ts; actual browser API use|
|06|Same-wallet sibling, cross-wallet, list and IAT/registration denial; distinct CLI delegation remains usable|PASS — machine.test.ts and existing management suite|
|07|Self read/update/delete, update field allowlist, machine-only empty redirects, explicit delete confirmation and missing-operation denial|PASS — machine.test.ts, machine.spec.ts|
|08|Owner-only browser controls; target/owner/session/revision-bound review proofs; substitution, stale/replay/expired/cross-site changes rejected; cancellation preserved; restart and45-day independent authorization|PASS — machine.test.ts; browser permission-save/revoke/cancel checks|
|09|Old token retains removed operations; new token loses them; additions do not expand old tokens; whole authorization revocation stops issuance only; exact expiry rejection|PASS — machine.test.ts, browser old-token use after permission removal/revoke|
|10|Self/owner deletion invalidates existing machine JWTs; missing/current-state lookup failure denied; independent clients remain isolated; inherited OIDC deletion behavior|PASS — machine.test.ts, machine.spec.ts, existing management tests|
|11|Real Linux CLI registration for3 methods; protected secret storage/no secret stdout; public-only JWKS; keyboard/axe/light/dark/narrow/zoom consent and permission page; walkthrough syntax|PASS — machine-cli.test.ts, machine.spec.ts; captures below;8 Bash blocks and3 Node scripts syntax-checked|
|12|Real reset command on disposable local fixture wipes users/client/machine permissions and fences old connection; fresh/restart/regression checks; all current SIWE/OIDC/CLI/device suites|PASS — machine.test.ts, reset.test.ts, database/device/management/OIDC tests and full browser suite|

## Verification

Full final command:

```bash
STRUCTURE_SCOPE_BASE=7da33436e55f6406c015c1ed97d0808d914dc646 STRUCTURE_SCOPE_HEAD=HEAD STRUCTURE_SCOPE_FILE=work/US-005/scope.json bash scripts/verify.sh
```

Exit code0 on c1d17db. Observed results:43 Python harness tests;41 structure fixtures;354 application/CLI tests in14 files;91 browser tests (2.5m). Also passed lockfile registry-source check, lint, TypeScript, production build, dependency check and complete committed path scope. The dependency checker reports only the existing five declared baseline private-import exceptions, with no errors/stale exceptions. Full output: artifacts/full-verification.log.

Additional observed checks:
- Full baseline before the feature:43 harness,41 structure,331 application/CLI and88 browser tests, plus lint/types/build/dependencies; artifacts/baseline.log.
- Focused new suite:23 passed; artifacts/machine-focused.log. Existing OIDC/management/database focused regression:118 passed; artifacts/regression-focused.log.
- Initial3-method browser run:3 passed; artifacts/browser-focused.log. Final full run includes the requester context, review-proof and permission-save corrections.
- First full run on fca6fbd:353 passed,1 failed. Reset expectation excluded only the original system resource; it incorrectly expected the new machine resource to be absent. Preserved artifacts/full-verification-initial-failure.log. Corrected the test to compare the entire pre-reset resource snapshot and populate/delete both new dependent tables; focused case passed (1 selected,17 unselected), then the full corrected suite passed. No failing check was removed/weakened.
- Initial native tests exposed rejected empty redirect metadata and incorrectly captured native mint/verify response context. Corrected to omit absent redirects, capture native issuance via the supported context and request response headers for internal JWKS lookup; tests then passed.
- Walkthrough validation:8 Bash blocks passed bash -n;3 embedded Node scripts passed node --check. This is syntax validation, not manual execution.
- git diff --check and complete-diff scope check passed. Final QA metadata receives focused harness/whitespace/scope validation; no second product run is needed for unchanged product/test source.

## Review

Independent read-only reviewer /root/inspect_machine_root inspected source, complete diff and tests. Found missing requesting-CLI context and missing target-bound permission-review proof. Corrected both; new native/browser tests verify the authoritative requester and target/owner/session/revision/expiry/replay binding. Reviewer rechecked and reported no material unresolved security/correctness findings. The reviewer did not execute tests or grant human approval.

Primary-agent complete-diff review found no unrelated committed edits. Native code/refresh/revocation authentication was adapted to avoid consuming a private-key assertion twice; native regression tests cover combined OIDC for all three methods without granting user tokens machine authority. Updated reset preservation assertion is stricter than the previous fixed-resource expectation.

Visually inspected the final light375px Basic and dark375px private-key consent captures. Verified readable wrapped wallet/client/authorization identifiers, visible operation labels/actions, consistent themes and no clipping/horizontal overflow. Browser tests additionally validate axe/keyboard/zoom and1280px Post flow.

Captures, all generated from simulated test wallets:
- artifacts/consent-client_secret_basic.png
- artifacts/consent-client_secret_post.png
- artifacts/consent-private_key_jwt.png
- artifacts/permissions-client_secret_basic.png
- artifacts/permissions-client_secret_post.png
- artifacts/permissions-private_key_jwt.png

## Known limitations

- Browser wallets/SIWE signatures and layouts are automated test fixtures. Physical wallets, cameras, remote hosts and a human manual walkthrough were not exercised.
- No actual runtime database reset yet. Read-only configuration inspection confirmed repository data/walletgate.sqlite is used by the production/deployed service. That database is outside the approved local/test-only reset. Asked the human asynchronously to identify a separate local/test path or choose data/us-005-development.sqlite; awaiting the answer. No proposed path has been assumed approved. The real reset command is verified only on disposable test storage.
- Existing JWTs retain their issued permissions until expiry after owner permission reduction/revocation; deletion supplies immediate cutoff. This is the selected policy, and UI/documentation explain it.
- Rotation, disable/reactivate, individual-token revocation, agent identity, deployment and production readiness remain out of scope. A compromised combined client's replacement requires a new registration/client ID.
- Logs/captures are ignored local artifacts, not committed evidence of hosted CI. The tracked record provides reproducible commands and their actual observed local results.

## Human acceptance

PENDING human review of this finished result and explicit PR/CI authorization. US-005 is locally QA_PASSED, with acceptance fields empty. Required current-head CI and human merge are still required for ACCEPTED. No PR, hosted CI, deployment or acceptance is inferred from local tests. Carry the recovered prior acceptance record in the next human-approved PR.

## Manual test guide addition — 2026-11-30

Human requested `manual-test.md` covering all three client authentication methods. Added `work/US-005/manual-test.md` with isolated server setup, per-method registration/owner consent and token exchanges, expected claims, own read/update, sibling/list denial, wrong-method/signature rejection, read-only/revocation behavior and confirmed deletion/cutoff. Includes an unfilled human results checklist and protected credential/token-file helpers. Declared path is covered by the existing work/US-005 directory scope; plan updated before editing. Unrelated US-004 modifications preserved.

Observed documentation checks: Python extracted all 14 Bash blocks and ran `bash -n` on each (all exit 0); extracted all 4 embedded JavaScript programs and ran `node --check` on temporary .mjs files (all exit 0). `git diff --check` passed. Expected API statuses cross-checked against backend/applications/management.ts and tests/app/machine.test.ts, including HTTP 404 for an operation absent from a valid token's permissions. Reviewed guide diff against the existing walkthrough and CLI flags. No runtime exchanges, wallet interactions, reset, deployment or human test were executed in this documentation-only revision. Existing product/test source and QA_PASSED metadata are unchanged; earlier automated results apply to their recorded revision, not a completed human walkthrough. PR/CI and acceptance remain pending.

## Requested manual-checklist execution — 2026-11-30

Result: **PASS for the agent-executed checklist**, using real CLI processes, Chromium browser approvals, the guide's unchanged exchange/request helpers and an isolated local backend. This is simulated-wallet testing, not a human/physical-wallet certification or acceptance decision. Story remains QA_PASSED.

Tested HEAD: `ec230eaadd61387e5b0f5a65cccf5718b5b13edf`, with existing uncommitted US-004/US-005 documentation edits preserved. Node v22.23.3, Playwright 1.64.1 bundled Chromium, origin `http://localhost:3205`, newly initialized disposable SQLite database. Browser SIWE used the existing simulated EIP-1193 MetaMask provider with real EIP-191 signatures and chain ID 1; foreign-owner login used a second generated test wallet. No physical extension/device or SSH forwarding was exercised. Three applications were registered together, with Basic combined OIDC and Post/Key machine-only.

Actual commands/results:

- `npm run build` — exit 0.
- `npx playwright test --config work/US-005/artifacts/manual-run.config.ts` — final exit 0, **1 end-to-end checklist scenario passed (25.2s)**. Log: `artifacts/manual-run.log`; reproducible runner/config: `artifacts/manual-run.spec.ts` and `artifacts/manual-run.config.ts`; 85 safe observations including 50 explicit management API status assertions: `artifacts/manual-run-results.json`. Extracted helper sources: `artifacts/{exchange,request}-guide-source.txt`.
- `npx vitest run tests/app/machine.test.ts tests/app/machine-cli.test.ts` — exit 0, **23 tests passed in 2 files (8.11s)**. Log: `artifacts/manual-focused.log`. Includes exact expiry using mocked server Date, assertion validation, permission persistence across restart/45 simulated days, and combined OIDC code/refresh/revoke separation.

| Guide case | Basic | Post | Private key JWT |
|---|---|---|---|
| Unchecked owner operations; correct app/method/redirect/requesting CLI; successful registration | PASS | PASS | PASS |
| Distinct IDs; protected 0600 secret files/no secret stdout; no Key client secret | PASS | PASS | PASS |
| Bearer JWT, 900s response/claim lifetime, client subject, owner reference, management audience; no refresh/ID token | PASS | PASS | PASS |
| Own read/update and names reflected in reloaded owner UI | 200/200 | 200/200 | 200/200 |
| Same-wallet sibling/global list denied | 404/404 | 404/404 | 404/404 |
| Wrong method/signature rejected, no output file | 400 | 401 | 401 |
| Valid key works again; reused assertion rejected | n/a | n/a | PASS |
| Read-only approval; new token read succeeds/update denied | 200/404 | 200/404 | 200/404 |
| Explicit unapproved update scope rejected, no token file | 400 | 400 | 400 |
| Cancel revoke preserves stored read-only selection after reload | PASS | PASS | PASS |
| Confirm revoke denies new issuance, without deleting client | 400 | 400 | 400 |
| Original full token still reads/updates before expiry after revoke | 200/200 | 200/200 | 200/200 |
| New read-only token still cannot update after revoke/reapproval | 404 | 404 | 404 |
| Foreign owner sees none of these clients; cannot submit owner's valid review proof | PASS/404 | PASS/404 | PASS/404 |
| Reapproval restores full scopes only in new tokens; old read-only token cannot delete | PASS/404 | PASS/404 | PASS/404 |
| Basic deletion without target confirmation rejected, client still readable | 400/200 | n/a | n/a |
| Confirmed self-delete succeeds; original/read-only/delete JWTs then rejected | 200; all 401 | 200; all 401 | 200; all 401 |
| Deleted client cannot get new token, no token file | 401 | 400 | 400 |
| Surviving clients continue working after sibling deletion | PASS | PASS | PASS |

Additional Basic check: while its machine authorization was fully revoked, ordinary OIDC authorization/consent/code exchange still succeeded (200), its ID-token subject remained the wallet, and its OIDC access token was denied management access (401). This directly exercises the combined profile in the guide. Post/Key are machine-only.

The browser scenario finished before any 900-second machine token expired. Exact expiry rejection was verified by the focused integration test with mocked server time, rather than a physical 15-minute wait; 900-second lifetimes were asserted for every positive guide helper exchange. The guide's optional remote-host/physical browser wallet setup and a human manual run remain unexecuted. No application behavior failures were observed.

Execution tooling corrections: initial launch failed because the nested Playwright config resolved the web-server working directory beneath artifacts; setting explicit repository cwd fixed it (`artifacts/manual-run-initial-setup-failure.log`). First browser attempt stopped at an added foreign-owner assertion: a malformed dummy review proof returned 400 before ownership checks. Replaced it with the owner's actual valid review proof; foreign-owner requests then returned 404 for all three clients (`artifacts/manual-run-initial-assertion-failure.log`). These were runner setup/assertion issues; no product code or checks were changed/weakened.

Visually inspected `artifacts/manual-consent-basic.png` and `artifacts/manual-revoked-key.png`: app/CLI/method/redirect context and permission actions are visible; revoked entries remain present with unchecked operations and the delayed-revocation explanation. Additional per-method consent/revoked captures share those filename patterns. Screenshots show only generated test wallet/public registration data.

Temporary private keys, secrets, CLI state and JWT files were removed in the runner's finally block. Playwright stopped the isolated backend. Deployed/shared database and running service were untouched. Only US-005 execution artifacts, plan/evidence and guide annotations changed; unrelated US-004 edits preserved. Full repository verification was not rerun because no product/test source or story-status transition occurred. Human acceptance, PR/CI and deployment remain outside this test run.

Final housekeeping: removed all five disposable runner database directories after server shutdown, corrected the guide prerequisite reference to existing docs/DEVELOPMENT.md, and ran git diff --check (exit 0).

## Human step-3 private-key HTTP 400 investigation — 2026-11-30

User reported HTTP 400 at exchange.mjs line 21 and confirmed private-key JWT. Read-only inspected only public client metadata in their disposable `/tmp/tmp.LnnfYkWMh0/walletgate.sqlite`: all three registrations exist with expected methods/grants and approved read/update/delete scopes; Basic/Post token files already existed. The original failing command's arguments/OAuth response were not retained, so its precise cause cannot be established. An unset/wrong KEY_ID remains a hypothesis, not a confirmed product defect.

Reran the helper against their already-running localhost:3205 instance with its actual Server Key client ID `MYKfQiTyVBTGcNeQchYKbdTpbXlHUSTK` and their existing private key. Exit 0: Bearer, expires_in/lifetime 900, correct client subject/management audience/owner, all three scopes, no refresh/ID token. Saved protected token as `/tmp/tmp.LnnfYkWMh0/key-token.json` (0600); authenticated self-read returned HTTP 200. No key/secret/JWT contents were displayed, no registration/approval mutations were performed, and this user-owned test server/data remain available for continued walkthrough.

Updated the reported temporary exchange.mjs and guide's helper: reject missing/placeholder private-key client IDs before the request; on failed HTTP responses show only an allowlisted OAuth error code, never arbitrary response bodies or credentials. `node --check` passed; missing-ID negative case exited 1 with the explicit KEY_ID message and no token file. All 14 Bash blocks and 4 embedded JavaScript programs in the guide passed bash -n/node --check. Product source, story status and unrelated edits preserved; no full product verification/status transition required for helper-only diagnostics.

## Human finished-result approval for PR/CI — 2026-11-30

Human explicitly instructed “check in all the changed code to PR” after reviewing US-005 status and the manual exchange flow. This authorizes publishing the finished result and the existing changed US-004 manual/retest documentation in this PR; it does not authorize agent merge, deployment or ACCEPTED metadata. Branch codex/us-005-peer-management; proposed base main is still 7da33436e55f6406c015c1ed97d0808d914dc646 by git ls-remote; connector search found no existing open PR for this head. Added exact US-004 documentation paths to the scope manifest before staging. No runtime/test/dependency changes since the recorded passing local full run; helper-only syntax/negative checks and the additional checklist results are recorded above. Prior pending-PR statements describe historical checkpoints and are superseded by this authorization. Ignored artifacts/credentials/databases are not included in the publication.

Pre-publication checks on the final documentation/scope revision: `python3 -m unittest discover -s tests -p 'test_*.py'` exited 0 (43 tests, artifacts/pr-harness.log); `python3 scripts/check_harness.py` exited 0 (13 story files); extracted both manual guides and ran bash -n on all 28 shell blocks and node --check on all 4 embedded JavaScript programs (all exit 0); git diff --check exited 0. Reviewed all newly changed documentation and declared the US-004 carry-forward explicitly. Current product/tests still match the previously recorded full-local-verified source. Hosted required CI will verify the published current head.
