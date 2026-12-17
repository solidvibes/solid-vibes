#!/usr/bin/env node
import { createReadStream, existsSync } from 'node:fs'
import { chmod, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { spawnSync } from 'node:child_process'

const CHUNK_CHARS = 150_000
const MAX_TEXT = 2_000
const home = homedir()
const USAGE =
  'usage: extract-messages.mjs [--since <ISO date-time>] [--repos <name,name>] [--list-repos] [--out <dir>] [--projects <dir>]'

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (key === '--list-repos') {
      args['list-repos'] = true
      continue
    }
    if (!['--since', '--out', '--projects', '--repos'].includes(key) || argv[i + 1] === undefined) {
      console.error(USAGE)
      process.exit(2)
    }
    args[key.slice(2)] = argv[++i]
  }
  return args
}

function git(cwd, ...args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

function repoOf(dir) {
  const common = git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  return common ? dirname(common) : null
}

const projectCache = new Map()
function projectOf(cwd) {
  if (!projectCache.has(cwd)) projectCache.set(cwd, resolveProject(cwd))
  return projectCache.get(cwd)
}

function resolveProject(cwd) {
  if (existsSync(cwd)) return repoOf(cwd) ?? cwd
  let dir = cwd.replace(/\/\.claude\/worktrees\/[^/]+.*$/, '')
  while (dir !== '/' && dir !== home && dir !== dirname(dir)) {
    if (existsSync(dir)) {
      const repo = repoOf(dir)
      if (repo) return repo
    }
    dir = dirname(dir)
  }
  return cwd
}

function tilde(path) {
  return path === home ? '~' : path.startsWith(home + '/') ? '~' + path.slice(home.length) : path
}

const DROP_TAGS = [
  'system-reminder',
  'bash-input',
  'bash-stdout',
  'bash-stderr',
  'local-command-stdout',
  'task-notification',
  'artifact-view-context',
  'comment-anchor-context',
]

function clean(text) {
  let s = text
  for (const tag of DROP_TAGS) {
    s = s.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'g'), ' ')
    s = s.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`), ' ')
  }
  s = s.replace(/<command-name>[\s\S]*?<\/command-name>/g, ' ')
  s = s.replace(/<command-message>[\s\S]*?<\/command-message>/g, ' ')
  s = s.replace(/<\/?command-args>/g, ' ')
  s = s.replace(/<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content>/g, '[pasted]')
  s = s.replace(/<pasted_content\b[\s\S]*$/, '[pasted]')
  s = s.replace(/\s*\n+\s*/g, ' / ').trim()
  if (s.length > MAX_TEXT) s = s.slice(0, MAX_TEXT) + '…'
  return s
}

function messageText(content) {
  if (typeof content === 'string') return clean(content)
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const part of content) {
    if (part?.type === 'text' && typeof part.text === 'string') parts.push(clean(part.text))
    else if (part?.type === 'image') parts.push('[image]')
  }
  return parts.filter(Boolean).join(' / ')
}

function isEmpty(text) {
  return text.replace(/\[pasted\]|\[image\]|[\s/]/g, '') === ''
}

async function readSession(file, since, seenUuids) {
  const messages = []
  const seenTexts = new Set()
  let cwd = null
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line.includes('"human"')) continue
    let rec
    try {
      rec = JSON.parse(line)
    } catch {
      continue
    }
    if (rec.type !== 'user' || rec.origin?.kind !== 'human') continue
    if (rec.isSidechain === true || rec.isMeta === true) continue
    cwd ??= rec.cwd
    const ts = Date.parse(rec.timestamp)
    if (!(ts >= since)) continue
    if (rec.uuid) {
      if (seenUuids.has(rec.uuid)) continue
      seenUuids.add(rec.uuid)
    }
    const text = messageText(rec.message?.content)
    if (isEmpty(text) || seenTexts.has(text)) continue
    seenTexts.add(text)
    messages.push({ ts: rec.timestamp, time: ts, text })
  }
  messages.sort((a, b) => a.time - b.time)
  return { file, cwd, messages }
}

function ignoredOrExit(out) {
  let anchor = out
  while (!existsSync(anchor)) anchor = dirname(anchor)
  if (git(anchor, 'rev-parse', '--is-inside-work-tree') !== 'true') return
  const r = spawnSync('git', ['-C', anchor, 'check-ignore', '-q', out])
  if (r.status !== 0) {
    console.error('Refusing to write: the output folder is inside a git repo and not git-ignored. Ignore it in .gitignore first.')
    process.exit(1)
  }
}

async function listFiles(projectsDir) {
  const files = []
  const memories = []
  for (const dir of await readdir(projectsDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    const folder = join(projectsDir, dir.name)
    for (const f of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, f.name)
      if (f.isFile() && f.name.endsWith('.jsonl')) files.push({ path, folder, mtime: (await stat(path)).mtimeMs })
      if (f.isDirectory() && f.name === 'memory') {
        for (const m of await readdir(path)) {
          if (!m.endsWith('.md') || m === 'MEMORY.md') continue
          memories.push({ path: join(path, m), folder, mtime: (await stat(join(path, m))).mtimeMs })
        }
      }
    }
  }
  files.sort((a, b) => a.mtime - b.mtime || (a.path < b.path ? -1 : 1))
  return { files, memories }
}

function chunk(sessions) {
  const chunks = []
  let current = null
  for (const s of sessions) {
    const body = [`### ${tilde(s.file)}`, ...s.messages.map((m) => `- ${m.ts} ${m.text}`)].join('\n') + '\n'
    const heading = `## ${s.project}\n`
    const needsHeading = !current || current.project !== s.project
    const size = body.length + (needsHeading ? heading.length : 0)
    if (!current || (current.size + size > CHUNK_CHARS && current.size > 0)) {
      current = { parts: [], size: 0, project: null }
      chunks.push(current)
    }
    if (current.project !== s.project) {
      current.parts.push(heading)
      current.size += heading.length
      current.project = s.project
    }
    current.parts.push(body)
    current.size += body.length
  }
  return chunks
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const sinceIso = args.since ?? new Date(Date.now() - 30 * 86_400_000).toISOString()
  const since = Date.parse(sinceIso)
  if (Number.isNaN(since)) {
    console.error('--since is not a date')
    process.exit(2)
  }
  const configDir = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude')
  const projectsDir = resolve(args.projects ?? join(configDir, 'projects'))
  if (!existsSync(projectsDir)) {
    console.error(`No Claude Code transcripts found at ${tilde(projectsDir)}`)
    process.exit(1)
  }
  const out = resolve(args.out ?? join(home, '.solidvibes', 'dream', 'messages'))
  if (!args['list-repos']) ignoredOrExit(out)

  const { files, memories } = await listFiles(projectsDir)
  const oldest = files.length ? new Date(files[0].mtime).toISOString() : 'none'

  const seenUuids = new Set()
  const sessions = []
  const folderProject = new Map()
  const repos = args.repos ? new Set(args.repos.split(',').map((r) => r.trim()).filter(Boolean)) : null
  const counts = new Map()
  for (const f of files) {
    if (f.mtime < since) continue
    const s = await readSession(f.path, since, seenUuids)
    if (!s.messages.length) continue
    const project = tilde(projectOf(s.cwd ?? ''))
    const name = project.split('/').pop()
    folderProject.set(f.folder, name)
    counts.set(name, (counts.get(name) ?? 0) + 1)
    if (!repos || repos.has(name)) sessions.push({ ...s, project })
  }

  if (args['list-repos']) {
    for (const [name, n] of [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) console.log(`repo: ${name} ${n} sessions`)
    console.log(`oldest session file: ${oldest}`)
    return
  }

  sessions.sort((a, b) => (a.project < b.project ? -1 : a.project > b.project ? 1 : a.messages[0].time - b.messages[0].time))
  const chunks = chunk(sessions)

  await mkdir(out, { recursive: true, mode: 0o700 })
  await chmod(out, 0o700)
  for (const f of await readdir(out)) if (f.endsWith('.md')) await rm(join(out, f))
  const paths = []
  for (const [i, c] of chunks.entries()) {
    const name = String(i + 1).padStart(2, '0') + '.md'
    const header = `# Your messages ${i + 1} of ${chunks.length} · since ${sinceIso}\n`
    await writeFile(join(out, name), header + c.parts.join(''), { mode: 0o600 })
    paths.push(join(out, name))
  }

  const notes = memories
    .filter((m) => m.mtime >= since)
    .filter((m) => (repos ? repos.has(folderProject.get(m.folder)) : true))
    .map((m) => m.path)
    .sort()

  console.log(`messages kept: ${sessions.reduce((n, s) => n + s.messages.length, 0)}`)
  console.log(`sessions: ${sessions.length}`)
  console.log(`projects: ${new Set(sessions.map((s) => s.project)).size}`)
  console.log(`oldest session file: ${oldest}`)
  console.log(`chunks: ${paths.length}`)
  for (const p of paths) console.log(p)
  for (const n of notes) console.log(`memory: ${n}`)
  if (repos) for (const [name, n] of [...counts].filter(([name]) => !repos.has(name)).sort((a, b) => b[1] - a[1])) console.log(`left out: ${name} ${n} sessions`)
}

await main()
