---
name: implement-batch
description: Execute a defined batch of implementation-ready coding tasks, tickets, or specifications in dependency order, respecting repository conventions, architecture, scope, and testing requirements. Use when asked to implement multiple assigned tasks or an approved implementation batch; not for planning, issue authoring, exploratory audits, or ambiguous feature design.
---

Read `.claude/skills/implement-batch/SKILL.md` and follow it, with `.claude/skills/implement-batch/references/flowbase.md`, which maps it onto `docs/agents-workflow.md` and wins where they differ. The batch is the one in the developer's request. Codex and Claude Code share that one copy; where it names the `ci-triage` subagent, run `node scripts/ci-failures.mjs --pr <number>` yourself.
