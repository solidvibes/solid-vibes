import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../../skills/dream/extract-messages.mjs', import.meta.url))

function tmp() {
  return realpathSync(mkdtempSync(join(tmpdir(), 'dream-')))
}

function repo(ignore = true) {
  const dir = tmp()
  spawnSync('git', ['-C', dir, 'init', '-q'])
  if (ignore) writeFileSync(join(dir, '.gitignore'), '.dream/\n')
  return dir
}

function human(uuid, content, extra = {}) {
  return {
    type: 'user',
    uuid,
    timestamp: '2026-11-05T10:00:00.000Z',
    origin: { kind: 'human' },
    isSidechain: false,
    cwd: '/nowhere',
    message: { role: 'user', content },
    ...extra,
  }
}

function setup(sessions, folder = '-proj') {
  const projects = tmp()
  for (const [name, records] of Object.entries(sessions)) {
    const dir = join(projects, folder)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name + '.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  }
  return projects
}

function node(args, env = {}) {
  return spawnSync('node', [script, ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
}

function run(projects, extra = []) {
  const target = repo()
  const out = join(target, '.dream', 'messages')
  const r = node(['--projects', projects, '--out', out, '--since', '2026-11-01T00:00:00Z', ...extra])
  let text = ''
  try {
    text = readdirSync(out).map((f) => readFileSync(join(out, f), 'utf8')).join('\n')
  } catch {}
  return { r, text, out }
}

test('keeps a human string message and a human text part', () => {
  const { text } = run(setup({ a: [human('1', 'no, keep it a draft'), human('2', [{ type: 'text', text: 'again?' }])] }))
  assert.match(text, /no, keep it a draft/)
  assert.match(text, /again\?/)
})

test('drops sidechain, tool result, task notification, compact and system-reminder parts', () => {
  const { text } = run(
    setup({
      a: [
        human('1', 'sidechain text', { isSidechain: true }),
        human('2', [{ type: 'tool_result', content: 'tool output' }], { origin: undefined }),
        human('3', 'notification text', { origin: { kind: 'task-notification' } }),
        human('4', '/compact summary text', { origin: undefined }),
        human('5', [{ type: 'text', text: '<system-reminder>secret reminder</system-reminder>' }, { type: 'text', text: 'real words' }]),
      ],
    }),
  )
  for (const gone of ['sidechain text', 'tool output', 'notification text', 'compact summary', 'secret reminder']) assert.ok(!text.includes(gone), gone)
  assert.match(text, /real words/)
  assert.ok(!text.includes('<system-reminder>'))
})

test('drops shell blocks', () => {
  const { text } = run(
    setup({
      a: [human('1', '<bash-input>gh secret set X</bash-input>\n<bash-stdout>token abc</bash-stdout>'), human('2', 'keep me <bash-stderr>leak')],
    }),
  )
  for (const gone of ['gh secret', 'token abc', 'leak', '<bash-']) assert.ok(!text.includes(gone), gone)
  assert.match(text, /keep me/)
})

test("drops artifact and comment context, which can hold other people's words", () => {
  const { text } = run(
    setup({
      a: [
        human('1', '<artifact-view-context artifact="u">a comment by Anna</artifact-view-context> fix the header'),
        human('2', '<comment-anchor-context source="s">quoted page text</comment-anchor-context> too long'),
      ],
    }),
  )
  for (const gone of ['Anna', 'quoted page text', '-context']) assert.ok(!text.includes(gone), gone)
  assert.match(text, /fix the header/)
  assert.match(text, /too long/)
})

test('keeps the args of a slash command', () => {
  const { text } = run(
    setup({
      a: [human('1', '<command-name>/sv:brief</command-name><command-message>sv:brief</command-message><command-args>no, do X</command-args>')],
    }),
  )
  assert.match(text, /no, do X/)
  assert.ok(!text.includes('command-'))
  assert.ok(!text.includes('/sv:brief'))
})

test('replaces a pasted block and skips a message that is only pasted', () => {
  const { text } = run(
    setup({
      a: [
        human('1', 'see this <pasted_content id="1">Dear Anna anna@example.com</pasted_content> thanks'),
        human('2', '<pasted_content id="2">only email</pasted_content>'),
        human('3', [{ type: 'image' }]),
      ],
    }),
  )
  assert.match(text, /see this \[pasted\] thanks/)
  assert.ok(!text.includes('anna@example.com'))
  assert.ok(!text.includes('only email'))
  assert.equal(text.match(/^- /gm).length, 1)
})

test('keeps one copy of a uuid in two files and of a text repeated in a session', () => {
  const { text } = run(
    setup({
      a: [human('same', 'shared words'), human('x', 'repeat'), human('y', 'repeat')],
      b: [human('same', 'shared words')],
    }),
  )
  assert.equal(text.match(/shared words/g).length, 1)
  assert.equal(text.match(/repeat/g).length, 1)
})

test('skips a record before --since', () => {
  const { text } = run(setup({ a: [human('1', 'old words', { timestamp: '2026-10-01T00:00:00.000Z' }), human('2', 'new words')] }))
  assert.ok(!text.includes('old words'))
  assert.match(text, /new words/)
})

test('maps a gone worktree cwd to its repo', () => {
  const project = repo()
  const { text } = run(setup({ a: [human('1', 'hello there', { cwd: join(project, '.claude', 'worktrees', 'gone') })] }))
  assert.match(text, new RegExp(`## ${project}\\n`))
})

test('refuses an --out inside a repo that does not ignore it', () => {
  const target = repo(false)
  const out = join(target, '.dream', 'messages')
  const r = node(['--projects', setup({ a: [human('1', 'x words')] }), '--out', out])
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /\.gitignore/)
  assert.throws(() => readdirSync(out))
})

test('writes outside any repo, private to the user, by default under the home folder', () => {
  const home = tmp()
  const config = tmp()
  mkdirSync(join(config, 'projects', '-proj'), { recursive: true })
  writeFileSync(join(config, 'projects', '-proj', 'a.jsonl'), JSON.stringify(human('1', 'private words')) + '\n')
  const r = node(['--since', '2026-11-01T00:00:00Z'], { HOME: home, CLAUDE_CONFIG_DIR: config })
  assert.equal(r.status, 0, r.stderr)
  const out = join(home, '.solidvibes', 'dream', 'messages')
  assert.equal(statSync(out).mode & 0o777, 0o700)
  assert.equal(statSync(join(out, '01.md')).mode & 0o777, 0o600)
  assert.match(readFileSync(join(out, '01.md'), 'utf8'), /private words/)
  assert.doesNotMatch(r.stdout, /private words/)
})

test('--repos keeps only the named repos and counts the rest', () => {
  const projects = setup({
    a: [human('1', 'kept words')],
    b: [human('2', 'left words', { cwd: '/elsewhere' })],
  })
  const { r, text } = run(projects, ['--repos', 'nowhere'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(text, /kept words/)
  assert.doesNotMatch(text, /left words/)
  assert.match(r.stdout, /left out: elsewhere 1 sessions/)
  assert.doesNotMatch(r.stdout, /left words/)
})

test('--list-repos counts sessions per repo, writes nothing and prints no message text', () => {
  const projects = setup({
    a: [human('1', 'one words')],
    b: [human('2', 'two words')],
    c: [human('3', 'three words', { cwd: '/elsewhere' })],
  })
  const out = join(tmp(), 'messages')
  const r = node(['--projects', projects, '--out', out, '--since', '2026-11-01T00:00:00Z', '--list-repos'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^repo: nowhere 2 sessions\nrepo: elsewhere 1 sessions\n/)
  assert.doesNotMatch(r.stdout, /words/)
  assert.throws(() => readdirSync(out))
})

test('lists memory notes changed since --since for the repos read', () => {
  const projects = setup({ a: [human('1', 'some words')] })
  const memory = join(projects, '-proj', 'memory')
  mkdirSync(memory)
  for (const f of ['new.md', 'old.md', 'MEMORY.md']) writeFileSync(join(memory, f), 'note')
  utimesSync(join(memory, 'old.md'), new Date('2026-10-01'), new Date('2026-10-01'))
  const kept = run(projects, ['--repos', 'nowhere']).r.stdout
  assert.match(kept, /memory: .*new\.md/)
  assert.doesNotMatch(kept, /old\.md|MEMORY\.md/)
  assert.doesNotMatch(run(projects, ['--repos', 'other']).r.stdout, /memory:/)
})
