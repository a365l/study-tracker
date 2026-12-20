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
ok((await rpc('tools/list')).result.tools.length === 6, 'six tools');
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

console.log(`all ${passed} checks passed`);
