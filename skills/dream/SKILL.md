---
name: dream
description: Find where you keep correcting and steering Claude, and make the meaningful patterns part of your project's harness. Reads your own messages in Claude Code since the last dream, finds the corrections and the instructions you keep repeating, keeps only the patterns that come back across sessions, shows them on a page you judge, and lands the ones you keep as project rules, topic skills, or a hook or setting. Use when someone says "dream", "let's dream", "dream on my corrections", "learn from my corrections", "what do I keep correcting", "what do I keep telling Claude", "what do I keep steering", "stop making me repeat myself", or "land the dream".
---

# Dream

Turns what you keep telling Claude into the project's harness. It reads only what you typed in Claude Code and finds two kinds of pattern: corrections (pushback on what the agent did) and steering (the same instruction or nudge given again and again). It keeps only the patterns that come back across sessions and would change how the agent works, drops what your rules already say, and shows the rest on a page. You judge each lesson; the kept ones land as a rule, a topic skill, or a hook or setting. Claude Code only: other agents keep no transcripts it can read.

How you talk to the user:
- Plain words, outcomes only. Say what you are about to do before you do it.
- Short. One line per lesson in chat; the page holds the detail.
- How this agent asks and shows pages: `.solidvibes/agents.md`.

What it does lives in `docs/how-it-works/dream.md` in the Solid Vibes folder.

## Privacy

- Your messages are read here. Quotes, project names, people and paths stay on this computer (`~/.solidvibes/dream/`) and on the private page. Only the rewritten, generic rule goes into a repo, a commit or a pull request.
- `~/.solidvibes/dream/` is yours only: folder 700, files 600. Never copy message text anywhere else.
- No quote on the page that names a person, an email, an address or a secret.

## Never

- Never land before the user said they are done reviewing, on the page or in chat. Then a card with no answer lands as shown.
- Never write inside `solidvibes:begin`/`solidvibes:end` markers or a file headed `solidvibes:generated`.
- Never land in Solid Vibes itself or in a repo the user did not pick.
- Never work in a project's main checkout: one worktree and one branch per repo.
- Never merge. Landing ends at pull requests; merging goes through `release`.

## Two halves

- **Dream** (steps 1–5): ends at the page.
- **Land** (steps 6–7): "land the dream", in this session or a fresh one. Reads the answers from the page or the chat.

## The log

`~/.solidvibes/dream/log.md`, one per user:

```
# Dream log
last: 2026-11-08T20:40:00Z
repos: shop-app, shop-website
pending: 2026-11-15T18:00:00Z <page link>

## Never
- 2026-11-08 · <one-line lesson>
```

`last:` moves only when a dream lands, so an unanswered page loses nothing.

## Steps

1. **Gather.**
   - Read the log (missing: first dream). Note the time as `ran`: `date -u +%Y-%m-%dT%H:%M:%SZ`.
   - The script is `extract-messages.mjs` in this skill's folder and needs Node.js. Without `node`, say so, say it installs from nodejs.org or with `brew install node`, and stop.
   - No `repos:` line: run `node <script> --list-repos` (with `--since <last:>` when there is one). It prints `repo: <name> <n> sessions`, no text. One repo: use it. Several: ask which to read, the current repo and the busiest first, and write the answer as `repos:` (folder names, comma-separated).
   - Run `node <script> --repos <repos:> [--since <last:>]` (first dream: no `--since`, the last 30 days). It writes chunk files to `~/.solidvibes/dream/messages/` and prints counts, the chunk paths, `memory: <file>` for memory notes changed since then, the oldest session file's date and `left out: <repo> <n> sessions` for other repos. Never message text.
   - Oldest session file newer than `last:`: say Claude Code already deleted the messages before that date (it keeps 30 days unless `cleanupPeriodDays` in its settings says more), and go on.
   - Nothing new: say so, set `last:` to `ran`, stop. No page.
2. **Spot.** One sub-agent per chunk file (the cheaper model), started together. Each gets the chunk path and this brief: find two kinds of message.
   - **Corrections** of the agent: pushback, "again", "stop", "why did you", "always/never", "no, ...", "I told you", undoing what was done.
   - **Steering**: an instruction about how to work, not what to build, that could apply in any session: "run the tests first", "show me a visual", "make it shorter", "check X before Y", a process step asked for, an approval with a condition attached ("ok, but first ...").
   Not product calls, one-off feature asks or plain approvals. For an unclear one, read what the agent said just before, from the session file named above it (`~` is `$HOME`): `grep -F '"type":"assistant"' <file> | jq -r 'select(.timestamp < "<ts>") | .message.content[]? | select(.type=="text") | .text' | tail -c 1500`. Return per message: kind (correction or steering), quote (at most 200 characters), project, session file, date, what went wrong or what was asked, the lesson in one line. No other text. The main thread reads the memory notes itself. A sub-agent that fails: run it again. No sub-agents: read the chunks one by one.
3. **Group and check.**
   - Merge the same lesson across chunks, notes and projects, corrections and steering together. "How often" counts distinct sessions (plus notes), not messages; list the projects.
   - Keep only the meaningful ones: seen in at least two sessions (or a memory note plus one session), and it would change how the agent works next time. Drop one-offs, taste for a single session, and steering that only fits one task. Count the dropped ones for the hero; don't list them.
   - Drop a lesson whose meaning is in the log's `## Never` list.
   - Drop one already covered. Per repo, search its rule files: the `rules` line of `## Factory` in its `AGENTS.md` (its `.solidvibes/factory-contract.md` says the format), its `AGENTS.md`, `CLAUDE.md` and its skills folders (`git -C <repo> grep -i <words> -- AGENTS.md CLAUDE.md .agents/skills .claude/skills`). Read the matching section. Keep the covered ones for a folded list, with where each lives.
4. **Propose a home in the harness.** One repo per lesson, by default the one it was seen in; seen in several, one card per repo, or ask (a "Needs you" card). Write the change as it would land: generic, in the file's voice, no project names, people, paths or quotes. Name the exact file, first that fits:
   - **Hook or setting**, when a rule can't make it happen and a check can: a step that must always run at a fixed moment ("always run the checks before committing", "never touch `.env`"). A hook or permission in the project's `.claude/settings.json`, shown on the card as the exact entry and what it runs or blocks. Hooks warn or stop with a plain message; never one that deletes or reaches the network. Always "Needs you".
   - **Topic skill** whose description covers the lesson: `.agents/skills/<name>/SKILL.md`, or `.claude/skills/<name>/SKILL.md` per the contract's `rules`.
   - **Rule**: the project's own part of `AGENTS.md` (a `## Working style` section or similar, outside the generated blocks); a project with only `CLAUDE.md`: that file.
5. **Page.** Make it with the `visual` skill: a private page only the user sees (`.solidvibes/agents.md` says how; with Claude Code an Artifact that can store answers when the host offers it). Make every call you can and mark a card "Needs you" only for a real judgement (an unclear home, a lesson that pulls against another).
   - Hero with counts: lessons (corrections, steering), decided, need you, covered, skipped as one-offs, repos and sessions read. A bar chart of how often.
   - One numbered card per lesson: title, kind (correction or steering), one quote, how often, projects, the file it lands in (rule, skill, hook or setting), the text or entry, why it needs the user (only on those), and Keep / Other home / Skip / Never with a comment box. Where the page can store answers, a click saves `verdicts/<id>` `{pick, home, note, at}` and "I'm done reviewing" saves `meta/review` `{done: true}`.
   - A folded list of the covered ones. An "Also active" line for `left out` repos with five or more sessions, asking whether to add them to `repos:`.
   - Write `pending: <ran> <page link>` into the log. In a project with `.solidvibes/handover.md`, put `- land the dream: <page link>` first under `## Next`.
   - Say they can answer on the page or here by number (`ok`, `3: other file`, `5: never`), then stop.
6. **Land.** Read `pending:` for the page and the answers: from the page's stored answers when it has them, then any in chat, which win. A card with no answer lands as proposed; `skip` drops it; `never` drops it and goes to the log; another home lands where the user said; a note rewords the rule or moves it. Reword the rules first, then per repo with lessons, with `<tag>` = `<YYYY-MM-DD>-<HHMM>`:
   - `git -C <repo> fetch`, then a worktree off the default branch: `git -C <repo> worktree add <repo>.dream-<tag> -b dream/<tag> origin/<default>`.
   - Read that repo's `AGENTS.md`. Write each rule, skill line, hook or setting into the file on its card; a settings file must still parse. Add a line to its changelog when the contract's `docs` line names one. Run the contract's fast `checks`.
   - Read the diff, the commit message and the pull request text against the quotes and project names of other repos.
   - One commit with a generic why ("Harness from repeated corrections and steering"), push the branch, open a pull request. No GitHub remote: leave the commit on the branch and say where it is.
   - Remove the worktree with `git -C <repo> worktree remove <repo>.dream-<tag>`; the branch stays for the pull request.
7. **Log.** In the log: `last:` set to the `ran` from `pending:`, `pending:` removed, each "never" lesson added under `## Never` with its date. Update the page as landed (the hero says where each lesson went) and take the `land the dream` line out of the handover. Reply with one line per pull request or branch.

## Rules

- The script leaves out pasted blocks, shell blocks, system reminders, the page or comment a message was sent from, and sub-agent turns. If a chunk still shows one, stop and say so; don't go on with it.
- Project = the git repo of a session's folder, so subfolders and worktrees count as one.
- The page and the chunk files hold quotes; the repos never do.
- Not everything becomes a rule. A lesson seen once stays off the page.
