/* The tracker side of the connector: a copy of data.json pushed by the PC app, a queue of edits
   made through MCP that the PC app hasn't applied yet, and the five tools that read and edit them.
   Edits are applied to the copy straight away (so the next question sees them) and stay queued
   until a push from the PC says it has applied them (data.sync.appliedSeq). */
import '../../web/practice.js';                     // sets globalThis.Practice: daily list, paper catalogue
import '../../web/learning.js';                     // sets globalThis.Learning: marked answers, recurring mistakes
const P = globalThis.Practice, L = globalThis.Learning;

const STAGES = ['Not started', 'Taught', 'Notes', 'Practised', 'Confident'];
const RAG_DAYS = { red: 2, amber: 7, green: 21 };
const RAG_RANK = { red: 0, amber: 1, green: 2 };
export const ACTIVITIES = ['Class', 'Study session', 'Notes', 'Questions', 'Past paper', 'Flashcards / recall', 'Review', 'Homework', 'Other'];
export const SCORE_KINDS = ['Class test', 'End-of-chapter test', 'Homework', 'Mock', 'Past paper', 'Other'];
const DAY = 864e5;

/* ---------- dates (in the tracker's time zone, so "today" matches the PC) ---------- */
const isoDate = (ms, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
const weekStart = iso => addDays(iso, -((new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7));
const fmtMins = m => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`);
function ago(ms, now) {
  const h = (now - ms) / 36e5;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min ago`;
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/* ---------- model: same keys as buildModel() in web/app.js ---------- */
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'topic';
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function normalise(data) {
  const d = { ...data };
  for (const k of ['units', 'topics']) d[k] = { ...(d[k] || {}) };
  for (const k of ['log', 'scores', 'exams', 'practice']) d[k] = [...(d[k] || [])];
  d.settings = { ...(d.settings || {}) };
  d.custom = { units: [], topics: {}, ...(d.custom || {}) };
  for (const k of ['answers', 'topicLog']) if (Array.isArray(d[k])) d[k] = d[k].map(x => ({ ...x }));
  return L.ensure(d);
}

function buildModel(curriculum, data) {
  const subjects = [], units = new Map(), topics = new Map();
  for (const s of curriculum) {
    const subject = { id: s.id, name: s.name, units: [] };
    subjects.push(subject);
    for (const c of s.courses) {
      const addUnit = u => {
        const key = `${s.id}/${c.id}/${u.id}`, saved = data.units[key] || {};
        const unit = { key, name: u.name, subject, year: saved.year || u.year || 1, hidden: !!saved.hidden, type: u.type || 'stages', topics: [] };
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
      c.units.forEach(addUnit);
      data.custom.units.filter(u => u.subject === s.id && u.course === c.id).forEach(addUnit);
    }
  }
  return { subjects, units, topics };
}

/* Same effect as clicking the stage / RAG buttons in the app, at the time the edit was made. */
export function applyOp(data, op) {
  if (L.applyOp(data, op)) return;
  if (op.type === 'topic') {
    const cur = { ...(data.topics[op.key] || {}) };
    if ('stage' in op) {
      cur.stage = op.stage; cur.at = op.at;
      if (op.stage > 0) cur.taughtAt = cur.taughtAt || op.at;
    }
    if ('rag' in op) {
      if (op.rag) { cur.rag = op.rag; cur.reviewedAt = op.at; cur.at = op.at; }
      else { delete cur.rag; delete cur.conf; delete cur.reviewedAt; }
    }
    if ('note' in op) { if (op.note) cur.note = op.note; else delete cur.note; }
    if (cur.stage || cur.rag || cur.note) data.topics[op.key] = cur; else delete data.topics[op.key];
    L.recordTopic(data, op.key, op, op.at, op.src);
  } else if (op.type === 'log' && !data.log.some(e => e.id === op.entry.id)) data.log.push(op.entry);
  else if (op.type === 'score' && !data.scores.some(e => e.id === op.entry.id)) data.scores.push(op.entry);
  else if (op.type === 'practice') { data.practice = data.practice || []; if (!data.practice.some(e => e.id === op.entry.id)) data.practice.push(op.entry); }
  else if (op.type === 'practice-del') data.practice = (data.practice || []).filter(e => e.id !== op.id);
  else if (op.type === 'daily') data.settings = { ...(data.settings || {}), daily: { ...op.targets } };
}

/* ---------- practice attempts, daily targets, scores: shared checks for MCP and the phone app ---------- */
export const PRACTICE_SOURCES = ['esat', 'bmo', 'madas', 'review', 'other'];
export const PRACTICE_RESULTS = ['right', 'part', 'wrong', 'skip'];
export function practiceEntry(e, model, today, now) {
  e = e || {};
  if (!PRACTICE_SOURCES.includes(e.src)) return { error: `source must be one of ${PRACTICE_SOURCES.join(', ')}` };
  if (!PRACTICE_RESULTS.includes(e.result)) return { error: `result must be one of ${PRACTICE_RESULTS.join(', ')}` };
  const date = e.date || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return { error: 'bad date' };
  const title = String(e.title || '').trim().slice(0, 120);
  if (!title) return { error: 'title is required' };
  if (e.topic && !model.topics.has(e.topic)) return { error: `unknown topic ${e.topic}` };
  const entry = { id: String(e.id || uid(now)).slice(0, 40), date, at: Math.min(Number(e.at) || now, now), src: e.src, ref: String(e.ref || '').slice(0, 80), title, result: e.result };
  if (e.topic) entry.topic = e.topic;
  if (['M1', 'M2', 'PH'].includes(e.mod)) entry.mod = e.mod;
  if (e.family) entry.family = String(e.family).slice(0, 40);
  const secs = Math.round(Number(e.secs));
  if (secs > 0 && secs <= 7200) entry.secs = secs;
  if (e.note) entry.note = String(e.note).trim().slice(0, 300);
  return { entry };
}
export function dailyTargets(t) {
  const out = {};
  for (const k of Object.keys(P.DEFAULT_TARGETS)) {
    const v = t && t[k] !== undefined ? Number(t[k]) : P.DEFAULT_TARGETS[k];
    if (!Number.isInteger(v) || v < 0 || v > 50) return { error: `${k} must be a whole number 0-50` };
    out[k] = v;
  }
  return { targets: out };
}
/* 'other' is a valid subject for scores (olympiads, PAT), as in the PC app */
const OTHER_SUBJECT = { id: 'other', name: 'Other' };
const scoreSubject = (model, s) => (s === 'other' ? OTHER_SUBJECT : subjectOf(model, s));

/* ---------- storage ----------
   A Durable Object value can't be bigger than 2 MB, so the snapshot is stored as JSON in pieces. */
const PIECE = 400000;                                  // characters; under 1 MB even if every one takes 2 bytes
async function readSnap(storage) {
  const meta = await storage.get('snap');
  if (!meta) return (await storage.get('snapshot')) || null;          // saved before the split
  const parts = await Promise.all(Array.from({ length: meta.parts }, (_, i) => storage.get(`snap:${i}`)));
  return { ...JSON.parse(parts.join('')), pushedAt: meta.pushedAt };
}
/* Marked answers and mistakes have their own counter (learnSeq). A PC app from before they existed skips op
   types it doesn't know but still counts them as applied, which would lose them. With a separate counter they
   aren't sent to it, and wait here until the app is updated. */
const isLearn = op => L.LEARN_OPS.includes(op.type);
const unapplied = (ops, sync) => ops.filter(o => o.seq > ((sync && (isLearn(o) ? sync.learnSeq : sync.appliedSeq)) || 0));

export async function loadView(storage) {
  const snap = await readSnap(storage);
  if (!snap) return null;
  const data = normalise(snap.data);
  const pending = unapplied((await storage.get('ops')) || [], data.sync);
  pending.forEach(op => applyOp(data, op));
  return { data, curriculum: snap.curriculum, model: buildModel(snap.curriculum, data), pushedAt: snap.pushedAt, pending: pending.length };
}

async function queue(storage, ops) {
  const list = (await storage.get('ops')) || [];
  let seq = (await storage.get('seq')) || 0;
  for (const op of ops) list.push({ ...op, seq: ++seq });
  await storage.put({ ops: list, seq });
}

export async function push(storage, body, now) {
  if (!body || !body.data || !Array.isArray(body.curriculum)) throw new Error('expected { data, curriculum }');
  const ops = unapplied((await storage.get('ops')) || [], body.data.sync);
  const json = JSON.stringify({ data: body.data, curriculum: body.curriculum }), pieces = {};
  let parts = 0;
  for (let i = 0; i < json.length; i += PIECE) pieces[`snap:${parts++}`] = json.slice(i, i + PIECE);
  await storage.put({ ...pieces, snap: { parts, pushedAt: now }, snapshot: null, ops });
  return { ok: true, pending: ops.length };
}

/* learn = null means the caller is an older PC app */
export async function pendingOps(storage, after, learn = null) {
  return { ok: true, ops: ((await storage.get('ops')) || []).filter(o => (isLearn(o) ? learn !== null && o.seq > learn : o.seq > after)) };
}

/* ---------- lookups ---------- */
const subjectOf = (model, s) => model.subjects.find(x => x.id === s || norm(x.name) === norm(s || ''));
const label = t => `${t.name} (${t.unit.subject.name} > ${t.unit.name})`;

function topicLine(t, data, today, tz) {
  const p = data.topics[t.key] || {}, bits = [STAGES[p.stage || 0]];
  if (p.rag && p.reviewedAt) {
    const due = dayDiff(today, addDays(isoDate(p.reviewedAt, tz), RAG_DAYS[p.rag] || 7));
    bits.push(`${p.rag.toUpperCase()} rated ${dayDiff(isoDate(p.reviewedAt, tz), today)}d ago`, due <= 0 ? `review due${due < 0 ? ` (${-due}d overdue)` : ''}` : `review in ${due}d`);
  } else bits.push('not rated');
  if (p.note) bits.push(`note: ${p.note.replace(/\s+/g, ' ').trim()}`);
  return `- ${label(t)}: ${bits.join(', ')}\n  key: ${t.key}`;
}

function search(model, query, subject) {
  const words = norm(query).split(' ').filter(Boolean);
  return [...model.topics.values()].filter(t => (!subject || t.unit.subject === subject)
    && words.every(w => norm(`${t.unit.subject.name} ${t.unit.name} ${t.name}`).includes(w)));
}

function resolveTopic(model, ref) {
  if (model.topics.has(ref)) return { topic: model.topics.get(ref) };
  const exact = [...model.topics.values()].filter(t => norm(t.name) === norm(ref));
  const found = exact.length ? exact : search(model, ref);
  if (found.length === 1) return { topic: found[0] };
  return { error: found.length ? `"${ref}" matches ${found.length} topics, e.g. ${found.slice(0, 4).map(t => t.key).join(', ')}. Use a key.` : `No topic matches "${ref}". Use find_topics.` };
}

function resolveUnit(model, ref, subject) {
  if (!ref) return { unit: null };
  if (model.units.has(ref)) return { unit: model.units.get(ref) };
  const found = [...model.units.values()].filter(u => (!subject || u.subject === subject) && norm(u.name).includes(norm(ref)));
  return found.length === 1 ? { unit: found[0] } : { error: `Chapter "${ref}" ${found.length ? 'is ambiguous' : 'not found'}. Use a chapter key from find_topics.` };
}

/* ---------- tools ---------- */
export const TOOLS = [
  {
    name: 'get_overview',
    title: 'Study tracker overview',
    description: 'What is due for review, red and amber topics, topics with notes done but not yet rated, chapters in progress, this week\'s study time, recent sessions and upcoming exams. Call this at the start of a revision session to decide what to test.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'find_topics',
    title: 'Find topics',
    description: 'Search topics by name (words can come from the subject, chapter or topic name, e.g. "quadratics discriminant" or "physics projectile"). Returns each topic\'s key, stage, rating and review date. Use the keys with update_topics and the chapter keys with log_session / add_score.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to match. Use a chapter name to list all its topics.' },
        subject: { type: 'string', description: 'Optional subject id or name: maths, further, physics, esat.' },
      },
      required: ['query'], additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'update_topics',
    title: 'Update topics',
    description: 'Set the stage, red/amber/green rating and/or note of one or more topics. For a question you marked, use mark_answers instead. Old notes and ratings are kept in the topic history. Rate from evidence of how the student actually did in this conversation, not how it felt: red = could not start the question; amber = got there but needed notes or a worked example, or made slips; green = did an unseen exam-style question correctly with no notes. A rating schedules the next review (red 2 days, amber 7, green 21). Stages: 0 Not started, 1 Taught (covered in class), 2 Notes (made own notes), 3 Practised (done questions), 4 Confident (could answer an exam question cold). All updates are checked first; if any is invalid, nothing is saved.',
    inputSchema: {
      type: 'object',
      properties: {
        updates: {
          type: 'array', minItems: 1, maxItems: 40,
          items: {
            type: 'object',
            properties: {
              topic: { type: 'string', description: 'Topic key from find_topics (or an exact topic name if it is unique).' },
              stage: { type: 'integer', minimum: 0, maximum: 4 },
              rag: { type: 'string', enum: ['red', 'amber', 'green', 'none'], description: '"none" clears the rating.' },
              note: { type: 'string', maxLength: 500, description: 'Replaces the topic note (the old one stays in its history). Empty string clears it.' },
            },
            required: ['topic'], additionalProperties: false,
          },
        },
      },
      required: ['updates'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'log_session',
    title: 'Log a study session',
    description: 'Add a study session to the log. Log one session per subject studied, with the time actually spent.',
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'maths, further, physics or esat' },
        minutes: { type: 'integer', minimum: 1, maximum: 720 },
        kind: { type: 'string', enum: ACTIVITIES, description: 'Default "Study session".' },
        chapter: { type: 'string', description: 'Optional chapter key (or unique chapter name).' },
        note: { type: 'string', maxLength: 300, description: 'Short note, e.g. "Ex 2C Q1-12, stuck on Q9".' },
        date: { type: 'string', description: 'YYYY-MM-DD, default today.' },
      },
      required: ['subject', 'minutes'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  {
    name: 'add_score',
    title: 'Add a score',
    description: 'Record a mark from a test, homework, mock or past paper. For a past paper from the Past papers page, pass paper as "<group>/<year>/<paper>" (groups: ' + P.PAPERS.map(g => `${g.id} [${g.papers.map(x => x.id).join(',')}]`).join('; ') + '), e.g. "maths/2019/P1" or "bmo/2023/R1", so it fills in the papers grid.',
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'maths, further, physics, esat, or other (olympiads, PAT)' },
        paper: { type: 'string', description: 'Optional past paper key, e.g. "physics/2022/P2", "engaa/2019/S1", "pat/2018/PAT".' },
        minutes: { type: 'integer', minimum: 1, maximum: 600, description: 'Optional time taken.' },
        title: { type: 'string', maxLength: 100, description: 'e.g. "June 2023 Paper 1" or "Vectors test"' },
        got: { type: 'number', minimum: 0 },
        max: { type: 'number', exclusiveMinimum: 0 },
        kind: { type: 'string', enum: SCORE_KINDS, description: 'Default "Class test".' },
        chapter: { type: 'string', description: 'Optional chapter key (or unique chapter name).' },
        date: { type: 'string', description: 'YYYY-MM-DD, default today.' },
      },
      required: ['subject', 'title', 'got', 'max'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  {
    name: 'log_practice',
    title: 'Log practice questions',
    description: 'Record individual questions the student attempted, for the daily maths list (review questions, ESAT questions, BMO problems, MadAsMaths problems) and ESAT accuracy stats. Log one attempt per question, with the result from how they actually did. For ESAT questions you set, give the ESAT topic key (find_topics with subject esat) so the attempt counts towards that topic. Marked A-level questions go through mark_answers instead, never both.',
    inputSchema: {
      type: 'object',
      properties: {
        attempts: {
          type: 'array', minItems: 1, maxItems: 30,
          items: {
            type: 'object',
            properties: {
              source: { type: 'string', enum: ['esat', 'bmo', 'madas', 'review', 'other'], description: 'review = a question on an A-level topic due for review.' },
              title: { type: 'string', maxLength: 120, description: 'Short description, e.g. "Discriminant k range", "BMO1 2019 Q2", "MadAsMaths SP-C Q4".' },
              result: { type: 'string', enum: ['right', 'part', 'wrong', 'skip'] },
              topic: { type: 'string', description: 'Optional topic key (any subject).' },
              module: { type: 'string', enum: ['M1', 'M2', 'PH'], description: 'ESAT module, for esat questions.' },
              ref: { type: 'string', maxLength: 80, description: 'Optional reference, e.g. "bmo1/2019/2" or "madas/sp-c" so the app marks it done.' },
              seconds: { type: 'integer', minimum: 1, maximum: 7200 },
              note: { type: 'string', maxLength: 300 },
            },
            required: ['source', 'title', 'result'], additionalProperties: false,
          },
        },
        date: { type: 'string', description: 'YYYY-MM-DD, default today.' },
      },
      required: ['attempts'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  {
    name: 'mark_answers',
    title: 'Save marked answers',
    description: 'Save the result of every question you mark, straight after marking: marks, hints, feedback, and each thing that went wrong with its cause. This is the main way to record work. It also rates the topic and writes its note, so do NOT also call update_topics or log_practice for the same question. '
      + 'Call get_insights first so you know the existing mistake ids. For each error decide whether it is the SAME underlying mistake as an existing one, even in a different topic or wording (stopping at x when the area was asked, and not rounding to the final form, are both "stops before the final answer"); if so pass that id, otherwise a short name for the habit, not the question. '
      + 'Also list in avoided every known mistake that could have happened here but did not, unprompted: that is how one gets marked as fixed. All answers are checked first; if any is invalid, nothing is saved.',
    inputSchema: {
      type: 'object',
      properties: {
        answers: {
          type: 'array', minItems: 1, maxItems: 30,
          items: {
            type: 'object',
            properties: {
              topic: { type: 'string', description: 'Topic key from find_topics (or an exact unique name). Leave out only if nothing fits.' },
              title: { type: 'string', maxLength: 120, description: 'Short, e.g. "Open box, minimise card area".' },
              question: { type: 'string', maxLength: 400, description: 'The question in brief, with its numbers, so it is not reused and can be retested in a new form.' },
              got: { type: 'number', minimum: 0 },
              max: { type: 'number', exclusiveMinimum: 0 },
              hints: { type: 'string', enum: Object.keys(L.HINTS), description: 'Most help given before the final answer. none = did it alone; nudge; pointer = told which step or line; shown = a step was done for them, or the method was taught or printed on the page.' },
              unseen: { type: 'boolean', description: 'False if they had seen this question or its answer. Default true.' },
              errors: {
                type: 'array', maxItems: 12, description: 'Everything that lost marks or would lose them in an exam. Empty if nothing did.',
                items: {
                  type: 'object',
                  properties: {
                    mistake: { type: 'string', maxLength: 90, description: 'Existing mistake id, or a new name for the general habit, e.g. "Stops before the final answer".' },
                    type: { type: 'string', enum: Object.keys(L.TYPES), description: 'The cause. ' + Object.entries(L.TYPES).map(([k, t]) => `${k}: ${t.hint}`).join('. ') + '. Ask whether they could explain the idea: if yes it is not concept.' },
                    what: { type: 'string', maxLength: 240, description: 'What they actually did here, and the correct version.' },
                    fix: { type: 'string', maxLength: 200, description: 'New mistakes only: a check they can do themselves to stop it, in one line.' },
                    lost: { type: 'number', minimum: 0, description: 'Marks lost to this. 0 if caught in time or presentation only.' },
                  },
                  required: ['mistake', 'type', 'what'], additionalProperties: false,
                },
              },
              avoided: { type: 'array', maxItems: 12, items: { type: 'string' }, description: 'Ids of known mistakes this question gave a real chance to make, and they did not, without being reminded.' },
              method: { type: 'string', maxLength: 160, description: 'The method they chose, if there was a choice.' },
              better: { type: 'string', maxLength: 200, description: 'A quicker or safer method, only if theirs was worse.' },
              feedback: { type: 'string', maxLength: 600, description: 'What was good, what to change, what to test next.' },
              rag: { type: 'string', enum: ['red', 'amber', 'green'], description: 'Override the rating. By default: green = unseen, no hints, full marks, no errors; red = under 40%; otherwise amber.' },
              source: { type: 'string', enum: Object.keys(L.SOURCES), description: 'Default review.' },
              paper: { type: 'string', maxLength: 80, description: 'Set or paper it came from, e.g. "Review paper 25 Dec Q3".' },
              minutes: { type: 'number', minimum: 0, maximum: 600 },
              date: { type: 'string', description: 'YYYY-MM-DD, default today. A past date is saved to the history but does not change the topic rating.' },
            },
            required: ['title', 'got', 'max', 'hints', 'errors'], additionalProperties: false,
          },
        },
      },
      required: ['answers'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  {
    name: 'get_insights',
    title: 'Mistakes and understanding',
    description: 'Recurring mistakes with their ids, gaps and lapses in understanding by topic, where marks go, and quicker methods to learn. Call it before setting questions (aim them at what it shows) and before marking (to reuse mistake ids). With a topic, returns everything that has happened on it: every past note, rating and marked answer.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Optional topic key: full history of that topic.' },
        subject: { type: 'string', description: 'Optional: maths, further, physics or esat.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'edit_mistakes',
    title: 'Tidy the mistakes list',
    description: 'Fix the mistakes list: rename or reword one, merge two that are really the same, retire one that no longer matters (or bring it back), or delete a marked answer saved by accident.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['update', 'merge', 'retire', 'restore', 'delete_answer'] },
        id: { type: 'string', description: 'Mistake id (or the answer id for delete_answer).' },
        into: { type: 'string', description: 'merge: the mistake id to keep.' },
        name: { type: 'string', maxLength: 90 },
        fix: { type: 'string', maxLength: 200 },
        type: { type: 'string', enum: Object.keys(L.TYPES) },
      },
      required: ['action', 'id'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
];

export const INSTRUCTIONS = 'Study Tracker holds the student\'s A-level Maths, Further Maths and Physics revision progress, plus ESAT topics (subject esat: Maths 1, Maths 2, Physics). '
  + 'Start a revision session with get_overview and get_insights. Test due, red and amber topics first, aim questions at recurring mistakes and gaps, and open a set with 3-5 quick recall questions from the forgotten facts listed. '
  + 'Save every question you mark with mark_answers (it rates the topic and writes its note as well; use update_topics only for stages, or ratings with no marked question). Look for the cause of each error, not just the line: a mistake is recurring when the same habit shows up in different topics. '
  + 'Log the session time with log_session. '
  + 'The overview has a daily maths list (review questions, ESAT questions, BMO and MadAsMaths problems). When asked for ESAT practice, set original ESAT-style questions: '
  + 'five options A-E, no calculator, about 90 seconds each (27 questions in 40 minutes), aimed at weak ESAT topics; reveal the answer and a short method after they answer. '
  + 'Record ESAT, BMO and MadAsMaths attempts with log_practice. Edits reach the app on the student\'s PC next time it is open.';

const uid = now => now.toString(36) + Math.random().toString(36).slice(2, 7);

function dateArg(date, today) {
  if (date === undefined || date === '') return { date: today };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return { error: 'date must be YYYY-MM-DD' };
  if (date > today) return { error: 'date is in the future' };
  return { date };
}

export async function callTool(storage, name, args, { now, tz }) {
  const view = await loadView(storage);
  if (!view) return { error: 'The tracker has not synced yet. Open Study Tracker on the PC once so it can upload its data.' };
  const { data, model } = view, today = isoDate(now, tz);
  args = args || {};

  if (name === 'get_overview') return { text: overview(view, now, today, tz) };

  if (name === 'find_topics') {
    const subject = args.subject ? subjectOf(model, args.subject) : null;
    if (args.subject && !subject) return { error: `Unknown subject "${args.subject}". Use maths, further or physics.` };
    const found = search(model, args.query || '', subject);
    if (!found.length) return { text: `No topics match "${args.query}".` };
    const chapters = [...new Set(found.map(t => t.unit))];
    const shown = found.slice(0, 40), lines = [`${found.length} topic${found.length === 1 ? '' : 's'} in ${chapters.length} chapter${chapters.length === 1 ? '' : 's'}${found.length > 40 ? ' (first 40 shown, narrow the search)' : ''}.`];
    for (const u of [...new Set(shown.map(t => t.unit))]) {
      lines.push(`\n${u.subject.name} > ${u.name} (Year ${u.year}${u.hidden ? ', hidden' : ''})  chapter key: ${u.key}`);
      shown.filter(t => t.unit === u).forEach(t => lines.push(topicLine(t, data, today, tz)));
    }
    return { text: lines.join('\n') };
  }

  if (name === 'update_topics') {
    const updates = Array.isArray(args.updates) ? args.updates : [], ops = [], errors = [];
    if (!updates.length) return { error: 'updates is empty' };
    updates.forEach((u, i) => {
      const r = resolveTopic(model, String(u.topic || ''));
      if (r.error) return errors.push(`#${i + 1}: ${r.error}`);
      const op = { type: 'topic', key: r.topic.key, at: now, src: 'chat' };
      if (u.stage !== undefined) {
        if (!Number.isInteger(u.stage) || u.stage < 0 || u.stage > 4) return errors.push(`#${i + 1}: stage must be 0-4`);
        op.stage = u.stage;
      }
      if (u.rag !== undefined) {
        if (!['red', 'amber', 'green', 'none'].includes(u.rag)) return errors.push(`#${i + 1}: rag must be red, amber, green or none`);
        op.rag = u.rag === 'none' ? '' : u.rag;
      }
      if (u.note !== undefined) op.note = String(u.note).trim().slice(0, 500);
      if (Object.keys(op).length === 4) return errors.push(`#${i + 1}: nothing to change for ${r.topic.key}`);
      ops.push(op);
    });
    if (errors.length) return { error: `Nothing saved.\n${errors.join('\n')}` };
    await queue(storage, ops);
    ops.forEach(op => applyOp(data, op));
    return { text: `Saved ${ops.length} update${ops.length === 1 ? '' : 's'}:\n${ops.map(op => topicLine(model.topics.get(op.key), data, today, tz)).join('\n')}` };
  }

  if (name === 'mark_answers') return markAnswers(storage, view, args, { now, today, tz });
  if (name === 'edit_mistakes') return editMistakes(storage, data, args, now);
  if (name === 'get_insights') {
    if (args.topic) {
      const r = resolveTopic(model, String(args.topic));
      return r.error ? { error: r.error } : { text: topicHistory(data, r.topic, today, tz) };
    }
    const subject = args.subject ? subjectOf(model, args.subject) : null;
    if (args.subject && !subject) return { error: `Unknown subject "${args.subject}". Use maths, further, physics or esat.` };
    return { text: insights(data, model, today, subject) };
  }

  if (name === 'log_practice') {
    const list = Array.isArray(args.attempts) ? args.attempts : [], ops = [], errors = [];
    if (!list.length) return { error: 'attempts is empty' };
    list.forEach((a, i) => {
      const topic = a.topic ? resolveTopic(model, String(a.topic)) : {};
      if (topic.error) return errors.push(`#${i + 1}: ${topic.error}`);
      const r = practiceEntry({ src: a.source, title: a.title, result: a.result, topic: topic.topic && topic.topic.key, mod: a.module, ref: a.ref, secs: a.seconds, note: a.note, date: args.date, id: uid(now + i) }, model, today, now);
      if (r.error) return errors.push(`#${i + 1}: ${r.error}`);
      ops.push({ type: 'practice', entry: r.entry, at: now });
    });
    if (errors.length) return { error: `Nothing saved.\n${errors.join('\n')}` };
    await queue(storage, ops);
    ops.forEach(op => applyOp(data, op));
    const right = ops.filter(o => o.entry.result === 'right').length;
    return { text: `Logged ${ops.length} attempt${ops.length === 1 ? '' : 's'} (${right} right).\n${dailyText(data, model, today, tz)}` };
  }

  if (name === 'log_session' || name === 'add_score') {
    const subject = name === 'add_score' ? scoreSubject(model, args.subject) : subjectOf(model, args.subject);
    if (!subject) return { error: `Unknown subject "${args.subject}". Use maths, further, physics or esat${name === 'add_score' ? ', or other' : ''}.` };
    const u = resolveUnit(model, args.chapter, subject);
    if (u.error) return { error: u.error };
    const d = dateArg(args.date, today);
    if (d.error) return { error: d.error };
    const base = { id: uid(now), date: d.date, subject: subject.id, unit: u.unit ? u.unit.key : '', at: now };
    let entry, done;
    if (name === 'log_session') {
      const minutes = Math.round(Number(args.minutes));
      if (!(minutes >= 1 && minutes <= 720)) return { error: 'minutes must be 1-720' };
      const kind = args.kind || 'Study session';
      if (!ACTIVITIES.includes(kind)) return { error: `kind must be one of: ${ACTIVITIES.join(', ')}` };
      entry = { ...base, minutes, kind, note: String(args.note || '').trim().slice(0, 300) };
      done = `Logged ${fmtMins(minutes)} of ${subject.name} (${kind}) on ${d.date}${u.unit ? `, ${u.unit.name}` : ''}.`;
    } else {
      const got = Number(args.got), max = Number(args.max), kind = args.kind || 'Class test';
      if (!(max > 0) || !(got >= 0) || got > max) return { error: 'need 0 <= got <= max and max > 0' };
      if (!SCORE_KINDS.includes(kind)) return { error: `kind must be one of: ${SCORE_KINDS.join(', ')}` };
      const title = String(args.title || '').trim().slice(0, 100);
      if (!title) return { error: 'title is required' };
      entry = { ...base, title, kind, got, max };
      if (args.paper) { if (!P.paperInfo(args.paper)) return { error: `Unknown paper "${args.paper}". Use <group>/<year>/<paper>, e.g. maths/2019/P1.` }; entry.paper = args.paper; entry.kind = 'Past paper'; }
      if (args.minutes) { const m = Math.round(Number(args.minutes)); if (m >= 1 && m <= 600) entry.mins = m; }
      done = `Added ${subject.name} score: ${title}, ${got}/${max} (${Math.round(got / max * 100)}%) on ${d.date}.`;
    }
    await queue(storage, [{ type: name === 'log_session' ? 'log' : 'score', entry, at: now }]);
    return { text: done };
  }

  return { error: `Unknown tool ${name}` };
}

/* ---------- marked answers and mistakes ---------- */
async function markAnswers(storage, view, args, { now, today, tz }) {
  const { data, model } = view, list = Array.isArray(args.answers) ? args.answers : [];
  if (!list.length || list.length > 30) return { error: 'answers must have 1-30 items' };
  const ops = [], errors = [], fresh = [], rated = new Map();
  list.forEach((a, i) => {
    const t = a.topic ? resolveTopic(model, String(a.topic)) : {};
    if (t.error) return errors.push(`#${i + 1}: ${t.error}`);
    if (a.rag !== undefined && !['red', 'amber', 'green'].includes(a.rag)) return errors.push(`#${i + 1}: rag must be red, amber or green`);
    const r = L.checkAnswer(data, { ...a, topic: t.topic && t.topic.key }, { today, now: now + i, id: uid(now + i) });
    if (r.error) return errors.push(`#${i + 1}: ${r.error}`);
    r.created.forEach(c => { fresh.push({ ...c, like: L.similar(data, c.set.name) }); ops.push({ type: 'mistake', ...c, at: now }); applyOp(data, ops[ops.length - 1]); });
    ops.push({ type: 'answer', entry: r.entry, at: now }); applyOp(data, ops[ops.length - 1]);
    if (t.topic && r.entry.date === today) {              // several questions on one topic: the worst result decides
      const rag = a.rag || L.suggestRag(r.entry), prev = rated.get(t.topic.key);
      if (!prev || RAG_RANK[rag] <= RAG_RANK[prev.rag]) rated.set(t.topic.key, { rag, note: L.autoNote(r.entry, data) });
    }
  });
  if (errors.length) return { error: `Nothing saved.\n${errors.join('\n')}` };
  for (const [key, x] of rated) { const op = { type: 'topic', key, at: now, src: 'marking', rag: x.rag, note: x.note, autoNote: true }; ops.push(op); applyOp(data, op); }
  await queue(storage, ops);
  const all = L.mistakes(data, today), touched = new Set(ops.filter(o => o.type === 'answer').flatMap(o => [...o.entry.errors.map(e => e.m), ...o.entry.avoided]));
  const out = [`Saved ${list.length} marked answer${list.length === 1 ? '' : 's'}. No need for update_topics or log_practice.`];
  for (const [key, x] of rated) out.push(`- ${label(model.topics.get(key))}: ${x.rag.toUpperCase()}`);
  const hit = all.filter(m => touched.has(m.id));
  if (hit.length) out.push(`\nMISTAKES TOUCHED\n${hit.map(mistakeLine).join('\n')}`);
  const dupes = fresh.filter(f => f.like.length);
  if (dupes.length) out.push(`\nPOSSIBLE DUPLICATES (if they are the same habit, call edit_mistakes with action merge)\n${dupes.map(f => `- new "${f.id}" looks like ${f.like.map(x => `"${x.id}"`).join(' or ')}`).join('\n')}`);
  return { text: out.join('\n') };
}
async function editMistakes(storage, data, args, now) {
  const { action } = args;
  if (action === 'delete_answer') {
    const a = data.answers.find(x => x.id === args.id);
    if (!a) return { error: `No answer with id "${args.id}".` };
    await queue(storage, [{ type: 'answer-del', id: a.id, at: now }]);
    return { text: `Deleted "${a.title}" (${a.got}/${a.max}, ${a.date}). The topic rating is unchanged.` };
  }
  const id = L.findMistake(data, args.id || '');
  if (!id) return { error: `No mistake "${args.id}". Use an id from get_insights.` };
  let op;
  if (action === 'merge') {
    const to = L.findMistake(data, args.into || '');
    if (!to || to === id) return { error: 'into must be a different existing mistake id' };
    op = { type: 'mistake-merge', from: id, to };
  } else if (action === 'retire' || action === 'restore') op = { type: 'mistake', id, set: { off: action === 'retire' } };
  else if (action === 'update') {
    const set = {};
    for (const [k, n] of [['name', 90], ['fix', 200]]) if (args[k] !== undefined) set[k] = String(args[k]).trim().slice(0, n);
    if (args.type !== undefined) { if (!Object.keys(L.TYPES).includes(args.type)) return { error: 'unknown type' }; set.type = args.type; }
    if (!Object.keys(set).length || set.name === '') return { error: 'give a name, fix or type to change' };
    op = { type: 'mistake', id, set };
  } else return { error: 'unknown action' };
  await queue(storage, [{ ...op, at: now }]);
  return { text: action === 'merge' ? `Merged "${id}" into "${op.to}".` : `${{ retire: 'Retired', restore: 'Restored', update: 'Updated' }[action]} "${id}".` };
}
function mistakeLine(m) {
  const state = { recurring: m.relapses ? `RECURRING, came back after being fixed` : 'RECURRING', once: 'seen once', fixed: `fixed ${m.fixedAt}`, faded: 'faded', retired: 'retired', unused: 'no examples' }[m.status];
  return `- ${m.id} [${L.TYPES[m.type].label}] "${m.name}": ${state}, ${m.count}x${m.lost ? `, ${m.lost} ${m.lost === 1 ? 'mark' : 'marks'} lost` : ''}${m.last ? `, last ${m.last}` : ''}${m.status === 'recurring' ? `, clean chances ${m.clean}/${L.CLEAN_TO_FIX}` : ''}${m.fix ? `. Fix: ${m.fix}` : ''}`;
}
function insights(data, model, today, subject) {
  const only = k => !subject || (model.topics.get(k) || { unit: {} }).unit.subject === subject;
  const d = subject ? { ...data, answers: data.answers.filter(a => a.topic && only(a.topic)) } : data;
  const s = L.summary(d, today), out = [];
  if (!data.answers.length) return 'No marked answers saved yet. Save them with mark_answers as you mark, and recurring mistakes and gaps will show up here.';
  out.push(`${subject ? `${subject.name}. ` : ''}LAST 30 DAYS: ${s.n} questions marked, ${s.got}/${s.max}${s.pct !== null ? ` (${s.pct}%${s.prevPct !== null ? `, was ${s.prevPct}% the 30 days before` : ''})` : ''}, ${s.alone || 0}% done with no hints, ${s.habitLost} marks lost to recurring mistakes.`);
  const where = Object.entries(s.types).filter(([, t]) => t.n).sort((a, b) => b[1].lost - a[1].lost || b[1].n - a[1].n);
  if (where.length) out.push(`WHERE MARKS GO: ${where.map(([k, t]) => `${L.TYPES[k].label} ${t.lost} (${t.n}x)`).join(', ')}`);
  const pick = st => s.mistakes.filter(m => m.status === st);
  const rec = pick('recurring');
  out.push(`\nRECURRING MISTAKES (${rec.length}), worst first`);
  rec.slice(0, 15).forEach(m => { out.push(mistakeLine(m)); m.hits.slice(-2).reverse().forEach(h => out.push(`    ${h.date} ${h.title}: ${h.what}`)); });
  const once = pick('once');
  if (once.length) out.push(`\nSEEN ONCE (${once.length}). Reuse the id if it happens again\n${once.slice(0, 40).map(m => `- ${m.id} [${L.TYPES[m.type].label}] "${m.name}"`).join('\n')}`);
  const fixed = pick('fixed');
  if (fixed.length) out.push(`\nFIXED, watch for a relapse: ${fixed.slice(0, 15).map(m => m.id).join(', ')}`);
  const weak = s.topics.filter(t => !['secure', 'building'].includes(t.id) && model.topics.has(t.topic));
  out.push(`\nUNDERSTANDING BY TOPIC (${weak.length} need work)`);
  weak.slice(0, 20).forEach(t => out.push(`- ${L.VERDICTS[t.id].label.toUpperCase()}: ${label(model.topics.get(t.topic))}, ${t.got}/${t.max} over ${t.n}. ${t.why}. Next: ${L.VERDICTS[t.id].next}\n  key: ${t.topic}`));
  const facts = [...d.answers].reverse().flatMap(a => a.errors.filter(e => e.type === 'recall').map(e => ({ e, t: a.topic })))
    .filter(x => !x.t || s.topics.some(t => t.topic === x.t && ['recall', 'gap', 'lapse'].includes(t.id))).slice(0, 8);
  if (facts.length) out.push(`\nFORGOTTEN FACTS for quick recall questions\n${facts.map(f => `- ${f.e.what || f.e.m}`).join('\n')}`);
  if (s.better.length) out.push(`\nQUICKER METHODS TO PRACTISE\n${s.better.slice(0, 6).map(a => `- ${a.title}: ${a.method ? `used "${a.method}", ` : ''}better: ${a.better}`).join('\n')}`);
  return out.join('\n');
}
function topicHistory(data, t, today, tz) {
  const out = [topicLine(t, data, today, tz)], list = data.answers.filter(a => a.topic === t.key);
  if (list.length) { const v = L.diagnose(list); out.push(`DIAGNOSIS: ${L.VERDICTS[v.id].label}. ${v.why}. Next: ${L.VERDICTS[v.id].next}`); }
  const h = L.history(data, t.key);
  out.push(`\nHISTORY (${h.length}), newest first`);
  for (const x of h.slice(0, 40)) {
    if (x.kind === 'topic') {
      out.push(`- ${x.at ? isoDate(x.at, tz) : 'earlier'}${x.rag ? ` rated ${x.rag}` : ''}${x.stage !== undefined ? ` stage ${STAGES[x.stage] || x.stage}` : ''}${x.note !== undefined ? ` note: ${x.note || '(cleared)'}` : ''}`);
    } else {
      const a = x.a;
      out.push(`- ${a.date} ANSWER ${a.id} "${a.title}" ${a.got}/${a.max}, ${L.HINTS[a.hints].toLowerCase()}${a.unseen ? '' : ', seen before'}${a.question ? `\n    question: ${a.question}` : ''}${a.errors.map(e => `\n    ${e.m} [${e.type}] -${e.lost}: ${e.what}`).join('')}${a.method ? `\n    method: ${a.method}${a.better ? `; better: ${a.better}` : ''}` : ''}${a.feedback ? `\n    feedback: ${a.feedback}` : ''}`);
    }
  }
  return out.join('\n');
}

/* ---------- overview ---------- */
function overview(view, now, today, tz) {
  const { data, model } = view, out = [];
  const live = [...model.topics.values()].filter(t => !t.unit.hidden && t.unit.type !== 'checklist');
  const rated = live.filter(t => (data.topics[t.key] || {}).rag && data.topics[t.key].reviewedAt);
  const dueOf = t => addDays(isoDate(data.topics[t.key].reviewedAt, tz), RAG_DAYS[data.topics[t.key].rag] || 7);
  const byRag = (a, b) => RAG_RANK[data.topics[a.key].rag] - RAG_RANK[data.topics[b.key].rag];

  out.push(`Today is ${today}. Data from the PC is from ${ago(view.pushedAt, now)}${view.pending ? `; ${view.pending} edit${view.pending === 1 ? '' : 's'} made here are waiting for the PC app to open (already included below)` : ''}.`);

  const due = rated.filter(t => dueOf(t) <= today).sort((a, b) => byRag(a, b) || dueOf(a).localeCompare(dueOf(b)));
  out.push(`\nDUE FOR REVIEW (${due.length})`);
  due.slice(0, 25).forEach(t => out.push(topicLine(t, data, today, tz)));
  if (due.length > 25) out.push(`...and ${due.length - 25} more`);
  if (!due.length) out.push('- nothing due');

  out.push(`\n${dailyText(data, model, today, tz, due.length)}`);
  const st = P.stats(data, { days: 30, src: 'esat' });
  if (st.n) {
    out.push(`ESAT PRACTICE, LAST 30 DAYS: ${st.right}/${st.n} right. ${Object.entries(st.by).map(([m, b]) => `${P.MODULES[m] || m} ${b.right}/${b.n}${b.timed ? `, avg ${Math.round(b.secs / b.timed)}s (pace 89s)` : ''}`).join('; ')}`);
    const weakT = Object.entries(st.topics).filter(([, t]) => t.n >= 2 && t.right / t.n < 0.6).map(([k, t]) => `${(model.topics.get(k) || { name: k }).name} ${t.right}/${t.n}`);
    if (weakT.length) out.push(`ESAT topics to target: ${weakT.slice(0, 8).join('; ')}`);
  }

  if (data.answers.length) {
    const rec = L.mistakes(data, today).filter(m => m.status === 'recurring');
    out.push(`\nRECURRING MISTAKES (${rec.length}). get_insights has examples, gaps in understanding and the full id list`);
    rec.slice(0, 5).forEach(m => out.push(mistakeLine(m)));
  }

  const weak = rated.filter(t => data.topics[t.key].rag !== 'green' && dueOf(t) > today).sort(byRag);
  out.push(`\nRED AND AMBER, NOT DUE YET (${weak.length})`);
  weak.slice(0, 20).forEach(t => out.push(topicLine(t, data, today, tz)));
  if (weak.length > 20) out.push(`...and ${weak.length - 20} more`);

  const unrated = live.filter(t => !(data.topics[t.key] || {}).rag && ((data.topics[t.key] || {}).stage || 0) >= 2);
  if (unrated.length) {
    out.push(`\nNOTES DONE BUT NOT RATED (${unrated.length})`);
    unrated.slice(0, 15).forEach(t => out.push(topicLine(t, data, today, tz)));
  }

  out.push('\nCHAPTERS IN PROGRESS');
  for (const s of model.subjects) {
    const units = s.units.filter(u => !u.hidden && u.topics.some(t => data.topics[t.key] && (data.topics[t.key].stage || data.topics[t.key].rag)));
    if (!units.length) continue;
    out.push(`${s.name}:`);
    for (const u of units) {
      const c = { red: 0, amber: 0, green: 0 };
      let stages = 0;
      u.topics.forEach(t => { const p = data.topics[t.key] || {}; stages += p.stage || 0; if (c[p.rag] !== undefined) c[p.rag]++; });
      out.push(`- ${u.name}: ${Math.round(stages / (u.topics.length * 4) * 100)}% of stages, ${c.green} green, ${c.amber} amber, ${c.red} red, ${u.topics.length} topics  chapter key: ${u.key}`);
    }
  }

  const ws = weekStart(today), week = data.log.filter(e => e.date >= ws && e.date <= today), per = {};
  week.forEach(e => { per[e.subject] = (per[e.subject] || 0) + (e.minutes || 0); });
  out.push(`\nTHIS WEEK (from ${ws}): ${fmtMins(week.reduce((a, e) => a + (e.minutes || 0), 0))} in ${week.length} sessions${Object.keys(per).length ? `, ${Object.entries(per).map(([k, m]) => `${(subjectOf(model, k) || { name: k }).name} ${fmtMins(m)}`).join(', ')}` : ''}`);
  const recent = [...data.log].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 5);
  if (recent.length) {
    out.push('RECENT SESSIONS');
    recent.forEach(e => out.push(`- ${e.date} ${(subjectOf(model, e.subject) || { name: e.subject }).name}, ${fmtMins(e.minutes || 0)}, ${e.kind}${e.note ? `: ${e.note}` : ''}`));
  }
  const scores = [...data.scores].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  if (scores.length) {
    out.push('RECENT SCORES');
    scores.forEach(e => out.push(`- ${e.date} ${(subjectOf(model, e.subject) || { name: e.subject }).name}: ${e.title} ${e.got}/${e.max} (${Math.round(e.got / e.max * 100)}%)`));
  }
  const exams = data.exams.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  if (exams.length) out.push(`\nUPCOMING: ${exams.map(e => `${e.name} on ${e.date} (${dayDiff(today, e.date)} days)`).join('; ')}`);
  return out.join('\n');
}

/* ---------- phone app (/app/<APP_KEY>/...) ----------
   The phone app reads the same view the MCP tools see and sends edits in the same op format, so they
   join the same queue and the PC applies them exactly like MCP edits. */

export async function appState(storage, now) {
  const view = await loadView(storage);
  if (!view) return { ok: false, error: 'The tracker has not synced yet. Open Study Tracker on the PC once.' };
  /* the phone keeps its copy in localStorage (about 5 MB), so it gets recent history, not all of it */
  const data = { ...view.data, answers: view.data.answers.slice(-600), topicLog: view.data.topicLog.slice(-1000) };
  return { ok: true, data, curriculum: view.curriculum, pushedAt: view.pushedAt, pending: view.pending, now };
}

export async function appOps(storage, body, { now, tz }) {
  const view = await loadView(storage);
  if (!view) return { ok: false, error: 'The tracker has not synced yet.' };
  const { model } = view, today = isoDate(now, tz), list = Array.isArray(body && body.ops) ? body.ops : null;
  if (!list || !list.length || list.length > 100) return { ok: false, error: 'expected { ops: [1-100 ops] }' };
  const queued = (await storage.get('ops')) || [], seen = new Set(queued.map(o => o.cid).filter(Boolean));
  const ops = [], errors = [];
  list.forEach((o, i) => {
    const at = Math.min(Number(o && o.at) || now, now), cid = typeof o.cid === 'string' ? o.cid.slice(0, 40) : undefined;
    if (cid && seen.has(cid)) return;                     // a retry of an op that already arrived
    if (o.type === 'topic') {
      if (!model.topics.has(o.key)) return errors.push(`#${i + 1}: unknown topic ${o.key}`);
      const op = { type: 'topic', key: o.key, at, cid };
      if ('stage' in o) { if (!Number.isInteger(o.stage) || o.stage < 0 || o.stage > 4) return errors.push(`#${i + 1}: stage must be 0-4`); op.stage = o.stage; }
      if ('rag' in o) { if (!['red', 'amber', 'green', ''].includes(o.rag)) return errors.push(`#${i + 1}: bad rag`); op.rag = o.rag; }
      if ('note' in o) op.note = String(o.note).trim().slice(0, 500);
      if (Object.keys(op).length === 4) return errors.push(`#${i + 1}: nothing to change`);
      return ops.push(op);
    }
    if (o.type === 'answer-del') {
      if (!view.data.answers.some(a => a.id === o.id)) return errors.push(`#${i + 1}: unknown answer`);
      return ops.push({ type: 'answer-del', id: o.id, at, cid });
    }
    if (o.type === 'mistake') {                           // the phone can retire or restore one; wording is done in chat or on the PC
      if (!Object.prototype.hasOwnProperty.call(view.data.mistakes, String(o.id))) return errors.push(`#${i + 1}: unknown mistake`);
      if (!o.set || typeof o.set.off !== 'boolean') return errors.push(`#${i + 1}: nothing to change`);
      return ops.push({ type: 'mistake', id: o.id, set: { off: o.set.off }, at, cid });
    }
    if (o.type === 'practice') {
      const r = practiceEntry(o.entry, model, today, now);
      if (r.error) return errors.push(`#${i + 1}: ${r.error}`);
      return ops.push({ type: 'practice', entry: r.entry, at, cid });
    }
    if (o.type === 'practice-del') {
      if (typeof o.id !== 'string' || !o.id || o.id.length > 40) return errors.push(`#${i + 1}: bad id`);
      return ops.push({ type: 'practice-del', id: o.id, at, cid });
    }
    if (o.type === 'daily') {
      const r = dailyTargets(o.targets);
      if (r.error) return errors.push(`#${i + 1}: ${r.error}`);
      return ops.push({ type: 'daily', targets: r.targets, at, cid });
    }
    if (o.type === 'log' || o.type === 'score') {
      const e = o.entry || {}, subject = o.type === 'score' ? scoreSubject(model, e.subject) : subjectOf(model, e.subject);
      if (!subject) return errors.push(`#${i + 1}: unknown subject`);
      if (e.unit && !model.units.has(e.unit)) return errors.push(`#${i + 1}: unknown chapter`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '') || e.date > today) return errors.push(`#${i + 1}: bad date`);
      const base = { id: String(e.id || uid(now)).slice(0, 40), date: e.date, subject: subject.id, unit: e.unit || '', at };
      let entry;
      if (o.type === 'log') {
        const minutes = Math.round(Number(e.minutes));
        if (!(minutes >= 1 && minutes <= 720)) return errors.push(`#${i + 1}: minutes must be 1-720`);
        if (!ACTIVITIES.includes(e.kind)) return errors.push(`#${i + 1}: bad kind`);
        entry = { ...base, minutes, kind: e.kind, note: String(e.note || '').trim().slice(0, 300) };
      } else {
        const got = Number(e.got), max = Number(e.max), title = String(e.title || '').trim().slice(0, 100);
        if (!(max > 0) || !(got >= 0) || got > max || !title) return errors.push(`#${i + 1}: bad score`);
        if (!SCORE_KINDS.includes(e.kind)) return errors.push(`#${i + 1}: bad kind`);
        entry = { ...base, title, kind: e.kind, got, max };
        if (e.paper && P.paperInfo(e.paper)) entry.paper = e.paper;
        const mins = Math.round(Number(e.mins));
        if (mins > 0 && mins <= 600) entry.mins = mins;
      }
      return ops.push({ type: o.type, entry, at, cid });
    }
    errors.push(`#${i + 1}: unknown op type`);
  });
  if (errors.length) return { ok: false, error: `Nothing saved. ${errors.join('; ')}` };
  if (ops.length) await queue(storage, ops);
  return { ...(await appState(storage, now)), saved: ops.length };
}

/* ---------- daily maths list (same rules as the apps, from web/practice.js) ---------- */
function dueCountOf(data, model, today, tz) {
  let n = 0;
  for (const t of model.topics.values()) {
    const p = data.topics[t.key];
    if (t.unit.hidden || t.unit.type === 'checklist' || !p || !p.rag || !p.reviewedAt) continue;
    if (addDays(isoDate(p.reviewedAt, tz), RAG_DAYS[p.rag] || 7) <= today) n++;
  }
  return n;
}
function dailyText(data, model, today, tz, due) {
  const d = P.daily(data, { today, dueCount: due === undefined ? dueCountOf(data, model, today, tz) : due });
  const lines = d.items.map(x => `- ${x.label}: ${x.done}/${x.target}${x.complete ? ' done' : ''}${x.id === 'bmo' || x.id === 'madas' ? ` (next: ${P.nextRefs(data, x.id, 2).map(r => `${r.title} ref ${r.ref}`).join(', ')})` : ''}${x.id === 'review' && due > 10 ? ` (${due} due, so more than the usual 10)` : ''}`);
  return `TODAY'S MATHS LIST${d.complete ? ' (all done)' : ` (${d.left} left)`}\n${lines.join('\n')}`;
}
