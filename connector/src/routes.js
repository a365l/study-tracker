/* Auth and routing, kept free of Cloudflare imports so test/test.mjs can run it in plain Node. */
import { handleMcp } from './mcp.js';
import { push, pendingOps, appState, appOps } from './tracker.js';

const notFound = () => new Response('Not found', { status: 404 });
const json = (body, extra = {}) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', ...extra } });
/* The phone app runs on another origin (e.g. GitHub Pages), so /app/ answers CORS. The key in the path is the secret. */
const cors = env => ({ 'Access-Control-Allow-Origin': env.APP_ORIGIN || '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' });

function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* 'mcp', 'sync', 'app' or null */
export function caller(request, env) {
  const path = new URL(request.url).pathname;
  if (path.startsWith('/app/')) return same(path.split('/')[2] || '', env.APP_KEY) ? 'app' : null;
  if (path.startsWith('/mcp/')) return same(path.slice(5).replace(/\/$/, ''), env.MCP_KEY) ? 'mcp' : null;
  if (path.startsWith('/sync/')) return same((request.headers.get('Authorization') || '').replace(/^Bearer /, ''), env.PC_TOKEN) ? 'sync' : null;
  return null;
}

/* At the edge (storage null): check the caller and pass the request to the Durable Object.
   Inside the Durable Object: do the work. */
export async function route(request, storage, env, stub) {
  const who = caller(request, env);
  if (!who) return notFound();
  if (!storage) return stub().fetch(request);
  const ctx = { now: Date.now(), tz: env.TIMEZONE || 'Europe/London' };
  if (who === 'mcp') return handleMcp(request, storage, ctx);
  const url = new URL(request.url);
  if (who === 'app') {
    const h = cors(env), action = url.pathname.split('/')[3] || '';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    try {
      if (action === 'state' && request.method === 'GET') return json(await appState(storage, ctx.now), h);
      if (action === 'ops' && request.method === 'POST') return json(await appOps(storage, await request.json(), ctx), h);
    } catch (err) {
      return json({ ok: false, error: err.message }, h);
    }
    return new Response('Not found', { status: 404, headers: h });
  }
  try {
    if (url.pathname === '/sync/push' && request.method === 'POST') return json(await push(storage, await request.json(), ctx.now));
    if (url.pathname === '/sync/ops' && request.method === 'GET') return json(await pendingOps(storage, Number(url.searchParams.get('after')) || 0, url.searchParams.has('learn') ? Number(url.searchParams.get('learn')) || 0 : null));
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: err.message }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  return notFound();
}
