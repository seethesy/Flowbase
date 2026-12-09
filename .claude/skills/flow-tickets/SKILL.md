---
name: flow-tickets
description: Write or update FLOW tickets in Linear for new Flowbase functionality - research, requested mockups, plan-then-confirm, batches, relations. Use whenever asked to create, plan or update FLOW tickets for features.
argument-hint: <features to ticket>
---

Ticket-authoring task for: $ARGUMENTS

The rules are in [authoring.md](authoring.md) in this folder (`.claude/skills/flow-tickets/authoring.md`). Read it in full first, plus `docs/agents-workflow.md` §1 (Linear workspace, team, the developer's Linear user) and §3 (hard rules); this skill only sequences the steps.

1. **Research** (authoring §2): search the FLOW team's issues in Linear for duplicates, overlap and conflicts; read the code, tests and `docs/features/<area>.md` the features touch. Verify every path you will cite.
2. **Mockups, only if asked** (authoring §1 step 2): make a mockup only for the items the developer asked to see one for, with invented data, and none otherwise. Share them with the plan (as an artifact or images); never commit them.
3. **Plan message, then stop** (authoring §1 step 3): tickets to create and to update, scope per ticket, proposed relations, batches with order, conflicting tickets with proposed changes, numbered clarifying questions with options and a recommendation, and the Developer Questions per ticket. Wait for the developer's confirmation.
4. **Write** (authoring §3–§6): create or update the confirmed items with the authoring §4 template, `batch-<slug>` labels and `Batch:` lines; upload approved mockup PNGs, if any, to their issues; apply confirmed changes to conflicting tickets; add relations per authoring §6.
5. **Report**: keys created or updated, batches, final relation graph, open Qs.
