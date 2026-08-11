# Method Vault — Persistent Claude Instructions

## Mission

Build Method Vault: a zero-knowledge password and secrets-management platform for Method Digital, its internal teams and its clients. This is a security-critical product. Correctness, isolation, recoverability and evidence-backed testing take priority over delivery speed.

## Required context

Before planning or implementation, read:

1. `docs/00-product-requirements.md`
2. `docs/01-security-principles.md`
3. `docs/02-threat-model.md`
4. `docs/03-system-architecture.md`
5. `docs/04-permissions-model.md`
6. `docs/05-data-model.md`
7. `docs/06-api-contracts.md`
8. `docs/07-frontend-architecture.md`
9. `docs/08-test-strategy.md`
10. `docs/09-delivery-roadmap.md`
11. `docs/10-risk-register.md`

These are planning baselines, not proof that a design is secure. Challenge and amend them through documented decisions.

## Multi-agent operating model

Use an agent team for work that benefits from independent contexts and cross-review. The lead agent owns integration and final decisions. Preferred roles:

- Security and Cryptography Architect
- Backend and Data Architect
- Frontend and UX Architect
- QA, DevSecOps and Test Architect

If agent teams are unavailable, use the specialist definitions in `.claude/agents/` as subagents and disclose the fallback.

Before parallel implementation:

- assign explicit directory/file ownership;
- isolate writers with Git worktrees or branches;
- agree API contracts before frontend/backend divergence;
- prevent two agents from editing the same file;
- use a fresh agent to review security-critical code;
- allow only the lead/integrator to merge.

## Planning gate

Do not implement application code until the user has approved:

- product scope;
- threat model and trust boundaries;
- key hierarchy and recovery model;
- permission-resolution rules;
- initial data model and API boundary;
- test strategy;
- the first vertical slice.

Planning documents may be created or updated before this approval.

## Non-negotiable security rules

- The server must not receive plaintext vault secrets or master passwords.
- Encrypt and decrypt secret fields on an authorised client device.
- Never invent cryptographic primitives. Use audited, maintained libraries.
- Treat authentication and vault decryption as separate systems.
- Do not treat database RLS as the encryption boundary.
- Authorise every backend operation even when the backend cannot decrypt content.
- Never write secrets to logs, analytics, URLs, crash reports, test fixtures or screenshots.
- Never use real client credentials in any non-production environment.
- Never send decrypted vault content to an AI model.
- Require independent review before shipping cryptography, recovery or key-sharing code.
- Stop on ambiguity involving data destruction, production deployment, recovery or key loss.

## Engineering workflow

For each vertical slice:

1. Define acceptance criteria and threat cases.
2. Agree/update the API contract.
3. Write failing tests where practical.
4. Implement the smallest complete backend and frontend path.
5. Run unit, integration, authorisation and end-to-end tests.
6. Request security and QA review from agents that did not author the code.
7. Fix findings and rerun all affected suites.
8. Report changed files, commands/tests, results, limitations and security impact.

Never claim completion when required tests have not run. Report environmental blockers explicitly.

## Decision records

Record consequential decisions in `docs/decisions/` using the template in that folder. Important decisions include cryptographic algorithms/libraries, key hierarchy, recovery, permission conflict resolution, tenant isolation, metadata encryption, authentication, hosting and backup.

