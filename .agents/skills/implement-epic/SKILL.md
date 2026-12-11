---
name: implement-epic
description: Implement the eligible unfinished coding issues in a Linear project as a coordinated epic. Resolve dependencies, execute independent work in parallel when safe, preserve repository conventions and architecture, verify acceptance criteria, integrate changes, and report incomplete work. Use when asked to implement, execute, or resume a Linear project or epic; not for planning-only requests, single-issue work, audits, or unspecified projects.
---

Read `.claude/skills/implement-epic/SKILL.md` and follow it, with `.claude/skills/implement-epic/references/flowbase.md`, which maps it onto `docs/agents-workflow.md` and wins where they differ. The epic is the Linear project in the developer's request. Codex and Claude Code share that one copy; where it names the `ci-triage` subagent, run `node scripts/ci-failures.mjs --pr <number>` yourself, and run batches one after another instead of in parallel workers.
