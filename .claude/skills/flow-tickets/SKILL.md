---
name: flow-tickets
description: Write or update FLOW Jira tickets for new Flowbase functionality - research, mockups, plan-then-confirm, batches, links. Use whenever asked to create, plan or update Jira tickets for features.
argument-hint: <features to ticket>
---

Ticket-authoring task for: $ARGUMENTS

The rules are in [authoring.md](authoring.md) in this folder (`.claude/skills/flow-tickets/authoring.md`). Read it in full first, plus `docs/agents-workflow.md` §1 (Jira site, project, accountId) and §3 (hard rules); this skill only sequences the steps.

1. **Research** (authoring §2): search FLOW for duplicates, overlap and conflicts; read the code, tests and `docs/features/<area>.md` the features touch. Verify every path you will cite.
2. **Mockups** (authoring §1 step 2): one per new or changed screen, panel, dialog or UI state, with invented data. Share them with the plan (as an artifact or images); never commit them.
3. **Plan message, then stop** (authoring §1 step 3): tickets to create and to update, scope per ticket, proposed links, batches with order, conflicting tickets with proposed changes, numbered clarifying questions with options and a recommendation, and the Developer Questions per ticket. Wait for the developer's confirmation.
4. **Write** (authoring §3–§6): create or update the confirmed items with the authoring §4 template, `batch-<slug>` labels and `Batch:` lines; attach approved mockup PNGs; apply confirmed changes to conflicting tickets; link per authoring §6.
5. **Report**: keys created or updated, batches, final link graph, open Qs.
