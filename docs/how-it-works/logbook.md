# Logbook

**Status:** Built.

> What Claude Code did on this computer, as numbers over time. It reads Claude Code's transcripts into its own store, which keeps the history after Claude Code cleans up old sessions. Needs Node.js 22+ (`docs/decisions/2026-12-03-logbook-needs-node.md`).

```
solidvibes logbook [--rebuild] [--html <file>]
```

Each run updates the store, prints what it read and a summary, then serves the page and opens it in the browser:

```
Logbook updated in 0.4 s: 3 transcripts had 412 new lines (0 unreadable).
Kept: 214 sessions since 1 Aug 2026, 1,830 of your prompts. Last 7 days: 31 h Claude (62 h with helpers), 6 h you, $412 at API prices.
Logbook at http://127.0.0.1:53817/<token>/  (Ctrl+C to stop)
```

The `logbook` skill (`/sv:logbook`, or "how much did Claude do") runs the command in the background, gives the link and sums up the last 7 days: your time, clock time, agent time and agent hours per hour of yours. When the history starts less than 35 days ago it points to Claude Code's `cleanupPeriodDays` setting (30 days by default) and offers to raise it.

The first run says it reads all of Claude Code's history once. With no transcripts and nothing stored it says so and exits 0, with no page. Without Node, or with Node older than 22, it prints one line naming what it found and exits 1. A second run while one is updating says "Another logbook is updating; try again in a moment." and exits 1.

## Sources

- Root: `$CLAUDE_CONFIG_DIR/projects` when set, else `~/.claude/projects`. Read only; nothing is written under it.
- Project icons, read only, when the page is built: the project's folder is the first `cwd` in one of its transcripts still on disk (a worktree path counts as its main folder). Up to 6 folders deep, skipping `node_modules`, `.git`, build output, `Pods`, `example` and the like, it takes an app icon (`AppIcon.appiconset`, Android `ic_launcher.png`, `Icon-192.png`, `apple-touch-icon.png`, `app_icon.png`) closest to 180 px (64 to 512 px), else `favicon.svg`, else `icon.png` or `favicon.png`; at most 256 KB, PNGs square. A file it can't read is skipped, and a folder that is the home folder or above it is not searched. It goes into the live page as a `data:` image, never into the store or `--html`. A project without one gets its initials on a colour.
- Main transcript: `<root>/<folder>/<session>.jsonl`. Helper transcript: `<root>/<folder>/<session>/subagents/*.jsonl`. Anything else is ignored, and so is a session id outside `[A-Za-z0-9_-]{1,100}`.
- Files are read in sorted order (folders, then sessions, main before helpers), so the same message is counted in the same place on every machine and run.

## Store

`~/.solidvibes/logbook/`, folders 700 and files 600, checked on every run. Every file is written to a temp file, synced and renamed.

| File | Holds |
|---|---|
| `state.json` | `{"version":1,"parser":3}` |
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

A result can come in a later run than its command; the command waits in its part until then. Helpers count steps, review and verify skills, plans, pull requests, merges, commits and their own working time; their prompts don't count.

Working time: a gap of more than 5 minutes ends a stretch. "Your time" before each typed prompt is the gap since the previous entry, at most 10 minutes; queue lines and hook attachments, written a moment before the prompt, don't count as the previous entry, and a prompt stamped before the line above it (typed while Claude worked) adds nothing. A session counts on the local day it started.

Two measures of Claude's time:

- **Clock time** (`active`, `claudeSecs`): the main session's stretches only.
- **Agent time** (`agent`, `agentSecs`): clock time plus each helper's own stretches, by the same 5-minute rule, added up. Helpers running at once each count, so 5 helpers for 10 minutes add 50 minutes.

## Your prompts

A typed prompt is what counts as "typed": not meta, not a helper, not an interrupt, not a system message, plus slash commands (stored as `/name args`) and prompts typed while Claude works (`queued_command` attachments in prompt mode). Images and tool results are not stored.

Prompts are appended once per entry `uuid` and never rewritten or deleted, not by `--rebuild` either. They are never printed in the terminal, an error or a log, and never go into `--html`; they show only in the live page's session window.

## `--rebuild`

Rereads every transcript that still exists from the start. Parts of transcripts that are gone stay as they were, counted by the rules of the version that read them, and the run says how many sessions that is. Prompts are offered again and the uuid check keeps one copy.

## Cost

`lib/logbook/prices.json` holds dated list prices per million tokens. Cost is computed from stored tokens whenever it is shown, never stored, so a price update reprices all history. A model without a price costs 0 and is named.

## The page

`lib/logbook/page.html`, built once per run with the data inlined; a reload shows the same data, so run the command again for new numbers. Boards: Overview, Time, Sessions, Hands-off, Cost, Method, Time saved, Projects, each for 7 days, 30 days or all history, and for one project or all.

- The menu has an icon per board; every project shows its app icon or initials badge, the same on every board.
- Sessions shows one week (Monday to Sunday; ← and → go to the nearest week with sessions, and it opens on the last day with sessions): a row per day with each session as a line in its project's colour, overlapping sessions stacked. Picking a day shows it session by session below. The 7 days / 30 days / All switch is hidden there.
- Overview says how many hours Claude worked per hour of yours, by clock time and by agent time. Time's "Four clocks" shows agent time next to clock time, time on the clock and your time.
- Time saved asks how long Claude's work would take you by hand (as long, 2×, 3× or 5×; 2× to start, not remembered, since each run gets a new address) and shows the sum: by hand, minus your time, is saved.

- The fonts (Newsreader and Instrument Sans, `lib/logbook/fonts/`, SIL Open Font License) are inlined as `data:` URLs, so the page loads nothing from outside.
- The Cost board names models without a price and how many messages used them.
- Every session row (Sessions, Time "Longest sessions", Hands-off "Sessions that needed you most", Cost "Most expensive sessions") opens a window with that session's numbers and, on the live page, the prompts you typed in it, fetched only then. Esc or Close shuts it and puts the focus back on the row.

## The local server

- Listens on `127.0.0.1` only, on a port the system picks, until Ctrl+C. The store lock is already released, so another run can update meanwhile.
- Every run makes a new random 64-character token; only `/<token>/` (the page) and `/<token>/prompts/<id>` (one known session's prompts as JSON) answer. Anything else is 404, a method other than GET is 405.
- A request whose `Host` is not `127.0.0.1:<port>` gets 403, so a website can't reach it through a DNS trick.
- Headers: a Content-Security-Policy that allows only the page's own inline code, `data:` fonts and requests back to itself; `Cache-Control: no-store`; `nosniff`; `no-referrer`. No CORS headers.
- Opens the browser with `open` (macOS) or `xdg-open` (Linux), started directly, never through a shell. `SOLIDVIBES_LOGBOOK_NO_OPEN=1` skips it (the tests use it); the link is always printed.

## `--html <file>`

Writes the page to one file (mode 600) and exits, with no server. It holds numbers only, never prompt text, and its policy blocks every request (`connect-src 'none'`); its session window says prompts show only in the live logbook. Prints "Wrote <file> (numbers only, no prompts)."
