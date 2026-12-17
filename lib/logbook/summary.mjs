// Turns stored sessions into page rows, days and the page's data. Cost comes from prices.json at read time.
import fs from 'node:fs';
import { PAUSE, projectFromFolder } from './read.mjs';

const COUNTS = ['typed', 'interrupts', 'refused', 'corrections', 'questions', 'steps', 'helperSteps', 'helpers',
  'outTokens', 'plans', 'prs', 'merges', 'commits', 'reviews'];

export function loadPrices() {
  const p = JSON.parse(fs.readFileSync(new URL('./prices.json', import.meta.url), 'utf8'));
  return { date: p.date, table: p.models };
}

function union(segs) {
  const out = [];
  for (const [a, b] of [...segs].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a - last[1] <= PAUSE) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const add = (into, from) => {
  for (const [k, v] of Object.entries(from || {})) into[k] = (into[k] || 0) + v;
};

// Each pause that ends a stretch still counts as PAUSE of work.
const activeOf = segs => segs.reduce((n, [a, b]) => n + b - a, 0) + PAUSE * Math.max(0, segs.length - 1);

export function mergeParts(session) {
  const m = { segs: [], your: [], helperTime: 0, tokens: {}, sv: {}, skills: {} };
  for (const k of COUNTS) m[k] = 0;
  for (const p of Object.values(session.parts)) {
    for (const k of COUNTS) m[k] += p[k] || 0;
    if (p.kind === 'helper') m.helperTime += activeOf(p.segs || []);
    else m.segs.push(...(p.segs || []));
    m.your.push(...(p.your || []));
    add(m.sv, p.sv);
    add(m.skills, p.skills);
    for (const [model, t] of Object.entries(p.tokens || {})) add(m.tokens[model] || (m.tokens[model] = {}), t);
  }
  m.segs = union(m.segs);
  m.your.sort((a, b) => a[0] - b[0]);
  return m;
}

export function projectOf(session, home) {
  if (session.project) return session.project;
  const [file, part] = Object.entries(session.parts)[0] || [];
  if (!file) return session.id;
  const parts = file.split('/');
  return projectFromFolder(parts[parts.length - (part.kind === 'helper' ? 4 : 2)], home);
}

function priced(tokens, table) {
  let cost = 0;
  const out = {};
  for (const [model, t] of Object.entries(tokens)) {
    const p = table[model];
    const c = p ? ((t.in || 0) * p.in + (t.out || 0) * p.out + (t.write || 0) * p.write + (t.read || 0) * p.read) / 1e6 : 0;
    out[model] = { in: t.in || 0, out: t.out || 0, write: t.write || 0, read: t.read || 0, n: t.n || 0, cost: c };
    cost += c;
  }
  return { tokens: out, cost };
}

const toMin = ([a, b]) => [Math.round(a / 60e3), Math.max(1, Math.round((b - a) / 60e3))];

// The page's row for one session, or null for a session with no times or nothing typed and no steps.
export function summarize(session, prices, home, prompts = 0) {
  const m = mergeParts(session);
  if (!m.segs.length || (!m.typed && !m.steps)) return null;
  const active = activeOf(m.segs);
  const longest = Math.max(...m.segs.map(([a, b]) => b - a));
  const { tokens, cost } = priced(m.tokens, prices.table);
  const row = {
    id: session.id, project: projectOf(session, home),
    start: m.segs[0][0], end: m.segs[m.segs.length - 1][1],
    active: Math.round(active / 1000), agent: Math.round((active + m.helperTime) / 1000), longest: Math.round(longest / 1000),
    segs: m.segs.map(toMin), your: m.your.map(toMin),
    typed: m.typed, interrupts: m.interrupts, refused: m.refused, corrections: m.corrections, questions: m.questions,
    steps: m.steps, helperSteps: m.helperSteps, helpers: m.helpers, cost: Math.round(cost * 100) / 100, outTokens: m.outTokens,
    tokens, sv: m.sv, skills: m.skills,
    plansWritten: m.plans, prs: m.prs, merges: m.merges, commits: m.commits, reviews: m.reviews, prompts,
  };
  const yourSecs = Math.round(m.your.reduce((n, [a, b]) => n + b - a, 0) / 1000);
  const unpriced = {};
  for (const [model, t] of Object.entries(m.tokens)) if (!prices.table[model]) unpriced[model] = t.n || 0;
  return { row, yourSecs, unpriced };
}

export function dayKey(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// One line per local day, a session counted on the day it started.
export function dayRows(sessions, prices, home) {
  const days = new Map();
  for (const s of sessions.values()) {
    const r = summarize(s, prices, home);
    if (!r) continue;
    const k = dayKey(r.row.start);
    const d = days.get(k) || { day: k, sessions: 0, typed: 0, claudeSecs: 0, agentSecs: 0, yourSecs: 0, cost: 0, prs: 0, merges: 0, plans: 0, commits: 0 };
    days.set(k, d);
    d.sessions++;
    d.typed += r.row.typed;
    d.claudeSecs += r.row.active;
    d.agentSecs += r.row.agent;
    d.yourSecs += r.yourSecs;
    d.cost = Math.round((d.cost + r.row.cost) * 100) / 100;
    d.prs += r.row.prs;
    d.merges += r.row.merges;
    d.plans += r.row.plansWritten;
    d.commits += r.row.commits;
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

const noon = ms => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime();
};

// The page's DATA: the prototype's shape, every stored session, days spanning the whole history.
export function pageData({ sessions, prices, home, prompts = {}, icons = {}, stats = {}, now = Date.now() }) {
  const rows = [];
  const unpriced = {};
  for (const s of sessions.values()) {
    const r = summarize(s, prices, home, prompts[s.id] || 0);
    if (!r) continue;
    rows.push(r.row);
    add(unpriced, r.unpriced);
  }
  rows.sort((a, b) => a.start - b.start);
  const days = rows.length ? Math.round((noon(now) - noon(rows[0].start)) / 86400e3) + 1 : 1;
  return {
    generated: now, days, tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    prices: { date: prices.date, table: prices.table }, stats: { ...stats, unpriced }, icons, sessions: rows,
  };
}
