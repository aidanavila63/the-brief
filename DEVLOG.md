# The Brief — devlog (repo copy)

The full devlog lives in the Claude project as `claude_devlog.md`. This copy holds what someone working only from the repo needs.

## 8 Dec 2026 — round 1
- **Free brief by default.** Rules build the whole brief (`ai_mode` = off). AI is optional and pauses itself for 3 days on a credit error. Cause of the Oct–Dec gap: Anthropic credit ran out about 3–4 Oct.
- **Inbox sorting works.** It had never run (`DRY_RUN = true`). Now hourly, with 16 rules, Preview mode, a backlog cleaner and `undoSortLabel`. Starred, security, hiring, VIP and threads you wrote in are never touched.
- **Better triage.** Gmail tabs and List-Unsubscribe/Precedence headers mark bulk mail; your work address counts as you; VIP and muted senders; site nicknames (EO). Tested against 59 real threads: `node engine/tests/rules.test.cjs`.
- **App.** Cookie sign-in (passcode no longer kept on the phone); Seen / Tomorrow / Mute sender on Must know; Undo on Done and Bin; note autosave; habit taps can't cross; offline copy; update bar; Engine status card; Email sorting, People and The brief settings; icons; push opens the brief.
- **Server.** Shared `api/_lib.js`; every write checks the page belongs to The Brief; repeat tasks never land in the past; web-push 4; `/api/health`, `/api/version`; security headers.
- **Repo.** CI, 2-hourly uptime check, monthly dependency updates.

## 8 Dec 2026 — round 2
- **Engine:** Forward to Brief (`+brief@` → Open task, labelled Db/Captured); weekly review lists the loudest bulk senders with their unsubscribe links; weekly JSON backup of every table to Drive ("The Brief backups", newest 8 kept); quiet evenings get a short email (`quiet_evening` short/skip/full); AI monthly cap (`ai_budget_month`, default $5, fails closed); brief push carries the Must-know count as the icon badge; email buttons are HMAC-signed and expire after 7 days (the raw secret is only accepted for setuptriggers/loc/doPost); hiring watch and schedule refresh run even with sorting off.
- **Server:** `completeSubtasks`, `reopenTasks`, `syncReminders`, `reportError` (to Vercel logs, capped); Sensitive password locks for 15 min after 5 wrong tries, separately from sign-in.
- **App:** offline taps queue and send later; swipe right/left on tasks (complete/bin) and Must-know (Seen/Tomorrow); pull to refresh with an "updated" time; icon badge; "Finish them" for open subtasks; What's new card; AI spend and last backup on Engine status; fixed the priority/status pills, which never worked (their handlers were nested inside viewTasks).
- Tests: `node engine/tests/links.test.cjs` (signed links, quiet day, AI cap).

## 8 Dec 2026 — round 3 (bug hunt)
- New tests: `engine/tests/sim.test.cjs` runs both briefs, sorting, capture, email buttons, the weekly review, backlog and undo against a fake Gmail/Calendar/Drive/Notion built from the 59 real threads, and fails if any Notion write names a column that doesn't exist; `tests/actions.test.mjs` does the same for the server's actions.
- Fixed: the weekly backup skipped Reference; `undoSortLabel` put mail back but the next hourly sort re-filed it (now marked Db/Kept and left alone); the backlog cleaner could use ~48 of Apps Script's ~90 daily minutes (now 3 min every 4 h); an item marked Seen in the app could reopen on the next brief because the app can't count messages (now Seen stores the time and only a newer message reopens it).
- Checked and fine: every column the code writes exists in Notion; Vercel has APP_PASSCODE, NOTION_TOKEN, SENSITIVE_PASSCODE, ENGINE_URL, ENGINE_SECRET; both app addresses are production aliases with no protection; the page loads nothing from other sites except Open-Meteo (matches the security policy).

## 8 Dec 2026 — round 4
- Engine: weekly merge of duplicate Daily Log rows (habits combined, notes joined, extras archived); monthly wrap-up email on the 1st (tasks closed, what needed you, habit and note days, emails filed, the month ahead, career-bank prompt); with AI on, City of Toronto email goes as subject and sender only unless `ai_work_text` = yes; a stopped backlog stays stopped after setUpTriggers.
- App: light theme (Dark / Light / Match phone in Appearance); text no smaller than 11–12 px; remove/add/pin/reorder buttons get ~40 px tap areas; aria-labels on icon-only buttons.

## 8 Dec 2026 — round 5
- Engine: weather heads-up when rain, snow or deep cold lands on a day with an outdoor event (`outdoor_words`); optional evening habit nudge push (`habit_nudge`, off by default).
- Server: `appendNote` for a dictation Shortcut (adds a timed line, never replaces).
- App: centred layout on computers and tablets; weather heads-up on Today; Habits settings group.
- Tests: the simulation now covers the AI path (good reply, credit error → rules brief + 3-day pause, no calls while paused) and confirms work email bodies never reach it.

## 8 Dec 2026 — round 6
- App ↔ engine bridge: the app's server calls the Apps Script web app with ENGINE_SECRET and `format=json` (never reachable from an email button) for Gmail search, invitation Accept/Decline, and adding or dismissing meetings read from email. Needs the web app redeployed.
- App: Accept/Decline on Invitations; "Meetings in your email" section; Today's focus (star up to 3 tasks, stored in Settings → focus_tasks so every device sees it); coverage rows get copy-ready "Approved" / "I can cover" replies; Email results under Database search.
- Engine: "Before payday" line listing renewals with a cost that fall before the next payday.
- Repo: README, `engine/.clasp.json.example` + `.claspignore` for one-command engine pushes.

## 8 Dec 2026 — round 7 (optimisation)
- Hourly sort reads only threads with mail since its last run (`after:<epoch>`, 10 min overlap; falls back to 2 days if the last run is over 3 days old) instead of re-reading two days of inbox every hour. Hiring watch the same.
- Brief: Attention rows for all the day's threads in one Notion query (per 50) instead of one per email — 45 → 36 Notion calls per brief on the fixture day, more on busy days.
- Hourly schedule refresh skips the Notion write when the calendar hasn't changed.
- Engine Notion calls retry once after 1.5 s on 429/5xx.
- Server: Settings cached 60 s per warm function, cleared on any settings write.
- App: categories and contacts kept on the phone for 6 h (2 fewer calls per open).

## 8 Dec 2026 — round 8: email reader
- Every Gmail link in the app opens an in-app reader (delegated click handler; the thread id comes from the link — `thread-f:<decimal>` → hex via BigInt, or the older `#all/<hex>`), so old payloads work too.
- Engine bridge actions: `thread` (plain text, quoted history trimmed incl. Outlook "From:/Sent:", last 15 messages, attachment list, marks read), `reply` (answers the last message from someone else; uses a matching Gmail "Send mail as" alias, so work mail is answered from work), `archive`, `attachment` (≤3 MB, base64).
- App: reader sheet with Reply / Reply all, Archive, attachments (photos in the viewer, other files to the iPhone share sheet — needs a fresh tap, so the toast carries Open), Open in Gmail. Email text is shown as plain text, never as HTML.
- Coverage items now carry `threadId`; tasks return `threadId`.

## 8 Dec 2026 — engine link check
- Bridge `ping` + `ENGINE_VERSION` in Code.gs; Settings → Engine status shows "Engine link: connected · <version>" or the reason it is not (most often: web app not redeployed). Bump ENGINE_VERSION with each engine change.

## 8 Dec 2026 — Siri
- `speak` action returns the day as a few spoken sentences ({text}). SIRI.md: four Shortcuts — "Brief me" (speak), "Add to Brief" (addTask), "Log habit" (logHabitByName), "Note to Brief" (appendNote) — plus Forward to Brief by voice with no setup.

## 8 Dec 2026 — round 9
- Shifts and hours: calendar events whose title has a `shift_words` word count as shifts; hours since the last payday (from the payday settings), the next 7 days, and estimated pay when `hourly_rate` is set. Shown on the payday line, in the weekly review, in Siri's "Brief me", and on Today → This week.
- Today → This week: the live calendar for 7 days (bridge `week`, cached 15 min) with + Event and + Shift (bridge `addevent`; overnight shifts end the next day; "Shift — <site>" titles).
- Reader: Make task (keeps the thread), Mute sender; coverage "Reply 'Approved' / 'I can cover'" and the Waiting-on draft's "Send from here" open the reader with the reply filled in. A follow-up on a thread you started goes to the people you wrote to.
- ENGINE_VERSION 2026-12-08.r9.

## Lessons
- web-push 4 has no default export: `import * as m from 'web-push'`, use `m.default` if it has `sendNotification`, else `m`.
- Vercel treats files starting with `_` in `api/` as helpers, not routes.
- Notion rejects a whole request if one property name doesn't exist — add columns in Notion before code writes them.
- Functions called from inline `onclick` must be top level — two pills were dead for months because their handlers were declared inside `viewTasks()`.
- Gmail tab for one message: search `rfc822msgid:<Message-ID header>` — not the Gmail message id.

## 25 Dec 2026 — refresh (app v2, engine r11)
- **Assistant.** `assist` action + `parse.js` (rules, no AI, no cost). The + button, Siri and the Share Sheet send a sentence; it becomes a task, list item, event, shift, note, habit tick, record or answer, with Undo (`undoAssist`). `plain: yes` returns bare text for Siri. Unsure = a task in the original words. If the engine is down, a calendar request is kept as a task and says so.
- **Layout is Crumbs'** (Aidan's other app, repo `crumbs-shared-food-rating-app`): serif title, a switch splitting each page into short views, one main card, headings on the page with rows in a white group below, floating tab bar, Back on inner pages. Young Serif and Figtree, self-hosted. Colours stay quiet: ink on warm white, yellow only for "now", red only for late or lapsing. Two earlier looks were turned down: teal ("too colourful, it all blends in") and grey panels ("the layout is throwing me off").
- **Views:** Today (Day, Email, Week), Tasks (To do, Lists, Projects, Done), Database (Browse, Records, Contacts), Log (Day, Progress, Notes), Tools. Database stays its own tab. `SEG` holds the view, `segs()` draws the switch, `paint()` lifts a `.card`'s heading above it.
- **Finn** (`api/_finn.js`, tests in `tests/finn.test.mjs`): the AI assistant. `assist` gives him the message first when `finn_mode` is on; the rules in `parse.js` answer when he is off or can't be reached. Free by default: `openai/gpt-5.4-nano` through Vercel's AI Gateway, signed with the `x-vercel-oidc-token` header Vercel adds to each request, on the $5 monthly credit. No Claude model is in that free set (checked 25 Dec 2026), so Claude models are the paid option and use `ANTHROPIC_KEY`. Buying gateway credits ends the free ones.
- **Email:** Finn writes (`write_email`, `write_reply`, `find_person`); he has no tool that sends. The app shows the draft, or Siri reads it, word for word from code. Aidan's own "send it" (`SAYS_SEND`, checked before any AI runs, good for 15 minutes, only if the draft is unchanged) or the Send button calls `sendDraft`. An address must come from what Aidan typed or from his contacts. Needs engine r11 (`compose`, `people`).
- **What Finn can't do is deliberate:** no tool sends, deletes, answers invitations or changes settings, because email and web text is written by strangers. He can't search the web in a request that read an email. City of Toronto email text is withheld unless `ai_work_text` is yes. Sensitive records never reach him.
- **Finn and Claude:** he leaves bigger jobs as tasks in the project "For Claude list", request in the page body. To answer: append a paragraph starting `Claude:` to that page and set Status to Waiting. It shows on Tools, Finn, and Today says "Claude answered you". "Tell Claude …" passes his words on exactly, with no AI (`forClaude`). A scheduled task in Aidan's Claude account, "Answer Finn's messages", does this at 7:43, 12:43 and 17:43. His email drafts are tasks in the project "Finn drafts", body in the page.
- **Tools.** Lists (tasks whose project ends in " list"; left out of task counts and the brief), timer and stopwatch, dates, split a bill, shift pay, groups, convert, quick replies, Siri guide.
- **Notifications.** `/api/push?action=send` accepts `x-engine-secret` (= ENGINE_SECRET); the engine sends WEB_SECRET, so a changed passcode can't silence it. The 8 Dec `fix1` patch was never pushed; this replaces it.
- **Your own mail.** The City sends as Aidan.Avila@toronto.ca, Settings had aidanavila@toronto.ca, so your work mail counted as someone else's. `isMine` now ignores dots and +tags.
- **Undo for events** only deletes events the app tagged as its own.
- Tests: `tests/parse.test.mjs` (75 sentences); server 68; simulation 122. The server test no longer depends on the date it runs.

## 25 December 2026: attachment previews
Attachments in the email reader open as an in-app preview (`preview.js`, loaded
on first use): Excel, CSV, Word, PDF, photos, text. Read on the phone; nothing
is sent anywhere. `vendor/` holds SSF (number formats) and pdf.js. No preview
for old `.xls`/`.doc`, PowerPoint, or files over 3 MB (engine limit).

## 25 December 2026: faster email and attachments (engine r12)
Emails on Today are read ahead together (`openThreads`, engine `threads`), and
an open email's first two files. In memory only, never marks mail read. The
engine keeps your addresses cached for 30 minutes instead of asking Notion on
every open. Works with an r11 engine, just without reading ahead.

## 30 Dec 2026 — email accuracy (engine r13, engine only)
- Rules fixed against real mail from 9 to 30 Dec; the cases are in `engine/tests/december.test.cjs`, clock frozen. Pass it a path to test another copy of the engine.
- Everything is judged on `ownWords()` (quoted history removed). Dates go through `datesIn()`, relative to when the email was sent. Never match a month or domain without a boundary (`ea.com` matched davidstea.com).
- Mail is sorted once it is 24 h old (`sort_after_hours`; a new reply restarts the wait). Briefs from before today are filed by the first sort after midnight.
