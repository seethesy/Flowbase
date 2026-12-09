---
name: combine-prs
description: Combine several open Flowbase PRs into one combined (stacked) PR on current main - merge them, fix conflicts, renumber clashing migrations, run the full CI suite and keep fixing until green. Use when asked to combine, stack or bundle open PRs so they merge once.
---

Read `.claude/skills/combine-prs/SKILL.md` and follow it. The PRs to combine are the ones in the developer's request (or every open PR that isn't waiting on something, when they say "all"). Codex and Claude Code share that one copy; where it names the `ci-triage` subagent, run `node scripts/ci-failures.mjs --run <run id>` yourself.
