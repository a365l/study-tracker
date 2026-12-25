/* Runs the connector against an in-memory store with the real curriculum and demo data.
   node test/test.mjs */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { route } from '../src/routes.js';

const root = new URL('../../', import.meta.url);
const read = p => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const curriculum = read('curriculum/manifest.json').files.map(f => read(`curriculum/${f}`));
const demo = read('demo/data.json');

const store = new Map();
const storage = {
  async get(k) { return store.has(k) ? structuredClone(store.get(k)) : undefined; },
  async put(k, v) { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) store.set(a, structuredClone(b)); else store.set(k, structuredClone(v)); },
};
const env = { MCP_KEY: 'mcp-secret', PC_TOKEN: 'pc-secret', APP_KEY: 'app-secret', TIMEZONE: 'Europe/London' };
const durable = { fetch: req => route(req, storage, env) };
const send = (path, init = {}) => route(new Request(`https://x.workers.dev${path}`, init), null, env, () => durable);
const sync = (path, body) => send(path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer pc-secret' }, body: body && JSON.stringify(body) });
let rpcId = 0;
async function rpc(method, params) {
  const r = await send('/mcp/mcp-secret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) });
  return r.json();
}
const tool = async (name, args = {}) => (await rpc('tools/call', { name, arguments: args })).result;
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };

// auth: wrong key, no token and unknown paths all look the same
for (const r of [await send('/mcp/wrong', { method: 'POST' }), await send('/sync/ops'), await sync('/nope'), await send('/')]) ok(r.status === 404, 'should 404');
ok((await send('/sync/ops', { headers: { Authorization: 'Bearer wrong' } })).status === 404, 'bad token 404');

// before the PC has pushed anything
ok((await tool('get_overview')).isError, 'overview before push is an error');

// protocol
const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
ok(init.result.protocolVersion === '2025-06-18' && init.result.capabilities.tools, 'initialize');
ok((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion === '2025-06-18', 'falls back to a known version');
ok((await rpc('tools/list')).result.tools.length === 9, 'nine tools');
ok((await rpc('nope')).error.code === -32601, 'unknown method');
ok((await send('/mcp/mcp-secret', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).status === 202, 'notification 202');
ok((await send('/mcp/mcp-secret')).status === 405, 'GET 405');
const batch = await (await send('/mcp/mcp-secret', { method: 'POST', body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/x' }]) })).json();
ok(Array.isArray(batch) && batch.length === 1, 'batch');

// PC pushes its data
const pushed = await (await sync('/sync/push', { data: demo, curriculum })).json();
ok(pushed.ok && pushed.pending === 0, 'push');

const ov = (await tool('get_overview')).content[0].text;
ok(ov.includes('DUE FOR REVIEW') && ov.includes('CHAPTERS IN PROGRESS') && ov.includes('chapter key: maths/pure/'), 'overview sections');

const found = (await tool('find_topics', { query: 'quadratics square' })).content[0].text;
ok(found.includes('key: maths/pure/y1-quadratics/completing-the-square'), 'find_topics');
ok((await tool('find_topics', { query: 'x', subject: 'chemistry' })).isError, 'unknown subject');

// edits: all-or-nothing validation
const bad = await tool('update_topics', { updates: [{ topic: 'maths/pure/y1-quadratics/completing-the-square', rag: 'green' }, { topic: 'no such topic', rag: 'red' }] });
ok(bad.isError && bad.content[0].text.startsWith('Nothing saved'), 'invalid batch rejected');
ok(((await (await sync('/sync/ops?after=0')).json()).ops.length === 0), 'nothing queued');

const ambiguous = await tool('update_topics', { updates: [{ topic: 'Partial fractions', stage: 2 }] });
ok(ambiguous.isError && ambiguous.content[0].text.includes('matches 2 topics'), 'name used in two chapters needs a key');
const byName = await tool('update_topics', { updates: [{ topic: 'bubble sort', stage: 2 }] });
ok(!byName.isError && byName.content[0].text.includes('key: further/d1/algorithms/bubble-sort'), 'unique name resolves');
const upd2 = await tool('update_topics', { updates: [{ topic: 'maths/pure/y1-quadratics/completing-the-square', rag: 'red', stage: 3, note: 'sign errors' }] });
ok(!upd2.isError && upd2.content[0].text.includes('RED rated 0d ago') && upd2.content[0].text.includes('review in 2d'), 'update applied');

const logged = await tool('log_session', { subject: 'Maths', minutes: 45, kind: 'Questions', chapter: 'Quadratics', note: 'Ex 2C' });
ok(!logged.isError && logged.content[0].text.includes('45m of Maths'), 'log_session');
ok((await tool('log_session', { subject: 'maths', minutes: 30, date: '2999-01-01' })).isError, 'future date rejected');
const scored = await tool('add_score', { subject: 'physics', title: 'Motion test', got: 31, max: 40 });
ok(!scored.isError && scored.content[0].text.includes('78%'), 'add_score');
ok((await tool('add_score', { subject: 'physics', title: 't', got: 5, max: 4 })).isError, 'got > max rejected');

// the view includes queued edits before the PC has applied them
const ov2 = (await tool('get_overview')).content[0].text;
ok(/edits? made here are waiting/.test(ov2) && ov2.includes('Ex 2C') && ov2.includes('Motion test'), 'overview shows pending edits');

// PC pulls, applies, pushes back with appliedSeq
const { ops } = await (await sync('/sync/ops?after=0')).json();
ok(ops.length >= 3 && ops.every((o, i) => i === 0 || o.seq > ops[i - 1].seq), 'ops in order');
ok((await (await sync(`/sync/ops?after=${ops[0].seq}`)).json()).ops.length === ops.length - 1, 'after filter');
const last = ops[ops.length - 1].seq;
const after = await (await sync('/sync/push', { data: { ...demo, sync: { appliedSeq: last } }, curriculum })).json();
ok(after.pending === 0, 'acked ops pruned');

// a stale push (older appliedSeq) keeps unacked ops, and seq keeps counting up
await tool('update_topics', { updates: [{ topic: 'maths/pure/y1-quadratics/completing-the-square', rag: 'green' }] });
const stale = await (await sync('/sync/push', { data: { ...demo, sync: { appliedSeq: last } }, curriculum })).json();
ok(stale.pending === 1, 'unacked op survives a push');
ok((await (await sync(`/sync/ops?after=${last}`)).json()).ops[0].seq === last + 1, 'seq continues');

// phone app: same view and same queue, separate key, CORS
const app = (path, body) => send(`/app/app-secret/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
ok((await send('/app/wrong/state')).status === 404, 'app wrong key 404');
ok((await send('/app/app-secret/state', { method: 'OPTIONS' })).status === 204, 'preflight');
const st = await app('state');
ok(st.headers.get('Access-Control-Allow-Origin') === '*', 'cors header');
const stj = await st.json();
ok(stj.ok && stj.curriculum.length === curriculum.length && stj.data.topics && stj.pending === 1, 'app state includes pending edit');
const before = (await (await sync(`/sync/ops?after=0`)).json()).ops.length;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const sent = await (await app('ops', { ops: [
  { type: 'topic', key: 'maths/pure/y1-quadratics/completing-the-square', rag: 'amber', stage: 4, at: Date.now(), cid: 'c1' },
  { type: 'log', entry: { id: 'l1', subject: 'maths', minutes: 20, kind: 'Review', date: today }, cid: 'c2' },
] })).json();
ok(sent.ok && sent.saved === 2 && sent.data.topics['maths/pure/y1-quadratics/completing-the-square'].rag === 'amber', 'app ops applied to view');
const retry = await (await app('ops', { ops: [{ type: 'topic', key: 'maths/pure/y1-quadratics/completing-the-square', rag: 'amber', cid: 'c1' }] })).json();
ok(retry.ok && retry.saved === 0, 'retried op not queued twice');
ok((await (await sync(`/sync/ops?after=0`)).json()).ops.length === before + 2, 'app ops reach the PC queue');
const badApp = await (await app('ops', { ops: [{ type: 'topic', key: 'nope', rag: 'red' }] })).json();
ok(!badApp.ok && badApp.error.startsWith('Nothing saved'), 'bad app op rejected');
ok(!(await (await app('ops', { ops: [{ type: 'log', entry: { subject: 'maths', minutes: 5, kind: 'Review', date: '2999-01-01' } }] })).json()).ok, 'future log rejected');

// practice: daily list, ESAT attempts, BMO refs, daily targets, past paper scores
const ov1 = (await tool('get_overview')).content[0].text;
ok(/TODAY'S MATHS LIST/.test(ov1) && /BMO problems: 0\/2/.test(ov1), 'overview has the daily maths list');
const esatKey = 'esat/m2/algebra-functions/discriminant';
const lp = await tool('log_practice', { attempts: [
  { source: 'esat', title: 'Discriminant k range', result: 'right', topic: esatKey, module: 'M2', seconds: 75 },
  { source: 'bmo', title: 'BMO1 2025 Q1', result: 'part', ref: 'bmo1/2025/1' },
  { source: 'review', title: 'Quadratics', result: 'wrong' },
] });
ok(!lp.isError && /Logged 3 attempts \(1 right\)/.test(lp.content[0].text) && /ESAT questions: 1\/2/.test(lp.content[0].text), 'log_practice saves and reports the list');
ok((await tool('log_practice', { attempts: [{ source: 'esat', title: 'x', result: 'maybe' }] })).isError, 'bad result rejected');
ok((await tool('log_practice', { attempts: [{ source: 'esat', title: 'x', result: 'right', topic: 'no such topic zz' }] })).isError, 'bad topic rejected');
ok(/ESAT PRACTICE, LAST 30 DAYS: 1\/1/.test((await tool('get_overview')).content[0].text), 'overview shows ESAT accuracy');
const sc = await tool('add_score', { subject: 'other', title: 'BMO1 2023', got: 21, max: 60, paper: 'bmo/2023/R1', minutes: 210 });
ok(!sc.isError, 'olympiad score with paper key');
ok((await tool('add_score', { subject: 'maths', title: 'x', got: 1, max: 2, paper: 'maths/1999/P9' })).isError, 'unknown paper rejected');
const opsNow = (await (await sync('/sync/ops?after=0')).json()).ops;
const scoreOp = opsNow.find(o => o.type === 'score' && o.entry.paper === 'bmo/2023/R1');
ok(scoreOp && scoreOp.entry.subject === 'other' && scoreOp.entry.kind === 'Past paper' && scoreOp.entry.mins === 210, 'paper score queued for the PC');
ok(opsNow.filter(o => o.type === 'practice').length === 3, 'practice ops queued for the PC');
const appP = await (await app('ops', { ops: [
  { type: 'practice', entry: { id: 'p1', src: 'madas', ref: 'madas/sp-a', title: 'MadAsMaths Special Paper A', result: 'right', date: today }, cid: 'c9' },
  { type: 'daily', targets: { review: 12, esat: 3, bmo: 1, madas: 0 }, cid: 'c10' },
  { type: 'score', entry: { id: 's9', subject: 'esat', title: 'ENGAA 2019', kind: 'Past paper', got: 25, max: 40, date: today, paper: 'engaa/2019/S1', mins: 80 }, cid: 'c11' },
] })).json();
ok(appP.ok && appP.saved === 3 && appP.data.settings.daily.esat === 3 && appP.data.practice.some(p => p.id === 'p1') && appP.data.scores.some(s => s.paper === 'engaa/2019/S1' && s.mins === 80), 'phone practice, targets and paper scores');
ok(!(await (await app('ops', { ops: [{ type: 'daily', targets: { review: -1 } }] })).json()).ok, 'bad targets rejected');
const ov3 = (await tool('get_overview')).content[0].text;
ok(/ESAT questions: 1\/3/.test(ov3) && !/MadAsMaths: /.test(ov3), 'phone targets apply, zero target hides the item');

const del = await (await app('ops', { ops: [{ type: 'practice-del', id: 'p1', cid: 'c12' }] })).json();
ok(del.ok && !del.data.practice.some(p => p.id === 'p1'), 'phone can delete an attempt');
ok((await (await sync('/sync/ops?after=0')).json()).ops.some(o => o.type === 'practice-del' && o.id === 'p1'), 'delete reaches the PC queue');

/* ---------- marked answers, recurring mistakes, topic history ---------- */
const L = globalThis.Learning, tx = r => r.content[0].text, addD = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const cts = 'maths/pure/y1-quadratics/completing-the-square', disc = 'maths/pure/y1-quadratics/the-discriminant', bub = 'further/d1/algorithms/bubble-sort';
// start clean: no demo answers
const base = { ...demo, answers: [], mistakes: {}, topics: { ...demo.topics, [cts]: { stage: 3, rag: 'amber', reviewedAt: Date.parse(addD(today, -9)), at: Date.parse(addD(today, -9)), note: 'the old note' } }, sync: { appliedSeq: 1e6 } };
delete base.topicLog;
await sync('/sync/push', { data: base, curriculum });
store.set('seq', 1e6);
ok(/No marked answers saved yet/.test(tx(await tool('get_insights'))), 'insights when empty');
const ans = (o = {}) => ({ topic: cts, title: 'Q', got: 3, max: 4, hints: 'none', errors: [], ...o });
const stop = { mistake: 'Stops before the final answer', type: 'reading', what: 'gave x, not the area', fix: 'Reread the question', lost: 1 };
for (const [bad, why] of [[ans({ got: 5 }), 'got > max'], [ans({ hints: 'lots' }), 'hints'], [ans({ errors: [{ ...stop, type: 'silly' }] }), 'type'], [ans({ errors: [{ ...stop, lost: 3 }] }), 'lost too many'],
  [ans({ avoided: ['never-heard-of-it'] }), 'avoided unknown'], [ans({ topic: 'zzz' }), 'topic'], [ans({ date: '2999-01-01' }), 'future'], [ans({ title: '' }), 'title']]) {
  const r = await tool('mark_answers', { answers: [ans(), bad] });
  ok(r.isError && tx(r).startsWith('Nothing saved'), `mark_answers rejects ${why}`);
}
ok((await (await sync('/sync/ops?after=0&learn=0')).json()).ops.length === 0, 'rejected answers queue nothing');

// one mistake, once, today: rates the topic, writes a note, keeps the old one in the history
let r = await tool('mark_answers', { answers: [ans({ title: 'Box', errors: [stop], question: 'Open box, V = 500' })] });
ok(!r.isError && /AMBER/.test(tx(r)) && /seen once/.test(tx(r)), 'first time is seen once');
r = tx(await tool('get_insights', { topic: cts }));
ok(/the old note/.test(r) && /Box/.test(r) && /note: \d+ \w+: Box 3\/4/.test(r), 'topic history keeps the replaced note');
// the same habit in another topic, by name: recurring
r = await tool('mark_answers', { answers: [ans({ topic: disc, title: 'Range of k', errors: [{ ...stop, mistake: 'stops before the FINAL answer' }] })] });
ok(/RECURRING, 2x, 2 marks lost/.test(tx(r)), 'second topic makes it recurring, name matched');
r = await tool('mark_answers', { answers: [ans({ topic: bub, title: 'Sort', got: 1, errors: [{ mistake: 'Stopping before final answer', type: 'reading', what: 'x', lost: 1 }] })] });
ok(/POSSIBLE DUPLICATES/.test(tx(r)) && /"stops-before-the-final-answer"/.test(tx(r)), 'warns about a likely duplicate');
ok(/RED/.test(tx(r)), 'under 40% is red');
ok(/Merged/.test(tx(await tool('edit_mistakes', { action: 'merge', id: 'stopping-before-final-answer', into: 'stops-before-the-final-answer' }))), 'merge');
ok(/RECURRING, 3x/.test(tx(await tool('get_insights'))) && !/stopping-before-final/.test(tx(await tool('get_insights'))), 'merged into one');
ok(/RECURRING MISTAKES \(1\)/.test(tx(await tool('get_overview'))), 'overview lists it');
ok((await tool('edit_mistakes', { action: 'merge', id: 'stops-before-the-final-answer', into: 'nope' })).isError, 'bad merge');
// green needs unseen, alone, full marks; a past date never changes the rating
r = await tool('mark_answers', { answers: [ans({ got: 4, hints: 'nudge' })] }); ok(/AMBER/.test(tx(r)), 'full marks with a nudge is amber');
r = await tool('mark_answers', { answers: [ans({ got: 4 })] }); ok(/GREEN/.test(tx(r)), 'green');
r = await tool('mark_answers', { answers: [ans({ got: 0, date: addD(today, -5) })] }); ok(!/RED|AMBER|GREEN/.test(tx(r)), 'backfill leaves the rating');
r = await tool('mark_answers', { answers: [ans({ got: 4 }), ans({ got: 1 })] }); ok(/: RED/.test(tx(r)) && !/: GREEN/.test(tx(r)), 'worst answer decides');

// an old PC app: no "learn" parameter, knows nothing about answers, applies the rest. Nothing may be lost.
const oldPull = (await (await sync('/sync/ops?after=1000000')).json()).ops;
ok(oldPull.length && oldPull.every(o => o.type === 'topic'), 'old app is only sent what it understands');
const lastOld = oldPull[oldPull.length - 1].seq, nAns = (await (await app('state')).json()).data.answers.length;
await sync('/sync/push', { data: { ...base, sync: { appliedSeq: lastOld } }, curriculum });
ok((await (await app('state')).json()).data.answers.length === nAns && /RECURRING, 3x/.test(tx(await tool('get_insights'))), 'answers survive a push from an old app');
const learnOps = (await (await sync(`/sync/ops?after=${lastOld}&learn=0`)).json()).ops;
ok(learnOps.filter(o => o.type === 'answer').length === nAns && learnOps.every(o => L.LEARN_OPS.includes(o.type)), 'the updated app then gets all of them');
const pcData = L.ensure(structuredClone(base)); learnOps.forEach(o => L.applyOp(pcData, o));
const acked = await (await sync('/sync/push', { data: { ...pcData, sync: { appliedSeq: lastOld, learnSeq: learnOps[learnOps.length - 1].seq } }, curriculum })).json();
ok(acked.pending === 0 && /RECURRING, 3x/.test(tx(await tool('get_insights'))), 'acknowledged and still there');

// snapshots bigger than the storage limit are split and come back whole
const bigText = 'π≤√'.repeat(200), big = { ...pcData, topicLog: Array.from({ length: 2500 }, (_, i) => ({ k: cts, at: i, note: bigText, src: 'x' })) };
await sync('/sync/push', { data: { ...big, sync: { appliedSeq: 2e6, learnSeq: 2e6 } }, curriculum });
ok([...store.entries()].filter(([k]) => k.startsWith('snap:')).length > 3 && [...store.values()].every(v => JSON.stringify(v ?? null).length * 2 < 2e6), 'every stored piece is under 2 MB');
ok((tx(await tool('get_insights', { topic: cts })).match(/π≤√/g) || []).length > 1000 && (await (await app('state')).json()).data.topicLog.length === 1000, 'reads back whole, phone copy trimmed');
store.set('snapshot', { data: demo, curriculum, pushedAt: 1 }); store.delete('snap');
ok(/DUE FOR REVIEW/.test(tx(await tool('get_overview'))), 'still reads a snapshot saved before the split');

// phone: retire and delete
await sync('/sync/push', { data: { ...pcData, sync: { appliedSeq: 2e6, learnSeq: 2e6 } }, curriculum }); store.set('seq', 2e6);
const ret = await (await app('ops', { ops: [{ type: 'mistake', id: 'stops-before-the-final-answer', set: { off: true, name: 'hacked' }, cid: 'm1' }] })).json();
ok(ret.ok && ret.data.mistakes['stops-before-the-final-answer'].off && ret.data.mistakes['stops-before-the-final-answer'].name !== 'hacked', 'phone can retire, not reword');
ok(!(await (await app('ops', { ops: [{ type: 'mistake', id: 'constructor', set: { off: true } }] })).json()).ok, 'unknown mistake refused');

/* the rules on their own, over made-up days */
const day = n => addD('2026-01-01T00:00:00Z', n), D0 = () => L.ensure({ topics: {} });
const put = (d, n, o) => { const c = L.checkAnswer(d, { title: `q${n}`, topic: 't', got: 2, max: 4, hints: 'none', errors: [], date: day(n), ...o }, { today: day(400), now: n, id: `i${n}-${d.answers.length}` }); assert.ok(!c.error, c.error); c.created.forEach(m => L.applyOp(d, { type: 'mistake', ...m, at: 1 })); L.applyOp(d, { type: 'answer', entry: c.entry }); };
const E = (type, mistake = 'the habit') => ({ errors: [{ mistake, type, what: 'w', lost: 1 }] }), mk = (d, n) => L.mistakes(d, day(n))[0];
let d = D0(); put(d, 1, E('algebra')); put(d, 1, { ...E('algebra'), title: 'other question, same topic and day' });
ok(mk(d, 2).status === 'once', 'two in one sitting on one topic is not a habit yet');
ok(mk(d, 90).status === 'faded', 'a one-off fades');
put(d, 3, E('algebra')); ok(mk(d, 4).status === 'recurring' && mk(d, 90).status === 'recurring', 'a second day makes it one, and habits do not fade');
for (let i = 0; i < 3; i++) put(d, 5, { got: 4, avoided: ['the-habit'] });
ok(mk(d, 6).status === 'recurring', 'three clean on one day is not enough');
put(d, 7, { got: 4, avoided: ['the habit'] }); ok(mk(d, 8).status === 'fixed', 'clean on a second day fixes it');
put(d, 9, E('algebra')); ok(mk(d, 10).status === 'recurring' && mk(d, 10).relapses === 1 && mk(d, 10).clean === 0, 'a relapse');
const verdict = x => L.topics(x)[0].id;
d = D0(); put(d, 1, { got: 4 }); ok(verdict(d) === 'building', 'one answer proves little');
put(d, 3, { got: 4 }); ok(verdict(d) === 'secure', 'two good days is secure');
put(d, 20, E('concept')); ok(verdict(d) === 'lapse', 'used to get it: lapse');
put(d, 21, { got: 4, hints: 'shown' }); ok(verdict(d) === 'lapse', 'being shown it does not clear it');
put(d, 22, { got: 4 }); put(d, 22, { got: 4 }); ok(verdict(d) === 'lapse', 'one good day does not clear it');
put(d, 25, { got: 4 }); ok(verdict(d) === 'secure', 'two good days clear it');
d = D0(); put(d, 1, E('method')); ok(verdict(d) === 'gap', 'gap'); d = D0(); put(d, 1, E('recall')); ok(verdict(d) === 'recall', 'recall');
d = D0(); put(d, 1, E('slip')); put(d, 2, E('communication')); ok(verdict(d) === 'slips', 'slips'); d = D0(); put(d, 1, { got: 4, hints: 'shown' }); put(d, 2, { got: 4, hints: 'pointer' }); ok(verdict(d) === 'hints', 'hints');

console.log(`all ${passed} checks passed`);
