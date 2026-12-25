/* Marked answers, recurring mistakes and topic diagnosis. Shared by the desktop app, the phone app and
   the connector, so all three reach the same conclusions from the same data.

   Who decides what:
     - whoever marks the work (the chat assistant) decides what went wrong, why, and whether it's the same
       mistake as an earlier one. That needs reading the working, so it can't be done here.
     - this file decides, by fixed rules, when a mistake is recurring, fixed or back again, and whether a
       topic is a gap in understanding, a lapse, or just slips. No judgement calls, so it can't drift.

   Data (all in data.json):
     answers   [{ id, date, at, topic, title, question, src, paper, got, max, hints, unseen, secs, method, better,
                  feedback, errors: [{ m, type, what, lost }], avoided: [mistake ids] }]
     mistakes  { id: { name, type, fix, at, off } }
     topicLog  [{ k, at, rag, stage, note, src }]   every rating and note a topic has had */
(function (root) {
  'use strict';
  const DAY = 864e5;

  const TYPES = {
    concept: { label: 'Concept', color: '#ff5c7a', group: 'understanding', hint: 'The idea itself was misunderstood' },
    method: { label: 'Method', color: '#ff8f5c', group: 'understanding', hint: 'Didn’t know which method to use, or how to carry on' },
    recall: { label: 'Recall', color: '#ffc14d', group: 'understanding', hint: 'Forgot a definition, formula or fact' },
    algebra: { label: 'Algebra', color: '#9b8aff', group: 'execution', hint: 'Wrong manipulation: signs, brackets, indices, cancelling' },
    slip: { label: 'Slip', color: '#5ab8ff', group: 'execution', hint: 'Arithmetic, copying or calculator typing' },
    reading: { label: 'Reading', color: '#5ae6c8', group: 'execution', hint: 'Misread it, or stopped before what was asked' },
    communication: { label: 'Write-up', color: '#c8ff4d', group: 'execution', hint: 'Missing line, reason, units, form or notation' },
  };
  const HINTS = { none: 'No hints', nudge: 'A nudge', pointer: 'Pointed to the step', shown: 'Step shown' };
  const SOURCES = { review: 'Review', homework: 'Homework', paper: 'Past paper', test: 'Test', study: 'Self-study', other: 'Other' };
  const LEARN_OPS = ['answer', 'answer-del', 'mistake', 'mistake-merge'];
  const CLEAN_TO_FIX = 3;            // clean chances in a row before a mistake counts as fixed...
  const CLEAN_DAYS = 2;              // ...spread over at least this many days
  const FADE_DAYS = 60;              // a one-off that never came back drops off the list
  const HALF_LIFE = 21;              // days for a past mistake to matter half as much

  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
  const text = (v, n) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const uniq = a => [...new Set(a)];
  const round = n => Math.round(n * 10) / 10;
  const byTime = (a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const nice = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const isUnderstanding = e => (TYPES[e.type] || {}).group === 'understanding';
  const alone = a => a.hints === 'none';

  /* ---------- storage ---------- */
  /* Adds the fields to older data. Existing notes and ratings become the first entries in the history. */
  function ensure(data) {
    data.answers = Array.isArray(data.answers) ? data.answers : [];
    data.mistakes = data.mistakes && typeof data.mistakes === 'object' && !Array.isArray(data.mistakes) ? data.mistakes : {};
    if (!Array.isArray(data.topicLog)) {
      data.topicLog = Object.entries(data.topics || {}).filter(([, t]) => t && (t.note || t.rag))
        .map(([k, t]) => ({ k, at: t.reviewedAt || t.at || 0, ...(t.rag ? { rag: t.rag } : {}), ...(t.stage ? { stage: t.stage } : {}), ...(t.note ? { note: t.note } : {}), src: 'before' }))
        .sort((a, b) => a.at - b.at);
    }
    return data;
  }
  /* Call after a topic changes. change = the fields that were set; auto notes repeat a marked answer, so only the rating is kept. */
  function recordTopic(data, k, change, at, src) {
    const entry = { k, at, src: src || 'app' };
    if ('rag' in change) entry.rag = change.rag || 'none';
    if ('stage' in change) entry.stage = change.stage;
    if ('note' in change && !change.autoNote) entry.note = change.note || '';
    if (Object.keys(entry).length === 3) return;
    const same = data.topicLog.find(e => e.k === k && e.at === at);
    if (same) Object.assign(same, entry); else data.topicLog.push(entry);
  }
  function applyOp(data, op) {
    if (!LEARN_OPS.includes(op.type)) return false;
    if (op.type === 'answer') { if (!data.answers.some(a => a.id === op.entry.id)) data.answers.push(op.entry); }
    else if (op.type === 'answer-del') data.answers = data.answers.filter(a => a.id !== op.id);
    else if (op.type === 'mistake') data.mistakes = { ...data.mistakes, [op.id]: { ...(has(data.mistakes, op.id) ? data.mistakes[op.id] : { at: op.at }), ...op.set } };
    else if (op.type === 'mistake-merge' && op.from !== op.to && has(data.mistakes, op.to)) {
      const swap = m => (m === op.from ? op.to : m);
      data.answers = data.answers.map(a => {
        const seen = new Map();
        a.errors.map(e => ({ ...e, m: swap(e.m) })).forEach(e => { const o = seen.get(e.m); if (o) o.lost = round((o.lost || 0) + (e.lost || 0)); else seen.set(e.m, e); });
        return { ...a, errors: [...seen.values()], avoided: uniq((a.avoided || []).map(swap)).filter(m => !seen.has(m)) };
      });
      data.mistakes = { ...data.mistakes }; delete data.mistakes[op.from];
    }
    return true;
  }

  /* ---------- checking a marked answer ---------- */
  const words = s => uniq(String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 2 && !['the', 'and', 'for', 'not', 'with', 'from', 'when', 'into', 'instead'].includes(w)).map(w => w.replace(/(ing|ed|es|s)$/, '')));
  /* Existing mistakes with a similar name, so the same one isn't filed twice under different wording. */
  function similar(data, name, not) {
    const a = words(name);
    if (!a.length) return [];
    return Object.entries(data.mistakes).filter(([id]) => id !== not).map(([id, m]) => {
      const b = words(m.name), shared = a.filter(w => b.includes(w)).length;
      return { id, name: m.name, score: shared / Math.max(1, Math.min(a.length, b.length)), shared };
    }).filter(x => x.shared >= 2 && x.score >= 0.6).sort((x, y) => y.score - x.score).slice(0, 3);
  }
  function findMistake(data, ref) {
    const r = text(ref, 90), id = slug(r);
    if (has(data.mistakes, r)) return r;
    if (id && has(data.mistakes, id)) return id;
    const hit = Object.entries(data.mistakes).find(([, m]) => slug(m.name) === id);
    return hit ? hit[0] : null;
  }
  /* raw -> { entry, created: [{ id, set }] } or { error }. created = mistakes seen for the first time. */
  function checkAnswer(data, raw, { today, now, id }) {
    const r = raw || {}, date = r.date || today, got = Number(r.got), max = Number(r.max);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date > today) return { error: 'date must be YYYY-MM-DD and not in the future' };
    if (!(max > 0 && max <= 300) || !(got >= 0) || got > max) return { error: 'need 0 <= got <= max' };
    const title = text(r.title, 120);
    if (!title) return { error: 'title is required' };
    const hints = r.hints || 'none', src = r.source || 'review';
    if (!has(HINTS, hints)) return { error: `hints must be one of ${Object.keys(HINTS).join(', ')}` };
    if (!has(SOURCES, src)) return { error: `source must be one of ${Object.keys(SOURCES).join(', ')}` };
    const errors = [], created = [], problems = [];
    (Array.isArray(r.errors) ? r.errors : []).slice(0, 12).forEach((e, i) => {
      const name = text(e.mistake, 90), lost = e.lost === undefined ? 0 : Number(e.lost);
      if (!name || !slug(name)) return problems.push(`error ${i + 1}: mistake is required`);
      if (!has(TYPES, e.type)) return problems.push(`error ${i + 1}: type must be one of ${Object.keys(TYPES).join(', ')}`);
      if (!(lost >= 0)) return problems.push(`error ${i + 1}: lost must be 0 or more`);
      let m = findMistake(data, name) || (created.find(c => c.id === slug(name)) || {}).id;
      if (!m) {
        m = slug(name);
        created.push({ id: m, set: { name, type: e.type, ...(text(e.fix, 200) ? { fix: text(e.fix, 200) } : {}) } });
      }
      const again = errors.find(x => x.m === m);          // the same mistake twice in one answer is one occurrence
      if (again) { again.lost = round(again.lost + lost); return; }
      errors.push({ m, type: e.type, what: text(e.what, 240), lost: round(lost) });
    });
    const lostSum = errors.reduce((a, e) => a + e.lost, 0);
    if (lostSum > max - got + 1e-9) problems.push(`the errors lose ${round(lostSum)} marks but only ${round(max - got)} were dropped`);
    const avoided = [];
    (Array.isArray(r.avoided) ? r.avoided : []).slice(0, 12).forEach(x => {
      const m = findMistake(data, x);
      if (!m) problems.push(`avoided: no mistake "${text(x, 60)}"`);
      else if (!errors.some(e => e.m === m)) avoided.push(m);
    });
    if (problems.length) return { error: problems.join('; ') };
    const entry = { id, date, at: now, title, src, got, max, hints, unseen: r.unseen !== false, errors, avoided: uniq(avoided) };
    if (r.topic) entry.topic = r.topic;
    for (const [k, n] of [['question', 400], ['paper', 80], ['method', 160], ['better', 200], ['feedback', 600]]) { const v = text(r[k], n); if (v) entry[k] = v; }
    const secs = Math.round(Number(r.minutes) * 60);
    if (secs > 0 && secs <= 36000) entry.secs = secs;
    return { entry, created };
  }
  /* Strict on purpose: green is an unseen question, no hints, full marks. */
  function suggestRag(a) {
    if (a.got === a.max && alone(a) && a.unseen && !a.errors.length) return 'green';
    return a.got / a.max < 0.4 ? 'red' : 'amber';
  }
  function autoNote(a, data) {
    const d = nice(a.date);
    const errs = a.errors.map(e => `${e.what || (data.mistakes[e.m] || { name: e.m }).name}${e.lost ? ` (−${e.lost})` : ''}`);
    return text(`${d}: ${a.title} ${a.got}/${a.max}${alone(a) ? '' : `, ${HINTS[a.hints].toLowerCase()}`}.${errs.length ? ` Lost: ${errs.join('; ')}.` : ''}`, 500);
  }

  /* ---------- recurring mistakes ----------
     once       seen once: watched, not shown as a habit
     recurring  2+ different questions, on different days or in different topics
     fixed      3 clean chances in a row over 2+ days (a clean chance = a question where it could have happened and didn't)
     A fixed mistake that comes back is recurring again and marked as a relapse. */
  function mistakes(data, today) {
    const events = Object.create(null);
    for (const a of [...data.answers].sort(byTime)) {
      a.errors.forEach(e => { (events[e.m] = events[e.m] || []).push({ a, e }); });
      (a.avoided || []).forEach(m => { (events[m] = events[m] || []).push({ a }); });
    }
    return Object.entries(data.mistakes).map(([id, m]) => {
      const hits = [];
      let clean = [], fixedAt = null, relapses = 0, recurring = false;
      for (const { a, e } of events[id] || []) {
        if (e) {
          if (fixedAt) { relapses++; recurring = true; }
          hits.push({ date: a.date, topic: a.topic, answer: a.id, title: a.title, what: e.what, lost: e.lost || 0 });
          fixedAt = null; clean = [];
          if (uniq(hits.map(h => h.date)).length > 1 || uniq(hits.map(h => h.topic || h.title)).length > 1) recurring = true;
        } else {
          clean.push(a.date);
          if (clean.length >= CLEAN_TO_FIX && uniq(clean).length >= CLEAN_DAYS) fixedAt = a.date;
        }
      }
      const last = hits.length ? hits[hits.length - 1] : null;
      const status = m.off ? 'retired' : !last ? 'unused' : fixedAt ? 'fixed' : recurring ? 'recurring' : days(last.date, today) > FADE_DAYS ? 'faded' : 'once';
      const weight = hits.reduce((s, h) => s + Math.pow(0.5, Math.max(0, days(h.date, today)) / HALF_LIFE) * (1 + h.lost), 0);
      const score = weight * (1 + 0.5 * relapses) * (1 - 0.2 * Math.min(clean.length, CLEAN_TO_FIX));
      return { id, name: m.name, type: m.type, fix: m.fix || '', status, count: hits.length, lost: round(hits.reduce((s, h) => s + h.lost, 0)), clean: Math.min(clean.length, CLEAN_TO_FIX),
        relapses, fixedAt, first: hits.length ? hits[0].date : null, last: last && last.date, topics: uniq(hits.map(h => h.topic).filter(Boolean)), hits, score };
    }).sort((a, b) => b.score - a.score);
  }

  /* ---------- topic diagnosis ----------
     An understanding problem stays open until two later answers, on different days, are done alone without one. */
  const VERDICTS = {
    lapse: { label: 'Lapsed', color: '#ff5c7a', next: 'Re-teach the idea briefly, then a cold question' },
    gap: { label: 'Gap', color: '#ff8f5c', next: 'Teach the idea before setting more questions' },
    recall: { label: 'Forgotten facts', color: '#ffc14d', next: 'Quick recall questions, then use it in a question' },
    hints: { label: 'Needs hints', color: '#9b8aff', next: 'Same type of question with no help at all' },
    slips: { label: 'Slips', color: '#5ab8ff', next: 'Understands it. Practise accuracy and full write-ups' },
    building: { label: 'Early days', color: '#5c6477', next: 'More unseen questions needed to be sure' },
    secure: { label: 'Secure', color: '#3ddc84', next: 'Leave it to the review schedule' },
  };
  const VERDICT_ORDER = Object.keys(VERDICTS);
  function diagnose(list) {
    const L = [...list].sort(byTime), n = L.length, pct = a => a.got / a.max;
    let at = -1;
    L.forEach((a, i) => { if (a.errors.some(isUnderstanding)) at = i; });
    const cleared = L.slice(at + 1).filter(a => alone(a) && pct(a) >= 0.7);
    if (at >= 0 && uniq(cleared.map(a => a.date)).length < 2) {
      const bad = L[at].errors.filter(isUnderstanding).sort((x, y) => y.lost - x.lost), what = bad[0].what || '';
      const good = L.slice(0, at).filter(a => alone(a) && pct(a) >= 0.8 && !a.errors.some(isUnderstanding)).pop();
      const id = good ? 'lapse' : bad.every(e => e.type === 'recall') ? 'recall' : 'gap';
      return { id, why: `${good ? `Fine on ${nice(good.date)}, but on` : 'On'} ${nice(L[at].date)}: ${what || TYPES[bad[0].type].hint.toLowerCase()}${cleared.length ? '. One good answer since' : ''}`, since: L[at].date };
    }
    const helped = L.slice(-3).filter(a => a.hints === 'pointer' || a.hints === 'shown').length;
    if (helped >= 2) return { id: 'hints', why: `Needed real help on ${helped} of the last ${Math.min(3, n)} questions` };
    const messy = L.slice(-4).filter(a => a.errors.some(e => !isUnderstanding(e)));
    if (messy.length >= 2) return { id: 'slips', why: `Method fine, but ${round(messy.reduce((s, a) => s + a.errors.reduce((x, e) => x + e.lost, 0), 0))} marks lost to slips or write-up in the last ${Math.min(4, n)} questions` };
    const two = L.slice(-2);
    if (two.length === 2 && two[0].date !== two[1].date && two.every(a => alone(a) && pct(a) >= 0.9)) return { id: 'secure', why: 'Last two done alone, on different days, at 90% or more' };
    return { id: 'building', why: `${plural(n, 'question')} marked so far` };
  }
  function topics(data) {
    const by = {};
    for (const a of data.answers) if (a.topic) (by[a.topic] = by[a.topic] || []).push(a);
    return Object.entries(by).map(([topic, list]) => {
      const got = list.reduce((s, a) => s + a.got, 0), max = list.reduce((s, a) => s + a.max, 0);
      return { topic, n: list.length, got: round(got), max: round(max), last: list.reduce((d, a) => (a.date > d ? a.date : d), ''), ...diagnose(list) };
    }).sort((a, b) => VERDICT_ORDER.indexOf(a.id) - VERDICT_ORDER.indexOf(b.id) || b.last.localeCompare(a.last));
  }

  /* ---------- summary ---------- */
  function summary(data, today, window = 30) {
    const since = addDays(today, -window + 1), before = addDays(since, -window);
    const now = data.answers.filter(a => a.date >= since && a.date <= today), prev = data.answers.filter(a => a.date >= before && a.date < since);
    const all = mistakes(data, today), habit = new Set(all.filter(m => m.status === 'recurring').map(m => m.id));
    const sum = (l, f) => round(l.reduce((s, a) => s + f(a), 0));
    const types = Object.fromEntries(Object.keys(TYPES).map(k => [k, { n: 0, lost: 0 }]));
    now.forEach(a => a.errors.forEach(e => { types[e.type].n++; types[e.type].lost = round(types[e.type].lost + e.lost); }));
    const got = sum(now, a => a.got), max = sum(now, a => a.max), pmax = sum(prev, a => a.max);
    return {
      n: now.length, got, max, pct: max ? Math.round(got / max * 100) : null, prevPct: pmax ? Math.round(sum(prev, a => a.got) / pmax * 100) : null,
      alone: now.length ? Math.round(now.filter(alone).length / now.length * 100) : null, types,
      habitLost: sum(now, a => a.errors.filter(e => habit.has(e.m)).reduce((s, e) => s + e.lost, 0)),
      better: [...data.answers].filter(a => a.better).sort(byTime).reverse().slice(0, 8),
      mistakes: all, topics: topics(data),
    };
  }
  /* Everything that has happened to one topic, newest first. */
  function history(data, key) {
    return [
      ...data.topicLog.filter(e => e.k === key).map(e => ({ kind: 'topic', at: e.at, ...e })),
      ...data.answers.filter(a => a.topic === key).map(a => ({ kind: 'answer', at: Math.min(a.at, Date.parse(a.date + 'T23:59:59Z')), a })),
    ].sort((x, y) => y.at - x.at);
  }

  root.Learning = { TYPES, HINTS, SOURCES, VERDICTS, LEARN_OPS, CLEAN_TO_FIX, slug, ensure, recordTopic, applyOp, similar, findMistake, checkAnswer,
    suggestRag, autoNote, mistakes, diagnose, topics, summary, history };
})(typeof window !== 'undefined' ? window : globalThis);
