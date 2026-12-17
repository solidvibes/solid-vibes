---
name: logbook
description: Show what Claude Code did on this computer, as numbers over time on a local page: your time, Claude's time, helpers, pull requests and cost. Use when someone says "logbook", "show my logbook", "how much did Claude do", "how much did the AI work", "my time vs Claude's time", "how many hours did Claude work this week", "what did Claude cost me" or "how much time did it save me".
---

# Logbook

Shows what Claude Code did on this computer. The `solidvibes logbook` command reads Claude Code's transcripts into its own store, prints a summary and serves a page on this computer only. This skill runs it, points to the page and says the main numbers in plain words. Works from any folder; no Factory contract needed. Claude Code only: other agents keep no transcripts it reads.

How you talk to the user:
- Plain words, outcomes only. Say what you are about to do before you do it.
- Short: the link, then a few lines of numbers.

The `solidvibes` command: in Claude Code the plugin puts it on the path; elsewhere it is `bin/solidvibes` in the Solid Vibes folder, two levels above this file's folder. How it counts: `docs/how-it-works/logbook.md` there.

## Never

- Never print, quote or summarise the user's prompts. They show only on the live page.
- Never read or change the store (`~/.solidvibes/logbook/`) or the transcripts yourself. The command does all of it.
- Never share the page's address anywhere else: it holds the user's prompts. For a page to share, offer `--html` (numbers only).

## 1. Run

Say "I'll update your logbook and open its page. It reads Claude Code's history on this computer; nothing leaves it."

Run `solidvibes logbook` in the background: it keeps serving the page until stopped. Read its first lines:

- `Logbook updated …`: what it read.
- `Kept: <n> sessions since <date>, …`: how far back the history goes. `Last 7 days:` Claude's clock time, agent time (`with helpers`), your time and the cost at API prices.
- `Logbook at http://127.0.0.1:<port>/<token>/`: the page; it also opens in the browser.

Plain failures, said as they are:
- Node missing or too old: say it needs Node.js 22 or newer, from nodejs.org or `brew install node`, then stop.
- "No Claude Code sessions found": nothing to show yet; stop.
- "Another logbook is updating": wait a moment and run it once more.

The user asks for a file to share instead: `solidvibes logbook --html <file>`, which writes a numbers-only page and exits. Say it holds no prompts.

## 2. Sum up

Give the link and say it shows this week, 30 days or all history, per project. Then four lines from `Last 7 days`:

| Line | Say |
|---|---|
| Your time | How long you spent typing and reading before each prompt. |
| Claude's clock time | How long Claude worked in the main sessions. |
| Agent time | Clock time plus each helper agent's own working time; helpers running at once each count. |
| The ratio | Hours of Claude per hour of yours: agent time divided by your time, to one decimal ("6.2 hours of Claude for every hour of yours"). |

Add the cost line as it is printed, and say it is at API list prices, not what a subscription charges. No time of yours in the week: leave the ratio out and say why.

## 3. How far back

Claude Code deletes transcripts after 30 days unless its `cleanupPeriodDays` setting says more. The logbook keeps what it has read, but it can't read what was already deleted. When the `since` date is less than 35 days ago, add one line: history starts there because Claude Code keeps 30 days by default; to keep more, set `cleanupPeriodDays` (for example `365`) in Claude Code's user settings file, and run the logbook at least once a month. Offer to set it; change the setting only on a yes.

The page keeps serving until the background run is stopped or the session ends. Its numbers don't change; run the logbook again for new ones.
