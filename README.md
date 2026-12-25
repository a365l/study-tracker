# Study Tracker

A desktop app I use to track my A-level revision for Maths, Further Maths and Physics, plus ESAT prep for engineering applications. It knows every chapter and topic in my courses, tells me what to review each day, and turns my progress into a few charts that are more fun to look at than a spreadsheet.

**[Live demo](https://a365l.github.io/study-tracker/web/)**: runs in your browser on made-up data, nothing to install. Anything you change stays in your browser.

![Overview page with the mastery orbit, progress chart and confidence landscape](docs/overview.png)

*The overview page running on made-up demo data (`python app.py --demo`).*

## What it does

- **Every topic in the course.** Edexcel Maths (9MA0), Edexcel Further Maths (9FM0, FM1 + D1) and OCR Physics A (H556), split into chapters and topics. Each topic moves through *Taught → Notes → Practised → Confident*.
- **ESAT as its own subject.** Maths 1, Maths 2 and Physics, built from the section headings of the official ESAT content specification, so ESAT topics get the same stages, ratings and reviews as A-level ones.
- **Red / amber / green reviews.** Rating a topic schedules it to come back: red after 2 days, amber after 7, green after 21.
- **Study log.** Log sessions by hand, run a timer, or let it log automatically while you rate topics. Shows a weekly total and the last 8 weeks.
- **Scores.** Class tests, homework and mocks, plotted over time per subject.
- **Today page**, the same setup as the phone app: exam countdowns, today's numbers, the daily maths list next to the question panel, and everything due for review. The daily maths list: review questions (10 is the standard set, more when reviews have piled up), a couple of ESAT questions, BMO problems and MadAsMaths problems. ESAT questions are generated fresh every time from about 40 question types across Maths 1, Maths 2 and Physics, no calculator and timed against the real pace (27 questions in 40 minutes), and weighted towards the ESAT topics I'm weakest on. BMO and MadAsMaths give me one real question at a time (e.g. BMO1 2019 Q3), linked straight to its paper, leaning towards the easier end first. It stays until I finish it or ask for a new one; solved questions never come back and ones I got stuck on return after three weeks. Accidental answers can be undone.
- **Mistakes.** Every question marked in chat is saved with its marks, how much help I needed, and what went wrong and why. The page shows:
  - *Recurring mistakes*: the same habit in two different questions, on different days or in different topics. Three clean chances in a row over at least two days and it counts as fixed; if it comes back it's flagged as a relapse.
  - *Understanding*: each topic is a gap, a lapse (used to get it, now doesn't), forgotten facts, needs hints, just slips, or secure.
  - *Why marks go*, by cause, and quicker methods for questions I did the slow way.
  - *History*: every rating and note a topic has had. New notes no longer wipe out old ones.
- **Past papers.** A grid of every paper for A-level Maths, Further Maths and Physics, plus ENGAA and NSAA (old ESAT-style papers), ESAT practice tests, Oxford PAT and BMO. Each square shows my best mark, coloured, and a chart tracks marks over time.
- **Visuals** (all drawn on a canvas, no chart library):
  - *Mastery orbit*: each chapter is a planet. The more confident I am, the closer it orbits to the core, and the more topic stages are done, the bigger it is. Click a planet to jump to that chapter.
  - *Confidence landscape*: a 3D bar grid of every chapter, height = confidence. Drag to spin it.
  - *Progress over time*: % of topic stages done per subject, from a daily snapshot.
- **Revision links.** Chapters and topics link to the matching Physics & Maths Tutor and Maths Genie pages where there is one. Every link was checked when the list was built.
- **Ctrl K search** across all topics.
- **Backups.** A daily backup (last 30 kept), manual backups, restore, export and import.
- **Phone app** ([`mobile/`](mobile/)). An installable web app that syncs through the connector. It lays itself out for whatever screen it's on: a quick-fire view for a Fold's narrow cover screen (today's list, one-tap ESAT questions, due reviews), five tabs on a normal phone, and two panes when the Fold is open, with the ESAT question on one side and a scratchpad for working on the other (pen or finger, and once a pen is used it ignores palm touches).
- **Phone connector.** Most of my revision happens in a chat app on my phone, so there's an MCP server ([`connector/`](connector/)) on Cloudflare Workers that lets the assistant check what's due and today's maths list, set ESAT-style questions, rate topics from how I actually did on questions, and log sessions, scores and practice attempts. Edits reach the app on my PC within 20 seconds if it's open, or next time it opens if not.

## How it works

- `app.py` is a small local web server using only the Python standard library. It listens on `127.0.0.1` only, and every API call needs a random token, so other programs and websites can't read or change the data.
- The UI opens in a Microsoft Edge (or Chrome) app window with no address bar, so it feels like a normal desktop app. The server shuts itself down once the window has been closed.
- The front end is plain HTML, CSS and JavaScript with no build step and no dependencies.
- Data is saved to `data/data.json` with atomic writes. If the file is ever corrupted, the app keeps a copy of it and warns you to restore a backup.
- If `data-location.txt` exists, its single line is used as the data folder instead (I point mine at OneDrive so it's backed up off the PC).
- The curriculum lives in `curriculum/*.json`, separate from my progress, so courses can be edited without touching anyone's data.
- The live demo is the same front end with no server, hosted on GitHub Pages. It loads `demo/data.json`, moves every date so the data ends today, and saves changes to localStorage.

## Running it

You need Windows and Python 3 (I use 3.12). There's nothing to install.

```
python app.py            # or double-click "Start Study Tracker.bat"
python app.py --demo     # try it with made-up data ending today
```

`--demo` makes six weeks of fake study data in a temporary folder, so it never touches real data. The same data is also in [`demo/data.json`](demo/data.json) if you want to import it from Settings. To serve it without opening a window (e.g. to view it in a normal browser):

```
python app.py --no-window --port 8765 --token preview --data-dir <some folder>
```

then open `http://127.0.0.1:8765/#preview`.

## Project layout

```
app.py                    local server, storage, backups, the app window
web/                      the UI: index.html, app.js, visuals.js (canvas charts), style.css
curriculum/               course definitions + checked revision links (resources.json)
demo/data.json            sample data used for the screenshot and the live demo
web/practice.js           ESAT question generators, past paper and problem lists, daily list rules (shared with the phone app)
web/learning.js           rules for recurring mistakes and topic diagnosis (shared with the phone app and connector)
web/mistakes.js           the Mistakes page and topic history
web/extras.js             the Practice and Past papers pages
mobile/                   the phone app: plain HTML, CSS and JS, works offline once installed
tools/make_demo_data.py   generates the demo data by simulating a term of study
tools/build_resources.py  rebuilds resources.json from saved PMT / Maths Genie pages
tools/explore.py          dumps links from index pages when mapping new resources
tools/check_practice.mjs  generates thousands of ESAT questions and checks every one is well formed
tools/fold-preview.html   the phone app at Fold cover, iPhone and Fold inner sizes side by side
connector/                the phone connector: Cloudflare Worker + Durable Object, MCP tools, tests
```

## Notes

- The course lists were written from the textbook structure and the specs, and haven't all been checked line by line against the official spec PDFs yet. Each subject file says so in its `source` field.
- Windows only for now (it uses the Windows API to tell when the window has closed). The UI itself would run anywhere.
