import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PARSER, acquireLock, appendPrompts, listTranscripts, loadSessions, readPrompts, releaseLock, storeDir, update,
} from '../../lib/logbook/store.mjs';
import { emptyPart } from '../../lib/logbook/read.mjs';
import { dayRows, loadPrices, mergeParts, pageData, summarize } from '../../lib/logbook/summary.mjs';

const FIXTURES = fileURLToPath(new URL('../fixtures/logbook/projects', import.meta.url));
const STORE = fileURLToPath(new URL('../../lib/logbook/store.mjs', import.meta.url));
const S1 = '00000000-0000-0000-0000-000000000001';
const S2 = '00000000-0000-0000-0000-000000000002';
const FOLDER = '-home-user-projects-example-app';

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-'));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.cpSync(FIXTURES, path.join(home, '.claude', 'projects'), { recursive: true });
  const dir = path.join(home, '.claude', 'projects', FOLDER);
  return { home, dir, main: path.join(dir, `${S1}.jsonl`), resumed: path.join(dir, `${S2}.jsonl`), store: storeDir(home) };
}
const run = (home, opts = {}) => update({ home, env: {}, ...opts });
const counts = s => mergeParts(s);
const line = (s, extra) => JSON.stringify({
  type: 'user', uuid: `00000000-0000-4000-9000-${String(s).padStart(12, '0')}`, sessionId: S1,
  timestamp: new Date(Date.UTC(2026, 10, 2, 11) + s * 1000).toISOString(), message: { role: 'user', content: `later prompt ${s}` }, ...extra,
}) + '\n';
const promptLines = (store, id) => fs.readFileSync(path.join(store, 'prompts', `${id}.jsonl`), 'utf8').split('\n').filter(Boolean);
const session = (store, id) => JSON.parse(fs.readFileSync(path.join(store, 'sessions', `${id}.json`), 'utf8'));

test('first run reads every transcript into the store', async () => {
  const { home, store } = setup();
  const res = await run(home);
  assert.equal(res.firstRun, true);
  assert.equal(res.stats.transcripts, 3);
  assert.equal(res.stats.lines, 38);
  assert.equal(res.stats.unreadable, 1);
  const s1 = session(store, S1);
  assert.equal(s1.project, 'example-app');
  assert.equal(Object.keys(s1.parts).length, 2);
  const m = mergeParts(s1);
  assert.equal(m.prs, 3);
  assert.equal(m.merges, 2);
  assert.equal(m.plans, 1);
  assert.equal(promptLines(store, S1).length, 6);
  assert.deepEqual(readPrompts(home, S1).map(p => p.text).slice(0, 2), ['Add a settings screen to the app', '/sv:plan settings screen']);
  assert.deepEqual(readPrompts(home, '../x'), []);
  assert.deepEqual(readPrompts(home, 'unknown'), []);
  assert.equal(session(store, S2).project, null);
  assert.equal(fs.existsSync(path.join(store, 'lock')), false, 'lock released after the update');
  const again = await run(home);
  assert.equal(again.firstRun, false);
  assert.equal(again.stats.lines, 0);
});

test('files are visited main first, then helpers, in sorted order', () => {
  const { home } = setup();
  const list = listTranscripts(path.join(home, '.claude', 'projects'));
  assert.deepEqual(list.map(t => [path.basename(t.file), t.kind]), [
    [`${S1}.jsonl`, 'main'], ['agent-test.jsonl', 'helper'], [`${S2}.jsonl`, 'main'],
  ]);
});

test('CLAUDE_CONFIG_DIR is read instead of ~/.claude', async () => {
  const { home } = setup();
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-config-'));
  fs.renameSync(path.join(home, '.claude', 'projects'), path.join(other, 'projects'));
  const res = await update({ home, env: { CLAUDE_CONFIG_DIR: other } });
  assert.equal(res.stats.transcripts, 3);
  assert.equal(res.root, path.join(other, 'projects'));
});

test('a 2 MiB line is read whole across chunks', async () => {
  const { home, main, store } = setup();
  fs.appendFileSync(main, line(1, { message: { role: 'user', content: 'x'.repeat(2 * 1024 * 1024) } }));
  await run(home);
  const part = session(store, S1).parts[main];
  assert.equal(part.offset, fs.statSync(main).size);
  assert.equal(part.typed, 7);
  assert.equal(readPrompts(home, S1).at(-1).text.length, 2 * 1024 * 1024);
});

test('incremental runs count only new lines and equal a fresh rebuild', async () => {
  const { home, main, store } = setup();
  await run(home);
  fs.appendFileSync(main, line(1) + line(2));
  const res = await run(home);
  assert.equal(res.stats.lines, 2);
  assert.equal(res.stats.changed, 1);
  const incremental = counts(session(store, S1));
  assert.equal(incremental.typed, 8);
  const rebuilt = await run(home, { rebuild: true });
  assert.equal(rebuilt.rebuilt, true);
  assert.deepEqual(counts(session(store, S1)), incremental);
  assert.equal(promptLines(store, S1).length, 8, 'no duplicate prompts after a rebuild');
});

test('a partial last line waits until it is complete', async () => {
  const { home, main, store } = setup();
  await run(home);
  const size = fs.statSync(main).size;
  const full = line(1);
  fs.appendFileSync(main, full.slice(0, 40));
  await run(home);
  assert.equal(session(store, S1).parts[main].offset, size);
  assert.equal(counts(session(store, S1)).typed, 6);
  fs.appendFileSync(main, full.slice(40));
  await run(home);
  assert.equal(counts(session(store, S1)).typed, 7);
  await run(home);
  assert.equal(counts(session(store, S1)).typed, 7);
  assert.equal(promptLines(store, S1).length, 7);
});

test('a truncated, replaced or rewritten file replaces only its own part', async () => {
  const { home, main, resumed, store } = setup();
  await run(home);
  const helperPart = () => Object.entries(session(store, S1).parts).find(([, p]) => p.kind === 'helper')[1];
  const helperBefore = helperPart();
  const original = fs.readFileSync(main, 'utf8');
  const firstLines = original.split('\n').slice(0, 2).join('\n') + '\n';

  fs.writeFileSync(main, firstLines);
  await run(home);
  let p = session(store, S1).parts[main];
  assert.equal(p.offset, Buffer.byteLength(firstLines));
  assert.equal(p.typed, 1);
  assert.deepEqual(p.ids, ['msg_test_1']);
  assert.deepEqual(helperPart(), helperBefore);

  const tmp = main + '.new';
  fs.writeFileSync(tmp, original + line(1));
  fs.renameSync(tmp, main);
  await run(home);
  p = session(store, S1).parts[main];
  assert.equal(p.typed, 7);
  assert.equal(p.tokens['claude-opus-5-5'].n, 5, 'usage of the replaced part is not counted twice');

  const size = fs.statSync(main).size;
  const inode = fs.statSync(main).ino;
  fs.writeFileSync(main, line(2) + ' '.repeat(size - Buffer.byteLength(line(2))) + '\n', { flag: 'r+' });
  assert.equal(fs.statSync(main).ino, inode);
  await run(home);
  p = session(store, S1).parts[main];
  assert.equal(p.typed, 1, 'in-place rewrite: reread from the start');
  assert.deepEqual(helperPart(), helperBefore);
  assert.equal(session(store, S2).parts[resumed].typed, 1);
});

test('a deleted transcript keeps its session and prompts', async () => {
  const { home, resumed, store } = setup();
  await run(home);
  const before = session(store, S2);
  fs.rmSync(resumed);
  const res = await run(home);
  assert.deepEqual(session(store, S2), before);
  assert.equal(promptLines(store, S2).length, 1);
  assert.equal(res.days.length, 2);
  assert.equal(res.kept, 1);
});

test('--rebuild with one transcript gone keeps its part and does not recount usage', async () => {
  const { home, main, store } = setup();
  await run(home);
  const keptPart = session(store, S1).parts[main];
  const s2Before = counts(session(store, S2));
  fs.rmSync(main);
  const res = await run(home, { rebuild: true });
  assert.equal(res.kept, 1);
  assert.deepEqual(session(store, S1).parts[main], keptPart);
  assert.deepEqual(counts(session(store, S2)), s2Before);
  const helper = Object.values(session(store, S1).parts).find(p => p.kind === 'helper');
  assert.equal(helper.tokens['claude-opus-5-5'].n, 2);
  assert.equal(promptLines(store, S1).length, 6);
  assert.equal(promptLines(store, S2).length, 1);
});

test('a crash between prompts and session file counts nothing twice', async () => {
  const { home, main, store } = setup();
  await run(home);
  const sessionFile = path.join(store, 'sessions', `${S1}.json`);
  const before = fs.readFileSync(sessionFile);
  fs.appendFileSync(main, line(1));
  await run(home);
  const clean = counts(session(store, S1));
  fs.writeFileSync(sessionFile, before);
  await run(home);
  assert.deepEqual(counts(session(store, S1)), clean);
  assert.equal(promptLines(store, S1).length, 7);
});

test('prompt files without a trailing newline or with a bad line still append once', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-prompts-'));
  const file = path.join(dir, 'p.jsonl');
  fs.writeFileSync(file, '{"uuid":"a","t":1,"text":"one"}\nnot json\n{"uuid":"b","t":2,"text":"two"}');
  appendPrompts(file, [{ uuid: 'b', t: 2, text: 'two' }, { uuid: 'c', t: 3, text: 'three' }, { uuid: 'c', t: 3, text: 'three' }]);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  assert.deepEqual(lines, ['{"uuid":"a","t":1,"text":"one"}', 'not json', '{"uuid":"b","t":2,"text":"two"}', '{"uuid":"c","t":3,"text":"three"}', '']);
});

test('a parser version bump rebuilds by itself', async () => {
  const { home, store } = setup();
  await run(home);
  fs.writeFileSync(path.join(store, 'state.json'), `{"version":1,"parser":${PARSER - 1}}`);
  const res = await run(home);
  assert.equal(res.parserBump, true);
  assert.equal(res.rebuilt, true);
  assert.equal(res.stats.lines, 38);
  assert.equal(promptLines(store, S1).length, 6);
  assert.equal(JSON.parse(fs.readFileSync(path.join(store, 'state.json'))).parser, PARSER);
});

test('a newer store is refused and nothing is written', async () => {
  const { home, store } = setup();
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(path.join(store, 'state.json'), '{"version":2,"parser":1}');
  await assert.rejects(run(home), /newer solidvibes \(store version 2\)/);
  assert.deepEqual(fs.readdirSync(store), ['state.json']);
});

test('modes: folders 700, files 600; leftover temp files are removed', async () => {
  const { home, store } = setup();
  await run(home);
  const leftover = path.join(store, 'sessions', `${S1}.json.tmp.12345`);
  fs.writeFileSync(leftover, '{}');
  fs.chmodSync(store, 0o755);
  await run(home);
  assert.equal(fs.existsSync(leftover), false);
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    const p = path.join(d, e.name);
    return e.isDirectory() ? [[p, 'dir'], ...walk(p)] : [[p, 'file']];
  });
  assert.equal(fs.statSync(store).mode & 0o777, 0o700);
  for (const [p, kind] of walk(store)) assert.equal(fs.statSync(p).mode & 0o777, kind === 'dir' ? 0o700 : 0o600, p);
});

test('lock: a live or unsignalable owner refuses, a dead one is taken over', async () => {
  const { home, store } = setup();
  fs.mkdirSync(store, { recursive: true });
  const lock = path.join(store, 'lock');
  fs.writeFileSync(lock, String(process.pid));
  await assert.rejects(run(home), /Another logbook is updating/);
  if (process.getuid() !== 0) {
    fs.writeFileSync(lock, '1');
    assert.throws(() => acquireLock(store), /Another logbook is updating/);
  }
  const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
  fs.writeFileSync(lock, dead.stdout);
  const file = acquireLock(store);
  assert.equal(fs.readFileSync(file, 'utf8'), String(process.pid));
  releaseLock(file);
  assert.equal(fs.existsSync(lock), false);
});

test('lock: released on Ctrl+C during an update', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-lock-'));
  const script = `import { withLock } from ${JSON.stringify(STORE)};
    await withLock(${JSON.stringify(dir)}, async () => {
      process.kill(process.pid, 'SIGINT');
      await new Promise(r => setTimeout(r, 5000));
    });`;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script]);
  assert.equal(res.status, 130);
  assert.equal(fs.existsSync(path.join(dir, 'lock')), false);
});

test('no transcripts: an empty store and no days', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-empty-'));
  const res = await run(home);
  assert.equal(res.stats.transcripts, 0);
  assert.deepEqual(res.days, []);
  assert.equal(loadSessions(storeDir(home)).size, 0);
});

test('summary: rows, cost and days from the fixture', async () => {
  const { home, store } = setup();
  const res = await run(home);
  const prices = loadPrices();
  const data = pageData({ sessions: res.sessions, prices, home, prompts: { [S1]: 6 }, now: Date.UTC(2026, 10, 12, 12) });
  const [r1, r2] = data.sessions;
  assert.equal(r1.id, S1);
  assert.equal(r1.project, 'example-app');
  assert.equal(r1.active, 510);
  assert.equal(r1.agent, 530, 'the helper adds its own 20 s');
  assert.equal(r1.longest, 200);
  assert.equal(r1.cost, 0.81);
  assert.equal(r1.prompts, 6);
  assert.equal(r1.plansWritten, 1);
  assert.deepEqual(r1.segs, [[29893500, 3], [29893560, 1]]);
  assert.equal(r1.tokens['claude-opus-5-5'].in, 7000);
  assert.equal(r2.cost, 0.11);
  assert.equal(r2.active, 30);
  assert.equal(r2.agent, 30);
  assert.equal(data.days, 11);
  assert.deepEqual(data.stats.unpriced, { 'claude-test-unpriced': 1 });
  assert.deepEqual(dayRows(res.sessions, prices, home), res.days);
  const stored = fs.readFileSync(path.join(store, 'days.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(stored, res.days);
  assert.deepEqual(stored[0], {
    day: '2026-11-02', sessions: 1, typed: 6, claudeSecs: 510, agentSecs: 530, yourSecs: 637, cost: 0.81, prs: 3, merges: 2, plans: 1, commits: 1,
  });
});

test('agent time: helpers that run at once each add their own time; clock time stays the main session', () => {
  const main = { ...emptyPart('main'), segs: [[0, 600e3]], typed: 1 };
  const helper = () => ({ ...emptyPart('helper'), segs: [[60e3, 660e3]] });
  const session = { id: S1, project: 'p', parts: { a: main, b: helper(), c: helper(), d: helper(), e: helper(), f: helper() } };
  const { row } = summarize(session, loadPrices(), os.tmpdir());
  assert.equal(row.active, 600);
  assert.equal(row.agent, 600 + 5 * 600);
  assert.equal(mergeParts(session).segs.length, 1);
});
