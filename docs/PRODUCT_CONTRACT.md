# WalletGate — Product Understanding Contract

**Status:** ACCEPTED

**Version:** 1.2  
**Project:** WalletGate

**Repository:** https://github.com/CoinsAgent/agent-first-agile-starter

## 1. Product vision

**Your wallet. Your way in.**

An OpenID Connect provider for humans and autonomous AI agents to establish wallet-based identities and access applications.

Build a self-hosted, Ethereum-wallet-centric OpenID Connect Identity Provider and authorization provider for third-party applications, human users, application owners and autonomous AI agents.

Ethereum wallet addresses are the primary external identities for human users, autonomous wallet principals and application owners.

The IdP authenticates wallet users with Sign-In with Ethereum (SIWE, ERC-4361) and exposes standard OAuth 2.0 / OIDC flows. A third-party relying party should not need to implement wallet connection or adopt Next.js, wagmi, or viem.

Autonomous AI agents may independently establish persistent wallet identities, authenticate, obtain authorization, and register and manage wallet-owned applications without human intervention during authorized runtime operations.

The long-term vision includes human-to-human, human-to-agent, and agent-to-agent identity, authorization, communication and payments.

The current implementation scope includes autonomous wallet identity, authentication, authorization and application management. Agent-to-agent communication, discovery, messaging, payment infrastructure and broader agent interoperability remain outside the current implementation scope.

## 2. Identity model

**End user:** A verified Ethereum wallet address is the authoritative external user identity. In this product, the public OIDC `sub` **MUST** equal the authenticated Ethereum address in an approved, deterministic canonical representation. The same address **MUST** yield the same public `sub` for every OIDC client of this IdP. This deliberately adopts a linkable public-subject model; pairwise pseudonymous subjects conflict with this requirement unless the contract is changed.

**Application owner:** An owner is identified by a SIWE-verified wallet address. One wallet **MAY** create and manage multiple third-party applications, with appropriate permissions.

**OAuth client:** Every application **MUST** receive its own unique OAuth `client_id` and independent client configuration. Client ID is **not** the owner's wallet address and is **not** the authenticated end user's OIDC `sub`. Application ownership is not a grant to access its end users' accounts or data.

**Service identity:** Chat, email, and other applications **MAY** use a wallet address as their account identifier. Verified control of a wallet can authenticate a service account **only if that service account is reliably bound to the address**. SIWE does not itself prove ownership of unrelated mailboxes, accounts, or off-chain identities. Placeholder email values are not proof of mailbox ownership.

**Autonomous wallet principal:** An autonomous AI agent may independently generate and control an Ethereum wallet. Its verified Ethereum wallet address is its authoritative wallet identity within WalletGate. An autonomous wallet principal may act as an application owner under the authorization policy defined in P8.

**Agent identifier:** WalletGate may represent an autonomous wallet identity using a deterministic, domain-qualified identifier:

    canonical_ethereum_address@identity_domain

For example:

    0xcd98648c21c41ade6c04b3f30f13669becb9c5f7@walletgate.dev

The domain MUST derive from trusted identity-provider configuration.

The agent identifier is a WalletGate-specific public identity representation. It MUST NOT replace the canonical OIDC subject or the authoritative issuer-and-subject identity pair.

Wallet authentication proves control of the wallet. It does not establish whether the controlling principal is a human, AI agent or other software, nor does it establish ownership of an email mailbox.

## 3. Binding principles

### P1 — Wallet-centric external identity

The Ethereum address is the authoritative external human identity identifier. OIDC `sub` must be the verified address; using an internal random user ID as the public `sub` does not satisfy this product contract, even if that is valid OIDC in general.

### P2 — SIWE-only end-user authentication

All new end-user authentication **MUST** prove wallet control through validated SIWE: trusted domain/origin, nonce replay protection, signed-message verification and validity bounds. Username, email, password, passkey, and external SSO **MUST NOT** operate as independent end-user login methods. Existing accepted SIWE-authenticated sessions **MAY** be reused under a defined session policy; mere presence of a linked wallet is insufficient evidence of the session's authentication origin.

This is a rule for **end-user authentication**, not an assertion that all OAuth grant types or non-human client authentication must use a user SIWE signature. In particular, OAuth `client_credentials` is a separate application-authentication role.

### P3 — One wallet, multiple OAuth clients

One SIWE-verified wallet owner **MAY** manage several applications. Each application has its own unique `client_id` and independent credentials, scopes, redirect URIs, and policy. Owner, client, and end-user identities remain distinct even when the same wallet participates in multiple roles.

### P4 — Wallet-anchored service identity

A trusted binding can associate a wallet identity with a service account. Verifying the bound wallet permits that service to authenticate the bound account subject to its own authorization policy. The IdP **MUST NOT** claim to have verified an unrelated existing chat/email/service account merely by verifying SIWE.

### P5 — Authenticated and authorized client registration

Unauthenticated OAuth client registration **MUST** be disabled. Application registration and management **MUST** be authorized for a verified wallet owner. Authenticated Dynamic Client Registration **MAY** be supported when this authorization boundary is enforced; non-session initial-access-token registration **MUST** also be tied to approved wallet-owner authorization if enabled.

### P6 — Standards interoperability

Maintain standard OAuth 2.0, OpenID Connect, and ERC-4361 protocol behavior. Third-party clients must be able to integrate through standard OAuth/OIDC endpoints without using the IdP frontend libraries. Do not conflate user `sub`, OAuth `client_id`, and machine-token subject semantics. Do not publish unverified identity claims (for example, `email_verified=true` for a placeholder email).

### P7 — Minimal intrusion and maintainability

Reuse supported Better Auth functionality where possible. Prefer external plugins, hooks, and supported customization over modifying upstream library internals. Any incompatible framework behavior is a **gap to investigate**, not permission to weaken this contract.

Document the intended directory skeleton and ownership before implementing a new area; create directories only when approved work needs real files. Follow the single [Project Structure guide](PROJECT_STRUCTURE.md) for placement and dependency principles. Features own their behavior, shared building blocks remain independent of features, and application composition assembles the parts. Structural work does not authorize changes to identity, authentication, authorization or protocol rules. Existing code moves and additional writable paths require explicit task scope; no migration is implied by the documented skeleton. Follow PROCESS: human story approval, baseline checks, proposed paths and implementation on a new branch, full local QA, human approval of the finished result, then PR/CI and human merge as business acceptance. The agent records observed acceptance locally and carries it into the next approved PR. A separate human path approval or custom GitHub App is not required; release authorization remains separate. This workflow alignment does not change product outcomes or protocol rules.

### P8 — Autonomous wallet-based agent identity and authorization

#### P8.1 — Independent and permissionless wallet identity

WalletGate **MUST** support autonomous wallet principals that independently establish and maintain persistent Ethereum wallet identities.

The authoritative wallet identity and canonical address rules established in P1 **MUST** also apply to autonomous wallet principals.

An eligible wallet principal **MUST** be able to establish its identity without prior administrative enrollment, human identity verification or human sponsorship.

Permissionless identity establishment **MUST NOT** imply unauthenticated application registration, unrestricted authorization or exemption from server-side abuse-prevention policy.

Autonomous wallet identities **MUST** remain persistent across agent restarts, authentication renewal and temporary operational failures.

Authentication failure **MUST NOT** silently replace an existing wallet identity.

#### P8.2 — Autonomous SIWE authentication

An autonomous wallet principal **MUST** be able to authenticate by programmatically signing a validated SIWE challenge using its independently controlled wallet.

Autonomous wallet authentication **MUST** preserve the wallet-control verification, trusted origin, replay protection and validity requirements established in P2.

The autonomous authentication path **MUST** support headless operation without requiring a browser, mobile wallet, manual signature approval or human consent.

Autonomous management authentication **MUST** have an explicit, verified purpose. Ordinary login sessions **MUST NOT** silently acquire autonomous management authority.

Wallet private keys **MUST** remain under the principal's control and **MUST NOT** be transmitted to the identity provider.

#### P8.3 — OAuth-compatible autonomous authorization

WalletGate **MUST** support a wallet-session OAuth 2.0 Extension Grant under RFC 6749 §4.5 for autonomous wallet-owner access-token acquisition.

The grant **MUST** use the standard OAuth token endpoint and supported Better Auth extension and token-issuance mechanisms wherever compatible with this contract.

The grant's WalletGate-specific semantics **MUST NOT** be represented as a universally standardized OAuth grant type.

Authorization **MUST** derive from a valid, appropriately purposed SIWE-authenticated session and current server-side authorization policy.

An OAuth client identifier alone **MUST NOT** establish wallet identity or authorize access.

Autonomous owner access tokens **MUST** be short-lived, operation-scoped, restricted to their intended resource and subject to revocation.

For the initial autonomous management profile, an eligible session may be reused to obtain another access token. When the session expires naturally, the principal may automatically authenticate again through SIWE without using a refresh token.

Credential renewal **MUST NOT** bypass explicit revocation, suspension, authorization denial or other applicable restrictions.

#### P8.4 — Wallet-wide application management

An authorized autonomous wallet owner **MAY** register and manage applications owned by its verified Ethereum wallet without additional human approval.

Autonomous management authority **MUST** be restricted by both granted operation permissions and verified application ownership.

Subject to those restrictions, the autonomous authorization profile **MAY** operate on all existing and future applications owned by that wallet, regardless of the registration path originally used to create them.

Ownership **MUST** derive from trusted, verified authorization rather than caller-supplied identity metadata.

An autonomous management token **MUST NOT** permit cross-wallet management, ownership transfer, unauthorized credential modification or access to application end-user accounts or data.

Wallet-wide management authority **MUST NOT** be implicitly assigned to human-delegated management tokens or confidential-application tokens.

#### P8.5 — Autonomous client registration

Autonomous application registration **MUST** preserve the authenticated and authorized registration boundary established in P5.

The initial autonomous registration profile **MUST** use an authorized Initial Access Token (IAT) for each successful new client registration.

A session cookie or ordinary owner management access token alone **MUST NOT** authorize new client creation.

IAT authorization **MUST** be derived from the verified wallet owner's granted registration authority and applicable server policy.

Automatic server-side authorization under this principle constitutes an allowed form of wallet-owner registration authorization for P5. It does not remove the human-approval requirements of previously approved delegated registration profiles.

Registration **MUST** preserve independent OAuth client identity, immutable ownership, credential confidentiality, applicable quotas and rate limits, and protection against unauthorized or duplicate registration.

#### P8.6 — Autonomous machine permission assignment

An authorized autonomous wallet owner **MAY** explicitly assign permitted machine self-management permissions when authorizing registration of an owned confidential OAuth client.

Machine permissions **MUST** be constrained by the explicitly requested operations, the owner's granted authority and applicable server policy.

No machine self-management permissions **MUST** be assigned implicitly.

The approved permission selection **MUST** be bound to the authorized registration and protected against subsequent unauthorized substitution.

The registered application **MUST** authenticate using its own independent OAuth client credentials.

Machine self-management authority **MUST** remain restricted to the calling application's own registration. Shared wallet ownership **MUST NOT** grant machine tokens access to sibling clients or wallet-owner operations.

Autonomous registration **MUST NOT** change the previously approved Client Credentials authentication methods, machine-token semantics, revocation behavior or permission boundaries.

#### P8.7 — Autonomous execution and safe recovery

WalletGate **MUST** provide an AI-agent-consumable capability for the approved autonomous identity, authentication, registration and application-management lifecycle.

The initial implementation may use a comprehensive AI agent skill backed by deterministic CLI functionality and supported Ethereum signing libraries.

Cryptographic operations, credential handling, protocol execution and authorization enforcement **MUST NOT** depend solely on language-model reasoning.

Private keys, session credentials, access tokens, registration credentials and confidential application credentials **MUST NOT** be exposed through model-facing prompts or ordinary command output.

Autonomous recovery **MUST** be bounded by explicit retry, identity, authorization and credential-preservation policies.

Recovery **MUST NOT** silently regenerate identities, broaden granted permissions, bypass revocation, duplicate successful registrations, redisclose one-time secrets or perform unauthorized destructive replacement.

#### P8.8 — Preserve authorization boundaries and engineering governance

Autonomous wallet-owner authorization, human-delegated authorization and confidential-client authentication **MUST** remain distinct authorization profiles.

The autonomous path is available to eligible wallet holders under its defined policy. WalletGate **MUST NOT** claim that SIWE alone can distinguish human-controlled wallets from AI-controlled wallets.

The introduction of autonomous authentication and authorization **MUST NOT** silently weaken previously approved human consent, application authentication, token lifecycle or resource-authorization policies.

Zero human intervention during authorized product runtime operations **MUST NOT** be interpreted as permission to bypass human approval of product requirements, story readiness, software delivery, release or business acceptance.

## 4. Current stack and objective

- wagmi: intended wallet discovery/connection frontend.
- viem: Ethereum message/signature utilities, local account generation and autonomous wallet signing.
- Better Auth: authentication sessions and OAuth/OIDC provider infrastructure, including supported extension mechanisms.
- WalletGate CLI: deterministic identity, authentication, authorization, registration and application-management operations.
- AI agent skills: task-oriented orchestration of approved WalletGate CLI capabilities.

The current objective is a third-party-facing IdP with wallet-first, step-by-step browser/mobile login UX, SIWE-only end-user authentication, `sub = address`, wallet-authorized application management, and interoperable OAuth/OIDC consent and authorization flows.

The expanded objective also includes autonomous wallet identity establishment, headless SIWE authentication, OAuth-compatible wallet-owner authorization, IAT-based registration, wallet-wide application management and bounded autonomous recovery.

Existing demonstration capabilities do not imply production readiness.

Agent communication, discovery, reputation, cross-agent service interoperability, payments, blockchain transactions and advanced wallet-custody infrastructure remain future capabilities, not current acceptance criteria.

## 5. Scope and approval boundary

The Product Contract defines product rules and constraints. Detailed protocol parameters, credential lifetimes, SDK usage, CLI commands, storage design, recovery limits and measurable acceptance criteria belong in explicitly approved user stories.

The introduction of P8 authorizes the product direction proposed by [US-006 — Autonomous Agent Identity and Application Management](../backlog/US-006.md), subject to separate human story approval.

Existing approved user stories and their acceptance histories remain unchanged.

Acceptance of this Product Contract does not by itself constitute approval, implementation authorization or acceptance of US-006.
