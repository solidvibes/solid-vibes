# Solid Vibes

Solid Vibes is a free plugin for Claude Code that makes the AI build the way a careful team would. It is for anyone who builds with AI, whether you have never written code or do it every day.

It also works in Codex and other AI coding agents. Website: [solidvibes.dev](https://solidvibes.dev).

## The method

1. **Make your intentions clear.** What you're building, for whom, and what it must never do. Everything else follows from it.
2. **A picture says 1,000 words.** Say what you want next. Judge the result from screens and diagrams, not code or walls of text.
3. **Let AI check its work.** Simulators, test data and checks, so every piece is verified without you.
4. **Keep everything up to date.** Every decision is checked against your intention and the ones before. Old gives way to new.

## What you do

You talk in plain words. There are no commands to learn.

You come in at three points:

- **Describe** what you want and who it is for.
- **Steer** from pictures: screens, diagrams and side-by-side choices.
- **Check** the result before anything goes live.

The AI does the rest: it asks about the problem first, writes a plan you can read, has a fresh AI review the work, and proves the result runs. Nothing is merged, deployed or published without your go.

## Set it up

You need a computer and Claude Code. Install Claude Code from [code.claude.com](https://code.claude.com/docs/en/overview) and sign in. Type each step below into Claude Code's chat box. If a step feels unfamiliar, tell the AI "do this for me".

1. **Add Solid Vibes.** Type these two lines, one at a time:

   ```
   /plugin marketplace add solidvibes/solid-vibes
   /plugin install sv@solid-vibes
   ```

   When it asks where to install, pick "Install for you", so it is there in every project.

2. **Turn on updates.** Type `/plugin`, open the **Marketplaces** tab, pick `solid-vibes` and choose **Enable auto-update**. New versions then arrive on their own.

3. **Start.** Open an empty folder in Claude Code and say what you want, for example:

   > I'm a dentist and want my patients to book online.

   The AI starts with a conversation about the problem. Then it sets the project up and tells you what it does, including saving your work with git.

Using Codex or another agent? See [Other agents](#other-agents) below.

## What's inside

Twenty-one skills. Each is a short instruction file the AI follows. You start eight by name; the AI picks the other thirteen from what you say.

Workflow skills say when to do what:

| Skill | Started by | What it does |
|---|---|---|
| interview | you | A conversation about the problem, then sets the project up. |
| hello | you, at the start of a session | Picks up where you stopped and says what's next. |
| bye | you, at the end of a session | Writes down where things stand and what was learned. |
| release | you | Merges, deploys and publishes, one step at a time, each on your go. |
| update | you, now and then | Brings tools and packages to their latest and proves the app still works. |
| cleanup | you | Frees disk space: lists what takes space, says what each costs, and deletes only what you pick. |
| logbook | you | Shows what Claude Code did on this computer: your time, Claude's time and the cost, on a local page. |
| dream | you, now and then | Turns the corrections you keep typing into rules: a page of lessons you judge, then a pull request with the ones you keep. |
| design | the AI, on a new app | The look: three directions to pick from, then the brand, the design system, screens and one picture of how it works. |
| brainstorm | the AI | Explores an unclear idea and the choices that are hard to undo. |
| brief | the AI | One small, clear change, from idea to checked result. |
| plan | the AI | A written plan in phases you approve. |
| go | the AI | Builds an approved plan and stops at checked pull requests. |
| review | the AI | A fresh AI reads the change, or the whole project through one lens: security, accessibility, docs, speed or architecture. |
| verify | the AI | Proves the change does what was asked, cheapest check first. |

Craft skills say how to do one thing well, on any stack. The AI uses them inside the steps above:

| Skill | What it does |
|---|---|
| brand | A logo, an app icon and a brand board that shows the look on real things. |
| design-system | Colours for light and dark, type sizes, spacing and the core parts, built for everyone. |
| accessibility | The basics that let everyone use it: contrast, text that grows, screen readers, touch size. |
| security-basics | Keeps the people using it safe: secrets, personal data, sign-in and payments done the safe way. |
| writing | Clear, true words in the app, on the website and in the docs. |
| visual | Pages that explain a change or put a decision to you: big pictures, few words, in your app's look. |

Your project keeps its memory in `docs/`: why it exists, how it works and what was decided, each decision with its date and reason. The AI reads it first and keeps it true.

In Claude Code, a Progress pane beside the chat shows where the project stands and when it needs you; type `/progress` to open it again. [How it works](docs/how-it-works/progress-pane.md).

## What runs on your computer, and what it sends

Nothing in this plugin sends data off your computer. Everything below acts only in a project with `.solidvibes/manifest.json`; anywhere else it does nothing.

- **Hooks.** At session start `hooks/session-start.sh` runs `bin/solidvibes hello --hook`, which trims the handover's Done and prints the handover and status lines into the chat, with a warning when the handover grows too big. Before compaction `hooks/pre-compact.sh` runs `bin/solidvibes handover --snapshot`, which writes the git snapshot into `.solidvibes/handover.md`. On each prompt `hooks/context.sh` runs `bin/solidvibes context --hook`, which asks the AI to suggest a fresh start once the conversation passes 400k tokens, and to ask plainly past 600k. All always exit 0 and never block.
- **Progress pane** (`hooks/progress-pane.tsx`). It reads the project's `AGENTS.md`, plans, `docs/` and `.agents/skills/`, the session's context use and the last answer, and the paths of files the AI just wrote. The only program it starts is `git` (`git log` and `git status`, read-only, limited to those project files). It hooks session start and end, each turn, each tool call (to see which file was written; it never changes or blocks the call) and adds the `/progress` command. What it reads stays in the pane.
- **`bin/solidvibes`.** The bash CLI the skills and hooks call. It reads and writes the project; `install` links skills into `~/.agents/skills` and a helper into `~/.local/bin`.
- **Logbook and dream**, only when you run them. Both read Claude Code's transcripts on this computer and write only under `~/.solidvibes/`. The logbook's page is served on this computer only; dream's page of lessons is private to you, and only the rewritten rules you keep go into your repos. [Logbook](docs/how-it-works/logbook.md), [dream](docs/how-it-works/dream.md).
- **Your sign-ins.** Only `solidvibes run`, the headless mode you start yourself, touches them: its sandbox gets read access to the agent's own folder (`~/.claude` or `~/.codex`), `~/.gitconfig`, `~/.config/git` and `~/.config/gh`, so the agent, `git` and `gh` work inside it. They are never copied, logged or sent anywhere by Solid Vibes. [How it works](docs/how-it-works/headless-run.md).

## Pro

Solid Vibes Pro adds ready-made rules for building Flutter apps with Supabase, and goes deeper than the free basics: layouts for every screen size, a designer's review of each screen, and security checklists per stack. It is a separate, paid plugin. Everything in this repo works without it.

## Contact

[hello@stojanovventures.com](mailto:hello@stojanovventures.com)

---

## For developers

### Other agents

Claude Code finds the `solidvibes` command by itself. For Codex and other agents, ask your AI: "put the `solidvibes` command on my PATH, then run `solidvibes install`". By hand, that is one line in your shell profile, with `<folder>` where you keep Solid Vibes:

```
export PATH="$PATH:<folder>/bin"
```

Then run `solidvibes install`. It links every skill into `~/.agents/skills/`, replaces only its own links and deletes nothing. When a pro pack has the same name as a core skill (`release`), the core skill keeps the name and the pack stays readable by path. Run it again after every update, so new skills get linked; it also names links to skills that no longer exist, for you to remove.

### How a project is set up

Setup writes an `AGENTS.md` into your project. It tells the AI how to handle every request: understand it, size it, pick the skill, say what happens next and wait for your go.

One section of it, the Factory contract, says how the project is built and checked: its test commands, how to run it, and where a human must look (`risk`). The skills read it and never guess your stack. `solidvibes doctor` checks it.

Opinions about tools live in one stack profile, copied into the project as `docs/stack.md`. A `blank` profile ships here; the AI fills in the choices with you. The format: [docs/how-it-works/profile-format.md](docs/how-it-works/profile-format.md).

### The `solidvibes` command

- `solidvibes init [--profile <dir>] [--agents claude,codex,generic] <dir>` sets a project up, or brings it up to date. Never deletes.
- `solidvibes doctor [dir]` checks a project's setup and changes nothing.
- `solidvibes lint <dir>` checks skills and plugin files.
- `solidvibes worktrees [--clean] [path]` lists working copies and removes the finished ones.
- `solidvibes disk [--tsv] [--projects <dir>] [--clean <id>…]` lists what takes space on this computer and deletes only the ids you name. [How it works](docs/how-it-works/cleanup.md).
- `solidvibes logbook [--rebuild] [--html <file>]` shows what Claude Code did on this computer, from a store that keeps history after Claude Code cleans up; needs Node 22+. [How it works](docs/how-it-works/logbook.md).
- `solidvibes run <plan|"task"> [--agent claude|codex|"<cmd>"] [--dry-run]` hands work to an agent in its own sandboxed copy. [How it works](docs/how-it-works/headless-run.md).
- `solidvibes stop <slug>` stops a run.
- `solidvibes install [nono]` links the skills for Codex and other agents, or the sandbox profile. Deletes nothing.
- `solidvibes hello [--full] [--checked] [dir]` prints a project's status at the start of a session: handover, setup, CI, docs.
- `solidvibes update [dir]` prints where a repo stands for the `update` skill. [How it works](docs/how-it-works/update.md).
- `solidvibes handover --snapshot [dir]` saves the git snapshot into `.solidvibes/handover.md`. The Claude Code hook runs it before compaction.
- `solidvibes handover --log [dir]` moves the handover's archived Done lines into the committed `docs/log/`. `go` and `brief` run it with the work.
- `solidvibes statusline --check|--install` reports or installs a status bar for Claude Code. Never replaces yours. [How it works](docs/how-it-works/status-bar.md).

More: [docs/how-it-works/](docs/how-it-works/) and [docs/decisions/](docs/decisions/).

### Security

Found a problem? Please report it privately, not in a public issue. See [SECURITY.md](SECURITY.md).

### License

MIT, by Stojanov Ventures. See [LICENSE](LICENSE).
