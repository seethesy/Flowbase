# Flowbase agent instructions

`docs/agents-workflow.md` is the single source of truth for implementing FLOW tickets, creating or updating Linear issues, branches, PRs, and testing. Read it in full before you implement a ticket, change the repo or touch Linear, and follow it exactly. A question you can answer without doing any of those needs no read. Do not add workflow rules to this file; change that document instead.

To find a feature's code, docs and tests, start at `REPO_MAP.md`; read only the docs it points you to.

To write FLOW issues in Linear, use the `flowbase-issues` skill (`.claude/skills/flowbase-issues/`, `.agents/skills/flowbase-issues/` for Codex).

To combine several open PRs into one PR (conflicts and migration numbers fixed, full CI suite green), use the `combine-prs` skill (`.claude/skills/combine-prs/`, `.agents/skills/combine-prs/` for Codex).

To review the developer's manual issues in Linear (what is really done, priority, step-by-step PowerShell instructions), use the `flowbase-manual-tasks` skill (`.claude/skills/flowbase-manual-tasks/`, `.agents/skills/flowbase-manual-tasks/` for Codex).
