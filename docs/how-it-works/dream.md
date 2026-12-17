# Dream

**Status:** Built.

> Your repeated corrections become rules your projects follow. You judge each one on a page first.

## Intent

People correct Claude in every project. Most corrections stay in one session, so the same mistake comes back. Dream turns the repeated ones into rules in the project's own rule files.

## How it works

- Started by name: "dream". Landing is "land the dream", in the same session or a fresh one. No schedule.
- Claude Code only. Reads, since the last dream (the first one: the last 30 days):
  - the user's own typed messages in Claude Code's transcripts (`$CLAUDE_CONFIG_DIR/projects`, else the `projects` folder in Claude Code's config folder), pre-extracted by `skills/dream/extract-messages.mjs` into local chunk files. Pasted content, shell lines, commands, system reminders, the page or comment a message was sent from, and sub-agent turns are left out;
  - Claude Code's memory notes changed since then, for the repos read.
- Reads only the repos in the log's `repos:` line. The first time, with several repos, it asks which (`--list-repos` counts sessions per repo, never text). Other busy repos show on the page as "also active".
- Spots corrections with one sub-agent per chunk, groups the same lesson across projects, and drops lessons the project's rules already cover (its contract's `rules`, `AGENTS.md`, `CLAUDE.md`, its skills folders) and lessons the user said "never" to.
- Shows one private page (the `visual` skill): a numbered card per lesson with a quote, how often, which projects, the file it would land in and the rule as written. Only real judgement calls say "Needs you".
- The user answers on the page (keep, another home, skip, never, a comment) where the page can store answers, or in chat by number.
- "Land the dream" writes each kept rule into its project's topic skill or its own part of `AGENTS.md`, never into generated blocks: one worktree, one commit and one pull request per repo. Merging goes through `release`.
- Needs Node.js for the extract script, which uses only Node's built-ins and never the network. The CLI stays bash.

## What stays where

| Where | Holds |
|---|---|
| `~/.solidvibes/dream/log.md` | the last landed dream, the repos to read, the page waiting for answers, the "never" lessons |
| `~/.solidvibes/dream/messages/` | the extracted messages, rewritten each dream |
| the private page | quotes and lessons, for the user only |
| the project repo | only the rewritten, generic rule |

The folder is 700 and its files 600. The script refuses an `--out` folder inside a git repo that does not ignore it.

Claude Code deletes transcripts after 30 days unless `cleanupPeriodDays` says more. An unanswered page loses nothing: `last:` moves only when a dream lands, so the next dream reads the same span again, as long as Claude Code still keeps it.

## Do / Don't

- Quotes, project names, people and paths never go into a repo, commit or pull request.
- Lands only in repos the user picked, never in Solid Vibes itself.
- No landing before the user says they are done reviewing.
