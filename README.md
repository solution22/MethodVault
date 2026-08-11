# Method Vault — Claude Planning Starter

This pack gives Claude Code the persistent project context required to plan and later build Method Vault with multiple specialist agents.

## Where to put these files

Copy **the contents of this folder** into the root of the Method Vault Git repository. `CLAUDE.md` must sit beside the repository's `package.json`, `README.md` and `.git` directory—not inside `docs`.

```text
method-vault/
├── .git/
├── .claude/
│   ├── agents/
│   └── rules/
├── docs/
│   ├── decisions/
│   └── prompts/
├── CLAUDE.md
└── README.md                 # existing project README, if present
```

If the repository already has a `CLAUDE.md`, merge this pack's instructions into it rather than overwriting existing project instructions.

## Start Claude Code

From the repository root:

```bash
CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1 claude
```

Then tell Claude:

```text
Read CLAUDE.md and every document it marks as required. Then execute docs/prompts/KICKOFF.md. Use an agent team if available. This is planning phase only: do not implement application code until I approve the integrated plan.
```

## Expected first outcome

Claude should inspect the repository, coordinate Security, Backend, Frontend and QA specialists, cross-review their findings, update planning documents where appropriate and stop for approval before implementation.

