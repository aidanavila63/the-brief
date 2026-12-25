# The Brief with Siri

The same guide, with copy buttons, is in the app: **Tools → Siri and your phone**.

Apple doesn't let anyone hand you a finished Shortcut that calls a private address, so this is built once by hand. One Shortcut covers everything: tasks, shifts, events, lists, notes, habits and questions.

## Ask Finn

In the **Shortcuts** app, tap **+**, then:

1. Add **Dictate Text**.
2. Add **Get Contents of URL**: `https://the-database-aidan-avila.vercel.app/api/notion`
3. Tap the arrow beside it. **Method:** POST. **Headers:** `x-passcode` = your Brief passcode. **Request Body:** JSON, three Text fields:
   - `action` = `assist`
   - `plain` = `yes`
   - `text` = *Dictated Text*
4. Add **Speak Text**, set to *Contents of URL*.
5. Name it **Ask Finn**.

Success: say "Hey Siri, Ask Finn", then "remind me to call Scott tomorrow". Siri answers "Added: Call Scott, due tomorrow."

If Finn is turned on (Tools → Finn), Siri passes your words to him and reads his answer, and he remembers the last few turns for two hours, so "make it 4 instead" works. Without him, the free rules below answer.

To email someone: "Ask Finn", then "email Priya that I can take Saturday". Siri reads the whole email back. "Ask Finn" again, then "send it". Within 15 minutes; after that it waits in Tasks.

To leave Claude a message: "Ask Finn", then "tell Claude to …". Claude checks three times a day, and the answer shows in the app.

### Things to say

| Say | What happens |
|---|---|
| "Remind me to call Scott tomorrow" | Task with a due date |
| "Check the AED every Monday" | Repeating task |
| "Shift at EO Saturday 9 to 5" | Shift on your calendar, counted in your hours |
| "Dentist January 12 at 3 pm" | Calendar event |
| "Add milk and eggs to the shopping list" | Two list items |
| "Note: lane 4 rope needs two discs" | A timed line in today's note |
| "Log water" | Ticks the habit |
| "Done call Scott" | Finishes the task |
| "Remember my boot size is 11" | Saved to Records (codes and numbers are hidden behind your password) |
| "What's on tomorrow?" "How many hours have I worked?" "When does my swim instructor expire?" "Any email from Alicia?" | Read out loud |

Anything it isn't sure about becomes a task, in your own words.

## Send to Brief (Share Sheet)

Duplicate Ask Finn. Delete Dictate Text, turn on **Show in Share Sheet**, set `text` to *Shortcut Input*, and swap Speak Text for **Show Notification**. Shared links become tasks that open the page.

## Pull in Apple Reminders

Shortcuts → **Automation** → **Time of Day**, run immediately:

1. **Find All Reminders Where** Is Completed is No
2. **Combine Text** with New Lines
3. **Get Contents of URL** as above, with `action` = `syncReminders`, `plain` = `yes`, `text` = *Combined Text*

Each reminder is added once. Nothing in Reminders is changed.

## With no setup

"Hey Siri, send an email to aidanavila63+brief@gmail.com". Whatever you dictate becomes a task within the hour.

## If it doesn't work

- "wrong passcode": the header value doesn't match.
- "too many wrong passcodes": wait 15 minutes.
- "The calendar could not be reached, so I saved it as a task instead": the engine link is down. Check Tools → Settings → Engine link.
- Nothing happens: run the Shortcut once by tapping it, and choose Always Allow.

The older separate Shortcuts (`speak`, `addTask`, `logHabitByName`, `appendNote`) still work.
