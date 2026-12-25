# The Brief

A personal ops app: a morning and evening brief from Gmail and Google Calendar, inbox sorting, tasks, habits, certifications and reference notes — on an iPhone home screen.

## How it fits together

| Part | Where it runs | What it does |
|---|---|---|
| `engine/Code.gs` | Google Apps Script (project "The Database") | Reads Gmail and Calendar. Writes the brief (free, by rules; AI optional), sorts the inbox hourly, saves the day's assessment to Notion, sends the brief email and push, weekly review, monthly wrap-up, weekly Drive backup. |
| `index.html`, `sw.js`, `manifest.json`, `fonts/` | Vercel (static) | The app. No build step. Works offline. |
| `parse.js` | Phone and server | Turns a sentence into a plan (task, shift, event, list, note, habit, question). One file used by both, so the preview, the + button and Siri always agree. |
| `api/notion.js` | Vercel function | Everything the app reads and writes in Notion, plus a bridge to the engine for Gmail search, invitations and meetings. |
| `api/push.js` | Vercel function | Web push to the phone. |
| `api/health.js`, `api/version.js` | Vercel functions | Uptime check and "Update ready". |
| Notion | — | The database: Tasks, Habits, Daily Log, Attention, Today, Settings, Certifications, Projects, Info, Reference and more. |

Settings live in the Notion **Settings** table and are edited from the app (Settings tab). The engine reads them on every run.

## Changing it

1. Edit, then `npm test` (rules on 59 real emails, a whole-engine simulation against fake Gmail/Calendar/Notion, the server actions, and syntax checks). CI runs the same on every push.
2. Push to `main` — Vercel deploys the app in about a minute.
3. Engine changes: paste `engine/Code.gs` into Apps Script, or with [clasp](https://github.com/google/clasp): copy `engine/.clasp.json.example` to `engine/.clasp.json`, then `cd engine && npx @google/clasp push`. After doGet changes, Deploy → Manage deployments → New version.

## Vercel environment

`APP_PASSCODE`, `NOTION_TOKEN`, `SENSITIVE_PASSCODE`, `ENGINE_URL`, `ENGINE_SECRET` (from `showEngineConnection` in Apps Script). Optional: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (otherwise kept in Notion), `ANTHROPIC_KEY` (only for "Polish with AI"). Finn needs no key on Vercel (AI Gateway free credit); `ANTHROPIC_KEY` only for a paid Claude model.

Saying it: `SIRI.md`. See `DEVLOG.md` for history and lessons, `NEXT-STEPS.md` for putting an update live.
