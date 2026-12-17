# Dream covers steering and lands in the harness

**Date:** 2026-12-17
**Who decided:** mine (steering too, only repeated patterns, hooks and settings as a home)

## Context

Dream (`2026-12-17-logbook-and-dream-skills.md`) looked only for corrections and turned each kept lesson into a rule. Much of what people repeat to the agent is steering, not pushback: "run the tests first", "show me a visual", "check X before Y". And some lessons a rule can't enforce.

## Decision

- Dream spots corrections and steering: instructions about how to work that the user gives again and again. Product calls and one-off feature asks stay out.
- Only meaningful patterns reach the page: seen in two or more sessions, and they would change how the agent works. One-offs and single-session taste are dropped.
- A kept lesson lands in the harness: a hook or permission in the project's `.claude/settings.json` when a rule can't make it happen, else a topic skill, else the project's part of `AGENTS.md`. A hook card always needs the owner; it warns or stops, never deletes or reaches the network.

## Why

Steering repeated across sessions costs the owner as much as corrections do. Landing every single correction would bloat the rules; the repeat bar keeps them lean. A step that must always happen is surer as a hook than as a line the agent may skip.

## Alternatives

Corrections only (misses most of what the owner repeats). Every lesson onto the page (too much to judge, rules grow). Rules only (no enforcement for steps that must always run).

## What it means

The page shows each lesson's kind and home. Privacy rules are unchanged. How it works: `docs/how-it-works/dream.md`.
