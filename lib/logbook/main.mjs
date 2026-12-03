// solidvibes logbook [--rebuild] [--html <file>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LogbookError, promptCounts, storeDir, update } from './store.mjs';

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
    keys.add(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'));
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
      ? `; ${plural(res.kept, 'session', 'sessions')} whose transcripts are gone were kept as they were, counted by the older rules.`
      : '.'));
  }
  if (!days.length) {
    console.log(`No Claude Code sessions found in ${tilde(res.root, home)}.`);
    return;
  }
  const prompts = Object.values(promptCounts(home)).reduce((n, c) => n + c, 0);
  const sessions = days.reduce((n, d) => n + d.sessions, 0);
  const since = new Date(days[0].day + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const week = lastDays(7, Date.now());
  const recent = days.filter(d => week.has(d.day));
  const sum = k => recent.reduce((n, d) => n + d[k], 0);
  console.log(`Kept: ${plural(sessions, 'session', 'sessions')} since ${since}, ${fn(prompts)} of your prompts. ` +
    `Last 7 days: ${fh(sum('claudeSecs'))} Claude, ${fh(sum('yourSecs'))} you, $${fn(sum('cost'))} at API prices.`);
}

main().catch(err => {
  if (err instanceof LogbookError) console.error(err.message);
  else console.error(`solidvibes logbook failed: ${err instanceof SyntaxError ? err.name : err.message}`);
  process.exit(1);
});
