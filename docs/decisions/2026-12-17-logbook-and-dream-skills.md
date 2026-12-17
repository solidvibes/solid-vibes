# The logbook and dream skills

**Date:** 2026-12-17
**Who decided:** mine (both called by name and routed; dream lands only in the user's projects, through pull requests); agent's (the extract script ships in the skill folder)

## Context

`solidvibes logbook` existed only as a CLI command, and dream only as a private, owner-only skill. Both are useful to anyone using Claude Code. `2026-10-24-skill-names-are-public-api.md` says a new name needs a decision.

## Decision

Two skills, called by name like `cleanup`, each with a routing row:

- `logbook`: a thin skill over `solidvibes logbook`. It runs the command, gives the link and says the main numbers in plain words.
- `dream`: reads the user's own corrections since the last dream, shows the lessons on a private page, and lands the kept ones as rules in the user's projects, one pull request per repo.

Dream's extract script, `skills/dream/extract-messages.mjs`, ships in the skill folder, uses only Node's built-ins, and writes only `~/.solidvibes/dream/`. It is not a CLI command, so the CLI stays bash except for the logbook (`2026-12-03-logbook-needs-node.md`).

## Why

Said by name, both start on purpose; the routing rows catch the plain phrases. Dream reads private words, so it keeps quotes on the computer and the private page, and only rewritten rules reach a repo. Landing through pull requests keeps the owner's go on every change. The script reads Claude Code's JSON transcripts, which bash can't parse safely; Node is already needed for the logbook.

## Alternatives

Dream reading the logbook's stored prompts (longer history, but it ties dream to the logbook store and its rules on what it writes). A `solidvibes dream` CLI command in Node (a second exception to bash). Landing straight on `main` (no review step for the user).

## What it means

Both names are public API. Set-up projects get the routing rows on the next `hello` refresh. How they work: `docs/how-it-works/logbook.md`, `docs/how-it-works/dream.md`.
