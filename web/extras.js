/* Practice and Past papers pages. Loaded after app.js and uses its helpers (D, render, persist, toast, ...).
   The question generators, catalogues and daily-list rules live in practice.js, shared with the phone app. */

const PX = { src: 'esat', mod: 'mix', q: null, startedAt: 0, picked: null, recent: [], refTimers: {}, group: 'maths', modal: null };
const PX_ICON = {
  practice: svg('<path d="M4 19V5M4 19h16"/><path d="m7 14 4-4 3 3 5-6"/>'),
  papers: svg('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>'),
};
const pxSec = s => (s >= 60 ? `${Math.floor(s / 60)}:${pad2(s % 60)}` : `${s}s`);

function pxDue() { return dueCount(); }
function pxDaily() { return Practice.daily(D, { today: todayISO(), dueCount: pxDue() }); }
function practiceNav(item) {
  return item('papers', 'Past papers', PX_ICON.papers);
}
function pxTopicState(key) {
  const t = TOPICS.get(key);
  return { rag: ragOf(key), due: !!(t && (topicReview(t) || {}).due) };
}
function pxNewQuestion() {
  const f = Practice.chooseFamily({ mod: PX.mod, state: pxTopicState, recent: PX.recent, seed: Date.now() ^ (Math.random() * 1e9) });
  PX.q = Practice.question(f, (Math.random() * 2 ** 31) | 0);
  PX.recent = [f.id, ...PX.recent].slice(0, 8);
  PX.startedAt = Date.now(); PX.picked = null;
}
function pxRecord(entry) {
  const id = uid();
  D.practice.push({ id, date: todayISO(), at: Date.now(), ...entry });
  markActivity(); persist();
  return id;
}

/* ---------- Today: the phone app's Today and Practice on one page ---------- */
function viewPractice() { return viewHome(); }
function viewHome() {
  if (PX.src === 'review') PX.src = 'esat';
  const dl = pxDaily(), today = todayISO(), due = pxDue();
  const streak = Practice.dailyStreak(D, iso => (iso === today ? due : 0));
  const ws = weekStart(), week = D.log.filter(e => e.date >= ws && e.date <= today).reduce((a, e) => a + (e.minutes || 0), 0);
  const red = [...TOPICS.values()].filter(t => !isHidden(t.unit) && ragOf(t.key) === 'red').length;
  const dateStr = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const timer = D.settings.timer ? studyButton() : autoChip();
  return `
  <header class="page-h"><div><h1>Today</h1><div class="sub">${dateStr}</div></div><div class="grow"></div>
    ${timer}<button class="sm ghost" data-action="px-targets">Daily targets</button></header>
  ${countdowns()}
  <div class="px-tiles"><div><small>Due</small><b>${due}</b></div><div><small>Red</small><b style="${red ? `color:${RAG.red.color}` : ''}">${red}</b></div>
    <div><small>This week</small><b>${fmtMins(week)}</b></div><div><small>Streak</small><b>${streak}</b></div></div>
  <div class="grid px-top">
    <section class="card px-daily">
      <div class="card-h"><h2>Today’s maths</h2><span class="count">${dl.complete ? 'all done' : `${dl.left} left`}</span></div>
      ${dl.items.map(x => `<button class="px-item${x.complete ? ' done' : ''}${PX.src === x.id ? ' on' : ''}" data-action="px-src" data-src="${x.id}">
        <span class="px-ring" style="--p:${Math.min(1, x.done / x.target)};--c:${Practice.SOURCES[x.id].color}"><span>${x.complete ? '✓' : x.left}</span></span>
        <span class="grow"><b>${esc(x.label)}</b><small>${esc(x.sub)}</small></span>
        <span class="mono">${x.done}/${x.target}</span></button>`).join('')}
      <p class="hint" style="margin:10px 0 0">Rating a due topic counts as a review question. 10 is the standard set; a backlog makes it bigger, up to 25.</p>
    </section>
    <section class="card px-play">${pxPlay()}</section>
  </div>
  <div class="grid px-bottom">
    <section class="card" id="px-due">${dueCard()}
      <div class="px-tally"><span>Did a review question without rating a topic?</span>${['right', 'part', 'wrong'].map(r => `<button class="sm r-${r}" data-action="px-tally" data-r="${r}">${{ right: '✓ Right', part: '~ Partly', wrong: '✗ Wrong' }[r]}</button>`).join('')}</div></section>
    <div class="px-side"><section class="card">${pxStatsCard()}</section>
      <section class="card"><div class="card-h"><h2>Recent attempts</h2><span class="count">${D.practice.length}</span></div>${pxRecent()}</section></div>
  </div>`;
}
function pxTabs() {
  return `<div class="seg px-tabs">${['esat', 'bmo', 'madas'].map(s => `<button class="${PX.src === s ? 'on' : ''}" data-action="px-src" data-src="${s}">${Practice.SOURCES[s].label}</button>`).join('')}</div>`;
}
function pxPlay() {
  if (PX.src === 'esat') return pxTabs() + pxEsat();
  if (PX.src === 'review') return pxTabs() + pxReview();
  return pxTabs() + pxRefs(PX.src);
}
function pxEsat() {
  if (!PX.q) pxNewQuestion();
  const q = PX.q, t = TOPICS.get(q.topic), done = PX.picked !== null, right = done && PX.picked === q.ans;
  const secs = done ? PX.secs : Math.round((Date.now() - PX.startedAt) / 1000);
  return `<div class="px-mods">${[['mix', 'Mixed'], ['M1', 'Maths 1'], ['M2', 'Maths 2'], ['PH', 'Physics']].map(([k, l]) => `<button class="sm${PX.mod === k ? ' on' : ''}" data-action="px-mod" data-mod="${k}">${l}</button>`).join('')}
      <span class="grow"></span><span class="hint">weighted to your weak and due ESAT topics</span></div>
    <div class="px-meta"><span class="pill" style="--pc:#ff9f43">${Practice.MODULES[q.mod]}</span><span class="hint">${esc(t ? t.name : q.name)}</span><span class="grow"></span>
      <span class="px-clock${secs > Practice.PACE ? ' over' : ''}" ${done ? '' : 'data-ptimer'}>${pxSec(secs)}</span></div>
    <div class="px-pace"><i ${done ? '' : 'data-ppace'} style="width:${Math.min(100, secs / Practice.PACE * 100)}%"></i></div>
    <div class="px-q">${esc(q.q)}</div>
    <div class="px-opts">${q.opts.map((o, i) => `<button class="px-opt${done ? (i === q.ans ? ' px-ok' : i === PX.picked ? ' px-no' : ' dim') : ''}" data-action="${done ? 'noop' : 'px-answer'}" data-i="${i}"><b>${'ABCDE'[i]}</b><span>${esc(o)}</span></button>`).join('')}</div>
    ${done ? `<div class="px-sol ${right ? 'ok' : 'bad'}"><b>${right ? 'Correct' : PX.picked === -1 ? `Skipped · answer ${'ABCDE'[q.ans]}` : `Not quite · answer ${'ABCDE'[q.ans]}`} · ${pxSec(PX.secs)}${PX.secs <= Practice.PACE ? ', inside ESAT pace' : `, ESAT pace is ${Practice.PACE}s`}</b><p>${esc(q.sol)}</p></div>
      <div class="btnrow"><button class="primary" data-action="px-next">Next question <kbd>Enter</kbd></button>${t ? `<button class="sm ghost" data-action="px-goto" data-topic="${esc(t.key)}">Open topic</button>` : ''}<span class="grow"></span><button class="sm ghost" data-action="px-undo">Undo, I didn’t answer</button></div>`
    : `<div class="btnrow"><span class="hint">Keys 1–5 or A–E to answer</span><span class="grow"></span><button class="sm ghost" data-action="px-answer" data-i="-1">Skip, show answer</button></div>`}`;
}
function pxRefs(src) {
  const x = Practice.currentRef(D, src);
  if (!x) return empty('You’ve worked through the whole list. Impressive.');
  const st = PX.refTimers[x.ref], secs = st ? Math.round((Date.now() - st) / 1000) : 0;
  return `<div class="px-prob">
      <div class="px-pk">${esc(x.paper)}</div>
      <div class="px-pq">Question ${x.q}<small> of ${x.of}</small></div>
      <p class="hint">${esc(x.sub)}. ${esc(x.pace)}</p>
      <div class="btnrow"><button class="primary" data-action="px-ref-open" data-ref="${esc(x.ref)}" data-url="${esc(x.url)}">Open question ${x.q} ↗</button>
        ${st ? `<span class="px-clock" data-ptimer-ref="${esc(x.ref)}">${pxSec(secs)}</span>` : '<span class="hint">opening it starts the timer</span>'}
        <span class="grow"></span><button class="sm ghost" data-action="px-ref-new" data-ref="${esc(x.ref)}">New problem</button></div>
      <div class="px-done"><span class="hint">How did it go?</span>${['right', 'part', 'wrong'].map(r => `<button class="sm r-${r}" data-action="px-ref-done" data-ref="${esc(x.ref)}" data-r="${r}">${Practice.RESULTS[r]}</button>`).join('')}</div>
    </div>
    <p class="hint" style="margin-top:12px">${src === 'bmo' ? 'Real BMO questions, easier ones first. Solved ones never come back; stuck or skipped ones return after 3 weeks.' : 'Real MadAsMaths Special Paper questions: A-level content, much harder than exam questions. Great for the top grades.'}</p>`;
}
function pxReview() {
  const due = dueTopics().slice(0, 8);
  return `<p class="hint" style="margin:12px 0 10px">Do a question on each, then rate it. Each rating counts towards today’s review questions.</p>
    ${due.length ? due.map(({ t, diff }) => `<div class="px-ref">
      <span class="dot" style="background:${RAG[ragOf(t.key)] ? RAG[ragOf(t.key)].color : '#3b4354'}"></span>
      <div class="grow"><b>${esc(t.name)}</b><small>${esc(t.unit.subject.name)} · ${esc(t.unit.name)}${diff < 0 ? ` · ${-diff}d overdue` : ''}</small></div>
      <button class="sm ghost" data-action="open-resources" data-key="${esc(t.key)}">Questions ↗</button>
      ${ragButtons(t)}</div>`).join('') : empty('Nothing due. Rate a few topics or tally questions below.')}
    <div class="px-tally"><span>Did a review question without rating a topic?</span>${['right', 'part', 'wrong'].map(r => `<button class="sm r-${r}" data-action="px-tally" data-r="${r}">${{ right: '✓ Right', part: '~ Partly', wrong: '✗ Wrong' }[r]}</button>`).join('')}</div>`;
}
function pxStatsCard() {
  const st = Practice.stats(D, { days: 30, src: 'esat' });
  const mods = ['M1', 'M2', 'PH'].map(m => ({ m, b: st.by[m] || { n: 0, right: 0, secs: 0, timed: 0 } }));
  const weak = Object.entries(st.topics).filter(([k, t]) => t.n >= 2 && TOPICS.has(k)).map(([k, t]) => ({ t: TOPICS.get(k), n: t.n, r: t.right, p: t.right / t.n }))
    .sort((a, b) => a.p - b.p).slice(0, 5);
  return `<div class="card-h"><h2>ESAT, last 30 days</h2><span class="count">${st.n ? `${Math.round(st.right / st.n * 100)}%` : '–'}</span><span class="hint" style="margin-left:auto">27 questions in 40 min, so ~${Practice.PACE}s each</span></div>
    ${mods.map(({ m, b }) => { const p = b.n ? b.right / b.n : 0, avg = b.timed ? Math.round(b.secs / b.timed) : 0;
      return `<div class="px-stat"><span>${Practice.MODULES[m]}</span><span class="px-bar"><i style="width:${p * 100}%;background:${col(p * 10)}"></i></span>
        <span class="mono">${b.n ? `${b.right}/${b.n}` : '–'}</span><span class="mono ${avg > Practice.PACE ? 'over' : ''}">${avg ? `${avg}s` : ''}</span></div>`; }).join('')}
    ${weak.length ? `<div class="palcap" style="margin-top:12px">Weakest ESAT topics</div>${weak.map(w => `<div class="px-weak"><button class="plain" data-action="px-goto" data-topic="${esc(w.t.key)}">${esc(w.t.name)}</button><span class="mono">${w.r}/${w.n}</span></div>`).join('')}`
      : '<p class="hint" style="margin-top:10px">Answer a few ESAT questions to see which topics need work.</p>'}`;
}
function pxRecent() {
  const list = [...D.practice].sort((a, b) => b.at - a.at).slice(0, 12);
  if (!list.length) return empty('Nothing yet. Start with today’s list.');
  return `<div class="px-recent">${list.map(p => { const s = Practice.SOURCES[p.src] || Practice.SOURCES.other;
    return `<div class="px-row"><span class="pill" style="--pc:${s.color}">${s.label}</span><span class="grow">${esc(p.title)}</span>
      <span class="px-r r-${p.result}">${p.src === 'esat' ? { right: 'Right', wrong: 'Wrong', part: 'Partly', skip: 'Skipped' }[p.result] : Practice.RESULTS[p.result]}</span><span class="mono hint">${p.secs ? pxSec(p.secs) : ''}</span>
      <span class="hint">${p.date === todayISO() ? 'today' : fmtDate(p.date)}</span>
      <button class="icon" data-action="px-del" data-id="${esc(p.id)}" title="Delete">✕</button></div>`; }).join('')}</div>`;
}

/* ---------- Past papers page ---------- */
function pxBest(key) {
  const list = Practice.paperAttempts(D, key);
  return list.length ? Math.max(...list.map(s => s.got / s.max)) : null;
}
function viewPapers() {
  const G = Practice.PAPERS, g = G.find(x => x.id === PX.group) || G[0];
  const keys = g.years.flatMap(y => g.papers.map(p => Practice.paperKey(g.id, y, p.id)));
  const done = keys.filter(k => pxBest(k) !== null), atts = D.scores.filter(s => s.paper && s.paper.startsWith(`${g.id}/`));
  const avg = atts.length ? Math.round(atts.reduce((a, s) => a + s.got / s.max, 0) / atts.length * 100) : null;
  const mins = atts.reduce((a, s) => a + (s.mins || 0), 0);
  return `
  <header class="page-h"><div><h1>Past papers</h1><div class="sub">Full papers under timed conditions. Marks also appear on the Scores page.</div></div></header>
  <div class="px-groups">${G.map(x => { const n = D.scores.filter(s => s.paper && s.paper.startsWith(`${x.id}/`)).length;
    return `<button class="${x.id === g.id ? 'on' : ''}" data-action="px-group" data-group="${x.id}" style="--gc:${x.color}"><i></i>${esc(x.name)}${n ? `<span class="count">${n}</span>` : ''}</button>`; }).join('')}</div>
  <div class="grid px-pp">
    <section class="card"><div class="card-h"><h2>${esc(g.name)}</h2><span class="hint">${esc(g.board)}</span><span class="grow"></span>
      <button class="sm ghost" data-action="open-link" data-url="${esc(g.papers[0].url)}">Get the papers ↗</button></div>
      ${g.note ? `<p class="hint">${esc(g.note)}</p>` : ''}
      <div class="tblwrap"><table class="px-grid"><thead><tr><th></th>${g.papers.map(p => `<th title="${esc(p.name)}">${esc(p.name)}<small>/${p.max}</small></th>`).join('')}</tr></thead><tbody>
      ${g.years.map(y => `<tr><th>${esc(y)}</th>${g.papers.map(p => { const k = Practice.paperKey(g.id, y, p.id), b = pxBest(k), n = Practice.paperAttempts(D, k).length;
        return `<td><button class="px-cell${b !== null ? ' has' : ''}" data-action="px-paper" data-key="${esc(k)}" style="${b !== null ? `--cc:${col(b * 10)}` : ''}" title="${esc(`${g.name} ${y} ${p.name}`)}">${b !== null ? `${Math.round(b * 100)}%${n > 1 ? `<sup>×${n}</sup>` : ''}` : '+'}</button></td>`; }).join('')}</tr>`).join('')}
      </tbody></table></div></section>
    <section class="card"><div class="card-h"><h2>Progress</h2><span class="hint">best mark per paper over time</span></div>
      <div class="px-kpis"><div><b>${done.length}<small>/${keys.length}</small></b><span>papers done</span></div><div><b>${avg !== null ? `${avg}%` : '–'}</b><span>average</span></div><div><b>${mins ? fmtMins(mins) : '–'}</b><span>timed</span></div></div>
      <canvas id="cv-papers" class="chart"></canvas>
      <div class="legend">${g.papers.map((p, i) => `<span><i style="background:${pxShade(g.color, i)}"></i>${esc(p.name)}</span>`).join('')}</div></section>
  </div>
  <section class="card"><div class="card-h"><h2>All attempts</h2><span class="count">${atts.length}</span></div>
    ${atts.length ? `<div class="tblwrap"><table class="tbl"><thead><tr><th>Date</th><th>Paper</th><th class="num">Marks</th><th class="num">%</th><th class="num">Time</th><th></th></tr></thead><tbody>
      ${[...atts].sort((a, b) => (a.date < b.date ? 1 : -1)).map(s => { const pct = Math.round(s.got / s.max * 100), info = Practice.paperInfo(s.paper);
        return `<tr><td>${fmtDate(s.date, { day: 'numeric', month: 'short', year: '2-digit' })}</td><td>${esc(info ? `${info.year} ${info.paper.name}` : s.title)}${s.note ? `<small>${esc(s.note)}</small>` : ''}</td>
        <td class="num">${s.got}/${s.max}</td><td class="num" style="color:${col(pct / 10)}">${pct}%</td><td class="num">${s.mins ? fmtMins(s.mins) : ''}</td>
        <td><button class="icon" data-action="score-menu" data-id="${esc(s.id)}" title="Options">⋯</button></td></tr>`; }).join('')}
    </tbody></table></div>` : empty('No papers logged yet. Click a cell in the grid to log one.')}</section>`;
}
function pxShade(hex, i) { return [hex, '#5ae6c8', '#ffc14d', '#ff7ac6'][i % 4]; }
function drawPractice(v) {
  if (v !== 'papers' || !$('#cv-papers')) return;
  const g = Practice.PAPERS.find(x => x.id === PX.group) || Practice.PAPERS[0];
  Visuals.lineChart($('#cv-papers'), {
    series: g.papers.map((p, i) => ({ color: pxShade(g.color, i),
      points: D.scores.filter(s => s.paper && s.paper.startsWith(`${g.id}/`) && s.paper.endsWith(`/${p.id}`)).map(s => ({ d: s.date, y: Math.round(s.got / s.max * 100) })) })),
    empty: 'Log papers on two different days to see a line.',
  });
}
function pxPaperModal(key) {
  const info = Practice.paperInfo(key); if (!info) return;
  const prev = Practice.paperAttempts(D, key);
  PX.modal = openModal(`<div class="mhead"><h3>${esc(info.title)}</h3><button class="icon" data-m="close">✕</button></div>
    <p class="hint">${esc(info.group.board)}${info.group.note ? ` · ${esc(info.group.note)}` : ''}</p>
    ${prev.length ? `<div class="px-prev">${prev.map(s => `<div><span>${fmtDate(s.date, { day: 'numeric', month: 'short', year: 'numeric' })}</span><b style="color:${col(s.got / s.max * 10)}">${s.got}/${s.max} · ${Math.round(s.got / s.max * 100)}%</b><span class="hint">${s.mins ? fmtMins(s.mins) : ''}</span></div>`).join('')}</div>` : ''}
    <form data-form="px-paper" data-key="${esc(key)}" class="form" autocomplete="off">
      <label>Date<input type="date" name="date" value="${todayISO()}" max="${todayISO()}" required></label>
      <label>Time taken <small>(minutes)</small><input type="number" name="mins" min="1" max="600" placeholder="e.g. 120"></label>
      <label>Marks<input type="number" name="got" min="0" step="0.5" required autofocus></label>
      <label>Out of<input type="number" name="max" min="0.5" step="0.5" value="${info.paper.max}" required></label>
      <label class="wide">Note <small>(optional)</small><input name="note" maxlength="200" placeholder="e.g. ran out of time on Q12"></label>
      <div class="wide right"><button type="button" class="ghost" data-action="open-link" data-url="${esc(info.url)}">${info.url === info.paper.url ? 'Find the paper' : 'Open the paper'} ↗</button><button class="primary" type="submit">${prev.length ? 'Log another attempt' : 'Log paper'}</button></div>
    </form>`);
  const inp = PX.modal.el.querySelector('input[name=got]'); if (inp) inp.focus();
}
function pxTargetsModal() {
  const t = Practice.targets(D);
  PX.modal = openModal(`<div class="mhead"><h3>Daily maths targets</h3><button class="icon" data-m="close">✕</button></div>
    <p class="hint">Set any to 0 to hide it. The review target grows by itself when topics pile up.</p>
    <form data-form="px-targets" class="form" autocomplete="off">
      ${[['review', 'Review questions'], ['esat', 'ESAT questions'], ['bmo', 'BMO problems'], ['madas', 'MadAsMaths problems']].map(([k, l]) => `<label>${l}<input type="number" name="${k}" min="0" max="50" value="${t[k]}" required></label>`).join('')}
      <div class="wide right"><button class="primary" type="submit">Save</button></div></form>`);
}

/* ---------- actions, forms, keys ---------- */
Object.assign(ACTIONS, {
  'px-src'(el) {
    if (el.dataset.src === 'review') { const d = $('#px-due'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    PX.src = el.dataset.src; render();
  },
  'px-mod'(el) { PX.mod = el.dataset.mod; pxNewQuestion(); render(); },
  'px-answer'(el) {
    if (!PX.q || PX.picked !== null) return;
    const i = +el.dataset.i, q = PX.q;
    PX.picked = i; PX.secs = Math.round((Date.now() - PX.startedAt) / 1000);
    PX.lastId = pxRecord({ src: 'esat', ref: `gen:${q.family}`, title: q.name, topic: q.topic, mod: q.mod, family: q.family, secs: PX.secs,
      result: i === -1 ? 'skip' : i === q.ans ? 'right' : 'wrong' });
    if (i !== -1 && TOPICS.has(q.topic)) autoTouch(q.topic, true);
    render();
  },
  'px-next'() { pxNewQuestion(); render(); },
  'px-goto'(el) { goToUnit(TOPICS.get(el.dataset.topic).unit.key, el.dataset.topic); },
  'px-ref-open'(el) {
    if (!PX.refTimers[el.dataset.ref]) PX.refTimers[el.dataset.ref] = Date.now();
    ACTIONS['open-link'](el); render();
  },
  'px-ref-new'(el) {
    const ref = el.dataset.ref, info = Practice.refInfo(ref);
    pxRecord({ src: info.src, ref, title: info.title, result: 'skip' });
    delete PX.refTimers[ref]; render();
  },
  'px-ref-done'(el) {
    const ref = el.dataset.ref, info = Practice.refInfo(ref), st = PX.refTimers[ref], secs = st ? Math.round((Date.now() - st) / 1000) : 0;
    pxRecord({ src: info.src, ref, title: info.title, result: el.dataset.r, ...(secs ? { secs } : {}) });
    /* the time spent counts as study, unless a manual session is already timing it */
    if (secs >= 120 && !D.settings.timer) D.log.push({ id: uid(), date: todayISO(), subject: 'maths', unit: '', kind: 'Questions', auto: true, minutes: Math.round(secs / 60), note: info.title, at: Date.now() });
    delete PX.refTimers[ref];
    persist(); render(); toast(`${info.title}: ${Practice.RESULTS[el.dataset.r].toLowerCase()}${secs >= 120 ? `, ${fmtMins(Math.round(secs / 60))} logged` : ''}`);
  },
  'px-undo'() {
    const i = D.practice.findIndex(p => p.id === PX.lastId);
    if (i >= 0) D.practice.splice(i, 1);
    PX.picked = null; PX.startedAt = Date.now() - (PX.secs || 0) * 1000; persist(); render(); toast('Taken back');
  },
  'px-tally'(el) { pxRecord({ src: 'review', ref: 'tally', title: 'Review question', result: el.dataset.r }); render(); },
  'px-del'(el) {
    const i = D.practice.findIndex(p => p.id === el.dataset.id); if (i < 0) return;
    const [gone] = D.practice.splice(i, 1);
    persist(); render();
    toast('Attempt deleted', { label: 'Undo', fn: () => { D.practice.push(gone); persist(); render(); } });
  },
  'px-group'(el) { PX.group = el.dataset.group; render(); },
  'px-paper'(el) { pxPaperModal(el.dataset.key); },
  'px-targets'() { pxTargetsModal(); },
});
Object.assign(FORMS, {
  'px-paper'(f) {
    const fd = Object.fromEntries(new FormData(f)), info = Practice.paperInfo(f.dataset.key);
    const got = +fd.got, max = +fd.max, mins = Math.round(+fd.mins);
    if (!(max > 0) || !(got >= 0) || got > max) return toast('Marks must be between 0 and the total');
    const s = { id: uid(), date: fd.date || todayISO(), subject: info.group.subject, unit: '', title: info.title, kind: 'Past paper', got, max, paper: f.dataset.key, at: Date.now() };
    if (mins > 0) s.mins = mins;
    if ((fd.note || '').trim()) s.note = fd.note.trim();
    D.scores.push(s); markActivity(s.date);
    if (PX.modal) PX.modal.close();
    persist(); render(); toast(`Logged ${Math.round(got / max * 100)}%`);
  },
  'px-targets'(f) {
    const fd = Object.fromEntries(new FormData(f)), t = {};
    for (const k of Object.keys(Practice.DEFAULT_TARGETS)) t[k] = Math.max(0, Math.min(50, Math.round(+fd[k] || 0)));
    D.settings.daily = t;
    if (PX.modal) PX.modal.close();
    persist(); render(); toast('Targets saved');
  },
});
document.addEventListener('keydown', e => {
  if (!D || !['today', 'practice'].includes(D.settings.view) || PX.src !== 'esat' || MODALS.length || e.ctrlKey || e.metaKey || e.altKey) return;
  const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  const k = e.key.toLowerCase(), idx = '12345'.indexOf(k) >= 0 ? '12345'.indexOf(k) : 'abcde'.indexOf(k);
  if (PX.picked === null && idx >= 0 && k.length === 1) { e.preventDefault(); ACTIONS['px-answer']({ dataset: { i: idx } }); }
  else if (PX.picked !== null && (k === 'enter' || k === 'n')) { e.preventDefault(); ACTIONS['px-next'](); }
});
/* live clocks on the practice page, without re-rendering */
setInterval(() => {
  if (!D || !['today', 'practice'].includes(D.settings.view)) return;
  const el = document.querySelector('[data-ptimer]');
  if (el && PX.q && PX.picked === null) {
    const s = Math.round((Date.now() - PX.startedAt) / 1000);
    el.textContent = pxSec(s); el.classList.toggle('over', s > Practice.PACE);
    const bar = document.querySelector('[data-ppace]'); if (bar) bar.style.width = `${Math.min(100, s / Practice.PACE * 100)}%`;
  }
  document.querySelectorAll('[data-ptimer-ref]').forEach(x => { const st = PX.refTimers[x.dataset.ptimerRef]; if (st) x.textContent = pxSec(Math.round((Date.now() - st) / 1000)); });
}, 1000);
