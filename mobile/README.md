# Study Tracker phone app

The tracker on my phone. Plain HTML, CSS and JavaScript like the desktop app, no build step. It shares `web/practice.js` (ESAT questions, past paper lists, the daily list rules) with the desktop app and the connector.

## Layouts

It picks a layout from the screen it's on, so it changes as the Fold opens and closes:

| Screen | Layout |
|---|---|
| Fold cover screen, or anything narrow and tall | **Cover**: today's maths list with one big progress ring, one-tap ESAT questions, due reviews. Big buttons, three tabs. |
| Normal phone (e.g. iPhone 15 Pro Max) | **Phone**: Today, Practice, Topics, Papers, Log. |
| Fold opened out, tablet, landscape | **Unfolded**: side rail and two panes. In Practice the ESAT question sits on the left and a scratchpad on the right for working (pen or finger; once a pen is used, palm touches are ignored). In Topics and Papers the right pane shows the topic or the paper you picked. |

Settings can force a layout. Swipe back closes sheets and chapters on Android.

## Time logging

I don't log sessions by hand. Like the desktop app, answering questions and rating topics starts a session in the background, and once I've stopped for 45 minutes it logs the time (start to last activity, plus 5 minutes) against the chapters I worked on. A chip on Today shows it running, with Save now.

## Sync

With no connector set up it runs on the demo data, and edits stay on the phone. To use my real data, open Settings (the sync chip, top right) and enter the connector URL and the `APP_KEY` secret. Edits are saved on the phone straight away, sent to the connector when there's signal (if the connector refuses one, the others still go through), and applied by the desktop app next time it's open, the same way as edits made through the chat connector.

## Hosting

It needs to be served from a real web address so the phone can install it and it can reach the connector: GitHub Pages serves it at `/mobile/` alongside the browser demo at `/web/`. Once installed to the home screen it works offline (`sw.js` caches the app files; sync waits until there's signal). On Android, long-press the icon for shortcuts to an ESAT question, due reviews and past papers.

To see all three layouts side by side while working on it, serve the repo root and open `tools/fold-preview.html`.
