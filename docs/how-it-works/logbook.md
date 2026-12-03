# Logbook

**Status:** Planned. The reader, the store and the command's summary lines are built and tested here; the page, the local server and `--html` are not built yet.

> What Claude Code did on this computer, as numbers over time. It reads Claude Code's transcripts into its own store, which keeps the history after Claude Code cleans up old sessions. Needs Node.js 22+ (`docs/decisions/2026-12-03-logbook-needs-node.md`).

```
solidvibes logbook [--rebuild] [--html <file>]
```

Each run updates the store, then prints what it read and a summary:

```
Logbook updated in 0.4 s: 3 transcripts had 412 new lines (0 unreadable).
Kept: 214 sessions since 1 Aug 2026, 1,830 of your prompts. Last 7 days: 31 h Claude, 6 h you, $412 at API prices.
```

The first run says it reads all of Claude Code's history once. With no transcripts and nothing stored it says so and exits 0. Without Node, or with Node older than 22, it prints one line naming what it found and exits 1. A second run while one is updating says "Another logbook is updating; try again in a moment." and exits 1.

## Sources

- Root: `$CLAUDE_CONFIG_DIR/projects` when set, else `~/.claude/projects`. Read only; nothing is written under it.
- Main transcript: `<root>/<folder>/<session>.jsonl`. Helper transcript: `<root>/<folder>/<session>/subagents/*.jsonl`. Anything else is ignored, and so is a session id outside `[A-Za-z0-9_-]{1,100}`.
- Files are read in sorted order (folders, then sessions, main before helpers), so the same message is counted in the same place on every machine and run.

## Store

`~/.solidvibes/logbook/`, folders 700 and files 600, checked on every run. Every file is written to a temp file, synced and renamed.

| File | Holds |
|---|---|
| `state.json` | `{"version":1,"parser":1}` |
| `sessions/<id>.json` | the session's project name and one part per transcript file: its read state (inode, size, offset, last timestamp, PR/merge/plan commands waiting for a result, message ids counted) and its counts and tokens per model |
| `prompts/<id>.jsonl` | the prompts you typed, one `{"uuid","t","text"}` per line |
| `days.jsonl` | one line per local day, derived from the sessions and rewritten each run |
| `lock` | the pid of the run that is updating, only while it updates |

No paths from inside the work, no file contents, no Claude replies and no tool output are stored. The only paths are the transcript paths that key each part.

A newer store than the code understands stops the run with a plain error and writes nothing. A higher `parser` number in the code rereads every transcript once, by itself, and says so.

The lock is released right after the update, also on Ctrl+C. A lock whose pid no longer exists is taken over.

## Reading only what is new

- Each part keeps the byte offset it has read to. A run reads from there to the end in 1 MiB chunks, complete lines only, so a line of any length is read whole and a half-written last line waits for the next run.
- A file whose inode changed, that got smaller, or whose byte before the offset is no longer a newline was rewritten: its part is replaced and it is read from the start. Other parts stay.
- A transcript that is gone keeps its part, counts and prompts.
- Usage is counted once per message id across the whole store, including parts of gone transcripts.
- Resumed sessions copy earlier entries with the earlier session's id; those copies are skipped.
- An unparsable line counts as unreadable (a number, never its content) and reading goes on.

## What is counted

The prototype's rules, with three fixed:

- **Pull requests opened:** a `gh pr create` whose result says `created` with a URL (`toolUseResult.gitOperation.pr`), or, in older transcripts, a result with a pull request URL, no error and no "already exists".
- **Pull requests merged:** a `gh pr merge` without `--auto` whose result says `merged`, or, in older transcripts, a result with no error that is not a "running in background" notice.
- **Plan files created:** a `Write` to `docs/plans/<name>.md` whose result is a new file. Overwrites, edits and moves don't count.

Not seen: commands run in the background (their result is only a notice), and pull requests or merges made outside `gh` (the web, other tools).

A result can come in a later run than its command; the command waits in its part until then. Helpers count steps, review and verify skills, plans, pull requests, merges and commits; their time and prompts don't count.

Working time: a gap of more than 5 minutes ends a stretch. "Your time" before each typed prompt is the gap since the previous entry, at most 10 minutes. A session counts on the local day it started.

## Your prompts

A typed prompt is what counts as "typed": not meta, not a helper, not an interrupt, not a system message, plus slash commands (stored as `/name args`) and prompts typed while Claude works (`queued_command` attachments in prompt mode). Images and tool results are not stored.

Prompts are appended once per entry `uuid` and never rewritten or deleted, not by `--rebuild` either. They are never printed in the terminal, an error or a log.

## `--rebuild`

Rereads every transcript that still exists from the start. Parts of transcripts that are gone stay as they were, counted by the rules of the version that read them, and the run says how many sessions that is. Prompts are offered again and the uuid check keeps one copy.

## Cost

`lib/logbook/prices.json` holds dated list prices per million tokens. Cost is computed from stored tokens whenever it is shown, never stored, so a price update reprices all history. A model without a price costs 0 and is named.
