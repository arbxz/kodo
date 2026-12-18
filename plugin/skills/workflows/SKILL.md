---
name: workflows
description: Track the user's workflow skills on Kodo's board. Use alongside ship (the idea-to-production pipeline and its phases), deep-refactor, test-refactor and doc-refactor (audit, then ticket train), and humanizer, whenever one of them runs in a folder Kodo tracks, so its phases, findings and tickets live in Kodo, not only in files.
---

# Kodo with the user's workflow skills

The user runs a few workflow skills from other plugins: ship, deep-refactor (with test-refactor and doc-refactor), and humanizer. Each has its own process and its own files. This skill does not change their process. It only mirrors what they produce onto Kodo's board, so the user sees the work in one place and any other tool can pick it up from Kodo's brief.

Follow the `kodo` skill as usual. Call `project_for_folder` and `get_brief` first. If the folder isn't in a Kodo project, offer `add_project` once and skip the rest of this skill if the user declines.

## ship (idea → production pipeline)

- **One epic per pipeline run.** `create_epic` "Ship: <project or version>". Its summary is the positioning line from `POSITIONING.md`.
- **One ticket per phase the run will cover**, created up front in phase order:
  - Research
  - Spec
  - Build
  - QA
  - Fix
  - Prod-prep
  - Provision
  - Deploy
  - Monitor

  Put each in the epic. Each phase is `blocks` the next (`link_tickets`), so the board shows the order.
- **Move with the gates.** When a phase starts, move its ticket to the in-progress column. When `/ship:gate` passes, move it to the last column and `add_ticket_note` with the gate result and the commit it bound to. A gate that prints BLOCKED stays in progress, with a note listing the reasons.
- **Owner sign-offs are the user's.** When a gate waits on an owner sign-off, set `needs_you: true` on that phase's ticket and add a todo with `add_todo` ("Sign off <phase> for <project>", project set). Clear both once the sign-off is recorded.
- **Findings from expert QA.** Each critical or major finding the triage keeps becomes a ticket under the epic, high priority for critical. Minor ones go in one note on the QA ticket.
- `.ship/state.yml` stays the pipeline's source of truth. Kodo mirrors it and never overrides it.

## deep-refactor, test-refactor, doc-refactor (audit → report → ticket → drain)

- **Report.** When the report is written, `create_epic` "Refactor: <area or date>". Its summary links the report file.
- **Ticket.** Each car of the sequenced train becomes a Kodo ticket in the epic:
  - Use the train's title as the ticket title.
  - The body is the ticket the skill wrote: preserved behavior, scope, commands, STOP conditions.
  - Give it the repo and the branch it will use.
  - Link cars in train order with `blocks`, so the last column refuses a car whose predecessor isn't done.
  - Defects get high priority.
  - Rejected and "deliberate, do not fix" candidates get no ticket. List them in one note on the epic's first ticket, so the next audit doesn't relitigate them.
- **Drain.** Move each car's ticket as its PR moves: in progress at branch, review when the PR opens, done when it merges green. If a car's claim no longer holds (drift, a new pin), `add_ticket_note` the finding before implementing, as the skill requires.
- **Work found mid-phase** that the skill says to file becomes a Kodo ticket in the same epic, not only a line in the report.

## humanizer

Humanizer rewrites prose. There is nothing to track for a one-off rewrite. When it runs as part of a ticket's work, such as docs or a release note, add one `add_ticket_note` on that ticket saying what was rewritten.

## Rules

- These skills come from their own plugins. If one isn't installed, say so and carry on with plain Kodo tracking.
- Never put secrets, tokens or personal details from reports, state files or findings into tickets or notes.
- Don't duplicate long documents into tickets. Link the file path and keep the ticket body to what someone needs to do the work.
