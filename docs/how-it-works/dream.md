# Dream

**Status:** Built.

> Where you keep correcting and steering the AI, the meaningful patterns become part of your project's harness. You judge each one on a page first.

## Intent

People correct and steer Claude in every project: "no, not like that", but also "run the tests first", "show me a visual", "make it shorter". Most of it stays in one session, so the same mistake and the same nudge come back. Dream finds the patterns that repeat across sessions and lands the meaningful ones in the project's harness. Not everything becomes a rule.

## How it works

- Started by name: "dream". Landing is "land the dream", in the same session or a fresh one. No schedule.
- Claude Code only. Reads, since the last dream (the first one: the last 30 days):
  - the user's own typed messages in Claude Code's transcripts (`$CLAUDE_CONFIG_DIR/projects`, else the `projects` folder in Claude Code's config folder), pre-extracted by `skills/dream/extract-messages.mjs` into local chunk files. Pasted content, shell lines, commands, system reminders, the page or comment a message was sent from, and sub-agent turns are left out;
  - Claude Code's memory notes changed since then, for the repos read.
- Reads only the repos in the log's `repos:` line. The first time, with several repos, it asks which (`--list-repos` counts sessions per repo, never text). Other busy repos show on the page as "also active".
- Spots two kinds of message with one sub-agent per chunk:
  - corrections: pushback on what the agent did;
  - steering: an instruction about how to work that the user gives again and again ("run the tests first", "check X before Y", an approval with the same condition attached). Product calls and one-off feature asks stay out.
- Groups the same lesson across projects and keeps only the meaningful ones: seen in two or more sessions, and it would change how the agent works. One-offs and taste for a single session are dropped. So are lessons the project's rules already cover (its contract's `rules`, `AGENTS.md`, `CLAUDE.md`, its skills folders) and lessons the user said "never" to.
- Shows one private page (the `visual` skill): a numbered card per lesson with its kind, a quote, how often, which projects, the file it would land in and the change as written. Only real judgement calls say "Needs you".
- The user answers on the page (keep, another home, skip, never, a comment) where the page can store answers, or in chat by number.
- "Land the dream" writes each kept lesson into the project's harness, never into generated blocks: one worktree, one commit and one pull request per repo. Merging goes through `release`. The home, first that fits:
  - a hook or permission in the project's `.claude/settings.json`, when a rule can't make it happen and a check can ("always run the checks before committing"). Always a "Needs you" card; it warns or stops, never deletes or reaches the network;
  - the topic skill whose description covers it;
  - the project's own part of `AGENTS.md` (or `CLAUDE.md` when that is all it has).
- Needs Node.js for the extract script, which uses only Node's built-ins and never the network. The CLI stays bash.

## What stays where

| Where | Holds |
|---|---|
| `~/.solidvibes/dream/log.md` | the last landed dream, the repos to read, the page waiting for answers, the "never" lessons |
| `~/.solidvibes/dream/messages/` | the extracted messages, rewritten each dream |
| the private page | quotes and lessons, for the user only |
| the project repo | only the rewritten, generic rule, skill line, hook or setting |

The folder is 700 and its files 600. The script refuses an `--out` folder inside a git repo that does not ignore it.

Claude Code deletes transcripts after 30 days unless `cleanupPeriodDays` says more. An unanswered page loses nothing: `last:` moves only when a dream lands, so the next dream reads the same span again, as long as Claude Code still keeps it.

## Do / Don't

- Quotes, project names, people and paths never go into a repo, commit or pull request.
- Lands only in repos the user picked, never in Solid Vibes itself.
- No landing before the user says they are done reviewing.
