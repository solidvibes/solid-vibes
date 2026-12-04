# The logbook is the one command that needs Node

**Date:** 2026-12-03
**Who decided:** agent's (Node 22+, zero npm dependencies, the narrow amendment); approved with the logbook plan

## Context

`solidvibes logbook` reads every Claude Code transcript on the computer into a store that keeps growing, reads only what is new on each run, and serves a page on 127.0.0.1. Transcripts are JSONL with nested JSON and lines over 1 MB. `AGENTS.md` said the CLI is bash only, with no runtime to install.

## Decision

`logbook` needs Node.js 22 or newer. `lib/cli-logbook.sh` stays bash 3.2 safe: it checks for `node` and its major version, prints one plain line when it is missing or too old, and hands over to `lib/logbook/main.mjs`. The logic is Node ESM using only Node's own modules: no npm dependency and no `package.json`. No other command may depend on Node.

## Why

Streaming nested JSON, keeping read state per file and serving a page are not sane or testable in bash 3.2. Node 22 because Node 20 reached end of life in April 2026. Node is often installed already, and `brew install node` is one line.

## Alternatives

- Bash with awk: no JSON parser, no server, no tests worth trusting.
- Bash with jq or python3: neither is on a fresh Mac either; still no server; two runtimes instead of one.
- A compiled binary (Go, Rust): needs a build, a per-platform release and signing that this repo doesn't have.
- Deno or Bun: installed less often than Node, for the same cost of "a runtime".

## What it means

The "Bash for the CLI" invariant in `AGENTS.md` names this one exception. The logbook tests skip without Node on a laptop and fail without it in CI. How the logbook works: `docs/how-it-works/logbook.md`.
