// Turns one transcript entry into counts on a Part. Pure: no files, no clock.

export const PAUSE = 300e3;
export const YOUR_CAP = 600e3;
const CORRECTION = /^(no[,.! ]|nope\b|stop\b|again\b|why (did|didn'?t|are|is) |don'?t |that'?s (wrong|not)|wrong\b|you (forgot|didn'?t|missed)|not what)/i;
const SV_STEPS = ['brainstorm', 'plan', 'brief', 'go', 'review', 'verify', 'release', 'visual', 'design', 'interview', 'hello', 'bye', 'update', 'cleanup'];
const PLAN_FILE = /\/docs\/plans\/[^/]+\.md$/;
const PR_URL = /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+/;
const NOT_TYPED = /^(<|Base directory|Another Claude|Caveat|This session is being continued)/;

export function emptyPart(kind, ino = '') {
  return {
    kind, ino, size: 0, offset: 0, lastTs: null, pending: {}, ids: [], segs: [], your: [],
    typed: 0, interrupts: 0, refused: 0, corrections: 0, questions: 0, steps: 0, helperSteps: 0, helpers: 0,
    outTokens: 0, tokens: {}, sv: {}, skills: {}, plans: 0, prs: 0, merges: 0, commits: 0, reviews: 0,
  };
}

const str = v => (typeof v === 'string' ? v : '');
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

export function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(b => obj(b) && b.type === 'text').map(b => str(b.text)).join('\n');
}

// A timestamp at most PAUSE from a stretch joins it; stretches at most PAUSE apart merge.
export function addTime(segs, t) {
  const last = segs[segs.length - 1];
  if (last && t >= last[0] && t - last[1] <= PAUSE) {
    if (t > last[1]) last[1] = t;
    return;
  }
  if (!last || t - last[1] > PAUSE) {
    segs.push([t, t]);
    return;
  }
  let s = t, e = t;
  const keep = [];
  for (const g of segs) {
    if (g[0] - e <= PAUSE && s - g[1] <= PAUSE) {
      s = Math.min(s, g[0]);
      e = Math.max(e, g[1]);
    } else keep.push(g);
  }
  keep.push([s, e]);
  keep.sort((a, b) => a[0] - b[0]);
  segs.splice(0, segs.length, ...keep);
}

export function projectFromCwd(cwd) {
  const p = cwd.replace(/\/\.claude\/worktrees\/.*$/, '').replace(/\/+$/, '');
  return p.slice(p.lastIndexOf('/') + 1);
}

export function projectFromFolder(dir, home) {
  const prefix = '-' + home.replace(/[^a-zA-Z0-9]/g, '-').replace(/^-/, '') + '-';
  const p = dir.startsWith(prefix) ? dir.slice(prefix.length) : dir;
  return p.replace(/--claude-worktrees-.*$/, '').replace(/^-+/, '') || dir;
}

function addSkill(p, name) {
  p.skills[name] = (p.skills[name] || 0) + 1;
  const step = name.replace(/^sv(-pro)?:/, '');
  if (/^sv:/.test(name) && SV_STEPS.includes(step)) p.sv[step] = (p.sv[step] || 0) + 1;
  if (name === 'sv:review') p.reviews++;
}

function addUsage(p, model, u) {
  const k = p.tokens[model] || (p.tokens[model] = { in: 0, out: 0, write: 0, read: 0, n: 0 });
  k.in += num(u.input_tokens);
  k.out += num(u.output_tokens);
  k.write += num(u.cache_creation_input_tokens);
  k.read += num(u.cache_read_input_tokens);
  k.n++;
  p.outTokens += num(u.output_tokens);
}

// Outcomes that only count once their result says they happened.
function watch(p, b, input) {
  const id = str(b.id);
  if (!id) return;
  if (b.name === 'Write' && PLAN_FILE.test(str(input.file_path))) p.pending[id] = 'plan';
  if (b.name === 'Bash') {
    const c = str(input.command);
    if (/\bgh pr create\b/.test(c)) p.pending[id] = 'pr';
    else if (/\bgh pr merge\b/.test(c) && !/--auto\b/.test(c)) p.pending[id] = 'merge';
  }
}

function commits(p, b, input) {
  if (b.name === 'Bash') p.commits += (str(input.command).match(/\bgit commit\b/g) || []).length;
}

function countTool(p, b) {
  p.steps++;
  const input = obj(b.input) || {};
  if (b.name === 'Agent' || b.name === 'Task') {
    p.helpers++;
    if (/review/i.test(str(input.description))) p.reviews++;
  }
  if (b.name === 'AskUserQuestion') p.questions++;
  if (b.name === 'Skill' && str(input.skill)) addSkill(p, input.skill);
  watch(p, b, input);
  commits(p, b, input);
}

// Inside a helper only the outcomes count: review and verify skills, plans, pull requests, merges, commits.
function countHelperTool(p, b) {
  p.helperSteps++;
  const input = obj(b.input) || {};
  if (b.name === 'Skill' && /^sv:(review|verify)$/.test(str(input.skill))) addSkill(p, input.skill);
  watch(p, b, input);
  commits(p, b, input);
}

function onAssistant(p, e, ctx) {
  const m = obj(e.message) || {};
  const u = obj(m.usage);
  const id = str(m.id), model = str(m.model);
  if (u && id && model && model !== '<synthetic>' && !ctx.seen.has(id)) {
    ctx.seen.add(id);
    p.ids.push(id);
    addUsage(p, model, u);
  }
  if (!Array.isArray(m.content)) return;
  for (const b of m.content) {
    if (!obj(b) || b.type !== 'tool_use') continue;
    if (p.kind === 'helper') countHelperTool(p, b);
    else countTool(p, b);
  }
}

function settle(p, kind, b, result) {
  const text = textOf(b.content);
  const ok = b.is_error !== true;
  const pr = obj(obj(result.gitOperation)?.pr);
  if (kind === 'pr') {
    if (pr ? pr.action === 'created' && str(pr.url) : ok && PR_URL.test(text) && !text.includes('already exists')) p.prs++;
  } else if (kind === 'merge') {
    if (pr ? pr.action === 'merged' : ok && !str(result.backgroundTaskId) && !/running in background/i.test(text)) p.merges++;
  } else if (kind === 'plan') {
    if (typeof result.type === 'string' ? result.type === 'create' : text.startsWith('File created successfully')) p.plans++;
  }
}

function onResults(p, e, content) {
  if (!Array.isArray(content)) return;
  const result = obj(e.toolUseResult) || {};
  for (const b of content) {
    if (!obj(b) || b.type !== 'tool_result') continue;
    const id = str(b.tool_use_id);
    if (p.kind === 'main') {
      const r = JSON.stringify(b.content || '').slice(0, 400).toLowerCase();
      if (r.includes("doesn't want to proceed") || r.includes('user rejected') || (r.includes('permission') && r.includes('denied'))) p.refused++;
    }
    if (id && Object.hasOwn(p.pending, id)) {
      const kind = p.pending[id];
      delete p.pending[id];
      settle(p, kind, b, result);
    }
  }
}

function typed(p, e, t, text, ctx) {
  p.typed++;
  if (CORRECTION.test(text.trimStart())) p.corrections++;
  p.your.push([Math.max(Math.min(p.lastTs ?? t, t), t - YOUR_CAP), t]);
  const uuid = str(e.uuid);
  if (uuid && text) ctx.prompts.push({ uuid, t, text });
}

function onUser(p, e, t, ctx) {
  const c = (obj(e.message) || {}).content;
  onResults(p, e, c);
  const txt = textOf(c);
  const cmd = txt.match(/<command-name>\/?([^<]+)<\/command-name>/);
  if (cmd) addSkill(p, cmd[1].trim());
  if (txt.includes('[Request interrupted by user')) {
    p.interrupts++;
    return;
  }
  if (!txt || e.isMeta === true || e.isSidechain === true) return;
  if (NOT_TYPED.test(txt.trimStart()) && !cmd) return;
  let text = txt;
  if (cmd) {
    const name = cmd[1].trim();
    const args = (txt.match(/<command-args>([\s\S]*?)<\/command-args>/) || [])[1]?.trim() || '';
    text = '/' + name + (args ? ' ' + args : '');
  }
  typed(p, e, t, text, ctx);
}

function onAttachment(p, e, t, ctx) {
  const a = obj(e.attachment);
  if (!a || a.type !== 'queued_command' || a.commandMode !== 'prompt' || a.humanTurn === false) return;
  const text = textOf(a.prompt);
  if (text) typed(p, e, t, text, ctx);
}

// ctx: { part, sessionId, seen: Set of message ids already counted, prompts: [] to append to, cwd }
export function readEntry(e, ctx) {
  if (!obj(e)) return;
  const t = typeof e.timestamp === 'string' ? Date.parse(e.timestamp) : NaN;
  if (!Number.isFinite(t)) return;
  const p = ctx.part;
  const copied = typeof e.sessionId === 'string' && e.sessionId !== ctx.sessionId;
  if (p.kind === 'main' && copied && (e.type === 'user' || e.type === 'assistant' || e.type === 'attachment')) return;
  if (!ctx.cwd && str(e.cwd)) ctx.cwd = e.cwd;
  if (p.kind === 'helper') {
    addTime(p.segs, t);
    if (e.type === 'assistant') onAssistant(p, e, ctx);
    else if (e.type === 'user') onResults(p, e, (obj(e.message) || {}).content);
    return;
  }
  addTime(p.segs, t);
  if (e.type === 'assistant') onAssistant(p, e, ctx);
  else if (e.type === 'user') onUser(p, e, t, ctx);
  else if (e.type === 'attachment') onAttachment(p, e, t, ctx);
  if (!stampedWithPrompt(e)) p.lastTs = t;
}

// Queue lines and hook attachments are written a moment before the prompt they belong to.
function stampedWithPrompt(e) {
  if (e.type === 'queue-operation') return true;
  return e.type === 'attachment' && (obj(e.attachment) || {}).type !== 'queued_command';
}
