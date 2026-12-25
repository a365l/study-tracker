# Study Tracker connector

An MCP server on Cloudflare Workers that lets a chat assistant on my phone read and update the tracker while I revise. It can see what's due and what's weak, rate topics red/amber/green, move topic stages, log study sessions and add scores. The edits land in the real app on my PC.

## How it works

```
phone chat app  --MCP-->  Cloudflare Worker + Durable Object  <--sync--  app.py on my PC
```

- The PC app pushes its whole `data.json` (plus the curriculum) a few seconds after every save.
- Edits made over MCP are queued in the Durable Object and applied to its copy straight away, so the next question already sees them.
- While the app is open it checks the queue every 20 seconds (and when the window gets focus), applies the edits through the same code as clicking, and saves. The save records `sync.appliedSeq`, and the next push clears those edits from the queue.
- If the PC is off, edits wait in the queue until the app is next opened. The app works the same as before without the connector.

Everything is plain JavaScript with no dependencies apart from wrangler for deploying. The daily list rules and past paper list come from `web/practice.js`, the same file the apps use, so all three agree. The MCP part is a small stateless JSON-RPC handler (`src/mcp.js`) rather than an SDK.

| Tool | What it does |
|---|---|
| `get_overview` | due reviews, red/amber topics, unrated topics, chapters in progress, this week's time, recent sessions and scores, upcoming exams |
| `find_topics` | search topics by subject, chapter or topic name; returns keys and current state |
| `update_topics` | set stage, rating and/or note for up to 40 topics; all or nothing |
| `mark_answers` | save marked questions: marks, hints, method, feedback and the cause of each error; also rates the topic and writes its note |
| `get_insights` | recurring mistakes, gaps and lapses, where marks go, facts to recall; or one topic's full history |
| `edit_mistakes` | rename, merge or retire a mistake, delete a marked answer |
| `log_session` | add a study session |
| `add_score` | add a test or paper mark, optionally tied to a past paper (e.g. `maths/2019/P1`) so it fills in the papers grid |
| `log_practice` | record questions attempted (ESAT, BMO, MadAsMaths, review) for the daily list and ESAT stats |

`get_overview` also shows today's maths list and ESAT accuracy, so the assistant can set ESAT-style questions on my weakest topics and log how I did.

## Recurring mistakes

The assistant decides what went wrong and whether it's the same habit as before, because that means reading the working. Everything after that is fixed rules in `web/learning.js`, which the PC app, phone app and connector all run, so they always agree.

Marked answers and mistakes have their own sync counter (`sync.learnSeq`). An older PC app skips edit types it doesn't know but still counts them as applied, so they're never sent to it: they wait in the queue until the app is updated. Snapshots are stored in pieces, because a Durable Object value can't be over 2 MB.

## Phone app

`/app/<APP_KEY>/state` (GET) and `/app/<APP_KEY>/ops` (POST) serve the Study Tracker phone app. It reads the same view the MCP tools see, and sends edits in the same op format (topic stage/rating/note, log, score, practice attempt, daily targets), so they join the same queue and the PC applies them exactly like MCP edits. Each op carries a client id, so a retried send isn't queued twice. These routes answer CORS because the app is hosted on another origin; set `APP_ORIGIN` to the app's origin to lock that down (default `*`, the key in the path is the secret).

## Security

- The MCP endpoint is `/mcp/<MCP_KEY>`, a long random key, so the URL itself is the secret. It only goes in the chat app's connector settings.
- The sync endpoints need `Authorization: Bearer <PC_TOKEN>`, a different key, kept in `sync.json` in the data folder.
- The phone app endpoints are `/app/<APP_KEY>/...`, a third key, entered once in the app's settings.
- Wrong keys and unknown paths all return the same 404.

## Setup

```
cd connector
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put MCP_KEY      # paste a long random string
npx wrangler secret put PC_TOKEN     # paste a different one
npx wrangler secret put APP_KEY      # and a third, for the phone app
```

Then put this in `sync.json` in the tracker's data folder:

```json
{ "url": "https://study-tracker-connector.<subdomain>.workers.dev", "token": "<PC_TOKEN>" }
```

and add `https://study-tracker-connector.<subdomain>.workers.dev/mcp/<MCP_KEY>` as a custom connector in the chat app.

On Windows on ARM, wrangler won't start because workerd has no ARM64 build. Deploying doesn't run workerd, so installing the x64 package is enough: `npm install --no-save --force @cloudflare/workerd-windows-64@<workerd version>`.

## Testing

```
npm test                         # runs the Worker code against an in-memory store
node test/local-server.mjs       # local stand-in for the Worker on port 8790 (keys: "local")
```
