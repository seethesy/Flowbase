# Authoring skills in Flowbase

Where new or rebuilt skills go in this repository, and what goes in them. Where this differs from SKILL.md, this wins.

## Layout

- The skill: `.claude/skills/<name>/SKILL.md`, with `references/` for supporting files. Keep the body generic; put rules that only hold in Flowbase in `references/flowbase.md` (or, for `create-issues`, `references/workspace.md`) and add one line under the title pointing to it, as the other skills do.
- The Codex copy: `.agents/skills/<name>/SKILL.md` holds only the same `name` and `description` frontmatter and one paragraph telling Codex to read and follow the `.claude/skills/<name>/` copy (and naming the Codex stand-in for anything Claude-only, such as `node scripts/ci-failures.mjs` for the `ci-triage` subagent). Both agents share one copy of the content, so the two never drift. Update both files together when the name or description changes.
- List the skill, one line, in both `CLAUDE.md` and `AGENTS.md`. Those files only list skills; workflow rules go in `docs/agents-workflow.md`, never in them or in a skill that only one task reads.

## Content

- Don't copy rules from `docs/agents-workflow.md` into a skill; point to the section (`§4.6`). Copies drift.
- The repository is public (ADR-27): no secrets, real business data, client or contact details, or private URLs in a skill.
- A skill that tells the developer to do something by hand gives Windows PowerShell steps and says exactly where each runs.

## Delivery

A skill change is a repository change: branch, `npm run verify` and PR per `docs/agents-workflow.md` §4. It changes nothing a user of the app sees, so it adds no changelog file (§4.3). Removing or renaming a skill means fixing every link to it first: `grep -rn "<old-name>" --exclude-dir=node_modules .`.
