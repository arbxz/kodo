---
name: handoff
description: Write a handoff from Kodo so the work can continue in another AI tool or a fresh session. Brings the project's tickets up to date, then prints Kodo's brief. Use when the user says handoff, hand over, switch tools, or asks for context to paste elsewhere.
disable-model-invocation: true
---

# Handoff

1. Find the project with `project_for_folder` (your working directory), or use the one the user named.
2. Bring Kodo up to date first:
   - Each ticket you worked on this session sits in the right column.
   - Each has an `add_ticket_note` saying what changed, what's left and anything the next agent must know, such as a failing test, a decision and why, or a command to run.
   - Untracked work gets a ticket.
3. Call `get_brief` and print its Markdown in full, in a fenced block the user can copy.
4. In one line, tell the user they can paste it into any tool. In Kodo, **Copy brief** on the project page gives the same text later.
