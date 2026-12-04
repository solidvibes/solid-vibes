// Finds each project's app icon in its own folder, read only, for the page's project badges.
import fs from 'node:fs';
import path from 'node:path';
import { projectOf } from './summary.mjs';

const SKIP = new Set(['node_modules', '.git', 'build', 'dist', 'Pods', '.dart_tool', '.claude', 'coverage', 'example',
  'examples', 'Archive', '.next', '.astro', 'DerivedData', 'vendor', '.build', 'tmp', '.venv', 'target']);
const MAX_DEPTH = 6;
const MAX_ENTRIES = 20000;
const MAX_BYTES = 256 * 1024;
const HEAD = 64 * 1024;

function pngWidth(file) {
  const b = Buffer.alloc(24);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, b, 0, 24, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(4) !== 0x0d0a1a0a) return 0;
  const w = b.readUInt32BE(16);
  return w === b.readUInt32BE(20) ? w : 0;
}

// Lower is better: app icons first, then a site's svg favicon, then any other icon file.
function tier(rel, name) {
  if (name.endsWith('.svg')) return name === 'favicon.svg' ? 1 : -1;
  if (!name.endsWith('.png')) return -1;
  if (rel.includes('AppIcon.appiconset/') || /\/mipmap-x+hdpi\/ic_launcher\.png$/.test('/' + rel)
    || ['Icon-192.png', 'apple-touch-icon.png', 'app_icon.png'].includes(name)) return 0;
  if (name === 'icon.png' || name === 'favicon.png') return 2;
  return -1;
}

export function findIcon(root, home = null) {
  if (home && (home === root || home.startsWith(root.replace(/\/?$/, '/')))) return null;
  let best = null, seen = 0;
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of entries) {
      if (++seen > MAX_ENTRIES) return;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < MAX_DEPTH && !SKIP.has(e.name)) walk(full, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      const rel = path.relative(root, full);
      const t = tier(rel, e.name);
      if (t < 0) continue;
      let w = 180;
      try {
        const size = fs.statSync(full).size;
        if (!size || size > MAX_BYTES) continue;
        if (e.name.endsWith('.png')) w = pngWidth(full);
      } catch {
        continue;
      }
      if (e.name.endsWith('.png') && (w < 64 || (t === 0 && w > 512))) continue;
      const score = [t, Math.abs(w - 180), rel.length];
      if (!best || cmp(score, best.score) < 0) best = { full, score };
    }
  };
  walk(root, 0);
  if (!best) return null;
  const type = best.full.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
  try {
    return `data:${type};base64,${fs.readFileSync(best.full).toString('base64')}`;
  } catch {
    return null;
  }
}

function cmp(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

// The folder Claude Code worked in, from the first cwd in one of the session's transcripts still on disk.
function rootOf(session) {
  for (const file of Object.keys(session.parts)) {
    let text;
    try {
      const fd = fs.openSync(file, 'r');
      const b = Buffer.alloc(HEAD);
      try {
        text = b.toString('utf8', 0, fs.readSync(fd, b, 0, HEAD, 0));
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      continue;
    }
    const m = text.match(/"cwd":("(?:[^"\\]|\\.)*")/);
    if (!m) continue;
    const cwd = JSON.parse(m[1]);
    const root = cwd.replace(/\/\.claude\/worktrees\/.*$/, '').replace(/\/+$/, '');
    if (fs.existsSync(root)) return root;
  }
  return null;
}

// { project: data URL } for every project whose folder still exists and has an icon.
export function projectIcons(sessions, home) {
  const tried = new Map();
  const list = [...sessions.values()].sort((a, b) => Object.keys(b.parts).length - Object.keys(a.parts).length);
  for (const s of list) {
    const p = projectOf(s, home);
    if (tried.get(p)) continue;
    const root = rootOf(s);
    if (!root) continue;
    tried.set(p, findIcon(root, home) || 'none');
  }
  const out = {};
  for (const [p, v] of tried) if (v !== 'none') out[p] = v;
  return out;
}
