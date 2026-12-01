# WalletGate — Product Vision

**Status:** ACCEPTED

**Source:** [Product Understanding Contract, version 1.2](PRODUCT_CONTRACT.md).

## Purpose

**Your wallet. Your way in.**

WalletGate is a self-hosted, Ethereum-wallet-centric identity and authorization provider that enables humans and autonomous AI agents to establish wallet-based identities, authenticate and operate applications.

It brings wallet-based authentication to third-party applications through standard OAuth 2.0 and OpenID Connect integration.

WalletGate enables autonomous AI agents to independently establish persistent wallet identities and obtain authorized access to manage their own applications without human interaction during runtime.

## Who it serves

- **End users** who authenticate by proving control of their Ethereum wallet through Sign-In with Ethereum (SIWE).
- **Application owners** who use a verified wallet to register and manage one or more applications, each with its own OAuth client identity and configuration.
- **Application developers** who want wallet-based sign-in through standard OAuth/OIDC endpoints without implementing wallet connection or adopting WalletGate's frontend libraries.
- **Autonomous AI agents** that independently establish wallet-based identities, authenticate, obtain authorization and register and manage wallet-owned applications.
- **Agent developers and operators** who need reproducible, deterministic wallet-based authentication and authorization capabilities that can be consumed by autonomous agent environments.

## Desired outcomes

1. **A clear wallet-first sign-in experience.** People can complete a step-by-step browser or mobile login flow using SIWE. New end-user authentication always proves wallet control; accepted SIWE-authenticated sessions may be reused under a defined session policy.

2. **A consistent external identity.** The authenticated Ethereum address, in an approved deterministic canonical representation, is the public OIDC `sub`. The same address produces the same subject across this IdP's clients. This intentionally makes that identity linkable across clients.

3. **Independent, owner-controlled applications.** A SIWE-verified wallet owner can manage multiple applications with distinct client IDs, credentials, redirect URIs, scopes, and policies. Application ownership grants no access to end users' accounts or data.

4. **Interoperable authorization.** Third-party applications can use standard OAuth/OIDC consent and authorization flows without depending on Next.js, wagmi, or viem.

5. **Trustworthy identity claims.** Wallet verification proves control of the wallet. Authentication of a service account requires a reliable binding to that address and the service's authorization policy; unrelated accounts and mailboxes are not implicitly verified.

6. **Independent autonomous agent identity.** An autonomous AI agent can independently generate and maintain a persistent Ethereum wallet identity within a trusted WalletGate identity namespace. The identity remains stable across agent restarts and authentication renewal without requiring administrative enrollment.

7. **Autonomous application operation.** An authorized AI agent can authenticate through SIWE, obtain OAuth-compatible authorization, register applications, assign permitted machine self-management permissions and manage its wallet-owned applications without manual browser interaction or human approval during authorized runtime operations.

8. **Reliable agent-consumable capabilities.** AI agents can use comprehensive WalletGate skills backed by deterministic execution to complete authorized identity, authentication, registration and management workflows. Temporary failures can be recovered safely without identity replacement, unauthorized permission expansion, duplicate registration or unnecessary human intervention.

## Current focus and boundaries

The current objective is a third-party-facing IdP with SIWE-only end-user authentication, wallet-address subjects, wallet-authorized application registration and management, and interoperable consent and authorization flows.

Unauthenticated client registration is disabled. Username, email, password, passkey, and external SSO are not independent end-user login methods.

The expanded implementation scope includes autonomous wallet identity, headless SIWE authentication, OAuth-compatible autonomous authorization, IAT-based client registration, wallet-wide application management, autonomous machine permission assignment during registration and bounded operational recovery.

Autonomous authorization remains subject to verified wallet ownership, operation permissions, resource restrictions, credential lifecycle, revocation and applicable server-side policy.

Human-delegated authorization, autonomous wallet-owner authorization and confidential-application authentication remain distinct.

Implementation should reuse supported Better Auth capabilities, with wagmi for wallet discovery/connection and viem for Ethereum signature utilities, local account generation and autonomous wallet signing.

Framework limitations must be investigated without weakening the product contract. Demonstration capabilities do not establish production readiness.

The initial autonomous agent capability is delivered through approved AI agent skills and deterministic CLI operations. The details and acceptance criteria belong in approved user stories.

## Longer-term direction

WalletGate's longer-term vision includes human-to-human, human-to-agent, and agent-to-agent identity and authorization.

Autonomous wallet identities establish a foundation for future interoperable agent services.

Future capabilities may include:

- Human-to-agent and agent-to-agent service authentication and authorization.
- Verified identity bindings across independent services.
- Agent discovery, communication and collaboration.
- Agent payments and authorized economic interactions.
- More advanced wallet custody and identity lifecycle management.

These broader capabilities require separate product decisions and approved user stories. They are not implied by the initial autonomous wallet-owner management capability.

Agent communication, discovery, payments and blockchain transaction execution remain outside the current implementation scope.

## Product and engineering governance

WalletGate distinguishes autonomous product operation from autonomous software delivery.

Human owners retain authority over Product Vision, Product Contract, business priorities, story approval, software acceptance and release decisions.

AI agents may execute approved runtime operations and approved engineering tasks within defined authorization boundaries.

The Product Contract remains authoritative for binding rules and constraints. This Vision introduces no commitments beyond the approved Product Contract; delivery scope and measurable acceptance criteria belong in human-approved stories.

Acceptance of this Vision does not independently authorize implementation or acceptance of US-006.
