# Flowbase agent instructions

`docs/agents-workflow.md` is the single source of truth for implementing Jira tickets, creating or updating Jira items, branches, PRs, and testing. Read it in full before you implement a ticket, change the repo or touch Jira, and follow it exactly. A question you can answer without doing any of those needs no read. Do not add workflow rules to this file; change that document instead.

To write Jira tickets, use the `flow-tickets` skill (`.claude/skills/flow-tickets/`, `.agents/skills/flow-tickets/` for Codex).
