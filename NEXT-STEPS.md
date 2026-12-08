# The Brief — putting round 1 live

Do these in order. Each step says what success looks like.

1. **Push the code.** In Git Bash, in your `the-brief` folder:
   `git am ~/Downloads/the-brief-round-1.patch` then `git push`.
   Success: Vercel shows a new deployment going Ready within about a minute.

2. **Paste the engine.** Open the Apps Script project → `Code.gs` → select all → paste all of `engine/Code.gs` from the zip → Save.
   Success: the save icon stops spinning with no red error bar.

3. **Run `setUpTriggers`** (function picker at the top → Run).
   Success: the log ends with "Sorting every 1 hour" and lists the morning, evening, weekly and sorting triggers.

4. **Run `previewSort`** once.
   Success: the log lists what *would* be filed — check nothing important is headed for Db/Promos or Db/Updates. If something is, add the sender to **Settings → People → Always show mail from** in the app.

5. **Optional: run `sortBacklog`** to clear old inbox mail. It works for 4 minutes at a time and keeps going by itself every 2 hours until done. `runSortBacklogStop` stops it. `undoSortLabel('Db/Promos')` (any label) puts a label's mail back in the inbox.

6. **Redeploy the web app** (Deploy → Manage deployments → pencil → Version: New version → Deploy). Only needed for the Settings "reschedule automatically" button.

7. **Open the app on your iPhone** and sign in once. It remembers you for 60 days; the passcode is no longer stored on the phone.
   Success: Today loads; Settings shows an **Engine status** card.

8. **Shortcuts** (optional): POST to `https://<your app>/api/notion` with header `x-passcode: <your passcode>` and JSON like `{"action":"logHabitByName","name":"water"}`, `{"action":"addTask","name":"…","source":"Shortcut"}` or `{"action":"summary"}` for a widget.

9. **So Claude can push directly next time:** install the Claude GitHub App on the `the-brief` repo at https://github.com/apps/claude/installations/select_target.

## If something looks wrong
- No brief arrived: Settings → Engine status. "Last problem" in red says what failed; Apps Script → Executions has the full error.
- A whole label sorted wrongly: Apps Script → `undoSortLabel('Db/<label>')`, then set **Inbox sorting** to Preview while it's adjusted.
- Want the AI brief back: add Anthropic credit, then Settings → The brief → Who writes the brief → AI. If credit runs out again it pauses itself for 3 days and the rules take over — no failed briefs.
