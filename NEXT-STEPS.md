# The Brief — putting the update live

Do these in order. Each step says what success looks like.

**Already pushed the earlier update (r8)?** Only three steps: `git am ~/Downloads/the-brief-extra.patch` then `git push`; paste the new `Code.gs` into Apps Script and save; Deploy → Manage deployments → New version. Settings should then show **Engine link: connected · 2026-12-08.r9**.

1. **Push the code.** In Git Bash, in your `the-brief` folder:
   `git am ~/Downloads/the-brief-update.patch` then `git push`.
   Success: Vercel shows a new deployment going Ready within about a minute.

2. **Paste the engine.** Open the Apps Script project → `Code.gs` → select all → paste all of `engine/Code.gs` from the zip → Save.
   Success: the save icon stops spinning with no red error bar.

3. **Run `setUpTriggers`** (function picker at the top → Run). Google will ask for permission again, because the engine now also saves a weekly backup to Drive — choose your account, Advanced, then Allow.
   Success: the log lists "every 1 h sortInbox (mode: on)" plus the morning, evening and Sunday triggers.

   Optional: run `backupToDrive` once now. Success: a folder "The Brief backups" appears in your Drive with one .json file.

4. **Run `previewSort`** once.
   Success: the log lists what *would* be filed — check nothing important is headed for Db/Promos or Db/Updates. If something is, add the sender to **Settings → People → Always show mail from** in the app.

5. **Optional: run `sortBacklog`** to clear old inbox mail. It works 3 minutes at a time and carries on by itself every 4 hours until done (kept small so it never crowds out the briefs). `runSortBacklogStop` stops it. `undoSortLabel('Db/Promos')` (any label) puts that mail back in the inbox and marks it Db/Kept so sorting leaves it alone.

6. **Redeploy the web app** (Deploy → Manage deployments → pencil → Version: New version → Deploy). Needed now: reading emails in the app, Accept/Decline, adding meetings and email search all go through it.
   Success: Settings → Engine status shows **Engine link: connected · 2026-12-08.r9**, and tapping a Must-know email opens it inside the app.

7. **Open the app on your iPhone** and sign in once. It remembers you for 60 days; the passcode is no longer stored on the phone.
   Success: Today loads; Settings shows an **Engine status** card.

8. **Shortcuts** (optional): POST to `https://<your app>/api/notion` with header `x-passcode: <your passcode>` and JSON like `{"action":"logHabitByName","name":"water"}`, `{"action":"addTask","name":"…","source":"Shortcut"}`, `{"action":"syncReminders","reminders":[{"title":"…","due":"2026-12-20"}]}`, `{"action":"appendNote","text":"…"}` (dictate a line into today's note) or `{"action":"summary"}` for a widget.

   **Forward to Brief** needs no setup: forward any email to aidanavila63+brief@gmail.com and it becomes a task within the hour.

9. **So Claude can push directly next time:** install the Claude GitHub App on the `the-brief` repo at https://github.com/apps/claude/installations/select_target.

## Good to know
- Emails open inside the app. Reply sends from your work address when the email went to it and that address is set up in Gmail under Settings → Accounts → "Send mail as"; otherwise from your Gmail. "Open in Gmail" is always at the bottom.
- Buttons in brief emails (Seen, Accept, Add to calendar, habits) now work for 7 days and no longer carry the web-app secret. Buttons in briefs sent before this update stop working — use a newer brief or the app.
- Quiet evenings (nothing needs you tomorrow) get a short email. Settings → The brief → Quiet evenings changes that to Skip or Full.
- AI, if you turn it on, stops at $5 a month by default (Settings → The brief → AI spending cap).

## If something looks wrong
- No brief arrived: Settings → Engine status. "Last problem" in red says what failed; Apps Script → Executions has the full error.
- A whole label sorted wrongly: Apps Script → `undoSortLabel('Db/<label>')`, then set **Inbox sorting** to Preview while it's adjusted.
- Want the AI brief back: add Anthropic credit, then Settings → The brief → Who writes the brief → AI. If credit runs out again it pauses itself for 3 days and the rules take over — no failed briefs.
