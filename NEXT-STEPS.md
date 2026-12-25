# Putting the December refresh live

## 1. The app

**Either** ask Claude to push it (works from a phone).

**Or** on the computer, in Git Bash:

    cd ~/the-brief && git pull && git am ~/Downloads/the-brief-refresh.patch && git push

Success: Vercel shows a new deployment Ready in about a minute, and the app has a big "Today" title with Day, Email and Week under it.
If `git am` stops with an error, an earlier patch is sitting unpushed. Run `git am --abort && git reset --hard origin/main`, then the line above again.

If the clock at the top of the phone is hard to read, remove the app from the Home Screen and add it again.

## 2. The engine (computer)

1. Apps Script → `Code.gs` → select all → paste `engine/Code.gs` → Save.
2. Deploy → Manage deployments → pencil → New version → Deploy. There are two active deployments: update the one whose address matches `ENGINE_URL` in Vercel.

Success: in the app, Tools → Settings shows **Engine link: connected, 2026-12-25.r11**, and the next brief arrives as a notification.

This step fixes notifications (refused since 8 December), stops your own work emails showing up as Must know, and lets Undo remove a calendar event. The rest of the app works without it.

## 3. Siri

Tools → Siri and your phone. About five minutes.

## 4. Finn (optional, free)

In the app: Tools → Finn → **Turn on**. He runs on the $5 of AI credit Vercel gives every account each month, so there is no key to create.

If it says Vercel wants a payment method, add one on vercel.com, then tap Turn on again. Don't buy AI Gateway credits: that ends the free monthly ones.

Success: the page says "Ready".

## To go back

Vercel → the-database → Deployments → the one from 8 December → Promote. The engine still works with it, except notifications.
