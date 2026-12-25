/* Mistakes page and topic history. Loaded after app.js and uses its helpers.
   All the rules live in learning.js, shared with the phone app and the connector. */
const MX = { subject: '', limit: 15, seen: false };
const MX_ICON = svg('<path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.4v.1"/>');

const mxTag = t => `<span class="pill" style="--pc:${Learning.TYPES[t].color}" title="${esc(Learning.TYPES[t].hint)}">${Learning.TYPES[t].label}</span>`;
const mxDay = iso => (iso === todayISO() ? 'today' : fmtDate(iso));
function mxCount() { return Learning.mistakes(D, todayISO()).filter(m => m.status === 'recurring').length; }
function mistakesNav(item) { return item('mistakes', 'Mistakes', MX_ICON, D.answers.length ? mxCount() : 0); }
function mxData() {
  if (!MX.subject) return D;
  return { ...D, answers: D.answers.filter(a => a.topic && TOPICS.has(a.topic) && TOPICS.get(a.topic).unit.subject.id === MX.subject) };
}
function viewMistakes() {
  const today = todayISO();
  if (!D.answers.length) {
    return `<header class="page-h"><div><h1>Mistakes</h1><div class="sub">What keeps going wrong, and why</div></div></header>
      <section class="card">${empty('Nothing here yet. When your work is marked through the connector, each answer is saved here with what went wrong and why. A mistake counts as recurring once it shows up in two different questions, on different days or in different topics.')}</section>`;
  }
  const s = Learning.summary(mxData(), today), by = st => s.mistakes.filter(m => m.status === st);
  const rec = by('recurring'), once = by('once'), fixed = by('fixed'), retired = by('retired');
  const weak = s.topics.filter(t => TOPICS.has(t.topic) && !['secure', 'building'].includes(t.id));
  const types = Object.entries(s.types).filter(([, t]) => t.n).sort((a, b) => b[1].lost - a[1].lost || b[1].n - a[1].n);
  const top = Math.max(1, ...types.map(([, t]) => t.lost));
  const list = [...mxData().answers].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
  const arrow = s.pct !== null && s.prevPct !== null && s.pct !== s.prevPct ? `<small style="color:${s.pct > s.prevPct ? '#3ddc84' : '#ff5c7a'}">${s.pct > s.prevPct ? '▲' : '▼'} from ${s.prevPct}%</small>` : '';
  return `
  <header class="page-h"><div><h1>Mistakes</h1><div class="sub">What keeps going wrong, and why. Last 30 days: ${plural(s.n, 'question')} marked</div></div><div class="grow"></div>
    <div class="seg"><button class="${MX.subject ? '' : 'on'}" data-action="mx-subject" data-id="">All</button>${Object.values(SUBJ).map(x => `<button class="${MX.subject === x.id ? 'on' : ''}" data-action="mx-subject" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div></header>
  <div class="px-tiles mx-tiles"><div><span class="mx-k">Marks</span><b>${s.pct === null ? '–' : `${s.pct}%`}</b> ${arrow}</div>
    <div><span class="mx-k">Lost to repeat mistakes</span><b style="${s.habitLost ? `color:${RAG.red.color}` : ''}">${s.habitLost}</b> <small>of ${Math.round((s.max - s.got) * 10) / 10} lost</small></div>
    <div><span class="mx-k">Done with no hints</span><b>${s.alone === null ? '–' : `${s.alone}%`}</b></div><div><span class="mx-k">Fixed</span><b>${fixed.length}</b></div></div>
  <div class="grid mx-top">
    <section class="card"><div class="card-h"><h2>Recurring mistakes</h2><span class="count">${rec.length}</span></div>
      <p class="hint">Three clean chances in a row, over at least two days, and it counts as fixed.</p>
      ${rec.length ? rec.map(mxCard).join('') : empty('None right now.')}
      ${once.length || fixed.length || retired.length ? `<button class="link" data-action="mx-seen">${MX.seen ? 'Hide' : 'Show'} ${[once.length ? `${once.length} seen once` : '', fixed.length ? `${fixed.length} fixed` : '', retired.length ? `${retired.length} retired` : ''].filter(Boolean).join(', ')}</button>` : ''}
      ${MX.seen ? [...once, ...fixed, ...retired].map(mxCard).join('') : ''}</section>
    <div class="px-side">
      <section class="card"><div class="card-h"><h2>Understanding</h2><span class="count">${weak.length}</span></div>
        ${weak.length ? weak.slice(0, 12).map(t => { const v = Learning.VERDICTS[t.id], o = TOPICS.get(t.topic);
          return `<button class="mx-topic" data-action="mx-history" data-topic="${esc(t.topic)}"><span class="pill" style="--pc:${v.color}">${v.label}</span><span class="grow"><b>${esc(o.name)}</b><small>${esc(t.why)}</small></span><span class="mono">${t.got}/${t.max}</span></button>`; }).join('') : empty('No gaps showing.')}</section>
      <section class="card"><div class="card-h"><h2>Why marks go</h2><span class="hint" style="margin-left:auto">last 30 days</span></div>
        ${types.length ? types.map(([k, t]) => `<div class="mx-why" title="${esc(Learning.TYPES[k].hint)}"><span>${Learning.TYPES[k].label}</span><span class="px-bar"><i style="width:${t.lost / top * 100}%;background:${Learning.TYPES[k].color}"></i></span><span class="mono">−${t.lost}</span><span class="hint">${t.n}×</span></div>`).join('') : empty('No marks lost.')}</section>
      ${s.better.length ? `<section class="card"><div class="card-h"><h2>Quicker methods</h2></div>${s.better.slice(0, 6).map(a => `<div class="mx-better"><b>${esc(a.better)}</b><small>${esc(a.title)}${a.method ? ` · you used: ${esc(a.method)}` : ''}</small></div>`).join('')}</section>` : ''}
    </div>
  </div>
  <section class="card"><div class="card-h"><h2>Marked answers</h2><span class="count">${list.length}</span></div>
    ${list.slice(0, MX.limit).map(a => mxAnswer(a, true)).join('')}
    ${list.length > MX.limit ? '<button class="link" data-action="mx-more">Show more</button>' : ''}</section>`;
}
function mxCard(m) {
  const dots = m.status === 'recurring' ? `<span class="mx-dots" title="${m.clean} of ${Learning.CLEAN_TO_FIX} clean chances">${Array.from({ length: Learning.CLEAN_TO_FIX }, (_, i) => `<i class="${i < m.clean ? 'on' : ''}"></i>`).join('')}</span>` : `<span class="hint">${{ once: 'seen once', fixed: 'fixed', retired: 'retired', faded: 'faded' }[m.status] || ''}</span>`;
  return `<details class="mx-card ${m.status}"><summary>${mxTag(m.type)}<span class="grow"><b>${esc(m.name)}</b><small>${m.count}×${m.lost ? ` · ${m.lost} ${m.lost === 1 ? 'mark' : 'marks'}` : ''}${m.last ? ` · last ${mxDay(m.last)}` : ''}${m.relapses ? ' · <span class="due">came back</span>' : ''}</small></span>${dots}
      <button class="icon" data-action="mx-menu" data-id="${esc(m.id)}" title="Options">⋯</button></summary>
    ${m.fix ? `<p class="mx-fix">${esc(m.fix)}</p>` : ''}
    ${[...m.hits].reverse().slice(0, 6).map(h => `<div class="mx-hit"><span class="hint">${mxDay(h.date)}</span><span class="grow"><b>${esc(h.title)}</b>${h.what ? ` ${esc(h.what)}` : ''}</span>${h.lost ? `<span class="mono">−${h.lost}</span>` : ''}</div>`).join('')}</details>`;
}
function mxAnswer(a, context) {
  const t = TOPICS.get(a.topic), name = m => (D.mistakes[m] || { name: m }).name;
  return `<details class="mx-ans"><summary><span class="hint mx-date">${mxDay(a.date)}</span><span class="grow"><b>${esc(a.title)}</b>${context && t ? `<small>${esc(t.unit.subject.name)} · ${esc(t.name)}</small>` : ''}</span>
      <span class="hint">${a.hints === 'none' ? '' : Learning.HINTS[a.hints].toLowerCase()}</span><span class="mono" style="color:${col(a.got / a.max * 10)}">${a.got}/${a.max}</span>
      <button class="icon" data-action="mx-del" data-id="${esc(a.id)}" title="Delete">✕</button></summary>
    ${a.question ? `<p class="mx-q">${esc(a.question)}</p>` : ''}
    ${a.errors.map(e => `<div class="mx-hit">${mxTag(e.type)}<span class="grow"><b>${esc(name(e.m))}</b> ${esc(e.what)}</span>${e.lost ? `<span class="mono">−${e.lost}</span>` : ''}</div>`).join('')}
    ${a.avoided && a.avoided.length ? `<p class="hint">Avoided: ${a.avoided.map(m => esc(name(m))).join(', ')}</p>` : ''}
    ${a.better ? `<p class="mx-fix">Quicker: ${esc(a.better)}</p>` : ''}
    ${a.feedback ? `<p class="mx-fb">${esc(a.feedback)}</p>` : ''}</details>`;
}
/* Everything that has happened to a topic: ratings, notes that were later replaced, and marked answers. */
function mxHistoryCount(key) { return D.topicLog.filter(e => e.k === key).length + D.answers.filter(a => a.topic === key).length; }
function mxHistory(key) {
  const t = TOPICS.get(key); if (!t) return;
  const ans = D.answers.filter(a => a.topic === key), v = ans.length ? Learning.diagnose(ans) : null, h = Learning.history(D, key);
  openModal(`<div class="mhead"><h3>${esc(t.name)}</h3><button class="icon" data-m="close">✕</button></div>
    <p class="hint">${esc(t.unit.subject.name)} · ${esc(t.unit.name)}</p>
    ${v ? `<div class="mx-verdict" style="--pc:${Learning.VERDICTS[v.id].color}"><b>${Learning.VERDICTS[v.id].label}</b> ${esc(v.why)}.<small>Next: ${esc(Learning.VERDICTS[v.id].next)}</small></div>` : ''}
    <div class="mx-hist">${h.length ? h.slice(0, 80).map(x => (x.kind === 'answer' ? mxAnswer(x.a) : `<div class="mx-log"><span class="hint mx-date">${x.at ? mxDay(isoDate(x.at)) : ''}</span>
      ${x.rag ? `<i class="dot" style="background:${RAG[x.rag] ? RAG[x.rag].color : '#3b4354'}"></i>` : ''}<span class="grow">${[x.rag ? (RAG[x.rag] ? `Rated ${RAG[x.rag].label.toLowerCase()}` : 'Rating cleared') : '', x.stage !== undefined ? STAGES[x.stage].label : ''].filter(Boolean).join(' · ')}${x.note !== undefined ? `<small>${esc(x.note) || 'Note cleared'}</small>` : ''}</span></div>`)).join('') : empty('No history yet.')}</div>`, { wide: true });
}
Object.assign(ACTIONS, {
  'mx-subject'(el) { MX.subject = el.dataset.id; MX.limit = 15; render(); },
  'mx-seen'() { MX.seen = !MX.seen; render(); },
  'mx-more'() { MX.limit += 30; render(); },
  'mx-history'(el) { mxHistory(el.dataset.topic); },
  'mx-menu'(el) {
    const id = el.dataset.id, m = D.mistakes[id]; if (!m) return;
    const set = change => { Learning.applyOp(D, { type: 'mistake', id, set: change, at: Date.now() }); persist(); render(); };
    openMenu(el, [
      { label: 'Rename…', fn: async () => { const v = await askText({ title: 'Rename this mistake', value: m.name }); if (v && v.trim()) set({ name: v.trim().slice(0, 90) }); } },
      { label: 'Change the fix…', fn: async () => { const v = await askText({ title: 'How do you stop it?', value: m.fix || '' }); if (v !== null && v !== undefined) set({ fix: v.trim().slice(0, 200) }); } },
      { label: m.off ? 'Bring back' : 'Retire', fn: () => set({ off: !m.off }) },
    ]);
  },
  'mx-del'(el) {
    const i = D.answers.findIndex(a => a.id === el.dataset.id); if (i < 0) return;
    const [gone] = D.answers.splice(i, 1);
    const row = el.closest('.modal .mx-ans'); if (row) row.remove();
    persist(); render();
    toast('Answer deleted', { label: 'Undo', fn: () => { D.answers.push(gone); persist(); render(); } });
  },
});
/* buttons inside a <summary> shouldn't also open it */
document.addEventListener('click', e => { if (e.target.closest('summary button')) e.preventDefault(); });
