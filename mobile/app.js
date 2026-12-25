/* Study Tracker for phones. Plain JS, no build step, like the desktop app.

   Data: the connector's /app/<key>/state returns the same data.json the PC pushes. Edits become ops
   (topic, log, score, practice, daily), are applied locally straight away, wait in an outbox, and are
   POSTed to /app/<key>/ops. The PC applies them exactly like MCP edits. With no connector set up the
   app runs on the demo data and edits stay on the phone.

   Layouts (picked from the screen, or forced in Settings):
     cover  narrow and tall, e.g. a Fold's outer screen: today's list, quick-fire quiz, due reviews
     phone  a normal phone: five tabs
     wide   a Fold opened out, a tablet or landscape: side rail and two panes (question + scratchpad) */
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 864e5;
const pad2 = n => String(n).padStart(2, '0');
const isoDate = t => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const todayISO = () => isoDate(Date.now());
const parseISO = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const dayDiff = (a, b) => Math.round((parseISO(b) - parseISO(a)) / DAY);
const addDays = (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return isoDate(d); };
const weekStart = (iso = todayISO()) => addDays(iso, -((parseISO(iso).getDay() + 6) % 7));
const fmtDate = (iso, o = { day: 'numeric', month: 'short' }) => parseISO(iso).toLocaleDateString('en-GB', o);
const fmtMins = m => { m = Math.round(m); if (m < 60) return `${m}m`; const h = Math.floor(m / 60), r = m % 60; return r ? `${h}h ${r}m` : `${h}h`; };
const fmtSec = s => (s >= 60 ? `${Math.floor(s / 60)}:${pad2(s % 60)}` : `${s}s`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'topic';
const buzz = () => { try { navigator.vibrate && navigator.vibrate(8); } catch { /* not supported */ } };
function ago(t) {
  if (!t) return '–';
  const m = (Date.now() - t) / 6e4;
  if (m < 1) return 'just now';
  if (m < 60) return `${Math.round(m)} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}
const col = v => (v <= 0 ? '#3b4354' : `hsl(${5 + (v - 1) * 9.6} 90% ${56 + (v - 1) * 0.7}%)`);   /* same scale as the PC app */

const STAGES = [
  { label: 'Not started', color: '#3b4354' }, { label: 'Taught', color: '#ff8f5c' }, { label: 'Notes', color: '#ffcf4d' },
  { label: 'Practised', color: '#5ab8ff' }, { label: 'Confident', color: '#3ddc84' },
];
const RAG = {
  red: { label: 'Red', color: '#ff5c7a', days: 2, hint: 'Couldn’t start it' },
  amber: { label: 'Amber', color: '#ffc14d', days: 7, hint: 'Needed notes or made slips' },
  green: { label: 'Green', color: '#3ddc84', days: 21, hint: 'Unseen question, no notes' },
};
const RAG_RANK = { red: 0, amber: 1, green: 2 };
const ACTIVITIES = ['Class', 'Study session', 'Notes', 'Questions', 'Past paper', 'Flashcards / recall', 'Review', 'Homework', 'Other'];
const SCORE_KINDS = ['Class test', 'End-of-chapter test', 'Homework', 'Mock', 'Past paper', 'Other'];
const P = window.Practice, LR = window.Learning;
const SVG = p => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICON = {
  today: SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>'),
  practice: SVG('<path d="M4 19V5M4 19h16"/><path d="m7 14 4-4 3 3 5-6"/>'),
  quiz: SVG('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.2v.1"/>'),
  due: SVG('<path d="M12 7v5l3 2"/><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3 4v4h4"/>'),
  topics: SVG('<path d="M4 5h16M4 12h16M4 19h10"/>'),
  papers: SVG('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>'),
  log: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  back: SVG('<path d="m15 18-6-6 6-6"/>'),
  close: SVG('<path d="M6 6l12 12M18 6 6 18"/>'),
  pen: SVG('<path d="M4 20l4-1 11-11-3-3L5 16z"/>'),
  undo: SVG('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  trash: SVG('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  mistakes: SVG('<path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.4v.1"/>'),
  link: SVG('<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>'),
};

/* ---------- persisted state ---------- */
const KEY = 'stm-v2';
let S = null;                       // { source, conn, snap: { data, curriculum, pushedAt, pending }, outbox, view, lastSync }
let RES = { units: {}, topics: {} };
let D = null, M = null;             // data with pending edits applied, and the curriculum model
const UI = {
  tab: 'today', layout: 'phone', status: 'demo', err: '', stack: [], sheet: null, stale: false,
  subject: null, unit: null, sel: null,                  // topics browser + the topic open in the side pane
  src: 'esat', mod: 'mix', q: null, qStart: 0, picked: null, secs: 0, recent: [], refTimers: {},
  group: 'maths', strokes: [], penSeen: false,
};
function saveState() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage full or blocked: keeps working in memory */ } }

async function fetchJSON(path) { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.json(); }
async function demoSnap() {
  const man = await fetchJSON('../curriculum/manifest.json');
  const curriculum = await Promise.all(man.files.map(f => fetchJSON(`../curriculum/${f}`)));
  const demo = await fetchJSON('../demo/data.json');
  const end = demo.trend && demo.trend.length ? demo.trend[demo.trend.length - 1].d : todayISO();
  return { data: shiftDays(demo, dayDiff(end, todayISO())), curriculum, pushedAt: Date.now(), pending: 0 };
}
/* The demo data ends on a fixed day: move every date so it ends today (same as the PC demo). */
function shiftDays(v, n) {
  if (typeof v === 'string') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? addDays(v, n) : v;
  if (typeof v === 'number') return v > 1e12 ? v + n * DAY : v;
  if (Array.isArray(v)) return v.map(x => shiftDays(x, n));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [shiftDays(k, n), shiftDays(x, n)]));
  return v;
}
async function loadState() {
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { S = null; }
  if (!S || !S.snap || !S.snap.data) {
    let conn = null;
    try { const old = JSON.parse(localStorage.getItem('stm-v1') || 'null'); if (old && old.conn && old.conn.url) conn = old.conn; } catch { /* no earlier app */ }
    S = { source: conn ? 'live' : 'demo', conn, snap: await demoSnap(), outbox: [], view: 'auto', lastSync: 0 };
    if (conn) S.snap.stale = true;                 // shows demo until the first sync replaces it
  }
  S.outbox = S.outbox || []; S.view = S.view || 'auto';
  try { RES = { units: {}, topics: {}, ...(await fetchJSON('../curriculum/resources.json')) }; } catch { /* links are optional */ }
  derive();
}

/* ---------- ops: same effect as the connector's applyOp ---------- */
function normalise(d) {
  const out = { ...d };
  for (const k of ['units', 'topics', 'activity']) out[k] = { ...(out[k] || {}) };
  for (const k of ['log', 'scores', 'exams', 'practice']) out[k] = [...(out[k] || [])];
  out.custom = { units: [], topics: {}, ...(out.custom || {}) };
  out.settings = { ...(out.settings || {}) };
  for (const k of ['answers', 'topicLog']) if (Array.isArray(out[k])) out[k] = out[k].map(x => ({ ...x }));
  return LR.ensure(out);
}
function applyOp(data, op) {
  if (LR.applyOp(data, op)) return;
  if (op.type === 'topic') {
    const cur = { ...(data.topics[op.key] || {}) };
    if ('stage' in op) { cur.stage = op.stage; cur.at = op.at; if (op.stage > 0) cur.taughtAt = cur.taughtAt || op.at; }
    if ('rag' in op) {
      if (op.rag) { cur.rag = op.rag; cur.reviewedAt = op.at; cur.at = op.at; } else { delete cur.rag; delete cur.conf; delete cur.reviewedAt; }
    }
    if ('note' in op) { if (op.note) cur.note = op.note; else delete cur.note; }
    if (cur.stage || cur.rag || cur.note) data.topics[op.key] = cur; else delete data.topics[op.key];
    LR.recordTopic(data, op.key, op, op.at, op.src || 'phone');
  } else if (op.type === 'log' && !data.log.some(e => e.id === op.entry.id)) data.log.push(op.entry);
  else if (op.type === 'score' && !data.scores.some(e => e.id === op.entry.id)) data.scores.push(op.entry);
  else if (op.type === 'practice' && !data.practice.some(e => e.id === op.entry.id)) data.practice.push(op.entry);
  else if (op.type === 'practice-del') data.practice = data.practice.filter(e => e.id !== op.id);
  else if (op.type === 'daily') data.settings.daily = { ...op.targets };
}
function derive() {
  D = normalise(structuredClone(S.snap.data));
  S.outbox.forEach(op => applyOp(D, op));
  M = buildModel(S.snap.curriculum, D);
}
function send(...list) {
  const d = S.source === 'live' ? null : normalise(S.snap.data);
  for (let op of list) {
    op = { ...op, at: op.at || Date.now(), cid: uid() };
    if (d) applyOp(d, op); else S.outbox.push(op);
  }
  if (d) S.snap.data = d;
  saveState(); derive(); render();
  if (S.source === 'live') setTimeout(sync, 60);
}
const topicOp = (key, change) => send({ type: 'topic', key, ...change });
function logPractice(entry, touchKey) {
  const id = uid();
  if (touchKey) autoTouch(touchKey);
  UI.lastTouch = touchKey || null;
  send({ type: 'practice', entry: { id, date: todayISO(), at: Date.now(), ...entry } });
  return id;
}

/* ---------- automatic time logging, like the desktop app ----------
   Answering questions and rating topics opens a session. Once you stop for 45 minutes it is logged
   (start to last activity, plus 5 minutes, at least 5), split across the chapters you worked on. */
const AUTO_GAP = 45, AUTO_PAD = 5, AUTO_MIN = 5;
function autoTouch(key) {
  closeAuto();
  const now = Date.now();
  if (!S.auto) S.auto = { startedAt: now, lastAt: now, touched: {} };
  S.auto.lastAt = now;
  S.auto.touched[key] = (S.auto.touched[key] || 0) + 1;
  saveState();
}
function closeAuto(force) {
  const a = S.auto;
  if (!a || (!force && Date.now() - a.lastAt < AUTO_GAP * 6e4)) return 0;
  S.auto = null;
  const keys = Object.keys(a.touched).filter(k => k.startsWith('subject:') || M.units.has(k));
  if (!keys.length) { saveState(); return 0; }
  const mins = Math.max(AUTO_MIN, Math.round((a.lastAt - a.startedAt) / 6e4) + AUTO_PAD), per = Math.floor(mins / keys.length);
  const n = Object.values(a.touched).reduce((x, y) => x + y, 0), date = isoDate(a.startedAt);
  send(...keys.map((k, i) => {
    const u = M.units.get(k), subject = u ? u.subject.id : k.slice(8);
    return { type: 'log', entry: { id: uid(), date, subject, unit: u ? k : '', minutes: Math.max(1, per + (i < mins % keys.length ? 1 : 0)), kind: 'Study session', note: `${plural(n, 'question')} and ratings on the phone`, at: a.lastAt } };
  }));
  return mins;
}
/* where a piece of work counts: a topic's chapter, or a subject when there is no topic */
function touchKeyFor(topicKey, fallback = 'maths') {
  const t = topicKey && M.topics.get(topicKey);
  if (t) return t.unit.key;
  return `subject:${M.subjects.some(s => s.id === fallback) ? fallback : 'maths'}`;
}
function autoChip() {
  const a = S.auto; if (!a) return '';
  const mins = Math.max(1, Math.round((Date.now() - a.startedAt) / 6e4));
  return `<div class="auto"><i></i><span class="grow">Logging time · ${fmtMins(mins)} so far<small>Saves itself once you stop for ${AUTO_GAP} min</small></span><button class="ghost" data-a="autosave">Save now</button></div>`;
}

/* ---------- sync ---------- */
const appURL = (c, path) => `${c.url.replace(/\/+$/, '')}/app/${encodeURIComponent(c.key)}/${path}`;
let syncing = false;
async function sync() {
  if (S.source !== 'live' || !S.conn || syncing) return;
  syncing = true; setStatus('syncing');
  const sent = S.outbox.slice(0, UI.single ? 1 : 100), ids = new Set(sent.map(o => o.cid));
  try {
    const r = sent.length
      ? await fetch(appURL(S.conn, 'ops'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops: sent }) })
      : await fetch(appURL(S.conn, 'state'), { cache: 'no-store' });
    if (r.status === 404) throw Object.assign(new Error('The connector didn’t recognise that URL or key.'), { fatal: true });
    const res = await r.json();
    if (!res.ok) {
      /* the connector saves a batch all or nothing: resend one at a time and drop only the edit it refuses */
      if (sent.length > 1) { UI.single = true; syncing = false; return sync(); }
      S.outbox = S.outbox.filter(o => !ids.has(o.cid));
      saveState(); derive();
      toast('One edit couldn’t be saved and was skipped. The rest went through.');
      throw Object.assign(new Error(`One edit was refused and dropped: ${res.error || 'sync failed'}`), { fatal: true, keepGoing: true });
    }
    if (!S.outbox.some(o => !ids.has(o.cid))) UI.single = false;
    S.snap = { data: res.data, curriculum: res.curriculum, pushedAt: res.pushedAt, pending: res.pending };
    S.outbox = S.outbox.filter(o => !ids.has(o.cid));
    S.lastSync = Date.now(); UI.err = '';
    saveState(); derive(); setStatus('synced');
  } catch (err) {
    UI.err = err.fatal ? err.message : navigator.onLine ? 'Couldn’t reach the connector.' : 'Offline. Edits send when you’re back online.';
    setStatus(err.fatal ? 'error' : 'offline');
  } finally {
    syncing = false;
    if (S.source === 'live' && S.outbox.some(o => !ids.has(o.cid)) && (UI.status === 'synced' || UI.single)) setTimeout(sync, 300);
  }
}
function setStatus(s) {
  UI.status = s;
  if (typing()) { UI.stale = true; const c = $('.sync'); if (c) c.outerHTML = syncChip(); return; }
  render();
}
async function connect(url, key) {
  url = url.trim().replace(/\/+$/, ''); key = key.trim();
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (!url && !key) return 'Both boxes are empty. Paste the connector URL and the app key.';
  if (!url) return 'Paste the connector URL into the first box.';
  if (!key) return 'Paste the app key into the second box.';
  try {
    const r = await fetch(appURL({ url, key }, 'state'), { cache: 'no-store' });
    if (r.status === 404) return 'Not found. Check the URL and the app key.';
    const res = await r.json();
    if (!res.ok) return res.error || 'The connector answered with an error.';
    S = { ...S, source: 'live', conn: { url, key }, outbox: [], lastSync: Date.now(), snap: { data: res.data, curriculum: res.curriculum, pushedAt: res.pushedAt, pending: res.pending } };
    saveState(); derive(); UI.status = 'synced'; UI.err = '';
    return null;
  } catch { return 'Couldn’t reach that URL. Check it, and that you have signal.'; }
}
async function disconnect() {
  S = { source: 'demo', conn: null, snap: await demoSnap(), outbox: [], view: S.view, lastSync: 0 };
  saveState(); derive(); UI.status = 'demo'; closeSheet(); render();
}

/* ---------- model: same keys as buildModel() in web/app.js ---------- */
function buildModel(curriculum, data) {
  const subjects = [], units = new Map(), topics = new Map();
  for (const s of curriculum) {
    const subject = { id: s.id, name: s.name, color: s.color, board: s.board, units: [] };
    subjects.push(subject);
    for (const c of s.courses) {
      const addUnit = (u, custom) => {
        const key = `${s.id}/${c.id}/${u.id}`, saved = data.units[key] || {};
        const unit = { key, name: u.name, course: c.name, subject, year: saved.year || u.year || 1, hidden: !!saved.hidden, type: u.type || 'stages', custom, topics: [] };
        const seen = new Set();
        const addTopic = t => {
          const name = typeof t === 'string' ? t : t.name, base = (typeof t === 'object' && t.id) || slug(name);
          let id = base, i = 2;
          while (seen.has(id)) id = `${base}-${i++}`;
          seen.add(id);
          const topic = { key: `${key}/${id}`, name, unit };
          unit.topics.push(topic); topics.set(topic.key, topic);
        };
        (u.topics || []).forEach(addTopic);
        (data.custom.topics[key] || []).forEach(addTopic);
        units.set(key, unit); subject.units.push(unit);
      };
      c.units.forEach(u => addUnit(u, false));
      data.custom.units.filter(u => u.subject === s.id && u.course === c.id).forEach(u => addUnit(u, true));
    }
  }
  return { subjects, units, topics };
}
const tp = key => D.topics[key] || {};
function review(t) {
  const p = tp(t.key);
  if (!p.rag || !p.reviewedAt || t.unit.type === 'checklist') return null;
  const dueISO = addDays(isoDate(p.reviewedAt), RAG[p.rag] ? RAG[p.rag].days : 7);
  return { dueISO, diff: dayDiff(todayISO(), dueISO) };
}
function dueTopics() {
  return [...M.topics.values()].filter(t => !t.unit.hidden).map(t => ({ t, r: review(t) })).filter(x => x.r && x.r.diff <= 0)
    .sort((a, b) => RAG_RANK[tp(a.t.key).rag] - RAG_RANK[tp(b.t.key).rag] || a.r.diff - b.r.diff);
}
function unitStats(u) {
  const c = { red: 0, amber: 0, green: 0 }; let st = 0;
  u.topics.forEach(t => { const p = tp(t.key); st += p.stage || 0; if (c[p.rag] !== undefined) c[p.rag]++; });
  return { ...c, pct: u.topics.length ? Math.round(st / (u.topics.length * 4) * 100) : 0 };
}
const daily = () => P.daily(D, { today: todayISO(), dueCount: dueTopics().length });
const subjectById = id => M.subjects.find(s => s.id === id) || { id, name: id === 'other' ? 'Other' : id, color: '#8a93a8' };

/* ---------- layout ---------- */
function layoutFor() {
  if (S && S.view !== 'auto') return S.view;
  const w = innerWidth, h = innerHeight;
  if (w >= 600) return 'wide';
  if (w < 400 || h / w >= 2.3) return 'cover';
  return 'phone';
}
const TABS = {
  cover: [['today', 'Today', ICON.today], ['quiz', 'Quiz', ICON.quiz], ['due', 'Due', ICON.due]],
  phone: [['today', 'Today', ICON.today], ['practice', 'Practice', ICON.practice], ['topics', 'Topics', ICON.topics], ['papers', 'Papers', ICON.papers], ['log', 'Log', ICON.log]],
  wide: [['today', 'Today', ICON.today], ['practice', 'Practice', ICON.practice], ['mistakes', 'Mistakes', ICON.mistakes], ['topics', 'Topics', ICON.topics], ['papers', 'Papers', ICON.papers], ['log', 'Log', ICON.log]],
};
/* tabs that exist in one layout but not another map across when the screen changes (fold/unfold) */
const TAB_MAP = { cover: { practice: 'quiz', topics: 'due', papers: 'today', log: 'today', mistakes: 'today' }, phone: { quiz: 'practice', due: 'practice', mistakes: 'today' }, wide: { quiz: 'practice', due: 'practice' } };

/* ---------- render ---------- */
const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
function render() {
  if (!D) return;
  const L = layoutFor();
  if (L !== UI.layout) {                              /* folded or unfolded: carry on with the same thing */
    const was = UI.tab;
    UI.layout = L;
    if (TAB_MAP[L][was]) UI.tab = TAB_MAP[L][was];
    if (was === 'due') UI.src = 'review'; else if (was === 'quiz') UI.src = 'esat';
  }
  if (!TABS[L].some(t => t[0] === UI.tab)) UI.tab = 'today';
  const scrolls = {};
  document.querySelectorAll('[data-scroll]').forEach(el => { scrolls[el.dataset.scroll] = el.scrollTop; });
  const app = $('#app');
  app.className = `app ${L}`;
  app.innerHTML = L === 'wide' ? wideHTML() : `${topBar()}<main class="pane" data-scroll="${UI.tab}">${screen(UI.tab, L)}</main>${tabBar(L)}`;
  document.querySelectorAll('[data-scroll]').forEach(el => { if (scrolls[el.dataset.scroll]) el.scrollTop = scrolls[el.dataset.scroll]; });
  if (UI.sheet) drawSheet();
  mountScratch();
  UI.stale = false;
}
function topBar() {
  const d = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return `<header class="top"><div class="brand"><span class="mark"></span><span>${d}</span></div>${syncChip()}</header>`;
}
function syncChip() {
  const s = UI.status, label = s === 'demo' ? 'Demo' : s === 'synced' ? 'Synced' : s === 'syncing' ? 'Syncing' : s === 'offline' ? 'Offline' : 'Sync error';
  const n = S.outbox.length;
  return `<button class="sync ${s}" data-a="settings" aria-label="Sync: ${label}. Open settings"><i></i>${label}${n ? ` · ${n}` : ''}</button>`;
}
function tabBar(L) {
  const badge = { today: daily().left, due: dueTopics().length, quiz: 0 };
  return `<nav class="tabs">${TABS[L].map(([id, label, icon]) => `<button class="${UI.tab === id ? 'on' : ''}" data-a="tab" data-tab="${id}" aria-label="${label}">
    ${icon}<span>${label}</span>${badge[id] ? `<b>${badge[id]}</b>` : ''}</button>`).join('')}</nav>`;
}
function screen(tab, L) {
  if (tab === 'today') return viewToday(L);
  if (tab === 'quiz') return `<div class="screen">${esatQuiz(L)}</div>`;
  if (tab === 'due') return `<div class="screen"><h1 class="h">Due <span class="big">${dueTopics().length}</span></h1>${reviewList(L)}</div>`;
  if (tab === 'practice') return viewPractice(L);
  if (tab === 'topics') return viewTopics(L);
  if (tab === 'papers') return viewPapers(L);
  if (tab === 'log') return viewLog(L);
  return '';
}

/* Unfolded: a rail, then a main pane and a side pane that change with the tab. */
function wideHTML() {
  const rail = `<nav class="rail"><div class="brand"><span class="mark"></span></div>${TABS.wide.map(([id, label, icon]) => `<button class="${UI.tab === id ? 'on' : ''}" data-a="tab" data-tab="${id}">${icon}<span>${label}</span>${id === 'today' && daily().left ? `<b>${daily().left}</b>` : ''}</button>`).join('')}
    <div class="grow"></div>${syncChip()}</nav>`;
  let left, right;
  if (UI.tab === 'practice' && UI.src === 'esat') { left = viewPractice('wide'); right = scratchPane(); }
  else if (UI.tab === 'practice') { left = viewPractice('wide'); right = statsPane(); }
  else if (UI.tab === 'topics') { left = viewTopics('wide'); right = UI.sel ? `<div class="screen">${topicPanel(UI.sel)}</div>` : unitPane(); }
  else if (UI.tab === 'papers') { left = viewPapers('wide'); right = papersSide(); }
  else if (UI.tab === 'mistakes') { left = `<div class="screen"><h1 class="h">Mistakes</h1>${mistakesHTML()}</div>`; right = UI.sel ? `<div class="screen">${topicPanel(UI.sel)}</div>` : `<div class="screen">${answersCard()}</div>`; }
  else if (UI.tab === 'log') { left = viewLog('wide'); right = `<div class="screen">${logForm('session')}</div>`; }
  else { left = viewToday('wide'); right = UI.sel ? `<div class="screen">${topicPanel(UI.sel)}</div>` : `<div class="screen"><h2 class="h2">Due for review</h2>${reviewList('wide')}</div>`; }
  return `${rail}<main class="pane left" data-scroll="L-${UI.tab}">${left}</main><aside class="pane right" data-scroll="R-${UI.tab}">${right}</aside>`;
}

/* ---------- Today ---------- */
function viewToday(L) {
  const dl = daily(), due = dueTopics(), today = todayISO();
  const ws = weekStart(), week = D.log.filter(e => e.date >= ws && e.date <= today).reduce((a, e) => a + (e.minutes || 0), 0);
  const red = [...M.topics.values()].filter(t => tp(t.key).rag === 'red').length;
  const exams = D.exams.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 2);
  const streak = P.dailyStreak(D, iso => (iso === today ? due.length : 0));
  const demo = S.source === 'demo' ? `<button class="banner" data-a="settings">Demo data. Tap to connect your real tracker.</button>` : '';
  const list = `<section class="card daily">
      <div class="card-h"><h2>Today’s maths</h2><span class="pill ${dl.complete ? 'ok' : ''}">${dl.complete ? 'All done' : `${dl.left} left`}</span>${streak > 1 ? `<span class="hint">${streak} days in a row</span>` : ''}</div>
      ${dl.items.map(x => `<button class="ditem${x.complete ? ' done' : ''}" data-a="daily" data-id="${x.id}">
        <span class="ring" style="--p:${Math.min(1, x.done / x.target)};--c:${P.SOURCES[x.id].color}"><span>${x.complete ? '✓' : x.left}</span></span>
        <span class="grow"><b>${esc(x.label)}</b><small>${esc(x.sub)}</small></span><span class="num">${x.done}/${x.target}</span></button>`).join('')}
    </section>`;
  if (L === 'cover') {
    return `<div class="screen">${demo}${autoChip()}
      <div class="hero"><span class="ring xl" style="--p:${dl.items.reduce((a, x) => a + Math.min(x.done, x.target), 0) / Math.max(1, dl.items.reduce((a, x) => a + x.target, 0))};--c:var(--acc)"><span>${dl.complete ? '✓' : dl.left}</span></span>
        <div><b>${dl.complete ? 'Maths done for today' : `${dl.left} to go`}</b><small>${due.length} due · ${fmtMins(week)} this week</small></div></div>
      ${list}${mistakesCard(2)}</div>`;
  }
  return `<div class="screen">${demo}${autoChip()}
    <div class="tiles"><div class="tile"><small>Due</small><b>${due.length}</b></div><div class="tile"><small>Red</small><b style="${red ? `color:${RAG.red.color}` : ''}">${red}</b></div>
      <div class="tile"><small>This week</small><b>${fmtMins(week)}</b></div><div class="tile"><small>Streak</small><b>${streak}</b></div></div>
    ${list}
    ${mistakesCard(3)}
    ${L === 'wide' ? '' : `<section class="card"><div class="card-h"><h2>Due for review</h2><span class="pill">${due.length}</span></div>${reviewList(L, 5)}</section>`}
    ${exams.length ? `<section class="card"><div class="card-h"><h2>Coming up</h2></div>${exams.map(e => `<div class="row"><span class="grow">${esc(e.name)}</span><span class="num">${dayDiff(today, e.date)}d</span></div>`).join('')}</section>` : ''}
  </div>`;
}

/* ---------- mistakes: rules in web/learning.js, wording and details from whoever marked the work ---------- */
const dayText = iso => (iso === todayISO() ? 'today' : fmtDate(iso));
const typePill = t => `<span class="pill" style="--pc:${LR.TYPES[t].color}">${LR.TYPES[t].label}</span>`;
function mistakesCard(n) {
  if (!D.answers.length) return '';
  const rec = LR.mistakes(D, todayISO()).filter(m => m.status === 'recurring');
  return `<section class="card"><div class="card-h"><h2>Watch out for</h2><span class="pill">${rec.length}</span></div>
    ${rec.slice(0, n).map(m => `<div class="row"><span class="grow">${esc(m.name)}${m.fix ? `<small>${esc(m.fix)}</small>` : ''}</span><span class="num">${m.count}×</span></div>`).join('') || '<p class="hint">No recurring mistakes right now.</p>'}
    <button class="link" data-a="mistakes">All mistakes and gaps</button></section>`;
}
function mistakeRow(m) {
  return `<details class="mk"><summary>${typePill(m.type)}<span class="grow"><b>${esc(m.name)}</b><small>${m.count}×${m.lost ? ` · ${m.lost} ${m.lost === 1 ? 'mark' : 'marks'}` : ''}${m.last ? ` · last ${dayText(m.last)}` : ''}${m.relapses ? ' · came back' : ''}</small></span>
      ${m.status === 'recurring' ? `<span class="dots" aria-label="${m.clean} of ${LR.CLEAN_TO_FIX} clean chances">${Array.from({ length: LR.CLEAN_TO_FIX }, (_, i) => `<i class="${i < m.clean ? 'on' : ''}"></i>`).join('')}</span>` : ''}</summary>
    ${m.fix ? `<p class="fix">${esc(m.fix)}</p>` : ''}
    ${[...m.hits].reverse().slice(0, 5).map(h => `<p class="hit"><b>${esc(h.title)}</b> ${esc(h.what || '')} <span class="hint">${dayText(h.date)}${h.lost ? ` · −${h.lost}` : ''}</span></p>`).join('')}
    <button class="link" data-a="retire" data-id="${esc(m.id)}" data-off="${m.status === 'retired' ? '' : 1}">${m.status === 'retired' ? 'Bring back' : 'Retire this one'}</button></details>`;
}
function mistakesHTML() {
  if (!D.answers.length) return '<p class="empty">Nothing here yet. Once your work is marked in chat, recurring mistakes and gaps show up here.</p>';
  const s = LR.summary(D, todayISO()), by = st => s.mistakes.filter(m => m.status === st), rec = by('recurring');
  const weak = s.topics.filter(t => M.topics.has(t.topic) && !['secure', 'building'].includes(t.id)).slice(0, 12);
  const types = Object.entries(s.types).filter(([, t]) => t.n).sort((a, b) => b[1].lost - a[1].lost || b[1].n - a[1].n), top = Math.max(1, ...types.map(([, t]) => t.lost));
  const rest = [['Seen once', by('once')], ['Fixed', by('fixed')], ['Retired', by('retired')]].filter(x => x[1].length);
  return `<div class="tiles three"><div class="tile"><small>Marks, 30 days</small><b>${s.pct === null ? '–' : `${s.pct}%`}</b></div><div class="tile"><small>Lost to repeats</small><b>${s.habitLost}</b></div><div class="tile"><small>No hints</small><b>${s.alone === null ? '–' : `${s.alone}%`}</b></div></div>
    <section class="card"><div class="card-h"><h2>Recurring</h2><span class="pill">${rec.length}</span><span class="hint">3 clean chances fixes one</span></div>${rec.map(mistakeRow).join('') || '<p class="hint">None right now.</p>'}</section>
    ${weak.length ? `<section class="card"><div class="card-h"><h2>Understanding</h2></div>${weak.map(t => { const v = LR.VERDICTS[t.id];
      return `<button class="tline" data-a="topic" data-key="${esc(t.topic)}"><span class="pill" style="--pc:${v.color}">${v.label}</span><span class="grow"><b>${esc(M.topics.get(t.topic).name)}</b><small>${esc(t.why)}</small></span></button>`; }).join('')}</section>` : ''}
    ${types.length ? `<section class="card"><div class="card-h"><h2>Why marks go</h2></div>${types.map(([k, t]) => `<div class="stat"><span>${LR.TYPES[k].label}</span><span class="bar"><i style="width:${t.lost / top * 100}%;background:${LR.TYPES[k].color}"></i></span><span class="num">−${t.lost}</span><span class="num">${t.n}×</span></div>`).join('')}</section>` : ''}
    ${s.better.length ? `<section class="card"><div class="card-h"><h2>Quicker methods</h2></div>${s.better.slice(0, 5).map(a => `<div class="row"><span class="grow">${esc(a.better)}<small>${esc(a.title)}</small></span></div>`).join('')}</section>` : ''}
    ${rest.map(([n, l]) => `<section class="card"><div class="card-h"><h2>${n}</h2><span class="pill">${l.length}</span></div>${l.slice(0, 20).map(mistakeRow).join('')}</section>`).join('')}`;
}
function answerRow(a) {
  const name = m => (D.mistakes[m] || { name: m }).name;
  return `<details class="mk"><summary><span class="grow"><b>${esc(a.title)}</b><small>${dayText(a.date)}${a.hints === 'none' ? '' : ` · ${LR.HINTS[a.hints].toLowerCase()}`}</small></span><b class="num" style="color:${col(a.got / a.max * 10)}">${a.got}/${a.max}</b></summary>
    ${a.question ? `<p class="hint">${esc(a.question)}</p>` : ''}${a.errors.map(e => `<p class="hit"><b>${esc(name(e.m))}</b> ${esc(e.what)}${e.lost ? ` <span class="hint">−${e.lost}</span>` : ''}</p>`).join('')}
    ${a.better ? `<p class="fix">Quicker: ${esc(a.better)}</p>` : ''}${a.feedback ? `<p class="hit">${esc(a.feedback)}</p>` : ''}</details>`;
}
function answersCard() {
  const l = [...D.answers].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at).slice(0, 25);
  return `<section class="card"><div class="card-h"><h2>Marked answers</h2><span class="pill">${D.answers.length}</span></div>${l.map(answerRow).join('') || '<p class="empty">Nothing marked yet.</p>'}</section>`;
}
function topicHistory(key) {
  const h = LR.history(D, key), ans = D.answers.filter(a => a.topic === key), v = ans.length ? LR.diagnose(ans) : null;
  if (h.length < 2 && !v) return '';
  return `<div class="cap">History</div>${v ? `<p class="fix" style="border-color:${LR.VERDICTS[v.id].color}"><b>${LR.VERDICTS[v.id].label}.</b> ${esc(v.why)}. ${esc(LR.VERDICTS[v.id].next)}.</p>` : ''}
    ${h.slice(0, 30).map(x => (x.kind === 'answer' ? answerRow(x.a) : `<div class="row">${x.rag && RAG[x.rag] ? `<span class="dot" style="background:${RAG[x.rag].color}"></span>` : ''}<span class="grow">${[x.rag ? (RAG[x.rag] ? `Rated ${RAG[x.rag].label.toLowerCase()}` : 'Rating cleared') : '', x.stage !== undefined ? STAGES[x.stage].label : '', x.at ? fmtDate(isoDate(x.at)) : ''].filter(Boolean).join(' · ')}${x.note !== undefined ? `<small>${esc(x.note) || 'Note cleared'}</small>` : ''}</span></div>`)).join('')}`;
}

/* ---------- reviews ---------- */
function ragButtons(key, big) {
  const cur = tp(key).rag;
  return `<span class="rag${big ? ' big' : ''}">${Object.entries(RAG).map(([r, v]) => `<button class="${r}${cur === r ? ' on' : ''}" data-a="rag" data-key="${esc(key)}" data-rag="${r}" aria-label="${v.label}: ${v.hint}">${big ? v.label : v.label[0]}</button>`).join('')}</span>`;
}
function reviewList(L, limit) {
  const due = dueTopics(), list = limit ? due.slice(0, limit) : due;
  if (!due.length) return '<p class="empty">Nothing due. Learn something new, or do an ESAT set.</p>';
  return `<div class="list">${list.map(({ t, r }) => `<div class="trow">
      <button class="tmain" data-a="topic" data-key="${esc(t.key)}"><span class="dot" style="background:${RAG[tp(t.key).rag].color}"></span>
        <span class="grow"><b>${esc(t.name)}</b><small><i style="background:${t.unit.subject.color}"></i>${esc(t.unit.name)}${r.diff < 0 ? ` · ${-r.diff}d over` : ''}</small></span></button>
      ${ragButtons(t.key)}</div>`).join('')}
    ${limit && due.length > limit ? `<button class="link" data-a="tab" data-tab="${L === 'cover' ? 'due' : 'practice'}" data-src="review">All ${due.length} due</button>` : ''}</div>`;
}

/* ---------- Practice ---------- */
function viewPractice(L) {
  const seg = `<div class="seg">${[['esat', 'ESAT'], ['bmo', 'BMO'], ['madas', 'MadAsMaths'], ['review', 'Review']].map(([k, l]) => `<button class="${UI.src === k ? 'on' : ''}" data-a="src" data-src="${k}">${l}</button>`).join('')}</div>`;
  const body = UI.src === 'esat' ? esatQuiz(L) : UI.src === 'review' ? `${reviewList(L)}${tally()}` : refList(UI.src);
  return `<div class="screen">${seg}${autoChip()}${body}${L === 'phone' ? statsCard() + recentCard() : ''}</div>`;
}
function topicState(key) { const t = M.topics.get(key), r = t && review(t); return { rag: tp(key).rag, due: !!(r && r.diff <= 0) }; }
function newQuestion() {
  const f = P.chooseFamily({ mod: UI.mod, state: topicState, recent: UI.recent, seed: (Math.random() * 2 ** 31) | 0 });
  UI.q = P.question(f, (Math.random() * 2 ** 31) | 0);
  UI.recent = [f.id, ...UI.recent].slice(0, 8);
  UI.qStart = Date.now(); UI.picked = null; UI.strokes = [];
}
function esatQuiz(L) {
  if (!UI.q) newQuestion();
  const q = UI.q, t = M.topics.get(q.topic), done = UI.picked !== null, right = done && UI.picked === q.ans;
  const secs = done ? UI.secs : Math.round((Date.now() - UI.qStart) / 1000);
  const mods = `<div class="chips">${[['mix', 'Mixed'], ['M1', 'Maths 1'], ['M2', 'Maths 2'], ['PH', 'Physics']].map(([k, l]) => `<button class="${UI.mod === k ? 'on' : ''}" data-a="mod" data-mod="${k}">${l}</button>`).join('')}</div>`;
  return `${L === 'cover' ? '' : mods}
    <section class="card quiz">
      <div class="qmeta"><span class="pill esat">${P.MODULES[q.mod]}</span><span class="hint grow">${esc(t ? t.name : q.name)}</span>
        <span class="clock${secs > P.PACE ? ' over' : ''}" ${done ? '' : 'data-clock'}>${fmtSec(secs)}</span></div>
      <div class="pace"><i ${done ? '' : 'data-pace'} style="width:${Math.min(100, secs / P.PACE * 100)}%"></i></div>
      <p class="qtext">${esc(q.q)}</p>
      <div class="opts">${q.opts.map((o, i) => `<button class="opt${done ? (i === q.ans ? ' yes' : i === UI.picked ? ' no' : ' dim') : ''}" data-a="${done ? 'none' : 'answer'}" data-i="${i}"><b>${'ABCDE'[i]}</b><span>${esc(o)}</span></button>`).join('')}</div>
      ${done ? `<div class="sol ${right ? 'yes' : 'no'}"><b>${right ? 'Correct' : UI.picked === -1 ? `Answer ${'ABCDE'[q.ans]}` : `Not quite: ${'ABCDE'[q.ans]}`} · ${fmtSec(UI.secs)}</b><p>${esc(q.sol)}</p></div>
        <div class="actions"><button class="primary" data-a="next">Next question</button>${t && L !== 'cover' ? `<button data-a="topic" data-key="${esc(t.key)}">Topic</button>` : ''}</div>
        <button class="link undo" data-a="undo">Didn’t mean to answer? Undo</button>`
      : `<div class="actions"><button class="ghost" data-a="answer" data-i="-1">Show answer</button>${L === 'phone' ? `<button class="ghost" data-a="scratch">${ICON.pen} Scratchpad</button>` : ''}</div>`}
    </section>`;
}
function refList(src) {
  const x = P.currentRef(D, src);
  if (!x) return '<p class="empty">You’ve worked through the whole list.</p>';
  const st = (S.refTimers || {})[x.ref];
  return `<section class="card prob">
      <div class="k">${esc(x.paper)}</div>
      <div class="pq">Question ${x.q}<small> of ${x.of}</small></div>
      <p class="hint">${esc(x.sub)}. ${esc(x.pace)}</p>
      <a class="btn primary wide" href="${esc(x.url)}" target="_blank" rel="noopener" data-a="refopen" data-ref="${esc(x.ref)}">${ICON.link} Open question ${x.q}</a>
      <div class="pline">${st ? `<span class="clock" data-refclock="${esc(x.ref)}">${fmtSec(Math.round((Date.now() - st) / 1000))}</span><span class="hint grow">since you opened it</span>` : '<span class="hint grow">Opening it starts the timer</span>'}
        <button class="ghost" data-a="refnew" data-ref="${esc(x.ref)}">New problem</button></div>
      <div class="cap">How did it go?</div>
      <div class="results">${['right', 'part', 'wrong'].map(r => `<button class="res ${r}" data-a="refdone" data-ref="${esc(x.ref)}" data-r="${r}">${P.RESULTS[r]}</button>`).join('')}</div>
    </section>
    <p class="hint pad">${src === 'bmo' ? 'Real BMO questions, easier ones first. Solved ones never come back; stuck or skipped ones return after 3 weeks.' : 'Real MadAsMaths Special Paper questions: A-level content, far harder than exam questions.'}</p>`;
}
function tally() {
  return `<section class="card"><p class="hint">Rating a due topic counts as a review question. Did one without rating?</p>
    <div class="results">${['right', 'part', 'wrong'].map(r => `<button class="res ${r}" data-a="tally" data-r="${r}">${{ right: 'Right', part: 'Partly', wrong: 'Wrong' }[r]}</button>`).join('')}</div></section>`;
}
function statsCard() {
  const st = P.stats(D, { days: 30, src: 'esat' });
  const weak = Object.entries(st.topics).filter(([k, t]) => t.n >= 2 && M.topics.has(k)).map(([k, t]) => ({ t: M.topics.get(k), n: t.n, r: t.right, p: t.right / t.n })).sort((a, b) => a.p - b.p).slice(0, 4);
  return `<section class="card"><div class="card-h"><h2>ESAT, 30 days</h2><span class="pill">${st.n ? `${Math.round(st.right / st.n * 100)}%` : '–'}</span><span class="hint">pace ${P.PACE}s</span></div>
    ${['M1', 'M2', 'PH'].map(m => { const b = st.by[m] || { n: 0, right: 0, timed: 0, secs: 0 }, p = b.n ? b.right / b.n : 0, avg = b.timed ? Math.round(b.secs / b.timed) : 0;
      return `<div class="stat"><span>${P.MODULES[m]}</span><span class="bar"><i style="width:${p * 100}%;background:${col(p * 10)}"></i></span><span class="num">${b.n ? `${b.right}/${b.n}` : '–'}</span><span class="num ${avg > P.PACE ? 'over' : ''}">${avg ? `${avg}s` : ''}</span></div>`; }).join('')}
    ${weak.length ? `<p class="hint" style="margin-top:10px">Weakest: ${weak.map(w => `${esc(w.t.name)} (${w.r}/${w.n})`).join(', ')}</p>` : ''}</section>`;
}
function recentCard() {
  const recent = [...D.practice].sort((a, b) => b.at - a.at).slice(0, 12);
  return `<section class="card"><div class="card-h"><h2>Recent attempts</h2><span class="hint">✕ deletes one</span></div>
    ${recent.length ? recent.map(p => `<div class="row"><span class="pill" style="--pc:${(P.SOURCES[p.src] || P.SOURCES.other).color}">${(P.SOURCES[p.src] || P.SOURCES.other).label}</span>
      <span class="grow ell">${esc(p.title)}<small>${p.date === todayISO() ? 'today' : fmtDate(p.date)}${p.secs ? ` · ${fmtSec(p.secs)}` : ''}</small></span>
      <span class="res-t ${p.result}">${p.src === 'esat' ? { right: 'Right', wrong: 'Wrong', part: 'Partly', skip: 'Skipped' }[p.result] : p.result === 'skip' ? 'New problem' : P.RESULTS[p.result]}</span>
      <button class="icon" data-a="pdel" data-id="${esc(p.id)}" aria-label="Delete this attempt">${ICON.close}</button></div>`).join('') : '<p class="empty">Nothing yet.</p>'}</section>`;
}
function statsPane() { return `<div class="screen">${statsCard()}${recentCard()}</div>`; }

/* ---------- scratchpad: the right pane when unfolded, a sheet on a phone. Pen or finger; a pen locks out palm touches. ---------- */
function scratchPane() {
  return `<div class="scratch"><div class="scratch-bar"><b>Working</b><span class="hint grow">${UI.penSeen ? 'Pen only' : 'Finger or pen'}</span>
    <button class="icon" data-a="sundo" aria-label="Undo stroke">${ICON.undo}</button><button class="icon" data-a="sclear" aria-label="Clear">${ICON.trash}</button></div>
    <canvas id="scratch"></canvas></div>`;
}
function mountScratch() {
  const cv = $('#scratch'); if (!cv) return;
  const fit = () => {
    const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    cv.width = Math.max(1, r.width * dpr); cv.height = Math.max(1, r.height * dpr);
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); drawStrokes(g, r.width, r.height);
  };
  fit();
  let cur = null;
  const pt = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, e.pressure || 0.5]; };
  cv.onpointerdown = e => {
    if (e.pointerType === 'pen') UI.penSeen = true;
    if (UI.penSeen && e.pointerType === 'touch') return;          // palm rejection once a pen has been used
    cv.setPointerCapture(e.pointerId); cur = { pts: [pt(e)] }; UI.strokes.push(cur);
  };
  cv.onpointermove = e => {
    if (!cur) return;
    const batch = e.getCoalescedEvents ? e.getCoalescedEvents() : [];   /* pens report extra points between frames */
    for (const ev of batch.length ? batch : [e]) cur.pts.push(pt(ev));
    const g = cv.getContext('2d'), p = cur.pts, a = p[p.length - 2] || p[0], b = p[p.length - 1];
    line(g, a, b);
  };
  cv.onpointerup = cv.onpointercancel = () => { cur = null; };
  cv._fit = fit;
}
function line(g, a, b) { g.strokeStyle = '#eef1f6'; g.lineCap = 'round'; g.lineWidth = 1.2 + 2.6 * (b[2] || 0.5); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
function drawStrokes(g, w, h) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,.045)';
  for (let x = 24; x < w; x += 24) for (let y = 24; y < h; y += 24) g.fillRect(x, y, 1.5, 1.5);
  for (const s of UI.strokes) for (let i = 1; i < s.pts.length; i++) line(g, s.pts[i - 1], s.pts[i]);
}

/* ---------- Topics ---------- */
function viewTopics(L) {
  if (!UI.subject || !M.subjects.some(s => s.id === UI.subject)) UI.subject = M.subjects[0].id;
  const s = M.subjects.find(x => x.id === UI.subject);
  const chips = `<div class="chips scroll">${M.subjects.map(x => `<button class="${x.id === s.id ? 'on' : ''}" data-a="subject" data-id="${x.id}" style="--sc:${x.color}"><i></i>${esc(x.name)}</button>`).join('')}</div>`;
  if (UI.unit && L !== 'wide') return `<div class="screen">${unitView(M.units.get(UI.unit))}</div>`;
  const years = [...new Set(s.units.filter(u => !u.hidden).map(u => u.year))].sort();
  return `<div class="screen">${chips}${years.map(y => `${years.length > 1 ? `<div class="cap">Year ${y}</div>` : ''}<div class="list">${s.units.filter(u => !u.hidden && u.year === y).map(u => { const st = unitStats(u);
    return `<button class="chap${UI.unit === u.key ? ' on' : ''}" data-a="unit" data-key="${esc(u.key)}"><span class="grow"><b>${esc(u.name)}</b><span class="bar"><i style="width:${st.pct}%;background:${s.color}"></i></span></span>
      <span class="counts">${st.red ? `<b style="color:${RAG.red.color}">${st.red}</b>` : ''}${st.amber ? `<b style="color:${RAG.amber.color}">${st.amber}</b>` : ''}${st.green ? `<b style="color:${RAG.green.color}">${st.green}</b>` : ''}</span></button>`; }).join('')}</div>`).join('')}</div>`;
}
function unitView(u) {
  if (!u) return '';
  const st = unitStats(u);
  return `<button class="back" data-a="unitback">${ICON.back}${esc(u.subject.name)}</button>
    <h1 class="h">${esc(u.name)}</h1><p class="hint">${st.pct}% of stages · ${plural(u.topics.length, 'topic')}${u.course ? ` · ${esc(u.course)}` : ''}</p>
    <div class="list">${u.topics.map(t => { const p = tp(t.key), r = review(t);
      return `<button class="tline${UI.sel === t.key ? ' on' : ''}" data-a="topic" data-key="${esc(t.key)}"><span class="dot" style="background:${p.rag ? RAG[p.rag].color : '#2b313d'}"></span>
        <span class="grow"><b>${esc(t.name)}</b>${p.note ? `<small class="ell">${esc(p.note)}</small>` : r ? `<small>${r.diff <= 0 ? 'due now' : `review in ${r.diff}d`}</small>` : ''}</span>
        <span class="stg" style="--c:${STAGES[p.stage || 0].color}">${p.stage ? STAGES[p.stage].label : ''}</span></button>`; }).join('')}</div>`;
}
function unitPane() {
  const u = UI.unit && M.units.get(UI.unit);
  return `<div class="screen">${u ? unitView(u).replace(/^<button class="back"[\s\S]*?<\/button>/, '') : '<p class="empty">Pick a chapter.</p>'}</div>`;
}
function topicPanel(key) {
  const t = M.topics.get(key); if (!t) return '<p class="empty">Topic not found.</p>';
  const p = tp(key), r = review(t), links = [...(RES.topics[key] || []), ...(RES.units[t.unit.key] || [])].slice(0, 6);
  return `<div class="topic">
    <div class="k" style="color:${t.unit.subject.color}">${esc(t.unit.subject.name)} · ${esc(t.unit.name)}</div>
    <h2 class="tname">${esc(t.name)}</h2>
    <p class="hint">${p.rag && p.reviewedAt ? `${RAG[p.rag].label}, rated ${ago(p.reviewedAt)} · ${r.diff <= 0 ? 'review due now' : `next review ${fmtDate(r.dueISO)}`}` : 'Not rated yet'}</p>
    ${t.unit.type === 'checklist' ? '' : `<div class="cap">How did it go?</div>${ragButtons(key, true)}`}
    <div class="cap">Stage</div>
    <div class="stages">${STAGES.slice(1).map((s, i) => `<button class="${(p.stage || 0) >= i + 1 ? 'on' : ''}" style="--c:${s.color}" data-a="stage" data-key="${esc(key)}" data-stage="${i + 1}">${s.label}</button>`).join('')}</div>
    <div class="cap">Note</div>
    <textarea id="tnote" data-key="${esc(key)}" rows="3" maxlength="500" placeholder="What tripped you up?">${esc(p.note || '')}</textarea>
    ${topicHistory(key)}
    ${links.length ? `<div class="cap">Revision links</div><div class="links">${links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener"><span class="pill">${esc(l.site || 'Link')}</span><span class="ell">${esc(l.label)}</span></a>`).join('')}</div>` : ''}
  </div>`;
}

/* ---------- Papers ---------- */
function best(key) { const l = P.paperAttempts(D, key); return l.length ? Math.max(...l.map(s => s.got / s.max)) : null; }
function viewPapers(L) {
  const g = P.PAPERS.find(x => x.id === UI.group) || P.PAPERS[0];
  const keys = g.years.flatMap(y => g.papers.map(p => P.paperKey(g.id, y, p.id))), done = keys.filter(k => best(k) !== null).length;
  const atts = D.scores.filter(s => s.paper && s.paper.startsWith(`${g.id}/`)), avg = atts.length ? Math.round(atts.reduce((a, s) => a + s.got / s.max, 0) / atts.length * 100) : null;
  return `<div class="screen">
    <div class="chips scroll">${P.PAPERS.map(x => `<button class="${x.id === g.id ? 'on' : ''}" data-a="group" data-id="${x.id}" style="--sc:${x.color}"><i></i>${esc(x.name)}</button>`).join('')}</div>
    <section class="card"><div class="card-h"><h2>${esc(g.name)}</h2><span class="hint">${esc(g.board)}</span></div>
      <div class="tiles three"><div class="tile"><small>Done</small><b>${done}<em>/${keys.length}</em></b></div><div class="tile"><small>Average</small><b>${avg !== null ? `${avg}%` : '–'}</b></div>
        <div class="tile"><small>Timed</small><b>${fmtMins(atts.reduce((a, s) => a + (s.mins || 0), 0)) || '–'}</b></div></div>
      <div class="pgrid" style="--n:${g.papers.length}"><span></span>${g.papers.map(p => `<span class="ph">${esc(p.id)}<small>/${p.max}</small></span>`).join('')}
        ${g.years.map(y => `<span class="py">${esc(y)}</span>${g.papers.map(p => { const k = P.paperKey(g.id, y, p.id), b = best(k);
          return `<button class="pc${b !== null ? ' has' : ''}" data-a="paper" data-key="${esc(k)}" style="${b !== null ? `--cc:${col(b * 10)}` : ''}" aria-label="${esc(`${y} ${p.name}`)}">${b !== null ? `${Math.round(b * 100)}` : '+'}</button>`; }).join('')}`).join('')}</div>
      ${g.note ? `<p class="hint" style="margin-top:10px">${esc(g.note)}</p>` : ''}
      <a class="btn ghost wide" href="${esc(g.papers[0].url)}" target="_blank" rel="noopener">${ICON.link} Get the papers</a></section>
    ${L === 'wide' ? '' : papersRecent(g)}</div>`;
}
function papersRecent(g) {
  const atts = D.scores.filter(s => s.paper && s.paper.startsWith(`${g.id}/`)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 10);
  return `<section class="card"><div class="card-h"><h2>Attempts</h2><span class="pill">${atts.length}</span></div>
    ${atts.length ? atts.map(s => { const i = P.paperInfo(s.paper), pct = Math.round(s.got / s.max * 100);
      return `<div class="row"><span class="grow">${esc(i ? `${i.year} ${i.paper.name}` : s.title)}<small>${fmtDate(s.date)}${s.mins ? ` · ${fmtMins(s.mins)}` : ''}</small></span><span class="num">${s.got}/${s.max}</span><b class="num" style="color:${col(pct / 10)}">${pct}%</b></div>`; }).join('') : '<p class="empty">Tap a square to log a paper.</p>'}</section>`;
}
function papersSide() {
  const g = P.PAPERS.find(x => x.id === UI.group) || P.PAPERS[0];
  return `<div class="screen">${UI.paper ? paperForm(UI.paper) : ''}${papersRecent(g)}</div>`;
}
function paperForm(key) {
  const i = P.paperInfo(key); if (!i) return '';
  const prev = P.paperAttempts(D, key);
  return `<section class="card"><div class="card-h"><h2>${esc(`${i.year} ${i.paper.name}`)}</h2><span class="hint">${esc(i.group.name)}</span></div>
    ${prev.map(s => `<div class="row"><span class="grow">${fmtDate(s.date, { day: 'numeric', month: 'short', year: 'numeric' })}${s.mins ? ` · ${fmtMins(s.mins)}` : ''}</span><b class="num" style="color:${col(s.got / s.max * 10)}">${s.got}/${s.max}</b></div>`).join('')}
    <form class="form" data-f="paper" data-key="${esc(key)}">
      <label>Marks<input id="pgot" name="got" type="number" inputmode="decimal" min="0" step="0.5" required></label>
      <label>Out of<input id="pmax" name="max" type="number" inputmode="decimal" min="0.5" step="0.5" value="${i.paper.max}" required></label>
      <label>Minutes<input id="pmins" name="mins" type="number" inputmode="numeric" min="1" max="600" placeholder="optional"></label>
      <label>Date<input id="pdate" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></label>
      <label class="full">Note<input id="pnote" name="note" maxlength="200" placeholder="optional"></label>
      <div class="full actions"><a class="btn ghost" href="${esc(i.url)}" target="_blank" rel="noopener">${ICON.link} Paper</a><button class="primary" type="submit">Log paper</button></div>
    </form></section>`;
}

/* ---------- Log ---------- */
function viewLog(L) {
  const today = todayISO(), weeks = Array.from({ length: 8 }, (_, i) => { const ws = addDays(weekStart(today), (i - 7) * 7), we = addDays(ws, 6);
    return { ws, m: D.log.filter(e => e.date >= ws && e.date <= we).reduce((a, e) => a + (e.minutes || 0), 0) }; });
  const max = Math.max(60, ...weeks.map(w => w.m));
  const recent = [...D.log].sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)).slice(0, 12);
  return `<div class="screen">
    <div class="actions top">${L === 'wide' ? '' : '<button class="primary" data-a="logsheet" data-kind="session">+ Session</button>'}<button data-a="logsheet" data-kind="score">+ Score</button></div>
    <section class="card"><div class="card-h"><h2>Last 8 weeks</h2><span class="hint">${fmtMins(weeks[7].m)} this week</span></div>
      <div class="weeks">${weeks.map(w => `<div><i style="height:${Math.max(3, w.m / max * 100)}%"></i><small>${fmtDate(w.ws, { day: 'numeric', month: 'numeric' })}</small></div>`).join('')}</div></section>
    <section class="card"><div class="card-h"><h2>Sessions</h2></div>
      ${recent.length ? recent.map(e => `<div class="row"><span class="dot" style="background:${subjectById(e.subject).color}"></span><span class="grow">${esc(e.kind)}${e.note ? ` <small>${esc(e.note)}</small>` : ''}<small>${fmtDate(e.date)} · ${esc(subjectById(e.subject).name)}</small></span><span class="num">${fmtMins(e.minutes || 0)}</span></div>`).join('') : '<p class="empty">No sessions yet.</p>'}</section>
  </div>`;
}
function logForm(kind) {
  const subs = M.subjects, sid = UI.lastSubject || subs[0].id;
  return `<section class="card"><div class="card-h"><h2>${kind === 'session' ? 'Log a session' : 'Add a score'}</h2></div>
    <form class="form" data-f="${kind}">
      <label class="full">Subject<select id="lsubj" name="subject">${subs.map(s => `<option value="${s.id}"${s.id === sid ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}${kind === 'score' ? '<option value="other">Other</option>' : ''}</select></label>
      ${kind === 'session' ? `<label>Minutes<input id="lmin" name="minutes" type="number" inputmode="numeric" min="1" max="720" required placeholder="45"></label>
        <label>Type<select id="lkind" name="kind">${ACTIVITIES.map(a => `<option${a === 'Questions' ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
        <label class="full">Note<input id="lnote" name="note" maxlength="300" placeholder="optional, e.g. Ex 2C Q1-12"></label>`
      : `<label class="full">What was it?<input id="stitle" name="title" maxlength="100" required placeholder="e.g. Vectors test"></label>
        <label>Marks<input id="sgot" name="got" type="number" inputmode="decimal" min="0" step="0.5" required></label>
        <label>Out of<input id="smax" name="max" type="number" inputmode="decimal" min="0.5" step="0.5" required></label>
        <label class="full">Type<select id="skind" name="kind">${SCORE_KINDS.map(a => `<option>${a}</option>`).join('')}</select></label>`}
      <label class="full">Date<input id="ldate" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></label>
      <div class="full actions"><button class="primary" type="submit">${kind === 'session' ? 'Log session' : 'Add score'}</button></div>
    </form></section>`;
}

/* ---------- sheets ---------- */
function openSheet(kind, arg) { UI.sheet = { kind, arg }; history.pushState({ sheet: 1 }, ''); drawSheet(); }
function closeSheet() { if (!UI.sheet) return; UI.sheet = null; $('#sheet').innerHTML = ''; $('#sheet').className = ''; render(); }
function drawSheet() {
  const s = UI.sheet, el = $('#sheet');
  let title = '', body = '';
  if (s.kind === 'topic') { title = 'Topic'; body = topicPanel(s.arg); }
  else if (s.kind === 'paper') { title = 'Log a paper'; body = paperForm(s.arg); }
  else if (s.kind === 'log') { title = s.arg === 'session' ? 'Session' : 'Score'; body = logForm(s.arg); }
  else if (s.kind === 'settings') { title = 'Settings'; body = settingsHTML(); }
  else if (s.kind === 'scratch') { title = 'Scratchpad'; body = `<p class="qmini">${esc(UI.q ? UI.q.q : '')}</p>${scratchPane()}`; }
  else if (s.kind === 'mistakes') { title = 'Mistakes'; body = mistakesHTML() + answersCard(); }
  else if (s.kind === 'refs') { title = s.arg === 'bmo' ? 'BMO' : 'MadAsMaths'; body = refList(s.arg); }
  el.className = `on ${s.kind}`;
  el.innerHTML = `<div class="sheet-bg" data-a="closesheet"></div><div class="sheet-box" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="grab"></div><div class="sheet-h"><h3>${esc(title)}</h3><button class="icon" data-a="closesheet" aria-label="Close">${ICON.close}</button></div>
    <div class="sheet-body" data-scroll="sheet">${body}</div></div>`;
  if (s.kind === 'scratch') mountScratch();
}
function settingsHTML() {
  const t = P.targets(D), live = S.source === 'live';
  return `<section class="card"><div class="card-h"><h2>Sync</h2><span class="pill ${live ? 'ok' : ''}">${live ? 'Connected' : 'Demo'}</span></div>
    ${live ? `<p class="hint">Last sync ${ago(S.lastSync)} · PC uploaded ${ago(S.snap.pushedAt)}${S.outbox.length ? ` · ${plural(S.outbox.length, 'edit')} waiting to send` : ''}${S.snap.pending ? ` · ${plural(S.snap.pending, 'edit')} waiting for the PC` : ''}</p>
      ${UI.err ? `<p class="err">${esc(UI.err)}</p>` : ''}
      <div class="actions"><button class="primary" data-a="syncnow">Sync now</button><button class="ghost" data-a="disconnect">Disconnect</button></div>`
    : `<p class="hint">Paste your connector URL and app key (the APP_KEY secret). Edits then go to the PC through the connector.</p>
      <form class="form" data-f="connect">
        <label class="full">Connector URL<input id="curl" name="url" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste it here (…workers.dev)" value="${esc((S.conn && S.conn.url) || '')}"></label>
        <label class="full">App key<input id="ckey" name="key" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste the key here"></label>
        ${UI.err ? `<p class="err full">${esc(UI.err)}</p>` : ''}
        <div class="full actions"><button class="primary" type="submit">Connect</button></div></form>`}</section>
  <section class="card"><div class="card-h"><h2>Layout</h2><span class="hint">now: ${UI.layout}</span></div>
    <div class="seg">${[['auto', 'Auto'], ['cover', 'Cover'], ['phone', 'Phone'], ['wide', 'Unfolded']].map(([k, l]) => `<button class="${S.view === k ? 'on' : ''}" data-a="view" data-v="${k}">${l}</button>`).join('')}</div>
    <p class="hint" style="margin-top:8px">Auto picks the compact layout on a Fold’s outer screen and two panes when it’s open.</p></section>
  <section class="card"><div class="card-h"><h2>Daily maths targets</h2></div>
    <form class="form" data-f="targets">${[['review', 'Review questions'], ['esat', 'ESAT'], ['bmo', 'BMO'], ['madas', 'MadAsMaths']].map(([k, l]) => `<label>${l}<input id="tg-${k}" name="${k}" type="number" inputmode="numeric" min="0" max="50" value="${t[k]}"></label>`).join('')}
      <div class="full actions"><button type="submit">Save targets</button></div></form>
    <p class="hint">10 review questions is the standard; a backlog of due topics raises it, up to 25.</p></section>`;
}

/* ---------- actions ---------- */
function goTab(tab) { UI.tab = tab; UI.paper = null; try { history.replaceState(history.state, '', `#${tab}`); } catch { /* file:// */ } render(); }
const ACT = {
  tab(el) { if (el.dataset.src) UI.src = el.dataset.src; if (UI.tab === el.dataset.tab && el.dataset.tab === 'topics') { UI.unit = null; UI.sel = null; } goTab(el.dataset.tab); },
  settings() { UI.err = UI.status === 'error' || UI.status === 'offline' ? UI.err : ''; openSheet('settings'); },
  closesheet() { history.back(); },
  mistakes() { if (UI.layout === 'wide') { UI.sel = null; return goTab('mistakes'); } openSheet('mistakes'); },
  retire(el) { send({ type: 'mistake', id: el.dataset.id, set: { off: !!el.dataset.off } }); toast(el.dataset.off ? 'Retired' : 'Back on the list'); },
  daily(el) {
    const id = el.dataset.id;
    if (UI.layout === 'cover') { if (id === 'esat') return goTab('quiz'); if (id === 'review') return goTab('due'); return openSheet('refs', id); }
    UI.src = id; goTab('practice');
  },
  src(el) { UI.src = el.dataset.src; render(); },
  mod(el) { UI.mod = el.dataset.mod; newQuestion(); render(); },
  answer(el) {
    if (!UI.q || UI.picked !== null) return;
    const i = +el.dataset.i, q = UI.q;
    UI.picked = i; UI.secs = Math.round((Date.now() - UI.qStart) / 1000); buzz();
    UI.lastId = logPractice({ src: 'esat', ref: `gen:${q.family}`, title: q.name, topic: M.topics.has(q.topic) ? q.topic : undefined, mod: q.mod, family: q.family, secs: UI.secs, result: i === -1 ? 'skip' : i === q.ans ? 'right' : 'wrong' },
      i === -1 ? null : touchKeyFor(q.topic, 'esat'));
  },
  undo() {
    const k = UI.lastTouch, a = S.auto;           /* an accidental tap shouldn't count as study time either */
    if (k && a && a.touched[k]) { if (--a.touched[k] <= 0) delete a.touched[k]; if (!Object.keys(a.touched).length) S.auto = null; }
    if (UI.lastId) send({ type: 'practice-del', id: UI.lastId });
    UI.lastId = null; UI.picked = null; UI.qStart = Date.now() - (UI.secs || 0) * 1000; render(); toast('Taken back');
  },
  pdel(el) {
    const p = D.practice.find(x => x.id === el.dataset.id); if (!p) return;
    if (UI.confirmDel !== p.id) { UI.confirmDel = p.id; toast(`Tap ✕ again to delete “${p.title}”`); setTimeout(() => { if (UI.confirmDel === p.id) UI.confirmDel = null; }, 4000); return; }
    UI.confirmDel = null; send({ type: 'practice-del', id: p.id }); toast('Deleted');
  },
  autosave() { const m = closeAuto(true); toast(m ? `Logged ${fmtMins(m)}` : 'Nothing to log yet'); render();
  },
  next() { newQuestion(); render(); const c = $('#scratch'); if (c && c._fit) c._fit(); },
  scratch() { openSheet('scratch'); },
  sundo() { UI.strokes.pop(); const c = $('#scratch'); if (c && c._fit) c._fit(); },
  sclear() { UI.strokes = []; const c = $('#scratch'); if (c && c._fit) c._fit(); },
  refopen(el) {
    S.refTimers = S.refTimers || {};
    if (!S.refTimers[el.dataset.ref]) { S.refTimers[el.dataset.ref] = Date.now(); autoTouch('subject:maths'); }
    saveState(); setTimeout(() => (UI.sheet ? drawSheet() : render()), 300);
  },
  refnew(el) {
    const ref = el.dataset.ref, info = P.refInfo(ref);
    if (S.refTimers) delete S.refTimers[ref];
    logPractice({ src: info.src, ref, title: info.title, result: 'skip' });
    if (UI.sheet) drawSheet();
  },
  refdone(el) {
    const ref = el.dataset.ref, info = P.refInfo(ref), st = (S.refTimers || {})[ref];
    if (S.refTimers) delete S.refTimers[ref];
    buzz();
    logPractice({ src: info.src, ref, title: info.title, result: el.dataset.r, ...(st ? { secs: Math.round((Date.now() - st) / 1000) } : {}) }, 'subject:maths');
    toast(`${info.title}: ${P.RESULTS[el.dataset.r].toLowerCase()}`);
    if (UI.sheet) drawSheet();
  },
  tally(el) { buzz(); logPractice({ src: 'review', ref: 'tally', title: 'Review question', result: el.dataset.r }, 'subject:maths'); toast('Counted'); },
  rag(el) {
    const k = el.dataset.key, r = el.dataset.rag; buzz();
    autoTouch(touchKeyFor(k));
    topicOp(k, { rag: tp(k).rag === r && el.closest('.big') ? '' : r });
    toast(`${M.topics.get(k).name}: ${RAG[r].label.toLowerCase()}`);
  },
  stage(el) { const k = el.dataset.key, s = +el.dataset.stage; if (S.auto) autoTouch(touchKeyFor(k)); topicOp(k, { stage: (tp(k).stage || 0) === s ? s - 1 : s }); },
  topic(el) {
    const k = el.dataset.key;
    if (UI.layout === 'wide' && (UI.tab === 'today' || UI.tab === 'topics')) { UI.sel = k; render(); return; }
    openSheet('topic', k);
  },
  subject(el) { UI.subject = el.dataset.id; UI.unit = null; UI.sel = null; render(); },
  unit(el) { UI.unit = el.dataset.key; UI.sel = null; if (UI.layout !== 'wide') history.pushState({ unit: 1 }, ''); render(); },
  unitback() { history.back(); },
  group(el) { UI.group = el.dataset.id; UI.paper = null; render(); },
  paper(el) { if (UI.layout === 'wide') { UI.paper = el.dataset.key; render(); } else openSheet('paper', el.dataset.key); },
  logsheet(el) { openSheet('log', el.dataset.kind); },
  view(el) { S.view = el.dataset.v; saveState(); render(); },
  syncnow() { sync(); },
  async disconnect() { if (S.outbox.length && !UI.confirmDisc) { UI.confirmDisc = true; toast(`${plural(S.outbox.length, 'edit')} not sent yet. Tap Disconnect again to drop them.`); return; } UI.confirmDisc = false; await disconnect(); },
  none() {},
};
const FORMS = {
  async connect(f) {
    const fd = Object.fromEntries(new FormData(f));
    toast('Connecting…');
    UI.err = (await connect(fd.url || '', fd.key || '')) || '';
    if (!UI.err) { toast('Connected. Your real data is loaded.'); closeSheet(); } else drawSheet();
  },
  targets(f) {
    const fd = Object.fromEntries(new FormData(f)), t = {};
    for (const k of Object.keys(P.DEFAULT_TARGETS)) t[k] = Math.max(0, Math.min(50, Math.round(+fd[k] || 0)));
    send({ type: 'daily', targets: t }); toast('Targets saved'); drawSheet();
  },
  paper(f) {
    const fd = Object.fromEntries(new FormData(f)), key = f.dataset.key, i = P.paperInfo(key), got = +fd.got, max = +fd.max, mins = Math.round(+fd.mins);
    if (!(max > 0) || !(got >= 0) || got > max) return toast('Marks must be between 0 and the total');
    const entry = { id: uid(), date: fd.date || todayISO(), subject: i.group.subject, unit: '', title: i.title, kind: 'Past paper', got, max, paper: key, at: Date.now() };
    if (mins > 0) entry.mins = mins;
    if ((fd.note || '').trim()) entry.note = fd.note.trim();
    send({ type: 'score', entry }); toast(`Logged ${Math.round(got / max * 100)}%`);
    if (UI.sheet) history.back(); else { UI.paper = null; render(); }
  },
  session(f) {
    const fd = Object.fromEntries(new FormData(f)), minutes = Math.round(+fd.minutes);
    if (!(minutes > 0)) return toast('Enter the minutes');
    UI.lastSubject = fd.subject;
    send({ type: 'log', entry: { id: uid(), date: fd.date || todayISO(), subject: fd.subject, unit: '', minutes, kind: fd.kind, note: (fd.note || '').trim(), at: Date.now() } });
    toast(`Logged ${fmtMins(minutes)}`); if (UI.sheet) history.back(); else render();
  },
  score(f) {
    const fd = Object.fromEntries(new FormData(f)), got = +fd.got, max = +fd.max;
    if (!(max > 0) || !(got >= 0) || got > max) return toast('Marks must be between 0 and the total');
    UI.lastSubject = fd.subject;
    send({ type: 'score', entry: { id: uid(), date: fd.date || todayISO(), subject: fd.subject, unit: '', title: fd.title.trim(), kind: fd.kind, got, max, at: Date.now() } });
    toast(`Added ${Math.round(got / max * 100)}%`); if (UI.sheet) history.back(); else render();
  },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const fn = ACT[el.dataset.a]; if (!fn) return;
  if (el.tagName !== 'A') e.preventDefault();             /* links still open; the action runs alongside */
  try { fn(el, e); } catch (err) { console.error(err); toast('That didn’t work. Your data is safe.'); }
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-f]'); if (!f) return;
  e.preventDefault();
  try { FORMS[f.dataset.f](f); } catch (err) { console.error(err); toast('That didn’t work. Your data is safe.'); }
});
document.addEventListener('focusout', e => {
  const el = e.target;
  if (el.id === 'tnote') { const k = el.dataset.key, v = el.value.trim(); if (v !== (tp(k).note || '')) topicOp(k, { note: v }); }
  setTimeout(() => { if (UI.stale && !typing()) render(); }, 0);
});
addEventListener('popstate', () => {
  if (UI.sheet) { UI.sheet = null; $('#sheet').innerHTML = ''; $('#sheet').className = ''; render(); return; }
  if (UI.unit && UI.layout !== 'wide') { UI.unit = null; render(); }
});
let resizeT;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (layoutFor() !== UI.layout && !typing()) render(); else { const c = $('#scratch'); if (c && c._fit) c._fit(); } }, 120); });
document.addEventListener('keydown', e => {
  if (UI.sheet && e.key === 'Escape') return history.back();
  if (typing() || !UI.q || !((UI.tab === 'practice' && UI.src === 'esat') || UI.tab === 'quiz') || UI.sheet) return;
  const k = e.key.toLowerCase(), i = '12345'.indexOf(k) >= 0 ? '12345'.indexOf(k) : 'abcde'.indexOf(k);
  if (UI.picked === null && i >= 0 && k.length === 1) ACT.answer({ dataset: { i } });
  else if (UI.picked !== null && (k === 'enter' || k === 'n')) ACT.next();
});
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.className = 'on';
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.className = ''; }, 2200);
}
setInterval(() => {
  const c = $('[data-clock]');
  if (c && UI.q && UI.picked === null) {
    const s = Math.round((Date.now() - UI.qStart) / 1000);
    c.textContent = fmtSec(s); c.classList.toggle('over', s > P.PACE);
    const b = $('[data-pace]'); if (b) b.style.width = `${Math.min(100, s / P.PACE * 100)}%`;
  }
  document.querySelectorAll('[data-refclock]').forEach(x => { const st = (S.refTimers || {})[x.dataset.refclock]; if (st) x.textContent = fmtSec(Math.round((Date.now() - st) / 1000)); });
}, 1000);

/* ---------- start ---------- */
(async function start() {
  try { await loadState(); } catch (err) {
    $('#app').innerHTML = `<div class="boot err">Couldn’t load the app files: ${esc(err.message)}</div>`;
    return;
  }
  UI.status = S.source === 'live' ? 'syncing' : 'demo';
  UI.layout = layoutFor();
  const h = location.hash.slice(1);                 /* #quiz, #papers ... from a shortcut or a bookmark */
  if (['esat', 'bmo', 'madas', 'review'].includes(h)) { UI.src = h; UI.tab = UI.layout === 'cover' ? (h === 'esat' ? 'quiz' : h === 'review' ? 'due' : 'today') : 'practice'; }
  else if (/^[a-z]+$/.test(h)) UI.tab = TABS[UI.layout].some(t => t[0] === h) ? h : (TAB_MAP[UI.layout][h] || 'today');
  closeAuto();
  render();
  if (S.source === 'live') sync();
  const again = () => { if (document.visibilityState === 'visible') { closeAuto(); sync(); } };
  document.addEventListener('visibilitychange', again);
  addEventListener('focus', again);
  addEventListener('online', sync);
  setInterval(again, 60000);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
