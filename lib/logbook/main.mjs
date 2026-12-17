// solidvibes logbook [--rebuild] [--html <file>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { projectIcons } from './icons.mjs';
import { buildPage, openBrowser, serve } from './serve.mjs';
import { LogbookError, promptCounts, storeDir, update, writeAtomic } from './store.mjs';
import { dayKey, loadPrices, pageData } from './summary.mjs';

const USAGE = 'usage: solidvibes logbook [--rebuild] [--html <file>]';

function parseArgs(argv) {
  const opts = { rebuild: false, html: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--rebuild') opts.rebuild = true;
    else if (a === '--html' && argv[i + 1] && !argv[i + 1].startsWith('--')) opts.html = argv[++i];
    else throw new LogbookError(a === '--html' ? `--html needs a file name\n${USAGE}` : `unknown option: ${a}\n${USAGE}`);
  }
  return opts;
}

const fn = v => Math.round(v).toLocaleString('en');
const fh = s => {
  const h = s / 3600;
  return h >= 10 ? Math.round(h) + ' h' : h >= 1 ? h.toFixed(1) + ' h' : Math.round(s / 60) + ' min';
};
const plural = (n, one, many) => `${fn(n)} ${n === 1 ? one : many}`;
const tilde = (p, home) => (p === home || p.startsWith(home + '/') ? '~' + p.slice(home.length) : p);

function lastDays(n, now) {
  const keys = new Set();
  for (let i = 0; i < n; i++) {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - i);
    keys.add(dayKey(d));
  }
  return keys;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const home = os.homedir();
  const t0 = Date.now();
  if (!fs.existsSync(path.join(storeDir(home), 'state.json'))) {
    console.log("First run: reading all of Claude Code's history once; later runs read only what is new.");
  }
  const res = await update({ home, env: process.env, rebuild: opts.rebuild });
  const { stats, days } = res;

  if (res.parserBump && !opts.rebuild) console.log('The counting rules changed, so every transcript was read again.');
  console.log(`Logbook updated in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${plural(stats.changed, 'transcript', 'transcripts')} had ${plural(stats.lines, 'new line', 'new lines')} (${fn(stats.unreadable)} unreadable).`);
  if (res.rebuilt) {
    console.log(`Rebuilt from ${plural(stats.transcripts, 'transcript', 'transcripts')}` + (res.kept
      ? `; ${plural(res.kept, 'session', 'sessions')} whose transcripts are gone ${res.kept === 1 ? 'was' : 'were'} kept as ${res.kept === 1 ? 'it was' : 'they were'}, counted by the older rules.`
      : '.'));
  }
  if (!days.length) {
    console.log(`No Claude Code sessions found in ${tilde(res.root, home)}.`);
    return;
  }
  const counts = promptCounts(home);
  const prompts = Object.values(counts).reduce((n, c) => n + c, 0);
  const sessions = days.reduce((n, d) => n + d.sessions, 0);
  const since = new Date(days[0].day + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const week = lastDays(7, Date.now());
  const recent = days.filter(d => week.has(d.day));
  const sum = k => recent.reduce((n, d) => n + d[k], 0);
  console.log(`Kept: ${plural(sessions, 'session', 'sessions')} since ${since}, ${fn(prompts)} of your prompts. ` +
    `Last 7 days: ${fh(sum('claudeSecs'))} Claude (${fh(sum('agentSecs'))} with helpers), ${fh(sum('yourSecs'))} you, $${fn(sum('cost'))} at API prices.`);

  const data = pageData({
    sessions: res.sessions, prices: loadPrices(), home, prompts: counts, icons: opts.html ? {} : projectIcons(res.sessions, home),
    stats: { files: stats.transcripts, lines: stats.lines, skipped: stats.unreadable },
  });
  if (opts.html) {
    const file = path.resolve(opts.html);
    try {
      writeAtomic(file, buildPage(data, { live: false }));
    } catch {
      throw new LogbookError(`Couldn't write ${opts.html}. Check that its folder exists and you can write there.`);
    }
    console.log(`Wrote ${opts.html} (numbers only, no prompts).`);
    return;
  }
  const ids = new Set(data.sessions.map(s => s.id));
  const { url } = await serve({ html: buildPage(data, { live: true }), home, ids, open: process.env.SOLIDVIBES_LOGBOOK_NO_OPEN ? null : openBrowser });
  console.log(`Logbook at ${url}  (Ctrl+C to stop)`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
}

main().catch(err => {
  if (err instanceof LogbookError) console.error(err.message);
  else console.error(`solidvibes logbook failed: ${err instanceof SyntaxError ? err.name : err.message}`);
  process.exit(1);
});
