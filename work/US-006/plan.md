# Delivery plan — US-006

## Story and scope

The human explicitly approved the US-006 draft and AC-01 through AC-85 on 2026-12-01, Asia/Shanghai. The authenticated GitHub profile verified the approver as CoinsAgent. Scope includes headless agent identity and SIWE, native OAuth wallet-session issuance, owner CRUD, IAT registration with optional machine operations, bounded recovery and the repository-local `agent-auth` skill. The story's out-of-scope section governs exclusions.

## Current architecture and approach

Wallet auth owns the signed SIWE challenge and canonical identity. Reuse the native SIWE plugin and distinguish an agent-purpose session from the normal browser session. Add the native extension to the opaque management provider, on a branch of the token route selected by the extension grant. Keep explicit durable session/grant lineage so ended sessions and old authorizations cannot recover authority after suspension. Use existing application SQL, native IAT registration and privileged US-005 machine-scope completion. Derive IAT authority from the exact owner grant and bind normalized metadata. Keep terminal registration history and isolate reconciliation rules by profile.

The Linux CLI keeps one protected identity at its fixed runtime state location, with exact issuer binding. Use the existing application command for both profiles, injecting bounded agent transport and preserving the human profile. The skill delegates protocol and signing operations to the CLI.

## Structure and writable paths

`scope.json` declares individual paths. The existing OIDC domain gains `agent.ts` for grant and eligibility policy. Existing wallet-auth and applications domains retain SIWE and application behavior. Bootstrap owns fresh initialization, and a separate operator maintenance entry point uses published domain functions. The CLI domain owns identity and transport, and the skill is a repository workflow entry with a single detail reference. Document the skeleton in PROJECT_STRUCTURE before editing product files. No new production directory or dependency exception.

Delivery branch `codex/us-006-agent-auth` starts at the draft head `621fa676d6ff2a0152cbfb4c478213f6a4460ef2`. The PR scope comparison base is current `origin/main` at `3628bf3a0c0720f227fc41bc3df507aa4ffb8052`. The separately human-approved product documents are already committed on the inherited draft branch. Carry US-005 acceptance from `d3d79327851128ab323ea01de4574dccdd736c69` into the declared story/evidence paths. The docs-only PR #17 stays on its own branch. Verify baseline before product edits.

## Acceptance tests

| ACs | Executable verification planned | Layer |
|---|---|---|
| 01–08 | Initialize, repeat, restart, corrupt/remove key, reject another issuer/runtime profile, verify canonical identity and local signing | CLI + app |
| 09–13 | Purpose-bound native SIWE happy path and invalid/replayed/mismatched challenge; browser session rejected | App |
| 14–21 | Native extension and discovery; input, resource, client, cookie and policy rejection; validate opaque response; standard OAuth regression | App |
| 22–30 | Session deadline, clamped access lifetime, renewal, expiry and revision; revoke/logout/isolate sessions, suspend and restore | App + CLI |
| 31–38 | IAT authority, metadata and lifetime, one-use atomic registration, owner binding and cap, deletion slot | App |
| 39–49 | Three native machine credentials, metadata and scope validation, self-only JWT, independent lifetime and existing regression | App + CLI |
| 50–57 | Existing/new clients, independent permissions, update/delete/ownership, default-off deletion, no arbitrary identity or credential writes | App |
| 58–65 | Skill metadata, reproducible Codex workflow, CLI machine-readable output and redaction; existing human CLI suite | CLI |
| 66–76 | Deterministic temporary failure, uncertain mutation, restart/replay/reconciliation, natural expiry versus revoke, protected credentials on incomplete logout | App + CLI |
| 77–85 | Browser, OIDC, Device Authorization and machine suites; pinned provider integration; supported agent demo; full verify; disabled or incompatible storage | App + browser + CLI |

## Technical path revisions

Declare the existing initialization entry and fixture to provision the reserved agent client only when explicitly requested. Extend the existing ownership check for the second reserved system client. This preserves disabled-profile startup and existing ownership assertions.

The review identified shared grant queries in human browser and device flows. Declare their existing owner files so those flows can explicitly accept only delegated grants with a native code lineage.

## Verification commands

Baseline and final `bash scripts/verify.sh`; run focused agent integration and CLI tests during delivery. Inspect a complete committed diff and run the declared scope check against origin/main. Record actual outcomes separately in evidence. Keep PR/CI and human acceptance pending until their respective gates.

## Risks and delivery checks

Test the distinction between natural expiration and explicit revocation across restart, expiry boundaries and replacement IATs. Keep owner and machine scope enforcement separate, and verify inherited browser, device and OIDC behavior. Do not publish credentials or include them in evidence.

- [x] Implement and verify every AC.
- [x] Review the complete scoped diff independently.
- [x] Record actual results for the tested revision.
- [ ] Obtain human approval of the finished local result before PR/CI.
