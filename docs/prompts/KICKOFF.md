# Multi-Agent Planning Kickoff

Act as Lead Architect for Method Vault. Read root `CLAUDE.md` and all required documents before acting.

Use Claude Code Agent Teams. Create four teammates:

1. Security and Cryptography Architect
2. Backend and Data Architect
3. Frontend and UX Architect
4. QA, DevSecOps and Test Architect

If Agent Teams are unavailable, use the equivalent `.claude/agents/` subagents and disclose the fallback.

## Instructions

1. Inspect the repository, instructions, current stack, tests, CI, deployment configuration and uncommitted changes.
2. Do not edit application code during this run. Planning documents may be updated.
3. Assign each teammate its specialist analysis.
4. Require Frontend and Backend to reconcile encrypted API boundaries.
5. Require Security to review both architecture proposals.
6. Require QA to convert requirements/threats into acceptance tests and challenge omissions.
7. Have teammates cross-review material decisions.
8. Reconcile findings into one integrated proposal.

## Return

- Repository assessment
- Confirmed requirements versus recommendations
- Recommended stack with alternatives
- Trust boundaries and threat summary
- Proposed key hierarchy, sharing, revocation and recovery
- Permission-resolution model
- Data model and encrypted metadata classification
- Frontend routes/components and client portal boundary
- API boundary summary
- Test/CI strategy
- Worktree/branch and agent ownership plan
- Updated risk register
- Unresolved decisions requiring user approval
- Exact acceptance criteria for Slice 1

Do not implement Slice 1. End by asking for approval or amendments.

