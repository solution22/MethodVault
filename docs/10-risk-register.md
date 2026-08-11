# Initial Risk Register

Status: Living document

| Risk | Impact | Initial mitigation | Owner |
|---|---|---|---|
| Flawed key hierarchy | Critical | Specialist design, ADR, external review, narrow proof slice | Security |
| Recovery causes permanent loss or universal access | Critical | Explicit quorum model, offline kit, recovery drills | Security/Product |
| Cross-client access | Critical | Trusted tenant context, layered enforcement, isolation tests | Backend/QA |
| XSS exposes unlocked secrets | Critical | CSP, dependency minimisation, secure rendering, review | Frontend/Security |
| Supply-chain compromise | Critical | Lockfiles, scanning, provenance, dependency review | DevSecOps |
| Permission rules become incomprehensible | High | Versioned capabilities, deterministic resolver, explanation UI | Backend/Frontend |
| Revoked user retains revealed password | High | Prefer use-only; rotate underlying credential | Operations |
| Metadata exposes sensitive client information | High | Classification and encryption decision before schema approval | Security/Backend |
| Audit logs leak secrets | Critical | Allowlists, redaction tests, no request-body logging | Backend/QA |
| Multi-agent code collisions | Medium | Worktrees, file ownership, single integrator | Lead |
| False confidence from passing tests | High | Independent review, abuse cases, penetration test | QA/Security |
| Client portal mis-scoping | Critical | Separate organisation boundary and client-role tests | Backend/QA |
| Backup cannot restore | High | Immutable backups and scheduled restore drills | DevSecOps |
| Cost/scope expansion | Medium | Vertical slices and explicit MVP exclusions | Lead/Product |

