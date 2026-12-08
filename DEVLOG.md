# The Brief — devlog (repo copy)

The full devlog lives in the Claude project as `claude_devlog.md`. This copy holds what someone working only from the repo needs.

## 8 Dec 2026 — round 1
- **Free brief by default.** Rules build the whole brief (`ai_mode` = off). AI is optional and pauses itself for 3 days on a credit error. Cause of the Oct–Dec gap: Anthropic credit ran out about 3–4 Oct.
- **Inbox sorting works.** It had never run (`DRY_RUN = true`). Now hourly, with 16 rules, Preview mode, a backlog cleaner and `undoSortLabel`. Starred, security, hiring, VIP and threads you wrote in are never touched.
- **Better triage.** Gmail tabs and List-Unsubscribe/Precedence headers mark bulk mail; your work address counts as you; VIP and muted senders; site nicknames (EO). Tested against 59 real threads: `node engine/tests/rules.test.cjs`.
- **App.** Cookie sign-in (passcode no longer kept on the phone); Seen / Tomorrow / Mute sender on Must know; Undo on Done and Bin; note autosave; habit taps can't cross; offline copy; update bar; Engine status card; Email sorting, People and The brief settings; icons; push opens the brief.
- **Server.** Shared `api/_lib.js`; every write checks the page belongs to The Brief; repeat tasks never land in the past; web-push 4; `/api/health`, `/api/version`; security headers.
- **Repo.** CI, 2-hourly uptime check, monthly dependency updates.

## Lessons
- web-push 4 has no default export: `import * as m from 'web-push'`, use `m.default` if it has `sendNotification`, else `m`.
- Vercel treats files starting with `_` in `api/` as helpers, not routes.
- Notion rejects a whole request if one property name doesn't exist — add columns in Notion before code writes them.
- Gmail tab for one message: search `rfc822msgid:<Message-ID header>` — not the Gmail message id.
