---
name: flowbase-issues
description: Write or update FLOW issues in Linear for new Flowbase functionality - research, every question asked before filing, requested mockups or prototypes, PNG screens on each UI issue, batches, relations. Use whenever asked to create, plan or update FLOW issues for features.
argument-hint: <features to file as issues>
---

Issue-authoring task for: $ARGUMENTS

The rules are in [authoring.md](authoring.md) in this folder (`.claude/skills/flowbase-issues/authoring.md`). Read it in full first, plus `docs/agents-workflow.md` §1 (Linear workspace, team, the developer's Linear user) and §3 (hard rules); this skill only sequences the steps.

1. **Research** (authoring §2): search the FLOW team's issues in Linear for duplicates, overlap and conflicts; read the code, tests and `docs/features/<area>.md` the features touch. Verify every path you will cite.
2. **Mockups and prototypes, only if asked** (authoring §1 step 2): a mockup is a static PNG screenshot of the UI; a prototype is a live, interactive page. Make one only for the items the developer asked to see one for, with invented data, and none otherwise. Share them with the plan; never commit them.
3. **Plan message with every question, then stop** (authoring §1 step 3, §5): issues to create and to update, scope per issue, proposed relations, batches with order, conflicting issues with proposed changes, the screens you will attach as PNGs, and every question the issues raise, numbered, with options and a recommendation. Wait for the developer's answers and confirmation.
4. **Write** (authoring §3–§6): create or update the confirmed items with the authoring §4 template (no questions section: answers go into Requirements), `batch-<slug>` labels and `Batch:` lines, and the `manual-task` label on developer-only issues; attach the PNG screens to each UI issue (authoring §4.1); apply confirmed changes to conflicting issues; add relations per authoring §6.
5. **Report**: keys created or updated, batches, final relation graph, and the PNGs attached to each.
