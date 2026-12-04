// The logbook's own store in ~/.solidvibes/logbook, and the incremental reading of Claude Code's transcripts.
import fs from 'node:fs';
import path from 'node:path';
import { emptyPart, projectFromCwd, readEntry } from './read.mjs';
import { dayRows, loadPrices } from './summary.mjs';

export const STORE_VERSION = 1;
export const PARSER = 2;
const CHUNK = 1 << 20;
const SESSION_ID = /^[A-Za-z0-9_-]{1,100}$/;

export class LogbookError extends Error {}

export const isSessionId = id => SESSION_ID.test(id);

export function storeDir(home) {
  return path.join(home, '.solidvibes', 'logbook');
}

export function sourceRoot(env, home) {
  return env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, 'projects') : path.join(home, '.claude', 'projects');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
}

export function writeAtomic(file, data) {
  const tmp = `${file}.tmp.${process.pid}`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new LogbookError(`${file} can't be read. Move it out of the way and run solidvibes logbook again.`);
  }
}

// Lock

function lockOwner(file) {
  let pid;
  try {
    pid = Number.parseInt(fs.readFileSync(file, 'utf8'), 10);
  } catch (err) {
    if (err.code === 'ENOENT') return 'gone';
    throw err;
  }
  if (!Number.isInteger(pid) || pid <= 0) return 'dead';
  try {
    process.kill(pid, 0);
    return 'alive';
  } catch (err) {
    return err.code === 'ESRCH' ? 'dead' : 'alive';
  }
}

// The lock appears with the pid already in it (a hard link to a written temp file), so no run sees an
// empty lock and takes it as stale. A temp file removed by the running update's cleanup means it is busy.
export function acquireLock(dir) {
  const file = path.join(dir, 'lock');
  const mine = `${file}.tmp.${process.pid}`;
  fs.writeFileSync(mine, String(process.pid), { mode: 0o600 });
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        fs.linkSync(mine, file);
        return file;
      } catch (err) {
        if (err.code === 'ENOENT') break;
        if (err.code !== 'EEXIST') throw err;
      }
      const owner = lockOwner(file);
      if (owner === 'alive') break;
      if (owner === 'dead') fs.rmSync(file, { force: true });
    }
    throw new LogbookError('Another logbook is updating; try again in a moment.');
  } finally {
    fs.rmSync(mine, { force: true });
  }
}

export function releaseLock(file) {
  try {
    if (fs.readFileSync(file, 'utf8') === String(process.pid)) fs.rmSync(file, { force: true });
  } catch {}
}

// Holds the lock while fn runs; Ctrl+C or a kill during fn releases it before exiting.
export async function withLock(dir, fn) {
  const file = acquireLock(dir);
  const onSignal = sig => {
    releaseLock(file);
    process.exit(sig === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  try {
    return await fn();
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    releaseLock(file);
  }
}

// Transcripts

const dirents = dir => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return [];
    throw err;
  }
};
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Every transcript, in an order that is the same on every run: folders, then sessions, main before helpers.
export function listTranscripts(root) {
  const out = [];
  const folders = dirents(root).filter(d => d.isDirectory()).map(d => d.name).sort(byName);
  for (const folder of folders) {
    const dir = path.join(root, folder);
    const items = [];
    for (const d of dirents(dir)) {
      if (d.isFile() && d.name.endsWith('.jsonl')) {
        const id = d.name.slice(0, -6);
        if (isSessionId(id)) items.push({ file: path.join(dir, d.name), session: id, kind: 'main', folder });
      } else if (d.isDirectory() && isSessionId(d.name)) {
        const sub = path.join(dir, d.name, 'subagents');
        for (const g of dirents(sub)) {
          if (g.isFile() && g.name.endsWith('.jsonl')) items.push({ file: path.join(sub, g.name), session: d.name, kind: 'helper', folder });
        }
      }
    }
    items.sort((a, b) => byName(a.session, b.session) || (a.kind === b.kind ? 0 : a.kind === 'main' ? -1 : 1) || byName(a.file, b.file));
    out.push(...items);
  }
  return out;
}

// Reads the complete lines past part.offset. Returns the part to keep (a new one when the file was
// truncated, replaced or rewritten) and what was read.
export async function readTranscript(file, part, kind, ctx) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const st = await fh.stat({ bigint: true });
    const ino = st.ino.toString();
    const size = Number(st.size);
    let reset = !part;
    if (part && (part.ino !== ino || size < part.offset)) reset = true;
    if (part && !reset && part.offset > 0) {
      const b = Buffer.alloc(1);
      await fh.read(b, 0, 1, part.offset - 1);
      if (b[0] !== 0x0a) reset = true;
    }
    if (reset) {
      if (part) for (const id of part.ids) ctx.seen.delete(id);
      part = emptyPart(kind, ino);
    }
    const res = { part, reset, lines: 0, unreadable: 0 };
    ctx.part = part;
    let pos = part.offset;
    const carry = [];
    while (pos < size) {
      const buf = Buffer.allocUnsafe(Math.min(CHUNK, size - pos));
      const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
      if (!bytesRead) break;
      const b = buf.subarray(0, bytesRead);
      let from = 0, nl;
      while ((nl = b.indexOf(0x0a, from)) !== -1) {
        const line = (carry.length ? Buffer.concat([...carry, b.subarray(from, nl)]) : b.subarray(from, nl)).toString('utf8');
        carry.length = 0;
        from = nl + 1;
        part.offset = pos + from;
        if (!line.trim()) continue;
        res.lines++;
        let e;
        try {
          e = JSON.parse(line);
        } catch {
          res.unreadable++;
          continue;
        }
        readEntry(e, ctx);
      }
      if (from < b.length) carry.push(b.subarray(from));
      pos += bytesRead;
    }
    part.size = size;
    part.ino = ino;
    return res;
  } finally {
    await fh.close();
  }
}

// Prompts

function readPromptFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { raw: '', list: [] };
    throw err;
  }
  const list = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try {
      const p = JSON.parse(line);
      if (p && typeof p.uuid === 'string') list.push(p);
    } catch {}
  }
  return { raw, list };
}

export function appendPrompts(file, prompts) {
  if (!prompts.length) return 0;
  const { raw, list } = readPromptFile(file);
  const have = new Set(list.map(p => p.uuid));
  let out = '';
  for (const p of prompts) {
    if (have.has(p.uuid)) continue;
    have.add(p.uuid);
    out += JSON.stringify({ uuid: p.uuid, t: p.t, text: p.text }) + '\n';
  }
  if (!out) return 0;
  if (raw && !raw.endsWith('\n')) out = '\n' + out;
  const fd = fs.openSync(file, 'a', 0o600);
  try {
    fs.writeSync(fd, out);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.chmodSync(file, 0o600);
  return out.split('\n').filter(Boolean).length;
}

// The stored prompts of one session, oldest first; [] for an unknown or invalid id.
export function readPrompts(home, id) {
  if (!isSessionId(id)) return [];
  return readPromptFile(path.join(storeDir(home), 'prompts', `${id}.jsonl`)).list
    .filter(p => typeof p.text === 'string' && Number.isFinite(p.t))
    .map(p => ({ t: p.t, text: p.text }))
    .sort((a, b) => a.t - b.t);
}

export function promptCounts(home) {
  const dir = path.join(storeDir(home), 'prompts');
  const out = {};
  for (const d of dirents(dir)) {
    if (!d.isFile() || !d.name.endsWith('.jsonl')) continue;
    const id = d.name.slice(0, -6);
    if (isSessionId(id)) out[id] = readPromptFile(path.join(dir, d.name)).list.length;
  }
  return out;
}

// Sessions

export function loadSessions(dir) {
  const sessions = new Map();
  const sdir = path.join(dir, 'sessions');
  for (const d of dirents(sdir)) {
    if (!d.isFile() || !d.name.endsWith('.json')) continue;
    const id = d.name.slice(0, -5);
    if (!isSessionId(id)) continue;
    const s = readJson(path.join(sdir, d.name));
    if (!s || typeof s !== 'object' || !s.parts) {
      throw new LogbookError(`${path.join(sdir, d.name)} can't be read. Move it out of the way and run solidvibes logbook again.`);
    }
    if (s.version > STORE_VERSION) throw tooNew(s.version);
    sessions.set(id, s);
  }
  return sessions;
}

const tooNew = v => new LogbookError(`This logbook was written by a newer solidvibes (store version ${v}). Update solidvibes, then run it again.`);

// Update

// Reads what is new in every transcript into the store. Returns the sessions and what this run did.
export async function update({ home, env, rebuild = false }) {
  const dir = storeDir(home);
  const statePath = path.join(dir, 'state.json');
  const state = readJson(statePath);
  if (state && state.version > STORE_VERSION) throw tooNew(state.version);
  ensureDir(dir);
  ensureDir(path.join(dir, 'sessions'));
  ensureDir(path.join(dir, 'prompts'));

  return withLock(dir, async () => {
    for (const d of [dir, path.join(dir, 'sessions')]) {
      for (const f of dirents(d)) if (f.isFile() && /\.tmp\.\d+$/.test(f.name)) fs.rmSync(path.join(d, f.name), { force: true });
    }
    const sessions = loadSessions(dir);
    const firstRun = !state;
    const parserBump = !!state && !(state.parser >= PARSER);
    const rebuilding = rebuild || parserBump;
    const root = sourceRoot(env, home);
    const transcripts = listTranscripts(root);
    const present = new Set(transcripts.map(t => t.file));

    const seen = new Set();
    for (const s of sessions.values()) {
      for (const [file, part] of Object.entries(s.parts)) {
        if (rebuilding && present.has(file)) continue;
        for (const id of part.ids) seen.add(id);
      }
    }

    const stats = { transcripts: transcripts.length, changed: 0, lines: 0, unreadable: 0 };
    let i = 0;
    while (i < transcripts.length) {
      const id = transcripts[i].session;
      const group = [];
      while (i < transcripts.length && transcripts[i].session === id) group.push(transcripts[i++]);
      const s = sessions.get(id) || { version: STORE_VERSION, id, project: null, parts: {} };
      sessions.set(id, s);
      const ctx = { sessionId: id, seen, prompts: [], cwd: null, part: null };
      let changed = false;
      for (const t of group) {
        let res;
        try {
          res = await readTranscript(t.file, rebuilding ? null : s.parts[t.file] || null, t.kind, ctx);
        } catch (err) {
          if (err.code === 'ENOENT') continue;
          throw err;
        }
        s.parts[t.file] = res.part;
        if (res.reset || res.lines) changed = true;
        if (res.lines) stats.changed++;
        stats.lines += res.lines;
        stats.unreadable += res.unreadable;
      }
      if (!s.project && ctx.cwd) {
        s.project = projectFromCwd(ctx.cwd);
        changed = true;
      }
      appendPrompts(path.join(dir, 'prompts', `${id}.jsonl`), ctx.prompts);
      if (changed) writeAtomic(path.join(dir, 'sessions', `${id}.json`), JSON.stringify(s));
    }

    let kept = 0;
    for (const s of sessions.values()) if (Object.keys(s.parts).some(f => !present.has(f))) kept++;

    const days = dayRows(sessions, loadPrices(), home);
    writeAtomic(path.join(dir, 'days.jsonl'), days.map(d => JSON.stringify(d) + '\n').join(''));
    if (!state || state.parser !== PARSER || state.version !== STORE_VERSION) {
      writeAtomic(statePath, JSON.stringify({ version: STORE_VERSION, parser: PARSER }));
    }
    return { sessions, days, stats, firstRun, rebuilt: rebuilding, parserBump, kept, root };
  });
}
