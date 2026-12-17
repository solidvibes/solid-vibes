import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addTime, emptyPart, projectFromCwd, projectFromFolder, readEntry } from '../../lib/logbook/read.mjs';

const DIR = new URL('../fixtures/logbook/projects/-home-user-projects-example-app/', import.meta.url);
const S1 = '00000000-0000-0000-0000-000000000001';
const S2 = '00000000-0000-0000-0000-000000000002';

function entries(name) {
  return fs.readFileSync(new URL(name, DIR), 'utf8').split('\n').filter(Boolean).flatMap(l => {
    try { return [JSON.parse(l)]; } catch { return []; }
  });
}

function read(list, kind, sessionId, ctx = { seen: new Set(), prompts: [], cwd: null }) {
  ctx.part = ctx.part || emptyPart(kind);
  ctx.sessionId = sessionId;
  for (const e of list) readEntry(e, ctx);
  return ctx;
}

const at = (s, extra) => ({ timestamp: new Date(Date.UTC(2026, 10, 2, 9) + s * 1000).toISOString(), sessionId: S1, ...extra });
const user = (s, content, extra) => at(s, { type: 'user', uuid: `u-${s}`, message: { role: 'user', content }, ...extra });
const asst = (s, id, content, model = 'claude-opus-5-5') =>
  at(s, { type: 'assistant', message: { id, model, content, usage: { input_tokens: 1, output_tokens: 2 } } });
const bash = (id, command) => ({ type: 'tool_use', id, name: 'Bash', input: { command } });
const result = (s, id, content, toolUseResult, isError = false) =>
  user(s, [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }], { toolUseResult });

test('main transcript: every counting rule', () => {
  const { part: p, prompts, cwd } = read(entries(`${S1}.jsonl`), 'main', S1);
  assert.equal(cwd, '/home/user/projects/example-app');
  assert.equal(p.typed, 6);
  assert.equal(p.interrupts, 1);
  assert.equal(p.refused, 1);
  assert.equal(p.corrections, 1);
  assert.equal(p.questions, 1);
  assert.equal(p.steps, 14);
  assert.equal(p.helpers, 1);
  assert.equal(p.reviews, 1);
  assert.equal(p.commits, 1);
  assert.equal(p.prs, 2, 'gitOperation created + fallback URL; not "already exists"');
  assert.equal(p.merges, 2, 'gitOperation merged + fallback; not --auto, not a background notice');
  assert.equal(p.plans, 1, 'Write create only; not the update, not the Edit');
  assert.deepEqual(p.pending, {});
  assert.deepEqual(p.sv, { plan: 2 });
  assert.deepEqual(p.skills, { 'sv:plan': 2 });
  assert.deepEqual(p.ids, ['msg_test_1', 'msg_test_2', 'msg_test_3', 'msg_test_4', 'msg_test_5', 'msg_test_6', 'msg_test_7']);
  assert.deepEqual(p.tokens['claude-opus-5-5'], { in: 5000, out: 10000, write: 50000, read: 500000, n: 5 });
  assert.equal(p.tokens['claude-sonnet-5-5'].n, 1);
  assert.equal(p.tokens['claude-test-unpriced'].n, 1);
  assert.deepEqual(prompts.map(x => x.text), [
    'Add a settings screen to the app', '/sv:plan settings screen', 'no, use the existing theme',
    'also add a dark mode toggle', 'and keep the tests green', 'thanks, ship it',
  ]);
  const T0 = Date.UTC(2026, 10, 2, 9);
  assert.deepEqual(p.segs, [[T0, T0 + 200e3], [T0 + 3600e3, T0 + 3610e3]]);
  assert.deepEqual(p.your.at(-1), [T0 + 3000e3, T0 + 3600e3], 'your time before a message: at most 10 minutes');
  assert.equal(p.lastTs, T0 + 3610e3);
});

test('helper transcript: outcomes and its own time count, no prompts', () => {
  const { part: p, prompts } = read(entries(`${S1}/subagents/agent-test.jsonl`), 'helper', S1);
  assert.equal(p.helperSteps, 4);
  assert.equal(p.steps, 0);
  assert.equal(p.prs, 1);
  assert.deepEqual(p.skills, { 'sv:review': 1 });
  assert.equal(p.reviews, 1);
  const T0 = Date.UTC(2026, 10, 2, 9);
  assert.deepEqual(p.segs, [[T0 + 15e3, T0 + 35e3]]);
  assert.deepEqual(prompts, []);
});

test('resumed session: copied entries of another session add nothing', () => {
  const ctx = { seen: new Set(['msg_test_1']), prompts: [], cwd: null };
  const { part: p, prompts, cwd } = read(entries(`${S2}.jsonl`), 'main', S2, ctx);
  assert.equal(p.typed, 1);
  assert.equal(p.steps, 0);
  assert.equal(p.prs, 0);
  assert.deepEqual(p.ids, ['msg_test_8']);
  assert.deepEqual(prompts.map(x => x.text), ['continue with the settings screen']);
  assert.equal(cwd, null);
  assert.equal(p.segs.length, 1);
});

test('a repeated message id counts its usage once', () => {
  const { part: p } = read([asst(0, 'msg_test_1', []), asst(1, 'msg_test_1', []), asst(2, 'msg_test_2', [], '<synthetic>')], 'main', S1);
  assert.equal(p.tokens['claude-opus-5-5'].n, 1);
  assert.equal(p.outTokens, 2);
  assert.deepEqual(p.ids, ['msg_test_1']);
});

test('a result arriving in a later run still counts', () => {
  const first = read([asst(0, 'msg_test_1', [bash('toolu_test_1', 'gh pr create --fill')])], 'main', S1);
  assert.deepEqual(first.part.pending, { toolu_test_1: 'pr' });
  const part = JSON.parse(JSON.stringify(first.part));
  const url = 'https://github.com/example/example-app/pull/7';
  const { part: p } = read([result(10, 'toolu_test_1', url, { gitOperation: { pr: { action: 'created', url } } })], 'main', S1,
    { seen: new Set(), prompts: [], cwd: null, part });
  assert.equal(p.prs, 1);
  assert.deepEqual(p.pending, {});
});

test('pull requests and merges only count on qualifying results', () => {
  const { part: p } = read([
    asst(0, 'm1', [
      bash('t1', 'gh pr create --dry-run'), bash('t2', 'gh pr create'), bash('t3', 'gh pr merge 1'),
      bash('t4', 'gh pr merge 2'), bash('t5', 'gh pr merge 3'),
    ]),
    result(1, 't1', 'would have created a pull request', {}),
    result(2, 't2', 'https://github.com/example/example-app/pull/1', { gitOperation: { pr: { action: 'viewed' } } }),
    result(3, 't3', 'not mergeable', {}, true),
    result(4, 't4', '', { gitOperation: { pr: { action: 'created', url: 'https://github.com/example/example-app/pull/1' } } }),
    result(5, 't5', '', {}),
  ], 'main', S1);
  assert.equal(p.prs, 0);
  assert.equal(p.merges, 1);
});

test('plan files: a create without a result type falls back to the text', () => {
  const write = (id, file) => ({ type: 'tool_use', id, name: 'Write', input: { file_path: file } });
  const { part: p } = read([
    asst(0, 'm1', [write('t1', '/home/user/projects/example-app/docs/plans/a.md'), write('t2', '/home/user/projects/example-app/docs/ideas/b.md')]),
    result(1, 't1', [{ type: 'text', text: 'File created successfully at: a.md' }], {}),
    result(2, 't2', 'File created successfully at: b.md', { type: 'create' }),
  ], 'main', S1);
  assert.equal(p.plans, 1);
});

test('queued prompts: the prompt mode counts and is stored, other modes are skipped', () => {
  const q = (s, attachment) => at(s, { type: 'attachment', uuid: `q-${s}`, attachment: { type: 'queued_command', ...attachment } });
  const { part: p, prompts } = read([
    q(0, { prompt: 'one', commandMode: 'prompt', humanTurn: true }),
    q(1, { prompt: [{ type: 'text', text: 'two' }, { type: 'image' }], commandMode: 'prompt' }),
    q(2, { prompt: 'three', commandMode: 'task-notification' }),
    q(3, { prompt: 'four', commandMode: 'prompt', humanTurn: false }),
  ], 'main', S1);
  assert.equal(p.typed, 2);
  assert.deepEqual(prompts.map(x => x.text), ['one', 'two']);
});

test('a slash command is stored as /name args, never //name', () => {
  const { prompts } = read([
    user(0, '<command-name>/sv:go</command-name>\n<command-args></command-args>'),
    user(1, '<command-name>sv:brief</command-name>\n<command-args> fix the button </command-args>'),
  ], 'main', S1);
  assert.deepEqual(prompts.map(x => x.text), ['/sv:go', '/sv:brief fix the button']);
});

test('an entry without uuid is counted but not stored; missing fields are tolerated', () => {
  const { part: p, prompts } = read([
    { type: 'user', timestamp: '2026-11-02T09:00:00.000Z', message: { content: 'hello' } },
    { type: 'user', timestamp: '2026-11-02T09:00:01.000Z', message: null },
    { type: 'assistant', timestamp: '2026-11-02T09:00:02.000Z', message: { content: 'not a list', usage: null } },
    { type: 'user', message: { content: 'no timestamp' } },
    null, 42, 'text',
  ], 'main', S1);
  assert.equal(p.typed, 1);
  assert.deepEqual(prompts, []);
  assert.equal(p.segs.length, 1);
});

test('stretches: 300 s apart stay one, 301 s apart split; order does not matter', () => {
  const segs = [];
  addTime(segs, 0);
  addTime(segs, 300e3);
  assert.deepEqual(segs, [[0, 300e3]]);
  addTime(segs, 601e3);
  assert.deepEqual(segs, [[0, 300e3], [601e3, 601e3]]);
  addTime(segs, 1500e3);
  addTime(segs, 1000e3);
  assert.deepEqual(segs, [[0, 300e3], [601e3, 601e3], [1000e3, 1000e3], [1500e3, 1500e3]]);
  addTime(segs, 1250e3);
  assert.deepEqual(segs, [[0, 300e3], [601e3, 601e3], [1000e3, 1500e3]]);
  addTime(segs, -100e3);
  assert.deepEqual(segs, [[-100e3, 300e3], [601e3, 601e3], [1000e3, 1500e3]]);
});

test('project names', () => {
  assert.equal(projectFromCwd('/home/user/projects/example-app'), 'example-app');
  assert.equal(projectFromCwd('/home/user/projects/example-app/.claude/worktrees/feature-x'), 'example-app');
  assert.equal(projectFromFolder('-home-user-projects-example-app', '/home/user'), 'projects-example-app');
  assert.equal(projectFromFolder('-home-user-example-app--claude-worktrees-feature-x', '/home/user'), 'example-app');
  assert.equal(projectFromFolder('-srv-example-app', '/home/user'), 'srv-example-app');
});

test('a prompt stamped before the line above it adds no negative time', () => {
  const { part: p } = read([
    asst(100, 'm1', [{ type: 'text', text: 'working' }]),
    user(90, 'typed while Claude worked'),
  ], 'main', S1);
  const [a, b] = p.your.at(-1);
  assert.equal(b - a, 0);
});

test('queue lines and hook attachments before a prompt do not cut your time', () => {
  const { part: p } = read([
    asst(0, 'm1', [{ type: 'text', text: 'done' }]),
    at(179, { type: 'attachment', attachment: { type: 'hook_success' } }),
    at(180, { type: 'queue-operation', operation: 'enqueue' }),
    user(180, 'next thing'),
  ], 'main', S1);
  const [a, b] = p.your.at(-1);
  assert.equal(b - a, 180e3);
});
