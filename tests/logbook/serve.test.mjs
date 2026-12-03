import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPage, CSP, serve } from '../../lib/logbook/serve.mjs';
import { promptCounts, update } from '../../lib/logbook/store.mjs';
import { loadPrices, pageData } from '../../lib/logbook/summary.mjs';

const FIXTURES = fileURLToPath(new URL('../fixtures/logbook/projects', import.meta.url));
const MAIN = fileURLToPath(new URL('../../lib/logbook/main.mjs', import.meta.url));
const PAGE = fileURLToPath(new URL('../../lib/logbook/page.html', import.meta.url));
const S1 = '00000000-0000-0000-0000-000000000001';
const PROMPT = 'also add a dark mode toggle';

async function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-'));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.cpSync(FIXTURES, path.join(home, '.claude', 'projects'), { recursive: true });
  const res = await update({ home, env: {} });
  const data = pageData({ sessions: res.sessions, prices: loadPrices(), home, prompts: promptCounts(home) });
  return { home, data };
}

// Raw requests, so the Host header and method can be anything.
function get(port, pathname, { host = `127.0.0.1:${port}`, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers: { host } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const resourceUrls = html => html.match(/https?:\/\/[^\s"'<>)]+/g) || [];

test('page.html loads nothing from outside', () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  assert.ok(!html.includes('fonts.googleapis.com'));
  assert.deepEqual(resourceUrls(html), []);
  assert.ok(html.includes(`content="${CSP}"`), 'the page CSP matches the served one');
});

test('the server needs the token and the right Host, and sends strict headers', async () => {
  const { home, data } = await setup();
  const opened = [];
  const { server, port, token, url } = await serve({
    html: buildPage(data, { live: true }), home, ids: new Set(data.sessions.map(s => s.id)), open: u => opened.push(u),
  });
  try {
    assert.deepEqual(opened, [url]);
    assert.equal(url, `http://127.0.0.1:${port}/${token}/`);
    assert.equal(server.address().address, '127.0.0.1');
    assert.match(token, /^[0-9a-f]{64}$/);

    const page = await get(port, `/${token}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /^text\/html/);
    assert.ok(page.body.includes(S1));
    assert.match(page.headers['content-security-policy'], /default-src 'none'.*connect-src 'self'.*frame-ancestors 'none'/);
    assert.equal(page.headers['cache-control'], 'no-store');
    assert.equal(page.headers['x-content-type-options'], 'nosniff');
    assert.equal(page.headers['referrer-policy'], 'no-referrer');
    assert.equal(page.headers['access-control-allow-origin'], undefined);
    assert.ok(!page.body.includes(PROMPT), 'the page itself holds no prompt text');

    assert.equal((await get(port, '/')).status, 404);
    assert.equal((await get(port, `/${'0'.repeat(64)}/`)).status, 404);
    assert.equal((await get(port, `/${token}`)).status, 404);
    assert.equal((await get(port, `/${token}/`, { host: 'evil.example.com' })).status, 403);
    assert.equal((await get(port, `/${token}/`, { host: `localhost:${port}` })).status, 403);
    const post = await get(port, `/${token}/`, { method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers['cache-control'], 'no-store');

    const prompts = await get(port, `/${token}/prompts/${S1}`);
    assert.equal(prompts.status, 200);
    assert.match(prompts.headers['content-type'], /^application\/json/);
    const list = JSON.parse(prompts.body);
    assert.ok(list.some(p => p.text === PROMPT));
    assert.ok(list.every(p => Number.isFinite(p.t) && Object.keys(p).length === 2));

    for (const bad of ['../state.json', '..%2Fstate.json', `${S1}.jsonl`, '00000000-0000-0000-0000-000000000009', '', `${S1}/x`]) {
      assert.equal((await get(port, `/${token}/prompts/${bad}`)).status, 404, bad);
    }
    assert.equal((await get(port, `/${token}/prompts/${S1}`, { host: 'evil.example.com' })).status, 403);
  } finally {
    server.close();
  }
});

test('--html writes numbers only, mode 600, with no requests allowed', async () => {
  const { home } = await setup();
  const file = path.join(home, 'out.html');
  const env = { ...process.env, HOME: home, SOLIDVIBES_LOGBOOK_NO_OPEN: '1' };
  delete env.CLAUDE_CONFIG_DIR;
  fs.writeFileSync(file, 'old', { mode: 0o644 });
  const out = await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [MAIN, '--html', file], { env });
    let s = '';
    p.stdout.on('data', c => (s += c));
    p.on('exit', code => (code === 0 ? resolve(s) : reject(new Error(`exit ${code}`))));
  });
  assert.ok(out.includes(`Wrote ${file} (numbers only, no prompts).`));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const html = fs.readFileSync(file, 'utf8');
  assert.ok(html.includes(S1) && html.includes('"live":false'));
  assert.ok(html.includes('"typed":6'), 'the session numbers are in the file');
  assert.ok(!html.includes(PROMPT) && !html.includes('dark mode'), 'no prompt text');
  assert.ok(html.includes("connect-src 'none'") && !html.includes("connect-src 'self'"));
  assert.ok(html.includes('src:url(data:font/woff2;base64,'));
  assert.deepEqual(resourceUrls(html), []);
});

test('the command serves the page until Ctrl+C', async () => {
  const { home } = await setup();
  const env = { ...process.env, HOME: home, SOLIDVIBES_LOGBOOK_NO_OPEN: '1' };
  delete env.CLAUDE_CONFIG_DIR;
  const p = spawn(process.execPath, [MAIN], { env });
  const url = await new Promise((resolve, reject) => {
    let s = '';
    p.stdout.on('data', c => {
      s += c;
      const m = s.match(/Logbook at (http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{64}\/) {2}\(Ctrl\+C to stop\)/);
      if (m) resolve(m[1]);
    });
    p.on('exit', code => reject(new Error(`exited early: ${code}`)));
  });
  assert.ok(!fs.existsSync(path.join(home, '.solidvibes', 'logbook', 'lock')), 'the lock is released before serving');
  const u = new URL(url);
  assert.equal((await get(Number(u.port), u.pathname)).status, 200);
  const code = await new Promise(resolve => {
    p.removeAllListeners('exit');
    p.on('exit', resolve);
    p.kill('SIGINT');
  });
  assert.equal(code, 0);
});
