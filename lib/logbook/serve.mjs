// The page: built from page.html with the data and fonts inlined, served on 127.0.0.1 behind a random token.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { isSessionId, readPrompts } from './store.mjs';

export const CSP = "default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; img-src data:; connect-src 'self'";

const FONTS = [
  ['Newsreader', 'newsreader-latin-wght-normal.woff2', '200 800'],
  ['Instrument Sans', 'instrument-sans-latin-wght-normal.woff2', '400 700'],
];

function fontFaces() {
  return FONTS.map(([family, file, weight]) => {
    const b64 = fs.readFileSync(new URL(`./fonts/${file}`, import.meta.url)).toString('base64');
    return `@font-face{font-family:"${family}";font-style:normal;font-display:swap;font-weight:${weight};src:url(data:font/woff2;base64,${b64}) format("woff2")}`;
  }).join('\n');
}

// live: the served page, which can fetch prompts. Otherwise a file: numbers only, no requests at all.
export function buildPage(data, { live }) {
  let tpl = fs.readFileSync(new URL('./page.html', import.meta.url), 'utf8');
  if (!live) tpl = tpl.replace("connect-src 'self'", "connect-src 'none'");
  const json = JSON.stringify({ ...data, live }).replace(/</g, '\\u003c');
  return tpl.replace('/*LOGBOOK_FONTS*/', () => fontFaces()).replace('/*LOGBOOK_DATA*/null', () => json);
}

const HEADERS = {
  'Content-Security-Policy': `${CSP}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'linux' ? 'xdg-open' : null;
  if (cmd) execFile(cmd, [url], () => {});
}

// Serves the page and each known session's prompts until the process ends. Resolves once listening.
export function serve({ html, home, ids, open }) {
  const token = crypto.randomBytes(32).toString('hex');
  const base = `/${token}/`;
  let host = '';
  const send = (res, status, type, body) => {
    res.writeHead(status, { ...HEADERS, 'Content-Type': type });
    res.end(body);
  };
  const server = http.createServer((req, res) => {
    if (req.headers.host !== host) return send(res, 403, 'text/plain; charset=utf-8', 'Forbidden');
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
    }
    if (req.url === base) return send(res, 200, 'text/html; charset=utf-8', html);
    if (req.url.startsWith(`${base}prompts/`)) {
      const id = req.url.slice(base.length + 'prompts/'.length);
      if (isSessionId(id) && ids.has(id)) return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(readPrompts(home, id)));
    }
    send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      host = `127.0.0.1:${port}`;
      const url = `http://${host}${base}`;
      if (open) open(url);
      resolve({ server, url, port, token });
    });
  });
}
